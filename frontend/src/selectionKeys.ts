/**
 * #740: the keys both line editors share for a selection. Pure helpers, no
 * React: the quotation editor and the purchase order editor each keep their own
 * selection state and call these from one document-level keydown hook.
 */
import { formatBinding, isMac, loadBindings, matchShortcut } from "./shortcuts";

export type Platform = "mac" | "other";

export interface DeleteKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function currentPlatform(): Platform {
  return isMac() ? "mac" : "other";
}

/**
 * Delete removes the selection. A Mac keyboard's "delete" key reports
 * Backspace, so there both keys count; elsewhere only Delete does, so a stray
 * Backspace never removes lines. Never with a modifier held.
 */
export function isDeleteSelectionKey(
  event: DeleteKeyEvent,
  platform: Platform
): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
    return false;
  }
  if (event.key === "Delete") return true;
  return platform === "mac" && event.key === "Backspace";
}

/**
 * The same test, honouring a rebind from Settings › Keyboard: while the
 * binding is still its default the platform rule above applies; once staff
 * rebind it, their key is the only one.
 */
export function matchesDeleteSelection(
  event: KeyboardEvent,
  platform: Platform = currentPlatform()
): boolean {
  const bindings = loadBindings();
  const binding = bindings.selectionDelete;
  const isDefault =
    binding.key === "Delete" &&
    !binding.mod &&
    !binding.ctrl &&
    !binding.alt &&
    !binding.shift;
  if (isDefault) return isDeleteSelectionKey(event, platform);
  return matchShortcut(event, bindings, "selection") === "selectionDelete";
}

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "range",
  "color",
  "image",
]);

/** True when the target takes typed text or a choice, so line keys must leave it alone. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    return !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type);
  }
  return target.isContentEditable === true;
}

/**
 * The keycap text for the delete hint: `Delete ⌫` on macOS, `Del` elsewhere
 * while the binding is its default; a rebind shows the registry's own label.
 */
export function deleteKeyLabel(platform: Platform = currentPlatform()): string {
  const binding = loadBindings().selectionDelete;
  const isDefault =
    binding.key === "Delete" &&
    !binding.mod &&
    !binding.ctrl &&
    !binding.alt &&
    !binding.shift;
  if (!isDefault) return formatBinding(binding);
  return platform === "mac" ? "Delete ⌫" : "Del";
}
