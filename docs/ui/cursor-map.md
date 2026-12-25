# Cursor map

The mouse cursor tells staff what a click will do. This is the one map, applied
to the desktop app (`frontend/src/index.css`, `@layer base`) and the verification
portal (`backend/api/verify_template.html`), and enforced by
`scripts/cursor-audit.mjs` (issue #743).

Tailwind v4's preflight gives `<button>` the arrow, so nothing is a pointer
unless a rule says so. The rules key on **what an element is or does** (tag, ARIA
role, a `data-row-*` hook), not on a class. A new button is mapped the day it is
written; no `cursor-*` utility is needed or wanted.

## Roles

| Role | Cursor | Selector (base layer) | Why |
|---|---|---|---|
| Action or navigation: buttons, links, tabs, menu items, options, switches, chips that open something, select triggers, pager, sortable headers, legend toggles, `summary` | `pointer` | `button, a[href], summary, select, [role=button\|link\|tab\|menuitem*\|option\|switch\|checkbox\|radio\|combobox\|treeitem]` | A click does something. |
| Checkboxes, radios, file, colour, range inputs, and their labels | `pointer` | `input[type=checkbox\|radio\|file\|color\|button\|submit\|reset\|range]`, `label:has(` a checkbox, radio, file, colour or `select` `)` | The label is part of the control. |
| Text entry: text, number, search, email, password, tel, url and date inputs, `textarea`, editable cells (`contenteditable`) | `text` | `input[type=text…], textarea, [contenteditable]` | Typing happens here. Date inputs count: they take typing as well as a picker. |
| Label of a text control, headings, static chrome | `default` | `label` | Not clickable in its own right. |
| Read-only text (amounts, quotation numbers, document text) | `auto` (I-beam over text) | none | Copying stays natural. |
| Selectable row body in the editors (quotation and PO lines, PO ghost lines), only while selection is on | `pointer` | `[data-row-select]` | A click selects the line. Inputs inside keep `text`. |
| Row or card that opens a record (archive, drafts) | `pointer` | `[data-row-open]` | A click navigates. |
| Chart plot area with a hover readout | `crosshair` | `[data-chart-surface]` | Reading values at a point. Legend entries are buttons, so `pointer`. |
| Help: `abbr[title]`, `[data-cursor-help]` | `help` | `abbr[title], [data-cursor-help]` | A hover explanation. **There is no such element in the app today** (no `abbr`, no help icon with a tooltip; `title=` on buttons is not one). The rule is ready for the first one. |
| Region loading or running a blocking request | `progress` | `[aria-busy=true]` (not a form control) | Work is happening. Never `wait`, which freezes the whole page. |
| Disabled control (`disabled` or `aria-disabled=true`), and a label around one | `not-allowed` | `:disabled, [aria-disabled=true], label:has(:disabled)` | Refused. It never shows `pointer`. |
| Disabled control whose own request is running (`aria-busy=true`) | `progress` | `button[aria-busy=true]:disabled` | Accepted, in flight. |
| Row grip in the editors (#746) | `grab` | `[data-drag-handle]` | Press and move reorders the row; a click on the same grip opens the row's list, so `grab` wins over `pointer`. |
| A row being dragged, and the page while it is | `grabbing` | `[data-dragging], [data-dragging] *` | The drag is in progress. |
| Action ring slots (#746) | `pointer`; a dimmed slot `not-allowed` | `button[role=menuitem]`, `[aria-disabled=true]` | Slots are menu items. A dimmed slot stays in place, refused. |
| Action ring hub, scrim, labels and the hold progress ring | `default` | none | Static. A press on the scrim closes the ring, which promises nothing a pointer should. |

### Busy: who shows `progress`, who stays `not-allowed`

- **The control whose own request is running** shows `progress`. Use the shared
  button's prop: `<Button busy={saving}>` sets `aria-busy="true"` and `disabled`
  together. Every request trigger (save, final save, confirm, export, upload,
  restore, login, refresh, assign, link) uses it.
- **Every other control blocked meanwhile** (Cancel, Back, pager, inputs, a
  sibling Save) uses plain `disabled` and keeps `not-allowed`, because it really
  is unavailable. Never put `busy` on those.
- A raw `<button>` that must stay raw sets `aria-busy` itself.

Role rules sit in `:where()` (specificity 0), so a deliberate utility on one
element can still override them. The disabled rules come last and win.

## States

| State | Cursor |
|---|---|
| Hover | the role's cursor; hover styling is colour only |
| Focus (keyboard) | unchanged; the focus ring carries it |
| Disabled | `not-allowed` |
| Busy (button) | `progress` |
| Busy (region) | `progress` on the region; controls inside keep their own |
| Dragging | `grabbing` (see the grip rows above) |
| Holding on a row (click-and-hold, #746) | unchanged: the progress ring is the cue |

## Not mapped, on purpose

- **Holding.** A press held on a row keeps its cursor (`text` over a field,
  the row's own otherwise). From 150ms a progress ring fills around the
  pointer and becomes the action ring's hub at the threshold; switching the
  cursor as well would flicker on every slow ordinary click, which looks the
  same for the first 150ms.
- **File drop.** There is no drop zone (the PO PDF and the company logo use a
  file-picker button). A drop zone would need a `copy` role, added here and to
  the guard together.
- **Resize.** There are no custom resizers. The browser's own `textarea` grip
  keeps the browser's resize cursor.
- **Modal backdrops, the PDF preview.** Static. They show `default`/`auto`;
  clicking a backdrop does nothing the cursor should promise.
- **Custom cursor images and platform cursor themes:** out of scope.

## What the guard checks

`node scripts/cursor-audit.mjs` loads every page the UI-snapshot harness writes
(about 180 renderings of every screen and state) and the rendered verify portal
into headless Chrome, reads `getComputedStyle(el).cursor` for each visible
element and compares it with the table above. It exits 1 on any mismatch, and
also if it could not look at anything (no pages, or no action / text / disabled /
static element found). A non-interactive element showing `pointer`, a disabled
control that is not `not-allowed`, and an interactive element showing the arrow
are all mismatches.

Run it from the repository root:

```bash
cd frontend && npx vite build        # the harness inlines frontend/dist CSS
cd .. && node scripts/cursor-audit.mjs
```

It runs the harness itself when `--dir` (default `$UI_SNAPSHOT_DIR` or
`/tmp/opencode/snap-cursor-audit`) has no pages, and renders the portal with
`go test ./backend/api -run TestWritePortalPageForCursorAudit`. Options:
`--dir`, `--page <file>` (repeatable), `--no-portal`, `--chrome <bin>` (or
`$CHROME_BIN`; default the agent shim `~/dev/vera-agent/bin/google-chrome`). Each
failure prints the role, expected and actual cursor, the element's selector path
and which pages show it.

It does not need a dependency: it speaks the DevTools protocol over Node's global
`WebSocket`.

## Audit

Taken in two passes over the same ~180 pages: before the change (no base layer,
92 `cursor-pointer` classes) and after. "Current" is the computed cursor before;
"mapped" is the cursor now.

| Screen / state (harness pages) | Element | Current | Mapped |
|---|---|---|---|
| Shell, Home, Reports, Admin, Settings (`AppShell*`, `DocumentHome*`, `Settings*`) | primary nav, back, tabs, menu items | arrow (only where a class was remembered) | pointer |
| Login, update notice, session banner | submit, show-password, links, "keep me signed in" label + checkbox | arrow (checkbox, label) | pointer; submit while busy: progress |
| Quotation Editor, Drafts, Archive, detail (`ItemEditor`, `QuotationEditor*`, `QuotationArchive*`, `QuotationDrafts*`, `QuotationDetailHeader*`) | line row bodies | arrow | pointer (`data-row-select`) while selection is on |
| | margin / discount switches | pointer (class) | pointer; disabled: not-allowed |
| | margin / discount percent inputs when the switch is off | arrow | not-allowed |
| | archive and drafts rows and cards | pointer (class on a `tr`/`article`) | pointer (`data-row-open`) |
| | description (wrapping), number inputs, notes (`contenteditable`) | text / arrow | text |
| | selection bar: Delete, Clear | pointer (class) | pointer |
| PO Editor, Drafts, Archive, review, Saved (`PurchaseOrder*`, `POSelector*`, `POSourceCard*`) | PO date fields (`type=date`) | arrow | text |
| | ghost lines and ghost group rows | pointer (class on `div`/`li`) | pointer (`data-row-select`) |
| | match chips, menus, options | pointer (class) | pointer; blocked option: not-allowed |
| | "Acknowledge…", "Generate a confirmation number", "I confirm…" checkbox labels | arrow | pointer |
| | PDF file input | arrow | pointer |
| | saved-reconciliation loading block | auto | progress |
| Reports (`Reports*`) | chart plot, svg | auto | crosshair |
| | legend chips, tabs, month picker, pager | pointer (class) | pointer |
| | From / To date inputs | arrow | text |
| Search, filters (`SearchGallery`, `*Search*`, `PurchaseOrderArchiveFilters`) | search input | text | text; text while its list is busy |
| | facet checkboxes, labels, chips, Clear | pointer (class) | pointer |
| Company settings (`Company*`) | currency and unit selects, colour pickers and their labels, logo button | arrow (labels, colour) | pointer |
| Dialogs (`DeletionDialog*`, `QuotationCloseDialog`, `PurchaseOrderTabDiscard`, conflict, repair) | scope radios and labels | arrow (radio) | pointer; unavailable scope: not-allowed |
| | confirm / cancel while submitting | not-allowed | not-allowed (progress for the confirm that is running) |
| Verify portal (`verify_template.html`) | "Verify document" | pointer | pointer; disabled: not-allowed |
| | lookup fields | text (UA) | text, explicit |
| | labels | default (UA) | default, explicit |

Counts the guard reported on the last run are in the PR notes (action 2375,
disabled 209, text entry 976, selectable rows 133, openable rows 19, chart 136,
busy regions 6, static 32,295).

## A new screen or component

Nothing to register. The guard discovers every page the UI-snapshot harness
writes, so adding a harness case for a new screen (the house practice for any
layout change) puts it under the audit by default. It selects elements by what
they are (`button`, `a[href]`, `summary`, `label[for]`, inputs and `textarea`,
`[role=button|tab|menuitem|switch|checkbox|option…]`, `:disabled`,
`[aria-disabled]`), never by component name, so a new component is judged on its
markup. Excluding a page needs an entry in `EXCLUDED_PAGES` in
`scripts/cursor-audit.mjs`, with a comment saying why.

Two hooks exist for things that are not natively interactive:

- **Selectable or openable row:** `data-row-select` (a click selects the line) or
  `data-row-open` (a click opens a record). Prefer a real `<button>` or link where
  the markup allows it.
- **Chart plot area:** put `data-chart-surface` on the element that receives the
  pointer-move that drives the hover readout (it is `crosshair`; its `svg`
  inherits it). Clickable legend entries are buttons and need nothing.
- **Help:** `abbr[title]` or `data-cursor-help` on an element whose hover explains
  something.

## Changing the map

1. Edit the role in `index.css` (and `verify_template.html` for the portal).
2. Edit the same role in `scripts/cursor-audit.mjs` (`auditInPage`).
3. Edit this table.

Do not add `cursor-*` utilities to components. If a clickable element is not a
button, link or labelled control, give it a `data-row-select` or `data-row-open`
hook, or make it a real button.
