import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME, EMPTY_THEME } from "../company";
import { CompanyPortalTab } from "./CompanyPortalTab";

function render(overrides: Partial<Parameters<typeof CompanyPortalTab>[0]> = {}): string {
  return renderToString(
    <CompanyPortalTab
      theme={DEFAULT_THEME}
      onChange={() => undefined}
      status="saved"
      busy={false}
      error={null}
      onSave={() => undefined}
      {...overrides}
    />
  );
}

function buttonSegments(html: string): string[] {
  return html.split("<button").slice(1);
}

describe("CompanyPortalTab", () => {
  it("renders the portal preview above the colours, with the state picker pending", () => {
    const html = render();
    expect(html).toContain('aria-label="Loading portal preview"');
    expect(html).toContain("Verification state");
    expect(html).not.toContain("<iframe");
  });

  it("saves its own four colours and only its own four", () => {
    const html = render();
    expect(html).toContain(">Save colours</button>");
    expect(html).not.toContain("<form");
    expect(html).not.toContain('type="submit"');
    for (const other of ["Save company details", "Save units", "Save wording and colours"]) {
      expect(html).not.toContain(`>${other}</button>`);
    }
  });

  it("shows the live save state, the busy label and a failed save's banner", () => {
    expect(render({ status: "saved" })).toContain("Saved");
    const dirty = render({ status: "dirty" });
    expect(dirty).toContain("Unsaved changes");
    expect(dirty).toContain('role="status"');

    const saving = render({ status: "saving", busy: true });
    expect(saving).toContain(">Saving…</button>");
    expect(
      buttonSegments(saving).find((segment) => segment.includes(">Saving…</button>"))
    ).toContain('disabled=""');

    const failed = render({ error: "The portal colours were refused." });
    expect(failed).toContain("The portal colours were refused.");
    expect(failed).toContain('role="alert"');
  });

  it("keeps the frozen sentence about the verdict colours no rebrand may move", () => {
    const html = render();
    expect(html).toContain("These four colours paint the page around the verdict.");
    expect(html).toContain(
      "The verdict colours stay fixed (green valid, amber superseded, red mismatch, grey not-found)"
    );
    expect(html).not.toContain("Save company profile");
    expect(html).not.toContain("saved with");
  });

  it("keeps the preview pointing at the draft colours, and never at the quotation's", () => {
    const html = render({ theme: { ...EMPTY_THEME, pDeep: "#abcdef" } });
    expect(html).toContain('aria-label="Portal Deep hex value"');
    expect(html).not.toContain('aria-label="Quotation Deep hex value"');
  });

  it("wires the save handler without calling it during render", () => {
    const onSave = vi.fn();
    const onChange = vi.fn();
    render({ onSave, onChange });
    expect(onSave).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
