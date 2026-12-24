// Issue #473 wave 3: the Purchase Order page's composition.
//
// This is the one branch App used to hold inline: the archive, the saved
// record, the editor, and the short transition while a cancelled correction
// re-reads the saved record. Keeping it here means the real composition -- not
// a copied condition -- is what the workspace DOM regression renders, and App
// only supplies the page-level callbacks it owns (opening a row, toasting a
// save, the leave guard).

import { useState } from "react";
import type { CompanyUnitOption } from "../companyUnits";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderDTO } from "../purchaseOrder";
import type { POSourceAvailability } from "../poSelector";
import type { PurchaseOrderReviewDTO } from "../poFinalize";
import { canRepairSource } from "../poRepair";
import type { PurchaseOrderWorkspace } from "../poWorkspace";
import { PurchaseOrderEditorPage, type POEditorShellActions } from "./PurchaseOrderEditor";
import type { ReconciliationTransport } from "../poReconciliationAdapter";
import { PurchaseOrderSavedView, type RepairReturn } from "./PurchaseOrderFinalize";
import { PurchaseOrderListPage } from "./PurchaseOrderListPage";
import { PurchaseOrderRepairPage } from "./PurchaseOrderRepair";
import { StatusBanner } from "./ui";

/** Which tab of the PO workspace a page belongs to (issue #491). */
export type PurchaseOrderTab = "editor" | "drafts" | "archive";

export interface PurchaseOrderWorkspacePageProps {
  workspace: PurchaseOrderWorkspace;
  /** The record's own currency, or null while the catalogue cannot name it. */
  currency: CurrencyInfo | null;
  uomOptions: CompanyUnitOption[];
  incotermOptions: { value: string; label: string }[];
  /** Issue #491: the active workspace tab when no record is open. */
  tab: PurchaseOrderTab;
  /**
   * The transient blank draft the Editor tab opens immediately. Opening it
   * creates nothing; the first save or link persists it once.
   */
  blankDraft?: PurchaseOrderDTO | null;
  /** The loaded currency catalogue, for editing the basis before linking. */
  currencyOptions?: CurrencyInfo[];
  /** #497: opens the shared selector for this draft's source link. */
  onLinkQuotation?: () => void;
  /**
   * #653: reads the current bought state for the open draft's source, so a
   * ghost line is inserted at the remaining quantity and its inline badges
   * compare against the current remaining answer.
   */
  loadAvailability?: (
    quotationId: number,
    revision: number
  ) => Promise<POSourceAvailability>;
  /** #497: the selector's confirmed pair, consumed by the editor. */
  pendingLinkTarget?: { quotationId: number; revisionNumber: number } | null;
  onLinkTargetHandled?: () => void;
  /** #497: the link committed; App words its success message. */
  onLinked?: (order: PurchaseOrderDTO) => void;
  /** rc3 wave-2 placeholder: called after a link commits, before matching lands. */
  onLinkedAutoMatch?: () => void;
  onLinkResult?: (
    result:
      | { ok: true; order: PurchaseOrderDTO }
      | { ok: false; error: string }
  ) => void;
  onLinkTaxChoice?: (
    prompt: import("../poDraftLink").PurchaseOrderLinkTaxPrompt | null
  ) => void;
  /**
   * Issue #492: the account's remembered archive page size. Only the initial
   * list state uses it; the server's own page size takes over once a page
   * loads, because the archive is server-paged.
   */
  pageSize?: number;
  /** rc4 (#725): the account chose a new rows-per-page for the PO lists. */
  onPageSizeChange?: (pageSize: number) => void;
  /** Starts a new PO through the shared source selector. */
  onAdd: () => void;
  /** Whether the signed-in user may repair a saved record's source link. */
  isAdmin: boolean;
  /**
   * Opens the shared selector in repair mode for the open saved record. App
   * loads the candidate review and hands it to the workspace.
   */
  onRepairSource: () => void;
  /** Opens one archive row by id (App fetches the record). */
  onOpen: (id: number) => void;
  /** A save succeeded; App words its success message. */
  onSaved?: (order: PurchaseOrderDTO, corrected?: boolean) => void;
  /** A source repair committed; App words its success message. */
  onRepaired?: (order: PurchaseOrderDTO) => void;
  /**
   * Issue #645: a confirmed permanent deletion changed report evidence. The
   * list page decides which deletions qualify (saved records only).
   */
  onDeleted?: () => void;
  /** App's discard guard on the way out of the saved view. */
  onBack: () => void;
  /** The editor's Cancel, delegating to the workspace controller. */
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  /**
   * Ticket 02: renders the editor's Save draft / Final Save in the shell
   * action bar. Threaded to both editor mounts; the standalone harnesses
   * leave it unset and keep the footer buttons.
   */
  actionsInShell?: boolean;
  onShellActions?: (actions: POEditorShellActions | null) => void;
  /**
   * Ticket 04: the reconciliation backend (defaults to the Wails bindings)
   * and the attribution for local keep/use decisions.
   */
  reconciliationTransport?: ReconciliationTransport;
  actorId?: number;
  actorName?: string;
  /** Issue #595: the client-only Features Tutorial practice order. */
  tutorialDraft?: PurchaseOrderDTO | null;
  /** Issue #604: the active tutorial step's quote-bar reveal key. */
  tutorialReveal?: string | null;
  tutorialReview?: PurchaseOrderReviewDTO | null;
  tutorialReconciliationTransport?: ReconciliationTransport;
  onTutorialAction?: () => void;
}

export function PurchaseOrderWorkspacePage({
  workspace,
  currency,
  uomOptions,
  incotermOptions,
  tab,
  blankDraft = null,
  pageSize,
  onPageSizeChange,
  currencyOptions = [],
  onLinkQuotation,
  loadAvailability,
  pendingLinkTarget = null,
  onLinkTargetHandled,
  onLinked,
  onLinkedAutoMatch,
  onLinkResult,
  onLinkTaxChoice,
  onAdd,
  onOpen,
  isAdmin,
  onRepairSource,
  onSaved,
  onRepaired,
  onDeleted,
  onBack,
  onCancel,
  onDirtyChange,
  actionsInShell = false,
  onShellActions,
  reconciliationTransport,
  actorId,
  actorName,
  tutorialDraft = null,
  tutorialReveal = null,
  tutorialReview = null,
  tutorialReconciliationTransport,
  onTutorialAction,
}: PurchaseOrderWorkspacePageProps) {
  const { draft, phase } = workspace;
  const tutorialCurrency =
    tutorialDraft === null
      ? null
      : (currencyOptions.find(
          (option) => option.code === tutorialDraft.Currency
        ) ?? currency);
  if (tab === "editor" && tutorialDraft !== null) {
    if (tutorialCurrency === null) {
      return (
        <StatusBanner tone="danger">
          The tutorial purchase order's currency ({tutorialDraft.Currency}) is
          not in the loaded currency catalogue.
        </StatusBanner>
      );
    }
    return (
      <PurchaseOrderEditorPage
        key={`tutorial-${tutorialDraft.ID}`}
        order={tutorialDraft}
        currency={tutorialCurrency}
        currencyOptions={currencyOptions}
        uomOptions={uomOptions}
        incotermOptions={incotermOptions}
        onLinkQuotation={onLinkQuotation}
        loadAvailability={loadAvailability}
        onSaved={() => undefined}
        onCancel={onCancel}
        onDirtyChange={() => undefined}
        actionsInShell={actionsInShell}
        onShellActions={onShellActions}
        reconciliationTransport={
          tutorialReconciliationTransport ?? reconciliationTransport
        }
        actorId={actorId}
        actorName={actorName}
        tutorial
        tutorialReveal={tutorialReveal}
        tutorialReview={tutorialReview}
        onTutorialAction={onTutorialAction}
      />
    );
  }
  // #518: one-shot focus signal for returning from the repair flow. The saved
  // view consumes it and the parent clears it, so a later re-render cannot
  // steal focus again.
  const [repairReturn, setRepairReturn] = useState<RepairReturn | null>(null);

  if (phase === "list" || draft === null) {
    // The Editor tab opens the full blank editor immediately. Opening it
    // creates nothing; the first Save draft or link persists it once.
    if (tab === "editor" && blankDraft !== null) {
      const blankCurrency =
        currencyOptions.find((option) => option.code === blankDraft.Currency) ??
        currency;
      if (blankCurrency === null) {
        return (
          <StatusBanner tone="danger">
            The purchase order's currency ({blankDraft.Currency}) is not in the
            loaded currency catalogue, so money cannot be edited safely yet.
          </StatusBanner>
        );
      }
      return (
        <PurchaseOrderEditorPage
          key={0}
          order={blankDraft}
          currency={blankCurrency}
          currencyOptions={currencyOptions}
          uomOptions={uomOptions}
          incotermOptions={incotermOptions}
          onLinkQuotation={onLinkQuotation}
          loadAvailability={loadAvailability}
          pendingLinkTarget={pendingLinkTarget}
          onLinkTargetHandled={onLinkTargetHandled}
          onLinked={onLinked}
          onLinkedAutoMatch={onLinkedAutoMatch}
          onLinkResult={onLinkResult}
          onLinkTaxChoice={onLinkTaxChoice}
          onDirtyChange={onDirtyChange}
          onSaved={(updated, corrected) => {
            workspace.saved(updated);
            onSaved?.(updated, corrected);
          }}
          onCancel={onCancel}
          actionsInShell={actionsInShell}
          onShellActions={onShellActions}
          reconciliationTransport={reconciliationTransport}
          actorId={actorId}
          actorName={actorName}
        />
      );
    }
    if (tab === "drafts") {
      return (
        <div data-tutorial="po-drafts">
          <PurchaseOrderListPage
            key="drafts"
            mode="drafts"
            pageSize={pageSize}
            onPageSizeChange={onPageSizeChange}
            onAdd={onAdd}
            onOpen={onOpen}
            isAdmin={isAdmin}
            onDeleted={onDeleted}
          />
        </div>
      );
    }
    if (tab === "archive") {
      return (
        <div data-tutorial="po-archive">
          <PurchaseOrderListPage
            key="archive"
            mode="archive"
            pageSize={pageSize}
            onPageSizeChange={onPageSizeChange}
            onAdd={onAdd}
            onOpen={onOpen}
            isAdmin={isAdmin}
            onDeleted={onDeleted}
          />
        </div>
      );
    }
    if (tab === "editor") {
      return (
        <StatusBanner tone="info">
          <span role="status">New purchase order</span>
        </StatusBanner>
      );
    }
    return null;
  }

  // Neither the discarded working copy nor a stale saved snapshot is shown
  // while the server's record is being read back.
  if (phase === "refreshing") {
    return (
      <StatusBanner tone="info">
        <span role="status">Loading the saved purchase order…</span>
      </StatusBanner>
    );
  }

  if (currency === null) {
    return (
      <StatusBanner tone="danger">
        The purchase order's currency ({draft.Currency}) is not in the loaded
        currency catalogue, so money cannot be edited safely yet.
      </StatusBanner>
    );
  }

  if (phase === "repair" && workspace.repairing !== null) {
    // #475: an admin source repair. The saved record is unchanged until the
    // repair commits; Cancel returns to the saved view with the old link.
    return (
      <PurchaseOrderRepairPage
        review={workspace.repairing}
        currency={currency}
        onCancel={() => {
          onDirtyChange(false);
          workspace.cancelRepair();
          // #518: a cancelled repair returns focus to the action that opened it.
          setRepairReturn({ kind: "cancelled" });
        }}
        onRepaired={(order) => {
          workspace.repaired(order);
          onRepaired?.(order);
          // #518: a successful repair lands on the new current generation.
          setRepairReturn({ kind: "repaired", revision: order.SourceRevision });
        }}
        onDirtyChange={onDirtyChange}
      />
    );
  }

  if (phase === "saved") {
    // #471/#473: a saved record opens read-only; Correct is the one entry into
    // the correction editor, which asks for a reason and records the replaced
    // values. Repairing the source link is a separate admin action (#475).
    return (
      <PurchaseOrderSavedView
        order={draft}
        currency={currency}
        onCorrect={workspace.correct}
        canRepairSource={canRepairSource(draft, isAdmin)}
        onRepairSource={onRepairSource}
        onAssigned={workspace.assigned}
        onBack={onBack}
        actorId={actorId}
        actorName={actorName}
        onReload={() => onOpen(draft.ID)}
        repairReturn={repairReturn}
        onRepairReturnHandled={() => setRepairReturn(null)}
      />
    );
  }

  return (
    <PurchaseOrderEditorPage
      key={draft.ID}
      order={draft}
      currency={currency}
      currencyOptions={currencyOptions}
      uomOptions={uomOptions}
      incotermOptions={incotermOptions}
      onLinkQuotation={onLinkQuotation}
      loadAvailability={loadAvailability}
      pendingLinkTarget={pendingLinkTarget}
      onLinkTargetHandled={onLinkTargetHandled}
      onLinked={onLinked}
      onLinkedAutoMatch={onLinkedAutoMatch}
      onLinkResult={onLinkResult}
      onLinkTaxChoice={onLinkTaxChoice}
      mode={workspace.correcting ? "correction" : "draft"}
      onCorrectionStart={workspace.correctionStarted}
      onDirtyChange={onDirtyChange}
      onSaved={(updated, corrected) => {
        workspace.saved(updated);
        onSaved?.(updated, corrected);
      }}
      onCancel={onCancel}
      actionsInShell={actionsInShell}
      onShellActions={onShellActions}
      reconciliationTransport={reconciliationTransport}
      actorId={actorId}
      actorName={actorName}
    />
  );
}
