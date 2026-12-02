# Desktop builds (Windows, macOS, Ubuntu)

Browser notifications are unreliable on Windows (Focus Assist, browser permission, service-worker quirks).  
A **Tauri v2** desktop shell gives you:

- Native `.exe` (Windows), `.app`/`.dmg` (macOS), `.deb`/`.AppImage` (Ubuntu)
- System tray icon — minimize to tray, close hides instead of quitting
- **Native OS toast notifications** that always work
- **Autostart** — install/remove from Settings; launches **tray-only**
- Same web UI + WASM models

## Prerequisites

- [Rust](https://rustup.rs) (stable)
- Windows: [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
- Linux: `libwebkit2gtk-4.1-dev` and build tools
- Node 20+

## One-time setup

```bash
npm install
npm run tauri:init   # installs Tauri CLI, API plugins, generates icons from public/giraffe.png
```

Regenerate web + tray/app icons after changing the mark (`images/ZenGiraffe2.png` is source of truth):

```bash
npm run icons:desktop   # syncs public PNGs/favicon + tauri icons
# or separately:
npm run icons           # web only (public/icons, favicon, giraffe.png, wrappers)
npx tauri icon public/giraffe.png
```

## Dev

```bash
npm run dev:desktop
```

## Build installers for current OS

```bash
# build default installer(s) for current OS (runs frontend build automatically)
npm run build:desktop

# Windows single .exe installer only (fastest)
npm run build:desktop:win

# reclaim ~2-3 GB of local Rust compiler cache in src-tauri/target/
npm run clean:desktop
```

> **Note on disk size:** `src-tauri/target/` on disk can grow to 2–3 GB during local Rust compilation, but that is only the compiler cache — **end users never download it**. The release installer itself is ~12–15 MB including offline MediaPipe AI models.

## Effortless builds for Windows, macOS, and Linux (GitHub Actions)

You don't need a Mac or Linux machine to build all three platforms. Pushing a version tag (e.g. `git tag v0.2.0 && git push origin v0.2.0`) or triggering **Release Desktop Installers** via **Run workflow** in GitHub Actions builds:

- Windows single installer (`.exe` via NSIS)
- macOS Universal installer (`.dmg` for both Apple Silicon + Intel)
- Linux installers (`.deb` + `.AppImage`)

Local artifacts:

| OS | Output path |
|---|---|
| Windows | `src-tauri/target/release/bundle/nsis/` (`.exe` installer) |
| macOS | `src-tauri/target/release/bundle/universal-apple-darwin/dmg/` (Universal `.dmg`) |
| Ubuntu | `src-tauri/target/release/bundle/deb/` and `appimage/` |

## How it works

The Rust side (`src-tauri/src/main.rs`):

- Builds a tray icon with **Show** and **Quit** (double-click tray also shows).
- Intercepts window close → hides to tray.
- Registers native notification + autostart plugins.
- Autostart entries pass `--autostart` so login launch stays **hidden in tray**.

The TypeScript side (`src/native/tauriBridge.ts`):

- Detects Tauri at runtime (`__TAURI_INTERNALS__` in `window`).
- Routes alerts through native OS notifications when in the desktop app.
- `getAutostart` / `setAutostart` install or remove the OS login item.
- Falls back to web Notifications / service worker in the browser/PWA.

## Autostart

1. Open the desktop app → **Settings → Desktop**.
2. Toggle **Start with Windows / macOS / Linux**.
3. On login the app starts in the **tray only** (no main window).
4. If you already calibrated, it tries to resume the camera silently.
5. Toggle off to remove the startup entry.

Check OS UI if needed:

| OS | Where |
|---|---|
| Windows | Task Manager → Startup apps |
| macOS | System Settings → General → Login Items |
| Linux | `~/.config/autostart/` |

## Notifications in desktop builds

The app detects Tauri and calls `nativeNotify(title, body)` from `src/monitor/alerts.ts`.  
No manual permission step is needed on Windows — the app uses the OS notification center.

## Presence & wellness (desktop + web)

- **Away detection**: pose + face hysteresis; timers and alerts pause when you leave.
- **Optional IR**: Settings → Prefer IR / Hello camera if the OS exposes it (often locked; RGB is the reliable path).
- **Low light**: eye-strain metrics freeze instead of spamming false alerts.

## Stats in desktop builds

The web build stores stats in IndexedDB.  
For the desktop build, you can later migrate this to a Tauri FS-backed SQLite (recommended for v0.3).  
The export format (JSON/CSV) stays identical.

## Why not Electron?

Tauri reuses the OS webview (WebView2 on Windows, WebKit on macOS, WebKitGTK on Linux) and runs a tiny Rust process.  
Much lighter than bundling Chromium, keeping Zen Giraffe calm and battery-friendly.

**Note:** Camera access still uses the webview `getUserMedia` path, so the OS may show a one-time camera permission prompt.
