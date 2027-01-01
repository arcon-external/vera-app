import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { formatMoney, type CurrencyInfo } from "../format";

export type LineDetailTone = "unitCost" | "discount" | "sellsFor";

export type LineDetailPillTone = "surplus" | "loss" | "neutral";

export interface DetailRow {
  label: string;
  value: string;
  emphasis?: "normal" | "strong" | "muted";
  dividerBefore?: boolean;
}

export interface DetailFooterPill {
  label: string;
  value: string;
  tone: LineDetailPillTone;
}

export interface LineDetailCardData {
  rows: DetailRow[];
  footerPill?: DetailFooterPill;
}

const DOT_TONE_CLASS: Record<LineDetailTone, string> = {
  unitCost: "bg-accent-600/80",
  discount: "bg-ink-400/80",
  sellsFor: "bg-ink-400/70",
};

const DOT_FILL: Record<LineDetailTone, string> = {
  unitCost: "#2e6866",
  discount: "#767469",
  sellsFor: "#767469",
};

const PILL_TONE_CLASS: Record<LineDetailPillTone, string> = {
  surplus: "bg-success-50 text-success-700 border border-success-200/70",
  loss: "bg-danger-50 text-danger-700 border border-danger-200/70",
  neutral: "bg-paper-subtle/70 text-ink-600 border border-rule/60",
};

const HOVER_OPEN_DELAY_MS = 55;
const HOVER_CLOSE_DELAY_MS = 65;
const DOT_OPEN_MS = 42;
const OPEN_DURATION_MS = 325;
const BLOOM_DURATION_MS = OPEN_DURATION_MS - DOT_OPEN_MS;
const CLOSE_CONTRACT_MS = 118;
const CLOSE_DOT_START_MS = 106;
const CLOSE_DURATION_MS = 165;
const CLOSE_DOT_SPAN_MS = CLOSE_DURATION_MS - CLOSE_DOT_START_MS;
const CLOSE_DISSOLVE_MS = 40;
const REOPEN_EASE_K = 5.5;
const REDUCED_DURATION_MS = 70;
const FLIP_THRESHOLD_PX = 180;
const PAD_CLEAR_PX = 8;
const SETTLE_START_U = 0.46;
const SETTLE_DECAY = 3.4;
const SETTLE_PEAK_B = Math.atan(Math.PI / SETTLE_DECAY) / Math.PI;
const SETTLE_PEAK =
  Math.sin(Math.PI * SETTLE_PEAK_B) * Math.exp(-SETTLE_DECAY * SETTLE_PEAK_B);

function profitPill(currency: CurrencyInfo, profit: number): DetailFooterPill {
  if (profit > 0) {
    return {
      label: "Profit",
      value: `+${formatMoney(currency, profit)}`,
      tone: "surplus",
    };
  }
  if (profit < 0) {
    return {
      label: "Profit",
      value: `−${formatMoney(currency, Math.abs(profit))}`,
      tone: "loss",
    };
  }
  return {
    label: "Profit",
    value: `${formatMoney(currency, 0)} · Break-even`,
    tone: "neutral",
  };
}

export function buildUnitCostDetail(
  currency: CurrencyInfo,
  unitCost: number,
  marginPercent: number,
  listUnit: number
): LineDetailCardData {
  const marginAmount = listUnit - unitCost;
  return {
    rows: [
      {
        label: "Unit cost",
        value: formatMoney(currency, unitCost),
      },
      {
        label: `Margin (+${marginPercent}%)`,
        value: `+${formatMoney(currency, marginAmount)}`,
      },
      {
        label: "After margin",
        value: formatMoney(currency, listUnit),
        emphasis: "strong",
        dividerBefore: true,
      },
    ],
  };
}

export function buildDiscountDetail(
  currency: CurrencyInfo,
  qty: string,
  uomLabel: string,
  listTotal: number,
  discountPercent: number,
  sellTotal: number,
  sellUnit: number
): LineDetailCardData {
  const trimmedUom = uomLabel.trim();
  const qtyText = qty.trim() === "" ? "0" : qty.trim();
  const qtyLabel = trimmedUom === "" ? qtyText : `${qtyText} ${trimmedUom}`;
  const qtyNumber = Number(qtyText.replace(",", "."));
  const rows: DetailRow[] = [
    {
      label: `List total (${qtyLabel})`,
      value: formatMoney(currency, listTotal),
    },
    {
      label: `Discount (−${discountPercent}%)`,
      value: `−${formatMoney(currency, listTotal - sellTotal)}`,
    },
    {
      label: "After discount",
      value: formatMoney(currency, sellTotal),
      emphasis: "strong",
      dividerBefore: true,
    },
  ];
  if (Number.isFinite(qtyNumber) && qtyNumber > 1) {
    rows.push({
      label: "Per unit",
      value:
        trimmedUom === ""
          ? formatMoney(currency, sellUnit)
          : `${formatMoney(currency, sellUnit)} / ${trimmedUom}`,
      emphasis: "muted",
    });
  }
  return { rows };
}

export function buildLineSellsForDetail(
  currency: CurrencyInfo,
  sellUnit: number,
  totalCost: number,
  sellTotal: number,
  profit: number
): LineDetailCardData {
  return {
    rows: [
      {
        label: "Sell unit",
        value: formatMoney(currency, sellUnit),
      },
      {
        label: "Total cost",
        value: formatMoney(currency, totalCost),
      },
      {
        label: "Line total",
        value: formatMoney(currency, sellTotal),
        emphasis: "strong",
      },
    ],
    footerPill: profitPill(currency, profit),
  };
}

export function buildPackageSellsForDetail(
  currency: CurrencyInfo,
  totalCost: number,
  margin: { percent: number; approx: boolean },
  sellTotal: number,
  profit: number
): LineDetailCardData {
  return {
    rows: [
      {
        label: "Total cost",
        value: formatMoney(currency, totalCost),
      },
      {
        label: "Blended margin",
        value:
          totalCost > 0
            ? `${margin.approx ? "≈" : ""}${margin.percent}%`
            : "–",
      },
      {
        label: "Line total",
        value: formatMoney(currency, sellTotal),
        emphasis: "strong",
      },
    ],
    footerPill: profitPill(currency, profit),
  };
}

type PopoverPhase = "closed" | "opening" | "open" | "closing";
export type Placement = "down" | "up";

export interface PillBloomItem {
  idx: number;
  top: number;
  bottom: number;
}

export interface PillBloomMetrics {
  cardWidth: number;
  cardHeight: number;
  anchorWidth: number;
  anchorHeight: number;
  placement: Placement;
  items: PillBloomItem[];
}

export interface PillBloomDotFrame {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  scale: number;
  opacity: number;
}

export interface PillBloomItemFrame {
  idx: number;
  opacity: number;
  shift: number;
}

export interface PillBloomFrame {
  elapsedMs: number;
  wrapOpacity: number;
  yShift: number;
  scale: number;
  tintOpacity: number;
  contentOpacity: number;
  curTop: number;
  curRight: number;
  curBottom: number;
  curLeft: number;
  curRadius: number;
  clipPath: string;
  shadow: string;
  originX: number;
  originY: number;
  bloomY: number;
  dot: PillBloomDotFrame;
  items: PillBloomItemFrame[];
}

interface NormalizedSeed {
  cardWidth: number;
  cardHeight: number;
  anchorWidth: number;
  anchorHeight: number;
  placement: Placement;
  items: PillBloomItem[];
  pillW: number;
  seedLeft: number;
  seedRight: number;
  seedVertical: number;
  originX: number;
  originY: number;
  dotTargetDx: number;
  dotTargetDy: number;
  dir: number;
}

function sanitizePositive(
  value: number | undefined,
  fallback: number
): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function sanitizeNonNegative(
  value: number | undefined,
  fallback: number
): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function clampElapsed(elapsedMs: number, duration: number): number {
  if (!Number.isFinite(elapsedMs)) return elapsedMs > 0 ? duration : 0;
  if (elapsedMs <= 0) return 0;
  if (elapsedMs >= duration) return duration;
  return elapsedMs;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInQuad(u: number): number {
  const c = clamp01(u);
  return c * c;
}

function easeOutQuad(u: number): number {
  const c = clamp01(u);
  const inv = 1 - c;
  return 1 - inv * inv;
}

function easeInCubic(u: number): number {
  const c = clamp01(u);
  return c * c * c;
}

function easeOutQuart(u: number): number {
  const c = clamp01(u);
  const inv = 1 - c;
  return 1 - inv * inv * inv * inv;
}

function easeOutExpoK(k: number, u: number): number {
  const c = clamp01(u);
  if (c <= 0) return 0;
  if (c >= 1) return 1;
  return (1 - Math.pow(2, -k * c)) / (1 - Math.pow(2, -k));
}

function settleBounce(u: number): number {
  if (!(u > SETTLE_START_U && u < 1)) return 0;
  const b = (u - SETTLE_START_U) / (1 - SETTLE_START_U);
  return (Math.sin(Math.PI * b) * Math.exp(-SETTLE_DECAY * b)) / SETTLE_PEAK;
}

const MAX_DIMENSION_PX = 100000;

function normalizeSeed(metrics: PillBloomMetrics): NormalizedSeed {
  const source = metrics as Partial<PillBloomMetrics> | undefined;
  const cardWidth = Math.max(
    24,
    Math.min(MAX_DIMENSION_PX, sanitizePositive(source?.cardWidth, 240))
  );
  const cardHeight = Math.min(
    MAX_DIMENSION_PX,
    sanitizePositive(source?.cardHeight, 112)
  );
  const anchorWidth = Math.min(
    MAX_DIMENSION_PX,
    sanitizePositive(source?.anchorWidth, 124)
  );
  const anchorHeight = Math.min(
    MAX_DIMENSION_PX,
    sanitizePositive(source?.anchorHeight, 36)
  );
  const placement: Placement = source?.placement === "up" ? "up" : "down";
  const rawItems = Array.isArray(source?.items) ? source.items : [];
  const items = rawItems.map((entry, index) => {
    const raw = entry as Partial<PillBloomItem> | undefined;
    const rawIdx = raw?.idx;
    const idx =
      typeof rawIdx === "number" && Number.isFinite(rawIdx) ? rawIdx : index;
    const top = sanitizeNonNegative(raw?.top, 0);
    const bottom = Math.max(top, sanitizeNonNegative(raw?.bottom, top));
    return { idx, top, bottom };
  });
  const pillW = Math.max(0, Math.min(60, cardWidth - 24));
  const symInset = Math.round((cardWidth - pillW) / 2);
  const seedRight = Math.min(
    symInset,
    Math.max(12, Math.round(anchorWidth / 2 - pillW / 2))
  );
  const seedLeft = Math.max(12, cardWidth - pillW - seedRight);
  const seedVertical = Math.round(cardHeight * 0.86);
  const seedCenterFromRight = seedRight + pillW / 2;
  const originX = cardWidth - seedCenterFromRight;
  const originY = placement === "up" ? cardHeight : 0;
  const dotTargetDx = -(seedCenterFromRight - 7.5);
  const seedCenterInset = 0.5 * (cardHeight - seedVertical);
  const dotTargetDy =
    placement === "up"
      ? -(7.5 + 10 + seedCenterInset)
      : anchorHeight - 7.5 + 10 + seedCenterInset;
  const dir = placement === "up" ? -1 : 1;
  return {
    cardWidth,
    cardHeight,
    anchorWidth,
    anchorHeight,
    placement,
    items,
    pillW,
    seedLeft,
    seedRight,
    seedVertical,
    originX,
    originY,
    dotTargetDx,
    dotTargetDy,
    dir,
  };
}

function bloomShadow(liftE: number): string {
  const y = lerp(4, 12, liftE);
  const blur = lerp(10, 32, liftE);
  const alphaA = lerp(0.05, 0.12, liftE);
  const alphaB = lerp(0.03, 0.06, liftE);
  return `0 ${y.toFixed(2)}px ${blur.toFixed(2)}px rgba(50,44,30,${alphaA.toFixed(3)}), 0 2px 8px rgba(50,44,30,${alphaB.toFixed(3)})`;
}

function insetClipPath(
  curTop: number,
  curRight: number,
  curBottom: number,
  curLeft: number,
  curRadius: number
): string {
  return `inset(${curTop.toFixed(2)}px ${curRight.toFixed(2)}px ${curBottom.toFixed(2)}px ${curLeft.toFixed(2)}px round ${curRadius.toFixed(2)}px)`;
}

function clampPhaseElapsed(phase: PopoverPhase, elapsedMs: number): number {
  if (phase === "opening") return clampElapsed(elapsedMs, OPEN_DURATION_MS);
  if (phase === "closing") return clampElapsed(elapsedMs, CLOSE_DURATION_MS);
  return elapsedMs;
}

function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
}

function finalizeFrame(frame: PillBloomFrame): PillBloomFrame {
  return {
    elapsedMs: cleanZero(frame.elapsedMs),
    wrapOpacity: cleanZero(frame.wrapOpacity),
    yShift: cleanZero(frame.yShift),
    scale: cleanZero(frame.scale),
    tintOpacity: cleanZero(frame.tintOpacity),
    contentOpacity: cleanZero(frame.contentOpacity),
    curTop: cleanZero(frame.curTop),
    curRight: cleanZero(frame.curRight),
    curBottom: cleanZero(frame.curBottom),
    curLeft: cleanZero(frame.curLeft),
    curRadius: cleanZero(frame.curRadius),
    clipPath: frame.clipPath,
    shadow: frame.shadow,
    originX: cleanZero(frame.originX),
    originY: cleanZero(frame.originY),
    bloomY: cleanZero(frame.bloomY),
    dot: {
      dx: cleanZero(frame.dot.dx),
      dy: cleanZero(frame.dot.dy),
      scaleX: cleanZero(frame.dot.scaleX),
      scaleY: cleanZero(frame.dot.scaleY),
      scale: cleanZero(frame.dot.scale),
      opacity: cleanZero(frame.dot.opacity),
    },
    items: frame.items.map((item) => ({
      idx: cleanZero(item.idx),
      opacity: cleanZero(item.opacity),
      shift: cleanZero(item.shift),
    })),
  };
}

export function pillBloomFrame(
  phase: "opening" | "closing",
  elapsedMs: number,
  metrics: PillBloomMetrics
): PillBloomFrame {
  const seed = normalizeSeed(metrics);
  const {
    cardWidth,
    cardHeight,
    placement,
    items: seedItems,
    seedLeft,
    seedRight,
    seedVertical,
    originX,
    originY,
    dotTargetDx,
    dotTargetDy,
    dir,
  } = seed;

  if (phase === "closing") {
    const t = clampElapsed(elapsedMs, CLOSE_DURATION_MS);
    const u = clamp01(t / CLOSE_CONTRACT_MS);
    const shrink = easeInCubic(u);
    const curLeft = seedLeft * shrink;
    const curRight = seedRight * shrink;
    const curTop = placement === "up" ? seedVertical * shrink : 0;
    const curBottom = placement === "down" ? seedVertical * shrink : 0;
    const curRadius = lerp(8, 22, shrink);
    const yShift = -dir * lerp(0, 4.5, shrink);
    const scale = lerp(1, 0.975, shrink);
    const wrapOpacity = t < 98 ? 1 : clamp01(1 - (t - 98) / 26);
    const tintOpacity = shrink * 0.2 * wrapOpacity;
    const contentOpacity = 1 - easeOutQuad(clamp01(t / CLOSE_DISSOLVE_MS));
    const shadow = bloomShadow(1 - shrink);
    let dot: PillBloomDotFrame;
    if (t < CLOSE_DOT_START_MS) {
      dot = {
        dx: dotTargetDx,
        dy: dotTargetDy,
        scaleX: 0.75,
        scaleY: 0.75,
        scale: 0.75,
        opacity: 0,
      };
    } else {
      const bt = clamp01((t - CLOSE_DOT_START_MS) / CLOSE_DOT_SPAN_MS);
      const be = easeOutQuad(bt);
      const dx = dotTargetDx * (1 - be);
      const dy = dotTargetDy * (1 - be);
      const dotScale = lerp(0.75, 1, be);
      dot = {
        dx,
        dy,
        scaleX: dotScale,
        scaleY: dotScale,
        scale: dotScale,
        opacity: clamp01(bt * 2.4),
      };
    }
    const items: PillBloomItemFrame[] = seedItems.map((item) => ({
      idx: item.idx,
      opacity: 1,
      shift: 0,
    }));
    return finalizeFrame({
      elapsedMs: t,
      wrapOpacity,
      yShift,
      scale,
      tintOpacity,
      contentOpacity,
      curTop,
      curRight,
      curBottom,
      curLeft,
      curRadius,
      clipPath: insetClipPath(curTop, curRight, curBottom, curLeft, curRadius),
      shadow,
      originX,
      originY,
      bloomY: 1 - shrink,
      dot,
      items,
    });
  }

  const t = clampElapsed(elapsedMs, OPEN_DURATION_MS);
  const dT = clamp01(t / DOT_OPEN_MS);
  const dq = easeInQuad(dT);
  const stretch = Math.sin(Math.PI * dT);
  const dotOpacity =
    t > 44
      ? 0
      : dT < 0.74
        ? 1
        : clamp01(1 - (dT - 0.74) / 0.26);
  const dot: PillBloomDotFrame = {
    dx: dotTargetDx * dq,
    dy: dotTargetDy * dq,
    scaleX: 1 - 0.16 * stretch,
    scaleY: 1 + 0.58 * stretch,
    scale: 1,
    opacity: dotOpacity,
  };

  const u = clamp01((t - DOT_OPEN_MS) / BLOOM_DURATION_MS);
  const expandX = easeOutExpoK(12.5, u);
  const expandY = easeOutExpoK(5.5, u);
  const liftE = easeOutExpoK(5.0, u);
  const bounce = settleBounce(u);
  const curLeft = seedLeft * (1 - expandX);
  const curRight = seedRight * (1 - expandX);
  const curTop = placement === "up" ? seedVertical * (1 - expandY) : 0;
  const curBottom = placement === "down" ? seedVertical * (1 - expandY) : 0;
  const curRadius = lerp(22, 8, Math.pow(expandY, 1.3));
  const yShift =
    -dir * lerp(4.5, 0, liftE) + dir * 1.8 * bounce;
  const scale = lerp(0.982, 1, liftE) + 0.012 * bounce;
  const wrapOpacity = clamp01((t - 34) / 16);
  const tintOpacity = Math.max(0, 1 - expandX / 0.85) * 0.16;
  const shadow = bloomShadow(liftE);

  const seedSpan = Math.max(seedLeft, seedRight);
  const reqExX = seedSpan > 0 ? clamp01(1 - PAD_CLEAR_PX / seedSpan) : 0;
  const remX = 1 - reqExX * (1 - Math.pow(2, -12.5));
  const invX = remX > 0 ? clamp01(-Math.log2(remX) / 12.5) : 1;
  const tHorizClear = DOT_OPEN_MS + invX * BLOOM_DURATION_MS;
  const verticalSeed = Math.max(1, seedVertical);
  const itemCount = seedItems.length;
  const horizClear = curLeft <= PAD_CLEAR_PX && curRight <= PAD_CLEAR_PX;
  const items: PillBloomItemFrame[] = seedItems.map((item) => {
    let reqFinal: number;
    if (placement === "down") {
      reqFinal =
        (item.bottom + 2 - (cardHeight - seedVertical)) / verticalSeed;
    } else {
      reqFinal = 1 - (item.top - 2) / verticalSeed;
    }
    const reqExY = clamp01(reqFinal);
    let invY = 0;
    if (reqExY > 0) {
      const remY = 1 - reqExY * (1 - Math.pow(2, -5.5));
      invY = remY > 0 ? clamp01(-Math.log2(remY) / 5.5) : 1;
    }
    const tVertClear = DOT_OPEN_MS + invY * BLOOM_DURATION_MS;
    const staggerIdx =
      placement === "up"
        ? Math.max(0, itemCount - 1 - item.idx)
        : Math.max(0, item.idx);
    const startT = Math.max(tHorizClear + staggerIdx * 18, tVertClear);
    const vertClear =
      placement === "down"
        ? cardHeight - curBottom >= item.bottom + 2
        : curTop <= item.top - 2;
    const cleared = horizClear && vertClear;
    const opacity = cleared
      ? easeOutQuart(clamp01((t - startT) / 55))
      : 0;
    const glideSpan = Math.max(90, OPEN_DURATION_MS - startT);
    const glideE = easeOutQuart(clamp01((t - startT) / glideSpan));
    return {
      idx: item.idx,
      opacity,
      shift: dir * 4 * (1 - glideE),
    };
  });

  return finalizeFrame({
    elapsedMs: t,
    wrapOpacity,
    yShift,
    scale,
    tintOpacity,
    contentOpacity: 1,
    curTop,
    curRight,
    curBottom,
    curLeft,
    curRadius,
    clipPath: insetClipPath(curTop, curRight, curBottom, curLeft, curRadius),
    shadow,
    originX,
    originY,
    bloomY: expandY,
    dot,
    items,
  });
}

export interface ReversalOrigin {
  curLeft: number;
  curRight: number;
  curTop: number;
  curBottom: number;
  curRadius: number;
  yShift: number;
  scale: number;
  wrapOpacity: number;
  tintOpacity: number;
  contentOpacity: number;
  bloomY: number;
  lift: number;
  originX: number;
  originY: number;
  dot: PillBloomDotFrame;
  items: PillBloomItemFrame[];
}

function frameLiftForPhase(
  phase: "opening" | "closing",
  elapsedMs: number
): number {
  if (phase === "closing") {
    const t = clampElapsed(elapsedMs, CLOSE_DURATION_MS);
    return 1 - easeInCubic(clamp01(t / CLOSE_CONTRACT_MS));
  }
  const t = clampElapsed(elapsedMs, OPEN_DURATION_MS);
  const u = clamp01((t - DOT_OPEN_MS) / BLOOM_DURATION_MS);
  return easeOutExpoK(5.0, u);
}

export function captureReversalOrigin(
  frame: PillBloomFrame,
  lift: number = frame.bloomY
): ReversalOrigin {
  return {
    curLeft: frame.curLeft,
    curRight: frame.curRight,
    curTop: frame.curTop,
    curBottom: frame.curBottom,
    curRadius: frame.curRadius,
    yShift: frame.yShift,
    scale: frame.scale,
    wrapOpacity: frame.wrapOpacity,
    tintOpacity: frame.tintOpacity,
    contentOpacity: frame.contentOpacity,
    bloomY: frame.bloomY,
    lift,
    originX: frame.originX,
    originY: frame.originY,
    dot: { ...frame.dot },
    items: frame.items.map((item) => ({ ...item })),
  };
}

export function reversalEasedProgress(
  direction: "opening" | "closing",
  elapsedMs: number,
  durationMs: number
): number {
  const duration =
    Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 1;
  const t = clampElapsed(elapsedMs, duration);
  const u = clamp01(t / duration);
  return direction === "closing"
    ? easeInCubic(u)
    : easeOutExpoK(REOPEN_EASE_K, u);
}

function smoothstep01(u: number): number {
  const c = clamp01(u);
  return c * c * (3 - 2 * c);
}

function openEquivalentElapsedMs(bloomY: number): number {
  const y = clamp01(bloomY);
  if (y <= 0) return DOT_OPEN_MS;
  if (y >= 1) return OPEN_DURATION_MS;
  const denom = 1 - Math.pow(2, -5.5);
  const remaining = 1 - y * denom;
  if (remaining <= 0) return OPEN_DURATION_MS;
  if (remaining >= 1) return DOT_OPEN_MS;
  const u = clamp01(-Math.log2(remaining) / 5.5);
  return Math.min(OPEN_DURATION_MS, DOT_OPEN_MS + u * BLOOM_DURATION_MS);
}

function reversalDurationMs(
  direction: "opening" | "closing",
  elapsedMs: number,
  origin: ReversalOrigin
): number {
  if (direction === "closing") {
    if (origin.wrapOpacity <= 0) {
      return Math.max(1, clampElapsed(elapsedMs, DOT_OPEN_MS));
    }
    const openness = smoothstep01(origin.bloomY);
    return Math.max(CLOSE_DISSOLVE_MS, CLOSE_DURATION_MS * openness);
  }
  return Math.max(
    1,
    OPEN_DURATION_MS - openEquivalentElapsedMs(origin.bloomY)
  );
}

export function pillBloomReversalFrame(
  direction: "opening" | "closing",
  elapsedMs: number,
  durationMs: number,
  origin: ReversalOrigin,
  metrics: PillBloomMetrics
): PillBloomFrame {
  const duration =
    Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 1;
  const t = clampElapsed(elapsedMs, duration);
  const e = reversalEasedProgress(direction, t, duration);
  const earlyDotReverse =
    direction === "closing" && origin.wrapOpacity <= 0;
  const dotE = earlyDotReverse ? easeOutQuad(clamp01(t / duration)) : e;
  const target = pillBloomFrame(
    direction === "closing" ? "closing" : "opening",
    direction === "closing" ? CLOSE_DURATION_MS : OPEN_DURATION_MS,
    metrics
  );
  const targetLift = direction === "closing" ? 0 : 1;
  const lift = lerp(origin.lift, targetLift, e);
  const curLeft = lerp(origin.curLeft, target.curLeft, e);
  const curRight = lerp(origin.curRight, target.curRight, e);
  const curTop = lerp(origin.curTop, target.curTop, e);
  const curBottom = lerp(origin.curBottom, target.curBottom, e);
  const curRadius = lerp(origin.curRadius, target.curRadius, e);
  const wrapOpacity = lerp(origin.wrapOpacity, target.wrapOpacity, e);
  const contentOpacity = lerp(
    origin.contentOpacity,
    target.contentOpacity,
    e
  );
  const seed = normalizeSeed(metrics);
  const hideItems = direction === "closing" && origin.wrapOpacity <= 0;
  const horizGate = clamp01((10 - Math.max(curLeft, curRight)) / 2);
  const dot: PillBloomDotFrame = {
    dx: lerp(origin.dot.dx, target.dot.dx, dotE),
    dy: lerp(origin.dot.dy, target.dot.dy, dotE),
    scaleX: lerp(origin.dot.scaleX, target.dot.scaleX, dotE),
    scaleY: lerp(origin.dot.scaleY, target.dot.scaleY, dotE),
    scale: lerp(origin.dot.scale, target.dot.scale, dotE),
    opacity: lerp(origin.dot.opacity, target.dot.opacity, dotE),
  };
  const items: PillBloomItemFrame[] = target.items.map((targetItem, index) => {
    const originItem =
      origin.items.find((entry) => entry.idx === targetItem.idx) ??
      origin.items[index];
    if (originItem === undefined) {
      return { ...targetItem };
    }
    const seedItem = seed.items[index];
    let vertGate = 1;
    if (seedItem !== undefined) {
      const margin =
        seed.placement === "down"
          ? seed.cardHeight - curBottom - (seedItem.bottom + 2)
          : seedItem.top - 2 - curTop;
      vertGate = clamp01((margin + 2) / 2);
    }
    const baseOpacity = lerp(
      originItem.opacity,
      hideItems ? 0 : targetItem.opacity,
      e
    );
    const opacity =
      !hideItems && wrapOpacity > 0 && contentOpacity > 0
        ? baseOpacity * horizGate * vertGate
        : baseOpacity;
    return {
      idx: targetItem.idx,
      opacity,
      shift: lerp(originItem.shift, targetItem.shift, e),
    };
  });
  return finalizeFrame({
    elapsedMs: t,
    wrapOpacity,
    yShift: lerp(origin.yShift, target.yShift, e),
    scale: lerp(origin.scale, target.scale, e),
    tintOpacity: lerp(origin.tintOpacity, target.tintOpacity, e),
    contentOpacity,
    curTop,
    curRight,
    curBottom,
    curLeft,
    curRadius,
    clipPath: insetClipPath(curTop, curRight, curBottom, curLeft, curRadius),
    shadow: bloomShadow(lift),
    originX: lerp(origin.originX, target.originX, e),
    originY: lerp(origin.originY, target.originY, e),
    bloomY: lerp(origin.bloomY, target.bloomY, e),
    dot,
    items,
  });
}

function prefersReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function computePlacement(el: HTMLElement | null): Placement {
  if (el === null || typeof window === "undefined") return "down";
  const rect = el.getBoundingClientRect();
  if (
    window.innerHeight - rect.bottom < FLIP_THRESHOLD_PX &&
    rect.top > FLIP_THRESHOLD_PX
  ) {
    return "up";
  }
  return "down";
}

interface MetricsCache {
  card: LineDetailCardData;
  placement: Placement;
  contentEl: HTMLDivElement | null;
  live: boolean;
  metrics: PillBloomMetrics;
  nodes: HTMLElement[];
}

export interface LineDetailAnchorProps {
  tone: LineDetailTone;
  enabled: boolean;
  card: LineDetailCardData;
  className?: string;
  touchToggle?: boolean;
  onOpenChange?: (open: boolean) => void;
  children:
    | React.ReactNode
    | ((state: {
        cardId: string | undefined;
        isOpen: boolean;
      }) => React.ReactNode);
}

export function LineDetailAnchor({
  tone,
  enabled,
  card,
  className,
  touchToggle = false,
  onOpenChange,
  children,
}: LineDetailAnchorProps) {
  const generatedId = useId();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<PopoverPhase>("closed");
  const [placement, setPlacement] = useState<Placement>("down");
  const [reduced, setReduced] = useState(false);

  const phaseRef = useRef<PopoverPhase>("closed");
  const elapsedRef = useRef(0);
  const placementRef = useRef<Placement>("down");
  const reducedRef = useRef(false);
  const hoveredRef = useRef(false);
  const suppressFocusOpenRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const reducedTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const cardDataRef = useRef(card);
  cardDataRef.current = card;

  const dotRef = useRef<HTMLSpanElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const tintRef = useRef<HTMLSpanElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const metricsRef = useRef<MetricsCache | null>(null);
  const lastFrameRef = useRef<ReversalOrigin | null>(null);
  const reversalRef = useRef<{
    direction: "opening" | "closing";
    origin: ReversalOrigin;
    durationMs: number;
  } | null>(null);
  const applyFrameRef = useRef<() => void>(() => undefined);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (reducedTimerRef.current !== null) {
      window.clearTimeout(reducedTimerRef.current);
      reducedTimerRef.current = null;
    }
  }, []);

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const ensureMetrics = useCallback((): MetricsCache => {
    const contentEl = contentRef.current;
    const cardEl = cardRef.current;
    const wrapperEl = wrapperRef.current;
    const currentCard = cardDataRef.current;
    const cached = metricsRef.current;
    if (
      cached !== null &&
      cached.card === currentCard &&
      cached.placement === placementRef.current &&
      cached.contentEl === contentEl
    ) {
      return cached;
    }
    const liveHeight = contentEl !== null ? contentEl.offsetHeight : 0;
    const live = liveHeight > 0;
    const cardWidth =
      cardEl !== null &&
      Number.isFinite(cardEl.offsetWidth) &&
      cardEl.offsetWidth > 0
        ? cardEl.offsetWidth
        : 240;
    const cardHeight = live ? liveHeight : 112;
    let anchorWidth = 124;
    let anchorHeight = 36;
    if (wrapperEl !== null) {
      const rect = wrapperEl.getBoundingClientRect();
      if (Number.isFinite(rect.width) && rect.width > 0) {
        anchorWidth = rect.width;
      }
      if (Number.isFinite(rect.height) && rect.height > 0) {
        anchorHeight = rect.height;
      }
    }
    const nodeList =
      contentEl !== null
        ? Array.from(
            contentEl.querySelectorAll<HTMLElement>("[data-cascade-item]")
          )
        : [];
    nodeList.sort((a, b) => {
      const rawA = Number(a.getAttribute("data-cascade-item") ?? "0");
      const rawB = Number(b.getAttribute("data-cascade-item") ?? "0");
      const safeA = Number.isFinite(rawA) ? rawA : 0;
      const safeB = Number.isFinite(rawB) ? rawB : 0;
      return safeA - safeB;
    });
    const items: PillBloomItem[] = nodeList.map((el, order) => {
      const parsed = Number(el.getAttribute("data-cascade-item") ?? String(order));
      const idx = Number.isFinite(parsed) ? parsed : order;
      if (live) {
        const measuredTop = el.offsetTop;
        const top = Number.isFinite(measuredTop) ? measuredTop : 10 + order * 20;
        const measuredHeight = el.offsetHeight;
        const height =
          Number.isFinite(measuredHeight) && measuredHeight > 0
            ? measuredHeight
            : 20;
        return { idx, top, bottom: top + height };
      }
      const top = 10 + order * 20;
      return { idx, top, bottom: top + 20 };
    });
    const cache: MetricsCache = {
      card: currentCard,
      placement: placementRef.current,
      contentEl,
      live,
      metrics: {
        cardWidth,
        cardHeight,
        anchorWidth,
        anchorHeight,
        placement: placementRef.current,
        items,
      },
      nodes: nodeList,
    };
    metricsRef.current = cache;
    return cache;
  }, []);

  const applyCurrentFrame = useCallback(() => {
    const currentPhase = phaseRef.current;
    const dotEl = dotRef.current;
    const popoverEl = popoverRef.current;
    const cardEl = cardRef.current;
    const shellEl = shellRef.current;
    const tintEl = tintRef.current;
    const contentEl = contentRef.current;

    if (currentPhase === "closed") {
      if (dotEl !== null) {
        if (dotEl.style.transform !== "") dotEl.style.transform = "";
        if (dotEl.style.opacity !== "") dotEl.style.opacity = "";
        if (dotEl.style.willChange !== "") dotEl.style.willChange = "";
      }
      if (popoverEl !== null && popoverEl.style.pointerEvents !== "") {
        popoverEl.style.pointerEvents = "";
      }
      return;
    }

    if (reducedRef.current) {
      if (popoverEl !== null) {
        popoverEl.style.pointerEvents =
          currentPhase === "open" ? "" : "none";
      }
      if (dotEl !== null) {
        if (dotEl.style.transform !== "") dotEl.style.transform = "";
        if (dotEl.style.opacity !== "") dotEl.style.opacity = "";
        if (dotEl.style.willChange !== "") dotEl.style.willChange = "";
      }
      if (cardEl !== null) {
        if (cardEl.style.willChange !== "") cardEl.style.willChange = "";
        if (cardEl.style.transform !== "") cardEl.style.transform = "";
        if (cardEl.style.borderRadius !== "") cardEl.style.borderRadius = "";
        if (cardEl.style.transformOrigin !== "") {
          cardEl.style.transformOrigin = "";
        }
      }
      if (shellEl !== null) {
        if (shellEl.style.top !== "") shellEl.style.top = "";
        if (shellEl.style.right !== "") shellEl.style.right = "";
        if (shellEl.style.bottom !== "") shellEl.style.bottom = "";
        if (shellEl.style.left !== "") shellEl.style.left = "";
        if (shellEl.style.borderRadius !== "") shellEl.style.borderRadius = "";
        if (shellEl.style.boxShadow !== "") shellEl.style.boxShadow = "";
      }
      if (tintEl !== null && tintEl.style.opacity !== "0") {
        tintEl.style.opacity = "0";
      }
      if (contentEl !== null) {
        if (contentEl.style.clipPath !== "") contentEl.style.clipPath = "";
        if (contentEl.style.opacity !== "") contentEl.style.opacity = "";
        if (contentEl.style.transform !== "") contentEl.style.transform = "";
        if (contentEl.style.willChange !== "") contentEl.style.willChange = "";
        const itemEls = contentEl.querySelectorAll<HTMLElement>(
          "[data-cascade-item]"
        );
        itemEls.forEach((el) => {
          if (el.style.opacity !== "") el.style.opacity = "";
          if (el.style.transform !== "") el.style.transform = "";
        });
      }
      return;
    }

    const active = currentPhase === "opening" || currentPhase === "closing";
    const willChange = active ? "transform, opacity" : "";
    if (cardEl !== null && cardEl.style.willChange !== willChange) {
      cardEl.style.willChange = willChange;
    }
    if (dotEl !== null && dotEl.style.willChange !== willChange) {
      dotEl.style.willChange = willChange;
    }

    const cache = ensureMetrics();
    if (currentPhase === "open") {
      const restFrame = pillBloomFrame(
        "opening",
        OPEN_DURATION_MS,
        cache.metrics
      );
      if (popoverEl !== null) popoverEl.style.pointerEvents = "";
      if (cardEl !== null) {
        cardEl.style.opacity = "1";
        cardEl.style.transformOrigin = `${restFrame.originX.toFixed(1)}px ${restFrame.originY.toFixed(1)}px`;
        cardEl.style.transform = "translate3d(0, 0, 0) scale(1)";
      }
      if (shellEl !== null) {
        shellEl.style.top = "0px";
        shellEl.style.right = "0px";
        shellEl.style.bottom = "0px";
        shellEl.style.left = "0px";
        shellEl.style.borderRadius = "8px";
        shellEl.style.boxShadow = "";
      }
      if (tintEl !== null) {
        tintEl.style.background = DOT_FILL[tone];
        tintEl.style.opacity = "0";
      }
      if (contentEl !== null) {
        contentEl.style.clipPath = "inset(0px 0px 0px 0px round 8px)";
        contentEl.style.opacity = "1";
      }
      cache.nodes.forEach((el) => {
        el.style.opacity = "1";
        el.style.transform = "";
      });
      if (dotEl !== null) {
        dotEl.style.opacity = "0";
        dotEl.style.transform = `translate3d(${restFrame.dot.dx.toFixed(2)}px, ${restFrame.dot.dy.toFixed(2)}px, 0) scale(0.6)`;
      }
      reversalRef.current = null;
      lastFrameRef.current = captureReversalOrigin(restFrame, 1);
      return;
    }

    const elapsed = clampPhaseElapsed(currentPhase, elapsedRef.current);
    const reversal = reversalRef.current;
    const activeReversal =
      reversal !== null && reversal.direction === currentPhase ? reversal : null;
    const reversalElapsed =
      activeReversal !== null
        ? clampElapsed(elapsedRef.current, activeReversal.durationMs)
        : elapsed;
    const frame =
      activeReversal !== null
        ? pillBloomReversalFrame(
            currentPhase,
            reversalElapsed,
            activeReversal.durationMs,
            activeReversal.origin,
            cache.metrics
          )
        : pillBloomFrame(currentPhase, elapsed, cache.metrics);
    const frameLift =
      activeReversal !== null
        ? lerp(
            activeReversal.origin.lift,
            currentPhase === "closing" ? 0 : 1,
            reversalEasedProgress(
              currentPhase,
              reversalElapsed,
              activeReversal.durationMs
            )
          )
        : frameLiftForPhase(currentPhase, elapsed);
    if (popoverEl !== null) {
      const interactive = currentPhase === "opening" && reversalElapsed >= 95;
      popoverEl.style.pointerEvents = interactive ? "" : "none";
    }
    if (cardEl !== null) {
      cardEl.style.opacity = frame.wrapOpacity.toFixed(4);
      cardEl.style.transformOrigin = `${frame.originX.toFixed(1)}px ${frame.originY.toFixed(1)}px`;
      cardEl.style.transform = `translate3d(0, ${frame.yShift.toFixed(2)}px, 0) scale(${frame.scale.toFixed(4)})`;
    }
    if (shellEl !== null) {
      shellEl.style.top = `${frame.curTop.toFixed(2)}px`;
      shellEl.style.right = `${frame.curRight.toFixed(2)}px`;
      shellEl.style.bottom = `${frame.curBottom.toFixed(2)}px`;
      shellEl.style.left = `${frame.curLeft.toFixed(2)}px`;
      shellEl.style.borderRadius = `${frame.curRadius.toFixed(2)}px`;
      shellEl.style.boxShadow = frame.shadow;
    }
    if (tintEl !== null) {
      tintEl.style.background = DOT_FILL[tone];
      tintEl.style.opacity = frame.tintOpacity.toFixed(4);
    }
    if (contentEl !== null) {
      contentEl.style.clipPath = frame.clipPath;
      contentEl.style.opacity = frame.contentOpacity.toFixed(4);
    }
    if (currentPhase === "opening" || activeReversal !== null) {
      frame.items.forEach((itemFrame, index) => {
        const el = cache.nodes[index];
        if (el === undefined) return;
        el.style.opacity = itemFrame.opacity.toFixed(4);
        el.style.transform = `translate3d(0, ${itemFrame.shift.toFixed(2)}px, 0)`;
      });
    } else {
      cache.nodes.forEach((el) => {
        el.style.opacity = "1";
        el.style.transform = "";
      });
    }
    if (dotEl !== null) {
      dotEl.style.opacity = frame.dot.opacity.toFixed(4);
      dotEl.style.transform = `translate3d(${frame.dot.dx.toFixed(2)}px, ${frame.dot.dy.toFixed(2)}px, 0) scale(${frame.dot.scaleX.toFixed(4)}, ${frame.dot.scaleY.toFixed(4)})`;
    }
    lastFrameRef.current = captureReversalOrigin(frame, frameLift);
  }, [ensureMetrics, tone]);

  applyFrameRef.current = applyCurrentFrame;

  useLayoutEffect(() => {
    applyFrameRef.current();
  }, [phase, placement, reduced, tone, card]);

  const closeImmediate = useCallback(() => {
    clearTimers();
    stopAnimation();
    const wasMounted = phaseRef.current !== "closed";
    phaseRef.current = "closed";
    elapsedRef.current = 0;
    metricsRef.current = null;
    reversalRef.current = null;
    lastFrameRef.current = null;
    applyFrameRef.current();
    setPhase("closed");
    if (wasMounted) onOpenChangeRef.current?.(false);
  }, [clearTimers, stopAnimation]);

  const startOpen = useCallback(() => {
    if (!enabled || !enabledRef.current) return;
    clearTimers();
    const currentPhase = phaseRef.current;
    if (currentPhase === "open" || currentPhase === "opening") return;
    const wasClosed = currentPhase === "closed";
    const nextPlacement = computePlacement(wrapperRef.current);
    const isReduced = prefersReducedMotion();
    let reversal: {
      direction: "opening";
      origin: ReversalOrigin;
      durationMs: number;
    } | null = null;
    if (currentPhase === "closing" && !isReduced) {
      let origin = lastFrameRef.current;
      if (origin === null) {
        const cache = ensureMetrics();
        const closingFrame = pillBloomFrame(
          "closing",
          clampPhaseElapsed("closing", elapsedRef.current),
          cache.metrics
        );
        origin = captureReversalOrigin(
          closingFrame,
          frameLiftForPhase("closing", elapsedRef.current)
        );
      }
      reversal = {
        direction: "opening",
        origin,
        durationMs: reversalDurationMs("opening", elapsedRef.current, origin),
      };
    }
    reducedRef.current = isReduced;
    placementRef.current = nextPlacement;
    metricsRef.current = null;
    setPlacement(nextPlacement);
    setReduced(isReduced);
    if (wasClosed) onOpenChangeRef.current?.(true);

    if (isReduced) {
      stopAnimation();
      reversalRef.current = null;
      phaseRef.current = "opening";
      elapsedRef.current = 0;
      setPhase("opening");
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (phaseRef.current !== "opening") return;
        phaseRef.current = "open";
        elapsedRef.current = 0;
        setPhase("open");
      });
      return;
    }

    stopAnimation();
    reversalRef.current = reversal;
    phaseRef.current = "opening";
    elapsedRef.current = 0;
    setPhase("opening");
    const duration = reversal !== null ? reversal.durationMs : OPEN_DURATION_MS;
    let startTime: number | null = null;
    const step = (now: number) => {
      if (phaseRef.current !== "opening") return;
      if (startTime === null) startTime = now - 16;
      const elapsed = Math.max(0, now - startTime);
      elapsedRef.current = elapsed;
      if (elapsed >= duration) {
        rafRef.current = null;
        reversalRef.current = null;
        phaseRef.current = "open";
        elapsedRef.current = OPEN_DURATION_MS;
        applyFrameRef.current();
        setPhase("open");
        return;
      }
      applyFrameRef.current();
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [clearTimers, enabled, ensureMetrics, stopAnimation]);

  const startClose = useCallback(() => {
    clearTimers();
    const currentPhase = phaseRef.current;
    if (currentPhase === "closed" || currentPhase === "closing") return;
    if (reducedRef.current) {
      stopAnimation();
      phaseRef.current = "closing";
      elapsedRef.current = 0;
      setPhase("closing");
      reducedTimerRef.current = window.setTimeout(() => {
        reducedTimerRef.current = null;
        closeImmediate();
      }, REDUCED_DURATION_MS);
      return;
    }
    stopAnimation();
    let reversal: {
      direction: "closing";
      origin: ReversalOrigin;
      durationMs: number;
    } | null = null;
    if (currentPhase === "opening") {
      if (elapsedRef.current <= 0) {
        closeImmediate();
        return;
      }
      let origin = lastFrameRef.current;
      if (origin === null) {
        const cache = ensureMetrics();
        const openingFrame = pillBloomFrame(
          "opening",
          clampPhaseElapsed("opening", elapsedRef.current),
          cache.metrics
        );
        origin = captureReversalOrigin(
          openingFrame,
          frameLiftForPhase("opening", elapsedRef.current)
        );
      }
      reversal = {
        direction: "closing",
        origin,
        durationMs: reversalDurationMs("closing", elapsedRef.current, origin),
      };
    }
    reversalRef.current = reversal;
    phaseRef.current = "closing";
    elapsedRef.current = 0;
    setPhase("closing");
    const duration = reversal !== null ? reversal.durationMs : CLOSE_DURATION_MS;
    let startTime: number | null = null;
    const step = (now: number) => {
      if (phaseRef.current !== "closing") return;
      if (startTime === null) startTime = now - 16;
      const elapsed = Math.max(0, now - startTime);
      elapsedRef.current = elapsed;
      if (elapsed >= duration) {
        rafRef.current = null;
        if (reversal !== null) {
          elapsedRef.current = duration;
          applyFrameRef.current();
          rafRef.current = window.requestAnimationFrame(() => {
            rafRef.current = null;
            if (phaseRef.current !== "closing") return;
            closeImmediate();
          });
          return;
        }
        closeImmediate();
        return;
      }
      applyFrameRef.current();
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [clearTimers, closeImmediate, ensureMetrics, stopAnimation]);

  useEffect(() => {
    if (!enabled) {
      hoveredRef.current = false;
      suppressFocusOpenRef.current = false;
      closeImmediate();
    }
  }, [closeImmediate, enabled]);

  useEffect(() => {
    return () => {
      clearTimers();
      stopAnimation();
      if (phaseRef.current !== "closed") {
        phaseRef.current = "closed";
        onOpenChangeRef.current?.(false);
      }
    };
  }, [clearTimers, stopAnimation]);

  useEffect(() => {
    if (phase === "closed") return;
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeImmediate();
      }
    };
    const handleOutside = (event: Event) => {
      const target = event.target as Node | null;
      if (target !== null && wrapperRef.current?.contains(target)) return;
      hoveredRef.current = false;
      startClose();
    };
    document.addEventListener("keydown", handleDocumentKeyDown);
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("mousedown", handleOutside);
    return () => {
      document.removeEventListener("keydown", handleDocumentKeyDown);
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("mousedown", handleOutside);
    };
  }, [closeImmediate, phase, startClose]);

  const handleMouseEnter = () => {
    if (!enabledRef.current) return;
    hoveredRef.current = true;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (phaseRef.current === "open" || phaseRef.current === "opening") return;
    if (phaseRef.current === "closing") {
      startOpen();
      return;
    }
    if (openTimerRef.current !== null) return;
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      if (hoveredRef.current && enabledRef.current) startOpen();
    }, HOVER_OPEN_DELAY_MS);
  };

  const handleMouseLeave = () => {
    hoveredRef.current = false;
    suppressFocusOpenRef.current = false;
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (!enabledRef.current) {
      closeImmediate();
      return;
    }
    if (
      typeof document !== "undefined" &&
      document.activeElement !== null &&
      wrapperRef.current?.contains(document.activeElement)
    ) {
      return;
    }
    if (phaseRef.current === "closed" || phaseRef.current === "closing") return;
    if (closeTimerRef.current !== null) return;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (!hoveredRef.current) startClose();
    }, HOVER_CLOSE_DELAY_MS);
  };

  const handleFocus = () => {
    if (!enabledRef.current) return;
    if (suppressFocusOpenRef.current) {
      suppressFocusOpenRef.current = false;
      return;
    }
    startOpen();
  };

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    suppressFocusOpenRef.current = false;
    if (!enabledRef.current) {
      hoveredRef.current = false;
      closeImmediate();
      return;
    }
    const next = event.relatedTarget as Node | null;
    if (next !== null && wrapperRef.current?.contains(next)) return;
    if (hoveredRef.current) return;
    startClose();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && phaseRef.current !== "closed") {
      closeImmediate();
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!enabledRef.current || !touchToggle) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("[data-line-detail-card]")) return;
    suppressFocusOpenRef.current = true;
  };

  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!enabledRef.current || !touchToggle) return;
    suppressFocusOpenRef.current = false;
    const target = event.target as HTMLElement | null;
    if (target?.closest("[data-line-detail-card]")) return;
    const highlighted =
      typeof window !== "undefined" &&
      typeof window.getSelection === "function"
        ? window.getSelection()?.toString() ?? ""
        : "";
    if (highlighted !== "") return;
    if (phaseRef.current === "open" || phaseRef.current === "opening") {
      startClose();
    } else {
      startOpen();
    }
  };

  const mounted = phase !== "closed";
  const isOpen = phase === "open" || phase === "opening";
  const cardId = mounted ? `line-detail-${generatedId}` : undefined;
  const reducedCardStyle: React.CSSProperties | undefined =
    mounted && reduced
      ? {
          opacity: phase === "open" ? 1 : 0,
          transition: `opacity ${REDUCED_DURATION_MS}ms ease-out`,
        }
      : undefined;

  return (
    <div
      ref={wrapperRef}
      data-line-detail-anchor={tone}
      className={className ? `relative ${className}` : "relative"}
      onMouseEnter={enabled ? handleMouseEnter : undefined}
      onMouseLeave={enabled ? handleMouseLeave : undefined}
      onFocus={enabled ? handleFocus : undefined}
      onBlur={enabled ? handleBlur : undefined}
      onKeyDown={enabled ? handleKeyDown : undefined}
      onPointerDown={enabled && touchToggle ? handlePointerDown : undefined}
      onClick={enabled && touchToggle ? handleClick : undefined}
    >
      {typeof children === "function"
        ? children({ cardId, isOpen })
        : children}
      {enabled ? (
        <span
          ref={dotRef}
          aria-hidden="true"
          data-line-detail-dot={tone}
          className={`pointer-events-none absolute top-[5px] right-[5px] h-[5px] w-[5px] rounded-full ${DOT_TONE_CLASS[tone]}`}
        />
      ) : null}
      {mounted ? (
        <div
          ref={popoverRef}
          data-line-detail-popover={tone}
          data-placement={placement}
          className={`absolute right-0 z-30 before:absolute before:inset-x-0 before:h-2.5 ${
            placement === "up"
              ? "bottom-full mb-2.5 before:-bottom-2.5"
              : "top-full mt-2.5 before:-top-2.5"
          }`}
        >
          <div
            ref={cardRef}
            id={cardId}
            role="tooltip"
            data-line-detail-card={tone}
            data-placement={placement}
            style={reducedCardStyle}
            className="relative w-60"
          >
            <div
              ref={shellRef}
              data-line-detail-shell={tone}
              className="pointer-events-none absolute inset-0 rounded-lg border border-rule bg-white shadow-pop overflow-hidden"
            >
              <span
                ref={tintRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ opacity: 0 }}
              />
            </div>
            <div ref={contentRef} className="relative p-2.5">
              <dl className="space-y-1">
                {card.rows.map((row, idx) => (
                  <div
                    key={row.label}
                    data-cascade-item={idx}
                    className={
                      row.dividerBefore
                        ? "mt-1.5 flex items-baseline justify-between gap-3 border-t border-rule pt-1.5"
                        : "flex items-baseline justify-between gap-3"
                    }
                  >
                    <dt
                      className={
                        row.emphasis === "strong"
                          ? "text-caption font-medium text-ink-800"
                          : "text-caption text-ink-500"
                      }
                    >
                      {row.label}
                    </dt>
                    <dd
                      className={`tnum whitespace-nowrap text-right ${
                        row.emphasis === "strong"
                          ? "text-small font-semibold text-ink-900"
                          : row.emphasis === "muted"
                            ? "text-caption text-ink-500"
                            : "text-caption text-ink-800"
                      }`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
              {card.footerPill !== undefined ? (
                <div
                  data-cascade-item={card.rows.length}
                  className="mt-2 border-t border-rule pt-2"
                >
                  <div
                    data-profit-pill={card.footerPill.tone}
                    className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 text-caption font-medium ${PILL_TONE_CLASS[card.footerPill.tone]}`}
                  >
                    <span>{card.footerPill.label}</span>
                    <span className="tnum whitespace-nowrap font-semibold">
                      {card.footerPill.value}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
