// rc4 (#725): one pager for every paged list — quotation drafts and archive,
// PO drafts and archive, Reports fulfillment. "Showing a–b of n <noun>",
// a rows-per-page choice and numbered pages with Previous/Next.
//
// FROZEN INTERFACE — implemented by ticket 725-lists-fe; consumed by the list
// screens. Do not change the props without the lead.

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
  onPageSizeChange: (pageSize: number) => void;
  /** Disables navigation while a page is loading. */
  busy?: boolean;
  /** Accessible name of the nav landmark, e.g. "Archive pages". */
  ariaLabel: string;
}

export function Pager(props: PagerProps) {
  const pages = Math.max(1, Math.ceil(props.total / props.pageSize));
  return (
    <nav aria-label={props.ariaLabel} data-pager="">
      <span>
        Page {props.page} of {pages}
      </span>
    </nav>
  );
}
