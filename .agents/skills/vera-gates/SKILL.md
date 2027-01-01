---
name: vera-gates
description: Run Vera's local verification stack, full gate suite, and UI layout snapshots. Load before merging changes, cutting releases, or signing off on verification.
---

# Vera Verification Gates

## 1. Local Stack Lifecycle

Manage Postgres, the RAM test DB (`55433`), dev API (`8081`), and Chrome wrappers via `scripts/agent-env.sh`:

```bash
scripts/agent-env.sh status     # inspect health (always exits 0)
scripts/agent-env.sh check      # exits 0 only when every component is healthy
scripts/agent-env.sh up         # start stack; NEVER wrap in flock (veraserver inherits the fd)
scripts/agent-env.sh down       # stop stack when finished
scripts/agent-env.sh cleanup    # remove obsolete merged worktrees, stale gone branches, stale ephemeral artifacts, and Docker build cache
scripts/agent-env.sh cleanup --fetch # fetch --prune origin, then remove obsolete merged worktrees, stale gone branches, stale ephemeral artifacts, and Docker build cache
scripts/agent-env.sh cleanup --check # verify nothing is left to clean (exit 1 when candidates remain)
```

## 2. Load PATH and Test DSN

Source both env files before running gates so Go, Node, Chrome shims, and `VERA_POSTGRES_TEST_DSN` are active:

```bash
source /home/tristan/dev/vera-agents/vera-env.sh
set -a; . /home/tristan/dev/vera-agent/env; set +a
test -n "${VERA_POSTGRES_TEST_DSN:-}" || { echo "missing VERA_POSTGRES_TEST_DSN" >&2; exit 1; }
```

## 3. Run Full Gate Suite

Never rely on piped exit codes (`cmd | head` masks `cmd`'s failure). Redirect output to a log file and capture `$?` directly. Run every gate sequentially under `heavy.lock`:

```bash
LOCK=/home/tristan/dev/vera-agents/rc7/heavy.lock
LOG_DIR=/tmp/opencode/gates && mkdir -p "$LOG_DIR"
run_gate() {
  local name=$1; shift
  flock -o "$LOCK" "$@" > "$LOG_DIR/$name.log" 2>&1
  local rc=$?
  printf '%s rc=%d\n' "$name" "$rc"
  return "$rc"
}

run_gate gofmt          bash -c 'out=$(gofmt -l .); printf "%s\n" "$out"; test -z "$out"'
run_gate govet          go vet ./...
run_gate gobuild        go build ./...
run_gate tag-matrix     scripts/ci-tag-matrix.sh
run_gate no-comments    scripts/check-no-comments.sh
run_gate agent-docs     scripts/check-agent-docs.sh
run_gate wails-md5      scripts/check-wails-md5.sh
run_gate frontend-build npm --prefix frontend run build
run_gate vitest         bash -c 'cd frontend && npx vitest run --maxWorkers=2'
run_gate agent-env-test bash scripts/agent-env.test.sh
run_gate cleanup-check  scripts/agent-env.sh cleanup --check
run_gate go-race        go test -race -count=1 -p=1 ./...
run_gate cursor-audit   node scripts/cursor-audit.mjs
```

`frontend-build` must run before `cursor-audit` so the harness inlines fresh `frontend/dist` CSS.

## 4. Layout Snapshots (Layout Changes Only)

When a change affects panel layout or spacing:

```bash
flock -o "$LOCK" scripts/ui-snapshot.sh
```

Read both the `360` and `1280` PNGs generated under `/home/tristan/dev/vera-agent/ui-snap/` before signing off.

## 5. CI Watch (Zero-Token)

Never poll CI in a loop. After pushing a PR head SHA, launch one blocking background command and end your turn to wait for wakeup:

```bash
gh pr checks <pr> --repo arcon-external/vera-app --watch --interval 20
```

If any check fails, inspect only the decisive failure lines:

```bash
gh run view <run-id> --repo arcon-external/vera-app --log-failed
```

## Completion Criterion

Every gate above exited `0` (verified via direct `$?`), `gofmt -l .` printed nothing, `VERA_POSTGRES_TEST_DSN` was exported during `go-race`, any layout change has inspected `360` and `1280` PNGs, and `scripts/agent-env.sh cleanup --check` exited `0`.
