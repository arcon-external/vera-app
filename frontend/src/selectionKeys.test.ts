import { describe, expect, it } from "vitest";
import { isDeleteSelectionKey } from "./selectionKeys";

const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("isDeleteSelectionKey", () => {
  it("mac accepts Backspace and Delete", () => {
    expect(isDeleteSelectionKey(key("Backspace"), "mac")).toBe(true);
    expect(isDeleteSelectionKey(key("Delete"), "mac")).toBe(true);
  });

  it("other platforms accept Delete only", () => {
    expect(isDeleteSelectionKey(key("Delete"), "other")).toBe(true);
    expect(isDeleteSelectionKey(key("Backspace"), "other")).toBe(false);
  });

  it("refuses any modifier on either platform", () => {
    for (const platform of ["mac", "other"] as const) {
      for (const mod of ["metaKey", "ctrlKey", "altKey", "shiftKey"] as const) {
        expect(
          isDeleteSelectionKey(key("Delete", { [mod]: true }), platform)
        ).toBe(false);
      }
    }
    expect(isDeleteSelectionKey(key("Backspace", { metaKey: true }), "mac")).toBe(false);
  });

  it("ignores other keys", () => {
    expect(isDeleteSelectionKey(key("a"), "mac")).toBe(false);
    expect(isDeleteSelectionKey(key("Escape"), "other")).toBe(false);
  });
});
