import { useCallback, useEffect, useRef, useState } from "react";

// rc4 (#725): one server-paged, searchable list. The quotation Archive and
// Drafts share it. It owns the request token (an answer that is not the latest
// request is dropped), the 250ms search debounce, and "stale while loading":
// the previous rows stay put while the next page is in flight, so a page turn
// never flashes an empty or skeleton state.

export const SEARCH_DEBOUNCE_MS = 250;

export interface PageQuery {
  Page: number;
  PageSize: number;
  Search: string;
}

export interface PageResult<T> {
  rows: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface UsePagedListOptions<T> {
  fetchPage: (query: PageQuery) => Promise<PageResult<T>>;
  initialPageSize: number;
  /** Called with the load error; the hook also exposes it as `error`. */
  onError?: (cause: unknown) => void;
  /** Called after a size change so the choice can be remembered. */
  onPageSizeChange?: (pageSize: number) => void;
}

export function usePagedList<T>(options: UsePagedListOptions<T>) {
  const { fetchPage, onError } = options;
  const [rows, setRows] = useState<T[]>([]);
  const [page, setPageState] = useState(1);
  const [pageSize, setPageSizeState] = useState(options.initialPageSize);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [searchText, setSearchText] = useState("");
  const [committed, setCommitted] = useState("");
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  const token = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    const mine = ++token.current;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const result = await fetchRef.current({
          Page: page,
          PageSize: pageSize,
          Search: committed,
        });
        if (mine !== token.current) return;
        setRows(result.rows);
        setTotal(result.total);
        setTotalPages(Math.max(1, result.totalPages));
        // The server clamps an out-of-range page; adopt what it answered.
        if (result.page >= 1 && result.page !== page) setPageState(result.page);
        if (result.pageSize >= 1 && result.pageSize !== pageSize) {
          setPageSizeState(result.pageSize);
        }
        setLoaded(true);
        setLoading(false);
      } catch (cause) {
        if (mine !== token.current) return;
        setError("load failed");
        setLoading(false);
        onErrorRef.current?.(cause);
      }
    })();
  }, [page, pageSize, committed, nonce]);

  // Typing commits after a pause and returns to page 1; clear/Enter commit now.
  useEffect(() => {
    if (searchText.trim() === committed) return;
    const timer = setTimeout(() => {
      setCommitted(searchText.trim());
      setPageState(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText, committed]);

  const commitNow = useCallback(() => {
    setCommitted(searchText.trim());
    setPageState(1);
  }, [searchText]);

  const clearSearch = useCallback(() => {
    setSearchText("");
    setCommitted("");
    setPageState(1);
  }, []);

  const setPage = useCallback((next: number) => setPageState(Math.max(1, next)), []);

  const setPageSize = useCallback(
    (next: number) => {
      setPageSizeState(next);
      setPageState(1);
      options.onPageSizeChange?.(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [options.onPageSizeChange]
  );

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  /** A row was removed: drop it now, then refetch (stepping back if the page emptied). */
  const removed = useCallback(
    (match: (row: T) => boolean) => {
      setRows((current) => current.filter((row) => !match(row)));
      if (rows.length <= 1 && page > 1) setPageState(page - 1);
      else setNonce((n) => n + 1);
    },
    [rows.length, page]
  );

  return {
    rows,
    page,
    pageSize,
    total,
    totalPages,
    searchText,
    setSearchText,
    committed,
    commitNow,
    clearSearch,
    setPage,
    setPageSize,
    reload,
    removed,
    loading,
    loaded,
    error,
  };
}

/** What a list screen renders from; the snapshot harness builds one by hand. */
export type PagedListState<T> = ReturnType<typeof usePagedList<T>>;
