package api

import (
	"net/http"
	"strconv"
	"testing"
	"time"

	"vera-app/backend/auth"
)

func seedRoleUser(t *testing.T, server *Server, email, displayName, password, role string) int64 {
	t.Helper()
	hash, err := auth.HashPassword(password)
	if err != nil {
		t.Fatalf("hash password: %v", err)
	}
	user, err := server.database.CreateUser(testOrgCtx(t, server.database), email, displayName, hash, role)
	if err != nil {
		t.Fatalf("seed %s user: %v", role, err)
	}
	return user.ID
}

func teamUserID(t *testing.T, server *Server, email string) int64 {
	t.Helper()
	user, err := server.database.GetUserByEmail(testOrgCtx(t, server.database), email)
	if err != nil {
		t.Fatalf("load user %s: %v", email, err)
	}
	return user.ID
}

func createTeamHTTP(t *testing.T, server *Server, token, name string) map[string]any {
	t.Helper()
	code, body := doAdminRequest(t, server, token, http.MethodPost, "/v1/admin/teams",
		`{"name":`+strconv.Quote(name)+`}`)
	if code != http.StatusCreated {
		t.Fatalf("create team %q = %d (%v); want 201", name, code, body)
	}
	return body
}

func listTeamsHTTP(t *testing.T, server *Server, token string) []map[string]any {
	t.Helper()
	code, body := doAdminRequest(t, server, token, http.MethodGet, "/v1/admin/teams", "")
	if code != http.StatusOK {
		t.Fatalf("list teams = %d (%v); want 200", code, body)
	}
	return mapList(t, body, "teams")
}

func findTeamRow(t *testing.T, rows []map[string]any, teamID int64) map[string]any {
	t.Helper()
	for _, row := range rows {
		if bodyInt64(row, "id") == teamID {
			return row
		}
	}
	t.Fatalf("team %d not found in %v", teamID, rows)
	return nil
}

func TestAdminTeamCRUD(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_team_crud")

	if teams := listTeamsHTTP(t, server, token); len(teams) != 0 {
		t.Fatalf("initial teams = %d; want 0", len(teams))
	}

	created := createTeamHTTP(t, server, token, "Alpha Team")
	teamID := bodyInt64(created, "id")
	if bodyString(created, "name") != "Alpha Team" {
		t.Errorf("created team name = %q; want Alpha Team", bodyString(created, "name"))
	}
	if created["members"] == nil {
		t.Error("created team members must be a non-nil array")
	}
	if members, ok := created["members"].([]any); !ok || len(members) != 0 {
		t.Errorf("created team members = %v; want []", created["members"])
	}
	for _, field := range []string{"createdAt", "updatedAt"} {
		stamp := bodyString(created, field)
		if _, err := time.Parse(time.RFC3339, stamp); err != nil {
			t.Errorf("created team %s = %q; want RFC3339: %v", field, stamp, err)
		}
	}

	code, _ := doAdminRequest(t, server, token, http.MethodPost, "/v1/admin/teams", `{"name":"alpha team"}`)
	expectStatus(t, "duplicate team name", code, http.StatusConflict)
	code, _ = doAdminRequest(t, server, token, http.MethodPost, "/v1/admin/teams", `{"name":"   "}`)
	expectStatus(t, "empty team name", code, http.StatusUnprocessableEntity)

	teamPath := "/v1/admin/teams/" + strconv.FormatInt(teamID, 10)
	code, renamed := doAdminRequest(t, server, token, http.MethodPatch, teamPath, `{"name":"Renamed Team"}`)
	expectStatus(t, "rename team", code, http.StatusOK)
	if bodyString(renamed, "name") != "Renamed Team" {
		t.Errorf("renamed team = %v; want Renamed Team", renamed)
	}

	second := createTeamHTTP(t, server, token, "Beta Team")
	secondID := bodyInt64(second, "id")
	code, _ = doAdminRequest(t, server, token, http.MethodPatch, teamPath, `{"name":"beta team"}`)
	expectStatus(t, "rename duplicate team name", code, http.StatusConflict)
	code, _ = doAdminRequest(t, server, token, http.MethodPatch, teamPath, `{"name":""}`)
	expectStatus(t, "rename empty team name", code, http.StatusUnprocessableEntity)

	code, _ = doAdminRequest(t, server, token, http.MethodPatch, "/v1/admin/teams/not-a-number", `{"name":"Nope"}`)
	expectStatus(t, "rename bad team id", code, http.StatusBadRequest)
	code, _ = doAdminRequest(t, server, token, http.MethodDelete, "/v1/admin/teams/0", "")
	expectStatus(t, "delete bad team id", code, http.StatusBadRequest)
	code, _ = doAdminRequest(t, server, token, http.MethodPatch, "/v1/admin/teams/999999", `{"name":"Nope"}`)
	expectStatus(t, "rename missing team", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, token, http.MethodDelete, "/v1/admin/teams/999999", "")
	expectStatus(t, "delete missing team", code, http.StatusNotFound)

	code, _ = doAdminRequest(t, server, token, http.MethodPut, "/v1/admin/teams/bad/members/1", `{"teamRole":"member"}`)
	expectStatus(t, "set member bad team id", code, http.StatusBadRequest)
	code, _ = doAdminRequest(t, server, token, http.MethodPut, teamPath+"/members/bad", `{"teamRole":"member"}`)
	expectStatus(t, "set member bad user id", code, http.StatusBadRequest)
	code, _ = doAdminRequest(t, server, token, http.MethodDelete, "/v1/admin/teams/bad/members/1", "")
	expectStatus(t, "remove member bad team id", code, http.StatusBadRequest)
	code, _ = doAdminRequest(t, server, token, http.MethodDelete, teamPath+"/members/bad", "")
	expectStatus(t, "remove member bad user id", code, http.StatusBadRequest)

	teams := listTeamsHTTP(t, server, token)
	if len(teams) != 2 {
		t.Fatalf("listed teams = %d; want 2", len(teams))
	}
	if bodyString(findTeamRow(t, teams, teamID), "name") != "Renamed Team" {
		t.Errorf("listed renamed team = %v", teams)
	}

	code, deleted := doAdminRequest(t, server, token, http.MethodDelete,
		"/v1/admin/teams/"+strconv.FormatInt(secondID, 10), "")
	expectStatus(t, "delete team", code, http.StatusOK)
	if deleted["status"] != "ok" {
		t.Errorf("delete team body = %v; want status ok", deleted)
	}
	code, _ = doAdminRequest(t, server, token, http.MethodDelete,
		"/v1/admin/teams/"+strconv.FormatInt(secondID, 10), "")
	expectStatus(t, "delete team twice", code, http.StatusNotFound)
	teams = listTeamsHTTP(t, server, token)
	if len(teams) != 1 || bodyInt64(teams[0], "id") != teamID {
		t.Errorf("teams after delete = %v; want only team %d", teams, teamID)
	}
}

func TestAdminUserRoleWidening(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_user_role_widening")

	code, created := doAdminRequest(t, server, token, http.MethodPost, "/v1/admin/users",
		`{"email":"new-supervisor@example.com","displayName":"New Supervisor","role":"supervisor"}`)
	expectStatus(t, "create supervisor user", code, http.StatusCreated)
	if created["role"] != "supervisor" {
		t.Errorf("created user role = %v; want supervisor", created["role"])
	}
	supervisorID := bodyInt64(created, "id")

	code, invalid := doAdminRequest(t, server, token, http.MethodPost, "/v1/admin/users",
		`{"email":"bad-role@example.com","displayName":"Bad Role","role":"boss"}`)
	expectStatus(t, "create invalid role user", code, http.StatusUnprocessableEntity)
	if invalid["error"] != "role must be staff, supervisor, or admin" {
		t.Errorf("invalid role error = %v; want role validation message", invalid["error"])
	}

	supervisorPath := "/v1/admin/users/" + strconv.FormatInt(supervisorID, 10) + "/role"
	code, _ = doAdminRequest(t, server, token, http.MethodPatch, supervisorPath, `{"role":"staff"}`)
	expectStatus(t, "patch supervisor to staff", code, http.StatusOK)
	code, _ = doAdminRequest(t, server, token, http.MethodPatch, supervisorPath, `{"role":"admin"}`)
	expectStatus(t, "patch staff to admin", code, http.StatusOK)
	code, invalid = doAdminRequest(t, server, token, http.MethodPatch, supervisorPath, `{"role":"boss"}`)
	expectStatus(t, "patch invalid role", code, http.StatusUnprocessableEntity)
	if invalid["error"] != "role must be staff, supervisor, or admin" {
		t.Errorf("invalid patch role error = %v; want role validation message", invalid["error"])
	}
}

func TestTeamSupervisorsAndRoleDemotion(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_team_supervisors")
	adminID := teamUserID(t, server, "api-quote@example.com")
	supervisorOne := seedRoleUser(t, server, "sup-one@example.com", "Super One", "supervisor-password", "supervisor")
	supervisorTwo := seedRoleUser(t, server, "sup-two@example.com", "Super Two", "supervisor-password", "supervisor")
	staffID := seedRoleUser(t, server, "team-staff@example.com", "Team Staff", "staff-password", "staff")

	team := createTeamHTTP(t, server, token, "Operations")
	teamID := bodyInt64(team, "id")
	membersPath := "/v1/admin/teams/" + strconv.FormatInt(teamID, 10) + "/members/"
	setMember := func(userID int64, teamRole string) (int, map[string]any) {
		return doAdminRequest(t, server, token, http.MethodPut,
			membersPath+strconv.FormatInt(userID, 10), `{"teamRole":`+strconv.Quote(teamRole)+`}`)
	}

	code, member := setMember(supervisorOne, "supervisor")
	expectStatus(t, "assign first supervisor", code, http.StatusOK)
	if bodyInt64(member, "teamId") != teamID || bodyInt64(member, "userId") != supervisorOne {
		t.Errorf("assigned member ids = %v", member)
	}
	if bodyString(member, "email") != "sup-one@example.com" ||
		bodyString(member, "displayName") != "Super One" ||
		bodyString(member, "userRole") != "supervisor" ||
		bodyString(member, "teamRole") != "supervisor" ||
		member["isActive"] != true {
		t.Errorf("assigned supervisor member = %v", member)
	}
	if _, err := time.Parse(time.RFC3339, bodyString(member, "assignedAt")); err != nil {
		t.Errorf("assignedAt = %q; want RFC3339: %v", bodyString(member, "assignedAt"), err)
	}
	code, _ = setMember(supervisorTwo, "supervisor")
	expectStatus(t, "assign second supervisor", code, http.StatusOK)
	code, adminMember := setMember(adminID, "supervisor")
	expectStatus(t, "assign admin supervisor", code, http.StatusOK)
	if bodyString(adminMember, "userRole") != "admin" || bodyString(adminMember, "teamRole") != "supervisor" {
		t.Errorf("admin supervisor member = %v", adminMember)
	}
	code, staffMember := setMember(staffID, "member")
	expectStatus(t, "assign staff member", code, http.StatusOK)
	if bodyString(staffMember, "userRole") != "staff" || bodyString(staffMember, "teamRole") != "member" {
		t.Errorf("staff member = %v", staffMember)
	}

	code, rejected := setMember(staffID, "supervisor")
	expectStatus(t, "assign staff as supervisor", code, http.StatusUnprocessableEntity)
	if rejected["error"] != "user must have supervisor or admin role to supervise a team" {
		t.Errorf("staff supervisor error = %v", rejected["error"])
	}
	code, _ = setMember(staffID, "boss")
	expectStatus(t, "assign invalid team role", code, http.StatusUnprocessableEntity)
	code, _ = doAdminRequest(t, server, token, http.MethodPut, "/v1/admin/teams/999999/members/"+strconv.FormatInt(staffID, 10),
		`{"teamRole":"member"}`)
	expectStatus(t, "assign member to missing team", code, http.StatusNotFound)
	code, missingUser := doAdminRequest(t, server, token, http.MethodPut, membersPath+"999999", `{"teamRole":"member"}`)
	expectStatus(t, "assign missing user", code, http.StatusNotFound)
	if missingUser["error"] != "user not found" {
		t.Errorf("missing user error = %q; want user not found", missingUser["error"])
	}

	rows := listTeamsHTTP(t, server, token)
	row := findTeamRow(t, rows, teamID)
	members := mapList(t, row, "members")
	if len(members) != 4 {
		t.Fatalf("team members = %d; want 4", len(members))
	}
	supervisors := 0
	staffRole := ""
	for _, entry := range members {
		if bodyString(entry, "teamRole") == "supervisor" {
			supervisors++
		}
		if bodyInt64(entry, "userId") == staffID {
			staffRole = bodyString(entry, "teamRole")
		}
	}
	if supervisors != 3 {
		t.Errorf("team supervisors = %d; want 3", supervisors)
	}
	if staffRole != "member" {
		t.Errorf("staff team role after rejected supervisor assign = %q; want member", staffRole)
	}

	code, _ = doAdminRequest(t, server, token, http.MethodPatch,
		"/v1/admin/users/"+strconv.FormatInt(supervisorOne, 10)+"/role", `{"role":"staff"}`)
	expectStatus(t, "demote supervisor to staff", code, http.StatusOK)
	rows = listTeamsHTTP(t, server, token)
	row = findTeamRow(t, rows, teamID)
	demotedRole := ""
	demotedUserRole := ""
	for _, entry := range mapList(t, row, "members") {
		if bodyInt64(entry, "userId") == supervisorOne {
			demotedRole = bodyString(entry, "teamRole")
			demotedUserRole = bodyString(entry, "userRole")
		}
	}
	if demotedRole != "member" {
		t.Errorf("demoted supervisor teamRole = %q; want member", demotedRole)
	}
	if demotedUserRole != "staff" {
		t.Errorf("demoted supervisor userRole = %q; want staff", demotedUserRole)
	}

	code, removed := doAdminRequest(t, server, token, http.MethodDelete,
		membersPath+strconv.FormatInt(staffID, 10), "")
	expectStatus(t, "remove team member", code, http.StatusOK)
	if removed["status"] != "ok" {
		t.Errorf("remove member body = %v; want status ok", removed)
	}
	code, _ = doAdminRequest(t, server, token, http.MethodDelete,
		membersPath+strconv.FormatInt(staffID, 10), "")
	expectStatus(t, "remove missing team member", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, token, http.MethodDelete, "/v1/admin/teams/999999/members/1", "")
	expectStatus(t, "remove member from missing team", code, http.StatusNotFound)
}

func TestTeamAuthzGates(t *testing.T) {
	server, adminToken := testQuotationServer(t, "vera_api_team_authz")
	seedRoleUser(t, server, "authz-supervisor@example.com", "Authz Supervisor", "supervisor-password", "supervisor")
	staffID := seedRoleUser(t, server, "authz-staff@example.com", "Authz Staff", "staff-password", "staff")
	supervisorToken := doLogin(t, server, "authz-supervisor@example.com", "supervisor-password")
	staffToken := doLogin(t, server, "authz-staff@example.com", "staff-password")

	team := createTeamHTTP(t, server, adminToken, "Authz Team")
	teamID := bodyInt64(team, "id")
	teamPath := "/v1/admin/teams/" + strconv.FormatInt(teamID, 10)
	staffPath := strconv.FormatInt(staffID, 10)
	cases := []struct{ method, path, body string }{
		{http.MethodGet, "/v1/admin/teams", ""},
		{http.MethodPost, "/v1/admin/teams", `{"name":"Forbidden"}`},
		{http.MethodPatch, teamPath, `{"name":"Forbidden"}`},
		{http.MethodDelete, teamPath, ""},
		{http.MethodPut, teamPath + "/members/" + staffPath, `{"teamRole":"member"}`},
		{http.MethodDelete, teamPath + "/members/" + staffPath, ""},
		{http.MethodGet, "/v1/admin/users", ""},
	}
	for _, actor := range []struct{ name, token string }{
		{"supervisor", supervisorToken},
		{"staff", staffToken},
	} {
		for _, tc := range cases {
			code, _ := doAdminRequest(t, server, actor.token, tc.method, tc.path, tc.body)
			if code != http.StatusForbidden {
				t.Errorf("%s %s as %s = %d; want 403", tc.method, tc.path, actor.name, code)
			}
		}
	}
}

func TestTeamSupervisorSessionAccess(t *testing.T) {
	server, _ := testQuotationServer(t, "vera_api_team_supervisor_access")
	seedRoleUser(t, server, "access-supervisor@example.com", "Access Supervisor", "supervisor-password", "supervisor")
	token := doLogin(t, server, "access-supervisor@example.com", "supervisor-password")

	code, me := doAdminRequest(t, server, token, http.MethodGet, "/v1/auth/me", "")
	expectStatus(t, "supervisor me", code, http.StatusOK)
	if me["role"] != "supervisor" {
		t.Errorf("supervisor me role = %v; want supervisor", me["role"])
	}
	for _, path := range []string{"/v1/quotations", "/v1/purchase-orders", "/v1/home/summary"} {
		code, body := doAdminRequest(t, server, token, http.MethodGet, path, "")
		if code != http.StatusOK {
			t.Errorf("supervisor GET %s = %d (%v); want 200", path, code, body)
		}
	}
}

func TestTwoTenantHTTPTeamIsolation(t *testing.T) {
	const identity = "vera_api_team_two_tenant"
	server, tokenA := testQuotationServer(t, identity)
	orgB, tokenB, adminBID := provisionSecondAPIOrg(t, server, "PT Beta Teams",
		"beta-teams@example.com", "beta-password")
	if orgB == testOrgID(t, server.database) {
		t.Fatal("second organization reused the first organization id")
	}
	teamA := createTeamHTTP(t, server, tokenA, "Alpha Team")
	teamAID := bodyInt64(teamA, "id")
	teamAPath := "/v1/admin/teams/" + strconv.FormatInt(teamAID, 10)
	memberA := seedRoleUser(t, server, "alpha-team-member@example.com", "Alpha Member", "member-password", "staff")
	code, _ := doAdminRequest(t, server, tokenA, http.MethodPut,
		teamAPath+"/members/"+strconv.FormatInt(memberA, 10), `{"teamRole":"member"}`)
	expectStatus(t, "add alpha team member", code, http.StatusOK)
	teamB := createTeamHTTP(t, server, tokenB, "Beta Team")
	teamBID := bodyInt64(teamB, "id")
	teamBPath := "/v1/admin/teams/" + strconv.FormatInt(teamBID, 10)

	code, _ = doAdminRequest(t, server, tokenB, http.MethodPatch, teamAPath, `{"name":"Hijacked"}`)
	expectStatus(t, "beta rename alpha team", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodDelete, teamAPath, "")
	expectStatus(t, "beta delete alpha team", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPut,
		teamBPath+"/members/"+strconv.FormatInt(memberA, 10), `{"teamRole":"member"}`)
	expectStatus(t, "beta add alpha user to beta team", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPut,
		teamAPath+"/members/"+strconv.FormatInt(adminBID, 10), `{"teamRole":"member"}`)
	expectStatus(t, "beta add beta admin to alpha team", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodDelete,
		teamAPath+"/members/"+strconv.FormatInt(memberA, 10), "")
	expectStatus(t, "beta remove alpha member", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodDelete,
		teamBPath+"/members/"+strconv.FormatInt(memberA, 10), "")
	expectStatus(t, "beta remove foreign member from beta team", code, http.StatusNotFound)

	betaTeams := listTeamsHTTP(t, server, tokenB)
	if len(betaTeams) != 1 || bodyInt64(betaTeams[0], "id") != teamBID ||
		bodyString(betaTeams[0], "name") != "Beta Team" {
		t.Errorf("beta teams = %v; want only Beta Team", betaTeams)
	}
	alphaTeams := listTeamsHTTP(t, server, tokenA)
	if len(alphaTeams) != 1 || bodyInt64(alphaTeams[0], "id") != teamAID ||
		bodyString(alphaTeams[0], "name") != "Alpha Team" {
		t.Errorf("alpha teams = %v; want only Alpha Team unchanged", alphaTeams)
	}
	alphaMembers := mapList(t, alphaTeams[0], "members")
	if len(alphaMembers) != 1 || bodyInt64(alphaMembers[0], "userId") != memberA {
		t.Errorf("alpha team members = %v; want alpha member intact", alphaMembers)
	}
}
