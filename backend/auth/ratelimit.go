package auth

import (
	"sort"
	"sync"
	"time"
)

const defaultMaxEntries = 10000

const evictDivisor = 10

type attempt struct {
	blocked  time.Time
	seen     time.Time
	failures int
}

type RateLimiter struct {
	attempts    map[string]*attempt
	maxFailures int
	cooldown    time.Duration
	maxEntries  int
	mu          sync.Mutex
}

func NewRateLimiter(maxFailures int, cooldown time.Duration) *RateLimiter {
	return &RateLimiter{
		maxFailures: maxFailures,
		cooldown:    cooldown,
		maxEntries:  defaultMaxEntries,
		attempts:    make(map[string]*attempt),
	}
}

func (l *RateLimiter) Blocked(key string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	a, ok := l.attempts[key]
	if !ok {
		return false
	}
	a.seen = now
	return a.failures >= l.maxFailures && now.Before(a.blocked)
}

func (l *RateLimiter) RecordFailure(key string, now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	a, ok := l.attempts[key]
	if !ok {
		if len(l.attempts) >= l.maxEntries {
			l.evictLocked(now)
		}
		a = &attempt{}
		l.attempts[key] = a
	}
	a.seen = now
	a.failures++
	if a.failures >= l.maxFailures {
		a.blocked = now.Add(l.cooldown)
	}
}

func (l *RateLimiter) RecordSuccess(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.attempts, key)
}

func (l *RateLimiter) evictLocked(now time.Time) {
	target := l.maxEntries - l.maxEntries/evictDivisor
	if target < 1 {
		target = 1
	}

	for key, a := range l.attempts {
		if len(l.attempts) <= target {
			return
		}
		if a.failures >= l.maxFailures && !now.Before(a.blocked) {
			delete(l.attempts, key)
		}
	}
	if len(l.attempts) <= target {
		return
	}

	aged := make([]struct {
		key  string
		seen time.Time
	}, 0, len(l.attempts))
	for key, a := range l.attempts {
		aged = append(aged, struct {
			key  string
			seen time.Time
		}{key, a.seen})
	}
	sort.Slice(aged, func(i, j int) bool { return aged[i].seen.Before(aged[j].seen) })
	for _, entry := range aged {
		if len(l.attempts) <= target {
			return
		}
		delete(l.attempts, entry.key)
	}
}
