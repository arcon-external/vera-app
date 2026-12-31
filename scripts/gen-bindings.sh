#!/bin/bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="${VERA_REPO_ROOT:-}"
root_arg=false
check=false

usage() {
  cat <<'EOF'
usage: gen-bindings.sh [--root DIR] [--check]

  --root DIR   repository root to operate on. Defaults to VERA_REPO_ROOT,
               then to the parent of this script's directory.
  --check      dry run: do the same work, then restore frontend/wailsjs, so
               the tree is exactly as it was. Still exits non-zero when the
               committed bindings would change. This is the CI/test form.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --root)
      if [ $# -lt 2 ]; then
        echo "gen-bindings.sh: --root needs a directory" >&2
        exit 2
      fi
      root="$2"; root_arg=true; shift 2 ;;
    --root=*) root="${1#--root=}"; root_arg=true; shift ;;
    --check) check=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "gen-bindings.sh: unknown argument $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [ "$root_arg" = true ] && [ -z "$root" ]; then
  echo "gen-bindings.sh: --root needs a directory" >&2
  exit 2
fi
if [ -z "$root" ]; then
  root="$(cd "$script_dir/.." && pwd)"
fi
requested_root="$root"
if ! root="$(cd "$requested_root" 2>/dev/null && pwd)"; then
  echo "gen-bindings.sh: root does not exist: $requested_root" >&2
  exit 2
fi

fail() {
  echo "gen-bindings: $*" >&2
  exit 1
}

[ -f "$root/wails.json" ] || fail "$root has no wails.json; --root must point at the repository root"
[ -f "$root/bindings_test.go" ] || fail "$root has no bindings_test.go"
[ -d "$root/frontend/wailsjs" ] || fail "$root has no frontend/wailsjs; run wails generate module first"
command -v wails >/dev/null 2>&1 || fail "wails is not on PATH; install the version go.mod pins"
command -v go >/dev/null 2>&1 || fail "go is not on PATH"
command -v python3 >/dev/null 2>&1 || fail "python3 is not on PATH (the normalizer uses it)"
git -C "$root" rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "$root is not a git work tree; the diff check needs one"

created_dist=""
if [ ! -d "$root/frontend/dist" ]; then
  mkdir -p "$root/frontend/dist"
  printf '<!doctype html>\n' > "$root/frontend/dist/index.html"
  created_dist="$root/frontend/dist"
elif [ -z "$(ls -A "$root/frontend/dist" 2>/dev/null)" ]; then
  printf '<!doctype html>\n' > "$root/frontend/dist/index.html"
  created_dist="$root/frontend/dist/index.html"
fi

snapshot=""
if [ "$check" = true ]; then
  snapshot="$(mktemp -d "${TMPDIR:-/tmp}/gen-bindings.XXXXXX")"
  cp -a "$root/frontend/wailsjs/." "$snapshot/"
fi

cleanup() {
  if [ -n "$snapshot" ]; then
    rm -rf "$root/frontend/wailsjs"
    mkdir -p "$root/frontend/wailsjs"
    cp -a "$snapshot/." "$root/frontend/wailsjs/"
    rm -rf "$snapshot"
  fi
  if [ -n "$created_dist" ]; then
    if [ -d "$created_dist" ]; then
      rm -rf "$created_dist"
    else
      rm -f "$created_dist"
    fi
  fi
}
trap cleanup EXIT

normalize_bindings() {
  python3 - "$1" <<'PY'
import os
import sys

root = sys.argv[1]
for dirpath, dirnames, filenames in os.walk(root):
    dirnames.sort()
    for name in sorted(filenames):
        path = os.path.join(dirpath, name)
        if os.path.islink(path) or not os.path.isfile(path):
            continue
        with open(path, "r", encoding="utf-8", newline="") as handle:
            text = handle.read()
        lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
        if lines and lines[-1] == "":
            lines.pop()
        normalized = "\n".join(line.rstrip(" \t") for line in lines)
        if normalized:
            normalized += "\n"
        with open(path, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(normalized)
        os.chmod(path, 0o644)
PY
}

echo "gen-bindings: generating frontend/wailsjs"
if ! ( cd "$root" && wails generate module ); then
  fail "wails generate module failed"
fi

echo "gen-bindings: normalizing generator whitespace and file modes"
normalize_bindings "$root/frontend/wailsjs"

echo "gen-bindings: running the bindings guard"
if ! ( cd "$root" && go test . -run '^TestGenerated' -count=1 ); then
  fail "the bindings guard failed; the generated files do not match the Go API"
fi

status="$(git -C "$root" status --porcelain=v1 --untracked-files=all -- frontend/wailsjs)"
if [ -n "$status" ]; then
  echo "gen-bindings: frontend/wailsjs still differs after normalization:" >&2
  printf '%s\n' "$status" >&2
  echo >&2
  git -C "$root" --no-pager diff -- frontend/wailsjs >&2 || true
  fail "commit the regenerated bindings, or revert them if the change is not wanted"
fi

echo "gen-bindings: OK: the committed bindings match the Go API"
