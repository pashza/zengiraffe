import {
  FaceLandmarker,
  type FaceLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type { Point3 } from '@/posture/types';
import { FACE_MODEL_PATH } from './paths';
import {
  createWarmupCanvas,
  getVisionFileset,
  probeWebGL,
  type DelegateKind,
  type LandmarkerHooks,
} from './poseLandmarker';

export interface FaceHandle {
  detect(video: HTMLVideoElement, timestampMs: number): FaceLandmarkerResult | null;
  close(): void;
  readonly delegate: DelegateKind;
}

export function faceResultToLandmarks(result: FaceLandmarkerResult): Point3[] | null {
  const lms = result.faceLandmarks?.[0];
  if (!lms?.length) return null;
  return lms.map((p) => ({
    x: p.x,
    y: p.y,
    z: p.z,
    visibility: 1,
  }));
}

export async function createFaceLandmarker(
  preferGpu = true,
  hooks?: LandmarkerHooks,
): Promise<FaceHandle> {
  const caps = probeWebGL();
  if (!caps.hasWebgl2 && !caps.hasWebgl) {
    throw new Error(
      'WebGL is disabled or unavailable in this browser. Enable WebGL / hardware acceleration in browser settings for eye signals.',
    );
  }

  const vision = await getVisionFileset();

  const tryCreate = async (d: DelegateKind) => {
    const useDom = d === 'GPU' ? caps.useDomCanvasForGpu : caps.useDomCanvasForCpu;
    const lm = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_MODEL_PATH,
        delegate: d,
      },
      ...(useDom ? { canvas: document.createElement('canvas') } : {}),
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      minFaceDetectionConfidence: 0.3,
      minFacePresenceConfidence: 0.3,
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
  let landmarker: FaceLandmarker;
  try {
    landmarker = await tryCreate(delegate);
  } catch (e) {
    if (delegate === 'GPU') {
      console.warn('Face GPU failed, CPU fallback', e);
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
          hooks?.onError?.(`Face model CPU fallback failed: ${msg}`);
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
        console.warn('face detectForVideo error', err);
        if (delegate === 'GPU' && !fallingBack) {
          console.warn('Face GPU inference failed at runtime, switching to CPU');
          triggerRuntimeCpuFallback();
        } else if (consecutiveErrors >= 3 && !errorReported) {
          errorReported = true;
          const msg = err instanceof Error ? err.message : String(err);
          hooks?.onError?.(`Face detection failed: ${msg}`);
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
