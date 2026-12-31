import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOME_IDR, HomeDashboard, HomePage, type HomeNavigation } from "./HomePage";
import { HOME_DATA_ADMIN, HOME_DATA_EMPTY, HOME_DATA_MANY_OFFERS, HOME_DATA_STAFF, HOME_FIXTURE_AS_OF, homePartial } from "./homeFixtures";
import { createHomeSource } from "../../homeSource";
import type { HomeData } from "../../useHomeData";
import { purchaseOrderReportMonthFixture } from "../../poReportFixtures";

const quotation = vi.hoisted(() => ({
  ListDraftsPage: vi.fn(),
  ListPurchaseOrders: vi.fn(),
  ListPOSourceQuotations: vi.fn(),
  ListQuotationsPage: vi.fn(),
  GetPurchaseOrderReport: vi.fn(),
  GetPurchaseOrderFulfillment: vi.fn(),
  GetHomeSummary: vi.fn(),
}));

vi.mock("@backend/backend/Quotation", () => quotation);
vi.mock("@backend/backend/AdminAPI", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(Object.keys(original).map((name) => [name, vi.fn()]));
});

const adminAPI = (await import("@backend/backend/AdminAPI")) as unknown as Record<string, ReturnType<typeof vi.fn>>;

function primeBindings() {
  quotation.ListDraftsPage.mockResolvedValue({
    Drafts: [
      { ID: 5, Label: "", Subject: "Panel MCC", CustomerName: "PT Infineon", UpdatedAt: "2026-12-24T06:00:00Z", ItemCount: 2 },
    ],
    Page: 1,
    PageSize: 10,
    Total: 1,
    TotalPages: 1,
  });
  quotation.ListPurchaseOrders.mockResolvedValue({
    PurchaseOrders: [
      {
        ID: 9,
        PONumber: "4500218837",
        QuoteNumber: "1502260148",
        CustomerName: "PT Epson",
        ReceivedDate: "2026-12-20",
        SourceState: "live",
        SourceMissing: false,
        BusinessCategory: "",
      },
    ],
    Customers: [],
    Page: 1,
    PageSize: 10,
    Total: 1,
    TotalPages: 1,
  });
  quotation.ListPOSourceQuotations.mockResolvedValue({
    Quotations: [
      {
        ID: 40,
        QuoteNumber: "1503260097",
        Subject: "Grounding",
        CustomerName: "PT Schneider",
        LatestRevision: 1,
        SavedPOCount: 0,
        DraftPOCount: 0,
        LeafCount: 4,
        RemainingLeafCount: 4,
        ValidUntil: "2026-12-27",
        ExpiredUnclosed: false,
        Closed: false,
      },
    ],
    Page: 1,
    PageSize: 15,
    Total: 9,
    TotalPages: 1,
  });
  quotation.ListQuotationsPage.mockResolvedValue({ Quotations: [], Page: 1, PageSize: 3, Total: 0, TotalPages: 0 });
  quotation.GetPurchaseOrderReport.mockResolvedValue(purchaseOrderReportMonthFixture());
  quotation.GetHomeSummary.mockResolvedValue({
    month: "2026-12",
    asOf: "2026-12-24T14:00:00+07:00",
    currency: "IDR",
    quotationsIssued: 3,
    quotationsRevised: 1,
    quotedAmountMinor: 250_000_000,
    quotationsPerDay: [1, 0, 3],
    purchaseOrdersReceived: 5,
  });
}

type NavSpy = ReturnType<typeof vi.fn<(...args: unknown[]) => void>>;

function navigation(): Record<keyof Required<HomeNavigation>, NavSpy> {
  return {
    onAction: vi.fn(),
    onNewQuotation: vi.fn(),
    onNewPurchaseOrder: vi.fn(),
    onOpenQuotation: vi.fn(),
    onOpenPurchaseOrders: vi.fn(),
    onOpenReports: vi.fn(),
    onOpenAdmin: vi.fn(),
    onViewDrafts: vi.fn(),
    onViewPODrafts: vi.fn(),
    onOpenArchive: vi.fn(),
    onOpenRecent: vi.fn(),
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  primeBindings();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

async function flush() {
  for (let index = 0; index < 5; index += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function renderDashboard(isAdmin: boolean) {
  const nav = navigation();
  const source = createHomeSource();
  await act(async () => {
    root.render(
      <HomeDashboard
        {...nav}
        source={source}
        displayName={isAdmin ? "Tristan" : "Rina"}
        isAdmin={isAdmin}
        currency={HOME_IDR}
        now={new Date("2026-12-24T07:20:00Z")}
      />
    );
  });
  await flush();
  return nav;
}

function renderPage(data: HomeData, isAdmin: boolean, onRetry = vi.fn()) {
  const nav = navigation();
  act(() => {
    root.render(
      <HomePage
        {...nav}
        data={data}
        asOf={HOME_FIXTURE_AS_OF}
        displayName="Tristan"
        isAdmin={isAdmin}
        currency={HOME_IDR}
        onRetry={onRetry}
      />
    );
  });
  return { nav, onRetry };
}

function button(label: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!found) throw new Error(`no button "${label}" in ${container.textContent}`);
  return found;
}

describe("HomeDashboard access (issue #741)", () => {
  it("staff make no admin call: no AdminAPI function and no report read", async () => {
    await renderDashboard(false);
    for (const [name, spy] of Object.entries(adminAPI)) {
      expect(spy, `AdminAPI.${name}`).not.toHaveBeenCalled();
    }
    expect(quotation.GetPurchaseOrderReport).not.toHaveBeenCalled();
    expect(quotation.GetPurchaseOrderFulfillment).not.toHaveBeenCalled();
    expect(quotation.GetHomeSummary).toHaveBeenCalledWith("2026-12");
    expect(container.textContent).toContain("Rp250.000.000");
    expect(container.textContent).toContain("quoted in 3 new and 1 revised quotations");
  });

  it("an admin reads the month report once and never the staff summary", async () => {
    await renderDashboard(true);
    expect(quotation.GetPurchaseOrderReport).toHaveBeenCalledTimes(1);
    expect(quotation.GetPurchaseOrderReport.mock.calls[0][0]).toMatchObject({
      from: "2026-12-01",
      to: "2027-01-01",
      bucket: "day",
      category: "all",
      currency: "IDR",
    });
    expect(quotation.GetHomeSummary).not.toHaveBeenCalled();
    expect(container.textContent).toContain("12 saved · margin 25.00%");
    expect(container.textContent).toContain("Rp190.000.000");
  });

  it("asks for the awaiting queue and counts waiting quotations from its total", async () => {
    await renderDashboard(false);
    expect(quotation.ListPOSourceQuotations.mock.calls[0][0]).toMatchObject({ Queue: "awaiting", Page: 1 });
    const waiting = [...container.querySelectorAll("dt")].find((dt) => dt.textContent === "Waiting for a PO");
    expect(waiting?.nextElementSibling?.textContent).toBe("9");
  });

  it("ranks the loaded rows: the fix, then the lapsing offer, then the draft", async () => {
    await renderDashboard(false);
    const kinds = [...container.querySelectorAll("[data-next-up]")].map((row) => row.getAttribute("data-next-up"));
    expect(kinds).toEqual(["fix-po", "create-po", "resume"]);
  });

  it("a failed read is shown in its section and the rest of the page still renders", async () => {
    quotation.ListPurchaseOrders.mockRejectedValue(new Error("boom"));
    await renderDashboard(false);
    expect(container.textContent).toContain("Couldn't load purchase order drafts. The list may be incomplete.");
    expect(container.querySelectorAll("[data-next-up]").length).toBe(2);
    quotation.ListPurchaseOrders.mockResolvedValue({ PurchaseOrders: [], Customers: [], Page: 1, PageSize: 10, Total: 0, TotalPages: 0 });
    const retry = [...container.querySelectorAll("button")].find((entry) => entry.textContent === "Try again");
    await act(async () => retry?.click());
    await flush();
    expect(quotation.ListPurchaseOrders).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("may be incomplete");
  });

  it("a failed summary read is a month-card error, not a crash", async () => {
    quotation.GetHomeSummary.mockRejectedValue(new Error("boom"));
    await renderDashboard(false);
    expect(container.textContent).toContain("Couldn't load this month's quotations.");
    expect(container.querySelectorAll("[data-next-up]").length).toBe(3);
  });
});

describe("HomePage routes every action (issue #741)", () => {
  it("sends each Next up verb to its real place", () => {
    const { nav } = renderPage(HOME_DATA_ADMIN, true);
    act(() => button("Fix purchase order draft 1504260061, PT Panasonic Industrial Devices Batam").click());
    act(() => button("Re-issue quotation 1506260019, PT McDermott Indonesia").click());
    act(() => button("Create a purchase order from quotation 1503260097, PT Schneider Electric Manufacturing Batam").click());
    act(() => button("Final Save purchase order draft 4500218837, PT Infineon Technologies Batam").click());
    act(() => button("Next page of Next up").click());
    act(() => button("Review: 3 quotation drafts in progress").click());
    expect(nav.onViewDrafts).toHaveBeenCalledTimes(1);
    expect(nav.onAction.mock.calls.map(([action]) => action)).toEqual([
      { kind: "fix-po", poId: 88 },
      { kind: "reissue", quotationId: 301 },
      { kind: "create-po", quotationId: 318, revision: 1 },
      { kind: "final-save", poId: 91 },
    ]);
  });

  it("pages over the grouped rows: a pager only when rows exceed the page, no expand controls (issue #748)", () => {
    renderPage(HOME_DATA_ADMIN, true);
    const rows = () => container.querySelectorAll("[data-next-up]").length;
    const range = () => container.querySelector('nav[aria-label="Next up pages"] [aria-live]')?.textContent;
    expect(rows()).toBe(5);
    expect(range()).toBe("1–5 of 6");
    const text = container.textContent ?? "";
    expect(text).not.toContain("View all");
    expect(text).not.toContain("Show all");
    expect(text).not.toContain("Show fewer");
    act(() => button("Next page of Next up").click());
    expect(rows()).toBe(1);
    expect(range()).toBe("6 of 6");
    expect(button("Next page of Next up").getAttribute("aria-disabled")).toBe("true");
    act(() => button("Previous page of Next up").click());
    expect(rows()).toBe(5);
    expect(range()).toBe("1–5 of 6");
    expect(button("Previous page of Next up").getAttribute("aria-disabled")).toBe("true");
  });

  it("page 1 keeps a place for every workspace: ten PO offers do not push the quotation drafts to page 2 (issue #748)", () => {
    renderPage(HOME_DATA_MANY_OFFERS, true);
    const kinds = () => [...container.querySelectorAll("[data-next-up]")].map((row) => row.getAttribute("data-next-up"));
    expect(kinds()).toHaveLength(5);
    expect(kinds()).toContain("resume");
    expect(container.querySelector('nav[aria-label="Next up pages"] [aria-live]')?.textContent).toBe("1–5 of 12");
    act(() => button("Next page of Next up").click());
    expect(kinds()).toHaveLength(5);
    act(() => container.querySelector<HTMLButtonElement>('[data-next-up-filter="po"]')!.click());
    expect(kinds()).toEqual(Array(5).fill("create-po"));
  });

  it("keeps focus on the pager button that was pressed, even when it becomes inactive (issue #748)", () => {
    renderPage(HOME_DATA_ADMIN, true);
    const next = button("Next page of Next up");
    next.focus();
    act(() => next.click());
    expect(document.activeElement).toBe(button("Next page of Next up"));
    expect(button("Next page of Next up").getAttribute("aria-disabled")).toBe("true");
  });

  it("no pager when every row fits on one page", () => {
    const fewer: HomeData = { ...HOME_DATA_STAFF, drafts: { status: "ready", data: { rows: [], total: 0 } } };
    renderPage(fewer, false);
    expect(container.querySelectorAll("[data-next-up]").length).toBe(5);
    expect(container.querySelector('nav[aria-label="Next up pages"]')).toBeNull();
  });

  it("workspace chips come from the registry, only with two or more workspaces, and a filter resets to page 1 (issue #748)", () => {
    renderPage(HOME_DATA_ADMIN, true);
    const chips = () => [...container.querySelectorAll("[data-next-up-filter]")].map((chip) => chip.getAttribute("data-next-up-filter"));
    expect(chips()).toEqual(["all", "quotation", "po"]);
    act(() => button("Next page of Next up").click());
    expect(container.querySelectorAll("[data-next-up]").length).toBe(1);
    act(() => container.querySelector<HTMLButtonElement>('[data-next-up-filter="quotation"]')!.click());
    expect([...container.querySelectorAll("[data-next-up]")].map((row) => row.getAttribute("data-next-up"))).toEqual(["reissue", "group"]);
    expect(container.querySelector('nav[aria-label="Next up pages"]')).toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[data-next-up-filter="po"]')!.click());
    expect(container.querySelectorAll("[data-next-up]").length).toBe(4);
    act(() => container.querySelector<HTMLButtonElement>('[data-next-up-filter="all"]')!.click());
    expect(container.querySelectorAll("[data-next-up]").length).toBe(5);
    const onlyPO: HomeData = { ...HOME_DATA_ADMIN, drafts: { status: "ready", data: { rows: [], total: 0 } }, awaiting: { status: "ready", data: { rows: [], total: 0 } } };
    renderPage(onlyPO, true);
    expect(chips()).toEqual([]);
  });

  it("side by side, rows per page follow the measured list height and a resize keeps the first row on screen (issue #748)", () => {
    let listHeight = 76 * 3;
    const callbacks: (() => void)[] = [];
    const heightSpy = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => listHeight);
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { callbacks.push(cb); } observe() {} disconnect() {} });
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
    try {
      renderPage(HOME_DATA_ADMIN, true);
      const range = () => container.querySelector('nav[aria-label="Next up pages"] [aria-live]')?.textContent;
      expect(range()).toBe("1–3 of 6");
      act(() => button("Next page of Next up").click());
      expect(range()).toBe("4–6 of 6");
      listHeight = 76 * 4;
      act(() => callbacks.forEach((cb) => cb()));
      expect(range()).toBe("1–4 of 6");
      expect(container.querySelectorAll("[data-next-up]").length).toBe(4);
      listHeight = 76 * 8;
      act(() => callbacks.forEach((cb) => cb()));
      expect(container.querySelector('nav[aria-label="Next up pages"]')).toBeNull();
      expect(container.querySelectorAll("[data-next-up]").length).toBe(6);
    } finally {
      heightSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("header links follow the filter, not a fixed pair (issue #748)", () => {
    const links = () => [...container.querySelectorAll("[data-next-up-link]")].map((link) => link.getAttribute("aria-label"));
    const chip = (id: string) => act(() => container.querySelector<HTMLButtonElement>(`[data-next-up-filter="${id}"]`)!.click());
    renderPage(HOME_DATA_ADMIN, true);
    expect(links()).toEqual(["Open quotation drafts", "Open purchase order drafts"]);
    chip("quotation");
    expect(links()).toEqual(["Open quotation drafts"]);
    chip("po");
    expect(links()).toEqual(["Open purchase order drafts"]);
    chip("all");
    expect(links()).toHaveLength(2);
  });

  it("collapsed with only PO rows shows only the PO link; nothing to show means no links", () => {
    const links = () => [...container.querySelectorAll("[data-next-up-link]")].map((link) => link.getAttribute("aria-label"));
    const onlyPO: HomeData = { ...HOME_DATA_ADMIN, drafts: { status: "ready", data: { rows: [], total: 0 } }, awaiting: { status: "ready", data: { rows: [], total: 0 } } };
    renderPage(onlyPO, true);
    expect(links()).toEqual(["Open purchase order drafts"]);
    renderPage(HOME_DATA_EMPTY, false);
    expect(links()).toEqual([]);
  });

  it("the header links are not a breadcrumb: no chevron inside them (issue #748)", () => {
    renderPage(HOME_DATA_ADMIN, true);
    for (const link of container.querySelectorAll("[data-next-up-link]")) {
      expect(link.querySelector('path[d="M9 6l6 6-6 6"]')).toBeNull();
    }
  });

  it("keeps every workspace one click away, Reports and Admin for an admin only", () => {
    const { nav } = renderPage(HOME_DATA_ADMIN, true);
    act(() => button("Open Quotation").click());
    act(() => button("Open Purchase Orders").click());
    act(() => button("Open Reports").click());
    act(() => button("Open Admin Dashboard").click());
    expect(nav.onOpenQuotation).toHaveBeenCalledTimes(1);
    expect(nav.onOpenPurchaseOrders).toHaveBeenCalledTimes(1);
    expect(nav.onOpenReports).toHaveBeenCalledTimes(1);
    expect(nav.onOpenAdmin).toHaveBeenCalledTimes(1);
    for (const label of ["Delivery Order (coming later)", "Invoice (coming later)"]) {
      expect(button(label).disabled).toBe(true);
      expect(button(label).getAttribute("aria-disabled")).toBe("true");
    }

    renderPage(HOME_DATA_STAFF, false);
    expect(container.querySelector('button[aria-label="Open Reports"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Open Admin Dashboard"]')).toBeNull();
  });

  it("places Workspaces above Next up and the monthly and recent cards", () => {
    const { nav } = renderPage(HOME_DATA_ADMIN, true);
    const header = container.querySelector("header")!;
    const workspaces = container.querySelector('nav[aria-label="Workspaces"]')!;
    const heading = (text: string) => [...container.querySelectorAll("h2")].find((entry) => entry.textContent === text)!;
    expect(header.compareDocumentPosition(workspaces) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(workspaces.compareDocumentPosition(heading("Next up")) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(workspaces.compareDocumentPosition(heading("December")) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(workspaces.compareDocumentPosition(heading("Recent quotations")) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    const grid = workspaces.querySelector("ul")!;
    expect(grid.className).toContain("grid-cols-2");
    expect(grid.className).toContain("xl:grid-cols-6");
    expect([...workspaces.querySelectorAll("button")].map((entry) => entry.getAttribute("aria-label"))).toEqual([
      "Open Quotation",
      "Open Purchase Orders",
      "Open Reports",
      "Open Admin Dashboard",
      "Delivery Order (coming later)",
      "Invoice (coming later)",
    ]);
    act(() => button("Open Quotation").click());
    act(() => button("Open Purchase Orders").click());
    act(() => button("Open Reports").click());
    act(() => button("Open Admin Dashboard").click());
    expect(nav.onOpenQuotation).toHaveBeenCalledTimes(1);
    expect(nav.onOpenPurchaseOrders).toHaveBeenCalledTimes(1);
    expect(nav.onOpenReports).toHaveBeenCalledTimes(1);
    expect(nav.onOpenAdmin).toHaveBeenCalledTimes(1);
    for (const label of ["Delivery Order (coming later)", "Invoice (coming later)"]) {
      expect(button(label).disabled).toBe(true);
      expect(button(label).getAttribute("aria-disabled")).toBe("true");
    }
  });

  it("wires the header, the list links and the recent rows", () => {
    const { nav } = renderPage(HOME_DATA_STAFF, false);
    act(() => button("New quotation").click());
    act(() => button("New purchase order").click());
    act(() => button("Open quotation drafts").click());
    act(() => button("Open purchase order drafts").click());
    act(() => button("Open the quotation archive").click());
    act(() => button("Open quotation 1503260097, PT Schneider Electric Manufacturing Batam").click());
    expect(nav.onNewQuotation).toHaveBeenCalledTimes(1);
    expect(nav.onNewPurchaseOrder).toHaveBeenCalledTimes(1);
    expect(nav.onViewDrafts).toHaveBeenCalledTimes(1);
    expect(nav.onViewPODrafts).toHaveBeenCalledTimes(1);
    expect(nav.onOpenArchive).toHaveBeenCalledTimes(1);
    expect(nav.onOpenRecent).toHaveBeenCalledWith(318, 1);
  });

  it("names the one thing that matters in the header", () => {
    renderPage(HOME_DATA_ADMIN, true);
    expect(container.textContent).toContain("2 purchase orders need a fix before Final Save.");
  });

  it("retries only the section that failed", () => {
    const { onRetry } = renderPage(homePartial(HOME_DATA_ADMIN), true);
    const retries = [...container.querySelectorAll("button")].filter((entry) => entry.textContent === "Try again");
    expect(retries.length).toBe(2);
    act(() => retries[0].click());
    act(() => retries[1].click());
    expect(onRetry.mock.calls.map(([key]) => key)).toEqual(["poDrafts", "recent"]);
  });

  it("marks the month chart's plot area for the crosshair cursor", () => {
    renderPage(HOME_DATA_ADMIN, true);
    expect(container.querySelectorAll("[data-chart-surface]").length).toBe(1);
  });
});
