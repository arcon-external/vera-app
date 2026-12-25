import { Children, isValidElement, type JSX, type ReactNode } from "react";

// Issue #642: the individual-comparison grid.
//
// It is presentation only. Callers supply cards in canonical selection order;
// this module never sorts, sums or reads report data. One column below the
// existing `lg` breakpoint and two above. Every card fills its row's shared
// height (`items-stretch`), so paired cards line up without forcing separate
// rows to match each other. An odd final card keeps its own column width; it
// never spans both columns.

export function PurchaseOrderReportComparisonGrid({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const cards = Children.toArray(children);
  return (
    <div
      data-comparison-grid
      className="grid min-w-0 grid-cols-1 items-stretch gap-4 lg:grid-cols-2"
    >
      {cards.map((card, index) => {
        const key =
          isValidElement(card) && card.key !== null
            ? String(card.key)
            : `comparison-card-${index}`;
        return (
          <div key={key} data-comparison-card className="h-full min-w-0">
            {card}
          </div>
        );
      })}
    </div>
  );
}
