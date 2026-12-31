export type Section<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

export interface HomeDraft {
  id: number;
  label: string;
  subject: string;
  customerName: string;
  updatedAt: string;
  itemCount: number;
}

export interface HomePODraft {
  id: number;
  poNumber: string;
  quoteNumber: string;
  customerName: string;
  receivedDate: string;
  businessCategory: string;
  sourceState: string;
}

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
  validUntil: string | null;
  expiredUnclosed: boolean;
  closed: boolean;
}

export interface HomeQuotation {
  id: number;
  quoteNumber: string;
  customerName: string;
  subject: string;
  createdAt: string;
  revision: number;
  displayGrand: string;
}

export interface HomeSummary {
  month: string;
  asOf: string;
  currency: string;
  quotationsIssued: number;
  quotationsRevised: number;
  quotedAmountMinor: number;
  quotationsPerDay: number[];
  purchaseOrdersReceived: number;
}

export interface HomeMonthPulse {
  amount: number;
  poCount: number;
  marginBps: number | null;
  daily: number[];
  daysInMonth: number;
  remainder: { low: number; base: number; high: number } | null;
  unsold: number;
}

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

export function jakartaNow(now: Date): string {
  const shifted = new Date(now.getTime() + JAKARTA_OFFSET_MS);
  return (
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
    `T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}+07:00`
  );
}

function jakartaDayNumber(value: string): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day) / 86_400_000;
  }
  return Math.floor((Date.parse(value) + JAKARTA_OFFSET_MS) / 86_400_000);
}

export function daysBetween(from: string, to: string): number {
  return jakartaDayNumber(to) - jakartaDayNumber(from);
}

export function shortDate(value: string): string {
  const day = new Date(jakartaDayNumber(value) * 86_400_000);
  return `${day.getUTCDate()} ${MONTHS_SHORT[day.getUTCMonth()]}`;
}

export function longToday(asOf: string): string {
  const day = new Date(jakartaDayNumber(asOf) * 86_400_000);
  return `${WEEKDAYS[day.getUTCDay()]}, ${day.getUTCDate()} ${MONTHS_LONG[day.getUTCMonth()]}`;
}

export function greeting(asOf: string, name: string): string {
  const hour = Number(asOf.slice(11, 13));
  const part = hour < 11 ? "Good morning" : hour < 15 ? "Good afternoon" : "Good evening";
  const first = name.trim();
  return first === "" ? part : `${part}, ${first}`;
}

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
  month: string;
  from: string;
  to: string;
  daysInMonth: number;
  day: number;
  label: string;
}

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

export type NextUpAction =
  | { kind: "fix-po"; poId: number }
  | { kind: "final-save"; poId: number }
  | { kind: "reissue"; quotationId: number }
  | { kind: "create-po"; quotationId: number; revision: number }
  | { kind: "resume"; draftId: number };

export type ChipTone = "danger" | "internal" | "neutral" | "success";

export type WorkspaceId = "quotation" | "po" | "do" | "invoice";

export type NextUpTier = "fix" | "deadline" | "ready" | "resume";

export interface NextUpItem {
  key: string;
  rank: 0 | 1 | 2 | 3;
  tier: NextUpTier;
  workspace: WorkspaceId;
  reason: string;
  detail: string;
  kind: "po" | "quotation";
  titleNumber?: string;
  title: string;
  meta: string;
  chip: { text: string; tone: ChipTone };
  verb: "Fix" | "Final Save" | "Re-issue" | "Create PO" | "Resume";
  ariaLabel: string;
  action: NextUpAction;
}

export const LAPSING_WINDOW_DAYS = 7;

export function poDraftBlockers(po: HomePODraft): string[] {
  const blockers: string[] = [];
  if (po.sourceState !== "live") blockers.push("No quotation linked");
  if (po.businessCategory.trim() === "") blockers.push("No category");
  return blockers;
}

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

function compareLapsing(a: HomeAwaiting, b: HomeAwaiting): number {
  if (a.expiredUnclosed !== b.expiredUnclosed) return a.expiredUnclosed ? -1 : 1;
  return (a.validUntil ?? "9999-12-31").localeCompare(b.validUntil ?? "9999-12-31");
}

export interface NextUpInput {
  today: string;
  drafts: HomeDraft[];
  poDrafts: HomePODraft[];
  awaiting: HomeAwaiting[];
}

function asOfOf(today: string): string {
  return today.length === 10 ? `${today}T12:00:00+07:00` : today;
}

export function poDraftCandidates(poDrafts: HomePODraft[]): NextUpItem[] {
  return poDrafts.map(poItem);
}

export function lapsingCandidates(awaiting: HomeAwaiting[], today: string): NextUpItem[] {
  return [...awaiting]
    .sort(compareLapsing)
    .map((row) => lapsingItem(row, today))
    .filter((item): item is NextUpItem => item !== null);
}

export function draftCandidates(drafts: HomeDraft[], today: string): NextUpItem[] {
  const asOf = asOfOf(today);
  return [...drafts].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).map((row) => draftItem(row, asOf));
}

export function rankNextUp({ today, drafts, poDrafts, awaiting }: NextUpInput): NextUpItem[] {
  const pos = poDraftCandidates(poDrafts);
  return [
    ...pos.filter((item) => item.rank === 0),
    ...lapsingCandidates(awaiting, today),
    ...pos.filter((item) => item.rank === 2),
    ...draftCandidates(drafts, today),
  ];
}
