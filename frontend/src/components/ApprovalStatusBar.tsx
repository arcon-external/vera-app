import { useEffect, useRef, useState } from "react";
import { GetStatus, Submit } from "@backend/backend/ApprovalAPI";
import type { backend } from "@backend/models";
import { errorMessage } from "../errors";
import { Button, StatusBanner } from "./ui";

export interface ApprovalStatusBarProps {
  documentType: "quotation_draft" | "purchase_order";
  documentId: number | null;
  approvalRequired: boolean;
  userRole: string;
  revisionKey?: string;
  onStatusChange?: (status: backend.DocumentApprovalStatusDTO | null) => void;
  onOpenApprovals?: () => void;
}

type EffectiveStatus = "none" | "pending" | "approved" | "rejected" | "stale";

const STRIP_TONES: Record<EffectiveStatus, string> = {
  none: "border-rule bg-paper-subtle text-ink-700",
  pending: "border-accent-200 bg-accent-50 text-accent-900",
  stale: "border-internal-200 bg-internal-50 text-internal-700",
  rejected: "border-danger-200 bg-danger-50 text-danger-700",
  approved: "border-success-200 bg-success-50 text-success-700",
};

const PILL_TONES: Record<"pending" | "approved", string> = {
  pending: "border-accent-200 bg-white text-accent-900",
  approved: "border-success-200 bg-white text-success-700",
};

function normalizeEffectiveStatus(value: string): EffectiveStatus {
  if (
    value === "pending" ||
    value === "approved" ||
    value === "rejected" ||
    value === "stale"
  ) {
    return value;
  }
  return "none";
}

export function ApprovalStatusBar({
  documentType,
  documentId,
  approvalRequired,
  userRole,
  revisionKey,
  onStatusChange,
  onOpenApprovals,
}: ApprovalStatusBarProps) {
  const visible = approvalRequired && userRole === "staff";
  const hasDocument = documentId !== null && documentId > 0;
  const [status, setStatus] = useState<backend.DocumentApprovalStatusDTO | null>(
    null
  );
  const [loading, setLoading] = useState(visible && hasDocument);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    let cancelled = false;
    if (!visible || !hasDocument || documentId === null) {
      setStatus(null);
      setLoading(false);
      setLoadError(null);
      setSubmitError(null);
      onStatusChangeRef.current?.(null);
      return () => {
        cancelled = true;
      };
    }
    setStatus(null);
    setLoading(true);
    setLoadError(null);
    setSubmitError(null);
    void GetStatus(documentType, documentId)
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setLoading(false);
        onStatusChangeRef.current?.(next);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setStatus(null);
        setLoading(false);
        setLoadError(
          errorMessage(error, "Could not load approval status. Try again.")
        );
      });
    return () => {
      cancelled = true;
    };
  }, [visible, hasDocument, documentType, documentId, revisionKey, retryNonce]);

  const submitForReview = async () => {
    if (documentId === null || documentId <= 0 || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const request = await Submit(documentType, documentId, 0);
      const next = {
        approvalRequired: status?.approvalRequired ?? approvalRequired,
        effectiveStatus: "pending",
        currentContentHash: request.contentHash,
        latest: request,
      } as backend.DocumentApprovalStatusDTO;
      setStatus(next);
      onStatusChangeRef.current?.(next);
    } catch (error) {
      setSubmitError(
        errorMessage(error, "Could not submit for review. Try again.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!visible) return null;

  if (!hasDocument) {
    return (
      <div
        role="status"
        className="rounded-xl border border-rule bg-paper-subtle px-4 py-2.5 text-small text-ink-600"
      >
        Save this draft first, then submit it for supervisor approval.
      </div>
    );
  }

  if (loading && status === null) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="rounded-xl border border-rule bg-paper-subtle px-4 py-2.5 text-small text-ink-600"
      >
        Checking approval status…
      </div>
    );
  }

  if (loadError !== null) {
    return (
      <StatusBanner tone="danger">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>{loadError}</span>
          <Button
            size="sm"
            onClick={() => setRetryNonce((value) => value + 1)}
          >
            Retry
          </Button>
        </div>
      </StatusBanner>
    );
  }

  if (status === null) return null;

  const effective = normalizeEffectiveStatus(status.effectiveStatus);
  const latest = status.latest;
  const teamName = latest?.teamName?.trim() || "your team";
  const deciderName = latest?.deciderName?.trim() || "your supervisor";
  const feedback = latest?.decisionFeedback?.trim() ?? "";
  const submitLabel =
    effective === "stale" || effective === "rejected"
      ? "Resubmit for review"
      : "Submit for review";
  const showSubmit =
    effective === "none" || effective === "stale" || effective === "rejected";
  const approvalsButton =
    onOpenApprovals === undefined ? null : (
      <Button variant="ghost" size="sm" onClick={onOpenApprovals}>
        View approvals
      </Button>
    );

  return (
    <div className="grid gap-2">
      <div
        role="status"
        aria-busy={loading || undefined}
        data-approval-status={effective}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-small ${STRIP_TONES[effective]}`}
      >
        {effective === "none" ? (
          <span>
            No approval on file. Submit this draft for supervisor review.
          </span>
        ) : null}
        {effective === "pending" ? (
          <span>
            <strong className="font-semibold">Pending review</strong> ·
            Submitted to {teamName} supervisors.
          </span>
        ) : null}
        {effective === "stale" ? (
          <span>
            <strong className="font-semibold">
              Changes made — approval is stale.
            </strong>{" "}
            Resubmit for a fresh supervisor review.
          </span>
        ) : null}
        {effective === "rejected" ? (
          <span className="min-w-0">
            <strong className="font-semibold">Changes requested</strong>
            {feedback !== "" ? <> · {feedback}</> : null}
          </span>
        ) : null}
        {effective === "approved" ? (
          <span>
            <strong className="font-semibold">
              Approved by {deciderName}
            </strong>{" "}
            · Current draft matches the approved snapshot.
          </span>
        ) : null}

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {approvalsButton}
          {effective === "pending" ? (
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-caption font-medium ${PILL_TONES.pending}`}
            >
              Waiting
            </span>
          ) : null}
          {effective === "approved" ? (
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-caption font-medium ${PILL_TONES.approved}`}
            >
              Ready
            </span>
          ) : null}
          {showSubmit ? (
            <Button
              variant="primary"
              size="sm"
              busy={submitting}
              disabled={submitting}
              onClick={() => void submitForReview()}
            >
              {submitting ? "Submitting…" : submitLabel}
            </Button>
          ) : null}
        </div>
      </div>
      {submitError !== null ? (
        <StatusBanner tone="danger">{submitError}</StatusBanner>
      ) : null}
    </div>
  );
}
