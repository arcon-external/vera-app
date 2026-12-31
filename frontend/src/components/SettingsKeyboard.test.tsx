import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "../toast";
import { KeyboardCard } from "./SettingsPage";

describe("Settings > Keyboard", () => {
  it("lists Focus search in the Pages group with its default key", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <KeyboardCard />
      </ToastProvider>
    );
    expect(html).toContain("Focus search");
    expect(html).toContain('aria-label="Rebind Focus search. Currently /"');
  });
});
