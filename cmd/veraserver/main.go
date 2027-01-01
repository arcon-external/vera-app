package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"vera-app/backend"
	"vera-app/backend/api"
	"vera-app/backend/auth"
	"vera-app/backend/store"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintf(os.Stderr, "veraserver: %v\n", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	return runWith(args, os.Getenv, store.Open, 10, 3*time.Second)
}

const defaultAPIAddr = ":8080"

func serverAddr(getenv func(string) string) string {
	if addr := getenv("VERA_API_ADDR"); addr != "" {
		return addr
	}
	return defaultAPIAddr
}

func serverEnvironment(getenv func(string) string) (string, error) {
	raw := strings.TrimSpace(getenv("VERA_ENV"))
	if raw == "" {
		return "production", nil
	}
	switch strings.ToLower(raw) {
	case "production":
		return "production", nil
	case "staging":
		return "staging", nil
	case "development":
		return "development", nil
	default:
		return "", fmt.Errorf("invalid VERA_ENV %q: use production, staging or development", raw)
	}
}

func validateStagingPublicBaseURL(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return fmt.Errorf("VERA_ENV=staging requires VERA_PUBLIC_BASE_URL to be set to an https URL")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Hostname() == "" {
		return fmt.Errorf("VERA_ENV=staging requires VERA_PUBLIC_BASE_URL to be a valid https URL")
	}
	if parsed.User != nil {
		return fmt.Errorf("VERA_ENV=staging requires VERA_PUBLIC_BASE_URL to be an https URL without credentials")
	}
	if !strings.EqualFold(parsed.Scheme, "https") {
		return fmt.Errorf("VERA_ENV=staging requires VERA_PUBLIC_BASE_URL to be an https URL")
	}
	if parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" || parsed.RawFragment != "" {
		return fmt.Errorf("VERA_ENV=staging requires VERA_PUBLIC_BASE_URL to be an https URL without a query or fragment")
	}
	host := strings.ToLower(strings.TrimRight(parsed.Hostname(), "."))
	if isProductionHost(host) {
		return fmt.Errorf("VERA_ENV=staging refuses VERA_PUBLIC_BASE_URL pointing at the production host %q", host)
	}
	return nil
}

func isProductionHost(host string) bool {
	return host == "arconpentapersada.co.id" ||
		strings.HasSuffix(host, ".arconpentapersada.co.id") ||
		host == "vera-api-171860943410.asia-southeast1.run.app"
}

func parseServerFlags(args []string) (bool, error) {
	flags := flag.NewFlagSet("veraserver", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	localDevelopment := flags.Bool("local-development", false,
		"refuse non-local Postgres targets before opening the store")
	if err := flags.Parse(args); err != nil {
		return false, fmt.Errorf("parse veraserver flags: %w", err)
	}
	if flags.NArg() > 0 {
		return false, fmt.Errorf("unexpected veraserver argument %q", flags.Arg(0))
	}
	return *localDevelopment, nil
}

func runWith(args []string, getenv func(string) string,
	open func(context.Context, store.Config) (*store.Store, error),
	maxAttempts int, retryDelay time.Duration) error {
	localDevelopment, err := parseServerFlags(args)
	if err != nil {
		return err
	}

	environment, err := serverEnvironment(getenv)
	if err != nil {
		return err
	}
	if environment == "staging" {
		if err := validateStagingPublicBaseURL(getenv("VERA_PUBLIC_BASE_URL")); err != nil {
			return err
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	addr := serverAddr(getenv)

	config, err := store.LoadConfig(getenv)
	if err != nil {
		return err
	}
	if localDevelopment {
		if err := store.RequireLocalDevelopmentTarget(config); err != nil {
			return err
		}
	}
	database, err := openStoreWithRetry(ctx, config, maxAttempts, retryDelay, open)
	if err != nil {
		return err
	}
	defer database.Close()
	cleanStaleSessions(ctx, database)
	go cleanupSessionsDaily(ctx, database)

	bootstrapName := getenv("VERA_BOOTSTRAP_ADMIN_NAME")
	bootstrapEmail := getenv("VERA_BOOTSTRAP_ADMIN_EMAIL")
	if bootstrapName == "" {
		bootstrapName = bootstrapEmail
	}
	if err := ensureBootstrap(ctx, database, bootstrapEmail, bootstrapName,
		getenv("VERA_BOOTSTRAP_ADMIN_PASSWORD")); err != nil {
		return fmt.Errorf("auth bootstrap failed: %w", err)
	}

	templates := &backend.Quotation{}
	if err := backend.Startup(templates, ctx); err != nil {
		return fmt.Errorf("load quotation templates: %w", err)
	}

	server := api.NewServer(database, auth.NewService(database), templates)
	server.SetEnvironment(environment)
	server.SetDSN(config.DSN)

	signer, err := backend.LoadSignerFromEnvironment(ctx, database)
	if err != nil {
		return fmt.Errorf("signing setup failed: %w", err)
	}
	server.SetSigner(signer)

	httpServer := &http.Server{
		Addr:              addr,
		Handler:           server,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	stopped := make(chan error, 1)
	go func() {
		fmt.Printf("veraserver: listening on %s\n", addr)
		stopped <- httpServer.ListenAndServe()
	}()

	select {
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return httpServer.Shutdown(shutdown)
	case err := <-stopped:
		return err
	}
}

func cleanStaleSessions(ctx context.Context, database *store.Store) {
	cleanupCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if _, err := database.DeleteStaleSessions(cleanupCtx, time.Now().Add(-30*24*time.Hour)); err != nil {
		fmt.Fprintf(os.Stderr, "veraserver: session cleanup failed: %v\n", err)
	}
}

func cleanupSessionsDaily(ctx context.Context, database *store.Store) {
	ticker := time.NewTicker(24 * time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			cleanStaleSessions(ctx, database)
		}
	}
}

func ensureBootstrap(ctx context.Context, database *store.Store, email, displayName, password string) error {
	count, err := database.CountUsers(ctx)
	if err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	if email == "" || password == "" {
		return fmt.Errorf("no users exist: set VERA_BOOTSTRAP_ADMIN_EMAIL and VERA_BOOTSTRAP_ADMIN_PASSWORD to create the first admin")
	}
	service := auth.NewService(database)
	if _, err := service.Bootstrap(ctx, email, displayName, password); err != nil {
		return err
	}
	return nil
}
