package store

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend/testdb"
)

var rlsTenantTables = []string{
	"customers",
	"customer_addresses",
	"quotations",
	"quotation_revisions",
	"quotation_revision_items",
	"quotation_revision_totals",
	"quotation_documents",
	"quotation_revision_sub_items",
	"quotation_revision_sub_sub_items",
	"quotation_drafts",
	"company_profile",
	"company_uom",
	"company_labels",
	"users",
	"teams",
	"team_members",
	"sessions",
	"invite_tokens",
	"deletion_requests",
	"email_change_requests",
	"sequence_counters",
	"auth_audit",
	"purchase_order_items",
	"purchase_order_correction_items",
	"purchase_order_source_repairs",
	"purchase_order_source_repair_decisions",
	"purchase_order_correction_allocations",
	"purchase_order_correction_item_groups",
	"quotation_closure_events",
	"quotation_superseded_verifications",
	"purchase_orders",
	"purchase_order_allocations",
	"purchase_order_corrections",
	"purchase_order_documents",
	"purchase_order_extractions",
	"purchase_order_item_groups",
	"purchase_order_line_aliases",
	"purchase_order_reconciliation_items",
	"purchase_order_reconciliation_sessions",
	"deletion_audits",
	"deletion_challenges",
	"approval_requests",
	"approval_reviews",
}

var rlsSharedTables = []string{
	"organizations",
	"tax_rates",
	"signing_keys",
	"org_creation_keys",
	"schema_migrations",
}

func withPoolMaxConns(t *testing.T, dsn string, maxConns int) string {
	t.Helper()
	if strings.Contains(dsn, "://") {
		parsed, err := url.Parse(dsn)
		if err != nil {
			t.Fatalf("parse dsn: %v", err)
		}
		query := parsed.Query()
		query.Set("pool_max_conns", strconv.Itoa(maxConns))
		parsed.RawQuery = query.Encode()
		return parsed.String()
	}
	return dsn + " pool_max_conns=" + strconv.Itoa(maxConns)
}

func TestRLSEnforcesStrictTwoTenantIsolation(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_isolation")
	database := handle.Store
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	ctxA := ContextWithOrg(baseCtx, orgA)
	orgB := createIsolatedOrg(t, database, "PT RLS Beta Tenant")
	if orgB == orgA {
		t.Fatal("second organization reused the first organization id")
	}
	ctxB := ContextWithOrg(baseCtx, orgB)

	if _, err := database.UpdateCompanyGeneral(ctxA, CompanyProfile{
		LegalName: "PT RLS Alpha Tenant", Address: "Alpha Address", Currency: "IDR",
	}); err != nil {
		t.Fatalf("update org A company profile: %v", err)
	}
	if _, err := database.UpdateCompanyGeneral(ctxB, CompanyProfile{
		LegalName: "PT RLS Beta Tenant", Address: "Beta Address", Currency: "IDR",
	}); err != nil {
		t.Fatalf("update org B company profile: %v", err)
	}
	userA, err := database.CreateUser(ctxA, "rls-alpha-admin@example.com", "Alpha Admin", "hash-a", "admin")
	if err != nil {
		t.Fatalf("create org A user: %v", err)
	}
	userB, err := database.CreateUser(ctxB, "rls-beta-admin@example.com", "Beta Admin", "hash-b", "admin")
	if err != nil {
		t.Fatalf("create org B user: %v", err)
	}
	clientA, err := database.CreateClient(ctxA, 90, "PT RLS Alpha Customer", "Alpha Road")
	if err != nil {
		t.Fatalf("create org A client: %v", err)
	}
	clientB, err := database.CreateClient(ctxB, 91, "PT RLS Beta Customer", "Beta Road")
	if err != nil {
		t.Fatalf("create org B client: %v", err)
	}
	quoteA := seedQuotationInOrg(t, database, ctxA, 90, "PT RLS Alpha Customer", "RLS alpha subject", 100, 1000)
	quoteB := seedQuotationInOrg(t, database, ctxB, 91, "PT RLS Beta Customer", "RLS beta subject", 200, 2000)
	if quoteA.ID == quoteB.ID || clientA.ID == clientB.ID || userA.ID == userB.ID {
		t.Fatal("seeded rows collided across organizations")
	}

	conn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect with clone app dsn: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()

	var currentUser string
	var superuser bool
	var bypassRLS bool
	if err := conn.QueryRow(baseCtx,
		"SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
	).Scan(&currentUser, &superuser, &bypassRLS); err != nil {
		t.Fatalf("read role privileges: %v", err)
	}
	if currentUser != testdb.AppRole {
		t.Fatalf("current_user = %q; want %q", currentUser, testdb.AppRole)
	}
	if superuser || bypassRLS {
		t.Fatalf("role %q superuser=%v bypassrls=%v; want both false", currentUser, superuser, bypassRLS)
	}

	schema := quoteIdentifier(handle.Schema)
	var unsetOrg string
	if err := conn.QueryRow(baseCtx,
		"SELECT COALESCE(current_setting('app.org_id', true), '')",
	).Scan(&unsetOrg); err != nil {
		t.Fatalf("read unset app.org_id: %v", err)
	}
	if unsetOrg != "" {
		t.Fatalf("initial app.org_id = %q; want empty", unsetOrg)
	}

	assertNoOrgAccess := func(step string) {
		t.Helper()
		var count int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.customers", schema)).Scan(&count); err != nil {
			t.Fatalf("%s: count customers: %v", step, err)
		}
		if count != 0 {
			t.Errorf("%s: customers visible without app.org_id = %d; want 0", step, count)
		}
		_, insertErr := conn.Exec(baseCtx, fmt.Sprintf(
			"INSERT INTO %s.customers (org_id, customer_code, legal_name) VALUES ($1, $2, $3)",
			schema), orgA, 95, "Blocked")
		if !isSQLState(t, insertErr, "42501") {
			t.Errorf("%s: insert without app.org_id error = %v; want SQLSTATE 42501", step, insertErr)
		}
	}
	assertNoOrgAccess("unset")
	if _, err := conn.Exec(baseCtx, "SELECT set_config('app.org_id', '', false)"); err != nil {
		t.Fatalf("reset app.org_id: %v", err)
	}
	assertNoOrgAccess("reset")

	if _, err := conn.Exec(baseCtx, "SELECT set_config('app.org_id', $1, false)", orgA); err != nil {
		t.Fatalf("set app.org_id to org A: %v", err)
	}

	for _, check := range []struct {
		table string
		min   int
	}{
		{"customers", 2},
		{"quotations", 1},
		{"quotation_revisions", 1},
		{"company_profile", 1},
		{"users", 1},
	} {
		var total int
		var foreign int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(
			"SELECT COUNT(*), COUNT(*) FILTER (WHERE org_id <> $1) FROM %s.%s",
			schema, check.table), orgA).Scan(&total, &foreign); err != nil {
			t.Fatalf("count %s under org A: %v", check.table, err)
		}
		if total < check.min {
			t.Errorf("org A %s rows = %d; want at least %d", check.table, total, check.min)
		}
		if foreign != 0 {
			t.Errorf("org A view of %s leaked %d foreign rows", check.table, foreign)
		}
	}

	for _, probe := range []struct {
		label string
		query string
		arg   any
	}{
		{"customer B", fmt.Sprintf("SELECT COUNT(*) FROM %s.customers WHERE id = $1", schema), clientB.ID},
		{"quotation B", fmt.Sprintf("SELECT COUNT(*) FROM %s.quotations WHERE id = $1", schema), quoteB.ID},
		{"user B", fmt.Sprintf("SELECT COUNT(*) FROM %s.users WHERE id = $1", schema), userB.ID},
	} {
		var visible int
		if err := conn.QueryRow(baseCtx, probe.query, probe.arg).Scan(&visible); err != nil {
			t.Fatalf("probe %s: %v", probe.label, err)
		}
		if visible != 0 {
			t.Errorf("org A sees %d %s row(s); want 0", visible, probe.label)
		}
	}

	tag, err := conn.Exec(baseCtx, fmt.Sprintf(
		"UPDATE %s.customers SET legal_name = 'Hijacked' WHERE id = $1", schema), clientB.ID)
	if err != nil {
		t.Fatalf("cross-org update: %v", err)
	}
	if tag.RowsAffected() != 0 {
		t.Errorf("cross-org update rows affected = %d; want 0", tag.RowsAffected())
	}
	tag, err = conn.Exec(baseCtx, fmt.Sprintf(
		"DELETE FROM %s.customers WHERE id = $1", schema), clientB.ID)
	if err != nil {
		t.Fatalf("cross-org delete: %v", err)
	}
	if tag.RowsAffected() != 0 {
		t.Errorf("cross-org delete rows affected = %d; want 0", tag.RowsAffected())
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(
		"INSERT INTO %s.customers (org_id, customer_code, legal_name) VALUES ($1, $2, $3)",
		schema), orgB, 96, "Spoofed")
	if !isSQLState(t, err, "42501") {
		t.Errorf("cross-org insert error = %v; want SQLSTATE 42501", err)
	}

	owner, err := pgx.Connect(baseCtx, handle.DSN)
	if err != nil {
		t.Fatalf("connect owner verification: %v", err)
	}
	defer func() { _ = owner.Close(baseCtx) }()
	var legalName string
	if err := owner.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT legal_name FROM %s.customers WHERE id = $1 AND org_id = $2", schema),
		clientB.ID, orgB).Scan(&legalName); err != nil {
		t.Fatalf("read org B customer as owner: %v", err)
	}
	if legalName != clientB.Name {
		t.Errorf("org B customer legal_name = %q; want %q", legalName, clientB.Name)
	}
	for _, table := range []string{"customers", "quotations", "quotation_revisions", "company_profile", "users"} {
		var count int
		if err := owner.QueryRow(baseCtx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.%s WHERE org_id = $1", schema, table), orgB).Scan(&count); err != nil {
			t.Fatalf("owner count org B %s: %v", table, err)
		}
		if count == 0 {
			t.Errorf("org B %s rows = 0 after isolation probe", table)
		}
	}
	var spoofed int
	if err := owner.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.customers WHERE org_id = $1 AND customer_code = 96", schema),
		orgB).Scan(&spoofed); err != nil {
		t.Fatalf("owner check spoofed row: %v", err)
	}
	if spoofed != 0 {
		t.Errorf("spoofed org B customer persisted = %d; want 0", spoofed)
	}
}

func TestRLSPoolDoesNotLeakOrgAcrossReuse(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_pool_reuse")
	baseCtx := context.Background()
	orgA := testOrgID(t, handle.Store)
	orgB := createIsolatedOrg(t, handle.Store, "PT RLS Pool Beta")
	if orgB == orgA {
		t.Fatal("second organization reused the first organization id")
	}
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)
	if _, err := handle.Store.CreateClient(ctxA, 92, "PT RLS Pool Alpha", "Alpha Pool Road"); err != nil {
		t.Fatalf("create org A pool client: %v", err)
	}
	if _, err := handle.Store.CreateClient(ctxB, 93, "PT RLS Pool Beta", "Beta Pool Road"); err != nil {
		t.Fatalf("create org B pool client: %v", err)
	}

	pooled, err := Open(baseCtx, Config{
		DSN:    handle.DSN,
		AppDSN: withPoolMaxConns(t, handle.AppDSN, 1),
		Schema: handle.Schema,
	})
	if err != nil {
		t.Fatalf("open single-connection runtime pool: %v", err)
	}
	t.Cleanup(pooled.Close)
	if got := pooled.pool.Config().MaxConns; got != 1 {
		t.Fatalf("runtime pool MaxConns = %d; want 1", got)
	}

	clientsA, err := pooled.ListClients(ctxA)
	if err != nil {
		t.Fatalf("list org A clients: %v", err)
	}
	if !containsClientCode(clientsA, 92) || containsClientCode(clientsA, 93) {
		t.Errorf("org A pool list = %+v; want code 92 only", clientsA)
	}
	clientsB, err := pooled.ListClients(ctxB)
	if err != nil {
		t.Fatalf("list org B clients: %v", err)
	}
	if !containsClientCode(clientsB, 93) || containsClientCode(clientsB, 92) {
		t.Errorf("org B pool list = %+v; want code 93 only", clientsB)
	}

	conn, err := pooled.pool.Acquire(baseCtx)
	if err != nil {
		t.Fatalf("acquire raw pooled connection: %v", err)
	}
	defer conn.Release()
	var currentOrg string
	if err := conn.QueryRow(baseCtx,
		"SELECT current_setting('app.org_id', true)").Scan(&currentOrg); err != nil {
		t.Fatalf("read pooled app.org_id: %v", err)
	}
	if currentOrg != "" {
		t.Errorf("pooled app.org_id after reuse = %q; want empty", currentOrg)
	}
	var count int
	if err := conn.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.customers", quoteIdentifier(handle.Schema))).Scan(&count); err != nil {
		t.Fatalf("count pooled customers without org: %v", err)
	}
	if count != 0 {
		t.Errorf("pooled connection leaked %d customer rows without app.org_id", count)
	}
}

func TestRLSSchemaCoverageAndSharedTables(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_schema_coverage")
	baseCtx := context.Background()
	conn, err := pgx.Connect(baseCtx, handle.DSN)
	if err != nil {
		t.Fatalf("connect for schema coverage: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()

	if len(rlsTenantTables) != 43 {
		t.Fatalf("tenant table list has %d entries; want 43", len(rlsTenantTables))
	}
	if len(rlsSharedTables) != 5 {
		t.Fatalf("shared table list has %d entries; want 5", len(rlsSharedTables))
	}
	droppedTenantTables := map[string]bool{"purchase_order_extractions": true}

	rows, err := conn.Query(baseCtx, `
		SELECT t.tablename, c.relrowsecurity
		FROM pg_tables t
		JOIN pg_namespace n ON n.nspname = t.schemaname
		JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = t.tablename
		WHERE t.schemaname = $1
		ORDER BY t.tablename`, handle.Schema)
	if err != nil {
		t.Fatalf("read schema tables: %v", err)
	}
	discovered := map[string]bool{}
	for rows.Next() {
		var name string
		var rls bool
		if err := rows.Scan(&name, &rls); err != nil {
			rows.Close()
			t.Fatalf("scan schema table: %v", err)
		}
		discovered[name] = rls
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		t.Fatalf("iterate schema tables: %v", err)
	}
	rows.Close()

	tenantSet := map[string]bool{}
	expectedTenantCount := 0
	for _, table := range rlsTenantTables {
		tenantSet[table] = true
		rls, ok := discovered[table]
		if !ok {
			if droppedTenantTables[table] {
				continue
			}
			t.Errorf("tenant table %s is missing from schema", table)
			continue
		}
		expectedTenantCount++
		if !rls {
			t.Errorf("tenant table %s has relrowsecurity = false; want true", table)
		}
		var policyCount int
		if err := conn.QueryRow(baseCtx, `
			SELECT COUNT(*) FROM pg_policies
			WHERE schemaname = $1 AND tablename = $2 AND policyname = 'org_isolation'`,
			handle.Schema, table).Scan(&policyCount); err != nil {
			t.Fatalf("read policy for %s: %v", table, err)
		}
		if policyCount != 1 {
			t.Errorf("tenant table %s org_isolation policies = %d; want 1", table, policyCount)
		}
	}
	sharedSet := map[string]bool{}
	for _, table := range rlsSharedTables {
		sharedSet[table] = true
		rls, ok := discovered[table]
		if !ok {
			t.Errorf("shared table %s is missing from schema", table)
			continue
		}
		if rls {
			t.Errorf("shared table %s has relrowsecurity = true; want false", table)
		}
		var policyCount int
		if err := conn.QueryRow(baseCtx, `
			SELECT COUNT(*) FROM pg_policies
			WHERE schemaname = $1 AND tablename = $2`,
			handle.Schema, table).Scan(&policyCount); err != nil {
			t.Fatalf("read policies for shared table %s: %v", table, err)
		}
		if policyCount != 0 {
			t.Errorf("shared table %s policies = %d; want 0", table, policyCount)
		}
	}
	qualifiedKeys := quoteIdentifier(handle.Schema) + ".org_creation_keys"
	for _, privilege := range []string{"SELECT", "INSERT", "UPDATE", "DELETE"} {
		var allowed bool
		if err := conn.QueryRow(baseCtx, `
			SELECT has_table_privilege($3::name, $1::text, $2::text)`,
			qualifiedKeys, privilege, testdb.AppRole).Scan(&allowed); err != nil {
			t.Fatalf("check runtime role %s privilege on org_creation_keys: %v", privilege, err)
		}
		if allowed {
			t.Errorf("runtime role has %s privilege on org_creation_keys; want none", privilege)
		}
	}
	qualifiedKeysSeq := quoteIdentifier(handle.Schema) + ".org_creation_keys_id_seq"
	for _, privilege := range []string{"USAGE", "SELECT"} {
		var allowed bool
		if err := conn.QueryRow(baseCtx, `
			SELECT has_sequence_privilege($3::name, $1::text, $2::text)`,
			qualifiedKeysSeq, privilege, testdb.AppRole).Scan(&allowed); err != nil {
			t.Fatalf("check runtime role %s privilege on org_creation_keys_id_seq: %v", privilege, err)
		}
		if allowed {
			t.Errorf("runtime role has %s privilege on org_creation_keys_id_seq; want none", privilege)
		}
	}
	for name := range discovered {
		if !tenantSet[name] && !sharedSet[name] {
			t.Errorf("unclassified table %s in schema %s", name, handle.Schema)
		}
	}
	if len(discovered) != expectedTenantCount+len(rlsSharedTables) {
		t.Errorf("schema table count = %d; want %d classified tables",
			len(discovered), expectedTenantCount+len(rlsSharedTables))
	}
}

func TestMigration060IsIdempotent(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_migration_060_idempotent")
	migrations, err := loadMigrations(handle.Schema)
	if err != nil {
		t.Fatalf("load migrations: %v", err)
	}
	var statement string
	for _, migration := range migrations {
		if migration.version == 60 {
			statement = migration.sql
		}
	}
	if statement == "" {
		t.Fatal("migration 060 is missing")
	}
	baseCtx := context.Background()
	if err := handle.Store.withOwnerConn(baseCtx, func(conn *pgx.Conn) error {
		tx, err := conn.Begin(baseCtx)
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback(baseCtx) }()
		schema := quoteIdentifier(handle.Schema)
		if _, err := tx.Exec(baseCtx, fmt.Sprintf(
			"DROP TABLE IF EXISTS %s.org_creation_keys", schema)); err != nil {
			return err
		}
		if _, err := tx.Exec(baseCtx, fmt.Sprintf(
			"DROP TABLE IF EXISTS %s.approval_reviews", schema)); err != nil {
			return err
		}
		if _, err := tx.Exec(baseCtx, fmt.Sprintf(
			"DROP TABLE IF EXISTS %s.approval_requests", schema)); err != nil {
			return err
		}
		if _, err := tx.Exec(baseCtx, fmt.Sprintf(
			"DROP TABLE IF EXISTS %s.team_members", schema)); err != nil {
			return err
		}
		if _, err := tx.Exec(baseCtx, fmt.Sprintf(
			"DROP TABLE IF EXISTS %s.teams", schema)); err != nil {
			return err
		}
		_, err = tx.Exec(baseCtx, statement)
		return err
	}); err != nil {
		t.Fatalf("re-execute migration 060: %v", err)
	}
}

func TestVerifyRuntimeRLSRejectsPrivilegedRole(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_rejects_privileged_role")
	baseCtx := context.Background()
	ownerConn, err := pgx.Connect(baseCtx, handle.DSN)
	if err != nil {
		t.Fatalf("connect owner for role precondition: %v", err)
	}
	defer func() { _ = ownerConn.Close(baseCtx) }()
	var currentUser string
	if err := ownerConn.QueryRow(baseCtx, "SELECT current_user").Scan(&currentUser); err != nil {
		t.Fatalf("read owner current_user: %v", err)
	}

	rejected, err := Open(baseCtx, Config{
		DSN:    handle.DSN,
		AppDSN: handle.DSN,
		Schema: handle.Schema,
	})
	if err == nil {
		if rejected != nil {
			rejected.Close()
		}
		t.Fatal("Open accepted a privileged/owner runtime DSN without an application role")
	}
	if !strings.Contains(err.Error(), "must not") {
		t.Errorf("Open error = %q; want runtime role privilege refusal", err)
	}
	if !strings.Contains(err.Error(), currentUser) {
		t.Errorf("Open error = %q; want it to name role %q", err, currentUser)
	}
}

func TestResetConnOrgClearsOrgWithoutPrepareConn(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_after_release_hook")
	baseCtx := context.Background()
	conn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect as app role: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()
	orgA := testOrgID(t, handle.Store)
	if _, err := conn.Exec(baseCtx, "SELECT set_config('app.org_id', $1, false)", orgA); err != nil {
		t.Fatalf("set app.org_id: %v", err)
	}
	if err := resetConnOrg(baseCtx, conn, ""); err != nil {
		t.Fatalf("reset connection org: %v", err)
	}
	var currentOrg string
	if err := conn.QueryRow(baseCtx,
		"SELECT COALESCE(current_setting('app.org_id', true), '')").Scan(&currentOrg); err != nil {
		t.Fatalf("read app.org_id: %v", err)
	}
	if currentOrg != "" {
		t.Errorf("app.org_id after reset = %q; want empty", currentOrg)
	}
}

func TestOpenRejectsMalformedOrgUUID(t *testing.T) {
	clone := testdb.Acquire(t, testDSN(t), "vera_rls_malformed_org_uuid", migrateTestDatabase)
	baseCtx := context.Background()
	database, err := Open(baseCtx, Config{
		DSN:    clone.DSN,
		AppDSN: clone.AppDSN,
		Schema: clone.Schema,
	})
	if err != nil {
		t.Fatalf("open runtime store: %v", err)
	}
	t.Cleanup(database.Close)
	if _, err := database.ListClients(ContextWithOrg(baseCtx, "not-a-uuid")); err == nil {
		t.Fatal("malformed org UUID query succeeded; want error")
	} else if !strings.Contains(err.Error(), "invalid org id") {
		t.Errorf("malformed org UUID error = %q; want invalid org id", err)
	}
	if _, err := database.ListClients(ContextWithOrg(baseCtx, testOrgID(t, database))); err != nil {
		t.Fatalf("valid org query after malformed UUID: %v", err)
	}
}

func TestRLSSecurityDefinerFunctionsAreRevokedFromPublic(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_public_execute")
	baseCtx := context.Background()
	conn, err := pgx.Connect(baseCtx, handle.DSN)
	if err != nil {
		t.Fatalf("connect owner for function inspection: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()
	functions := []string{
		"org_id_for_login_email",
		"org_id_for_session_token",
		"org_id_for_invite_token",
		"org_id_for_verification_short_id",
		"foreign_linked_po_count",
	}
	for _, name := range functions {
		var found bool
		var publicExecute bool
		if err := conn.QueryRow(baseCtx, `
			SELECT COUNT(*) > 0,
			       COALESCE(bool_or(has_function_privilege('public', p.oid, 'EXECUTE')), false)
			FROM pg_proc p
			JOIN pg_namespace n ON n.oid = p.pronamespace
			WHERE n.nspname = $1 AND p.proname = $2 AND p.prosecdef`,
			handle.Schema, name).Scan(&found, &publicExecute); err != nil {
			t.Fatalf("inspect function %s: %v", name, err)
		}
		if !found {
			t.Errorf("security definer function %s.%s is missing", handle.Schema, name)
		}
		if publicExecute {
			t.Errorf("PUBLIC can execute %s.%s", handle.Schema, name)
		}
	}
	for _, name := range []string{"delete_stale_sessions", "total_user_count"} {
		var count int
		if err := conn.QueryRow(baseCtx, `
			SELECT COUNT(*)
			FROM pg_proc p
			JOIN pg_namespace n ON n.oid = p.pronamespace
			WHERE n.nspname = $1 AND p.proname = $2`,
			handle.Schema, name).Scan(&count); err != nil {
			t.Fatalf("inspect removed function %s: %v", name, err)
		}
		if count != 0 {
			t.Errorf("function %s.%s still exists", handle.Schema, name)
		}
	}
}

func TestRLSMigrateReappliesSecurityDefinerPublicRevocation(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_restore_public_revoke")
	baseCtx := context.Background()
	ownerConn, err := pgx.Connect(baseCtx, handle.DSN)
	if err != nil {
		t.Fatalf("connect owner for public grant: %v", err)
	}
	defer func() { _ = ownerConn.Close(baseCtx) }()
	functions := []struct {
		name      string
		signature string
	}{
		{"org_id_for_login_email", "org_id_for_login_email(text)"},
		{"org_id_for_session_token", "org_id_for_session_token(text)"},
		{"org_id_for_invite_token", "org_id_for_invite_token(text)"},
		{"org_id_for_verification_short_id", "org_id_for_verification_short_id(text)"},
		{"foreign_linked_po_count", "foreign_linked_po_count(bigint)"},
	}
	checkPrivilege := func(name string) (bool, bool) {
		t.Helper()
		var found bool
		var publicExecute bool
		var appExecute bool
		if err := ownerConn.QueryRow(baseCtx, `
			SELECT COUNT(*) > 0,
			       COALESCE(bool_or(has_function_privilege('public', p.oid, 'EXECUTE')), false),
			       COALESCE(bool_or(has_function_privilege($3::name, p.oid, 'EXECUTE')), false)
			FROM pg_proc p
			JOIN pg_namespace n ON n.oid = p.pronamespace
			WHERE n.nspname = $1 AND p.proname = $2 AND p.prosecdef`,
			handle.Schema, name, testdb.AppRole).Scan(&found, &publicExecute, &appExecute); err != nil {
			t.Fatalf("inspect function privileges for %s: %v", name, err)
		}
		if !found {
			t.Fatalf("security definer function %s.%s is missing", handle.Schema, name)
		}
		return publicExecute, appExecute
	}
	schema := quoteIdentifier(handle.Schema)
	for _, fn := range functions {
		if _, err := ownerConn.Exec(baseCtx, fmt.Sprintf(
			"GRANT EXECUTE ON FUNCTION %s.%s TO PUBLIC", schema, fn.signature)); err != nil {
			t.Fatalf("grant public execute on %s: %v", fn.signature, err)
		}
		publicExecute, _ := checkPrivilege(fn.name)
		if !publicExecute {
			t.Fatalf("public execute on %s was not granted", fn.signature)
		}
	}
	replay := &Store{config: Config{
		DSN:    handle.DSN,
		AppDSN: handle.AppDSN,
		Schema: handle.Schema,
	}}
	if err := replay.Migrate(baseCtx); err != nil {
		t.Fatalf("replay migration grants: %v", err)
	}
	for _, fn := range functions {
		publicExecute, appExecute := checkPrivilege(fn.name)
		if publicExecute {
			t.Errorf("PUBLIC can execute %s.%s after Migrate", handle.Schema, fn.name)
		}
		if !appExecute {
			t.Errorf("%s cannot execute %s.%s after Migrate", testdb.AppRole, handle.Schema, fn.name)
		}
	}
}

func TestForeignLinkedPOCountIsIsolatedToCurrentOrganization(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_foreign_linked_po")
	database := handle.Store
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := insertOrganization(t, database, "PT RLS Foreign Linked Beta")
	ctxB := ContextWithOrg(baseCtx, orgB)
	quoteB := seedQuotationInOrg(t, database, ctxB, 91, "PT RLS Foreign Linked Customer",
		"RLS foreign linked subject", 100, 200)
	userB, err := database.CreateUser(ctxB, "rls-foreign-linked-admin@example.com",
		"Beta Linked Admin", "hash-b", "admin")
	if err != nil {
		t.Fatalf("create org B user: %v", err)
	}
	insertSavedTenantPO(t, database, orgB, quoteB, userB.ID, 200, "PO-RLS-FOREIGN-1", "2026-03-10")
	owner := ownerPool(t, database)
	schema := quoteIdentifier(handle.Schema)
	var linked int
	if err := owner.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.purchase_orders WHERE quotation_id = $1 AND org_id = $2",
		schema), quoteB.ID, orgB).Scan(&linked); err != nil {
		t.Fatalf("count linked POs in org B: %v", err)
	}
	if linked != 1 {
		t.Fatalf("org B linked POs = %d; want 1", linked)
	}
	conn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect as app role: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()
	if _, err := conn.Exec(baseCtx, "SELECT set_config('app.org_id', $1, false)", orgA); err != nil {
		t.Fatalf("set app.org_id to org A: %v", err)
	}
	var count int64
	if err := conn.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT %s.foreign_linked_po_count($1)", schema), quoteB.ID).Scan(&count); err != nil {
		t.Fatalf("call foreign_linked_po_count: %v", err)
	}
	if count != 0 {
		t.Errorf("foreign_linked_po_count(org B quotation) = %d; want 0", count)
	}
}

func createTempLoginRole(t *testing.T, dsn, role string) string {
	t.Helper()
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect to create role %s: %v", role, err)
	}
	defer func() { _ = conn.Close(ctx) }()
	quoted := quoteIdentifier(role)
	if _, err := conn.Exec(ctx, "DROP ROLE IF EXISTS "+quoted); err != nil {
		t.Fatalf("drop stale role %s: %v", role, err)
	}
	if _, err := conn.Exec(ctx, fmt.Sprintf(
		"CREATE ROLE %s LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'veratest'",
		quoted)); err != nil {
		t.Fatalf("create temp role %s: %v", role, err)
	}
	t.Cleanup(func() {
		cleanupCtx := context.Background()
		cleanupConn, err := pgx.Connect(cleanupCtx, dsn)
		if err != nil {
			t.Errorf("connect to clean up role %s: %v", role, err)
			return
		}
		defer func() { _ = cleanupConn.Close(cleanupCtx) }()
		if _, err := cleanupConn.Exec(cleanupCtx, "DROP OWNED BY "+quoted); err != nil {
			t.Errorf("drop objects owned by role %s: %v", role, err)
		}
		if _, err := cleanupConn.Exec(cleanupCtx, "DROP ROLE IF EXISTS "+quoted); err != nil {
			t.Errorf("drop temp role %s: %v", role, err)
		}
	})
	appDSN, err := testdb.AppDSNFor(dsn, role, "veratest")
	if err != nil {
		t.Fatalf("build app DSN for role %s: %v", role, err)
	}
	return appDSN
}

func TestVerifyRuntimeRLSRejectsPrivilegedSessionUserWithAppRole(t *testing.T) {
	clone := testdb.Acquire(t, testDSN(t), "vera_rls_privileged_session_user", migrateTestDatabase)
	baseCtx := context.Background()
	ownerConn, err := pgx.Connect(baseCtx, clone.DSN)
	if err != nil {
		t.Fatalf("connect owner for role inspection: %v", err)
	}
	defer func() { _ = ownerConn.Close(baseCtx) }()
	var currentUser string
	if err := ownerConn.QueryRow(baseCtx, "SELECT current_user").Scan(&currentUser); err != nil {
		t.Fatalf("read owner current_user: %v", err)
	}
	rejected, err := Open(baseCtx, Config{
		DSN:     clone.DSN,
		AppRole: testdb.AppRole,
		Schema:  clone.Schema,
	})
	if err == nil {
		if rejected != nil {
			rejected.Close()
		}
		t.Fatal("Open accepted a privileged session_user when AppRole was set")
	}
	if !strings.Contains(err.Error(), "must not") || !strings.Contains(err.Error(), currentUser) {
		t.Errorf("Open error = %q; want refusal naming session user %q", err, currentUser)
	}
}

func TestVerifyRuntimeRLSRejectsOwnerRoleMembership(t *testing.T) {
	clone := testdb.Acquire(t, testDSN(t), "vera_rls_owner_membership", migrateTestDatabase)
	baseCtx := context.Background()
	ownerConn, err := pgx.Connect(baseCtx, clone.DSN)
	if err != nil {
		t.Fatalf("connect owner for membership setup: %v", err)
	}
	defer func() { _ = ownerConn.Close(baseCtx) }()
	var ownerRole string
	if err := ownerConn.QueryRow(baseCtx, "SELECT current_user").Scan(&ownerRole); err != nil {
		t.Fatalf("read owner current_user: %v", err)
	}
	role := "vera_rls_tmp_owner_member"
	appDSN := createTempLoginRole(t, clone.DSN, role)
	if _, err := ownerConn.Exec(baseCtx, fmt.Sprintf(
		"GRANT %s TO %s", quoteIdentifier(ownerRole), quoteIdentifier(role))); err != nil {
		t.Fatalf("grant owner role to temp role: %v", err)
	}
	rejected, err := Open(baseCtx, Config{
		DSN:    clone.DSN,
		AppDSN: appDSN,
		Schema: clone.Schema,
	})
	if err == nil {
		if rejected != nil {
			rejected.Close()
		}
		t.Fatal("Open accepted a runtime role that is a member of the table owner")
	}
	if !strings.Contains(err.Error(), "must not") || !strings.Contains(err.Error(), role) {
		t.Errorf("Open error = %q; want refusal naming role %q", err, role)
	}
}

func TestVerifyRuntimeRLSRejectsOwnerRoleSetMembership(t *testing.T) {
	clone := testdb.Acquire(t, testDSN(t), "vera_rls_owner_set_membership", migrateTestDatabase)
	baseCtx := context.Background()
	ownerConn, err := pgx.Connect(baseCtx, clone.DSN)
	if err != nil {
		t.Fatalf("connect owner for membership setup: %v", err)
	}
	defer func() { _ = ownerConn.Close(baseCtx) }()
	var ownerRole string
	if err := ownerConn.QueryRow(baseCtx, "SELECT current_user").Scan(&ownerRole); err != nil {
		t.Fatalf("read owner current_user: %v", err)
	}
	role := "vera_rls_tmp_owner_set_member"
	appDSN := createTempLoginRole(t, clone.DSN, role)
	quotedOwner := quoteIdentifier(ownerRole)
	quotedRole := quoteIdentifier(role)
	if _, err := ownerConn.Exec(baseCtx, "ALTER ROLE "+quotedRole+" NOINHERIT"); err != nil {
		t.Fatalf("set temp role noinherit: %v", err)
	}
	var versionNum int
	if err := ownerConn.QueryRow(baseCtx,
		"SELECT current_setting('server_version_num')::int").Scan(&versionNum); err != nil {
		t.Fatalf("read server version: %v", err)
	}
	grantSQL := fmt.Sprintf("GRANT %s TO %s", quotedOwner, quotedRole)
	if versionNum >= 160000 {
		grantSQL = fmt.Sprintf("GRANT %s TO %s WITH INHERIT FALSE, SET TRUE", quotedOwner, quotedRole)
	}
	if _, err := ownerConn.Exec(baseCtx, grantSQL); err != nil {
		t.Fatalf("grant owner role to temp role: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx := context.Background()
		cleanupConn, err := pgx.Connect(cleanupCtx, clone.DSN)
		if err != nil {
			t.Errorf("connect to revoke role membership: %v", err)
			return
		}
		defer func() { _ = cleanupConn.Close(cleanupCtx) }()
		if _, err := cleanupConn.Exec(cleanupCtx, fmt.Sprintf(
			"REVOKE %s FROM %s", quotedOwner, quotedRole)); err != nil {
			t.Errorf("revoke owner role from temp role: %v", err)
		}
	})
	rejected, err := Open(baseCtx, Config{
		DSN:    clone.DSN,
		AppDSN: appDSN,
		Schema: clone.Schema,
	})
	if err == nil {
		if rejected != nil {
			rejected.Close()
		}
		t.Fatal("Open accepted a runtime role with SET membership in the owner role")
	}
	if !strings.Contains(err.Error(), "must not") || !strings.Contains(err.Error(), role) {
		t.Errorf("Open error = %q; want refusal naming role %q", err, role)
	}
}

func TestVerifyRuntimeRLSRejectsNonQuotationsTableOwner(t *testing.T) {
	clone := testdb.Acquire(t, testDSN(t), "vera_rls_table_owner", migrateTestDatabase)
	baseCtx := context.Background()
	ownerConn, err := pgx.Connect(baseCtx, clone.DSN)
	if err != nil {
		t.Fatalf("connect owner for table setup: %v", err)
	}
	defer func() { _ = ownerConn.Close(baseCtx) }()
	role := "vera_rls_tmp_table_owner"
	appDSN := createTempLoginRole(t, clone.DSN, role)
	qualified := quoteIdentifier(clone.Schema) + "." + quoteIdentifier("vera_rls_tmp_owned_table")
	if _, err := ownerConn.Exec(baseCtx, "CREATE TABLE "+qualified+" (id INTEGER)"); err != nil {
		t.Fatalf("create temp table: %v", err)
	}
	if _, err := ownerConn.Exec(baseCtx, "ALTER TABLE "+qualified+" OWNER TO "+quoteIdentifier(role)); err != nil {
		t.Fatalf("assign temp table owner: %v", err)
	}
	rejected, err := Open(baseCtx, Config{
		DSN:    clone.DSN,
		AppDSN: appDSN,
		Schema: clone.Schema,
	})
	if err == nil {
		if rejected != nil {
			rejected.Close()
		}
		t.Fatal("Open accepted a runtime role that owns a table in the schema")
	}
	if !strings.Contains(err.Error(), "must not") || !strings.Contains(err.Error(), role) {
		t.Errorf("Open error = %q; want refusal naming role %q", err, role)
	}
}

func TestVerifyRuntimeRLSRejectsSchemaOwner(t *testing.T) {
	clone := testdb.Acquire(t, testDSN(t), "vera_rls_schema_owner", migrateTestDatabase)
	baseCtx := context.Background()
	ownerConn, err := pgx.Connect(baseCtx, clone.DSN)
	if err != nil {
		t.Fatalf("connect owner for schema setup: %v", err)
	}
	defer func() { _ = ownerConn.Close(baseCtx) }()
	role := "vera_rls_tmp_schema_owner"
	appDSN := createTempLoginRole(t, clone.DSN, role)
	throwaway := "vera_rls_tmp_schema"
	quotedThrowaway := quoteIdentifier(throwaway)
	if _, err := ownerConn.Exec(baseCtx, "DROP SCHEMA IF EXISTS "+quotedThrowaway+" CASCADE"); err != nil {
		t.Fatalf("drop stale throwaway schema: %v", err)
	}
	if _, err := ownerConn.Exec(baseCtx, fmt.Sprintf(
		"CREATE SCHEMA %s AUTHORIZATION %s", quotedThrowaway, quoteIdentifier(role))); err != nil {
		t.Fatalf("create throwaway schema: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx := context.Background()
		cleanupConn, err := pgx.Connect(cleanupCtx, clone.DSN)
		if err != nil {
			t.Errorf("connect to clean up throwaway schema: %v", err)
			return
		}
		defer func() { _ = cleanupConn.Close(cleanupCtx) }()
		if _, err := cleanupConn.Exec(cleanupCtx, "DROP SCHEMA IF EXISTS "+quotedThrowaway+" CASCADE"); err != nil {
			t.Errorf("drop throwaway schema: %v", err)
		}
	})
	pool, err := pgxpool.New(baseCtx, appDSN)
	if err != nil {
		t.Fatalf("open runtime pool for schema owner: %v", err)
	}
	t.Cleanup(pool.Close)
	database := &Store{pool: pool, config: Config{
		DSN:    clone.DSN,
		AppDSN: appDSN,
		Schema: throwaway,
	}}
	err = database.verifyRuntimeRLS(baseCtx)
	if err == nil {
		t.Fatal("verifyRuntimeRLS accepted a runtime role that owns the schema")
	}
	if !strings.Contains(err.Error(), "must not") || !strings.Contains(err.Error(), role) {
		t.Errorf("verifyRuntimeRLS error = %q; want refusal naming role %q", err, role)
	}
}

func TestRLSAppRoleDeniedSharedTableWrites(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_shared_table_denial")
	baseCtx := context.Background()
	conn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect as app role: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()
	schema := quoteIdentifier(handle.Schema)
	var count int
	err = conn.QueryRow(baseCtx, "SELECT COUNT(*) FROM "+schema+".schema_migrations").Scan(&count)
	if !isSQLState(t, err, "42501") {
		t.Errorf("schema_migrations select error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, "UPDATE "+schema+".organizations SET name = 'Tampered'")
	if !isSQLState(t, err, "42501") {
		t.Errorf("organizations update error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, "DELETE FROM "+schema+".signing_keys")
	if !isSQLState(t, err, "42501") {
		t.Errorf("signing_keys delete error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, "UPDATE "+schema+".tax_rates SET rate_bps = 0")
	if !isSQLState(t, err, "42501") {
		t.Errorf("tax_rates update error = %v; want SQLSTATE 42501", err)
	}
	err = conn.QueryRow(baseCtx, "SELECT COUNT(*) FROM "+schema+".org_creation_keys").Scan(&count)
	if !isSQLState(t, err, "42501") {
		t.Errorf("org_creation_keys select error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, "UPDATE "+schema+".org_creation_keys SET label = 'Tampered'")
	if !isSQLState(t, err, "42501") {
		t.Errorf("org_creation_keys update error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, "DELETE FROM "+schema+".org_creation_keys")
	if !isSQLState(t, err, "42501") {
		t.Errorf("org_creation_keys delete error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(
		"INSERT INTO %s.org_creation_keys (key_hash, key_prefix, expires_at) VALUES ('hash', 'vck_', NOW())",
		schema))
	if !isSQLState(t, err, "42501") {
		t.Errorf("org_creation_keys insert error = %v; want SQLSTATE 42501", err)
	}
}

func TestAppDSNOnlyResetSchemaAndMigrateReplaysGrants(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_reset_schema_grants")
	baseCtx := context.Background()
	if err := handle.Store.ResetSchema(baseCtx); err != nil {
		t.Fatalf("reset schema: %v", err)
	}
	if err := handle.Store.Migrate(baseCtx); err != nil {
		t.Fatalf("migrate after reset: %v", err)
	}
	ctx := testOrgCtx(t, handle.Store)
	profile, err := handle.Store.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("org-scoped query after migrate: %v", err)
	}
	if profile.LegalName == "" {
		t.Error("company profile legal name is empty after migrate")
	}
}

func TestRLSDirectResetRoleCannotEscalate(t *testing.T) {
	handle := openTestDatabase(t, "vera_rls_direct_reset_role")
	baseCtx := context.Background()
	conn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect as app role: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()
	if _, err := conn.Exec(baseCtx, "RESET ROLE"); err != nil {
		t.Fatalf("reset role: %v", err)
	}
	var currentUser string
	var sessionUser string
	if err := conn.QueryRow(baseCtx, "SELECT current_user, session_user").Scan(&currentUser, &sessionUser); err != nil {
		t.Fatalf("read role identity: %v", err)
	}
	if currentUser != testdb.AppRole {
		t.Errorf("current_user after RESET ROLE = %q; want %q", currentUser, testdb.AppRole)
	}
	if sessionUser != testdb.AppRole {
		t.Errorf("session_user after RESET ROLE = %q; want %q", sessionUser, testdb.AppRole)
	}
	var count int
	if err := conn.QueryRow(baseCtx,
		"SELECT COUNT(*) FROM "+quoteIdentifier(handle.Schema)+".customers").Scan(&count); err != nil {
		t.Fatalf("count customers without app.org_id: %v", err)
	}
	if count != 0 {
		t.Errorf("customers visible without app.org_id = %d; want 0", count)
	}
}
