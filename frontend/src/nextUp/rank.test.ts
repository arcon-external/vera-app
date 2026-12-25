import { describe, expect, it } from "vitest";
import { draftCandidates, poDraftCandidates, lapsingCandidates, type HomeAwaiting, type HomeDraft, type HomePODraft } from "../home";
import { GROUP_THRESHOLD, expandControl, rankCandidates, selectNextUp } from "./rank";
import { NEXT_UP_SOURCES } from "./sources";

const TODAY = "2026-12-24T14:00:00+07:00";

const po = (id: number, extra: Partial<HomePODraft> = {}): HomePODraft => ({
  id,
  poNumber: "",
  quoteNumber: `1502260${100 + id}`,
  customerName: `PT Customer ${id}`,
  receivedDate: "2026-12-20",
  businessCategory: "",
  sourceState: "live",
  ...extra,
});
const draft = (id: number, extra: Partial<HomeDraft> = {}): HomeDraft => ({
  id,
  label: "",
  subject: `Draft ${id}`,
  customerName: "PT Astra",
  updatedAt: "2026-12-24T09:00:00+07:00",
  itemCount: 3,
  ...extra,
});
const quote = (id: number, extra: Partial<HomeAwaiting> = {}): HomeAwaiting => ({
  id,
  quoteNumber: `1503260${id}`,
  subject: "Panel",
  customerName: "PT WIKA",
  latestRevision: 0,
  savedPoCount: 0,
  draftPoCount: 0,
  leafCount: 4,
  remainingLeafCount: 4,
  validUntil: "2026-12-26",
  expiredUnclosed: false,
  closed: false,
  ...extra,
});

const select = (candidates: ReturnType<typeof poDraftCandidates>, limit = 7) =>
  selectNextUp(candidates, NEXT_UP_SOURCES, limit);

describe("selectNextUp (issue #748)", () => {
  it("lets one quotation draft through a pile of seven PO fixes", () => {
    const fixes = [1, 2, 3, 4, 5, 6, 7].map((id) => po(id, { quoteNumber: `Q${id}`, sourceState: id % 2 ? "never" : "live", businessCategory: id % 2 ? "FM" : "" }));
    const { rows } = select([...poDraftCandidates(fixes), ...draftCandidates([draft(1)], TODAY)], 3);
    const workspaces = rows.map((row) => (row.type === "item" ? row.item.workspace : row.workspace));
    expect(workspaces).toContain("quotation");
  });

  it("collapses three or more PO fixes sharing a reason into one group", () => {
    const { rows } = select(poDraftCandidates([1, 2, 3, 4, 5, 6, 7].map((id) => po(id))));
    expect(rows).toHaveLength(1);
    const [group] = rows;
    expect(group.type).toBe("group");
    if (group.type === "group") {
      expect(group.count).toBe(7);
      expect(group.title).toBe("7 PO drafts need a business category");
      expect(group.list).toBe("po-drafts");
    }
  });

  it("keeps two rows of one reason as two single rows", () => {
    expect(GROUP_THRESHOLD).toBe(3);
    const { rows } = select(poDraftCandidates([po(1), po(2)]));
    expect(rows.map((row) => row.type)).toEqual(["item", "item"]);
  });

  it("gives every workspace its best row, then fills by rank", () => {
    const candidates = [
      ...poDraftCandidates([po(1, { businessCategory: "FM" }), po(2, { businessCategory: "FM" }), po(3, { businessCategory: "FM", sourceState: "never" }), po(4, { sourceState: "never" })]),
      ...draftCandidates([draft(1), draft(2)], TODAY),
    ];
    const { rows, hidden } = select(candidates, 3);
    const keys = rows.map((row) => (row.type === "item" ? row.item.key : row.key));
    // Best PO row (a fix) and best quotation row (a draft) are both in; the third slot is the next fix.
    expect(keys).toContain("d-1");
    expect(keys.filter((key) => key.startsWith("po-")).length).toBe(2);
    expect(hidden).toBe(candidates.length - 3);
  });

  it("orders by tier: fix, deadline, ready, resume, with ties in source order", () => {
    const candidates = [
      ...draftCandidates([draft(1), draft(2)], TODAY),
      ...poDraftCandidates([po(1, { businessCategory: "FM" }), po(2, { sourceState: "never" })]),
      ...lapsingCandidates([quote(7)], TODAY),
    ];
    expect(rankCandidates(candidates).map((c) => c.key)).toEqual(["po-2", "q-7", "po-1", "d-1", "d-2"]);
  });

  it("an empty source changes nothing", () => {
    expect(select([])).toEqual({ rows: [], hidden: 0, hasGroups: false });
    const { rows } = select(draftCandidates([draft(1)], TODAY));
    expect(rows).toHaveLength(1);
  });

  it("never lets two different single rows read the same", () => {
    const { rows } = select(poDraftCandidates([po(1, { sourceState: "never" }), po(2, { sourceState: "never", quoteNumber: "" })]));
    const lines = rows.map((row) => (row.type === "item" ? `${row.item.title}|${row.item.meta}` : row.title));
    expect(new Set(lines).size).toBe(lines.length);
  });

  it("two PO drafts with no number do not read the same: the title is quotation and customer", () => {
    const { rows } = select(poDraftCandidates([po(1), po(2)]));
    const titles = rows.map((row) => (row.type === "item" ? `${row.item.titleNumber} ${row.item.title}` : ""));
    expect(new Set(titles).size).toBe(2);
    expect(titles[0]).not.toContain("No PO number");
  });

  describe("expandControl", () => {
    it("offers View all N when rows are hidden past the visible slots", () => {
      const candidates = [...poDraftCandidates([po(1, { businessCategory: "FM" }), po(2, { businessCategory: "FM" })]), ...draftCandidates([draft(1), draft(2)], TODAY)];
      const selection = select(candidates, 3);
      expect(expandControl(selection, candidates.length)).toEqual({ label: "View all 4" });
    });

    it("offers Show all N individually when only groups are collapsed", () => {
      const candidates = poDraftCandidates([1, 2, 3, 4].map((id) => po(id)));
      const selection = select(candidates);
      expect(selection.hidden).toBe(0);
      expect(expandControl(selection, 4)).toEqual({ label: "Show all 4 individually" });
    });

    it("offers nothing when there is nothing more", () => {
      const candidates = poDraftCandidates([po(1), po(2)]);
      expect(expandControl(select(candidates), 2)).toBeNull();
      expect(expandControl(select([]), 0)).toBeNull();
    });
  });
});
