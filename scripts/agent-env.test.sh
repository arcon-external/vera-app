#!/usr/bin/env bash
set -uo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_root/scripts/agent-env.sh"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/vera-agent-test.XXXXXX")" || exit 1

home="$tmp/home"
fake_bin="$tmp/fake-bin"
docker_state="$tmp/docker-state"
out="$tmp/stdout"
err="$tmp/stderr"
all_output="$tmp/all-output"
chrome_dir="$home/chrome-dl/chrome/linux-155.0.8059.39/chrome-linux64"

mkdir -p "$fake_bin" "$docker_state"
: > "$all_output"

cat > "$fake_bin/docker" <<'FAKE'
#!/usr/bin/env bash
set -uo pipefail
printf '%s\n' "$*" >> "${FAKE_DOCKER_CALLS:?}"
cmd="${1:-}"
shift || true

last_arg() {
  local last="" arg
  for arg in "$@"; do last="$arg"; done
  printf '%s' "$last"
}

name_from_run() {
  local prev="" arg
  for arg in "$@"; do
    if [[ "$prev" == "--name" ]]; then printf '%s' "$arg"; return 0; fi
    prev="$arg"
  done
  return 1
}

case "$cmd" in
  info)
    exit 0
    ;;
  inspect|container)
    name="$(last_arg "$@")"
    if [[ -f "$FAKE_DOCKER_STATE/$name" ]]; then printf 'true\n'; exit 0; fi
    exit 1
    ;;
  run)
    if [[ "${FAKE_DOCKER_FAIL_RUN:-0}" == "1" ]]; then
      echo "fake docker: cannot bind the requested port" >&2
      exit 1
    fi
    name="$(name_from_run "$@")" || { echo "fake docker: run without --name" >&2; exit 1; }
    touch "$FAKE_DOCKER_STATE/$name"
    printf 'fake-container-id\n'
    ;;
  start)
    touch "$FAKE_DOCKER_STATE/$(last_arg "$@")"
    ;;
  stop|rm)
    rm -f "$FAKE_DOCKER_STATE/$(last_arg "$@")"
    ;;
  exec)
    name=""
    for arg in "$@"; do
      case "$arg" in
        -*) continue ;;
        *) name="$arg"; break ;;
      esac
    done
    if [[ -z "$name" || ! -f "$FAKE_DOCKER_STATE/$name" ]]; then
      echo "fake docker: no such container: $name" >&2
      exit 1
    fi
    case " $* " in
      *" psql "*) printf '1\n' ;;
    esac
    ;;
  builder)
    exit 0
    ;;
  *)
    echo "fake docker: unsupported subcommand: $cmd $*" >&2
    exit 1
    ;;
esac
FAKE

cat > "$fake_bin/curl" <<'FAKE'
#!/usr/bin/env bash
set -uo pipefail
printf '%s\n' "$*" >> "${FAKE_CURL_CALLS:?}"
url=""
for arg in "$@"; do
  case "$arg" in
    http://*|https://*) url="$arg" ;;
  esac
done
case "$url" in
  */healthz|*/health)
    if [[ -f "${FAKE_API_RUNNING:?}" ]]; then
      printf '{"status":"ok"}\n'
      exit 0
    fi
    exit 7
    ;;
esac
echo "fake curl: unsupported URL: $*" >&2
exit 7
FAKE

cat > "$fake_bin/go" <<'FAKE'
#!/usr/bin/env bash
set -uo pipefail
printf '%s\n' "$*" >> "${FAKE_GO_CALLS:?}"
out="" prev=""
for arg in "$@"; do
  if [[ "$prev" == "-o" ]]; then out="$arg"; fi
  prev="$arg"
done
if [[ -z "$out" ]]; then
  echo "fake go: unsupported invocation: $*" >&2
  exit 1
fi
cat > "$out" <<'STUB'
#!/usr/bin/env bash
touch "${FAKE_API_RUNNING:?}"
trap 'rm -f "$FAKE_API_RUNNING"; exit 0' TERM INT
while :; do sleep 1; done
STUB
chmod +x "$out"
FAKE

cat > "$fake_bin/opencode" <<'FAKE'
#!/usr/bin/env bash
set -uo pipefail
session=""
for arg in "$@"; do
  case "$arg" in
    /api/session/*) session="${arg#/api/session/}" ;;
  esac
done
if [[ "$session" == "ses_test" && -n "${FAKE_OPENCODE_DIRECTORY:-}" ]]; then
  printf '{"data":{"directory":"%s","title":"test"}}\n' "$FAKE_OPENCODE_DIRECTORY"
  exit 0
fi
if [[ "$session" == "ses_unknown" ]]; then
  exit 1
fi
printf '{"data":{"title":"unrelated-session","directory":"/tmp/unrelated-session","location":{"directory":"/tmp/unrelated-session"}}}\n'
FAKE

chmod +x "$fake_bin/docker" "$fake_bin/curl" "$fake_bin/go" "$fake_bin/opencode"

export VERA_AGENT_HOME="$home"
original_path="$PATH"
export PATH="$fake_bin:$PATH"
export FAKE_DOCKER_STATE="$docker_state"
export FAKE_DOCKER_CALLS="$tmp/docker-calls"
export FAKE_CURL_CALLS="$tmp/curl-calls"
export FAKE_GO_CALLS="$tmp/go-calls"
export FAKE_API_RUNNING="$tmp/api-running"
: > "$FAKE_DOCKER_CALLS"
: > "$FAKE_CURL_CALLS"
: > "$FAKE_GO_CALLS"

checks=0
failures=0

pass() { checks=$((checks + 1)); printf 'ok   %s\n' "$1"; }
fail() { checks=$((checks + 1)); failures=$((failures + 1)); printf 'FAIL %s\n' "$1"; }

assert_eq() {
  local name="$1" want="$2" got="$3"
  if [[ "$want" == "$got" ]]; then pass "$name"; else fail "$name: want [$want], got [$got]"; fi
}

assert_contains() {
  local name="$1" file="$2" pattern="$3"
  if grep -qF -- "$pattern" "$file"; then pass "$name"; else fail "$name: [$pattern] not found in $file"; fi
}

assert_absent() {
  local name="$1" file="$2" pattern="$3"
  if grep -qF -- "$pattern" "$file"; then fail "$name: [$pattern] leaked into $file"; else pass "$name"; fi
}

assert_executable() {
  local name="$1" path="$2"
  if [[ -x "$path" ]]; then pass "$name"; else fail "$name: $path is not executable"; fi
}

assert_absent_path() {
  local name="$1" path="$2"
  if [[ -e "$path" ]]; then fail "$name: $path exists"; else pass "$name"; fi
}

assert_exists() {
  local name="$1" path="$2"
  if [[ -e "$path" || -L "$path" ]]; then pass "$name"; else fail "$name: $path is missing"; fi
}

assert_not_exists() {
  local name="$1" path="$2"
  if [[ -e "$path" || -L "$path" ]]; then fail "$name: $path still exists"; else pass "$name"; fi
}

assert_jq() {
  local name="$1" filter="$2"
  shift 2
  if jq -e "$@" "$filter" "$out" >/dev/null 2>&1; then pass "$name"; else fail "$name: jq filter failed: $filter"; fi
}

mode_of() {
  if stat -c %a "$1" >/dev/null 2>&1; then stat -c %a "$1"; else stat -f %Lp "$1"; fi
}

json() { jq -r "$1" "$out"; }

last_status=0
cleanup_sleep_pid=""
ocwait_pid1=""
ocwait_pid2=""
ocwait_pid3=""
run_script() {
  : > "$out"
  : > "$err"
  "$script" "$@" > "$out" 2> "$err"
  last_status=$?
  cat "$out" "$err" >> "$all_output"
}

run_script_in() {
  local dir="$1"
  shift
  : > "$out"
  : > "$err"
  (cd "$dir" && "$script" "$@") > "$out" 2> "$err"
  last_status=$?
  cat "$out" "$err" >> "$all_output"
}

cleanup() {
  local pid=""
  if [[ -f "$home/state.json" ]]; then
    pid="$(jq -r '.api_pid // empty' "$home/state.json" 2>/dev/null || true)"
  fi
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
  if [[ -n "${cleanup_sleep_pid:-}" ]]; then kill "$cleanup_sleep_pid" 2>/dev/null || true; fi
  local ocwait_pid
  for ocwait_pid in "${ocwait_pid1:-}" "${ocwait_pid2:-}" "${ocwait_pid3:-}"; do
    if [[ -n "$ocwait_pid" ]]; then kill "$ocwait_pid" 2>/dev/null || true; fi
  done
  pkill -f "$home/bin/veraserver" 2>/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT

printf '\n== status on an untouched workspace ==\n'
run_script status --json
assert_eq "status exits 0" 0 "$last_status"
assert_eq "status emits valid JSON" "true" "$(jq -e . "$out" >/dev/null 2>&1 && echo true || echo false)"
assert_eq "status reports the home" "$home" "$(json '.home')"
assert_eq "overall state is down" "down" "$(json '.state')"
assert_eq "postgres is down" "down" "$(json '.postgres.state')"
assert_eq "testdb is down" "down" "$(json '.testdb.state')"
assert_eq "api is down" "down" "$(json '.api.state')"
assert_eq "chrome is missing" "missing" "$(json '.chrome.state')"
assert_eq "wrappers are missing" "missing" "$(json '.wrappers.state')"
assert_absent_path "status created no workspace" "$home"

printf '\n== check on an untouched workspace ==\n'
run_script check --json
assert_eq "check exits 1 when the stack is down" 1 "$last_status"
assert_eq "check reports not ok" "false" "$(json '.ok')"
assert_eq "check names failed components" "true" \
  "$(jq -e '[.checks[] | select(.ok == false)] | length > 0' "$out" >/dev/null 2>&1 && echo true || echo false)"
assert_absent_path "check created no workspace" "$home"

printf '\n== up fails fast when docker run fails ==\n'
export FAKE_DOCKER_FAIL_RUN=1
start_seconds=$SECONDS
run_script up --json
elapsed=$((SECONDS - start_seconds))
unset FAKE_DOCKER_FAIL_RUN
assert_eq "up fails when docker run fails" 1 "$last_status"
if [[ "$elapsed" -lt 10 ]]; then
  pass "up fails fast (${elapsed}s)"
else
  fail "up waited ${elapsed}s for a container that never started"
fi
assert_eq "failed up writes no state file" "no" "$([[ -f "$home/state.json" ]] && echo yes || echo no)"

printf '\n== up ==\n'
mkdir -p "$chrome_dir"
printf '#!/bin/sh\nexit 0\n' > "$chrome_dir/chrome"
chmod +x "$chrome_dir/chrome"

run_script up --json
if [[ "$last_status" -ne 0 ]]; then
  printf '%s\n' "--- up failed; stderr follows ---"
  cat "$err"
fi
assert_eq "up exits 0" 0 "$last_status"
assert_eq "up reports the stack up" "up" "$(json '.state')"
assert_eq "up reports postgres up" "up" "$(json '.postgres.state')"
assert_eq "up reports testdb up" "up" "$(json '.testdb.state')"
assert_eq "status names the testdb container" "vera-agent-testdb" "$(json '.testdb.container')"
assert_eq "status names the testdb port" "55433" "$(json '.testdb.port')"
assert_eq "up reports the api up" "up" "$(json '.api.state')"
assert_eq "up reports chrome ready" "ready" "$(json '.chrome.state')"
assert_eq "up reports wrappers ready" "ready" "$(json '.wrappers.state')"
assert_eq "up wrote the state file" "yes" "$([[ -f "$home/state.json" ]] && echo yes || echo no)"
assert_eq "up wrote the env file" "yes" "$([[ -f "$home/env" ]] && echo yes || echo no)"
assert_executable "up wrote the container chrome wrapper" "$home/chrome-wrapper/chrome"
assert_executable "up wrote the pdf chrome shim" "$home/bin/google-chrome"
assert_eq "signing key is private" "600" "$(mode_of "$home/secrets/signing-key")"
assert_eq "admin password is private" "600" "$(mode_of "$home/secrets/admin-password")"
assert_eq "state file is private" "600" "$(mode_of "$home/state.json")"

assert_contains "postgres runs the pinned image" "$FAKE_DOCKER_CALLS" "postgres:18-alpine"
assert_contains "postgres binds the agent port" "$FAKE_DOCKER_CALLS" "127.0.0.1:55432:5432"
assert_contains "postgres uses the agent database" "$FAKE_DOCKER_CALLS" "POSTGRES_DB=veratest"
assert_contains "postgres uses the agent user" "$FAKE_DOCKER_CALLS" "POSTGRES_USER=vera"
assert_contains "postgres keeps a named volume" "$FAKE_DOCKER_CALLS" "source=vera-agent-pg"
assert_contains "postgres has the standard agent name" "$FAKE_DOCKER_CALLS" "--name vera-agent-postgres"
assert_contains "testdb has the standard agent name" "$FAKE_DOCKER_CALLS" "--name vera-agent-testdb"
assert_contains "testdb binds the RAM test port" "$FAKE_DOCKER_CALLS" "127.0.0.1:55433:5432"
assert_contains "testdb mounts PGDATA on tmpfs" "$FAKE_DOCKER_CALLS" "--tmpfs /var/lib/postgresql:rw,size=4g"
assert_contains "testdb disables fsync" "$FAKE_DOCKER_CALLS" "-c fsync=off"
assert_contains "testdb disables synchronous_commit" "$FAKE_DOCKER_CALLS" "-c synchronous_commit=off"
assert_contains "testdb disables full_page_writes" "$FAKE_DOCKER_CALLS" "-c full_page_writes=off"
assert_contains "env file carries the test DSN" "$home/env" \
  "VERA_POSTGRES_TEST_DSN=postgres://vera:vera@127.0.0.1:55433/veratest?sslmode=disable"
assert_eq "state file records the testdb container" "vera-agent-testdb" \
  "$(jq -r '.testdb.container' "$home/state.json")"
assert_eq "state file records the testdb port" "55433" \
  "$(jq -r '.testdb.port' "$home/state.json")"
assert_contains "up builds the server" "$FAKE_GO_CALLS" "./cmd/veraserver"

signing_key="$(cat "$home/secrets/signing-key")"
admin_password="$(cat "$home/secrets/admin-password")"
assert_absent "signing key never reaches output" "$all_output" "$signing_key"
assert_absent "admin password never reaches output" "$all_output" "$admin_password"
assert_absent "signing key is not in the state file" "$home/state.json" "$signing_key"
assert_absent "admin password is not in the state file" "$home/state.json" "$admin_password"
assert_absent "signing key is not in the env file" "$home/env" "$signing_key"
assert_absent "admin password is not in the env file" "$home/env" "$admin_password"

printf '\n== check after up ==\n'
run_script check --json
assert_eq "check exits 0 when the stack is up" 0 "$last_status"
assert_eq "check reports ok" "true" "$(json '.ok')"

printf '\n== check fails when testdb is down ==\n'
rm -f "$docker_state/vera-agent-testdb"
run_script status --json
assert_eq "status reports testdb down" "down" "$(json '.testdb.state')"
assert_eq "status reports degraded while testdb is down" "degraded" "$(json '.state')"
run_script check --json
assert_eq "check exits 1 when testdb is down" 1 "$last_status"
assert_eq "check names the failed testdb component" "true" \
  "$(jq -e '[.checks[] | select(.name == "testdb" and .ok == false)] | length == 1' "$out" >/dev/null 2>&1 && echo true || echo false)"
touch "$docker_state/vera-agent-testdb"

printf '\n== up is idempotent ==\n'
runs_before="$(grep -c '^run ' "$FAKE_DOCKER_CALLS" || true)"
run_script up --json
assert_eq "second up exits 0" 0 "$last_status"
runs_after="$(grep -c '^run ' "$FAKE_DOCKER_CALLS" || true)"
assert_eq "second up creates no second container" "$runs_before" "$runs_after"

printf '\n== up recovers a lost state file ==\n'
recovered_pid="$(json '.api.pid')"
rm -f "$home/state.json"
run_script up --json
assert_eq "up after a lost state file exits 0" 0 "$last_status"
assert_eq "up adopts the running API" "$recovered_pid" "$(json '.api.pid')"
assert_eq "up rewrites the state file" "yes" "$([[ -f "$home/state.json" ]] && echo yes || echo no)"

printf '\n== down ==\n'
api_pid="$(json '.api.pid')"
touch "$docker_state/vera-agent-decoy"
run_script down --json
assert_eq "down exits 0" 0 "$last_status"
assert_eq "down reports the stack down" "down" "$(json '.state')"
assert_eq "down removed the state file" "no" "$([[ -f "$home/state.json" ]] && echo yes || echo no)"
if kill -0 "$api_pid" 2>/dev/null; then fail "down left the API running (pid $api_pid)"; else pass "down stopped the API"; fi
assert_contains "down removed the agent container" "$FAKE_DOCKER_CALLS" "rm -f vera-agent-postgres"
assert_contains "down removed the testdb container" "$FAKE_DOCKER_CALLS" "rm -f vera-agent-testdb"
assert_eq "down removed the testdb liveness marker" "no" \
  "$([[ -f "$docker_state/vera-agent-testdb" ]] && echo yes || echo no)"
if [[ -f "$docker_state/vera-agent-decoy" ]]; then pass "down left the decoy container"; else fail "down removed the decoy container"; fi
if grep -qF 'vera-agent-decoy' "$FAKE_DOCKER_CALLS"; then fail "down touched the decoy container"; else pass "down never named the decoy"; fi

printf '\n== down is idempotent ==\n'
run_script down --json
assert_eq "second down exits 0" 0 "$last_status"
assert_eq "second down still reports down" "down" "$(json '.state')"

printf '\n== reset refuses without --yes ==\n'
run_script up --json
assert_eq "up before reset exits 0" 0 "$last_status"
old_pid="$(json '.api.pid')"
calls_before="$(wc -l < "$FAKE_DOCKER_CALLS")"
run_script reset
assert_eq "reset without --yes exits 2" 2 "$last_status"
calls_after="$(wc -l < "$FAKE_DOCKER_CALLS")"
assert_eq "reset without --yes touches nothing" "$calls_before" "$calls_after"
assert_contains "reset refusal names --yes" "$err" "--yes"

printf '\n== reset refuses before dropping when go is missing ==\n'
: > "$FAKE_DOCKER_CALLS"
no_go_bin="$tmp/no-go-bin"
mkdir -p "$no_go_bin"
for tool_dir in /usr/bin /bin; do
  if [[ -d "$tool_dir" ]]; then
    for tool_path in "$tool_dir"/*; do
      [[ -e "$tool_path" ]] || continue
      tool_name="${tool_path##*/}"
      [[ "$tool_name" == "go" ]] && continue
      [[ -e "$no_go_bin/$tool_name" ]] || ln -s "$tool_path" "$no_go_bin/$tool_name"
    done
  fi
done
mv "$fake_bin/go" "$fake_bin/go.hidden"
export PATH="$fake_bin:$no_go_bin"
run_script reset --yes
export PATH="$fake_bin:$original_path"
mv "$fake_bin/go.hidden" "$fake_bin/go"
assert_eq "reset without go exits 1" 1 "$last_status"
if grep -qF 'DROP SCHEMA' "$FAKE_DOCKER_CALLS"; then
  fail "reset without go dropped the schema"
else
  pass "reset without go dropped nothing"
fi
if grep -qF 'rm -f' "$FAKE_DOCKER_CALLS"; then
  fail "reset without go removed a container"
else
  pass "reset without go removed no container"
fi
assert_contains "reset without go names go" "$err" "go is required"

printf '\n== reset ==\n'
: > "$FAKE_DOCKER_CALLS"
run_script reset --yes --json
assert_eq "reset exits 0" 0 "$last_status"
assert_eq "reset leaves the stack up" "up" "$(json '.state')"
assert_contains "reset drops the agent schema" "$FAKE_DOCKER_CALLS" "DROP SCHEMA IF EXISTS vera CASCADE"
assert_contains "reset recreates the agent schema" "$FAKE_DOCKER_CALLS" "CREATE SCHEMA vera"
if grep -E '^(run|exec|start|stop|rm) .*vera-agent-testdb' "$FAKE_DOCKER_CALLS" >/dev/null 2>&1; then
  fail "reset touched the testdb container"
else
  pass "reset made no testdb call"
fi
new_pid="$(json '.api.pid')"
if [[ -n "$new_pid" ]]; then pass "reset reports the restarted API"; else fail "reset reports no API pid"; fi
if [[ "$old_pid" != "$new_pid" ]] && kill -0 "$old_pid" 2>/dev/null; then
  fail "reset left the old API running (pid $old_pid)"
else
  pass "reset stopped the old API"
fi

printf '\n== usage ==\n'
run_script
assert_eq "no command exits 2" 2 "$last_status"
run_script bogus
assert_eq "unknown command exits 2" 2 "$last_status"
export VERA_AGENT_PG_PORT=70000
run_script status --json
assert_eq "an out-of-range port exits 2" 2 "$last_status"
unset VERA_AGENT_PG_PORT
run_script --help
assert_eq "--help exits 0" 0 "$last_status"
for word in up down status check reset VERA_AGENT_HOME \
  VERA_AGENT_TESTDB_CONTAINER VERA_AGENT_TESTDB_PORT VERA_AGENT_TESTDB_SIZE; do
  assert_contains "--help mentions $word" "$out" "$word"
done

printf '\n== human status ==\n'
run_script status
assert_eq "human status exits 0" 0 "$last_status"
for word in postgres testdb api chrome wrappers; do
  assert_contains "human status names $word" "$out" "$word"
done

printf '\n== cleanup ==\n'

cleanup_root="$tmp/cleanup"
cleanup_origin="$cleanup_root/origin.git"
cleanup_repo="$cleanup_root/repo"
cleanup_wt_root="$cleanup_root/wt-root"
cleanup_outside="$cleanup_root/outside"
cleanup_tmp="$cleanup_root/cleanup-tmp"
shared_nm="$cleanup_root/shared-node-modules"

mkdir -p "$cleanup_root" "$cleanup_wt_root" "$cleanup_outside" \
  "$cleanup_tmp/opencode" "$shared_nm"
printf 'keep\n' > "$shared_nm/keep.txt"

git init --bare "$cleanup_origin" >/dev/null 2>&1
git -C "$cleanup_origin" config commit.gpgsign false
git -C "$cleanup_origin" config user.email "cleanup@example.com"
git -C "$cleanup_origin" config user.name "Cleanup Test"
git init -b main "$cleanup_repo" >/dev/null 2>&1
git -C "$cleanup_repo" remote add origin "$cleanup_origin" >/dev/null 2>&1
git -C "$cleanup_repo" config user.email "cleanup@example.com"
git -C "$cleanup_repo" config user.name "Cleanup Test"
git -C "$cleanup_repo" config commit.gpgsign false
printf 'frontend/node_modules\n' > "$cleanup_repo/.gitignore"
printf 'base\n' > "$cleanup_repo/base.txt"
git -C "$cleanup_repo" add .gitignore base.txt
git -C "$cleanup_repo" commit -m init >/dev/null 2>&1
git -C "$cleanup_repo" push -u origin main >/dev/null 2>&1
git -C "$cleanup_repo" fetch origin >/dev/null 2>&1

wt_gone="$cleanup_wt_root/gone-wt"
git -C "$cleanup_repo" worktree add -b gone-wt "$wt_gone" main >/dev/null 2>&1
printf 'gone\n' > "$wt_gone/gone.txt"
git -C "$wt_gone" add gone.txt
git -C "$wt_gone" commit -m "gone work" >/dev/null 2>&1
git -C "$cleanup_repo" push -u origin gone-wt >/dev/null 2>&1
git -C "$cleanup_repo" merge --ff-only gone-wt >/dev/null 2>&1
git -C "$cleanup_repo" push origin main >/dev/null 2>&1
git -C "$cleanup_repo" push origin --delete gone-wt >/dev/null 2>&1
git -C "$cleanup_repo" fetch --prune origin >/dev/null 2>&1
mkdir -p "$wt_gone/frontend"
ln -s "$shared_nm" "$wt_gone/frontend/node_modules"

wt_det_old="$cleanup_wt_root/det-old"
git -C "$cleanup_repo" worktree add --detach "$wt_det_old" main >/dev/null 2>&1

wt_det_new="$cleanup_wt_root/det-new"
git -C "$cleanup_repo" worktree add --detach "$wt_det_new" main >/dev/null 2>&1

wt_dirty="$cleanup_wt_root/dirty-wt"
git -C "$cleanup_repo" worktree add -b dirty-wt "$wt_dirty" main >/dev/null 2>&1
printf 'dirty\n' > "$wt_dirty/untracked.txt"

wt_unmerged="$cleanup_wt_root/unmerged-wt"
git -C "$cleanup_repo" worktree add -b unmerged-wt "$wt_unmerged" main >/dev/null 2>&1
printf 'branch\n' > "$wt_unmerged/branch.txt"
git -C "$wt_unmerged" add branch.txt
git -C "$wt_unmerged" commit -m "unmerged work" >/dev/null 2>&1

wt_locked="$cleanup_wt_root/locked-wt"
git -C "$cleanup_repo" worktree add -b locked-wt "$wt_locked" main >/dev/null 2>&1
git -C "$cleanup_repo" worktree lock "$wt_locked" --reason cleanup-test >/dev/null 2>&1

wt_outside="$cleanup_outside/outside-wt"
git -C "$cleanup_repo" worktree add -b outside-wt "$wt_outside" main >/dev/null 2>&1

wt_current="$cleanup_wt_root/current-wt"
git -C "$cleanup_repo" worktree add -b current-wt "$wt_current" main >/dev/null 2>&1

wt_inuse="$cleanup_wt_root/inuse-wt"
git -C "$cleanup_repo" worktree add --detach "$wt_inuse" main >/dev/null 2>&1

git -C "$cleanup_repo" branch gone-branch main >/dev/null 2>&1
git -C "$cleanup_repo" push -u origin gone-branch >/dev/null 2>&1
git -C "$cleanup_repo" push origin --delete gone-branch >/dev/null 2>&1
git -C "$cleanup_repo" fetch --prune origin >/dev/null 2>&1

gone_unmerged_wt="$cleanup_root/gone-unmerged-wt"
git -C "$cleanup_repo" worktree add -b gone-unmerged "$gone_unmerged_wt" main >/dev/null 2>&1
printf 'prototype\n' > "$gone_unmerged_wt/prototype.txt"
git -C "$gone_unmerged_wt" add prototype.txt
git -C "$gone_unmerged_wt" commit -m "unmerged prototype" >/dev/null 2>&1
git -C "$cleanup_repo" push -u origin gone-unmerged >/dev/null 2>&1
git -C "$cleanup_repo" push origin --delete gone-unmerged >/dev/null 2>&1
git -C "$cleanup_repo" fetch --prune origin >/dev/null 2>&1
git -C "$cleanup_repo" worktree remove "$gone_unmerged_wt" >/dev/null 2>&1

backdate_fixture() {
  local target="$1" gitdir=""
  gitdir="$(git -C "$target" rev-parse --absolute-git-dir 2>/dev/null || true)"
  if [[ -n "$gitdir" && -f "$gitdir/HEAD" ]]; then
    touch -d '2 hours ago' "$gitdir/HEAD"
  fi
  touch -d '2 hours ago' "$target"
}

backdate_fixture "$wt_gone"
backdate_fixture "$wt_det_old"
backdate_fixture "$wt_inuse"
backdate_fixture "$wt_unmerged"
backdate_fixture "$wt_locked"
backdate_fixture "$wt_outside"

mkdir -p "$cleanup_tmp/opencode/gates"
printf 'log\n' > "$cleanup_tmp/opencode/gates/go.log"
printf 'snap\n' > "$cleanup_tmp/opencode/snap-1"
printf 'proto\n' > "$cleanup_tmp/proto-demo"
printf 'bundle\n' > "$cleanup_tmp/vera-rc1.bundle"
printf 'recent\n' > "$cleanup_tmp/opencode/snap-new"
printf 'spec\n' > "$cleanup_tmp/opencode/spec.md"
printf '{}\n' > "$cleanup_tmp/opencode/manifest.json"
touch -d '2 hours ago' "$cleanup_tmp/opencode/gates/go.log" \
  "$cleanup_tmp/opencode/gates" \
  "$cleanup_tmp/opencode/snap-1" "$cleanup_tmp/proto-demo" \
  "$cleanup_tmp/vera-rc1.bundle" "$cleanup_tmp/opencode/spec.md" \
  "$cleanup_tmp/opencode/manifest.json"

( cd "$wt_inuse" && exec sleep 60 ) &
cleanup_sleep_pid=$!
sleep 0.2

export VERA_AGENT_CLEANUP_REPO="$cleanup_repo"
export VERA_AGENT_WORKTREE_ROOT="$cleanup_wt_root"
export VERA_AGENT_TMP_DIR="$cleanup_tmp"
export VERA_AGENT_CLEANUP_MAIN_REF=origin/main
export VERA_AGENT_CLEANUP_GRACE_SECONDS=3600
unset VERA_AGENT_CLEANUP_SKIP_DOCKER

: > "$FAKE_DOCKER_CALLS"
run_script cleanup --dry-run --json
assert_eq "cleanup --dry-run exits 0" 0 "$last_status"
assert_eq "cleanup --dry-run emits valid JSON" "true" "$(jq -e . "$out" >/dev/null 2>&1 && echo true || echo false)"
assert_eq "cleanup --dry-run reports mode" "dry-run" "$(json '.mode')"
assert_eq "cleanup --dry-run reports not clean" "false" "$(json '.clean')"
assert_jq "dry-run would remove the gone worktree" '.worktrees.would_remove | index($p) != null' --arg p "$wt_gone"
assert_jq "dry-run would remove the old detached worktree" '.worktrees.would_remove | index($p) != null' --arg p "$wt_det_old"
assert_jq "dry-run does not list the fresh detached worktree" '.worktrees.would_remove | index($p) == null' --arg p "$wt_det_new"
assert_jq "dry-run skips the fresh detached worktree as recent" '.worktrees.skipped | any(.path == $p and .reason == "recent")' --arg p "$wt_det_new"
assert_jq "dry-run skips the dirty worktree" '.worktrees.skipped | any(.path == $p and .reason == "dirty")' --arg p "$wt_dirty"
assert_jq "dry-run skips the unmerged worktree" '.worktrees.skipped | any(.path == $p and .reason == "unmerged")' --arg p "$wt_unmerged"
assert_jq "dry-run skips the locked worktree" '.worktrees.skipped | any(.path == $p and .reason == "locked")' --arg p "$wt_locked"
assert_jq "dry-run skips the outside-root worktree" '.worktrees.skipped | any(.path == $p and .reason == "outside-root")' --arg p "$wt_outside"
assert_jq "dry-run skips the in-use worktree" '.worktrees.skipped | any(.path == $p and .reason == "in-use")' --arg p "$wt_inuse"
assert_jq "dry-run lists the gone branch" '.branches.would_remove | index($p) != null' --arg p "gone-branch"
assert_jq "dry-run lists the gone worktree branch" '.branches.would_remove | index($p) != null' --arg p "gone-wt"
assert_jq "dry-run skips the unattached unmerged gone branch" '.branches.would_remove | index($p) == null' --arg p "gone-unmerged"
assert_jq "dry-run counts the skipped unmerged gone branch" '.branches.skipped_unmerged_gone >= 1'
for artifact in "$cleanup_tmp/opencode/gates" "$cleanup_tmp/opencode/snap-1" "$cleanup_tmp/proto-demo" "$cleanup_tmp/vera-rc1.bundle"; do
  assert_jq "dry-run lists stale artifact $(basename "$artifact")" '.artifacts.would_remove | index($p) != null' --arg p "$artifact"
done
assert_jq "dry-run skips the recent artifact" '.artifacts.skipped | any(.path == $p and .reason == "recent")' --arg p "$cleanup_tmp/opencode/snap-new"
assert_exists "dry-run kept the gone worktree" "$wt_gone"
assert_exists "dry-run kept the old detached worktree" "$wt_det_old"
if git -C "$cleanup_repo" show-ref --verify --quiet refs/heads/gone-branch; then pass "dry-run kept the gone branch"; else fail "dry-run removed the gone branch"; fi
assert_exists "dry-run kept the stale artifact" "$cleanup_tmp/opencode/gates"
assert_exists "dry-run kept the stale bundle" "$cleanup_tmp/vera-rc1.bundle"
if grep -qF 'builder prune' "$FAKE_DOCKER_CALLS"; then fail "dry-run called docker builder prune"; else pass "dry-run skipped docker builder prune"; fi

: > "$FAKE_DOCKER_CALLS"
run_script cleanup --check --json
assert_eq "cleanup --check exits 1 when not clean" 1 "$last_status"
assert_eq "cleanup --check reports mode" "check" "$(json '.mode')"
assert_eq "cleanup --check reports not clean" "false" "$(json '.clean')"
assert_jq "check would remove the gone worktree" '.worktrees.would_remove | index($p) != null' --arg p "$wt_gone"
assert_jq "check would remove the old detached worktree" '.worktrees.would_remove | index($p) != null' --arg p "$wt_det_old"
assert_jq "check would remove the stale artifact" '.artifacts.would_remove | index($p) != null' --arg p "$cleanup_tmp/proto-demo"
assert_jq "check lists the gone worktree branch" '.branches.would_remove | index($p) != null' --arg p "gone-wt"
assert_jq "check lists the gone branch" '.branches.would_remove | index($p) != null' --arg p "gone-branch"
assert_jq "check skips the unattached unmerged gone branch" '.branches.would_remove | index($p) == null' --arg p "gone-unmerged"
assert_jq "check counts the skipped unmerged gone branch" '.branches.skipped_unmerged_gone >= 1'
assert_exists "check kept the gone worktree" "$wt_gone"
assert_exists "check kept the stale artifact" "$cleanup_tmp/proto-demo"
if grep -qF 'builder prune' "$FAKE_DOCKER_CALLS"; then fail "check called docker builder prune"; else pass "check skipped docker builder prune"; fi

run_script_in "$wt_current" cleanup --dry-run --json
assert_eq "cleanup from inside a worktree exits 0" 0 "$last_status"
assert_jq "worktree equal to PWD is skipped as current-dir" '.worktrees.skipped | any(.path == $p and .reason == "current-dir")' --arg p "$wt_current"
assert_jq "current-dir worktree is not in would_remove" '.worktrees.would_remove | index($p) == null' --arg p "$wt_current"

: > "$FAKE_DOCKER_CALLS"
export VERA_AGENT_CLEANUP_SKIP_DOCKER=1
run_script cleanup --json
assert_eq "live cleanup with skip-docker exits 0" 0 "$last_status"
assert_eq "live cleanup reports mode" "cleanup" "$(json '.mode')"
assert_eq "live cleanup reports clean when no errors" "true" "$(json '.clean')"
assert_eq "live cleanup keeps docker prune false when skipped" "false" "$(json '.docker_builder_pruned')"
if grep -qF 'builder prune' "$FAKE_DOCKER_CALLS"; then fail "skip-docker called docker builder prune"; else pass "skip-docker skipped docker builder prune"; fi
assert_jq "live cleanup removed the gone worktree" '.worktrees.removed | index($p) != null' --arg p "$wt_gone"
assert_jq "live cleanup removed the old detached worktree" '.worktrees.removed | index($p) != null' --arg p "$wt_det_old"
assert_jq "live cleanup kept the in-use worktree skipped" '.worktrees.skipped | any(.path == $p and .reason == "in-use")' --arg p "$wt_inuse"
assert_not_exists "gone worktree directory is gone" "$wt_gone"
assert_not_exists "old detached worktree directory is gone" "$wt_det_old"
assert_exists "shared node_modules target survives" "$shared_nm/keep.txt"
assert_exists "in-use worktree remains" "$wt_inuse"
if git -C "$cleanup_repo" show-ref --verify --quiet refs/heads/gone-branch; then fail "live cleanup kept the gone branch"; else pass "live cleanup removed the gone branch"; fi
assert_jq "live cleanup removed gone branch" '.branches.removed | index($p) != null' --arg p "gone-branch"
assert_jq "live cleanup removed the gone worktree branch" '.branches.removed | index($p) != null' --arg p "gone-wt"
if git -C "$cleanup_repo" show-ref --verify --quiet refs/heads/gone-wt; then fail "live cleanup kept the gone worktree branch"; else pass "live cleanup removed the gone worktree branch ref"; fi
assert_jq "live cleanup preserved the unattached unmerged gone branch" '.branches.removed | index($p) == null' --arg p "gone-unmerged"
assert_jq "live cleanup did not list the unattached unmerged gone branch" '.branches.would_remove | index($p) == null' --arg p "gone-unmerged"
assert_jq "live cleanup counts the skipped unmerged gone branch" '.branches.skipped_unmerged_gone >= 1'
if git -C "$cleanup_repo" show-ref --verify --quiet refs/heads/gone-unmerged; then pass "live cleanup preserved the unattached unmerged gone branch ref"; else fail "live cleanup deleted the unattached unmerged gone branch ref"; fi
if git -C "$cleanup_repo" show-ref --verify --quiet refs/heads/main; then pass "live cleanup preserved main"; else fail "live cleanup deleted main"; fi
if git -C "$cleanup_repo" show-ref --verify --quiet refs/heads/unmerged-wt; then pass "live cleanup preserved the unmerged branch"; else fail "live cleanup deleted the unmerged branch"; fi
for artifact in "$cleanup_tmp/opencode/gates" "$cleanup_tmp/opencode/snap-1" "$cleanup_tmp/proto-demo" "$cleanup_tmp/vera-rc1.bundle"; do
  assert_jq "live cleanup removed artifact $(basename "$artifact")" '.artifacts.removed | index($p) != null' --arg p "$artifact"
  assert_not_exists "artifact entry is gone: $(basename "$artifact")" "$artifact"
done
assert_exists "recent allowlisted artifact remains" "$cleanup_tmp/opencode/snap-new"
assert_exists "non-allowlisted spec.md remains" "$cleanup_tmp/opencode/spec.md"
assert_exists "non-allowlisted manifest.json remains" "$cleanup_tmp/opencode/manifest.json"

if [[ -n "$cleanup_sleep_pid" ]]; then kill "$cleanup_sleep_pid" 2>/dev/null || true; fi
wait "$cleanup_sleep_pid" 2>/dev/null || true
cleanup_sleep_pid=""

unset VERA_AGENT_CLEANUP_SKIP_DOCKER
: > "$FAKE_DOCKER_CALLS"
run_script cleanup --json
assert_eq "live cleanup with docker exits 0" 0 "$last_status"
assert_eq "live cleanup reports clean" "true" "$(json '.clean')"
assert_eq "live cleanup pruned docker build cache" "true" "$(json '.docker_builder_pruned')"
assert_contains "live cleanup calls docker builder prune" "$FAKE_DOCKER_CALLS" "builder prune --filter until=24h -f"
assert_jq "live cleanup removed the previously in-use worktree" '.worktrees.removed | index($p) != null' --arg p "$wt_inuse"
assert_not_exists "in-use worktree is gone after sleep stops" "$wt_inuse"
assert_exists "shared node_modules target still survives" "$shared_nm/keep.txt"
assert_exists "spec.md still preserved" "$cleanup_tmp/opencode/spec.md"
assert_exists "manifest.json still preserved" "$cleanup_tmp/opencode/manifest.json"
assert_exists "recent artifact still preserved" "$cleanup_tmp/opencode/snap-new"

run_script cleanup --check --json
assert_eq "cleanup --check exits 0 when only kept items remain" 0 "$last_status"
assert_eq "cleanup --check reports clean" "true" "$(json '.clean')"
assert_eq "cleanup --check has no worktree candidates" "0" "$(json '.worktrees.would_remove | length')"
assert_eq "cleanup --check has no branch candidates" "0" "$(json '.branches.would_remove | length')"
assert_eq "cleanup --check has no artifact candidates" "0" "$(json '.artifacts.would_remove | length')"
assert_jq "cleanup --check still counts the preserved unmerged gone branch" '.branches.skipped_unmerged_gone >= 1'
assert_jq "cleanup --check does not list the preserved unmerged gone branch" '.branches.would_remove | index($p) == null' --arg p "gone-unmerged"
if git -C "$cleanup_repo" show-ref --verify --quiet refs/heads/gone-unmerged; then pass "cleanup --check left the unmerged gone branch intact"; else fail "cleanup --check removed the unmerged gone branch"; fi
assert_exists "check left the recent artifact" "$cleanup_tmp/opencode/snap-new"

run_script cleanup --check
assert_eq "human cleanup --check exits 0 with a skipped unmerged gone branch" 0 "$last_status"
assert_contains "human cleanup reports skipped unmerged gone branches" "$out" "branches skipped (unmerged gone): 1"

printf '\n== cleanup --fetch ==\n'
run_script --help
assert_eq "cleanup help exits 0" 0 "$last_status"
assert_contains "cleanup help mentions --fetch" "$out" "--fetch"

run_script up --fetch
assert_eq "up --fetch exits 2" 2 "$last_status"
assert_contains "up --fetch error names --fetch" "$err" "--fetch"

f_root="$tmp/fetch"
f_origin="$f_root/origin.git"
f_repo="$f_root/repo"
f_pusher="$f_root/pusher"
f_wt_root="$f_root/wt-root"
f_tmp="$f_root/tmp"
mkdir -p "$f_root" "$f_wt_root" "$f_tmp"

git init --bare "$f_origin" >/dev/null 2>&1
git -C "$f_origin" config commit.gpgsign false
git -C "$f_origin" config user.email "fetch@example.com"
git -C "$f_origin" config user.name "Fetch Test"
git init -b main "$f_repo" >/dev/null 2>&1
git -C "$f_repo" remote add origin "$f_origin" >/dev/null 2>&1
git -C "$f_repo" config user.email "fetch@example.com"
git -C "$f_repo" config user.name "Fetch Test"
git -C "$f_repo" config commit.gpgsign false
printf 'frontend/node_modules\n' > "$f_repo/.gitignore"
printf 'base\n' > "$f_repo/base.txt"
git -C "$f_repo" add .gitignore base.txt
git -C "$f_repo" commit -m init >/dev/null 2>&1
git -C "$f_repo" push -u origin main >/dev/null 2>&1
git -C "$f_repo" fetch origin >/dev/null 2>&1

f_wt="$f_wt_root/fetch-wt"
git -C "$f_repo" worktree add -b fetch-gone "$f_wt" main >/dev/null 2>&1
printf 'fetched-content\n' > "$f_wt/fetched.txt"
git -C "$f_wt" add fetched.txt
git -C "$f_wt" commit -m "fetch change" >/dev/null 2>&1
git -C "$f_repo" push -u origin fetch-gone >/dev/null 2>&1

git clone -b main "$f_origin" "$f_pusher" >/dev/null 2>&1
git -C "$f_pusher" config user.email "fetch@example.com"
git -C "$f_pusher" config user.name "Fetch Test"
git -C "$f_pusher" config commit.gpgsign false
printf 'fetched-content\n' > "$f_pusher/fetched.txt"
git -C "$f_pusher" add fetched.txt
git -C "$f_pusher" commit -m "squash fetch-gone" >/dev/null 2>&1
git -C "$f_pusher" push origin main >/dev/null 2>&1
git -C "$f_pusher" push origin --delete fetch-gone >/dev/null 2>&1

export VERA_AGENT_CLEANUP_REPO="$f_repo"
export VERA_AGENT_WORKTREE_ROOT="$f_wt_root"
export VERA_AGENT_TMP_DIR="$f_tmp"
export VERA_AGENT_CLEANUP_MAIN_REF=origin/main
export VERA_AGENT_CLEANUP_GRACE_SECONDS=3600
export VERA_AGENT_CLEANUP_SKIP_DOCKER=1

run_script cleanup --fetch --json
assert_eq "cleanup --fetch exits 0" 0 "$last_status"
assert_eq "cleanup --fetch emits valid JSON" "true" "$(jq -e . "$out" >/dev/null 2>&1 && echo true || echo false)"
assert_eq "cleanup --fetch reports clean" "true" "$(json '.clean')"
assert_jq "cleanup --fetch removed the fetched gone worktree" '.worktrees.removed | index($p) != null' --arg p "$f_wt"
assert_jq "cleanup --fetch removed the fetched gone branch" '.branches.removed | index($p) != null' --arg p "fetch-gone"
assert_not_exists "cleanup --fetch removed the fetched worktree directory" "$f_wt"
if git -C "$f_repo" show-ref --verify --quiet refs/heads/fetch-gone; then fail "cleanup --fetch kept the fetched gone branch ref"; else pass "cleanup --fetch removed the fetched gone branch ref"; fi

b_root="$tmp/fetch-broken"
b_repo="$b_root/repo"
b_origin="$b_root/origin.git"
b_wt_root="$b_root/wt-root"
b_tmp="$b_root/tmp"
mkdir -p "$b_root" "$b_wt_root" "$b_tmp"
git init --bare "$b_origin" >/dev/null 2>&1
git -C "$b_origin" config commit.gpgsign false
git init -b main "$b_repo" >/dev/null 2>&1
git -C "$b_repo" remote add origin "$b_origin" >/dev/null 2>&1
git -C "$b_repo" config user.email "fetch@example.com"
git -C "$b_repo" config user.name "Fetch Test"
git -C "$b_repo" config commit.gpgsign false
printf 'base\n' > "$b_repo/base.txt"
git -C "$b_repo" add base.txt
git -C "$b_repo" commit -m init >/dev/null 2>&1
git -C "$b_repo" push -u origin main >/dev/null 2>&1
git -C "$b_repo" fetch origin >/dev/null 2>&1
git -C "$b_repo" remote set-url origin "$b_root/missing-origin.git"

export VERA_AGENT_CLEANUP_REPO="$b_repo"
export VERA_AGENT_WORKTREE_ROOT="$b_wt_root"
export VERA_AGENT_TMP_DIR="$b_tmp"

run_script cleanup --fetch --json
assert_eq "cleanup --fetch with broken remote exits 1" 1 "$last_status"
assert_eq "cleanup --fetch failure emits valid JSON" "true" "$(jq -e . "$out" >/dev/null 2>&1 && echo true || echo false)"
assert_eq "cleanup --fetch failure reports not clean" "false" "$(json '.clean')"
assert_eq "cleanup --fetch failure reports error" "true" "$(jq -e '.error | type == "string" and length > 0' "$out" >/dev/null 2>&1 && echo true || echo false)"
assert_contains "cleanup --fetch failure writes stderr" "$err" "git fetch --prune origin failed"

export VERA_AGENT_CLEANUP_REPO="$cleanup_repo"
export VERA_AGENT_WORKTREE_ROOT="$cleanup_wt_root"
export VERA_AGENT_TMP_DIR="$cleanup_tmp"
export VERA_AGENT_CLEANUP_MAIN_REF=origin/main
export VERA_AGENT_CLEANUP_GRACE_SECONDS=3600
unset VERA_AGENT_CLEANUP_SKIP_DOCKER

printf '\n== cleanup squash-merged, unmerged-gone, env, artifacts, oc-wait ==\n'

h_root="$tmp/hermetic"
h_origin="$h_root/origin.git"
h_repo="$h_root/repo"
h_wt_root="$h_root/wt-root"
h_tmp="$h_root/tmp"
h_outside="$h_root/outside"
mkdir -p "$h_wt_root" "$h_tmp/opencode" "$h_outside"

git init --bare "$h_origin" >/dev/null 2>&1
git -C "$h_origin" config commit.gpgsign false
git -C "$h_origin" config user.email "hermetic@example.com"
git -C "$h_origin" config user.name "Hermetic Test"
git init -b main "$h_repo" >/dev/null 2>&1
git -C "$h_repo" remote add origin "$h_origin" >/dev/null 2>&1
git -C "$h_repo" config user.email "hermetic@example.com"
git -C "$h_repo" config user.name "Hermetic Test"
git -C "$h_repo" config commit.gpgsign false
printf 'frontend/node_modules\n.env\n.env.*\n' > "$h_repo/.gitignore"
printf 'base\n' > "$h_repo/base.txt"
git -C "$h_repo" add .gitignore base.txt
git -C "$h_repo" commit -m init >/dev/null 2>&1
git -C "$h_repo" push -u origin main >/dev/null 2>&1
git -C "$h_repo" fetch origin >/dev/null 2>&1

export VERA_AGENT_CLEANUP_REPO="$h_repo"
export VERA_AGENT_WORKTREE_ROOT="$h_wt_root"
export VERA_AGENT_TMP_DIR="$h_tmp"
export VERA_AGENT_CLEANUP_MAIN_REF=origin/main
export VERA_AGENT_CLEANUP_GRACE_SECONDS=3600
export VERA_AGENT_CLEANUP_SKIP_DOCKER=1

printf '\n== cleanup squash-merged gone worktree ==\n'
h_squash_wt="$h_wt_root/squash-wt"
git -C "$h_repo" worktree add -b h-squash-gone "$h_squash_wt" main >/dev/null 2>&1
printf 'squash-content\n' > "$h_squash_wt/squash.txt"
git -C "$h_squash_wt" add squash.txt
git -C "$h_squash_wt" commit -m "squash change" >/dev/null 2>&1
git -C "$h_repo" push -u origin h-squash-gone >/dev/null 2>&1
printf 'squash-content\n' > "$h_repo/squash.txt"
git -C "$h_repo" add squash.txt
git -C "$h_repo" commit -m "squash h-squash-gone" >/dev/null 2>&1
git -C "$h_repo" push origin main >/dev/null 2>&1
git -C "$h_repo" push origin --delete h-squash-gone >/dev/null 2>&1
git -C "$h_repo" fetch --prune origin >/dev/null 2>&1
run_script cleanup --json
assert_eq "squash live cleanup exits 0" 0 "$last_status"
assert_eq "squash live cleanup reports clean" "true" "$(json '.clean')"
assert_jq "squash live cleanup removed the gone worktree" '.worktrees.removed | index($p) != null' --arg p "$h_squash_wt"
assert_jq "squash live cleanup removed the gone branch" '.branches.removed | index($p) != null' --arg p "h-squash-gone"
assert_not_exists "squash gone worktree directory is gone" "$h_squash_wt"
if git -C "$h_repo" show-ref --verify --quiet refs/heads/h-squash-gone; then fail "squash cleanup kept the gone branch ref"; else pass "squash cleanup removed the gone branch ref"; fi

printf '\n== cleanup closed-unmerged gone worktree ==\n'
h_unmerged_wt="$h_wt_root/unmerged-gone-wt"
git -C "$h_repo" worktree add -b h-unmerged-gone "$h_unmerged_wt" main >/dev/null 2>&1
printf 'unique\n' > "$h_unmerged_wt/unique.txt"
git -C "$h_unmerged_wt" add unique.txt
git -C "$h_unmerged_wt" commit -m "unique change" >/dev/null 2>&1
git -C "$h_repo" push -u origin h-unmerged-gone >/dev/null 2>&1
git -C "$h_repo" push origin --delete h-unmerged-gone >/dev/null 2>&1
git -C "$h_repo" fetch --prune origin >/dev/null 2>&1
run_script cleanup --check --json
assert_eq "unmerged gone cleanup --check exits 0" 0 "$last_status"
assert_eq "unmerged gone cleanup --check reports clean" "true" "$(json '.clean')"
assert_jq "unmerged gone worktree skipped with unmerged-gone" '.worktrees.skipped | any(.path == $p and .reason == "unmerged-gone")' --arg p "$h_unmerged_wt"
assert_jq "unmerged gone worktree not in would_remove" '.worktrees.would_remove | index($p) == null' --arg p "$h_unmerged_wt"
assert_jq "unmerged gone branch not in would_remove" '.branches.would_remove | index($p) == null' --arg p "h-unmerged-gone"
if git -C "$h_repo" show-ref --verify --quiet refs/heads/h-unmerged-gone; then pass "unmerged gone branch preserved"; else fail "unmerged gone branch deleted"; fi
assert_exists "unmerged gone worktree preserved" "$h_unmerged_wt/unique.txt"

printf '\n== cleanup ignored env worktree ==\n'
h_env_wt="$h_wt_root/env-wt"
git -C "$h_repo" worktree add --detach "$h_env_wt" main >/dev/null 2>&1
printf 'SECRET=1\n' > "$h_env_wt/.env"
backdate_fixture "$h_env_wt"
run_script cleanup --dry-run --json
assert_eq "ignored env dry-run exits 0" 0 "$last_status"
assert_jq "ignored env worktree skipped with ignored-env" '.worktrees.skipped | any(.path == $p and .reason == "ignored-env")' --arg p "$h_env_wt"
assert_jq "ignored env worktree not in would_remove" '.worktrees.would_remove | index($p) == null' --arg p "$h_env_wt"
run_script cleanup --json
assert_eq "ignored env live cleanup exits 0" 0 "$last_status"
assert_jq "ignored env live cleanup skipped the worktree" '.worktrees.skipped | any(.path == $p and .reason == "ignored-env")' --arg p "$h_env_wt"
assert_exists "ignored env worktree remains" "$h_env_wt"
assert_exists "ignored env file remains" "$h_env_wt/.env"

printf '\n== cleanup artifact descendant mtime ==\n'
h_gates_old="$h_tmp/opencode/gates-old"
mkdir -p "$h_gates_old"
printf 'fresh child\n' > "$h_gates_old/fresh.log"
touch -d '2 hours ago' "$h_gates_old"
run_script cleanup --dry-run --json
assert_eq "artifact fresh child dry-run exits 0" 0 "$last_status"
assert_jq "artifact with fresh child skipped recent" '.artifacts.skipped | any(.path == $p and .reason == "recent")' --arg p "$h_gates_old"
assert_jq "artifact with fresh child not in would_remove" '.artifacts.would_remove | index($p) == null' --arg p "$h_gates_old"

printf '\n== cleanup artifact symlink ==\n'
printf 'keep\n' > "$h_outside/keep.txt"
h_snap_link="$h_tmp/opencode/snap-link"
ln -s "$h_outside" "$h_snap_link"
touch -h -d '2 hours ago' "$h_snap_link"
run_script cleanup --json
assert_eq "artifact symlink live cleanup exits 0" 0 "$last_status"
assert_jq "artifact symlink removed" '.artifacts.removed | index($p) != null' --arg p "$h_snap_link"
assert_not_exists "artifact symlink is gone" "$h_snap_link"
assert_exists "artifact symlink target survives" "$h_outside/keep.txt"

printf '\n== cleanup oc-wait manifest protection ==\n'
h_wait_det="$h_wt_root/wait-det"
git -C "$h_repo" worktree add --detach "$h_wait_det" main >/dev/null 2>&1
backdate_fixture "$h_wait_det"
h_manifest="$h_root/manifest.json"
printf '[{"worktree":"%s"}]\n' "$h_wait_det" > "$h_manifest"
python3 -c 'import time; time.sleep(60)' oc-wait.py --manifest "$h_manifest" &
ocwait_pid1=$!
sleep 0.2
run_script cleanup --dry-run --json
assert_eq "oc-wait manifest dry-run exits 0" 0 "$last_status"
assert_jq "oc-wait manifest target skipped in-use" '.worktrees.skipped | any(.path == $p and .reason == "in-use")' --arg p "$h_wait_det"
assert_jq "oc-wait manifest target not in would_remove" '.worktrees.would_remove | index($p) == null' --arg p "$h_wait_det"
kill "$ocwait_pid1" 2>/dev/null || true
wait "$ocwait_pid1" 2>/dev/null || true
ocwait_pid1=""

printf '\n== cleanup oc-wait wait-only session protection ==\n'
h_wait_ses="$h_wt_root/wait-ses"
git -C "$h_repo" worktree add --detach "$h_wait_ses" main >/dev/null 2>&1
backdate_fixture "$h_wait_ses"
python3 -c 'import time; time.sleep(60)' oc-wait.py --wait-only ses_test &
ocwait_pid2=$!
sleep 0.2
export FAKE_OPENCODE_DIRECTORY="$h_wait_ses"
run_script cleanup --dry-run --json
unset FAKE_OPENCODE_DIRECTORY
assert_eq "oc-wait session dry-run exits 0" 0 "$last_status"
assert_jq "oc-wait session target skipped in-use" '.worktrees.skipped | any(.path == $p and .reason == "in-use")' --arg p "$h_wait_ses"
assert_jq "oc-wait session target not in would_remove" '.worktrees.would_remove | index($p) == null' --arg p "$h_wait_ses"
kill "$ocwait_pid2" 2>/dev/null || true
wait "$ocwait_pid2" 2>/dev/null || true
ocwait_pid2=""

printf '\n== cleanup oc-wait unresolved session fail-safe ==\n'
h_unres_det="$h_wt_root/unres-det"
git -C "$h_repo" worktree add --detach "$h_unres_det" main >/dev/null 2>&1
backdate_fixture "$h_unres_det"
h_unres_named="$h_wt_root/unres-named"
git -C "$h_repo" worktree add -b h-unres-gone "$h_unres_named" main >/dev/null 2>&1
printf 'unres-content\n' > "$h_unres_named/unres.txt"
git -C "$h_unres_named" add unres.txt
git -C "$h_unres_named" commit -m "unres change" >/dev/null 2>&1
git -C "$h_repo" push -u origin h-unres-gone >/dev/null 2>&1
printf 'unres-content\n' > "$h_repo/unres.txt"
git -C "$h_repo" add unres.txt
git -C "$h_repo" commit -m "squash h-unres-gone" >/dev/null 2>&1
git -C "$h_repo" push origin main >/dev/null 2>&1
git -C "$h_repo" push origin --delete h-unres-gone >/dev/null 2>&1
git -C "$h_repo" fetch --prune origin >/dev/null 2>&1
python3 -c 'import time; time.sleep(60)' oc-wait.py --wait-only ses_unknown &
ocwait_pid3=$!
sleep 0.2
run_script cleanup --dry-run --json
assert_eq "oc-wait unresolved dry-run exits 0" 0 "$last_status"
assert_jq "unresolved session skips detached worktree in-use" '.worktrees.skipped | any(.path == $p and .reason == "in-use")' --arg p "$h_unres_det"
assert_jq "unresolved session skips named gone worktree in-use" '.worktrees.skipped | any(.path == $p and .reason == "in-use")' --arg p "$h_unres_named"
assert_jq "unresolved session leaves detached out of would_remove" '.worktrees.would_remove | index($p) == null' --arg p "$h_unres_det"
assert_jq "unresolved session leaves named out of would_remove" '.worktrees.would_remove | index($p) == null' --arg p "$h_unres_named"
kill "$ocwait_pid3" 2>/dev/null || true
wait "$ocwait_pid3" 2>/dev/null || true
ocwait_pid3=""

printf '\n== cleanup explicit missing main ref ==\n'
export VERA_AGENT_CLEANUP_MAIN_REF=refs/does/not/exist
run_script cleanup --dry-run --json
unset VERA_AGENT_CLEANUP_MAIN_REF
assert_eq "explicit missing main ref exits 1" 1 "$last_status"
assert_eq "explicit missing main ref emits valid JSON" "true" "$(jq -e . "$out" >/dev/null 2>&1 && echo true || echo false)"
assert_eq "explicit missing main ref reports not clean" "false" "$(json '.clean')"
assert_eq "explicit missing main ref reports error" "true" "$(jq -e '.error | type == "string" and length > 0' "$out" >/dev/null 2>&1 && echo true || echo false)"

export VERA_AGENT_CLEANUP_REPO="$cleanup_repo"
export VERA_AGENT_WORKTREE_ROOT="$cleanup_wt_root"
export VERA_AGENT_TMP_DIR="$cleanup_tmp"
export VERA_AGENT_CLEANUP_MAIN_REF=origin/main
export VERA_AGENT_CLEANUP_GRACE_SECONDS=3600
unset VERA_AGENT_CLEANUP_SKIP_DOCKER

run_script --help
assert_eq "cleanup --help exits 0" 0 "$last_status"
for word in cleanup --dry-run --check VERA_AGENT_WORKTREE_ROOT VERA_AGENT_TMP_DIR VERA_AGENT_CLEANUP_MAIN_REF VERA_AGENT_CLEANUP_GRACE_SECONDS VERA_AGENT_CLEANUP_SKIP_DOCKER; do
  assert_contains "cleanup help mentions $word" "$out" "$word"
done

run_script up --dry-run
assert_eq "up --dry-run exits 2" 2 "$last_status"
run_script status --check
assert_eq "status --check exits 2" 2 "$last_status"
run_script cleanup --dry-run --check
assert_eq "cleanup --dry-run --check exits 2" 2 "$last_status"

export VERA_AGENT_CLEANUP_GRACE_SECONDS=abc
run_script cleanup --dry-run --json
assert_eq "cleanup rejects non-integer grace seconds" 2 "$last_status"
assert_contains "invalid grace error names the variable" "$err" "VERA_AGENT_CLEANUP_GRACE_SECONDS"
export VERA_AGENT_CLEANUP_GRACE_SECONDS=3600

printf '\n%d checks, %d failures\n' "$checks" "$failures"
if [[ "$failures" -ne 0 ]]; then
  exit 1
fi
exit 0
