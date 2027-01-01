export interface LateValidityWarning {
  validUntil: string;
  daysPastValidity: number;
}

export const MAX_LATE_VALIDITY_NOTE_LENGTH = 500;

function dateParts(raw: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function lateValidityDaysPast(
  validUntil: string,
  receivedDate: string
): number | null {
  const valid = dateParts(validUntil);
  const received = dateParts(receivedDate);
  if (valid === null || received === null) return null;
  const validMillis = Date.UTC(valid.year, valid.month - 1, valid.day);
  const receivedMillis = Date.UTC(received.year, received.month - 1, received.day);
  if (receivedMillis <= validMillis) return null;
  const days = Math.round((receivedMillis - validMillis) / 86_400_000);
  return days >= 1 ? days : null;
}

export function lateValidityWarningFor(
  validUntil: string | null | undefined,
  receivedDate: string
): LateValidityWarning | null {
  if (validUntil == null || validUntil.trim() === "") return null;
  const days = lateValidityDaysPast(validUntil, receivedDate);
  if (days === null) return null;
  return { validUntil: validUntil.trim(), daysPastValidity: days };
}

export interface LateValiditySnapshot {
  LateValidityDaysPast?: number | null;
  LateValidityReceivedDate?: string | null;
}

export function hasAcceptedLateValidity(
  order: LateValiditySnapshot,
  receivedDate: string
): boolean {
  return (
    order.LateValidityDaysPast != null &&
    order.LateValidityReceivedDate != null &&
    order.LateValidityReceivedDate === receivedDate.trim()
  );
}

export function lateValidityNoteError(note: string): string | null {
  if (Array.from(note.trim()).length > MAX_LATE_VALIDITY_NOTE_LENGTH) {
    return `Late validity note must be ${MAX_LATE_VALIDITY_NOTE_LENGTH} characters or fewer.`;
  }
  return null;
}

export function lateValidityBannerCopy(warning: LateValidityWarning, receivedDate: string): string {
  const unit = warning.daysPastValidity === 1 ? "day" : "days";
  return `Validity date (${warning.validUntil}) is earlier than received date (${receivedDate}) by ${warning.daysPastValidity} ${unit}.`;
}

export function acceptedLateValidityLabel(daysPast: number): string {
  return `Accepted past validity (+${daysPast}d)`;
}
