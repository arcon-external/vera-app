import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { backend } from "@backend/models";
import { UpdateBanner } from "./UpdateBanner";
import { UPDATE_NEWER, UPDATE_REQUIRED } from "../updateFixture";

function renderBanner(info: backend.UpdateInfo): string {
  return renderToStaticMarkup(
    <UpdateBanner
      state={{ ...info, checked: true, offline: false }}
      onDismiss={() => undefined}
    />
  );
}

describe("UpdateBanner version labels", () => {
  it("prints exactly one v for both versions", () => {
    const html = renderBanner(UPDATE_NEWER);
    expect(html).toContain("Vera v0.13.1 is available (you have v0.12.1).");
    expect(html).not.toContain("vv");
  });

  it("prints one v in the required-build sentence", () => {
    const html = renderBanner(UPDATE_REQUIRED);
    expect(html).toContain(
      "This Vera (v0.12.1) is below the minimum supported version. Please update to v0.13.1 to keep working."
    );
    expect(html).not.toContain("vv");
  });

  it("normalises a doubled v instead of printing it", () => {
    const html = renderBanner({
      ...UPDATE_NEWER,
      Current: "vv0.12.1",
      Latest: "vv0.13.1",
    });
    expect(html).toContain("Vera v0.13.1 is available (you have v0.12.1).");
    expect(html).not.toContain("vv");
  });
});

describe("UpdateBanner dismissal", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function dismiss(latest: string) {
    const store = new Map([["vera-update-dismissed-" + latest, "1"]]);
    vi.stubGlobal("window", {
      localStorage: { getItem: (k: string) => store.get(k) ?? null },
    });
  }

  it("still shows a required update after its version was dismissed", () => {
    dismiss(UPDATE_REQUIRED.Latest);
    const html = renderBanner(UPDATE_REQUIRED);
    expect(html).toContain("below the minimum supported version");
  });

  it("hides an optional update once dismissed", () => {
    dismiss(UPDATE_NEWER.Latest);
    expect(renderBanner(UPDATE_NEWER)).toBe("");
  });

  it("offers no Dismiss button on a required update", () => {
    expect(renderBanner(UPDATE_REQUIRED)).not.toContain("Dismiss");
  });
});
