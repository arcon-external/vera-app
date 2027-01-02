package api

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"

	"vera-app/backend/store"
)

type teamMemberDTO struct {
	TeamID      int64  `json:"teamId"`
	UserID      int64  `json:"userId"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	UserRole    string `json:"userRole"`
	IsActive    bool   `json:"isActive"`
	TeamRole    string `json:"teamRole"`
	AssignedAt  string `json:"assignedAt"`
}

type teamDTO struct {
	ID        int64           `json:"id"`
	Name      string          `json:"name"`
	CreatedAt string          `json:"createdAt"`
	UpdatedAt string          `json:"updatedAt"`
	Members   []teamMemberDTO `json:"members"`
}

func teamMemberDTOFrom(member store.TeamMember) teamMemberDTO {
	return teamMemberDTO{
		TeamID:      member.TeamID,
		UserID:      member.UserID,
		Email:       member.Email,
		DisplayName: member.DisplayName,
		UserRole:    member.UserRole,
		IsActive:    member.IsActive,
		TeamRole:    member.TeamRole,
		AssignedAt:  member.AssignedAt.Format(time.RFC3339),
	}
}

func teamDTOFrom(team store.Team) teamDTO {
	members := make([]teamMemberDTO, 0, len(team.Members))
	for _, member := range team.Members {
		members = append(members, teamMemberDTOFrom(member))
	}
	return teamDTO{
		ID:        team.ID,
		Name:      team.Name,
		CreatedAt: team.CreatedAt.Format(time.RFC3339),
		UpdatedAt: team.UpdatedAt.Format(time.RFC3339),
		Members:   members,
	}
}

func parseTeamID(context echo.Context) (int64, bool) {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		_ = context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid team id"})
		return 0, false
	}
	return id, true
}

func parseTeamUserID(context echo.Context) (int64, bool) {
	id, err := strconv.ParseInt(context.Param("userId"), 10, 64)
	if err != nil || id < 1 {
		_ = context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid user id"})
		return 0, false
	}
	return id, true
}

func (s *Server) listTeams(context echo.Context) error {
	teams, err := s.database.ListTeams(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list teams"})
	}
	result := make([]teamDTO, 0, len(teams))
	for _, team := range teams {
		result = append(result, teamDTOFrom(team))
	}
	return context.JSON(http.StatusOK, map[string]any{"teams": result})
}

func (s *Server) createTeam(context echo.Context) error {
	var request struct {
		Name string `json:"name"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	team, err := s.database.CreateTeam(context.Request().Context(), request.Name)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrTeamInvalidName):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": store.ErrTeamInvalidName.Error()})
		case errors.Is(err, store.ErrTeamNameExists):
			return context.JSON(http.StatusConflict, map[string]string{"error": store.ErrTeamNameExists.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "create team"})
		}
	}
	actorID := requestUser(context).ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "team.create", nil, team.Name)
	return context.JSON(http.StatusCreated, teamDTOFrom(team))
}

func (s *Server) renameTeam(context echo.Context) error {
	id, ok := parseTeamID(context)
	if !ok {
		return nil
	}
	var request struct {
		Name string `json:"name"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	team, err := s.database.RenameTeam(context.Request().Context(), id, request.Name)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrTeamNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": store.ErrTeamNotFound.Error()})
		case errors.Is(err, store.ErrTeamInvalidName):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": store.ErrTeamInvalidName.Error()})
		case errors.Is(err, store.ErrTeamNameExists):
			return context.JSON(http.StatusConflict, map[string]string{"error": store.ErrTeamNameExists.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "rename team"})
		}
	}
	actorID := requestUser(context).ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "team.rename", nil, team.Name)
	return context.JSON(http.StatusOK, teamDTOFrom(team))
}

func (s *Server) deleteTeam(context echo.Context) error {
	id, ok := parseTeamID(context)
	if !ok {
		return nil
	}
	if err := s.database.DeleteTeam(context.Request().Context(), id); err != nil {
		if errors.Is(err, store.ErrTeamNotFound) {
			return context.JSON(http.StatusNotFound, map[string]string{"error": store.ErrTeamNotFound.Error()})
		}
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "delete team"})
	}
	actorID := requestUser(context).ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "team.delete", nil, strconv.FormatInt(id, 10))
	return context.JSON(http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) setTeamMember(context echo.Context) error {
	teamID, ok := parseTeamID(context)
	if !ok {
		return nil
	}
	userID, ok := parseTeamUserID(context)
	if !ok {
		return nil
	}
	var request struct {
		TeamRole string `json:"teamRole"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	member, err := s.database.SetTeamMember(context.Request().Context(), teamID, userID, request.TeamRole)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrTeamNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": store.ErrTeamNotFound.Error()})
		case errors.Is(err, pgx.ErrNoRows):
			return context.JSON(http.StatusNotFound, map[string]string{"error": "user not found"})
		case errors.Is(err, store.ErrTeamInvalidRole):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": store.ErrTeamInvalidRole.Error()})
		case errors.Is(err, store.ErrSupervisorRoleRequired):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "user must have supervisor or admin role to supervise a team"})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "update team member"})
		}
	}
	actorID := requestUser(context).ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "team.member.set", nil,
		strconv.FormatInt(teamID, 10)+":"+strconv.FormatInt(userID, 10)+":"+member.TeamRole)
	return context.JSON(http.StatusOK, teamMemberDTOFrom(member))
}

func (s *Server) removeTeamMember(context echo.Context) error {
	teamID, ok := parseTeamID(context)
	if !ok {
		return nil
	}
	userID, ok := parseTeamUserID(context)
	if !ok {
		return nil
	}
	if err := s.database.RemoveTeamMember(context.Request().Context(), teamID, userID); err != nil {
		switch {
		case errors.Is(err, store.ErrTeamNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": store.ErrTeamNotFound.Error()})
		case errors.Is(err, store.ErrTeamMemberNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": store.ErrTeamMemberNotFound.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "remove team member"})
		}
	}
	actorID := requestUser(context).ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "team.member.remove", nil,
		strconv.FormatInt(teamID, 10)+":"+strconv.FormatInt(userID, 10))
	return context.JSON(http.StatusOK, map[string]string{"status": "ok"})
}
