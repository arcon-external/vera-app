#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
usage: scripts/agent-env.sh <command> [options]

Commands:
  up              Start the agent Postgres, the RAM test Postgres, the dev API
                  and the Chrome/PDF wrappers, then write the state file.
  down            Stop only the API and containers this workspace started.
  status          Print every component and its health. Exit 0.
  check           Verify the stack without side effects. Exit 1 when unhealthy.
  reset --yes     Drop and recreate the agent schema, then restart the API.
  cleanup [--dry-run|--check] [--fetch]
                  Remove obsolete merged worktrees, stale gone branches, stale
                  ephemeral artifacts, and prune the Docker build cache.

Options:
  --json          Machine-readable output on stdout.
  --yes           Required by reset; the reset is destructive.
  --dry-run       cleanup only: report what would be removed without changes.
  --check         cleanup only: report without changes; exit 1 when not clean.
  --fetch         cleanup only: fetch --prune origin before scanning.
  -h, --help      Print this help.

Environment:
  VERA_AGENT_HOME             Workspace directory (default ~/dev/vera-agent).
  VERA_AGENT_PG_PORT          Host port for the agent Postgres (default 55432).
  VERA_AGENT_TESTDB_PORT      Host port for the RAM test Postgres (default 55433).
  VERA_AGENT_TESTDB_CONTAINER Test Postgres container (default vera-agent-testdb).
  VERA_AGENT_TESTDB_SIZE      Test Postgres tmpfs size (default 4g).
  VERA_AGENT_API_PORT         Host port for the dev API (default 8081).
  VERA_AGENT_PG_IMAGE         Postgres image (default postgres:18-alpine).
  VERA_AGENT_CHROME_DIR       Unpacked chrome-linux64 directory.
  VERA_AGENT_WORKTREE_ROOT    Worktree root for cleanup (default ~/dev/vera-wt).
  VERA_AGENT_TMP_DIR          Ephemeral artifact root for cleanup (default /tmp).
  VERA_AGENT_CLEANUP_REPO     Repository for cleanup (default repo root).
  VERA_AGENT_CLEANUP_MAIN_REF Main ref for merged checks (default origin/main).
  VERA_AGENT_CLEANUP_GRACE_SECONDS
                              Minimum age in seconds (default 3600).
  VERA_AGENT_CLEANUP_SKIP_DOCKER
                              Set to 1 to skip docker builder prune.

The dev DSN is the one in docs/local-seed.md:
  postgres://vera:vera@127.0.0.1:55432/veratest?sslmode=disable
The test DSN is written to $VERA_AGENT_HOME/env as VERA_POSTGRES_TEST_DSN.
USAGE
}

command_name=""
json=0
assume_yes=0
dry_run=0
check_mode=0
fetch_remote=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --json) json=1 ;;
    --yes|-y) assume_yes=1 ;;
    --dry-run) dry_run=1 ;;
    --check) check_mode=1 ;;
    --fetch) fetch_remote=1 ;;
    -h|--help) usage; exit 0 ;;
    up|down|status|check|reset|cleanup)
      if [[ -n "$command_name" ]]; then
        printf 'agent-env: unexpected argument %s\n' "$1" >&2
        usage >&2
        exit 2
      fi
      command_name="$1"
      ;;
    *)
      printf 'agent-env: unknown argument %s\n' "$1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

if [[ -z "$command_name" ]]; then
  usage >&2
  exit 2
fi

if [[ "$dry_run" == "1" && "$check_mode" == "1" ]]; then
  printf 'agent-env: --dry-run and --check cannot be combined\n' >&2
  usage >&2
  exit 2
fi

if [[ "$command_name" != "cleanup" ]] && [[ "$dry_run" == "1" || "$check_mode" == "1" ]]; then
  printf 'agent-env: --dry-run and --check are only valid with cleanup\n' >&2
  usage >&2
  exit 2
fi

if [[ "$command_name" != "cleanup" ]] && [[ "$fetch_remote" == "1" ]]; then
  printf 'agent-env: --fetch is only valid with cleanup\n' >&2
  usage >&2
  exit 2
fi

if ! command -v python3 >/dev/null 2>&1; then
  printf 'agent-env: python3 is required for the state file\n' >&2
  exit 1
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

home="${VERA_AGENT_HOME:-$HOME/dev/vera-agent}"
container="${VERA_AGENT_CONTAINER:-vera-agent-postgres}"
volume="${VERA_AGENT_VOLUME:-vera-agent-pg}"
image="${VERA_AGENT_PG_IMAGE:-postgres:18-alpine}"
pg_host="127.0.0.1"
pg_port="${VERA_AGENT_PG_PORT:-55432}"
testdb_container="${VERA_AGENT_TESTDB_CONTAINER:-vera-agent-testdb}"
testdb_port="${VERA_AGENT_TESTDB_PORT:-55433}"
testdb_size="${VERA_AGENT_TESTDB_SIZE:-4g}"
pg_database="veratest"
pg_user="vera"
pg_password="vera"
api_host="127.0.0.1"
api_port="${VERA_AGENT_API_PORT:-8081}"
schema="${VERA_AGENT_SCHEMA:-vera}"
chrome_dir="${VERA_AGENT_CHROME_DIR:-$home/chrome-dl/chrome/linux-155.0.8059.39/chrome-linux64}"
worktree_root="${VERA_AGENT_WORKTREE_ROOT:-$HOME/dev/vera-wt}"
cleanup_tmp_dir="${VERA_AGENT_TMP_DIR:-/tmp}"
cleanup_main_ref="${VERA_AGENT_CLEANUP_MAIN_REF:-origin/main}"
main_ref_explicit=0
if [[ -n "${VERA_AGENT_CLEANUP_MAIN_REF+x}" ]]; then
  main_ref_explicit=1
fi
cleanup_grace_seconds="${VERA_AGENT_CLEANUP_GRACE_SECONDS:-3600}"
cleanup_skip_docker="${VERA_AGENT_CLEANUP_SKIP_DOCKER:-0}"
cleanup_repo="${VERA_AGENT_CLEANUP_REPO:-$repo_root}"

state_file="$home/state.json"
env_file="$home/env"
log_file="$home/logs/api.log"
signing_key_file="$home/secrets/signing-key"
admin_password_file="$home/secrets/admin-password"
admin_email="${VERA_AGENT_ADMIN_EMAIL:-admin@vera.local}"
admin_name="${VERA_AGENT_ADMIN_NAME:-Vera Agent Admin}"
chrome_wrapper="$home/chrome-wrapper/chrome"
pdf_wrapper="$home/bin/google-chrome"
server_bin="$home/bin/veraserver"

dsn="postgres://$pg_user:$pg_password@$pg_host:$pg_port/$pg_database?sslmode=disable"
testdb_dsn="postgres://$pg_user:$pg_password@$pg_host:$testdb_port/$pg_database?sslmode=disable"
api_url="http://$api_host:$api_port"

if ! [[ "$schema" =~ ^[a-z_][a-z0-9_]*$ ]]; then
  printf 'agent-env: invalid schema %q: use lowercase letters, digits, and underscores\n' "$schema" >&2
  exit 2
fi

for port in "$pg_port" "$testdb_port" "$api_port"; do
  if ! [[ "$port" =~ ^[0-9]+$ ]] || [[ "$port" -lt 1 || "$port" -gt 65535 ]]; then
    printf 'agent-env: invalid port %q: use a number between 1 and 65535\n' "$port" >&2
    exit 2
  fi
done

if ! [[ "$cleanup_grace_seconds" =~ ^[0-9]+$ ]]; then
  printf 'agent-env: invalid VERA_AGENT_CLEANUP_GRACE_SECONDS %q: use a non-negative integer\n' "$cleanup_grace_seconds" >&2
  exit 2
fi

err() { printf 'agent-env: %s\n' "$*" >&2; }
have() { command -v "$1" >/dev/null 2>&1; }
timestamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }

pid_alive() {
  local pid="${1:-}"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}

pid_is_ours() {
  local pid="${1:-}" cmd
  pid_alive "$pid" || return 1
  cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
  [[ "$cmd" == *"$server_bin"* ]]
}

container_exists() {
  local name="${1:-$container}"
  docker inspect --format '{{.State.Running}}' "$name" >/dev/null 2>&1
}

container_running() {
  local name="${1:-$container}" value
  value="$(docker inspect --format '{{.State.Running}}' "$name" 2>/dev/null)" || return 1
  [[ "$value" == "true" ]]
}

api_health() {
  curl -fsS --max-time 2 "$api_url/healthz" >/dev/null 2>&1
}

state_value() {
  [[ -f "$state_file" ]] || return 1
  python3 -c '
import json, sys
try:
    with open(sys.argv[1], encoding="utf-8") as handle:
        data = json.load(handle)
except Exception:
    sys.exit(1)
value = data.get(sys.argv[2], "")
if value is None:
    value = ""
print(value)
' "$state_file" "$1"
}

write_state() {
  local api_pid="${1:-}" started_at="${2:-}"
  AE_HOME="$home" AE_CONTAINER="$container" AE_VOLUME="$volume" AE_IMAGE="$image" \
    AE_DSN="$dsn" AE_SCHEMA="$schema" AE_API_PID="$api_pid" AE_API_URL="$api_url" \
    AE_API_LOG="$log_file" AE_STARTED_AT="$started_at" \
    AE_TESTDB_CONTAINER="$testdb_container" AE_TESTDB_PORT="$testdb_port" \
    AE_TESTDB_SIZE="$testdb_size" AE_TESTDB_DSN="$testdb_dsn" python3 <<'PY'
import json, os

env = os.environ
state = {
    "version": 1,
    "home": env["AE_HOME"],
    "container": env["AE_CONTAINER"],
    "volume": env["AE_VOLUME"],
    "image": env["AE_IMAGE"],
    "dsn": env["AE_DSN"],
    "schema": env["AE_SCHEMA"],
    "testdb": {
        "container": env["AE_TESTDB_CONTAINER"],
        "port": int(env["AE_TESTDB_PORT"]),
        "size": env["AE_TESTDB_SIZE"],
        "dsn": env["AE_TESTDB_DSN"],
    },
    "api_pid": int(env["AE_API_PID"]) if env["AE_API_PID"] else None,
    "api_url": env["AE_API_URL"],
    "api_log": env["AE_API_LOG"],
    "started_at": env["AE_STARTED_AT"],
}
path = os.path.join(env["AE_HOME"], "state.json")
with open(path, "w", encoding="utf-8") as handle:
    json.dump(state, handle, indent=2, sort_keys=True)
    handle.write("\n")
PY
  chmod 600 "$state_file"
}

write_env_file() {
  cat > "$env_file" <<EOF
VERA_API_URL=$api_url
VERA_POSTGRES_DSN=$dsn
VERA_POSTGRES_SCHEMA=$schema
VERA_POSTGRES_TEST_DSN=$testdb_dsn
EOF
  chmod 644 "$env_file"
}

ensure_secret_file() {
  local file="$1" bytes="$2" value=""
  mkdir -p "$(dirname "$file")"
  if [[ ! -s "$file" ]]; then
    if have openssl; then
      value="$(openssl rand -base64 "$bytes")"
    else
      value="$(head -c "$bytes" /dev/urandom | base64 | tr -d '\n')"
    fi
    printf '%s\n' "$value" >"$file"
  fi
  chmod 600 "$file"
}

write_wrappers() {
  mkdir -p "$(dirname "$chrome_wrapper")" "$(dirname "$pdf_wrapper")"

  cat >"$chrome_wrapper" <<'WRAPPER'
#!/bin/sh
exec /chrome/chrome --no-sandbox "$@"
WRAPPER
  chmod +x "$chrome_wrapper"

  cat >"$pdf_wrapper" <<WRAPPER
#!/bin/sh
chrome="$chrome_dir/chrome"
if [ ! -x "\$chrome" ]; then
  echo "agent-env: Chrome not found at \$chrome" >&2
  exit 1
fi
exec "\$chrome" --no-sandbox "\$@"
WRAPPER
  chmod +x "$pdf_wrapper"
}

collect_status() {
  status_pg="down"
  if ! have docker; then
    status_pg="unknown"
  elif ! docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
    status_pg="unknown"
  elif container_running; then
    status_pg="up"
  fi

  status_testdb="down"
  if ! have docker; then
    status_testdb="unknown"
  elif ! docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
    status_testdb="unknown"
  elif container_running "$testdb_container"; then
    status_testdb="up"
  fi

  status_api_pid="$(state_value api_pid 2>/dev/null || true)"
  status_api_pid_alive="false"
  if pid_alive "$status_api_pid"; then
    status_api_pid_alive="true"
  fi

  status_api="down"
  if [[ "$status_api_pid_alive" == "true" ]] && api_health; then
    status_api="up"
  elif [[ "$status_api_pid_alive" == "true" ]]; then
    status_api="degraded"
  elif api_health; then
    status_api="foreign"
  fi

  status_chrome="missing"
  if [[ -x "$chrome_dir/chrome" ]]; then
    status_chrome="ready"
  fi

  status_wrappers="missing"
  if [[ -x "$chrome_wrapper" && -x "$pdf_wrapper" ]]; then
    status_wrappers="ready"
  fi

  status_overall="down"
  if [[ "$status_pg" == "up" && "$status_testdb" == "up" && "$status_api" == "up" &&
    "$status_wrappers" == "ready" ]]; then
    status_overall="up"
  elif [[ "$status_pg" == "up" || "$status_testdb" == "up" || "$status_api" == "up" ||
    "$status_api" == "degraded" || "$status_api" == "foreign" ]]; then
    status_overall="degraded"
  fi
}

print_status_json() {
  AE_HOME="$home" AE_OVERALL="$status_overall" AE_PG="$status_pg" \
    AE_CONTAINER="$container" AE_VOLUME="$volume" AE_IMAGE="$image" \
    AE_PG_HOST="$pg_host" AE_PG_PORT="$pg_port" AE_PG_DATABASE="$pg_database" \
    AE_PG_USER="$pg_user" AE_TESTDB="$status_testdb" \
    AE_TESTDB_CONTAINER="$testdb_container" AE_TESTDB_PORT="$testdb_port" \
    AE_TESTDB_SIZE="$testdb_size" AE_API="$status_api" AE_API_URL="$api_url" \
    AE_API_PID="$status_api_pid" AE_API_PID_ALIVE="$status_api_pid_alive" \
    AE_API_LOG="$log_file" AE_CHROME="$status_chrome" AE_CHROME_DIR="$chrome_dir" \
    AE_WRAPPERS="$status_wrappers" AE_CHROME_WRAPPER="$chrome_wrapper" \
    AE_PDF_WRAPPER="$pdf_wrapper" python3 <<'PY'
import json, os

env = os.environ
print(json.dumps({
    "home": env["AE_HOME"],
    "state": env["AE_OVERALL"],
    "postgres": {
        "state": env["AE_PG"],
        "container": env["AE_CONTAINER"],
        "volume": env["AE_VOLUME"],
        "image": env["AE_IMAGE"],
        "host": env["AE_PG_HOST"],
        "port": int(env["AE_PG_PORT"]),
        "database": env["AE_PG_DATABASE"],
        "user": env["AE_PG_USER"],
    },
    "testdb": {
        "state": env["AE_TESTDB"],
        "container": env["AE_TESTDB_CONTAINER"],
        "host": env["AE_PG_HOST"],
        "port": int(env["AE_TESTDB_PORT"]),
        "database": env["AE_PG_DATABASE"],
        "user": env["AE_PG_USER"],
        "size": env["AE_TESTDB_SIZE"],
    },
    "api": {
        "state": env["AE_API"],
        "url": env["AE_API_URL"],
        "pid": int(env["AE_API_PID"]) if env["AE_API_PID"] else None,
        "pid_alive": env["AE_API_PID_ALIVE"] == "true",
        "log": env["AE_API_LOG"],
    },
    "chrome": {
        "state": env["AE_CHROME"],
        "path": env["AE_CHROME_DIR"],
    },
    "wrappers": {
        "state": env["AE_WRAPPERS"],
        "chrome": env["AE_CHROME_WRAPPER"],
        "pdf": env["AE_PDF_WRAPPER"],
    },
}, indent=2, sort_keys=True))
PY
}

print_status_human() {
  local pid_text=""
  if [[ -n "$status_api_pid" ]]; then
    pid_text=", pid $status_api_pid"
  fi
  printf 'agent home  %s\n' "$home"
  printf 'postgres   %-9s %s (%s:%s/%s, user %s)\n' \
    "$status_pg" "$container" "$pg_host" "$pg_port" "$pg_database" "$pg_user"
  printf 'testdb     %-9s %s (%s:%s/%s, tmpfs %s, user %s)\n' \
    "$status_testdb" "$testdb_container" "$pg_host" "$testdb_port" "$pg_database" "$testdb_size" "$pg_user"
  printf 'api        %-9s %s%s\n' "$status_api" "$api_url" "$pid_text"
  printf 'chrome     %-9s %s\n' "$status_chrome" "$chrome_dir"
  printf 'wrappers   %-9s %s, %s\n' "$status_wrappers" "$chrome_wrapper" "$pdf_wrapper"
  printf 'overall    %s\n' "$status_overall"
}

build_server() {
  if ! have go; then
    err "go is required to build veraserver"
    return 1
  fi
  mkdir -p "$(dirname "$server_bin")"
  if ! (cd "$repo_root" && go build -o "$server_bin" ./cmd/veraserver); then
    err "go build ./cmd/veraserver failed"
    return 1
  fi
}

wait_for_postgres() {
  local name="$1" attempt=0
  while [[ "$attempt" -lt 60 ]]; do
    if docker exec "$name" pg_isready -U "$pg_user" -d "$pg_database" >/dev/null 2>&1; then
      return 0
    fi
    attempt=$((attempt + 1))
    sleep 1
  done
  err "postgres did not become ready within 60s (container $name)"
  return 1
}

start_postgres() {
  if ! have docker; then
    err "docker is required"
    return 1
  fi
  if ! docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
    err "the Docker daemon is not reachable"
    return 1
  fi

  if container_exists; then
    if ! container_running; then
      if ! docker start "$container" >/dev/null; then
        err "docker start failed for $container"
        return 1
      fi
    fi
  else
    if ! docker run -d \
      --name "$container" \
      --label vera-agent=postgres \
      -p "$pg_host:$pg_port:5432" \
      -e POSTGRES_USER="$pg_user" \
      -e POSTGRES_PASSWORD="$pg_password" \
      -e POSTGRES_DB="$pg_database" \
      --mount "type=volume,source=$volume,target=/var/lib/postgresql" \
      "$image" >/dev/null; then
      err "docker run failed for $container (is $pg_host:$pg_port already in use?)"
      return 1
    fi
  fi

  local recorded_pid=""
  recorded_pid="$(state_value api_pid 2>/dev/null || true)"
  write_state "$recorded_pid" "$(timestamp)"

  wait_for_postgres "$container"
}

start_testdb() {
  if ! have docker; then
    err "docker is required"
    return 1
  fi
  if ! docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
    err "the Docker daemon is not reachable"
    return 1
  fi

  if container_exists "$testdb_container"; then
    if ! container_running "$testdb_container"; then
      if ! docker start "$testdb_container" >/dev/null; then
        err "docker start failed for $testdb_container"
        return 1
      fi
    fi
  else
    if ! docker run -d \
      --name "$testdb_container" \
      --label vera-agent=testdb \
      -p "$pg_host:$testdb_port:5432" \
      -e POSTGRES_USER="$pg_user" \
      -e POSTGRES_PASSWORD="$pg_password" \
      -e POSTGRES_DB="$pg_database" \
      --tmpfs "/var/lib/postgresql:rw,size=$testdb_size" \
      "$image" \
      -c fsync=off -c synchronous_commit=off -c full_page_writes=off >/dev/null; then
      err "docker run failed for $testdb_container (is $pg_host:$testdb_port already in use?)"
      return 1
    fi
  fi

  local recorded_pid=""
  recorded_pid="$(state_value api_pid 2>/dev/null || true)"
  write_state "$recorded_pid" "$(timestamp)"

  wait_for_postgres "$testdb_container"
}

stop_api_pid() {
  local pid="${1:-}"
  pid_is_ours "$pid" || return 0
  kill "$pid" 2>/dev/null || true
  local attempt=0
  while [[ "$attempt" -lt 100 ]]; do
    pid_alive "$pid" || return 0
    attempt=$((attempt + 1))
    sleep 0.1
  done
  kill -9 "$pid" 2>/dev/null || true
  return 0
}

start_api() {
  local existing_pid=""
  existing_pid="$(state_value api_pid 2>/dev/null || true)"
  if pid_is_ours "$existing_pid" && api_health; then
    printf '%s\n' "$existing_pid"
    return 0
  fi
  if api_health; then
    local found_pid=""
    if have pgrep; then
      found_pid="$(pgrep -f "$server_bin" 2>/dev/null | head -n 1 || true)"
    fi
    if pid_is_ours "$found_pid"; then
      printf '%s\n' "$found_pid"
      return 0
    fi
    err "$api_url already answers /healthz but is not this workspace's API; stop it or set VERA_AGENT_API_PORT"
    return 1
  fi
  if pid_alive "$existing_pid"; then
    stop_api_pid "$existing_pid"
  fi

  build_server || return 1
  mkdir -p "$(dirname "$log_file")"
  printf '\n==> agent-env up %s\n' "$(timestamp)" >>"$log_file"

  (
    export VERA_API_ADDR="$api_host:$api_port"
    export VERA_POSTGRES_DSN="$dsn"
    export VERA_POSTGRES_SCHEMA="$schema"
    VERA_SIGNING_KEY="$(cat "$signing_key_file")"
    export VERA_SIGNING_KEY
    export VERA_BOOTSTRAP_ADMIN_EMAIL="$admin_email"
    export VERA_BOOTSTRAP_ADMIN_NAME="$admin_name"
    VERA_BOOTSTRAP_ADMIN_PASSWORD="$(cat "$admin_password_file")"
    export VERA_BOOTSTRAP_ADMIN_PASSWORD
    export VERA_PUBLIC_BASE_URL="$api_url"
    exec "$server_bin" --local-development
  ) >>"$log_file" 2>&1 &
  local pid=$!

  local attempt=0
  while [[ "$attempt" -lt 120 ]]; do
    if api_health; then
      if pid_alive "$pid"; then
        printf '%s\n' "$pid"
        return 0
      fi
    fi
    if ! pid_alive "$pid"; then
      err "the API exited during startup; last log lines from $log_file:"
      tail -n 20 "$log_file" >&2 || true
      return 1
    fi
    attempt=$((attempt + 1))
    sleep 1
  done
  err "the API did not answer $api_url/healthz within 120s; see $log_file"
  return 1
}

cmd_up() {
  mkdir -p "$home" "$home/logs" "$home/secrets" "$home/bin" "$home/chrome-wrapper"
  ensure_secret_file "$signing_key_file" 32
  ensure_secret_file "$admin_password_file" 24
  write_env_file
  write_wrappers

  start_postgres || return 1
  start_testdb || return 1

  local pid=""
  if ! pid="$(start_api)"; then
    err "the API did not start; the container is recorded in $state_file (run down to clean up)"
    return 1
  fi
  write_state "$pid" "$(timestamp)"

  collect_status
  if [[ "$json" == "1" ]]; then
    print_status_json
  else
    print_status_human
  fi
  if [[ "$status_chrome" != "ready" ]]; then
    err "warning: Chrome is not installed at $chrome_dir/chrome; snapshots and chromedp PDFs will not run until it is"
  fi
  if [[ "$status_overall" != "up" ]]; then
    err "the stack is not fully up"
    return 1
  fi
  return 0
}

cmd_down() {
  local stopped=0
  if [[ -f "$state_file" ]]; then
    local pid=""
    pid="$(state_value api_pid 2>/dev/null || true)"
    if pid_is_ours "$pid"; then
      stop_api_pid "$pid"
      stopped=1
    fi
    if have docker; then
      if container_exists; then
        docker rm -f "$container" >/dev/null
        stopped=1
      fi
      if container_exists "$testdb_container"; then
        docker rm -f "$testdb_container" >/dev/null
        stopped=1
      fi
      rm -f "$state_file"
    else
      err "docker is not available; keeping $state_file so a later down can remove $container"
      return 1
    fi
  fi

  collect_status
  if [[ "$json" == "1" ]]; then
    print_status_json
  else
    print_status_human
  fi
  if [[ "$stopped" == "0" ]]; then
    err "nothing to stop"
  fi
  return 0
}

cmd_status() {
  collect_status
  if [[ "$json" == "1" ]]; then
    print_status_json
  else
    print_status_human
  fi
  return 0
}

check_names=()
check_oks=()
check_details=()

add_check() {
  check_names+=("$1")
  check_oks+=("$2")
  check_details+=("$3")
}

cmd_check() {
  collect_status
  check_names=()
  check_oks=()
  check_details=()
  local ok="true"

  if have docker && docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
    add_check docker true "daemon reachable"
  else
    add_check docker false "docker is missing or the daemon is not reachable"
    ok="false"
  fi

  if [[ "$status_pg" == "up" ]]; then
    add_check postgres true "$container is running"
  else
    add_check postgres false "$container is not running"
    ok="false"
  fi

  if [[ "$status_pg" == "up" ]] &&
    docker exec "$container" pg_isready -U "$pg_user" -d "$pg_database" >/dev/null 2>&1; then
    add_check postgres-ready true "pg_isready accepted $pg_database"
  else
    add_check postgres-ready false "pg_isready did not accept $pg_database"
    ok="false"
  fi

  if [[ "$status_testdb" == "up" ]]; then
    add_check testdb true "$testdb_container is running"
  else
    add_check testdb false "$testdb_container is not running"
    ok="false"
  fi

  if [[ "$status_testdb" == "up" ]] &&
    docker exec "$testdb_container" pg_isready -U "$pg_user" -d "$pg_database" >/dev/null 2>&1; then
    add_check testdb-ready true "pg_isready accepted $pg_database on $testdb_container"
  else
    add_check testdb-ready false "pg_isready did not accept $pg_database on $testdb_container"
    ok="false"
  fi

  local schema_present=""
  if [[ "$status_pg" == "up" ]]; then
    schema_present="$(docker exec "$container" psql -U "$pg_user" -d "$pg_database" \
      -tAc "SELECT 1 FROM information_schema.schemata WHERE schema_name = '$schema'" 2>/dev/null |
      tr -d '[:space:]' || true)"
  fi
  if [[ "$schema_present" == "1" ]]; then
    add_check schema true "$schema exists in $pg_database"
  else
    add_check schema false "$schema is missing from $pg_database"
    ok="false"
  fi

  if [[ "$status_api" == "up" ]]; then
    add_check api true "$api_url/healthz answers"
  else
    add_check api false "$api_url/healthz does not answer from this workspace's API"
    ok="false"
  fi

  local state_pid=""
  state_pid="$(state_value api_pid 2>/dev/null || true)"
  if [[ -f "$state_file" ]] && pid_is_ours "$state_pid"; then
    add_check state-file true "$state_file records pid $state_pid"
  else
    add_check state-file false "$state_file is missing or does not record a live API pid"
    ok="false"
  fi

  if [[ -s "$signing_key_file" ]]; then
    add_check signing-key true "$signing_key_file"
  else
    add_check signing-key false "$signing_key_file is missing"
    ok="false"
  fi

  if [[ -s "$admin_password_file" ]]; then
    add_check admin-password true "$admin_password_file"
  else
    add_check admin-password false "$admin_password_file is missing"
    ok="false"
  fi

  if [[ -x "$chrome_dir/chrome" ]]; then
    add_check chrome true "$chrome_dir/chrome"
  else
    add_check chrome false "Chrome is missing at $chrome_dir/chrome"
    ok="false"
  fi

  if [[ -x "$chrome_wrapper" && -x "$pdf_wrapper" ]]; then
    add_check wrappers true "$chrome_wrapper, $pdf_wrapper"
  else
    add_check wrappers false "the Chrome/PDF wrappers are missing"
    ok="false"
  fi

  if [[ "$json" == "1" ]]; then
    {
      local i
      for i in "${!check_names[@]}"; do
        printf '%s\t%s\t%s\n' "${check_oks[$i]}" "${check_names[$i]}" "${check_details[$i]}"
      done
    } | AE_HOME="$home" python3 -c '
import json, os, sys
checks = []
for line in sys.stdin:
    ok, name, detail = line.rstrip("\n").split("\t", 2)
    checks.append({"name": name, "ok": ok == "true", "detail": detail})
print(json.dumps({
    "home": os.environ["AE_HOME"],
    "ok": all(check["ok"] for check in checks),
    "checks": checks,
}, indent=2))
'
  else
    local i
    for i in "${!check_names[@]}"; do
      if [[ "${check_oks[$i]}" == "true" ]]; then
        printf 'ok   %-16s %s\n' "${check_names[$i]}" "${check_details[$i]}"
      else
        printf 'FAIL %-16s %s\n' "${check_names[$i]}" "${check_details[$i]}"
      fi
    done
    printf '\n'
    if [[ "$ok" == "true" ]]; then
      printf 'stack ok: %s\n' "$home"
    else
      printf 'stack not ok: %s\n' "$home"
    fi
  fi

  [[ "$ok" == "true" ]]
}

cmd_reset() {
  if [[ "$assume_yes" != "1" ]]; then
    err "reset drops the $schema schema in $pg_database; re-run with --yes"
    return 2
  fi
  if ! have docker; then
    err "docker is required"
    return 1
  fi
  if ! container_running; then
    err "postgres is not running; run up first"
    return 1
  fi

  local pid="" was_running=0
  pid="$(state_value api_pid 2>/dev/null || true)"
  if pid_is_ours "$pid"; then
    if ! have go; then
      err "go is required to restart the API after the reset"
      return 1
    fi
    build_server || return 1
    stop_api_pid "$pid"
    was_running=1
  fi

  docker exec -i "$container" psql -q -U "$pg_user" -d "$pg_database" -v ON_ERROR_STOP=1 \
    -c "SET client_min_messages = warning" \
    -c "DROP SCHEMA IF EXISTS $schema CASCADE" >/dev/null
  docker exec -i "$container" psql -q -U "$pg_user" -d "$pg_database" -v ON_ERROR_STOP=1 \
    -c "SET client_min_messages = warning" \
    -c "CREATE SCHEMA $schema" >/dev/null

  if [[ "$was_running" == "1" ]]; then
    write_state "" "$(timestamp)"
    local new_pid=""
    if ! new_pid="$(start_api)"; then
      err "the API did not restart after the reset"
      return 1
    fi
    write_state "$new_pid" "$(timestamp)"
  fi

  collect_status
  if [[ "$json" == "1" ]]; then
    print_status_json
  else
    print_status_human
  fi
  return 0
}

cmd_cleanup() {
  local rc=0
  set +e
  AE_CLEANUP_REPO="$cleanup_repo" \
    AE_WORKTREE_ROOT="$worktree_root" \
    AE_TMP_DIR="$cleanup_tmp_dir" \
    AE_MAIN_REF="$cleanup_main_ref" \
    AE_MAIN_REF_EXPLICIT="$main_ref_explicit" \
    AE_GRACE_SECONDS="$cleanup_grace_seconds" \
    AE_SKIP_DOCKER="$cleanup_skip_docker" \
    AE_DRY_RUN="$dry_run" \
    AE_CHECK_MODE="$check_mode" \
    AE_FETCH="$fetch_remote" \
    AE_JSON="$json" \
    AE_SHELL_PID="$$" \
    python3 - <<'PY'
import glob
import json
import os
import shlex
import shutil
import signal
import stat
import subprocess
import sys
import time

env = os.environ
repo = env["AE_CLEANUP_REPO"]
worktree_root = env["AE_WORKTREE_ROOT"]
tmp_dir = env["AE_TMP_DIR"]
main_ref = env["AE_MAIN_REF"]
main_ref_explicit = env.get("AE_MAIN_REF_EXPLICIT", "0") == "1"
grace_seconds = int(env["AE_GRACE_SECONDS"])
skip_docker = env.get("AE_SKIP_DOCKER", "0") == "1"
dry_run = env.get("AE_DRY_RUN", "0") == "1"
check_mode = env.get("AE_CHECK_MODE", "0") == "1"
fetch_remote = env.get("AE_FETCH", "0") == "1"
json_output = env.get("AE_JSON", "0") == "1"
shell_pid = env.get("AE_SHELL_PID", "")

if check_mode:
    mode = "check"
elif dry_run:
    mode = "dry-run"
else:
    mode = "cleanup"

now = time.time()
errors = []


def run(args, timeout=None):
    try:
        proc = subprocess.Popen(
            args,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=True,
        )
        try:
            out, err_out = proc.communicate(timeout=timeout)
            return proc.returncode, out, err_out
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except (ProcessLookupError, OSError):
                pass
            proc.communicate()
            return 124, "", "timeout"
    except Exception as exc:
        return 1, "", str(exc)


def emit_error(message):
    print("agent-env: " + message, file=sys.stderr)


def resolve_main_sha():
    rc, out, _ = run(["git", "-C", repo, "rev-parse", "--verify", main_ref])
    if rc == 0:
        return out.strip()
    if not main_ref_explicit:
        rc, out, _ = run(["git", "-C", repo, "rev-parse", "--verify", "main"])
        if rc == 0:
            return out.strip()
    return None


if fetch_remote:
    rc, out, err_out = run(
        ["git", "-C", repo, "fetch", "--prune", "origin"], timeout=60
    )
    if rc != 0:
        msg = "git fetch --prune origin failed: " + (err_out.strip() or out.strip())
        emit_error(msg)
        if json_output:
            print(json.dumps({"mode": mode, "clean": False, "error": msg}, indent=2))
        sys.exit(1)


main_sha = resolve_main_sha()
if not main_sha:
    msg = "cannot resolve cleanup main ref " + main_ref
    emit_error(msg)
    if json_output:
        print(json.dumps({"mode": mode, "clean": False, "error": msg}, indent=2))
    sys.exit(1)


worktree_enum_failed = False


def parse_worktrees():
    global worktree_enum_failed
    rc, out, err_out = run(["git", "-C", repo, "worktree", "list", "--porcelain"])
    if rc != 0:
        errors.append(
            "git worktree list failed: " + (err_out.strip() or out.strip())
        )
        worktree_enum_failed = True
        return []
    entries = []
    current = None
    for raw in out.splitlines():
        line = raw.rstrip("\r")
        if line.strip() == "":
            if current is not None:
                entries.append(current)
                current = None
            continue
        if line.startswith("worktree "):
            if current is not None:
                entries.append(current)
            current = {
                "path": line[len("worktree "):],
                "head": None,
                "branch": None,
                "locked": False,
            }
            continue
        if current is None:
            continue
        if line.startswith("HEAD "):
            current["head"] = line[len("HEAD "):]
        elif line.startswith("branch "):
            current["branch"] = line[len("branch "):]
        elif line == "locked" or line.startswith("locked "):
            current["locked"] = True
    if current is not None:
        entries.append(current)
    return entries


def is_same_or_ancestor(candidate, path):
    return path == candidate or path.startswith(candidate + os.sep)


def is_strict_child(path, root):
    try:
        return os.path.commonpath([path, root]) == root and path != root
    except ValueError:
        return False


def args_contains_path(args, needle):
    if not needle:
        return False
    boundary = (" ", "\t", "\n", "\r", "/", "'", '"', ":")
    start = 0
    while True:
        idx = args.find(needle, start)
        if idx < 0:
            return False
        end = idx + len(needle)
        if end >= len(args) or args[end] in boundary:
            return True
        start = idx + 1


cwd_real = os.path.realpath(os.getcwd())
wt_root_real = os.path.realpath(worktree_root)
worktree_entries = parse_worktrees()
main_wt_path = worktree_entries[0]["path"] if worktree_entries else repo
protected_real = {
    os.path.realpath(repo),
    os.path.realpath(os.path.expanduser("~/dev/vera-app")),
    os.path.realpath(os.path.expanduser("~/dev/vera-app-rc3")),
    os.path.realpath(main_wt_path),
}

excluded_pids = {os.getpid(), os.getppid()}
if shell_pid.strip().isdigit():
    excluded_pids.add(int(shell_pid.strip()))

proc_available = os.path.isdir("/proc")
proc_cwds = {}
if proc_available:
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        pid = int(name)
        if pid in excluded_pids:
            continue
        try:
            proc_cwds[pid] = os.readlink(os.path.join("/proc", name, "cwd"))
        except OSError:
            continue

ps_entries = []
ps_available = False
if shutil.which("ps"):
    rc, out, _ = run(["ps", "-eo", "pid=,args="])
    if rc == 0:
        ps_available = True
        for raw in out.splitlines():
            line = raw.strip()
            if not line:
                continue
            parts = line.split(None, 1)
            if len(parts) < 2 or not parts[0].isdigit():
                continue
            pid = int(parts[0])
            if pid in excluded_pids:
                continue
            ps_entries.append((pid, parts[1]))

if not ps_available and proc_available:
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        pid = int(name)
        if pid in excluded_pids:
            continue
        try:
            with open(os.path.join("/proc", name, "cmdline"), "rb") as handle:
                raw = handle.read()
        except OSError:
            continue
        ps_available = True
        args_text = " ".join(
            part.decode("utf-8", errors="replace")
            for part in raw.split(b"\x00")
            if part
        )
        ps_entries.append((pid, args_text))

oc_wait_invocations = []
for pid, args in ps_entries:
    if "oc-wait.py" in args:
        oc_wait_invocations.append((pid, args))


def parse_oc_wait_args(args):
    try:
        tokens = shlex.split(args)
    except Exception:
        tokens = args.split()
    manifest = None
    wait_only = []
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok == "--manifest" and i + 1 < len(tokens):
            manifest = tokens[i + 1]
            i += 2
            continue
        if tok.startswith("--manifest="):
            manifest = tok.split("=", 1)[1]
            i += 1
            continue
        if tok == "--wait-only":
            i += 1
            while i < len(tokens) and not tokens[i].startswith("--"):
                wait_only.append(tokens[i])
                i += 1
            continue
        if tok.startswith("--wait-only="):
            value = tok.split("=", 1)[1]
            if value:
                wait_only.extend(value.split(","))
            i += 1
            continue
        i += 1
    return manifest, wait_only


parsed_oc_wait = []
for proc_pid, args in oc_wait_invocations:
    manifest_arg, wait_sids = parse_oc_wait_args(args)
    parsed_oc_wait.append(
        (
            proc_pid,
            manifest_arg,
            wait_sids,
            manifest_arg is not None or len(wait_sids) > 0,
        )
    )

manifest_cache = {}


def load_manifest_worktrees(path, proc_pid=None):
    expanded = os.path.expanduser(path)
    if not os.path.isabs(expanded) and proc_pid is not None:
        base = proc_cwds.get(proc_pid)
        if not base:
            try:
                base = os.readlink(f"/proc/{proc_pid}/cwd")
            except OSError:
                base = None
        if base:
            expanded = os.path.join(base, expanded)
    resolved = os.path.realpath(expanded)
    if resolved in manifest_cache:
        return manifest_cache[resolved]
    result = None
    try:
        st = os.stat(resolved)
        if stat.S_ISREG(st.st_mode) and st.st_size <= 1048576:
            with open(resolved, "r", encoding="utf-8") as handle:
                data = json.load(handle)
            if isinstance(data, list):
                result = set()
                for entry in data:
                    if isinstance(entry, dict):
                        for key in ("worktree", "directory"):
                            value = entry.get(key)
                            if isinstance(value, str) and value:
                                result.add(
                                    os.path.realpath(os.path.expanduser(value))
                                )
    except Exception:
        result = None
    manifest_cache[resolved] = result
    return result


session_cache = {}


def query_session(sid):
    if sid in session_cache:
        return session_cache[sid]
    info = None
    opencode_bin = shutil.which("opencode")
    if not opencode_bin:
        fallback = os.path.expanduser("~/.opencode/bin/opencode")
        if os.path.isfile(fallback) and os.access(fallback, os.X_OK):
            opencode_bin = fallback
    if opencode_bin:
        rc, out, _ = run([opencode_bin, "api", "GET", "/api/session/" + sid], timeout=5)
        if rc == 0:
            try:
                payload = json.loads(out)
            except Exception:
                payload = None
            if isinstance(payload, dict):
                data = payload.get("data", payload)
                if isinstance(data, dict):
                    directory = data.get("directory")
                    if not isinstance(directory, str) or not directory:
                        loc = data.get("location")
                        if isinstance(loc, dict) and isinstance(loc.get("directory"), str):
                            directory = loc.get("directory")
                        else:
                            directory = None
                    title = data.get("title") if isinstance(data.get("title"), str) else None
                    info = {"directory": directory, "title": title}
    session_cache[sid] = info
    return info


def worktree_in_use(wt, wt_real):
    if not proc_available and not ps_available:
        return False, True
    for cwd in proc_cwds.values():
        cwd_real_value = os.path.realpath(cwd)
        if is_same_or_ancestor(wt_real, cwd_real_value):
            return True, False
    needles = {wt, wt_real}
    for _, args in ps_entries:
        for needle in needles:
            if args_contains_path(args, needle):
                return True, False
    unresolved = False
    basename = os.path.basename(wt_real)
    for proc_pid, manifest_arg, wait_sids, known in parsed_oc_wait:
        if not known:
            unresolved = True
            continue
        if manifest_arg is not None:
            manifest_paths = load_manifest_worktrees(manifest_arg, proc_pid)
            if manifest_paths is None:
                unresolved = True
            elif wt_real in manifest_paths:
                return True, False
        if wait_sids:
            for sid in wait_sids:
                info = query_session(sid)
                if info is None:
                    unresolved = True
                    continue
                directory = info.get("directory")
                title = info.get("title")
                directory_present = isinstance(directory, str) and bool(directory)
                if directory_present:
                    if os.path.realpath(os.path.expanduser(directory)) == wt_real:
                        return True, False
                if title and basename and basename in title:
                    return True, False
                if not directory_present:
                    unresolved = True
    return False, unresolved


def worktree_age(wt):
    latest = None
    try:
        latest = os.path.getmtime(wt)
    except OSError:
        latest = None
    rc, out, _ = run(["git", "-C", wt, "rev-parse", "--absolute-git-dir"])
    gitdir = out.strip() if rc == 0 and out.strip() else None
    if not gitdir:
        rc, out, _ = run(["git", "-C", wt, "rev-parse", "--git-dir"])
        if rc == 0 and out.strip():
            gitdir = out.strip()
            if not os.path.isabs(gitdir):
                gitdir = os.path.join(wt, gitdir)
    if gitdir:
        try:
            head_mtime = os.path.getmtime(os.path.join(gitdir, "HEAD"))
            if latest is None or head_mtime > latest:
                latest = head_mtime
        except OSError:
            pass
    if latest is None:
        return 0.0
    return max(0.0, now - latest)


def upstream_gone(branch_short):
    rc, out, _ = run(
        [
            "git",
            "-C",
            repo,
            "for-each-ref",
            "--format=%(upstream:track)",
            "refs/heads/" + branch_short,
        ]
    )
    return rc == 0 and out.strip() == "[gone]"


def is_ancestor(head_sha, main_sha_value):
    if not head_sha:
        return False
    rc, _, _ = run(
        ["git", "-C", repo, "merge-base", "--is-ancestor", head_sha, main_sha_value]
    )
    return rc == 0


def is_squash_merged(head_sha, main_sha_value):
    if not head_sha or not main_sha_value:
        return False
    rc, out, _ = run(["git", "-C", repo, "merge-base", main_sha_value, head_sha])
    if rc != 0 or not out.strip():
        return False
    base = out.strip()
    rc, out, _ = run(["git", "-C", repo, "rev-parse", head_sha + "^{tree}"])
    if rc != 0 or not out.strip():
        return False
    tree = out.strip()
    rc, out, _ = run(
        [
            "git",
            "-C",
            repo,
            "commit-tree",
            tree,
            "-p",
            base,
            "-m",
            "squash-check",
        ]
    )
    if rc != 0 or not out.strip():
        return False
    tmp_commit = out.strip()
    rc, out, _ = run(["git", "-C", repo, "cherry", main_sha_value, tmp_commit])
    return rc == 0 and any(line.startswith("- ") for line in out.splitlines())


def artifact_latest_mtime(path):
    latest = os.lstat(path).st_mtime
    if not os.path.islink(path) and os.path.isdir(path):
        for root, dirs, files in os.walk(path, followlinks=False):
            for name in dirs + files:
                try:
                    mtime = os.lstat(os.path.join(root, name)).st_mtime
                except OSError:
                    continue
                if mtime > latest:
                    latest = mtime
    return latest


def has_ignored_env(wt):
    try:
        names = os.listdir(wt)
    except OSError:
        return False
    for name in names:
        if not (name == ".env" or name.startswith(".env.")):
            continue
        if name == ".env.example":
            continue
        full = os.path.join(wt, name)
        try:
            st = os.lstat(full)
        except OSError:
            continue
        if not (stat.S_ISREG(st.st_mode) or stat.S_ISLNK(st.st_mode)):
            continue
        rc, _, _ = run(["git", "-C", wt, "ls-files", "--error-unmatch", name])
        if rc != 0:
            return True
    return False


worktrees_result = {"removed": [], "would_remove": [], "skipped": []}
removed_wt_gone_branches = set()

for idx, entry in enumerate(worktree_entries):
    wt = entry["path"]
    if idx == 0:
        continue
    wt_real = os.path.realpath(wt)
    if is_same_or_ancestor(wt_real, cwd_real):
        worktrees_result["skipped"].append({"path": wt, "reason": "current-dir"})
        continue
    if wt_real in protected_real:
        worktrees_result["skipped"].append({"path": wt, "reason": "protected"})
        continue
    if not is_strict_child(wt_real, wt_root_real):
        worktrees_result["skipped"].append({"path": wt, "reason": "outside-root"})
        continue
    if entry["locked"]:
        worktrees_result["skipped"].append({"path": wt, "reason": "locked"})
        continue
    if not os.path.exists(wt):
        continue
    rc, status_out, _ = run(["git", "-C", wt, "status", "--porcelain"])
    if rc != 0 or status_out.strip():
        worktrees_result["skipped"].append({"path": wt, "reason": "dirty"})
        continue
    if has_ignored_env(wt):
        worktrees_result["skipped"].append({"path": wt, "reason": "ignored-env"})
        continue
    branch_ref = entry["branch"]
    is_named = bool(branch_ref and branch_ref.startswith("refs/heads/"))
    in_use, unresolved = worktree_in_use(wt, wt_real)
    if in_use:
        worktrees_result["skipped"].append({"path": wt, "reason": "in-use"})
        continue
    if unresolved:
        worktrees_result["skipped"].append({"path": wt, "reason": "in-use"})
        continue
    head_sha = entry["head"]
    if not head_sha:
        rc, out, _ = run(["git", "-C", wt, "rev-parse", "HEAD"])
        if rc == 0:
            head_sha = out.strip()
    gone_branch_name = None
    if is_named:
        branch_short = branch_ref[len("refs/heads/"):]
        if upstream_gone(branch_short):
            if is_ancestor(head_sha, main_sha) or is_squash_merged(
                head_sha, main_sha
            ):
                eligible = True
                gone_branch_name = branch_short
            else:
                worktrees_result["skipped"].append(
                    {"path": wt, "reason": "unmerged-gone"}
                )
                continue
        elif is_ancestor(head_sha, main_sha):
            if worktree_age(wt) >= grace_seconds:
                eligible = True
            else:
                worktrees_result["skipped"].append({"path": wt, "reason": "recent"})
                continue
        else:
            worktrees_result["skipped"].append({"path": wt, "reason": "unmerged"})
            continue
    else:
        if is_ancestor(head_sha, main_sha):
            if worktree_age(wt) >= grace_seconds:
                eligible = True
            else:
                worktrees_result["skipped"].append({"path": wt, "reason": "recent"})
                continue
        else:
            worktrees_result["skipped"].append({"path": wt, "reason": "unmerged"})
            continue
    if dry_run or check_mode:
        worktrees_result["would_remove"].append(wt)
        if gone_branch_name:
            removed_wt_gone_branches.add(gone_branch_name)
        continue
    node_modules = os.path.join(wt, "frontend", "node_modules")
    if os.path.islink(node_modules):
        try:
            os.unlink(node_modules)
        except OSError as exc:
            errors.append("failed to unlink " + node_modules + ": " + str(exc))
            worktrees_result["skipped"].append({"path": wt, "reason": "remove-failed"})
            continue
    rc, out, err_out = run(["git", "-C", repo, "worktree", "remove", wt])
    if rc == 0:
        worktrees_result["removed"].append(wt)
        if gone_branch_name:
            removed_wt_gone_branches.add(gone_branch_name)
    else:
        errors.append(
            "git worktree remove failed for "
            + wt
            + ": "
            + (err_out.strip() or out.strip())
        )
        worktrees_result["skipped"].append({"path": wt, "reason": "remove-failed"})

if not dry_run and not check_mode:
    rc, _, err_out = run(["git", "-C", repo, "worktree", "prune"])
    if rc != 0:
        errors.append("git worktree prune failed: " + err_out.strip())


def checkout_branches_excluding(excluded_paths):
    rc, out, _ = run(["git", "-C", repo, "worktree", "list", "--porcelain"])
    if rc != 0:
        return set()
    result = set()
    current_path = None
    for raw in out.splitlines():
        line = raw.rstrip("\r")
        if line.startswith("worktree "):
            current_path = line[len("worktree "):]
        elif line.startswith("branch "):
            if current_path in excluded_paths:
                continue
            ref = line[len("branch "):]
            if ref.startswith("refs/heads/"):
                result.add(ref[len("refs/heads/"):])
    return result


removed_paths = set(worktrees_result["removed"]) | set(worktrees_result["would_remove"])
blocked_branches = checkout_branches_excluding(removed_paths)
branches_result = {"removed": [], "would_remove": [], "skipped_unmerged_gone": 0}
rc, out, err_out = run(
    [
        "git",
        "-C",
        repo,
        "for-each-ref",
        "--format=%(refname:short)\t%(upstream:track)\t%(objectname)",
        "refs/heads",
    ]
)
if rc != 0:
    errors.append(
        "git for-each-ref failed: " + (err_out.strip() or out.strip())
    )
else:
    for raw in out.splitlines():
        if not raw.strip():
            continue
        parts = raw.split("\t")
        name = parts[0].strip() if len(parts) > 0 else ""
        track = parts[1].strip() if len(parts) > 1 else ""
        branch_sha = parts[2].strip() if len(parts) > 2 else ""
        if not name or name in ("main", "master"):
            continue
        if name in blocked_branches:
            continue
        if track != "[gone]":
            continue
        if is_ancestor(branch_sha, main_sha):
            if dry_run or check_mode:
                branches_result["would_remove"].append(name)
            else:
                rc_branch, out_branch, err_branch = run(
                    ["git", "-C", repo, "branch", "-d", name]
                )
                if rc_branch == 0:
                    branches_result["removed"].append(name)
                else:
                    errors.append(
                        "git branch -d failed for "
                        + name
                        + ": "
                        + (err_branch.strip() or out_branch.strip())
                    )
        elif name in removed_wt_gone_branches and is_squash_merged(
            branch_sha, main_sha
        ):
            if dry_run or check_mode:
                branches_result["would_remove"].append(name)
            else:
                rc_branch, out_branch, err_branch = run(
                    ["git", "-C", repo, "branch", "-D", name]
                )
                if rc_branch == 0:
                    branches_result["removed"].append(name)
                else:
                    errors.append(
                        "git branch -D failed for "
                        + name
                        + ": "
                        + (err_branch.strip() or out_branch.strip())
                    )
        else:
            branches_result["skipped_unmerged_gone"] += 1

artifacts_result = {"removed": [], "would_remove": [], "skipped": []}
tmp_real = os.path.realpath(tmp_dir)
if os.path.isdir(tmp_real):
    patterns = [
        "opencode/gates*",
        "opencode/snap-*",
        "proto-*",
        "vera-rc*.bundle",
    ]
    matches = set()
    for pattern in patterns:
        for path in glob.glob(os.path.join(tmp_real, pattern)):
            norm = os.path.normpath(path)
            if not is_strict_child(norm, tmp_real):
                continue
            parent_real = os.path.realpath(os.path.dirname(norm))
            if parent_real != tmp_real and not is_strict_child(parent_real, tmp_real):
                continue
            matches.add(norm)
    for path in sorted(matches):
        try:
            latest = artifact_latest_mtime(path)
        except OSError:
            continue
        age = max(0.0, now - latest)
        if age < grace_seconds:
            artifacts_result["skipped"].append({"path": path, "reason": "recent"})
            continue
        if dry_run or check_mode:
            artifacts_result["would_remove"].append(path)
            continue
        try:
            if os.path.islink(path) or not os.path.isdir(path):
                os.unlink(path)
            else:
                shutil.rmtree(path)
            artifacts_result["removed"].append(path)
        except OSError as exc:
            errors.append("failed to remove artifact " + path + ": " + str(exc))
            artifacts_result["skipped"].append({"path": path, "reason": "remove-failed"})

docker_builder_pruned = False
if not dry_run and not check_mode and not skip_docker:
    if shutil.which("docker"):
        rc, _, _ = run(["docker", "info", "--format", "{{.ServerVersion}}"])
        if rc == 0:
            rc_prune, _, _ = run(
                ["docker", "builder", "prune", "--filter", "until=24h", "-f"]
            )
            docker_builder_pruned = rc_prune == 0

if check_mode or dry_run:
    clean = (
        len(errors) == 0
        and len(worktrees_result["would_remove"]) == 0
        and len(branches_result["would_remove"]) == 0
        and len(artifacts_result["would_remove"]) == 0
    )
else:
    clean = len(errors) == 0

result = {
    "mode": mode,
    "clean": clean,
    "worktrees": worktrees_result,
    "branches": branches_result,
    "artifacts": artifacts_result,
    "docker_builder_pruned": docker_builder_pruned,
}

for message in errors:
    emit_error(message)

if json_output:
    print(json.dumps(result, indent=2))
else:
    print("mode: " + mode)
    print("clean: " + ("yes" if clean else "no"))
    for label, items in (
        ("worktrees removed", worktrees_result["removed"]),
        ("worktrees would remove", worktrees_result["would_remove"]),
    ):
        print(label + ": " + (", ".join(items) if items else "none"))
    if worktrees_result["skipped"]:
        print("worktrees skipped:")
        for item in worktrees_result["skipped"]:
            print("  " + item["path"] + " (" + item["reason"] + ")")
    else:
        print("worktrees skipped: none")
    for label, items in (
        ("branches removed", branches_result["removed"]),
        ("branches would remove", branches_result["would_remove"]),
        ("artifacts removed", artifacts_result["removed"]),
        ("artifacts would remove", artifacts_result["would_remove"]),
    ):
        print(label + ": " + (", ".join(items) if items else "none"))
    if branches_result["skipped_unmerged_gone"] > 0:
        print(
            "branches skipped (unmerged gone): "
            + str(branches_result["skipped_unmerged_gone"])
        )
    if artifacts_result["skipped"]:
        print("artifacts skipped:")
        for item in artifacts_result["skipped"]:
            print("  " + item["path"] + " (" + item["reason"] + ")")
    else:
        print("artifacts skipped: none")
    print("docker builder pruned: " + ("yes" if docker_builder_pruned else "no"))

if mode == "check":
    sys.exit(0 if clean else 1)
if mode == "dry-run":
    sys.exit(0 if not errors else 1)
sys.exit(0 if not errors else 1)
PY
  rc=$?
  set -e
  return "$rc"
}

case "$command_name" in
  up) cmd_up ;;
  down) cmd_down ;;
  status) cmd_status ;;
  check) cmd_check ;;
  reset) cmd_reset ;;
  cleanup) cmd_cleanup ;;
esac
