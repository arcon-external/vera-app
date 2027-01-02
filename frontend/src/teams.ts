import type { backend } from "@backend/models";

export type ManagedUser = backend.ManagedUser;
export type ManagedTeam = backend.ManagedTeam;
export type ManagedTeamMember = backend.ManagedTeamMember;

export interface TeamRoleCounts {
  supervisors: number;
  members: number;
}

export function formatUserRole(role: string): string {
  if (role === "admin") return "Admin";
  if (role === "supervisor") return "Supervisor";
  return "Staff";
}

export function canHoldSupervisorSeat(userRole: string): boolean {
  return userRole === "supervisor" || userRole === "admin";
}

export function unassignedActiveStaff(
  users: ManagedUser[],
  teams: ManagedTeam[]
): ManagedUser[] {
  const assigned = new Set<number>();
  for (const team of teams) {
    for (const member of team.members ?? []) {
      assigned.add(member.userId);
    }
  }
  return users.filter(
    (user) =>
      user.IsActive &&
      user.Role === "staff" &&
      !assigned.has(user.ID)
  );
}

export function teamNeedsSupervisor(team: ManagedTeam): boolean {
  const members = team.members ?? [];
  return (
    members.length > 0 &&
    members.every(
      (member) => member.teamRole !== "supervisor" || !member.isActive
    )
  );
}

function compareManagedUsers(a: ManagedUser, b: ManagedUser): number {
  const byName = a.DisplayName.toLowerCase().localeCompare(
    b.DisplayName.toLowerCase()
  );
  if (byName !== 0) return byName;
  return a.Email.localeCompare(b.Email);
}

export function sortedActiveUsers(users: ManagedUser[]): ManagedUser[] {
  return users.filter((user) => user.IsActive).sort(compareManagedUsers);
}

export function availableUsersForTeamFromSorted(
  sortedUsers: ManagedUser[],
  team: ManagedTeam
): ManagedUser[] {
  const memberIds = new Set<number>();
  for (const member of team.members ?? []) {
    memberIds.add(member.userId);
  }
  return sortedUsers.filter((user) => !memberIds.has(user.ID));
}

export function availableUsersForTeam(
  users: ManagedUser[],
  team: ManagedTeam
): ManagedUser[] {
  return availableUsersForTeamFromSorted(sortedActiveUsers(users), team);
}

export function memberTeamCounts(teams: ManagedTeam[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const team of teams) {
    const seen = new Set<number>();
    for (const member of team.members ?? []) {
      if (seen.has(member.userId)) continue;
      seen.add(member.userId);
      counts.set(member.userId, (counts.get(member.userId) ?? 0) + 1);
    }
  }
  return counts;
}

export function teamRoleCounts(team: ManagedTeam): TeamRoleCounts {
  let supervisors = 0;
  let members = 0;
  for (const member of team.members ?? []) {
    if (member.teamRole === "supervisor") {
      supervisors += 1;
    } else if (member.teamRole === "member") {
      members += 1;
    }
  }
  return { supervisors, members };
}
