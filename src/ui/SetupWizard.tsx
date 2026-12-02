import { useEffect, useRef, useState } from 'react';
import { unlockZenAudio } from '@/audio/zenChime';
import type { CameraDevice } from '@/camera/CameraManager';
import type { RuntimeApi } from '@/hooks/usePostureRuntime';
import { ensureNotificationPermission } from '@/monitor/alerts';
import type { CameraMode, SetupStep } from '@/posture/types';
import { useAppStore } from '@/store/useAppStore';
import { EVIDENCE, EvidenceLink } from './EvidenceLink';
import { SkeletonOverlay } from './SkeletonOverlay';

const MODES: { id: CameraMode; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto-detect', hint: 'Infers chin / top / desk / side' },
  { id: 'chin', label: 'Chin (laptop)', hint: 'Camera below the screen' },
  { id: 'top', label: 'Top of screen', hint: 'iMac / cam above display' },
  { id: 'desk', label: 'Desk / external', hint: 'Webcam on desk or arm' },
  { id: 'side', label: 'Side (basic)', hint: 'Profile view — experimental' },
];

const STEPS: SetupStep[] = ['camera', 'calibrate', 'confirm'];

export function SetupWizard({ runtime }: { runtime: RuntimeApi }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const setupStep = useAppStore((s) => s.setupStep);
  const setSetupStep = useAppStore((s) => s.setSetupStep);
  const settings = useAppStore((s) => s.settings);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const landmarks = useAppStore((s) => s.landmarks);
  const calibrateProgress = useAppStore((s) => s.calibrateProgress);
  const resolvedMode = useAppStore((s) => s.resolvedMode);
  const calibration = useAppStore((s) => s.calibration);
  const setScreen = useAppStore((s) => s.setScreen);
  const setToast = useAppStore((s) => s.setToast);
  const mlLoading = useAppStore((s) => s.mlLoading);
  const perf = useAppStore((s) => s.perf);
  const presenceReason = useAppStore((s) => s.presenceReason);

  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [calibrating, setCalibrating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    runtime.attachVideo(videoRef.current);
    return () => runtime.attachVideo(null);
  }, [runtime]);

  useEffect(() => {
    void runtime.listDevices().then(setDevices);
  }, [runtime]);

  useEffect(() => {
    let cancelled = false;
    if (setupStep === 'camera' || setupStep === 'calibrate') {
      void runtime
        .ensureMl()
        .then(() => {
          if (!cancelled) runtime.startMonitoring({ preview: true });
        })
        .catch((e) => {
          if (!cancelled) {
            setError(e instanceof Error ? e.message : 'Could not load posture model');
          }
        });
    }
    return () => {
      cancelled = true;
      runtime.stopMonitoring();
    };
  }, [setupStep, runtime]);

  const onCalibrate = async () => {
    setCalibrating(true);
    setError(null);
    try {
      await unlockZenAudio();
      await ensureNotificationPermission();
      await runtime.runCalibration(6500);
      setSetupStep('confirm');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Calibration failed');
    } finally {
      setCalibrating(false);
    }
  };

  const finish = () => {
    runtime.startMonitoring();
    setScreen('monitor');
    setToast('Monitoring — sit tall.');
  };

  const stepIndex = STEPS.indexOf(setupStep);

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col px-4 py-8">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--color-muted)]">Setup</p>
          <h2 className="text-xl font-semibold tracking-tight">
            {setupStep === 'camera' && 'Camera & mode'}
            {setupStep === 'calibrate' && 'Calibrate good posture'}
            {setupStep === 'confirm' && 'Looking good?'}
          </h2>
        </div>
        <button
          type="button"
          className="text-sm text-[var(--color-muted)] hover:text-[var(--color-text)]"
          onClick={() => {
            runtime.stopAll();
            setScreen('landing');
          }}
        >
          Cancel
        </button>
      </header>

      <ol className="mb-6 flex gap-2">
        {STEPS.map((s, i) => (
          <li
            key={s}
            className={`h-1 flex-1 rounded-full transition-colors ${
              i <= stepIndex ? 'bg-[var(--color-giraffe)]' : 'bg-[var(--color-border)]'
            }`}
            aria-current={i === stepIndex ? 'step' : undefined}
          />
        ))}
      </ol>

      <div className="relative mb-6 aspect-video overflow-hidden rounded-2xl border border-[var(--color-border)] bg-black shadow-[var(--shadow-glow)]">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="h-full w-full scale-x-[-1] object-cover"
        />
        {settings.showSkeleton && (
          <SkeletonOverlay landmarks={landmarks} width={640} height={360} mirror />
        )}
        {(setupStep === 'camera' || setupStep === 'calibrate') && !calibrating && (
          <div className="pointer-events-none absolute left-3 top-3 max-w-[calc(100%-1.5rem)] rounded-full bg-black/65 px-3 py-1 text-xs text-white backdrop-blur-sm">
            {perf.lastError ? (
              <span className="text-[var(--color-bad)]">{perf.lastError}</span>
            ) : mlLoading ? (
              <span>Loading model…</span>
            ) : landmarks?.length ? (
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-[var(--color-good)]" />
                Pose detected
              </span>
            ) : presenceReason === 'low light' ? (
              <span>Low light — add light</span>
            ) : (
              <span>Sit in view of the camera</span>
            )}
          </div>
        )}
        {calibrating && (
          <div className="absolute inset-x-0 bottom-0 bg-black/60 px-4 py-3 backdrop-blur-sm">
            <div className="mb-1 flex justify-between text-xs">
              <span>Hold your best posture…</span>
              <span>{Math.round(calibrateProgress * 100)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-[var(--color-giraffe)] transition-all"
                style={{ width: `${calibrateProgress * 100}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {setupStep === 'camera' && (
        <div className="space-y-5">
          <label className="block text-sm">
            <span className="mb-1.5 block text-[var(--color-muted)]">Camera</span>
            <select
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5"
              value={settings.deviceId ?? ''}
              onChange={(e) => {
                const id = e.target.value || null;
                void runtime.switchDevice(id);
              }}
            >
              <option value="">Default</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                  {d.isIr ? ' (IR)' : ''}
                </option>
              ))}
            </select>
          </label>

          <div>
            <p className="mb-2 text-sm text-[var(--color-muted)]">Camera position</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => patchSettings({ cameraMode: m.id })}
                  className={`rounded-xl border px-3 py-2.5 text-left transition ${
                    settings.cameraMode === m.id
                      ? 'border-[var(--color-giraffe)] bg-[var(--color-giraffe)]/10'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-2)]'
                  }`}
                >
                  <div className="text-sm font-medium">{m.label}</div>
                  <div className="text-xs text-[var(--color-muted)]">{m.hint}</div>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={mlLoading}
            onClick={() => setSetupStep('calibrate')}
            className="zg-btn-primary w-full px-4 py-3"
          >
            Continue to calibration
          </button>
        </div>
      )}

      {setupStep === 'calibrate' && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <p className="text-sm leading-relaxed text-[var(--color-muted)]">
              Sit the way you want to be reminded to sit — shoulders relaxed, head stacked, not
              leaning into the screen. We&apos;ll sample for about 6 seconds and use that as your
              baseline.
            </p>
            <EvidenceLink {...EVIDENCE.posture}>Ergonomics</EvidenceLink>
          </div>
          {error && <p className="text-sm text-[var(--color-bad)]">{error}</p>}
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setSetupStep('camera')}
              className="zg-btn-ghost px-4 py-3 text-sm"
            >
              Back
            </button>
            <button
              type="button"
              disabled={calibrating}
              onClick={() => void onCalibrate()}
              className="zg-btn-primary flex-1 px-4 py-3"
            >
              {calibrating ? 'Calibrating…' : 'Start calibration'}
            </button>
          </div>
        </div>
      )}

      {setupStep === 'confirm' && (
        <div className="space-y-4">
          <div className="zg-card p-4 text-sm">
            <div className="mb-1 text-[var(--color-muted)]">Detected mode</div>
            <div className="text-lg font-medium capitalize text-[var(--color-giraffe)]">
              {calibration?.mode ?? resolvedMode}
            </div>
            <p className="mt-2 text-[var(--color-muted)]">
              You can override this anytime in Settings. Threshold and sensitivity stay adjustable
              while monitoring.
            </p>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setSetupStep('calibrate')}
              className="zg-btn-ghost px-4 py-3 text-sm"
            >
              Recalibrate
            </button>
            <button type="button" onClick={finish} className="zg-btn-primary flex-1 px-4 py-3">
              Start monitoring
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
