import type { CurrencyInfo } from "./format";
import {
  aggregateDisplayUnitPriceMinor,
  aggregateKeyOf,
  aggregateTotalMinor,
  lineNetMinor,
  parseQuantityScaled,
  parseUnitPriceMinor,
} from "./poAggregate";
import type {
  PurchaseOrderAggregateGroupState,
  PurchaseOrderLine,
} from "./purchaseOrder";
import {
  effectiveParentDescription,
  groupPurchaseOrderLines,
  type PurchaseOrderLineGroup,
} from "./purchaseOrderLines";

export interface CustomerPOLeaf {
  kind: "line";
  depth: 0 | 1 | 2;
  description: string;
  descriptionLines: string[];
  quantity: string;
  uom: string;
  unitPriceMinor: number | null;
  amountMinor: number | null;
}

export interface CustomerPOAggregate {
  kind: "aggregate";
  title: string;
  quantity: string;
  uom: string;
  unitPriceMinor: number | null;
  totalMinor: number | null;
  children: CustomerPOLeaf[] | null;
}

export type CustomerPORow = CustomerPOLeaf | CustomerPOAggregate;

export interface CustomerPOHeader {
  poNumber: string;
  customerName: string;
  poDate: string | null;
  receivedDate: string;
  requestedDeliveryDate: string | null;
  quoteNumber: string;
  sourceRevision: number;
  paymentTerms: string;
  incoterms: string;
}

export interface CustomerPOHeaderSource {
  PONumber: string;
  CustomerName: string;
  QuoteNumber: string;
  SourceRevision: number;
  PODate?: string | null;
  ReceivedDate: string;
  RequestedDeliveryDate?: string | null;
  PaymentTerms: string;
  Incoterms: string;
}

function orNull(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function customerPOHeaderOf(
  source: CustomerPOHeaderSource
): CustomerPOHeader {
  return {
    poNumber: orNull(source.PONumber) ?? "No PO number",
    customerName: source.CustomerName,
    poDate: orNull(source.PODate),
    receivedDate: source.ReceivedDate,
    requestedDeliveryDate: orNull(source.RequestedDeliveryDate),
    quoteNumber: source.QuoteNumber,
    sourceRevision: source.SourceRevision,
    paymentTerms: source.PaymentTerms.trim(),
    incoterms: source.Incoterms.trim(),
  };
}

function leafOf(
  line: PurchaseOrderLine,
  depth: 0 | 1,
  amountMinor: number | null,
  currency: CurrencyInfo
): CustomerPOLeaf {
  return {
    kind: "line",
    depth,
    description: line.description,
    descriptionLines: [],
    quantity: line.quantity,
    uom: line.uom,
    unitPriceMinor: parseUnitPriceMinor(currency, line.unitPrice),
    amountMinor,
  };
}

function bulletOf(text: string): CustomerPOLeaf {
  return {
    kind: "line",
    depth: 2,
    description: text,
    descriptionLines: [],
    quantity: "",
    uom: "",
    unitPriceMinor: null,
    amountMinor: 0,
  };
}

function childRowsOfGroup(
  group: PurchaseOrderLineGroup,
  currency: CurrencyInfo
): CustomerPOLeaf[] {
  if (group.groupKey === "") {
    const line = group.lines[0];
    if (line === undefined) return [];
    const row = leafOf(line, 0, lineNetMinor(line, currency), currency);
    return [{ ...row, descriptionLines: [...line.descriptionLines] }];
  }
  const nets = group.lines.map((line) => lineNetMinor(line, currency));
  const groupNet = nets.every((net) => net !== null)
    ? nets.reduce<number>((sum, net) => sum + (net ?? 0), 0)
    : null;
  const rows: CustomerPOLeaf[] = [
    {
      kind: "line",
      depth: 0,
      description: effectiveParentDescription(group),
      descriptionLines: [],
      quantity: "",
      uom: "",
      unitPriceMinor: null,
      amountMinor: groupNet,
    },
  ];
  for (const line of group.lines) {
    rows.push(leafOf(line, 1, lineNetMinor(line, currency), currency));
    for (const bullet of line.descriptionLines) rows.push(bulletOf(bullet));
  }
  return rows;
}

function aggregateRow(
  header: PurchaseOrderAggregateGroupState,
  members: PurchaseOrderLine[],
  currency: CurrencyInfo
): CustomerPOAggregate {
  const totalMinor = aggregateTotalMinor(members, header.key, currency);
  const quantityScaled = parseQuantityScaled(header.orderedQuantity);
  return {
    kind: "aggregate",
    title: header.title,
    quantity: header.orderedQuantity.trim(),
    uom: header.orderedUoM,
    unitPriceMinor:
      totalMinor === null || quantityScaled === null
        ? null
        : aggregateDisplayUnitPriceMinor(totalMinor, quantityScaled),
    totalMinor,
    children: header.showChildrenToCustomer
      ? groupPurchaseOrderLines(members).flatMap((group) =>
          childRowsOfGroup(group, currency)
        )
      : null,
  };
}

export function projectCustomerRows(
  lines: PurchaseOrderLine[],
  groups: PurchaseOrderAggregateGroupState[],
  currency: CurrencyInfo
): CustomerPORow[] {
  const headerByKey = new Map<number, PurchaseOrderAggregateGroupState>();
  for (const header of groups) {
    if (!headerByKey.has(header.key)) headerByKey.set(header.key, header);
  }
  const displayGroups = groupPurchaseOrderLines(lines);
  const membersByKey = new Map<number, PurchaseOrderLine[]>();
  for (const group of displayGroups) {
    const key = aggregateKeyOf(group.lines[0]);
    if (key === null) continue;
    const members = membersByKey.get(key);
    if (members === undefined) membersByKey.set(key, [...group.lines]);
    else members.push(...group.lines);
  }
  const rows: CustomerPORow[] = [];
  const emitted = new Set<number>();
  for (const group of displayGroups) {
    const key = aggregateKeyOf(group.lines[0]);
    const header = key === null ? undefined : headerByKey.get(key);
    if (key === null || header === undefined) {
      rows.push(...childRowsOfGroup(group, currency));
      continue;
    }
    if (emitted.has(key)) continue;
    emitted.add(key);
    rows.push(aggregateRow(header, membersByKey.get(key) ?? group.lines, currency));
  }
  return rows;
}
