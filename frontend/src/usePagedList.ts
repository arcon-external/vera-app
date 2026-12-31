import { useCallback, useEffect, useRef, useState } from "react";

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
  onError?: (cause: unknown) => void;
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
    [options.onPageSizeChange]
  );

  const reload = useCallback(() => setNonce((n) => n + 1), []);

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

export type PagedListState<T> = ReturnType<typeof usePagedList<T>>;
