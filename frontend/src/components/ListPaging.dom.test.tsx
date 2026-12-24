// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArchivePage } from "./ArchivePage";
import { DraftsPage } from "./DraftsPage";
import { ToastProvider } from "../toast";
import { listPageSizeKey } from "../listPageSize";

// rc4 (#725): the quotation Archive and Drafts load one server page at a time
// with a debounced search and a remembered page size. The bindings are replaced
// at their module boundary; the pages, the shared hook, search field and pager
// are production code.

const m = vi.hoisted(() => ({
  archive: vi.fn(),
  drafts: vi.fn(),
  deleteDraft: vi.fn(),
  preview: vi.fn(),
  confirm: vi.fn(),
  catalogue: vi.fn(),
}));

vi.mock("@backend/backend/Quotation", () => ({
  ListQuotationsPage: (...a: unknown[]) => m.archive(...a),
  ListDraftsPage: (...a: unknown[]) => m.drafts(...a),
  DeleteDraft: (...a: unknown[]) => m.deleteDraft(...a),
  PreviewDeletion: (...a: unknown[]) => m.preview(...a),
  ConfirmDeletion: (...a: unknown[]) => m.confirm(...a),
  CreateDeletionChallenge: vi.fn(),
}));
vi.mock("@backend/backend/AdminAPI", () => ({
  GetCurrencyCatalogue: (...a: unknown[]) => m.catalogue(...a),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  for (const mock of Object.values(m)) mock.mockReset();
  m.catalogue.mockResolvedValue([]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

function qRow(id: number, over: Record<string, unknown> = {}) {
  return {
    ID: id,
    QuoteNumber: `15022600${String(id).padStart(2, "0")}`,
    RevisionNumber: 0,
    CustomerName: "PT. Buyer",
    Subject: `Subject ${id}`,
    Currency: "IDR",
    CreatedAt: "2026-10-02T10:00:00Z",
    GrandTotal: 1000,
    DisplayGrand: "1.000",
    Closed: false,
    ...over,
  };
}
function dRow(id: number) {
  return {
    ID: id,
    DisplayName: `Draft ${id}`,
    Label: "",
    Subject: "",
    CustomerName: "PT. Buyer",
    ItemCount: 2,
    UpdatedAt: "2026-10-02T10:00:00Z",
  };
}
function qPage(rows: unknown[], over: Record<string, unknown> = {}) {
  return {
    Quotations: rows,
    Page: 1,
    PageSize: 25,
    Total: rows.length,
    TotalPages: 1,
    ...over,
  };
}
function dPage(rows: unknown[], over: Record<string, unknown> = {}) {
  return { Drafts: rows, Page: 1, PageSize: 25, Total: rows.length, TotalPages: 1, ...over };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}
async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
async function renderArchive(userId: number | null = 5) {
  await act(async () => {
    root.render(
      <ToastProvider>
        <ArchivePage
          userId={userId}
          isAdmin
          onNewQuotation={() => undefined}
          onOpenQuotation={() => undefined}
        />
      </ToastProvider>
    );
  });
  await settle();
}
async function renderDrafts(userId: number | null = 5) {
  await act(async () => {
    root.render(
      <ToastProvider>
        <DraftsPage
          userId={userId}
          onNewQuotation={() => undefined}
          onOpenDraft={() => undefined}
        />
      </ToastProvider>
    );
  });
  await settle();
}
function field(label: string) {
  return container.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
}
function type(label: string, value: string) {
  const input = field(label);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function byLabel(label: string) {
  return container.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
}
function chooseSize(size: string) {
  act(() => byLabel("Rows per page").click());
  const option = [...document.querySelectorAll('[role="option"]')].find(
    (o) => o.textContent === size
  ) as HTMLElement;
  act(() => option.click());
}
const rowNumbers = () =>
  [...container.querySelectorAll("tbody tr")].map((tr) => tr.textContent ?? "");
const live = () => container.querySelector('[aria-live="polite"]')?.textContent ?? "";

describe("quotation archive paging and search", () => {
  it("asks for page 1 at the default size of 25", async () => {
    m.archive.mockResolvedValue(qPage([qRow(1)]));
    await renderArchive();
    expect(m.archive).toHaveBeenCalledTimes(1);
    expect(m.archive.mock.calls[0][0]).toMatchObject({ Page: 1, PageSize: 25, Search: "" });
  });

  it("starts at the size remembered for this user and list", async () => {
    window.localStorage.setItem(
      listPageSizeKey(5, "quotation-archive"),
      JSON.stringify({ version: 1, pageSize: 50 })
    );
    m.archive.mockResolvedValue(qPage([qRow(1)], { PageSize: 50 }));
    await renderArchive(5);
    expect(m.archive.mock.calls[0][0].PageSize).toBe(50);
  });

  it("debounces search by 250ms and goes back to page 1", async () => {
    m.archive.mockResolvedValue(qPage([qRow(1)], { Total: 60, TotalPages: 3 }));
    await renderArchive();
    m.archive.mockClear();
    type("Search quotations", "ac");
    await tick(100);
    type("Search quotations", "acme");
    await tick(200);
    expect(m.archive).not.toHaveBeenCalled();
    await tick(60);
    expect(m.archive).toHaveBeenCalledTimes(1);
    expect(m.archive.mock.calls[0][0]).toMatchObject({ Page: 1, Search: "acme" });
  });

  it("clears the search with Escape and with the Clear control", async () => {
    m.archive.mockResolvedValue(qPage([qRow(1)]));
    await renderArchive();
    type("Search quotations", "acme");
    await tick(300);
    m.archive.mockClear();
    act(() => {
      field("Search quotations").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    await settle();
    expect(field("Search quotations").value).toBe("");
    expect(m.archive.mock.calls.at(-1)?.[0]).toMatchObject({ Search: "" });
    type("Search quotations", "x");
    act(() => byLabel("Clear search").click());
    expect(field("Search quotations").value).toBe("");
  });

  it("keeps the old rows (dimmed) while the next page loads", async () => {
    m.archive.mockResolvedValueOnce(qPage([qRow(1)], { Total: 60, TotalPages: 3 }));
    await renderArchive();
    const next = deferred<unknown>();
    m.archive.mockReturnValueOnce(next.promise);
    act(() => byLabel("Next page").click());
    expect(rowNumbers()).toHaveLength(1);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(container.textContent).not.toContain("No quotations");
    await act(async () => next.resolve(qPage([qRow(2)], { Page: 2, Total: 60, TotalPages: 3 })));
    expect(rowNumbers()[0]).toContain("Subject 2");
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("discards an answer that arrives after a newer request", async () => {
    m.archive.mockResolvedValueOnce(qPage([qRow(1)]));
    await renderArchive();
    const slow = deferred<unknown>();
    const fast = deferred<unknown>();
    m.archive.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    type("Search quotations", "a");
    await tick(260);
    type("Search quotations", "ab");
    await tick(260);
    await act(async () => fast.resolve(qPage([qRow(2)])));
    await act(async () => slow.resolve(qPage([qRow(3)])));
    expect(rowNumbers()).toHaveLength(1);
    expect(rowNumbers()[0]).toContain("Subject 2");
  });

  it("changing rows per page remembers it and returns to page 1", async () => {
    m.archive.mockResolvedValue(qPage([qRow(1)], { Page: 1, Total: 80, TotalPages: 4 }));
    await renderArchive();
    act(() => byLabel("Page 3").click());
    await settle();
    m.archive.mockClear();
    chooseSize("50");
    await settle();
    expect(m.archive.mock.calls[0][0]).toMatchObject({ Page: 1, PageSize: 50 });
    expect(
      JSON.parse(window.localStorage.getItem(listPageSizeKey(5, "quotation-archive"))!)
    ).toMatchObject({ pageSize: 50 });
  });

  it("shows a no-match message with a Clear search button", async () => {
    m.archive.mockResolvedValueOnce(qPage([qRow(1)]));
    await renderArchive();
    m.archive.mockResolvedValueOnce(qPage([], { Total: 0 }));
    type("Search quotations", "zzz");
    await tick(300);
    expect(container.textContent).toContain("No quotations match “zzz”.");
    m.archive.mockResolvedValueOnce(qPage([qRow(1)]));
    const clear = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Clear search"
    ) as HTMLButtonElement;
    act(() => clear.click());
    await settle();
    expect(field("Search quotations").value).toBe("");
    expect(rowNumbers()).toHaveLength(1);
  });

  it("announces the result count politely", async () => {
    m.archive.mockResolvedValueOnce(qPage([qRow(1), qRow(2)], { Total: 2 }));
    await renderArchive();
    expect(live()).toContain("2 quotations");
  });

  it("steps back a page after deleting the only row of the last page", async () => {
    m.archive.mockResolvedValueOnce(qPage([qRow(7)], { Page: 1, Total: 26, TotalPages: 2 }));
    await renderArchive();
    m.archive.mockResolvedValueOnce(qPage([qRow(8)], { Page: 2, Total: 26, TotalPages: 2 }));
    act(() => byLabel("Next page").click());
    await settle();
    expect(rowNumbers()).toHaveLength(1);
    m.preview.mockResolvedValue({
      TargetType: "quotation", TargetID: 8, TargetUUID: "u", DocumentNumber: "1502260008",
      DocumentNumberLabel: "Quotation number", QuoteNumber: "1502260008", PONumber: "",
      CustomerName: "PT. Buyer", State: "saved", SourceMissing: false, Version: 1,
      Fingerprint: "f",
      Scopes: [{ Scope: "record", Available: true, UnavailableReason: "", RequiresChallenge: false,
        Removes: [{ Type: "quotation", ID: 8, UUID: "u", DocumentNumber: "x", SourceReference: "",
          Label: "Q", State: "saved", Version: 1, Revisions: [0], DocumentVersions: 0, HistoryEntries: 0 }],
        Preserves: [] }],
    });
    m.confirm.mockResolvedValue({ Outcome: { Removed: [], AuditIDs: [1] } });
    m.archive.mockClear();
    m.archive.mockResolvedValue(qPage([qRow(7)], { Page: 1, Total: 25, TotalPages: 1 }));
    act(() => byLabel("Delete quotation 1502260008").click());
    await settle();
    const reason = document.querySelector('input[aria-label="Deletion reason"], textarea[aria-label="Deletion reason"]') as HTMLInputElement;
    const set = (el: HTMLInputElement, v: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    set(reason, "duplicate entry");
    set(document.querySelector('[aria-label="Type 1502260008 to confirm"]') as HTMLInputElement, "1502260008");
    act(() => (document.querySelector('button[aria-label="Delete permanently"]') as HTMLButtonElement).click());
    await settle();
    expect(m.archive.mock.calls[0][0]).toMatchObject({ Page: 1 });
  });
});

describe("quotation drafts paging and search", () => {
  it("loads through ListDraftsPage at the default size", async () => {
    m.drafts.mockResolvedValue(dPage([dRow(1)]));
    await renderDrafts();
    expect(m.drafts.mock.calls[0][0]).toMatchObject({ Page: 1, PageSize: 25, Search: "" });
  });

  it("remembers its own size, separate from the archive's", async () => {
    window.localStorage.setItem(
      listPageSizeKey(5, "quotation-archive"),
      JSON.stringify({ version: 1, pageSize: 50 })
    );
    m.drafts.mockResolvedValue(dPage([dRow(1)]));
    await renderDrafts(5);
    expect(m.drafts.mock.calls[0][0].PageSize).toBe(25);
    chooseSize("10");
    await settle();
    expect(
      JSON.parse(window.localStorage.getItem(listPageSizeKey(5, "quotation-drafts"))!)
    ).toMatchObject({ pageSize: 10 });
  });

  it("debounces search and shows the no-match state", async () => {
    m.drafts.mockResolvedValueOnce(dPage([dRow(1)]));
    await renderDrafts();
    m.drafts.mockClear();
    m.drafts.mockResolvedValue(dPage([], { Total: 0 }));
    type("Search drafts", "zz");
    await tick(100);
    expect(m.drafts).not.toHaveBeenCalled();
    await tick(200);
    expect(m.drafts.mock.calls[0][0]).toMatchObject({ Page: 1, Search: "zz" });
    expect(container.textContent).toContain("No drafts match “zz”.");
  });

  it("discards an out-of-order answer", async () => {
    m.drafts.mockResolvedValueOnce(dPage([dRow(1)]));
    await renderDrafts();
    const slow = deferred<unknown>();
    const fast = deferred<unknown>();
    m.drafts.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    type("Search drafts", "a");
    await tick(260);
    type("Search drafts", "ab");
    await tick(260);
    await act(async () => fast.resolve(dPage([dRow(2)])));
    await act(async () => slow.resolve(dPage([dRow(3)])));
    expect(rowNumbers()).toHaveLength(1);
    expect(rowNumbers()[0]).toContain("Draft 2");
  });

  it("steps back a page after deleting the last row of a page", async () => {
    m.drafts.mockResolvedValueOnce(dPage([dRow(1)], { Total: 26, TotalPages: 2 }));
    await renderDrafts();
    m.drafts.mockResolvedValueOnce(dPage([dRow(9)], { Page: 2, Total: 26, TotalPages: 2 }));
    act(() => byLabel("Next page").click());
    await settle();
    m.deleteDraft.mockResolvedValue(undefined);
    m.drafts.mockClear();
    m.drafts.mockResolvedValue(dPage([dRow(1)], { Page: 1, Total: 25, TotalPages: 1 }));
    act(() => byLabel("Delete draft Draft 9").click());
    const confirm = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Confirm"
    ) as HTMLButtonElement;
    act(() => confirm.click());
    await settle();
    expect(m.drafts.mock.calls[0][0]).toMatchObject({ Page: 1 });
  });
});
