package auth

import (
	"fmt"
	"testing"
	"time"
)

func TestRateLimiterBlocksAfterMaxFailures(t *testing.T) {
	limiter := NewRateLimiter(5, time.Minute)
	now := time.Now()

	for i := 1; i <= 4; i++ {
		limiter.RecordFailure("someone@example.com", now)
		if limiter.Blocked("someone@example.com", now) {
			t.Fatalf("blocked after %d failures; want the block to start at 5", i)
		}
	}
	limiter.RecordFailure("someone@example.com", now)
	if !limiter.Blocked("someone@example.com", now) {
		t.Fatal("not blocked after 5 failures")
	}
}

func TestRateLimiterBlockExpiresWithTheCooldown(t *testing.T) {
	limiter := NewRateLimiter(5, time.Minute)
	now := time.Now()
	for i := 0; i < 5; i++ {
		limiter.RecordFailure("someone@example.com", now)
	}
	if !limiter.Blocked("someone@example.com", now.Add(30*time.Second)) {
		t.Fatal("not blocked inside the cooldown")
	}
	if limiter.Blocked("someone@example.com", now.Add(time.Minute)) {
		t.Fatal("still blocked at the cooldown boundary; the block must expire")
	}
}

func TestRateLimiterSuccessResetsTheCounter(t *testing.T) {
	limiter := NewRateLimiter(5, time.Minute)
	now := time.Now()
	for i := 0; i < 4; i++ {
		limiter.RecordFailure("someone@example.com", now)
	}
	limiter.RecordSuccess("someone@example.com")

	for i := 0; i < 4; i++ {
		limiter.RecordFailure("someone@example.com", now)
	}
	if limiter.Blocked("someone@example.com", now) {
		t.Fatal("blocked after a success reset the counter")
	}
}

func TestRateLimiterUnknownKeyIsNeverBlocked(t *testing.T) {
	limiter := NewRateLimiter(5, time.Minute)
	if limiter.Blocked("never-seen@example.com", time.Now()) {
		t.Fatal("an unknown key reported as blocked")
	}
	if len(limiter.attempts) != 0 {
		t.Fatalf("checking an unknown key created %d entries; it must not", len(limiter.attempts))
	}
}

func TestRateLimiterMemoryIsBounded(t *testing.T) {
	limiter := NewRateLimiter(5, time.Minute)
	limiter.maxEntries = 100
	now := time.Now()

	for i := 0; i < limiter.maxEntries*50; i++ {
		limiter.RecordFailure(fmt.Sprintf("flood-%d@example.com", i), now)
	}

	if got := len(limiter.attempts); got > limiter.maxEntries {
		t.Fatalf("map holds %d entries; want it capped at %d", got, limiter.maxEntries)
	}
	if got := len(limiter.attempts); got == 0 {
		t.Fatal("the map was emptied entirely; eviction should keep a working set")
	}
}

func TestRateLimiterReclaimsServedBlocks(t *testing.T) {
	limiter := NewRateLimiter(5, time.Minute)
	limiter.maxEntries = 100
	now := time.Now()

	for i := 0; i < limiter.maxEntries; i++ {
		key := fmt.Sprintf("served-%d@example.com", i)
		for f := 0; f < 5; f++ {
			limiter.RecordFailure(key, now)
		}
	}
	later := now.Add(2 * time.Minute)
	limiter.RecordFailure("new@example.com", later)

	if got := len(limiter.attempts); got > limiter.maxEntries {
		t.Fatalf("map holds %d entries; want it capped at %d", got, limiter.maxEntries)
	}
	if got := len(limiter.attempts); got >= limiter.maxEntries {
		t.Fatalf("map holds %d entries, still at capacity; eviction freed only one entry", got)
	}
	if _, ok := limiter.attempts["new@example.com"]; !ok {
		t.Fatal("eviction dropped the entry it had just been asked to record")
	}
}

func TestRateLimiterKeepsDefendingAnActiveKey(t *testing.T) {
	limiter := NewRateLimiter(5, time.Minute)
	limiter.maxEntries = 50
	now := time.Now()

	target := "target@example.com"
	for i := 0; i < 5; i++ {
		limiter.RecordFailure(target, now)
	}

	clock := now
	tick := func() time.Time { clock = clock.Add(time.Millisecond); return clock }

	for i := 0; i < limiter.maxEntries*20; i++ {
		limiter.RecordFailure(fmt.Sprintf("flood-%d@example.com", i), tick())
		if i%10 == 0 {
			limiter.Blocked(target, tick())
		}
	}
	if !limiter.Blocked(target, tick()) {
		t.Fatal("a flood evicted the key being defended; refreshing last-seen is not working")
	}
}

func TestRateLimiterConcurrentUseIsRaceFree(t *testing.T) {
	limiter := NewRateLimiter(5, time.Minute)
	limiter.maxEntries = 200
	now := time.Now()

	done := make(chan struct{})
	for worker := 0; worker < 8; worker++ {
		go func(worker int) {
			defer func() { done <- struct{}{} }()
			for i := 0; i < 500; i++ {
				key := fmt.Sprintf("worker-%d-%d@example.com", worker, i)
				limiter.RecordFailure(key, now)
				limiter.Blocked(key, now)
				if i%50 == 0 {
					limiter.RecordSuccess(key)
				}
			}
		}(worker)
	}
	for worker := 0; worker < 8; worker++ {
		<-done
	}
	if got := len(limiter.attempts); got > limiter.maxEntries {
		t.Fatalf("map holds %d entries after concurrent use; want it capped at %d", got, limiter.maxEntries)
	}
}
