import { useCallback, useEffect, useState } from "react";
import { Decide, ListMine, ListQueue } from "@backend/backend/ApprovalAPI";
import type { backend } from "@backend/models";
import {
  approvalDocLabel,
  approvalStatusLabel,
  approvalStatusTone,
  canReviewApprovals,
  shortContentHash,
  type ApprovalStatusTone,
} from "../approvals";
import { errorMessage } from "../errors";
import { relativeTime } from "../home";
import { useToast } from "../toast";
import type { SignedInUser } from "./LoginPage";
import { TabBar, tabId, tabPanelId } from "./TabBar";
import { Button, Card, StatusBanner, fieldClass } from "./ui";

const STATUS_TONE_CLASS: Record<ApprovalStatusTone, string> = {
  neutral: "border-rule bg-white text-ink-600",
  info: "border-internal-200 bg-internal-50 text-internal-700",
  success: "border-success-200 bg-success-50 text-success-700",
  warning: "border-internal-200 bg-internal-50 text-internal-700",
  danger: "border-danger-200 bg-danger-50 text-danger-700",
};

function StatusPill({ status }: { status: string }) {
  const tone = approvalStatusTone(status);
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-caption font-medium ${STATUS_TONE_CLASS[tone]}`}
    >
      {approvalStatusLabel(status)}
    </span>
  );
}

function DocTypePill({ docType }: { docType: string }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full border border-rule bg-white px-2 py-0.5 text-caption font-medium text-ink-600">
      {approvalDocLabel(docType)}
    </span>
  );
}

function RequestMeta({
  request,
  now,
}: {
  request: backend.ApprovalRequestDTO;
  now: string;
}) {
  const parts: string[] = [`Submitted by ${request.submitterName || "Unknown"}`];
  if (request.teamName) parts.push(request.teamName);
  if (request.submittedAt) parts.push(relativeTime(request.submittedAt, now));
  return (
    <p className="mt-1 text-caption text-ink-500">
      {parts.join(" · ")} · Hash{" "}
      <code className="font-mono text-ink-700">
        {shortContentHash(request.contentHash)}
      </code>
    </p>
  );
}

function LoadingCards({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="grid gap-3">
      {[0, 1].map((index) => (
        <Card key={index} className="p-4">
          <div className="h-4 w-2/5 animate-pulse rounded bg-paper-muted" />
          <div className="mt-2 h-3 w-3/5 animate-pulse rounded bg-paper-subtle" />
          <div className="mt-4 h-9 w-full animate-pulse rounded-lg bg-paper-subtle" />
        </Card>
      ))}
    </div>
  );
}

function QueueCard({
  request,
  now,
  feedback,
  decidingId,
  onFeedbackChange,
  onDecide,
}: {
  request: backend.ApprovalRequestDTO;
  now: string;
  feedback: string;
  decidingId: number | null;
  onFeedbackChange: (value: string) => void;
  onDecide: (decision: "approved" | "rejected") => void;
}) {
  const pending = request.status === "pending";
  const busy = decidingId === request.id;
  const locked = decidingId !== null && !busy;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-body font-semibold text-ink-900">
              {request.documentLabel || approvalDocLabel(request.documentType)}
            </h3>
            <StatusPill status={request.status} />
          </div>
          <RequestMeta request={request} now={now} />
        </div>
        <DocTypePill docType={request.documentType} />
      </div>
      {pending ? (
        <div className="flex flex-col gap-2 bg-paper-subtle px-4 py-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={feedback}
            onChange={(event) => onFeedbackChange(event.target.value)}
            placeholder={`Optional feedback for ${request.submitterName || "the submitter"}…`}
            aria-label={`Feedback for ${request.submitterName || "the submitter"}`}
            disabled={busy}
            className={`${fieldClass} min-w-0 flex-1`}
          />
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <Button
              variant="primary"
              size="sm"
              busy={busy}
              disabled={locked}
              onClick={() => onDecide("approved")}
            >
              Approve
            </Button>
            <Button
              variant="danger"
              size="sm"
              busy={busy}
              disabled={locked}
              onClick={() => onDecide("rejected")}
            >
              Request changes
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-paper-subtle px-4 py-3 text-caption text-ink-600">
          {request.deciderName ? (
            <span>
              {request.status === "approved" ? "Approved" : "Reviewed"} by{" "}
              <span className="font-medium text-ink-900">
                {request.deciderName}
              </span>
            </span>
          ) : (
            <span>No reviewer recorded.</span>
          )}
          {request.decidedAt ? (
            <span>{relativeTime(request.decidedAt, now)}</span>
          ) : null}
          {request.decisionFeedback ? (
            <span className="min-w-0 basis-full text-ink-700">
              “{request.decisionFeedback}”
            </span>
          ) : null}
        </div>
      )}
    </Card>
  );
}

function MineCard({
  request,
  now,
}: {
  request: backend.ApprovalRequestDTO;
  now: string;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-body font-semibold text-ink-900">
              {request.documentLabel || approvalDocLabel(request.documentType)}
            </h3>
            <StatusPill status={request.status} />
          </div>
          <RequestMeta request={request} now={now} />
          {request.deciderName || request.decisionFeedback ? (
            <p className="mt-2 text-caption text-ink-600">
              {request.deciderName ? (
                <>
                  Reviewed by{" "}
                  <span className="font-medium text-ink-900">
                    {request.deciderName}
                  </span>
                  {request.decisionFeedback ? " · " : ""}
                </>
              ) : null}
              {request.decisionFeedback ? `“${request.decisionFeedback}”` : null}
            </p>
          ) : null}
        </div>
        <DocTypePill docType={request.documentType} />
      </div>
    </Card>
  );
}

export function ApprovalsPage({ user }: { user: SignedInUser }) {
  const reviewer = canReviewApprovals(user.Role);
  const [tab, setTab] = useState<"queue" | "mine">(reviewer ? "queue" : "mine");
  const [showDecided, setShowDecided] = useState(false);
  const [queue, setQueue] = useState<backend.ApprovalRequestDTO[] | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [queueLoading, setQueueLoading] = useState(reviewer);
  const [queueError, setQueueError] = useState("");
  const [mine, setMine] = useState<backend.ApprovalRequestDTO[] | null>(null);
  const [mineLoading, setMineLoading] = useState(true);
  const [mineError, setMineError] = useState("");
  const [feedback, setFeedback] = useState<Record<number, string>>({});
  const [decidingId, setDecidingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [now] = useState(() => new Date().toISOString());
  const { pushToast } = useToast();

  const loadQueue = useCallback(async (includeDecided: boolean) => {
    setQueueLoading(true);
    setQueueError("");
    try {
      const result = (await ListQueue(includeDecided)) as backend.ApprovalQueueDTO;
      const rows = result?.requests ?? [];
      setQueue(rows);
      setPendingCount(
        typeof result?.pendingCount === "number"
          ? result.pendingCount
          : rows.filter((row) => row.status === "pending").length
      );
    } catch (err: unknown) {
      setQueueError(errorMessage(err, "We couldn't load the review queue."));
      setQueue(null);
    } finally {
      setQueueLoading(false);
    }
  }, []);

  const loadMine = useCallback(async () => {
    setMineLoading(true);
    setMineError("");
    try {
      const rows = (await ListMine()) as backend.ApprovalRequestDTO[];
      setMine(rows ?? []);
    } catch (err: unknown) {
      setMineError(errorMessage(err, "We couldn't load your submissions."));
      setMine(null);
    } finally {
      setMineLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMine();
  }, [loadMine, user.ID]);

  useEffect(() => {
    if (!reviewer) {
      setQueue(null);
      setPendingCount(0);
      setQueueLoading(false);
      return;
    }
    void loadQueue(showDecided);
  }, [loadQueue, reviewer, showDecided, user.ID]);

  useEffect(() => {
    if (!reviewer && tab === "queue") setTab("mine");
  }, [reviewer, tab]);

  const decide = async (
    request: backend.ApprovalRequestDTO,
    decision: "approved" | "rejected"
  ) => {
    if (decidingId !== null) return;
    setDecidingId(request.id);
    setActionError("");
    const label = request.documentLabel || approvalDocLabel(request.documentType);
    try {
      await Decide(request.id, decision, feedback[request.id] ?? "");
      setFeedback((current) => {
        const next = { ...current };
        delete next[request.id];
        return next;
      });
      pushToast(
        "success",
        decision === "approved"
          ? `Approved ${label}.`
          : `Changes requested for ${label}.`
      );
      await Promise.all([loadQueue(showDecided), loadMine()]);
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't record that decision.");
      setActionError(message);
      pushToast("error", message);
    } finally {
      setDecidingId(null);
    }
  };

  const tabItems = [
    ...(reviewer
      ? [{ id: "queue", label: `Review queue (${pendingCount})` }]
      : []),
    { id: "mine", label: `My submissions (${mine?.length ?? 0})` },
  ];

  return (
    <section aria-labelledby="approvals-heading" className="space-y-5">
      <div>
        <h1
          id="approvals-heading"
          className="text-display font-semibold text-ink-950"
        >
          Approvals
        </h1>
        <p className="mt-1.5 max-w-3xl text-body text-ink-500">
          Review submitted quotations and purchase orders for your teams. Any
          edit after submission automatically marks the approval stale.
        </p>
      </div>

      <TabBar
        items={tabItems}
        active={tab}
        onSelect={(id) => setTab(id as "queue" | "mine")}
        label="Approval sections"
        idPrefix="approvals"
      />

      <div
        role="tabpanel"
        id={tabPanelId("approvals", tab)}
        aria-labelledby={tabId("approvals", tab)}
        className="space-y-3"
      >
        {actionError ? <StatusBanner tone="danger">{actionError}</StatusBanner> : null}

        {tab === "queue" && reviewer ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-small text-ink-600">
                <input
                  type="checkbox"
                  checked={showDecided}
                  onChange={(event) => setShowDecided(event.target.checked)}
                  className="h-4 w-4 rounded border-rule-strong accent-accent-700"
                />
                Show decided
              </label>
            </div>

            {queueError ? (
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <StatusBanner tone="danger">{queueError}</StatusBanner>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadQueue(showDecided)}
                >
                  Try again
                </Button>
              </div>
            ) : null}

            {queueLoading ? (
              <LoadingCards label="Loading review queue" />
            ) : queueError ? null : queue === null ? (
              <LoadingCards label="Loading review queue" />
            ) : queue.length === 0 ? (
              <Card className="px-4 py-8 text-center">
                <p className="text-body font-medium text-ink-900">
                  {showDecided ? "No approval requests yet" : "No pending approvals"}
                </p>
                <p className="mt-1 text-small text-ink-500">
                  {showDecided
                    ? "Submitted quotations and purchase orders will appear here."
                    : "You're all caught up. New submissions will appear here."}
                </p>
              </Card>
            ) : (
              <div className="grid gap-3">
                {queue.map((request) => (
                  <QueueCard
                    key={request.id}
                    request={request}
                    now={now}
                    feedback={feedback[request.id] ?? ""}
                    decidingId={decidingId}
                    onFeedbackChange={(value) =>
                      setFeedback((current) => ({
                        ...current,
                        [request.id]: value,
                      }))
                    }
                    onDecide={(decision) => void decide(request, decision)}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {mineError ? (
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <StatusBanner tone="danger">{mineError}</StatusBanner>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadMine()}
                >
                  Try again
                </Button>
              </div>
            ) : null}

            {mineLoading ? (
              <LoadingCards label="Loading your submissions" />
            ) : mineError ? null : mine === null ? (
              <LoadingCards label="Loading your submissions" />
            ) : mine.length === 0 ? (
              <Card className="px-4 py-8 text-center">
                <p className="text-body font-medium text-ink-900">
                  No submissions yet
                </p>
                <p className="mt-1 text-small text-ink-500">
                  Submit a quotation draft or purchase order for supervisor review
                  and track its status here.
                </p>
              </Card>
            ) : (
              <div className="grid gap-3">
                {mine.map((request) => (
                  <MineCard key={request.id} request={request} now={now} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
