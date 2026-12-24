import { useCallback, useEffect, useRef, useState } from "react";
import type {
  HomeAwaiting,
  HomeDraft,
  HomeMonthPulse,
  HomePODraft,
  HomeQuotation,
  HomeSummary,
  MonthRange,
  Section,
} from "./home";
import type { HomeSource } from "./homeSource";

// Issue #741 phase 2: the home page's sections, each loaded on its own.
//
// Staff never reach the admin read: `month` is requested only when isAdmin is
// true, and `summary` only when it is false, so each role makes exactly the
// calls its month card needs. A section's Try again reloads that section only.

export type HomeSectionKey = "drafts" | "poDrafts" | "awaiting" | "recent" | "month" | "summary";

export interface HomeData {
  drafts: Section<{ rows: HomeDraft[]; total: number }>;
  poDrafts: Section<{ rows: HomePODraft[]; total: number }>;
  awaiting: Section<{ rows: HomeAwaiting[]; total: number }>;
  recent: Section<{ rows: HomeQuotation[] }>;
  /** Admin only; null for staff, who never call the report. */
  month: Section<HomeMonthPulse> | null;
  /** Staff only; null for an admin, whose card reads the report instead. */
  summary: Section<HomeSummary> | null;
}

export const HOME_LOAD_ERRORS: Record<HomeSectionKey, string> = {
  drafts: "Couldn't load your drafts.",
  poDrafts: "Couldn't load purchase order drafts.",
  awaiting: "Couldn't load quotations waiting for a PO.",
  recent: "Couldn't load recent quotations.",
  month: "Couldn't load this month's purchase orders.",
  summary: "Couldn't load this month's quotations.",
};

const LOADING = { status: "loading" } as const;

export function initialHomeData(isAdmin: boolean): HomeData {
  return {
    drafts: LOADING,
    poDrafts: LOADING,
    awaiting: LOADING,
    recent: LOADING,
    month: isAdmin ? LOADING : null,
    summary: isAdmin ? null : LOADING,
  };
}

export interface UseHomeDataOptions {
  source: HomeSource;
  isAdmin: boolean;
  range: MonthRange;
  /** The report currency for the admin month card. */
  currency: string;
}

export function useHomeData({ source, isAdmin, range, currency }: UseHomeDataOptions): {
  data: HomeData;
  retry: (key: HomeSectionKey) => void;
} {
  const [data, setData] = useState<HomeData>(() => initialHomeData(isAdmin));
  // One token per section: a slow answer from an earlier attempt can never
  // overwrite a newer one, and an unmounted page ignores every late answer.
  const tokens = useRef<Record<HomeSectionKey, number>>({
    drafts: 0,
    poDrafts: 0,
    awaiting: 0,
    recent: 0,
    month: 0,
    summary: 0,
  });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(
    (key: HomeSectionKey) => {
      // The access rule lives here, not in the component: a staff page has no
      // path that requests the report.
      if (key === "month" && !isAdmin) return;
      if (key === "summary" && isAdmin) return;
      const token = ++tokens.current[key];
      setData((current) => ({ ...current, [key]: LOADING }));
      const read: () => Promise<unknown> = {
        drafts: () => source.drafts(),
        poDrafts: () => source.poDrafts(),
        awaiting: () => source.awaiting(),
        recent: () => source.recent(),
        month: () => source.monthReport(range, currency),
        summary: () => source.summary(range.month),
      }[key];
      const settle = (next: Section<unknown>) => {
        if (!mounted.current || tokens.current[key] !== token) return;
        setData((current) => ({ ...current, [key]: next }));
      };
      // The call itself sits inside the promise chain, so a binding that
      // throws synchronously is a section error rather than a page crash.
      void Promise.resolve()
        .then(read)
        .then(
          (value) => settle({ status: "ready", data: value }),
          (error: unknown) => {
            console.error(`home: ${key} read failed`, error);
            settle({ status: "error", message: HOME_LOAD_ERRORS[key] });
          }
        );
    },
    [source, isAdmin, range, currency]
  );

  useEffect(() => {
    setData(initialHomeData(isAdmin));
    const keys: HomeSectionKey[] = ["drafts", "poDrafts", "awaiting", "recent", isAdmin ? "month" : "summary"];
    for (const key of keys) load(key);
  }, [load, isAdmin]);

  return { data, retry: load };
}
