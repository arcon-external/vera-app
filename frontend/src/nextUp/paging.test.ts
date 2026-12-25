import { describe, expect, it } from "vitest";
import { MIN_ROWS_PER_PAGE, STACKED_ROWS_PER_PAGE, pageCount, pageOf, pageRange, pageStart, rowsPerPage } from "./paging";

describe("Next up paging (issue #748)", () => {
  it("counts pages, never fewer than one", () => {
    expect(pageCount(0, 6)).toBe(1);
    expect(pageCount(6, 6)).toBe(1);
    expect(pageCount(7, 6)).toBe(2);
    expect(pageCount(12, 6)).toBe(2);
    expect(pageCount(13, 6)).toBe(3);
  });

  it("rows per page: the list height over the row height, at least 3", () => {
    expect(rowsPerPage({ sideBySide: true, listHeight: 460, rowHeight: 76 })).toBe(6);
    expect(rowsPerPage({ sideBySide: true, listHeight: 75, rowHeight: 76 })).toBe(MIN_ROWS_PER_PAGE);
    expect(rowsPerPage({ sideBySide: true, listHeight: 0, rowHeight: 76 })).toBe(MIN_ROWS_PER_PAGE);
    expect(rowsPerPage({ sideBySide: true, listHeight: 1000, rowHeight: 0 })).toBe(MIN_ROWS_PER_PAGE);
  });

  it("stacked: a fixed five rows regardless of any measurement", () => {
    expect(rowsPerPage({ sideBySide: false, listHeight: 900, rowHeight: 76 })).toBe(STACKED_ROWS_PER_PAGE);
    expect(STACKED_ROWS_PER_PAGE).toBe(5);
  });

  it("the page follows the first visible row: a resize keeps it on screen", () => {
    // Page 2 of 5-per-page starts at row 5; with 3-per-page that row is on page 2 (index 1).
    expect(pageOf(5, 5, 12)).toBe(1);
    expect(pageOf(5, 3, 12)).toBe(1);
    expect(pageOf(5, 8, 12)).toBe(0);
    expect(pageOf(5, 2, 12)).toBe(2);
  });

  it("clamps when the list shrinks below the current page", () => {
    expect(pageOf(10, 5, 4)).toBe(0);
    expect(pageOf(10, 5, 11)).toBe(2);
    expect(pageOf(10, 5, 0)).toBe(0);
  });

  it("a page's first row index; a filter reset is start 0", () => {
    expect(pageStart(2, 6)).toBe(12);
    expect(pageOf(0, 6, 40)).toBe(0);
  });

  it("the range text: 1-based, ends at the total on the last page", () => {
    expect(pageRange(0, 6, 12)).toEqual({ from: 1, to: 6, total: 12 });
    expect(pageRange(1, 6, 12)).toEqual({ from: 7, to: 12, total: 12 });
    expect(pageRange(1, 6, 9)).toEqual({ from: 7, to: 9, total: 9 });
    expect(pageRange(0, 6, 0)).toEqual({ from: 0, to: 0, total: 0 });
  });
});
