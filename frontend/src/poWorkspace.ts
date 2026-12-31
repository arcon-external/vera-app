import { useCallback, useRef, useState } from "react";
import { GetPurchaseOrder } from "@backend/backend/Quotation";
import { isSavedPurchaseOrder, type PurchaseOrderReviewDTO } from "./poFinalize";
import type { AppPage } from "./poLeaveGuard";
import type { PurchaseOrderDTO } from "./purchaseOrder";

export type PurchaseOrderWorkspacePhase =
  | "list"
  | "refreshing"
  | "saved"
  | "repair"
  | "editor";

export interface PurchaseOrderWorkspaceOptions {
  onRefreshError?: (error: unknown) => void;
}

export interface PurchaseOrderWorkspace {
  draft: PurchaseOrderDTO | null;
  correcting: boolean;
  repairing: PurchaseOrderReviewDTO | null;
  phase: PurchaseOrderWorkspacePhase;
  open: (order: PurchaseOrderDTO) => void;
  close: () => void;
  correct: () => void;
  correctionStarted: () => void;
  saved: (order: PurchaseOrderDTO) => void;
  assigned: (order: PurchaseOrderDTO) => void;
  repair: (review: PurchaseOrderReviewDTO) => void;
  repaired: (order: PurchaseOrderDTO) => void;
  cancelRepair: () => void;
  cancel: (
    requestLeave: (next: AppPage, after?: () => void) => void,
    setDirty: (dirty: boolean) => void
  ) => void;
}

export function usePurchaseOrderWorkspace(
  options: PurchaseOrderWorkspaceOptions = {}
): PurchaseOrderWorkspace {
  const [draft, setDraft] = useState<PurchaseOrderDTO | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [repairing, setRepairing] = useState<PurchaseOrderReviewDTO | null>(null);
  const loadToken = useRef(0);

  const open = useCallback((order: PurchaseOrderDTO) => {
    loadToken.current += 1;
    setRefreshing(false);
    setCorrecting(false);
    setRepairing(null);
    setDraft(order);
  }, []);

  const close = useCallback(() => {
    loadToken.current += 1;
    setRefreshing(false);
    setCorrecting(false);
    setRepairing(null);
    setDraft(null);
  }, []);

  const correct = useCallback(() => {
    setCorrecting(true);
  }, []);

  const repair = useCallback((review: PurchaseOrderReviewDTO) => {
    loadToken.current += 1;
    setRefreshing(false);
    setCorrecting(false);
    setRepairing(review);
  }, []);

  const repaired = useCallback((order: PurchaseOrderDTO) => {
    loadToken.current += 1;
    setRefreshing(false);
    setCorrecting(false);
    setRepairing(null);
    setDraft(order);
  }, []);

  const cancelRepair = useCallback(() => {
    setRepairing(null);
  }, []);

  const correctionStarted = useCallback(() => {
    setCorrecting(true);
  }, []);

  const saved = useCallback((order: PurchaseOrderDTO) => {
    loadToken.current += 1;
    setRefreshing(false);
    setCorrecting(false);
    setRepairing(null);
    setDraft(order);
  }, []);

  const assigned = useCallback((order: PurchaseOrderDTO) => {
    setDraft(order);
  }, []);

  const onRefreshError = options.onRefreshError;
  const cancel = useCallback(
    (
      requestLeave: (next: AppPage, after?: () => void) => void,
      setDirty: (dirty: boolean) => void
    ) => {
      if (!correcting) {
        requestLeave("home", () => {
          setDirty(false);
          close();
        });
        return;
      }
      const id = draft?.ID;
      requestLeave("po", () => {
        setDirty(false);
        if (id === undefined) {
          close();
          return;
        }
        const token = loadToken.current + 1;
        loadToken.current = token;
        setRefreshing(true);
        void GetPurchaseOrder(id)
          .then((fresh) => {
            if (loadToken.current !== token) return;
            setDraft(fresh);
            setCorrecting(false);
            setRefreshing(false);
          })
          .catch((error: unknown) => {
            if (loadToken.current !== token) return;
            close();
            onRefreshError?.(error);
          });
      });
    },
    [correcting, close, draft, onRefreshError]
  );

  const phase: PurchaseOrderWorkspacePhase =
    draft === null
      ? "list"
      : refreshing
        ? "refreshing"
        : repairing !== null
          ? "repair"
          : isSavedPurchaseOrder(draft) && !correcting
            ? "saved"
            : "editor";

  return {
    draft,
    correcting,
    repairing,
    phase,
    open,
    close,
    correct,
    correctionStarted,
    saved,
    assigned,
    repair,
    repaired,
    cancelRepair,
    cancel,
  };
}
