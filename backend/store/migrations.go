package store

import (
	"context"
	"embed"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

type migration struct {
	name    string
	sql     string
	version int
}

func quoteIdentifier(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
}

func loadMigrations(schema string) ([]migration, error) {
	entries, err := migrationFiles.ReadDir("migrations")
	if err != nil {
		return nil, fmt.Errorf("read embedded Postgres migrations: %w", err)
	}

	migrations := make([]migration, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		parts := strings.SplitN(entry.Name(), "_", 2)
		if len(parts) != 2 {
			return nil, fmt.Errorf("invalid migration filename %q", entry.Name())
		}
		version, err := strconv.Atoi(parts[0])
		if err != nil || version < 1 {
			return nil, fmt.Errorf("invalid migration version in %q", entry.Name())
		}
		contents, err := migrationFiles.ReadFile("migrations/" + entry.Name())
		if err != nil {
			return nil, fmt.Errorf("read migration %q: %w", entry.Name(), err)
		}
		migrations = append(migrations, migration{
			version: version,
			name:    entry.Name(),
			sql:     strings.ReplaceAll(string(contents), "{{schema}}", quoteIdentifier(schema)),
		})
	}

	sort.Slice(migrations, func(i, j int) bool { return migrations[i].version < migrations[j].version })
	return migrations, nil
}

type migrationExecutor interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	BeginTx(ctx context.Context, txOptions pgx.TxOptions) (pgx.Tx, error)
}

func (s *Store) Migrate(ctx context.Context) error {
	if s.config.AppDSN != "" || s.config.AppRole != "" {
		return s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
			if err := s.migrateWith(ctx, conn); err != nil {
				return err
			}
			return s.grantAppRolePrivileges(ctx, conn)
		})
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	return s.migrateWith(ctx, pool)
}

func runtimeGrantRole(config Config) (string, error) {
	if config.AppRole != "" {
		if !schemaPattern.MatchString(config.AppRole) {
			return "", fmt.Errorf(
				"invalid VERA_POSTGRES_APP_ROLE %q: use lowercase letters, digits, and underscores only", config.AppRole)
		}
		return config.AppRole, nil
	}
	if config.AppDSN != "" {
		parsed, err := pgx.ParseConfig(config.AppDSN)
		if err != nil {
			return "", fmt.Errorf("parse Postgres app DSN: %w", err)
		}
		role := strings.TrimSpace(parsed.User)
		if role == "" {
			return "", fmt.Errorf("VERA_POSTGRES_APP_DSN must include a login role")
		}
		if !schemaPattern.MatchString(role) {
			return "", fmt.Errorf(
				"invalid runtime role %q in VERA_POSTGRES_APP_DSN: use lowercase letters, digits, and underscores only", role)
		}
		return role, nil
	}
	return "", nil
}

func (s *Store) grantAppRolePrivileges(ctx context.Context, conn *pgx.Conn) error {
	role, err := runtimeGrantRole(s.config)
	if err != nil {
		return err
	}
	if role == "" {
		return nil
	}
	return grantRuntimePrivileges(ctx, conn, s.config.Schema, role)
}

var runtimeAllowedFunctions = []string{
	"current_org_uuid()",
	"org_id_for_login_email(text)",
	"org_id_for_session_token(text)",
	"org_id_for_invite_token(text)",
	"org_id_for_verification_short_id(text)",
	"foreign_linked_po_count(bigint)",
}

var runtimeRevokedFunctions = []string{
	"delete_stale_sessions(timestamptz)",
	"total_user_count()",
}

var runtimePublicRevokedFunctions = map[string]bool{
	"org_id_for_login_email(text)":           true,
	"org_id_for_session_token(text)":         true,
	"org_id_for_invite_token(text)":          true,
	"org_id_for_verification_short_id(text)": true,
	"foreign_linked_po_count(bigint)":        true,
}

func grantRuntimePrivileges(ctx context.Context, conn *pgx.Conn, schema, role string) error {
	quotedSchema := quoteIdentifier(schema)
	quotedRole := quoteIdentifier(role)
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
			return fmt.Errorf("grant runtime role privileges: %w", err)
		}
	}
	orgCreationKeysExists, err := runtimeTableExists(ctx, conn, schema, "org_creation_keys")
	if err != nil {
		return err
	}
	if orgCreationKeysExists {
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"REVOKE ALL ON TABLE %s.%s FROM %s",
			quotedSchema, quoteIdentifier("org_creation_keys"), quotedRole)); err != nil {
			return fmt.Errorf("revoke runtime privileges on org_creation_keys: %w", err)
		}
	}
	rows, err := conn.Query(ctx, `
		SELECT tablename
		FROM pg_tables
		WHERE schemaname = $1
		  AND tablename NOT IN ('schema_migrations', 'organizations', 'tax_rates', 'signing_keys', 'org_creation_keys')
		ORDER BY tablename`, schema)
	if err != nil {
		return fmt.Errorf("list runtime tables in schema %s: %w", schema, err)
	}
	var tables []string
	for rows.Next() {
		var table string
		if err := rows.Scan(&table); err != nil {
			rows.Close()
			return fmt.Errorf("read runtime table in schema %s: %w", schema, err)
		}
		tables = append(tables, table)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("list runtime tables in schema %s: %w", schema, err)
	}
	rows.Close()
	for _, table := range tables {
		quotedTable := quotedSchema + "." + quoteIdentifier(table)
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"REVOKE ALL ON TABLE %s FROM %s", quotedTable, quotedRole)); err != nil {
			return fmt.Errorf("revoke runtime privileges on %s: %w", table, err)
		}
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s TO %s", quotedTable, quotedRole)); err != nil {
			return fmt.Errorf("grant runtime privileges on %s: %w", table, err)
		}
	}
	if _, err := conn.Exec(ctx, fmt.Sprintf(
		"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %s TO %s", quotedSchema, quotedRole)); err != nil {
		return fmt.Errorf("grant runtime sequence privileges: %w", err)
	}
	orgCreationKeysSeqExists, err := runtimeTableExists(ctx, conn, schema, "org_creation_keys_id_seq")
	if err != nil {
		return err
	}
	if orgCreationKeysSeqExists {
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"REVOKE ALL ON SEQUENCE %s.%s FROM %s",
			quotedSchema, quoteIdentifier("org_creation_keys_id_seq"), quotedRole)); err != nil {
			return fmt.Errorf("revoke runtime privileges on org_creation_keys_id_seq: %w", err)
		}
	}
	if _, err := conn.Exec(ctx, fmt.Sprintf(
		"REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA %s FROM %s", quotedSchema, quotedRole)); err != nil {
		return fmt.Errorf("revoke runtime function privileges: %w", err)
	}
	for _, signature := range runtimeAllowedFunctions {
		exists, err := runtimeFunctionExists(ctx, conn, schema, signature)
		if err != nil {
			return err
		}
		if !exists {
			continue
		}
		if runtimePublicRevokedFunctions[signature] {
			if _, err := conn.Exec(ctx, fmt.Sprintf(
				"REVOKE ALL ON FUNCTION %s.%s FROM PUBLIC", quotedSchema, signature)); err != nil {
				return fmt.Errorf("revoke public execute on %s: %w", signature, err)
			}
		}
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"GRANT EXECUTE ON FUNCTION %s.%s TO %s", quotedSchema, signature, quotedRole)); err != nil {
			return fmt.Errorf("grant runtime execute on %s: %w", signature, err)
		}
	}
	for _, signature := range runtimeRevokedFunctions {
		exists, err := runtimeFunctionExists(ctx, conn, schema, signature)
		if err != nil {
			return err
		}
		if !exists {
			continue
		}
		if _, err := conn.Exec(ctx, fmt.Sprintf(
			"REVOKE EXECUTE ON FUNCTION %s.%s FROM %s", quotedSchema, signature, quotedRole)); err != nil {
			return fmt.Errorf("revoke runtime execute on %s: %w", signature, err)
		}
	}
	return nil
}

func runtimeFunctionExists(ctx context.Context, conn *pgx.Conn, schema, signature string) (bool, error) {
	var exists bool
	if err := conn.QueryRow(ctx,
		"SELECT to_regprocedure(format('%I.%s', $1::text, $2::text)) IS NOT NULL",
		schema, signature).Scan(&exists); err != nil {
		return false, fmt.Errorf("check runtime function %s: %w", signature, err)
	}
	return exists, nil
}

func runtimeTableExists(ctx context.Context, conn *pgx.Conn, schema, table string) (bool, error) {
	var exists bool
	if err := conn.QueryRow(ctx,
		"SELECT to_regclass(format('%I.%I', $1::text, $2::text)) IS NOT NULL",
		schema, table).Scan(&exists); err != nil {
		return false, fmt.Errorf("check runtime table %s: %w", table, err)
	}
	return exists, nil
}

func (s *Store) migrateWith(ctx context.Context, db migrationExecutor) error {
	schema := s.configSchema()
	if _, err := db.Exec(ctx, "CREATE SCHEMA IF NOT EXISTS "+schema); err != nil {
		return fmt.Errorf("create Postgres schema %s: %w", s.config.Schema, err)
	}
	if _, err := db.Exec(ctx, fmt.Sprintf(`
		CREATE TABLE IF NOT EXISTS %s.schema_migrations (
			version INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, schema)); err != nil {
		return fmt.Errorf("create migration table: %w", err)
	}

	migrations, err := loadMigrations(s.config.Schema)
	if err != nil {
		return err
	}
	for _, migration := range migrations {
		var applied bool
		err := db.QueryRow(ctx, fmt.Sprintf(
			"SELECT EXISTS (SELECT 1 FROM %s.schema_migrations WHERE version = $1)",
			schema,
		), migration.version).Scan(&applied)
		if err != nil {
			return fmt.Errorf("check migration %d: %w", migration.version, err)
		}
		if applied {
			continue
		}

		tx, err := db.BeginTx(ctx, pgx.TxOptions{})
		if err != nil {
			return fmt.Errorf("begin migration %d: %w", migration.version, err)
		}
		if _, err := tx.Exec(ctx, migration.sql); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("apply migration %d (%s): %w", migration.version, migration.name, err)
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(
			"INSERT INTO %s.schema_migrations (version, name) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING",
			schema,
		), migration.version, migration.name); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("record migration %d: %w", migration.version, err)
		}
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit migration %d: %w", migration.version, err)
		}
	}

	return nil
}
