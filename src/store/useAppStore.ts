import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_SETTINGS,
  EMPTY_PERF,
  EMPTY_STATS,
  type AppScreen,
  type AppSettings,
  type CalibrationBaseline,
  type PerfStats,
  type Point3,
  type PostureMetrics,
  type ResolvedMode,
  type SessionStats,
  type SetupStep,
} from '@/posture/types';
import { EMPTY_WELLNESS, type WellnessSnapshot } from '@/wellness/gaze';

interface AppState {
  screen: AppScreen;
  setupStep: SetupStep;
  settings: AppSettings;
  calibration: CalibrationBaseline | null;
  calibrations: Record<string, CalibrationBaseline>;
  resolvedMode: ResolvedMode;
  score: number;
  smoothScore: number;
  metrics: PostureMetrics | null;
  landmarks: Point3[] | null;
  faceLandmarks: Point3[] | null;
  wellness: WellnessSnapshot;
  personPresent: boolean;
  presenceReason: string;
  cameraStatus: string;
  cameraDetail: string;
  mlReady: boolean;
  mlLoading: boolean;
  toast: string | null;
  stats: SessionStats;
  perf: PerfStats;
  calibrateProgress: number;

  setScreen: (s: AppScreen) => void;
  setSetupStep: (s: SetupStep) => void;
  patchSettings: (p: Partial<AppSettings>) => void;
  setCalibration: (c: CalibrationBaseline | null) => void;
  setResolvedMode: (m: ResolvedMode) => void;
  setLive: (p: {
    score: number;
    smoothScore: number;
    metrics: PostureMetrics | null;
    landmarks: Point3[] | null;
    faceLandmarks?: Point3[] | null;
    wellness?: WellnessSnapshot;
    personPresent: boolean;
    presenceReason?: string;
    inferMs?: number;
    analyzeFps?: number;
  }) => void;
  setCameraStatus: (status: string, detail?: string) => void;
  setMl: (p: {
    ready?: boolean;
    loading?: boolean;
    delegate?: PerfStats['delegate'];
    error?: string | null;
  }) => void;
  setToast: (t: string | null) => void;
  recordAlert: (kind?: 'posture' | 'wellness') => void;
  resetSession: () => void;
  setCalibrateProgress: (p: number) => void;
  resetCalibration: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      screen: 'landing',
      setupStep: 'camera',
      settings: { ...DEFAULT_SETTINGS },
      calibration: null,
      calibrations: {},
      resolvedMode: 'chin',
      score: -1,
      smoothScore: -1,
      metrics: null,
      landmarks: null,
      faceLandmarks: null,
      wellness: { ...EMPTY_WELLNESS },
      personPresent: false,
      presenceReason: 'away',
      cameraStatus: 'idle',
      cameraDetail: '',
      mlReady: false,
      mlLoading: false,
      toast: null,
      stats: { ...EMPTY_STATS },
      perf: { ...EMPTY_PERF },
      calibrateProgress: 0,

      setScreen: (screen) => set({ screen }),
      setSetupStep: (setupStep) => set({ setupStep }),
      patchSettings: (p) => set({ settings: { ...get().settings, ...p } }),
      setCalibration: (c) => {
        if (!c) {
          set({ calibration: null });
          return;
        }
        const key = c.deviceId ?? '_default';
        set({
          calibration: c,
          calibrations: { ...get().calibrations, [key]: c },
          resolvedMode: c.mode,
        });
      },
      setResolvedMode: (resolvedMode) => set({ resolvedMode }),
      setLive: ({
        score,
        smoothScore,
        metrics,
        landmarks,
        faceLandmarks,
        wellness,
        personPresent,
        presenceReason,
        inferMs,
        analyzeFps,
      }) => {
        const stats = { ...get().stats };
        if (stats.startedAt === 0) stats.startedAt = Date.now();
        if (smoothScore >= 0 && personPresent) {
          stats.samples += 1;
          stats.sumScore += smoothScore;
          if (smoothScore >= get().settings.threshold) stats.goodSamples += 1;
        }
        if (wellness && wellness.focus >= 0) {
          stats.focusSamples += 1;
          stats.sumFocus += wellness.focus;
        }
        const perf = { ...get().perf };
        if (inferMs != null) perf.inferMs = inferMs;
        if (analyzeFps != null) perf.analyzeFps = analyzeFps;
        set({
          score,
          smoothScore,
          metrics,
          landmarks,
          faceLandmarks: faceLandmarks === undefined ? get().faceLandmarks : faceLandmarks,
          wellness: wellness ?? get().wellness,
          personPresent,
          presenceReason: presenceReason ?? get().presenceReason,
          stats,
          perf,
        });
      },
      setCameraStatus: (cameraStatus, cameraDetail = '') => set({ cameraStatus, cameraDetail }),
      setMl: ({ ready, loading, delegate, error }) =>
        set({
          mlReady: ready ?? get().mlReady,
          mlLoading: loading ?? get().mlLoading,
          perf: {
            ...get().perf,
            delegate: delegate ?? get().perf.delegate,
            lastError: error === undefined ? get().perf.lastError : error,
          },
        }),
      setToast: (toast) => set({ toast }),
      recordAlert: (kind = 'posture') =>
        set({
          stats: {
            ...get().stats,
            alertCount:
              kind === 'posture' ? get().stats.alertCount + 1 : get().stats.alertCount,
            breakAlerts:
              kind === 'wellness' ? get().stats.breakAlerts + 1 : get().stats.breakAlerts,
          },
        }),
      resetSession: () => set({ stats: { ...EMPTY_STATS, startedAt: Date.now() } }),
      setCalibrateProgress: (calibrateProgress) => set({ calibrateProgress }),
      resetCalibration: () => {
        const id = get().settings.deviceId ?? '_default';
        const next = { ...get().calibrations };
        delete next[id];
        set({ calibration: null, calibrations: next });
      },
    }),
    {
      name: 'pose-giraffe-v1',
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return {
          ...current,
          ...p,
          settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) },
          stats: { ...EMPTY_STATS, ...(p.stats ?? {}) },
        };
      },
      partialize: (s) => ({
        settings: s.settings,
        calibration: s.calibration,
        calibrations: s.calibrations,
        resolvedMode: s.resolvedMode,
      }),
    },
  ),
);
