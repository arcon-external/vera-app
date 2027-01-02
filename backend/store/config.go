package store

import (
	"fmt"
	"net/url"
	"os"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
)

const defaultSchema = "vera"

var (
	schemaPattern = regexp.MustCompile(`^[a-z_][a-z0-9_]*$`)
	uuidPattern   = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
)

type Config struct {
	DSN                 string
	AppDSN              string
	AppRole             string
	Schema              string
	StrictPOAllocations bool
	Tracer              pgx.QueryTracer
}

func LoadConfig(getenv func(string) string) (Config, error) {
	dsn := strings.TrimSpace(getenv("VERA_POSTGRES_DSN"))
	if dsn == "" {
		dsn = buildDSNFromEnvironment(getenv)
	}
	if dsn == "" {
		return Config{}, fmt.Errorf("Postgres configuration is missing: set VERA_POSTGRES_DSN or PGHOST/PGDATABASE/PGUSER")
	}

	schema := strings.TrimSpace(getenv("VERA_POSTGRES_SCHEMA"))
	if schema == "" {
		schema = defaultSchema
	}
	if !schemaPattern.MatchString(schema) {
		return Config{}, fmt.Errorf("invalid Postgres schema %q: use lowercase letters, digits, and underscores only", schema)
	}

	appDSN := strings.TrimSpace(getenv("VERA_POSTGRES_APP_DSN"))
	appRole := strings.TrimSpace(getenv("VERA_POSTGRES_APP_ROLE"))
	if appRole != "" && !schemaPattern.MatchString(appRole) {
		return Config{}, fmt.Errorf(
			"invalid VERA_POSTGRES_APP_ROLE %q: use lowercase letters, digits, and underscores only", appRole)
	}

	strict, err := strictPOAllocationsFromEnvironment(getenv)
	if err != nil {
		return Config{}, err
	}

	return Config{
		DSN:                 dsn,
		AppDSN:              appDSN,
		AppRole:             appRole,
		Schema:              schema,
		StrictPOAllocations: strict,
	}, nil
}

func strictPOAllocationsFromEnvironment(getenv func(string) string) (bool, error) {
	raw := strings.TrimSpace(getenv("VERA_PO_ALLOCATIONS_STRICT"))
	switch strings.ToLower(raw) {
	case "", "false", "0":
		return false, nil
	case "true", "1":
		return true, nil
	default:
		return false, fmt.Errorf(
			"invalid VERA_PO_ALLOCATIONS_STRICT %q: use true, 1, false or 0", raw)
	}
}

func LoadConfigFromEnvironment() (Config, error) {
	return LoadConfig(os.Getenv)
}

func buildDSNFromEnvironment(getenv func(string) string) string {
	host := strings.TrimSpace(getenv("PGHOST"))
	database := strings.TrimSpace(getenv("PGDATABASE"))
	user := strings.TrimSpace(getenv("PGUSER"))
	if host == "" || database == "" || user == "" {
		return ""
	}

	port := strings.TrimSpace(getenv("PGPORT"))
	if port == "" {
		port = "5432"
	}
	sslMode := strings.TrimSpace(getenv("PGSSLMODE"))
	if sslMode == "" {
		sslMode = "require"
	}

	values := url.Values{}
	values.Set("sslmode", sslMode)

	connectionURL := &url.URL{
		Scheme:   "postgres",
		Host:     host + ":" + port,
		Path:     "/" + database,
		RawQuery: values.Encode(),
	}
	if password := getenv("PGPASSWORD"); password != "" {
		connectionURL.User = url.UserPassword(user, password)
	} else {
		connectionURL.User = url.User(user)
	}

	return connectionURL.String()
}

func (c Config) RedactedDSN() string {
	return redactDSN(c.DSN)
}

func (c Config) RedactedAppDSN() string {
	return redactDSN(c.AppDSN)
}

func redactDSN(dsn string) string {
	parsed, err := url.Parse(dsn)
	if err != nil {
		return "<invalid Postgres DSN>"
	}
	if parsed.User != nil {
		username := parsed.User.Username()
		parsed.User = url.User(username)
	}
	return parsed.String()
}
