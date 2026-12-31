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

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    return !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type);
  }
  return target.isContentEditable === true;
}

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
