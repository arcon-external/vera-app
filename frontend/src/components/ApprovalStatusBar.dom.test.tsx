import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { backend } from "@backend/models";
import {
  ApprovalStatusBar,
  type ApprovalStatusBarProps,
} from "./ApprovalStatusBar";

const { getStatusMock, submitMock } = vi.hoisted(() => ({
  getStatusMock: vi.fn(),
  submitMock: vi.fn(),
}));

vi.mock("@backend/backend/ApprovalAPI", () => ({
  GetStatus: (...args: unknown[]) => getStatusMock(...args),
  Submit: (...args: unknown[]) => submitMock(...args),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  getStatusMock.mockReset();
  submitMock.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

function request(
  overrides: Partial<backend.ApprovalRequestDTO> = {}
): backend.ApprovalRequestDTO {
  return {
    id: 1,
    teamId: 7,
    teamName: "Sales Batam",
    documentType: "quotation_draft",
    documentId: 42,
    documentLabel: "Quotation Draft",
    contentHash: "hash-1",
    submittedBy: 2,
    submitterName: "Siti Rahma",
    submitterEmail: "siti@example.com",
    submittedAt: "2027-01-02T00:00:00Z",
    status: "pending",
    decidedAt: "",
    deciderName: "",
    decisionFeedback: "",
    reviews: [],
    ...overrides,
  } as backend.ApprovalRequestDTO;
}

function documentStatus(
  effectiveStatus: string,
  latest: Partial<backend.ApprovalRequestDTO> = {}
): backend.DocumentApprovalStatusDTO {
  return {
    approvalRequired: true,
    effectiveStatus,
    currentContentHash: "hash-1",
    latest: request(latest),
  } as backend.DocumentApprovalStatusDTO;
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function renderBar(
  props: Partial<ApprovalStatusBarProps> = {}
): Promise<void> {
  await act(async () => {
    root.render(
      <ApprovalStatusBar
        documentType="quotation_draft"
        documentId={42}
        approvalRequired
        userRole="staff"
        {...props}
      />
    );
  });
  await flush();
}

async function rerenderBar(
  props: Partial<ApprovalStatusBarProps> = {}
): Promise<void> {
  await renderBar(props);
}

function findButton(label: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === label
  );
}

describe("ApprovalStatusBar", () => {
  it("renders nothing when approval is not required or the user is not staff", async () => {
    await renderBar({ approvalRequired: false });
    expect(container.innerHTML).toBe("");
    expect(getStatusMock).not.toHaveBeenCalled();

    await renderBar({ userRole: "admin" });
    expect(container.innerHTML).toBe("");
    expect(getStatusMock).not.toHaveBeenCalled();

    await renderBar({ userRole: "supervisor" });
    expect(container.innerHTML).toBe("");
    expect(getStatusMock).not.toHaveBeenCalled();

    getStatusMock.mockResolvedValue(documentStatus("pending"));
    await renderBar();
    expect(container.textContent).toContain("Waiting");
    await renderBar({ approvalRequired: false });
    expect(container.innerHTML).toBe("");
  });

  it("asks staff to save the draft first when there is no persisted document id", async () => {
    await renderBar({ documentId: null });
    expect(container.textContent).toContain(
      "Save this draft first, then submit it for supervisor approval."
    );
    expect(getStatusMock).not.toHaveBeenCalled();

    await renderBar({ documentId: 0 });
    expect(container.textContent).toContain(
      "Save this draft first, then submit it for supervisor approval."
    );
    expect(getStatusMock).not.toHaveBeenCalled();
  });

  it("shows the neutral strip, submits with busy state, and moves to pending", async () => {
    getStatusMock.mockResolvedValue(documentStatus("none"));
    const onStatusChange = vi.fn();
    await renderBar({ onStatusChange });
    expect(getStatusMock).toHaveBeenCalledWith("quotation_draft", 42);
    expect(container.textContent).toContain("Submit for review");

    let resolveSubmit!: (value: backend.ApprovalRequestDTO) => void;
    submitMock.mockImplementation(
      () =>
        new Promise<backend.ApprovalRequestDTO>((resolve) => {
          resolveSubmit = resolve;
        })
    );

    const submitButton = findButton("Submit for review");
    expect(submitButton).toBeDefined();
    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });
    expect(submitMock).toHaveBeenCalledWith("quotation_draft", 42, 0);
    const busyButton = findButton("Submitting…");
    expect(busyButton).toBeDefined();
    expect(busyButton?.disabled).toBe(true);
    expect(busyButton?.getAttribute("aria-busy")).toBe("true");

    await act(async () => {
      resolveSubmit(
        request({ documentType: "quotation_draft", teamName: "Sales Batam" })
      );
      await Promise.resolve();
    });
    await flush();
    expect(container.textContent).toContain(
      "Pending review · Submitted to Sales Batam supervisors."
    );
    expect(container.textContent).toContain("Waiting");
    expect(onStatusChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ effectiveStatus: "pending" })
    );
  });

  it("shows the stale warning and resubmits for a fresh review", async () => {
    getStatusMock.mockResolvedValue(documentStatus("stale"));
    await renderBar();
    expect(container.textContent).toContain(
      "Changes made — approval is stale. Resubmit for a fresh supervisor review."
    );
    submitMock.mockResolvedValue(request({ status: "pending" }));
    const resubmitButton = findButton("Resubmit for review");
    expect(resubmitButton).toBeDefined();
    await act(async () => {
      resubmitButton?.click();
      await Promise.resolve();
    });
    await flush();
    expect(submitMock).toHaveBeenCalledWith("quotation_draft", 42, 0);
    expect(container.textContent).toContain(
      "Pending review · Submitted to Sales Batam supervisors."
    );
  });

  it("shows rejected feedback and a resubmit action", async () => {
    getStatusMock.mockResolvedValue(
      documentStatus("rejected", {
        status: "rejected",
        decisionFeedback: "Please correct the PPN line before resubmitting.",
      })
    );
    await renderBar();
    expect(
      container.querySelector('[data-approval-status="rejected"]')
    ).not.toBeNull();
    expect(container.textContent).toContain(
      "Please correct the PPN line before resubmitting."
    );
    expect(findButton("Resubmit for review")).toBeDefined();
  });

  it("shows the approved strip with ready pill and no submit action", async () => {
    getStatusMock.mockResolvedValue(
      documentStatus("approved", {
        status: "approved",
        deciderName: "Budi Santoso",
      })
    );
    await renderBar();
    expect(container.textContent).toContain(
      "Approved by Budi Santoso · Current draft matches the approved snapshot."
    );
    expect(container.textContent).toContain("Ready");
    expect(findButton("Submit for review")).toBeUndefined();
    expect(findButton("Resubmit for review")).toBeUndefined();
  });

  it("surfaces load errors with a retry action", async () => {
    getStatusMock.mockRejectedValueOnce(new Error("status service offline"));
    await renderBar();
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("status service offline");
    getStatusMock.mockResolvedValueOnce(documentStatus("none"));
    const retryButton = findButton("Retry");
    expect(retryButton).toBeDefined();
    await act(async () => {
      retryButton?.click();
      await Promise.resolve();
    });
    await flush();
    expect(getStatusMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Submit for review");
  });

  it("surfaces the exact submit error message and allows retrying", async () => {
    getStatusMock.mockResolvedValue(documentStatus("none"));
    submitMock.mockRejectedValue(
      new Error("No supervisor is assigned to your team.")
    );
    await renderBar();
    const submitButton = findButton("Submit for review");
    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "No supervisor is assigned to your team."
    );
    expect(findButton("Submit for review")).toBeDefined();
  });

  it("refetches status when the revision key changes", async () => {
    getStatusMock
      .mockResolvedValueOnce(documentStatus("pending"))
      .mockResolvedValueOnce(documentStatus("stale"));
    await renderBar({ revisionKey: "rev-1" });
    expect(container.textContent).toContain("Waiting");
    await rerenderBar({ revisionKey: "rev-2" });
    expect(getStatusMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(
      "Changes made — approval is stale."
    );
  });

  it("uses the purchase order document type and opens approvals on request", async () => {
    getStatusMock.mockResolvedValue(documentStatus("pending"));
    const onOpenApprovals = vi.fn();
    await renderBar({
      documentType: "purchase_order",
      onOpenApprovals,
    });
    expect(getStatusMock).toHaveBeenCalledWith("purchase_order", 42);
    const openButton = findButton("View approvals");
    expect(openButton).toBeDefined();
    await act(async () => {
      openButton?.click();
    });
    expect(onOpenApprovals).toHaveBeenCalledTimes(1);
  });
});
