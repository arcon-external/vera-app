import { describe, expect, it } from "vitest";
import {
  availabilityLeafKey,
  canConfirm,
  canContinue,
  draftOf,
  initialPOSourceSelectorState,
  isExpiredUnclosed,
  PO_SOURCE_SEARCH_PAUSE_MS,
  poSourceQueryDelay,
  poSourceSelectorReducer,
  quotationBlocked,
  selectionOf,
  sortPOSourceRows,
  tabStopIndex,
  visibleRows,
} from "./poSelector";
import type {
  POSourceQuotation,
  POSourceRevision,
  POSourceSelectorState,
} from "./poSelector";

function quotation(overrides: Partial<POSourceQuotation> = {}): POSourceQuotation {
  return {
    id: 12,
    quoteNumber: "1502260001",
    subject: "Electrical installation",
    customerName: "PT. Infineon Technologies Batam",
    latestRevision: 1,
    issuedRevisionCount: 2,
    activePO: null,
    allBought: false,
    leafCount: 2,
    remainingLeafCount: 2,
    savedPoCount: 0,
    draftPoCount: 0,
    legacyHeaderDiscount: false,
    closed: false,
    closedAt: null,
    closedReason: "",
    validUntil: null,
    expiredUnclosed: false,
    ...overrides,
  };
}

function revisions(...numbers: number[]): POSourceRevision[] {
  return numbers.map((revision) => ({
    revision,
    issuedAt: "2026-10-20T10:00:00+07:00",
  }));
}

function run(
  actions: Parameters<typeof poSourceSelectorReducer>[1][],
  start: POSourceSelectorState = initialPOSourceSelectorState
): POSourceSelectorState {
  return actions.reduce(poSourceSelectorReducer, start);
}

function atRevisionStep(
  revisionList: POSourceRevision[],
  overrides: Partial<POSourceSelectorState> = {}
): POSourceSelectorState {
  return run(
    [
      { type: "rowsLoaded", page: pageOf(quotation()) },
      { type: "quotationSelected", quotation: quotation() },
      {
        type: "revisionsLoaded",
        quotationId: quotation().id,
        revisions: revisionList,
      },
    ],
    { ...initialPOSourceSelectorState, ...overrides }
  );
}

function pageOf(...rows: POSourceQuotation[]) {
  return {
    quotations: rows,
    page: 1,
    pageSize: 15,
    total: rows.length,
    totalPages: 1,
  };
}

describe("PO source selector state machine (issue #467)", () => {
  it("starts on step 1 with nothing selected and linking impossible", () => {
    const state = initialPOSourceSelectorState;
    expect(state.step).toBe(1);
    expect(state.selected).toBeNull();
    expect(state.selectedRevision).toBeNull();
    expect(selectionOf(state)).toBeNull();
    expect(canContinue(state)).toBe(false);
    expect(canConfirm(state)).toBe(false);
  });

  it("moves to step 2 when a Quotation is chosen and forgets stale revisions", () => {
    const state = run([
      { type: "rowsLoaded", page: pageOf(quotation()) },
      { type: "quotationSelected", quotation: quotation() },
    ]);
    expect(state.step).toBe(2);
    expect(state.selected?.id).toBe(12);
    expect(state.revisions).toEqual([]);
    expect(state.selectedRevision).toBeNull();
    expect(canContinue(state)).toBe(false);
    expect(canConfirm(state)).toBe(false);
  });

  it("auto-selects the sole issued revision and enables linking", () => {
    const state = atRevisionStep(revisions(0));
    expect(state.revisionsLoading).toBe(false);
    expect(state.selectedRevision).toBe(0);
    expect(canContinue(state)).toBe(true);
    expect(canConfirm(state)).toBe(true);
    expect(state.step).toBe(2);
  });

  it("does not guess when several revisions exist", () => {
    const state = atRevisionStep(revisions(1, 0));
    expect(state.selectedRevision).toBeNull();
    expect(canContinue(state)).toBe(false);
    expect(canConfirm(state)).toBe(false);

    const chosen = poSourceSelectorReducer(state, {
      type: "revisionSelected",
      revision: 0,
    });
    expect(chosen.selectedRevision).toBe(0);
    expect(canContinue(chosen)).toBe(true);
    expect(canConfirm(chosen)).toBe(true);
  });

  it("confirms at step 2 only with a complete pair and stays on step 2", () => {
    const incomplete = atRevisionStep(revisions(1, 0));
    const ignored = poSourceSelectorReducer(incomplete, { type: "confirmStarted" });
    expect(ignored.step).toBe(2);
    expect(ignored.confirming).toBe(false);
    expect(selectionOf(ignored)).toBeNull();

    const complete = poSourceSelectorReducer(incomplete, {
      type: "revisionSelected",
      revision: 1,
    });
    expect(selectionOf(complete)).toEqual({ quotationId: 12, revisionNumber: 1 });
    const confirming = poSourceSelectorReducer(complete, { type: "confirmStarted" });
    expect(confirming.step).toBe(2);
    expect(confirming.confirming).toBe(true);
    expect(confirming.confirmError).toBeNull();
    expect(canConfirm(confirming)).toBe(false);
  });

  it("keeps Confirm disabled until the selection is complete", () => {
    const complete = atRevisionStep(revisions(0));
    expect(complete.step).toBe(2);
    expect(canConfirm(complete)).toBe(true);

    const broken: POSourceSelectorState = { ...complete, selectedRevision: null };
    expect(canConfirm(broken)).toBe(false);
    expect(selectionOf(broken)).toBeNull();

    const noQuotation: POSourceSelectorState = { ...complete, selected: null };
    expect(canConfirm(noQuotation)).toBe(false);

    const loading: POSourceSelectorState = { ...complete, revisionsLoading: true };
    expect(canConfirm(loading)).toBe(false);
  });

  it("navigates back to step 1, clearing the chosen Quotation and confirm state", () => {
    const complete = run([
      { type: "rowsLoaded", page: pageOf(quotation()) },
      { type: "quotationSelected", quotation: quotation() },
      { type: "revisionsLoaded", quotationId: 12, revisions: revisions(1, 0) },
      { type: "revisionSelected", revision: 0 },
      { type: "confirmStarted" },
      { type: "confirmFailed", error: "This quotation is closed" },
    ]);

    const backToQuotations = poSourceSelectorReducer(complete, { type: "back" });
    expect(backToQuotations.step).toBe(1);
    expect(backToQuotations.selected).toBeNull();
    expect(backToQuotations.selectedRevision).toBeNull();
    expect(backToQuotations.revisions).toEqual([]);
    expect(backToQuotations.confirming).toBe(false);
    expect(backToQuotations.confirmError).toBeNull();

    expect(poSourceSelectorReducer(backToQuotations, { type: "back" })).toEqual(
      backToQuotations
    );
  });

  it("selects both partly bought and valid Target met (allBought) Quotations", () => {
    const partial = quotation({
      activePO: { id: 21, state: "saved" },
      savedPoCount: 1,
      remainingLeafCount: 1,
    });
    const selected = run([
      { type: "rowsLoaded", page: pageOf(partial) },
      { type: "quotationSelected", quotation: partial },
    ]);
    expect(selected.step).toBe(2);
    expect(selected.selected).toEqual(partial);

    const allBought = quotation({
      activePO: { id: 22, state: "saved" },
      allBought: true,
      remainingLeafCount: 0,
      savedPoCount: 2,
    });
    const repurchased = run([
      { type: "rowsLoaded", page: pageOf(allBought) },
      { type: "quotationSelected", quotation: allBought },
    ]);
    expect(repurchased.step).toBe(2);
    expect(repurchased.selected).toEqual(allBought);
  });

  it("allows expired quotations in entry and link modes, still blocks closed, and never blocks repair", () => {
    const expired = quotation({
      id: 19,
      quoteNumber: "1502260019",
      validUntil: "2026-01-10",
      expiredUnclosed: true,
    });
    expect(isExpiredUnclosed(expired)).toBe(true);
    expect(quotationBlocked(expired)).toBe(false);
    expect(quotationBlocked(expired, { mode: "entry" })).toBe(false);
    expect(quotationBlocked(expired, { mode: "repair" })).toBe(false);
    expect(
      quotationBlocked(expired, { mode: "link", receivedDate: "2026-01-10" })
    ).toBe(false);
    expect(
      quotationBlocked(expired, { mode: "link", receivedDate: "2026-01-05" })
    ).toBe(false);
    expect(
      quotationBlocked(expired, { mode: "link", receivedDate: "2026-01-11" })
    ).toBe(false);

    const closed = quotation({
      id: 20,
      quoteNumber: "1502260020",
      closed: true,
      validUntil: "2026-01-10",
      expiredUnclosed: false,
    });
    expect(quotationBlocked(closed)).toBe(true);
    expect(quotationBlocked(closed, { mode: "entry" })).toBe(true);
    expect(
      quotationBlocked(closed, { mode: "link", receivedDate: "2026-01-05" })
    ).toBe(true);
    expect(quotationBlocked(closed, { mode: "repair" })).toBe(false);

    const entry = run([
      { type: "rowsLoaded", page: pageOf(expired) },
      { type: "quotationSelected", quotation: expired },
    ]);
    expect(entry.step).toBe(2);
    expect(entry.selected).toEqual(expired);

    const linkOnTime = run([
      { type: "rowsLoaded", page: pageOf(expired) },
      {
        type: "quotationSelected",
        quotation: expired,
        mode: "link",
        receivedDate: "2026-01-05",
      },
    ]);
    expect(linkOnTime.step).toBe(2);
    expect(linkOnTime.selected).toEqual(expired);

    const linkLate = run([
      { type: "rowsLoaded", page: pageOf(expired) },
      {
        type: "quotationSelected",
        quotation: expired,
        mode: "link",
        receivedDate: "2026-01-15",
      },
    ]);
    expect(linkLate.step).toBe(2);
    expect(linkLate.selected).toEqual(expired);

    const closedEntry = run([
      { type: "rowsLoaded", page: pageOf(closed) },
      { type: "quotationSelected", quotation: closed },
    ]);
    expect(closedEntry.step).toBe(1);
    expect(closedEntry.selected).toBeNull();

    const repair = run([
      { type: "rowsLoaded", page: pageOf(expired) },
      { type: "quotationSelected", quotation: expired, mode: "repair" },
    ]);
    expect(repair.step).toBe(2);
    expect(repair.selected).toEqual(expired);
  });

  it("offers the draft action but never for a saved record", () => {
    expect(draftOf(quotation({ activePO: { id: 20, state: "draft" } }))).toEqual({
      id: 20,
      state: "draft",
    });
    expect(draftOf(quotation({ activePO: { id: 21, state: "saved" } }))).toBeNull();
    expect(draftOf(quotation())).toBeNull();
  });

  it("hides only expired-unclosed rows under hideUsed, keeping valid allBought and closed rows visible", () => {
    const available = quotation({ id: 1, quoteNumber: "1502260001" });
    const partial = quotation({
      id: 2,
      quoteNumber: "1502260002",
      activePO: { id: 20, state: "saved" },
      savedPoCount: 1,
      remainingLeafCount: 1,
    });
    const allBought = quotation({
      id: 3,
      quoteNumber: "1502260003",
      activePO: { id: 21, state: "saved" },
      allBought: true,
      savedPoCount: 2,
      remainingLeafCount: 0,
    });
    const expired = quotation({
      id: 4,
      quoteNumber: "1502260004",
      validUntil: "2026-01-01",
      expiredUnclosed: true,
    });
    const closed = quotation({
      id: 5,
      quoteNumber: "1502260005",
      closed: true,
      validUntil: "2026-01-01",
      expiredUnclosed: false,
    });
    expect(
      visibleRows([available, partial, allBought, expired, closed], false)
    ).toEqual([available, partial, allBought, expired, closed]);
    expect(
      visibleRows([available, partial, allBought, expired, closed], true)
    ).toEqual([available, partial, allBought, closed]);
    const state = run([
      { type: "rowsLoaded", page: pageOf(available, partial) },
      { type: "hideUsedChanged", hideUsed: true },
    ]);
    expect(state.hideUsed).toBe(true);
    expect(state.page).toBe(1);
  });

  it("resets to page 1 when search or the filter changes", () => {
    const onPageTwo = run(
      [{ type: "pageChanged", page: 2 }],
      { ...initialPOSourceSelectorState, page: 2 }
    );
    const searched = poSourceSelectorReducer(onPageTwo, {
      type: "searchChanged",
      search: "infineon",
    });
    expect(searched.search).toBe("infineon");
    expect(searched.page).toBe(1);

    const filtered = poSourceSelectorReducer(onPageTwo, {
      type: "hideUsedChanged",
      hideUsed: true,
    });
    expect(filtered.page).toBe(1);
  });

  it("ignores a revision answer for a Quotation that is no longer selected", () => {
    const state = run([
      { type: "rowsLoaded", page: pageOf(quotation()) },
      { type: "quotationSelected", quotation: quotation() },
      { type: "revisionsLoaded", quotationId: 99, revisions: revisions(0) },
    ]);
    expect(state.revisions).toEqual([]);
    expect(state.selectedRevision).toBeNull();
  });

  it("surfaces a failed revalidation at step 2 and keeps linking available", () => {
    const complete = run([
      { type: "rowsLoaded", page: pageOf(quotation()) },
      { type: "quotationSelected", quotation: quotation() },
      { type: "revisionsLoaded", quotationId: 12, revisions: revisions(0) },
      { type: "confirmStarted" },
      {
        type: "confirmFailed",
        error: "This quotation is no longer available. Choose another source.",
      },
    ]);
    expect(complete.step).toBe(2);
    expect(complete.confirming).toBe(false);
    expect(complete.confirmError).toContain("no longer available");
    expect(canConfirm(complete)).toBe(true);
  });

  it("clears a prior confirm error when the revision changes", () => {
    const failed = run([
      { type: "rowsLoaded", page: pageOf(quotation()) },
      { type: "quotationSelected", quotation: quotation() },
      { type: "revisionsLoaded", quotationId: 12, revisions: revisions(1, 0) },
      { type: "revisionSelected", revision: 1 },
      { type: "confirmStarted" },
      { type: "confirmFailed", error: "This quotation is closed" },
    ]);
    const changed = poSourceSelectorReducer(failed, {
      type: "revisionSelected",
      revision: 0,
    });
    expect(changed.confirmError).toBeNull();
    expect(changed.confirming).toBe(false);
    expect(changed.selectedRevision).toBe(0);
  });

  it("resets everything when the modal closes", () => {
    const dirty = run([
      { type: "searchChanged", search: "infineon" },
      { type: "rowsLoaded", page: pageOf(quotation()) },
      { type: "quotationSelected", quotation: quotation() },
      { type: "hideUsedChanged", hideUsed: true },
    ]);
    const closed = poSourceSelectorReducer(dirty, { type: "reset" });
    expect(closed).toEqual(initialPOSourceSelectorState);
  });
});

describe("PO source selector request timing and focus order (issue #467)", () => {
  it("queries immediately for paging and filtering, and pauses only while typing", () => {
    expect(poSourceQueryDelay("", "")).toBe(0);
    expect(poSourceQueryDelay("infineon", "infineon")).toBe(0);
    expect(poSourceQueryDelay("inf", "infi")).toBe(PO_SOURCE_SEARCH_PAUSE_MS);
    expect(poSourceQueryDelay("infi", "")).toBe(0);
    expect(poSourceQueryDelay("", "   ")).toBe(0);
  });

  it("wraps Tab and Shift+Tab through the dialog's stops", () => {
    expect(tabStopIndex(0, -1, false)).toBe(-1);
    expect(tabStopIndex(3, -1, false)).toBe(0);
    expect(tabStopIndex(3, -1, true)).toBe(2);
    expect(tabStopIndex(3, 0, false)).toBe(1);
    expect(tabStopIndex(3, 2, false)).toBe(0);
    expect(tabStopIndex(3, 0, true)).toBe(2);
    expect(tabStopIndex(3, 2, true)).toBe(1);
    expect(tabStopIndex(3, 7, false)).toBe(0);
  });

  it("builds stable availability leaf keys for plain and split items", () => {
    expect(
      availabilityLeafKey({ quotationItemNo: 3, quotationSubNo: null })
    ).toBe("3.");
    expect(
      availabilityLeafKey({ quotationItemNo: 2, quotationSubNo: 1 })
    ).toBe("2.1");
  });
});

describe("PO source selector closure and expiry (issue #656)", () => {
  const CLOSED = quotation({
    id: 21,
    quoteNumber: "1502260021",
    closed: true,
    closedAt: "2026-11-20T03:04:05Z",
    closedReason: "customer cancelled the remainder",
    validUntil: "2026-12-01",
  });

  it("refuses a closed quotation in entry and link modes, and lets repair select it", () => {
    const entry = run([
      { type: "rowsLoaded", page: pageOf(CLOSED) },
      { type: "quotationSelected", quotation: CLOSED },
    ]);
    expect(entry.step).toBe(1);
    expect(entry.selected).toBeNull();

    const link = run([
      { type: "rowsLoaded", page: pageOf(CLOSED) },
      {
        type: "quotationSelected",
        quotation: CLOSED,
        mode: "link",
        receivedDate: "2026-11-15",
      },
    ]);
    expect(link.step).toBe(1);
    expect(link.selected).toBeNull();

    const repair = run([
      { type: "rowsLoaded", page: pageOf(CLOSED) },
      { type: "quotationSelected", quotation: CLOSED, mode: "repair" },
    ]);
    expect(repair.step).toBe(2);
    expect(repair.selected).toEqual(CLOSED);
  });

  it("sorts usable rows before expired-unclosed rows and closed rows last, keeping backend order within groups", () => {
    const closedAndBought = quotation({ ...CLOSED, allBought: true, remainingLeafCount: 0 });
    const plainBought = quotation({
      id: 22,
      quoteNumber: "1502260022",
      allBought: true,
      remainingLeafCount: 0,
    });
    const expired = quotation({
      id: 24,
      quoteNumber: "1502260024",
      validUntil: "2026-01-01",
      expiredUnclosed: true,
    });
    const secondExpired = quotation({
      id: 25,
      quoteNumber: "1502260025",
      validUntil: "2026-01-02",
      expiredUnclosed: true,
    });
    expect(
      visibleRows([closedAndBought, expired, plainBought, secondExpired], true)
    ).toEqual([plainBought, closedAndBought]);
    expect(
      sortPOSourceRows([closedAndBought, expired, plainBought, secondExpired])
    ).toEqual([plainBought, expired, secondExpired, closedAndBought]);
    expect(
      visibleRows([closedAndBought, expired, plainBought, secondExpired], false)
    ).toEqual([plainBought, expired, secondExpired, closedAndBought]);
  });

  it("allows an expired-unclosed quotation in entry mode and when linking a later draft", () => {
    const expired = quotation({
      id: 23,
      quoteNumber: "1502260023",
      validUntil: "2026-01-10",
      expiredUnclosed: true,
    });
    const entry = run([
      { type: "rowsLoaded", page: pageOf(expired) },
      { type: "quotationSelected", quotation: expired },
      { type: "revisionsLoaded", quotationId: 23, revisions: revisions(1) },
    ]);
    expect(entry.step).toBe(2);
    expect(entry.selected).toEqual(expired);
    expect(canConfirm(entry)).toBe(true);

    const linked = run([
      { type: "rowsLoaded", page: pageOf(expired) },
      {
        type: "quotationSelected",
        quotation: expired,
        mode: "link",
        receivedDate: "2026-01-15",
      },
      { type: "revisionsLoaded", quotationId: 23, revisions: revisions(1) },
    ]);
    expect(linked.step).toBe(2);
    expect(linked.selected).toEqual(expired);
    expect(canConfirm(linked)).toBe(true);
  });
});
