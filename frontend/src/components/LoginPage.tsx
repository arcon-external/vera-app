import { Suspense, lazy, useEffect, useState } from "react";
import { Login, RedeemInvite } from "@backend/backend/AuthAPI";
import { CheckForUpdates } from "@backend/backend/UpdateAPI";
import type { backend } from "@backend/models";
import { BrowserOpenURL } from "../../wailsjs/runtime";
import { errorMessage } from "../errors";
import { displayVersion } from "../version";
import type { AppEnvironment } from "../environment";
import { StagingBadge } from "./EnvironmentBadge";
import { Button, Card, StatusBanner } from "./ui";
import { VeraLogo } from "./VeraLogo";

export interface SignedInUser {
  ID: number;
  Email: string;
  DisplayName: string;
  Role: string;
  AvatarURL?: string;
}

export interface SignInDeps {
  login: (email: string, password: string, remember: boolean) => Promise<SignedInUser>;
  onSignedIn: (user: SignedInUser) => void;
  setBusy: (busy: boolean) => void;
  setError: (message: string) => void;
}

export function signInDeps(deps: {
  onSignedIn: (user: SignedInUser) => void;
  setBusy: (busy: boolean) => void;
  setError: (message: string) => void;
}): SignInDeps {
  return {
    login: Login,
    ...deps,
  };
}

export async function submitSignIn(
  state: { busy: boolean; email: string; password: string; remember: boolean },
  deps: SignInDeps
): Promise<void> {
  if (state.busy) return;
  deps.setBusy(true);
  deps.setError("");
  try {
    deps.onSignedIn(await deps.login(state.email.trim(), state.password, state.remember));
  } catch (err: unknown) {
    deps.setError(errorMessage(err, "We couldn't sign you in. Try again."));
  } finally {
    deps.setBusy(false);
  }
}

const inputClass =
  "w-full rounded-md border border-rule bg-white px-3 py-2.5 text-body text-ink-900 outline-hidden transition placeholder:text-ink-300 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20";

export type LoginMode = "signin" | "join" | "create";

export const LOGIN_MODES = [
  { id: "signin", label: "Sign in" },
  { id: "join", label: "Join" },
  { id: "create", label: "Create" },
] as const;

const ONBOARDING_FEATURES = [
  {
    title: "Create a company",
    detail:
      "with a platform-issued creation key to set up an isolated workspace and its first admin.",
  },
  {
    title: "Join a company",
    detail: "using a single-use invite code from your company admin.",
  },
  {
    title: "Sign in",
    detail: "with your existing company email and password.",
  },
] as const;

const CreateCompanyForm = lazy(() =>
  import("./CreateCompanyForm").then((module) => ({
    default: module.CreateCompanyForm,
  }))
);

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {off ? (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 5.2A9.8 9.8 0 0 1 12 5c5 0 8.5 7 8.5 7a17 17 0 0 1-2.7 3.7M6.6 6.6A16.4 16.4 0 0 0 3.5 12S7 19 12 19c1.5 0 2.9-.5 4.1-1.2" />
        </>
      ) : (
        <>
          <path d="M3.5 12S7 5 12 5s8.5 7 8.5 7-3.5 7-8.5 7S3.5 12 3.5 12z" />
          <circle cx="12" cy="12" r="2.5" />
        </>
      )}
    </svg>
  );
}

export interface LoginUpdateNoticeProps {
  current: string;
  latest: string;
  downloadURL: string;
  notesURL: string;
  required: boolean;
}

export function updateLinkTarget(downloadURL: string, notesURL: string): string {
  return downloadURL || notesURL;
}

export function loginUpdateNotice(
  info: backend.UpdateInfo
): LoginUpdateNoticeProps | null {
  if (!info.UpdateAvailable) return null;
  return {
    current: info.Current,
    latest: info.Latest,
    downloadURL: info.DownloadURL,
    notesURL: info.NotesURL,
    required: info.Required,
  };
}

export async function fetchLoginUpdateNotice(
  checkForUpdates: () => Promise<backend.UpdateInfo>
): Promise<LoginUpdateNoticeProps | null> {
  try {
    return loginUpdateNotice(await checkForUpdates());
  } catch {
    return null;
  }
}

export function LoginUpdateNotice({
  current,
  latest,
  downloadURL,
  notesURL,
  required,
}: LoginUpdateNoticeProps) {
  const target = updateLinkTarget(downloadURL, notesURL);
  const openDownload = () => {
    try {
      if (target) BrowserOpenURL(target);
    } catch {
    }
  };
  return (
    <div className="mb-6" role="status">
      <StatusBanner tone={required ? "danger" : "info"}>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span>
            {required ? (
              <>
                This Vera ({displayVersion(current)}) is below the minimum
                supported version. Please update to {displayVersion(latest)} to
                keep working.
              </>
            ) : (
              <>
                Vera {displayVersion(latest)} is available. You're on{" "}
                {displayVersion(current)}.
              </>
            )}
          </span>
          <Button
            variant={required ? "danger" : "primary"}
            size="sm"
            onClick={openDownload}
          >
            {downloadURL ? "Download update" : "See what's new"}
          </Button>
        </span>
      </StatusBanner>
    </div>
  );
}

export function LoginPage({
  onSignedIn,
  sessionEnded = false,
  environment = "production",
}: {
  onSignedIn: (user: SignedInUser) => void;
  
  sessionEnded?: boolean;
  environment?: AppEnvironment;
}) {
  const [mode, setMode] = useState<LoginMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [activatedEmail, setActivatedEmail] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [remember, setRemember] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<LoginUpdateNoticeProps | null>(null);

  
  
  
  
  useEffect(() => {
    if (environment === "staging") {
      setUpdateNotice(null);
      return;
    }
    let live = true;
    void fetchLoginUpdateNotice(CheckForUpdates).then((notice) => {
      if (live) setUpdateNotice(notice);
    });
    return () => {
      live = false;
    };
  }, [environment]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    await submitSignIn(
      { busy, email, password, remember },
      signInDeps({ onSignedIn, setBusy, setError })
    );
  };

  const switchMode = (next: LoginMode) => {
    setMode(next);
    setError("");
    setActivatedEmail(null);
    setCopied(false);
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const activate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const token = code.replace(/\s/g, "");
    if (!token) {
      setError("Enter the invite code your administrator shared.");
      return;
    }
    if (newPassword.length < 10) {
      setError("Choose a password of at least 10 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const email = (await RedeemInvite(token, newPassword)) as string;
      setActivatedEmail(email);
      setCode("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: unknown) {
      const message = errorMessage(err, "");
      if (/invalid|expired/i.test(message)) {
        setError("That code is invalid or expired. Ask your administrator for a new one.");
      } else {
        setError(message || "We couldn't activate your account. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const trackCaps = (event: React.KeyboardEvent) => {
    setCapsOn(
      typeof event.getModifierState === "function" && event.getModifierState("CapsLock")
    );
  };

  return (
    <div className="flex min-h-full items-center justify-center px-5 py-12">
      <div className="grid w-full max-w-[960px] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-12">
        <div className="flex flex-col items-start">
          <div className="flex items-center gap-3">
            <VeraLogo className="h-12 w-auto" />
            <div>
              <div className="flex items-center gap-2">
                <p className="text-display font-semibold tracking-[-0.03em] text-ink-950">
                  Vera
                </p>
                {environment === "staging" ? <StagingBadge subtle /> : null}
              </div>
              <p className="text-caption text-ink-500">
                Quotation Generator · PT Arcon Penta Persada
              </p>
            </div>
          </div>
          <p className="mt-5 max-w-[360px] text-lead text-ink-700">
            One isolated workspace per company — quotations, purchase orders,
            teams, and approvals kept strictly private.
          </p>
          <ul className="mt-6 flex w-full max-w-[400px] flex-col gap-3">
            {ONBOARDING_FEATURES.map((feature) => (
              <li
                key={feature.title}
                className="flex items-start gap-2.5 text-caption leading-relaxed text-ink-500"
              >
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent-800"
                  aria-hidden="true"
                />
                <span>
                  <strong className="font-semibold text-ink-800">
                    {feature.title}
                  </strong>{" "}
                  {feature.detail}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-caption leading-relaxed text-ink-400">
            Contact your administrator if you cannot sign in.
          </p>
        </div>
        <div className="w-full">
          {mode === "signin" && environment !== "staging" && updateNotice !== null ? (
            <LoginUpdateNotice {...updateNotice} />
          ) : null}
          {mode === "signin" && sessionEnded ? (
            <div className="mb-4" role="status">
              <StatusBanner tone="info">
                Your session ended. Sign in to continue where you left off.
              </StatusBanner>
            </div>
          ) : null}
          <Card className="p-6">
            <div
              className="mb-5 grid grid-cols-3 gap-1 rounded-lg bg-paper-subtle p-1"
              role="tablist"
              aria-label="Vera access"
            >
              {LOGIN_MODES.map((item) => {
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-label={item.label}
                    aria-selected={active}
                    onClick={() => switchMode(item.id)}
                    className={`min-w-0 whitespace-nowrap rounded-md px-2 py-1.5 text-caption transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
                      active
                        ? "bg-white font-semibold text-accent-900 shadow-sm"
                        : "font-medium text-ink-500 hover:text-ink-800"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.id === "signin" ? (
                      <span className="sr-only"> to continue</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          {mode === "signin" ? (
          <form onSubmit={submit} className="flex flex-col gap-4">
            {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-600">Email</span>
              <input
                type="email"
                autoComplete="username"
                autoFocus
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-600">Password</span>
              <span className="relative block">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onKeyDown={trackCaps}
                  onKeyUp={trackCaps}
                  placeholder="••••••••"
                  className={`${inputClass} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  tabIndex={-1}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-ink-400 transition hover:text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                >
                  <EyeIcon off={!showPassword} />
                </button>
              </span>
              {capsOn ? (
                <span className="text-caption text-ink-500">Caps Lock is on.</span>
              ) : null}
            </label>
            
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded-sm border-rule accent-accent-600"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-caption font-medium text-ink-600">
                  Keep me signed in on this device
                </span>
                <span className="text-caption text-ink-500">
                  Stays signed in for 30 days. On a shared device, leave this
                  unchecked.
                </span>
              </span>
            </label>
            <Button type="submit" variant="dark" busy={busy} className="mt-1 w-full">
              {busy ? "Signing in…" : "Sign in"}
            </Button>
            <p className="text-center text-caption text-ink-500">
              First time here?{" "}
              <button
                type="button"
                onClick={() => switchMode("join")}
                className="font-medium text-ink-900 underline underline-offset-2 hover:text-ink-700"
              >
                Activate with an invite code
              </button>
            </p>
          </form>
          ) : mode === "join" && activatedEmail !== null ? (
          <div className="flex flex-col gap-4">
            <StatusBanner tone="info">
              Your account is activated. Sign in with your new password.
            </StatusBanner>
            {activatedEmail ? (
              <div className="flex items-center justify-between gap-3 rounded-md border border-rule bg-paper-subtle px-3 py-2.5">
                <span className="truncate text-body text-ink-900">{activatedEmail}</span>
                <button
                  type="button"
                  onClick={() => void copyText(activatedEmail)}
                  className="shrink-0 rounded-md px-2 py-1 text-caption font-medium text-ink-600 transition hover:bg-paper-muted hover:text-ink-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            ) : null}
            <Button variant="dark" onClick={() => switchMode("signin")} className="w-full">
              Finish and return to sign in
            </Button>
          </div>
          ) : mode === "join" ? (
          <form onSubmit={activate} className="flex flex-col gap-4">
            {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-600">Invite code</span>
              <input
                type="text"
                autoComplete="off"
                autoFocus
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Paste the code from your administrator"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-600">New password</span>
              <span className="relative block">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  onKeyDown={trackCaps}
                  onKeyUp={trackCaps}
                  placeholder="At least 10 characters"
                  className={`${inputClass} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  tabIndex={-1}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-ink-400 transition hover:text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                >
                  <EyeIcon off={!showPassword} />
                </button>
              </span>
              {capsOn ? (
                <span className="text-caption text-ink-500">Caps Lock is on.</span>
              ) : null}
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-600">Confirm password</span>
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Repeat the new password"
                className={inputClass}
              />
            </label>
            <Button type="submit" variant="dark" busy={busy} className="mt-1 w-full">
              {busy ? "Activating…" : "Activate account"}
            </Button>
            <p className="text-center text-caption text-ink-500">
              Already activated?{" "}
              <button
                type="button"
                onClick={() => switchMode("signin")}
                className="font-medium text-ink-900 underline underline-offset-2 hover:text-ink-700"
              >
                Back to sign in
              </button>
            </p>
          </form>
          ) : (
            <Suspense
              fallback={
                <p role="status" className="py-8 text-center text-caption text-ink-500">
                  Loading company setup…
                </p>
              }
            >
              <CreateCompanyForm onSignedIn={onSignedIn} />
            </Suspense>
          )}
          </Card>
        </div>
      </div>
    </div>
  );
}
