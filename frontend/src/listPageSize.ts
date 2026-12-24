import type { SettingsStorage } from "./workspaceSettings";

// rc4 (#725): rows per page for the quotation Archive and Drafts lists. Like
// the Features Tutorial, it is a device-local preference per account, never
// company data: a missing or corrupt record means the default.

export type PagedList = "quotation-archive" | "quotation-drafts";

export const DEFAULT_LIST_PAGE_SIZE = 25;
export const MIN_LIST_PAGE_SIZE = 1;
export const MAX_LIST_PAGE_SIZE = 100;
const LIST_PAGE_SIZE_VERSION = 1;

export function listPageSizeKey(userId: number, list: PagedList): string {
  return `vera-list-page-size:${userId}:${list}`;
}

function validSize(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_LIST_PAGE_SIZE &&
    value <= MAX_LIST_PAGE_SIZE
  );
}

export function readListPageSize(
  storage: SettingsStorage | null,
  userId: number | null,
  list: PagedList
): number {
  if (storage === null || userId === null) return DEFAULT_LIST_PAGE_SIZE;
  try {
    const raw = storage.getItem(listPageSizeKey(userId, list));
    if (raw === null || raw.trim() === "") return DEFAULT_LIST_PAGE_SIZE;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      (parsed as { version?: unknown }).version !== LIST_PAGE_SIZE_VERSION
    ) {
      return DEFAULT_LIST_PAGE_SIZE;
    }
    const size = (parsed as { pageSize?: unknown }).pageSize;
    return validSize(size) ? size : DEFAULT_LIST_PAGE_SIZE;
  } catch {
    return DEFAULT_LIST_PAGE_SIZE;
  }
}

export function writeListPageSize(
  storage: SettingsStorage | null,
  userId: number | null,
  list: PagedList,
  pageSize: number
): void {
  if (storage === null || userId === null || !validSize(pageSize)) return;
  try {
    storage.setItem(
      listPageSizeKey(userId, list),
      JSON.stringify({ version: LIST_PAGE_SIZE_VERSION, pageSize })
    );
  } catch {
    // A locked-down profile just forgets the choice on reload.
  }
}

/** The device store, or null where access throws (locked-down profiles). */
export function browserListStorage(): SettingsStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
