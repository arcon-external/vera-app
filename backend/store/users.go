package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type SessionError struct {
	Code    string
	Message string
}

func (e *SessionError) Error() string { return e.Message }

const (
	SessionCodeInvalid  = "session_invalid"
	SessionCodeExpired  = "session_expired"
	SessionCodeRevoked  = "session_revoked"
	SessionCodeInactive = "session_inactive"
)

type AuthUser struct {
	LastLoginAt        time.Time
	Email              string
	OrgID              string
	DisplayName        string
	PasswordHash       string
	Role               string
	AvatarMime         string
	Avatar             []byte
	ID                 int64
	IsActive           bool
	MustChangePassword bool
}

func HashInviteToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func ValidUserRole(role string) bool {
	switch role {
	case "staff", "supervisor", "admin":
		return true
	default:
		return false
	}
}

func (s *Store) CreateUser(ctx context.Context, email, displayName, passwordHash, role string) (AuthUser, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return AuthUser{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return AuthUser{}, err
	}
	if !ValidUserRole(role) {
		return AuthUser{}, fmt.Errorf("invalid role %q", role)
	}
	if strings.TrimSpace(passwordHash) == "" {
		return AuthUser{}, fmt.Errorf("password hash is required: email/password is the only login method")
	}
	email = strings.ToLower(strings.TrimSpace(email))
	var user AuthUser
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.users (org_id, email, display_name, password_hash, role)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id, org_id::text, email, display_name, password_hash,
		          role, is_active, must_change_password`,
		s.configSchema()),
		org.ID, email, displayName, passwordHash, role).Scan(
		&user.ID, &user.OrgID, &user.Email, &user.DisplayName, &user.PasswordHash,
		&user.Role, &user.IsActive, &user.MustChangePassword)
	if err != nil {
		return AuthUser{}, fmt.Errorf("create user: %w", err)
	}
	return user, nil
}

func (s *Store) GetUserByEmail(ctx context.Context, email string) (AuthUser, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return AuthUser{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return AuthUser{}, err
	}
	var user AuthUser
	var lastLogin *time.Time
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, org_id::text, email, display_name, password_hash,
		       role, is_active, must_change_password, last_login_at, avatar, avatar_mime
		FROM %s.users WHERE LOWER(email) = LOWER($1) AND org_id = $2`, s.configSchema()),
		email, org.ID).Scan(
		&user.ID, &user.OrgID, &user.Email, &user.DisplayName, &user.PasswordHash,
		&user.Role, &user.IsActive, &user.MustChangePassword,
		&lastLogin, &user.Avatar, &user.AvatarMime)
	if err != nil {
		return AuthUser{}, fmt.Errorf("get user by email: %w", err)
	}
	if lastLogin != nil {
		user.LastLoginAt = *lastLogin
	}
	return user, nil
}

func (s *Store) GetUserByID(ctx context.Context, userID int64) (AuthUser, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return AuthUser{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return AuthUser{}, err
	}
	var user AuthUser
	var lastLogin *time.Time
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, org_id::text, email, display_name, password_hash,
		       role, is_active, must_change_password, last_login_at, avatar, avatar_mime
		FROM %s.users WHERE id = $1 AND org_id = $2`, s.configSchema()),
		userID, org.ID).Scan(
		&user.ID, &user.OrgID, &user.Email, &user.DisplayName, &user.PasswordHash,
		&user.Role, &user.IsActive, &user.MustChangePassword,
		&lastLogin, &user.Avatar, &user.AvatarMime)
	if err != nil {
		return AuthUser{}, fmt.Errorf("get user: %w", err)
	}
	if lastLogin != nil {
		user.LastLoginAt = *lastLogin
	}
	return user, nil
}

func (s *Store) SetMustChangePassword(ctx context.Context, userID int64, mustChange bool) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.users SET must_change_password = $2 WHERE id = $1 AND org_id = $3", s.configSchema()),
		userID, mustChange, org.ID)
	if err != nil {
		return fmt.Errorf("set must-change flag: %w", err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("user %d not found", userID)
	}
	return nil
}

func (s *Store) CountUsers(ctx context.Context) (int, error) {
	statement := fmt.Sprintf("SELECT COUNT(*) FROM %s.users", s.configSchema())
	var count int
	if s.config.AppDSN != "" || s.config.AppRole != "" {
		if err := s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
			return conn.QueryRow(ctx, statement).Scan(&count)
		}); err != nil {
			return 0, fmt.Errorf("count users: %w", err)
		}
		return count, nil
	}
	pool, err := s.poolOrError()
	if err != nil {
		return 0, err
	}
	if err := pool.QueryRow(ctx, statement).Scan(&count); err != nil {
		return 0, fmt.Errorf("count users: %w", err)
	}
	return count, nil
}

type SessionInfo struct {
	ExpiresAt         time.Time
	AbsoluteExpiresAt time.Time
	LastSeenAt        time.Time
	Remembered        bool
}

func (i SessionInfo) CanRenew(now time.Time) bool {
	return i.AbsoluteExpiresAt.After(now) && i.ExpiresAt.Before(i.AbsoluteExpiresAt)
}

func (s *Store) CreateSession(ctx context.Context, userID int64, tokenHash string, idleExpiresAt, absoluteExpiresAt time.Time, remembered bool) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.sessions (org_id, user_id, token_hash, expires_at, absolute_expires_at, last_seen_at, remembered)
		VALUES ($1, $2, $3, $4, $5, NOW(), $6)`, s.configSchema()),
		org.ID, userID, tokenHash, idleExpiresAt, absoluteExpiresAt, remembered); err != nil {
		return fmt.Errorf("create session: %w", err)
	}
	return nil
}

func (s *Store) DeleteStaleSessions(ctx context.Context, before time.Time) (int64, error) {
	statement := fmt.Sprintf(
		"DELETE FROM %s.sessions WHERE COALESCE(revoked_at, expires_at) < $1", s.configSchema())
	if s.config.AppDSN != "" || s.config.AppRole != "" {
		var deleted int64
		if err := s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
			tag, err := conn.Exec(ctx, statement, before)
			if err != nil {
				return err
			}
			deleted = tag.RowsAffected()
			return nil
		}); err != nil {
			return 0, fmt.Errorf("delete stale sessions: %w", err)
		}
		return deleted, nil
	}
	pool, err := s.poolOrError()
	if err != nil {
		return 0, err
	}
	tag, err := pool.Exec(ctx, statement, before)
	if err != nil {
		return 0, fmt.Errorf("delete stale sessions: %w", err)
	}
	return tag.RowsAffected(), nil
}

func (s *Store) GetSessionUser(ctx context.Context, tokenHash string, now time.Time) (AuthUser, error) {
	user, _, err := s.GetSession(ctx, tokenHash, now)
	return user, err
}

func (s *Store) GetSession(ctx context.Context, tokenHash string, now time.Time) (AuthUser, SessionInfo, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return AuthUser{}, SessionInfo{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return AuthUser{}, SessionInfo{}, err
	}
	var user AuthUser
	var lastLogin, revokedAt *time.Time
	var info SessionInfo
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT u.id, u.org_id::text, u.email, u.display_name, u.password_hash,
		       u.role, u.is_active, u.must_change_password, u.last_login_at, u.avatar, u.avatar_mime,
		       s.revoked_at, s.expires_at, s.absolute_expires_at, s.last_seen_at, s.remembered
		FROM %s.sessions s
		JOIN %s.users u ON u.id = s.user_id AND u.org_id = s.org_id
		WHERE s.token_hash = $1 AND s.org_id = $2`, s.configSchema(), s.configSchema()),
		tokenHash, org.ID).Scan(
		&user.ID, &user.OrgID, &user.Email, &user.DisplayName, &user.PasswordHash,
		&user.Role, &user.IsActive, &user.MustChangePassword,
		&lastLogin, &user.Avatar, &user.AvatarMime,
		&revokedAt, &info.ExpiresAt, &info.AbsoluteExpiresAt, &info.LastSeenAt, &info.Remembered)
	if errors.Is(err, pgx.ErrNoRows) {
		return AuthUser{}, SessionInfo{}, &SessionError{Code: SessionCodeInvalid, Message: "invalid session"}
	}
	if err != nil {
		return AuthUser{}, SessionInfo{}, fmt.Errorf("get session user: %w", err)
	}
	switch {
	case revokedAt != nil:
		return AuthUser{}, SessionInfo{}, &SessionError{Code: SessionCodeRevoked, Message: "session was signed out"}
	case !info.ExpiresAt.After(now) || !info.AbsoluteExpiresAt.After(now):
		return AuthUser{}, SessionInfo{}, &SessionError{Code: SessionCodeExpired, Message: "session expired"}
	case !user.IsActive:
		return AuthUser{}, SessionInfo{}, &SessionError{Code: SessionCodeInactive, Message: "account is inactive"}
	}
	if lastLogin != nil {
		user.LastLoginAt = *lastLogin
	}
	return user, info, nil
}

func (s *Store) RenewSession(ctx context.Context, tokenHash string, now time.Time, idle time.Duration) (SessionInfo, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return SessionInfo{}, err
	}
	_, info, err := s.GetSession(ctx, tokenHash, now)
	if err != nil {
		return SessionInfo{}, err
	}
	deadline := now.Add(idle)
	if deadline.After(info.AbsoluteExpiresAt) {
		deadline = info.AbsoluteExpiresAt
	}
	pool, err := s.poolOrError()
	if err != nil {
		return SessionInfo{}, err
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.sessions
		SET expires_at = $2, last_seen_at = $3
		WHERE token_hash = $1 AND org_id = $4
		  AND revoked_at IS NULL
		  AND expires_at > $3
		  AND absolute_expires_at > $3`, s.configSchema()),
		tokenHash, deadline, now, org.ID)
	if err != nil {
		return SessionInfo{}, fmt.Errorf("renew session: %w", err)
	}
	if command.RowsAffected() == 0 {
		if _, _, readErr := s.GetSession(ctx, tokenHash, now); readErr != nil {
			return SessionInfo{}, readErr
		}
		return SessionInfo{}, &SessionError{Code: SessionCodeExpired, Message: "session expired"}
	}
	info.ExpiresAt = deadline
	info.LastSeenAt = now
	return info, nil
}

func (s *Store) RevokeSession(ctx context.Context, tokenHash string) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.sessions SET revoked_at = NOW()
		WHERE token_hash = $1 AND org_id = $2 AND revoked_at IS NULL`, s.configSchema()),
		tokenHash, org.ID); err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	return nil
}

func (s *Store) RevokeAllSessions(ctx context.Context) error {
	statement := fmt.Sprintf("DELETE FROM %s.sessions", s.configSchema())
	if s.config.AppDSN != "" || s.config.AppRole != "" {
		if err := s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
			_, err := conn.Exec(ctx, statement)
			return err
		}); err != nil {
			return fmt.Errorf("revoke all sessions: %w", err)
		}
		return nil
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, statement); err != nil {
		return fmt.Errorf("revoke all sessions: %w", err)
	}
	return nil
}

func (s *Store) RevokeUserSessions(ctx context.Context, userID int64) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.sessions SET revoked_at = NOW()
		WHERE user_id = $1 AND org_id = $2 AND revoked_at IS NULL`, s.configSchema()),
		userID, org.ID); err != nil {
		return fmt.Errorf("revoke user sessions: %w", err)
	}
	return nil
}

func (s *Store) RevokeOtherUserSessions(ctx context.Context, userID int64, keepTokenHash string) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.sessions SET revoked_at = NOW()
		WHERE user_id = $1 AND org_id = $3 AND revoked_at IS NULL AND token_hash <> $2`, s.configSchema()),
		userID, keepTokenHash, org.ID); err != nil {
		return fmt.Errorf("revoke other user sessions: %w", err)
	}
	return nil
}

func (s *Store) ListUsers(ctx context.Context) ([]AuthUser, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, org_id::text, email, display_name, password_hash,
		       role, is_active, must_change_password, last_login_at, avatar, avatar_mime
		FROM %s.users WHERE org_id = $1 ORDER BY id`, s.configSchema()), org.ID)
	if err != nil {
		return nil, fmt.Errorf("list users: %w", err)
	}
	defer rows.Close()

	users := make([]AuthUser, 0)
	for rows.Next() {
		var user AuthUser
		var lastLogin *time.Time
		if err := rows.Scan(
			&user.ID, &user.OrgID, &user.Email, &user.DisplayName, &user.PasswordHash,
			&user.Role, &user.IsActive, &user.MustChangePassword,
			&lastLogin, &user.Avatar, &user.AvatarMime); err != nil {
			return nil, fmt.Errorf("scan user: %w", err)
		}
		if lastLogin != nil {
			user.LastLoginAt = *lastLogin
		}
		users = append(users, user)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate users: %w", err)
	}
	return users, nil
}

func (s *Store) SetUserRole(ctx context.Context, userID int64, role string) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if !ValidUserRole(role) {
		return fmt.Errorf("invalid role %q", role)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin user role update: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	command, err := tx.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.users SET role = $2 WHERE id = $1 AND org_id = $3", s.configSchema()),
		userID, role, org.ID)
	if err != nil {
		return fmt.Errorf("set user role: %w", err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("user %d not found", userID)
	}
	if role == "staff" {
		if _, err := tx.Exec(ctx, fmt.Sprintf(
			"UPDATE %s.team_members SET team_role = 'member' WHERE org_id = $1 AND user_id = $2 AND team_role = 'supervisor'",
			s.configSchema()), org.ID, userID); err != nil {
			return fmt.Errorf("downgrade supervised teams: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit user role update: %w", err)
	}
	return nil
}

func (s *Store) SetUserActive(ctx context.Context, userID int64, active bool) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.users SET is_active = $2 WHERE id = $1 AND org_id = $3", s.configSchema()),
		userID, active, org.ID)
	if err != nil {
		return fmt.Errorf("set user active: %w", err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("user %d not found", userID)
	}
	return nil
}

func (s *Store) DeleteUser(ctx context.Context, userID int64) (string, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return "", err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return "", err
	}
	var email string
	var active bool
	err = pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT email, is_active FROM %s.users WHERE id = $1 AND org_id = $2",
		s.configSchema()), userID, org.ID).Scan(&email, &active)
	if err != nil {
		return "", fmt.Errorf("user %d not found", userID)
	}
	if active {
		return "", fmt.Errorf("user %d is still active: deactivate first", userID)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		"DELETE FROM %s.users WHERE id = $1 AND org_id = $2", s.configSchema()), userID, org.ID); err != nil {
		return "", fmt.Errorf("delete user: %w", err)
	}
	return email, nil
}

func (s *Store) CountActiveAdmins(ctx context.Context) (int, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return 0, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return 0, err
	}
	var count int
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.users WHERE role = 'admin' AND is_active = TRUE AND org_id = $1",
		s.configSchema()), org.ID).Scan(&count); err != nil {
		return 0, fmt.Errorf("count active admins: %w", err)
	}
	return count, nil
}

func (s *Store) SetProfile(ctx context.Context, userID int64, displayName string, avatar []byte, mime string, clearAvatar bool) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin profile update: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if displayName != "" {
		if _, err := tx.Exec(ctx, fmt.Sprintf(
			"UPDATE %s.users SET display_name = $2 WHERE id = $1 AND org_id = $3", s.configSchema()),
			userID, displayName, org.ID); err != nil {
			return fmt.Errorf("update display name: %w", err)
		}
	}
	if clearAvatar {
		if _, err := tx.Exec(ctx, fmt.Sprintf(
			"UPDATE %s.users SET avatar = NULL, avatar_mime = '' WHERE id = $1 AND org_id = $2", s.configSchema()),
			userID, org.ID); err != nil {
			return fmt.Errorf("clear avatar: %w", err)
		}
	} else if avatar != nil {
		if _, err := tx.Exec(ctx, fmt.Sprintf(
			"UPDATE %s.users SET avatar = $2, avatar_mime = $3 WHERE id = $1 AND org_id = $4", s.configSchema()),
			userID, avatar, mime, org.ID); err != nil {
			return fmt.Errorf("update avatar: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit profile update: %w", err)
	}
	return nil
}

func (s *Store) TouchLogin(ctx context.Context, userID int64, now time.Time) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.users SET last_login_at = $2 WHERE id = $1 AND org_id = $3`, s.configSchema()),
		userID, now, org.ID); err != nil {
		return fmt.Errorf("touch login: %w", err)
	}
	return nil
}

func (s *Store) IssueInviteToken(ctx context.Context, userID int64, expiresAt time.Time) (string, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return "", err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return "", err
	}
	var exists bool
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT EXISTS (SELECT 1 FROM %s.users WHERE id = $1 AND org_id = $2)", s.configSchema()),
		userID, org.ID).Scan(&exists); err != nil {
		return "", fmt.Errorf("check user: %w", err)
	}
	if !exists {
		return "", fmt.Errorf("user %d not found", userID)
	}

	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate invite token: %w", err)
	}
	token := hex.EncodeToString(raw)
	tokenHash := HashInviteToken(token)

	tx, err := pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin invite transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, fmt.Sprintf(
		"DELETE FROM %s.invite_tokens WHERE user_id = $1 AND org_id = $2", s.configSchema()),
		userID, org.ID); err != nil {
		return "", fmt.Errorf("clear old invite tokens: %w", err)
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.invite_tokens (org_id, user_id, token_hash, expires_at)
		VALUES ($1, $2, $3, $4)`, s.configSchema()),
		org.ID, userID, tokenHash, expiresAt); err != nil {
		return "", fmt.Errorf("insert invite token: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return "", fmt.Errorf("commit invite token: %w", err)
	}
	return token, nil
}

func (s *Store) InviteTokenIsLive(ctx context.Context, token string, now time.Time) (bool, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return false, err
	}
	if strings.TrimSpace(token) == "" {
		return false, nil
	}
	tokenHash := HashInviteToken(token)
	orgID, found, err := s.OrgForInviteTokenWithError(ctx, tokenHash)
	if err != nil {
		return false, fmt.Errorf("find invite organization: %w", err)
	}
	if !found {
		return false, nil
	}
	orgCtx := ContextWithOrg(ctx, orgID)
	if _, err := s.RequireOrg(orgCtx); err != nil {
		return false, err
	}
	var live bool
	err = pool.QueryRow(orgCtx, fmt.Sprintf(`
		SELECT EXISTS (SELECT 1 FROM %s.invite_tokens
		WHERE org_id = $1 AND token_hash = $2 AND used_at IS NULL AND expires_at > $3)`, s.configSchema()),
		orgID, tokenHash, now).Scan(&live)
	if err != nil {
		return false, fmt.Errorf("check invite token: %w", err)
	}
	return live, nil
}

func (s *Store) RedeemInviteToken(ctx context.Context, token, passwordHash string, now time.Time) (int64, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return 0, err
	}
	if strings.TrimSpace(passwordHash) == "" {
		return 0, fmt.Errorf("password hash is required")
	}
	tokenHash := HashInviteToken(token)
	orgID, found, err := s.OrgForInviteTokenWithError(ctx, tokenHash)
	if err != nil {
		return 0, fmt.Errorf("find invite organization: %w", err)
	}
	if !found {
		return 0, fmt.Errorf("invalid or expired invite token")
	}
	orgCtx := ContextWithOrg(ctx, orgID)
	if _, err := s.RequireOrg(orgCtx); err != nil {
		return 0, err
	}

	tx, err := pool.Begin(orgCtx)
	if err != nil {
		return 0, fmt.Errorf("begin redeem transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(orgCtx) }()

	var userID int64
	err = tx.QueryRow(orgCtx, fmt.Sprintf(`
		UPDATE %s.invite_tokens SET used_at = $1
		WHERE org_id = $3 AND token_hash = $2 AND used_at IS NULL AND expires_at > $1
		RETURNING user_id`, s.configSchema()), now, tokenHash, orgID).Scan(&userID)
	if err != nil {
		return 0, fmt.Errorf("invalid or expired invite token")
	}
	if _, err := tx.Exec(orgCtx, fmt.Sprintf(`
		UPDATE %s.users SET password_hash = $3, must_change_password = FALSE
		WHERE id = $1 AND org_id = $2`, s.configSchema()), userID, orgID, passwordHash); err != nil {
		return 0, fmt.Errorf("set redeemed password: %w", err)
	}
	if _, err := tx.Exec(orgCtx, fmt.Sprintf(`
		UPDATE %s.sessions SET revoked_at = NOW()
		WHERE user_id = $1 AND org_id = $2 AND revoked_at IS NULL`, s.configSchema()), userID, orgID); err != nil {
		return 0, fmt.Errorf("revoke sessions on redeem: %w", err)
	}
	if err := tx.Commit(orgCtx); err != nil {
		return 0, fmt.Errorf("commit invite redeem: %w", err)
	}
	return userID, nil
}

func (s *Store) SetPassword(ctx context.Context, userID int64, passwordHash string) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if strings.TrimSpace(passwordHash) == "" {
		return fmt.Errorf("password hash is required")
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.users SET password_hash = $2, must_change_password = TRUE
		WHERE id = $1 AND org_id = $3`, s.configSchema()), userID, passwordHash, org.ID)
	if err != nil {
		return fmt.Errorf("set password: %w", err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("user %d not found", userID)
	}
	return nil
}

func (s *Store) RehashPassword(ctx context.Context, userID int64, oldHash, newHash string) (bool, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return false, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return false, err
	}
	if strings.TrimSpace(newHash) == "" {
		return false, fmt.Errorf("password hash is required")
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.users SET password_hash = $3
		WHERE id = $1 AND password_hash = $2 AND org_id = $4`, s.configSchema()), userID, oldHash, newHash, org.ID)
	if err != nil {
		return false, fmt.Errorf("rehash password: %w", err)
	}
	return command.RowsAffected() != 0, nil
}
