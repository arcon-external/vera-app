import { Children, isValidElement, type JSX, type ReactNode } from "react";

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
