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

export type HomeSectionKey = "drafts" | "poDrafts" | "awaiting" | "recent" | "month" | "summary";

export interface HomeData {
  drafts: Section<{ rows: HomeDraft[]; total: number }>;
  poDrafts: Section<{ rows: HomePODraft[]; total: number }>;
  awaiting: Section<{ rows: HomeAwaiting[]; total: number }>;
  recent: Section<{ rows: HomeQuotation[] }>;
  month: Section<HomeMonthPulse> | null;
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
  currency: string;
}

export function useHomeData({ source, isAdmin, range, currency }: UseHomeDataOptions): {
  data: HomeData;
  retry: (key: HomeSectionKey) => void;
} {
  const [data, setData] = useState<HomeData>(() => initialHomeData(isAdmin));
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
