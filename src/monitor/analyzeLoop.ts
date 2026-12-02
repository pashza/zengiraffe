import type { CameraManager } from '@/camera/CameraManager';
import type { FaceHandle } from '@/ml/faceLandmarker';
import { faceResultToLandmarks } from '@/ml/faceLandmarker';
import type { LandmarkerHandle } from '@/ml/poseLandmarker';
import { resultToFrame } from '@/ml/poseLandmarker';
import { detectCameraMode } from '@/posture/detectMode';
import {
  applyLeanIn,
  averageMetrics,
  computeMetrics,
  ema,
  faceScaleFromLandmarks,
  scoreFromMetrics,
} from '@/posture/metrics';
import type {
  AppSettings,
  CalibrationBaseline,
  Point3,
  PostureMetrics,
  ResolvedMode,
} from '@/posture/types';
import { writeSnapshot, type SnapshotRecord } from '@/stats/db';
import {
  MotionSampler,
  PresenceTracker,
  sampleVideoLuma,
} from '@/monitor/presence';
import {
  computeGazeSample,
  EMPTY_WELLNESS,
  type GazeSample,
  WellnessTracker,
  type WellnessSnapshot,
} from '@/wellness/gaze';

export interface AnalyzeTickResult {
  landmarks: Point3[] | null;
  faceLandmarks: Point3[] | null;
  metrics: PostureMetrics | null;
  score: number;
  smoothScore: number;
  mode: ResolvedMode;
  inferMs: number;
  personPresent: boolean;
  presenceReason: string;
  sceneLuma: number | null;
  wellness: WellnessSnapshot;
}

export interface AnalyzeLoopCallbacks {
  onTick: (r: AnalyzeTickResult) => void;
  onModeDetected?: (mode: ResolvedMode) => void;
  onAlertFired?: (kind: 'posture' | 'wellness') => void;
}

/**
 * Duty-cycled pose + optional face analysis loop.
 * Face/gaze is sampled faster than pose (especially important for blink detection).
 */
export class AnalyzeLoop {
  private running = false;
  /** setInterval — keeps firing when the window is minimized (rAF does not). */
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastPoseInfer = 0;
  private lastFaceInfer = 0;
  private smoothScore = -1;
  private modeSamples: Point3[][] = [];
  private modeLocked: ResolvedMode | null = null;
  private fpsWindow: number[] = [];
  private smoothFps: number | null = null;
  private wellness = new WellnessTracker();
  private presence = new PresenceTracker();
  private motion = new MotionSampler();
  private lastStatsWrite = 0;
  private lastLuma: number | null = null;
  /** smoothed luma so dim thresholds don't flicker at high sample rates */
  private smoothLuma: number | null = null;
  private presenceReason = 'away';
  /** Cached pose result reused during fast face-only ticks. */
  private cachedPose: {
    landmarks: Point3[] | null;
    metrics: PostureMetrics | null;
    score: number;
    mode: ResolvedMode;
  } = { landmarks: null, metrics: null, score: -1, mode: 'chin' };
  /** Cached face/gaze result reused during pose-only ticks. */
  private cachedFaceLandmarks: Point3[] | null = null;
  private cachedGaze: GazeSample | null = null;
  private cachedWellness: WellnessSnapshot = EMPTY_WELLNESS;
  private manualLock = false;

  constructor(
    private camera: CameraManager,
    private landmarker: LandmarkerHandle,
    private face: FaceHandle | null,
    private getSettings: () => AppSettings,
    private getBaseline: () => CalibrationBaseline | null,
    private getModeOverride: () => ResolvedMode | 'auto',
    private cbs: AnalyzeLoopCallbacks,
    private disableStatsWrite = false,
  ) {}

  start() {
    if (this.running) return;
    this.running = true;
    this.lastPoseInfer = 0;
    this.lastFaceInfer = 0;
    this.smoothFps = null;
    this.cachedPose = { landmarks: null, metrics: null, score: -1, mode: 'chin' };
    this.cachedFaceLandmarks = null;
    this.cachedGaze = null;
    this.cachedWellness = EMPTY_WELLNESS;
    this.wellness.reset();
    this.presence.reset();
    this.motion.reset();
    this.lastLuma = null;
    this.smoothLuma = null;
    this.presenceReason = 'away';
    // Poll ~20Hz; pose/face duty-cycle separately. setInterval survives minimize; rAF does not.
    this.timer = setInterval(() => {
      if (!this.running) return;
      void this.maybeInfer(performance.now());
    }, 50);
  }

  stop() {
    this.running = false;
    if (this.timer != null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setFace(face: FaceHandle | null) {
    this.face = face;
    if (!face) {
      this.cachedFaceLandmarks = null;
      this.cachedGaze = null;
      this.cachedWellness = EMPTY_WELLNESS;
    }
  }

  resetModeDetection() {
    this.modeSamples = [];
    this.modeLocked = null;
  }

  setLockedMode(mode: ResolvedMode | null) {
    this.modeLocked = mode;
  }

  getAnalyzeFps(): number {
    if (this.fpsWindow.length < 2) return 0;
    const span = this.fpsWindow[this.fpsWindow.length - 1] - this.fpsWindow[0];
    if (span <= 0) return 0;
    const instant = ((this.fpsWindow.length - 1) / span) * 1000;
    this.smoothFps = this.smoothFps == null ? instant : this.smoothFps * 0.7 + instant * 0.3;
    return this.smoothFps;
  }

  /** Pose duty-cycle (battery-conscious). */
  private poseIntervalMs(): number {
    const s = this.getSettings();
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!this.presence.isPresent()) {
      return 1000 / Math.max(1.5, Math.min(s.ecoFps, 2));
    }
    if (hidden) {
      const fps = Math.max(0.75, Math.min(s.ecoFps, 1.5));
      return 1000 / fps;
    }
    const good = this.smoothScore < 0 || this.smoothScore >= s.threshold;
    const fps = good ? s.ecoFps : s.analyzeFps;
    return 1000 / Math.max(0.5, fps);
  }

  /**
   * Face/blink sampling needs higher cadence than posture eco mode.
   * Blinks are ~100–400ms — 2 FPS eco mode was missing almost all of them.
   * 6–8 Hz catches blinks without the flicker/jitter of 10–12 Hz.
   */
  private faceIntervalMs(): number {
    const s = this.getSettings();
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!this.presence.isPresent()) {
      return 1000 / Math.max(0.5, Math.min(s.ecoFps, 1));
    }
    if (hidden) return 1000 / 2;
    if (!s.enableGaze || !this.face) return this.poseIntervalMs();
    // 6–8 Hz is the sweet spot for blink detection; lower CPU / luma jitter than 10+.
    const target = Math.max(s.analyzeFps, 6);
    return 1000 / Math.min(8, target);
  }

  private resolveMode(landmarks: Point3[]): ResolvedMode {
    const override = this.getModeOverride();
    if (override !== 'auto') {
      this.modeLocked = override;
      this.manualLock = true;
      return override;
    }
    if (this.manualLock) {
      this.manualLock = false;
      this.resetModeDetection();
    }
    if (this.modeLocked) return this.modeLocked;

    this.modeSamples.push(landmarks);
    if (this.modeSamples.length > 12) this.modeSamples.shift();
    if (this.modeSamples.length >= 8) {
      const mode = detectCameraMode(this.modeSamples);
      this.modeLocked = mode;
      this.cbs.onModeDetected?.(mode);
      return mode;
    }
    return detectCameraMode(this.modeSamples.length ? this.modeSamples : [landmarks]);
  }

  private emptyTick(
    inferMs: number,
    wellness: WellnessSnapshot = EMPTY_WELLNESS,
    present = false,
    previewLandmarks: Point3[] | null = null,
  ): AnalyzeTickResult {
    const out: AnalyzeTickResult = {
      landmarks: previewLandmarks,
      faceLandmarks: null,
      metrics: null,
      score: -1,
      smoothScore: this.smoothScore,
      mode: this.modeLocked ?? 'chin',
      inferMs,
      personPresent: present,
      presenceReason: this.presenceReason,
      sceneLuma: this.lastLuma,
      wellness,
    };
    this.maybeWriteStats(out);
    return out;
  }

  private maybeWriteStats(t: AnalyzeTickResult): void {
    if (this.disableStatsWrite) return;
    const now = Date.now();
    if (now - this.lastStatsWrite < 60_000) return;
    this.lastStatsWrite = now;
    const rec: SnapshotRecord = {
      ts: now,
      score: t.score >= 0 ? t.score : null,
      smoothScore: t.smoothScore >= 0 ? t.smoothScore : null,
      forwardHead: t.metrics?.forwardHead ?? null,
      headTilt: t.metrics?.headTilt ?? null,
      trunkLean: t.metrics?.trunkLean ?? null,
      shoulderAsym: t.metrics?.shoulderAsym ?? null,
      leanIn: t.metrics?.leanIn ?? null,
      focus: t.wellness?.focus ?? null,
      eyeStrain: t.wellness?.eyeStrain ?? null,
      tiredness: t.wellness?.tiredness ?? null,
      blinksPerMin: t.wellness?.blinksPerMin ?? null,
      screenGazeSeconds: t.wellness?.screenGazeSeconds ?? null,
      continuousWorkSeconds: t.wellness?.continuousWorkSeconds ?? null,
      personPresent: t.personPresent ? 1 : 0,
      alertPosture: 0,
      alertWellness: 0,
    };
    void writeSnapshot(rec).catch(() => {});
  }

  private async maybeInfer(now: number) {
    if (!this.camera.isReady()) return;
    const video = this.camera.getVideo();
    if (!video) return;

    const settings = this.getSettings();
    const doPose = now - this.lastPoseInfer >= this.poseIntervalMs();
    const doFace = settings.enableGaze && this.face && now - this.lastFaceInfer >= this.faceIntervalMs();

    if (!doPose && !doFace) return;

    const t0 = performance.now();
    let faceLandmarks: Point3[] | null = null;
    let blendshapes: { categoryName?: string; displayName?: string; score: number }[] | undefined;
    let result = null;

    if (doPose) {
      this.lastPoseInfer = now;
      result = this.landmarker.detect(video, now);
    }

    // Always run face with its own timestamp when due.
    if (doFace) {
      this.lastFaceInfer = now;
      const fr = this.face!.detect(video, now + 0.5);
      if (fr) {
        faceLandmarks = faceResultToLandmarks(fr);
        const cats = fr.faceBlendshapes?.[0]?.categories;
        if (cats) blendshapes = cats;
      }
    }

    const inferMs = performance.now() - t0;
    this.fpsWindow.push(now);
    while (this.fpsWindow.length > 20) this.fpsWindow.shift();

    const rawLuma = sampleVideoLuma(video);
    if (rawLuma != null) {
      this.smoothLuma =
        this.smoothLuma == null ? rawLuma : this.smoothLuma * 0.85 + rawLuma * 0.15;
    }
    this.lastLuma = this.smoothLuma ?? rawLuma ?? null;
    const motion = this.motion.sample(video);

    if (doFace) {
      this.cachedFaceLandmarks = faceLandmarks;
      this.cachedGaze = computeGazeSample(faceLandmarks, blendshapes);
    } else if (!settings.enableGaze || !this.face) {
      this.cachedFaceLandmarks = null;
      this.cachedGaze = null;
    }

    let metrics: PostureMetrics | null = this.cachedPose.metrics;
    let frameLandmarks: Point3[] | null = this.cachedPose.landmarks;
    let mode: ResolvedMode = this.cachedPose.mode;
    let score = this.cachedPose.score;

    if (doPose) {
      if (result) {
        const poseOk = !!(result.landmarks?.[0]?.length);
        if (poseOk) {
          const frame = resultToFrame(result, now);
          frameLandmarks = frame.landmarks;
          mode = this.resolveMode(frame.landmarks);
          const baseline = this.getBaseline();
          metrics = applyLeanIn(
            computeMetrics(frame.landmarks, frame.worldLandmarks, mode),
            baseline,
          );
          score = scoreFromMetrics(metrics, mode, baseline, settings.sensitivity);
          if (score >= 0) {
            this.smoothScore = ema(this.smoothScore, score, 0.25);
          }
        } else {
          frameLandmarks = null;
          metrics = null;
          score = -1;
        }
      } else {
        frameLandmarks = null;
        metrics = null;
        score = -1;
      }
      this.cachedPose = { landmarks: frameLandmarks, metrics, score, mode };
    }

    const poseOk = Boolean(frameLandmarks?.length);
    const faceOk = Boolean(this.cachedGaze?.facePresent);

    const presence = this.presence.update(
      {
        poseOk: poseOk && (metrics?.confidence ?? 1) >= 0.2,
        faceOk,
        confidence: metrics?.confidence ?? (poseOk ? 0.35 : 0),
        requireFace: settings.enableGaze && !!this.face,
        motion,
        luma: this.lastLuma ?? undefined,
      },
      now,
    );
    this.presenceReason = presence.reason;
    const present = presence.present;

    let wellness: WellnessSnapshot;
    if (!settings.enableGaze || !this.face) {
      wellness = EMPTY_WELLNESS;
      this.cachedWellness = wellness;
    } else if (doFace || !present) {
      wellness = this.wellness.update(
        this.cachedGaze ?? computeGazeSample(null),
        now,
        {
          breakEveryMin: settings.breakEveryMin,
          lowBlinkThresholdPerMin: settings.lowBlinkPerMin,
          luma: this.lastLuma,
          personPresent: present,
        },
      );
      this.cachedWellness = wellness;
    } else {
      wellness = this.cachedWellness;
    }

    if (!present) {
      wellness = {
        ...wellness,
        breakSuggested: false,
        advice:
          presence.reason === 'low light'
            ? 'Low light — waiting for a clearer view'
            : 'Away — timers paused',
      };
      const out = this.emptyTick(
        inferMs,
        wellness,
        false,
        this.disableStatsWrite ? frameLandmarks : null,
      );
      this.cbs.onTick(out);
      return;
    }

    if (
      settings.enableGaze &&
      wellness.gaze &&
      metrics &&
      metrics.leanIn > 0.2 &&
      (this.lastLuma == null || this.lastLuma >= 28) &&
      !wellness.metricsPaused
    ) {
      const extra = Math.round(metrics.leanIn * 15);
      wellness = {
        ...wellness,
        eyeStrain: Math.min(100, wellness.eyeStrain + extra),
      };
    }

    const out: AnalyzeTickResult = {
      landmarks: frameLandmarks,
      faceLandmarks: this.cachedFaceLandmarks,
      metrics,
      score,
      smoothScore: this.smoothScore < 0 ? score : this.smoothScore,
      mode,
      inferMs,
      personPresent: true,
      presenceReason: this.presenceReason,
      sceneLuma: this.lastLuma,
      wellness,
    };
    this.cbs.onTick(out);
    this.maybeWriteStats(out);
  }
}

export async function collectCalibration(
  camera: CameraManager,
  landmarker: LandmarkerHandle,
  mode: ResolvedMode,
  durationMs: number,
  onProgress?: (p: number) => void,
): Promise<{
  metrics: PostureMetrics;
  shoulderWidth: number;
  faceScale: number;
  noseShoulderRatio: number;
  samples: Point3[][];
}> {
  const samples: PostureMetrics[] = [];
  const lmSamples: Point3[][] = [];
  const start = performance.now();
  let last = 0;

  return new Promise((resolve, reject) => {
    const step = (now: number) => {
      const elapsed = now - start;
      onProgress?.(Math.min(1, elapsed / durationMs));
      if (elapsed >= durationMs) {
        if (samples.length < 3) {
          reject(new Error('Could not see you clearly — sit in frame and try again.'));
          return;
        }
        const avg = averageMetrics(samples);
        const lastLm = lmSamples[lmSamples.length - 1] ?? [];
        resolve({
          metrics: avg,
          shoulderWidth: avg.shoulderWidth,
          faceScale: faceScaleFromLandmarks(lastLm),
          noseShoulderRatio: avg.noseShoulderRatio,
          samples: lmSamples,
        });
        return;
      }

      if (now - last >= 100 && camera.isReady()) {
        last = now;
        const video = camera.getVideo()!;
        const result = landmarker.detect(video, Math.round(now));
        if (result?.landmarks?.[0]?.length) {
          const frame = resultToFrame(result, now);
          lmSamples.push(frame.landmarks);
          samples.push(computeMetrics(frame.landmarks, frame.worldLandmarks, mode));
        }
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
