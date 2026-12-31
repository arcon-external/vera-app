import { parseDraftPayload, type DraftPayload } from "./drafts";

export const RECOVERY_VERSION = 1;

export const RECOVERY_DEBOUNCE_MS = 1500;

export interface RecoverySnapshot {
  version: 1;
  savedAt: string;
  draft: DraftPayload;
}

export function buildRecoverySnapshot(
  draft: DraftPayload,
  savedAt: string
): RecoverySnapshot {
  return { version: RECOVERY_VERSION, savedAt, draft };
}

export function parseRecoverySnapshot(raw: string): RecoverySnapshot | null {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof decoded !== "object" || decoded === null || Array.isArray(decoded)) {
    return null;
  }
  const record = decoded as Record<string, unknown>;
  if (record.version !== RECOVERY_VERSION) return null;
  if (typeof record.savedAt !== "string" || record.savedAt.trim() === "") {
    return null;
  }
  if (
    typeof record.draft !== "object" ||
    record.draft === null ||
    Array.isArray(record.draft)
  ) {
    return null;
  }
  const draft = parseDraftPayload(JSON.stringify(record.draft));
  if (draft === null) return null;
  return {
    version: RECOVERY_VERSION,
    savedAt: record.savedAt,
    draft,
  };
}

export function recoveryLabel(snapshot: RecoverySnapshot): string {
  const savedAt = new Date(snapshot.savedAt);
  if (Number.isNaN(savedAt.getTime())) return "earlier";
  const hours = savedAt.getHours();
  const minutes = String(savedAt.getMinutes()).padStart(2, "0");
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}
