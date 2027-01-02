package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"vera-app/backend/store"
)

var ErrAuthUnavailable = errors.New("authentication service unavailable")

type Service struct {
	staticErr  error
	store      *store.Store
	limiter    *RateLimiter
	now        func() time.Time
	staticUser *store.AuthUser
	mu         sync.Mutex
	hasStatic  bool
}

func NewService(database *store.Store) *Service {
	return &Service{
		store:   database,
		limiter: NewRateLimiter(5, time.Minute),
		now:     time.Now,
	}
}

func (s *Service) Bootstrap(ctx context.Context, email, displayName, password string) (store.AuthUser, error) {
	count, err := s.store.CountUsers(ctx)
	if err != nil {
		return store.AuthUser{}, err
	}
	if count > 0 {
		return store.AuthUser{}, fmt.Errorf("bootstrap is disabled: users already exist")
	}
	email = strings.TrimSpace(email)
	if email == "" || displayName == "" || password == "" {
		return store.AuthUser{}, fmt.Errorf("email, display name, and password are required")
	}
	hash, err := HashPassword(password)
	if err != nil {
		return store.AuthUser{}, err
	}
	org, err := s.store.DefaultOrganization(ctx)
	if err != nil {
		return store.AuthUser{}, err
	}
	return s.store.CreateUser(store.ContextWithOrg(ctx, org.ID), email, displayName, hash, "admin")
}

func (s *Service) Login(ctx context.Context, email, password string, remember bool) (string, store.AuthUser, error) {
	now := s.now()
	key := strings.ToLower(strings.TrimSpace(email))
	if s.limiter.Blocked(key, now) {
		return "", store.AuthUser{}, fmt.Errorf("too many failed attempts; try again later")
	}
	fail := func() (string, store.AuthUser, error) {
		s.limiter.RecordFailure(key, now)
		return "", store.AuthUser{}, fmt.Errorf("invalid email or password")
	}

	trimmedEmail := strings.TrimSpace(email)
	orgID, found, err := s.store.OrgForLoginEmailWithError(ctx, trimmedEmail)
	if err != nil {
		return "", store.AuthUser{}, fmt.Errorf("%w: %v", ErrAuthUnavailable, err)
	}
	if !found {
		return fail()
	}
	orgCtx := store.ContextWithOrg(ctx, orgID)
	user, err := s.store.GetUserByEmail(orgCtx, trimmedEmail)
	if err != nil {
		return fail()
	}
	if !user.IsActive || user.PasswordHash == "" {
		return fail()
	}
	if err := VerifyPassword(user.PasswordHash, password); err != nil {
		return fail()
	}
	if NeedsRehash(user.PasswordHash) {
		if hash, err := HashPassword(password); err == nil {
			if updated, err := s.store.RehashPassword(orgCtx, user.ID, user.PasswordHash, hash); err == nil && updated {
				user.PasswordHash = hash
			}
		}
	}

	token, tokenHash, err := NewSessionToken()
	if err != nil {
		return "", store.AuthUser{}, err
	}
	idle, absolute := SessionLifetimeStandard, SessionAbsoluteStandard
	if remember {
		idle, absolute = SessionLifetimeRemembered, SessionAbsoluteRemembered
	}
	if err := s.store.CreateSession(orgCtx, user.ID, tokenHash, now.Add(idle), now.Add(absolute), remember); err != nil {
		return "", store.AuthUser{}, err
	}
	if err := s.store.TouchLogin(orgCtx, user.ID, now); err != nil {
		return "", store.AuthUser{}, err
	}
	s.limiter.RecordSuccess(key)
	user.LastLoginAt = now
	return token, user, nil
}

func (s *Service) Validate(ctx context.Context, token string) (store.AuthUser, error) {
	user, _, err := s.ValidateSession(ctx, token)
	return user, err
}

func (s *Service) ValidateSession(ctx context.Context, token string) (store.AuthUser, store.SessionInfo, error) {
	if strings.TrimSpace(token) == "" {
		return store.AuthUser{}, store.SessionInfo{}, fmt.Errorf("missing session")
	}
	tokenHash := HashSessionToken(token)
	orgID, found, err := s.store.OrgForSessionTokenWithError(ctx, tokenHash)
	if err != nil {
		return store.AuthUser{}, store.SessionInfo{}, err
	}
	if !found {
		return store.AuthUser{}, store.SessionInfo{}, &store.SessionError{Code: store.SessionCodeInvalid, Message: "invalid session"}
	}
	return s.store.GetSession(store.ContextWithOrg(ctx, orgID), tokenHash, s.now())
}

func (s *Service) RenewSession(ctx context.Context, token string) (store.SessionInfo, error) {
	if strings.TrimSpace(token) == "" {
		return store.SessionInfo{}, &store.SessionError{Code: store.SessionCodeInvalid, Message: "invalid session"}
	}
	now := s.now()
	tokenHash := HashSessionToken(token)
	orgID, found, err := s.store.OrgForSessionTokenWithError(ctx, tokenHash)
	if err != nil {
		return store.SessionInfo{}, err
	}
	if !found {
		return store.SessionInfo{}, &store.SessionError{Code: store.SessionCodeInvalid, Message: "invalid session"}
	}
	orgCtx := store.ContextWithOrg(ctx, orgID)
	_, current, err := s.store.GetSession(orgCtx, tokenHash, now)
	if err != nil {
		return store.SessionInfo{}, err
	}
	idle := SessionLifetimeStandard
	if current.Remembered {
		idle = SessionLifetimeRemembered
	}
	return s.store.RenewSession(orgCtx, tokenHash, now, idle)
}

func (s *Service) Logout(ctx context.Context, token string) error {
	if strings.TrimSpace(token) == "" {
		return nil
	}
	tokenHash := HashSessionToken(token)
	orgCtx := ctx
	if _, err := store.OrgIDFromContext(ctx); err != nil {
		orgID, found, lookupErr := s.store.OrgForSessionTokenWithError(ctx, tokenHash)
		if lookupErr != nil {
			return lookupErr
		}
		if !found {
			return nil
		}
		orgCtx = store.ContextWithOrg(ctx, orgID)
	}
	return s.store.RevokeSession(orgCtx, tokenHash)
}

func (s *Service) UserCount(ctx context.Context) (int, error) {
	return s.store.CountUsers(ctx)
}

func RequireRole(user store.AuthUser, role string) error {
	if user.Role != role {
		return fmt.Errorf("admin access required")
	}
	return nil
}

func (s *Service) setStaticForTest(user store.AuthUser, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.staticUser = &user
	s.staticErr = err
	s.hasStatic = true
}

func (s *Service) currentUser(ctx context.Context) (store.AuthUser, error) {
	s.mu.Lock()
	staticUser, staticErr, hasStatic := s.staticUser, s.staticErr, s.hasStatic
	s.mu.Unlock()
	if hasStatic {
		if staticErr != nil {
			return store.AuthUser{}, staticErr
		}
		if staticUser == nil {
			return store.AuthUser{}, fmt.Errorf("not signed in")
		}
		return *staticUser, nil
	}
	return store.AuthUser{}, fmt.Errorf("not signed in")
}

func (s *Service) RequireUser(ctx context.Context) (store.AuthUser, error) {
	return s.currentUser(ctx)
}

func (s *Service) RequireAdmin(ctx context.Context) (store.AuthUser, error) {
	user, err := s.currentUser(ctx)
	if err != nil {
		return store.AuthUser{}, err
	}
	if err := RequireRole(user, "admin"); err != nil {
		return store.AuthUser{}, err
	}
	return user, nil
}
