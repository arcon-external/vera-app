import { useMemo } from "react";
import type { CompanyUnitOption } from "../companyUnits";
import type { CurrencyInfo } from "../format";
import type { CustomerPreview, InternalBreakdown } from "../preview";
import { relativeSavedAt } from "../drafts";
import { Button, SectionHeading, StatusBanner } from "./ui";
import { CurrencyUnknownCard } from "./CurrencyUnknownCard";
import { DetailsPanel, type DetailsState } from "./DetailsPanel";
import { ItemEditor, type EditorItem } from "./ItemEditor";
import { LineDeleteNotice, LineSelectionBar } from "./LineSelectionBar";
import { QuotationHero } from "./QuotationHero";
import { ReviewPanel } from "./ReviewPanel";
import { SummaryRail, computePricing } from "./SummaryRail";
import type { QuotationLineSelection } from "../useQuotationLineSelection";

export interface QuotationCreateWorkspaceProps {
  hidden: boolean;
  liveEntry: CurrencyInfo | null;
  companyCurrency: string;
  loading: boolean;
  status: { type: "idle" | "loading" | "error"; message: string };
  details: DetailsState;
  onDetailsChange: (patch: Partial<DetailsState>) => void;
  selectedCustomerName: string;
  editingQuote: {
    number: string;
    revision: number;
    correction?: boolean;
    reason?: string;
  } | null;
  draftSavedAt: string | null;
  ready: boolean;
  customerId: number;
  customerOptions: readonly { value: number; label: string }[];
  incotermOptions: readonly { value: string; label: string }[];
  taxZoneOptions: readonly { value: string; label: string }[];
  taxTypeOptions: readonly { value: string; label: string }[];
  onCustomerChange: (value: number) => void;
  onPasteDetails: (event: React.ClipboardEvent<HTMLInputElement>) => void;
  loadCatalogue: () => Promise<void>;
  loadUnits: () => Promise<void>;
  unitsError: boolean;
  storedUoMs: CompanyUnitOption[] | null;
  items: EditorItem[];
  boughtQuantities: ReadonlyMap<string, number>;
  lineSelection: QuotationLineSelection;
  onAddItem: () => void;
  onRemoveItem: (key: number) => void;
  onChangeItem: (
    key: number,
    field: keyof EditorItem,
    value: string | string[] | boolean
  ) => void;
  onAddBullet: (key: number) => void;
  onRemoveBullet: (key: number, bulletIndex: number) => void;
  onBulletChange: (key: number, bulletIndex: number, value: string) => void;
  onEnableSubItems: (key: number) => void;
  onDisableSubItems: (key: number) => void;
  onAddSubRow: (key: number) => void;
  onRemoveSubRow: (key: number, subId: number) => void;
  onPatchSubRow: (key: number, subId: number, patch: Partial<import("./ItemEditor").EditorSubItem>) => void;
  onMoveSubRow: (key: number, subId: number, direction: -1 | 1) => void;
  onPasteSubRows: (key: number, event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onAddSubBullet: (key: number, subId: number) => void;
  onRemoveSubBullet: (key: number, subId: number, bulletIndex: number) => void;
  onSubBulletChange: (key: number, subId: number, bulletIndex: number, value: string) => void;
  onMoveItem: (key: number, direction: -1 | 1) => void;
  onPasteItems: (key: number, event: React.ClipboardEvent<HTMLElement>) => void;
  onPasteCapture: (event: React.ClipboardEvent<HTMLDivElement>) => void;
  customerPreview: CustomerPreview | null;
  breakdown: InternalBreakdown | null;
  quotationHTML: string | null;
  approvalRequired?: boolean;
  userRole?: string;
  sourceDraftId?: number | null;
  draftRevisionKey?: string;
  onOpenApprovals?: () => void;
}

export function QuotationCreateWorkspace({
  hidden,
  liveEntry,
  companyCurrency,
  loading,
  status,
  details,
  onDetailsChange,
  selectedCustomerName,
  editingQuote,
  draftSavedAt,
  ready,
  customerId,
  customerOptions,
  incotermOptions,
  taxZoneOptions,
  taxTypeOptions,
  onCustomerChange,
  onPasteDetails,
  loadCatalogue,
  loadUnits,
  unitsError,
  storedUoMs,
  items,
  boughtQuantities,
  lineSelection,
  onAddItem,
  onRemoveItem,
  onChangeItem,
  onAddBullet,
  onRemoveBullet,
  onBulletChange,
  onEnableSubItems,
  onDisableSubItems,
  onAddSubRow,
  onRemoveSubRow,
  onPatchSubRow,
  onMoveSubRow,
  onPasteSubRows,
  onAddSubBullet,
  onRemoveSubBullet,
  onSubBulletChange,
  onMoveItem,
  onPasteItems,
  onPasteCapture,
  customerPreview,
  breakdown,
  quotationHTML,
  approvalRequired = false,
  userRole = "",
  sourceDraftId = null,
  draftRevisionKey,
  onOpenApprovals,
}: QuotationCreateWorkspaceProps) {
  const quotationPricing = useMemo(
    () =>
      computePricing(
        items,
        details.discountPercent,
        details.taxZone,
        details.taxType,
        details.serviceCategory
      ),
    [
      items,
      details.discountPercent,
      details.taxZone,
      details.taxType,
      details.serviceCategory,
    ]
  );
  return (
    <div
      className="mx-auto flex w-full max-w-[1280px] flex-col gap-6"
      hidden={hidden}
      onPasteCapture={onPasteCapture}
    >
      {status.type !== "idle" ? (
        <StatusBanner tone={status.type === "error" ? "danger" : "info"}>
          {loading ? (
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent-500" />
              {status.message}
            </span>
          ) : (
            status.message
          )}
        </StatusBanner>
      ) : null}

      {editingQuote?.correction ? (
        <StatusBanner tone="warning">
          <div className="flex flex-col gap-1">
            <strong className="font-semibold">Correction mode</strong>
            <span>
              {`Correcting revision ${String(editingQuote.revision).padStart(
                2,
                "0"
              )} in place. The revision number stays ${String(
                editingQuote.revision
              ).padStart(
                2,
                "0"
              )}; the old QR code and printed copies will verify as superseded.`}
            </span>
            {editingQuote.reason?.trim() ? (
              <span>{`Reason: ${editingQuote.reason.trim()}`}</span>
            ) : null}
          </div>
        </StatusBanner>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          <QuotationHero
            customerName={selectedCustomerName}
            details={details}
            currencyCode={liveEntry?.code ?? companyCurrency}
            currency={liveEntry}
            customerGrand={quotationPricing.customerGrand}
            ppnAmount={quotationPricing.ppnAmount}
            quoteNumber={editingQuote?.number ?? null}
            nextRevision={
              editingQuote && !editingQuote.correction
                ? editingQuote.revision
                : null
            }
            correctingRevision={
              editingQuote?.correction ? editingQuote.revision : null
            }
            correctionReason={editingQuote?.reason ?? ""}
            draftSavedLabel={
              draftSavedAt === null ? null : relativeSavedAt(draftSavedAt)
            }
            ready={ready}
          />

          <DetailsPanel
            value={details}
            customerId={customerId}
            customerOptions={customerOptions}
            incotermOptions={incotermOptions}
            taxZoneOptions={taxZoneOptions}
            taxTypeOptions={taxTypeOptions}
            onChange={onDetailsChange}
            onCustomerChange={onCustomerChange}
            onPaste={onPasteDetails}
            customerLocked={editingQuote?.correction === true}
          />

          {liveEntry === null ? (
            <CurrencyUnknownCard
              code={companyCurrency}
              onRetry={() => void loadCatalogue()}
            />
          ) : (
            <div>
              {unitsError && storedUoMs === null ? (
                <div className="mb-4">
                  <StatusBanner tone="danger">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <span>
                        The unit list couldn't be loaded, so units can't be
                        chosen yet. New lines use the company's canonical unit.
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void loadUnits()}
                      >
                        Try again
                      </Button>
                    </span>
                  </StatusBanner>
                </div>
              ) : null}
              <div data-tutorial="quotation-lines-header">
                <SectionHeading
                  title="Line items"
                  action={
                    <span className="text-caption text-ink-500">
                      Toggle margin per line
                    </span>
                  }
                />
              </div>
              <LineSelectionBar
                count={lineSelection.count}
                summary={lineSelection.summary}
                onDelete={lineSelection.deleteSelected}
                onClear={lineSelection.clear}
                canMoveUp={lineSelection.selectionActions.canMoveUp}
                canMoveDown={lineSelection.selectionActions.canMoveDown}
                onMoveUp={lineSelection.selectionActions.moveUp}
                onMoveDown={lineSelection.selectionActions.moveDown}
              />
              <LineDeleteNotice
                notice={lineSelection.notice}
                onUndo={lineSelection.undo}
                onDismiss={lineSelection.dismissNotice}
              />
              <ItemEditor
                items={items}
                currency={liveEntry}
                rowSelection={lineSelection.rowSelection}
                onRowSelect={lineSelection.onRowSelect}
                selectionActions={lineSelection.selectionActions}
                onMoveItem={onMoveItem}
                boughtQuantities={boughtQuantities}
                uomOptions={storedUoMs ?? []}
                uomPendingLabel={
                  storedUoMs === null
                    ? unitsError
                      ? "Units unavailable"
                      : "Loading units…"
                    : undefined
                }
                onAddItem={onAddItem}
                onRemoveItem={onRemoveItem}
                onChange={onChangeItem}
                onAddBullet={onAddBullet}
                onRemoveBullet={onRemoveBullet}
                onBulletChange={onBulletChange}
                onEnableSubItems={onEnableSubItems}
                onDisableSubItems={onDisableSubItems}
                onAddSubRow={onAddSubRow}
                onRemoveSubRow={onRemoveSubRow}
                onPatchSubRow={onPatchSubRow}
                onMoveSubRow={onMoveSubRow}
                onPasteSubRows={onPasteSubRows}
                onAddSubBullet={onAddSubBullet}
                onRemoveSubBullet={onRemoveSubBullet}
                onSubBulletChange={onSubBulletChange}
                onPasteItems={onPasteItems}
              />
            </div>
          )}
        </div>

        {liveEntry === null ? null : (
          <div className="xl:sticky xl:top-[80px] xl:self-start">
            <SummaryRail
              items={items}
              currency={liveEntry}
              pricing={quotationPricing}
              discountPercent={details.discountPercent}
              taxZone={details.taxZone}
              taxType={details.taxType}
              serviceCategory={details.serviceCategory}
            />
          </div>
        )}
      </div>

      {ready && liveEntry !== null && customerPreview !== null && breakdown !== null && quotationHTML !== null ? (
        <ReviewPanel
          customer={customerPreview}
          currency={liveEntry}
          internal={breakdown}
          quotationHTML={quotationHTML}
          approvalRequired={approvalRequired}
          userRole={userRole}
          sourceDraftId={sourceDraftId}
          draftRevisionKey={draftRevisionKey}
          onOpenApprovals={onOpenApprovals}
        />
      ) : null}
    </div>
  );
}
