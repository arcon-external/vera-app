import { describe, expect, it } from "vitest";
import {
  daysBetween,
  greeting,
  jakartaNow,
  longToday,
  monthRange,
  rankNextUp,
  relativeTime,
  type HomeAwaiting,
  type HomeDraft,
  type HomePODraft,
} from "./home";

// Issue #741 phase 2: the home's Next up order is a rule staff can say out
// loud -- fixes first, then offers about to lapse, then POs ready to save, then
// your drafts. These tests pin that order and each row's verb against
// hand-written expectations, so the component only renders what this returns.

const TODAY = "2026-12-24";

function po(overrides: Partial<HomePODraft> & { id: number }): HomePODraft {
  return {
    poNumber: `PO-${overrides.id}`,
    quoteNumber: "1502260152",
    customerName: "PT Sinar Mas",
    receivedDate: "2026-12-20",
    businessCategory: "FM",
    sourceState: "live",
    ...overrides,
  };
}

function quote(overrides: Partial<HomeAwaiting> & { id: number }): HomeAwaiting {
  return {
    quoteNumber: `15022601${overrides.id}`,
    subject: "Panel upgrade",
    customerName: "PT Wijaya Karya",
    latestRevision: 0,
    savedPoCount: 0,
    draftPoCount: 0,
    leafCount: 4,
    remainingLeafCount: 4,
    validUntil: null,
    expiredUnclosed: false,
    closed: false,
    ...overrides,
  };
}

function draft(overrides: Partial<HomeDraft> & { id: number }): HomeDraft {
  return {
    label: "",
    subject: `Draft ${overrides.id}`,
    customerName: "PT Astra",
    updatedAt: "2026-12-24T09:00:00+07:00",
    itemCount: 3,
    ...overrides,
  };
}

describe("rankNextUp (issue #741)", () => {
  it("orders fixes, then lapsing offers, then ready POs, then drafts", () => {
    const items = rankNextUp({
      today: TODAY,
      drafts: [draft({ id: 1 })],
      poDrafts: [po({ id: 10 }), po({ id: 11, businessCategory: "" })],
      awaiting: [quote({ id: 20, validUntil: "2026-12-27" })],
    });
    expect(items.map((item) => item.key)).toEqual(["po-11", "q-20", "po-10", "d-1"]);
    expect(items.map((item) => item.verb)).toEqual(["Fix", "Create PO", "Final Save", "Resume"]);
  });

  it("names the first blocker of a PO draft and routes Fix to that draft", () => {
    const [never, unassigned] = rankNextUp({
      today: TODAY,
      drafts: [],
      poDrafts: [
        po({ id: 1, sourceState: "never", businessCategory: "" }),
        po({ id: 2, businessCategory: "" }),
      ],
      awaiting: [],
    });
    expect(never.chip).toEqual({ text: "No quotation linked", tone: "internal" });
    expect(never.action).toEqual({ kind: "fix-po", poId: 1 });
    expect(unassigned.chip).toEqual({ text: "No category", tone: "internal" });
  });

  it("treats a former source as a blocker too", () => {
    const [row] = rankNextUp({
      today: TODAY,
      drafts: [],
      poDrafts: [po({ id: 3, sourceState: "former" })],
      awaiting: [],
    });
    expect(row.verb).toBe("Fix");
  });

  it("routes a ready PO to Final Save with a success chip", () => {
    const [row] = rankNextUp({ today: TODAY, drafts: [], poDrafts: [po({ id: 4 })], awaiting: [] });
    expect(row.action).toEqual({ kind: "final-save", poId: 4 });
    expect(row.chip).toEqual({ text: "Ready to save", tone: "success" });
    expect(row.title).toBe("PT Sinar Mas");
    expect(row.titleNumber).toBe("1502260152");
    expect(row.meta).toBe("Received 20 Dec · PO no. PO-4");
  });

  it("titles a PO draft by its source quotation and customer; the missing PO number is detail (issue #748)", () => {
    const [row] = rankNextUp({
      today: TODAY,
      drafts: [],
      poDrafts: [po({ id: 5, poNumber: "" })],
      awaiting: [],
    });
    expect(row.titleNumber).toBe("1502260152");
    expect(row.title).toBe("PT Sinar Mas");
    expect(row.meta).toBe("Received 20 Dec · no PO number yet");
    expect(row.ariaLabel).toBe("Final Save purchase order draft 1502260152, PT Sinar Mas");
  });

  it("puts lapsed offers first (oldest first), then by days left, and re-issues a lapsed one", () => {
    const items = rankNextUp({
      today: TODAY,
      drafts: [],
      poDrafts: [],
      awaiting: [
        quote({ id: 31, validUntil: "2026-12-30" }),
        quote({ id: 32, validUntil: "2026-12-20", expiredUnclosed: true }),
        quote({ id: 33, validUntil: "2026-12-25" }),
        quote({ id: 34, validUntil: "2026-12-10", expiredUnclosed: true }),
      ],
    });
    expect(items.map((item) => item.key)).toEqual(["q-34", "q-32", "q-33", "q-31"]);
    expect(items[0].verb).toBe("Re-issue");
    expect(items[0].action).toEqual({ kind: "reissue", quotationId: 34 });
    expect(items[0].chip).toEqual({ text: "Offer lapsed 10 Dec", tone: "danger" });
    expect(items[2].chip).toEqual({ text: "1 day left", tone: "internal" });
    expect(items[3].chip).toEqual({ text: "6 days left", tone: "internal" });
  });

  it("creates a PO from the latest revision of an offer about to lapse", () => {
    const [row] = rankNextUp({
      today: TODAY,
      drafts: [],
      poDrafts: [],
      awaiting: [quote({ id: 40, latestRevision: 2, validUntil: TODAY })],
    });
    expect(row.action).toEqual({ kind: "create-po", quotationId: 40, revision: 2 });
    expect(row.chip).toEqual({ text: "Last valid day", tone: "internal" });
    expect(row.titleNumber).toBe("1502260140");
  });

  it("leaves offers with more than a week, or no end date, out of the queue", () => {
    const items = rankNextUp({
      today: TODAY,
      drafts: [],
      poDrafts: [],
      awaiting: [quote({ id: 50, validUntil: "2027-01-01" }), quote({ id: 51 })],
    });
    expect(items).toEqual([]);
  });

  it("drops a row the server should not have sent: closed, all bought, or with a draft PO", () => {
    const items = rankNextUp({
      today: TODAY,
      drafts: [],
      poDrafts: [],
      awaiting: [
        quote({ id: 60, validUntil: TODAY, closed: true }),
        quote({ id: 61, validUntil: TODAY, remainingLeafCount: 0 }),
        quote({ id: 62, validUntil: TODAY, draftPoCount: 1 }),
      ],
    });
    expect(items).toEqual([]);
  });

  it("orders drafts by the newest edit and resumes that draft", () => {
    const items = rankNextUp({
      today: TODAY,
      drafts: [
        draft({ id: 1, updatedAt: "2026-12-20T09:00:00+07:00" }),
        draft({ id: 2, updatedAt: "2026-12-24T08:00:00+07:00" }),
      ],
      poDrafts: [],
      awaiting: [],
    });
    expect(items.map((item) => item.key)).toEqual(["d-2", "d-1"]);
    expect(items[0].action).toEqual({ kind: "resume", draftId: 2 });
    expect(items[0].meta).toBe("PT Astra · 3 items");
  });

  it("falls back to the label, then a plain name, for an untitled draft", () => {
    const [labelled, bare] = rankNextUp({
      today: TODAY,
      drafts: [
        draft({ id: 1, subject: "", label: "Gudang Cikarang" }),
        draft({ id: 2, subject: "", label: "", customerName: "", itemCount: 1, updatedAt: "2026-12-01T09:00:00+07:00" }),
      ],
      poDrafts: [],
      awaiting: [],
    });
    expect(labelled.title).toBe("Gudang Cikarang");
    expect(bare.title).toBe("Untitled draft");
    expect(bare.meta).toBe("1 item");
  });
});

describe("home dates", () => {
  it("reads now as a Jakarta wall-clock instant", () => {
    // 17:30 UTC on the 24th is 00:30 on the 25th in Jakarta.
    expect(jakartaNow(new Date("2026-12-24T17:30:00Z"))).toBe("2026-12-25T00:30:00+07:00");
  });

  it("counts calendar days without a zone shift", () => {
    expect(daysBetween("2026-12-24", "2026-12-31")).toBe(7);
    expect(daysBetween("2026-12-31T23:30:00+07:00", "2027-01-01")).toBe(1);
  });

  it("names the day and greets by the hour", () => {
    expect(longToday("2026-12-25T10:00:00+07:00")).toBe("Friday, 25 December");
    expect(greeting("2026-12-25T08:00:00+07:00", "Rina")).toBe("Good morning, Rina");
    expect(greeting("2026-12-25T13:00:00+07:00", "Rina")).toBe("Good afternoon, Rina");
    expect(greeting("2026-12-25T19:00:00+07:00", "")).toBe("Good evening");
  });

  it("says how long ago something was edited", () => {
    const asOf = "2026-12-24T14:00:00+07:00";
    expect(relativeTime("2026-12-24T13:59:40+07:00", asOf)).toBe("just now");
    expect(relativeTime("2026-12-24T13:48:00+07:00", asOf)).toBe("12 min ago");
    expect(relativeTime("2026-12-24T09:00:00+07:00", asOf)).toBe("5 h ago");
    expect(relativeTime("2026-12-23T22:00:00+07:00", asOf)).toBe("yesterday");
    expect(relativeTime("2026-12-21T10:00:00+07:00", asOf)).toBe("21 Dec");
    // A UTC timestamp is compared on the Jakarta calendar, not its own.
    expect(relativeTime("2026-12-23T18:00:00Z", asOf)).toBe("13 h ago");
  });

  it("spans the month the as-of day falls in", () => {
    expect(monthRange("2026-12-25T10:00:00+07:00")).toEqual({
      month: "2026-12",
      from: "2026-12-01",
      to: "2027-01-01",
      daysInMonth: 31,
      day: 25,
      label: "December",
    });
    expect(monthRange("2028-02-03T10:00:00+07:00").daysInMonth).toBe(29);
  });
});
