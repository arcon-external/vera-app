// Issue #741: plausible December 2026 home data for the snapshot harness and
// the component tests. Indonesian customers, IDR amounts, real-shaped quote
// numbers. The shapes are the page's own (`HomeData`), so a fixture can never
// show a figure the sources cannot produce.

import type { HomeAwaiting, HomeDraft, HomeMonthPulse, HomePODraft, HomeQuotation, HomeSummary, Section } from "../../home";
import type { HomeData } from "../../useHomeData";

const ready = <T,>(data: T): Section<T> => ({ status: "ready", data });

export const HOME_FIXTURE_AS_OF = "2026-12-24T14:20:00+07:00";

export const HOME_FIXTURE_DRAFTS: HomeDraft[] = [
  {
    id: 412,
    label: "Draft 1",
    subject: "Panel MCC 400A dan kabel tray Gedung B",
    customerName: "PT Infineon Technologies Batam",
    updatedAt: "2026-12-24T13:58:00+07:00",
    itemCount: 14,
  },
  {
    id: 409,
    label: "Draft 2",
    subject: "Penggantian lampu LED high-bay area produksi",
    customerName: "PT Panasonic Industrial Devices Batam",
    updatedAt: "2026-12-24T10:12:00+07:00",
    itemCount: 6,
  },
  {
    id: 401,
    label: "Draft 3",
    subject: "Maintenance chiller Q1 2027",
    customerName: "PT Schneider Electric Manufacturing Batam",
    updatedAt: "2026-12-23T16:40:00+07:00",
    itemCount: 9,
  },
];

export const HOME_FIXTURE_PO_DRAFTS: HomePODraft[] = [
  {
    id: 88,
    poNumber: "",
    quoteNumber: "1504260061",
    customerName: "PT Panasonic Industrial Devices Batam",
    receivedDate: "2026-12-22",
    businessCategory: "",
    sourceState: "live",
  },
  {
    id: 86,
    poNumber: "PO/SEB/12/0457",
    quoteNumber: "",
    customerName: "PT Schneider Electric Manufacturing Batam",
    receivedDate: "2026-12-19",
    businessCategory: "FAB",
    sourceState: "never",
  },
  {
    id: 91,
    poNumber: "4500218837",
    quoteNumber: "1502260148",
    customerName: "PT Infineon Technologies Batam",
    receivedDate: "2026-12-23",
    businessCategory: "FM",
    sourceState: "live",
  },
];

const awaitingRow = (row: Omit<HomeAwaiting, "latestRevision" | "closed"> & { latestRevision?: number }): HomeAwaiting => ({
  latestRevision: 0,
  closed: false,
  ...row,
});

export const HOME_FIXTURE_AWAITING: HomeAwaiting[] = [
  awaitingRow({
    id: 301,
    quoteNumber: "1506260019",
    subject: "Supply safety equipment & APD",
    customerName: "PT McDermott Indonesia",
    savedPoCount: 0,
    draftPoCount: 0,
    leafCount: 7,
    remainingLeafCount: 7,
    validUntil: "2026-12-18",
    expiredUnclosed: true,
  }),
  awaitingRow({
    id: 318,
    quoteNumber: "1503260097",
    subject: "Instalasi grounding dan penangkal petir",
    customerName: "PT Schneider Electric Manufacturing Batam",
    latestRevision: 1,
    savedPoCount: 0,
    draftPoCount: 0,
    leafCount: 12,
    remainingLeafCount: 12,
    validUntil: "2026-12-28",
    expiredUnclosed: false,
  }),
  awaitingRow({
    id: 322,
    quoteNumber: "1502260152",
    subject: "Pengadaan UPS 20 kVA",
    customerName: "PT Infineon Technologies Batam",
    savedPoCount: 0,
    draftPoCount: 0,
    leafCount: 4,
    remainingLeafCount: 4,
    validUntil: "2027-01-06",
    expiredUnclosed: false,
  }),
];

export const HOME_FIXTURE_RECENT: HomeQuotation[] = [
  {
    id: 322,
    quoteNumber: "1502260152",
    customerName: "PT Infineon Technologies Batam",
    subject: "Pengadaan UPS 20 kVA",
    createdAt: "2026-12-23",
    revision: 0,
    displayGrand: "Rp486.750.000",
  },
  {
    id: 318,
    quoteNumber: "1503260097",
    customerName: "PT Schneider Electric Manufacturing Batam",
    subject: "Instalasi grounding dan penangkal petir",
    createdAt: "2026-12-22",
    revision: 1,
    displayGrand: "Rp128.400.000",
  },
  {
    id: 316,
    quoteNumber: "1505260034",
    customerName: "PT Epson Batam",
    subject: "Pengecatan lantai epoxy area loading",
    createdAt: "2026-12-21",
    revision: 0,
    displayGrand: "Rp214.900.000",
  },
];

// Daily saved-PO amounts, 1..24 December. Weekends are quiet, as in real data.
const DAILY_PO = [
  42_100_000, 61_800_000, 0, 88_400_000, 35_000_000, 0, 0, 74_900_000, 58_250_000, 96_300_000, 41_700_000,
  66_000_000, 0, 0, 112_450_000, 38_900_000, 71_200_000, 54_600_000, 29_800_000, 0, 0, 83_600_000,
  101_900_000, 71_600_000,
];

export const HOME_FIXTURE_MONTH: HomeMonthPulse = {
  amount: DAILY_PO.reduce((sum, value) => sum + value, 0),
  poCount: 37,
  marginBps: 1840,
  daily: DAILY_PO,
  daysInMonth: 31,
  remainder: { low: 410_000_000, base: 640_000_000, high: 905_000_000 },
  unsold: 842_600_000,
};

const STAFF_DAILY = [2, 1, 0, 3, 1, 0, 0, 2, 1, 2, 0, 1, 0, 0, 3, 1, 2, 1, 1, 0, 0, 1, 2, 1];

export const HOME_FIXTURE_SUMMARY: HomeSummary = {
  month: "2026-12",
  asOf: HOME_FIXTURE_AS_OF,
  currency: "IDR",
  quotationsIssued: 20,
  quotationsRevised: 6,
  quotedAmountMinor: 3_418_250_000,
  quotationsPerDay: STAFF_DAILY,
  purchaseOrdersReceived: 31,
};

const BASE: Omit<HomeData, "month" | "summary"> = {
  drafts: ready({ rows: HOME_FIXTURE_DRAFTS, total: 4 }),
  poDrafts: ready({ rows: HOME_FIXTURE_PO_DRAFTS, total: 3 }),
  awaiting: ready({ rows: HOME_FIXTURE_AWAITING, total: 9 }),
  recent: ready({ rows: HOME_FIXTURE_RECENT }),
};

export const HOME_DATA_ADMIN: HomeData = { ...BASE, month: ready(HOME_FIXTURE_MONTH), summary: null };
export const HOME_DATA_STAFF: HomeData = { ...BASE, month: null, summary: ready(HOME_FIXTURE_SUMMARY) };

/** A new organisation's first morning: every section answered, all empty. */
export const HOME_DATA_EMPTY: HomeData = {
  drafts: ready({ rows: [], total: 0 }),
  poDrafts: ready({ rows: [], total: 0 }),
  awaiting: ready({ rows: [], total: 0 }),
  recent: ready({ rows: [] }),
  month: null,
  summary: ready({
    ...HOME_FIXTURE_SUMMARY,
    quotationsIssued: 0,
    quotationsRevised: 0,
    quotedAmountMinor: 0,
    quotationsPerDay: Array.from({ length: 24 }, () => 0),
    purchaseOrdersReceived: 0,
  }),
};

/** An admin's empty organisation: the report answers with no POs and no forecast. */
export const HOME_DATA_ADMIN_EMPTY: HomeData = {
  ...HOME_DATA_EMPTY,
  summary: null,
  month: ready({
    ...HOME_FIXTURE_MONTH,
    amount: 0,
    poCount: 0,
    marginBps: null,
    daily: Array.from({ length: 24 }, () => 0),
    remainder: null,
    unsold: 0,
  }),
};

/**
 * Loading and partial failure on one page: drafts arrived, the PO drafts read
 * failed, the waiting queue and the month are still loading.
 */
export function homePartial(base: HomeData): HomeData {
  return {
    ...base,
    poDrafts: { status: "error", message: "Couldn't load purchase order drafts." },
    awaiting: { status: "loading" },
    recent: { status: "error", message: "Couldn't load recent quotations." },
    month: base.month === null ? null : { status: "loading" },
    summary: base.summary === null ? null : { status: "loading" },
  };
}

/**
 * A home source that answers every read with an empty page and never touches
 * a binding. App-level tests that are about another workspace use it so their
 * binding call counts stay about that workspace; the home's own reads are
 * covered by HomePage.dom.test.tsx against the real bindings module.
 */
export function quietHomeSource(): import("../../homeSource").HomeSource {
  return {
    drafts: async () => ({ rows: [], total: 0 }),
    poDrafts: async () => ({ rows: [], total: 0 }),
    awaiting: async () => ({ rows: [], total: 0 }),
    recent: async () => ({ rows: [] }),
    summary: async (month) => ({ ...HOME_FIXTURE_SUMMARY, month, quotationsIssued: 0, quotationsRevised: 0, quotedAmountMinor: 0, quotationsPerDay: [], purchaseOrdersReceived: 0 }),
    monthReport: async (range) => ({ ...HOME_FIXTURE_MONTH, amount: 0, poCount: 0, marginBps: null, daily: [], daysInMonth: range.daysInMonth, remainder: null, unsold: 0 }),
  };
}

/**
 * Issue #748: the reviewer's morning -- seven PO drafts with no business
 * category crowding out the quotation work. Rows differ by customer, quote
 * number and received date.
 */
const MANY_CUSTOMERS = [
  "PT Contoh Satu Batam",
  "PT Panasonic Industrial Devices Batam",
  "PT Schneider Electric Manufacturing Batam",
  "PT Infineon Technologies Batam",
  "PT Epson Batam",
  "PT McDermott Indonesia",
  "PT Sinar Mas Persada",
];
export const HOME_FIXTURE_PO_FIXES: HomePODraft[] = MANY_CUSTOMERS.map((customerName, index) => ({
  id: 200 + index,
  poNumber: "",
  quoteNumber: `15042600${50 + index}`,
  customerName,
  receivedDate: `2026-12-${String(24 - index).padStart(2, "0")}`,
  businessCategory: "",
  sourceState: "live",
}));

export const HOME_DATA_MANY_FIXES: HomeData = {
  ...HOME_DATA_ADMIN,
  poDrafts: ready({ rows: HOME_FIXTURE_PO_FIXES, total: 7 }),
  drafts: ready({ rows: HOME_FIXTURE_DRAFTS.slice(0, 2), total: 2 }),
};
export const HOME_DATA_MANY_FIXES_STAFF: HomeData = { ...HOME_DATA_MANY_FIXES, month: null, summary: HOME_DATA_STAFF.summary };

/** Ten distinct offers about to lapse (Purchase Order work, never grouped) plus quotation drafts: more than a page. */
export const HOME_DATA_MANY_OFFERS: HomeData = {
  ...HOME_DATA_ADMIN,
  poDrafts: ready({ rows: [], total: 0 }),
  drafts: ready({ rows: HOME_FIXTURE_DRAFTS.slice(0, 2), total: 2 }),
  awaiting: ready({
    rows: Array.from({ length: 10 }, (_, index) => ({
      ...HOME_FIXTURE_AWAITING[1],
      id: 500 + index,
      quoteNumber: `15032601${10 + index}`,
      subject: `Penawaran paket ${index + 1}`,
      validUntil: "2026-12-27",
      expiredUnclosed: false,
    })),
    total: 10,
  }),
};
