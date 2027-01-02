package auth

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend/store"
)

func BenchmarkValidateSession(b *testing.B) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		b.Skip("set VERA_POSTGRES_TEST_DSN to run the session benchmark")
	}
	ctx := context.Background()
	const schema = "vera_auth_session_bench"
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		b.Fatalf("connect for benchmark schema reset: %v", err)
	}
	if _, err := pool.Exec(ctx, `DROP SCHEMA IF EXISTS "`+schema+`" CASCADE`); err != nil {
		pool.Close()
		b.Fatalf("reset benchmark schema: %v", err)
	}
	pool.Close()
	database, err := store.Open(ctx, store.Config{DSN: dsn, Schema: schema})
	if err != nil {
		b.Fatalf("open benchmark store: %v", err)
	}
	b.Cleanup(database.Close)
	service := NewService(database)
	if _, err := service.Bootstrap(ctx, "bench-validate@example.com", "Benchmark Admin", "benchmark-password"); err != nil {
		b.Fatalf("bootstrap benchmark admin: %v", err)
	}
	token, _, err := service.Login(ctx, "bench-validate@example.com", "benchmark-password", false)
	if err != nil {
		b.Fatalf("login benchmark admin: %v", err)
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		user, info, err := service.ValidateSession(ctx, token)
		if err != nil {
			b.Fatal(err)
		}
		if user.ID == 0 || info.ExpiresAt.IsZero() {
			b.Fatalf("validated user = %+v, info = %+v", user, info)
		}
	}
}
