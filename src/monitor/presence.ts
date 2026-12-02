/**
 * Hysteresis-based presence tracker.
 * Requires stable pose (+ face when enabled) before counting as present,
 * and a short absence grace before flipping to away.
 */

export interface PresenceSample {
  poseOk: boolean;
  faceOk: boolean;
  /** 0..1 pose confidence */
  confidence: number;
  /** Whether gaze/face tracking is enabled for this session */
  requireFace: boolean;
  /** Optional frame-diff motion energy 0..1 */
  motion?: number;
  /** Average luma 0..255 — very dark scenes treat pose-only as weaker */
  luma?: number;
}

export interface PresenceState {
  present: boolean;
  /** Seconds since last strong "present" signal */
  absentSeconds: number;
  /** Reason for current state (debug / UI) */
  reason: string;
}

const PRESENT_HOLD_MS = 600;
const ABSENT_GRACE_MS = 4000;
const CONF_MIN = 0.28;
const CONF_MIN_DIM = 0.4;

export class PresenceTracker {
  private present = false;
  private goodSince: number | null = null;
  private badSince: number | null = null;
  private lastGoodAt = 0;

  reset() {
    this.present = false;
    this.goodSince = null;
    this.badSince = null;
    this.lastGoodAt = 0;
  }

  update(sample: PresenceSample, now: number): PresenceState {
    const dim = sample.luma != null && sample.luma < 28;
    const confFloor = dim ? CONF_MIN_DIM : CONF_MIN;
    const strongPose = sample.poseOk && sample.confidence >= confFloor;
    // In dim light, require either a detected face or stronger pose confidence
    const dimOk = !dim || sample.faceOk || sample.confidence >= 0.5;
    // Only require slight motion when not yet present AND pose signal is borderline (no face, confidence < 0.45)
    const motionOk =
      this.present ||
      sample.motion == null ||
      sample.faceOk ||
      sample.confidence >= 0.45 ||
      sample.motion > 0.002;

    const rawGood = strongPose && dimOk && motionOk;

    if (rawGood) {
      this.badSince = null;
      this.lastGoodAt = now;
      if (this.goodSince == null) this.goodSince = now;
      if (!this.present && now - this.goodSince >= PRESENT_HOLD_MS) {
        this.present = true;
      }
    } else {
      this.goodSince = null;
      if (this.badSince == null) this.badSince = now;
      if (this.present && now - this.badSince >= ABSENT_GRACE_MS) {
        this.present = false;
      }
    }

    const absentSeconds = this.present
      ? 0
      : this.lastGoodAt
        ? Math.max(0, (now - this.lastGoodAt) / 1000)
        : this.badSince
          ? (now - this.badSince) / 1000
          : 0;

    let reason = this.present ? 'present' : 'away';
    if (!this.present) {
      if (!sample.poseOk) reason = 'no pose';
      else if (sample.confidence < confFloor) reason = 'low confidence';
      else if (dim && !dimOk) reason = 'low light';
      else if (!motionOk) reason = 'low motion';
      else reason = 'settling';
    }

    return { present: this.present, absentSeconds, reason };
  }

  isPresent(): boolean {
    return this.present;
  }
}

/** Average luma 0..255 from a video frame (tiny canvas sample). */
export function sampleVideoLuma(video: HTMLVideoElement): number | null {
  try {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return null;
    const cw = 32;
    const ch = 18;
    const canvas = sampleVideoLuma._canvas ?? document.createElement('canvas');
    sampleVideoLuma._canvas = canvas;
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, cw, ch);
    const data = ctx.getImageData(0, 0, cw, ch).data;
    let sum = 0;
    const n = cw * ch;
    for (let i = 0; i < data.length; i += 4) {
      // Rec. 601 luma
      sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    }
    return sum / n;
  } catch {
    return null;
  }
}

sampleVideoLuma._canvas = null as HTMLCanvasElement | null;

/** Frame-diff motion energy 0..1 using a tiny grayscale buffer. */
export class MotionSampler {
  private prev: Float32Array | null = null;
  private canvas: HTMLCanvasElement | null = null;

  reset() {
    this.prev = null;
  }

  sample(video: HTMLVideoElement): number {
    try {
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || !h) return 0;
      const cw = 24;
      const ch = 14;
      if (!this.canvas) this.canvas = document.createElement('canvas');
      this.canvas.width = cw;
      this.canvas.height = ch;
      const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return 0;
      ctx.drawImage(video, 0, 0, cw, ch);
      const data = ctx.getImageData(0, 0, cw, ch).data;
      const cur = new Float32Array(cw * ch);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        cur[p] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      }
      if (!this.prev || this.prev.length !== cur.length) {
        this.prev = cur;
        return 0.05; // unknown — don't block presence
      }
      let diff = 0;
      for (let i = 0; i < cur.length; i++) {
        diff += Math.abs(cur[i] - this.prev[i]);
      }
      this.prev = cur;
      // Normalize: full 255 swing on all pixels → 1
      return Math.min(1, diff / (cur.length * 255));
    } catch {
      return 0;
    }
  }
}

const IR_LABEL = /ir\b|infrared|hello|tof|depth|nir\b|near.?ir/i;

export function isIrCameraLabel(label: string): boolean {
  return IR_LABEL.test(label);
}

export function pickIrDevice(
  devices: { deviceId: string; label: string }[],
): { deviceId: string; label: string } | null {
  for (const d of devices) {
    if (isIrCameraLabel(d.label)) return d;
  }
  return null;
}
