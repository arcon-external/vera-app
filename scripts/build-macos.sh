#! /bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

export VERSION="${VERSION:-$(git describe --tags --always)}"
source ./scripts/stamp-version.sh

echo -e "Building the macOS app for $VERSION..."
wails_build --clean --platform darwin/universal -ldflags "$LDFLAGS"

APP="$(ls -d build/bin/*.app | head -1)"
echo -e "Wrapping $APP in a DMG..."
if ! command -v create-dmg >/dev/null 2>&1; then
  echo "create-dmg not found (brew install create-dmg); leaving $APP unwrapped." >&2
  exit 1
fi
DMG="build/bin/Vera-$VERSION-macos-universal.dmg"
rm -f "$DMG"
create-dmg \
  --volname "Vera $VERSION" \
  --window-size 540 380 \
  --app-drop-link 380 180 \
  --format ULFO \
  "$DMG" "$APP"
ls "$DMG"
echo -e "Done."
