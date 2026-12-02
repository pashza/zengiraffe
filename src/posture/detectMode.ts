import { LM, get, mid, vis } from './landmarks';
import type { Point3, ResolvedMode } from './types';

/**
 * Heuristic camera-position detection from a short window of pose landmarks.
 * Chin cam: face low in frame, looking somewhat down at cam, shoulders high.
 * Top cam: face high, classic FHP geometry.
 * Desk: more torso/hips visible, face mid-frame.
 * Side: strong left/right asymmetry (one ear/shoulder much more visible).
 */
export function detectCameraMode(samples: Point3[][]): ResolvedMode {
  if (samples.length === 0) return 'chin';

  let faceY = 0;
  let shoulderY = 0;
  let hipVis = 0;
  let sideBias = 0;
  let n = 0;

  for (const lms of samples) {
    const nose = get(lms, LM.NOSE);
    const ls = get(lms, LM.LEFT_SHOULDER);
    const rs = get(lms, LM.RIGHT_SHOULDER);
    const lh = get(lms, LM.LEFT_HIP);
    const rh = get(lms, LM.RIGHT_HIP);
    const le = get(lms, LM.LEFT_EAR);
    const re = get(lms, LM.RIGHT_EAR);
    if (!nose || !ls || !rs) continue;
    if (!vis(nose, 0.3) || !vis(ls, 0.3) || !vis(rs, 0.3)) continue;

    const sh = mid(ls, rs);
    faceY += nose.y;
    shoulderY += sh.y;
    if (vis(lh, 0.35) || vis(rh, 0.35)) hipVis += 1;

    const lv = le?.visibility ?? 0;
    const rv = re?.visibility ?? 0;
    sideBias += Math.abs(lv - rv);
    n += 1;
  }

  if (n === 0) return 'chin';

  faceY /= n;
  shoulderY /= n;
  hipVis /= n;
  sideBias /= n;

  // Strong single-side visibility → profile camera
  if (sideBias > 0.45) return 'side';

  // Hips often visible and face mid → desk / external
  if (hipVis > 0.55 && faceY > 0.28 && faceY < 0.55) return 'desk';

  // Face high in frame, shoulders below → top-of-screen cam
  if (faceY < 0.32 && shoulderY > faceY + 0.08) return 'top';

  // Face lower / cam under chin (laptop)
  if (faceY > 0.38 || shoulderY < 0.55) return 'chin';

  // Default: prefer chin for laptop-first users
  return faceY < 0.35 ? 'top' : 'chin';
}
