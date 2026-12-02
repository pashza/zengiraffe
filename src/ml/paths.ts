/** Local-first assets so the app works offline after first install/build. */
export const WASM_PATH = `${import.meta.env.BASE_URL}mediapipe/wasm`;
export const POSE_MODEL_PATH = `${import.meta.env.BASE_URL}models/pose_landmarker_lite.task`;
export const FACE_MODEL_PATH = `${import.meta.env.BASE_URL}models/face_landmarker.task`;
