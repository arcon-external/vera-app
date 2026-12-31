import { useCallback, useEffect, useRef, useState } from "react";

export interface DeleteNotice {
  message: string;
  detail?: string;
  restore: () => void;
}

const NOTICE_MS = 10_000;
const UNSET = Symbol("unset");

export function useDeleteNotice(watched: unknown) {
  const [notice, setNotice] = useState<DeleteNotice | null>(null);
  const baseline = useRef<unknown>(UNSET);
  const current = useRef<DeleteNotice | null>(null);

  const show = useCallback((next: DeleteNotice) => {
    baseline.current = UNSET;
    current.current = next;
    setNotice(next);
  }, []);
  const dismiss = useCallback(() => {
    current.current = null;
    setNotice(null);
  }, []);
  const undo = useCallback(() => {
    const active = current.current;
    current.current = null;
    setNotice(null);
    active?.restore();
  }, []);

  useEffect(() => {
    if (notice === null) return;
    if (baseline.current === UNSET) {
      baseline.current = watched;
      return;
    }
    if (baseline.current !== watched) dismiss();
  }, [notice, watched, dismiss]);

  useEffect(() => {
    if (notice === null) return;
    const timer = setTimeout(dismiss, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);

  return { notice, show, dismiss, undo };
}
