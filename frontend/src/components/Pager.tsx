// rc4 (#725): one pager for every paged list — quotation drafts and archive,
// PO drafts and archive, Reports fulfillment. "Showing a–b of n <noun>",
// a rows-per-page choice and numbered pages with Previous/Next.
//
// FROZEN INTERFACE — implemented by ticket 725-lists-fe; consumed by the list
// screens. Do not change the props without the lead.

import { Select } from "./Select";

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export interface PagerProps {
  /** 1-based current page. */
  page: number;
  pageSize: number;
  /** Total rows across all pages (server count). */
  total: number;
  pageSizeOptions?: readonly number[];
  /** Plural-aware noun: { one: "quotation", other: "quotations" }. */
  noun: { one: string; other: string };
  onPageChange: (page: number) => void;
  /** Callers reset to page 1 when the size changes: the old page number no
   * longer points at the same rows. */
  onPageSizeChange: (pageSize: number) => void;
  /** Disables navigation while a page is loading. */
  busy?: boolean;
  /** Accessible name of the nav landmark, e.g. "Archive pages". */
  ariaLabel: string;
}

export type PageItem = number | "gap-start" | "gap-end";

/** 1 … 4 5 6 … 12: first, last, and the current page with a neighbour each side. */
export function pageItems(page: number, pages: number): PageItem[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = new Set<number>([1, pages, page - 1, page, page + 1]);
  // Near an edge, show a longer run so the strip keeps a steady width.
  if (page <= 3) for (let n = 1; n <= 4; n += 1) keep.add(n);
  if (page >= pages - 2) for (let n = pages - 3; n <= pages; n += 1) keep.add(n);
  const sorted = [...keep].filter((n) => n >= 1 && n <= pages).sort((x, y) => x - y);
  const items: PageItem[] = [];
  sorted.forEach((n, index) => {
    if (index > 0 && n - sorted[index - 1] > 1) {
      items.push(n <= page ? "gap-start" : "gap-end");
    }
    items.push(n);
  });
  return items;
}

const navButton =
  "inline-flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg border px-2.5 text-small font-medium tnum transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 disabled:cursor-not-allowed disabled:opacity-50 max-lg:h-11 max-lg:min-w-11";

export function Pager(props: PagerProps) {
  const { page, pageSize, total, busy = false } = props;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  const noun = total === 1 ? props.noun.one : props.noun.other;
  const sizes = [...(props.pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS)];
  if (!sizes.includes(pageSize)) sizes.push(pageSize);
  sizes.sort((a, b) => a - b);

  return (
    <div
      data-pager=""
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3"
    >
      <p
        data-pager-summary=""
        className="tnum whitespace-nowrap text-small text-ink-500"
      >
        {total === 0
          ? `No ${props.noun.other}`
          : `Showing ${first}–${last} of ${total} ${noun}`}
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-2.5">
          <span className="whitespace-nowrap text-small text-ink-500">
            Rows per page
          </span>
          <Select
            ariaLabel="Rows per page"
            className="w-[5.5rem]"
            value={pageSize}
            options={sizes.map((size) => ({ value: size, label: String(size) }))}
            onChange={(value) => props.onPageSizeChange(Number(value))}
          />
        </div>
        <nav
          aria-label={props.ariaLabel}
          className="flex items-center gap-1.5"
        >
          <button
            type="button"
            aria-label="Previous page"
            disabled={busy || page <= 1}
            onClick={() => props.onPageChange(page - 1)}
            className={`${navButton} border-rule bg-white text-ink-700 hover:bg-paper-subtle`}
          >
            Previous
          </button>
          {pageItems(page, pages).map((item) =>
            typeof item === "string" ? (
              <span
                key={item}
                aria-hidden="true"
                className="inline-flex h-9 w-6 items-center justify-center text-small text-ink-400 max-lg:h-11"
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                aria-label={`Page ${item}`}
                aria-current={item === page ? "page" : undefined}
                disabled={busy}
                onClick={() => {
                  if (item !== page) props.onPageChange(item);
                }}
                className={`${navButton} ${
                  item === page
                    ? "border-accent-600 bg-accent-600 text-white"
                    : "border-transparent text-ink-700 hover:bg-paper-subtle"
                }`}
              >
                {item}
              </button>
            )
          )}
          <button
            type="button"
            aria-label="Next page"
            disabled={busy || page >= pages}
            onClick={() => props.onPageChange(page + 1)}
            className={`${navButton} border-rule bg-white text-ink-700 hover:bg-paper-subtle`}
          >
            Next
          </button>
        </nav>
      </div>
    </div>
  );
}
