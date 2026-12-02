import { useEffect, useState, type ReactNode } from 'react';
import { CHIME_STYLES, playZenChime, unlockZenAudio, type ChimeStyle } from '@/audio/zenChime';
import type { CameraDevice } from '@/camera/CameraManager';
import type { RuntimeApi } from '@/hooks/usePostureRuntime';
import {
  ensureNotificationPermission,
  notificationPermissionLabel,
} from '@/monitor/alerts';
import {
  getAutostart,
  getOsType,
  isTauri,
  nativeNotify,
  setAutostart,
} from '@/native/tauriBridge';
import type { CameraMode } from '@/posture/types';
import { DEFAULT_SETTINGS } from '@/posture/types';
import { useAppStore } from '@/store/useAppStore';
import { EVIDENCE, EvidenceLink } from './EvidenceLink';

export function Settings({ runtime }: { runtime: RuntimeApi }) {
  const settings = useAppStore((s) => s.settings);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const setScreen = useAppStore((s) => s.setScreen);
  const resetCalibration = useAppStore((s) => s.resetCalibration);
  const setSetupStep = useAppStore((s) => s.setSetupStep);
  const setToast = useAppStore((s) => s.setToast);
  const calibration = useAppStore((s) => s.calibration);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [perm, setPerm] = useState(notificationPermissionLabel());
  const [desktop, setDesktop] = useState(false);
  const [osLabel, setOsLabel] = useState('OS');
  const [autostartOn, setAutostartOn] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);

  useEffect(() => {
    void runtime.listDevices().then(setDevices);
  }, [runtime]);

  useEffect(() => {
    const d = isTauri();
    setDesktop(d);
    if (!d) return;
    void getOsType().then((t) => {
      setOsLabel(t === 'windows' ? 'Windows' : t === 'macos' ? 'macOS' : t === 'linux' ? 'Linux' : 'OS');
    });
    void getAutostart().then((on) => {
      setAutostartOn(on);
      if (on !== settings.autostart) patchSettings({ autostart: on });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync once on mount
  }, []);

  const previewChime = async (style?: ChimeStyle) => {
    const s = style ?? settings.chimeStyle;
    await unlockZenAudio();
    await playZenChime({ kind: 'preview', style: s, volume: settings.chimeVolume });
  };

  const testNotify = async () => {
    await unlockZenAudio();
    await playZenChime({
      kind: 'preview',
      style: settings.chimeStyle,
      volume: settings.chimeVolume,
    });

    if (isTauri()) {
      const ok = await nativeNotify(
        'Zen Giraffe',
        'If you see this, native OS notifications work (even minimized).',
      );
      setToast(ok ? 'Native notification sent' : 'Native notification failed');
      return;
    }

    const ok = await ensureNotificationPermission();
    setPerm(notificationPermissionLabel());
    if (ok && typeof Notification !== 'undefined') {
      try {
        const reg =
          'serviceWorker' in navigator ? await navigator.serviceWorker.ready : null;
        const opts: NotificationOptions = {
          body: 'If you see this, OS notifications work (even minimized).',
          icon: '/giraffe.png',
          tag: `zen-giraffe-test-${Date.now()}`,
          silent: false,
          requireInteraction: true,
        };
        if (reg?.showNotification) await reg.showNotification('Zen Giraffe', opts);
        else new Notification('Zen Giraffe', opts);
        setToast('Notification sent — check the notification center');
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Notification failed');
      }
    } else if (notificationPermissionLabel() === 'denied') {
      setToast('Blocked — allow notifications for this site in browser/OS settings');
    } else {
      setToast('Permission not granted yet');
    }
  };

  const onAutostart = async (enabled: boolean) => {
    setAutostartBusy(true);
    try {
      await setAutostart(enabled);
      setAutostartOn(enabled);
      patchSettings({ autostart: enabled });
      setToast(
        enabled
          ? `Will start with ${osLabel} (tray only)`
          : `Removed from ${osLabel} startup`,
      );
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Autostart failed');
      const actual = await getAutostart().catch(() => false);
      setAutostartOn(actual);
    } finally {
      setAutostartBusy(false);
    }
  };

  const irDevices = devices.filter((d) => d.isIr);

  return (
    <div className="mx-auto min-h-full max-w-2xl px-4 py-8">
      <header className="mb-8 flex items-center justify-between">
        <div>
          <p className="eyebrow">Your preferences</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Settings</h2>
          <p className="mt-1 text-xs text-[var(--color-muted)]">Keep the cues useful, quiet, and personal.</p>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            className="text-sm text-[var(--color-muted)] hover:text-[var(--color-text)]"
            onClick={() => setScreen('stats')}
          >
            Stats
          </button>
          <button
            type="button"
            className="text-sm font-medium text-[var(--color-giraffe)]"
            onClick={() => setScreen('monitor')}
          >
            Done
          </button>
        </div>
      </header>

      <Section title="Work rhythm" action={<EvidenceLink {...EVIDENCE.focus}>Research</EvidenceLink>}>
        <Range
          label={`Focus interval (${settings.breakEveryMin} min)`}
          min={10}
          max={60}
          step={5}
          value={settings.breakEveryMin}
          onChange={(breakEveryMin) => patchSettings({ breakEveryMin })}
        />
        <p className="text-xs leading-5 text-[var(--color-muted)]">
          The timer follows this interval, then offers a five-minute reset. Choose a duration that suits the task rather than chasing a perfect number.
        </p>
      </Section>

      <Section title="Posture coach" action={<EvidenceLink {...EVIDENCE.posture}>Ergonomics</EvidenceLink>}>
        <label className="block text-sm">
          <span className="mb-1.5 block text-[var(--color-muted)]">Camera</span>
          <select
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5"
            value={settings.deviceId ?? ''}
            onChange={(e) => void runtime.switchDevice(e.target.value || null)}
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

        <Toggle
          label="Prefer IR / Hello camera if available"
          hint={
            irDevices.length
              ? `Found: ${irDevices.map((d) => d.label).join(', ')}`
              : 'Usually locked by the OS — RGB presence still works'
          }
          checked={settings.preferIrCamera}
          onChange={(preferIrCamera) => {
            patchSettings({ preferIrCamera });
            setToast(
              preferIrCamera
                ? 'IR preferred on next camera start (falls back to RGB)'
                : 'Using main webcam',
            );
          }}
        />

        <label className="block text-sm">
          <span className="mb-1.5 block text-[var(--color-muted)]">Camera mode</span>
          <select
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5"
            value={settings.cameraMode}
            onChange={(e) => patchSettings({ cameraMode: e.target.value as CameraMode })}
          >
            <option value="auto">Auto-detect</option>
            <option value="chin">Chin (laptop)</option>
            <option value="top">Top of screen</option>
            <option value="desk">Desk / external</option>
            <option value="side">Side (basic)</option>
          </select>
        </label>

        <Range
          label={`Alert threshold (${settings.threshold})`}
          min={40}
          max={90}
          value={settings.threshold}
          onChange={(threshold) => patchSettings({ threshold })}
        />
        <Range
          label={`Sensitivity (${settings.sensitivity.toFixed(1)}×)`}
          min={0.5}
          max={2}
          step={0.1}
          value={settings.sensitivity}
          onChange={(sensitivity) => patchSettings({ sensitivity })}
        />
        <Range
          label={`Grace before alert (${settings.graceSeconds}s)`}
          min={1}
          max={15}
          value={settings.graceSeconds}
          onChange={(graceSeconds) => patchSettings({ graceSeconds })}
        />
        <Range
          label={`Posture alert cooldown (${settings.cooldownSeconds}s)`}
          min={15}
          max={180}
          step={5}
          value={settings.cooldownSeconds}
          onChange={(cooldownSeconds) => patchSettings({ cooldownSeconds })}
        />

        <div className="zg-card p-3 text-sm text-[var(--color-muted)]">
          Calibration:{' '}
          {calibration
            ? `${calibration.mode} · ${new Date(calibration.createdAt).toLocaleString()}`
            : 'none'}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="zg-btn-ghost px-3 py-1.5 text-xs"
              onClick={() => {
                setSetupStep('calibrate');
                setScreen('setup');
              }}
            >
              Recalibrate
            </button>
            <button
              type="button"
              className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs text-[var(--color-bad)]"
              onClick={() => {
                resetCalibration();
                setToast('Calibration cleared');
              }}
            >
              Clear
            </button>
          </div>
        </div>
      </Section>

      {desktop && (
        <Section title="Desktop">
          <Toggle
            label={`Start with ${osLabel}`}
            hint="Launches in the tray only. Camera starts if you’re already calibrated."
            checked={autostartOn}
            disabled={autostartBusy}
            onChange={(v) => void onAutostart(v)}
          />
        </Section>
      )}

      <Section title="Eye & recovery signals" action={<EvidenceLink {...EVIDENCE.eyes}>Eye care</EvidenceLink>}>
        <Toggle
          label="Gaze / focus / eye strain / blink tracking"
          hint="Experimental. Enables face mesh + blendshapes; uses more CPU."
          checked={settings.enableGaze}
          onChange={(enableGaze) => {
            patchSettings({ enableGaze });
            void runtime
              .ensureMl()
              .then(({ faceReady }) => {
                if (!enableGaze) setToast('Gaze tracking off — posture only');
                else if (faceReady) setToast('Eye signals active');
              })
              .catch(() => {});
          }}
        />
        <Toggle
          label="Break / strain notifications"
          hint="Won’t re-nag until strain recovers. Pauses in low light and when you’re away."
          checked={settings.wellnessAlerts}
          onChange={(wellnessAlerts) => patchSettings({ wellnessAlerts })}
        />
        <Range
          label={`Low-blink threshold (${settings.lowBlinkPerMin}/min)`}
          min={6}
          max={20}
          value={settings.lowBlinkPerMin}
          onChange={(lowBlinkPerMin) => patchSettings({ lowBlinkPerMin })}
        />
      </Section>

      <Section title="Power">
        <Range
          label={`Analyze FPS when slouching (${settings.analyzeFps})`}
          min={1}
          max={10}
          value={settings.analyzeFps}
          onChange={(analyzeFps) => patchSettings({ analyzeFps })}
        />
        <Range
          label={`Eco FPS when good (${settings.ecoFps})`}
          min={0.5}
          max={5}
          step={0.5}
          value={settings.ecoFps}
          onChange={(ecoFps) => patchSettings({ ecoFps })}
        />
        <Toggle
          label="Use GPU (WebGL)"
          checked={settings.useGpu}
          onChange={(useGpu) => {
            patchSettings({ useGpu });
            setToast(useGpu ? 'Reloading ML on GPU (WebGL)…' : 'Reloading ML on CPU…');
            void runtime
              .reloadMl()
              .then(() => {
                const active = useAppStore.getState().perf.delegate;
                if (useGpu && active === 'CPU') {
                  setToast('WebGL GPU unavailable — using CPU');
                } else {
                  setToast(active === 'GPU' ? 'Using GPU (WebGL)' : 'Using CPU delegate');
                }
              })
              .catch(() => {});
          }}
        />
      </Section>

      <Section title="Alerts & sound">
        <Toggle
          label="Desktop notifications (minimized)"
          checked={settings.notifications}
          onChange={(notifications) => {
            patchSettings({ notifications });
            if (notifications) {
              void ensureNotificationPermission().then(() => setPerm(notificationPermissionLabel()));
            }
          }}
        />
        {!desktop && (
          <p className="text-xs text-[var(--color-muted)]">
            Permission: <span className="text-[var(--color-text)]">{perm}</span>
            {perm === 'denied' && ' — unblock in browser site settings'}
            {perm === 'default' && ' — click Test notification below'}
            {perm === 'granted' && ' — allow the browser in OS notification settings too'}
          </p>
        )}
        <Toggle
          label="Do-not-disturb (mute all alerts)"
          checked={settings.focusMode}
          onChange={(focusMode) => patchSettings({ focusMode })}
        />
        <Toggle
          label="Play chime on alerts"
          checked={settings.sound}
          onChange={(sound) => patchSettings({ sound })}
        />

        <div className="space-y-2">
          <span className="block text-sm text-[var(--color-muted)]">Chime style</span>
          <div className="grid gap-2">
            {CHIME_STYLES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  patchSettings({ chimeStyle: c.id });
                  void previewChime(c.id);
                }}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  settings.chimeStyle === c.id
                    ? 'border-[var(--color-giraffe)] bg-[var(--color-giraffe)]/15'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-2)]'
                }`}
              >
                <div className="text-sm font-medium">{c.label}</div>
                <div className="text-xs text-[var(--color-muted)]">{c.blurb}</div>
              </button>
            ))}
          </div>
        </div>

        <label className="block text-sm">
          <span className="mb-1 flex justify-between text-[var(--color-muted)]">
            <span>Chime volume</span>
            <span>{Math.round(settings.chimeVolume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            value={settings.chimeVolume}
            onChange={(e) => patchSettings({ chimeVolume: Number(e.target.value) })}
            onMouseUp={() => void previewChime()}
            onTouchEnd={() => void previewChime()}
            className="w-full accent-[var(--color-giraffe)]"
          />
          <span className="mt-1 block text-xs text-[var(--color-muted)]">
            Crank this up to cut through music. Default is loud.
          </span>
        </label>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="w-full rounded-xl border border-[var(--color-giraffe)]/40 bg-[var(--color-giraffe)]/10 py-2.5 text-sm text-[var(--color-giraffe)]"
            onClick={() => void previewChime()}
          >
            Preview chime
          </button>
          <button
            type="button"
            className="w-full rounded-xl border border-[var(--color-border)] py-2.5 text-sm"
            onClick={() => void testNotify()}
          >
            Test OS notification + chime
          </button>
        </div>
      </Section>

      <Section title="Display">
        <Toggle
          label="Show camera preview"
          checked={settings.showPreview}
          onChange={(showPreview) => patchSettings({ showPreview })}
        />
        <Toggle
          label="Show skeleton overlay"
          checked={settings.showSkeleton}
          onChange={(showSkeleton) => patchSettings({ showSkeleton })}
        />
        <Toggle
          label="Show perf HUD"
          checked={settings.showPerf}
          onChange={(showPerf) => patchSettings({ showPerf })}
        />
      </Section>

      <button
        type="button"
        className="mb-3 w-full rounded-xl border border-[var(--color-border)] py-2.5 text-sm text-[var(--color-muted)]"
        onClick={() => {
          patchSettings({ ...DEFAULT_SETTINGS, deviceId: settings.deviceId });
          setToast('Settings reset');
        }}
      >
        Reset settings to defaults
      </button>

      <button
        type="button"
        className="w-full rounded-xl border border-[var(--color-bad)]/40 py-2.5 text-sm text-[var(--color-bad)]"
        onClick={() => {
          runtime.stopAll();
          setScreen('landing');
        }}
      >
        Stop camera & exit
      </button>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="zg-card mb-5 space-y-4 p-5">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] pb-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-muted)]">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Range({
  label,
  min,
  max,
  step = 1,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block text-[var(--color-muted)]">{label}</span>
      <input
        type="range"
        className="w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--color-surface-2)]/65 px-3 py-3 text-sm ${
        disabled ? 'opacity-50' : ''
      }`}
    >
      <span className="min-w-0">
        <span className="block">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-[var(--color-muted)]">{hint}</span>}
      </span>
      <span
        role="switch"
        aria-checked={checked}
        className="zg-toggle"
        data-on={checked ? 'true' : 'false'}
      />
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
