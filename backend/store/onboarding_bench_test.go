package store

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func BenchmarkHashOrgCreationKey(b *testing.B) {
	key := "vck_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if len(HashOrgCreationKey(key)) != 64 {
			b.Fatal("hash length is not 64")
		}
	}
}

func BenchmarkOnboardingStore(b *testing.B) {
	database := openTestDatabase(b, "vera_onboarding_bench").Store
	ctx := testOrgCtx(b, database)
	org, err := database.RequireOrg(ctx)
	if err != nil {
		b.Fatalf("default organization: %v", err)
	}
	user, err := database.CreateUser(ctx, "bench-login@example.com", "Bench Login", "hash", "admin")
	if err != nil {
		b.Fatalf("create benchmark user: %v", err)
	}
	tokenHash := HashInviteToken("bench-session-token")
	now := time.Now().UTC()
	if err := database.CreateSession(ctx, user.ID, tokenHash, now.Add(8*time.Hour), now.Add(7*24*time.Hour), false); err != nil {
		b.Fatalf("create benchmark session: %v", err)
	}

	b.Run("OrgForLoginEmailWithError", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			orgID, found, err := database.OrgForLoginEmailWithError(context.Background(), user.Email)
			if err != nil {
				b.Fatal(err)
			}
			if !found || orgID != org.ID {
				b.Fatalf("login org lookup = %q, %v; want %q", orgID, found, org.ID)
			}
		}
	})

	b.Run("OrgForLoginEmailWithErrorMiss", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			orgID, found, err := database.OrgForLoginEmailWithError(context.Background(), "missing@example.com")
			if err != nil {
				b.Fatal(err)
			}
			if found || orgID != "" {
				b.Fatalf("missing login org lookup = %q, %v", orgID, found)
			}
		}
	})

	b.Run("OrgForSessionTokenWithError", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			orgID, found, err := database.OrgForSessionTokenWithError(context.Background(), tokenHash)
			if err != nil {
				b.Fatal(err)
			}
			if !found || orgID != org.ID {
				b.Fatalf("session org lookup = %q, %v; want %q", orgID, found, org.ID)
			}
		}
	})

	b.Run("GetSession", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			resolved, info, err := database.GetSession(ctx, tokenHash, now)
			if err != nil {
				b.Fatal(err)
			}
			if resolved.ID != user.ID || info.ExpiresAt.IsZero() {
				b.Fatalf("session user = %d, info = %+v", resolved.ID, info)
			}
		}
	})

	b.Run("CreateOrganizationWithKey", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		run := time.Now().UnixNano()
		for i := 0; i < b.N; i++ {
			b.StopTimer()
			minted, err := database.MintOrgCreationKey(context.Background(), "bench", time.Hour)
			if err != nil {
				b.Fatalf("mint creation key: %v", err)
			}
			input := CreateOrgWithKeyInput{
				CreationKey:      minted.Key,
				CompanyName:      fmt.Sprintf("Benchmark Org %d-%d", run, i),
				Address:          "Benchmark Address",
				Currency:         "IDR",
				AdminEmail:       fmt.Sprintf("bench-admin-%d-%d@example.com", run, i),
				AdminDisplayName: "Benchmark Admin",
				PasswordHash:     "hash-benchmark",
			}
			b.StartTimer()
			created, err := database.CreateOrganizationWithKey(context.Background(), input)
			if err != nil {
				b.Fatalf("create organization with key: %v", err)
			}
			if created.Organization.ID == "" || created.User.ID == 0 {
				b.Fatalf("created organization = %+v", created)
			}
		}
	})
}
