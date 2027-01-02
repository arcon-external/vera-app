# Staging Environment and UAT Runbook

Staging is a separate API service (`vera-api-staging`), a separate Neon branch,
a separate GCP secret pair, and a desktop build tagged `staging` that shows an
amber `STAGING` badge and keeps its local session and recovery files apart from
Production Vera. It is for staff testing only; Staging test data is not
Production data.

## 1. One-time Neon `staging` branch setup

1. In the Neon project for Vera, create a branch named `staging` from the
   current production branch (or create a dedicated staging project).
2. Copy the **direct** connection string for the staging branch. Use the direct
   endpoint, not the `-pooler` endpoint, and verify the database name in the
   string (normally `neondb`).
3. Keep the production DSN untouched. Staging must use its own branch endpoint
   and its own credentials; never reuse the production connection string.
4. Create a dedicated non-privileged runtime `LOGIN` role for row-level
   security on the staging branch (replace `<strong-password>`):

   ```sql
   CREATE ROLE vera_staging_app WITH LOGIN PASSWORD '<strong-password>'
     NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;
   ```

   Keep the direct connection string for `vera_staging_app` as well (do not use
   the `-pooler` endpoint). `veraserver` runs migrations with the owner DSN and
   automatically replays least-privilege schema, table, sequence, and function
   grants for the runtime role on startup.
5. Schema `vera` is created and migrated automatically by `veraserver` on
   first start. If branching from an empty database instead of production, the
   staging database needs at least one bootstrap admin on first boot: set
   `VERA_BOOTSTRAP_ADMIN_EMAIL` and `VERA_BOOTSTRAP_ADMIN_PASSWORD` on the
   first `vera-api-staging` revision, then remove those variables after the
   first admin exists.

## 2. GCP Secret Manager and Storage

Create four secrets in project `vera-app-508411` in `asia-southeast1`:

| Secret name | Value |
| --- | --- |
| `vera-staging-postgres-dsn` | The Staging Neon branch direct owner DSN (append `pool_max_conns=4` if desired). |
| `vera-staging-postgres-app-dsn` | The Staging Neon branch direct DSN for the non-privileged `vera_staging_app` role (append `pool_max_conns=4` if desired). |
| `vera-staging-signing-key` | A dedicated Ed25519 signing key for Staging. Do not reuse the Production signing key. |
| `vera-staging-platform-token` | A dedicated random token for `/v1/platform/backup/*` calls in Staging. |

Create a private GCS bucket `vera-orgs-staging-508411` in `asia-southeast1`
with uniform bucket-level access and public access prevention enabled, and
grant `roles/storage.objectAdmin` to the Cloud Run runtime service account
(`171860943410-compute@developer.gserviceaccount.com`).

Store a new version for each secret and grant both the Cloud Run runtime
service account (`171860943410-compute@developer.gserviceaccount.com`) and the
GitHub deploy service account
(`github-deployer@vera-app-508411.iam.gserviceaccount.com`) secret accessor on
all four staging secrets, plus Cloud Run deploy rights on `vera-api-staging`.
Staging deploys use the same Workload Identity Federation secrets as
Production: `GCP_WIF_PROVIDER` and `GCP_SERVICE_ACCOUNT`.

The API service reads these exact environment variable names from Secret
Manager:

- `VERA_POSTGRES_DSN` ← `vera-staging-postgres-dsn:latest`
- `VERA_POSTGRES_APP_DSN` ← `vera-staging-postgres-app-dsn:latest`
- `VERA_SIGNING_KEY` ← `vera-staging-signing-key:latest`
- `VERA_PLATFORM_OPERATOR_TOKEN` ← `vera-staging-platform-token:latest`

The deploy also sets `VERA_ENV=staging`, `VERA_POSTGRES_SCHEMA=vera`,
`VERA_ORG_BUCKET=vera-orgs-staging-508411`, `GOMEMLIMIT=400MiB`, and
`VERA_PUBLIC_BASE_URL` from the repository variable `VERA_STAGING_API_URL`.
With `VERA_ENV=staging`, `veraserver` requires `VERA_PUBLIC_BASE_URL` to be a
non-empty `https` URL without credentials, query, or fragment; refuses
`arconpentapersada.co.id`, any `*.arconpentapersada.co.id` subdomain, and
`vera-api-171860943410.asia-southeast1.run.app`; and stamps
`X-Vera-Environment: staging` on every HTTP response.

## 3. GitHub repository variable

Add the repository variable `VERA_STAGING_API_URL` (Settings → Secrets and
variables → Actions → Variables) with the public URL of the staging Cloud Run
service, for example:

```text
https://vera-api-staging-171860943410.asia-southeast1.run.app
```

This URL is the Cloud Run service URL you see after the first deploy. It must
be an `https` URL and must not be a Production API host. The staging deploy
workflow skips cleanly with a notice until `GCP_WIF_PROVIDER`,
`GCP_SERVICE_ACCOUNT`, and `VERA_STAGING_API_URL` are all configured.

## 4. Run the staging workflow

Actions → **Staging deploy and desktop build** → Run workflow.

- `build_desktop` is `false` by default: this builds and pushes
  `asia-southeast1-docker.pkg.dev/vera-app-508411/vera/veraserver:staging-<sha>`,
  deploys `vera-api-staging` in `asia-southeast1` with
  `--min-instances=0 --max-instances=1`, and verifies `/health` returns `200`
  with `X-Vera-Environment: staging`.
- Set `build_desktop` to `true` to additionally build the Windows amd64
  installer and macOS universal DMG with `-tags staging`,
  `-X main.stagingAPIURL=${{ vars.VERA_STAGING_API_URL }}`, and
  `-X vera-app/backend.AppVersion=v<productVersion>-staging.<short-sha>`.
  The CI workspace is patched to a staging identity before the Wails build:
  Windows installs under `Vera Staging` with its own uninstall registry key,
  and macOS builds `Vera Staging.app` with `CFBundleIdentifier`
  `com.wails.VeraStaging`, so Production Vera and Vera Staging coexist on the
  same machine. These are uploaded as workflow artifacts only; nothing is
  written to the production download bucket and no updater announcement is
  made.
- Staging deploys never touch `vera-api`, `deploy.yml`, or `desktop.yml`.

## 5. Seed staging UAT data and accounts

`veraseed` keeps its default local-only refusal unchanged. Seeding Staging is
an explicit, guarded opt-in:

1. Point the shell at the **Staging Neon branch direct DSN**, never the
   production secret:

   ```bash
   export VERA_ENV=staging
   export VERA_POSTGRES_DSN='postgres://<staging-user>:<staging-password>@<staging-branch-host>/neondb?sslmode=require'
   export VERA_POSTGRES_SCHEMA=vera
   ```

2. Confirm the resolved database name and run the seed with `--staging`:

   ```bash
   go run ./cmd/veraseed --staging --target neondb
   ```

`--staging` is accepted only when `VERA_ENV=staging` is set, `--staging` is
passed, and the target host/database does not look like a Production target
(hosts containing `prod` or `production`, the company Production domain, or
database names containing `prod` or `production` are refused). Without
`VERA_ENV=staging` and `--staging`, `veraseed` refuses every non-local target
exactly as before. The seed creates only fictional `[MOCK]` records and does
not write signed documents.

UAT staff accounts continue to be managed through Admin → Users (or Bootstrap
on the first boot) with staging-only passwords; do not reuse Production
passwords.

## 6. Run a UAT round

1. Download the staging installer artifact from the workflow run (or launch a
   local staging build), install it alongside Production Vera, and confirm the
   app is named `Vera Staging`, the window title says `Vera Staging`, and the
   amber `STAGING` badge appears in the header and on the login screen.
2. Sign in with the assigned Staging account role. Production Vera on the same
   machine keeps its own session and recovery drafts.
3. Copy `docs/uat-template.md` into the UAT record, fill in the release/feature,
   build, date, and account role, and walk the numbered scenarios.
4. Record Pass/Fail/Notes for each scenario, list issues with severity and
   reproduction steps, and complete the sign-off block.
5. Fix blockers, re-run the staging workflow, and repeat only the affected
   scenarios before sign-off.

## Safety reminders

- Staging data is disposable; Production data is not. Never run `veraseed
  --staging` against the production branch or a restored production dump.
- Never add Production credentials to staging secrets or point
  `VERA_STAGING_API_URL` at a Production host.
- Desktop staging builds never prompt for production updates; `UpdateAPI`
  returns no update while the environment is `staging`.
