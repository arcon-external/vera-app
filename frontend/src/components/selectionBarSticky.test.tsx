import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LineSelectionBar } from "./LineSelectionBar";
import { PurchaseOrderSelectionBar } from "./PurchaseOrderGhostPanel";

// #746: the selection bars stick below the shell header, never under it. The
// shell measures its own header into --shell-header-h (AppShell), so the bar's
// sticky top is that height plus a small gap. top-2 alone parked the bar
// behind the z-30 header as soon as the page scrolled.
const BELOW_HEADER = "top-[calc(var(--shell-header-h,64px)+0.5rem)]";

function classOf(markup: string): string[] {
  const match = /class="([^"]*)"/.exec(markup);
  return match === null ? [] : match[1].split(/\s+/);
}

describe("selection bars stick below the shell header", () => {
  it("the quotation bar", () => {
    const classes = classOf(
      renderToStaticMarkup(
        <LineSelectionBar count={2} summary="2 lines" onDelete={() => undefined} onClear={() => undefined} />
      )
    );
    expect(classes).toContain("sticky");
    expect(classes).toContain(BELOW_HEADER);
    expect(classes).not.toContain("top-2");
  });

  it("the purchase order bar", () => {
    const classes = classOf(
      renderToStaticMarkup(
        <PurchaseOrderSelectionBar
          count={2}
          summary="2 lines"
          canAggregate={false}
          aggregateDisabledReason="x"
          matchedCount={0}
          ghostCount={0}
          onAggregate={() => undefined}
          onDelete={() => undefined}
          onClear={() => undefined}
        />
      )
    );
    expect(classes).toContain("sticky");
    expect(classes).toContain(BELOW_HEADER);
    expect(classes).not.toContain("top-2");
  });
});
