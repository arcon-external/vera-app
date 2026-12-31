import { MAX_DISCOUNT_PERCENT, tryParseMoneyInput, type CurrencyInfo } from "./format";
import type {
  PurchaseOrderAggregateGroupInput,
  PurchaseOrderAggregateGroupState,
  PurchaseOrderEditorState,
  PurchaseOrderLine,
} from "./purchaseOrder";

export { MAX_DISCOUNT_PERCENT };

export const QUANTITY_SCALE = 10000;

export const MAX_EXACT_MINOR = Number.MAX_SAFE_INTEGER;

const MAX_EXACT_MINOR_BIGINT = BigInt(MAX_EXACT_MINOR);

export function sanitizeQuantityInput(raw: string): string {
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(/,/g, ".");
  const dot = cleaned.indexOf(".");
  if (dot === -1) return cleaned;
  return `${cleaned.slice(0, dot)}.${cleaned
    .slice(dot + 1)
    .replace(/\./g, "")
    .slice(0, 4)}`;
}

export function parseQuantityScaled(raw: string): number | null {  const text = raw.trim();
  if (text === "") return null;
  const match = /^(\d+)(?:([.,])(\d{0,4}))?$/.exec(text);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[3] ?? "").padEnd(4, "0"));
  if (!Number.isSafeInteger(whole) || whole > MAX_EXACT_MINOR / QUANTITY_SCALE) {
    return null;
  }
  const scaled = whole * QUANTITY_SCALE + fraction;
  if (!Number.isSafeInteger(scaled) || scaled <= 0 || scaled > MAX_EXACT_MINOR) {
    return null;
  }
  return scaled;
}

export function parseUnitPriceMinor(
  currency: CurrencyInfo,
  raw: string
): number | null {
  const parsed = tryParseMoneyInput(currency, raw);
  if (
    parsed === null ||
    parsed < 0 ||
    !Number.isSafeInteger(parsed) ||
    parsed > MAX_EXACT_MINOR
  ) {
    return null;
  }
  return parsed;
}

export function parseDiscountPercent(raw: string): number | null {
  const text = raw.trim();
  if (text === "") return 0;
  if (!/^\d+$/.test(text)) return null;
  const percent = Number(text);
  if (!Number.isSafeInteger(percent)) return null;
  if (percent < 0 || percent > MAX_DISCOUNT_PERCENT) return null;
  return percent;
}

export function toMoneyMinor(value: bigint): number | null {
  if (value < 0n || value > MAX_EXACT_MINOR_BIGINT) return null;
  return Number(value);
}

export function lineGrossMinor(
  quantityScaled: number,
  unitPriceMinor: number
): number | null {
  const product = BigInt(quantityScaled) * BigInt(unitPriceMinor);
  const divisor = BigInt(QUANTITY_SCALE);
  const quotient = product / divisor;
  const remainder = product % divisor;
  const rounded = remainder * 2n >= divisor ? quotient + 1n : quotient;
  return toMoneyMinor(rounded);
}

export function rowDiscountMinor(
  amountMinor: number,
  percent: number
): number | null {
  return toMoneyMinor((BigInt(amountMinor) * BigInt(percent)) / 100n);
}

export function lineNetMinor(
  line: PurchaseOrderLine,
  currency: CurrencyInfo
): number | null {
  const quantity = parseQuantityScaled(line.quantity);
  if (quantity === null) return null;
  const price = parseUnitPriceMinor(currency, line.unitPrice);
  if (price === null) return null;
  const percent = parseDiscountPercent(line.discountPercent);
  if (percent === null) return null;
  const gross = lineGrossMinor(quantity, price);
  if (gross === null) return null;
  const discount = line.discountEnabled ? rowDiscountMinor(gross, percent) : 0;
  if (discount === null) return null;
  return gross - discount;
}

export function aggregateKeyOf(line: PurchaseOrderLine): number | null {
  const key = line.aggregateKey;
  return typeof key === "number" && Number.isSafeInteger(key) ? key : null;
}

export function aggregateTotalMinor(
  lines: PurchaseOrderLine[],
  aggregateKey: number,
  currency: CurrencyInfo
): number | null {
  let total = 0n;
  for (const line of lines) {
    if (aggregateKeyOf(line) !== aggregateKey) continue;
    const net = lineNetMinor(line, currency);
    if (net === null) return null;
    total += BigInt(net);
  }
  return toMoneyMinor(total);
}

export function aggregateDisplayUnitPriceMinor(
  totalMinor: number,
  quantityScaled: number
): number | null {
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) return null;
  if (
    !Number.isSafeInteger(quantityScaled) ||
    quantityScaled <= 0
  ) {
    return null;
  }
  const product = BigInt(totalMinor) * BigInt(QUANTITY_SCALE);
  const divisor = BigInt(quantityScaled);
  const quotient = product / divisor;
  const remainder = product % divisor;
  const rounded = remainder * 2n >= divisor ? quotient + 1n : quotient;
  return toMoneyMinor(rounded);
}

export function displayGroupKeyOf(line: PurchaseOrderLine): string {
  if (line.groupKey !== "") return line.groupKey;
  if (line.quotationItemNo !== null && line.quotationSubNo !== null) {
    return `q:${line.quotationItemNo}`;
  }
  return "";
}

interface DisplayGroup {
  key: string;
  lines: PurchaseOrderLine[];
}

function displayGroupsOf(lines: PurchaseOrderLine[]): DisplayGroup[] {
  const groups: DisplayGroup[] = [];
  const byKey = new Map<string, DisplayGroup>();
  for (const line of lines) {
    const key = displayGroupKeyOf(line);
    if (key === "") {
      groups.push({ key: "", lines: [line] });
      continue;
    }
    const existing = byKey.get(key);
    if (existing !== undefined) {
      existing.lines.push(line);
      continue;
    }
    const group: DisplayGroup = { key, lines: [line] };
    byKey.set(key, group);
    groups.push(group);
  }
  return groups;
}

export function groupIntoAggregate(
  lines: PurchaseOrderLine[],
  selectedKeys: number[],
  freshLines: PurchaseOrderLine[],
  aggregateKey: number
): PurchaseOrderLine[] {
  const selected = new Set(selectedKeys);
  const chosen: PurchaseOrderLine[][] = [];
  let earliestPosition = -1;
  for (const group of displayGroupsOf(lines)) {
    if (!group.lines.some((line) => selected.has(line.key))) continue;
    chosen.push(group.lines);
    for (const line of group.lines) {
      const position = lines.indexOf(line);
      if (position !== -1 && (earliestPosition === -1 || position < earliestPosition)) {
        earliestPosition = position;
      }
    }
  }
  if (chosen.length === 0 && freshLines.length === 0) return lines;

  const chosenKeys = new Set(chosen.flatMap((group) => group.map((line) => line.key)));
  const retained = lines.filter((line) => !chosenKeys.has(line.key));
  const movedRows = [
    ...freshLines.map((line) => ({ ...line, aggregateKey })),
    ...chosen.flatMap((group) => group.map((line) => ({ ...line, aggregateKey }))),
  ];

  let insertAt: number;
  if (retained.some((line) => aggregateKeyOf(line) === aggregateKey)) {
    let lastTarget = -1;
    retained.forEach((line, index) => {
      if (aggregateKeyOf(line) === aggregateKey) lastTarget = index;
    });
    insertAt = lastTarget + 1;
  } else if (earliestPosition >= 0) {
    insertAt = lines
      .slice(0, earliestPosition)
      .filter((line) => !chosenKeys.has(line.key)).length;
  } else {
    insertAt = retained.length;
  }

  const out = [...retained];
  out.splice(insertAt, 0, ...movedRows);
  return out;
}

export function ungroupAggregate(
  lines: PurchaseOrderLine[],
  aggregateKey: number
): PurchaseOrderLine[] {
  return lines.map((line) =>
    aggregateKeyOf(line) === aggregateKey ? { ...line, aggregateKey: null } : line
  );
}

export function pruneEmptyAggregates(
  state: PurchaseOrderEditorState
): PurchaseOrderEditorState {
  const used = new Set<number>();
  for (const line of state.lines) {
    const key = aggregateKeyOf(line);
    if (key !== null) used.add(key);
  }
  const kept = state.aggregateGroups.filter((group) => used.has(group.key));
  const keptKeys = new Set(kept.map((group) => group.key));
  const linesChanged = state.lines.some((line) => {
    const key = aggregateKeyOf(line);
    return key !== null && !keptKeys.has(key);
  });
  if (kept.length === state.aggregateGroups.length && !linesChanged) return state;
  return {
    ...state,
    aggregateGroups: kept,
    lines: linesChanged
      ? state.lines.map((line) => {
          const key = aggregateKeyOf(line);
          return key !== null && !keptKeys.has(key) ? { ...line, aggregateKey: null } : line;
        })
      : state.lines,
  };
}

export const MAX_AGGREGATE_TITLE_LENGTH = 500;
export const MAX_AGGREGATE_UOM_LENGTH = 80;

function codePointCount(value: string): number {
  return Array.from(value).length;
}

export interface AggregatePayload {
  groups: PurchaseOrderAggregateGroupInput[];
  indexByGroupKey: Map<number, number>;
  error: string | null;
}

export function buildAggregatePayload(
  groups: PurchaseOrderAggregateGroupState[],
  lines: PurchaseOrderLine[]
): AggregatePayload {
  const inputs: PurchaseOrderAggregateGroupInput[] = [];
  const indexByGroupKey = new Map<number, number>();

  for (let index = 0; index < groups.length; index++) {
    const position = index + 1;
    const group = groups[index];
    if (indexByGroupKey.has(group.key)) {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Aggregate ${position}: its editor key is duplicated.`,
      };
    }
    indexByGroupKey.set(group.key, position);
    const title = group.title.trim();
    if (title === "") {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Aggregate ${position}: title is required.`,
      };
    }
    if (codePointCount(title) > MAX_AGGREGATE_TITLE_LENGTH) {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Aggregate ${position}: the title must be ${MAX_AGGREGATE_TITLE_LENGTH} characters or fewer.`,
      };
    }
    const quantity = parseQuantityScaled(group.orderedQuantity);
    if (quantity === null) {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Aggregate ${position}: display quantity must be positive with up to 4 decimal places and within the supported range.`,
      };
    }
    const uom = group.orderedUoM.trim();
    if (uom === "") {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Aggregate ${position}: unit label is required.`,
      };
    }
    if (codePointCount(uom) > MAX_AGGREGATE_UOM_LENGTH) {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Aggregate ${position}: the unit label must be ${MAX_AGGREGATE_UOM_LENGTH} characters or fewer.`,
      };
    }
    inputs.push({
      Title: title,
      OrderedQuantityScaled: quantity,
      OrderedUoM: uom,
      ShowChildrenToCustomer: group.showChildrenToCustomer,
    });
  }

  const firstLineOf = new Map<number, number>();
  const lastLineOf = new Map<number, number>();
  const displayGroupOwner = new Map<string, number | null>();
  const displayGroupFirstLine = new Map<string, number>();
  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    const line = lines[index];
    const key = aggregateKeyOf(line);
    const displayKey = displayGroupKeyOf(line);
    if (displayKey !== "") {
      if (displayGroupOwner.has(displayKey)) {
        const owner = displayGroupOwner.get(displayKey) ?? null;
        if (owner !== key) {
          return {
            groups: [],
            indexByGroupKey: new Map(),
            error: `Lines ${displayGroupFirstLine.get(displayKey)} and ${lineNumber}: split line "${displayKey}" must stay in one aggregate.`,
          };
        }
      } else {
        displayGroupOwner.set(displayKey, key);
        displayGroupFirstLine.set(displayKey, lineNumber);
      }
    }
    if (key === null) continue;
    const position = indexByGroupKey.get(key);
    if (position === undefined) {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Line ${lineNumber}: belongs to an aggregate that no longer exists.`,
      };
    }
    const first = firstLineOf.get(key);
    if (first === undefined) {
      firstLineOf.set(key, lineNumber);
      lastLineOf.set(key, lineNumber);
      continue;
    }
    const last = lastLineOf.get(key) as number;
    if (lineNumber !== last + 1) {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Aggregate ${position}: its lines must stay together; line ${lineNumber} does not follow line ${last}.`,
      };
    }
    lastLineOf.set(key, lineNumber);
  }
  for (let index = 0; index < groups.length; index++) {
    if (!firstLineOf.has(groups[index].key)) {
      return {
        groups: [],
        indexByGroupKey: new Map(),
        error: `Aggregate ${index + 1}: add at least one line to the aggregate.`,
      };
    }
  }
  return { groups: inputs, indexByGroupKey, error: null };
}

export function validateAggregateLayout(
  state: PurchaseOrderEditorState,
  currency: CurrencyInfo
): string | null {
  const built = buildAggregatePayload(state.aggregateGroups, state.lines);
  if (built.error !== null) return built.error;
  for (let index = 0; index < state.aggregateGroups.length; index++) {
    const key = state.aggregateGroups[index].key;
    for (let lineIndex = 0; lineIndex < state.lines.length; lineIndex++) {
      const line = state.lines[lineIndex];
      if (aggregateKeyOf(line) !== key) continue;
      if (lineNetMinor(line, currency) === null) {
        return `Aggregate ${index + 1}: line ${lineIndex + 1} cannot be totalled; check its quantity and price.`;
      }
    }
  }
  return null;
}
