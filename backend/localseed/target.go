package localseed

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/store"
)

type Target struct {
	Host     string
	Database string
	Schema   string
}

func (t Target) String() string {
	host := t.Host
	if strings.HasPrefix(host, "/") {
		host = "unix:" + host
	}
	if host == "" {
		host = "<unknown>"
	}
	return fmt.Sprintf("%s/%s (schema %s)", host, t.Database, t.Schema)
}

func ValidateTarget(config store.Config, confirmedDatabase string) (Target, error) {
	if err := store.RequireLocalDevelopmentTarget(config); err != nil {
		return Target{}, fmt.Errorf("%w; refusing before any migration or write", err)
	}
	parsed, err := pgx.ParseConfig(config.DSN)
	if err != nil {
		return Target{}, fmt.Errorf("local seed target: cannot parse the resolved Postgres configuration; refusing before any migration or write")
	}
	if strings.TrimSpace(parsed.Database) == "" {
		return Target{}, fmt.Errorf("local seed target: the resolved Postgres configuration names no database; refusing before any migration or write")
	}
	confirmed := strings.TrimSpace(confirmedDatabase)
	if confirmed == "" {
		return Target{}, fmt.Errorf("local seed target: %q was not confirmed; pass --target with the resolved database name; refusing before any migration or write", parsed.Database)
	}
	if confirmed != parsed.Database {
		return Target{}, fmt.Errorf("local seed target: the resolved database is %q, not the confirmed %q; refusing before any migration or write", parsed.Database, confirmed)
	}
	schema := strings.TrimSpace(config.Schema)
	if schema == "" {
		schema = "vera"
	}
	host := parsed.Host
	if host == "" && len(parsed.Fallbacks) > 0 {
		host = parsed.Fallbacks[0].Host
	}
	return Target{Host: host, Database: parsed.Database, Schema: schema}, nil
}

func verifyConnectedTarget(ctx context.Context, parsed *pgx.ConnConfig, confirmedDatabase string) error {
	conn, err := pgx.ConnectConfig(ctx, parsed)
	if err != nil {
		return fmt.Errorf("local seed target: cannot connect to the confirmed local database %q: %s",
			confirmedDatabase, sanitizeConnectionError(err, parsed.Password))
	}
	defer func() { _ = conn.Close(ctx) }()

	var database string
	if err := conn.QueryRow(ctx, "SELECT current_database()").Scan(&database); err != nil {
		return fmt.Errorf("local seed target: cannot read the connected database name; refusing before any migration or write")
	}
	if database != confirmedDatabase {
		return fmt.Errorf("local seed target: the server opened database %q, not the confirmed %q; refusing before any migration or write", database, confirmedDatabase)
	}
	return nil
}

func sanitizeConnectionError(err error, password string) string {
	if err == nil {
		return "unknown error"
	}
	message := err.Error()
	if password != "" {
		message = strings.ReplaceAll(message, password, "<redacted>")
	}
	return message
}
