import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Login } from "@backend/backend/AuthAPI";
import {
  LOGIN_MODES,
  LoginPage,
  LoginUpdateNotice,
  fetchLoginUpdateNotice,
  loginUpdateNotice,
  signInDeps,
  submitSignIn,
  updateLinkTarget,
} from "./LoginPage";
import type { SignedInUser } from "./LoginPage";
import { UPDATE_NEWER, UPDATE_REQUIRED } from "../updateFixture";

const UPDATED = {
  current: "v0.12.1",
  latest: "v0.13.1",
  downloadURL: UPDATE_NEWER.DownloadURL,
  notesURL: UPDATE_NEWER.NotesURL,
  required: false,
};

const mocked = vi.hoisted(() => ({
  CheckForUpdates: vi.fn(),
  Login: vi.fn(),
  RedeemInvite: vi.fn(),
}));

vi.mock("@backend/backend/UpdateAPI", () => ({
  CheckForUpdates: mocked.CheckForUpdates,
}));

vi.mock("@backend/backend/AuthAPI", () => ({
  Login: mocked.Login,
  RedeemInvite: mocked.RedeemInvite,
}));

function renderNotice(props: {
  current: string;
  latest: string;
  downloadURL: string;
  notesURL: string;
  required: boolean;
}): string {
  return renderToStaticMarkup(<LoginUpdateNotice {...props} />);
}

describe("loginUpdateNotice resolves the served check", () => {
  it("turns a newer build into the notice's props", () => {
    expect(loginUpdateNotice(UPDATE_NEWER)).toEqual(UPDATED);
  });

  it("is null when the running build is up to date", () => {
    expect(
      loginUpdateNotice({
        ...UPDATE_NEWER,
        Latest: "v0.12.1",
        UpdateAvailable: false,
      })
    ).toBeNull();
  });

  it("never re-decides availability: the Go side's UpdateAvailable is the only input", () => {
    expect(
      loginUpdateNotice({
        ...UPDATE_NEWER,
        Current: "v0.13.1",
        UpdateAvailable: true,
      })
    ).toEqual({ ...UPDATED, current: "v0.13.1" });
    expect(
      loginUpdateNotice({
        ...UPDATE_NEWER,
        Current: "v0.13.1",
        UpdateAvailable: false,
      })
    ).toBeNull();
  });
});

describe("fetchLoginUpdateNotice is the silent mount check", () => {
  it("resolves the notice when the check answers", async () => {
    await expect(fetchLoginUpdateNotice(async () => UPDATE_NEWER)).resolves.toEqual(UPDATED);
  });

  it("resolves null when the check resolves without an update", async () => {
    await expect(
      fetchLoginUpdateNotice(async () => ({ ...UPDATE_NEWER, UpdateAvailable: false }))
    ).resolves.toBeNull();
  });

  it("resolves null, silent, when the check rejects", async () => {
    const check = vi.fn(async () => {
      throw new Error("reach the update service: dial tcp 10.0.0.1:443: connect: connection refused");
    });
    await expect(fetchLoginUpdateNotice(check)).resolves.toBeNull();
    expect(check).toHaveBeenCalledTimes(1);
  });
});

describe("LoginUpdateNotice markup", () => {
  it("prints both versions and a Download update button beside the copy", () => {
    const html = renderNotice(loginUpdateNotice(UPDATE_NEWER)!);
    expect(html).toContain(
      "Vera v0.13.1 is available. You&#x27;re on v0.12.1."
    );
    expect(html).toContain(">Download update</button>");
    expect(html).toContain('role="status"');
  });

  it("prints exactly one v for both versions", () => {
    const html = renderNotice(loginUpdateNotice(UPDATE_NEWER)!);
    expect(html).toContain(
      "Vera v0.13.1 is available. You&#x27;re on v0.12.1."
    );
    expect(html).not.toContain("vv");
  });

  it("prints one v in the required-build sentence", () => {
    const html = renderNotice(loginUpdateNotice(UPDATE_REQUIRED)!);
    expect(html).toContain(
      "This Vera (v0.12.1) is below the minimum supported version. Please update to v0.13.1 to keep working."
    );
    expect(html).not.toContain("vv");
  });

  it("normalises a doubled v instead of printing it", () => {
    const html = renderNotice(
      loginUpdateNotice({
        ...UPDATE_NEWER,
        Current: "vv0.12.1",
        Latest: "vv0.13.1",
      })!
    );
    expect(html).toContain(
      "Vera v0.13.1 is available. You&#x27;re on v0.12.1."
    );
    expect(html).not.toContain("vv");

    const requiredHTML = renderNotice(
      loginUpdateNotice({
        ...UPDATE_REQUIRED,
        Current: "vv0.12.1",
        Latest: "vv0.13.1",
      })!
    );
    expect(requiredHTML).toContain(
      "This Vera (v0.12.1) is below the minimum supported version. Please update to v0.13.1 to keep working."
    );
    expect(requiredHTML).not.toContain("vv");
  });

  it("states the lock-out as danger, in UpdateBanner's words, when the build is below the minimum supported version", () => {
    const html = renderNotice(loginUpdateNotice(UPDATE_REQUIRED)!);
    expect(html).toContain('role="alert"');
    expect(html).toContain("bg-danger-50 text-danger-700");
    expect(html).toContain(
      "This Vera (v0.12.1) is below the minimum supported version. Please update to v0.13.1 to keep working."
    );
    expect(html).toContain(">Download update</button>");
  });

  it("falls back to the release notes when the server names no installer", () => {
    const html = renderNotice({
      current: UPDATE_NEWER.Current,
      latest: UPDATE_NEWER.Latest,
      downloadURL: "",
      notesURL: UPDATE_NEWER.NotesURL,
      required: false,
    });
    expect(html).toContain(">See what&#x27;s new</button>");
    expect(updateLinkTarget("", UPDATE_NEWER.NotesURL)).toBe(UPDATE_NEWER.NotesURL);
    expect(updateLinkTarget(UPDATE_NEWER.DownloadURL, UPDATE_NEWER.NotesURL)).toBe(
      UPDATE_NEWER.DownloadURL
    );
  });

  it("keeps the copy and the button on one wrapped row, never a wide fixed line", () => {
    const html = renderNotice(loginUpdateNotice(UPDATE_NEWER)!);
    expect(html).toContain("flex flex-wrap items-center gap-x-3 gap-y-2");
  });
});

const SIGNED_IN: SignedInUser = {
  ID: 7,
  Email: "staff@example.com",
  DisplayName: "Staff",
  Role: "staff",
};

function signInSpies() {
  return {
    onSignedIn: vi.fn(),
    setBusy: vi.fn(),
    setError: vi.fn(),
  };
}

describe("the onboarding mode tabs", () => {
  it("offers Sign in, Join, and Create as concise single-line tabs", () => {
    expect(LOGIN_MODES.map((mode) => mode.label)).toEqual([
      "Sign in",
      "Join",
      "Create",
    ]);
    const html = renderToString(<LoginPage onSignedIn={() => undefined} />);
    expect(html).toContain('role="tablist"');
    expect(html.match(/role="tab"/g)?.length).toBe(3);
    expect(html).toContain("whitespace-nowrap");
    expect(html).toContain(">Join</span>");
    expect(html).toContain(">Create</span>");
  });

  it("keeps Sign in selected by default and leaves the create form unmounted", () => {
    const html = renderToString(<LoginPage onSignedIn={() => undefined} />);
    expect(html).toMatch(/aria-selected="true"[^>]*><span>Sign in<\/span>/);
    expect(html.match(/aria-selected="true"/g)?.length).toBe(1);
    expect(html).toContain("Activate with an invite code");
    expect(html).not.toContain("Company creation key");
    expect(html).not.toContain("Create company &amp; sign in");
  });

  it("names all three onboarding paths in the left-side copy", () => {
    const html = renderToString(<LoginPage onSignedIn={() => undefined} />);
    expect(html).toContain("Create a company");
    expect(html).toContain("Join a company");
    expect(html).toContain("Sign in");
    expect(html).toContain("One isolated workspace per company");
  });
});

describe("the keep-me-signed-in checkbox", () => {
  it("sits between the password field and the submit button, and defaults to unchecked", () => {
    const html = renderToString(<LoginPage onSignedIn={() => undefined} />);
    expect(html).toContain('type="checkbox"');
    expect(html).not.toContain('checked=""');
    const password = html.indexOf('type="password"');
    const checkbox = html.indexOf('type="checkbox"');
    const submit = html.indexOf(">Sign in</button>");
    expect(password).toBeGreaterThan(-1);
    expect(checkbox).toBeGreaterThan(password);
    expect(checkbox).toBeLessThan(submit);
  });

  it("prints the frozen copy, the helper in the caption ink", () => {
    const html = renderToString(<LoginPage onSignedIn={() => undefined} />);
    expect(html).toContain("Keep me signed in on this device");
    expect(html).toContain(
      "Stays signed in for 30 days. On a shared device, leave this unchecked."
    );
    expect(html).toContain('class="text-caption text-ink-500"');
  });

  it("names the choice in the sign-in form only: the password field it follows exists only there", () => {
    const html = renderToString(<LoginPage onSignedIn={() => undefined} />);
    expect(html).toContain("Activate with an invite code");
    expect(html.split('type="checkbox"').length - 1).toBe(1);
  });
});

describe("submitSignIn passes the checkbox state as Login's third argument", () => {
  beforeEach(() => {
    mocked.Login.mockReset();
    mocked.Login.mockResolvedValue(SIGNED_IN);
  });

  it("sends false when the box is unchecked", async () => {
    const spies = signInSpies();
    await submitSignIn(
      { busy: false, email: "  staff@example.com  ", password: "correct horse", remember: false },
      { login: mocked.Login, ...spies }
    );
    expect(mocked.Login).toHaveBeenCalledWith("staff@example.com", "correct horse", false);
    expect(spies.onSignedIn).toHaveBeenCalledWith(SIGNED_IN);
  });

  it("sends true when the box is checked", async () => {
    const spies = signInSpies();
    await submitSignIn(
      { busy: false, email: "staff@example.com", password: "correct horse", remember: true },
      { login: mocked.Login, ...spies }
    );
    expect(mocked.Login).toHaveBeenCalledWith("staff@example.com", "correct horse", true);
    expect(spies.onSignedIn).toHaveBeenCalledWith(SIGNED_IN);
  });

  it("drives the busy and error state around the call", async () => {
    const spies = signInSpies();
    await submitSignIn(
      { busy: false, email: "staff@example.com", password: "correct horse", remember: false },
      { login: mocked.Login, ...spies }
    );
    expect(spies.setBusy.mock.calls).toEqual([[true], [false]]);
    expect(spies.setError).toHaveBeenCalledTimes(1);
    expect(spies.setError).toHaveBeenCalledWith("");
  });

  it("does nothing while a sign-in is already running", async () => {
    const spies = signInSpies();
    await submitSignIn(
      { busy: true, email: "staff@example.com", password: "correct horse", remember: true },
      { login: mocked.Login, ...spies }
    );
    expect(mocked.Login).not.toHaveBeenCalled();
    expect(spies.setBusy).not.toHaveBeenCalled();
    expect(spies.onSignedIn).not.toHaveBeenCalled();
  });

  it("puts the server's refusal string on the banner", async () => {
    mocked.Login.mockRejectedValue("invalid credentials");
    const refused = signInSpies();
    await submitSignIn(
      { busy: false, email: "staff@example.com", password: "wrong", remember: true },
      { login: mocked.Login, ...refused }
    );
    expect(refused.setError).toHaveBeenCalledWith("invalid credentials");
    expect(refused.onSignedIn).not.toHaveBeenCalled();
    expect(refused.setBusy).toHaveBeenLastCalledWith(false);
  });

  it("shows the message Wails hands back for an Error or a {message} object", async () => {
    mocked.Login.mockRejectedValue(new Error("dial tcp 10.0.0.1:443: connection refused"));
    const broken = signInSpies();
    await submitSignIn(
      { busy: false, email: "staff@example.com", password: "x", remember: false },
      { login: mocked.Login, ...broken }
    );
    expect(broken.setError).toHaveBeenCalledWith("dial tcp 10.0.0.1:443: connection refused");
    expect(broken.onSignedIn).not.toHaveBeenCalled();

    mocked.Login.mockRejectedValue({ message: "too many failed attempts; try again later" });
    const limited = signInSpies();
    await submitSignIn(
      { busy: false, email: "staff@example.com", password: "x", remember: false },
      { login: mocked.Login, ...limited }
    );
    expect(limited.setError).toHaveBeenCalledWith("too many failed attempts; try again later");
    expect(limited.onSignedIn).not.toHaveBeenCalled();
  });

  it("falls back to the generic sentence when the error carries no readable message", async () => {
    mocked.Login.mockRejectedValue({ code: "unknown" });
    const unreadable = signInSpies();
    await submitSignIn(
      { busy: false, email: "staff@example.com", password: "x", remember: false },
      { login: mocked.Login, ...unreadable }
    );
    expect(unreadable.setError).toHaveBeenCalledWith("We couldn't sign you in. Try again.");
    expect(unreadable.onSignedIn).not.toHaveBeenCalled();
  });
});

describe("signInDeps wires the real Login binding", () => {
  it("hands the binding over unchanged, so the third argument is the Go method's third argument", () => {
    const deps = signInDeps({
      onSignedIn: () => undefined,
      setBusy: () => undefined,
      setError: () => undefined,
    });
    expect(deps.login).toBe(Login);
    expect(deps.login).toBe(mocked.Login);
  });
});
