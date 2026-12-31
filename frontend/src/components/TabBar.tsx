import { useRef, type JSX, type KeyboardEvent } from "react";

export type TabItem = { id: string; label: string };

export function tabPanelId(idPrefix: string, id: string): string {
  return `${idPrefix}-panel-${id}`;
}

export function tabId(idPrefix: string, id: string): string {
  return `${idPrefix}-tab-${id}`;
}

export function tabAfterKey(items: TabItem[], active: string, key: string): string | null {
  const count = items.length;
  if (count === 0) return null;
  const current = items.findIndex((tab) => tab.id === active);
  const from = current === -1 ? 0 : current;
  let next: number;
  switch (key) {
    case "ArrowLeft":
      next = (from + count - 1) % count;
      break;
    case "ArrowRight":
      next = (from + 1) % count;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = count - 1;
      break;
    default:
      return null;
  }
  return items[next].id;
}

const TABLIST_CLASS = "inline-flex rounded-lg border border-rule bg-paper-muted p-0.5";

export function TabBar(props: {
  items: TabItem[];
  active: string;
  onSelect: (id: string) => void;
  label: string;
  idPrefix?: string;
}): JSX.Element {
  const { items, active, onSelect, label, idPrefix } = props;
  const tablistRef = useRef<HTMLDivElement>(null);

  const activeIndex = items.findIndex((tab) => tab.id === active);
  const stopIndex = activeIndex === -1 ? 0 : activeIndex;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const nextId = tabAfterKey(items, active, event.key);
    if (nextId === null) return;
    event.preventDefault();
    const tabs = tablistRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[items.findIndex((tab) => tab.id === nextId)]?.focus();
    onSelect(nextId);
  };

  return (
    <div
      ref={tablistRef}
      role="tablist"
      aria-label={label}
      className={TABLIST_CLASS}
      onKeyDown={onKeyDown}
    >
      {items.map((tab, index) => {
        const selected = active === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={index === stopIndex ? 0 : -1}
            {...(idPrefix !== undefined
              ? { id: tabId(idPrefix, tab.id), "aria-controls": tabPanelId(idPrefix, tab.id) }
              : {})}
            onClick={() => onSelect(tab.id)}
            className={`min-h-8 rounded-md px-4 py-1.5 text-small font-medium transition-colors duration-150 ease-out-quart focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
              selected
                ? "bg-white text-ink-950 shadow-card"
                : "text-ink-500 hover:text-ink-800"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
