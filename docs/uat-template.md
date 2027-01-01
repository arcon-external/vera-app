# Vera UAT Sign-Off Template

One page per UAT round. Keep it plain English; attach screenshots or document
references next to any failed scenario.

| Field | Value |
| --- | --- |
| Release / Feature | |
| Build (version, commit, staging installer or web build) | |
| Date | |
| Staging Account Role | Staff / Admin |
| Tester | |
| Environment | Staging (`vera-api-staging`, amber STAGING badge visible) |

## Scenarios

Mark each scenario Pass or Fail and add a short note for every failure or
surprise.

| # | Scenario | Steps / What to check | Result | Notes |
| --- | --- | --- | --- | --- |
| 1 | Sign in and session | Sign in with the assigned staging account, confirm the STAGING indicator is visible, and sign out. | Pass / Fail | |
| 2 | Home and navigation | Open each workspace (Home, Quotation, Purchase Order, Reports, Admin) and confirm data loads. | Pass / Fail | |
| 3 | Quotation create / export | Create a quotation, prepare preview, export PDF, and confirm the new revision appears in Archive. | Pass / Fail | |
| 4 | Purchase order flow | Create or link a purchase order, save a draft, finalize a test PO, and check history. | Pass / Fail | |
| 5 | Reports | Open Reports, change the period, and export the report. | Pass / Fail | |
| 6 | Admin | Open Admin, check Users and Company settings, and confirm a non-admin account cannot open Admin. | Pass / Fail | |
| 7 | Recovery and safety | Make an unsaved edit, restart the app, and confirm recovery behaves as expected without affecting Production. | Pass / Fail | |

## Issues Found

| # | Severity | Scenario | Description | Owner | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | | | | | Open / Fixed / Deferred |
| 2 | | | | | |
| 3 | | | | | |

## Sign-Off

| Outcome | Name | Role | Date |
| --- | --- | --- | --- |
| Approved / Approved with issues / Rejected | | | |

Notes:

- Staging is test data only. Never enter real customer or pricing data that
  must remain confidential.
- Any blocker must name the failed scenario and steps to reproduce before the
  round is closed.
