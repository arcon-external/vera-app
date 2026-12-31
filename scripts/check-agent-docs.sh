#!/bin/bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
agents="$root/AGENTS.md"

case "${1:-}" in
  "") ;;
  -h | --help)
    cat <<'EOF'
Check that every repo-relative markdown path named in AGENTS.md resolves.
Usage: scripts/check-agent-docs.sh
EOF
    exit 0
    ;;
  *)
    echo "usage: $0" >&2
    exit 2
    ;;
esac

if [ ! -f "$agents" ]; then
  echo "missing $agents" >&2
  exit 2
fi

pointers="$(grep -oE '(\.agents/skills/[A-Za-z0-9._/-]+\.md|docs/[A-Za-z0-9._/-]+\.md)' "$agents" | sort -u || true)"

if [ -z "$pointers" ]; then
  echo "AGENTS.md names no repo markdown pointers" >&2
  exit 1
fi

count=0
missing=0
while IFS= read -r pointer; do
  [ -n "$pointer" ] || continue
  count=$((count + 1))
  if [ ! -f "$root/$pointer" ]; then
    echo "missing pointer: $pointer (named in AGENTS.md)" >&2
    missing=$((missing + 1))
  fi
done <<<"$pointers"

if [ "$missing" -ne 0 ]; then
  exit 1
fi

echo "agent docs OK: $count pointer(s) resolve"
exit 0
