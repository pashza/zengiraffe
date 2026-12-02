import { copyFileSync, mkdirSync, existsSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wasmSrc = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const wasmDst = join(root, "public", "mediapipe", "wasm");
const modelsDst = join(root, "public", "models");

mkdirSync(wasmDst, { recursive: true });
mkdirSync(modelsDst, { recursive: true });

// FilesetResolver.forVisionTasks uses non-module loader by default; skip unused ~11 MB module WASM.
const NEEDED_WASM = new Set([
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_nosimd_internal.js",
  "vision_wasm_nosimd_internal.wasm",
]);

if (existsSync(wasmSrc)) {
  for (const name of readdirSync(wasmSrc)) {
    if (NEEDED_WASM.has(name)) {
      copyFileSync(join(wasmSrc, name), join(wasmDst, name));
    }
  }
  for (const name of readdirSync(wasmDst)) {
    if (!NEEDED_WASM.has(name)) {
      unlinkSync(join(wasmDst, name));
    }
  }
  console.log("Copied MediaPipe WASM -> public/mediapipe/wasm");
} else {
  console.warn("tasks-vision wasm not found — run npm install first");
}

const models = [
  {
    file: "pose_landmarker_lite.task",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
  },
  {
    file: "face_landmarker.task",
    url: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
  },
];

for (const m of models) {
  const dest = join(modelsDst, m.file);
  if (existsSync(dest) && statSync(dest).size > 100000) {
    console.log(`OK ${m.file} (${statSync(dest).size} bytes)`);
    continue;
  }
  console.log(`Downloading ${m.file}...`);
  const res = await fetch(m.url);
  if (!res.ok) throw new Error(`Failed ${m.url}: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(dest, buf);
  console.log(`Saved ${m.file} (${buf.length} bytes)`);
}
