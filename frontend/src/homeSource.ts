// Issue #741 phase 2: where the home dashboard's figures come from.
//
// `HomeSource` is the page's only transport. Each read is one section of the
// page, loaded on its own, so a failed read shows "Couldn't load …" in that
// section while the rest still renders. The split between the two groups is
// the access rule: staff use only the first group; the second is admin-only
// (#683 made the purchase-order report admin-only) and `useHomeData` never
// calls it for staff. `homeSource.dom.test.tsx` proves that against the real
// bindings module.

import {
  GetPurchaseOrderReport,
  ListDraftsPage,
  ListPOSourceQuotations,
  ListPurchaseOrders,
  ListQuotationsPage,
} from "@backend/backend/Quotation";
import { backend, poreport } from "@backend/models";
import type {
  HomeAwaiting,
  HomeDraft,
  HomeMonthPulse,
  HomePODraft,
  HomeQuotation,
  HomeSummary,
  MonthRange,
} from "./home";
import { normalizePurchaseOrderReport } from "./poReport";

export interface HomeSource {
  /** Your own quotation drafts, newest edit first. */
  drafts(): Promise<{ rows: HomeDraft[]; total: number }>;
  /** Purchase-order drafts across the organisation, newest received first. */
  poDrafts(): Promise<{ rows: HomePODraft[]; total: number }>;
  /** Quotations waiting for a PO; `total` is the full waiting count. */
  awaiting(): Promise<{ rows: HomeAwaiting[]; total: number }>;
  /** The newest quotations. */
  recent(): Promise<{ rows: HomeQuotation[] }>;
  /** Staff month card: GET /v1/home/summary. */
  summary(month: string): Promise<HomeSummary>;
  /** Admin only: the month's purchase-order report. */
  monthReport(range: MonthRange, currency: string): Promise<HomeMonthPulse>;
}

/** How many rows each queue read asks for; the page shows at most seven. */
export const HOME_QUEUE_PAGE_SIZE = 10;
export const HOME_RECENT_PAGE_SIZE = 3;

type Binding = (...args: unknown[]) => Promise<unknown>;

/**
 * The home summary binding. The desktop's Go side adds `GetHomeSummary` with
 * the server read (#741, backend half); until the generated bindings carry it,
 * it is looked up on the Wails runtime by name so this module compiles either
 * way. A missing binding is a load error in the month card, never a crash.
 */
function homeSummaryBinding(): Binding {
  const runtime = (globalThis as { go?: { backend?: { Quotation?: Record<string, Binding | undefined> } } }).go;
  const binding = runtime?.backend?.Quotation?.GetHomeSummary;
  if (typeof binding !== "function") {
    throw new Error("This version of Vera cannot read the month summary yet.");
  }
  return binding;
}

function sourceStateOfRow(row: backend.PurchaseOrderListRowDTO): string {
  if (row.SourceState === "live" || row.SourceState === "never" || row.SourceState === "former") {
    return row.SourceState;
  }
  // An older server sends only SourceMissing; a missing source cannot be live.
  return row.SourceMissing ? "never" : "live";
}

/** Maps the report to the admin month card; the server owns every figure. */
export function monthPulseFromReport(raw: poreport.Report, range: MonthRange): HomeMonthPulse {
  const report = normalizePurchaseOrderReport(raw);
  const summary = report.monthSummary;
  const actual = summary?.actual ?? report.totals;
  const today = summary?.asOf ?? `${range.month}-${String(range.day).padStart(2, "0")}`;
  const daily = report.periods
    .filter((period) => period.periodStart.slice(0, 10) <= today)
    .map((period) => period.amountMinor);
  const remainder = summary?.projection.remainder;
  return {
    amount: actual.amountMinor,
    poCount: actual.poCount,
    marginBps: actual.marginBps,
    daily,
    daysInMonth: range.daysInMonth,
    remainder: remainder ? { low: remainder.low, base: remainder.base, high: remainder.high } : null,
    unsold: report.pipeline.unsoldAmountMinor,
  };
}

/** The production source: the desktop's Wails bindings. */
export function createHomeSource(): HomeSource {
  return {
    async drafts() {
      const page = await ListDraftsPage(
        new backend.ListPageQuery({ Page: 1, PageSize: HOME_QUEUE_PAGE_SIZE, Search: "" })
      );
      return {
        rows: (page.Drafts ?? []).map((row) => ({
          id: row.ID,
          label: row.Label ?? "",
          subject: row.Subject ?? "",
          customerName: row.CustomerName ?? "",
          updatedAt: row.UpdatedAt,
          itemCount: row.ItemCount ?? 0,
        })),
        total: page.Total ?? 0,
      };
    },
    async poDrafts() {
      const page = await ListPurchaseOrders(
        new backend.PurchaseOrderListQuery({
          Search: "",
          State: "draft",
          CustomerIDs: [],
          ReceivedFrom: "",
          ReceivedTo: "",
          SourceMissing: "any",
          Category: "",
          Page: 1,
          PageSize: HOME_QUEUE_PAGE_SIZE,
        })
      );
      return {
        rows: (page.PurchaseOrders ?? []).map((row) => ({
          id: row.ID,
          poNumber: row.PONumber ?? "",
          quoteNumber: row.QuoteNumber ?? "",
          customerName: row.CustomerName ?? "",
          receivedDate: row.ReceivedDate ?? "",
          businessCategory: row.BusinessCategory ?? "",
          sourceState: sourceStateOfRow(row),
        })),
        total: page.Total ?? 0,
      };
    },
    async awaiting() {
      // `Queue` is the #741 filter; the generated query type predates it, so
      // it rides along by name. The server answers only awaiting rows.
      const query = Object.assign(
        new backend.POSourceQuery({ Search: "", Page: 1, HideUsed: false, ExcludePOID: 0 }),
        { Queue: "awaiting" }
      );
      const page = await ListPOSourceQuotations(query);
      return {
        rows: (page.Quotations ?? []).map((row) => ({
          id: row.ID,
          quoteNumber: row.QuoteNumber,
          subject: row.Subject ?? "",
          customerName: row.CustomerName ?? "",
          latestRevision: row.LatestRevision ?? 0,
          savedPoCount: row.SavedPOCount ?? 0,
          draftPoCount: row.DraftPOCount ?? 0,
          leafCount: row.LeafCount ?? 0,
          remainingLeafCount: row.RemainingLeafCount ?? 0,
          validUntil: row.ValidUntil ?? null,
          expiredUnclosed: row.ExpiredUnclosed ?? false,
          closed: row.Closed ?? false,
        })),
        total: page.Total ?? 0,
      };
    },
    async recent() {
      const page = await ListQuotationsPage(
        new backend.ListPageQuery({ Page: 1, PageSize: HOME_RECENT_PAGE_SIZE, Search: "" })
      );
      return {
        rows: (page.Quotations ?? []).map((row) => ({
          id: row.ID,
          quoteNumber: row.QuoteNumber,
          customerName: row.CustomerName ?? "",
          subject: row.Subject ?? "",
          createdAt: row.CreatedAt,
          revision: row.RevisionNumber ?? 0,
          displayGrand: row.DisplayGrand ?? "",
        })),
      };
    },
    async summary(month) {
      return (await homeSummaryBinding()(month)) as HomeSummary;
    },
    async monthReport(range, currency) {
      const raw = await GetPurchaseOrderReport(
        new poreport.Query({
          from: range.from,
          to: range.to,
          bucket: "day",
          category: "all",
          currency,
        })
      );
      return monthPulseFromReport(raw, range);
    },
  };
}
