package store

import (
	"fmt"
	"net"
	"strings"

	"github.com/jackc/pgx/v5"
)

func RequireLocalDevelopmentTarget(config Config) error {
	parsed, err := pgx.ParseConfig(config.DSN)
	if err != nil {
		return fmt.Errorf("local development database target: cannot parse the resolved Postgres configuration")
	}
	if len(parsed.Fallbacks) > 1 || (len(parsed.Fallbacks) == 1 &&
		(!strings.EqualFold(parsed.Fallbacks[0].Host, parsed.Host) ||
			parsed.Fallbacks[0].Port != parsed.Port)) {
		return fmt.Errorf("local development database target: multiple hosts are not allowed; use one loopback host or a local Unix socket")
	}
	if err := requireLocalHost(parsed.Host); err != nil {
		return err
	}
	for _, fallback := range parsed.Fallbacks {
		if err := requireLocalHost(fallback.Host); err != nil {
			return err
		}
	}
	return nil
}

func requireLocalHost(host string) error {
	host = strings.TrimSpace(host)
	if host == "" {
		return fmt.Errorf("local development database target: host is empty; set an explicit loopback host or a local Unix socket")
	}
	if strings.HasPrefix(host, "/") {
		return nil
	}
	if strings.EqualFold(host, "localhost") {
		return nil
	}
	if ip := net.ParseIP(strings.Trim(host, "[]")); ip != nil && ip.IsLoopback() {
		return nil
	}
	return fmt.Errorf("local development database target: host %q is not local; use localhost, a loopback address, or a local Unix socket", host)
}
