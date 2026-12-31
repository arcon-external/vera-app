import type { PurchaseOrderSourceLineDTO } from "./poFinalize";
import type { POSourceAvailability } from "./poSelector";
import {
  formatQuantityScaled,
  formatUnitPriceMinor,
  type PurchaseOrderLine,
} from "./purchaseOrder";
import type { CurrencyInfo } from "./format";
import { newClientKey } from "./poReconciliation.lines";

export interface SourceLeaf {
  ref: string;
  itemNo: number;
  subNo: number | null;
  label: string;
  description: string;
  parentDescription: string;
  groupKey: string;
  uom: string;
  quotedQuantityScaled: number;
  quotedUnitPriceMinor: number;
  remainingQuantityScaled: number | null;
  descriptionLines: string[];
}

export function leafRef(itemNo: number, subNo: number | null | undefined): string {
  return subNo === null || subNo === undefined ? String(itemNo) : `${itemNo}.${subNo}`;
}

export function lineRef(
  line: Pick<PurchaseOrderLine, "quotationItemNo" | "quotationSubNo">
): string | null {
  if (line.quotationItemNo === null || line.quotationItemNo === undefined) {
    return null;
  }
  return leafRef(line.quotationItemNo, line.quotationSubNo ?? null);
}

export function sourceLeaves(
  lines: PurchaseOrderSourceLineDTO[],
  availability?: POSourceAvailability | null
): SourceLeaf[] {
  const availabilityByLeaf = new Map<string, { remaining: number; quoted: number }>();
  for (const item of availability?.items ?? []) {
    availabilityByLeaf.set(`${item.quotationItemNo}.${item.quotationSubNo ?? ""}`, {
      remaining: item.remainingQuantityScaled,
      quoted: item.quotedUnitPriceMinor,
    });
  }
  return lines.map((line) => {
    const subNo = line.QuotationSubNo ?? null;
    const ref = leafRef(line.QuotationItemNo, subNo);
    const server = availabilityByLeaf.get(`${line.QuotationItemNo}.${subNo ?? ""}`);
    return {
      ref,
      itemNo: line.QuotationItemNo,
      subNo,
      label: ref,
      description: line.Description,
      parentDescription: subNo === null ? "" : (line.ParentDescription ?? ""),
      groupKey: subNo === null ? "" : `q:${line.QuotationItemNo}`,
      uom: line.UoM,
      quotedQuantityScaled: line.QuantityScaled,
      quotedUnitPriceMinor:
        server?.quoted ?? line.QuotedUnitPriceMinor ?? line.UnitPriceMinor,
      remainingQuantityScaled:
        availability === null || availability === undefined
          ? null
          : (server?.remaining ?? null),
      descriptionLines: [...(line.DescriptionLines ?? [])],
    };
  });
}

export function isLegacyLine(line: PurchaseOrderLine): boolean {
  return (
    line.persistedId !== undefined &&
    line.persistedId !== null &&
    line.lineKind === "quotation" &&
    (line.quotationItemNo === null || line.quotationItemNo === undefined) &&
    (line.quotationSubNo === null || line.quotationSubNo === undefined)
  );
}

export function claimedRefs(lines: PurchaseOrderLine[]): {
  claimed: Set<string>;
  duplicates: Map<string, number[]>;
} {
  const claimed = new Set<string>();
  const keysByRef = new Map<string, number[]>();
  for (const line of lines) {
    const ref = lineRef(line);
    if (ref === null) continue;
    claimed.add(ref);
    const keys = keysByRef.get(ref);
    if (keys === undefined) keysByRef.set(ref, [line.key]);
    else keys.push(line.key);
  }
  const duplicates = new Map<string, number[]>();
  for (const [ref, keys] of keysByRef) {
    if (keys.length > 1) duplicates.set(ref, keys);
  }
  return { claimed, duplicates };
}

export function unknownRefs(
  lines: PurchaseOrderLine[],
  leaves: SourceLeaf[]
): Map<number, string> {
  const known = new Set(leaves.map((leaf) => leaf.ref));
  const unknown = new Map<number, string>();
  for (const line of lines) {
    const ref = lineRef(line);
    if (ref !== null && !known.has(ref)) unknown.set(line.key, ref);
  }
  return unknown;
}

export interface GhostGroup {
  key: string;
  itemNo: number;
  title: string;
  leaves: SourceLeaf[];
  split: boolean;
}

export function ghostGroups(
  leaves: SourceLeaf[],
  lines: PurchaseOrderLine[],
  hidden?: ReadonlySet<string>
): GhostGroup[] {
  const { claimed } = claimedRefs(lines);
  const itemOrder: number[] = [];
  const splitByItem = new Map<number, boolean>();
  const titleByItem = new Map<number, string>();
  const leavesByItem = new Map<number, SourceLeaf[]>();

  for (const leaf of leaves) {
    if (!splitByItem.has(leaf.itemNo)) {
      itemOrder.push(leaf.itemNo);
      const split = leaf.subNo !== null;
      splitByItem.set(leaf.itemNo, split);
      titleByItem.set(
        leaf.itemNo,
        split ? leaf.parentDescription : leaf.description
      );
    } else if (leaf.subNo !== null) {
      if (!splitByItem.get(leaf.itemNo)) {
        splitByItem.set(leaf.itemNo, true);
        titleByItem.set(leaf.itemNo, leaf.parentDescription);
      } else if (
        titleByItem.get(leaf.itemNo) === "" &&
        leaf.parentDescription !== ""
      ) {
        titleByItem.set(leaf.itemNo, leaf.parentDescription);
      }
    }

    if (claimed.has(leaf.ref)) continue;
    if (hidden !== undefined && hidden.has(leaf.ref)) continue;
    if (
      leaf.remainingQuantityScaled !== null &&
      leaf.remainingQuantityScaled <= 0
    ) {
      continue;
    }
    const itemLeaves = leavesByItem.get(leaf.itemNo);
    if (itemLeaves === undefined) leavesByItem.set(leaf.itemNo, [leaf]);
    else itemLeaves.push(leaf);
  }

  const groups: GhostGroup[] = [];
  for (const itemNo of itemOrder) {
    const groupLeaves = leavesByItem.get(itemNo);
    if (groupLeaves === undefined || groupLeaves.length === 0) continue;
    groups.push({
      key: `ghost-group:${itemNo}`,
      itemNo,
      title: titleByItem.get(itemNo) ?? "",
      leaves: groupLeaves,
      split: splitByItem.get(itemNo) ?? false,
    });
  }
  return groups;
}

export function lineFromLeaf(
  leaf: SourceLeaf,
  currency: CurrencyInfo,
  key: number,
  aggregateKey: number | null = null
): PurchaseOrderLine {
  const quantityScaled = leaf.remainingQuantityScaled ?? leaf.quotedQuantityScaled;
  return {
    key,
    clientKey: newClientKey(),
    description: leaf.description,
    quantity: formatQuantityScaled(quantityScaled),
    uom: leaf.uom,
    unitPrice: formatUnitPriceMinor(currency, leaf.quotedUnitPriceMinor),
    discountEnabled: false,
    discountPercent: "0",
    quotationItemNo: leaf.itemNo,
    quotationSubNo: leaf.subNo,
    lineKind: "quotation",
    groupKey: leaf.groupKey,
    parentDescription: leaf.parentDescription,
    descriptionLines: [...leaf.descriptionLines],
    aggregateKey: aggregateKey ?? null,
    quotedUnitPriceMinor: leaf.quotedUnitPriceMinor,
    remainingQuantityScaled: leaf.remainingQuantityScaled,
    matchOrigin: "manual",
  };
}

export interface MatchCandidate {
  ref: string;
  score: number;
  reason: "exact" | "description" | "similar";
}

export interface MatchResult {
  assignments: Map<string, string>;
  suggestions: Map<string, MatchCandidate>;
  ambiguous: Map<string, MatchCandidate[]>;
  unmatched: string[];
}

function normalizeText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;:]+$/, "")
    .trim();
}

function tokenize(normalized: string): string[] {
  if (normalized === "") return [];
  return normalized.split(" ").sort();
}

function diceSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  let i = 0;
  let j = 0;
  let shared = 0;
  while (i < a.length && j < b.length) {
    const left = a[i];
    const right = b[j];
    if (left === right) {
      shared += 1;
      i += 1;
      j += 1;
    } else if (left < right) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return (2 * shared) / (a.length + b.length);
}

export interface LeafInfo {
  leaf: SourceLeaf;
  normalizedDescription: string;
  normalizedUom: string;
  tokens: string[];
}

interface LineInfo {
  line: PurchaseOrderLine;
  normalizedDescription: string;
  normalizedUom: string;
  tokens: string[];
}

const EXACT_SCORE = 1;
const DESCRIPTION_SCORE = 0.9;
const SIMILAR_THRESHOLD = 0.75;

export interface PreparedSourceLeaves {
  leafInfos: LeafInfo[];
  exact: Map<string, LeafInfo[]>;
  byDescription: Map<string, LeafInfo[]>;
}

function exactMatchKey(description: string, uom: string): string {
  return `${description}\u0000${uom}`;
}

export function prepareSourceLeaves(leaves: SourceLeaf[]): PreparedSourceLeaves {
  const leafInfos: LeafInfo[] = [];
  const exact = new Map<string, LeafInfo[]>();
  const byDescription = new Map<string, LeafInfo[]>();
  for (const leaf of leaves) {
    const normalizedDescription = normalizeText(leaf.description);
    const normalizedUom = normalizeText(leaf.uom);
    const info: LeafInfo = {
      leaf,
      normalizedDescription,
      normalizedUom,
      tokens: tokenize(normalizedDescription),
    };
    leafInfos.push(info);
    const key = exactMatchKey(normalizedDescription, normalizedUom);
    const exactList = exact.get(key);
    if (exactList === undefined) exact.set(key, [info]);
    else exactList.push(info);
    const descriptionList = byDescription.get(normalizedDescription);
    if (descriptionList === undefined) byDescription.set(normalizedDescription, [info]);
    else descriptionList.push(info);
  }
  return { leafInfos, exact, byDescription };
}

export function matchLinesPrepared(
  lines: PurchaseOrderLine[],
  prepared: PreparedSourceLeaves,
  options?: { onlyClientKeys?: ReadonlySet<string> }
): MatchResult {
  const assignments = new Map<string, string>();
  const suggestions = new Map<string, MatchCandidate>();
  const ambiguous = new Map<string, MatchCandidate[]>();
  const unmatched: string[] = [];

  const only = options?.onlyClientKeys;
  const { claimed } = claimedRefs(lines);

  const eligibleLines: LineInfo[] = [];
  for (const line of lines) {
    if (only !== undefined && !only.has(line.clientKey)) continue;
    if (lineRef(line) !== null) continue;
    if (isLegacyLine(line)) continue;
    if (line.matchOrigin === "manual") continue;
    const normalizedDescription = normalizeText(line.description);
    if (normalizedDescription === "") continue;
    eligibleLines.push({
      line,
      normalizedDescription,
      normalizedUom: normalizeText(line.uom),
      tokens: tokenize(normalizedDescription),
    });
  }

  const exactByLine = new Map<string, SourceLeaf[]>();
  const exactLineKeysByLeaf = new Map<string, string[]>();
  for (const info of eligibleLines) {
    const candidates = prepared.exact.get(
      exactMatchKey(info.normalizedDescription, info.normalizedUom)
    );
    if (candidates === undefined) continue;
    const matches: SourceLeaf[] = [];
    for (const candidate of candidates) {
      if (claimed.has(candidate.leaf.ref)) continue;
      matches.push(candidate.leaf);
    }
    if (matches.length === 0) continue;
    exactByLine.set(info.line.clientKey, matches);
    for (const leaf of matches) {
      const keys = exactLineKeysByLeaf.get(leaf.ref);
      if (keys === undefined) exactLineKeysByLeaf.set(leaf.ref, [info.line.clientKey]);
      else keys.push(info.line.clientKey);
    }
  }

  const pending: LineInfo[] = [];
  for (const info of eligibleLines) {
    const exact = exactByLine.get(info.line.clientKey);
    if (exact !== undefined) {
      const sharedWithOtherLine = exact.some(
        (leaf) => (exactLineKeysByLeaf.get(leaf.ref)?.length ?? 0) > 1
      );
      if (exact.length > 1 || sharedWithOtherLine) {
        ambiguous.set(
          info.line.clientKey,
          exact.map((leaf) => ({
            ref: leaf.ref,
            score: EXACT_SCORE,
            reason: "exact",
          }))
        );
      } else {
        assignments.set(info.line.clientKey, exact[0].ref);
      }
      continue;
    }
    pending.push(info);
  }

  const takenRefs = new Set<string>(assignments.values());
  for (const info of pending) {
    const available = prepared.leafInfos.filter(
      (candidate) =>
        !claimed.has(candidate.leaf.ref) && !takenRefs.has(candidate.leaf.ref)
    );

    const descriptionCandidates =
      prepared.byDescription.get(info.normalizedDescription) ?? [];
    const descriptionMatches = descriptionCandidates.filter(
      (candidate) =>
        !claimed.has(candidate.leaf.ref) &&
        !takenRefs.has(candidate.leaf.ref) &&
        candidate.normalizedUom !== info.normalizedUom
    );
    if (descriptionMatches.length === 1) {
      const leaf = descriptionMatches[0].leaf;
      suggestions.set(info.line.clientKey, {
        ref: leaf.ref,
        score: DESCRIPTION_SCORE,
        reason: "description",
      });
      continue;
    }
    if (descriptionMatches.length > 1) {
      ambiguous.set(
        info.line.clientKey,
        descriptionMatches.map((candidate) => ({
          ref: candidate.leaf.ref,
          score: DESCRIPTION_SCORE,
          reason: "description",
        }))
      );
      continue;
    }

    let bestLeaf: SourceLeaf | null = null;
    let bestScore = 0;
    for (const candidate of available) {
      if (candidate.normalizedDescription === info.normalizedDescription) {
        continue;
      }
      const score = diceSimilarity(info.tokens, candidate.tokens);
      if (score >= SIMILAR_THRESHOLD && score > bestScore) {
        bestScore = score;
        bestLeaf = candidate.leaf;
      }
    }
    if (bestLeaf !== null) {
      suggestions.set(info.line.clientKey, {
        ref: bestLeaf.ref,
        score: bestScore,
        reason: "similar",
      });
      continue;
    }
    unmatched.push(info.line.clientKey);
  }

  return { assignments, suggestions, ambiguous, unmatched };
}

export function matchLines(
  lines: PurchaseOrderLine[],
  leaves: SourceLeaf[],
  options?: { onlyClientKeys?: ReadonlySet<string> }
): MatchResult {
  return matchLinesPrepared(lines, prepareSourceLeaves(leaves), options);
}

export function applyMatches(
  lines: PurchaseOrderLine[],
  leaves: SourceLeaf[],
  refsByClientKey: ReadonlyMap<string, string>,
  origin: "auto" | "manual"
): PurchaseOrderLine[] {
  const leafByRef = new Map<string, SourceLeaf>();
  for (const leaf of leaves) leafByRef.set(leaf.ref, leaf);
  return lines.map((line) => {
    const ref = refsByClientKey.get(line.clientKey);
    if (ref === undefined) return line;
    const leaf = leafByRef.get(ref);
    if (leaf === undefined) return line;
    return {
      ...line,
      lineKind: "quotation",
      quotationItemNo: leaf.itemNo,
      quotationSubNo: leaf.subNo,
      groupKey: leaf.groupKey,
      parentDescription: leaf.parentDescription,
      quotedUnitPriceMinor: leaf.quotedUnitPriceMinor,
      remainingQuantityScaled: leaf.remainingQuantityScaled,
      matchOrigin: origin,
      descriptionLines:
        line.descriptionLines.length > 0
          ? [...line.descriptionLines]
          : [...leaf.descriptionLines],
    };
  });
}

export function clearMatch(line: PurchaseOrderLine): PurchaseOrderLine {
  return {
    ...line,
    lineKind: "extra",
    quotationItemNo: null,
    quotationSubNo: null,
    groupKey: "",
    parentDescription: "",
    quotedUnitPriceMinor: null,
    remainingQuantityScaled: null,
    matchOrigin: "manual",
  };
}

export function matchPickerOptions(
  leaves: SourceLeaf[],
  lines: PurchaseOrderLine[],
  forLineKey: number
): {
  ref: string;
  label: string;
  description: string;
  claimedByLine: number | null;
}[] {
  const claims = new Map<string, number>();
  lines.forEach((line, index) => {
    if (line.key === forLineKey) return;
    const ref = lineRef(line);
    if (ref !== null && !claims.has(ref)) claims.set(ref, index + 1);
  });
  return leaves.map((leaf) => ({
    ref: leaf.ref,
    label: leaf.label,
    description: leaf.description,
    claimedByLine: claims.get(leaf.ref) ?? null,
  }));
}
