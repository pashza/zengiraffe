import {
  FilesetResolver,
  PoseLandmarker,
  type PoseLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type { Point3 } from '@/posture/types';
import { POSE_MODEL_PATH, WASM_PATH } from './paths';

export type DelegateKind = 'GPU' | 'CPU';

export interface WebGLCapabilities {
  hasWebgl2: boolean;
  hasWebgl: boolean;
  useDomCanvasForGpu: boolean;
  useDomCanvasForCpu: boolean;
}

export interface LandmarkerHooks {
  onDelegateChange?: (delegate: DelegateKind) => void;
  onError?: (message: string) => void;
}

export interface LandmarkerHandle {
  detect(video: HTMLVideoElement, timestampMs: number): PoseLandmarkerResult | null;
  close(): void;
  readonly delegate: DelegateKind;
}

function probeCanvasContext(
  kind: 'webgl2' | 'webgl',
  offscreen: boolean,
): boolean {
  try {
    const canvas: OffscreenCanvas | HTMLCanvasElement | null = offscreen
      ? typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(16, 16)
        : null
      : typeof document !== 'undefined'
        ? document.createElement('canvas')
        : null;
    if (!canvas) return false;
    if ('width' in canvas) {
      canvas.width = 16;
      canvas.height = 16;
    }
    const gl = canvas.getContext(kind, {
      failIfMajorPerformanceCaveat: false,
    }) as WebGLRenderingContext | WebGL2RenderingContext | null;
    if (!gl) return false;
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      /* ignore */
    }
    return true;
  } catch {
    return false;
  }
}

export function probeWebGL(): WebGLCapabilities {
  const offscreenWebgl2 = probeCanvasContext('webgl2', true);
  const offscreenWebgl = probeCanvasContext('webgl', true);
  const domWebgl2 = probeCanvasContext('webgl2', false);
  const domWebgl = probeCanvasContext('webgl', false);

  const hasWebgl2 = offscreenWebgl2 || domWebgl2;
  const hasWebgl = hasWebgl2 || offscreenWebgl || domWebgl;
  const useDomCanvasForGpu = !offscreenWebgl2 && domWebgl2;
  const useDomCanvasForCpu = !offscreenWebgl2 && !offscreenWebgl && domWebgl;

  return {
    hasWebgl2,
    hasWebgl,
    useDomCanvasForGpu,
    useDomCanvasForCpu,
  };
}

export function createWarmupCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 16, 16);
  }
  return c;
}

function toPoints(
  lms: { x: number; y: number; z: number; visibility?: number }[] | undefined,
): Point3[] {
  if (!lms) return [];
  return lms.map((p) => ({
    x: p.x,
    y: p.y,
    z: p.z,
    visibility: p.visibility,
  }));
}

export function resultToFrame(result: PoseLandmarkerResult, timestamp: number) {
  const landmarks = toPoints(result.landmarks[0]);
  const worldLandmarks = toPoints(result.worldLandmarks?.[0]);
  return {
    landmarks,
    worldLandmarks: worldLandmarks.length ? worldLandmarks : undefined,
    timestamp,
  };
}

let visionFileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;

export async function getVisionFileset() {
  if (!visionFileset) {
    visionFileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  }
  return visionFileset;
}

export async function createPoseLandmarker(
  preferGpu = true,
  hooks?: LandmarkerHooks,
): Promise<LandmarkerHandle> {
  const caps = probeWebGL();
  if (!caps.hasWebgl2 && !caps.hasWebgl) {
    throw new Error(
      'WebGL is disabled or unavailable in this browser. Enable WebGL / hardware acceleration in browser settings (or use the desktop app) for camera posture detection.',
    );
  }

  const vision = await getVisionFileset();

  const tryCreate = async (d: DelegateKind) => {
    const useDom = d === 'GPU' ? caps.useDomCanvasForGpu : caps.useDomCanvasForCpu;
    const lm = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: POSE_MODEL_PATH,
        delegate: d,
      },
      ...(useDom ? { canvas: document.createElement('canvas') } : {}),
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.3,
      minPosePresenceConfidence: 0.3,
      minTrackingConfidence: 0.3,
    });
    try {
      // Warm up immediately so lazy StartGraph / kGpuService errors trigger fallback here.
      lm.detectForVideo(createWarmupCanvas(), 1);
    } catch (err) {
      try {
        lm.close();
      } catch {
        /* ignore */
      }
      throw err;
    }
    return lm;
  };

  let delegate: DelegateKind = preferGpu && caps.hasWebgl2 ? 'GPU' : 'CPU';
  let landmarker: PoseLandmarker;

  try {
    landmarker = await tryCreate(delegate);
  } catch (e) {
    if (delegate === 'GPU') {
      console.warn('GPU delegate failed, falling back to CPU', e);
      delegate = 'CPU';
      landmarker = await tryCreate('CPU');
      hooks?.onDelegateChange?.('CPU');
    } else {
      throw e;
    }
  }

  let lastTs = 1;
  let closed = false;
  let fallingBack = false;
  let consecutiveErrors = 0;
  let errorReported = false;

  const triggerRuntimeCpuFallback = () => {
    fallingBack = true;
    void tryCreate('CPU')
      .then((cpuLm) => {
        if (closed) {
          try {
            cpuLm.close();
          } catch {
            /* ignore */
          }
          fallingBack = false;
          return;
        }
        const oldLm = landmarker;
        landmarker = cpuLm;
        delegate = 'CPU';
        lastTs = 1;
        consecutiveErrors = 0;
        errorReported = false;
        fallingBack = false;
        try {
          oldLm.close();
        } catch {
          /* ignore */
        }
        hooks?.onDelegateChange?.('CPU');
      })
      .catch((err) => {
        fallingBack = false;
        const msg = err instanceof Error ? err.message : String(err);
        if (!errorReported) {
          errorReported = true;
          hooks?.onError?.(`Pose model CPU fallback failed: ${msg}`);
        }
      });
  };

  return {
    get delegate() {
      return delegate;
    },
    detect(video, timestampMs) {
      if (closed || fallingBack) return null;
      let ts = Math.round(timestampMs);
      if (ts <= lastTs) ts = lastTs + 1;
      lastTs = ts;
      try {
        const res = landmarker.detectForVideo(video, ts);
        consecutiveErrors = 0;
        if (errorReported) {
          errorReported = false;
        }
        return res;
      } catch (err) {
        consecutiveErrors += 1;
        console.warn('pose detectForVideo error', err);
        if (delegate === 'GPU' && !fallingBack) {
          console.warn('Pose GPU inference failed at runtime, switching to CPU');
          triggerRuntimeCpuFallback();
        } else if (consecutiveErrors >= 3 && !errorReported) {
          errorReported = true;
          const msg = err instanceof Error ? err.message : String(err);
          hooks?.onError?.(`Pose detection failed: ${msg}`);
        }
        return null;
      }
    },
    close() {
      closed = true;
      try {
        landmarker.close();
      } catch {
        /* ignore */
      }
    },
  };
}
