import { useEffect, useMemo, useRef } from 'react';
import { CameraManager, type CameraDevice } from '@/camera/CameraManager';
import { createFaceLandmarker, type FaceHandle } from '@/ml/faceLandmarker';
import { createPoseLandmarker, type LandmarkerHandle } from '@/ml/poseLandmarker';
import { AlertController, ensureNotificationPermission } from '@/monitor/alerts';
import { AnalyzeLoop, collectCalibration } from '@/monitor/analyzeLoop';
import { detectCameraMode } from '@/posture/detectMode';
import type { CalibrationBaseline, Point3, ResolvedMode } from '@/posture/types';
import { exportStats, writeSnapshot, type SnapshotRecord } from '@/stats/db';
import { useAppStore } from '@/store/useAppStore';

export interface RuntimeApi {
  startCamera: (deviceId?: string | null) => Promise<void>;
  stopAll: () => void;
  listDevices: () => Promise<CameraDevice[]>;
  switchDevice: (deviceId: string | null) => Promise<void>;
  attachVideo: (el: HTMLVideoElement | null) => void;
  ensureMl: () => Promise<{ poseReady: boolean; faceReady: boolean }>;
  reloadMl: () => Promise<void>;
  startMonitoring: (opts?: { preview?: boolean }) => void;
  stopMonitoring: () => void;
  runCalibration: (durationMs?: number) => Promise<void>;
  getVideoEl: () => HTMLVideoElement | null;
  exportStats: (format: 'json' | 'csv', fromTs?: number, toTs?: number) => Promise<{ blob: Blob; filename: string }>;
  notifySessionBoundary: (message: string, phase: 'focus' | 'break') => void;
}

interface Engine {
  camera: CameraManager;
  landmarker: LandmarkerHandle | null;
  face: FaceHandle | null;
  loop: AnalyzeLoop | null;
  alerts: AlertController;
  writeAlertSnapshot: (kind: 'posture' | 'wellness') => void;
}

let singleton: Engine | null = null;

function getEngine(): Engine {
  if (!singleton) {
    const camera = new CameraManager({});
    const alerts = new AlertController({
      graceSeconds: 4,
      cooldownSeconds: 45,
      enabled: true,
      focusMode: false,
      sound: true,
      wellnessAlerts: true,
      chimeStyle: 'triangle',
      chimeVolume: 0.9,
    });
    const writeAlertSnapshot = (kind: 'posture' | 'wellness') => {
      const s = useAppStore.getState();
      const rec: SnapshotRecord = {
        ts: Date.now(),
        score: s.smoothScore >= 0 ? s.smoothScore : null,
        smoothScore: s.smoothScore >= 0 ? s.smoothScore : null,
        forwardHead: s.metrics?.forwardHead ?? null,
        headTilt: s.metrics?.headTilt ?? null,
        trunkLean: s.metrics?.trunkLean ?? null,
        shoulderAsym: s.metrics?.shoulderAsym ?? null,
        leanIn: s.metrics?.leanIn ?? null,
        focus: s.wellness?.focus ?? null,
        eyeStrain: s.wellness?.eyeStrain ?? null,
        tiredness: s.wellness?.tiredness ?? null,
        blinksPerMin: s.wellness?.blinksPerMin ?? null,
        screenGazeSeconds: s.wellness?.screenGazeSeconds ?? null,
        continuousWorkSeconds: s.wellness?.continuousWorkSeconds ?? null,
        personPresent: s.personPresent ? 1 : 0,
        alertPosture: kind === 'posture' ? 1 : 0,
        alertWellness: kind === 'wellness' ? 1 : 0,
      };
      void writeSnapshot(rec).catch(() => {});
    };
    singleton = { camera, landmarker: null, face: null, loop: null, alerts, writeAlertSnapshot };
  }
  return singleton;
}

function createRuntimeApi(eng: Engine): RuntimeApi {
  const api: RuntimeApi = {
    async listDevices() {
      return CameraManager.listDevices();
    },

    attachVideo(el) {
      eng.camera.setVideoElement(el);
    },

    getVideoEl() {
      return eng.camera.getVideo();
    },

    async startCamera(deviceId) {
      const store = useAppStore.getState();
      const { settings } = store;
      let wanted = deviceId ?? settings.deviceId;

      // Optional IR / Hello camera when user opts in and no explicit device chosen
      if (settings.preferIrCamera && !wanted) {
        try {
          const ir = await CameraManager.findIrDevice();
          if (ir) {
            wanted = ir.deviceId;
            store.setToast(`Using IR camera: ${ir.label}`);
          }
        } catch {
          /* ignore — fall through to default RGB */
        }
      }

      eng.camera.updateOptions({
        width: settings.captureWidth,
        height: settings.captureHeight,
        deviceId: wanted,
        onStatus: (status, detail) => {
          useAppStore.getState().setCameraStatus(status, detail);
        },
        onTrackEnded: () => {
          useAppStore.getState().setToast('Camera disconnected — reconnecting');
        },
      });
      try {
        await eng.camera.start(wanted);
      } catch (e) {
        // If IR preferred failed, fall back to default RGB once
        if (settings.preferIrCamera && wanted && wanted !== settings.deviceId) {
          store.setToast('IR camera unavailable — using main webcam');
          eng.camera.updateOptions({ deviceId: settings.deviceId });
          await eng.camera.start(settings.deviceId);
        } else {
          throw e;
        }
      }
      if (deviceId) store.patchSettings({ deviceId });
    },

    async switchDevice(deviceId) {
      useAppStore.getState().patchSettings({ deviceId });
      await eng.camera.switchDevice(deviceId);
      const key = deviceId ?? '_default';
      const cal = useAppStore.getState().calibrations[key] ?? null;
      if (cal) useAppStore.getState().setCalibration(cal);
    },

    stopAll() {
      eng.loop?.stop();
      eng.loop = null;
      eng.camera.stop();
      eng.landmarker?.close();
      eng.landmarker = null;
      eng.face?.close();
      eng.face = null;
      useAppStore.getState().setMl({ ready: false });
    },

    async ensureMl() {
      const store = useAppStore.getState();
      if (eng.landmarker && (!store.settings.enableGaze || eng.face)) {
        eng.loop?.setFace(store.settings.enableGaze ? eng.face : null);
        useAppStore.getState().setMl({
          ready: true,
          loading: false,
          delegate: eng.landmarker.delegate,
        });
        return { poseReady: Boolean(eng.landmarker), faceReady: Boolean(eng.face) };
      }
      store.setMl({ loading: true, error: null });
      try {
        if (!eng.landmarker) {
          eng.landmarker = await createPoseLandmarker(store.settings.useGpu, {
            onDelegateChange: (delegate) => {
              const s = useAppStore.getState();
              s.setMl({ delegate, error: null });
              if (delegate === 'CPU' && s.settings.useGpu) {
                s.setToast('WebGL GPU unavailable — switched to CPU');
              }
            },
            onError: (msg) => {
              useAppStore.getState().setMl({ error: msg });
            },
          });
          if (store.settings.useGpu && eng.landmarker.delegate === 'CPU') {
            store.setToast('WebGL GPU unavailable — using CPU');
          }
        }
        if (store.settings.enableGaze && !eng.face) {
          try {
            eng.face = await createFaceLandmarker(store.settings.useGpu, {
              onDelegateChange: (delegate) => {
                if (delegate === 'CPU') {
                  useAppStore.getState().setToast('Eye tracking switched to CPU');
                }
              },
              onError: (msg) => {
                console.warn(msg);
              },
            });
          } catch (fe) {
            console.warn('Face landmarker failed — gaze disabled', fe);
            eng.face = null;
            store.setToast('Gaze model failed to load — posture only');
          }
        }
        eng.loop?.setFace(store.settings.enableGaze ? eng.face : null);
        store.setMl({
          ready: true,
          loading: false,
          delegate: eng.landmarker.delegate,
          error: null,
        });
        return { poseReady: Boolean(eng.landmarker), faceReady: Boolean(eng.face) };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        store.setMl({ ready: false, loading: false, error: msg });
        store.setToast(`Model load failed: ${msg}`);
        throw e;
      }
    },

    async reloadMl() {
      const wasRunning = Boolean(eng.loop);
      eng.loop?.stop();
      eng.loop = null;
      eng.landmarker?.close();
      eng.landmarker = null;
      eng.face?.close();
      eng.face = null;
      await api.ensureMl();
      if (wasRunning) {
        api.startMonitoring();
      }
    },

    notifySessionBoundary(message, phase) {
      eng.alerts.notifySessionBoundary(message, phase);
    },

    startMonitoring(opts?: { preview?: boolean }) {
      if (!eng.landmarker) return;

      const store = useAppStore.getState();
      const modeSetting = store.settings.cameraMode;
      const cal = store.calibration;

      // If a real monitoring loop is already running, keep it so session stats
      // survive screen remounts; just nudge the locked mode if settings changed.
      if (eng.loop && !opts?.preview) {
        const desiredMode = modeSetting !== 'auto' ? modeSetting : cal?.mode ?? null;
        if (desiredMode) eng.loop.setLockedMode(desiredMode);
        return;
      }

      eng.loop?.stop();

      const loop = new AnalyzeLoop(
        eng.camera,
        eng.landmarker,
        eng.face,
        () => useAppStore.getState().settings,
        () => useAppStore.getState().calibration,
        () => {
          const s = useAppStore.getState().settings.cameraMode;
          return s === 'auto' ? 'auto' : s;
        },
        {
          onTick: (r) => {
            const st = useAppStore.getState();
            st.setResolvedMode(r.mode);
            if (r.landmarks?.length && st.perf.lastError) {
              st.setMl({ error: null });
            }
            st.setLive({
              score: r.score,
              smoothScore: r.smoothScore,
              metrics: r.metrics,
              landmarks: r.landmarks,
              faceLandmarks: r.faceLandmarks,
              wellness: r.wellness,
              personPresent: r.personPresent,
              presenceReason: r.presenceReason,
              inferMs: r.inferMs,
              analyzeFps: loop.getAnalyzeFps(),
            });
            const bad =
              r.personPresent &&
              r.smoothScore >= 0 &&
              r.smoothScore < st.settings.threshold;
            eng.alerts.tick(r.smoothScore, bad);
            if (r.personPresent) {
              eng.alerts.tickWellness(r.wellness, Date.now(), true);
            } else {
              eng.alerts.tickWellness(r.wellness, Date.now(), false);
            }
          },
          onModeDetected: (mode) => {
            useAppStore.getState().setResolvedMode(mode);
            useAppStore.getState().setToast(`Camera mode: ${mode}`);
          },
        },
        opts?.preview ?? false,
      );

      if (modeSetting !== 'auto') {
        loop.setLockedMode(modeSetting);
      } else if (cal) {
        loop.setLockedMode(cal.mode);
      }

      eng.loop = loop;
      if (!opts?.preview) useAppStore.getState().resetSession();
      loop.start();
    },

    stopMonitoring() {
      eng.loop?.stop();
      eng.loop = null;
    },

    async exportStats(format, fromTs, toTs) {
      return exportStats(format, fromTs, toTs);
    },

    async runCalibration(durationMs = 6000) {
      if (!eng.landmarker) await api.ensureMl();
      if (!eng.landmarker) throw new Error('ML not ready');

      eng.loop?.stop();
      eng.loop = null;

      const store = useAppStore.getState();
      store.setCalibrateProgress(0);

      let mode: ResolvedMode =
        store.settings.cameraMode === 'auto' ? 'chin' : store.settings.cameraMode;

      if (store.settings.cameraMode === 'auto' && eng.camera.isReady()) {
        const snap: Point3[][] = [];
        const video = eng.camera.getVideo()!;
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 80));
          const res = eng.landmarker.detect(video, Math.round(performance.now()) + i);
          if (res?.landmarks?.[0]) {
            snap.push(
              res.landmarks[0].map((p) => ({
                x: p.x,
                y: p.y,
                z: p.z,
                visibility: p.visibility,
              })),
            );
          }
        }
        if (snap.length) mode = detectCameraMode(snap);
      }

      let result: Awaited<ReturnType<typeof collectCalibration>>;
      try {
        result = await collectCalibration(
          eng.camera,
          eng.landmarker,
          mode,
          durationMs,
          (p) => store.setCalibrateProgress(p),
        );
      } catch (e) {
        const mlErr = useAppStore.getState().perf.lastError;
        if (mlErr) throw new Error(mlErr);
        throw e;
      }

      if (store.settings.cameraMode === 'auto' && result.samples.length) {
        mode = detectCameraMode(result.samples);
      }

      const baseline: CalibrationBaseline = {
        mode,
        deviceId: store.settings.deviceId,
        metrics: result.metrics,
        shoulderWidth: result.shoulderWidth,
        faceScale: result.faceScale,
        noseShoulderRatio: result.noseShoulderRatio,
        createdAt: Date.now(),
      };
      store.setCalibration(baseline);
      store.setResolvedMode(mode);
      store.setCalibrateProgress(1);

      if (store.settings.notifications) {
        void ensureNotificationPermission();
      }
    },
  };

  return api;
}

export function usePostureRuntime(): RuntimeApi {
  const engineRef = useRef(getEngine());
  const api = useMemo(() => createRuntimeApi(engineRef.current), []);

  useEffect(() => {
    const eng = engineRef.current;
    eng.camera.updateOptions({
      onStatus: (status, detail) => {
        useAppStore.getState().setCameraStatus(status, detail);
      },
      onTrackEnded: () => {
        useAppStore.getState().setToast('Camera disconnected — reconnecting');
      },
    });

    const applyAlerts = () => {
      const s = useAppStore.getState();
      eng.alerts.update({
        graceSeconds: s.settings.graceSeconds,
        cooldownSeconds: s.settings.cooldownSeconds,
        enabled: s.settings.notifications,
        focusMode: s.settings.focusMode,
        sound: s.settings.sound,
        wellnessAlerts: s.settings.wellnessAlerts,
        chimeStyle: s.settings.chimeStyle,
        chimeVolume: s.settings.chimeVolume,
        onAlert: (msg, kind) => {
          useAppStore.getState().setToast(msg);
          useAppStore.getState().recordAlert(kind);
          eng.writeAlertSnapshot(kind ?? 'posture');
        },
      });
    };
    applyAlerts();
    return useAppStore.subscribe(applyAlerts);
  }, []);

  return api;
}
