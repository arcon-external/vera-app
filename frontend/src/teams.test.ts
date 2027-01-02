import { describe, expect, it } from "vitest";
import {
  availableUsersForTeam,
  canHoldSupervisorSeat,
  formatUserRole,
  memberTeamCounts,
  teamNeedsSupervisor,
  teamRoleCounts,
  unassignedActiveStaff,
  type ManagedTeam,
  type ManagedTeamMember,
  type ManagedUser,
} from "./teams";

function user(
  id: number,
  overrides: Partial<ManagedUser> = {}
): ManagedUser {
  return {
    ID: id,
    Email: `user${id}@example.com`,
    DisplayName: `User ${id}`,
    Role: "staff",
    IsActive: true,
    MustChangePassword: false,
    LastLoginAt: "",
    ...overrides,
  };
}

function member(
  userId: number,
  overrides: Partial<ManagedTeamMember> = {}
): ManagedTeamMember {
  return {
    teamId: 1,
    userId,
    email: `user${userId}@example.com`,
    displayName: `User ${userId}`,
    userRole: "staff",
    teamRole: "member",
    isActive: true,
    assignedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function team(
  id: number,
  members: ManagedTeamMember[] = [],
  overrides: Partial<ManagedTeam> = {}
): ManagedTeam {
  return {
    id,
    name: `Team ${id}`,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    members,
    ...overrides,
  } as ManagedTeam;
}

describe("formatUserRole", () => {
  it("formats admin, supervisor and fallback roles", () => {
    expect(formatUserRole("admin")).toBe("Admin");
    expect(formatUserRole("supervisor")).toBe("Supervisor");
    expect(formatUserRole("staff")).toBe("Staff");
    expect(formatUserRole("")).toBe("Staff");
    expect(formatUserRole("unknown")).toBe("Staff");
  });
});

describe("canHoldSupervisorSeat", () => {
  it("allows supervisors and admins only", () => {
    expect(canHoldSupervisorSeat("supervisor")).toBe(true);
    expect(canHoldSupervisorSeat("admin")).toBe(true);
    expect(canHoldSupervisorSeat("staff")).toBe(false);
    expect(canHoldSupervisorSeat("")).toBe(false);
  });
});

describe("unassignedActiveStaff", () => {
  it("returns empty for empty inputs", () => {
    expect(unassignedActiveStaff([], [])).toEqual([]);
  });

  it("returns active staff who are not in any team", () => {
    const users = [
      user(1, { DisplayName: "A Staff", Role: "staff" }),
      user(2, { DisplayName: "B Staff", Role: "staff" }),
      user(3, { DisplayName: "C Admin", Role: "admin" }),
      user(4, { DisplayName: "D Supervisor", Role: "supervisor" }),
      user(5, { DisplayName: "E Inactive", Role: "staff", IsActive: false }),
    ];
    const teams = [
      team(1, [member(1, { teamRole: "member" })]),
      team(2, [member(3, { teamRole: "supervisor", userRole: "admin" })]),
    ];
    expect(unassignedActiveStaff(users, teams).map((u) => u.ID)).toEqual([2]);
  });

  it("does not flag staff assigned to multiple teams", () => {
    const users = [user(1), user(2)];
    const teams = [
      team(1, [
        member(1, { teamRole: "supervisor", userRole: "supervisor" }),
        member(2, { teamRole: "member" }),
      ]),
      team(2, [member(1, { teamRole: "supervisor", userRole: "supervisor" })]),
    ];
    expect(unassignedActiveStaff(users, teams)).toEqual([]);
  });

  it("includes inactive team membership rows when deciding assignment", () => {
    const users = [user(1, { IsActive: true, Role: "staff" })];
    const teams = [
      team(1, [member(1, { isActive: false, teamRole: "member" })]),
    ];
    expect(unassignedActiveStaff(users, teams)).toEqual([]);
  });
});

describe("teamNeedsSupervisor", () => {
  it("is false for an empty team", () => {
    expect(teamNeedsSupervisor(team(1))).toBe(false);
  });

  it("is true when members exist without any supervisor", () => {
    expect(
      teamNeedsSupervisor(team(1, [member(1, { teamRole: "member" })]))
    ).toBe(true);
  });

  it("is false with one active supervisor and true when all supervisors are inactive", () => {
    const active = team(1, [
      member(1, { teamRole: "supervisor", userRole: "supervisor" }),
      member(2, { teamRole: "member" }),
    ]);
    expect(teamNeedsSupervisor(active)).toBe(false);

    const inactive = team(2, [
      member(1, { teamRole: "supervisor", userRole: "supervisor", isActive: false }),
      member(2, { teamRole: "member" }),
    ]);
    expect(teamNeedsSupervisor(inactive)).toBe(true);
  });

  it("supports multiple supervisors per team", () => {
    const leaders = team(1, [
      member(1, {
        teamRole: "supervisor",
        userRole: "supervisor",
        isActive: true,
      }),
      member(2, { teamRole: "supervisor", userRole: "admin", isActive: true }),
      member(3, { teamRole: "member", isActive: true }),
    ]);
    expect(teamNeedsSupervisor(leaders)).toBe(false);
  });

  it("is true when an inactive supervisor is the only supervisor", () => {
    const leaders = team(1, [
      member(1, {
        teamRole: "supervisor",
        userRole: "supervisor",
        isActive: false,
      }),
      member(2, { teamRole: "member", isActive: true }),
    ]);
    expect(teamNeedsSupervisor(leaders)).toBe(true);
  });
});

describe("availableUsersForTeam", () => {
  it("returns empty when no users are available", () => {
    expect(availableUsersForTeam([], team(1))).toEqual([]);
  });

  it("excludes inactive users and existing members", () => {
    const users = [
      user(1, { DisplayName: "Alice" }),
      user(2, { DisplayName: "Bob", IsActive: false }),
      user(3, { DisplayName: "Cara", Role: "supervisor" }),
      user(4, { DisplayName: "Dan", Role: "admin" }),
    ];
    const current = team(1, [member(3)]);
    expect(availableUsersForTeam(users, current).map((u) => u.ID)).toEqual([
      1, 4,
    ]);
  });

  it("sorts by display name case-insensitively then email", () => {
    const users = [
      user(1, { DisplayName: "zara", Email: "zara@example.com" }),
      user(2, { DisplayName: "Alice", Email: "alice-b@example.com" }),
      user(3, { DisplayName: "alice", Email: "alice-a@example.com" }),
      user(4, { DisplayName: "bob", Email: "bob@example.com" }),
    ];
    expect(availableUsersForTeam(users, team(1)).map((u) => u.ID)).toEqual([
      3, 2, 4, 1,
    ]);
  });
});

describe("memberTeamCounts", () => {
  it("returns an empty map for no teams", () => {
    expect(memberTeamCounts([]).size).toBe(0);
  });

  it("counts each team a user belongs to", () => {
    const teams = [
      team(1, [
        member(1, { teamRole: "supervisor", userRole: "supervisor" }),
        member(2, { teamRole: "member" }),
      ]),
      team(2, [
        member(1, { teamRole: "member", userRole: "supervisor" }),
        member(3, { teamRole: "member" }),
      ]),
      team(3, []),
    ];
    const counts = memberTeamCounts(teams);
    expect(counts.get(1)).toBe(2);
    expect(counts.get(2)).toBe(1);
    expect(counts.get(3)).toBe(1);
    expect(counts.get(999)).toBeUndefined();
  });

  it("counts duplicate rows in one team once", () => {
    const teams = [
      team(1, [member(1), member(1)]),
      team(2, [member(1)]),
    ];
    expect(memberTeamCounts(teams).get(1)).toBe(2);
  });
});

describe("teamRoleCounts", () => {
  it("returns zeros for an empty team", () => {
    expect(teamRoleCounts(team(1))).toEqual({ supervisors: 0, members: 0 });
  });

  it("counts supervisors and members including inactive rows", () => {
    const current = team(1, [
      member(1, { teamRole: "supervisor", userRole: "supervisor" }),
      member(2, {
        teamRole: "supervisor",
        userRole: "admin",
        isActive: false,
      }),
      member(3, { teamRole: "member" }),
      member(4, { teamRole: "member", isActive: false }),
    ]);
    expect(teamRoleCounts(current)).toEqual({ supervisors: 2, members: 2 });
  });

  it("ignores unknown team roles", () => {
    const current = team(1, [
      member(1, { teamRole: "member" }),
      member(2, { teamRole: "observer" }),
    ]);
    expect(teamRoleCounts(current)).toEqual({ supervisors: 0, members: 1 });
  });
});
