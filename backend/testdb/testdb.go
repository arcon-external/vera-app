package testdb

import (
	"context"
	"encoding/hex"
	"fmt"
	"hash/fnv"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	Schema              = "vera_test"
	MaxIdentifierLength = 63
	Timeout             = 2 * time.Minute
)

type Migrate func(ctx context.Context, dsn string) error

type Database struct {
	DSN         string
	Name        string
	Identity    string
	Schema      string
	reservation *pgx.Conn
}

var process struct {
	once   sync.Once
	admin  *pgxpool.Pool
	err    error
	builds atomic.Int64
}

var databases sync.Map

type registry struct {
	mu      sync.Mutex
	byIdent map[string]*Database
	order   []string
}

func Builds() int {
	return int(process.builds.Load())
}

const (
	templateLockNamespace = "vera-app/testdb/template"
	cloneLockNamespace    = "vera-app/testdb/clone"
)

func TemplateLockKey(template string) int64 {
	return advisoryKey(templateLockNamespace, template)
}

func CloneLockKey(clone string) int64 {
	return advisoryKey(cloneLockNamespace, clone)
}

func advisoryKey(namespace, name string) int64 {
	digest := fnv.New64a()
	_, _ = digest.Write([]byte(namespace + "\x00" + name))
	return int64(digest.Sum64())
}

type LockConn interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func AcquireTemplateLock(ctx context.Context, conn LockConn, template string) error {
	if err := acquireLock(ctx, conn, TemplateLockKey(template)); err != nil {
		return lockError(ctx, err, "the test database template", template)
	}
	return nil
}

func ReleaseTemplateLock(ctx context.Context, conn LockConn, template string) error {
	return releaseLock(ctx, conn, TemplateLockKey(template), "the test database template", template)
}

func AcquireCloneLock(ctx context.Context, conn LockConn, clone string) error {
	if err := acquireLock(ctx, conn, CloneLockKey(clone)); err != nil {
		return lockError(ctx, err, "the test database clone", clone)
	}
	return nil
}

func ReleaseCloneLock(ctx context.Context, conn LockConn, clone string) error {
	return releaseLock(ctx, conn, CloneLockKey(clone), "the test database clone", clone)
}

func acquireLock(ctx context.Context, conn LockConn, key int64) error {
	_, err := conn.Exec(ctx, "SELECT pg_advisory_lock($1)", key)
	return err
}

func releaseLock(ctx context.Context, conn LockConn, key int64, kind, name string) error {
	var released bool
	if err := conn.QueryRow(ctx, "SELECT pg_advisory_unlock($1)", key).Scan(&released); err != nil {
		return fmt.Errorf("release the lock on %s %q: %w", kind, name, err)
	}
	if !released {
		return fmt.Errorf("release the lock on %s %q: the session did not hold it", kind, name)
	}
	return nil
}

func lockError(ctx context.Context, err error, kind, name string) error {
	if ctxErr := ctx.Err(); ctxErr != nil {
		return fmt.Errorf("wait for the lock on %s %q: %w", kind, name, ctxErr)
	}
	return fmt.Errorf("lock %s %q: %w", kind, name, err)
}

func Acquire(tb testing.TB, dsn, identity string, migrate Migrate) *Database {
	tb.Helper()
	if strings.TrimSpace(dsn) == "" {
		tb.Fatal("test database: VERA_POSTGRES_TEST_DSN is empty")
	}
	if migrate == nil {
		tb.Fatal("test database: no migration function was supplied")
	}
	admin, err := adminPool(dsn, migrate)
	if err != nil {
		tb.Fatalf("test database template: %v", err)
	}

	scope := topLevelTestName(tb)
	registry := registryFor(tb, scope)
	registry.mu.Lock()
	defer registry.mu.Unlock()
	if database, ok := registry.byIdent[identity]; ok {
		return database
	}

	ctx, cancel := context.WithTimeout(context.Background(), Timeout)
	defer cancel()

	template := TemplateNameFor(BinaryName())
	name := CloneNameFor(identity, BinaryName(), scope)
	cloneDSN, err := DSNFor(dsn, name)
	if err != nil {
		tb.Fatalf("test database %s: %v", name, err)
	}
	reservation, err := pgx.Connect(ctx, dsn)
	if err != nil {
		tb.Fatalf("test database clone %s: connect to reserve the name: %v", name, err)
	}
	reserved := false
	defer func() {
		if reserved {
			unlockCtx, cancel := context.WithTimeout(context.Background(), Timeout)
			defer cancel()
			_ = ReleaseCloneLock(unlockCtx, reservation, name)
			_ = reservation.Close(context.Background())
		}
	}()
	if err := AcquireCloneLock(ctx, reservation, name); err != nil {
		_ = reservation.Close(context.Background())
		tb.Fatalf("test database clone %s: %v", name, err)
	}
	reserved = true

	adminConn, err := admin.Acquire(ctx)
	if err != nil {
		tb.Fatalf("test database clone %s: acquire an admin connection: %v", name, err)
	}
	locked := false
	defer func() {
		if locked {
			unlockCtx, cancel := context.WithTimeout(context.Background(), Timeout)
			defer cancel()
			if err := ReleaseTemplateLock(unlockCtx, adminConn, template); err != nil {
				tb.Errorf("test database clone %s: %v", name, err)
				destroyPoolConn(adminConn)
			}
		}
		adminConn.Release()
	}()
	if err := AcquireTemplateLock(ctx, adminConn, template); err != nil {
		destroyPoolConn(adminConn)
		tb.Fatalf("test database clone %s: %v", name, err)
	}
	locked = true
	if _, err := adminConn.Exec(ctx, "DROP DATABASE IF EXISTS "+quoteIdentifier(name)+" WITH (FORCE)"); err != nil {
		tb.Fatalf("drop the previous test database %s: %v", name, err)
	}
	if _, err := adminConn.Exec(ctx,
		"CREATE DATABASE "+quoteIdentifier(name)+" TEMPLATE "+quoteIdentifier(template)); err != nil {
		tb.Fatalf("clone the test database template into %s: %v", name, err)
	}
	if err := ReleaseTemplateLock(ctx, adminConn, template); err != nil {
		tb.Fatalf("test database clone %s: %v", name, err)
	}
	locked = false

	database := &Database{
		DSN:         cloneDSN,
		Name:        name,
		Identity:    identity,
		Schema:      Schema,
		reservation: reservation,
	}
	registry.byIdent[identity] = database
	registry.order = append(registry.order, identity)
	reserved = false
	return database
}

func topLevelTestName(tb testing.TB) string {
	name := tb.Name()
	if slash := strings.IndexByte(name, '/'); slash >= 0 {
		return name[:slash]
	}
	return name
}

func registryFor(tb testing.TB, scope string) *registry {
	if value, ok := databases.Load(scope); ok {
		return value.(*registry)
	}
	fresh := &registry{byIdent: make(map[string]*Database)}
	value, loaded := databases.LoadOrStore(scope, fresh)
	if loaded {
		return value.(*registry)
	}
	tb.Cleanup(func() {
		databases.Delete(scope)
		fresh.dropAll(tb)
	})
	return fresh
}

func (r *registry) dropAll(tb testing.TB) {
	r.mu.Lock()
	defer r.mu.Unlock()
	admin := process.admin
	if admin == nil {
		return
	}
	for i := len(r.order) - 1; i >= 0; i-- {
		database := r.byIdent[r.order[i]]
		ctx, cancel := context.WithTimeout(context.Background(), Timeout)
		if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+quoteIdentifier(database.Name)+" WITH (FORCE)"); err != nil {
			tb.Errorf("drop test database %s: %v", database.Name, err)
		}
		cancel()
		if database.reservation != nil {
			unlockCtx, unlockCancel := context.WithTimeout(context.Background(), Timeout)
			if err := ReleaseCloneLock(unlockCtx, database.reservation, database.Name); err != nil {
				tb.Errorf("release the reservation on test database %s: %v", database.Name, err)
			}
			unlockCancel()
			_ = database.reservation.Close(context.Background())
		}
	}
}

func adminPool(dsn string, migrate Migrate) (*pgxpool.Pool, error) {
	process.once.Do(func() {
		process.err = buildTemplate(dsn, migrate)
	})
	if process.err != nil {
		return nil, process.err
	}
	return process.admin, nil
}

func buildTemplate(dsn string, migrate Migrate) error {
	ctx, cancel := context.WithTimeout(context.Background(), Timeout)
	defer cancel()

	template := TemplateNameFor(BinaryName())
	templateDSN, err := DSNFor(dsn, template)
	if err != nil {
		return err
	}

	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		return fmt.Errorf("connect to the test database: %w", err)
	}
	defer func() { _ = conn.Close(context.Background()) }()

	if err := AcquireTemplateLock(ctx, conn, template); err != nil {
		return err
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), Timeout)
		defer cancel()
		_ = ReleaseTemplateLock(unlockCtx, conn, template)
	}()

	var role string
	var canCreate bool
	if err := conn.QueryRow(ctx,
		`SELECT current_user, rolsuper OR rolcreatedb FROM pg_roles WHERE rolname = current_user`,
	).Scan(&role, &canCreate); err != nil {
		return fmt.Errorf("read the test role's privileges: %w", err)
	}
	if !canCreate {
		return CreatedbError(role)
	}

	if _, err := conn.Exec(ctx,
		"DROP DATABASE IF EXISTS "+quoteIdentifier(template)+" WITH (FORCE)"); err != nil {
		return fmt.Errorf("drop the previous test database template: %w", err)
	}
	if _, err := conn.Exec(ctx, "CREATE DATABASE "+quoteIdentifier(template)); err != nil {
		return fmt.Errorf("create the test database template: %w", err)
	}

	if err := migrate(ctx, templateDSN); err != nil {
		return fmt.Errorf("migrate the test database template: %w", err)
	}

	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return fmt.Errorf("open the test database admin connection: %w", err)
	}
	process.admin = admin
	process.builds.Add(1)
	return nil
}

func destroyPoolConn(conn *pgxpool.Conn) {
	_ = conn.Hijack().Close(context.Background())
}

func CreatedbError(role string) error {
	return fmt.Errorf(
		"the test databases need a Postgres role that can CREATE DATABASE, but %q cannot: "+
			"run `ALTER ROLE %q CREATEDB` as a superuser, or point VERA_POSTGRES_TEST_DSN at a role that can",
		role, role)
}

func BinaryName() string {
	return filepath.Base(os.Args[0])
}

func TemplateNameFor(binary string) string {
	return "vera_test_template_" + binaryTag(binary)
}

func CloneNameFor(identity, binary, scope string) string {
	suffix := "_" + binaryTag(binary) + "_" + digestOf(identity+"\x00"+scope)
	return identifier(identity, "vera_test", MaxIdentifierLength-len(suffix)) + suffix
}

func identifier(value, name string, limit int) string {
	var builder strings.Builder
	for _, character := range strings.ToLower(value) {
		switch {
		case character >= 'a' && character <= 'z',
			character >= '0' && character <= '9',
			character == '_':
			builder.WriteRune(character)
		default:
			builder.WriteByte('_')
		}
	}
	result := builder.String()
	if result == "" {
		result = name
	}
	if len(result) > limit {
		result = result[:limit]
	}
	return result
}

func binaryTag(binary string) string {
	digest := fnv.New64a()
	_, _ = digest.Write([]byte(filepath.Base(binary)))
	return hex.EncodeToString(digest.Sum(nil)[:4])
}

func digestOf(identity string) string {
	digest := fnv.New64a()
	_, _ = digest.Write([]byte(identity))
	return hex.EncodeToString(digest.Sum(nil)[:4])
}

func DSNFor(dsn, database string) (string, error) {
	trimmed := strings.TrimSpace(dsn)
	if trimmed == "" {
		return "", fmt.Errorf("VERA_POSTGRES_TEST_DSN is empty")
	}
	if strings.Contains(trimmed, "://") {
		parsed, err := url.Parse(trimmed)
		if err != nil {
			return "", fmt.Errorf("parse VERA_POSTGRES_TEST_DSN: %w", err)
		}
		parsed.Path = "/" + database
		parsed.RawPath = ""
		return parsed.String(), nil
	}

	if keywordDatabasePattern.MatchString(trimmed) {
		return keywordDatabasePattern.ReplaceAllString(trimmed, "${1}database="+database), nil
	}
	return trimmed + " database=" + database, nil
}

var keywordDatabasePattern = regexp.MustCompile(`(?i)(^|\s)(database|dbname)\s*=\s*('(?:[^']|'')*'|[^\s]+)`)

func quoteIdentifier(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
}
