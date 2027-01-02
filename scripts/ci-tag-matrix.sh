#!/usr/bin/env bash
set -euo pipefail

go vet -tags dev,webkit2_41 ./ ./backend/auth

go test -count=1 \
  -run 'TestAPIBaseURL|TestProductionAPIURL|TestKeyring' ./ ./backend/auth
for tags in production dev production,debug; do
  go test -tags "$tags,webkit2_41" -count=1 \
    -run 'TestAPIBaseURL|TestProductionAPIURL|TestKeyring' ./ ./backend/auth
done

go test -tags dev,production -count=1 \
  -run 'TestKeyring' ./backend/auth

go vet -tags staging,webkit2_41 ./ ./backend/auth
go test -tags staging,webkit2_41 -count=1 \
  -run 'TestAPIBaseURL|TestProductionAPIURL|TestKeyring|TestResolveStaging|TestStaging|TestConfigureEnvironment' ./ ./backend/auth

go vet -tags staging,bindings,webkit2_41 ./
go test -tags staging,bindings,webkit2_41 -count=1 \
  -run 'TestAPIBaseURL' ./
go test -tags bindings,webkit2_41 -count=1 \
  -run 'TestAPIBaseURL' ./
