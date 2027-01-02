package api

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend/store"
	"vera-app/backend/testdb"
)

func testDatabase(tb testing.TB, identity string) *testdb.Database {
	tb.Helper()
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		tb.Skip("set VERA_POSTGRES_TEST_DSN to run API integration tests")
	}
	return testdb.Acquire(tb, dsn, identity, migrateTestDatabase)
}

func migrateTestDatabase(ctx context.Context, dsn string) error {
	template, err := store.Open(ctx, store.Config{DSN: dsn, Schema: testdb.Schema})
	if err != nil {
		return err
	}
	template.Close()
	return nil
}

func openTestDatabaseStore(tb testing.TB, identity string) *store.Store {
	tb.Helper()
	clone := testDatabase(tb, identity)
	database, err := store.Open(context.Background(), store.Config{
		DSN:    clone.DSN,
		AppDSN: clone.AppDSN,
		Schema: clone.Schema,
	})
	if err != nil {
		tb.Fatalf("open test store %s: %v", clone.Name, err)
	}
	tb.Cleanup(database.Close)
	return database
}

func resetTestSchema(t *testing.T, identity string) {
	t.Helper()
	testDatabase(t, identity)
}

func openTestStore(t *testing.T, identity string) *store.Store {
	t.Helper()
	return openTestDatabaseStore(t, identity)
}

func testOrgID(tb testing.TB, database *store.Store) string {
	tb.Helper()
	pool, err := pgxpool.New(context.Background(), database.DSN())
	if err != nil {
		tb.Fatalf("open org lookup pool: %v", err)
	}
	defer pool.Close()
	var orgID string
	if err := pool.QueryRow(context.Background(),
		`SELECT id::text FROM `+testSchemaIdent()+`.organizations ORDER BY created_at ASC, id ASC LIMIT 1`).
		Scan(&orgID); err != nil {
		tb.Fatalf("read test organization: %v", err)
	}
	return orgID
}

func testOrgCtx(tb testing.TB, database *store.Store) context.Context {
	tb.Helper()
	return store.ContextWithOrg(context.Background(), testOrgID(tb, database))
}

func testSchemaIdent() string {
	return quoteIdentForTest(testdb.Schema)
}

func TestAPITestHelpersShareOneClone(t *testing.T) {
	const identity = "vera_probe_api_shared"
	_, database, _ := adminTestSetup(t, identity)
	direct := openTestStore(t, identity)

	if database.DSN() != direct.DSN() {
		t.Fatalf("the server and the direct store opened different databases; they cannot share data")
	}

	clone := testDatabase(t, identity)
	opened, err := pgxpool.ParseConfig(database.DSN())
	if err != nil {
		t.Fatalf("parse the server's DSN: %v", err)
	}
	if opened.ConnConfig.Database != clone.Name {
		t.Fatalf("the server's store points at %q, not the test's clone %q; the restore drill would dump every test",
			opened.ConnConfig.Database, clone.Name)
	}

	ctx := testOrgCtx(t, direct)
	if _, err := direct.CreateUser(ctx, "probe-shared@example.com", "Probe", "test-hash", "staff"); err != nil {
		t.Fatalf("write through the direct store: %v", err)
	}
	if _, err := database.GetUserByEmail(ctx, "probe-shared@example.com"); err != nil {
		t.Fatalf("the server's store cannot see the row the direct store wrote: %v", err)
	}
}

func TestAPITestDatabaseIsDroppedAfterItsTest(t *testing.T) {
	if strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN")) == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run API integration tests")
	}
	var name string
	t.Run("inside the test", func(t *testing.T) {
		name = testDatabase(t, "vera_probe_api_dropped").Name
	})
	t.Run("after its cleanup", func(t *testing.T) {
		dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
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
		if exists {
			t.Errorf("database %q still exists after its test finished; a run would grow without bound", name)
		}
	})
}
