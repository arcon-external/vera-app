# Changelog

Staff-facing release notes for Vera. Entries use plain language and only
describe user-visible changes; internal chores never appear here. Sections
per version: Added, Changed, Fixed, Security.

## [0.25.4] - 2027-01-01

### Added

- **Correct same revision without bumping the revision number.** On the
  latest unclosed quotation revision with no linked purchase orders, staff
  can now choose **Correct Rev XX** to fix mistakes in place without
  minting a new revision number. The original issue date stays intact, a
  fresh verification code is issued for the updated PDF, and any older
  printed copy honestly verifies as superseded. (#789, #790)

### Changed

- **Late purchase orders now warn instead of blocking.** Expired-but-open
  quotations stay selectable when recording a PO (badged with their expiry
  date and sorted below active quotes). When a PO is received after a
  quotation's validity date, Vera shows a clear amber warning with exact
  days past expiry, an optional note, and a one-click confirmation to
  accept past validity — recording an `Accepted past validity` badge while
  keeping manually closed quotations strictly blocked. (#787, #788)

## [0.25.3] - 2027-01-01

### Changed

- **Stacked-card detail indicator replaces corner dots.** Quotation line-item
  cells with expandable pricing details now show a quiet full-width stacked
  paper lip beneath the bottom edge instead of corner dots, keeping
  disabled fields completely bare while preserving the smooth Dynamic Pill
  Bloom and soft settle bounce when hovering or focusing. (#784, #785)

## [0.25.2] - 2027-01-01

### Changed

- **Dynamic Pill Bloom popover animation with soft settle bounce.** Quotation
  line-item detail cards now bloom smoothly out of a compact pill seed with a
  quick launch, gentle deceleration, and a subtle single-crest settle bounce,
  keeping text sharp and never sliced while opening or closing and reversing
  smoothly if the pointer moves away mid-animation. (#781, #782)

## [0.25.1] - 2027-01-01

### Changed

- **Faster startup, PDF export, and searches across Vera.** Initial app
  loading is substantially lighter after splitting workspaces to load on
  demand. PDF quotation and report exports, purchase-order fulfillment
  searches, quotation list searches, and purchase-order auto-matching are all
  faster, while keeping printed PDFs visually and byte-for-byte identical.
  (#775, #778)
- **Smaller downloads, leaner snapshots, and safer backups.** Server and CLI
  binaries and desktop installers are significantly smaller (with dead font and
  signature assets removed and tighter installer compression), archived
  quotation previews are much smaller while staying self-contained for Latin
  text and custom units, and backup downloads and restores now stream safely
  without replacing an existing backup on a failed download. (#776, #779)

### Fixed

- **Snappier line-item detail popover animation.** Hovering, focusing, or
  tapping a marked quotation cell now plays a crisp 260ms liquid-meniscus
  opening and 175ms reverse close with no blur smear, no squashed card text,
  and direct animation frames that keep typing responsive. (#774, #777)

## [0.25.0] - 2027-01-01

### Added

- **Line-item detail popovers.** In the quotation editor, a subtle dot marks
  Unit Cost and Sells For cells with extra figures. Hovering, focusing, or
  tapping lifts the dot into the border and opens a floating details card
  showing base cost, price after margin, discount amount, and profit or loss
  in color while keeping the cell itself neutral. (#762, #763)
- **Base unit cost and unified summary in Quotation Archive.** Saved quotation
  details now show the base unit cost for every line item and nested sub-item
  alongside a unified economics summary card with clearer PPN and PPh23
  treatment. (#768, #770, #772)

### Changed

- **Purchase-order repurchase follows quotation validity.** As long as a
  quotation is still within its validity date, customers can repurchase its
  items even after the original quoted quantity is met. Fully met lines now
  read **Target met** (pre-filling the original quantity for repeat orders),
  received dates past the quotation validity date are rejected, and expired
  unbought quantities are tracked separately from active unsold pipeline and
  excluded from closed loss. (#764, #765)
- **Workspaces moved to the top of Home.** The Workspaces dock now sits above
  the Next up queue and monthly summary for both admins and staff. (#768, #769, #772)
- **Reports Fulfillment aligned with quotation validity.** Fulfillment rows
  now show four distinct status tones, an inline validity countdown, target
  and extra quantities, an **Unsold / Expired** column, **Close quotation**
  on Open, Target met, and Expired rows, **Reopen** on Closed rows, and a
  compact narrow-width layout. (#768, #771, #772)

### Fixed

- **Year-rollover checks derive dates dynamically.** Automated verification
  across purchase-order numbering, reports, and navigation no longer relies
  on hardcoded years or reference dates across the new-year boundary. (#767)

## [0.24.1] - 2026-12-25

### Fixed

- **A required update is always announced.** When your version of Vera is
  older than the minimum supported version, the red update banner now always
  appears, even if you dismissed the update notice for that version earlier.
  An optional update can still be dismissed. (#751, #752)

## [0.24.0] - 2026-12-25

### Added

- **A home screen that shows your work.** Home opens on a greeting and a
  ranked **Next up** list, with New purchase order and New quotation one click
  away. The list gathers what needs you from every workspace: purchase orders
  to fix, offers that lapsed or are about to, purchase orders ready for Final
  Save, and your own drafts. Each row carries its reason and the action that
  takes you there. Rows with the same reason are grouped, every workspace with
  work keeps a place, and the list pages within its card. Beside it are the
  month at a glance and your recent quotations. Staff see their own quotation
  figures; admins also see the month's purchase-order value and its projection.
  (#741, #748, #750)
- **Several purchase orders per quotation.** A quotation can now be bought
  across more than one purchase order. Each purchase-order line is tied to the
  quotation item it fulfils. Already-bought quantities are tracked, and items
  not yet on any order are offered as reference lines you can add. Extra
  expense lines are kept separate.
  (#648, #649, #650, #651, #677)
- **A blank-first purchase-order editor.** Start a purchase order empty, type
  the customer's order, then link the quotation in two steps. Lines are matched
  to quotation items automatically, with one Undo; your typed values are never
  overwritten. Each line has its own quotation-match picker. You can select
  several lines and group them into an aggregate line. (#717, #718)
- **Unsold pipeline and price variance in Reports.** Reports show what is still
  unsold on open quotations and how purchase-order prices differ from the
  quotation, per currency. (#653, #663)
- **Excel export for Reports**, with aligned headers, readable widths, human
  period labels and native charts. (#684, #715)
- **Search and paging everywhere.** Quotation and purchase-order drafts and
  archives have search and a pager with rows per page. Every list and picker
  uses the same search field, with Clear, Esc, a live count and highlighted
  matches. (#725, #733)
- **Select and delete lines like a spreadsheet.** In both line-item editors,
  Cmd/Ctrl-click, Shift-click or click a row to select it. Sub-items can be
  selected too: selecting a line selects all of its sub-items, and selecting
  only some sub-items marks the line as partly selected. Delete (⌫ on Mac, Del
  on Windows) removes the selection, with Undo. (#740, #747)
- **Row actions at your hand.** The ⋯ menu is replaced:
  - a grip ⠿ on each row opens the row's actions and drags the row to reorder it;
  - a one-click Add sub-item button;
  - Alt+↑/↓ moves a line;
  - the selection bar moves a selected block.

  **Hold on any row** (or right-click, or press Ctrl+.) and the actions fan out
  around the pointer: slide to one and let go. The hold speed, and an option to
  show the actions as a plain list, are in Settings. (#746)
- **A Final Save checklist.** While a purchase order is not ready, Final Save
  shows how many items are left. Hover over it for a short checklist, then
  click an item to jump to its field. (#749)

### Changed

- **One line-item layout in both editors.** Quotations and purchase orders now
  share one layout: the description takes the full width, with the figures
  below it, and the column headers align. Both editors use the same words in
  their menus and selection bar, such as "Delete" rather than "Remove".
  (#722, #735, #747)
- **The quotation link and its differences live in the purchase-order editor's
  side panel.** (#723)
- **Differences from the quotation no longer block Final Save.** Missing, extra
  or changed lines are kept as evidence for Reports. Final Save is still
  blocked by a missing quotation link, a missing business category, a duplicate
  or unknown item reference, a closed quotation or an item already fully
  bought. (#717)
- **Quotation discounts are per line only.** Older quotations with a
  whole-quotation discount keep printing as issued and are marked as legacy.
  (#652)
- **Reports are for admins.** They have Performance and Fulfillment tabs, a
  clearer chart with separate money and margin panels, and category lines that
  start hidden. (#684, #714, #716, #724, #734)
- **One dialog style** for every confirmation, with the main action on the
  right. (#731)
- **A consistent mouse pointer.** It shows a hand on anything clickable, a text
  cursor in fields, and "not allowed" on anything disabled. A button that is
  saving or exporting shows a busy pointer. (#743)

### Fixed

- **Menus and pickers are never hidden** behind the next row; near the bottom of
  the screen they open upward. (#747)
- **The selection bar stays visible** under the top bar when you scroll. (#746)
- **Long descriptions wrap** instead of being cut off, in both editors. (#739)
- **Losses print with a true minus sign** on screen, in PDFs and in Excel.
  (#726, #736)
- **Rows and actions line up** across Reports and purchase-order screens, and
  the source-quotation selector keeps its rows at full height. (#726, #730,
  #732)
- **More reliable automated release checks** behind the scenes. (#682, #688)

## [0.23.0] - 2026-11-21

### Added

- **Compare any month or Business category on its own.** Reports now has a By
  period picker and a By category picker. Choose one, several, or all entries,
  switch between cards and a combined table, and see the same six values for
  each: purchase orders, amount, costed amount, capital, margin and margin %.
  An all-month comparison uses the report's own annual total, never a sum of the
  rows. (#641, #642, #643)
- **Matching comparison PDFs.** Export prints exactly the months and categories
  selected on screen, with the same values, warnings and empty sections.
  (#641, #642, #643)
- **Refresh and automatic freshness.** A Refresh button rechecks only what is on
  screen. Saving, correcting or deleting purchase orders and quotations marks
  report data as out of date and reloads it when you return, without losing your
  selected months or categories. (#645)
- **Reports follows the WIB business date.** At midnight the report moves to the
  new day by itself, and relative ranges such as "Current month" or "This year"
  stay truthful. Custom dates and explicit selections are left alone. (#645)

### Changed

- **A calmer Performance workspace.** Controls, actual figures, cost coverage,
  chart status and the chart now sit in one panel; detailed method and legend
  notes are behind one expandable Details area. No figures changed. (#644)

### Fixed

- **No stale or mismatched report money.** Loading or failing a new range,
  month, category or currency never shows old values under the new heading, and
  one failed section does not blank the others. (#645)
- **Exports freeze the visible evidence.** Once Export starts, later refreshes
  or selection changes cannot alter the PDF. (#645)
- **Forecast ranges stay readable on narrow windows.** Estimated low-to-high
  ranges wrap instead of being clipped. (#641)
- **Selected-month PDF tables no longer split after one row.** (#642)

## [0.22.0] - 2026-11-20

### Added

- **Current-period projections in the report.** The Performance section now has
  a Month/Year switch that sets the report period. Month view runs from the
  first of the current month to the first of the next, day by day. Once enough
  working days are recorded, the remaining days appear as a ghost copy of the
  chart with a low-to-high range. Year view runs from January to January, month
  by month, and includes the current month: its bar shows the month so far plus
  a ghost remainder, and the remaining months are ghosted. Projections update as
  new purchase orders arrive and are never counted in the totals. A Custom range
  button returns to the historical date controls. (#638)

### Changed

- **No more em-dashes in the app or printed documents.** Empty values use a
  simple dash and sentences use ordinary punctuation. (#637)

## [0.21.1] - 2026-11-20

### Fixed

- **Report cards keep their contents inside the card.** A long saved-file path
  wraps in the notification instead of running past it, the Margin % column
  keeps its right padding, and the Reports page no longer scrolls sideways on a
  phone. (#634)
- **The margin percentage line is drawn at the right height.** It was plotted
  one hundred times too high, so the line disappeared above the chart and its
  label sat on the Projected marker. (#634)
- **A projected period's low-to-high range is shown as its own whisker**,
  instead of a floating shape that did not say which period it belonged to.
  (#634)

## [0.21.0] - 2026-11-20

### Added

- **Purchase order reports.** A new Reports workspace on Home shows how the
  business is performing from the purchase orders you have recorded. Choose a
  date range, a category or all categories, how to group the periods, and the
  currency; see how many orders arrived, what they were worth, what they cost,
  what they earned and the margin percentage. The report includes a chart,
  tables for every category and period, a projection of the next 12 months and
  the next 3 years shown as a range, and a PDF export. (#626)
- **A business category on every purchase order.** Each order is classified as
  FM, FAB, SUPPLY_GEN or OTHERS before it is saved for good. The category is
  kept in correction history and can be filtered in the archive and in reports.
  (#628)

### Changed

- **The Quotation header card now sits beside its summary rail**, in the same
  position as the purchase order header, so both workspaces read the same.
  (#627)
- **PPH22 is now called PPH23** throughout the app.

## [0.20.1] - 2026-11-17

### Changed

- **The Quotation workspace now opens with a card that describes the quotation
  as you build it.** The card shows who the quotation is for, the validity,
  payment terms, Incoterm, tax basis and the customer total, and it updates as
  you change any of them, so the figures you are about to send are visible
  without reading the whole form. When you edit an issued quotation, the card
  names the revision you started from and the revision Export will create. The
  practice quotation in the Features Tutorial shows the same card. (#622)

## [0.20.0] - 2026-11-16

### Added

- **Guided Features Tutorials for the Quotation and Purchase Order
  workspaces.** Each workspace opens a short tour the first time this account
  enters it on this device, and the same tour can be replayed from that
  workspace's settings. The guide moves smoothly between steps, points at the
  control it is explaining, and waits while you try the real control. The
  Quotation tour runs on a practice quotation and the PO tour on a practice
  purchase order, so nothing you type or click during the tour reaches your real
  records. The PO tour includes linking a quotation, the inline quotation bar,
  and accepting or ignoring a quotation ghost; the Quotation tour includes the
  note toolbar, line cost, margin, row discount and splitting a line. (#608)

### Changed

- **The customer PO PDF now lives beside the confirmation number on a saved
  purchase order.** The saved record shows whether the PDF is pending or
  attached, the uploader, and any earlier document versions. Attaching,
  replacing or removing the PDF does not create a correction and does not change
  the purchase order's values. (#612)

### Fixed

- **Saving a purchase order without the customer PO PDF no longer suggests a
  correction is needed to attach it.** The final-save confirmation and the saved
  record now say the PDF can be attached once the customer sends it, and the
  value-editing action is clearly named "Correct values". (#612)

## [0.19.2] - 2026-11-12

### Changed

- **The purchase order rail is one clean stack.** The Link a Quotation card
  (or the linked-source status) now sits above the totals and the customer PO
  PDF, and both cards use the same compact style with a full-width action. The
  addresses card puts Ship-to code, Contact email and Contact phone on one
  three-column row instead of leaving an empty column. (#600)

## [0.19.1] - 2026-11-12

### Changed

- **The purchase order editor now matches the approved layout.** On wide
  screens the totals, the printed quotation totals and the customer PO PDF sit
  in a sticky rail beside the form. The source basis is three compact fields
  before linking and a read-only blue snapshot after it, the confirmation
  request is a switch, and a legend explains the blue and green inline values. (#598)
- **The Features Tutorials point at the exact control.** The spotlight no
  longer highlights a whole row or card, the selector guide steps aside so the
  dialog stays usable, and the card is shorter and easier to read. (#598)

### Fixed

- **Linking a quotation goes straight to the inline values.** Values typed
  before the link stay, and the old difference page is no longer part of the
  build. (#598)

## [0.19.0] - 2026-11-12

### Added

- **Features Tutorials for the Quotation and Purchase Order workspaces.**
  Each workspace opens a guided tour the first time this account enters it on
  this device. The tour explains the details, line items and pricing, totals,
  drafts and archive, and for purchase orders, linking, inline quotation values,
  ghosts and the final save. Finish or Skip marks it seen; leaving partway does
  not, so it starts again on the next visit. Replay it from the workspace's
  settings at any time. Practice data stays inside the app and never becomes a
  real quotation or purchase order. (#596)

### Changed

- **Linking a quotation fills the purchase order inline instead of opening a
  difference review.** Quotation values appear in the fields they belong to:
  blue for a quotation value, green for a value you changed, with a bar to use
  or revert. Split and sub-item quotations show as ghosts on the order, and
  Final Save is now a confirmation step. (#590)

### Fixed

- **Linking a quotation fills its values as soon as the quotation finishes
  loading** instead of leaving the fields blank until the editor is reopened. (#592)
- **Final Save is blocked before the confirmation when the customer PO number is
  empty.** (#592)
- **A correction reason typed in the action bar now reaches the correction.** (#592)
- **Editing or removing an accepted line brings its quotation ghost back.** (#594)
- **The quotation ghost summary is announced to screen readers.** (#592)
- **The currency remedy wording is corrected.** (#592)

## [0.18.0] - 2026-11-11

### Added

- **One-click choices in the quotation link review.** "Use all quotation
  values" applies the quotation side to every difference; "Keep all PO values"
  keeps every value already entered. Both also settle the tax basis and the
  remaining line acknowledgements, so the link can be confirmed immediately.

### Changed

- **The quotation's lines are added when a purchase order is linked.** A
  quotation line that is not on the order is added in the review, so it is no
  longer shown as missing. Back or Cancel leaves the draft untouched;
  confirming the link saves the added lines.
- **Choosing a side is consistent.** Click the side card you want. The chosen
  side shows "Will be used" and no action button; the other side says "Use this
  value" (or "Use this basis"). Tax basis and value differences now work the
  same way.

### Fixed

- **A line matched during linking no longer leaves a difference that cannot be
  resolved.** The link review now hands its matches to the reconciliation
  panel, so a price difference it creates can be kept or replaced instead of
  blocking Final Save.

## [0.17.1] - 2026-11-11

### Fixed

- **Linking a quotation or pressing Final Save no longer stops with a version
  warning after you edit and save a purchase order.** The editor now keeps the
  row version it last saved, so both actions write against the current record
  instead of an older version.

## [0.17.0] - 2026-11-11

### Added

- **The purchase order page is identified by the customer's number.** The large
  heading is now the Customer PO number, and the quotation number and revision
  stay visible in the Source quotation block. Editing the number updates the
  heading immediately.
- **Purchase order details sit directly under the heading.** Customer PO number,
  PO date, received date, requested delivery date, payment terms and incoterms
  are edited in one card, so the header and the fields agree at a glance.
- **A confirmation number can be requested while drafting.** A toggle on the
  editor remembers the choice through Save draft and reopen. The number itself
  is still issued only at Final Save, and the confirmation step on the final
  save can still change the choice.
- **The difference review shows both sides.** Each difference now places the PO
  entry beside the quotation value with a status chip, an `(empty)` placeholder
  when a side has no value, and a clear mark on the side that will be used. The
  tax basis and the line matches use the same layout.

### Changed

- **The last purchase order line can be removed.** A draft can be cleared to
  zero lines and saved; Final Save still requires at least one line. The remove
  control names whether it removes a line, a split line or one sub-item.
- **The difference review is a ledger, not a form.** Line matches are listed as
  Matched, Missing or Extra with their actions on the row, and a summary at the
  top reports the number of differences, missing lines and extra lines.

### Fixed

- **Correcting a saved purchase order no longer clears its confirmation
  request.** The correction form does not own that choice, so it now leaves the
  stored value untouched.
- **The stored confirmation request follows the final-save checkbox.** The
  saved record now records what was chosen on the confirmation step, not what
  the editor toggle said earlier.

## [0.16.0] - 2026-11-11

### Added

- **The Purchase Order editor now uses the quotation line items.** A PO line
  can be split into priced sub-items, and each sub-item can carry its own
  description lines, quantity, unit price and discount. The page has the same
  teal header, the bottom Cancel / Save draft / Final Save bar, and the
  reconciliation panel beside the form.
- **Saved purchase orders keep the split structure.** The read-only record and
  the final-save review show one parent heading with its sub-items (`2.1`,
  `2.2`) and their description lines, instead of flattening them into
  independent rows.

### Changed

- **The whole-PO discount and adjustment are gone.** Discounts are entered per
  line, matching the quotation. The totals are the sum of the discounted lines
  plus PPN; a quotation's printed whole-order discount stays visible as
  evidence but is no longer reproduced.
- **The final-save confirmation is shorter.** It no longer lists the retired
  whole-order discount or adjustment.

### Fixed

- **A split PO line stays split after Save draft.** The desktop record mapping
  dropped the split-line fields, so the editor flattened the line immediately
  after saving even though the database kept it. The structure now survives the
  save and reopen.

## [0.15.3] - 2026-11-10

### Fixed

- **The quotation note's bullets and numbers line up.** Bullet markers are
  centred on the first line and sit closer to the text, numbered rows share the
  same gutter, and the gap between a paragraph and its list is tighter. The
  preview and the exported PDF use the same layout.
- **The note and footer corners follow the approved layout.** The note card is
  square on all four corners, the terms card squares its top-left, and the
  totals card squares its top-right. The note ribbon now uses the same deep blue
  as the table headers.

## [0.15.2] - 2026-11-10

### Fixed

- **Bullets and numbered lists survive the note editor.** A list created with
  the note toolbar was wrapped in a block that the editor flattened to plain
  lines, so the saved, signed and printed note lost its bullets and numbers.
  Lists now keep their markers through the editor, the draft, the signature and
  the PDF.

## [0.15.1] - 2026-11-10

### Fixed

- **The update notice shows one `v`.** The sign-in notice printed `vv0.15.0`
  because it added its own prefix to versions that already had one. It now
  shows `v0.15.0` and `v0.14.5`, matching the in-app banner.

## [0.15.0] - 2026-11-09

### Added

- **One optional note on a quotation.** Add a note to the whole quotation; it
  prints once beneath the line items and above the terms, carries into each
  revision, and is part of the signed document. An empty note prints nothing.
- **A basic rich-text note editor.** The note input has a toolbar for **Bold**,
  **Italic**, **Bullet list** and **Numbered list**, with live formatting and
  keyboard shortcuts (`Ctrl/Cmd+B`, `Ctrl/Cmd+I`, `Ctrl/Cmd+Shift+8`,
  `Ctrl/Cmd+Shift+7`). The supported formatting is deliberately small and
  print-safe: bold, italic, bullets, numbered lists, paragraphs and line
  breaks. The note is stored as the same signed text and prints identically in
  the customer PDF and the in-app preview.
- **A "Stay signed in" window.** The desktop warns before a session expires and
  lets you renew it without signing in again.
- **Recover unsaved quotation work.** If Vera closes unexpectedly, it offers the
  last unsaved quotation when you return.

### Changed

- **A network blip no longer signs you out.** Vera now tells a real session end
  apart from a connection or server problem. A real session end keeps your
  unsaved quotation and lets you sign back in where you left off.
- **Changing your password keeps this device signed in.** Other devices are
  signed out.
- **Session lifetimes are clearer.** Standard sessions last 8 hours idle and 7
  days absolute; "Keep me signed in" sessions last 30 days idle and 90 days
  absolute. A renewal slides the idle deadline but never the absolute cap.

### Fixed

- **A wrong current password no longer ends your session.**
- **Renaming a customer no longer breaks an old verification code.** The
  customer company name is snapshotted on the revision that printed it.
- **A quotation note is part of the signed revision**, so a note-bearing
  document verifies and cannot be altered without detection.

### Security

- **Session checks are typed and fail closed.** An invalid session returns a
  stable code; a server or database failure no longer signs anyone out or
  clears the stored token.

### Known limitation

- **Purchase Orders are still being finished.** The PO workspace is usable, but
  it is not yet considered stable and will continue to change after this
  release. Quotation workflows are unaffected.

## [0.14.5] - 2026-10-22

### Security

- **Rebuilt Vera with patched Go.** The desktop and CLI now build with Go
  1.26.10, and the API builds with Go 1.27.3. These versions include the
  October 2026 Go security fixes, including rejection of compromised eMudhra
  certificates (CVE-2026-111943). No screen or quotation behavior changes.

## [0.14.4] - 2026-10-22

### Security

- **The build pipeline now uses patched Node.js.** The front-end build and release
  pipeline moved to Node.js 22.23.4, which fixes the October 2026 Node.js security
  issues (CVE-2026-111497 and related). The shipped Vera desktop app and API are Go
  and do not run Node.js; this is a build-chain fix, not a change to the client
  runtime.

## [0.14.3] - 2026-10-21

### Added

- **Copy an archived quotation into a new entry.** The archived quotation page
  now has a Copy to clipboard button. Paste it anywhere on the quotation editor
  to start a new unsaved quotation with the same customer, terms and line
  items. The archived quotation number and revision are not reused, and a
  quotation issued in a different currency or for an unknown customer is
  refused rather than reinterpreting the figures.

### Changed

- **Unsplit description lines print as numbered rows.** When “Split into
  sub-items” is off, each description line now prints beneath the item as its
  own full-width row numbered 1.1, 1.2, …, instead of a bullet list. The item
  keeps its own quantity and prices; items split into sub-items are unchanged.

### Fixed

- **Long quotation descriptions no longer freeze PDF export.** A description
  line taller than a page could leave the PDF renderer retrying the same row
  forever. Long rows now flow across pages, and no text is dropped.
- **Editing an archived quotation now restores its customer and terms.** The
  archive page was missing the customer code and payment/validity terms, so
  Edit could open a revision with the customer unset and blank terms.

## [0.14.2] - 2026-10-20

### Changed

- **Routine library updates, no visible change.** The desktop's rendering
  library, the Google API client, the image library, and the front-end build
  tooling moved to their current versions. Nothing changes on screen.

## [0.14.1] - 2026-10-16

### Security

- **Sign-in is hardened end to end.** Passwords are hashed with stronger
  settings, and each stored password now carries its own settings — so a
  future upgrade can never lock anyone out, and an old password quietly
  upgrades itself the next time it is used. Pasting an email address with
  stray spaces no longer fails a valid sign-in.
- **Invitation codes can no longer be used to tie up the server.** Redeeming
  a code now rejects unknown or expired codes immediately, before any
  expensive work, and refuses floods of attempts.
- **A temporary password must be changed before anything else.** An account
  flagged to change its password can no longer use the rest of the app until
  it does.
- **Sign-in addresses are validated and stored consistently**, and the
  existing directory was tidied the same way — without merging or deleting
  any account.
- **Stale sessions are cleared daily**, and the desktop app refuses to send
  credentials unencrypted to a remote server.

## [0.14.0] - 2026-10-15

### Added

- **"Keep me signed in" is now a choice at sign-in.** A checkbox on the sign-in
  form: ticked, the session lasts **30 days** and survives restarts; unticked
  (the default), it lasts one working day and the app asks again on the next
  launch — and a previously remembered session is signed out for good rather
  than quietly restored. Changing a password or restoring a backup signs out
  every session, so a long-lived session never outlives its owner's control.

- **The sign-in screen now shows when a new version is ready.** If a newer Vera
  exists, the login page itself says so, with a Download button — because the
  one moment you cannot open the update screen is the moment sign-in is what
  is broken. A build below the minimum supported version is stated as such.
  And when the server is unreachable, the check reads a copy kept outside it,
  so an outage cannot hide an update.

### Fixed

- **The dropdown arrows in the line-item editor paint again.** The chevron on
  the unit-of-measure selects was silently invisible (a missing attribute in
  the arrow image); it is back, with a test that fails if it ever goes missing
  again.

## [0.13.1] - 2026-10-15

### Changed

- **Under-the-hood updates only.** The libraries the app is built on — the
  desktop framework, the cryptography and text libraries, and the build
  tooling — moved to their current versions. Nothing changes on screen.

## [0.13.0] - 2026-10-15

### Added

- **Every settings tab saves itself.** Company settings' four sub-tabs each have
  their own save button — General saves the company profile, Units saves the
  unit list, Quotation saves the quotation template (its wording and its
  colours), Portal saves the portal colours. A save in one tab can no longer
  carry another tab's unfinished edits, and leaving a tab with unsaved changes
  says so and stays put.

### Changed

- **The Quotation tab's colours sit above the document wording**, so the order
  runs preview, colours, wording — the colours you change are the ones the
  preview beside them shows.
- **The document wording saves with its tab's button now**, instead of saving
  by itself a moment after you stop typing. "Save Quotation Template" saves the
  wording and the colours together.

### Fixed

- **The template preview no longer comes up blank.** The preview showed the
  document as a PDF inside a frame, which some systems refused to paint; it now
  shows the document's own HTML — the same template the print engine runs —
  and the Download sample still saves the real PDF.
- **The colour panels say what stays fixed.** The quotation's white page and
  green discount row, and the portal's verdict colours (valid, superseded,
  mismatch, not found), are not among the four editable colours — and the
  panels now say so, so no rebrand can wash out the paper or make one verdict
  look like another.

## [0.12.1] - 2026-10-14

### Fixed

- **The Quotation settings are one tab now, with the preview on top.** The wording
  editor, the four quotation colours and the document preview live under a single
  Quotation sub-tab, in the same shape as the Portal tab.
- **The template preview no longer comes up blank.** The preview could mount before
  the wording loaded and then never re-render; it now renders as soon as the wording
  arrives, and a failed render says why instead of showing nothing.
- **The company currency and canonical-unit dropdowns are styled** like the rest of
  the form. Their dropdown arrows now actually paint (the arrow image was missing a
  required attribute and rendered nothing, silently).
- **The units editor is labelled**: each row shows "Value — stored" and "Label —
  printed", and the row controls sit in a tidy footer on narrow windows.

## [0.12.0] - 2026-10-14

### Added

- **The Template tab now shows the real document while you edit the wording.** Change a
  label, leave the field, and the quotation PDF beside it re-renders with your words —
  the same document a customer receives, with a Download sample button. The sample is
  marked (a fake quote number, a code that verifies as nothing), and previewing can
  never affect a real quotation.

## [0.11.0] - 2026-10-14

### Added

- **Your quotation can now say what you want it to say.** A new **Template** tab
  in Company settings holds every customer-facing label — the title, the
  "Quotation to" heading, the terms heading, the four meta labels, the seven
  column headers, the four totals labels, the closing sentence and the four
  terms sentences. Each field is named after the wording it prints today, and
  empty a field to put that wording back. Type over a value and it saves by
  itself a moment after you stop typing, with a *Saved* readout; a value the
  system would refuse is held and the field is marked instead. Quotations that
  were already issued keep the wording they were exported with.

- **The verification page's colours can now be judged before they are saved.**
  The Portal tab shows the verification page beside its four colours, one state
  at a time — valid, superseded, mismatch, not found, unavailable — so a colour
  choice cannot make one state look like another. The page shown is the real
  one, rendered from the same template your customer sees, and it updates a
  moment after you stop adjusting a colour. The wording of the portal is
  deliberately fixed: "this document does not match our records" has to stay
  exactly that unambiguous.

- **Units of measure are yours to choose.** Company settings gains a **Units**
  tab: the list your quotations offer, plus a canonical unit that a package
  line is quoted in. Both are saved with the company, and every signed-in
  account sees the same list.

### Fixed

- **A line broken into sub-items no longer splits across a page break.** The
  whole line — its header and its parts — now moves together to the next page
  in both the native and the browser renderer, so a package's sub-items are
  never printed on one page while their parent sits on another.

## [0.10.4] - 2026-10-13

### Added

- **Lead time can now be quoted in years, months, weeks and days.** Four fields
  — years, months, weeks, days — all optional; the quotation prints exactly
  what was entered, skipping the empty units: "2 Years, 10 Months, 4 Weeks, and
  5 Days". With every field left at 0 the lead time reads "-" rather than
  "0 days". Existing quotations keep their day-only lead times.

## [0.10.3] - 2026-10-13

### Changed

- **The discount percentage no longer prints under the After Disc. price.** The
  cell shows the price after the discount and nothing else; the percentage was
  noise beside a figure that already had the discount taken off.

- **More room for the item description.** The No., Qty. and price columns are
  slimmer and the Description column is wider, so long scope text fits on fewer
  lines. A price figure too long for its column now prints slightly smaller
  rather than running into its neighbour — it never wraps or crops.

## [0.10.2] - 2026-10-12

### Fixed

- **A line broken into sub-items no longer shows a 0% discount when its parts
  carry real ones.** With the sub-prices hidden, such a line printed "0%"
  underneath a price that had visibly come down — 52.100.000 against 46.380.000.
  The line's discount is now worked out from its parts, the same way its margin
  already was, so the figure under the price agrees with the price.

- **A line with no discount now reads "0%" rather than a dash.** The column is a
  discount percentage, so it states one.

## [0.10.1] - 2026-10-12

### Changed

- **The item table now shows both unit prices, so the columns add up at a
  glance.** A discounted line printed the price *after* its discount under
  "Unit Price IDR", with a discount percentage beside it — so the arithmetic
  appeared not to work, and a reader would take the percentage off a figure that
  already had it. **Unit Price IDR now shows the price before the discount**, and
  the column beside it, **After Disc. IDR**, shows the price after, with the
  discount percentage underneath. "Total IDR" is unchanged: the price after
  discount multiplied by the quantity. A line with no discount shows the same
  figure in both columns, and every quotation now carries the same columns
  rather than one that appeared only when something was discounted.

### Fixed

- **A services quotation no longer prints an internal code on the customer's
  copy.** The PDF carried a fifth term reading "Service category:
  NonConstruction" — a value from inside the app that means nothing to a
  customer, and one the on-screen preview never showed. Both now print the same
  four terms.

## [0.10.0] - 2026-10-12

### Changed

- **Your brand colours now reach the whole quotation, not part of it.** The four
  colours under Settings > Company used to recolour roughly a quarter of the
  document — the headings, the top ribbon, the accents — while everything else
  stayed blue, because those tints were fixed when the app was built. They are
  now worked out from your four colours, so the document follows the brand
  throughout. **The default look is unchanged for practical purposes:** the
  largest difference anywhere on a page is 7 parts in 255, measured against the
  old output.

- **Settings > Company is now three sections: General, Quotation and Portal.**
  Everything that was there is still there — the company profile and logo under
  General, the quotation's colours under Quotation, the verification page's
  colours under Portal — and one save button covers all three, so it is reachable
  from whichever section you are in. Nothing new to learn: the same settings,
  grouped by what they affect.

### Fixed

- **The totals box on a quotation no longer stretches to match the terms beside
  it.** When no PPN was charged — services under PPH23, or a free-trade-zone
  quotation — the box ended well above the bottom of its frame and left a block
  of empty space. It now ends where its figures end, and the rest of the height is
  filled with the same tinted bar that sits below the quotation details.

- **Cancel no longer creates the record.** On the new-client and new-account
  forms, Cancel was submitting the form on its way out: with a required field
  empty it refused and showed a validation message instead of closing, and with
  everything filled it created the record *and* closed. Cancel now cancels.

## [0.9.2] - 2026-10-11

### Fixed

- **A services quotation built from the `vera` command line is no longer
  rejected.** The tool's own reference listed the wrong values for a quotation's
  service category, so following it produced *"services require a category"* on
  the first attempt. It now names the values the server accepts, and a test keeps
  the two from drifting apart again.

### Security

- **Sign-in is now limited per network address, not only per account.** The lock
  that follows five failed attempts was keyed on the address typed into the form
  — a value the sender chooses — so it protected one account but left the
  endpoint itself unthrottled, and a flood of different addresses cost a database
  lookup each. **Nothing changes in normal use:** five failed attempts still lock
  an account for a minute, and the new limit is sixty attempts a minute from one
  address, which an office signing in together will never reach.

## [0.9.1] - 2026-10-10

### Fixed

- **A prepared quotation no longer carries our own figures in the part of it
  meant for the customer.** The data the app builds when you prepare a quotation
  held three of ours alongside the customer's — the margin a line earned, the tax
  we withhold, and the nett profit. **Nothing displayed them and nothing does
  now, so you will see no change at all.** It is fixed so that a screen added
  later cannot pick one up by accident and put a number that is ours alone in
  front of a customer. The figures themselves are unchanged and still where they
  belong, on the internal breakdown beside the customer's copy.

## [0.9.0] - 2026-10-10

### Added

- **A `vera` command-line tool, covering every feature.** Quotations, clients,
  drafts, the company record, staff accounts, approval requests and backups are
  all reachable from a terminal now. It talks to the same server the desktop does
  and renders the same PDF, so a quotation produced by a script is identical to
  one produced by clicking Export. `docs/cli.md` is the full guide.

- **`vera quotations export` files a quotation in one line.** It allocates the
  quote number, stores the signed revision, renders the customer's PDF and
  attaches it — the same sequence the desktop runs, with `--out` in place of the
  save dialog. A script can therefore file a real, verifiable quotation.

- **`vera quotations validate` and `vera quotations render`** price a quotation
  and produce its PDF without filing anything or consuming a quote number, which
  is the quick way to check a document before it is issued.

- **`vera verify` checks a printed document the way a customer would**, through
  the public verification page, and reports *valid*, *superseded*, *mismatch* and
  *not found* as separate results — so a script can tell an altered document from
  an out-of-date one without reading English.

- **Every command takes `--json`,** with documented exit codes (0 success,
  2 misuse, 3 signed out, 4 not found, 5 refused, 6 server). Automation branches
  on what happened rather than on the wording of a message.

- **`vera schema`** prints a worked quotation input file that runs as-is, with the
  field reference beside it.

- **`vera` is downloadable beside the desktop installers**, for Windows, macOS and
  Linux, with checksums. The download table is in `docs/cli.md`.

### Changed

- **The command-line tool keeps its sign-in token in
  `~/.config/vera/session.json`**, readable only by you, rather than the operating
  system's keyring — a server has no keyring. `VERA_TOKEN` overrides it entirely
  for automation that should not write one at all.

## [0.8.3] - 2026-10-10

### Fixed

- **Saving a draft no longer says the client has gone when it has not.** The
  message *"That client is no longer in the directory"* could appear while the
  client sat in the dropdown in front of you, on any client whose number did not
  happen to match a different client's internal row id. Drafts now pin the
  client you actually chose. A client that really has been removed is still
  refused, and now with the same clear message rather than a generic failure.
- **The Disc. column sits with the numbers around it.** It was aligned to the
  right while every other figure in the table is centred, which read as a
  mistake in an otherwise even table.
- **Exporting a quotation with no per-line discount could fail outright.** A
  quotation whose lines carry no discount at all — the common case — could stop
  the export dead. Fixed, and the test that should have caught it now renders
  the PDF rather than only describing it.

## [0.8.2] - 2026-10-10

### Fixed

- **The exported PDF now shows the Disc. column, like the preview does.** Since
  per-line discounts arrived, the quotation on screen and the verification
  snapshot printed a **Disc.** column whenever any line carried a discount — but
  the PDF the customer received did not. The price was correct, so no money was
  wrong; what was missing was the column saying a discount had been applied at
  all, and the pre-discount figure appeared nowhere on the customer's copy.
  The native PDF engine has been taught the column, so the preview, the snapshot
  and the PDF now print the same table. Quotations with no line discounts are
  unchanged: six columns, exactly as before.

### Changed

- **Updated the front-end build and test tooling** to clear nine security
  advisories raised against `vitest` and the copies of `vite`, `esbuild` and
  `tinypool` it bundled. Nothing about the quotation itself changes.

## [0.8.1] - 2026-10-10

### Fixed

- **A line discounted below what we paid for it could not be exported.** The
  quotation failed to save with a database error about
  `quotation_revision_items_margin_amount_check`, and nothing reached the
  archive. Such a line has a negative margin — that is the honest figure and the
  one the editor shows — but the column still required a margin of zero or more.
  It now accepts a loss, while still refusing a margin below what the line cost.
- **The Total IDR column on the customer quotation was not aligned like the
  figures around it.** Once a quotation had any per-row discount, the extra
  Discount column pushed everything after it along, and Total IDR quietly
  stopped being centred — it sat against the top-left of its cell while every
  other number sat in the middle. Every number in the table is now centred the
  same way, and only the description flows from the top.

### Changed

- The internal panel's PPN row reads **PPN collected**, without the
  parenthetical — it already sits inside a box marked *Internal only*.
- In Quotation Details, **Validity, Payment, Lead time and Incoterm now share
  the full width** of their row, closing the gap the removed Discount field left
  behind.

## [0.8.0] - 2026-10-10

### Fixed

- **Preparing a quotation could turn the window blank.** On any quotation with a
  line that had no sub-items — which is most of them — pressing **Prepare** made
  the whole screen go white, taking the quotation you were working on with it.
  Reloading was the only way back. Fixed, and the app can no longer go blank like
  that: if a screen ever fails again it says what went wrong and offers to carry
  on, instead of hiding everything.

### Added

- The internal panel now shows **PPN collected (not profit)** above the nett
  figure, the way it already showed PPH23. PPN is money held for the state, so
  it is shown leaving the total: **Grand total − PPN = Nett after Tax**. On a
  goods quotation the totals and the nett no longer look unrelated.

### Changed

- **Line items are laid out on two lines.** The description gets the full width
  of its own line, and quantity, unit, cost, margin, discount and the sell price
  sit underneath with their labels always visible. The column headings along the
  top are gone, so there is nothing to read across.
- Long descriptions and scope lines **wrap instead of running off the edge**, so
  what you typed is always fully readable.
- When a line has description lines, they now sit **beside** the controls rather
  than pushing them down the page.
- Buttons and switches finally show a **pointer cursor**, so it is obvious what
  can be clicked.
- **The quotation-wide Discount has been removed from Quotation Details.**
  Discounts are entered per line now, and a second one at the top silently
  re-priced every line at once. Quotations made with one keep it.
- A quotation without a whole-quotation discount no longer prints an empty
  **Discount (0%) Rp0** row on the customer document.

## [0.7.1] - 2026-10-09

### Fixed

- Opening an **older** quotation — one exported before per-row discounts
  existed — could show a made-up negative discount amount in its detail view.
  Nothing on screen was wrong; the figure was carried internally and would have
  surfaced the moment anyone displayed it. A line with no discount of its own now
  reports no discount money, whatever it was exported before the feature.

Quotations already exported are otherwise untouched.

## [0.7.0] - 2026-10-09

### Added

- **A discount can now sit on a single line.** Use **Disc.** next to the margin
  on any line, and on any sub-item of a split line, and that row alone is
  discounted. A line that needs 15% off and a line that needs none are now
  different lines, instead of the discount having to be spread across the whole
  quotation or the price quietly back-solved so the total came out right.
- The line shows what the discount came off — **was 120.000 · −12.000** — so the
  customer-facing price is never a mystery.
- Sub-items discount independently of the line they belong to.
- The quotation keeps its own discount as well, applied on top as before.

### Changed

- The margin column now reads **Margin / Disc.** and carries both controls,
  stacked. A new column would have squeezed the description at the app's own
  window width.
- A line discounted below what you paid for it now shows a **negative margin**.
  That is a real answer and it was previously either hidden or, worse, shown as a
  large positive number.

### Fixed

- The customer quotation grows a **Disc.** column **only when a row actually
  uses one**, so the description is not narrowed on every document in order to
  leave the column empty on most of them. Rows without a discount show a dash.

Quotations already exported keep their figures. Reopening one to edit it brings
in no per-row discount, which reads as "no row has a discount", and exporting
that edit follows all the current rules. Nothing stored is rewritten.

## [0.6.0] - 2026-10-09

### Added

- **You can save a quotation before it's finished.** Use **Save draft** in the
  editor and the work is kept — a client called with a partial item list, a
  quote waiting on a supplier's price, a line abandoned to take a phone call.
  Find it under the new **Drafts** tab, reopen it to carry on, or delete it.
  The tab shows how many you have, so you know something is waiting.
- Drafts are **yours alone**. Nobody else — including an administrator — can
  see, open or delete a draft that isn't theirs.
- A draft is **not a quotation**: it has no quotation number, it is not
  signed, and it cannot be checked online. Exporting it turns it into a real
  quotation, and the draft then disappears on its own — there is nothing left
  for it to be.
- Saving is deliberately forgiving. A quotation that isn't finished enough to
  price still saves, because refusing to save is the one thing a draft must
  never do. **Prepare** still checks everything properly when you export.
- Drafts disappear if your account is deleted.

### Changed

- **What's New now reads like release notes.** Bold, italics, code and links
  render, a bullet that was written across several lines in the source reads
  as one bullet, and the dismiss button stays put instead of sitting at the
  bottom of a long read.
- The navigation gained a fifth tab. At the app's own window width the header
  was wrapping onto two lines, so the small "Quotation Generator" tagline now
  waits until there is room for it.

Quotations already exported are untouched by all of this.

## [0.5.1] - 2026-10-09

### Fixed

- **Our own profit figure was wrong on any quotation with a discount.** Two
  mistakes were adding up in the same direction. A discount was being taken off
  what we pay suppliers as well as off the price we charge — but giving a
  customer a lower price does not make our purchase cheaper, so profit was
  being flattered by the discount. And the 11% PPN we charge on non-FTZ goods
  was being counted as earnings, when it is collected for the state and handed
  straight back. Both are corrected. Quoted customer totals do not change: the
  discount, the PPN and the grand total all still come off the price exactly as
  before. Only the internal view moves.
- The review screen no longer prints the same cost figure twice under two
  different names, and the dead cost-side discount row is gone rather than
  showing zero.

### Changed

- The two service tax rates are now labelled **2% PPh23** and **1.75% PPh23**
  everywhere, replacing "2% withholding" and "1.75% final". Same rates, the name
  staff actually use on the paperwork.

### Added

- The public verification page now shows **the PPN the customer was charged**,
  under the grand total, so the figures on the page match the figures printed
  on the quotation. The line appears only when PPN was charged.

Quotations already exported keep the figures stored with them. Only new
quotations use the corrected profit.

## [0.5.0] - 2026-10-09

### Added

- **A line can now be a main item built from priced sub-items.** Split a line
  and each sub-item carries its own quantity, unit, cost and margin; the main
  item becomes their sum — always quantity 1 Lot — and its margin is shown as
  the **overall margin** of the whole line. What used to be one lump price can
  now be quoted the way the work is actually composed: the control panel, the
  wiring, the commissioning, each priced on its own.
- **Choose what the customer sees on an itemized line.** One switch picks
  between the sub-items printing as their own priced rows under a title-only
  main item, or the full price staying on the main item with the sub-items
  listed as unbilled scope lines. The total is identical either way; only the
  presentation changes.
- **Sub-sub-items.** A sub-item can spell out what it includes with plain
  detail lines beneath it — no numbers, just the words.
- **Paste a block of sub-items from Excel.** One row per sub-item —
  description, qty, UoM, unit cost, margin % — straight into the line.
- Sub-item quotations carry the same verification code as every other
  document: every printed part, down to the detail lines, is covered.
- The line's overall margin is shown live as the sub-items change. A margin
  that comes out to a round figure is shown as-is; anything else is rounded
  and marked with **≈**.

### Fixed

- Exports of FTZ quotations no longer print a `PPN 11% Rp0` row that the
  preview does not show.
- On longer quotations, the closing sections — the totals cards, the closing
  note and the verification block — now break across pages exactly like the
  preview, instead of moving together and occasionally adding an extra page;
  the totals card also spaces its rows to match the preview.
- In table rows whose description wraps to a second line, the numbers beside
  it (Qty., UoM., Unit price, Total) now sit vertically centered rather than
  at the top of the row.

## [0.4.1] - 2026-10-07

### Added

- The unit-of-measure menu now covers how jobs are actually quoted. Alongside
  **Lot, Pc, EA, LS, set, meter**, durations — **Hour, Day, Week, Month, Year,
  Quarter** — are now first-class choices, and **m2** and **m3** have been
  added for areas and volumes: coatings, concrete and excavation are quoted
  per square meter and per cubic meter.
- Pasted spreadsheets are understood more forgivingly: `hours` becomes Hour,
  `mtr` becomes meter, and area/volume spellings such as `sqm`, `m²` and `m³`
  become m2 and m3, so a real unit no longer falls back to Lot during a paste.

## [0.4.0] - 2026-10-02

### Added
- Profit margin per line now goes up to **1000%**, up from 100%. Low-cost items
  sold well above cost — a fitting on a service visit, a consumable — can now
  carry a real number. A 1000% margin means selling at eleven times cost.
  Discount percentage is unchanged and still stops at 100%.

### Changed
- **Exports are dramatically faster and no longer depend on Google Chrome.**
  Printing a quotation used to take about half a minute and needed a working
  Chrome installation on the machine. Vera now builds the document itself and
  finishes in well under a second, on any machine, with nothing else installed.
  Staff who were told to keep Chrome installed for this can stop.
- The quotation preview and the finished PDF now always use the same typeface.
  The preview had been quietly falling back to a substitute font while the
  export used the intended one, so what you approved and what the customer
  received could differ. They now match.
- Repeated lines of an item list are no longer given a rounded top edge. That
  rounding belonged only to the first page, where the column headings are.
- Spacing around the QUOTATION heading is now even above and below.

### Fixed
- A spreadsheet paste could put the wrong text in the unit-of-measure column —
  a line would occasionally show its own description there, and in the finished
  PDF that sentence would run into the price beside it. Pasted values are now
  checked, and anything that is not a real unit is corrected before it can reach
  a customer's document. If a stored quotation already carries a bad value, it
  now shows as unrecognised in the editor instead of quietly displaying
  something else, and preparing it is refused with a message naming the line.

## [0.3.5] - 2026-09-24

### Fixed
- Logo sizing: breathing room in the desktop icon, tighter navbar
  lockup, true-size marks on sign-in and activation.

## [0.3.4] - 2026-09-24

### Changed
- Refined Vera artwork across the app icon, header, and sign-in screens.

### Fixed
- Modal backdrops dim the page again behind What's New and shortcuts help.

## [0.3.3] - 2026-09-24

### Fixed
- Company Logo card shows the real built-in logo, file details for
  uploads, and a proper Upload logo button.

## [0.3.2] - 2026-09-24

### Fixed
- Settings cards align edge-to-edge in every row at every window size.
- Keyboard shortcut rows breathe with comfortable spacing.

## [0.3.1] - 2026-09-24

### Fixed
- Settings General tab rebalanced: no more dead empty space, cards pair
  evenly at every window size.
- Keyboard shortcuts moved to their own Settings tab, visible to everyone.

## [0.3.0] - 2026-09-24

### Added
- Keyboard shortcuts everywhere: Excel-style grid navigation in the editor
  (arrows, Tab, Enter, Shift to reverse), one-key export, prepare, and page
  jumps, arrow-key archive browsing, and a shortcut overlay on ?.
- Settings Keyboard section: rebind any shortcut, reset single keys or all.
- What's New dialog after every update, so changes are never a surprise.
- Default export folder: the save dialog opens where you choose.
- Portal checks list only real mismatches, with clearer hints and its own
  verification card.
- New Vera artwork across the app icon, header, and sign-in screens.

### Changed
- Editor column reads Unit Price everywhere it is shown.

### Fixed
- Long subjects in export filenames break at a word boundary instead of
  mid-word.

## [0.2.2] - 2026-09-23

### Added
- Company settings fill the width: profile, logo, and both color sets in one balanced grid.
- Sign-in and invite-code screens show the Vera mark.

### Changed
- App Updates card distributes its content instead of pooling at the top.
- Desktop icon ships on a white background, visible on dark taskbars and docks.

## [0.2.1] - 2026-09-23

### Added
- Windows ARM64 installer for Snapdragon machines; the updater serves the right binary per device.
- Settings General restacked: App Updates sits under Sessions.
- Settings Company split into form and logo columns.

### Changed
- Vera mark is the desktop app icon and the shell header.

## [0.2.0] - 2026-09-23

### Added
- Public verification portal: every exported quotation carries a signed QR code clients can scan.
- Company profile, uploadable logo, and brand color themes for quotations and the portal.
- Team page owns all approval queues; notification bell is notify-only.
- Windows installer and macOS disk image built by release CI.
- Server-driven update check with banner and Settings re-check.
- Per-customer yearly quotation numbering with UUID identity.

## [0.1.0] - 2026-09-15

### Added
- First desktop release: quotation editor with per-line margins, tax zones, PDF export, archive with immutable revisions, staff accounts with admin roles, backups.
