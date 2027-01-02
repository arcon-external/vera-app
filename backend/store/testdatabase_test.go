package store

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend/testdb"
)

func TestEachTestGetsItsOwnMigratedClone(t *testing.T) {
	dsn := testDSN(t)
	var first testDatabase

	t.Run("first test", func(t *testing.T) {
		first = *openTestDatabase(t, "vera_probe_isolation_a")
		firstCtx := testOrgCtx(t, first.Store)

		var seeded int
		if err := first.Store.pool.QueryRow(firstCtx,
			`SELECT COUNT(*) FROM `+quoteIdentifier(first.Schema)+`.customers
			WHERE customer_code BETWEEN 2 AND 6`).Scan(&seeded); err != nil {
			t.Fatalf("read the migrated seed: %v", err)
		}
		if seeded != 5 {
			t.Fatalf("seeded clients = %d; want the five migration 011 rows", seeded)
		}

		if _, err := first.Store.pool.Exec(firstCtx,
			`INSERT INTO `+quoteIdentifier(first.Schema)+`.customers (org_id, customer_code, legal_name)
			VALUES ($1, 99, 'PT. First Test')`, testOrgID(t, first.Store)); err != nil {
			t.Fatalf("write the first test's row: %v", err)
		}

		second := openTestDatabase(t, "vera_probe_isolation_b")
		if second.Database == first.Database {
			t.Fatalf("both tests were given the database %q; they are not isolated", first.Database)
		}
		secondCtx := testOrgCtx(t, second.Store)
		var leaked int
		if err := second.Store.pool.QueryRow(secondCtx,
			`SELECT COUNT(*) FROM `+quoteIdentifier(second.Schema)+`.customers
			WHERE customer_code = 99`).Scan(&leaked); err != nil {
			t.Fatalf("read across the clone boundary: %v", err)
		}
		if leaked != 0 {
			t.Errorf("the second test sees %d row(s) the first test wrote; the clones share data", leaked)
		}
		if _, err := second.Store.pool.Exec(secondCtx,
			`INSERT INTO `+quoteIdentifier(second.Schema)+`.customers (org_id, customer_code, legal_name)
			VALUES ($1, 98, 'PT. Second Test')`, testOrgID(t, second.Store)); err != nil {
			t.Fatalf("write the second test's row: %v", err)
		}
		var back int
		if err := first.Store.pool.QueryRow(firstCtx,
			`SELECT COUNT(*) FROM `+quoteIdentifier(first.Schema)+`.customers
			WHERE customer_code = 98`).Scan(&back); err != nil {
			t.Fatalf("read back into the first clone: %v", err)
		}
		if back != 0 {
			t.Errorf("the first test sees %d row(s) the second test wrote; the clones share data", back)
		}
	})

	t.Run("after cleanup", func(t *testing.T) {
		if testDatabaseExists(t, dsn, first.Database) {
			t.Errorf("database %q still exists after its test finished; a run would grow without bound", first.Database)
		}
	})
}

func TestDatabaseCloneDSNRenamesTheDatabase(t *testing.T) {
	const base = "postgres://vera:secret@127.0.0.1:55433/veratest?sslmode=disable&application_name=vera"

	renamed, err := testdb.DSNFor(base, "vera_probe_clone_1a2b3c4d")
	if err != nil {
		t.Fatalf("rename the DSN: %v", err)
	}
	parsed, err := pgxpool.ParseConfig(renamed)
	if err != nil {
		t.Fatalf("parse the renamed DSN: %v", err)
	}
	if parsed.ConnConfig.Database != "vera_probe_clone_1a2b3c4d" {
		t.Errorf("renamed DSN still names %q; want the clone", parsed.ConnConfig.Database)
	}
	if parsed.ConnConfig.User != "vera" || parsed.ConnConfig.Password != "secret" {
		t.Errorf("renamed DSN lost the credentials: user %q", parsed.ConnConfig.User)
	}
	if parsed.ConnConfig.TLSConfig != nil {
		t.Error("renamed DSN lost sslmode=disable; it would now attempt TLS")
	}
	if parsed.ConnConfig.RuntimeParams["application_name"] != "vera" {
		t.Errorf("renamed DSN lost application_name: %v", parsed.ConnConfig.RuntimeParams)
	}

	for _, dsn := range []string{
		"host=127.0.0.1 port=55433 user=vera password=secret dbname=veratest sslmode=disable",
		"host=127.0.0.1 port=55433 user=vera password=secret database=veratest sslmode=disable",
		"host=127.0.0.1 port=55433 user=vera password=secret sslmode=disable",
	} {
		keyword, err := testdb.DSNFor(dsn, "vera_probe_keyword")
		if err != nil {
			t.Fatalf("rename %q: %v", dsn, err)
		}
		config, err := pgxpool.ParseConfig(keyword)
		if err != nil {
			t.Fatalf("parse %q: %v", keyword, err)
		}
		if config.ConnConfig.Database != "vera_probe_keyword" {
			t.Errorf("%q renamed to database %q; want vera_probe_keyword",
				dsn, config.ConnConfig.Database)
		}
		if config.ConnConfig.Host != "127.0.0.1" || config.ConnConfig.Port != 55433 {
			t.Errorf("%q lost the host: %s:%d", dsn, config.ConnConfig.Host, config.ConnConfig.Port)
		}
	}
}

func TestTheTemplateIsBuiltOncePerProcessAndReused(t *testing.T) {
	first := openTestDatabase(t, "vera_probe_template_a")
	second := openTestDatabase(t, "vera_probe_template_b")

	if testdb.Builds() != 1 {
		t.Errorf("templates built = %d after two tests; want the process-wide one (a per-test template pays the chain again)",
			testdb.Builds())
	}

	migrations, err := loadMigrations(first.Schema)
	if err != nil {
		t.Fatalf("load migrations: %v", err)
	}
	ctx := context.Background()
	for _, handle := range []*testDatabase{first, second} {
		var applied int
		if err := ownerPool(t, handle.Store).QueryRow(ctx,
			`SELECT COUNT(*) FROM `+quoteIdentifier(handle.Schema)+`.schema_migrations`).Scan(&applied); err != nil {
			t.Fatalf("read %s's migration ledger: %v", handle.Database, err)
		}
		if applied != len(migrations) {
			t.Errorf("%s applied %d migrations; want all %d", handle.Database, applied, len(migrations))
		}
	}
}

func TestTestDatabaseNameIsSafeUniqueAndBounded(t *testing.T) {
	for _, schema := range []string{"vera_test_units_seeds", strings.Repeat("a", 80), ""} {
		name := testdb.CloneNameFor(schema, testdb.BinaryName(), t.Name())
		if len(name) > testDatabaseMaxIdentifier {
			t.Errorf("name for %q is %d characters; Postgres truncates past %d: %q",
				schema, len(name), testDatabaseMaxIdentifier, name)
		}
		if !regexp.MustCompile(`^[a-z0-9_]+$`).MatchString(name) {
			t.Errorf("name for %q is not a bare identifier: %q", schema, name)
		}
		if again := testdb.CloneNameFor(schema, testdb.BinaryName(), t.Name()); again != name {
			t.Errorf("name for %q is not stable: %q then %q", schema, name, again)
		}
	}

	long := strings.Repeat("b", 60)
	if testdb.CloneNameFor(long, testdb.BinaryName(), t.Name()) == testdb.CloneNameFor(long+"x", testdb.BinaryName(), t.Name()) {
		t.Error("two different long schema names map to one database; a clone would be shared")
	}
	if !strings.HasPrefix(testdb.CloneNameFor("vera_po_report_history_amount_overflow_empty", testdb.BinaryName(), t.Name()),
		"vera_po_report_history_amount_overflow_empty_") {
		t.Error("a 44-character schema lost its readable name; the clone should be identifiable in psql")
	}
}

func TestMissingCreatedbPrivilegeIsNamed(t *testing.T) {
	err := testdb.CreatedbError("vera_reader")
	if err == nil {
		t.Fatal("a role without CREATEDB produced no error; the helper would fall back to the slow path")
	}
	for _, want := range []string{"CREATE DATABASE", `"vera_reader"`, "CREATEDB", "VERA_POSTGRES_TEST_DSN"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not name %q", err, want)
		}
	}
}

func TestTheCloneDSNIsUsable(t *testing.T) {
	handle := openTestDatabase(t, "vera_probe_dsn")

	parsed, err := pgxpool.ParseConfig(handle.DSN)
	if err != nil {
		t.Fatalf("parse the clone DSN: %v", err)
	}
	if parsed.ConnConfig.Database != handle.Database {
		t.Errorf("the clone DSN names %q; want the clone %q", parsed.ConnConfig.Database, handle.Database)
	}
	if handle.Identity != "vera_probe_dsn" || handle.Schema != testdb.Schema {
		t.Errorf("handle identity = %q/%q; want the requested name and the app schema",
			handle.Identity, handle.Schema)
	}

	ctx := context.Background()
	pool, err := pgxpool.New(ctx, handle.DSN)
	if err != nil {
		t.Fatalf("open the clone directly: %v", err)
	}
	defer pool.Close()
	if _, err := pool.Exec(ctx,
		`INSERT INTO `+quoteIdentifier(handle.Schema)+`.customers (org_id, customer_code, legal_name)
		VALUES ($1, 97, 'PT. Raw Connection')`, testOrgID(t, handle.Store)); err != nil {
		t.Fatalf("write through the clone DSN: %v", err)
	}
	orgCtx := ContextWithOrg(ctx, testOrgID(t, handle.Store))
	var seen int
	if err := handle.Store.pool.QueryRow(orgCtx,
		`SELECT COUNT(*) FROM `+quoteIdentifier(handle.Schema)+`.customers
		WHERE customer_code = 97`).Scan(&seen); err != nil {
		t.Fatalf("read the raw connection's row through the store: %v", err)
	}
	if seen != 1 {
		t.Errorf("the store sees %d of the raw connection's rows; the DSN does not point at the clone", seen)
	}
}

func TestAcquireReturnsOneClonePerTestAndIdentity(t *testing.T) {
	dsn := testDSN(t)
	first := testdb.Acquire(t, dsn, "vera_probe_shared_identity", migrateTestDatabase)
	second := testdb.Acquire(t, dsn, "vera_probe_shared_identity", migrateTestDatabase)

	if first.Name != second.Name {
		t.Errorf("one test's two lookups got databases %q and %q; the helpers would not share data",
			first.Name, second.Name)
	}
	if first.DSN != second.DSN {
		t.Error("one test's two lookups got different DSNs; the helpers would not share data")
	}
	if first.Identity != "vera_probe_shared_identity" || first.Schema != testdb.Schema {
		t.Errorf("clone identity = %q/%q; want the requested name and the app schema %q",
			first.Identity, first.Schema, testdb.Schema)
	}
}

func TestTemplateNamesArePerTestBinary(t *testing.T) {
	api := testdb.TemplateNameFor("api.test")
	store := testdb.TemplateNameFor("store.test")
	if api == store {
		t.Fatalf("api.test and store.test share the template %q; a parallel run would drop it under the other", api)
	}
	if again := testdb.TemplateNameFor("/tmp/go-build123/b001/api.test"); again != api {
		t.Errorf("template name depends on the build path: %q then %q", api, again)
	}
	for _, name := range []string{api, store} {
		if len(name) > testdb.MaxIdentifierLength {
			t.Errorf("template %q is %d characters; Postgres truncates past %d",
				name, len(name), testdb.MaxIdentifierLength)
		}
		if !regexp.MustCompile(`^[a-z0-9_]+$`).MatchString(name) {
			t.Errorf("template %q is not a bare identifier", name)
		}
	}
}

func TestCloneNamesAreScopedToTheTestBinary(t *testing.T) {
	api := testdb.CloneNameFor("vera_api_shared_identity", "api.test", "TestX")
	store := testdb.CloneNameFor("vera_api_shared_identity", "store.test", "TestX")
	if api == store {
		t.Fatalf("one identity under two test binaries maps to one clone %q", api)
	}
}

func TestAdvisoryLockKeysAreStableAndScoped(t *testing.T) {
	template := testdb.TemplateNameFor("store.test")
	key := testdb.TemplateLockKey(template)
	if again := testdb.TemplateLockKey(template); again != key {
		t.Fatalf("the same template produced keys %d then %d; two processes would not meet", key, again)
	}
	if other := testdb.TemplateLockKey(testdb.TemplateNameFor("api.test")); other == key {
		t.Fatalf("store.test and api.test share the lock key %d; their templates are independent", key)
	}

	if got, want := key, int64(8525218076598627597); got != want {
		t.Errorf("TemplateLockKey(%q) = %d; want the pinned %d", template, got, want)
	}

	clone := "vera_test_clients_e61e5a20_10d7aeb6"
	if got, want := testdb.CloneLockKey(clone), int64(-8992055891338330083); got != want {
		t.Errorf("CloneLockKey(%q) = %d; want the pinned %d", clone, got, want)
	}
	if testdb.CloneLockKey(clone) == testdb.TemplateLockKey(clone) {
		t.Error("a clone and a template with the same name share one lock key")
	}
}

func TestTemplateLockWaitsAndTimesOut(t *testing.T) {
	dsn := testDSN(t)
	template := testdb.TemplateNameFor(testdb.BinaryName())
	ctx, cancel := context.WithTimeout(context.Background(), testdb.Timeout)
	defer cancel()

	holder := connectForLock(t, ctx, dsn)
	defer func() { _ = holder.Close(context.Background()) }()
	if err := testdb.AcquireTemplateLock(ctx, holder, template); err != nil {
		t.Fatalf("hold the template lock: %v", err)
	}

	timedOut := connectForLock(t, ctx, dsn)
	defer func() { _ = timedOut.Close(context.Background()) }()
	shortCtx, shortCancel := context.WithTimeout(context.Background(), 250*time.Millisecond)
	defer shortCancel()
	err := testdb.AcquireTemplateLock(shortCtx, timedOut, template)
	if err == nil {
		t.Fatal("a second session acquired a lock the first session holds")
	}
	for _, want := range []string{template, context.DeadlineExceeded.Error()} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("timeout error %q does not name %q", err, want)
		}
	}

	waiter := connectForLock(t, ctx, dsn)
	defer func() { _ = waiter.Close(context.Background()) }()
	waited := make(chan error, 1)
	go func() {
		waitCtx, waitCancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer waitCancel()
		waited <- testdb.AcquireTemplateLock(waitCtx, waiter, template)
	}()
	select {
	case err := <-waited:
		t.Fatalf("the waiter returned before the lock was released: %v", err)
	case <-time.After(250 * time.Millisecond):
	}
	if err := testdb.ReleaseTemplateLock(ctx, holder, template); err != nil {
		t.Fatalf("release the template lock: %v", err)
	}
	select {
	case err := <-waited:
		if err != nil {
			t.Fatalf("the waiter failed after the lock was released: %v", err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("the waiter never acquired the released lock")
	}
	if err := testdb.ReleaseTemplateLock(ctx, waiter, template); err != nil {
		t.Fatalf("release the waiter's lock: %v", err)
	}
}

const templateLockChildEnv = "VERA_TESTDB_TEMPLATE_LOCK_CHILD"

func TestTemplateLockSerializesAcquireAcrossProcesses(t *testing.T) {
	if os.Getenv(templateLockChildEnv) == "1" {
		fmt.Println("LOCK-CHILD READY")
		handle := testdb.Acquire(t, testDSN(t), "vera_probe_lock_child", migrateTestDatabase)
		fmt.Println("LOCK-CHILD DONE " + handle.Name)
		return
	}

	dsn := testDSN(t)
	parentClone := testdb.Acquire(t, dsn, "vera_probe_lock_parent", migrateTestDatabase)
	template := testdb.TemplateNameFor(testdb.BinaryName())
	ctx, cancel := context.WithTimeout(context.Background(), testdb.Timeout)
	defer cancel()

	holder := connectForLock(t, ctx, dsn)
	defer func() { _ = holder.Close(context.Background()) }()
	if err := testdb.AcquireTemplateLock(ctx, holder, template); err != nil {
		t.Fatalf("hold the template lock: %v", err)
	}
	templateOID := testDatabaseOID(t, dsn, template)

	child := startSelfTestChild(t, t.Name(), templateLockChildEnv+"=1", "LOCK-CHILD READY")
	waitForAdvisoryLockWait(t, dsn, testdb.TemplateLockKey(template), 30*time.Second, "the template lock")
	if got := testDatabaseOID(t, dsn, template); got != templateOID {
		t.Fatalf("the waiting child rebuilt the template (oid %d -> %d); Acquire is not holding the lock",
			templateOID, got)
	}
	if !testDatabaseExists(t, dsn, parentClone.Name) {
		t.Fatalf("the parent's clone %s vanished while the child was blocked", parentClone.Name)
	}

	if err := testdb.ReleaseTemplateLock(ctx, holder, template); err != nil {
		t.Fatalf("release the template lock: %v", err)
	}
	if err := child.wait(t); err != nil {
		t.Fatalf("the second test process failed after the lock was released: %v\nstderr:\n%s",
			err, child.stderr.String())
	}

	if !testDatabaseExists(t, dsn, template) {
		t.Errorf("template %q is gone after the second process finished", template)
	}
	if !testDatabaseExists(t, dsn, parentClone.Name) {
		t.Errorf("clone %q is gone after the second process rebuilt the template", parentClone.Name)
	}
}

const cloneLockChildEnv = "VERA_TESTDB_CLONE_LOCK_CHILD"

func TestCloneLockSerializesAcquireAcrossProcesses(t *testing.T) {
	if os.Getenv(cloneLockChildEnv) == "1" {
		fmt.Println("CLONE-CHILD READY")
		handle := testdb.Acquire(t, testDSN(t), "vera_probe_clone_reserved", migrateTestDatabase)
		fmt.Println("CLONE-CHILD DONE " + handle.Name)
		return
	}

	dsn := testDSN(t)
	testdb.Acquire(t, dsn, "vera_probe_clone_reservation_parent", migrateTestDatabase)
	childClone := testdb.CloneNameFor("vera_probe_clone_reserved", testdb.BinaryName(), t.Name())

	ctx, cancel := context.WithTimeout(context.Background(), testdb.Timeout)
	defer cancel()
	holder := connectForLock(t, ctx, dsn)
	defer func() { _ = holder.Close(context.Background()) }()
	if err := testdb.AcquireCloneLock(ctx, holder, childClone); err != nil {
		t.Fatalf("reserve the child's clone name: %v", err)
	}
	if _, err := holder.Exec(ctx, "DROP DATABASE IF EXISTS "+quoteIdentifier(childClone)+" WITH (FORCE)"); err != nil {
		t.Fatalf("remove the stale clone %s: %v", childClone, err)
	}

	child := startSelfTestChild(t, t.Name(), cloneLockChildEnv+"=1", "CLONE-CHILD READY")
	waitForAdvisoryLockWait(t, dsn, testdb.CloneLockKey(childClone), 60*time.Second, "the clone reservation")
	if testDatabaseExists(t, dsn, childClone) {
		t.Fatalf("clone %s exists while its name is reserved and the child is waiting", childClone)
	}

	if err := testdb.ReleaseCloneLock(ctx, holder, childClone); err != nil {
		t.Fatalf("release the clone reservation: %v", err)
	}
	if err := child.wait(t); err != nil {
		t.Fatalf("the second test process failed after the reservation was released: %v\nstderr:\n%s",
			err, child.stderr.String())
	}
	if testDatabaseExists(t, dsn, childClone) {
		t.Errorf("clone %s still exists after the child's test finished; its reservation was released early",
			childClone)
	}
}

type selfTestChild struct {
	cmd    *exec.Cmd
	stderr bytes.Buffer
	waited bool
}

func startSelfTestChild(t *testing.T, testName, env, ready string) *selfTestChild {
	t.Helper()
	executable, err := os.Executable()
	if err != nil {
		t.Fatalf("locate the test binary: %v", err)
	}
	child := &selfTestChild{}
	child.cmd = exec.Command(executable,
		"-test.run=^"+testName+"$",
		"-test.count=1",
		"-test.timeout=5m")
	child.cmd.Env = append(os.Environ(), env)
	stdout, err := child.cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("pipe the child's stdout: %v", err)
	}
	child.cmd.Stderr = &child.stderr
	if err := child.cmd.Start(); err != nil {
		t.Fatalf("start the second test process: %v", err)
	}
	t.Cleanup(func() {
		if !child.waited {
			_ = child.cmd.Process.Kill()
			_ = child.cmd.Wait()
		}
	})
	lines := make(chan string, 1)
	go func() {
		scanner := bufio.NewScanner(stdout)
		if scanner.Scan() {
			lines <- scanner.Text()
		}
	}()
	select {
	case line := <-lines:
		if line != ready {
			t.Fatalf("the child said %q before its Acquire; want %q", line, ready)
		}
	case <-time.After(30 * time.Second):
		_ = child.cmd.Process.Kill()
		_ = child.cmd.Wait()
		child.waited = true
		t.Fatalf("the child never announced itself; stderr:\n%s", child.stderr.String())
	}
	return child
}

func (c *selfTestChild) wait(t *testing.T) error {
	t.Helper()
	finished := make(chan error, 1)
	go func() { finished <- c.cmd.Wait() }()
	select {
	case err := <-finished:
		c.waited = true
		return err
	case <-time.After(2 * time.Minute):
		_ = c.cmd.Process.Kill()
		err := <-finished
		c.waited = true
		t.Fatalf("the second test process never finished: %v\nstderr:\n%s", err, c.stderr.String())
		return err
	}
}

func connectForLock(t *testing.T, ctx context.Context, dsn string) *pgx.Conn {
	t.Helper()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect for the test database lock: %v", err)
	}
	return conn
}

func waitForAdvisoryLockWait(t *testing.T, dsn string, key int64, limit time.Duration, what string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	defer cancel()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect to read pg_locks: %v", err)
	}
	defer func() { _ = conn.Close(context.Background()) }()

	classid := int64(uint32(uint64(key) >> 32))
	objid := int64(uint32(uint64(key)))
	deadline := time.Now().Add(limit)
	for {
		var waiting int
		err := conn.QueryRow(ctx, `
			SELECT COUNT(*) FROM pg_locks
			WHERE locktype = 'advisory' AND NOT granted
			  AND classid = $1::oid AND objid = $2::oid AND objsubid = 1`,
			classid, objid).Scan(&waiting)
		if err != nil {
			if ctx.Err() != nil {
				t.Fatalf("the child never waited on %s within %s", what, limit)
			}
			t.Fatalf("read pg_locks for %s: %v", what, err)
		}
		if waiting > 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("the child never waited on %s within %s", what, limit)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func testDatabaseOID(t *testing.T, dsn, name string) uint32 {
	t.Helper()
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect to read %s's oid: %v", name, err)
	}
	defer func() { _ = conn.Close(context.Background()) }()
	var oid uint32
	if err := conn.QueryRow(ctx, `SELECT oid FROM pg_database WHERE datname = $1`, name).Scan(&oid); err != nil {
		t.Fatalf("read %s's oid: %v", name, err)
	}
	return oid
}

func testDatabaseExists(t *testing.T, dsn, name string) bool {
	t.Helper()
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect to check %s: %v", name, err)
	}
	defer func() { _ = conn.Close(context.Background()) }()
	var exists bool
	if err := conn.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)`, name).Scan(&exists); err != nil {
		t.Fatalf("read pg_database for %s: %v", name, err)
	}
	return exists
}
