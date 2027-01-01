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

func ValidateTargetForEnvironment(config store.Config, confirmedDatabase, environment string, allowStaging bool) (Target, error) {
	if !allowStaging {
		return ValidateTarget(config, confirmedDatabase)
	}
	if !strings.EqualFold(strings.TrimSpace(environment), "staging") {
		return Target{}, fmt.Errorf("staging seed target: --staging requires VERA_ENV=staging; refusing before any migration or write")
	}
	return ValidateStagingTarget(config, confirmedDatabase)
}

func ValidateStagingTarget(config store.Config, confirmedDatabase string) (Target, error) {
	parsed, err := pgx.ParseConfig(config.DSN)
	if err != nil {
		return Target{}, fmt.Errorf("staging seed target: cannot parse the resolved Postgres configuration; refusing before any migration or write")
	}
	if strings.TrimSpace(parsed.Database) == "" {
		return Target{}, fmt.Errorf("staging seed target: the resolved Postgres configuration names no database; refusing before any migration or write")
	}
	if len(parsed.Fallbacks) > 1 || (len(parsed.Fallbacks) == 1 &&
		(!strings.EqualFold(parsed.Fallbacks[0].Host, parsed.Host) ||
			parsed.Fallbacks[0].Port != parsed.Port)) {
		return Target{}, fmt.Errorf("staging seed target: multiple hosts are not allowed; pass the single Staging Neon branch DSN; refusing before any migration or write")
	}
	confirmed := strings.TrimSpace(confirmedDatabase)
	if confirmed == "" {
		return Target{}, fmt.Errorf("staging seed target: %q was not confirmed; pass --target with the resolved database name; refusing before any migration or write", parsed.Database)
	}
	if confirmed != parsed.Database {
		return Target{}, fmt.Errorf("staging seed target: the resolved database is %q, not the confirmed %q; refusing before any migration or write", parsed.Database, confirmed)
	}
	hosts := []string{parsed.Host}
	for _, fallback := range parsed.Fallbacks {
		hosts = append(hosts, fallback.Host)
	}
	for _, host := range hosts {
		if err := rejectProductionSeedTarget(host, parsed.Database); err != nil {
			return Target{}, err
		}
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

func rejectProductionSeedTarget(host, database string) error {
	normalizedHost := normalizeSeedHost(host)
	if normalizedHost == "" {
		return fmt.Errorf("staging seed target: host is empty; pass the Staging Neon branch DSN; refusing before any migration or write")
	}
	if looksLikeProductionHost(normalizedHost) {
		return fmt.Errorf("staging seed target: host %q looks like a production target; pass the Staging Neon branch DSN; refusing before any migration or write", normalizedHost)
	}
	if looksLikeProductionDatabase(database) {
		return fmt.Errorf("staging seed target: database %q looks like a production target; pass the Staging Neon branch DSN; refusing before any migration or write", database)
	}
	return nil
}

func normalizeSeedHost(host string) string {
	host = strings.TrimSpace(host)
	if host == "" {
		return ""
	}
	if colon := strings.LastIndexByte(host, ':'); colon > 0 && strings.Count(host, ":") == 1 {
		port := host[colon+1:]
		if port != "" && strings.IndexFunc(port, func(r rune) bool { return r < '0' || r > '9' }) < 0 {
			host = host[:colon]
		}
	}
	host = strings.Trim(host, "[]")
	return strings.ToLower(strings.TrimRight(host, "."))
}

func looksLikeProductionHost(host string) bool {
	switch host {
	case "api.arconpentapersada.co.id",
		"vera-api-171860943410.asia-southeast1.run.app",
		"arconpentapersada.co.id":
		return true
	}
	if strings.HasSuffix(host, ".arconpentapersada.co.id") {
		return true
	}
	for _, token := range strings.FieldsFunc(host, func(r rune) bool {
		return r == '.' || r == '-' || r == '_'
	}) {
		if token == "prod" || token == "production" {
			return true
		}
	}
	return false
}

func looksLikeProductionDatabase(database string) bool {
	for _, token := range strings.FieldsFunc(strings.ToLower(strings.TrimSpace(database)), func(r rune) bool {
		return (r < 'a' || r > 'z') && (r < '0' || r > '9')
	}) {
		if token == "prod" || token == "production" {
			return true
		}
	}
	return false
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
