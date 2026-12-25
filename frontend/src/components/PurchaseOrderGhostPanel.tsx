// rc3 (#718): the quotation items not yet on this purchase order, one card per
// quotation item, offering only unclaimed leaves. Identity is the quotation
// reference; a negotiated price or quantity on a line never re-opens a ghost.
//
// FROZEN INTERFACE — implemented by ticket 718-ghost-panel; wired by
// 718-editor-integration. Do not change the props without the lead.

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { BarMoveButtons } from "./LineSelectionBar";
import { formatMoney, type CurrencyInfo } from "../format";
import type { SelectionGesture } from "../lineSelection";
import { lineGrossMinor } from "../poAggregate";
import type { GhostGroup, SourceLeaf } from "../poSourceMatch";
import {
  formatQuantityScaled,
  formatUnitPriceMinor,
} from "../purchaseOrder";
import { Button } from "./ui";
import { deleteKeyLabel } from "../selectionKeys";

function interactiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return (
    target.closest(
      "button, a, input, select, textarea, label, [role='button']"
    ) !== null
  );
}

function RefBadge({ refValue }: { refValue: string }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-md border border-accent-200 bg-white/70 px-1.5 py-0.5 text-micro font-semibold text-accent-800">
      Quotation {refValue}
    </span>
  );
}

function LeafFigures({
  leaf,
  currency,
}: {
  leaf: SourceLeaf;
  currency: CurrencyInfo;
}) {
  const quantity = leaf.remainingQuantityScaled ?? leaf.quotedQuantityScaled;
  const totalMinor = lineGrossMinor(quantity, leaf.quotedUnitPriceMinor) ?? 0;
  const remainingCaption =
    leaf.remainingQuantityScaled !== null &&
    leaf.remainingQuantityScaled < leaf.quotedQuantityScaled
      ? `${formatQuantityScaled(leaf.remainingQuantityScaled)} of ${formatQuantityScaled(leaf.quotedQuantityScaled)} left`
      : null;
  return (
    <>
      <p className="mt-0.5 text-caption tabular-nums whitespace-nowrap text-ink-600">
        {`${formatQuantityScaled(quantity)} ${leaf.uom} × ${formatUnitPriceMinor(currency, leaf.quotedUnitPriceMinor)} = ${formatMoney(currency, totalMinor)}`}
      </p>
      {remainingCaption !== null ? (
        <p className="text-caption text-ink-500">{remainingCaption}</p>
      ) : null}
    </>
  );
}

function LeafBullets({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;
  const shown = lines.slice(0, 3);
  const more = lines.length - shown.length;
  return (
    <ul className="mt-1.5 grid gap-0.5 pl-4 text-caption text-ink-600">
      {shown.map((line, index) => (
        <li key={`${index}-${line}`} className="list-disc">
          {line}
        </li>
      ))}
      {more > 0 ? (
        <li className="list-none text-ink-400">+{more} more</li>
      ) : null}
    </ul>
  );
}

function SelectionCheckbox({
  refValue,
  selected,
  onSelect,
}: {
  refValue: string;
  selected: boolean;
  onSelect: (ref: string, gesture: SelectionGesture) => void;
}) {
  return (
    <input
      type="checkbox"
      aria-label={`Select quotation item ${refValue}`}
      checked={selected}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(refValue, {
          shift: event.shiftKey,
          toggle: !event.shiftKey,
        });
      }}
      onChange={() => undefined}
      onKeyDown={(event) => {
        if (event.key !== " " && event.key !== "Spacebar") return;
        event.preventDefault();
        event.stopPropagation();
        onSelect(refValue, {
          shift: event.shiftKey,
          toggle: !event.shiftKey,
        });
      }}
      className="mt-0.5 size-4 shrink-0 rounded border-rule-strong accent-accent-700"
    />
  );
}

interface CardActionsProps {
  leaf: SourceLeaf;
  onAdd: (refs: string[]) => void;
  onHide: (refs: string[]) => void;
  acceptTutorialAnchor?: string;
  rejectTutorialAnchor?: string;
}

function CardActions({
  leaf,
  onAdd,
  onHide,
  acceptTutorialAnchor,
  rejectTutorialAnchor,
}: CardActionsProps) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Button
        size="xs"
        variant="primary"
        aria-label={`Add quotation item ${leaf.ref}`}
        data-tutorial={acceptTutorialAnchor}
        onClick={() => onAdd([leaf.ref])}
      >
        Add
      </Button>
      <Button
        size="xs"
        variant="secondary"
        aria-label={`Hide quotation item ${leaf.ref}`}
        data-tutorial={rejectTutorialAnchor}
        onClick={() => onHide([leaf.ref])}
      >
        Hide
      </Button>
    </div>
  );
}

function PlainGhostCard({
  leaf,
  currency,
  selected,
  tutorial,
  onSelect,
  onAdd,
  onHide,
}: {
  leaf: SourceLeaf;
  currency: CurrencyInfo;
  selected: boolean;
  tutorial: boolean;
  onSelect: (ref: string, gesture: SelectionGesture) => void;
  onAdd: (refs: string[]) => void;
  onHide: (refs: string[]) => void;
}) {
  return (
    <div
      data-quotation-ghost={leaf.itemNo}
      data-row-select=""
      data-selected={selected ? "true" : undefined}
      onClick={(event) => {
        if (interactiveTarget(event.target)) return;
        onSelect(leaf.ref, {
          shift: event.shiftKey,
          toggle: event.metaKey || event.ctrlKey,
        });
      }}
      className={`rounded-xl border border-dashed border-accent-300 p-3 transition-colors ${
        selected
          ? "bg-accent-50 ring-1 ring-accent-400"
          : "bg-accent-50/30 hover:bg-accent-50/60"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <SelectionCheckbox
          refValue={leaf.ref}
          selected={selected}
          onSelect={onSelect}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <RefBadge refValue={leaf.ref} />
              <p className="mt-1 text-small font-medium text-ink-900">
                {leaf.description}
              </p>
              <LeafFigures leaf={leaf} currency={currency} />
            </div>
            <CardActions
              leaf={leaf}
              onAdd={onAdd}
              onHide={onHide}
              acceptTutorialAnchor={
                tutorial ? "po-ghost-accept" : undefined
              }
              rejectTutorialAnchor={
                tutorial ? "po-ghost-reject" : undefined
              }
            />
          </div>
          <LeafBullets lines={leaf.descriptionLines} />
        </div>
      </div>
    </div>
  );
}

function SplitGhostCard({
  group,
  currency,
  selectedRefs,
  tutorial,
  onSelect,
  onAdd,
  onHide,
}: {
  group: GhostGroup;
  currency: CurrencyInfo;
  selectedRefs: ReadonlySet<string>;
  tutorial: boolean;
  onSelect: (ref: string, gesture: SelectionGesture) => void;
  onAdd: (refs: string[]) => void;
  onHide: (refs: string[]) => void;
}) {
  const refs = group.leaves.map((leaf) => leaf.ref);
  const totalParts = Math.max(
    group.leaves.length,
    ...group.leaves.map((leaf) => leaf.subNo ?? 0)
  );
  return (
    <div
      data-quotation-ghost={group.itemNo}
      className="rounded-xl border border-dashed border-accent-300 bg-accent-50/30"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 px-3 pb-2 pt-3">
        <div className="min-w-0">
          <p className="text-small font-semibold text-accent-800">
            {group.title}
          </p>
          <p className="mt-0.5 text-caption text-ink-600">
            {group.leaves.length} of {totalParts} parts
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="xs"
            variant="primary"
            aria-label={`Add all parts of quotation item ${group.itemNo}`}
            data-tutorial={tutorial ? "po-ghost-accept" : undefined}
            onClick={() => onAdd(refs)}
          >
            Add item
          </Button>
          <Button
            size="xs"
            variant="secondary"
            aria-label={`Hide all parts of quotation item ${group.itemNo}`}
            data-tutorial={tutorial ? "po-ghost-reject" : undefined}
            onClick={() => onHide(refs)}
          >
            Hide item
          </Button>
        </div>
      </div>
      <ul className="grid gap-1 px-2 pb-2">
        {group.leaves.map((leaf) => {
          const selected = selectedRefs.has(leaf.ref);
          return (
            <li
              key={leaf.ref}
              data-row-select=""
              data-selected={selected ? "true" : undefined}
              onClick={(event) => {
                if (interactiveTarget(event.target)) return;
                onSelect(leaf.ref, {
                  shift: event.shiftKey,
                  toggle: event.metaKey || event.ctrlKey,
                });
              }}
              className={`flex items-start gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                selected
                  ? "bg-accent-50 ring-1 ring-accent-400"
                  : "bg-white/40 hover:bg-white/70"
              }`}
            >
              <SelectionCheckbox
                refValue={leaf.ref}
                selected={selected}
                onSelect={onSelect}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <RefBadge refValue={leaf.ref} />
                  <span className="text-small font-medium text-ink-900">
                    {leaf.description}
                  </span>
                </div>
                <LeafFigures leaf={leaf} currency={currency} />
              </div>
              <CardActions
                leaf={leaf}
                onAdd={onAdd}
                onHide={onHide}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface PurchaseOrderGhostPanelProps {
  /** Unclaimed, offerable leaves grouped by quotation item (`ghostGroups`). */
  groups: GhostGroup[];
  currency: CurrencyInfo;
  /** Selection keys are `ghost:<ref>`; this set holds the bare refs. */
  selectedRefs: ReadonlySet<string>;
  onSelect: (ref: string, gesture: SelectionGesture) => void;
  /** Adds one leaf, a whole quotation item, or everything shown. */
  onAdd: (refs: string[]) => void;
  /** Hides for this editing session only (nothing is recorded). */
  onHide: (refs: string[]) => void;
  tutorial?: boolean;
  /** Hidden refs that are still unclaimed, offerable leaves. */
  hiddenCount?: number;
  /** Restores every hidden leaf for this editing session. */
  onShowHidden?: () => void;
}

export function PurchaseOrderGhostPanel(props: PurchaseOrderGhostPanelProps) {
  const hiddenCount = props.hiddenCount ?? 0;
  if (props.groups.length === 0 && hiddenCount <= 0) return null;
  const allRefs = props.groups.flatMap((group) =>
    group.leaves.map((leaf) => leaf.ref)
  );
  const showHidden =
    hiddenCount > 0 ? (
      <button
        type="button"
        aria-label={`Show ${hiddenCount} hidden quotation items`}
        onClick={props.onShowHidden}
        className="rounded-md px-2 py-1 text-caption font-medium text-ink-500 underline-offset-2 transition-colors duration-150 hover:text-ink-800 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
      >
        Show {hiddenCount} hidden
      </button>
    ) : null;
  if (props.groups.length === 0) {
    return (
      <section data-quotation-ghost-panel="" className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-small font-semibold text-ink-900">
            Quotation items not on this order · 0
          </h2>
          {showHidden}
        </div>
      </section>
    );
  }
  return (
    <section data-quotation-ghost-panel="" className="mt-4">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-small font-semibold text-ink-900">
            Quotation items not on this order · {allRefs.length}
          </h2>
          <p className="text-caption text-ink-600">
            Unbought items stay in Reports as pipeline. Add what the customer
            ordered.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" onClick={() => props.onAdd(allRefs)}>
            Add all
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => props.onHide(allRefs)}
          >
            Hide all
          </Button>
          {showHidden}
        </div>
      </div>
      <div className="grid gap-2">
        {props.groups.map((group, index) => {
          const firstCardTutorial = index === 0 && props.tutorial === true;
          if (group.split) {
            return (
              <SplitGhostCard
                key={group.key}
                group={group}
                currency={props.currency}
                selectedRefs={props.selectedRefs}
                tutorial={firstCardTutorial}
                onSelect={props.onSelect}
                onAdd={props.onAdd}
                onHide={props.onHide}
              />
            );
          }
          const leaf = group.leaves[0];
          if (leaf === undefined) return null;
          return (
            <PlainGhostCard
              key={group.key}
              leaf={leaf}
              currency={props.currency}
              selected={props.selectedRefs.has(leaf.ref)}
              tutorial={firstCardTutorial}
              onSelect={props.onSelect}
              onAdd={props.onAdd}
              onHide={props.onHide}
            />
          );
        })}
      </div>
    </section>
  );
}

export interface PurchaseOrderSelectionBarProps {
  /** Selected display lines plus selected ghosts. */
  count: number;
  /** #747: what is selected, e.g. "1 line · 2 sub-items"; the count otherwise. */
  summary?: string;
  /** Aggregate needs two or more selected items. */
  canAggregate: boolean;
  /** #747: why Aggregate is disabled when it is not the item count. */
  aggregateDisabledReason?: string;
  /** How many selected lines are matched to quotation items (Delete confirms then). */
  matchedCount: number;
  /** Selected ghosts among `count` (Delete hides them). */
  ghostCount: number;
  onAggregate: () => void;
  onDelete: () => void;
  onClear: () => void;
  /**
   * #740: the editor's Delete key calls this ref, so the key opens the same
   * confirm (or deletes) exactly as the Delete button does.
   */
  deleteRequestRef?: MutableRefObject<(() => void) | null>;
  /** #746: move a contiguous same-parent block one place. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const barControlClass =
  "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-small font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-45";

export function PurchaseOrderSelectionBar(props: PurchaseOrderSelectionBarProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (props.count === 0 || props.matchedCount === 0) {
      setConfirmOpen(false);
    }
  }, [props.count, props.matchedCount]);

  useEffect(() => {
    if (!confirmOpen) return;
    const dialog = dialogRef.current;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setConfirmOpen(false);
        return;
      }
      if (event.key !== "Tab" || dialog === null) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const inside = dialog.contains(active);
      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [confirmOpen]);

  const ghostsOnly = props.ghostCount > 0 && props.ghostCount === props.count;
  const requestDelete = () => {
    if (!ghostsOnly && props.matchedCount > 0) {
      setConfirmOpen(true);
      return;
    }
    props.onDelete();
  };
  if (props.deleteRequestRef !== undefined) {
    props.deleteRequestRef.current = props.count === 0 ? null : requestDelete;
  }
  if (props.count === 0) return null;
  const what =
    props.summary === undefined || props.summary === ""
      ? `${props.count} ${props.count === 1 ? "line" : "lines"}`
      : props.summary;
  const aggregateReason = props.canAggregate
    ? undefined
    : props.aggregateDisabledReason ?? "Select two or more items";
  const confirmMessage = `Delete ${what}? ${props.matchedCount} ${
    props.matchedCount === 1 ? "is" : "are"
  } matched to quotation items — they return to the pipeline.`;

  return (
    <div
      data-po-selection-bar=""
      role="toolbar"
      aria-label="Selection actions"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || confirmOpen) return;
        event.preventDefault();
        event.stopPropagation();
        props.onClear();
      }}
      className="sticky top-[calc(var(--shell-header-h,64px)+0.5rem)] z-20 flex flex-wrap items-center gap-2 rounded-xl bg-accent-700 px-3 py-2 text-white shadow-pop motion-safe:animate-status-in"
    >
      <span className="tnum text-small font-semibold tabular-nums">{`${
        props.summary === undefined || props.summary === "" ? props.count : props.summary
      } selected`}</span>
      <span aria-hidden="true" className="h-4 w-px bg-white/15" />
      {props.onMoveUp === undefined || props.onMoveDown === undefined ? null : (
        <BarMoveButtons
          onMoveUp={props.onMoveUp}
          onMoveDown={props.onMoveDown}
          canMoveUp={props.canMoveUp ?? false}
          canMoveDown={props.canMoveDown ?? false}
        />
      )}
      <span className="inline-flex" title={aggregateReason}>
        <button
          type="button"
          disabled={!props.canAggregate}
          title={aggregateReason}
          onClick={props.onAggregate}
          className={`${barControlClass} bg-white text-accent-800 hover:bg-accent-50 disabled:bg-white/15 disabled:text-white/80`}
        >
          Aggregate
        </button>
      </span>
      <div className="relative">
        <button
          type="button"
          onClick={requestDelete}
          className={`${barControlClass} text-danger-100 hover:bg-white/10`}
        >
          {ghostsOnly ? "Hide" : "Delete"}
          <kbd
            aria-hidden="true"
            className="ml-1 rounded border border-white/30 px-1 text-micro text-danger-100/85"
          >
            {deleteKeyLabel()}
          </kbd>
        </button>
        {confirmOpen ? (
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm delete"
            tabIndex={-1}
            className="absolute right-0 top-full z-30 mt-2 w-80 rounded-xl border border-rule bg-white p-3 text-ink-900 shadow-pop"
          >
            <p className="text-small text-ink-800">{confirmMessage}</p>
            <div className="mt-3 flex justify-end gap-2">
              <Button
                ref={cancelRef}
                size="xs"
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                size="xs"
                variant="danger"
                onClick={() => {
                  setConfirmOpen(false);
                  props.onDelete();
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Clear selection"
        onClick={props.onClear}
        className={`${barControlClass} text-white/90 hover:bg-white/10`}
      >
        Clear
        <kbd
          aria-hidden="true"
          className="ml-1 rounded border border-white/30 px-1 text-micro text-white/80"
        >
          Esc
        </kbd>
      </button>
    </div>
  );
}
