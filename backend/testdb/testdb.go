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
	AppRole             = "vera_test_app"
	AppPassword         = "vera_test_app"
	MaxIdentifierLength = 63
	Timeout             = 2 * time.Minute
)

type Migrate func(ctx context.Context, dsn string) error

type Database struct {
	DSN         string
	AppDSN      string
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
	cloneAppDSN, err := AppDSNFor(cloneDSN, AppRole, AppPassword)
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
		AppDSN:      cloneAppDSN,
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
	if err := EnsureAppRole(ctx, templateDSN, Schema); err != nil {
		return fmt.Errorf("create the test app role in the template: %w", err)
	}

	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return fmt.Errorf("open the test database admin connection: %w", err)
	}
	process.admin = admin
	process.builds.Add(1)
	return nil
}

func EnsureAppRole(ctx context.Context, dsn, schema string) error {
	if !testSchemaPattern.MatchString(schema) {
		return fmt.Errorf("invalid test schema %q: use lowercase letters, digits, and underscores only", schema)
	}
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		return fmt.Errorf("connect to create the test app role: %w", err)
	}
	defer func() { _ = conn.Close(context.Background()) }()

	var currentUser string
	var canCreateRole bool
	if err := conn.QueryRow(ctx,
		`SELECT current_user, rolsuper OR rolcreaterole FROM pg_roles WHERE rolname = current_user`,
	).Scan(&currentUser, &canCreateRole); err != nil {
		return fmt.Errorf("read the test role's privileges: %w", err)
	}
	if !canCreateRole {
		return fmt.Errorf(
			"creating test app role %s requires a Postgres role with CREATEROLE, but %q cannot: "+
				"grant `ALTER ROLE %q CREATEROLE` as a superuser, or point VERA_POSTGRES_TEST_DSN at a role that can",
			AppRole, currentUser, currentUser)
	}

	var exists bool
	if err := conn.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1)`, AppRole).Scan(&exists); err != nil {
		return fmt.Errorf("check test app role %s: %w", AppRole, err)
	}
	if !exists {
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"CREATE ROLE %s LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '%s'",
			AppRole, AppPassword)); err != nil {
			return fmt.Errorf("create test app role %s: %w", AppRole, err)
		}
	}
	if _, err := conn.Exec(ctx, fmt.Sprintf(
		"ALTER ROLE %s WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '%s'",
		AppRole, AppPassword)); err != nil {
		return fmt.Errorf("harden test app role %s: %w", AppRole, err)
	}
	if err := grantTestAppPrivileges(ctx, conn, schema); err != nil {
		return err
	}
	return nil
}

var testAppAllowedFunctions = []string{
	"current_org_uuid()",
	"org_id_for_login_email(text)",
	"org_id_for_session_token(text)",
	"org_id_for_invite_token(text)",
	"org_id_for_verification_short_id(text)",
	"foreign_linked_po_count(bigint)",
}

var testAppRevokedFunctions = []string{
	"delete_stale_sessions(timestamptz)",
	"total_user_count()",
}

func grantTestAppPrivileges(ctx context.Context, conn *pgx.Conn, schema string) error {
	quotedSchema := quoteIdentifier(schema)
	quotedRole := quoteIdentifier(AppRole)
	statements := []string{
		fmt.Sprintf("GRANT USAGE ON SCHEMA %s TO %s", quotedSchema, quotedRole),
		fmt.Sprintf("REVOKE ALL ON TABLE %s.schema_migrations FROM %s", quotedSchema, quotedRole),
		fmt.Sprintf("REVOKE ALL ON TABLE %s.organizations FROM %s", quotedSchema, quotedRole),
		fmt.Sprintf("GRANT SELECT ON TABLE %s.organizations TO %s", quotedSchema, quotedRole),
		fmt.Sprintf("REVOKE ALL ON TABLE %s.tax_rates FROM %s", quotedSchema, quotedRole),
		fmt.Sprintf("GRANT SELECT ON TABLE %s.tax_rates TO %s", quotedSchema, quotedRole),
		fmt.Sprintf("REVOKE ALL ON TABLE %s.signing_keys FROM %s", quotedSchema, quotedRole),
		fmt.Sprintf("GRANT SELECT, INSERT ON TABLE %s.signing_keys TO %s", quotedSchema, quotedRole),
	}
	for _, statement := range statements {
		if _, err := conn.Exec(ctx, statement); err != nil {
			return fmt.Errorf("ensure test app role %s privileges: %w", AppRole, err)
		}
	}
	rows, err := conn.Query(ctx, `
		SELECT tablename
		FROM pg_tables
		WHERE schemaname = $1
		  AND tablename NOT IN ('schema_migrations', 'organizations', 'tax_rates', 'signing_keys')
		ORDER BY tablename`, schema)
	if err != nil {
		return fmt.Errorf("list test schema tables: %w", err)
	}
	var tables []string
	for rows.Next() {
		var table string
		if err := rows.Scan(&table); err != nil {
			rows.Close()
			return fmt.Errorf("read test schema table: %w", err)
		}
		tables = append(tables, table)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("list test schema tables: %w", err)
	}
	rows.Close()
	for _, table := range tables {
		quotedTable := quotedSchema + "." + quoteIdentifier(table)
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"REVOKE ALL ON TABLE %s FROM %s", quotedTable, quotedRole)); err != nil {
			return fmt.Errorf("revoke test app privileges on %s: %w", table, err)
		}
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s TO %s", quotedTable, quotedRole)); err != nil {
			return fmt.Errorf("grant test app privileges on %s: %w", table, err)
		}
	}
	if _, err := conn.Exec(ctx, fmt.Sprintf(
		"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %s TO %s", quotedSchema, quotedRole)); err != nil {
		return fmt.Errorf("ensure test app role %s sequence privileges: %w", AppRole, err)
	}
	if _, err := conn.Exec(ctx, fmt.Sprintf(
		"REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA %s FROM %s", quotedSchema, quotedRole)); err != nil {
		return fmt.Errorf("revoke test app role %s function privileges: %w", AppRole, err)
	}
	for _, signature := range testAppAllowedFunctions {
		exists, err := testFunctionExists(ctx, conn, schema, signature)
		if err != nil {
			return err
		}
		if !exists {
			continue
		}
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"GRANT EXECUTE ON FUNCTION %s.%s TO %s", quotedSchema, signature, quotedRole)); err != nil {
			return fmt.Errorf("grant test app execute on %s: %w", signature, err)
		}
	}
	for _, signature := range testAppRevokedFunctions {
		exists, err := testFunctionExists(ctx, conn, schema, signature)
		if err != nil {
			return err
		}
		if !exists {
			continue
		}
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"REVOKE EXECUTE ON FUNCTION %s.%s FROM %s", quotedSchema, signature, quotedRole)); err != nil {
			return fmt.Errorf("revoke test app execute on %s: %w", signature, err)
		}
	}
	return nil
}

func testFunctionExists(ctx context.Context, conn *pgx.Conn, schema, signature string) (bool, error) {
	var exists bool
	if err := conn.QueryRow(ctx,
		"SELECT to_regprocedure(format('%I.%s', $1::text, $2::text)) IS NOT NULL",
		schema, signature).Scan(&exists); err != nil {
		return false, fmt.Errorf("check test function %s: %w", signature, err)
	}
	return exists, nil
}

var testSchemaPattern = regexp.MustCompile(`^[a-z_][a-z0-9_]*$`)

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

func AppDSNFor(dsn, user, password string) (string, error) {
	trimmed := strings.TrimSpace(dsn)
	if trimmed == "" {
		return "", fmt.Errorf("Postgres DSN is empty")
	}
	if strings.Contains(trimmed, "://") {
		parsed, err := url.Parse(trimmed)
		if err != nil {
			return "", fmt.Errorf("parse Postgres DSN: %w", err)
		}
		parsed.User = url.UserPassword(user, password)
		return parsed.String(), nil
	}
	stripped := keywordCredentialPattern.ReplaceAllString(trimmed, "$1")
	stripped = strings.TrimSpace(collapseKeywordWhitespace(stripped))
	credentials := "user=" + keywordValue(user) + " password=" + keywordValue(password)
	if stripped == "" {
		return credentials, nil
	}
	return stripped + " " + credentials, nil
}

var keywordCredentialPattern = regexp.MustCompile(`(?i)(^|\s)(user|password)\s*=\s*('(?:[^'\\]|\\.|'')*'|[^\s]+)`)

func keywordValue(value string) string {
	if value != "" && !strings.ContainsAny(value, " \t\r\n'\"\\") {
		return value
	}
	escaped := strings.ReplaceAll(value, `\`, `\\`)
	escaped = strings.ReplaceAll(escaped, `'`, `\'`)
	return "'" + escaped + "'"
}

func collapseKeywordWhitespace(value string) string {
	var builder strings.Builder
	builder.Grow(len(value))
	inQuote := false
	escaped := false
	pendingSpace := false
	for _, character := range value {
		if escaped {
			builder.WriteRune(character)
			escaped = false
			continue
		}
		if character == '\\' {
			if pendingSpace && !inQuote {
				builder.WriteByte(' ')
				pendingSpace = false
			}
			builder.WriteRune(character)
			escaped = true
			continue
		}
		if character == '\'' {
			if pendingSpace && !inQuote {
				builder.WriteByte(' ')
				pendingSpace = false
			}
			builder.WriteRune(character)
			inQuote = !inQuote
			continue
		}
		if !inQuote && (character == ' ' || character == '\t' || character == '\n' || character == '\r') {
			pendingSpace = true
			continue
		}
		if pendingSpace && !inQuote {
			builder.WriteByte(' ')
			pendingSpace = false
		}
		builder.WriteRune(character)
	}
	return builder.String()
}

var keywordDatabasePattern = regexp.MustCompile(`(?i)(^|\s)(database|dbname)\s*=\s*('(?:[^']|'')*'|[^\s]+)`)

func quoteIdentifier(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
}
