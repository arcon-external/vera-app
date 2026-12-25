import { describe, expect, it } from "vitest";
import { NEXT_UP_SOURCES } from "./sources";
import { WORKSPACES } from "./workspaces";
import type { WorkspaceId } from "../home";

/** Every enabled workspace must have a Next up source. */
export function unregisteredWorkspaces(
  workspaces: { id: WorkspaceId; enabled: boolean }[],
  sources: { workspace: WorkspaceId }[]
): WorkspaceId[] {
  return workspaces.filter((w) => w.enabled && !sources.some((s) => s.workspace === w.id)).map((w) => w.id);
}

describe("Next up registry guard (issue #748)", () => {
  it("every enabled workspace has a source", () => {
    expect(unregisteredWorkspaces(WORKSPACES, NEXT_UP_SOURCES)).toEqual([]);
  });

  it("Delivery Order and Invoice are currently disabled and register nothing", () => {
    const off = WORKSPACES.filter((w) => !w.enabled).map((w) => w.id);
    expect(off).toEqual(["do", "invoice"]);
    for (const id of off) expect(NEXT_UP_SOURCES.some((s) => s.workspace === id)).toBe(false);
  });

  it("fails for an enabled workspace without a source (red proof)", () => {
    const withEnabledDo = WORKSPACES.map((w) => (w.id === "do" ? { ...w, enabled: true } : w));
    expect(unregisteredWorkspaces(withEnabledDo, NEXT_UP_SOURCES)).toEqual(["do"]);
  });
});
