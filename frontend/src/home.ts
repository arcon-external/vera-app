// Issue #741 phase 2: the home dashboard ("Desk") as pure data.
//
// The page shows one ranked Next up list beside the month. Everything the page
// decides -- which rows are in the queue, their order, their chip and their
// verb, and the calendar maths -- lives here as plain functions so it is tested
// without a DOM. The component renders what these return and nothing else.
//
// Dates: the company works on Jakarta time (UTC+7, no daylight saving), so
// every "today", "this month" and "how long ago" is a Jakarta calendar answer,
// whatever zone the device or the timestamp carries.

/** A section loads on its own: one failed read never blanks the page. */
export type Section<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

/** GET /v1/drafts (your own drafts, newest edit first). */
export interface HomeDraft {
  id: number;
  label: string;
  subject: string;
  customerName: string;
  updatedAt: string;
  itemCount: number;
}

/** GET /v1/purchase-orders?state=draft (organisation-wide). */
export interface HomePODraft {
  id: number;
  /** The customer's PO number; empty until staff enter it. */
  poNumber: string;
  /** Empty when no quotation is linked. */
  quoteNumber: string;
  customerName: string;
  receivedDate: string;
  /** Empty is Unassigned, which blocks Final Save. */
  businessCategory: string;
  /** "live" | "never" | "former"; anything but live blocks Final Save. */
  sourceState: string;
}

/** GET /v1/po-sources?queue=awaiting (issued, open, items left, no draft PO). */
export interface HomeAwaiting {
  id: number;
  quoteNumber: string;
  subject: string;
  customerName: string;
  latestRevision: number;
  savedPoCount: number;
  draftPoCount: number;
  leafCount: number;
  remainingLeafCount: number;
  /** The latest issued revision's last valid day (Jakarta). */
  validUntil: string | null;
  expiredUnclosed: boolean;
  closed: boolean;
}

/** GET /v1/quotations (newest first); the amount is the server's display. */
export interface HomeQuotation {
  id: number;
  quoteNumber: string;
  customerName: string;
  subject: string;
  /** The latest revision's createdAt. */
  createdAt: string;
  revision: number;
  displayGrand: string;
}

/**
 * GET /v1/home/summary?month=YYYY-MM -- the frozen contract from issue #741,
 * mirrored field for field. Session-only and safe for staff: no PO value, no
 * margin. The waiting-for-a-PO count is deliberately not here; it is the
 * `total` of the awaiting queue, so one fact has one source.
 */
export interface HomeSummary {
  month: string;
  asOf: string;
  currency: string;
  /** Revision 00 issued in the month. */
  quotationsIssued: number;
  /** Later revisions issued in the month. */
  quotationsRevised: number;
  /** Those revisions' sell grand after discount, excluding PPN, IDR only. */
  quotedAmountMinor: number;
  /** One entry per elapsed day of the month. */
  quotationsPerDay: number[];
  /** Saved POs received in the month (a count). */
  purchaseOrdersReceived: number;
}

/** The admin month card, read from one purchase-order report call. */
export interface HomeMonthPulse {
  amount: number;
  poCount: number;
  /** Null when there is no capital; 0 is a measured zero. */
  marginBps: number | null;
  /** Saved PO amount per elapsed day, day 1 first. */
  daily: number[];
  daysInMonth: number;
  /** The server's forecast for the rest of the month, or null. */
  remainder: { low: number; base: number; high: number } | null;
  /** Open quotations' unsold value. */
  unsold: number;
}

// ── Dates ───────────────────────────────────────────────────────────────────

const JAKARTA_OFFSET_MS = 7 * 3_600_000;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const pad = (value: number) => String(value).padStart(2, "0");

/** The instant as a Jakarta wall-clock ISO string, e.g. 2026-12-25T00:30:00+07:00. */
export function jakartaNow(now: Date): string {
  const shifted = new Date(now.getTime() + JAKARTA_OFFSET_MS);
  return (
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
    `T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}+07:00`
  );
}

/** A Jakarta calendar day number for a date or a timestamp in any zone. */
function jakartaDayNumber(value: string): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day) / 86_400_000;
  }
  return Math.floor((Date.parse(value) + JAKARTA_OFFSET_MS) / 86_400_000);
}

/** Whole Jakarta calendar days from one date to another (negative if earlier). */
export function daysBetween(from: string, to: string): number {
  return jakartaDayNumber(to) - jakartaDayNumber(from);
}

/** "2026-12-28" → "28 Dec". */
export function shortDate(value: string): string {
  const day = new Date(jakartaDayNumber(value) * 86_400_000);
  return `${day.getUTCDate()} ${MONTHS_SHORT[day.getUTCMonth()]}`;
}

/** "Friday, 25 December" for a Jakarta as-of instant. */
export function longToday(asOf: string): string {
  const day = new Date(jakartaDayNumber(asOf) * 86_400_000);
  return `${WEEKDAYS[day.getUTCDay()]}, ${day.getUTCDate()} ${MONTHS_LONG[day.getUTCMonth()]}`;
}

/** "Good afternoon, Rina"; the hour is read from the Jakarta as-of string. */
export function greeting(asOf: string, name: string): string {
  const hour = Number(asOf.slice(11, 13));
  const part = hour < 11 ? "Good morning" : hour < 15 ? "Good afternoon" : "Good evening";
  const first = name.trim();
  return first === "" ? part : `${part}, ${first}`;
}

/** "just now", "12 min ago", "5 h ago", "yesterday", "21 Dec". */
export function relativeTime(value: string, asOf: string): string {
  const minutes = Math.floor((Date.parse(asOf) - Date.parse(value)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const days = daysBetween(value, asOf);
  if (days <= 0) return `${Math.floor(minutes / 60)} h ago`;
  if (days === 1) return "yesterday";
  return shortDate(value);
}

export interface MonthRange {
  /** YYYY-MM */
  month: string;
  /** First day, inclusive. */
  from: string;
  /** First day of the next month, exclusive. */
  to: string;
  daysInMonth: number;
  /** Today's day of the month. */
  day: number;
  label: string;
}

/** The Jakarta month the as-of instant falls in. */
export function monthRange(asOf: string): MonthRange {
  const day = new Date(jakartaDayNumber(asOf) * 86_400_000);
  const year = day.getUTCFullYear();
  const month = day.getUTCMonth();
  const next = new Date(Date.UTC(year, month + 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return {
    month: `${year}-${pad(month + 1)}`,
    from: `${year}-${pad(month + 1)}-01`,
    to: `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-01`,
    daysInMonth,
    day: day.getUTCDate(),
    label: MONTHS_LONG[month],
  };
}

// ── Next up ─────────────────────────────────────────────────────────────────

export type NextUpAction =
  | { kind: "fix-po"; poId: number }
  | { kind: "final-save"; poId: number }
  | { kind: "reissue"; quotationId: number }
  | { kind: "create-po"; quotationId: number; revision: number }
  | { kind: "resume"; draftId: number };

export type ChipTone = "danger" | "internal" | "neutral" | "success";

/** The workspaces the dock names; Next up sources are registered per workspace. */
export type WorkspaceId = "quotation" | "po" | "do" | "invoice";

export type NextUpTier = "fix" | "deadline" | "ready" | "resume";

export interface NextUpItem {
  key: string;
  /** 0 fix · 1 offer about to lapse · 2 ready to save · 3 your draft. */
  rank: 0 | 1 | 2 | 3;
  /** The same ordering by name (issue #748); `rank` is kept for the existing tests. */
  tier: NextUpTier;
  /** The workspace that owns the row. */
  workspace: WorkspaceId;
  /** Why the row is here; rows of one workspace and reason can collapse into a group. */
  reason: string;
  /** What tells this row apart from its neighbours (customer, quote, date, edit time). */
  detail: string;
  kind: "po" | "quotation";
  /** A quote number shown in tabular figures before the title, if any. */
  titleNumber?: string;
  title: string;
  meta: string;
  chip: { text: string; tone: ChipTone };
  verb: "Fix" | "Final Save" | "Re-issue" | "Create PO" | "Resume";
  ariaLabel: string;
  action: NextUpAction;
}

/** An offer this close to its last valid day joins the queue. */
export const LAPSING_WINDOW_DAYS = 7;

/** The Final Save integrity guards a staff member can fix from the draft. */
export function poDraftBlockers(po: HomePODraft): string[] {
  const blockers: string[] = [];
  if (po.sourceState !== "live") blockers.push("No quotation linked");
  if (po.businessCategory.trim() === "") blockers.push("No category");
  return blockers;
}

/**
 * Still waiting for a PO. The awaiting queue already returns only these rows;
 * the check is kept so a server that ignored the queue filter can never put a
 * closed or fully bought quotation into the list.
 */
export function isAwaiting(row: HomeAwaiting): boolean {
  return !row.closed && row.remainingLeafCount > 0 && row.draftPoCount === 0;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const TIERS = ["fix", "deadline", "ready", "resume"] as const;

function poItem(po: HomePODraft): NextUpItem {
  const blockers = poDraftBlockers(po);
  const blocked = blockers.length > 0;
  const verb = blocked ? "Fix" : "Final Save";
  // Staff recognise a draft by its source quotation and customer, so those are
  // the title; the PO number (or its absence) and the received date are detail.
  const poNumber = po.poNumber.trim();
  const quote = po.quoteNumber.trim();
  const customer = po.customerName.trim();
  const title = customer !== "" ? customer : poNumber !== "" ? poNumber : "Purchase order draft";
  const received = po.receivedDate.trim() === "" ? "" : `Received ${shortDate(po.receivedDate)}`;
  const meta = [received, poNumber !== "" ? `PO no. ${poNumber}` : "no PO number yet"].filter((part) => part !== "").join(" · ");
  const rank = blocked ? 0 : 2;
  const handle = poNumber !== "" ? poNumber : quote !== "" ? quote : "without a number";
  return {
    key: `po-${po.id}`,
    rank,
    tier: TIERS[rank],
    workspace: "po",
    reason: blocked ? (po.sourceState !== "live" ? "po-no-quotation" : "po-no-category") : "po-ready",
    detail: meta,
    kind: "po",
    ...(quote !== "" ? { titleNumber: quote } : {}),
    title,
    meta,
    chip: blocked ? { text: blockers[0], tone: "internal" } : { text: "Ready to save", tone: "success" },
    verb,
    ariaLabel: `${verb} purchase order draft ${handle}${customer !== "" ? `, ${customer}` : ""}`,
    action: blocked ? { kind: "fix-po", poId: po.id } : { kind: "final-save", poId: po.id },
  };
}

function lapsingItem(row: HomeAwaiting, today: string): NextUpItem | null {
  if (!isAwaiting(row)) return null;
  const left = row.validUntil === null ? null : daysBetween(today, row.validUntil);
  if (!row.expiredUnclosed && (left === null || left > LAPSING_WINDOW_DAYS)) return null;
  const lapsed = row.expiredUnclosed;
  const chipText = lapsed
    ? `Offer lapsed${row.validUntil ? ` ${shortDate(row.validUntil)}` : ""}`
    : left !== null && left <= 0
      ? "Last valid day"
      : `${plural(left ?? 0, "day")} left`;
  return {
    key: `q-${row.id}`,
    rank: 1,
    tier: "deadline",
    workspace: lapsed ? "quotation" : "po",
    reason: lapsed ? "offer-lapsed" : "offer-lapsing",
    detail: `${row.customerName} · no PO yet`,
    kind: "quotation",
    titleNumber: row.quoteNumber,
    title: row.subject,
    meta: `${row.customerName} · no PO yet`,
    chip: { text: chipText, tone: lapsed ? "danger" : "internal" },
    verb: lapsed ? "Re-issue" : "Create PO",
    ariaLabel: lapsed
      ? `Re-issue quotation ${row.quoteNumber}, ${row.customerName}`
      : `Create a purchase order from quotation ${row.quoteNumber}, ${row.customerName}`,
    action: lapsed
      ? { kind: "reissue", quotationId: row.id }
      : { kind: "create-po", quotationId: row.id, revision: row.latestRevision },
  };
}

function draftItem(draft: HomeDraft, asOf: string): NextUpItem {
  const title = draft.subject.trim() || draft.label.trim() || "Untitled draft";
  const meta = [draft.customerName, plural(draft.itemCount, "item")].filter((part) => part.trim() !== "").join(" · ");
  return {
    key: `d-${draft.id}`,
    rank: 3,
    tier: "resume",
    workspace: "quotation",
    reason: "quotation-draft",
    detail: meta,
    kind: "quotation",
    title,
    meta,
    chip: { text: `Edited ${relativeTime(draft.updatedAt, asOf)}`, tone: "neutral" },
    verb: "Resume",
    ariaLabel: `Resume draft ${title}${draft.customerName ? `, ${draft.customerName}` : ""}`,
    action: { kind: "resume", draftId: draft.id },
  };
}

/** Lapsed first (oldest end date first), then the fewest days left. */
function compareLapsing(a: HomeAwaiting, b: HomeAwaiting): number {
  if (a.expiredUnclosed !== b.expiredUnclosed) return a.expiredUnclosed ? -1 : 1;
  return (a.validUntil ?? "9999-12-31").localeCompare(b.validUntil ?? "9999-12-31");
}

export interface NextUpInput {
  /** Today in Jakarta: a YYYY-MM-DD date or a Jakarta as-of instant. */
  today: string;
  drafts: HomeDraft[];
  poDrafts: HomePODraft[];
  awaiting: HomeAwaiting[];
}

function asOfOf(today: string): string {
  return today.length === 10 ? `${today}T12:00:00+07:00` : today;
}

/** PO drafts as candidates: blocked ones (tier fix) and ready ones, server order. */
export function poDraftCandidates(poDrafts: HomePODraft[]): NextUpItem[] {
  return poDrafts.map(poItem);
}

/** Offers about to lapse or lapsed, in the order they need attention. */
export function lapsingCandidates(awaiting: HomeAwaiting[], today: string): NextUpItem[] {
  return [...awaiting]
    .sort(compareLapsing)
    .map((row) => lapsingItem(row, today))
    .filter((item): item is NextUpItem => item !== null);
}

/** Your quotation drafts, newest edit first. */
export function draftCandidates(drafts: HomeDraft[], today: string): NextUpItem[] {
  const asOf = asOfOf(today);
  return [...drafts].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).map((row) => draftItem(row, asOf));
}

/**
 * Every row the inputs earn, in tier order: what blocks a Final Save, then
 * offers about to lapse, then POs ready to save, then your drafts by newest
 * edit. PO drafts keep the server's order. The page decides how many to show
 * and how fairly (`nextUp/rank.ts`).
 */
export function rankNextUp({ today, drafts, poDrafts, awaiting }: NextUpInput): NextUpItem[] {
  const pos = poDraftCandidates(poDrafts);
  return [
    ...pos.filter((item) => item.rank === 0),
    ...lapsingCandidates(awaiting, today),
    ...pos.filter((item) => item.rank === 2),
    ...draftCandidates(drafts, today),
  ];
}
