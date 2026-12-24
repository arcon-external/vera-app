import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import { PurchaseOrderReportComparisonGrid } from "./PurchaseOrderReportComparisonGrid";

// Issue #642: the comparison grid is presentation only. Its one job is the
// responsive column count and the odd-final-card span, so the suite renders
// supplied card content verbatim and checks the wrapper geometry. It cannot see
// a resolved 1024px media query; the classes are the browser-facing evidence.

function grid(children: ReactNode): string {
  return renderToStaticMarkup(
    <PurchaseOrderReportComparisonGrid>{children}</PurchaseOrderReportComparisonGrid>
  );
}

function wrappers(html: string): string[] {
  return html.split("data-comparison-card").slice(1);
}

describe("PurchaseOrderReportComparisonGrid", () => {
  it("renders one column below lg and two at lg or wider, stretching rows", () => {
    const html = grid(<div>January</div>);
    expect(html).toContain("data-comparison-grid");
    expect(html).toContain("grid-cols-1");
    expect(html).toContain("lg:grid-cols-2");
    expect(html).toContain("items-stretch");
  });

  it("stretches every card wrapper to fill its shared row height", () => {
    const html = grid(
      [
        <div key="january">January</div>,
        <div key="february">February</div>,
      ]
    );
    for (const card of wrappers(html)) {
      expect(card).toContain("h-full");
    }
  });

  it("wraps every supplied child in canonical order, verbatim", () => {
    const html = grid(
      [
        <div key="january">January</div>,
        <div key="february">February</div>,
        <div key="march">March</div>,
      ]
    );
    const cards = wrappers(html);
    expect(cards).toHaveLength(3);
    const january = html.indexOf("January");
    const february = html.indexOf("February");
    const march = html.indexOf("March");
    expect(january).toBeGreaterThan(-1);
    expect(february).toBeGreaterThan(january);
    expect(march).toBeGreaterThan(february);
    expect(html).toContain("<div>January</div>");
    expect(html).toContain("<div>February</div>");
    expect(html).toContain("<div>March</div>");
  });

  it("keeps an odd final card in its own column instead of spanning", () => {
    const three = grid(
      [
        <div key="january">January</div>,
        <div key="february">February</div>,
        <div key="march">March</div>,
      ]
    );
    const cards = wrappers(three);
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(card).not.toContain("data-comparison-last-odd");
      expect(card).not.toContain("col-span-2");
    }
  });

  it("leaves an even final card in its column too", () => {
    const four = grid(
      [
        <div key="january">January</div>,
        <div key="february">February</div>,
        <div key="march">March</div>,
        <div key="april">April</div>,
      ]
    );
    expect(four).not.toContain("data-comparison-last-odd");
    expect(four).not.toContain("col-span-2");

    const one = wrappers(
      grid(<div>January</div>)
    );
    expect(one).toHaveLength(1);
    expect(one[0]).not.toContain("data-comparison-last-odd");
    expect(one[0]).not.toContain("col-span-2");
  });

  it("renders an empty grid when there are no children", () => {
    const html = grid(null);
    expect(html).toContain("data-comparison-grid");
    expect(html).not.toContain("data-comparison-card");
  });
});
