import {
  GetHomeSummary,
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
  drafts(): Promise<{ rows: HomeDraft[]; total: number }>;
  poDrafts(): Promise<{ rows: HomePODraft[]; total: number }>;
  awaiting(): Promise<{ rows: HomeAwaiting[]; total: number }>;
  recent(): Promise<{ rows: HomeQuotation[] }>;
  summary(month: string): Promise<HomeSummary>;
  monthReport(range: MonthRange, currency: string): Promise<HomeMonthPulse>;
}

export const HOME_QUEUE_PAGE_SIZE = 10;
export const HOME_RECENT_PAGE_SIZE = 3;

function sourceStateOfRow(row: backend.PurchaseOrderListRowDTO): string {
  if (row.SourceState === "live" || row.SourceState === "never" || row.SourceState === "former") {
    return row.SourceState;
  }
  return row.SourceMissing ? "never" : "live";
}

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
      const page = await ListPOSourceQuotations(
        new backend.POSourceQuery({ Search: "", Page: 1, HideUsed: false, Queue: "awaiting", ExcludePOID: 0 })
      );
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
      return GetHomeSummary(month);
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
