---
name: macbook-rc
description: Build, install, and clean up Vera release-candidate macOS apps on ssh macbook. Load when preparing an rc build for reviewer testing or cleaning up after review.
---

# MacBook RC Build and Cleanup

Run all remote commands via `ssh macbook 'zsh -lc "<cmd>"'`.

## Guardrails

- Every rc gets a fresh `com.arcon.vera.rcN` bundle ID, its own launcher, and a mock-data `veraserver` on `127.0.0.1:8082`.
- Credentials stay in the Mac `.env`; never print, echo, or log them.
- **Leave untouched:** `/Applications/Vera.app` (`com.wails.Vera`), `Vera Dev.command` (`com.wails.vera-app`), `vera-530`, `vera-app`, `vera-app-648`, `vera-518`, Homebrew `postgresql@18`, and `~/Downloads`.
- **Never run `pkill -x Vera`** (it kills production `Vera.app`).

## 1. Transfer Source via `git bundle`

```bash
git bundle create /tmp/vera-rcN.bundle HEAD
scp /tmp/vera-rcN.bundle macbook:/tmp/vera-rcN.bundle
ssh macbook 'zsh -lc "git clone /tmp/vera-rcN.bundle ~/dev/vera-app-rcN"'
```

## 2. Build Binary and Wrap `.app`

Build frontend assets and the macOS binary on `macbook`:

```bash
ssh macbook 'zsh -lc "cd ~/dev/vera-app-rcN && \
  npm --prefix frontend run build && \
  CGO_LDFLAGS=\"-framework UniformTypeIdentifiers\" go build -tags dev \
    -ldflags \"-X vera-app/backend.AppVersion=vX.Y.Z-rcN\" -o build/bin/Vera ."'
```

Wrap and ad-hoc sign the bundle:

1. Copy a previous `.app` (or `/Applications/Vera.app`) to the new rc path (e.g. `~/Applications/Vera-rcN.app`).
2. Replace `Contents/MacOS/Vera` with `~/dev/vera-app-rcN/build/bin/Vera` and replace `Contents/Resources/dist` with `~/dev/vera-app-rcN/frontend/dist`.
3. Update `Contents/Info.plist`: set `CFBundleIdentifier` to `com.arcon.vera.rcN` and update bundle name and version.
4. Sign ad-hoc:
   ```bash
   ssh macbook 'zsh -lc "codesign --force --deep -s - ~/Applications/Vera-rcN.app"'
   ```

## 3. Run Mock Server on `127.0.0.1:8082` and Launcher

1. Start `veraserver` on `127.0.0.1:8082` with mock data, sourcing the Mac `.env` silently (never printing secrets) and recording its PID.
2. Create an rc launcher that exports `VERA_API_URL=http://127.0.0.1:8082` and opens `~/Applications/Vera-rcN.app`.

## 4. Clean Up After Review

Inspect targets first (`ls`) before deleting, then remove only rcN artifacts:

```bash
ssh macbook 'zsh -lc "
  PID=\$(lsof -tiTCP:8082 -sTCP:LISTEN || true)
  [ -n \"\$PID\" ] && kill \"\$PID\"
  rm -rf ~/Applications/Vera-rcN.app ~/Desktop/Vera-rcN.command ~/dev/vera-app-rcN
  rm -rf ~/Library/*/com.arcon.vera.rcN /tmp/vera-rcN*
"'
```

Verify port `8082` is free and no `com.arcon.vera.rcN` files remain under `~/Library`.
