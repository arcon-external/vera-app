#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ -f .env ]]; then
  set -a
  source .env
  set +a
fi

export VERA_API_ADDR=127.0.0.1:8081

exec go run ./cmd/veraserver --local-development
