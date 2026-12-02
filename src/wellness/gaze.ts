import { clamp01 } from '@/posture/landmarks';
import type { Point3 } from '@/posture/types';

/** MediaPipe Face Mesh indices used for eyes / iris */
export const FACE = {
  // Left eye (subject's left = image right when mirrored; we use mesh indices as-is)
  LEFT_EYE_OUTER: 33,
  LEFT_EYE_INNER: 133,
  LEFT_EYE_TOP: 159,
  LEFT_EYE_TOP_2: 158,
  LEFT_EYE_BOTTOM: 145,
  LEFT_EYE_BOTTOM_2: 153,
  LEFT_IRIS: 468,
  // Right eye
  RIGHT_EYE_OUTER: 263,
  RIGHT_EYE_INNER: 362,
  RIGHT_EYE_TOP: 386,
  RIGHT_EYE_TOP_2: 385,
  RIGHT_EYE_BOTTOM: 374,
  RIGHT_EYE_BOTTOM_2: 380,
  RIGHT_IRIS: 473,
  NOSE_TIP: 1,
  FOREHEAD: 10,
  CHIN: 152,
} as const;

export interface GazeSample {
  /** EAR average both eyes; lower = more closed */
  ear: number;
  /** Iris horizontal offset in eye (-1 left .. +1 right) */
  gazeX: number;
  /** Iris vertical offset in eye (-1 up .. +1 down) */
  gazeY: number;
  /** Approx on-screen attention 0..1 (looking toward camera/center) */
  lookingAtScreen: number;
  /** Head pitch proxy from face box (positive = looking down) */
  headPitch: number;
  /** Head yaw proxy */
  headYaw: number;
  facePresent: boolean;
  /** Raw blink signal from blendshapes if available */
  blinkScore: number;
}

export interface WellnessSnapshot {
  /** 0100 attention / on-task estimate */
  focus: number;
  /** 0100 fatigue (higher = more tired) */
  tiredness: number;
  /** 0100 eye strain (higher = worse) */
  eyeStrain: number;
  /** blinks per minute (rolling) */
  blinksPerMin: number;
  /** seconds continuously looking at screen */
  screenGazeSeconds: number;
  /** seconds since last significant blink burst / rest */
  continuousWorkSeconds: number;
  /** recommendation string */
  advice: string;
  /** should take a break soon */
  breakSuggested: boolean;
  /** Eye metrics frozen (low light / poor signal) */
  metricsPaused: boolean;
  gaze: GazeSample | null;
}

export const EMPTY_WELLNESS: WellnessSnapshot = {
  focus: -1,
  tiredness: 0,
  eyeStrain: 0,
  blinksPerMin: 0,
  screenGazeSeconds: 0,
  continuousWorkSeconds: 0,
  advice: 'Looking for your face',
  breakSuggested: false,
  metricsPaused: false,
  gaze: null,
};

function dist(a: Point3, b: Point3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Standard Eye Aspect Ratio (Soukupová & Čech): two vertical lid pairs / horizontal.
 * More robust than a single top/bottom pair against mesh jitter.
 */
function earFor(
  landmarks: Point3[],
  outer: number,
  inner: number,
  top1: number,
  bottom1: number,
  top2: number,
  bottom2: number,
): number {
  const o = landmarks[outer];
  const i = landmarks[inner];
  const t1 = landmarks[top1];
  const b1 = landmarks[bottom1];
  const t2 = landmarks[top2];
  const b2 = landmarks[bottom2];
  if (!o || !i || !t1 || !b1) return 0.3;
  const horiz = dist(o, i) + 1e-6;
  const v1 = dist(t1, b1);
  const v2 = t2 && b2 ? dist(t2, b2) : v1;
  return (v1 + v2) / (2 * horiz);
}

function irisOffset(
  landmarks: Point3[],
  irisIdx: number,
  outer: number,
  inner: number,
  top: number,
  bottom: number,
): { x: number; y: number } {
  const iris = landmarks[irisIdx];
  const o = landmarks[outer];
  const i = landmarks[inner];
  const t = landmarks[top];
  const b = landmarks[bottom];
  if (!iris || !o || !i || !t || !b) return { x: 0, y: 0 };
  const midX = (o.x + i.x) / 2;
  const midY = (t.y + b.y) / 2;
  const halfW = Math.abs(i.x - o.x) / 2 + 1e-6;
  const halfH = Math.abs(b.y - t.y) / 2 + 1e-6;
  return {
    x: clamp01((iris.x - midX) / halfW / 2 + 0.5) * 2 - 1,
    y: clamp01((iris.y - midY) / halfH / 2 + 0.5) * 2 - 1,
  };
}

/**
 * MediaPipe face blendshapes use names like `eyeBlinkLeft` / `eyeBlinkRight`.
 * Prefer exact-ish matches so we don't pick up unrelated "eye…" shapes.
 */
function blendshapeBlinkScore(
  categories: { categoryName?: string; displayName?: string; score: number }[] | undefined,
): number {
  if (!categories?.length) return 0;
  let left = 0;
  let right = 0;
  let anyBlink = 0;
  for (const c of categories) {
    const n = (c.categoryName ?? c.displayName ?? '').toLowerCase().replace(/[_\s-]/g, '');
    if (!n) continue;
    if (n === 'eyeblinkleft' || n === 'blinkleft') left = Math.max(left, c.score);
    else if (n === 'eyeblinkright' || n === 'blinkright') right = Math.max(right, c.score);
    else if (n.includes('eyeblink') || n === 'blink') anyBlink = Math.max(anyBlink, c.score);
  }
  if (left > 0 || right > 0) {
    // Use max so a one-eyed wink still counts; average if both present.
    return left > 0 && right > 0 ? (left + right) / 2 : Math.max(left, right);
  }
  return anyBlink;
}

export function computeGazeSample(
  landmarks: Point3[] | null,
  blendshapes?: { categoryName?: string; displayName?: string; score: number }[],
): GazeSample {
  if (!landmarks || landmarks.length < 400) {
    return {
      ear: 0,
      gazeX: 0,
      gazeY: 0,
      lookingAtScreen: 0,
      headPitch: 0,
      headYaw: 0,
      facePresent: false,
      blinkScore: 0,
    };
  }

  const leftEar = earFor(
    landmarks,
    FACE.LEFT_EYE_OUTER,
    FACE.LEFT_EYE_INNER,
    FACE.LEFT_EYE_TOP,
    FACE.LEFT_EYE_BOTTOM,
    FACE.LEFT_EYE_TOP_2,
    FACE.LEFT_EYE_BOTTOM_2,
  );
  const rightEar = earFor(
    landmarks,
    FACE.RIGHT_EYE_OUTER,
    FACE.RIGHT_EYE_INNER,
    FACE.RIGHT_EYE_TOP,
    FACE.RIGHT_EYE_BOTTOM,
    FACE.RIGHT_EYE_TOP_2,
    FACE.RIGHT_EYE_BOTTOM_2,
  );
  const ear = (leftEar + rightEar) / 2;

  const leftIris = irisOffset(
    landmarks,
    FACE.LEFT_IRIS,
    FACE.LEFT_EYE_OUTER,
    FACE.LEFT_EYE_INNER,
    FACE.LEFT_EYE_TOP,
    FACE.LEFT_EYE_BOTTOM,
  );
  const rightIris = irisOffset(
    landmarks,
    FACE.RIGHT_IRIS,
    FACE.RIGHT_EYE_OUTER,
    FACE.RIGHT_EYE_INNER,
    FACE.RIGHT_EYE_TOP,
    FACE.RIGHT_EYE_BOTTOM,
  );
  const gazeX = (leftIris.x + rightIris.x) / 2;
  const gazeY = (leftIris.y + rightIris.y) / 2;

  const nose = landmarks[FACE.NOSE_TIP];
  const forehead = landmarks[FACE.FOREHEAD];
  const chin = landmarks[FACE.CHIN];
  let headPitch = 0;
  let headYaw = 0;
  if (nose && forehead && chin) {
    const faceH = Math.abs(chin.y - forehead.y) + 1e-6;
    // nose lower in face box  looking down
    headPitch = ((nose.y - forehead.y) / faceH - 0.45) * 2;
    headYaw = (nose.x - 0.5) * 2;
  }

  // Blendshapes are primary when available; EAR is a soft fallback (not binary).
  const blendBlink = blendshapeBlinkScore(blendshapes);
  // Soft EAR→score map: open eyes ~0.28 → 0, closed ~0.12 → ~1
  const earBlink = clamp01((0.24 - ear) / 0.12);
  const blinkScore = Math.max(blendBlink, earBlink * 0.85);

  // Looking at screen: eyes open, gaze near center, head mostly toward camera
  const gazeCenter = 1 - clamp01(Math.hypot(gazeX, gazeY) / 0.85);
  const headOk = 1 - clamp01(Math.hypot(headYaw, headPitch) / 1.2);
  const open = clamp01((ear - 0.12) / 0.15);
  const lookingAtScreen = clamp01(gazeCenter * 0.55 + headOk * 0.3 + open * 0.15);

  return {
    ear,
    gazeX,
    gazeY,
    lookingAtScreen,
    headPitch,
    headYaw,
    facePresent: true,
    blinkScore,
  };
}

/**
 * Stateful wellness tracker: blink rate, continuous screen time, focus/tiredness/strain.
 *
 * Blink detection uses an adaptive open-eye EAR baseline + MediaPipe blendshapes.
 * Fixed EAR cutoffs fail across people/distances (common symptom: stuck at 0–1 blinks/min).
 */
export class WellnessTracker {
  private blinkTimes: number[] = [];
  /** true while eyes are currently closed (inside a blink) */
  private inBlink = false;
  private blinkStartTs = 0;
  private lastBlinkAt = 0;
  /** rolling open-eye EAR baseline (per person / lighting) */
  private openEarBaseline = 0.28;
  /** recent EAR samples used to compute the open-eye percentile baseline */
  private openEarWindow: number[] = [];
  private screenGazeMs = 0;
  private awayMs = 0;
  private continuousWorkMs = 0;
  private lastTs = 0;
  private smoothFocus = -1;
  private smoothTired = 0;
  private smoothStrain = 0;
  private lowBlinkAccumMs = 0;
  private sessionStart = 0;
  private faceStableMs = 0;
  private openEarHistory: number[] = [];
  /** hysteresis: true once signal has been bad for > debounceMs */
  private signalBadHeld = false;
  private signalBadSince: number | null = null;
  private signalGoodSince: number | null = null;
  /** luma hysteresis state */
  private dimHeld = false;

  reset() {
    this.blinkTimes = [];
    this.inBlink = false;
    this.blinkStartTs = 0;
    this.lastBlinkAt = 0;
    this.openEarBaseline = 0.28;
    this.openEarWindow = [];
    this.screenGazeMs = 0;
    this.awayMs = 0;
    this.continuousWorkMs = 0;
    this.lastTs = 0;
    this.smoothFocus = -1;
    this.smoothTired = 0;
    this.smoothStrain = 0;
    this.lowBlinkAccumMs = 0;
    this.sessionStart = 0;
    this.faceStableMs = 0;
    this.openEarHistory = [];
    this.signalBadHeld = false;
    this.signalBadSince = null;
    this.signalGoodSince = null;
    this.dimHeld = false;
  }

  /**
   * @param now performance.now() or Date.now() ms
   * @param breakEveryMin settings: suggest break after this many minutes of continuous work
   */
  update(
    sample: GazeSample,
    now: number,
    opts: {
      breakEveryMin: number;
      lowBlinkThresholdPerMin: number;
      /** Average scene luma 0..255; low values freeze eye-strain growth */
      luma?: number | null;
      /** Hysteresis presence from RGB/IR tracker */
      personPresent?: boolean;
    },
  ): WellnessSnapshot {
    if (!this.sessionStart) this.sessionStart = now;
    const dt = this.lastTs ? Math.min(2000, Math.max(0, now - this.lastTs)) : 0;
    this.lastTs = now;

    // Hysteresis for luma thresholds so a single noisy frame doesn't flip UI text
    if (opts.luma != null) {
      if (opts.luma < 24) this.dimHeld = true;
      else if (opts.luma > 32) this.dimHeld = false;
    }
    const dim = this.dimHeld;
    const veryDim = opts.luma != null && opts.luma < 16;
    const away = opts.personPresent === false;

    if (away || !sample.facePresent) {
      this.awayMs += dt;
      this.faceStableMs = 0;
      this.screenGazeMs = Math.max(0, this.screenGazeMs - dt * 0.5);
      // being away is a real break — decay work + strain faster
      if (this.awayMs > 5000 || away) {
        this.continuousWorkMs = Math.max(0, this.continuousWorkMs - dt * 2.5);
        this.lowBlinkAccumMs = Math.max(0, this.lowBlinkAccumMs - dt * 2);
        this.smoothStrain = Math.max(0, this.smoothStrain - dt * 0.02);
        this.smoothTired = Math.max(0, this.smoothTired - dt * 0.015);
      }
      return {
        focus: this.smoothFocus < 0 ? -1 : Math.round(this.smoothFocus * 0.85),
        tiredness: Math.round(this.smoothTired),
        eyeStrain: Math.round(this.smoothStrain),
        blinksPerMin: this.bpm(now),
        screenGazeSeconds: this.screenGazeMs / 1000,
        continuousWorkSeconds: this.continuousWorkMs / 1000,
        advice: away
          ? 'Away — timers paused'
          : dim
            ? 'Low light — face hard to see'
            : 'Face not visible — pause or adjust camera',
        breakSuggested: false,
        metricsPaused: dim || away,
        gaze: sample,
      };
    }

    this.awayMs = 0;
    this.faceStableMs += dt;

    // --- Adaptive open-eye EAR baseline
    // During warm-up, collect all valid EAR samples; short blinks don't bias the
    // 80th-percentile baseline much. After warm-up, only add clearly open frames.
    const warmUp = this.faceStableMs < 2500;
    const looksOpen = warmUp ? sample.ear > 0.12 : sample.blinkScore < 0.35 && sample.ear > 0.12;
    if (looksOpen) {
      this.openEarWindow.push(sample.ear);
      if (this.openEarWindow.length > 40) this.openEarWindow.shift();
    }
    if (this.openEarWindow.length >= 10) {
      const sorted = [...this.openEarWindow].sort((a, b) => a - b);
      const idx = Math.floor(sorted.length * 0.8);
      this.openEarBaseline = sorted[idx] ?? sorted[sorted.length - 1];
    }

    // Open-eye EMA for jitter measurement only (not baseline)
    if (looksOpen) {
      this.openEarHistory.push(sample.ear);
      if (this.openEarHistory.length > 30) this.openEarHistory.shift();
    }
    let openEarJitter = 0;
    if (this.openEarHistory.length >= 8) {
      const mean = this.openEarHistory.reduce((a, b) => a + b, 0) / this.openEarHistory.length;
      let v = 0;
      for (const e of this.openEarHistory) v += (e - mean) ** 2;
      openEarJitter = Math.sqrt(v / this.openEarHistory.length);
    }
    // Don't treat normal blink variance as bad signal — only open-eye mesh noise
    const calibrating = this.faceStableMs < 1200 || this.openEarWindow.length < 10;
    const badNow = dim || veryDim || openEarJitter > 0.15 || calibrating;
    // Hysteresis on signalBad so noisy frames don't freeze/unfreeze UI every tick
    if (badNow) {
      this.signalGoodSince = null;
      if (this.signalBadSince == null) this.signalBadSince = now;
      if (!this.signalBadHeld && now - this.signalBadSince >= 350) {
        this.signalBadHeld = true;
      }
    } else {
      this.signalBadSince = null;
      if (this.signalGoodSince == null) this.signalGoodSince = now;
      if (this.signalBadHeld && now - this.signalGoodSince >= 450) {
        this.signalBadHeld = false;
      }
    }
    const signalBad = this.signalBadHeld;

    // --- Blink state machine (close → open edge = 1 blink)
    // Relative EAR drop vs this person's baseline; blendshapes as strong prior.
    const closeRatio = dim ? 0.66 : 0.72;
    const openRatio = dim ? 0.84 : 0.88;
    const earClose = sample.ear < this.openEarBaseline * closeRatio;
    const earOpen = sample.ear > this.openEarBaseline * openRatio;
    const blendClose = sample.blinkScore > (dim ? 0.4 : 0.28);
    const blendOpen = sample.blinkScore < (dim ? 0.22 : 0.18);

    // blendshapes are primary when reliable; EAR fallback with hysteresis
    const eyesClosed = blendClose || (earClose && !blendOpen);
    const eyesOpen = blendOpen || earOpen;

    if (!this.inBlink) {
      if (eyesClosed && !calibrating && !veryDim) {
        this.inBlink = true;
        this.blinkStartTs = now;
      }
    } else {
      const closedMs = now - this.blinkStartTs;
      // Valid human blink ~60–600ms; longer = sustained close / track loss
      const reopen = eyesOpen || (earOpen && sample.blinkScore < 0.35);
      if (reopen || closedMs > 900) {
        if (
          reopen &&
          closedMs >= 40 &&
          closedMs <= 800 &&
          now - this.lastBlinkAt > 160 // refractory — avoid double-count
        ) {
          this.blinkTimes.push(now);
          this.lastBlinkAt = now;
        }
        this.inBlink = false;
        this.blinkStartTs = 0;
      }
    }

    const blinking = this.inBlink;
    // keep 60s window
    const cutoff = now - 60_000;
    this.blinkTimes = this.blinkTimes.filter((t) => t >= cutoff);
    const bpm = this.bpm(now);

    const onScreen = sample.lookingAtScreen >= 0.55 && !blinking;
    if (onScreen && !signalBad) {
      this.screenGazeMs += dt;
      this.continuousWorkMs += dt;
    } else if (sample.lookingAtScreen < 0.35 || signalBad) {
      this.screenGazeMs = Math.max(0, this.screenGazeMs - dt * (signalBad ? 0.35 : 1));
      // looking away / bad signal counts as rest
      this.continuousWorkMs = Math.max(
        0,
        this.continuousWorkMs - dt * (signalBad ? 0.8 : 1.5),
      );
    }

    // Low blink while on screen — only accumulate with good lighting/signal
    if (
      !signalBad &&
      onScreen &&
      bpm < opts.lowBlinkThresholdPerMin &&
      this.continuousWorkMs > 45_000 &&
      this.faceStableMs > 8000
    ) {
      this.lowBlinkAccumMs += dt;
    } else {
      this.lowBlinkAccumMs = Math.max(
        0,
        this.lowBlinkAccumMs - dt * (signalBad ? 1.2 : 0.5),
      );
    }

    // --- Focus 0100: on-screen gaze + open eyes + stable head + time-of-day circadian
    let focusRaw =
      sample.lookingAtScreen * 70 +
      clamp01((sample.ear - 0.15) / 0.12) * 15 +
      (1 - clamp01(Math.abs(sample.headYaw))) * 15;
    // Circadian focus curve: peak mid-morning (10) and late afternoon (15); dip post-lunch (13-14)
    const wall = new Date();
    const hour = wall.getHours() + wall.getMinutes() / 60;
    const circadianBoost =
      hour >= 5 && hour < 10
        ? ((hour - 5) / 5) * 10 // ramp up morning
        : hour >= 10 && hour < 13
          ? 10 // morning peak
          : hour >= 13 && hour < 15
            ? -8 // post-lunch dip
            : hour >= 15 && hour < 19
              ? 8 // afternoon rebound
              : hour >= 19 && hour < 22
                ? -5 // evening fade
                : -15;
    focusRaw += circadianBoost;
    // prolonged continuous work without breaks slightly reduces "fresh focus"
    const workMin = this.continuousWorkMs / 60000;
    if (workMin > opts.breakEveryMin * 0.8) {
      focusRaw *= 0.85;
    }
    focusRaw = clamp01(focusRaw / 100) * 100;
    this.smoothFocus =
      this.smoothFocus < 0 ? focusRaw : this.smoothFocus * 0.85 + focusRaw * 0.15;

    // --- Tiredness: low blink (or very high), long continuous work, droopy EAR, looking down
    const sessionMin = (now - this.sessionStart) / 60000;
    let tired =
      clamp01(workMin / Math.max(opts.breakEveryMin, 1)) * 40 +
      clamp01(sessionMin / 90) * 20 +
      (!signalBad && bpm < 8 ? clamp01((8 - bpm) / 8) * 25 : 0) +
      (bpm > 28 ? clamp01((bpm - 28) / 20) * 15 : 0) +
      (!signalBad ? clamp01(0.22 - sample.ear) * 20 : 0) +
      clamp01(sample.headPitch) * 10;
    tired = clamp01(tired / 100) * 100;
    this.smoothTired = this.smoothTired * 0.9 + tired * 0.1;

    // --- Eye strain: freeze growth when signal is bad (dark room false positives)
    if (signalBad) {
      this.smoothStrain = Math.max(0, this.smoothStrain * 0.985 - 0.15);
      if (this.smoothStrain > 45) this.smoothStrain = Math.min(this.smoothStrain, 45);
    } else {
      let strain =
        clamp01(this.lowBlinkAccumMs / 120_000) * 45 +
        clamp01(this.screenGazeMs / (opts.breakEveryMin * 60_000)) * 30 +
        (bpm < opts.lowBlinkThresholdPerMin && this.faceStableMs > 15_000 ? 15 : 0) +
        clamp01(Math.abs(sample.gazeY)) * 10;
      strain = clamp01(strain / 100) * 100;
      this.smoothStrain = this.smoothStrain * 0.9 + strain * 0.1;
    }

    const breakEveryMs = opts.breakEveryMin * 60_000;
    const breakSuggested =
      !signalBad &&
      (this.continuousWorkMs >= breakEveryMs ||
        this.smoothStrain >= 70 ||
        this.smoothTired >= 75);

    let advice = 'Solid focus — keep it up';
    if (signalBad) {
      advice = dim
        ? 'Low light — eye metrics paused'
        : 'Calibrating eye signal — hold still a moment';
    } else if (!onScreen && sample.lookingAtScreen < 0.4) {
      advice = 'Eyes off screen — good micro-break';
    } else if (breakSuggested) {
      advice = 'Time for a break — 20-20-20: look 20ft away for 20s';
    } else if (this.smoothStrain >= 55) {
      advice = 'Eye strain rising — blink fully and soften your gaze';
    } else if (this.smoothTired >= 55) {
      advice = 'Fatigue building — stretch or stand for a minute';
    } else if (this.smoothFocus < 45) {
      advice = 'Attention drifting — refocus or take a short reset';
    } else if (bpm < opts.lowBlinkThresholdPerMin && onScreen) {
      advice = 'Blinking less than usual — remember full blinks';
    }

    return {
      focus: Math.round(this.smoothFocus),
      tiredness: Math.round(this.smoothTired),
      eyeStrain: Math.round(this.smoothStrain),
      blinksPerMin: Math.round(bpm * 10) / 10,
      screenGazeSeconds: this.screenGazeMs / 1000,
      continuousWorkSeconds: this.continuousWorkMs / 1000,
      advice,
      breakSuggested,
      metricsPaused: signalBad,
      gaze: sample,
    };
  }

  private bpm(now: number): number {
    const cutoff = now - 60_000;
    const recent = this.blinkTimes.filter((t) => t >= cutoff);
    if (recent.length === 0) return 0;
    // Always normalize to a full 60s window so early session doesn't explode rates,
    // and a single blink doesn't report as "1/min forever" after the first second.
    const sessionMs = this.sessionStart ? Math.max(1, now - this.sessionStart) : 60_000;
    const windowMs = Math.min(60_000, Math.max(sessionMs, 15_000));
    return (recent.length / windowMs) * 60_000;
  }
}
