#!/bin/bash
set -euo pipefail

if [ -z "${VERSION:-}" ]; then
  echo "usage: VERSION=vX.Y.Z $0" >&2
  exit 1
fi
if ! [[ "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "VERSION $VERSION is not vMAJOR.MINOR.PATCH" >&2
  exit 1
fi

export LDFLAGS="-s -w -X vera-app/backend.AppVersion=$VERSION"

export BUILD_TAGS=""
if [ "${VERA_RENDER_ENGINE:-}" = "chromedp" ]; then
  export BUILD_TAGS="chromedp"
fi

wails_build() {
  if [ -n "$BUILD_TAGS" ]; then
    echo "building with engine tag: $BUILD_TAGS"
    wails build --trimpath "$@" -tags "$BUILD_TAGS"
  else
    wails build --trimpath "$@"
  fi
}

CURRENT=$(python3 -c "import json; print(json.load(open('wails.json'))['info']['productVersion'])")
if [ "$CURRENT" != "$VERSION" ] && [ "v$CURRENT" != "$VERSION" ]; then
  echo "wails.json info.productVersion is $CURRENT, want $VERSION (or ${VERSION#v})." >&2
  echo "Update it to the tag and re-run." >&2
  exit 1
fi

echo "version stamp OK: Go ldflags and wails.json info agree on $VERSION"
echo "build with: wails_build -ldflags \"\$LDFLAGS\" --platform <target>"
if [ -n "$BUILD_TAGS" ]; then
  echo "engine: chromedp (VERA_RENDER_ENGINE=chromedp)"
else
  echo "engine: gpdf (the default; set VERA_RENDER_ENGINE=chromedp for the browser)"
fi
