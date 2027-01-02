export type ApprovalStatusTone =
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "danger";

export function shortContentHash(hash: string): string {
  return hash.slice(0, 8);
}

export function approvalStatusLabel(status: string): string {
  switch (status) {
    case "none":
      return "Not submitted";
    case "pending":
      return "Pending review";
    case "approved":
      return "Approved";
    case "rejected":
      return "Changes requested";
    case "stale":
      return "Approval stale";
    default:
      return status;
  }
}

export function approvalDocLabel(docType: string): string {
  switch (docType) {
    case "quotation_draft":
      return "Quotation draft";
    case "purchase_order":
      return "Purchase order";
    default:
      return docType;
  }
}

export function approvalStatusTone(status: string): ApprovalStatusTone {
  switch (status) {
    case "pending":
      return "info";
    case "approved":
      return "success";
    case "rejected":
      return "danger";
    case "stale":
      return "warning";
    case "none":
    default:
      return "neutral";
  }
}

export function canReviewApprovals(role: string): boolean {
  return role === "supervisor" || role === "admin";
}

export function approvalBlocksAction(
  approvalRequired: boolean,
  role: string,
  effectiveStatus: string
): boolean {
  return approvalRequired && role === "staff" && effectiveStatus !== "approved";
}
