package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestMigration061TeamsAndSupervisorsIdempotent(t *testing.T) {
	handle := openTestDatabase(t, "vera_teams_migration_061")
	database := handle.Store
	baseCtx := context.Background()
	orgID := testOrgID(t, database)
	ctx := ContextWithOrg(baseCtx, orgID)
	for _, role := range []string{"staff", "supervisor", "admin"} {
		if !ValidUserRole(role) {
			t.Errorf("ValidUserRole(%q) = false; want true", role)
		}
		if _, err := database.CreateUser(ctx, fmt.Sprintf("mig061-%s@example.com", role),
			"Role "+role, "hash", role); err != nil {
			t.Fatalf("create %s user: %v", role, err)
		}
	}
	if ValidUserRole("manager") {
		t.Error("ValidUserRole(\"manager\") = true; want false")
	}
	if _, err := database.CreateUser(ctx, "mig061-manager@example.com",
		"Invalid Role", "hash", "manager"); err == nil {
		t.Fatal("CreateUser accepted invalid role manager")
	}
	user, err := database.CreateUser(ctx, "mig061-role-change@example.com",
		"Role Change", "hash", "staff")
	if err != nil {
		t.Fatalf("create role change user: %v", err)
	}
	if err := database.SetUserRole(ctx, user.ID, "supervisor"); err != nil {
		t.Fatalf("SetUserRole supervisor: %v", err)
	}
	if err := database.SetUserRole(ctx, user.ID, "manager"); err == nil {
		t.Fatal("SetUserRole accepted invalid role manager")
	}

	migrations, err := loadMigrations(handle.Schema)
	if err != nil {
		t.Fatalf("load migrations: %v", err)
	}
	var statement string
	for _, migration := range migrations {
		if migration.version == 61 {
			statement = migration.sql
		}
	}
	if statement == "" {
		t.Fatal("migration 061 is missing")
	}
	schema := quoteIdentifier(handle.Schema)
	var invalidRoleErr error
	if err := database.withOwnerConn(baseCtx, func(conn *pgx.Conn) error {
		if _, err := conn.Exec(baseCtx, statement); err != nil {
			return err
		}
		var roleChecks int
		var hasSupervisor bool
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
			SELECT COUNT(*),
			       COALESCE(bool_or(pg_get_constraintdef(oid) LIKE '%%supervisor%%'), false)
			FROM pg_constraint
			WHERE conrelid = '%s.users'::regclass
			  AND contype = 'c'
			  AND pg_get_constraintdef(oid) ILIKE '%%role%%'`, schema)).
			Scan(&roleChecks, &hasSupervisor); err != nil {
			return err
		}
		if roleChecks != 1 || !hasSupervisor {
			return fmt.Errorf("role constraints = %d supervisor=%t; want 1 and true", roleChecks, hasSupervisor)
		}
		var uniqueCount int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
			SELECT COUNT(*) FROM pg_constraint
			WHERE conrelid = '%s.users'::regclass
			  AND contype = 'u'
			  AND conname = 'users_id_org_id_unique'`, schema)).Scan(&uniqueCount); err != nil {
			return err
		}
		if uniqueCount != 1 {
			return fmt.Errorf("users_id_org_id_unique count = %d; want 1", uniqueCount)
		}
		_, invalidRoleErr = conn.Exec(baseCtx, fmt.Sprintf(`
			INSERT INTO %s.users (org_id, email, display_name, password_hash, role)
			VALUES ($1, $2, $3, $4, $5)`, schema),
			orgID, "mig061-db-invalid@example.com", "DB Invalid", "hash", "manager")
		return nil
	}); err != nil {
		t.Fatalf("re-execute migration 061: %v", err)
	}
	if !isSQLState(t, invalidRoleErr, "23514") {
		t.Fatalf("invalid role insert error = %v; want SQLSTATE 23514", invalidRoleErr)
	}
	if err := database.withOwnerConn(baseCtx, func(conn *pgx.Conn) error {
		_, err := conn.Exec(baseCtx, statement)
		return err
	}); err != nil {
		t.Fatalf("re-execute migration 061 second time: %v", err)
	}
}

func TestTeamCRUDAndNameUniqueness(t *testing.T) {
	database := openTestSchema(t, "vera_teams_crud")
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := createIsolatedOrg(t, database, "PT Team CRUD Beta")
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)

	if _, err := database.CreateTeam(ctxA, "   "); !errors.Is(err, ErrTeamInvalidName) {
		t.Fatalf("CreateTeam blank error = %v; want ErrTeamInvalidName", err)
	}
	if _, err := database.CreateTeam(ctxA, ""); !errors.Is(err, ErrTeamInvalidName) {
		t.Fatalf("CreateTeam empty error = %v; want ErrTeamInvalidName", err)
	}
	sales, err := database.CreateTeam(ctxA, "  Sales  ")
	if err != nil {
		t.Fatalf("CreateTeam Sales: %v", err)
	}
	if sales.Name != "Sales" || sales.ID == 0 {
		t.Fatalf("created team = %+v; want trimmed name and id", sales)
	}
	if sales.Members == nil || len(sales.Members) != 0 {
		t.Fatalf("created team members = %#v; want non-nil empty", sales.Members)
	}
	if sales.CreatedAt.IsZero() || sales.UpdatedAt.IsZero() {
		t.Errorf("created team timestamps are zero: %+v", sales)
	}
	alpha, err := database.CreateTeam(ctxA, "Alpha")
	if err != nil {
		t.Fatalf("CreateTeam Alpha: %v", err)
	}
	if _, err := database.CreateTeam(ctxA, " sales "); !errors.Is(err, ErrTeamNameExists) {
		t.Fatalf("duplicate case-insensitive team error = %v; want ErrTeamNameExists", err)
	}
	otherOrgSales, err := database.CreateTeam(ctxB, "sales")
	if err != nil {
		t.Fatalf("CreateTeam sales in org B: %v", err)
	}

	teams, err := database.ListTeams(ctxA)
	if err != nil {
		t.Fatalf("ListTeams org A: %v", err)
	}
	if len(teams) != 2 || teams[0].ID != alpha.ID || teams[1].ID != sales.ID {
		t.Fatalf("ListTeams org A = %+v; want Alpha then Sales", teams)
	}
	for _, team := range teams {
		if team.Members == nil {
			t.Errorf("ListTeams team %q has nil members", team.Name)
		}
	}
	teamsB, err := database.ListTeams(ctxB)
	if err != nil {
		t.Fatalf("ListTeams org B: %v", err)
	}
	if len(teamsB) != 1 || teamsB[0].ID != otherOrgSales.ID || teamsB[0].Name != "sales" {
		t.Fatalf("ListTeams org B = %+v; want only org B sales", teamsB)
	}
	if _, err := database.ListTeams(baseCtx); err == nil {
		t.Error("ListTeams without organization context succeeded")
	}

	got, err := database.GetTeam(ctxA, sales.ID)
	if err != nil {
		t.Fatalf("GetTeam Sales: %v", err)
	}
	if got.ID != sales.ID || got.Name != "Sales" || got.Members == nil {
		t.Fatalf("GetTeam Sales = %+v", got)
	}
	if _, err := database.GetTeam(ctxA, otherOrgSales.ID); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("GetTeam cross-org error = %v; want ErrTeamNotFound", err)
	}
	if _, err := database.GetTeam(ctxB, sales.ID); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("GetTeam org B reading org A error = %v; want ErrTeamNotFound", err)
	}
	if _, err := database.GetTeam(ctxA, 999999999); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("GetTeam missing error = %v; want ErrTeamNotFound", err)
	}

	if _, err := database.RenameTeam(ctxA, alpha.ID, "  "); !errors.Is(err, ErrTeamInvalidName) {
		t.Fatalf("RenameTeam blank error = %v; want ErrTeamInvalidName", err)
	}
	if _, err := database.RenameTeam(ctxA, alpha.ID, " sales "); !errors.Is(err, ErrTeamNameExists) {
		t.Fatalf("RenameTeam duplicate error = %v; want ErrTeamNameExists", err)
	}
	renamed, err := database.RenameTeam(ctxA, sales.ID, "  Field Ops  ")
	if err != nil {
		t.Fatalf("RenameTeam Sales: %v", err)
	}
	if renamed.ID != sales.ID || renamed.Name != "Field Ops" || renamed.Members == nil {
		t.Fatalf("RenameTeam result = %+v", renamed)
	}
	if !renamed.UpdatedAt.After(sales.UpdatedAt) && !renamed.UpdatedAt.Equal(sales.UpdatedAt) {
		t.Errorf("renamed team UpdatedAt %v is before created %v", renamed.UpdatedAt, sales.UpdatedAt)
	}
	if _, err := database.RenameTeam(ctxA, 999999999, "Missing"); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("RenameTeam missing error = %v; want ErrTeamNotFound", err)
	}
	if _, err := database.RenameTeam(ctxA, otherOrgSales.ID, "Hijack"); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("RenameTeam cross-org error = %v; want ErrTeamNotFound", err)
	}
	if _, err := database.CreateTeam(ctxA, "FIELD OPS"); !errors.Is(err, ErrTeamNameExists) {
		t.Fatalf("CreateTeam duplicate Field Ops error = %v; want ErrTeamNameExists", err)
	}

	if err := database.DeleteTeam(ctxB, sales.ID); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("DeleteTeam cross-org error = %v; want ErrTeamNotFound", err)
	}
	if err := database.DeleteTeam(ctxA, alpha.ID); err != nil {
		t.Fatalf("DeleteTeam Alpha: %v", err)
	}
	if _, err := database.GetTeam(ctxA, alpha.ID); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("GetTeam deleted error = %v; want ErrTeamNotFound", err)
	}
	if err := database.DeleteTeam(ctxA, alpha.ID); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("DeleteTeam deleted error = %v; want ErrTeamNotFound", err)
	}
}

func TestTeamMultipleSupervisorsAndSorting(t *testing.T) {
	database := openTestSchema(t, "vera_teams_multiple_supervisors")
	ctx := testOrgCtx(t, database)
	team, err := database.CreateTeam(ctx, "Operations")
	if err != nil {
		t.Fatalf("CreateTeam: %v", err)
	}
	supervisorNames := []string{"Zara Supervisor", "alice supervisor", "Mike Supervisor"}
	memberNames := []string{"Yuki Member", "bob Member"}
	supervisors := make([]AuthUser, 0, len(supervisorNames))
	members := make([]AuthUser, 0, len(memberNames))
	for index, name := range supervisorNames {
		user, err := database.CreateUser(ctx,
			fmt.Sprintf("multi-sup-%d@example.com", index), name, "hash", "supervisor")
		if err != nil {
			t.Fatalf("create supervisor %q: %v", name, err)
		}
		supervisors = append(supervisors, user)
		if _, err := database.SetTeamMember(ctx, team.ID, user.ID, "supervisor"); err != nil {
			t.Fatalf("assign supervisor %q: %v", name, err)
		}
	}
	for index, name := range memberNames {
		user, err := database.CreateUser(ctx,
			fmt.Sprintf("multi-member-%d@example.com", index), name, "hash", "staff")
		if err != nil {
			t.Fatalf("create member %q: %v", name, err)
		}
		members = append(members, user)
		assigned, err := database.SetTeamMember(ctx, team.ID, user.ID, "member")
		if err != nil {
			t.Fatalf("assign member %q: %v", name, err)
		}
		if assigned.TeamRole != "member" || assigned.UserRole != "staff" ||
			assigned.Email == "" || assigned.DisplayName != name || !assigned.IsActive ||
			assigned.AssignedAt.IsZero() {
			t.Fatalf("assigned member = %+v", assigned)
		}
	}
	if _, err := database.SetTeamMember(ctx, team.ID, supervisors[0].ID, "supervisor"); err != nil {
		t.Fatalf("reassign supervisor: %v", err)
	}
	got, err := database.GetTeam(ctx, team.ID)
	if err != nil {
		t.Fatalf("GetTeam: %v", err)
	}
	if len(got.Members) != 5 {
		t.Fatalf("team members = %d; want 5", len(got.Members))
	}
	wantOrder := []struct {
		displayName string
		teamRole    string
	}{
		{"alice supervisor", "supervisor"},
		{"Mike Supervisor", "supervisor"},
		{"Zara Supervisor", "supervisor"},
		{"bob Member", "member"},
		{"Yuki Member", "member"},
	}
	for index, want := range wantOrder {
		member := got.Members[index]
		if member.DisplayName != want.displayName || member.TeamRole != want.teamRole {
			t.Errorf("member[%d] = %q/%q; want %q/%q",
				index, member.DisplayName, member.TeamRole, want.displayName, want.teamRole)
		}
		if member.TeamID != team.ID {
			t.Errorf("member[%d] team id = %d; want %d", index, member.TeamID, team.ID)
		}
	}
	listed, err := database.ListTeams(ctx)
	if err != nil {
		t.Fatalf("ListTeams: %v", err)
	}
	if len(listed) != 1 || len(listed[0].Members) != 5 {
		t.Fatalf("ListTeams = %+v; want one team with five members", listed)
	}
	for index, want := range wantOrder {
		member := listed[0].Members[index]
		if member.DisplayName != want.displayName || member.TeamRole != want.teamRole {
			t.Errorf("listed member[%d] = %q/%q; want %q/%q",
				index, member.DisplayName, member.TeamRole, want.displayName, want.teamRole)
		}
	}
}

func TestTeamSupervisorRoleRules(t *testing.T) {
	database := openTestSchema(t, "vera_teams_supervisor_rules")
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := createIsolatedOrg(t, database, "PT Team Rules Beta")
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)
	teamA, err := database.CreateTeam(ctxA, "Operations")
	if err != nil {
		t.Fatalf("CreateTeam org A: %v", err)
	}
	teamB, err := database.CreateTeam(ctxB, "Operations")
	if err != nil {
		t.Fatalf("CreateTeam org B: %v", err)
	}
	staff, err := database.CreateUser(ctxA, "rules-staff@example.com", "Staff", "hash", "staff")
	if err != nil {
		t.Fatalf("create staff: %v", err)
	}
	supervisor, err := database.CreateUser(ctxA, "rules-supervisor@example.com",
		"Supervisor", "hash", "supervisor")
	if err != nil {
		t.Fatalf("create supervisor: %v", err)
	}
	admin, err := database.CreateUser(ctxA, "rules-admin@example.com",
		"Admin", "hash", "admin")
	if err != nil {
		t.Fatalf("create admin: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, teamA.ID, staff.ID, "supervisor"); !errors.Is(err, ErrSupervisorRoleRequired) {
		t.Fatalf("staff as supervisor error = %v; want ErrSupervisorRoleRequired", err)
	}
	afterFailure, err := database.GetTeam(ctxA, teamA.ID)
	if err != nil {
		t.Fatalf("GetTeam after rejected supervisor: %v", err)
	}
	if len(afterFailure.Members) != 0 {
		t.Fatalf("rejected supervisor left %d members; want 0", len(afterFailure.Members))
	}
	assigned, err := database.SetTeamMember(ctxA, teamA.ID, supervisor.ID, "supervisor")
	if err != nil {
		t.Fatalf("supervisor as team supervisor: %v", err)
	}
	if assigned.TeamRole != "supervisor" || assigned.UserRole != "supervisor" {
		t.Fatalf("supervisor assignment = %+v", assigned)
	}
	assignedAdmin, err := database.SetTeamMember(ctxA, teamA.ID, admin.ID, "supervisor")
	if err != nil {
		t.Fatalf("admin as team supervisor: %v", err)
	}
	if assignedAdmin.TeamRole != "supervisor" || assignedAdmin.UserRole != "admin" {
		t.Fatalf("admin assignment = %+v", assignedAdmin)
	}
	assignedStaff, err := database.SetTeamMember(ctxA, teamA.ID, staff.ID, "member")
	if err != nil {
		t.Fatalf("staff as member: %v", err)
	}
	if assignedStaff.TeamRole != "member" || assignedStaff.UserRole != "staff" {
		t.Fatalf("staff member assignment = %+v", assignedStaff)
	}
	if _, err := database.SetTeamMember(ctxA, teamA.ID, staff.ID, "lead"); !errors.Is(err, ErrTeamInvalidRole) {
		t.Fatalf("invalid team role error = %v; want ErrTeamInvalidRole", err)
	}
	if _, err := database.SetTeamMember(ctxA, 999999999, supervisor.ID, "member"); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("missing team assignment error = %v; want ErrTeamNotFound", err)
	}
	if _, err := database.SetTeamMember(ctxA, teamA.ID, 999999999, "member"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("missing user assignment error = %v; want wrapped pgx.ErrNoRows", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamA.ID, supervisor.ID, "member"); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("cross-org team assignment error = %v; want ErrTeamNotFound", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB.ID, supervisor.ID, "member"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("cross-org user assignment error = %v; want wrapped pgx.ErrNoRows", err)
	}
	if err := database.RemoveTeamMember(ctxB, teamA.ID, staff.ID); !errors.Is(err, ErrTeamNotFound) {
		t.Fatalf("cross-org remove team error = %v; want ErrTeamNotFound", err)
	}
	if err := database.RemoveTeamMember(ctxA, teamA.ID, 999999999); !errors.Is(err, ErrTeamMemberNotFound) {
		t.Fatalf("remove missing member error = %v; want ErrTeamMemberNotFound", err)
	}
	if err := database.RemoveTeamMember(ctxA, teamA.ID, staff.ID); err != nil {
		t.Fatalf("remove staff member: %v", err)
	}
	if err := database.RemoveTeamMember(ctxA, teamA.ID, staff.ID); !errors.Is(err, ErrTeamMemberNotFound) {
		t.Fatalf("remove staff member twice error = %v; want ErrTeamMemberNotFound", err)
	}
}

func TestTeamSupervisorDemotionDowngradesMembership(t *testing.T) {
	database := openTestSchema(t, "vera_teams_supervisor_demotion")
	ctx := testOrgCtx(t, database)
	memberTeam, err := database.CreateTeam(ctx, "Member Team")
	if err != nil {
		t.Fatalf("CreateTeam member team: %v", err)
	}
	leadTeam, err := database.CreateTeam(ctx, "Lead Team")
	if err != nil {
		t.Fatalf("CreateTeam lead team: %v", err)
	}
	supervisor, err := database.CreateUser(ctx, "demote-supervisor@example.com",
		"Demote Supervisor", "hash", "supervisor")
	if err != nil {
		t.Fatalf("create supervisor: %v", err)
	}
	staff, err := database.CreateUser(ctx, "demote-staff@example.com",
		"Demote Staff", "hash", "staff")
	if err != nil {
		t.Fatalf("create staff: %v", err)
	}
	if _, err := database.SetTeamMember(ctx, leadTeam.ID, supervisor.ID, "supervisor"); err != nil {
		t.Fatalf("assign lead supervisor: %v", err)
	}
	if _, err := database.SetTeamMember(ctx, memberTeam.ID, supervisor.ID, "supervisor"); err != nil {
		t.Fatalf("assign member team supervisor: %v", err)
	}
	if _, err := database.SetTeamMember(ctx, leadTeam.ID, staff.ID, "member"); err != nil {
		t.Fatalf("assign staff member: %v", err)
	}
	canSupervise, err := database.CanSuperviseUser(ctx, supervisor.ID, staff.ID)
	if err != nil || !canSupervise {
		t.Fatalf("CanSuperviseUser before demotion = %v, %v; want true", canSupervise, err)
	}
	if err := database.SetUserRole(ctx, supervisor.ID, "manager"); err == nil {
		t.Fatal("SetUserRole accepted invalid role manager")
	}
	beforeDemotion, err := database.GetUserByID(ctx, supervisor.ID)
	if err != nil {
		t.Fatalf("GetUserByID before demotion: %v", err)
	}
	if beforeDemotion.Role != "supervisor" {
		t.Fatalf("role after rejected update = %q; want supervisor", beforeDemotion.Role)
	}
	if err := database.SetUserRole(ctx, supervisor.ID, "staff"); err != nil {
		t.Fatalf("SetUserRole staff: %v", err)
	}
	afterDemotion, err := database.GetUserByID(ctx, supervisor.ID)
	if err != nil {
		t.Fatalf("GetUserByID after demotion: %v", err)
	}
	if afterDemotion.Role != "staff" {
		t.Fatalf("role after demotion = %q; want staff", afterDemotion.Role)
	}
	for _, teamID := range []int64{leadTeam.ID, memberTeam.ID} {
		team, err := database.GetTeam(ctx, teamID)
		if err != nil {
			t.Fatalf("GetTeam %d: %v", teamID, err)
		}
		for _, member := range team.Members {
			if member.UserID == supervisor.ID && member.TeamRole != "member" {
				t.Errorf("team %d member role = %q; want member", teamID, member.TeamRole)
			}
		}
	}
	canSupervise, err = database.CanSuperviseUser(ctx, supervisor.ID, staff.ID)
	if err != nil || canSupervise {
		t.Fatalf("CanSuperviseUser after demotion = %v, %v; want false", canSupervise, err)
	}
	supervised, err := database.ListSupervisedTeamIDs(ctx, supervisor.ID)
	if err != nil {
		t.Fatalf("ListSupervisedTeamIDs after demotion: %v", err)
	}
	if supervised == nil || len(supervised) != 0 {
		t.Fatalf("supervised teams after demotion = %#v; want non-nil empty", supervised)
	}
}

func TestTeamMembershipsAndSupervision(t *testing.T) {
	database := openTestSchema(t, "vera_teams_memberships")
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := createIsolatedOrg(t, database, "PT Team Membership Beta")
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)

	zulu, err := database.CreateTeam(ctxA, "Zulu")
	if err != nil {
		t.Fatalf("CreateTeam Zulu: %v", err)
	}
	alpha, err := database.CreateTeam(ctxA, "Alpha")
	if err != nil {
		t.Fatalf("CreateTeam Alpha: %v", err)
	}
	beta, err := database.CreateTeam(ctxA, "Beta")
	if err != nil {
		t.Fatalf("CreateTeam Beta: %v", err)
	}
	supervisor, err := database.CreateUser(ctxA, "membership-supervisor@example.com",
		"Membership Supervisor", "hash", "supervisor")
	if err != nil {
		t.Fatalf("create supervisor: %v", err)
	}
	staff, err := database.CreateUser(ctxA, "membership-staff@example.com",
		"Membership Staff", "hash", "staff")
	if err != nil {
		t.Fatalf("create staff: %v", err)
	}
	otherStaff, err := database.CreateUser(ctxA, "membership-other-staff@example.com",
		"Membership Other Staff", "hash", "staff")
	if err != nil {
		t.Fatalf("create other staff: %v", err)
	}
	inactiveSupervisor, err := database.CreateUser(ctxA, "membership-inactive-sup@example.com",
		"Membership Inactive Supervisor", "hash", "supervisor")
	if err != nil {
		t.Fatalf("create inactive supervisor: %v", err)
	}
	inactiveStaff, err := database.CreateUser(ctxA, "membership-inactive-staff@example.com",
		"Membership Inactive Staff", "hash", "staff")
	if err != nil {
		t.Fatalf("create inactive staff: %v", err)
	}
	lonely, err := database.CreateUser(ctxA, "membership-lonely@example.com",
		"Membership Lonely", "hash", "staff")
	if err != nil {
		t.Fatalf("create lonely user: %v", err)
	}

	if _, err := database.SetTeamMember(ctxA, alpha.ID, supervisor.ID, "supervisor"); err != nil {
		t.Fatalf("assign supervisor Alpha: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, beta.ID, supervisor.ID, "supervisor"); err != nil {
		t.Fatalf("assign supervisor Beta: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, zulu.ID, supervisor.ID, "member"); err != nil {
		t.Fatalf("assign member Zulu: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, alpha.ID, staff.ID, "member"); err != nil {
		t.Fatalf("assign staff Alpha: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, zulu.ID, staff.ID, "member"); err != nil {
		t.Fatalf("assign staff Zulu: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, zulu.ID, otherStaff.ID, "member"); err != nil {
		t.Fatalf("assign other staff Zulu: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, alpha.ID, inactiveSupervisor.ID, "supervisor"); err != nil {
		t.Fatalf("assign inactive supervisor Alpha: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, alpha.ID, inactiveStaff.ID, "member"); err != nil {
		t.Fatalf("assign inactive staff Alpha: %v", err)
	}
	if err := database.SetUserActive(ctxA, inactiveSupervisor.ID, false); err != nil {
		t.Fatalf("deactivate supervisor: %v", err)
	}
	if err := database.SetUserActive(ctxA, inactiveStaff.ID, false); err != nil {
		t.Fatalf("deactivate staff: %v", err)
	}
	downgradedSeat, err := database.CreateUser(ctxA, "membership-downgraded-seat@example.com",
		"Membership Downgraded Seat", "hash", "supervisor")
	if err != nil {
		t.Fatalf("create downgraded seat user: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, alpha.ID, downgradedSeat.ID, "supervisor"); err != nil {
		t.Fatalf("assign downgraded seat supervisor: %v", err)
	}
	if err := database.withOwnerConn(baseCtx, func(conn *pgx.Conn) error {
		_, err := conn.Exec(baseCtx, fmt.Sprintf(
			"UPDATE %s.users SET role = 'staff' WHERE id = $1 AND org_id = $2",
			database.configSchema()), downgradedSeat.ID, orgA)
		return err
	}); err != nil {
		t.Fatalf("downgrade user role behind team membership: %v", err)
	}

	memberships, err := database.ListUserTeams(ctxA, supervisor.ID)
	if err != nil {
		t.Fatalf("ListUserTeams supervisor: %v", err)
	}
	if len(memberships) != 3 {
		t.Fatalf("supervisor memberships = %+v; want 3", memberships)
	}
	wantMemberships := []UserTeamMembership{
		{TeamID: alpha.ID, TeamName: "Alpha", TeamRole: "supervisor"},
		{TeamID: beta.ID, TeamName: "Beta", TeamRole: "supervisor"},
		{TeamID: zulu.ID, TeamName: "Zulu", TeamRole: "member"},
	}
	for index, want := range wantMemberships {
		if memberships[index] != want {
			t.Errorf("membership[%d] = %+v; want %+v", index, memberships[index], want)
		}
	}
	staffMemberships, err := database.ListUserTeams(ctxA, staff.ID)
	if err != nil {
		t.Fatalf("ListUserTeams staff: %v", err)
	}
	if len(staffMemberships) != 2 || staffMemberships[0].TeamName != "Alpha" ||
		staffMemberships[1].TeamName != "Zulu" {
		t.Fatalf("staff memberships = %+v; want Alpha then Zulu", staffMemberships)
	}
	lonelyMemberships, err := database.ListUserTeams(ctxA, lonely.ID)
	if err != nil {
		t.Fatalf("ListUserTeams lonely: %v", err)
	}
	if lonelyMemberships == nil || len(lonelyMemberships) != 0 {
		t.Fatalf("lonely memberships = %#v; want non-nil empty", lonelyMemberships)
	}
	foreignMemberships, err := database.ListUserTeams(ctxB, supervisor.ID)
	if err != nil {
		t.Fatalf("ListUserTeams org B: %v", err)
	}
	if foreignMemberships == nil || len(foreignMemberships) != 0 {
		t.Fatalf("org B memberships for org A user = %#v; want non-nil empty", foreignMemberships)
	}

	supervised, err := database.ListSupervisedTeamIDs(ctxA, supervisor.ID)
	if err != nil {
		t.Fatalf("ListSupervisedTeamIDs supervisor: %v", err)
	}
	wantSupervised := []int64{alpha.ID, beta.ID}
	if len(supervised) != len(wantSupervised) {
		t.Fatalf("supervised = %v; want %v", supervised, wantSupervised)
	}
	for index, want := range wantSupervised {
		if supervised[index] != want {
			t.Errorf("supervised[%d] = %d; want %d", index, supervised[index], want)
		}
	}
	staffSupervised, err := database.ListSupervisedTeamIDs(ctxA, staff.ID)
	if err != nil {
		t.Fatalf("ListSupervisedTeamIDs staff: %v", err)
	}
	if staffSupervised == nil || len(staffSupervised) != 0 {
		t.Fatalf("staff supervised = %#v; want non-nil empty", staffSupervised)
	}
	foreignSupervised, err := database.ListSupervisedTeamIDs(ctxB, supervisor.ID)
	if err != nil {
		t.Fatalf("ListSupervisedTeamIDs org B: %v", err)
	}
	if foreignSupervised == nil || len(foreignSupervised) != 0 {
		t.Fatalf("org B supervised for org A user = %#v; want non-nil empty", foreignSupervised)
	}

	teamB, err := database.CreateTeam(ctxB, "Beta Org Team")
	if err != nil {
		t.Fatalf("CreateTeam org B: %v", err)
	}
	supervisorB, err := database.CreateUser(ctxB, "membership-sup-b@example.com",
		"Membership Supervisor B", "hash", "supervisor")
	if err != nil {
		t.Fatalf("create org B supervisor: %v", err)
	}
	staffB, err := database.CreateUser(ctxB, "membership-staff-b@example.com",
		"Membership Staff B", "hash", "staff")
	if err != nil {
		t.Fatalf("create org B staff: %v", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB.ID, supervisorB.ID, "supervisor"); err != nil {
		t.Fatalf("assign org B supervisor: %v", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB.ID, staffB.ID, "member"); err != nil {
		t.Fatalf("assign org B staff: %v", err)
	}

	supervisionCases := []struct {
		name        string
		ctx         context.Context
		supervisor  int64
		member      int64
		wantAllowed bool
	}{
		{"shared team supervisor", ctxA, supervisor.ID, staff.ID, true},
		{"other staff not supervised team", ctxA, supervisor.ID, otherStaff.ID, false},
		{"member cannot supervise supervisor", ctxA, staff.ID, supervisor.ID, false},
		{"self supervision", ctxA, supervisor.ID, supervisor.ID, false},
		{"supervisor seat with staff account role", ctxA, downgradedSeat.ID, staff.ID, false},
		{"inactive supervisor", ctxA, inactiveSupervisor.ID, staff.ID, false},
		{"inactive member", ctxA, supervisor.ID, inactiveStaff.ID, false},
		{"cross-org member", ctxA, supervisor.ID, staffB.ID, false},
		{"cross-org supervisor", ctxA, supervisorB.ID, staffB.ID, false},
		{"foreign org context", ctxB, supervisor.ID, staff.ID, false},
		{"org B valid pair", ctxB, supervisorB.ID, staffB.ID, true},
	}
	for _, tc := range supervisionCases {
		allowed, err := database.CanSuperviseUser(tc.ctx, tc.supervisor, tc.member)
		if err != nil {
			t.Errorf("%s: CanSuperviseUser error: %v", tc.name, err)
			continue
		}
		if allowed != tc.wantAllowed {
			t.Errorf("%s: CanSuperviseUser = %v; want %v", tc.name, allowed, tc.wantAllowed)
		}
	}
}

func TestTeamRLSTwoTenantIsolation(t *testing.T) {
	handle := openTestDatabase(t, "vera_teams_rls_isolation")
	database := handle.Store
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := createIsolatedOrg(t, database, "PT Team RLS Beta")
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)

	userA, err := database.CreateUser(ctxA, "team-rls-a@example.com", "Team RLS A", "hash", "staff")
	if err != nil {
		t.Fatalf("create org A user: %v", err)
	}
	userB, err := database.CreateUser(ctxB, "team-rls-b@example.com", "Team RLS B", "hash", "staff")
	if err != nil {
		t.Fatalf("create org B user: %v", err)
	}
	userB2, err := database.CreateUser(ctxB, "team-rls-b2@example.com", "Team RLS B Two", "hash", "staff")
	if err != nil {
		t.Fatalf("create second org B user: %v", err)
	}
	teamA, err := database.CreateTeam(ctxA, "Shared Team Name")
	if err != nil {
		t.Fatalf("create org A team: %v", err)
	}
	teamB, err := database.CreateTeam(ctxB, "Shared Team Name")
	if err != nil {
		t.Fatalf("create org B team: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, teamA.ID, userA.ID, "member"); err != nil {
		t.Fatalf("add org A member: %v", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB.ID, userB.ID, "member"); err != nil {
		t.Fatalf("add org B member: %v", err)
	}

	conn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect as app role: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()
	var currentUser string
	var superuser bool
	var bypassRLS bool
	if err := conn.QueryRow(baseCtx,
		"SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user").
		Scan(&currentUser, &superuser, &bypassRLS); err != nil {
		t.Fatalf("read app role privileges: %v", err)
	}
	if currentUser == "" || superuser || bypassRLS {
		t.Fatalf("app role %q superuser=%v bypassrls=%v", currentUser, superuser, bypassRLS)
	}
	schema := quoteIdentifier(handle.Schema)

	for _, table := range []string{"teams", "team_members"} {
		var count int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.%s", schema, table)).Scan(&count); err != nil {
			t.Fatalf("count %s without org: %v", table, err)
		}
		if count != 0 {
			t.Errorf("%s visible without app.org_id = %d; want 0", table, count)
		}
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(`
		INSERT INTO %s.teams (org_id, name) VALUES ($1, $2)`, schema), orgA, "No Context")
	if !isSQLState(t, err, "42501") {
		t.Errorf("team insert without app.org_id error = %v; want SQLSTATE 42501", err)
	}

	if _, err := conn.Exec(baseCtx, "SELECT set_config('app.org_id', $1, false)", orgA); err != nil {
		t.Fatalf("set app.org_id org A: %v", err)
	}
	var teamTotal, teamForeign int
	if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
		SELECT COUNT(*), COUNT(*) FILTER (WHERE org_id <> $1)
		FROM %s.teams`, schema), orgA).Scan(&teamTotal, &teamForeign); err != nil {
		t.Fatalf("count org A teams: %v", err)
	}
	if teamTotal < 1 || teamForeign != 0 {
		t.Errorf("org A teams total=%d foreign=%d; want >=1 and 0", teamTotal, teamForeign)
	}
	var memberTotal, memberForeign int
	if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
		SELECT COUNT(*), COUNT(*) FILTER (WHERE org_id <> $1)
		FROM %s.team_members`, schema), orgA).Scan(&memberTotal, &memberForeign); err != nil {
		t.Fatalf("count org A team members: %v", err)
	}
	if memberTotal < 1 || memberForeign != 0 {
		t.Errorf("org A team_members total=%d foreign=%d; want >=1 and 0", memberTotal, memberForeign)
	}
	var visible int
	if err := conn.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.teams WHERE id = $1", schema), teamB.ID).Scan(&visible); err != nil {
		t.Fatalf("probe org B team: %v", err)
	}
	if visible != 0 {
		t.Errorf("org A sees %d org B team rows; want 0", visible)
	}
	if err := conn.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.team_members WHERE team_id = $1", schema), teamB.ID).Scan(&visible); err != nil {
		t.Fatalf("probe org B team member: %v", err)
	}
	if visible != 0 {
		t.Errorf("org A sees %d org B team_members rows; want 0", visible)
	}
	tag, err := conn.Exec(baseCtx, fmt.Sprintf(
		"UPDATE %s.teams SET name = 'Hijacked' WHERE id = $1", schema), teamB.ID)
	if err != nil {
		t.Fatalf("cross-org team update: %v", err)
	}
	if tag.RowsAffected() != 0 {
		t.Errorf("cross-org team update rows = %d; want 0", tag.RowsAffected())
	}
	tag, err = conn.Exec(baseCtx, fmt.Sprintf(
		"DELETE FROM %s.teams WHERE id = $1", schema), teamB.ID)
	if err != nil {
		t.Fatalf("cross-org team delete: %v", err)
	}
	if tag.RowsAffected() != 0 {
		t.Errorf("cross-org team delete rows = %d; want 0", tag.RowsAffected())
	}
	tag, err = conn.Exec(baseCtx, fmt.Sprintf(
		"DELETE FROM %s.team_members WHERE team_id = $1", schema), teamB.ID)
	if err != nil {
		t.Fatalf("cross-org team member delete: %v", err)
	}
	if tag.RowsAffected() != 0 {
		t.Errorf("cross-org team member delete rows = %d; want 0", tag.RowsAffected())
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(`
		INSERT INTO %s.teams (org_id, name) VALUES ($1, $2)`, schema), orgB, "Spoofed")
	if !isSQLState(t, err, "42501") {
		t.Errorf("cross-org team insert error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(`
		INSERT INTO %s.team_members (org_id, team_id, user_id, team_role)
		VALUES ($1, $2, $3, 'member')`, schema), orgB, teamB.ID, userB.ID)
	if !isSQLState(t, err, "42501") {
		t.Errorf("cross-org team member insert error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(`
		INSERT INTO %s.team_members (org_id, team_id, user_id, team_role)
		VALUES ($1, $2, $3, 'member')`, schema), orgA, teamB.ID, userA.ID)
	if !isSQLState(t, err, "23503") {
		t.Errorf("cross-org team reference insert error = %v; want SQLSTATE 23503", err)
	}

	owner, err := pgx.Connect(baseCtx, handle.DSN)
	if err != nil {
		t.Fatalf("connect owner: %v", err)
	}
	defer func() { _ = owner.Close(baseCtx) }()
	for _, probe := range []struct {
		label string
		orgID string
		team  int64
		user  int64
	}{
		{"team from other org", orgA, teamB.ID, userA.ID},
		{"user from other org", orgA, teamA.ID, userB.ID},
		{"both from other org", orgA, teamB.ID, userB2.ID},
	} {
		_, err := owner.Exec(baseCtx, fmt.Sprintf(`
			INSERT INTO %s.team_members (org_id, team_id, user_id, team_role)
			VALUES ($1, $2, $3, 'member')`, schema), probe.orgID, probe.team, probe.user)
		if !isSQLState(t, err, "23503") {
			t.Errorf("owner composite FK %s error = %v; want SQLSTATE 23503", probe.label, err)
		}
	}
	var ownerTeams int
	if err := owner.QueryRow(baseCtx, fmt.Sprintf(`
		SELECT COUNT(*) FROM %s.teams WHERE id IN ($1, $2)`, schema),
		teamA.ID, teamB.ID).Scan(&ownerTeams); err != nil {
		t.Fatalf("owner count teams: %v", err)
	}
	if ownerTeams != 2 {
		t.Errorf("owner teams = %d; want 2", ownerTeams)
	}
}

func TestOrganizationExportIncludesTeamsAndTeamMembers(t *testing.T) {
	database := openTestSchema(t, "vera_teams_org_export")
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := createIsolatedOrg(t, database, "PT Team Export Beta")
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)

	teamA, err := database.CreateTeam(ctxA, "Org A Team")
	if err != nil {
		t.Fatalf("create org A team: %v", err)
	}
	userA, err := database.CreateUser(ctxA, "export-team-a@example.com", "Export A", "hash", "staff")
	if err != nil {
		t.Fatalf("create org A user: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, teamA.ID, userA.ID, "member"); err != nil {
		t.Fatalf("add org A team member: %v", err)
	}
	teamB1, err := database.CreateTeam(ctxB, "Org B Team One")
	if err != nil {
		t.Fatalf("create org B team one: %v", err)
	}
	teamB2, err := database.CreateTeam(ctxB, "Org B Team Two")
	if err != nil {
		t.Fatalf("create org B team two: %v", err)
	}
	supervisorB, err := database.CreateUser(ctxB, "export-team-sup-b@example.com",
		"Export Sup B", "hash", "supervisor")
	if err != nil {
		t.Fatalf("create org B supervisor: %v", err)
	}
	staffB, err := database.CreateUser(ctxB, "export-team-staff-b@example.com",
		"Export Staff B", "hash", "staff")
	if err != nil {
		t.Fatalf("create org B staff: %v", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB1.ID, supervisorB.ID, "supervisor"); err != nil {
		t.Fatalf("add org B supervisor: %v", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB1.ID, staffB.ID, "member"); err != nil {
		t.Fatalf("add org B staff to team one: %v", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB2.ID, staffB.ID, "member"); err != nil {
		t.Fatalf("add org B staff to team two: %v", err)
	}

	exportedB, err := database.ExportOrganizationData(ctxB)
	if err != nil {
		t.Fatalf("export organization B: %v", err)
	}
	teams, ok := exportedB.Tables["teams"]
	if !ok {
		t.Fatal("export missing teams table")
	}
	if teams == nil || len(teams) != 2 {
		t.Fatalf("exported teams = %#v; want 2 rows", teams)
	}
	wantTeamNames := []string{"Org B Team One", "Org B Team Two"}
	for index, row := range teams {
		orgValue, ok := row["org_id"].(string)
		if !ok || !strings.EqualFold(orgValue, orgB) {
			t.Errorf("export teams[%d] org_id = %v; want %s", index, row["org_id"], orgB)
		}
		if row["name"] != wantTeamNames[index] {
			t.Errorf("export teams[%d] name = %v; want %s", index, row["name"], wantTeamNames[index])
		}
	}
	members, ok := exportedB.Tables["team_members"]
	if !ok {
		t.Fatal("export missing team_members table")
	}
	if members == nil || len(members) != 3 {
		t.Fatalf("exported team_members = %#v; want 3 rows", members)
	}
	roles := make(map[string]int)
	for _, row := range members {
		orgValue, ok := row["org_id"].(string)
		if !ok || !strings.EqualFold(orgValue, orgB) {
			t.Errorf("export team_members org_id = %v; want %s", row["org_id"], orgB)
		}
		role, _ := row["team_role"].(string)
		roles[role]++
		if role != "member" && role != "supervisor" {
			t.Errorf("export team_members role = %v; want member or supervisor", row["team_role"])
		}
		if row["team_id"] == nil || row["user_id"] == nil {
			t.Errorf("export team_members row missing ids: %#v", row)
		}
	}
	if roles["member"] != 2 || roles["supervisor"] != 1 {
		t.Errorf("export team_members roles = %v; want 2 member and 1 supervisor", roles)
	}
	exportedA, err := database.ExportOrganizationData(ctxA)
	if err != nil {
		t.Fatalf("export organization A: %v", err)
	}
	if rowsA := exportedA.Tables["teams"]; len(rowsA) != 1 {
		t.Errorf("org A exported teams = %d; want 1", len(rowsA))
	}
	if rowsA := exportedA.Tables["team_members"]; len(rowsA) != 1 {
		t.Errorf("org A exported team_members = %d; want 1", len(rowsA))
	}
}

func TestOrganizationDeleteRemovesTeamsAndTeamMembers(t *testing.T) {
	database := openTestSchema(t, "vera_teams_org_delete")
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := createIsolatedOrg(t, database, "PT Team Delete Beta")
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)

	teamA, err := database.CreateTeam(ctxA, "Org A Surviving Team")
	if err != nil {
		t.Fatalf("create org A team: %v", err)
	}
	userA, err := database.CreateUser(ctxA, "delete-team-a@example.com", "Delete A", "hash", "staff")
	if err != nil {
		t.Fatalf("create org A user: %v", err)
	}
	if _, err := database.SetTeamMember(ctxA, teamA.ID, userA.ID, "member"); err != nil {
		t.Fatalf("add org A team member: %v", err)
	}
	teamB, err := database.CreateTeam(ctxB, "Org B Deleted Team")
	if err != nil {
		t.Fatalf("create org B team: %v", err)
	}
	supervisorB, err := database.CreateUser(ctxB, "delete-team-sup-b@example.com",
		"Delete Sup B", "hash", "supervisor")
	if err != nil {
		t.Fatalf("create org B supervisor: %v", err)
	}
	staffB, err := database.CreateUser(ctxB, "delete-team-staff-b@example.com",
		"Delete Staff B", "hash", "staff")
	if err != nil {
		t.Fatalf("create org B staff: %v", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB.ID, supervisorB.ID, "supervisor"); err != nil {
		t.Fatalf("add org B supervisor: %v", err)
	}
	if _, err := database.SetTeamMember(ctxB, teamB.ID, staffB.ID, "member"); err != nil {
		t.Fatalf("add org B staff: %v", err)
	}

	if err := database.DeleteOrganizationData(baseCtx, orgB); err != nil {
		t.Fatalf("DeleteOrganizationData org B: %v", err)
	}
	pool := ownerPool(t, database)
	schema := database.configSchema()
	var teamBTeams, teamBMembers, orgRows int
	if err := pool.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.teams WHERE org_id = $1", schema), orgB).Scan(&teamBTeams); err != nil {
		t.Fatalf("count deleted org B teams: %v", err)
	}
	if err := pool.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.team_members WHERE org_id = $1", schema), orgB).Scan(&teamBMembers); err != nil {
		t.Fatalf("count deleted org B team_members: %v", err)
	}
	if err := pool.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.organizations WHERE id = $1", schema), orgB).Scan(&orgRows); err != nil {
		t.Fatalf("count deleted org B organization: %v", err)
	}
	if teamBTeams != 0 || teamBMembers != 0 || orgRows != 0 {
		t.Errorf("deleted org B remaining teams=%d team_members=%d organizations=%d; want 0",
			teamBTeams, teamBMembers, orgRows)
	}
	var teamATeams, teamAMembers int
	if err := pool.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.teams WHERE org_id = $1", schema), orgA).Scan(&teamATeams); err != nil {
		t.Fatalf("count surviving org A teams: %v", err)
	}
	if err := pool.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.team_members WHERE org_id = $1", schema), orgA).Scan(&teamAMembers); err != nil {
		t.Fatalf("count surviving org A team_members: %v", err)
	}
	if teamATeams != 1 || teamAMembers != 1 {
		t.Errorf("org A teams=%d team_members=%d; want 1 and 1", teamATeams, teamAMembers)
	}
	teamsA, err := database.ListTeams(ctxA)
	if err != nil {
		t.Fatalf("ListTeams org A after delete: %v", err)
	}
	if len(teamsA) != 1 || teamsA[0].ID != teamA.ID ||
		len(teamsA[0].Members) != 1 || teamsA[0].Members[0].UserID != userA.ID {
		t.Errorf("org A teams after org B delete = %+v", teamsA)
	}
}
