import { formatMoney, type CurrencyInfo } from "./format";
import type { EditorItem, EditorSubItem } from "./components/ItemEditor";
import { displayGroupKeyOf } from "./poAggregate";
import { parseUnitPriceMinor, type PurchaseOrderLine } from "./purchaseOrder";

export interface PurchaseOrderLineGroup {
  key: number;
  groupKey: string;
  parentDescription: string;
  lines: PurchaseOrderLine[];
}

export function effectiveGroupKey(line: PurchaseOrderLine): string {
  return displayGroupKeyOf(line);
}

export function effectiveParentDescription(group: PurchaseOrderLineGroup): string {
  const stored = group.parentDescription.trim();
  if (stored !== "") return stored;
  const first = group.lines[0];
  if (first?.quotationItemNo != null) {
    return `Quotation item ${first.quotationItemNo}`;
  }
  return "Split line";
}

export function groupPurchaseOrderLines(
  lines: PurchaseOrderLine[]
): PurchaseOrderLineGroup[] {
  const groups: PurchaseOrderLineGroup[] = [];
  const byKey = new Map<string, PurchaseOrderLineGroup>();
  for (const line of lines) {
    const groupKey = effectiveGroupKey(line);
    if (groupKey === "") {
      groups.push({
        key: line.key,
        groupKey: "",
        parentDescription: "",
        lines: [line],
      });
      continue;
    }
    const existing = byKey.get(groupKey);
    if (existing !== undefined) {
      existing.lines.push(line);
      continue;
    }
    const group: PurchaseOrderLineGroup = {
      key: line.key,
      groupKey,
      parentDescription: line.parentDescription,
      lines: [line],
    };
    byKey.set(groupKey, group);
    groups.push(group);
  }
  return groups;
}

function rawMinor(currency: CurrencyInfo, display: string): string {
  if (display.trim() === "") return "";
  const minor = parseUnitPriceMinor(currency, display);
  return minor === null ? "" : String(minor);
}

function displayMinor(currency: CurrencyInfo, raw: string): string {
  if (raw.trim() === "") return "";
  const minor = Number(raw);
  return Number.isFinite(minor) ? formatMoney(currency, minor) : "";
}

function subItemFromLine(
  line: PurchaseOrderLine,
  currency: CurrencyInfo
): EditorSubItem {
  return {
    id: line.key,
    no: 0,
    description: line.description,
    qty: line.quantity,
    uom: line.uom,
    unitCost: rawMinor(currency, line.unitPrice),
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: line.discountEnabled,
    discountPercent: line.discountPercent,
    bullets: line.descriptionLines,
    quotedUnitPriceMinor: line.quotedUnitPriceMinor ?? null,
    remainingQuantityScaled: line.remainingQuantityScaled ?? null,
  };
}

export function editorItemsFromGroups(
  groups: PurchaseOrderLineGroup[],
  currency: CurrencyInfo
): EditorItem[] {
  return groups.map((group) => {
    if (group.groupKey === "") {
      const line = group.lines[0];
      return {
        key: group.key,
        no: 0,
        description: line.description,
        bullets: line.descriptionLines,
        qty: line.quantity,
        uom: line.uom,
        unitPrice: rawMinor(currency, line.unitPrice),
        marginEnabled: false,
        marginPercent: "0",
        discountEnabled: line.discountEnabled,
        discountPercent: line.discountPercent,
        subItems: [],
        showSubPrices: true,
        quotedUnitPriceMinor: line.quotedUnitPriceMinor ?? null,
        remainingQuantityScaled: line.remainingQuantityScaled ?? null,
      };
    }
    const first = group.lines[0];
    return {
      key: group.key,
      no: 0,
      description: effectiveParentDescription(group),
      bullets: [],
      qty: "1",
      uom: first?.uom ?? "",
      unitPrice: "",
      marginEnabled: false,
      marginPercent: "0",
      discountEnabled: false,
      discountPercent: "0",
      subItems: group.lines.map((line) => subItemFromLine(line, currency)),
      showSubPrices: true,
    };
  });
}

function lineIndex(lines: PurchaseOrderLine[], key: number): number {
  return lines.findIndex((line) => line.key === key);
}

export function patchLine(
  lines: PurchaseOrderLine[],
  key: number,
  field: keyof EditorItem,
  value: string | string[] | boolean,
  currency: CurrencyInfo
): PurchaseOrderLine[] {
  const at = lineIndex(lines, key);
  if (at === -1) return lines;
  const line = lines[at];
  const next = { ...line };
  switch (field) {
    case "description":
      if (typeof value === "string") next.description = value;
      break;
    case "bullets":
      if (Array.isArray(value)) next.descriptionLines = value;
      break;
    case "qty":
      if (typeof value === "string") next.quantity = value;
      break;
    case "uom":
      if (typeof value === "string") next.uom = value;
      break;
    case "unitPrice":
      if (typeof value === "string") {
        next.unitPrice = displayMinor(currency, value);
      }
      break;
    case "discountEnabled":
      if (typeof value === "boolean") next.discountEnabled = value;
      break;
    case "discountPercent":
      if (typeof value === "string") next.discountPercent = value;
      break;
    default:
      return lines;
  }
  const out = [...lines];
  out[at] = next;
  return out;
}

export function patchGroupParentDescription(
  lines: PurchaseOrderLine[],
  groupKey: string,
  description: string
): PurchaseOrderLine[] {
  return lines.map((line) =>
    effectiveGroupKey(line) === groupKey
      ? { ...line, groupKey, parentDescription: description }
      : line
  );
}

export function removeGroup(
  lines: PurchaseOrderLine[],
  groupKey: string,
  key: number
): PurchaseOrderLine[] {
  if (groupKey === "") return lines.filter((line) => line.key !== key);
  return lines.filter((line) => effectiveGroupKey(line) !== groupKey);
}

export function patchSubLine(
  lines: PurchaseOrderLine[],
  subId: number,
  patch: Partial<EditorSubItem>,
  currency: CurrencyInfo
): PurchaseOrderLine[] {
  const at = lineIndex(lines, subId);
  if (at === -1) return lines;
  const line = lines[at];
  const next = { ...line };
  if (patch.description !== undefined) next.description = patch.description;
  if (patch.qty !== undefined) next.quantity = patch.qty;
  if (patch.uom !== undefined) next.uom = patch.uom;
  if (patch.unitCost !== undefined) {
    next.unitPrice = displayMinor(currency, patch.unitCost);
  }
  if (patch.discountEnabled !== undefined) next.discountEnabled = patch.discountEnabled;
  if (patch.discountPercent !== undefined) next.discountPercent = patch.discountPercent;
  if (patch.bullets !== undefined) next.descriptionLines = patch.bullets;
  const out = [...lines];
  out[at] = next;
  return out;
}

export function moveSubLine(
  lines: PurchaseOrderLine[],
  groupKey: string,
  subId: number,
  direction: -1 | 1
): PurchaseOrderLine[] {
  const groupPositions: number[] = [];
  lines.forEach((line, index) => {
    if (effectiveGroupKey(line) === groupKey) groupPositions.push(index);
  });
  const position = groupPositions.findIndex((index) => lines[index].key === subId);
  if (position === -1) return lines;
  const target = position + direction;
  if (target < 0 || target >= groupPositions.length) return lines;
  const out = [...lines];
  const from = groupPositions[position];
  const to = groupPositions[target];
  [out[from], out[to]] = [out[to], out[from]];
  return out;
}

export function splitPlainLine(
  lines: PurchaseOrderLine[],
  key: number,
  groupKey: string,
  newLine: PurchaseOrderLine
): PurchaseOrderLine[] {
  const at = lineIndex(lines, key);
  if (at === -1) return lines;
  const parent = lines[at];
  const title = parent.description;
  const grouped: PurchaseOrderLine = {
    ...parent,
    groupKey,
    parentDescription: title,
  };
  const sibling: PurchaseOrderLine = {
    ...newLine,
    groupKey,
    parentDescription: title,
    aggregateKey: parent.aggregateKey,
  };
  const out = [...lines];
  out[at] = grouped;
  out.splice(at + 1, 0, sibling);
  return out;
}

export function addSubLine(
  lines: PurchaseOrderLine[],
  groupKey: string,
  newLine: PurchaseOrderLine
): PurchaseOrderLine[] {
  const last = lines.reduce(
    (found, line, index) => (effectiveGroupKey(line) === groupKey ? index : found),
    -1
  );
  if (last === -1) return lines;
  const parentDescription = lines[last].parentDescription;
  const out = [...lines];
  out.splice(last + 1, 0, {
    ...newLine,
    groupKey,
    parentDescription,
    aggregateKey: lines[last].aggregateKey,
  });
  return out;
}
