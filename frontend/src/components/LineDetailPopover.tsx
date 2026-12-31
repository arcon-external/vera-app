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

const DOT_OPACITY: Record<LineDetailTone, number> = {
  unitCost: 0.8,
  discount: 0.8,
  sellsFor: 0.7,
};

const PILL_TONE_CLASS: Record<LineDetailPillTone, string> = {
  surplus: "bg-success-50 text-success-700 border border-success-200/70",
  loss: "bg-danger-50 text-danger-700 border border-danger-200/70",
  neutral: "bg-paper-subtle/70 text-ink-600 border border-rule/60",
};

const HOVER_OPEN_DELAY_MS = 55;
const HOVER_CLOSE_DELAY_MS = 65;
const OPEN_DURATION_MS = 260;
const CLOSE_DURATION_MS = 175;
const REDUCED_DURATION_MS = 70;
const FLIP_THRESHOLD_PX = 180;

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

const SPRING_DAMPING = 0.7876;
const SPRING_FREQUENCY = 12;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function easeInQuad(t: number): number {
  const c = clamp01(t);
  return c * c;
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function dampedSpring(t: number): number {
  const clamped = clamp01(t);
  if (clamped >= 1) return 1;
  const omegaD = SPRING_FREQUENCY * Math.sqrt(1 - SPRING_DAMPING * SPRING_DAMPING);
  const decay = Math.exp(-SPRING_DAMPING * SPRING_FREQUENCY * clamped);
  const phase =
    (SPRING_DAMPING * SPRING_FREQUENCY) / omegaD;
  return (
    1 -
    decay *
      (Math.cos(omegaD * clamped) + phase * Math.sin(omegaD * clamped))
  );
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

export interface DropletDot {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
}

export interface DropletRing {
  width: number;
  opacity: number;
}

export interface DropletBridge {
  mode: "dome" | "neck" | "snap";
  spanY: number;
  baseHalfW: number;
  waistHalfW: number;
  lipHalfW: number;
  recoil: number;
  tensionOpacity: number;
  opacity: number;
}

export interface DropletCard {
  opacity: number;
  scaleX: number;
  scaleY: number;
  radius: number;
  shift: number;
}

export interface DropletContent {
  opacity: number;
  shift: number;
}

export interface DropletFrame {
  dot: DropletDot | null;
  ring: DropletRing | null;
  bridge: DropletBridge | null;
  card: DropletCard;
  content: DropletContent;
  contentOpacity: number;
  contentShift: number;
}

export const BRIDGE_HEIGHT_PX = 16;
const EDGE_STROKE = "#d7d5cc";
const CARD_GAP_PX = 10;
const FILL_OVERLAP_PX = 1;

function bridgeWidthFor(anchorWidth: number): number {
  const measured = anchorWidth > 0 ? anchorWidth : 60;
  if (measured < 44) return measured;
  return Math.max(44, Math.min(measured, 72));
}

export function dropletFrame(progress: number, width: number): DropletFrame {
  const p = clamp01(progress);
  const effectiveWidth = width > 0 ? width : 60;

  let dot: DropletDot | null = null;
  if (p > 0) {
    const dartT = clamp01(p / 0.22);
    const travel = easeInQuad(dartT);
    const stretch = Math.sin(Math.PI * dartT);
    const fade = p >= 0.22 ? 1 : clamp01((p - 0.14) / 0.08);
    dot = {
      x: 4.5 * travel,
      y: -4.5 * travel,
      scaleX: 1 + 0.55 * stretch,
      scaleY: 1 - 0.28 * stretch,
      rotation: -45,
      opacity: 1 - fade,
    };
  }

  let ring: DropletRing | null = null;
  if (p > 0.12 && p < 0.44) {
    let strength: number;
    if (p <= 0.24) {
      strength = easeOutCubic((p - 0.12) / 0.12);
    } else if (p < 0.28) {
      strength = 1;
    } else {
      strength = 1 - easeInOutCubic((p - 0.28) / 0.16);
    }
    ring = {
      width: 1 + 1.4 * strength,
      opacity: Math.min(1, strength * 2),
    };
  }

  const cardT = p >= 1 ? 1 : clamp01((p - 0.34) / 0.66);
  const spring = p >= 1 ? 1 : dampedSpring(cardT);
  const cardOpacity = p <= 0.34 ? 0 : p >= 0.48 ? 1 : (p - 0.34) / 0.14;
  const card: DropletCard = {
    opacity: cardOpacity,
    scaleX: p >= 1 ? 1 : 0.9 + 0.1 * spring,
    scaleY: p >= 1 ? 1 : 0.84 + 0.16 * spring,
    radius: p >= 1 ? 8 : 15 - 7 * easeOutCubic(cardT),
    shift: p >= 1 ? 0 : (1 - spring) * 7,
  };

  let bridge: DropletBridge | null = null;
  const cardLipSpan = Math.max(
    0,
    Math.min(BRIDGE_HEIGHT_PX, CARD_GAP_PX - card.shift)
  );
  if (p > 0.24 && p < 0.64) {
    const halfCap = Math.max(
      13,
      Math.min(18, Math.max(effectiveWidth, 44) * 0.25)
    );
    if (p < 0.36) {
      const t = clamp01((p - 0.24) / 0.12);
      const grow = easeInOutCubic(t);
      const baseTarget = Math.max(11 + 0.4, halfCap * 0.8);
      bridge = {
        mode: "dome",
        spanY: cardLipSpan * grow,
        baseHalfW: baseTarget * grow,
        waistHalfW: 11 * grow,
        lipHalfW: 0,
        recoil: 0,
        tensionOpacity: 0.08 + 0.02 * grow,
        opacity: 1,
      };
    } else if (p < 0.56) {
      const t = clamp01((p - 0.36) / 0.2);
      const sprout = easeOutCubic(t);
      const waistHalfW = 11 - 10.2 * easeInOutCubic(t);
      const baseHalfW = Math.max(
        waistHalfW + 0.4,
        halfCap * (0.8 + 0.2 * sprout)
      );
      const lipHalfW = (halfCap - 2) * sprout;
      bridge = {
        mode: "neck",
        spanY: cardLipSpan,
        baseHalfW,
        waistHalfW,
        lipHalfW,
        recoil: 0,
        tensionOpacity: 0.1 + 0.04 * easeInOutCubic(t),
        opacity: 1,
      };
    } else {
      const t = clamp01((p - 0.56) / 0.08);
      const recoil = 1 - t;
      bridge = {
        mode: "snap",
        spanY: CARD_GAP_PX,
        baseHalfW: halfCap,
        waistHalfW: 0.8,
        lipHalfW: Math.max(2, halfCap - 2),
        recoil,
        tensionOpacity: 0.08 + 0.06 * recoil,
        opacity: recoil,
      };
    }
  }

  const contentT = p >= 1 ? 1 : clamp01((p - 0.42) / 0.58);
  const contentSpring = p >= 1 ? 1 : dampedSpring(contentT);
  const contentOpacity =
    p <= 0.42 ? 0 : p >= 0.7 ? 1 : (p - 0.42) / 0.28;
  const content: DropletContent = {
    opacity: contentOpacity,
    shift: p >= 1 ? 0 : (1 - contentSpring) * 3,
  };

  return {
    dot,
    ring,
    bridge,
    card,
    content,
    contentOpacity,
    contentShift: content.shift,
  };
}

function fx(value: number): string {
  return value.toFixed(2);
}

interface MeniscusBox {
  cx: number;
  dir: number;
  anchorY: number;
  lipY: number;
  topY: number;
  bottomY: number;
}

function meniscusBox(
  bridge: DropletBridge,
  width: number,
  placement: Placement
): MeniscusBox {
  const cx = width / 2;
  const dir = placement === "up" ? -1 : 1;
  const anchorY = placement === "up" ? BRIDGE_HEIGHT_PX : 0;
  const lipY = anchorY + dir * bridge.spanY;
  return {
    cx,
    dir,
    anchorY,
    lipY,
    topY: anchorY - dir * FILL_OVERLAP_PX,
    bottomY: lipY + dir * FILL_OVERLAP_PX,
  };
}

interface SideCurves {
  left: string;
  right: string;
}

function domeCurves(
  box: MeniscusBox,
  spanY: number,
  baseHalf: number,
  waistHalf: number
): SideCurves {
  const { cx, dir, anchorY, lipY } = box;
  const yAt = (fraction: number) => anchorY + dir * spanY * fraction;
  const x = (half: number) => fx(cx + half);
  const left = [
    `C ${x(-baseHalf)} ${fx(yAt(0.18))} ${x(-waistHalf)} ${fx(yAt(0.34))} ${x(-waistHalf)} ${fx(yAt(0.5))}`,
    `C ${x(-waistHalf)} ${fx(yAt(0.72))} ${x(-waistHalf * 0.58)} ${fx(lipY)} ${fx(cx)} ${fx(lipY)}`,
  ].join(" ");
  const right = [
    `C ${x(waistHalf * 0.58)} ${fx(lipY)} ${x(waistHalf)} ${fx(yAt(0.72))} ${x(waistHalf)} ${fx(yAt(0.5))}`,
    `C ${x(waistHalf)} ${fx(yAt(0.34))} ${x(baseHalf)} ${fx(yAt(0.18))} ${x(baseHalf)} ${fx(anchorY)}`,
  ].join(" ");
  return { left, right };
}

function neckCurves(
  box: MeniscusBox,
  spanY: number,
  baseHalf: number,
  waistHalf: number,
  lipHalf: number
): SideCurves {
  const { cx, dir, anchorY, lipY } = box;
  const yAt = (fraction: number) => anchorY + dir * spanY * fraction;
  const x = (half: number) => fx(cx + half);
  const left = [
    `C ${x(-waistHalf)} ${fx(yAt(0.22))} ${x(-waistHalf)} ${fx(yAt(0.36))} ${x(-waistHalf)} ${fx(yAt(0.5))}`,
    `C ${x(-waistHalf)} ${fx(yAt(0.64))} ${x(-lipHalf)} ${fx(yAt(0.78))} ${x(-lipHalf)} ${fx(lipY)}`,
  ].join(" ");
  const right = [
    `C ${x(lipHalf)} ${fx(yAt(0.78))} ${x(waistHalf)} ${fx(yAt(0.64))} ${x(waistHalf)} ${fx(yAt(0.5))}`,
    `C ${x(waistHalf)} ${fx(yAt(0.36))} ${x(waistHalf)} ${fx(yAt(0.22))} ${x(baseHalf)} ${fx(anchorY)}`,
  ].join(" ");
  return { left, right };
}

function domeEdgePath(
  bridge: DropletBridge,
  width: number,
  placement: Placement
): string {
  const box = meniscusBox(bridge, width, placement);
  const curves = domeCurves(
    box,
    bridge.spanY,
    bridge.baseHalfW,
    bridge.waistHalfW
  );
  return `M ${fx(box.cx - bridge.baseHalfW)} ${fx(box.anchorY)} ${curves.left} M ${fx(box.cx)} ${fx(box.lipY)} ${curves.right}`;
}

function domeFillPath(
  bridge: DropletBridge,
  width: number,
  placement: Placement,
  inset: number,
  extendTop: boolean
): string {
  const box = meniscusBox(bridge, width, placement);
  const base = Math.max(0, bridge.baseHalfW - inset);
  const waist = Math.max(0, bridge.waistHalfW - inset * 0.45);
  const curves = domeCurves(box, bridge.spanY, base, waist);
  const topY = extendTop ? box.topY : box.anchorY;
  return `M ${fx(box.cx - base)} ${fx(topY)} L ${fx(box.cx - base)} ${fx(box.anchorY)} ${curves.left} ${curves.right} L ${fx(box.cx + base)} ${fx(topY)} Z`;
}

function neckEdgePath(
  bridge: DropletBridge,
  width: number,
  placement: Placement
): string {
  const box = meniscusBox(bridge, width, placement);
  const curves = neckCurves(
    box,
    bridge.spanY,
    bridge.baseHalfW,
    bridge.waistHalfW,
    bridge.lipHalfW
  );
  return `M ${fx(box.cx - bridge.baseHalfW)} ${fx(box.anchorY)} ${curves.left} M ${fx(box.cx + bridge.lipHalfW)} ${fx(box.lipY)} ${curves.right}`;
}

function neckFillPath(
  bridge: DropletBridge,
  width: number,
  placement: Placement,
  inset: number,
  extendTop: boolean,
  extendBottom: boolean
): string {
  const box = meniscusBox(bridge, width, placement);
  const base = Math.max(0, bridge.baseHalfW - inset);
  const waist = Math.max(0, bridge.waistHalfW - inset * 0.4);
  const lip = Math.max(0, bridge.lipHalfW - inset);
  const curves = neckCurves(box, bridge.spanY, base, waist, lip);
  const topY = extendTop ? box.topY : box.anchorY;
  const bottomY = extendBottom ? box.bottomY : box.lipY;
  return `M ${fx(box.cx - base)} ${fx(topY)} L ${fx(box.cx - base)} ${fx(box.anchorY)} ${curves.left} L ${fx(box.cx - lip)} ${fx(bottomY)} L ${fx(box.cx + lip)} ${fx(bottomY)} L ${fx(box.cx + lip)} ${fx(box.lipY)} ${curves.right} L ${fx(box.cx + base)} ${fx(topY)} Z`;
}

interface SnapDimple {
  cx: number;
  edgeY: number;
  dir: number;
  halfW: number;
  height: number;
}

interface SnapDimplePair {
  anchor: SnapDimple;
  card: SnapDimple;
}

function snapDimpleGeometry(
  bridge: DropletBridge,
  width: number,
  placement: Placement
): SnapDimplePair {
  const cx = width / 2;
  const dir = placement === "up" ? -1 : 1;
  const anchorY = placement === "up" ? BRIDGE_HEIGHT_PX : 0;
  const cardLipY = anchorY + dir * CARD_GAP_PX;
  const halfW = bridge.recoil * 2.4;
  const height = bridge.recoil * 1.8;
  return {
    anchor: { cx, edgeY: anchorY, dir, halfW, height },
    card: { cx, edgeY: cardLipY, dir: -dir, halfW, height },
  };
}

function dimplePath(dimple: SnapDimple): string {
  if (dimple.halfW <= 0.02 || dimple.height <= 0.02) return "";
  const tipY = dimple.edgeY + dimple.dir * dimple.height;
  const shoulderY = dimple.edgeY + dimple.dir * dimple.height * 0.55;
  return `M ${fx(dimple.cx - dimple.halfW)} ${fx(dimple.edgeY)} C ${fx(dimple.cx - dimple.halfW)} ${fx(shoulderY)} ${fx(dimple.cx - dimple.halfW * 0.45)} ${fx(tipY)} ${fx(dimple.cx)} ${fx(tipY)} C ${fx(dimple.cx + dimple.halfW * 0.45)} ${fx(tipY)} ${fx(dimple.cx + dimple.halfW)} ${fx(shoulderY)} ${fx(dimple.cx + dimple.halfW)} ${fx(dimple.edgeY)}`;
}

export function dropletMeniscusPath(
  bridge: DropletBridge,
  width: number,
  placement: Placement
): string {
  if (bridge.mode === "snap") {
    const dimples = snapDimpleGeometry(bridge, width, placement);
    return [dimplePath(dimples.anchor), dimplePath(dimples.card)]
      .filter((part) => part !== "")
      .join(" ");
  }
  if (bridge.mode === "dome") return domeEdgePath(bridge, width, placement);
  return neckEdgePath(bridge, width, placement);
}

export function dropletMeniscusFillPath(
  bridge: DropletBridge,
  width: number,
  placement: Placement
): string {
  if (bridge.mode === "snap") return dropletMeniscusPath(bridge, width, placement);
  if (bridge.mode === "dome") {
    return domeFillPath(bridge, width, placement, 0, true);
  }
  return neckFillPath(bridge, width, placement, 0, true, true);
}

export function dropletMeniscusTensionPath(
  bridge: DropletBridge,
  width: number,
  placement: Placement
): string {
  if (bridge.mode === "snap") return "";
  if (bridge.mode === "dome") {
    return domeFillPath(bridge, width, placement, 1.1, false);
  }
  return neckFillPath(bridge, width, placement, 1.1, false, false);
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
  const progressRef = useRef(0);
  const anchorWidthRef = useRef(0);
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

  const dotRef = useRef<HTMLSpanElement | null>(null);
  const ringRef = useRef<HTMLSpanElement | null>(null);
  const bridgeRef = useRef<SVGSVGElement | null>(null);
  const meniscusFillRef = useRef<SVGPathElement | null>(null);
  const meniscusEdgeRef = useRef<SVGPathElement | null>(null);
  const tensionRef = useRef<SVGPathElement | null>(null);
  const topDimpleRef = useRef<SVGPathElement | null>(null);
  const cardDimpleRef = useRef<SVGPathElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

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

  const applyFrame = useCallback(
    (progress: number) => {
      const p = clamp01(progress);
      const currentPhase = phaseRef.current;
      const dotEl = dotRef.current;
      if (currentPhase === "closed") {
        if (dotEl !== null) {
          if (dotEl.style.transform !== "") dotEl.style.transform = "";
          if (dotEl.style.opacity !== "") dotEl.style.opacity = "";
          if (dotEl.style.willChange !== "") dotEl.style.willChange = "";
        }
        return;
      }

      const active = currentPhase === "opening" || currentPhase === "closing";
      const willChange = active ? "transform, opacity" : "";
      const popoverEl = popoverRef.current;
      if (popoverEl !== null) {
        const interactive =
          currentPhase === "open" ||
          (currentPhase === "opening" && p >= 0.52);
        popoverEl.style.pointerEvents = interactive ? "" : "none";
      }
      if (dotEl !== null && dotEl.style.willChange !== willChange) {
        dotEl.style.willChange = willChange;
      }
      const cardEl = cardRef.current;
      if (cardEl !== null && cardEl.style.willChange !== willChange) {
        cardEl.style.willChange = willChange;
      }
      const contentEl = contentRef.current;
      if (contentEl !== null && contentEl.style.willChange !== willChange) {
        contentEl.style.willChange = willChange;
      }

      if (reducedRef.current) {
        if (dotEl !== null) {
          if (dotEl.style.transform !== "") dotEl.style.transform = "";
          if (dotEl.style.opacity !== "") dotEl.style.opacity = "";
        }
        if (cardEl !== null) {
          if (cardEl.style.transform !== "") cardEl.style.transform = "";
          if (cardEl.style.borderRadius !== "") cardEl.style.borderRadius = "";
          if (cardEl.style.transformOrigin !== "") {
            cardEl.style.transformOrigin = "";
          }
        }
        if (contentEl !== null) {
          if (contentEl.style.transform !== "") contentEl.style.transform = "";
          if (contentEl.style.opacity !== "") contentEl.style.opacity = "";
        }
        return;
      }

      const frame = dropletFrame(p, anchorWidthRef.current);
      if (dotEl !== null) {
        if (frame.dot === null) {
          if (dotEl.style.transform !== "") dotEl.style.transform = "";
          if (dotEl.style.opacity !== "") dotEl.style.opacity = "";
        } else {
          dotEl.style.opacity = Number(frame.dot.opacity.toFixed(4)).toString();
          dotEl.style.transform = `translate(${frame.dot.x.toFixed(2)}px, ${frame.dot.y.toFixed(2)}px) rotate(${frame.dot.rotation.toFixed(0)}deg) scale(${frame.dot.scaleX.toFixed(4)}, ${frame.dot.scaleY.toFixed(4)})`;
        }
      }

      const ringEl = ringRef.current;
      if (ringEl !== null) {
        if (frame.ring === null) {
          ringEl.style.display = "none";
          ringEl.setAttribute("data-active", "false");
        } else {
          ringEl.style.display = "";
          ringEl.setAttribute("data-active", "true");
          ringEl.style.opacity = Number(
            (frame.ring.opacity * DOT_OPACITY[tone]).toFixed(4)
          ).toString();
          ringEl.style.boxShadow = `inset 0 0 0 ${frame.ring.width.toFixed(2)}px ${DOT_FILL[tone]}`;
        }
      }

      const bridgeEl = bridgeRef.current;
      if (bridgeEl !== null) {
        const b = frame.bridge;
        if (b === null) {
          bridgeEl.style.display = "none";
          bridgeEl.setAttribute("data-active", "false");
        } else {
          bridgeEl.style.display = "";
          bridgeEl.setAttribute("data-active", "true");
          bridgeEl.style.opacity = Number(b.opacity.toFixed(4)).toString();
          const bridgeWidth = bridgeWidthFor(anchorWidthRef.current);
          const fillEl = meniscusFillRef.current;
          const edgeEl = meniscusEdgeRef.current;
          const tensionEl = tensionRef.current;
          const anchorDimpleEl = topDimpleRef.current;
          const cardDimpleEl = cardDimpleRef.current;
          if (b.mode === "snap") {
            if (fillEl !== null) {
              fillEl.style.display = "none";
              fillEl.setAttribute("d", "");
            }
            if (edgeEl !== null) {
              edgeEl.style.display = "none";
              edgeEl.setAttribute("d", "");
            }
            if (tensionEl !== null) {
              tensionEl.style.display = "none";
              tensionEl.setAttribute("d", "");
              tensionEl.setAttribute("fill-opacity", "0");
            }
            const dimples = snapDimpleGeometry(b, bridgeWidth, placement);
            const applyDimple = (
              el: SVGPathElement | null,
              dimple: SnapDimple
            ) => {
              if (el === null) return;
              const d = dimplePath(dimple);
              if (d === "") {
                el.style.display = "none";
                el.setAttribute("d", "");
                return;
              }
              el.style.display = "";
              el.setAttribute("d", d);
            };
            applyDimple(anchorDimpleEl, dimples.anchor);
            applyDimple(cardDimpleEl, dimples.card);
          } else {
            const fillD = dropletMeniscusFillPath(b, bridgeWidth, placement);
            const edgeD = dropletMeniscusPath(b, bridgeWidth, placement);
            const tensionD = dropletMeniscusTensionPath(
              b,
              bridgeWidth,
              placement
            );
            if (fillEl !== null) {
              fillEl.style.display = "";
              fillEl.setAttribute("d", fillD);
            }
            if (edgeEl !== null) {
              edgeEl.style.display = "";
              edgeEl.setAttribute("d", edgeD);
            }
            if (tensionEl !== null) {
              tensionEl.style.display = tensionD === "" ? "none" : "";
              tensionEl.setAttribute("d", tensionD);
              tensionEl.setAttribute(
                "fill-opacity",
                Number(b.tensionOpacity.toFixed(4)).toString()
              );
            }
            if (anchorDimpleEl !== null) {
              anchorDimpleEl.style.display = "none";
              anchorDimpleEl.setAttribute("d", "");
            }
            if (cardDimpleEl !== null) {
              cardDimpleEl.style.display = "none";
              cardDimpleEl.setAttribute("d", "");
            }
          }
        }
      }

      if (cardEl !== null) {
        const dir = placement === "up" ? -1 : 1;
        const measured = anchorWidthRef.current > 0 ? anchorWidthRef.current : 60;
        const c = frame.card;
        cardEl.style.transformOrigin = `calc(100% - ${(Math.max(measured, 24) / 2).toFixed(1)}px) ${placement === "up" ? "100%" : "0px"}`;
        cardEl.style.opacity = Number(c.opacity.toFixed(4)).toString();
        cardEl.style.borderRadius = `${c.radius.toFixed(2)}px`;
        cardEl.style.transform = `translateY(${(-dir * c.shift).toFixed(2)}px) scale(${c.scaleX.toFixed(4)}, ${c.scaleY.toFixed(4)})`;
      }
      if (contentEl !== null) {
        const dir = placement === "up" ? -1 : 1;
        contentEl.style.opacity = Number(frame.content.opacity.toFixed(4)).toString();
        contentEl.style.transform = `translateY(${(-dir * frame.content.shift).toFixed(2)}px)`;
      }
    },
    [placement, tone]
  );

  const applyFrameRef = useRef(applyFrame);
  applyFrameRef.current = applyFrame;

  useLayoutEffect(() => {
    if (phase === "opening" || phase === "closing") {
      applyFrameRef.current(progressRef.current);
    } else if (phase === "open") {
      applyFrameRef.current(1);
    } else {
      applyFrameRef.current(0);
    }
  }, [phase, placement, reduced, tone]);

  const closeImmediate = useCallback(() => {
    clearTimers();
    stopAnimation();
    const wasMounted = phaseRef.current !== "closed";
    phaseRef.current = "closed";
    progressRef.current = 0;
    setPhase("closed");
    if (wasMounted) onOpenChangeRef.current?.(false);
  }, [clearTimers, stopAnimation]);

  const startOpen = useCallback(() => {
    if (!enabled || !enabledRef.current) return;
    clearTimers();
    if (phaseRef.current === "open" || phaseRef.current === "opening") return;
    const wasClosed = phaseRef.current === "closed";
    const nextPlacement = computePlacement(wrapperRef.current);
    const isReduced = prefersReducedMotion();
    reducedRef.current = isReduced;
    anchorWidthRef.current =
      wrapperRef.current?.getBoundingClientRect().width ?? 0;
    setPlacement(nextPlacement);
    setReduced(isReduced);
    if (wasClosed) onOpenChangeRef.current?.(true);

    if (isReduced) {
      stopAnimation();
      phaseRef.current = "opening";
      progressRef.current = 0;
      setPhase("opening");
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (phaseRef.current !== "opening") return;
        phaseRef.current = "open";
        progressRef.current = 1;
        setPhase("open");
      });
      return;
    }

    stopAnimation();
    const startProgress = progressRef.current;
    phaseRef.current = "opening";
    setPhase("opening");
    let startTime: number | null = null;
    const step = (now: number) => {
      if (startTime === null) startTime = now - 16;
      const elapsed = Math.max(0, now - startTime);
      const next = Math.min(1, startProgress + elapsed / OPEN_DURATION_MS);
      progressRef.current = next;
      if (next >= 1) {
        rafRef.current = null;
        phaseRef.current = "open";
        progressRef.current = 1;
        applyFrameRef.current(1);
        setPhase("open");
        return;
      }
      applyFrameRef.current(next);
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [clearTimers, enabled, stopAnimation]);

  const startClose = useCallback(() => {
    clearTimers();
    if (phaseRef.current === "closed" || phaseRef.current === "closing") return;
    if (reducedRef.current) {
      stopAnimation();
      phaseRef.current = "closing";
      setPhase("closing");
      reducedTimerRef.current = window.setTimeout(() => {
        reducedTimerRef.current = null;
        closeImmediate();
      }, REDUCED_DURATION_MS);
      return;
    }
    stopAnimation();
    const startProgress = progressRef.current;
    if (startProgress <= 0) {
      closeImmediate();
      return;
    }
    phaseRef.current = "closing";
    setPhase("closing");
    let startTime: number | null = null;
    const step = (now: number) => {
      if (startTime === null) startTime = now - 16;
      const elapsed = Math.max(0, now - startTime);
      const next = Math.max(0, startProgress - elapsed / CLOSE_DURATION_MS);
      progressRef.current = next;
      if (next <= 0) {
        rafRef.current = null;
        closeImmediate();
        return;
      }
      applyFrameRef.current(next);
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [clearTimers, closeImmediate, stopAnimation]);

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
  const bridgeWidth = bridgeWidthFor(anchorWidthRef.current);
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
      {mounted && !reduced && phase !== "open" ? (
        <span
          ref={ringRef}
          aria-hidden="true"
          data-line-detail-ring={tone}
          data-active="false"
          className="pointer-events-none absolute inset-0 z-10 rounded-md"
          style={{ display: "none" }}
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
            className="w-60 rounded-lg border border-rule bg-white p-2.5 shadow-pop"
          >
            <div ref={contentRef}>
              <dl className="space-y-1">
                {card.rows.map((row) => (
                  <div
                    key={row.label}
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
                <div className="mt-2 border-t border-rule pt-2">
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
      {mounted && !reduced && phase !== "open" ? (
        <svg
          ref={bridgeRef}
          aria-hidden="true"
          data-line-detail-bridge={tone}
          data-placement={placement}
          data-active="false"
          width={bridgeWidth}
          height={BRIDGE_HEIGHT_PX}
          viewBox={`0 0 ${bridgeWidth} ${BRIDGE_HEIGHT_PX}`}
          className={`pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 overflow-visible ${
            placement === "up" ? "bottom-full" : "top-full"
          }`}
          style={{ display: "none" }}
        >
          <path ref={meniscusFillRef} fill="#ffffff" stroke="none" />
          <path
            ref={meniscusEdgeRef}
            fill="none"
            stroke={EDGE_STROKE}
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            ref={tensionRef}
            fill={DOT_FILL[tone]}
            stroke="none"
            fillOpacity={0}
          />
          <path
            ref={topDimpleRef}
            fill="#ffffff"
            stroke={EDGE_STROKE}
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ display: "none" }}
          />
          <path
            ref={cardDimpleRef}
            fill="#ffffff"
            stroke={EDGE_STROKE}
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ display: "none" }}
          />
        </svg>
      ) : null}
    </div>
  );
}
