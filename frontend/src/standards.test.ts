import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { UPDATE_NEWER, UPDATE_REQUIRED } from "./updateFixture";

describe("standards guards", () => {
  it("update fixtures carry a single leading v prefix", () => {
    for (const fixture of [UPDATE_NEWER, UPDATE_REQUIRED]) {
      expect(fixture.Current).toMatch(/^v\d+\.\d+\.\d+$/);
      expect(fixture.Latest).toMatch(/^v\d+\.\d+\.\d+$/);
    }
  });

  it("update tests contain no bare semver Current/Latest literals", () => {
    const dir = path.resolve(__dirname, "components");
    const targets = ["UpdateBanner.test.tsx", "LoginPage.test.tsx"];
    const bare = /\b(?:Current|Latest|current|latest)\s*:\s*["'`]\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.+-]+)?["'`]/;
    for (const name of targets) {
      const content = fs.readFileSync(path.join(dir, name), "utf8");
      expect(bare.test(content), `${name} has bare version literal`).toBe(false);
    }
  });

  it("note tests consume shared NOTE_DOM_FIXTURES / noteFixtures", () => {
    const noteTest = fs.readFileSync(path.resolve(__dirname, "note.test.ts"), "utf8");
    const editorTest = fs.readFileSync(
      path.resolve(__dirname, "components/NoteEditor.dom.test.tsx"),
      "utf8"
    );
    expect(noteTest).toContain("NOTE_DOM_FIXTURES");
    expect(editorTest).toContain("../noteFixtures");
  });
});
