# Quotation → PO sprint verification (#482)

Status: **the sprint's verification record; the one BLOCKED gate was the
extraction holdout, superseded by #503, which deleted the feature.** Criteria 1–4
and the repository gates passed as recorded below. The Judge passed the record on
evidence accuracy subject to two corrections (applied below), and returned
**NOT PASS / BLOCKED** for sprint completion on that gate; §5 records why the
blocker is void. No release or merge was made; the branch and draft PR are
pushed.

- Branch: `feat/464-po-sprint`
- Behaviour verified at `8809adb` (the #479 merge), clean tree before the
  verification.
- Final code at `5098a55` (D1 fix `22879b4`, record update `5098a55`); the Judge
  corrections are a docs-only commit after it.
- D1 copy fix: `22879b4` (`Refs #482`); the code it touched was deleted (§5).
- Database: disposable local `vera-pg-test` (PostgreSQL 18.6),
  `postgres://vera:vera@127.0.0.1:55432/veratest?sslmode=disable`, and the
  rehearsal schema `vera_sprint_upgrade`. Production was never contacted.
- Date: 2026-10-22.

## Verdict at a glance

| # | Acceptance criterion | Status |
| --- | --- | --- |
| 1 | Manual entry and PDF workflows, selector steps, lists/filters, drafts, finalization, correction | **PASS** (behaviour); D1 **RESOLVED** in `22879b4` |
| 2 | Optional numbering, race/overwrite paths, deletion challenges, source survival/repair, permissions end to end | **PASS** |
| 3 | Production-shaped upgrade/rollback rehearsal; old signature still verifies | **PASS** (local binary + schema rehearsal, not a production deploy) |
| 4 | Real assembled pages, modal keyboard/focus, errors, progress, evidence at narrow/wide | **PASS** for jsdom + SSR snapshots; real Wails interactions **HAND-DRIVEN** |
| 5 | Extraction holdout results against the agreed quality/resource/security/license gates | **SUPERSEDED** — the feature was deleted by #503 and no accuracy claim was ever made (§5) |
| 6 | Full repository gates on a quiescent tree; Judge before merge; orchestrator revalidation | Gates **PASS**; Judge and orchestrator revalidation **HAND-DRIVEN / pending** |
| 7 | No release while sprint issues/PRs are unresolved; an unresolved quality gate blocks completion | Criterion 5's blocker is **VOID**; no release was made and PR #484 is still a draft |

**The extraction holdout no longer blocks anything:** #503 deleted the feature, so
#482 and #464 are not waiting on holdout inputs or an accuracy signoff. The rest
of the sprint record below stands as verified.

> **Post-merge update (2026-11-09):** the sprint is merged on `main` at
> `841b704` (#484 at `6a8c245`, #519/#524 at `841b704`); the separate sign-in
> fix is at `e15cb4d`; this record is at `0ece338`. No release has been made.
> The #501 browser E2E is recorded in §11. §10 records the post-merge state;
> the table above is the original 2026-10-22 record.

## 1. Manual and PDF workflows

### Entry paths

- Home page: `frontend/src/components/home/HomePage.dom.test.tsx`,
  `frontend/src/home.test.ts` and `frontend/src/homeSource.test.ts` — the Desk
  dashboard: month card, Next up ranking, and all four workspace destinations
  (Quotation and PO enabled, DO/Invoice truly disabled with "Coming later").
- Quotation detail: `frontend/src/components/QuotationDetailPage.test.tsx` — "Add
  Purchase Order from a Quotation" is an enabled action and Edit/identity are
  unchanged.
- Both buttons are wired in `App.tsx` to `setPage("po")` and
  `setPOSelectorOpen(true)`. **The click itself is not covered by an automated
  test**; it is a two-line state setter and remains hand-driven in Wails.

### Selector (three steps, 15/page, search, occupancy)

- Store/API: `TestPOSourceListPaginatesIssuedQuotationsFifteenPerPage`,
  `TestPOSourceSearchCoversNumberSubjectCustomerAndItemText`,
  `TestPOSourceListCountsEveryIssuedRevisionAndShowsTheLatest`,
  `TestPOSourceListExcludesUnsavedDrafts`,
  `TestPOSourceListReportsTheActivePOAndHonoursTheHideFilter`,
  `TestPOSourceRevisionsAreIssuedOnlyNewestFirst`,
  `TestPOSourceSelectionRevalidatesAtConfirmTime`,
  `TestPOSourceRevalidationRequiresAnExplicitRevision` — all PASS.
- Views: `POQuotationSelector.test.tsx` (step 1/2/3, sole-revision
  auto-selection, disabled Continue/Confirm, revalidation error) and
  `POQuotationSelector.dom.test.tsx` (focus entry/restore/trap, Escape, Cancel
  and unmount never deliver a stale selection) — all PASS.
- Snapshots `POSelectorStepOne/Two/Three-{360,1280}.png` and
  `POSelectorRepairMode-{360,1280}.png` read; the list scrolls, the 360 footer
  clips the next row at the scroll boundary rather than overflowing.
### Lists and filters

Store `TestListPurchaseOrdersPaginatesFifteenPerPageNewestReceivedFirst`,
`TestListPurchaseOrdersSearchesPONumberQuoteNumberAndCustomerName`,
`TestListPurchaseOrdersFiltersByCustomersReceivedRangeAndState`,
`TestListPurchaseOrdersSourceMissingPredicateOnLiveRows`,
`TestListPurchaseOrdersRejectsInvalidFilters`; API
`TestPurchaseOrderListPaginatesFifteenPerPage`,
`TestPurchaseOrderListSearchCoversTheThreePromisedFields`,
`TestPurchaseOrderListFiltersByCustomerReceivedRangeAndState`,
`TestPurchaseOrderListSourceMissingPredicateOnLiveRows`,
`TestPurchaseOrderListRejectsMalformedFilters`; frontend
`PurchaseOrderListPage.test.tsx` and `.dom.test.tsx` (filters are sent, reset
works, empty state honest). Snapshots `PurchaseOrderArchive-{360,1280}.png`,
`PurchaseOrderArchiveNoMatch-{360,1280}.png`. The 360 table scrolls
horizontally by design (`min-w-[900px]` inside `overflow-x-auto`).

### Drafts

Store `TestPurchaseOrderDraftCreatesFromTheExactIssuedRevision`,
`TestPurchaseOrderDraftDefaultsReceivedDateAndAcceptsAnOverride`,
`TestPurchaseOrderDraftUpdateReplacesHeaderAndLines`,
`TestPurchaseOrderDraftOneActiveRecordPerQuotationUnderConcurrency`,
`TestPurchaseOrderDraftRoundTripsCommercialPaymentWording`; API
`TestPurchaseOrderDraftCreateReopenAndUpdate`,
`TestPurchaseOrderDraftRefusesASecondActiveRecord`,
`TestPurchaseOrderDraftRejectsInvalidLinesAndSavedWrites`,
`TestPurchaseOrderOccupancyFeedsTheSelector`; frontend editor view/dirty-guard
and discard tests (`PurchaseOrderEditor.test.tsx`, `.dom.test.tsx`). Snapshots
`PurchaseOrderEditor-{360,1280}.png`, `PurchaseOrderTabDiscard-{360,1280}.png`.

### Finalization and correction

- Finalize/difference review: store `TestFinalizePurchaseOrderSavesTheRecordAndKeepsTheQuotation`,
  `...RequiresTheFinalSaveMinimum`, `...RequiresExplicitDifferenceChoices`,
  `...RequiresMissingAndExtraAcknowledgement`, `...RequiresTheNoPDFConfirmation`,
  `...KeepsThePurchaseOrdersOwnTotal`; API `TestPurchaseOrderReviewAndFinalizeOverTheAPI`,
  `TestPurchaseOrderFinalizeEnforcesTheReviewRules`; frontend
  `PurchaseOrderFinalize.test.tsx` / `.dom.test.tsx` (no preselected choice,
  recalculation, no-PDF confirmation, optional confirmation number).
- Correction/overwrite: store `TestPurchaseOrderEveryWriteBumpsItsVersionAndAStaleSaveIsNamed`,
  `TestPurchaseOrderCorrectionKeepsThePreviousValuesAndRequiresAReason`,
  `TestPurchaseOrderCorrectionPreservesProtectedIdentity`,
  `TestPurchaseOrderCorrectionConflictPreservesBothHistories`; API
  `TestPurchaseOrderStaleSaveReturnsTheNamedConflict` (and the overwrite test
  named in §2); frontend `PurchaseOrderCorrection.dom.test.tsx`,
  `PurchaseOrderHistoryPanel.test.tsx`, `PurchaseOrderWorkspace.dom.test.tsx`.
- Snapshots read: `PurchaseOrderDifferenceReview-{360,1280}.png`,
  `PurchaseOrderFinalConfirmation-360.png`,
  `PurchaseOrderCorrectionEditor-1280.png`,
  `PurchaseOrderVersionConflict-360.png`.

### PDF attach, replace and remove

- Attach/replace/history: store `TestAttachPurchaseOrderDocumentStoresExactBytesAndMetadata`,
  `TestReplacingAPurchaseOrderDocumentRetainsThePriorVersion`,
  `TestRemovingThePurchaseOrderDocumentRetainsHistoryAndNeedsConfirmation`,
  `TestAttachPurchaseOrderDocumentRefusesInvalidEncryptedAndOversized`; API
  `TestPurchaseOrderDocumentUploadReadReplaceAndHistory` and the removal /
  no-PDF-finalize tests; frontend `PurchaseOrderDocumentPanel.test.tsx` / `.dom.test.tsx`.
- Snapshots read: `PurchaseOrderDocumentAttached-360.png`.

## 2. Numbering, races, deletion, source survival, permissions

All commands below ran with the disposable DSN and `-race -count=1`; the
package exits are recorded in §6.

- **Confirmation numbering** (prefix 23, per customer/year, 8000 warn, widen
  past 9999, null until assigned, never reused): `TestPOConfirmationNumberFormatAndWIBYear`,
  `TestFinalizeAssignsOptionalConfirmationNumbersPerCustomerAndYear`,
  `TestAssignConfirmationNumberUsesItsOwnCustomerYearCycle`,
  `TestAssigningTwiceReturnsTheExistingNumber`,
  `TestConfirmationNumberCannotBeChangedClearedOrRegenerated`,
  `TestDeletedConfirmationNumberIsNeverReissued`,
  `TestPOConfirmationWarnWidenAndExhaust`,
  `TestUnrequestedOrFailedSavesConsumeNoConfirmationNumber`,
  `TestPOConfirmationAllocationRollsBackWithItsTransaction`,
  `TestAssignConfirmationNumberRefusesADraft`; API
  `TestPurchaseOrderConfirmationNumbersOverTheAPI` — all PASS.
- **Race/overwrite paths:** `TestPurchaseOrderDraftOneActiveRecordPerQuotationUnderConcurrency`,
  `TestFinalizePurchaseOrderNumberRaceHasOneWinner`,
  `TestConfirmationAllocationIsAtomicUnderConcurrency`,
  `TestLaterAssignmentIsIdempotentUnderConcurrency`,
  `TestAttachPurchaseOrderDocumentKeepsOneActiveUnderARealRace`,
  `TestRepairPurchaseOrderSourceLosesTheRaceForAnOccupiedTarget`,
  `TestChainDeletionRaceWithACorrectionNeverCascadesUnconfirmed`,
  `TestConcurrentChainDeletionsRunOnce`; API
  `TestPurchaseOrderDraftOverwriteOverTheAPIKeepsTheReplacedDraftAndAttachment`,
  `TestPurchaseOrderStaleSaveReturnsTheNamedConflict` — all PASS.
- **Deletion challenges:** `TestDeleteQuotationChainNeedsTheChallengeAndRemovesEverything`,
  `TestDeleteChainStopsWhenTheChainChangedAndRenewsTheChallenge`,
  `TestDeletionChallengesExpire`, `TestExpiredChallengeIsRemovedWhenAnotherChallengeDeletesTheChain`,
  `TestDeletionChallengeLettersAvoidLookalikes`,
  `TestDeletionRemovesEveryChallengeItsOwnWriteInvalidated`,
  `TestExpiredChallengesArePurgedByEveryDeletionObservation`,
  `TestPausedIssuanceFindsTheChainGoneAndStoresNoFingerprint`; API
  `TestDeleteChainOverAPIRequiresTheTenLetterChallenge`,
  `TestDeleteChainOverAPIStopsOnAChangedChainAndRenews`,
  `TestDeleteRejectsAReasonOrTypedNumberMismatchOverAPI`, and the
  source-missing fingerprint tests — all PASS.
- **Source survival/repair:** `TestDeletePurchaseOrderRecordKeepsTheQuotationAndTheCounter`,
  `TestDeleteQuotationRecordKeepsItsPOAsSourceMissingAndReadable`,
  `TestSourceMissingDeletionFingerprintCoversADocumentUploadedAfterPreview`,
  `TestSourceMissingDeletionFingerprintCoversHistoryAddedAfterPreview`,
  `TestRepairSourceMissingPurchaseOrderLinksTheSurvivorAndKeepsItsIdentity`,
  `TestRepairSourceMissingPurchaseOrderRepeatsTheSavedEligibilityRules`,
  `TestRepairPurchaseOrderSourceKeepsAConfirmationNumberAndRecordsTheMove`,
  `TestRepairPurchaseOrderSourceMovesCustomerOnlyBeforeAssignment`,
  `TestRepairPurchaseOrderSourceRefusesAnOccupiedTarget`,
  `TestListPOSourceQuotationsRepairModeFreesOnlyTheRepairedRecord`; API
  `TestSourceMissingPurchaseOrderIsFoundAndRepairedOverTheAPI`,
  `TestPurchaseOrderSourceRepairProtectsTheConfirmationNumberOverTheAPI`,
  `TestSourceMissingDraftIsReadableButCannotBeSaved` — all PASS.
- **Permissions end to end:** `TestDeletionIsAdminOnly`,
  `TestRepairPurchaseOrderSourceRequiresAnAdministrator`; API
  `TestDeletionEndpointsRefuseStaff`,
  `TestPurchaseOrderSourceRepairIsAdminOnlyOverTheAPI`,
  `TestPurchaseOrderEndpointsRequireASession`,
  `TestPOSourceEndpointsRequireASession`; frontend
  `PurchaseOrderWorkspace.dom.test.tsx` admin/staff action visibility and
  `DeletionDialog.dom.test.tsx` 403 handling — all PASS.

### CLI e2e coverage

`TestEndToEndThroughTheCLI` PASS with the DSN (exit 0). It covers login,
clients, validate, export (real PDF + signed revision), verify, archive,
drafts and logout. **It does not cover any PO path**: the `vera` CLI has no
purchase-order commands in this sprint, so PO end-to-end evidence is the
authenticated API suite above, not the CLI test.

## 3. Upgrade / rollback and old signatures

Rehearsed on the disposable schema `vera_sprint_upgrade`; no production access.

1. Built `v0.14.3` (`main`) binaries from a detached worktree and pointed them
   at the empty schema. They applied migrations **1–28**.
2. Through the old CLI/server: signed in, created a client, exported a legacy
   quotation with a row discount and nested sub-items (real PDF + revision
   `00`, verification code `ac0eae0c45ce4e00`), and saved a Quotation draft.
   Old server verified the code: `valid: true`.
3. Started the sprint server on the same schema. It applied **29–38** (verified
   `max(version) = 38`; 8 `purchase_order*` tables, `deletion_*` and
   `organizations` present). The sprint server verified the old code:
   `valid: true`, and read the old quotation back (`1507260001`, one revision,
   one stored document, signature length 86).
4. Rollback: started the **previous (v0.14.3) binary against the upgraded
   schema**. It started, verified the old code (`valid: true`) and read the old
   quotation. This is the harder direction; restoring the pre-upgrade data
   state and running the previous image is strictly safer.

The score was `REHEARSAL OK`; the schema was left intact for inspection and is
dropped after this record. Migration 031's backfill of a pre-calculation PO
draft cannot exist in a pre-sprint database (PO tables are new), so that path
is covered by `TestPurchaseOrderMigration031BackfillsAPreCalculationDraft` and
`TestPurchaseOrderMigration031RefusesToFabricatePrintedTotals`, not by the
rehearsal. No Cloud Run revision/image rollback was performed; that is a
deployment action outside this verification's authority.

## 4. Assembled pages, keyboard/focus, narrow/wide

- `scripts/ui-snapshot.sh` exit 0; 48 cases rendered to 96 PNGs in
  `/tmp/opencode/ui-snap-sprint/` (local evidence, not committed).
- Read at both widths: DocumentHome, POSelector Step 1/3, PurchaseOrderEditor,
  PurchaseOrderDifferenceReview, PurchaseOrderRepairReview,
  PurchaseOrderArchive.
- Read at 360 only: PurchaseOrderSavedSourceMissing,
  PurchaseOrderFinalConfirmation, PurchaseOrderVersionConflict,
  PurchaseOrderDocumentAttached, DeletionDialogChallengePanel.
- Read at 1280 only: DeletionDialogChain, PurchaseOrderCorrectionEditor.
- No clipped controls, horizontal overflow, or missing status/evidence labels
  were seen; the archive table and the selector list scroll as designed.
- Modal keyboard/focus, Escape, Tab trapping, focus restore and stale-callback
  rejection are covered in jsdom
  (`POQuotationSelector.dom.test.tsx`, `PurchaseOrderEditor.dom.test.tsx`,
  `PurchaseOrderFinalize.dom.test.tsx`, `DeletionDialog.dom.test.tsx`).
- **Not browser-verified:** the snapshots are `renderToString` plus a headless
  Chrome screenshot, so effects, live progress transitions, native focus rings,
  file pickers, PDF preview and a real Wails webview were not exercised. Those
  stay hand-driven.

## 5. Extraction holdout gate — SUPERSEDED

> **Superseded by #503 (2026-10-26).** The PO extraction feature was deleted:
> engine, extractor CLI, Docker image, API routes, Wails bindings, store
> repository, database table and editor panel are all gone. The gate was never
> measured against an approved holdout and no accuracy claim was ever made, so
> nothing is left to validate and it no longer applies to #482, #464 or PR #484.
>
> Extraction-specific items elsewhere in this record are superseded with it: the
> `backend/extract` / `cmd/vextract` and `backend/api -run Extraction` commands,
> the opt-in `VERA_EXTRACTOR_DOCKER` Docker runs and their §6 gate-table rows,
> the `poExtraction*` and `PurchaseOrderExtractionPanel` tests, the
> `TestConcurrentExtractionStartsShareOneActiveRun` and
> `TestExtractionRequiresASessionAndAKnownRecord` tests, the extraction
> snapshots (§4 — the 48 cases / 96 PNGs there included two extraction cases),
> and the extraction-accuracy residual (§8). They describe a feature that no
> longer exists and prove nothing about the product as shipped.

The history, for the record: the #476 §2.5 thresholds were never measured on an
approved holdout. The 47-PO authorised SAP Ariba set was measured once on
2026-10-23, failed the first frozen run, and is a **seen development set**, not a
holdout. That is why no accuracy claim was made, and deleting the feature makes
no claim either way.

## 6. Repository gates on the quiescent tree

Gates were run at `8809adb` and re-run at the final code `5098a55` after the D1
copy fix; the tree was clean and no worker was running. The final-SHA numbers
are below (the 830 total includes the two D1 guards).

| Command | Exit | Result |
| --- | --- | --- |
| `gofmt -l .` | 0 | no output |
| `go vet ./...` | 0 | clean |
| `VERA_POSTGRES_TEST_DSN=… go test -race -count=1 ./...` | 0 | 16 packages `ok`; `backend/api` 254.7 s, `backend/store` 159.6 s, `cmd/vera` 5.8 s |
| `npm --prefix frontend run build` | 0 | 88 modules, 711.87 kB JS / 41.80 kB CSS |
| `npm --prefix frontend test` | 0 | 62 files passed, 1 skipped; 830 tests passed, 48 skipped (the 48 are the opt-in UI snapshot harness) |
| `go test ./cmd/vera -run '^TestEndToEndThroughTheCLI$'` (DSN) | 0 | PASS |
| Targeted store PO suite (`-race`, DSN) | 0 | 132 PASS |
| Targeted API PO suite (`-race`, DSN) | 0 | 74 PASS, 1 Docker test skipped (that test was deleted with extraction, §5) |
| Targeted frontend PO suite (30 files) | 0 | 390 passed |
| `scripts/ui-snapshot.sh` | 0 | 48 cases, 96 PNGs |
| Upgrade/rollback rehearsal | 0 | `REHEARSAL OK` |

Signature regression tests also pass by name: 20 canonical/signing tests in
`backend` and 15 `TestVerify*` tests in `backend/api` with the DSN.

The upgrade/rollback rehearsal is **self-reported** in this record: it was run
on a disposable schema and reported `REHEARSAL OK`, but no script, transcript
or log was committed, so it is not independently reproducible from the repo.
It is recorded as a residual in §8, not as a failed rehearsal.

**Judge verdict:** the record **PASSES on evidence accuracy** subject to two
corrections — the gate table's SHA is now the final code SHA, and §8 no longer
sweeps #476 into “open until the PR merges”. **PR #484: NOT PASS as written** —
it resolved #476 while #476's measurement/signoff criteria are unmet; the body
now uses `Refs #476` and the PR stays draft. **Sprint completion: NOT PASS /
BLOCKED** on criterion 5 — that blocker is void since #503 deleted the feature
(§5). Orchestrator revalidation re-ran the final-SHA gates; no merge or release
was performed.

## 7. Defects found

### D1 — stale copy says scanned pages are not read — **RESOLVED, then superseded (#503)**

> Superseded: the panel and the availability copy this defect lived in are
> deleted with the extraction feature (#503), so there is no guard left to run.

At the time, the document panel's hint said it read "the selectable text layer
only; scanned pages are not read", while the review panel on the same screen
reported pages read with OCR — the two contradicted each other on one screen.
The pure test asserted only that the hint contained "text layer", which the
stale sentence satisfied, so it could not fail.

The `tdd` lens found the weak guard; `diagnosing-bugs` confirmed the boundary was
an assembled-panel repro, not a pure-function one. The fix in `22879b4` was copy
only, with two replacement guards proven red on the old copy before they passed.

Both the copy and the guards go with the feature. The lesson stands and is why
§9 records it: a substring assertion that the wrong sentence also satisfies is
not a guard.

No functional failure was found: every gate passed, and the OCR pipeline behaved
as its Docker and API tests documented at the time.

## 8. Remaining unverified / hand-driven

> The administrative state in this section is the 2026-10-22 record. §10
> supersedes it after the merge.

- **Real desktop Wails interactions** — clicking either entry path, typing,
  native focus/keyboard in the webview, file picker, PDF preview, window
  resize. jsdom substitutes for focus/keyboard logic; it is not a browser.
- **Live browser rendering** — snapshots are static SSR HTML screenshots; no
  effect, transition, animation or live progress state was observed.
- **Production deployment/rollback** — only a local schema + binary rehearsal.
  No Cloud Run revision was deployed or rolled back and no production data was
  read.
- **Legacy PO rows** — none can pre-exist this sprint, so 031's backfill is
  proven by tests, not by production-shaped data.
- **`cmd/vera` PO path** — the CLI has no PO commands; PO end-to-end evidence
  is the API suite.
- **Upgrade/rollback rehearsal evidence** — self-reported; no committed
  script/transcript/log, so it is not independently reproducible from the repo.
  The rehearsal itself was run and reported, not contradicted.
- **Judge verdict and orchestrator revalidation** — the Judge passed the record
  on evidence accuracy subject to the two corrections now applied; it returned
  **NOT PASS / BLOCKED** for sprint completion on criterion 5, which #503 has
  since superseded (§5). PR #484 stays draft; the `Resolves #476` overreach is
  corrected to `Refs #476`.
- Administrative state: all child tickets are open until the integration PR
  merges, except **#476**, **#477**, **#478**, **#479** and **#498**, which #503
  supersedes and closes as deleted. **#482** stays open as the sprint
  verification record, with its extraction gate superseded (§5); **#464** no
  longer waits on that gate. #483's fix is present, its regression tests pass,
  and the PR resolves it.

## 9. Process record

- Skills loaded and what each changed:
  - `code-review` — the Spec axis compared the shipped slices against #464 and
    #482 (this table is the result); the Standards axis checked the repo's
    AGENTS.md rules. The skill's parallel-subagent dispatch was not available
    to this verification worker, so both axes were run directly rather than
    delegated.
  - `tdd` — used to check whether each claimed guard can actually fail. It
    found D1's guard was too weak: the test asserted a substring the stale copy
    still contained. The replacement guards were proven red on the old copy
    before they passed (`22879b4`).
  - `diagnosing-bugs` — used for D1: the repro was the assembled panel where the
    stale hint and the OCR evidence line disagreed. The fix was applied in
    `22879b4` after the defect was recorded.
  - Deliberately not loaded: `research` (the primary documents are in-repo),
    `prototype` (no design fork), and the design/copy skills (no product
    change).
- Every claim above names its command or file; the piped-exit-code trap was
  avoided by writing outputs to files and reading the shell's own exit.
- Pricing, signing, release and production code were not changed. The only
  product-code change is the D1 copy/test fix (`22879b4`); this document and
  the PR body are the verification artifacts.

## 10. Post-merge close-out (2026-11-09)

The sprint is merged on `main`; this section supersedes the administrative state
in §8 where the two disagree.

- `main` at `0ece338`:
  - `6a8c245` — #464/#502/#518 via PR #484 (the sprint’s integration PR).
  - `841b704` — #519 motion/a11y and #524 focus ring via PR #525.
  - `e15cb4d` — #526 sign-in refusal message via PR #527 (a separate
    post-sprint fix, not part of this spec).
  - `0ece338` — this post-merge verification record via PR #528.
- #513–#518 are closed as implemented on `main`; #519/#524 closed with PR #525;
  #526 closed with PR #527; #482 closed with PR #528.
- No release or tag has been made. The latest release remains **v0.14.5**; the
  API deploy runs from `main`, but no desktop version was pushed.
- **#501 browser E2E is recorded in §11.** #482 and #501 close with this record;
  #464/#502 close after it.

### Post-merge gates

| Command / run | Exit | Result |
| --- | --- | --- |
| PR #525 CI (`e23239c`, run `42576212958`) | 0 | Frontend build pass (37s), Go gates pass (16m39s) |
| `npm --prefix frontend run build` (`e23239c`) | 0 | 102 modules; 48.55 kB CSS / 846.51 kB JS |
| `npm --prefix frontend test` (`e23239c`) | 0 | 89 files passed, 1 skipped; 1166 passed, 70 skipped |
| Snapshot harness (`UI_SNAPSHOT=1 …`) | 0 | 70 cases, including `PurchaseOrderReconciliationSurfaces` |
| PR #527 CI (`f7652e1`) | 0 | Frontend build pass (45s), Go gates pass (21s; frontend-only scope skipped the Go steps) |
| `npm --prefix frontend test -- src/components/LoginPage.test.tsx` | 0 | 21/21 |

### #519/#524 evidence

- Judge **PASS** on `e23239c` after the first pass found a persistent-transform
  containing block, a page animation that never restarted, and reduced-motion
  transforms. All were fixed and re-measured in Chrome.
- The Judge measured: no persistent transform on the page/step/rail/sheet
  wrappers; fixed sheets/dialogs viewport-positioned; `page-in-a`/`page-in-b`
  distinct and restarting on a page change; reduced motion removes transforms
  while keeping the static 2 px progress line and the focus rings.
- The snapshot case `PurchaseOrderReconciliationSurfaces` renders the sheet at
  360 and the rail at 1280.
- The keyboard/focus/paste and 200% page-scale checks are recorded in §11; the
  screen reader remains unverified.

### Residual after the browser pass (#501)

- The real macOS WKWebView window: the browser pass used the Wails dev server in
  Chrome, so the bindings and API path are real but the webview is not.
- A screen reader’s announcement (only DOM roles/`aria-live` and text changes
  were checked).
- The native file picker and OS PDF viewer (the PDF controls are present; the
  picker was not exercised).
- The Mac’s own loopback API/Postgres service: the dev app used the Linux API
  through the existing SSH tunnel; the Mac’s Postgres was not running.
- A real macOS 200% display zoom: CDP page scale 2x was used; the layout looked
  correct but this is not the OS display setting.

## 11. Browser E2E (#501, 2026-11-09)

The PO workbench was driven in the Wails dev server from headless Chrome over
CDP, against the local `veratest` database (6 quotations / 8 POs). The Mac’s
`wails dev` served `http://localhost:34115`; a Linux Chrome connected over an
SSH tunnel. The Go bindings are the real ones, so this exercises the real
store/API path, not a mock.

### Verified

| Flow | Evidence |
| --- | --- |
| Home | Four destinations; DO/Invoice `COMING LATER`; admin sees the Admin Dashboard, staff does not. |
| PO-first entry | Blank editor → manual header + one line (2 × Rp150.000) → Save draft → Drafts search/paste → reopen; values and the Rp300.000 total persisted. |
| Link a quotation | Available `1595260001` revision 1 selected; the difference review showed Incoterms EXW vs FOB, an extra line and a missing quotation line; resolved with PO entry + acknowledgements; source linked at version 7. |
| Final save | Incoterms changed to FOB; 0 differences; no-PDF confirmation checked; saved view `MOCK-E2E-501`, SAVED, 3 resolved, Rp300.000; no confirmation number assigned. |
| Quotation-first occupied | `1594260001` detail shows `View PO`; it opens `MOCK-CUSTOMER-PO-005`’s saved view (no duplicate). |
| Source missing | `MOCK-CUSTOMER-PO-008` saved view: SOURCE MISSING + `Link Quotation`; the repair selector opens; Cancel returns focus to `Link Quotation`. `MOCK-CUSTOMER-PO-006` never-linked draft: 2 lines, PPN, mixed-scan PDF, `Link a Quotation`. |
| Staff restrictions | Staff has no Admin Dashboard; no `Link Quotation`/`Repair source link` on finalized records; draft `Link a Quotation` and `Correct purchase order` remain; no `MORE ACTIONS` column. |
| Keyboard | Saved reconciliation tabs All 3 / Resolved 3; ArrowRight/ArrowLeft change `aria-selected`. |
| Paste | `Control+V` into the archive search filled `MOCK-CUSTOMER-PO-005` (the headless browser is Linux; `Meta+V` is not the paste key there). |
| Layout | 360 archive no horizontal overflow; 1024 no overflow; 200% page scale (CDP `setPageScaleFactor: 2`) showed no clipped controls. |
| Admin context | Single navbar Clients/Team/Company/Backups; Company sub-tabs General/Units/Quotation/Portal. |
| API selection | Packaged binary contains `https://api.arconpentapersada.co.id`; `apibase_dev.go` enforces a loopback dev URL; a strings scan found no DSN, signing key or private key. |
| Fixtures | Dev DB `veratest` has 6 quotations / 8 POs; the Mac’s `test-data/` is empty (fixtures live in the DB). |

Screenshots and scripts are local evidence: `/tmp/opencode/e2e-501-*.png` and
`/tmp/opencode/cdp/e2e-*.js`; they are not committed.

### Not verified

The residual list above is the complete set. The browser pass does not claim the
real WKWebView, a screen reader’s announcement, the native file picker/PDF
viewer, the Mac’s own loopback service, or a real macOS 200% display zoom.
