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

export type PurchaseOrderTab = "editor" | "drafts" | "archive";

export interface PurchaseOrderWorkspacePageProps {
  workspace: PurchaseOrderWorkspace;
  currency: CurrencyInfo | null;
  uomOptions: CompanyUnitOption[];
  incotermOptions: { value: string; label: string }[];
  tab: PurchaseOrderTab;
  blankDraft?: PurchaseOrderDTO | null;
  currencyOptions?: CurrencyInfo[];
  onLinkQuotation?: (receivedDate?: string) => void;
  loadAvailability?: (
    quotationId: number,
    revision: number
  ) => Promise<POSourceAvailability>;
  pendingLinkTarget?: { quotationId: number; revisionNumber: number } | null;
  onLinkTargetHandled?: () => void;
  onLinked?: (order: PurchaseOrderDTO) => void;
  onLinkedAutoMatch?: () => void;
  onLinkResult?: (
    result:
      | { ok: true; order: PurchaseOrderDTO }
      | { ok: false; error: string }
  ) => void;
  onLinkTaxChoice?: (
    prompt: import("../poDraftLink").PurchaseOrderLinkTaxPrompt | null
  ) => void;
  pageSize?: number;
  onPageSizeChange?: (pageSize: number) => void;
  onAdd: () => void;
  isAdmin: boolean;
  onRepairSource: () => void;
  onOpen: (id: number) => void;
  onSaved?: (order: PurchaseOrderDTO, corrected?: boolean) => void;
  onRepaired?: (order: PurchaseOrderDTO) => void;
  onDeleted?: () => void;
  onBack: () => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  actionsInShell?: boolean;
  onShellActions?: (actions: POEditorShellActions | null) => void;
  reconciliationTransport?: ReconciliationTransport;
  actorId?: number;
  actorName?: string;
  tutorialDraft?: PurchaseOrderDTO | null;
  tutorialReveal?: string | null;
  tutorialReview?: PurchaseOrderReviewDTO | null;
  tutorialReconciliationTransport?: ReconciliationTransport;
  onTutorialAction?: () => void;
  approvalRequired?: boolean;
  userRole?: string;
  onOpenApprovals?: () => void;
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
  approvalRequired = false,
  userRole = "",
  onOpenApprovals,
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
  
  
  
  const [repairReturn, setRepairReturn] = useState<RepairReturn | null>(null);

  if (phase === "list" || draft === null) {
    
    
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
          approvalRequired={approvalRequired}
          userRole={userRole}
          onOpenApprovals={onOpenApprovals}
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
    
    
    return (
      <PurchaseOrderRepairPage
        review={workspace.repairing}
        currency={currency}
        onCancel={() => {
          onDirtyChange(false);
          workspace.cancelRepair();
          
          setRepairReturn({ kind: "cancelled" });
        }}
        onRepaired={(order) => {
          workspace.repaired(order);
          onRepaired?.(order);
          
          setRepairReturn({ kind: "repaired", revision: order.SourceRevision });
        }}
        onDirtyChange={onDirtyChange}
      />
    );
  }

  if (phase === "saved") {
    
    
    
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
      approvalRequired={approvalRequired}
      userRole={userRole}
      onOpenApprovals={onOpenApprovals}
    />
  );
}
