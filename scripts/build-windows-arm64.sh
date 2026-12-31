#! /bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

export VERSION="${VERSION:-$(git describe --tags --always)}"
source ./scripts/stamp-version.sh

echo -e "Building the Windows ARM64 installer for $VERSION..."
wails_build --clean --platform windows/arm64 -nsis -ldflags "$LDFLAGS"

echo -e "Renaming to the release asset convention..."
shopt -s nullglob
moved=0
for f in build/bin/*-installer.exe; do
  if [[ "$f" != *"windows-arm64-installer.exe" ]]; then
    mv "$f" "build/bin/Vera-$VERSION-windows-arm64-installer.exe"
    moved=1
  fi
done
shopt -u nullglob
[ "$moved" = 1 ] || ls build/bin/*windows-arm64-installer.exe >/dev/null
ls build/bin/*windows-arm64-installer.exe
echo -e "Done."
