// Central keyboard-shortcut registry: defaults, per-device overrides,
// matching, and conflict validation. Every consumer (App handler, editor
// grid, help overlay, Keyboard settings) reads this module, so what the
// user configured is always what fires and what the docs show.
//
// Storage is localStorage, never the server: bindings are device-local
// (macOS Cmd vs Windows Ctrl, personal keyboards), must work offline, and
// carry no security value.

export type ActionId =
  | "exportPdf"
  | "prepare"
  | "newQuotation"
  | "gotoHome"
  | "gotoEditor"
  | "gotoDrafts"
  | "gotoArchive"
  | "gotoPurchaseOrder"
  | "gotoAdmin"
  | "gotoSettings"
  | "toggleHelp"
  | "focusSearch"
  | "gridUp"
  | "gridDown"
  | "gridLeft"
  | "gridRight"
  | "gridEnter"
  | "gridEnterBack"
  | "archiveUp"
  | "archiveDown"
  | "archiveOpen"
  | "selectionDelete"
  | "rowMoveUp"
  | "rowMoveDown"
  | "rowAddChild"
  | "rowAddDescription"
  | "rowDelete"
  | "rowActions";

export interface Binding {
  /** Command on macOS, Control on Windows/Linux. */
  mod: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  /** Single key name: "s", "Enter", "ArrowUp", "?", "1" … */
  key: string;
}

export interface ActionDef {
  id: ActionId;
  label: string;
  hint: string;
  default: Binding;
}

export const SHORTCUT_ACTIONS: ActionDef[] = [
  { id: "exportPdf", label: "Export PDF", hint: "From the editor, when ready", default: { mod: true, ctrl: false, shift: false, alt: false, key: "s" } },
  { id: "prepare", label: "Prepare quotation", hint: "From the editor", default: { mod: true, ctrl: false, shift: false, alt: false, key: "Enter" } },
  { id: "newQuotation", label: "New quotation", hint: "Discard-confirm flow still applies", default: { mod: true, ctrl: false, shift: false, alt: false, key: "n" } },
  { id: "gotoHome", label: "Go to Home", hint: "", default: { mod: false, ctrl: false, shift: false, alt: true, key: "0" } },
  { id: "gotoEditor", label: "Go to Quotation Editor", hint: "", default: { mod: false, ctrl: false, shift: false, alt: true, key: "1" } },
  { id: "gotoDrafts", label: "Go to Quotation Drafts", hint: "", default: { mod: false, ctrl: false, shift: false, alt: true, key: "2" } },
  { id: "gotoArchive", label: "Go to Quotation Archive", hint: "", default: { mod: false, ctrl: false, shift: false, alt: true, key: "3" } },
  { id: "gotoPurchaseOrder", label: "Go to Purchase Orders", hint: "", default: { mod: false, ctrl: false, shift: false, alt: true, key: "4" } },
  { id: "gotoAdmin", label: "Go to Admin Dashboard", hint: "Admins only", default: { mod: false, ctrl: false, shift: false, alt: true, key: "5" } },
  { id: "gotoSettings", label: "Go to Account settings", hint: "", default: { mod: false, ctrl: false, shift: false, alt: true, key: "6" } },
  { id: "toggleHelp", label: "Shortcuts overlay", hint: "Also closes it", default: { mod: false, ctrl: false, shift: false, alt: false, key: "?" } },
  // rc5 (#733): focus the visible page's primary search (lists and pickers).
  { id: "focusSearch", label: "Focus search", hint: "Lists and pickers", default: { mod: false, ctrl: false, shift: false, alt: false, key: "/" } },
  { id: "gridUp", label: "Grid: move up", hint: "Editor cells", default: { mod: false, ctrl: false, shift: false, alt: false, key: "ArrowUp" } },
  { id: "gridDown", label: "Grid: move down", hint: "Editor cells", default: { mod: false, ctrl: false, shift: false, alt: false, key: "ArrowDown" } },
  { id: "gridLeft", label: "Grid: move left", hint: "Editor cells", default: { mod: false, ctrl: false, shift: false, alt: false, key: "ArrowLeft" } },
  { id: "gridRight", label: "Grid: move right", hint: "Editor cells", default: { mod: false, ctrl: false, shift: false, alt: false, key: "ArrowRight" } },
  { id: "gridEnter", label: "Grid: Tab advance", hint: "Tab moves right (Enter moves down); Shift reverses either", default: { mod: false, ctrl: false, shift: false, alt: false, key: "Tab" } },
  { id: "gridEnterBack", label: "Grid: Shift+Tab advance", hint: "Shift+Tab moves left (Shift+Enter moves up)", default: { mod: false, ctrl: false, shift: true, alt: false, key: "Tab" } },
  { id: "archiveUp", label: "Archive: previous", hint: "Quotation list", default: { mod: false, ctrl: false, shift: false, alt: false, key: "ArrowUp" } },
  { id: "archiveDown", label: "Archive: next", hint: "Quotation list", default: { mod: false, ctrl: false, shift: false, alt: false, key: "ArrowDown" } },
  { id: "archiveOpen", label: "Archive: open", hint: "Quotation list", default: { mod: false, ctrl: false, shift: false, alt: false, key: "Enter" } },
  // #740: removes the selected lines in both editors. Mac also accepts Backspace
  // while this keeps its default key (see selectionKeys.ts).
  { id: "selectionDelete", label: "Delete selected lines", hint: "Quotation and PO lines; Mac also accepts Backspace", default: { mod: false, ctrl: false, shift: false, alt: false, key: "Delete" } },
  // #746: row actions, from any field in a line or sub-item row. With rows
  // selected, the moves and Delete act on the selection.
  { id: "rowMoveUp", label: "Move row up", hint: "Line or sub-item; a selected block moves together", default: { mod: false, ctrl: false, shift: false, alt: true, key: "ArrowUp" } },
  { id: "rowMoveDown", label: "Move row down", hint: "Line or sub-item; a selected block moves together", default: { mod: false, ctrl: false, shift: false, alt: true, key: "ArrowDown" } },
  { id: "rowAddChild", label: "Add sub-item", hint: "Add sub-sub-item on a sub-item; splits a plain line", default: { mod: true, ctrl: false, shift: true, alt: false, key: "Enter" } },
  { id: "rowAddDescription", label: "Add description line", hint: "Plain lines", default: { mod: false, ctrl: false, shift: true, alt: true, key: "Enter" } },
  // Not Mod+Backspace: in a text field that deletes the previous word.
  { id: "rowDelete", label: "Delete row", hint: "The focused line or sub-item", default: { mod: true, ctrl: false, shift: true, alt: false, key: "Backspace" } },
  { id: "rowActions", label: "Row actions", hint: "Also Shift+F10 and the Menu key", default: { mod: true, ctrl: false, shift: false, alt: false, key: "." } },
];

export const SHORTCUT_STORAGE_KEY = "vera-shortcuts";

export type BindingMap = Partial<Record<ActionId, Binding>>;

export function isMac(): boolean {
  try {
    return /mac/i.test(window.navigator.platform);
  } catch {
    return false;
  }
}

/** Merge stored overrides over defaults. Unknown ids are ignored. */
export function loadBindings(): Record<ActionId, Binding> {
  const merged = {} as Record<ActionId, Binding>;
  for (const action of SHORTCUT_ACTIONS) merged[action.id] = { ...action.default };
  try {
    const raw = window.localStorage.getItem(SHORTCUT_STORAGE_KEY);
    if (!raw) return merged;
    const parsed = JSON.parse(raw) as BindingMap;
    for (const action of SHORTCUT_ACTIONS) {
      const override = parsed[action.id];
      if (override && typeof override.key === "string" && override.key !== "") {
        merged[action.id] = {
          mod: !!override.mod,
          ctrl: !!override.ctrl,
          shift: !!override.shift,
          alt: !!override.alt,
          key: override.key,
        };
      }
    }
  } catch {
    // Corrupt JSON means defaults; never break the app over shortcuts.
  }
  return merged;
}

export function saveBindings(overrides: BindingMap): void {
  window.localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(overrides));
}

export function resetBindings(): void {
  try {
    window.localStorage.removeItem(SHORTCUT_STORAGE_KEY);
  } catch {
    // Best-effort only.
  }
}

/** True when the event target is an editable field. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return target.isContentEditable;
}

function eventMatches(event: KeyboardEvent, binding: Binding): boolean {
  const modPressed = isMac() ? event.metaKey : event.ctrlKey;
  // On macOS Ctrl counts only when explicitly bound (avoids hijacking
  // Ctrl+click-style chords); on Windows mod IS ctrl.
  const ctrlPressed = isMac() ? event.ctrlKey : false;
  if (!!binding.mod !== modPressed) return false;
  if (!!binding.ctrl !== ctrlPressed) return false;
  if (!!binding.alt !== event.altKey) return false;
  const want = binding.key;
  const got = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (got !== want.toLowerCase() && got !== want) return false;
  // Shifted punctuation ("?") implies its own Shift: the character alone
  // disambiguates, so don't demand shift equality for it. Letters keep
  // exact Shift matching so Shift+S stays distinct from s.
  if (want.length === 1 && !/[a-zA-Z0-9]/.test(want)) return true;
  return !!binding.shift === event.shiftKey;
}

/**
 * Match a keydown to an action id within one scope. Grid and archive
 * scopes are evaluated by their own containers, where focus sitting in an
 * input is expected — so the typing guard applies to the global scope
 * only, keeping bare keys (?, E, Alt+digits) out of text fields while
 * letting mod-bearing shortcuts (mod+S) fire anywhere.
 */
export function matchShortcut(
  event: KeyboardEvent,
  bindings: Record<ActionId, Binding>,
  scope: "global" | "grid" | "archive" | "selection" | "row"
): ActionId | null {
  const typing = scope === "global" && isTypingTarget(event.target);
  const pool =
    scope === "grid"
      ? SHORTCUT_ACTIONS.filter((a) => a.id.startsWith("grid"))
      : scope === "archive"
        ? SHORTCUT_ACTIONS.filter((a) => a.id.startsWith("archive"))
        : scope === "selection"
          ? SHORTCUT_ACTIONS.filter((a) => a.id.startsWith("selection"))
          : scope === "row"
            ? SHORTCUT_ACTIONS.filter((a) => a.id.startsWith("row"))
            : SHORTCUT_ACTIONS.filter(
                (a) =>
                  !a.id.startsWith("grid") &&
                  !a.id.startsWith("archive") &&
                  !a.id.startsWith("selection") &&
                  !a.id.startsWith("row")
              );
  for (const action of pool) {
    if (typing) {
      const binding = bindings[action.id];
      const bare = !binding.mod && !binding.ctrl && !binding.alt;
      if (bare) continue;
    }
    if (eventMatches(event, bindings[action.id])) return action.id;
  }
  return null;
}

/** Human label for a binding, platform-aware (⌘ on macOS, Ctrl elsewhere). */
export function formatBinding(binding: Binding): string {
  const parts: string[] = [];
  if (binding.mod) parts.push(isMac() ? "⌘" : "Ctrl");
  if (binding.ctrl) parts.push("Ctrl");
  if (binding.alt) parts.push(isMac() ? "⌥" : "Alt");
  if (binding.shift) parts.push("⇧");
  let key = binding.key;
  const arrows: Record<string, string> = {
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Backspace: "⌫",
  };
  if (key === " ") key = "Space";
  else if (arrows[key] !== undefined) key = arrows[key];
  else if (key.length === 1) key = key.toUpperCase();
  parts.push(key);
  return parts.join(isMac() ? "" : "+");
}

/** Reject duplicate bindings across actions; returns a human error or "". */
export function validateBindings(bindings: Record<ActionId, Binding>): string {
  const seen = new Map<string, ActionId>();
  for (const action of SHORTCUT_ACTIONS) {
    const binding = bindings[action.id];
    const signature = [
      binding.mod ? "mod" : "",
      binding.ctrl ? "ctrl" : "",
      binding.shift ? "shift" : "",
      binding.alt ? "alt" : "",
      binding.key,
    ].join("+");
    const clash = seen.get(signature);
    if (clash) {
      const first = SHORTCUT_ACTIONS.find((a) => a.id === clash);
      return `${formatBinding(binding)} is already ${first?.label ?? clash}.`;
    }
    seen.set(signature, action.id);
  }
  return "";
}

/** Capture a keydown as a Binding for the rebind recorder. */
export function bindingFromEvent(event: KeyboardEvent): Binding | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return null;
  return {
    mod: isMac() ? event.metaKey : event.ctrlKey,
    ctrl: isMac() ? event.ctrlKey : false,
    shift: event.shiftKey,
    alt: event.altKey,
    key: event.key.length === 1 ? event.key.toLowerCase() : event.key,
  };
}
