#!/bin/bash
set -euo pipefail

VERSION=""
DRY_RUN=false
PROJECT="${ANNOUNCE_PROJECT:-vera-app-508411}"
REGION="${ANNOUNCE_REGION:-asia-southeast1}"
SERVICE="${ANNOUNCE_SERVICE:-vera-api}"
BUCKET="${ANNOUNCE_BUCKET:-vera-downloads-508411}"
PUBLIC_API="${ANNOUNCE_API:-https://api.arconpentapersada.co.id}"

usage() {
  cat >&2 <<'EOF'
usage: announce-release.sh --version vX.Y.Z [--dry-run]

  --version   the release tag, e.g. v0.4.0. Used verbatim in asset names and
              as VERA_APP_LATEST, because that is how the release names them.
  --dry-run   run every check, mutate nothing. Reports what each step would do.

environment overrides (all optional):
  ANNOUNCE_PROJECT  ANNOUNCE_REGION  ANNOUNCE_SERVICE  ANNOUNCE_BUCKET
  ANNOUNCE_API     GITHUB_REPOSITORY
EOF
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN=true; shift ;;
    -h|--help) usage ;;
    *) echo "announce-release.sh: unknown argument $1" >&2; usage ;;
  esac
done

if [ -z "$VERSION" ]; then
  usage
fi
if ! [[ "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "announce-release.sh: --version '$VERSION' is not vMAJOR.MINOR.PATCH" >&2
  exit 2
fi
if ! command -v jq >/dev/null; then
  echo "announce-release.sh: jq is required" >&2
  exit 2
fi

REPO="${GITHUB_REPOSITORY:-arcon-external/vera-app}"
WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT

ASSETS=(
  "Vera-${VERSION}-windows-amd64-installer.exe"
  "Vera-${VERSION}-windows-arm64-installer.exe"
  "Vera-${VERSION}-macos-universal.dmg"
  "Vera-CLI-${VERSION}-linux-amd64"
  "Vera-CLI-${VERSION}-linux-arm64"
  "Vera-CLI-${VERSION}-darwin-amd64"
  "Vera-CLI-${VERSION}-darwin-arm64"
  "Vera-CLI-${VERSION}-windows-amd64.exe"
  "Vera-CLI-${VERSION}-windows-arm64.exe"
)
BUCKET_BASE="https://storage.googleapis.com/${BUCKET}"

NOTES_URL="https://github.com/${REPO}/releases/tag/${VERSION}"
WINDOWS_URL="${BUCKET_BASE}/Vera-${VERSION}-windows-amd64-installer.exe"
WINDOWS_ARM64_URL="${BUCKET_BASE}/Vera-${VERSION}-windows-arm64-installer.exe"
MACOS_URL="${BUCKET_BASE}/Vera-${VERSION}-macos-universal.dmg"

step()  { printf '\n== %s\n' "$*"; }
fail()  { printf 'announce-release: %s\n' "$*" >&2; exit 1; }
note()  { printf '   %s\n' "$*"; }

semver_gt() { [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -1)" = "$1" ] && [ "$1" != "$2" ]; }

public_latest() {
  local body="" i
  for i in $(seq 1 10); do
    if body=$(curl -sf -m 15 "$PUBLIC_API/v1/app/latest" 2>/dev/null) && [ -n "$body" ]; then
      printf '%s' "$body"
      return 0
    fi
    note "updater endpoint not answering yet (attempt $i/10)"
    sleep 5
  done
  return 1
}

http_code() {
  curl -s -o /dev/null -w '%{http_code}' -m 30 -r 0-1 "$1" 2>/dev/null || echo "000"
}

sha_check() {
  local file="$1" sumfile="$2" want got
  want=$(awk '{print $1}' "$sumfile")
  if command -v sha256sum >/dev/null; then
    got=$(sha256sum "$file" | awk '{print $1}')
  else
    got=$(shasum -a 256 "$file" | awk '{print $1}')
  fi
  [ "$want" = "$got" ] || fail "$(basename "$file") checksum mismatch: expected $want, got $got"
}

printf 'announce %s%s\n' "$VERSION" "$([ "$DRY_RUN" = true ] && printf ' (dry run, nothing will be changed)')"
printf '   repo %s  service %s  bucket %s\n' "$REPO" "$SERVICE" "$BUCKET"

step "1/6  guard against announcing a downgrade"
LIVE_BODY=$(public_latest) || fail "cannot read $PUBLIC_API/v1/app/latest; refusing to touch the service blind"
LIVE_LATEST=$(printf '%s' "$LIVE_BODY" | jq -r '.latest // ""')
LIVE_MIN=$(printf '%s' "$LIVE_BODY" | jq -r '.minSupported // ""')

if [ -n "$LIVE_LATEST" ] && semver_gt "$LIVE_LATEST" "$VERSION"; then
  fail "live VERA_APP_LATEST is $LIVE_LATEST, which is newer than $VERSION.
   Announcing $VERSION would tell every installed copy to downgrade.
   For an intentional rollback, set the variables directly:
     gcloud run services update $SERVICE --project=$PROJECT --region=$REGION \\
       --update-env-vars \"VERA_APP_LATEST=$VERSION,...\""
fi
if [ "$LIVE_LATEST" = "$VERSION" ]; then
  note "live already announces $VERSION; this is a re-announce and will converge"
elif [ -n "$LIVE_LATEST" ]; then
  note "live announces $LIVE_LATEST, moving to $VERSION"
fi

if [ -z "$LIVE_MIN" ]; then
  fail "live service reports no minSupported; refusing to guess a floor"
fi
note "min_supported carried forward from live: $LIVE_MIN"

step "2/6  check the release carries every artifact"
if ! command -v gh >/dev/null; then
  fail "gh is required to read the release"
fi
RELEASE_JSON=$(gh release view "$VERSION" --repo "$REPO" --json isDraft,assets 2>/dev/null) \
  || fail "release $VERSION not found in $REPO. Create the release before tagging -- desktop.yml
   uploads with 'gh release upload', which fails with 'release not found' otherwise."
[ "$(printf '%s' "$RELEASE_JSON" | jq -r '.isDraft')" = "false" ] \
  || fail "release $VERSION is still a draft; the app must never be pointed at one"

for asset in "${ASSETS[@]}"; do
  size=$(printf '%s' "$RELEASE_JSON" | jq -r --arg n "$asset" '.assets[]? | select(.name == $n) | .size // empty')
  [ -n "$size" ] || fail "release $VERSION has no asset named $asset.
   The announce step must not advertise a file that does not exist."
  note "$(printf '%-46s %10s bytes' "$asset" "$size")"
done

step "3/6  download and verify checksums"
for asset in "${ASSETS[@]}"; do
  gh release download "$VERSION" --repo "$REPO" --pattern "$asset" --pattern "$asset.sha256" \
    --dir "$WORKDIR" --clobber >/dev/null 2>&1 \
    || fail "could not download $asset from release $VERSION"
  sha_check "$WORKDIR/$asset" "$WORKDIR/$asset.sha256"
  note "$(printf '%-46s checksum OK' "$asset")"
done

step "4/6  mirror to gs://${BUCKET} and prove the public URLs serve"
if [ "$DRY_RUN" = true ]; then
  note "dry run: would upload ${#ASSETS[@]} files to gs://${BUCKET}/"
else
  command -v gcloud >/dev/null || fail "gcloud is required to write the bucket"
  for asset in "${ASSETS[@]}" "${ASSETS[@]/%/.sha256}"; do
    gcloud storage cp "$WORKDIR/$asset" "gs://${BUCKET}/${asset}" \
      --project="$PROJECT" --quiet >/dev/null 2>&1 \
      || fail "could not upload $asset to gs://${BUCKET}/; VERA_APP_LATEST left at $LIVE_LATEST.
   Most likely the workflow's service account (github-deployer@) lacks
   roles/storage.objectAdmin on gs://${BUCKET}/ -- one grant, see
   docs/api-deploy.md. It can also be mirrored by hand from a machine
   with bucket write access, then this job re-run with --failed."
  done
  note "uploaded $(( ${#ASSETS[@]} * 2 )) files (installers and checksums)"
fi

MANIFEST_NAME="latest.json"
MANIFEST_URL="${BUCKET_BASE}/${MANIFEST_NAME}"
MANIFEST_PROGRAM='{downloads: {"windows": $windows, "windows-arm64": $windowsArm64, "macos": $macos}, latest: $latest, minSupported: $minSupported, notesUrl: $notesUrl}'
MANIFEST_JSON=$(jq -n \
  --arg latest "$VERSION" \
  --arg minSupported "$LIVE_MIN" \
  --arg notesUrl "$NOTES_URL" \
  --arg windows "$WINDOWS_URL" \
  --arg windowsArm64 "$WINDOWS_ARM64_URL" \
  --arg macos "$MACOS_URL" \
  "$MANIFEST_PROGRAM")

MANIFEST_CONTENT_TYPE="application/json"
MANIFEST_CACHE_CONTROL="no-cache"
MANIFEST_UPLOAD=(
  gcloud storage cp "$WORKDIR/$MANIFEST_NAME" "gs://${BUCKET}/${MANIFEST_NAME}"
  --project="$PROJECT" --quiet
  --content-type="$MANIFEST_CONTENT_TYPE" --cache-control="$MANIFEST_CACHE_CONTROL"
)

if [ "$DRY_RUN" = true ]; then
  note "dry run: would write $MANIFEST_URL, by running"
  printf '     %s\n' "${MANIFEST_UPLOAD[*]}"
  printf '%s\n' "$MANIFEST_JSON" | sed 's/^/      /'
else
  printf '%s\n' "$MANIFEST_JSON" > "$WORKDIR/$MANIFEST_NAME"
  "${MANIFEST_UPLOAD[@]}" >/dev/null 2>&1 \
    || fail "could not write $MANIFEST_URL; VERA_APP_LATEST left at $LIVE_LATEST.
   The offline update path is what the app reads when $PUBLIC_API cannot
   answer, so a release without it is a release that disappears the moment
   the API does. Mirror it by hand from a machine with bucket write access,
   then re-run this job with --failed."
  note "wrote $MANIFEST_NAME (Content-Type: $MANIFEST_CONTENT_TYPE, Cache-Control: $MANIFEST_CACHE_CONTROL)"
fi

for asset in "${ASSETS[@]}" "${ASSETS[@]/%/.sha256}" "$MANIFEST_NAME"; do
  remote=$(gcloud storage ls "gs://${BUCKET}/${asset}" --project="$PROJECT" 2>/dev/null | grep -c . || true)
  if [ "$remote" -lt 1 ]; then
    if [ "$DRY_RUN" = true ] && [ "$asset" = "$MANIFEST_NAME" ]; then
      note "$asset is not on the bucket yet; a real run writes it first"
      continue
    fi
    fail "gs://${BUCKET}/${asset} is missing after upload"
  fi
  code=$(http_code "${BUCKET_BASE}/${asset}")
  case "$code" in
    200|206) note "$(printf '%-46s HTTP %s' "$asset" "$code")" ;;
    *)       fail "${BUCKET_BASE}/${asset} returned HTTP ${code}; staff would get a broken download link" ;;
  esac
done

step "5/6  set the six updater variables on ${SERVICE}"
ENV_VARS="VERA_APP_LATEST=${VERSION}"
ENV_VARS="${ENV_VARS},VERA_APP_MIN_SUPPORTED=${LIVE_MIN}"
ENV_VARS="${ENV_VARS},VERA_APP_NOTES_URL=${NOTES_URL}"
ENV_VARS="${ENV_VARS},VERA_APP_DOWNLOAD_WINDOWS=${WINDOWS_URL}"
ENV_VARS="${ENV_VARS},VERA_APP_DOWNLOAD_WINDOWS_ARM64=${WINDOWS_ARM64_URL}"
ENV_VARS="${ENV_VARS},VERA_APP_DOWNLOAD_MACOS=${MACOS_URL}"

if [ "$DRY_RUN" = true ]; then
  note "dry run: would run"
  printf '     gcloud run services update %s --project=%s --region=%s \\\n' "$SERVICE" "$PROJECT" "$REGION"
  printf '       --update-env-vars "%s"\n' "$ENV_VARS"
else
  gcloud run services update "$SERVICE" --project="$PROJECT" --region="$REGION" \
    --update-env-vars "$ENV_VARS" --quiet >/dev/null 2>&1 \
    || fail "could not update $SERVICE; the release is on GitHub and the bucket but the app will not be told"
  revision=$(gcloud run services describe "$SERVICE" --project="$PROJECT" \
    --region="$REGION" --format='value(status.latestReadyRevisionName)' 2>/dev/null || echo unknown)
  note "updated $SERVICE, now serving $revision"
fi

step "6/6  verify the app can actually see it"
if [ "$DRY_RUN" = true ]; then
  note "dry run: skipped (the service was not touched, so ${VERSION} cannot be live)"
  step "dry run complete -- every check above passed, nothing was changed"
  exit 0
fi

ANNOUNCED=""
for i in $(seq 1 15); do
  sleep 5
  ANNOUNCED=$(public_latest) || continue
  got=$(printf '%s' "$ANNOUNCED" | jq -r '.latest // ""')
  if [ "$got" = "$VERSION" ]; then
    break
  fi
  note "still reports $got (attempt $i/15)"
done

if [ -z "$ANNOUNCED" ]; then
  fail "$PUBLIC_API/v1/app/latest returned nothing after repeated attempts; the service is up but not answering"
fi
got=$(printf '%s' "$ANNOUNCED" | jq -r '.latest // ""')
[ "$got" = "$VERSION" ] \
  || fail "$PUBLIC_API/v1/app/latest reports latest=$got, want $VERSION.
   The release exists and the files are on the bucket, but no installed copy
   will be told about it. This is the v0.4.0 failure mode."

printf '   %-16s %s\n' "latest" "$got"
printf '   %-16s %s\n' "minSupported" "$(printf '%s' "$ANNOUNCED" | jq -r '.minSupported')"

for key in windows windows-arm64 macos; do
  url=$(printf '%s' "$ANNOUNCED" | jq -r ".downloads[\"$key\"] // empty")
  [ -n "$url" ] || fail "updater response has no downloads.$key; the app would render a dead button"
  case "$url" in
    *"$BUCKET_BASE"/*"$VERSION"*) : ;;
    *) fail "downloads.$key points at $url, which is neither the public bucket nor $VERSION.
       GitHub release assets are not the staff download route: only the public
       bucket is proven to serve before anything is announced." ;;
  esac
  code=$(http_code "$url")
  case "$code" in
    200|206) printf '   %-16s HTTP %s  %s\n' "$key" "$code" "${url##*/}" ;;
    *)       fail "the updater's own downloads.$key returned HTTP $code" ;;
  esac
done

step "announced ${VERSION}"
printf '   installed copies will be offered %s on their next update check\n' "$VERSION"
