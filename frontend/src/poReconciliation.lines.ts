import { orderPaneItems, type ReconciliationItem, type ReconciliationSession } from "./poReconciliation";
import type { CurrencyInfo } from "./format";
import type { PurchaseOrderSourceLineDTO } from "./poFinalize";
import {
  formatQuantityScaled,
  formatUnitPriceMinor,
  parseDiscountPercent,
  parseQuantityScaled,
  parseUnitPriceMinor,
} from "./purchaseOrder";
import { formatMoney } from "./format";

export interface SessionLineInput {
  persistedId?: number | null | undefined;
  dtoAlias?: string | null | undefined;
  clientKey: string;
}

export function sessionLineKey(
  identities: { Key: string; ID?: number | null }[],
  line: SessionLineInput
): string {
  for (const identity of identities) {
    if (
      line.persistedId !== null &&
      line.persistedId !== undefined &&
      line.persistedId > 0 &&
      identity.ID === line.persistedId
    ) {
      return identity.Key;
    }
  }
  const aliases = [line.dtoAlias, line.clientKey].filter(
    (alias): alias is string => typeof alias === "string" && alias !== ""
  );
  for (const identity of identities) {
    if (aliases.includes(identity.Key)) return identity.Key;
  }
  if (
    line.persistedId !== null &&
    line.persistedId !== undefined &&
    line.persistedId > 0 &&
    (line.dtoAlias === null || line.dtoAlias === undefined || line.dtoAlias === "")
  ) {
    return `id:${line.persistedId}`;
  }
  return aliases[0] ?? line.clientKey;
}

export function newClientKey(): string {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const random = crypto?.randomUUID;
  if (typeof random === "function") return `client:${random.call(crypto)}`;
  return `client:local-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}

export type LineField = "description" | "uom" | "quantity" | "unitPrice" | "discount";

export const LINE_FIELD_SUFFIX: Record<LineField, string> = {
  description: "description",
  uom: "uom",
  quantity: "quantity",
  unitPrice: "unitPrice",
  discount: "discount",
};

const LINE_FIELD_LABELS: Record<LineField, string> = {
  description: "description",
  uom: "unit of measure",
  quantity: "quantity",
  unitPrice: "unit price",
  discount: "discount",
};

export function lineFieldId(field: LineField): string {
  return `line:${LINE_FIELD_SUFFIX[field]}`;
}

export function lineFieldLabel(displayNumber: number, field: LineField): string {
  return `Line ${displayNumber} ${LINE_FIELD_LABELS[field]}`;
}

export type CanonicalLineValue =
  | { ok: true; value: string | number | { Enabled: boolean; Percent: number } }
  | { ok: false; error: string };

export function canonicalLineFieldValue(
  field: LineField,
  raw: string | { enabled: boolean; percent: string | number },
  currency: CurrencyInfo
): CanonicalLineValue {
  if (field === "description" || field === "uom") {
    return { ok: true, value: (raw as string).trim() };
  }
  if (field === "quantity") {
    const scaled = parseQuantityScaled(raw as string);
    if (scaled === null) {
      return { ok: false, error: "Quantity must be greater than zero." };
    }
    return { ok: true, value: scaled };
  }
  if (field === "unitPrice") {
    const minor = parseUnitPriceMinor(currency, raw as string);
    if (minor === null) {
      return { ok: false, error: "Unit price must be a valid amount." };
    }
    return { ok: true, value: minor };
  }
  const entered = raw as { enabled: boolean; percent: string | number };
  const percent =
    typeof entered.percent === "number"
      ? entered.percent
      : parseDiscountPercent(entered.percent);
  if (
    percent === null ||
    !Number.isInteger(percent) ||
    percent < 0 ||
    percent > 100
  ) {
    return { ok: false, error: "Discount must be between 0 and 100." };
  }
  return {
    ok: true,
    value: { Enabled: entered.enabled, Percent: entered.enabled ? percent : 0 },
  };
}

export function canonicalSourceLineValue(
  field: LineField,
  source: PurchaseOrderSourceLineDTO
): string | number | { Enabled: boolean; Percent: number } {
  switch (field) {
    case "description":
      return source.Description.trim();
    case "uom":
      return source.UoM.trim();
    case "quantity":
      return source.QuantityScaled;
    case "unitPrice":
      return source.UnitPriceMinor;
    case "discount":
      return {
        Enabled: source.DiscountEnabled,
        Percent: source.DiscountEnabled ? source.DiscountPercent : 0,
      };
  }
}

function lineHistoryEventOf(
  item: ReconciliationItem,
  status: "unresolved" | "resolved",
  resolution: string | null,
  actorId: number,
  now: string
): ReconciliationItem["History"][number] {
  return {
    Kind: item.Kind,
    SourceLineRef: item.SourceLineRef,
    POValue: item.POValue,
    SourceValue: item.SourceValue,
    Status: status,
    Resolution: resolution,
    ActorID: actorId,
    At: now,
  };
}

function lineValuesEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== typeof b) return false;
  if (a !== null && b !== null && typeof a === "object") {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) {
      if (left[key] !== right[key]) return false;
    }
    return true;
  }
  return a === b;
}

export interface LineCommitInput {
  lineKey: string;
  displayNumber: number;
  field: LineField;
  poValue: string | { enabled: boolean; percent: string | number };
  source: PurchaseOrderSourceLineDTO | null;
  existingItem: ReconciliationItem | null;
  actorId: number;
  now: string;
  currency: CurrencyInfo;
}

export interface LineCommitResult {
  notice: "empty" | "matched" | null;
  item: ReconciliationItem | null;
  itemChanged: boolean;
  validationError: string | null;
}

function scalarOf(item: ReconciliationItem): unknown {
  return item.POValue;
}

export function commitLineField(input: LineCommitInput): LineCommitResult {
  const { lineKey, displayNumber, field, existingItem, actorId, now } = input;
  const canonical = canonicalLineFieldValue(field, input.poValue, input.currency);
  if (!canonical.ok) {
    return {
      notice: null,
      item: null,
      itemChanged: false,
      validationError: (canonical as { error: string }).error,
    };
  }
  if (input.source === null) {
    return { notice: null, item: null, itemChanged: false, validationError: null };
  }
  const idle = { validationError: null as string | null };
  const poValue = (canonical as { value: unknown }).value as
    | string
    | number
    | { Enabled: boolean; Percent: number };
  const sourceValue = canonicalSourceLineValue(field, input.source);
  const sourceRef = sourceLineRef(
    input.source.QuotationItemNo,
    input.source.QuotationSubNo
  );
  const key = `line:${lineKey}:${LINE_FIELD_SUFFIX[field]}`;
  const label = lineFieldLabel(displayNumber, field);
  if (lineValuesEqual(poValue, sourceValue)) {
    if (existingItem === null) {
      return { notice: "matched", item: null, itemChanged: false, ...idle };
    }
    if (
      existingItem.Status === "resolved" &&
      lineValuesEqual(scalarOf(existingItem), poValue)
    ) {
      return { notice: null, item: existingItem, itemChanged: false, ...idle };
    }
    const resolved: ReconciliationItem = {
      ...existingItem,
      Key: key,
      Field: `line:${LINE_FIELD_SUFFIX[field]}`,
      POValue: poValue,
      SourceValue: sourceValue,
      SourceLineRef: sourceRef,
      Label: label,
      Status: "resolved",
      Resolution: "values_now_match",
      ActorID: actorId,
      UpdatedAt: now,
      History: [
        ...existingItem.History,
        lineHistoryEventOf(
          { ...existingItem, POValue: poValue, SourceValue: sourceValue },
          "resolved",
          "values_now_match",
          actorId,
          now
        ),
      ],
    };
    return { notice: null, item: resolved, itemChanged: true, ...idle };
  }

  if (existingItem === null) {
    const created: ReconciliationItem = {
      Key: key,
      Field: `line:${LINE_FIELD_SUFFIX[field]}`,
      Kind: "difference",
      LineKey: lineKey,
      SourceLineRef: sourceRef,
      Label: label,
      POValue: poValue,
      SourceValue: sourceValue,
      Status: "unresolved",
      Resolution: null,
      ActorID: actorId,
      UpdatedAt: now,
      History: [],
    };
    return { notice: null, item: created, itemChanged: true, ...idle };
  }

  if (
    existingItem.Status === "unresolved" &&
    lineValuesEqual(scalarOf(existingItem), poValue)
  ) {
    return { notice: null, item: existingItem, itemChanged: false, ...idle };
  }
  if (
    existingItem.Status === "resolved" &&
    lineValuesEqual(scalarOf(existingItem), poValue)
  ) {
    return { notice: null, item: existingItem, itemChanged: false, ...idle };
  }
  const reopened: ReconciliationItem = {
    ...existingItem,
    Key: key,
    Field: `line:${LINE_FIELD_SUFFIX[field]}`,
    POValue: poValue,
    SourceValue: sourceValue,
    SourceLineRef: sourceRef,
    Label: label,
    Status: "unresolved",
    Resolution: null,
    ActorID: actorId,
    UpdatedAt: now,
  };
  return { notice: null, item: reopened, itemChanged: true, ...idle };
}

export interface LineMatchInput {
  sessionKey: string;
  lineNumber: number;
  quotationItemNo: number | null;
  quotationSubNo: number | null | undefined;
}

export interface MatchedLinePair {
  line: LineMatchInput;
  source: PurchaseOrderSourceLineDTO;
}

export interface UnknownLineMatch extends LineMatchInput {
  reference: string;
}

export interface DuplicateMatch {
  reference: string;
  lineKeys: string[];
}

export interface DerivedLineSet {
  matched: MatchedLinePair[];
  missing: PurchaseOrderSourceLineDTO[];
  extra: LineMatchInput[];
  unknown: UnknownLineMatch[];
  duplicates: DuplicateMatch[];
}

export function sourceLineRef(
  itemNo: number,
  subNo: number | null | undefined
): string {
  return subNo === null || subNo === undefined ? `${itemNo}` : `${itemNo}.${subNo}`;
}

export function deriveLineSet(
  lines: LineMatchInput[],
  sources: PurchaseOrderSourceLineDTO[]
): DerivedLineSet {
  const byRef = new Map<string, PurchaseOrderSourceLineDTO>();
  for (const source of sources) {
    byRef.set(sourceLineRef(source.QuotationItemNo, source.QuotationSubNo), source);
  }
  const matched: MatchedLinePair[] = [];
  const extra: LineMatchInput[] = [];
  const unknown: UnknownLineMatch[] = [];
  const claims = new Map<string, string[]>();
  for (const line of lines) {
    if (line.quotationItemNo === null) {
      extra.push(line);
      continue;
    }
    const reference = sourceLineRef(line.quotationItemNo, line.quotationSubNo);
    const source = byRef.get(reference);
    if (source === undefined) {
      unknown.push({ ...line, reference });
      continue;
    }
    matched.push({ line, source });
    const claimants = claims.get(reference) ?? [];
    claimants.push(line.sessionKey);
    claims.set(reference, claimants);
  }
  const claimedRefs = new Set(
    matched.map((entry) =>
      sourceLineRef(entry.source.QuotationItemNo, entry.source.QuotationSubNo)
    )
  );
  const missing = sources.filter(
    (source) =>
      !claimedRefs.has(sourceLineRef(source.QuotationItemNo, source.QuotationSubNo))
  );
  const duplicates: DuplicateMatch[] = [];
  for (const [reference, lineKeys] of claims) {
    if (lineKeys.length > 1) duplicates.push({ reference, lineKeys });
  }
  return { matched, missing, extra, unknown, duplicates };
}

export function resolveLineRemoved(
  items: ReconciliationItem[],
  sessionKey: string,
  actorId: number,
  now: string
): { items: ReconciliationItem[]; removed: string[] } {
  let touched = false;
  const next = items.map((item) => {
    if (item.LineKey !== sessionKey || item.Resolution === "line_removed") {
      return item;
    }
    touched = true;
    return {
      ...item,
      Status: "resolved",
      Resolution: "line_removed",
      ActorID: actorId,
      UpdatedAt: now,
      History: [
        ...item.History,
        lineHistoryEventOf(item, "resolved", "line_removed", actorId, now),
      ],
    };
  });
  return { items: next, removed: touched ? [sessionKey] : [] };
}

export interface TotalsExplainingDifference {
  key: string;
  label: string;
  poDisplay: string;
  sourceDisplay: string;
  differs: boolean;
}

export function explainTotalsDifference(
  differences: TotalsExplainingDifference[]
): string {
  const first = differences.find((entry) => entry.differs);
  if (first === undefined) {
    return "no input difference explains the printed total";
  }
  return `${first.label} ${first.poDisplay} vs ${first.sourceDisplay}`;
}

export interface BlockerMissingLine {
  quotationItemNo: number;
  quotationSubNo: number | null | undefined;
  acknowledged: boolean;
}

export interface BlockerExtraLine {
  sessionKey: string;
  label: string;
  acknowledged: boolean;
}

export interface BlockerDuplicate {
  reference: string;
  lineKeys: string[];
}

export interface BlockerUnknownLine {
  sessionKey: string;
  reference: string;
  acknowledged: boolean;
}

export interface SessionBlockerInput {
  items: ReconciliationItem[];
  missing: BlockerMissingLine[];
  extra: BlockerExtraLine[];
  duplicates: BlockerDuplicate[];
  unknown: BlockerUnknownLine[];
}

export interface SessionBlocker {
  kind: "unresolved" | "missing" | "extra" | "duplicate" | "unknown";
  label: string;
}

export function reconciliationItemBlocks(item: ReconciliationItem): boolean {
  if (item.Status !== "unresolved") return false;
  if (item.Kind === "duplicate_match") return true;
  if (
    item.Kind === "extra_line" &&
    typeof item.POValue === "string" &&
    item.POValue !== ""
  ) {
    return true;
  }
  return false;
}

export function sessionBlockers(input: SessionBlockerInput): SessionBlocker[] {
  const blockers: SessionBlocker[] = [];
  const unresolvedByKey = new Set(
    input.items
      .filter(reconciliationItemBlocks)
      .map((item) => item.Key)
  );
  const contestedRefs = new Set(
    input.items
      .filter(
        (item) =>
          item.Status === "unresolved" &&
          item.Kind === "duplicate_match" &&
          typeof item.SourceLineRef === "string"
      )
      .map((item) => item.SourceLineRef as string)
  );
  for (const item of orderPaneItems(input.items, "all")) {
    if (!reconciliationItemBlocks(item)) continue;
    blockers.push({ kind: "unresolved", label: item.Label });
  }
  void input.missing;
  void input.extra;
  for (const duplicate of input.duplicates) {
    if (contestedRefs.has(duplicate.reference)) continue;
    blockers.push({
      kind: "duplicate",
      label: `Duplicate match · Quotation ${duplicate.reference}`,
    });
  }
  for (const unknown of input.unknown) {
    if (unresolvedByKey.has(`line:${unknown.sessionKey}:match`)) continue;
    blockers.push({
      kind: "unknown",
      label: `Unknown reference · ${unknown.reference}`,
    });
  }
  return blockers;
}

export function countBlockingItems(blockers: SessionBlocker[]): number {
  return blockers.length;
}

export function hasAckRecording(
  item: ReconciliationItem,
  resolution: "acknowledged_missing" | "acknowledged_extra"
): boolean {
  return item.History.some((event) => event.Resolution === resolution);
}

export interface LineValuesInput {
  description: string;
  uom: string;
  quantity: string;
  unitPrice: string;
  discountEnabled: boolean;
  discountPercent: string;
}

export function prefillLineDecisions(
  items: ReconciliationItem[],
  lines: { sessionKey: string; displayNumber: number; values: LineValuesInput }[],
  sources: PurchaseOrderSourceLineDTO[],
  currency: CurrencyInfo
): { [key: string]: "po" | "quotation" } {
  const decisions: { [key: string]: "po" | "quotation" } = {};
  const bySessionKey = new Map(lines.map((line) => [line.sessionKey, line]));
  const byRef = new Map(
    sources.map((source) => [
      sourceLineRef(source.QuotationItemNo, source.QuotationSubNo),
      source,
    ])
  );
  for (const item of items) {
    if (item.Status !== "resolved") continue;
    if (item.Resolution !== "kept_po" && item.Resolution !== "used_quotation") continue;
    if (item.LineKey === null || item.LineKey === undefined) continue;
    const line = bySessionKey.get(item.LineKey);
    if (line === undefined) continue;
    const field = item.Field;
    const suffix =
      field === "line:description"
        ? ("description" as const)
        : field === "line:uom"
          ? ("uom" as const)
          : field === "line:quantity"
            ? ("quantity" as const)
            : field === "line:unitPrice"
              ? ("unitPrice" as const)
              : field === "line:discount"
                ? ("discount" as const)
                : null;
    if (suffix === null) continue;
    const raw =
      suffix === "discount"
        ? {
            enabled: line.values.discountEnabled,
            percent: line.values.discountPercent,
          }
        : line.values[suffix];
    const canonical = canonicalLineFieldValue(suffix, raw, currency);
    if (!canonical.ok) continue;
    const recorded =
      suffix === "discount" &&
      typeof item.POValue === "object" &&
      item.POValue !== null &&
      (item.POValue as { Enabled?: unknown }).Enabled === false
        ? { ...(item.POValue as Record<string, unknown>), Percent: 0 }
        : item.POValue;
    if (item.Resolution === "kept_po") {
      if (!lineValuesEqual(canonical.value, recorded)) continue;
    } else {
      if (!lineValuesEqual(canonical.value, recorded)) continue;
    }
    if (typeof item.SourceLineRef === "string") {
      const source = byRef.get(item.SourceLineRef);
      if (source === undefined) continue;
      const currentSource = canonicalSourceLineValue(suffix, source);
      if (!lineValuesEqual(item.SourceValue, currentSource)) continue;
    }
    decisions[`line:${line.displayNumber}:${suffix}`] = item.Resolution === "used_quotation" ? "quotation" : "po";
  }
  return decisions;
}

export interface ReconcileLineInput {
  sessionKey: string;
  persistedId?: number | null;
  displayNumber: number;
  quotationItemNo: number | null;
  quotationSubNo: number | null | undefined;
}

export interface ReconcileLineSessionInput {
  session: ReconciliationSession;
  lines: ReconcileLineInput[];
  sources: PurchaseOrderSourceLineDTO[];
  actorId: number;
  now: string;
}

function matchItemOf(
  sessionKey: string,
  line: ReconcileLineInput,
  reference: string | null,
  actorId: number,
  now: string
): ReconciliationItem {
  return {
    Key: `line:${sessionKey}:match`,
    Field: "line:match",
    Kind: "extra_line",
    LineKey: sessionKey,
    SourceLineRef: null,
    Label: reference !== null ? `Unknown reference · ${reference}` : `Extra line · Line ${line.displayNumber}`,
    POValue: reference,
    SourceValue: null,
    Status: "unresolved",
    Resolution: null,
    ActorID: actorId,
    UpdatedAt: now,
    History: [],
  };
}

function missingItemOf(
  reference: string,
  actorId: number,
  now: string
): ReconciliationItem {
  return {
    Key: `source:${reference}:match`,
    Field: "source:match",
    Kind: "missing_line",
    LineKey: null,
    SourceLineRef: reference,
    Label: `Missing line · Quotation ${reference}`,
    POValue: null,
    SourceValue: reference,
    Status: "unresolved",
    Resolution: null,
    ActorID: actorId,
    UpdatedAt: now,
    History: [],
  };
}

function duplicateItemOf(
  sessionKey: string,
  reference: string,
  actorId: number,
  now: string
): ReconciliationItem {
  return {
    Key: `line:${sessionKey}:match`,
    Field: "line:match",
    Kind: "duplicate_match",
    LineKey: sessionKey,
    SourceLineRef: reference,
    Label: `Duplicate match · Quotation ${reference}`,
    POValue: reference,
    SourceValue: null,
    Status: "unresolved",
    Resolution: null,
    ActorID: actorId,
    UpdatedAt: now,
    History: [],
  };
}

function resolveAs(
  item: ReconciliationItem,
  status: "resolved",
  resolution: string,
  actorId: number,
  now: string
): ReconciliationItem {
  return {
    ...item,
    Status: status,
    Resolution: resolution,
    ActorID: actorId,
    UpdatedAt: now,
    History: [
      ...item.History,
      lineHistoryEventOf(item, status, resolution, actorId, now),
    ],
  };
}

export function reconcileLineSession(
  input: ReconcileLineSessionInput
): { session: ReconciliationSession; changed: boolean } {
  const { session, lines, sources, actorId, now } = input;
  let changed = false;
  let items = session.Items;
  let identities = session.LineIdentities;

  const currentKeys = new Set(lines.map((line) => line.sessionKey));
  const nextIdentities: ReconciliationSession["LineIdentities"] = [];
  for (const line of lines) {
    nextIdentities.push({
      Key: line.sessionKey,
      ID: line.persistedId ?? null,
      Removed: false,
    });
  }
  for (const identity of identities) {
    if (!currentKeys.has(identity.Key) && !identity.Removed) {
      nextIdentities.push({ ...identity, Removed: true });
    } else if (!currentKeys.has(identity.Key) && identity.Removed) {
      nextIdentities.push(identity);
    }
  }
  if (JSON.stringify(nextIdentities) !== JSON.stringify(identities)) {
    identities = nextIdentities;
    changed = true;
  }

  const removedKeys = nextIdentities
    .filter((identity) => identity.Removed)
    .map((identity) => identity.Key);
  const liveBeforeCounters = items;
  for (const key of removedKeys) {
    const stillLive = items.some(
      (item) => item.LineKey === key && item.Resolution !== "line_removed"
    );
    if (!stillLive) continue;
    const result = resolveLineRemoved(items, key, actorId, now);
    if (result.removed.length > 0) {
      items = result.items;
      changed = true;
    }
  }
  void liveBeforeCounters;

  const set = deriveLineSet(
    lines.map((line) => ({
      sessionKey: line.sessionKey,
      lineNumber: line.displayNumber,
      quotationItemNo: line.quotationItemNo,
      quotationSubNo: line.quotationSubNo,
    })),
    sources
  );
  const missingRefs = new Set(
    set.missing.map((source) => sourceLineRef(source.QuotationItemNo, source.QuotationSubNo))
  );
  void missingRefs;
  const byKey = new Map(items.map((item) => [item.Key, item]));
  let next = [...items];
  const upsert = (item: ReconciliationItem, replace: boolean) => {
    const at = next.findIndex((entry) => entry.Key === item.Key);
    if (at === -1) {
      next.push(item);
      changed = true;
    } else if (replace) {
      next[at] = item;
      changed = true;
    }
  };

  const claimedRefs = new Set(
    set.matched.map((entry) =>
      sourceLineRef(entry.source.QuotationItemNo, entry.source.QuotationSubNo)
    )
  );
  for (const source of set.missing) {
    const reference = sourceLineRef(source.QuotationItemNo, source.QuotationSubNo);
    const existing = byKey.get(`source:${reference}:match`);
    if (existing === undefined) {
      upsert(missingItemOf(reference, actorId, now), false);
    }
  }
  for (const item of items) {
    if (
      item.Kind === "missing_line" &&
      typeof item.SourceLineRef === "string" &&
      claimedRefs.has(item.SourceLineRef) &&
      item.Resolution !== "match_corrected"
    ) {
      upsert(resolveAs(item, "resolved", "match_corrected", actorId, now), true);
    }
  }

  for (const extra of set.extra) {
    const line = lines.find((entry) => entry.sessionKey === extra.sessionKey);
    const key = `line:${extra.sessionKey}:match`;
    const existing = byKey.get(key);
    if (existing === undefined) {
      upsert(matchItemOf(extra.sessionKey, line ?? { ...extra, displayNumber: extra.lineNumber }, null, actorId, now), false);
      continue;
    }
    if (existing.Kind !== "extra_line") continue;
    const clearsClaim = existing.POValue !== null;
    const reopensCorrection =
      existing.Status === "resolved" && existing.Resolution === "match_corrected";
    if (!clearsClaim && !reopensCorrection) continue;
    upsert(
      {
        ...existing,
        POValue: null,
        Status: "unresolved",
        Resolution: null,
        ActorID: actorId,
        UpdatedAt: now,
        History: [
          ...existing.History,
          lineHistoryEventOf(
            { ...existing, POValue: null },
            "unresolved",
            null,
            actorId,
            now
          ),
        ],
      },
      true
    );
  }
  for (const unknown of set.unknown) {
    const key = `line:${unknown.sessionKey}:match`;
    const existing = byKey.get(key);
    if (existing === undefined) {
      const line = lines.find((entry) => entry.sessionKey === unknown.sessionKey);
      upsert(
        matchItemOf(unknown.sessionKey, line ?? { sessionKey: "", persistedId: null, displayNumber: unknown.lineNumber, quotationItemNo: null, quotationSubNo: null }, unknown.reference, actorId, now),
        false
      );
      continue;
    }
    if (existing.Kind !== "extra_line") continue;
    if (existing.POValue !== unknown.reference || existing.Status !== "unresolved") {
      upsert(
        {
          ...existing,
          POValue: unknown.reference,
          Status: "unresolved",
          Resolution: null,
          ActorID: actorId,
          UpdatedAt: now,
          History: [
            ...existing.History,
            lineHistoryEventOf(
              { ...existing, POValue: unknown.reference },
              "unresolved",
              null,
              actorId,
              now
            ),
          ],
        },
        true
      );
    }
  }
  const matchedKeys = new Set(set.matched.map((entry) => entry.line.sessionKey));
  const contestedKeys = new Set(
    set.duplicates.flatMap((entry) => entry.lineKeys)
  );
  for (const pair of set.matched) {
    if (contestedKeys.has(pair.line.sessionKey)) continue;
    const key = `line:${pair.line.sessionKey}:match`;
    const existing = byKey.get(key);
    if (existing === undefined) continue;
    if (existing.Kind === "extra_line" && existing.Resolution !== "match_corrected") {
      upsert(
        {
          ...resolveAs(existing, "resolved", "match_corrected", actorId, now),
          POValue: null,
        },
        true
      );
    } else if (
      existing.Kind === "duplicate_match" &&
      existing.Status === "unresolved"
    ) {
      upsert(resolveAs(existing, "resolved", "match_corrected", actorId, now), true);
    }
  }
  void matchedKeys;

  const dupRefs = new Set(set.duplicates.map((entry) => entry.reference));
  for (const duplicate of set.duplicates) {
    for (const claimant of duplicate.lineKeys) {
      const key = `line:${claimant}:match`;
      const existing = byKey.get(key);
      if (existing === undefined) {
        upsert(duplicateItemOf(claimant, duplicate.reference, actorId, now), false);
        continue;
      }
      if (existing.Kind === "duplicate_match") {
        if (
          existing.Status === "resolved" &&
          existing.Resolution !== "match_corrected"
        ) {
          upsert(
            { ...existing, Status: "unresolved", Resolution: null, ActorID: actorId, UpdatedAt: now },
            true
          );
        }
        continue;
      }
      if (existing.Kind !== "extra_line") continue;
      upsert(
        {
          ...existing,
          Kind: "duplicate_match",
          SourceLineRef: duplicate.reference,
          POValue: duplicate.reference,
          SourceValue: null,
          Status: "unresolved",
          Resolution: null,
          ActorID: actorId,
          UpdatedAt: now,
          History: [
            ...existing.History,
            lineHistoryEventOf(
              {
                ...existing,
                Kind: "duplicate_match",
                SourceLineRef: duplicate.reference,
                POValue: duplicate.reference,
                SourceValue: null,
              },
              "unresolved",
              null,
              actorId,
              now
            ),
          ],
        },
        true
      );
    }
  }
  for (const item of items) {
    if (
      item.Kind === "duplicate_match" &&
      typeof item.SourceLineRef === "string" &&
      !dupRefs.has(item.SourceLineRef) &&
      item.Status === "unresolved"
    ) {
      upsert(resolveAs(item, "resolved", "match_corrected", actorId, now), true);
    }
  }
  void missingRefs;

  if (!changed) return { session, changed: false };
  return { session: { ...session, LineIdentities: identities, Items: next }, changed: true };
}

export function acknowledgeLineMatch(
  session: ReconciliationSession,
  key: string,
  resolution: "acknowledged_missing" | "acknowledged_extra",
  actorId: number,
  now: string
): { session: ReconciliationSession; changed: boolean } {
  const target = session.Items.find((entry) => entry.Key === key);
  if (target === undefined || target.Status === "resolved") {
    return { session, changed: false };
  }
  const unknown =
    resolution === "acknowledged_extra" &&
    typeof target.POValue === "string" &&
    target.POValue !== "";
  if (unknown) {
    const noted: ReconciliationItem = {
      ...target,
      ActorID: actorId,
      UpdatedAt: now,
      History: [
        ...target.History,
        lineHistoryEventOf(target, "unresolved", resolution, actorId, now),
      ],
    };
    return {
      session: {
        ...session,
        Items: session.Items.map((entry) => (entry.Key === key ? noted : entry)),
      },
      changed: true,
    };
  }
  const resolved = resolveAs(target, "resolved", resolution, actorId, now);
  return {
    session: {
      ...session,
      Items: session.Items.map((entry) => (entry.Key === key ? resolved : entry)),
    },
    changed: true,
  };
}

function discountDisplay(enabled: boolean, percent: number): string {
  return enabled ? `${percent}%` : "No discount";
}

export function headerDiscountDifference(
  poRaw: string,
  sourcePercent: number
): TotalsExplainingDifference {
  const parsed = parseDiscountPercent(poRaw);
  const differs = parsed === null ? false : parsed !== sourcePercent;
  return {
    key: "header:discountPercent",
    label: "Whole-PO discount",
    poDisplay: poRaw.trim() === "" ? "(empty)" : `${poRaw.trim()}%`,
    sourceDisplay: `${sourcePercent}%`,
    differs,
  };
}

export interface StripLineInput {
  displayNumber: number;
  values: LineValuesInput;
  source: PurchaseOrderSourceLineDTO | null;
}

export function lineMoneyDifferences(
  lines: StripLineInput[],
  currency: CurrencyInfo
): TotalsExplainingDifference[] {
  const out: TotalsExplainingDifference[] = [];
  const fields: LineField[] = ["quantity", "unitPrice", "discount"];
  for (const line of lines) {
    if (line.source === null) continue;
    for (const field of fields) {
      const raw =
        field === "discount"
          ? { enabled: line.values.discountEnabled, percent: line.values.discountPercent }
          : line.values[field];
      const canonical = canonicalLineFieldValue(field, raw, currency);
      const sourceValue = canonicalSourceLineValue(field, line.source);
      const label = lineFieldLabel(line.displayNumber, field);
      const key = `line:${line.displayNumber}:${LINE_FIELD_SUFFIX[field]}`;
      if (!canonical.ok) {
        out.push({ key, label, poDisplay: "(invalid)", sourceDisplay: sourceDisplayOf(field, line.source, currency), differs: false });
        continue;
      }
      const differs = !lineValuesEqual(canonical.value, sourceValue);
      out.push({
        key,
        label,
        poDisplay: poDisplayOf(field, raw, currency),
        sourceDisplay: sourceDisplayOf(field, line.source, currency),
        differs,
      });
    }
  }
  return out;
}

function poDisplayOf(
  field: LineField,
  raw: string | { enabled: boolean; percent: string | number },
  currency: CurrencyInfo
): string {
  if (field === "quantity") return (raw as string).trim() === "" ? "(empty)" : (raw as string).trim();
  if (field === "unitPrice") {
    const minor = parseUnitPriceMinor(currency, raw as string);
    if (minor === null) return (raw as string).trim() === "" ? "(empty)" : (raw as string).trim();
    return formatMoney(currency, minor);
  }
  const entered = raw as { enabled: boolean; percent: string | number };
  const percent = typeof entered.percent === "number" ? entered.percent : parseDiscountPercent(entered.percent);
  if (percent === null) return "(invalid)";
  return discountDisplay(entered.enabled, percent);
}

function sourceDisplayOf(
  field: LineField,
  source: PurchaseOrderSourceLineDTO,
  currency: CurrencyInfo
): string {
  switch (field) {
    case "quantity":
      return formatQuantityScaled(source.QuantityScaled);
    case "unitPrice":
      return formatMoney(currency, source.UnitPriceMinor);
    case "discount":
      return discountDisplay(source.DiscountEnabled, source.DiscountPercent);
    default:
      return String(canonicalSourceLineValue(field, source));
  }
}
