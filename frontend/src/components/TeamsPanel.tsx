import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CreateTeam,
  DeleteTeam,
  RemoveTeamMember,
  RenameTeam,
  SetTeamMember,
} from "@backend/backend/AdminAPI";
import { errorMessage } from "../errors";
import {
  availableUsersForTeamFromSorted,
  canHoldSupervisorSeat,
  formatUserRole,
  sortedActiveUsers,
  teamNeedsSupervisor,
  teamRoleCounts,
  unassignedActiveStaff,
  type ManagedTeam,
  type ManagedTeamMember,
  type ManagedUser,
} from "../teams";
import { useToast } from "../toast";
import { Select } from "./Select";
import { Badge, Button, Card, StatusBanner, fieldClass } from "./ui";

interface TeamsPanelProps {
  users: ManagedUser[];
  teams: ManagedTeam[];
  onRefresh: () => Promise<void>;
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
}

export function TeamsPanel({
  users,
  teams,
  onRefresh,
  createOpen,
  onCreateOpenChange,
}: TeamsPanelProps) {
  const [newName, setNewName] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const { pushToast } = useToast();
  const unassigned = useMemo(
    () => unassignedActiveStaff(users, teams),
    [users, teams]
  );
  const activeUsers = useMemo(() => sortedActiveUsers(users), [users]);

  useEffect(() => {
    if (!createOpen) setNewName("");
  }, [createOpen]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name || createBusy) return;
    setCreateBusy(true);
    try {
      const created = await CreateTeam(name);
      pushToast("success", `Team ${created.name} created.`);
      setNewName("");
      onCreateOpenChange(false);
      await onRefresh();
    } catch (err: unknown) {
      pushToast("error", errorMessage(err, "We couldn't create this team."));
    } finally {
      setCreateBusy(false);
    }
  };

  const cancelCreate = () => {
    setNewName("");
    onCreateOpenChange(false);
  };

  return (
    <div className="space-y-4">
      {unassigned.length > 0 ? (
        <StatusBanner tone="warning">
          <span className="font-medium">
            {unassigned.length}{" "}
            {unassigned.length === 1
              ? "active staff member isn't"
              : "active staff members aren't"}{" "}
            in a team yet:
          </span>{" "}
          {unassigned
            .map((user) => `${user.DisplayName} (${user.Email})`)
            .join(", ")}
          . Assign them to a team so supervisors can review their work once
          approvals are enabled.
        </StatusBanner>
      ) : null}

      {createOpen ? (
        <Card className="p-4">
          <form
            onSubmit={(event) => void handleCreate(event)}
            className="flex flex-wrap items-end gap-2.5"
          >
            <label className="flex min-w-[220px] flex-1 flex-col gap-1">
              <span className="text-caption font-medium text-ink-600">
                Team name
              </span>
              <input
                type="text"
                autoFocus
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="e.g. Sales Batam"
                aria-label="Team name"
                className={fieldClass}
              />
            </label>
            <Button
              type="submit"
              variant="primary"
              busy={createBusy}
              disabled={!newName.trim()}
            >
              {createBusy ? "Creating…" : "Create team"}
            </Button>
            <Button type="button" variant="secondary" onClick={cancelCreate}>
              Cancel
            </Button>
          </form>
        </Card>
      ) : null}

      {teams.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <p className="text-lead font-medium text-ink-900">No teams yet</p>
          <p className="max-w-md text-body text-ink-500">
            Create a team to group staff under supervisors.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4">
          {teams.map((team) => (
            <TeamCard key={team.id} team={team} users={activeUsers} onRefresh={onRefresh} />
          ))}
        </div>
      )}
    </div>
  );
}

function TeamCard({
  team,
  users,
  onRefresh,
}: {
  team: ManagedTeam;
  users: ManagedUser[];
  onRefresh: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState(team.name);
  const [renameBusy, setRenameBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<number | null>(null);
  const [addUserId, setAddUserId] = useState<number | "">("");
  const [addRole, setAddRole] = useState<"member" | "supervisor">("member");
  const [addBusy, setAddBusy] = useState(false);
  const counts = teamRoleCounts(team);
  const available = useMemo(
    () => availableUsersForTeamFromSorted(users, team),
    [users, team]
  );
  const selectedUser = useMemo(
    () =>
      available.find(
        (user) => typeof addUserId === "number" && user.ID === addUserId
      ) ?? null,
    [available, addUserId]
  );
  const selectedIsStaff =
    selectedUser !== null && !canHoldSupervisorSeat(selectedUser.Role);

  useEffect(() => {
    if (
      typeof addUserId === "number" &&
      !available.some((user) => user.ID === addUserId)
    ) {
      setAddUserId("");
      setAddRole("member");
    }
  }, [available, addUserId]);

  const startRename = () => {
    setRenameText(team.name);
    setRenaming(true);
    setConfirmDelete(false);
  };

  const cancelRename = () => {
    setRenameText(team.name);
    setRenaming(false);
  };

  const handleRename = async (event: FormEvent) => {
    event.preventDefault();
    const next = renameText.trim();
    if (!next || renameBusy) return;
    if (next === team.name) {
      setRenaming(false);
      return;
    }
    setRenameBusy(true);
    try {
      await RenameTeam(team.id, next);
      pushToast("success", `Team renamed to ${next}.`);
      setRenameText(next);
      setRenaming(false);
      await onRefresh();
    } catch (err: unknown) {
      pushToast("error", errorMessage(err, "We couldn't rename this team."));
    } finally {
      setRenameBusy(false);
    }
  };

  const handleDelete = async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    try {
      await DeleteTeam(team.id);
      pushToast("success", `Team ${team.name} deleted.`);
      await onRefresh();
    } catch (err: unknown) {
      pushToast("error", errorMessage(err, "We couldn't delete this team."));
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleRoleChange = async (
    member: ManagedTeamMember,
    next: string
  ) => {
    const nextRole = next === "supervisor" ? "supervisor" : "member";
    if (
      nextRole === member.teamRole ||
      busyMemberId !== null ||
      !canHoldSupervisorSeat(member.userRole)
    ) {
      return;
    }
    setBusyMemberId(member.userId);
    try {
      await SetTeamMember(team.id, member.userId, nextRole);
      pushToast(
        "success",
        `${member.displayName} is now ${
          nextRole === "supervisor" ? "a supervisor" : "a member"
        } in ${team.name}.`
      );
      await onRefresh();
    } catch (err: unknown) {
      pushToast(
        "error",
        errorMessage(err, "We couldn't update this team role.")
      );
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemove = async (member: ManagedTeamMember) => {
    if (busyMemberId !== null) return;
    setBusyMemberId(member.userId);
    try {
      await RemoveTeamMember(team.id, member.userId);
      pushToast(
        "success",
        `${member.displayName} removed from ${team.name}.`
      );
      await onRefresh();
    } catch (err: unknown) {
      pushToast("error", errorMessage(err, "We couldn't remove this member."));
    } finally {
      setBusyMemberId(null);
    }
  };

  const handlePickUser = (value: string | number) => {
    if (value === "") {
      setAddUserId("");
      setAddRole("member");
      return;
    }
    const id = typeof value === "number" ? value : Number(value);
    const picked = available.find((user) => user.ID === id) ?? null;
    setAddUserId(id);
    if (picked === null || !canHoldSupervisorSeat(picked.Role)) {
      setAddRole("member");
    }
  };

  const handleAddMember = async () => {
    if (selectedUser === null || addBusy) return;
    const memberRole =
      selectedIsStaff || addRole !== "supervisor" ? "member" : "supervisor";
    setAddBusy(true);
    try {
      await SetTeamMember(team.id, selectedUser.ID, memberRole);
      pushToast(
        "success",
        `${selectedUser.DisplayName} added to ${team.name}.`
      );
      setAddUserId("");
      setAddRole("member");
      await onRefresh();
    } catch (err: unknown) {
      pushToast("error", errorMessage(err, "We couldn't add this member."));
    } finally {
      setAddBusy(false);
    }
  };

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-rule bg-paper-subtle px-4 py-3.5">
        {renaming ? (
          <form
            onSubmit={(event) => void handleRename(event)}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
          >
            <input
              type="text"
              autoFocus
              value={renameText}
              onChange={(event) => setRenameText(event.target.value)}
              aria-label={`Rename ${team.name}`}
              className={`${fieldClass} min-w-[180px] max-w-sm flex-1`}
            />
            <Button
              type="submit"
              variant="primary"
              size="xs"
              busy={renameBusy}
              disabled={!renameText.trim()}
            >
              Save
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={cancelRename}>
              Cancel
            </Button>
          </form>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold text-ink-950">
                {team.name}
              </span>
              {counts.supervisors > 0 ? (
                <Badge tone="accent">
                  {counts.supervisors}{" "}
                  {counts.supervisors === 1 ? "supervisor" : "supervisors"}
                </Badge>
              ) : null}
              <Badge tone="neutral">
                {counts.members} {counts.members === 1 ? "member" : "members"}
              </Badge>
              {teamNeedsSupervisor(team) ? (
                <Badge tone="warning">No supervisor</Badge>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              {confirmDelete ? (
                <>
                  <Button
                    variant="danger"
                    size="xs"
                    busy={deleteBusy}
                    onClick={() => void handleDelete()}
                  >
                    Confirm delete
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="secondary" size="xs" onClick={startRename}>
                    Rename
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setRenaming(false);
                      setConfirmDelete(true);
                    }}
                    className="!text-danger-600 hover:!bg-danger-50 hover:!text-danger-600"
                  >
                    Delete
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {team.members.map((member) => {
        const canSupervise = canHoldSupervisorSeat(member.userRole);
        return (
          <div
            key={member.userId}
            className="grid grid-cols-1 gap-2 border-b border-rule px-4 py-3 md:grid-cols-[minmax(180px,1.4fr)_110px_180px_auto] md:items-center md:gap-2.5"
          >
            <div className="min-w-0">
              <div className="truncate font-medium text-ink-950">
                {member.displayName}
              </div>
              <div className="truncate text-caption text-ink-500">
                {member.email}
              </div>
            </div>
            <div>
              <Badge
                tone={member.userRole === "supervisor" ? "accent" : "neutral"}
              >
                {formatUserRole(member.userRole)}
              </Badge>
            </div>
            <div>
              <Select
                value={canSupervise ? member.teamRole : "member"}
                ariaLabel={`Team role for ${member.email}`}
                disabled={!canSupervise || busyMemberId !== null}
                options={[
                  { value: "member", label: "Member" },
                  { value: "supervisor", label: "Team supervisor" },
                ]}
                onChange={(next) => void handleRoleChange(member, String(next))}
              />
            </div>
            <div className="md:justify-self-end">
              <Button
                variant="ghost"
                size="xs"
                disabled={busyMemberId !== null}
                aria-label={`Remove ${member.email} from ${team.name}`}
                onClick={() => void handleRemove(member)}
                className="!text-danger-600 hover:!bg-danger-50 hover:!text-danger-600"
              >
                Remove
              </Button>
            </div>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-2 bg-paper px-4 py-2.5">
        <div className="min-w-[220px] flex-1 md:max-w-[320px]">
          <Select
            value={addUserId}
            ariaLabel={`Add member to ${team.name}`}
            disabled={available.length === 0}
            options={[
              { value: "", label: "Select person to add…" },
              ...available.map((user) => ({
                value: user.ID,
                label: `${user.DisplayName} (${formatUserRole(user.Role)})`,
              })),
            ]}
            onChange={handlePickUser}
          />
        </div>
        <div className="w-auto shrink-0">
          <Select
            value={selectedIsStaff ? "member" : addRole}
            ariaLabel={`New member team role for ${team.name}`}
            disabled={selectedIsStaff}
            className="w-auto"
            options={[
              { value: "member", label: "Member" },
              { value: "supervisor", label: "Supervisor" },
            ]}
            onChange={(next) =>
              setAddRole(next === "supervisor" ? "supervisor" : "member")
            }
          />
        </div>
        <Button
          variant="primary"
          size="xs"
          busy={addBusy}
          disabled={selectedUser === null}
          onClick={() => void handleAddMember()}
        >
          Add member
        </Button>
        {selectedIsStaff ? (
          <span className="text-caption text-ink-500">
            Staff accounts join as members; promote to Supervisor or Admin on
            People to supervise.
          </span>
        ) : null}
      </div>
    </Card>
  );
}
