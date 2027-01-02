package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var (
	ErrTeamNotFound           = errors.New("team not found")
	ErrTeamMemberNotFound     = errors.New("team member not found")
	ErrTeamNameExists         = errors.New("team name already exists")
	ErrTeamInvalidName        = errors.New("team name is required")
	ErrTeamInvalidRole        = errors.New("invalid team role")
	ErrSupervisorRoleRequired = errors.New("supervisor role required")
)

type TeamMember struct {
	TeamID      int64
	UserID      int64
	Email       string
	DisplayName string
	UserRole    string
	IsActive    bool
	TeamRole    string
	AssignedAt  time.Time
}

type Team struct {
	ID        int64
	Name      string
	CreatedAt time.Time
	UpdatedAt time.Time
	Members   []TeamMember
}

type UserTeamMembership struct {
	TeamID   int64
	TeamName string
	TeamRole string
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func (s *Store) ListTeams(ctx context.Context) ([]Team, error) {
	if _, err := OrgIDFromContext(ctx); err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	schema := s.configSchema()
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire teams connection: %w", err)
	}
	defer conn.Release()
	org, err := s.requireOrgOn(ctx, conn)
	if err != nil {
		return nil, err
	}
	rows, err := conn.Query(ctx, fmt.Sprintf(`
		SELECT id, name, created_at, updated_at
		FROM %s.teams
		WHERE org_id = $1
		ORDER BY LOWER(name), id`, schema), org.ID)
	if err != nil {
		return nil, fmt.Errorf("list teams: %w", err)
	}
	teams := make([]Team, 0)
	indexByID := make(map[int64]int)
	for rows.Next() {
		var team Team
		if err := rows.Scan(&team.ID, &team.Name, &team.CreatedAt, &team.UpdatedAt); err != nil {
			rows.Close()
			return nil, fmt.Errorf("scan team: %w", err)
		}
		team.Members = make([]TeamMember, 0)
		indexByID[team.ID] = len(teams)
		teams = append(teams, team)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, fmt.Errorf("iterate teams: %w", err)
	}
	rows.Close()
	memberRows, err := conn.Query(ctx, fmt.Sprintf(`
		SELECT tm.team_id, tm.user_id, u.email, u.display_name, u.role, u.is_active,
		       tm.team_role, tm.assigned_at
		FROM %s.team_members tm
		JOIN %s.users u ON u.id = tm.user_id AND u.org_id = tm.org_id
		WHERE tm.org_id = $1
		ORDER BY tm.team_role DESC, LOWER(u.display_name), tm.user_id`, schema, schema), org.ID)
	if err != nil {
		return nil, fmt.Errorf("list team members: %w", err)
	}
	defer memberRows.Close()
	for memberRows.Next() {
		var member TeamMember
		if err := memberRows.Scan(
			&member.TeamID, &member.UserID, &member.Email, &member.DisplayName,
			&member.UserRole, &member.IsActive, &member.TeamRole, &member.AssignedAt); err != nil {
			return nil, fmt.Errorf("scan team member: %w", err)
		}
		index, ok := indexByID[member.TeamID]
		if !ok {
			continue
		}
		teams[index].Members = append(teams[index].Members, member)
	}
	if err := memberRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate team members: %w", err)
	}
	return teams, nil
}

func (s *Store) GetTeam(ctx context.Context, teamID int64) (Team, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return Team{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return Team{}, err
	}
	schema := s.configSchema()
	team := Team{Members: make([]TeamMember, 0)}
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, name, created_at, updated_at
		FROM %s.teams
		WHERE id = $1 AND org_id = $2`, schema), teamID, org.ID).
		Scan(&team.ID, &team.Name, &team.CreatedAt, &team.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Team{}, ErrTeamNotFound
	}
	if err != nil {
		return Team{}, fmt.Errorf("get team: %w", err)
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT tm.team_id, tm.user_id, u.email, u.display_name, u.role, u.is_active,
		       tm.team_role, tm.assigned_at
		FROM %s.team_members tm
		JOIN %s.users u ON u.id = tm.user_id AND u.org_id = tm.org_id
		WHERE tm.org_id = $1 AND tm.team_id = $2
		ORDER BY tm.team_role DESC, LOWER(u.display_name), tm.user_id`, schema, schema),
		org.ID, teamID)
	if err != nil {
		return Team{}, fmt.Errorf("list team members: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var member TeamMember
		if err := rows.Scan(
			&member.TeamID, &member.UserID, &member.Email, &member.DisplayName,
			&member.UserRole, &member.IsActive, &member.TeamRole, &member.AssignedAt); err != nil {
			return Team{}, fmt.Errorf("scan team member: %w", err)
		}
		team.Members = append(team.Members, member)
	}
	if err := rows.Err(); err != nil {
		return Team{}, fmt.Errorf("iterate team members: %w", err)
	}
	return team, nil
}

func (s *Store) CreateTeam(ctx context.Context, name string) (Team, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return Team{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return Team{}, err
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return Team{}, ErrTeamInvalidName
	}
	team := Team{Members: make([]TeamMember, 0)}
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.teams (org_id, name)
		VALUES ($1, $2)
		RETURNING id, name, created_at, updated_at`, s.configSchema()),
		org.ID, name).Scan(&team.ID, &team.Name, &team.CreatedAt, &team.UpdatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return Team{}, ErrTeamNameExists
		}
		return Team{}, fmt.Errorf("create team: %w", err)
	}
	return team, nil
}

func (s *Store) RenameTeam(ctx context.Context, teamID int64, name string) (Team, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return Team{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return Team{}, err
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return Team{}, ErrTeamInvalidName
	}
	tag, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.teams
		SET name = $3, updated_at = NOW()
		WHERE id = $1 AND org_id = $2`, s.configSchema()), teamID, org.ID, name)
	if err != nil {
		if isUniqueViolation(err) {
			return Team{}, ErrTeamNameExists
		}
		return Team{}, fmt.Errorf("rename team: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return Team{}, ErrTeamNotFound
	}
	return s.GetTeam(ctx, teamID)
}

func (s *Store) DeleteTeam(ctx context.Context, teamID int64) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	tag, err := pool.Exec(ctx, fmt.Sprintf(
		"DELETE FROM %s.teams WHERE id = $1 AND org_id = $2", s.configSchema()),
		teamID, org.ID)
	if err != nil {
		return fmt.Errorf("delete team: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrTeamNotFound
	}
	return nil
}

func (s *Store) SetTeamMember(ctx context.Context, teamID, userID int64, teamRole string) (TeamMember, error) {
	if teamRole != "member" && teamRole != "supervisor" {
		return TeamMember{}, ErrTeamInvalidRole
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return TeamMember{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return TeamMember{}, err
	}
	schema := s.configSchema()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return TeamMember{}, fmt.Errorf("begin team member update: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var exists int
	err = tx.QueryRow(ctx, fmt.Sprintf(
		"SELECT 1 FROM %s.teams WHERE id = $1 AND org_id = $2", schema),
		teamID, org.ID).Scan(&exists)
	if errors.Is(err, pgx.ErrNoRows) {
		return TeamMember{}, ErrTeamNotFound
	}
	if err != nil {
		return TeamMember{}, fmt.Errorf("check team: %w", err)
	}

	var email, displayName, userRole string
	var isActive bool
	err = tx.QueryRow(ctx, fmt.Sprintf(
		"SELECT email, display_name, role, is_active FROM %s.users WHERE id = $1 AND org_id = $2 FOR SHARE",
		schema), userID, org.ID).Scan(&email, &displayName, &userRole, &isActive)
	if errors.Is(err, pgx.ErrNoRows) {
		return TeamMember{}, fmt.Errorf("user %d not found: %w", userID, pgx.ErrNoRows)
	}
	if err != nil {
		return TeamMember{}, fmt.Errorf("check user: %w", err)
	}
	if teamRole == "supervisor" && userRole == "staff" {
		return TeamMember{}, ErrSupervisorRoleRequired
	}

	var assignedAt time.Time
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.team_members (org_id, team_id, user_id, team_role)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (team_id, user_id) DO UPDATE
		SET team_role = EXCLUDED.team_role, assigned_at = NOW()
		RETURNING assigned_at`, schema),
		org.ID, teamID, userID, teamRole).Scan(&assignedAt)
	if err != nil {
		return TeamMember{}, fmt.Errorf("set team member: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return TeamMember{}, fmt.Errorf("commit team member update: %w", err)
	}
	return TeamMember{
		TeamID:      teamID,
		UserID:      userID,
		Email:       email,
		DisplayName: displayName,
		UserRole:    userRole,
		IsActive:    isActive,
		TeamRole:    teamRole,
		AssignedAt:  assignedAt,
	}, nil
}

func (s *Store) RemoveTeamMember(ctx context.Context, teamID, userID int64) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	schema := s.configSchema()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin team member removal: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var exists int
	err = tx.QueryRow(ctx, fmt.Sprintf(
		"SELECT 1 FROM %s.teams WHERE id = $1 AND org_id = $2", schema),
		teamID, org.ID).Scan(&exists)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrTeamNotFound
	}
	if err != nil {
		return fmt.Errorf("check team: %w", err)
	}
	tag, err := tx.Exec(ctx, fmt.Sprintf(
		"DELETE FROM %s.team_members WHERE org_id = $1 AND team_id = $2 AND user_id = $3",
		schema), org.ID, teamID, userID)
	if err != nil {
		return fmt.Errorf("remove team member: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrTeamMemberNotFound
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit team member removal: %w", err)
	}
	return nil
}

func (s *Store) ListUserTeams(ctx context.Context, userID int64) ([]UserTeamMembership, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	schema := s.configSchema()
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT t.id, t.name, tm.team_role
		FROM %s.team_members tm
		JOIN %s.teams t ON t.id = tm.team_id AND t.org_id = tm.org_id
		WHERE tm.org_id = $1 AND tm.user_id = $2
		ORDER BY LOWER(t.name), t.id`, schema, schema), org.ID, userID)
	if err != nil {
		return nil, fmt.Errorf("list user teams: %w", err)
	}
	defer rows.Close()
	memberships := make([]UserTeamMembership, 0)
	for rows.Next() {
		var membership UserTeamMembership
		if err := rows.Scan(&membership.TeamID, &membership.TeamName, &membership.TeamRole); err != nil {
			return nil, fmt.Errorf("scan user team: %w", err)
		}
		memberships = append(memberships, membership)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate user teams: %w", err)
	}
	return memberships, nil
}

func (s *Store) ListSupervisedTeamIDs(ctx context.Context, userID int64) ([]int64, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT team_id
		FROM %s.team_members
		WHERE user_id = $1 AND org_id = $2 AND team_role = 'supervisor'
		ORDER BY team_id`, s.configSchema()), userID, org.ID)
	if err != nil {
		return nil, fmt.Errorf("list supervised teams: %w", err)
	}
	defer rows.Close()
	teamIDs := make([]int64, 0)
	for rows.Next() {
		var teamID int64
		if err := rows.Scan(&teamID); err != nil {
			return nil, fmt.Errorf("scan supervised team: %w", err)
		}
		teamIDs = append(teamIDs, teamID)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate supervised teams: %w", err)
	}
	return teamIDs, nil
}

func (s *Store) CanSuperviseUser(ctx context.Context, supervisorID, memberID int64) (bool, error) {
	if supervisorID == memberID {
		return false, nil
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return false, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return false, err
	}
	schema := s.configSchema()
	var allowed bool
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT EXISTS (
			SELECT 1
			FROM %s.team_members sup
			JOIN %s.team_members mem
			  ON mem.org_id = sup.org_id
			 AND mem.team_id = sup.team_id
			JOIN %s.users supervisor_user
			  ON supervisor_user.id = sup.user_id
			 AND supervisor_user.org_id = sup.org_id
			JOIN %s.users member_user
			  ON member_user.id = mem.user_id
			 AND member_user.org_id = mem.org_id
			WHERE sup.org_id = $1
			  AND sup.user_id = $2
			  AND sup.team_role = 'supervisor'
			  AND mem.user_id = $3
			  AND supervisor_user.role IN ('supervisor', 'admin')
			  AND supervisor_user.is_active = TRUE
			  AND member_user.is_active = TRUE
		)`, schema, schema, schema, schema), org.ID, supervisorID, memberID).Scan(&allowed)
	if err != nil {
		return false, fmt.Errorf("check supervision: %w", err)
	}
	return allowed, nil
}
