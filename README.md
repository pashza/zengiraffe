# Zen Giraffe

**Local posture & focus coach.** Webcam in → posture score, focus blocks, eye-strain nudges out.  
Private by default. Battery-aware. Offline-capable. A little zen.

> Stand tall. Stay local. Stay calm. — **[zengiraffe.me](https://zengiraffe.me)**

![license](https://img.shields.io/badge/license-MIT-blue)
![stack](https://img.shields.io/badge/stack-Vite%20%7C%20React%20%7C%20MediaPipe-46755a)

## Why Zen Giraffe?

- **On-device AI** — MediaPipe Pose + Face Landmarker (WASM + WebGL). No cloud, no account.
- **Multi-angle cameras** — chin (laptop), top, desk, side — auto-detect or lock.
- **Calibration** — baseline is *your* good posture.
- **Wellness heuristics** — focus, tiredness, eye strain, break suggestions (not medical). Low light pauses eye metrics so they don’t spam.
- **Away detection** — stops timers/alerts when you leave the desk (RGB presence; optional IR if the OS exposes it).
- **Zen alerts** — pick a chime (gong / psy triangle / bowl / wind), volume that cuts through music.
- **PWA** — install from the browser; works offline after first load.
- **Vercel-ready** — Analytics + Speed Insights included.

## Quick start

```bash
npm install   # copies WASM + downloads models into public/
npm run dev
```

Open the URL Vite prints (camera needs `localhost` or HTTPS).

```bash
npm run build
npm run preview
```

### Offline assets

| Path | What |
|---|---|
| `public/mediapipe/wasm/` | MediaPipe runtime |
| `public/models/pose_landmarker_lite.task` | Pose model (~5.5 MB) |
| `public/models/face_landmarker.task` | Face / iris model (~3.6 MB) |

`npm run models` refreshes them. Production PWA precaches these (~15 MB each max).

## Deploy to Vercel + Custom Domain (`zengiraffe.me`)

1. Push this repo to GitHub.
2. [vercel.com/new](https://vercel.com/new) → import the repo.
3. Framework preset: **Vite** (or leave auto). Build: `npm run build`, output: `dist`.
4. In Vercel → **Settings → Domains**, add `zengiraffe.me` and `www.zengiraffe.me`.
5. In Cloudflare DNS for `zengiraffe.me`:
   - Add an **A** record for `@` (`zengiraffe.me`) pointing to `76.76.21.21` (**DNS only / grey cloud** while Vercel provisions SSL).
   - Add a **CNAME** record for `www` pointing to `cname.vercel-dns.com` (**DNS only / grey cloud**).
6. Enable **Analytics** and **Speed Insights** in the Vercel dashboard (already wired in `src/App.tsx`).

`vercel.json` sets cache headers for models/WASM, security headers, and a SPA rewrite.

```bash
# optional CLI
npx vercel
```

**Note:** First visit downloads ~10 MB of models (then cached). Cold builds run `postinstall`  `fetch-models.mjs` so models exist in the build.

## Chimes

Settings  **Alerts & sound**:

| Style | Feel |
|---|---|
| **Psy triangle** (default) | Bright metal ding  classic wake-up |
| **Zen gong** | Deep bowl-gong strike |
| **Singing bowl** | Soft rising pentatonic |
| **Wind chime** | Airy cascade |

Volume slider goes loud on purpose (music-proof). Preview + **Test OS notification** buttons included.

## Persistent stats & health exports

Every minute of tracking is saved **locally** in IndexedDB:

- Posture score, slouch markers, focus, eye strain, tiredness, blinks/min, screen gaze time
- Rolling retention: **1 year**
- Export as **JSON** (summaries + focus profile) or **CSV** (raw snapshots) for health apps / spreadsheets
- Daily summaries + focus peak hour

Stats are local to the browser or desktop app. The desktop app stores data in the OS app data directory.

## Notifications (browser)

Browsers are picky on Windows:

1. Click **Test OS notification + chime** in Settings (must allow when prompted).
2. Browser site settings → Notifications → Allow.
3. Windows → **System → Notifications** → allow your browser (Chrome/Edge).
4. Focus Assist / Do Not Disturb off.
5. Prefer **Install as PWA** (browser menu → Install Zen Giraffe) for better background behavior.

If OS toasts still fail, the **chime still plays** while the tab/PWA is open (even minimized). For rock-solid tray + native toasts, use the desktop build.

## Desktop EXE / macOS / Ubuntu (optional)

Cross-platform native apps via **Tauri v2** with tray icon, native notifications, and **autostart** (Settings → Desktop → Start with OS; launches tray-only).

```bash
# one-time setup (installs Rust deps, plugins, generates icons)
npm run tauri:init

# dev desktop
npm run dev:desktop

# build installers for current OS
npm run build:desktop
```

Artifacts:

| OS | Output |
|---|---|
| Windows | `.exe` (NSIS/MSI) in `src-tauri/target/release/bundle/nsis/` or `msi/` |
| macOS | `.app` / `.dmg` in `src-tauri/target/release/bundle/` |
| Ubuntu | `.deb` / `.AppImage` in `src-tauri/target/release/bundle/` |

Full guide: **[docs/DESKTOP.md](docs/DESKTOP.md)**

## Privacy

- Video never leaves the device.
- Settings/calibration in `localStorage`.
- Stats in IndexedDB (browser) or Tauri app data dir (desktop).
- Vercel Analytics is anonymous page metrics (no webcam data). Disable the components in `App.tsx` if you want zero third-party scripts.

## Name

**Zen Giraffe** — memorable, calm, posture metaphor (long neck / stand tall).  
Brand mark: chill desk giraffe with blue-light glasses (`images/ZenGiraffe2.png` → copied to `public/giraffe.png`).  
Repo: `zengiraffe`; npm package: `zen-giraffe`.

## Scripts

| Command | |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | models + typecheck + production build |
| `npm run preview` | serve `dist` |
| `npm run models` | refresh WASM + `.task` files |
| `npm run icons` | rasterize web icons/favicon from `images/ZenGiraffe2.png` |
| `npm run icons:desktop` | web icons + Tauri tray/app icons |

## Stack

Vite  React 19  TypeScript  Tailwind v4  Zustand  MediaPipe Tasks Vision  vite-plugin-pwa  Vercel Analytics / Speed Insights

## License

MIT
