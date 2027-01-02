import { describe, expect, it } from "vitest";
import {
  approvalBlocksAction,
  approvalDocLabel,
  approvalStatusLabel,
  approvalStatusTone,
  canReviewApprovals,
  shortContentHash,
} from "./approvals";

describe("shortContentHash", () => {
  it("keeps the first eight characters of a content hash", () => {
    expect(shortContentHash("a41c92f0d8e7b6c5")).toBe("a41c92f0");
  });

  it("returns short hashes unchanged and empty input empty", () => {
    expect(shortContentHash("abc")).toBe("abc");
    expect(shortContentHash("")).toBe("");
  });
});

describe("approvalStatusLabel", () => {
  it("maps every known approval status to its display label", () => {
    expect(approvalStatusLabel("none")).toBe("Not submitted");
    expect(approvalStatusLabel("pending")).toBe("Pending review");
    expect(approvalStatusLabel("approved")).toBe("Approved");
    expect(approvalStatusLabel("rejected")).toBe("Changes requested");
    expect(approvalStatusLabel("stale")).toBe("Approval stale");
  });

  it("passes an unknown status through unchanged", () => {
    expect(approvalStatusLabel("custom")).toBe("custom");
  });
});

describe("approvalDocLabel", () => {
  it("maps document types to readable names", () => {
    expect(approvalDocLabel("quotation_draft")).toBe("Quotation draft");
    expect(approvalDocLabel("purchase_order")).toBe("Purchase order");
  });

  it("passes an unknown document type through unchanged", () => {
    expect(approvalDocLabel("invoice")).toBe("invoice");
  });
});

describe("approvalStatusTone", () => {
  it("maps each status to its visual tone", () => {
    expect(approvalStatusTone("none")).toBe("neutral");
    expect(approvalStatusTone("pending")).toBe("info");
    expect(approvalStatusTone("approved")).toBe("success");
    expect(approvalStatusTone("rejected")).toBe("danger");
    expect(approvalStatusTone("stale")).toBe("warning");
  });

  it("falls back to neutral for an unknown status", () => {
    expect(approvalStatusTone("other")).toBe("neutral");
  });
});

describe("canReviewApprovals", () => {
  it("allows supervisors and admins only", () => {
    expect(canReviewApprovals("supervisor")).toBe(true);
    expect(canReviewApprovals("admin")).toBe(true);
    expect(canReviewApprovals("staff")).toBe(false);
    expect(canReviewApprovals("")).toBe(false);
  });
});

describe("approvalBlocksAction", () => {
  it("blocks staff while approval is required and not yet approved", () => {
    expect(approvalBlocksAction(true, "staff", "none")).toBe(true);
    expect(approvalBlocksAction(true, "staff", "pending")).toBe(true);
    expect(approvalBlocksAction(true, "staff", "rejected")).toBe(true);
    expect(approvalBlocksAction(true, "staff", "stale")).toBe(true);
  });

  it("allows staff once approved", () => {
    expect(approvalBlocksAction(true, "staff", "approved")).toBe(false);
  });

  it("never blocks when approval is not required", () => {
    expect(approvalBlocksAction(false, "staff", "none")).toBe(false);
    expect(approvalBlocksAction(false, "staff", "pending")).toBe(false);
  });

  it("never blocks supervisors or admins", () => {
    expect(approvalBlocksAction(true, "supervisor", "pending")).toBe(false);
    expect(approvalBlocksAction(true, "admin", "none")).toBe(false);
  });
});
