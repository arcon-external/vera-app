#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

go test . -run '^TestNoComments$' -count=1
node scripts/check-ts-comments.mjs
