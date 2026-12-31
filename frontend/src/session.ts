import type { SignedInUser } from "./components/LoginPage";

export type SessionState =
  | "active"
  | "expired"
  | "revoked"
  | "inactive"
  | "invalid"
  | "unreachable"
  | "server_error"
  | "rate_limited"
  | "incompatible";

export interface SessionStatus {
  State: SessionState | string;
  User?: SignedInUser;
  Code: string;
  Message: string;
  ExpiresAt: string;
  CanRenew: boolean;
}

const SESSION_END_STATES: ReadonlySet<string> = new Set([
  "expired",
  "revoked",
  "inactive",
  "invalid",
]);

export function isSessionEnd(state: string): boolean {
  return SESSION_END_STATES.has(state);
}

export const RENEW_WINDOW_MS = 10 * 60 * 1000;

export function renewalDue(
  expiresAt: string | null | undefined,
  now: number,
  canRenew: boolean
): boolean {
  if (!canRenew || !expiresAt) return false;
  const deadline = Date.parse(expiresAt);
  if (Number.isNaN(deadline)) return false;
  const remaining = deadline - now;
  return remaining > 0 && remaining <= RENEW_WINDOW_MS;
}

export function minutesUntil(
  expiresAt: string | null | undefined,
  now: number
): number {
  if (!expiresAt) return 0;
  const deadline = Date.parse(expiresAt);
  if (Number.isNaN(deadline)) return 0;
  const remaining = deadline - now;
  if (remaining <= 0) return 0;
  return Math.ceil(remaining / 60000);
}

export function sameUser(
  previous: SignedInUser | null,
  next: SignedInUser
): boolean {
  return previous !== null && previous.ID === next.ID;
}
