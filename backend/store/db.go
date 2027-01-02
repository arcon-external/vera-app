package store

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	pool   *pgxpool.Pool
	config Config
}

func Open(ctx context.Context, config Config) (*Store, error) {
	if config.AppRole != "" && !schemaPattern.MatchString(config.AppRole) {
		return nil, fmt.Errorf(
			"invalid VERA_POSTGRES_APP_ROLE %q: use lowercase letters, digits, and underscores only", config.AppRole)
	}
	runtimeConfigured := config.AppDSN != "" || config.AppRole != ""

	poolConfig, err := parsePoolConfig(config.DSN, config, !runtimeConfigured)
	if err != nil {
		return nil, err
	}
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, fmt.Errorf("create Postgres pool: %w", err)
	}

	store := &Store{pool: pool, config: config}
	if err := store.pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping Postgres at %s: %w", config.RedactedDSN(), err)
	}
	if err := store.Migrate(ctx); err != nil {
		pool.Close()
		return nil, err
	}

	if runtimeConfigured {
		pool.Close()
		runtimeDSN := config.AppDSN
		if runtimeDSN == "" {
			runtimeDSN = config.DSN
		}
		runtimePoolConfig, err := parsePoolConfig(runtimeDSN, config, true)
		if err != nil {
			return nil, err
		}
		runtimePool, err := pgxpool.NewWithConfig(ctx, runtimePoolConfig)
		if err != nil {
			return nil, fmt.Errorf("create Postgres runtime pool: %w", err)
		}
		store.pool = runtimePool
		if err := store.pool.Ping(ctx); err != nil {
			runtimePool.Close()
			return nil, fmt.Errorf("ping Postgres runtime pool at %s: %w", runtimeRedactedDSN(config), err)
		}
		if err := store.verifyRuntimeRLS(ctx); err != nil {
			runtimePool.Close()
			return nil, err
		}
	}

	return store, nil
}

func parsePoolConfig(dsn string, config Config, runtimeHooks bool) (*pgxpool.Config, error) {
	poolConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse Postgres DSN: %w", err)
	}
	if config.Tracer != nil {
		poolConfig.ConnConfig.Tracer = config.Tracer
	}
	if runtimeHooks {
		configureRuntimeHooks(poolConfig, config.AppRole)
	}
	return poolConfig, nil
}

func resetConnOrg(ctx context.Context, conn *pgx.Conn, appRole string) error {
	if _, err := conn.Exec(ctx, "SELECT set_config('app.org_id', '', false)"); err != nil {
		return err
	}
	if appRole != "" {
		if _, err := conn.Exec(ctx, "SET ROLE "+quoteIdentifier(appRole)); err != nil {
			return err
		}
	}
	return nil
}

func configureRuntimeHooks(poolConfig *pgxpool.Config, appRole string) {
	poolConfig.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		if appRole != "" {
			if _, err := conn.Exec(ctx, "SET ROLE "+quoteIdentifier(appRole)); err != nil {
				return err
			}
		}
		_, err := conn.Exec(ctx, "SELECT set_config('app.org_id', '', false)")
		return err
	}
	poolConfig.PrepareConn = func(ctx context.Context, conn *pgx.Conn) (bool, error) {
		orgID, _ := OrgIDFromContext(ctx)
		orgID = strings.TrimSpace(orgID)
		if orgID != "" && !uuidPattern.MatchString(orgID) {
			return false, fmt.Errorf("invalid org id %q", orgID)
		}
		if appRole != "" {
			if _, err := conn.Exec(ctx, "SET ROLE "+quoteIdentifier(appRole)); err != nil {
				return false, err
			}
		}
		if _, err := conn.Exec(ctx, "SELECT set_config('app.org_id', $1, false)", orgID); err != nil {
			return false, err
		}
		return true, nil
	}
	poolConfig.AfterRelease = func(conn *pgx.Conn) bool {
		resetCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		return resetConnOrg(resetCtx, conn, appRole) == nil
	}
}

func runtimeRedactedDSN(config Config) string {
	if config.AppDSN != "" {
		return config.RedactedAppDSN()
	}
	return config.RedactedDSN()
}

func (s *Store) verifyRuntimeRLS(ctx context.Context) error {
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	var sessionUser string
	var currentUser string
	if err := pool.QueryRow(ctx, "SELECT session_user, current_user").Scan(&sessionUser, &currentUser); err != nil {
		return fmt.Errorf("check runtime role identity: %w", err)
	}
	for _, role := range []string{sessionUser, currentUser} {
		var superuser bool
		var bypassRLS bool
		if err := pool.QueryRow(ctx,
			"SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1", role,
		).Scan(&superuser, &bypassRLS); err != nil {
			return fmt.Errorf("check runtime role %q privileges: %w", role, err)
		}
		if superuser || bypassRLS {
			return fmt.Errorf(
				"runtime role %q must not be a superuser or bypass row-level security (rolsuper=%t rolbypassrls=%t)",
				role, superuser, bypassRLS)
		}
		var inheritedPrivileged bool
		if err := pool.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1
				FROM pg_roles m
				WHERE (m.rolsuper OR m.rolbypassrls)
				  AND (pg_has_role($1, m.oid, 'USAGE') OR pg_has_role($1, m.oid, 'SET'))
			)`, role).Scan(&inheritedPrivileged); err != nil {
			return fmt.Errorf("check runtime role %q inherited privileges: %w", role, err)
		}
		if inheritedPrivileged {
			return fmt.Errorf(
				"runtime role %q must not be a member of a superuser or bypassrls role", role)
		}
		var schemaOwner bool
		if err := pool.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1
				FROM pg_namespace n
				WHERE n.nspname = $2
				  AND (pg_has_role($1, n.nspowner, 'USAGE') OR pg_has_role($1, n.nspowner, 'SET'))
			)`, role, s.config.Schema).Scan(&schemaOwner); err != nil {
			return fmt.Errorf("check runtime role %q schema ownership: %w", role, err)
		}
		if schemaOwner {
			return fmt.Errorf(
				"runtime role %q must not own or inherit ownership of schema %q", role, s.config.Schema)
		}
		var tableOwner bool
		if err := pool.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1
				FROM pg_tables t
				WHERE t.schemaname = $2
				  AND (pg_has_role($1, t.tableowner, 'USAGE') OR pg_has_role($1, t.tableowner, 'SET'))
			)`, role, s.config.Schema).Scan(&tableOwner); err != nil {
			return fmt.Errorf("check runtime role %q table ownership: %w", role, err)
		}
		if tableOwner {
			return fmt.Errorf(
				"runtime role %q must not own or inherit ownership of tables in schema %q", role, s.config.Schema)
		}
	}
	return nil
}

func (s *Store) withOwnerConn(ctx context.Context, fn func(*pgx.Conn) error) error {
	conn, err := pgx.Connect(ctx, s.config.DSN)
	if err != nil {
		return fmt.Errorf("connect with owner Postgres DSN: %w", err)
	}
	defer func() { _ = conn.Close(context.Background()) }()
	return fn(conn)
}

func OpenFromEnvironment(ctx context.Context) (*Store, error) {
	config, err := LoadConfigFromEnvironment()
	if err != nil {
		return nil, err
	}
	return Open(ctx, config)
}

func (s *Store) Close() {
	if s != nil && s.pool != nil {
		s.pool.Close()
	}
}

func (s *Store) configSchema() string {
	return quoteIdentifier(s.config.Schema)
}

func (s *Store) poolOrError() (*pgxpool.Pool, error) {
	if s == nil || s.pool == nil {
		return nil, fmt.Errorf("Postgres store is not initialized")
	}
	return s.pool, nil
}
