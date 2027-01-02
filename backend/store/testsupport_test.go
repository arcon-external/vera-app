package store

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend/testdb"
)

const (
	testDatabaseMaxIdentifier = testdb.MaxIdentifierLength
)

type testDatabase struct {
	Store    *Store
	DSN      string
	AppDSN   string
	Database string
	Identity string
	Schema   string
}

func openTestSchema(t *testing.T, identity string) *Store {
	t.Helper()
	return openTestDatabase(t, identity).Store
}

func openTestDatabase(tb testing.TB, identity string) *testDatabase {
	tb.Helper()
	return openTestDatabaseWithTracer(tb, identity, nil)
}

func openTestDatabaseWithTracer(tb testing.TB, identity string, tracer pgx.QueryTracer) *testDatabase {
	tb.Helper()
	clone := testdb.Acquire(tb, testDSN(tb), identity, migrateTestDatabase)

	database, err := Open(context.Background(), Config{
		DSN:    clone.DSN,
		AppDSN: clone.AppDSN,
		Schema: clone.Schema,
		Tracer: tracer,
	})
	if err != nil {
		tb.Fatalf("open test database %s: %v", clone.Name, err)
	}
	tb.Cleanup(database.Close)

	return &testDatabase{
		Store:    database,
		DSN:      clone.DSN,
		AppDSN:   clone.AppDSN,
		Database: clone.Name,
		Identity: clone.Identity,
		Schema:   clone.Schema,
	}
}

func migrateTestDatabase(ctx context.Context, dsn string) error {
	template, err := Open(ctx, Config{DSN: dsn, Schema: testdb.Schema})
	if err != nil {
		return err
	}
	template.Close()
	return nil
}

func testStoreDSN(database *Store) string {
	return database.config.DSN
}

func ownerPool(tb testing.TB, database *Store) *pgxpool.Pool {
	tb.Helper()
	pool, err := pgxpool.New(context.Background(), database.config.DSN)
	if err != nil {
		tb.Fatalf("open owner pool: %v", err)
	}
	tb.Cleanup(pool.Close)
	return pool
}

func testOrgID(tb testing.TB, database *Store) string {
	tb.Helper()
	pool, err := database.poolOrError()
	if err != nil {
		tb.Fatalf("pool: %v", err)
	}
	var orgID string
	if err := pool.QueryRow(context.Background(), fmt.Sprintf(
		`SELECT id::text FROM %s.organizations ORDER BY created_at ASC, id ASC LIMIT 1`,
		database.configSchema())).Scan(&orgID); err != nil {
		tb.Fatalf("read test organization: %v", err)
	}
	return orgID
}

func testOrgCtx(tb testing.TB, database *Store) context.Context {
	tb.Helper()
	return ContextWithOrg(context.Background(), testOrgID(tb, database))
}

func insertOrganization(t *testing.T, database *Store, name string) string {
	t.Helper()
	ctx := context.Background()
	var orgID string
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		return conn.QueryRow(ctx, fmt.Sprintf(
			`INSERT INTO %s.organizations (name) VALUES ($1) RETURNING id::text`,
			database.configSchema()), name).Scan(&orgID)
	}); err != nil {
		t.Fatalf("create organization %q: %v", name, err)
	}
	return orgID
}

func openTracedSchema(t *testing.T, schema string) (*Store, *recordingTracer) {
	t.Helper()
	tracer := &recordingTracer{}
	return openTestDatabaseWithTracer(t, schema, tracer).Store, tracer
}

func testDSN(tb testing.TB) string {
	tb.Helper()
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		tb.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	return dsn
}

func updateDraft(t *testing.T, database *Store, ctx context.Context, input PurchaseOrderUpdate) (PurchaseOrder, error) {
	t.Helper()
	if input.ExpectedVersion == 0 {
		current, err := database.GetPurchaseOrder(ctx, input.ID)
		if err != nil {
			return PurchaseOrder{}, err
		}
		input.ExpectedVersion = current.Version
	}
	return database.UpdatePurchaseOrderDraft(ctx, input)
}

func resetTestSchema(t *testing.T, dsn, schema string) {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatalf("connect for schema reset: %v", err)
	}
	defer pool.Close()
	if _, err := pool.Exec(context.Background(),
		`DROP SCHEMA IF EXISTS `+quoteIdentifier(schema)+` CASCADE`); err != nil {
		t.Fatalf("reset schema %s: %v", schema, err)
	}
}
