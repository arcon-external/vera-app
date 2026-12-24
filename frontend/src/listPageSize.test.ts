import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_PAGE_SIZE,
  listPageSizeKey,
  readListPageSize,
  writeListPageSize,
} from "./listPageSize";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

describe("list page size memory", () => {
  it("defaults to 25 with no store, no account or nothing saved", () => {
    expect(DEFAULT_LIST_PAGE_SIZE).toBe(25);
    expect(readListPageSize(null, 3, "quotation-archive")).toBe(25);
    expect(readListPageSize(memoryStorage(), null, "quotation-archive")).toBe(25);
    expect(readListPageSize(memoryStorage(), 3, "quotation-drafts")).toBe(25);
  });

  it("remembers a size per list and per user", () => {
    const storage = memoryStorage();
    writeListPageSize(storage, 3, "quotation-archive", 50);
    writeListPageSize(storage, 3, "quotation-drafts", 10);
    writeListPageSize(storage, 4, "quotation-archive", 100);
    expect(readListPageSize(storage, 3, "quotation-archive")).toBe(50);
    expect(readListPageSize(storage, 3, "quotation-drafts")).toBe(10);
    expect(readListPageSize(storage, 4, "quotation-archive")).toBe(100);
    expect(readListPageSize(storage, 4, "quotation-drafts")).toBe(25);
    expect(listPageSizeKey(3, "quotation-archive")).not.toBe(
      listPageSizeKey(3, "quotation-drafts")
    );
  });

  it("treats corrupt or out-of-bounds records as the default", () => {
    const storage = memoryStorage();
    const key = listPageSizeKey(3, "quotation-archive");
    for (const raw of ["", "nope", "{}", '{"version":9,"pageSize":50}',
      '{"version":1,"pageSize":0}', '{"version":1,"pageSize":101}',
      '{"version":1,"pageSize":2.5}', '{"version":1,"pageSize":"50"}']) {
      storage.values.set(key, raw);
      expect(readListPageSize(storage, 3, "quotation-archive")).toBe(25);
    }
  });

  it("refuses to write an out-of-bounds size and survives a throwing store", () => {
    const storage = memoryStorage();
    writeListPageSize(storage, 3, "quotation-archive", 0);
    writeListPageSize(storage, 3, "quotation-archive", 101);
    expect(storage.values.size).toBe(0);
    const broken = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
      removeItem: () => undefined,
    };
    expect(() => writeListPageSize(broken, 3, "quotation-archive", 50)).not.toThrow();
    expect(readListPageSize(broken, 3, "quotation-archive")).toBe(25);
  });
});
