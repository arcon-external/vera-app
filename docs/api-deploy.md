# Vera API deployment (`veraserver`)

## What it is

`cmd/veraserver` is a small Echo HTTP service exposing quotation data over
HTTPS. The desktop app talks to it instead of holding Postgres credentials.
PDF rendering stays local forever.

| Route | Auth | Purpose |
|---|---|---|
| `GET /health`, `GET /healthz` | none | liveness probes (no DB touch; note `/healthz` is swallowed by some edges — probe `/health`) |
| `POST /v1/auth/login` | no | `{email,password}` → `{token,user}`; generic 401 on failure |
| `POST /v1/auth/logout` | bearer | revokes the token, `204` |
| `GET /v1/auth/me` | bearer | current user and the session's idle/absolute expiry, or `401` |
| `POST /v1/auth/renew` | bearer | slide the idle expiry to `min(now + idle, absolute cap)`; coded `401` when the session ended |
| `POST /v1/auth/redeem` | no | invite/reset code → password set (single-use, 1h) |

Sessions reuse `backend/auth` exactly: 8h idle / 7d absolute for a standard
sign-in, 30d idle / 90d absolute for a remembered one, revocation-checked on
every call, login rate limiting (5 failures → cooldown). `POST /v1/auth/renew`
slides the idle deadline and never crosses the absolute cap.

## Where it runs (Cloud Run, primary)

| What | Value |
|---|---|
| Service | `vera-api`, region `asia-southeast1`, project `vera-app-508411` |
| API | `https://api.arconpentapersada.co.id` (desktop default) |
| Portal | `https://verify.arconpentapersada.co.id` (QR codes, public) |
| Legacy | `https://vera-api-171860943410.asia-southeast1.run.app` (serves in parallel forever; old installs and printed codes) |
| Image | `asia-southeast1-docker.pkg.dev/vera-app-508411/vera/veraserver:sha-<commit>` |
| Shape | 1 vCPU / 512 MB, min 0 (cold starts OK), max 2 |
| Env | `VERA_API_ADDR=:8080`, `VERA_POSTGRES_SCHEMA=vera`, `VERA_BACKUP_BUCKET=vera-backups-508411` |
| Secrets | `VERA_POSTGRES_DSN` ← Secret Manager `vera-postgres-dsn`; `VERA_SIGNING_KEY` ← Secret Manager `vera-signing-key` (both read at boot; the service refuses to start without the signing key) |
| Verification | Public portal at `/v/<handle>`; QR codes print on every exported document |
| Database | Neon PG18 Singapore, `neondb`, `vera` schema, direct endpoint (never `-pooler`) |

`VERA_ORG_BUCKET` selects the GCS bucket for per-organization objects stored
under `orgs/<organization-uuid>/`; organization deletion removes only that
prefix. `VERA_PLATFORM_OPERATOR_TOKEN` is the shared platform-operator secret
checked in `X-Vera-Platform-Token` for global backup/restore across tenants;
when unset, the legacy single-organization guard remains.

Transport encryption is Cloud Run managed TLS. The desktop holds no
`VERA_POSTGRES_DSN` and never opens a database connection. PDF rendering
stays local. Offline mode is gone by design.

History: 3studio-server (Docker) and Tailscale Funnel hosted this before
Sep 2026; both retired. Nothing project-related remains on that box.

## Runtime role and row-level security

`VERA_POSTGRES_APP_DSN` and `VERA_POSTGRES_APP_ROLE` (optional) split
migrations from runtime. `VERA_POSTGRES_DSN` migrates as the schema owner;
then the pool connects with `VERA_POSTGRES_APP_DSN`. That DSN MUST be a
dedicated non-privileged `LOGIN` role: never the owner, a superuser or
`BYPASSRLS` role, and never a member of the owner (directly, via schema or
table ownership, or via another privileged role). `VERA_POSTGRES_APP_ROLE` is
only optional sub-role narrowing via `SET ROLE` on top of an already
non-privileged app DSN. Startup checks both `session_user` and `current_user`,
including inherited privileged roles and schema/table ownership; migrations
replay least-privilege grants for the runtime role (`SELECT` on
`organizations`/`tax_rates`, `SELECT, INSERT` on `signing_keys`, DML on tenant
tables, sequence usage, and only the required runtime functions). Each
connection is fail-closed with `app.org_id` set from the request context
(empty when absent) and cleared on release; a failed reset destroys the
connection. Both unset keeps the single owner pool.

## Deploy (automatic)

Merging to `main` triggers `.github/workflows/deploy.yml`: build
`linux/amd64`, push the `sha-<commit>` tag, deploy image-only (env,
including secrets, persists untouched), then probe `/health` + one
authenticated-route `401`. Any failure fails the run loudly; traffic never
moves to a bad revision. Auth is Workload Identity Federation — no stored
GCP keys. Rollback is the previous Cloud Run revision, one click.

### One-time IAM setup (what the CI service account may touch)

`github-deployer@vera-app-508411.iam.gserviceaccount.com` is the identity
behind every workflow that reaches GCP (deploy, backups, and the desktop
release's announce job). Its grants, and why each exists:

| Grant | Why |
| --- | --- |
| Cloud Run deploy roles on `vera-api` | `deploy.yml` image deploys |
| Secret accessor on `vera-postgres-dsn` | `backup.yml` reads the DSN |
| Write on `gs://vera-backups-508411/` | `backup.yml` uploads dumps |
| `roles/storage.objectAdmin` on `gs://vera-downloads-508411/` | the desktop release's announce job mirrors installers there and overwrites on re-runs (**added 2026-10-07** — its absence failed the first live announce on v0.4.1 at the mirror step; v0.4.0 had been mirrored by hand) |

The downloads bucket is public-read (`allUsers: objectViewer`) so staff can
download; objectAdmin on it lets the CI create and overwrite the installer
objects only — not the bucket, its policy, or any other bucket.

Manual fallback (same checks by hand):

```bash
SHA=$(git rev-parse HEAD)
docker build --platform linux/amd64 -f Dockerfile.veraserver \
  -t asia-southeast1-docker.pkg.dev/vera-app-508411/vera/veraserver:sha-$SHA .
docker push asia-southeast1-docker.pkg.dev/vera-app-508411/vera/veraserver:sha-$SHA
gcloud run deploy vera-api --image ...:sha-$SHA \
  --region asia-southeast1 --platform managed --project=vera-app-508411
BASE=https://api.arconpentapersada.co.id
curl -s $BASE/health                                   # {"status":"ok"}
curl -s -o /dev/null -w "%{http_code}\n" $BASE/v1/admin/users   # 401
```

## Smoke test (no test users left behind)

```bash
BASE=https://api.arconpentapersada.co.id
# create a temporary user with a known Argon2id hash, then:
curl -s -X POST $BASE/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"<drill>","password":"<drill>"}'      # 200 + token
curl -s $BASE/v1/auth/me -H "Authorization: Bearer <token>"  # 200
curl -s -o /dev/null -w "%{http_code}\n" -X POST $BASE/v1/auth/logout \
  -H "Authorization: Bearer <token>"                 # 204
curl -s -o /dev/null -w "%{http_code}\n" $BASE/v1/auth/me \
  -H "Authorization: Bearer <token>"                 # 401
# delete the drill user afterwards
```

Last verified live: 2026-09-15 (health ok, gates 401, bogus-login generic 401, auto-deploy green end to end).

## Credential rotation (standing procedure)

Rotations happen only as a dance — reset, hand over, confirm live — because
pooled connections mask a dead password for up to an hour while health
checks stay green:

1. Reset the password in Neon console (Roles → `neondb_owner`).
2. Update the **single** source of truth: Secret Manager
   `vera-postgres-dsn`, new version holding the full connection string
   (`gcloud secrets versions add vera-postgres-dsn --data-file=…`).
   Both consumers — the Cloud Run service and the nightly dumps workflow —
   read that one secret, so a rotation cannot leave one of them stale.
3. Roll new revisions so instances pick up the new version: service boots
   read `latest`; a deploy or `gcloud run services update` refreshes them.
4. Verify: `/health` ok + bogus-login generic 401 (proves fresh connections)
   + one dispatched backup run (proves the secret path).
5. Never rotate solo: pooled connections hide a dead password for up to an
   hour while health checks stay green.

> `vera-neon-password` is the historical password-only record and has no
> consumers left. Either delete it or keep it as a paper trail — but never
> wire a consumer back to it: overlapping credential stores are what made
> the earlier rotation look healthy while the app was already broken.

## Notes and limits

- Set `GOMEMLIMIT=400MiB` (recommended range 384–448MiB for the 512MB instance)
  on the Cloud Run service so Go GC runs below the container limit.
- Append `pool_max_conns=4` to the query string of `VERA_POSTGRES_DSN` in
  Secret Manager (for example `...?sslmode=require&pool_max_conns=4`) to bound
  the pgx pool on the 1 vCPU instance.
- Always build with `--platform linux/amd64` — a darwin/arm64 image fails on
  Cloud Run with `exec format error`.
- Cold starts are normal (min-instances 0); startup retries the DB briefly
  for Neon wake-ups, then fails fast.
- Startup needs a reachable database; a bad DSN fails the revision (traffic
  stays put) — check Cloud Run logs, not the service URL.
