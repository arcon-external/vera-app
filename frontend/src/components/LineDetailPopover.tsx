import { useCallback, useEffect, useId, useRef, useState } from "react";
import { formatMoney, type CurrencyInfo } from "../format";

export const DROPLET_GOO_FILTER_ID = "vera-droplet-goo";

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

export function DropletGooFilter() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none fixed h-0 w-0 overflow-hidden"
    >
      <defs>
        <filter
          id={DROPLET_GOO_FILTER_ID}
          x="-30%"
          y="-60%"
          width="160%"
          height="220%"
        >
          <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
            result="goo"
          />
        </filter>
      </defs>
    </svg>
  );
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

const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 100;
const OPEN_DURATION_MS = 560;
const CLOSE_DURATION_MS = 420;
const REDUCED_DURATION_MS = 80;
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
type Placement = "down" | "up";

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function dampedSpring(t: number): number {
  const clamped = clamp01(t);
  if (clamped >= 1) return 1;
  return 1 - Math.exp(-6.5 * clamped) * Math.cos(Math.PI * 1.35 * clamped);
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

export interface DropletFrame {
  dot: { x: number; y: number; scale: number; opacity: number } | null;
  ring: { width: number; opacity: number } | null;
  bridge: {
    barX: number;
    barW: number;
    barH: number;
    neckY: number;
    neckR: number;
    dropY: number;
    dropR: number;
    opacity: number;
  } | null;
  card: {
    opacity: number;
    scaleX: number;
    scaleY: number;
    radius: number;
    shift: number;
  };
}

function easeInCubic(t: number): number {
  const c = clamp01(t);
  return c * c * c;
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function ringStrength(p: number): number {
  if (p <= 0.18 || p >= 0.42) return 0;
  if (p < 0.28) return easeOutCubic((p - 0.18) / 0.1);
  if (p < 0.36) return 1;
  return 1 - easeInCubic((p - 0.36) / 0.06);
}

export function dropletFrame(progress: number, width: number): DropletFrame {
  const p = clamp01(progress);
  const w = Math.max(width, 24);

  let dot: DropletFrame["dot"] = null;
  if (p > 0) {
    const fly = easeInOutCubic(p / 0.24);
    dot = {
      x: 5 * fly,
      y: -5 * fly,
      scale: 1 - 0.4 * clamp01((p - 0.16) / 0.12),
      opacity: 1 - clamp01((p - 0.18) / 0.1),
    };
  }

  const strength = ringStrength(p);
  const ring =
    strength > 0.001 ? { width: 1 + 1.75 * strength, opacity: Math.min(1, strength * 2) } : null;

  let bridge: DropletFrame["bridge"] = null;
  if (p > 0.4 && p < 0.76) {
    const t = clamp01((p - 0.4) / 0.3);
    const barH =
      7 * easeOutCubic(t / 0.3) * (1 - easeInCubic((t - 0.55) / 0.45));
    const inset = (w / 2 - 10) * easeInOutCubic((t - 0.15) / 0.6);
    const dropY = 2 + 13 * easeInOutCubic(t);
    const dropR = 2 + 4.5 * easeOutCubic(t / 0.6);
    bridge = {
      barX: inset,
      barW: w - 2 * inset,
      barH,
      neckY: (barH + dropY) / 2,
      neckR: 3.2 * (1 - clamp01(t / 0.62)),
      dropY,
      dropR,
      opacity: 1 - clamp01((p - 0.66) / 0.1),
    };
  }

  const cp = clamp01((p - 0.64) / 0.36);
  const spring = dampedSpring(cp);
  const card = {
    opacity: clamp01(cp / 0.35),
    scaleX: 0.76 + 0.24 * spring,
    scaleY: 0.44 + 0.56 * spring,
    radius: 20 - 12 * easeOutCubic(cp),
    shift: (1 - spring) * 4,
  };

  return { dot, ring, bridge, card };
}

const BRIDGE_HEIGHT_PX = 32;
const BRIDGE_EDGE_PX = 3;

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
  const [progress, setProgress] = useState(0);
  const [placement, setPlacement] = useState<Placement>("down");
  const [reduced, setReduced] = useState(false);
  const [anchorWidth, setAnchorWidth] = useState(0);

  const phaseRef = useRef<PopoverPhase>("closed");
  const progressRef = useRef(0);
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

  const closeImmediate = useCallback(() => {
    clearTimers();
    stopAnimation();
    const wasMounted = phaseRef.current !== "closed";
    phaseRef.current = "closed";
    progressRef.current = 0;
    setPhase("closed");
    setProgress(0);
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
    setPlacement(nextPlacement);
    setAnchorWidth(wrapperRef.current?.getBoundingClientRect().width ?? 0);
    setReduced(isReduced);
    if (wasClosed) onOpenChangeRef.current?.(true);

    if (isReduced) {
      stopAnimation();
      phaseRef.current = "opening";
      progressRef.current = 0;
      setPhase("opening");
      setProgress(0);
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (phaseRef.current !== "opening") return;
        phaseRef.current = "open";
        progressRef.current = 1;
        setPhase("open");
        setProgress(1);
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
      setProgress(next);
      if (next >= 1) {
        rafRef.current = null;
        phaseRef.current = "open";
        setPhase("open");
        return;
      }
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
      progressRef.current = 0;
      setPhase("closing");
      setProgress(0);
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
      setProgress(next);
      if (next <= 0) {
        rafRef.current = null;
        closeImmediate();
        return;
      }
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
  const animated = mounted && !reduced;
  const frame = animated ? dropletFrame(progress, anchorWidth) : null;
  const dot = frame?.dot ?? null;
  const ring = frame?.ring ?? null;
  const bridge = frame?.bridge ?? null;
  const bridgeWidth = Math.max(anchorWidth, 24);
  const edgeY = placement === "up" ? BRIDGE_HEIGHT_PX - BRIDGE_EDGE_PX : BRIDGE_EDGE_PX;
  const dir = placement === "up" ? -1 : 1;

  let cardStyle: React.CSSProperties | undefined;
  if (mounted) {
    if (reduced) {
      cardStyle = {
        opacity: phase === "open" ? 1 : 0,
        transition: `opacity ${REDUCED_DURATION_MS}ms ease-out`,
      };
    } else if (frame !== null && phase !== "open") {
      const c = frame.card;
      cardStyle = {
        transformOrigin: `calc(100% - ${(bridgeWidth / 2).toFixed(1)}px) ${
          placement === "up" ? "100%" : "0px"
        }`,
        opacity: Number(c.opacity.toFixed(4)),
        borderRadius: `${c.radius.toFixed(2)}px`,
        transform: `translateY(${(-dir * c.shift).toFixed(2)}px) scale(${c.scaleX.toFixed(4)}, ${c.scaleY.toFixed(4)})`,
      };
    }
  }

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
          aria-hidden="true"
          data-line-detail-dot={tone}
          style={
            dot !== null
              ? {
                  opacity: Number(dot.opacity.toFixed(4)),
                  transform: `translate(${dot.x.toFixed(2)}px, ${dot.y.toFixed(2)}px) scale(${dot.scale.toFixed(4)})`,
                }
              : undefined
          }
          className={`pointer-events-none absolute top-[5px] right-[5px] h-[5px] w-[5px] rounded-full ${DOT_TONE_CLASS[tone]}`}
        />
      ) : null}
      {ring !== null ? (
        <span
          aria-hidden="true"
          data-line-detail-ring={tone}
          className="pointer-events-none absolute inset-0 z-10 rounded-md"
          style={{
            opacity: Number((ring.opacity * DOT_OPACITY[tone]).toFixed(4)),
            boxShadow: `inset 0 0 0 ${ring.width.toFixed(2)}px ${DOT_FILL[tone]}`,
          }}
        />
      ) : null}
      {bridge !== null ? (
        <svg
          aria-hidden="true"
          data-line-detail-bridge={tone}
          data-placement={placement}
          width={bridgeWidth}
          height={BRIDGE_HEIGHT_PX}
          className={`pointer-events-none absolute right-0 z-30 overflow-visible ${
            placement === "up"
              ? "bottom-[calc(100%-3px)]"
              : "top-[calc(100%-3px)]"
          }`}
          style={{
            opacity: Number((bridge.opacity * DOT_OPACITY[tone]).toFixed(4)),
          }}
        >
          <g filter={`url(#${DROPLET_GOO_FILTER_ID})`} fill={DOT_FILL[tone]}>
            {bridge.barH > 0.1 ? (
              <rect
                x={bridge.barX.toFixed(2)}
                y={(placement === "up" ? edgeY - bridge.barH : edgeY).toFixed(2)}
                width={bridge.barW.toFixed(2)}
                height={bridge.barH.toFixed(2)}
                rx={(bridge.barH / 2).toFixed(2)}
              />
            ) : null}
            {bridge.neckR > 0.1 ? (
              <circle
                cx={(bridgeWidth / 2).toFixed(2)}
                cy={(edgeY + dir * bridge.neckY).toFixed(2)}
                r={bridge.neckR.toFixed(2)}
              />
            ) : null}
            {bridge.dropR > 0.1 ? (
              <circle
                cx={(bridgeWidth / 2).toFixed(2)}
                cy={(edgeY + dir * bridge.dropY).toFixed(2)}
                r={bridge.dropR.toFixed(2)}
              />
            ) : null}
          </g>
        </svg>
      ) : null}
      {mounted ? (
        <div
          data-line-detail-popover={tone}
          data-placement={placement}
          className={`absolute right-0 z-30 before:absolute before:inset-x-0 before:h-2.5 ${
            placement === "up"
              ? "bottom-full mb-2.5 before:-bottom-2.5"
              : "top-full mt-2.5 before:-top-2.5"
          } ${
            phase === "closing" ||
            (animated && frame !== null && frame.card.opacity < 0.5)
              ? "pointer-events-none"
              : ""
          }`}
        >
          <div
            id={cardId}
            role="tooltip"
            data-line-detail-card={tone}
            data-placement={placement}
            style={cardStyle}
            className="w-60 rounded-lg border border-rule bg-white p-2.5 shadow-pop"
          >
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
      ) : null}
    </div>
  );
}
