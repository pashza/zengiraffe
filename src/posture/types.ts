export type CameraMode = 'auto' | 'chin' | 'top' | 'desk' | 'side';

export type ResolvedMode = Exclude<CameraMode, 'auto'>;

export type AppScreen = 'landing' | 'setup' | 'monitor' | 'settings' | 'stats';

export type SetupStep = 'camera' | 'calibrate' | 'confirm';

export interface Point3 {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseFrame {
  landmarks: Point3[];
  worldLandmarks?: Point3[];
  timestamp: number;
}

export interface PostureMetrics {
  /** Forward head / neck flexion proxy 0..1 (higher = worse) */
  forwardHead: number;
  /** Head pitch / chin tuck 0..1 (higher = looking down/turtling) */
  headPitch: number;
  /** Head roll absolute deviation 0..1 */
  headTilt: number;
  /** Head yaw absolute deviation 0..1 */
  headYaw: number;
  /** Shoulder height asymmetry 0..1 */
  shoulderAsym: number;
  /** Trunk lean / slouch 0..1 */
  trunkLean: number;
  /** Lean-in via face/shoulder scale vs baseline 0..1 */
  leanIn: number;
  /** Nose vertical position relative to shoulders (mode-dependent) */
  noseShoulderRatio: number;
  /** Apparent face/upper-body scale (shoulder width) */
  shoulderWidth: number;
  /** Confidence 0..1 based on landmark visibility */
  confidence: number;
}

export interface CalibrationBaseline {
  mode: ResolvedMode;
  deviceId: string | null;
  /** Mean metrics while sitting "good" */
  metrics: PostureMetrics;
  shoulderWidth: number;
  faceScale: number;
  noseShoulderRatio: number;
  createdAt: number;
}

export interface SessionStats {
  startedAt: number;
  samples: number;
  goodSamples: number;
  alertCount: number;
  sumScore: number;
  breakAlerts: number;
  sumFocus: number;
  focusSamples: number;
}

export interface PerfStats {
  inferMs: number;
  analyzeFps: number;
  delegate: 'GPU' | 'CPU' | 'none';
  lastError: string | null;
}

export interface AppSettings {
  cameraMode: CameraMode;
  deviceId: string | null;
  /** Score below this is "bad" */
  threshold: number;
  /** Seconds below threshold before alert */
  graceSeconds: number;
  /** Seconds between alerts */
  cooldownSeconds: number;
  /** Target analysis FPS when posture is poor */
  analyzeFps: number;
  /** Target analysis FPS when posture is good (eco) */
  ecoFps: number;
  /** Cap camera capture */
  captureWidth: number;
  captureHeight: number;
  showPreview: boolean;
  showSkeleton: boolean;
  showPerf: boolean;
  notifications: boolean;
  focusMode: boolean;
  sound: boolean;
  /** 0..1 chime loudness (cuts through music when high) */
  chimeVolume: number;
  /** bowl | gong | triangle | wind */
  chimeStyle: 'bowl' | 'gong' | 'triangle' | 'wind';
  sensitivity: number;
  useGpu: boolean;
  /** Experimental: Face / gaze / wellness / blink tracking. Off by default. */
  enableGaze: boolean;
  /** Suggest break after N minutes continuous screen work */
  breakEveryMin: number;
  /** Blinks/min below this while staring raises eye-strain */
  lowBlinkPerMin: number;
  /** Notify on break / high strain */
  wellnessAlerts: boolean;
  /** Desktop: launch with OS (tray-only) */
  autostart: boolean;
  /** Try IR / Windows Hello camera if the OS exposes it */
  preferIrCamera: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  cameraMode: 'auto',
  deviceId: null,
  threshold: 65,
  graceSeconds: 4,
  cooldownSeconds: 45,
  analyzeFps: 5,
  ecoFps: 2,
  captureWidth: 640,
  captureHeight: 480,
  showPreview: false,
  showSkeleton: true,
  showPerf: false,
  notifications: true,
  focusMode: false,
  sound: true,
  chimeVolume: 0.9,
  chimeStyle: 'triangle',
  sensitivity: 1,
  useGpu: true,
  enableGaze: false,
  breakEveryMin: 25,
  lowBlinkPerMin: 12,
  wellnessAlerts: true,
  autostart: false,
  preferIrCamera: false,
};

export const EMPTY_METRICS: PostureMetrics = {
  forwardHead: 0,
  headPitch: 0,
  headTilt: 0,
  headYaw: 0,
  shoulderAsym: 0,
  trunkLean: 0,
  leanIn: 0,
  noseShoulderRatio: 0,
  shoulderWidth: 0,
  confidence: 0,
};

export const EMPTY_STATS: SessionStats = {
  startedAt: 0,
  samples: 0,
  goodSamples: 0,
  alertCount: 0,
  sumScore: 0,
  breakAlerts: 0,
  sumFocus: 0,
  focusSamples: 0,
};

export const EMPTY_PERF: PerfStats = {
  inferMs: 0,
  analyzeFps: 0,
  delegate: 'none',
  lastError: null,
};
