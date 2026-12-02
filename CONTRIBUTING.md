# Contributing

## Dev

```bash
npm install
npm run dev
```

## Before PR

```bash
npm run build
```

## Project layout

- `src/camera`  MediaStream + reconnect
- `src/ml`  Pose / Face landmarker loaders (local WASM)
- `src/posture`  metrics, modes, calibration types
- `src/wellness`  gaze / blink / strain heuristics
- `src/monitor`  analyze loop + alerts
- `src/audio`  WebAudio chimes
- `src/ui`  screens
- `public/models` + `public/mediapipe`  offline binaries (gitignored; fetched on install)

## Code style

- TypeScript strict
- No comments unless non-obvious
- Prefer small pure functions in `posture/` and `wellness/`
