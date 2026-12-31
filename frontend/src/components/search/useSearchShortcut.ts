import { useEffect, useMemo, type RefObject } from "react";
import { formatBinding, loadBindings, matchShortcut } from "../../shortcuts";

function onScreen(node: HTMLElement): boolean {
  if (!node.isConnected) return false;
  if (node.closest("[hidden],[inert]") !== null) return false;
  const modal = document.querySelector('[aria-modal="true"]');
  return modal === null || modal.contains(node);
}

export function useSearchShortcut(
  ref: RefObject<HTMLInputElement | null>,
  enabled = true
): string {
  const hint = useMemo(() => formatBinding(loadBindings().focusSearch), []);
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (matchShortcut(event, loadBindings(), "global") !== "focusSearch") return;
      const node = ref.current;
      if (node === null || !onScreen(node)) return;
      event.preventDefault();
      node.focus();
      node.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ref, enabled]);
  return hint;
}
