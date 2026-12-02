import { LM, clamp01, dist2, get, mid, safeAngle, vis } from './landmarks';
import type { CalibrationBaseline, Point3, PostureMetrics, ResolvedMode } from './types';
import { EMPTY_METRICS } from './types';

function conf(...pts: (Point3 | undefined)[]): number {
  const vs = pts.map((p) => p?.visibility ?? 0);
  if (vs.length === 0) return 0;
  return vs.reduce((a, b) => a + b, 0) / vs.length;
}

/**
 * Extract raw geometric metrics from pose landmarks (image + optional world).
 * Image coords: x,y in [0,1], y down. World: meters, y up-ish depending on model.
 */
export function computeMetrics(
  landmarks: Point3[],
  world: Point3[] | undefined,
  mode: ResolvedMode,
): PostureMetrics {
  const nose = get(landmarks, LM.NOSE);
  const le = get(landmarks, LM.LEFT_EAR);
  const re = get(landmarks, LM.RIGHT_EAR);
  const ls = get(landmarks, LM.LEFT_SHOULDER);
  const rs = get(landmarks, LM.RIGHT_SHOULDER);
  const lh = get(landmarks, LM.LEFT_HIP);
  const rh = get(landmarks, LM.RIGHT_HIP);
  const ley = get(landmarks, LM.LEFT_EYE);
  const rey = get(landmarks, LM.RIGHT_EYE);
  const ml = get(landmarks, LM.MOUTH_LEFT);
  const mr = get(landmarks, LM.MOUTH_RIGHT);

  if (!nose || !ls || !rs) {
    return { ...EMPTY_METRICS, confidence: 0 };
  }

  const sh = mid(ls, rs);
  const shoulderWidth = dist2(ls, rs);
  const earMid =
    le && re && vis(le, 0.25) && vis(re, 0.25)
      ? mid(le, re)
      : le && vis(le, 0.25)
        ? le
        : re && vis(re, 0.25)
          ? re
          : nose;

  // --- Head tilt (roll): ear or eye line vs horizontal
  let headTilt = 0;
  if (le && re && vis(le, 0.25) && vis(re, 0.25)) {
    headTilt = Math.abs(Math.atan2(re.y - le.y, re.x - le.x) * (180 / Math.PI));
    // near 0 is level; wrap if inverted
    if (headTilt > 90) headTilt = 180 - headTilt;
    headTilt = clamp01(headTilt / 25);
  } else if (ley && rey && vis(ley, 0.25) && vis(rey, 0.25)) {
    headTilt = Math.abs(Math.atan2(rey.y - ley.y, rey.x - ley.x) * (180 / Math.PI));
    if (headTilt > 90) headTilt = 180 - headTilt;
    headTilt = clamp01(headTilt / 25);
  }

  // --- Head yaw proxy: relative ear visibility / nose offset from shoulder mid
  let headYaw = 0;
  if (le && re) {
    const lv = le.visibility ?? 0;
    const rv = re.visibility ?? 0;
    const sum = lv + rv + 1e-6;
    headYaw = clamp01(Math.abs(lv - rv) / sum * 2);
  }
  const noseOffset = Math.abs(nose.x - sh.x) / Math.max(shoulderWidth, 0.05);
  headYaw = clamp01(Math.max(headYaw, (noseOffset - 0.15) / 0.5));

  // headPitch computed below after world landmarks are declared

  // --- Nose–shoulder vertical ratio (mode-sensitive)
  // Positive when nose is above shoulders in image (smaller y).
  const vert = sh.y - nose.y;
  const noseShoulderRatio = vert / Math.max(shoulderWidth, 0.05);

  // --- Forward head
  // Prefer world Z when available, but always keep a strong 2D turtling signal for chin cam.
  let forwardHead2d = 0;
  if (mode === 'chin') {
    // Turtling has two strong 2D signatures in chin cam:
    // 1) nose drops toward shoulder line (noseShoulderRatio shrinks)
    // 2) head comes closer to camera, so nose-to-shoulder distance grows vs shoulder width
    const ratioBased = clamp01((0.75 - noseShoulderRatio) / 0.45);
    const noseToShoulder = dist2(nose, sh) / Math.max(shoulderWidth, 0.05);
    const distBased = clamp01((noseToShoulder - 0.65) / 0.55);
    forwardHead2d = Math.max(ratioBased, distBased);
  } else {
    // Top/desk: smaller nose-shoulder separation + neck bend
    const neckLen = dist2(earMid, sh);
    forwardHead2d = clamp01(1 - neckLen / Math.max(shoulderWidth * 0.85, 0.05));
    if (lh && rh && vis(lh, 0.3) && vis(rh, 0.3)) {
      const hip = mid(lh, rh);
      const neckAngle = safeAngle(earMid, sh, hip);
      // upright ~180; forward head collapses angle
      const angScore = clamp01((160 - neckAngle) / 50);
      forwardHead2d = clamp01(forwardHead2d * 0.5 + angScore * 0.5);
    }
  }

  let forwardHead = forwardHead2d;
  const wNose = world?.[LM.NOSE];
  const wLs = world?.[LM.LEFT_SHOULDER];
  const wRs = world?.[LM.RIGHT_SHOULDER];
  const wLe = world?.[LM.LEFT_EAR];
  const wRe = world?.[LM.RIGHT_EAR];
  if (wNose && wLs && wRs) {
    const wSh = mid(wLs, wRs);
    const ear =
      wLe && wRe ? mid(wLe, wRe) : wLe ?? wRe ?? wNose;
    // MediaPipe: smaller (more negative) z = closer to camera.
    // Forward head → ear/nose closer than shoulders.
    const depthDelta = wSh.z - ear.z;
    const forwardHead3d = clamp01(depthDelta / 0.12);
    forwardHead = Math.max(forwardHead2d, forwardHead3d);
  }

  // --- Head pitch: how much the face is looking down (chin tuck / turtling)
  // Use 3D world landmarks when available; fallback to 2D face geometry.
  let headPitch = 0;
  const wEyeMid = world?.[LM.LEFT_EYE] && world?.[LM.RIGHT_EYE]
    ? mid(world[LM.LEFT_EYE], world[LM.RIGHT_EYE])
    : wNose;
  if (wNose && wEyeMid && wEyeMid !== wNose) {
    // Head up vector: nose - eyeMid. Upright = roughly +Y. Pitch = angle from vertical.
    const ux = wNose.x - wEyeMid.x;
    const uy = wNose.y - wEyeMid.y;
    const uz = wNose.z - wEyeMid.z;
    const len = Math.hypot(ux, Math.hypot(uy, uz));
    if (len > 1e-6) {
      const cosFromY = Math.abs(uy) / len;
      // cosFromY = 1 means perfectly upright; smaller = more pitched forward/down
      headPitch = clamp01((1 - cosFromY) / 0.35);
    }
  } else if (ml && mr && ley && rey && vis(ml, 0.2) && vis(mr, 0.2) && vis(ley, 0.2) && vis(rey, 0.2)) {
    // 2D fallback: ratio of eye-nose vs eye-mouth vertical distances.
    // Chin tuck makes the nose drop closer to mouth, compressing the lower face.
    const eyeMid = mid(ley, rey);
    const mouthMid = mid(ml, mr);
    const eyeToNose = Math.abs(nose.y - eyeMid.y);
    const eyeToMouth = Math.abs(mouthMid.y - eyeMid.y);
    if (eyeToMouth > 1e-6) {
      const ratio = eyeToNose / eyeToMouth;
      // upright ~0.55; chin tuck < 0.45 (nose closer to mouth)
      headPitch = clamp01((0.55 - ratio) / 0.25);
    }
  }

  // Side mode: use ear–shoulder–hip if one side dominates
  if (mode === 'side') {
    const useLeft = (le?.visibility ?? 0) >= (re?.visibility ?? 0);
    const ear = useLeft ? le : re;
    const shoulder = useLeft ? ls : rs;
    const hip = useLeft ? lh : rh;
    if (ear && shoulder && hip && vis(ear, 0.2) && vis(shoulder, 0.2)) {
      const ang = safeAngle(ear, shoulder, hip);
      forwardHead = clamp01((150 - ang) / 60);
    }
  }

  // --- Shoulder asymmetry
  const shoulderAsym = clamp01(Math.abs(ls.y - rs.y) / Math.max(shoulderWidth, 0.05) / 0.35);

  // --- Trunk lean
  let trunkLean = 0;
  if (lh && rh && (vis(lh, 0.25) || vis(rh, 0.25))) {
    const hip =
      vis(lh, 0.25) && vis(rh, 0.25) ? mid(lh, rh) : vis(lh, 0.25) ? lh : rh!;
    const leanX = Math.abs(sh.x - hip.x) / Math.max(shoulderWidth, 0.05);
    trunkLean = clamp01(leanX / 0.45);
    // Slouch: shoulders drop toward hips
    const torso = Math.abs(hip.y - sh.y);
    const slouch = clamp01(1 - torso / Math.max(shoulderWidth * 1.4, 0.08));
    trunkLean = clamp01(trunkLean * 0.4 + slouch * 0.6);
  }

  // leanIn filled later vs calibration; raw scale stored as shoulderWidth
  const coreConf = conf(nose, ls, rs);
  const bestEarVis = Math.max(le?.visibility ?? 0, re?.visibility ?? 0);
  const confidence = bestEarVis > 0.25 ? coreConf * 0.8 + bestEarVis * 0.2 : coreConf;

  return {
    forwardHead,
    headPitch,
    headTilt,
    headYaw,
    shoulderAsym,
    trunkLean,
    leanIn: 0,
    noseShoulderRatio,
    shoulderWidth,
    confidence,
  };
}

export function applyLeanIn(
  metrics: PostureMetrics,
  baseline: CalibrationBaseline | null,
): PostureMetrics {
  if (!baseline || baseline.shoulderWidth < 1e-4) {
    return metrics;
  }
  // Larger shoulders/face than baseline → closer to camera (lean in)
  const ratio = metrics.shoulderWidth / baseline.shoulderWidth;
  const leanIn = clamp01((ratio - 1.05) / 0.35);
  return { ...metrics, leanIn };
}

/** Mode-specific weights for scoring (sum ~1) */
function weights(mode: ResolvedMode): Record<keyof Pick<
  PostureMetrics,
  'forwardHead' | 'headPitch' | 'headTilt' | 'headYaw' | 'shoulderAsym' | 'trunkLean' | 'leanIn'
>, number> {
  switch (mode) {
    case 'chin':
      return {
        // Chin cam slouch is mostly head-forward / turtling; weight face angles heavily.
        forwardHead: 0.3,
        headPitch: 0.25,
        headTilt: 0.1,
        headYaw: 0.07,
        shoulderAsym: 0.1,
        trunkLean: 0.13,
        leanIn: 0.05,
      };
    case 'top':
      return {
        forwardHead: 0.35,
        headPitch: 0.15,
        headTilt: 0.12,
        headYaw: 0.1,
        shoulderAsym: 0.12,
        trunkLean: 0.16,
        leanIn: 0.1,
      };
    case 'desk':
      return {
        forwardHead: 0.28,
        headPitch: 0.12,
        headTilt: 0.1,
        headYaw: 0.08,
        shoulderAsym: 0.12,
        trunkLean: 0.22,
        leanIn: 0.16,
      };
    case 'side':
      return {
        forwardHead: 0.45,
        headPitch: 0.1,
        headTilt: 0.08,
        headYaw: 0.05,
        shoulderAsym: 0.07,
        trunkLean: 0.2,
        leanIn: 0.1,
      };
  }
}

/**
 * Score 0–100 from metrics relative to calibration baseline.
 * sensitivity > 1 = stricter.
 */
export function scoreFromMetrics(
  metrics: PostureMetrics,
  mode: ResolvedMode,
  baseline: CalibrationBaseline | null,
  sensitivity = 1,
): number {
  if (metrics.confidence < 0.25) return -1; // unknown / no person

  const m = applyLeanIn(metrics, baseline);
  const w = weights(mode);

  // Deviation from calibrated "good" raw badness channels
  const channels: (keyof typeof w)[] = [
    'forwardHead',
    'headPitch',
    'headTilt',
    'headYaw',
    'shoulderAsym',
    'trunkLean',
    'leanIn',
  ];

  let bad = 0;
  for (const k of channels) {
    let v = m[k];
    if (baseline) {
      const b = baseline.metrics[k] ?? 0;
      // only penalize worse than baseline
      v = clamp01((v - b) / Math.max(0.15, 1 - b));
    }
    bad += w[k] * v;
  }

  // Extra chin-mode: nose-shoulder collapse vs baseline (direct turtling signal)
  if (baseline && (mode === 'chin' || mode === 'top')) {
    const d = baseline.noseShoulderRatio - m.noseShoulderRatio;
    if (d > 0) {
      const pen = clamp01(d / Math.max(0.18, baseline.noseShoulderRatio * 0.4));
      bad = clamp01(bad + pen * (mode === 'chin' ? 0.25 : 0.1));
    }
  }

  bad = clamp01(bad * sensitivity);
  const score = Math.round((1 - bad) * 100);
  return Math.max(0, Math.min(100, score));
}

export function averageMetrics(list: PostureMetrics[]): PostureMetrics {
  if (list.length === 0) return { ...EMPTY_METRICS };
  const acc = { ...EMPTY_METRICS };
  const keys = Object.keys(acc) as (keyof PostureMetrics)[];
  for (const m of list) {
    for (const k of keys) acc[k] += m[k];
  }
  for (const k of keys) acc[k] /= list.length;
  return acc;
}

export function faceScaleFromLandmarks(landmarks: Point3[]): number {
  const le = get(landmarks, LM.LEFT_EAR);
  const re = get(landmarks, LM.RIGHT_EAR);
  const ls = get(landmarks, LM.LEFT_SHOULDER);
  const rs = get(landmarks, LM.RIGHT_SHOULDER);
  if (le && re && vis(le, 0.2) && vis(re, 0.2)) return dist2(le, re);
  if (ls && rs) return dist2(ls, rs) * 0.45;
  return 0;
}

/** EMA helper */
export function ema(prev: number, next: number, alpha: number): number {
  if (prev < 0) return next;
  return prev * (1 - alpha) + next * alpha;
}
