import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./components/AppShell";
import { LoginPage } from "./components/LoginPage";
import { UpdateBanner } from "./components/UpdateBanner";
import { STAGING_BADGE_TITLE } from "./components/EnvironmentBadge";
import { normalizeAppEnvironment } from "./environment";
import { UPDATE_NEWER } from "./updateFixture";

vi.mock("@backend/backend/UpdateAPI", () => ({
  CheckForUpdates: vi.fn(async () => ({
    Current: "v0.12.1",
    Latest: "v0.13.1",
    NotesURL: "",
    DownloadURL: "",
    UpdateAvailable: true,
    Required: false,
  })),
}));
vi.mock("@backend/backend/AuthAPI", () => ({
  Login: vi.fn(),
  RedeemInvite: vi.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

function renderShell(environment: "production" | "staging") {
  act(() => {
    root.render(
      <AppShell page="home" onNavigate={() => {}} environment={environment}>
        <div>body</div>
      </AppShell>
    );
  });
}

describe("app environment normalization", () => {
  it("maps server values onto the three environments and defaults to production", () => {
    expect(normalizeAppEnvironment("staging")).toBe("staging");
    expect(normalizeAppEnvironment(" STAGING ")).toBe("staging");
    expect(normalizeAppEnvironment("dev")).toBe("dev");
    expect(normalizeAppEnvironment("development")).toBe("dev");
    expect(normalizeAppEnvironment("production")).toBe("production");
    expect(normalizeAppEnvironment(undefined)).toBe("production");
    expect(normalizeAppEnvironment("something-else")).toBe("production");
  });
});

describe("staging indicator", () => {
  it("renders the amber STAGING badge in the header in staging mode", () => {
    renderShell("staging");
    const badge = container.querySelector<HTMLElement>(
      'header [data-environment-badge="staging"]'
    );
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe("STAGING");
    expect(badge?.getAttribute("title")).toBe(STAGING_BADGE_TITLE);
    expect(badge?.className).toContain("bg-internal-300");
  });

  it("is completely absent in production mode", () => {
    renderShell("production");
    expect(container.querySelector("[data-environment-badge]")).toBeNull();
    expect(container.textContent).not.toContain("STAGING");
  });

  it("suppresses UpdateBanner in staging mode and shows it in production", () => {
    const state = { ...UPDATE_NEWER, checked: true, offline: false };
    act(() => {
      root.render(
        <UpdateBanner state={state} onDismiss={() => {}} environment="staging" />
      );
    });
    expect(container.textContent).not.toContain("is available");
    act(() => {
      root.render(
        <UpdateBanner state={state} onDismiss={() => {}} environment="production" />
      );
    });
    expect(container.textContent).toContain("is available");
  });

  it("shows a subtle STAGING chip on the login screen in staging mode only", () => {
    const stagingHTML = renderToStaticMarkup(
      <LoginPage onSignedIn={() => {}} environment="staging" />
    );
    expect(stagingHTML).toContain('data-environment-badge="staging"');
    expect(stagingHTML).toContain("STAGING");
    expect(stagingHTML).toContain(STAGING_BADGE_TITLE);

    const productionHTML = renderToStaticMarkup(
      <LoginPage onSignedIn={() => {}} environment="production" />
    );
    expect(productionHTML).not.toContain("data-environment-badge");
    expect(productionHTML).not.toContain("STAGING");
  });
});
