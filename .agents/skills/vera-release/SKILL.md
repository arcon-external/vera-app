---
name: vera-release
description: Cut a Vera desktop and CLI release, verify Dependabot, updater announcement, GCS mirror, or toggle VERA_PO_ALLOCATIONS_STRICT in production. Load when releasing or changing production rollout flags.
---

# Vera Release Procedure

Execute the steps below in order. **Stop and ask the user an explicit Yes/No question before pushing a release tag or changing any production env var.**

## 1. Pre-Tag Verification

1. **Dependabot check** (record result before PR and after merge on the issue):
   ```bash
   scripts/dependabot-status.sh
   ```
   Exit `0` means the API read succeeded, not zero open. Confirm **0 critical/high** alerts and **0 open** Dependabot PRs before continuing.
2. **Full gates on `main`:** run every check in `vera-gates` and confirm all exit `0`. Confirm `scripts/agent-env.sh cleanup --check` exits `0` (no obsolete merged worktrees or stale ephemeral artifacts remain).
3. **Update changelog and sync embedded copy:**
   Write the `CHANGELOG.md` entry in staff language (end user-visible bullets with `(#NNN)`), then sync and test:
   ```bash
   cp CHANGELOG.md backend/api/changelog.md
   go test ./backend/api -run TestChangelogCopyMatchesRoot
   ```
4. **Bump version and validate stamp + coverage:**
   Update `wails.json` `info.productVersion` without the `v` prefix (e.g. `"0.24.2"`), then run:
   ```bash
   VERSION=vX.Y.Z scripts/stamp-version.sh
   scripts/release-check.sh --range "$(git describe --tags --abbrev=0)..HEAD"
   ```

## 2. Tag and Publish (Requires User Yes/No Approval)

Ask the user Yes/No before pushing the tag. Once approved, commit `CHANGELOG.md`, `backend/api/changelog.md`, and `wails.json`, push, and create the release:

```bash
git push origin main
gh release create vX.Y.Z --repo arcon-external/vera-app \
  --target "$(git rev-parse HEAD)" --title "vX.Y.Z — <Title>" --notes "<Release notes>"
```

## 3. Watch Build, Updater, and Mirror

1. Watch `.github/workflows/desktop.yml` until all **9 artifacts** (3 installers + 6 CLI binaries), `.sha256` sidecars, and the `Announce to the updater` job pass.
2. If macOS fails with runner cancellation (`not acquired by Runner`), rerun failed jobs only:
   ```bash
   gh run rerun <run-id> --repo arcon-external/vera-app --failed
   ```
3. Verify the updater endpoint matches `vX.Y.Z` and the GCS mirror (`gs://vera-downloads-508411/`) serves HTTP 200 for published assets:
   ```bash
   curl -s https://api.arconpentapersada.co.id/v1/app/latest
   ```
4. Populate the Download section in the GitHub release notes using exact asset names from:
   ```bash
   gh release view vX.Y.Z --repo arcon-external/vera-app --json assets
   ```
   Point every staff download link at `https://storage.googleapis.com/vera-downloads-508411/<asset-name>`.

## Allocation rollout (`VERA_PO_ALLOCATIONS_STRICT`)

- **Stage A (complete):** updater floor raised to `VERA_APP_MIN_SUPPORTED=v0.24.0` on `vera-api` and mirrored to `latest.json`. A blank draft remains allowed while Final Save without a linked quotation returns `409 po_source_missing`.
- **Stage B (pending):** requires explicit user Yes/No approval **and** user confirmation that every workstation is running `v0.24.0+` (check `https://api.arconpentapersada.co.id/v1/app/latest`):

```bash
gcloud run services update vera-api \
  --project=vera-app-508411 --region=asia-southeast1 \
  --update-env-vars VERA_PO_ALLOCATIONS_STRICT=true
```

- **Rollback:** run the same command with `VERA_PO_ALLOCATIONS_STRICT=false` (per-PO reversal uses an audited correction rather than rewriting history; historical records remain readable and correctable while strict is on).
- **Destructive schema rollback precheck** (must return 0 rows):
  ```bash
  psql "$VERA_POSTGRES_DSN" -v schema=vera -f docs/agents/allocation-rollback-precheck.sql
  ```
