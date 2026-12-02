import { useEffect, useMemo, useRef, useState } from 'react';
import type { RuntimeApi } from '@/hooks/usePostureRuntime';
import { useAppStore } from '@/store/useAppStore';
import { getDaySummaries, type DaySummary } from '@/stats/db';
import { EvidenceLink, EVIDENCE } from '@/ui/EvidenceLink';
import { FocusSession } from '@/ui/FocusSession';
import { GitGraph } from '@/ui/GitGraph';
import { ScoreRing } from './ScoreRing';
import { SkeletonOverlay } from './SkeletonOverlay';

function fmtMin(sec: number): string {
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

function barColor(value: number, invert = false): string {
  const v = invert ? 100 - value : value;
  if (v >= 70) return 'var(--color-good)';
  if (v >= 45) return 'var(--color-warn)';
  return 'var(--color-bad)';
}

export function Monitor({ runtime }: { runtime: RuntimeApi }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [history, setHistory] = useState<DaySummary[]>([]);
  const settings = useAppStore((s) => s.settings);
  const smoothScore = useAppStore((s) => s.smoothScore);
  const landmarks = useAppStore((s) => s.landmarks);
  const personPresent = useAppStore((s) => s.personPresent);
  const presenceReason = useAppStore((s) => s.presenceReason);
  const resolvedMode = useAppStore((s) => s.resolvedMode);
  const cameraStatus = useAppStore((s) => s.cameraStatus);
  const metrics = useAppStore((s) => s.metrics);
  const wellness = useAppStore((s) => s.wellness);
  const stats = useAppStore((s) => s.stats);
  const perf = useAppStore((s) => s.perf);
  const setScreen = useAppStore((s) => s.setScreen);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const setToast = useAppStore((s) => s.setToast);

  useEffect(() => {
    runtime.attachVideo(videoRef.current);
    return () => runtime.attachVideo(null);
  }, [runtime, settings.showPreview]);

  useEffect(() => {
    let cancelled = false;
    void runtime
      .ensureMl()
      .then(() => {
        if (!cancelled) runtime.startMonitoring();
      })
      .catch((e) => {
        if (!cancelled) {
          setToast(e instanceof Error ? e.message : 'Could not load posture model');
        }
      });
    void getDaySummaries(90).then(setHistory);
    return () => {
      cancelled = true;
    };
  }, [runtime, setToast]);

  const goodPct = stats.samples > 0 ? Math.round((stats.goodSamples / stats.samples) * 100) : 0;
  const avgFocus = stats.focusSamples > 0 ? Math.round(stats.sumFocus / stats.focusSamples) : 0;

  const historyTotals = useMemo(() => {
    const totalMin = history.reduce((sum, day) => sum + day.minutes, 0);
    const slouchMin = history.reduce((sum, day) => sum + day.slouchMinutes, 0);
    return { totalMin, goodMin: Math.max(0, totalMin - slouchMin) };
  }, [history]);

  const statusLabel =
    cameraStatus === 'reconnecting'
      ? 'Reconnecting camera'
      : cameraStatus === 'error'
        ? 'Camera needs attention'
        : perf.lastError
          ? perf.lastError
          : !personPresent
            ? presenceReason === 'low light'
              ? 'Low light — waiting for a clearer view'
              : 'Away — body timers paused'
            : wellness.metricsPaused
              ? 'Low light — eye signals paused'
              : wellness.breakSuggested
                ? 'A reset would help now'
                : smoothScore >= 0 && smoothScore < settings.threshold
                  ? 'Ease back toward your baseline'
                  : 'Comfortably aligned';

  const statusTone =
    !personPresent || cameraStatus === 'error' || cameraStatus === 'reconnecting'
      ? 'muted'
      : wellness.breakSuggested || (smoothScore >= 0 && smoothScore < settings.threshold)
        ? 'attention'
        : 'good';

  return (
    <main className="mx-auto flex min-h-full max-w-6xl flex-col px-4 py-5 sm:px-7 sm:py-7">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img src="/giraffe.png" alt="" className="h-9 w-9 rounded-xl shadow-[var(--shadow-glow)]" />
          <div>
            <h1 className="text-sm font-semibold leading-tight tracking-tight">Zen Giraffe</h1>
            <p className="mt-0.5 text-[11px] text-[var(--color-muted)]">Focus well. Feel better.</p>
          </div>
        </div>
        <nav className="flex items-center gap-1" aria-label="App navigation">
          <button
            type="button"
            onClick={() => patchSettings({ focusMode: !settings.focusMode })}
            className={`nav-pill ${settings.focusMode ? 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-giraffe)]' : ''}`}
            title="Pause posture and wellbeing notifications"
          >
            {settings.focusMode ? 'Nudges paused' : 'Pause nudges'}
          </button>
          <button type="button" onClick={() => setScreen('stats')} className="nav-pill">Insights</button>
          <button type="button" onClick={() => setScreen('settings')} className="nav-pill">Settings</button>
          <button
            type="button"
            onClick={() => {
              runtime.stopAll();
              setScreen('landing');
            }}
            className="nav-pill"
            title="Turn off camera and return home"
          >
            End session
          </button>
        </nav>
      </header>

      <section className="mb-7 mt-10">
        <p className="eyebrow">Your workday</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">What matters now?</h2>
        <p className="mt-2 text-sm text-[var(--color-muted)]">Choose one outcome. Zen Giraffe will keep the physical side of focus in view.</p>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
        <FocusSession
          minutes={settings.breakEveryMin}
          onBoundaryNotify={runtime.notifySessionBoundary}
        />

        <section className="zg-card flex flex-col p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Body check</p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight">Your baseline</h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => patchSettings({ showPreview: !settings.showPreview })}
                className="text-xs font-semibold text-[var(--color-muted)] hover:text-[var(--color-giraffe)]"
              >
                {settings.showPreview ? 'Hide camera' : 'Show camera'}
              </button>
              <EvidenceLink {...EVIDENCE.posture}>Ergonomics</EvidenceLink>
            </div>
          </div>
          <div className="flex flex-1 flex-col items-center justify-center py-5">
            <ScoreRing score={personPresent ? smoothScore : -1} threshold={settings.threshold} size={160} />
            <p
              className={`mt-3 rounded-full px-3 py-1.5 text-center text-xs font-medium ${
                statusTone === 'attention'
                  ? 'bg-[var(--color-warn)]/10 text-[var(--color-warn)]'
                  : statusTone === 'good'
                    ? 'bg-[var(--color-good)]/10 text-[var(--color-good)]'
                    : 'bg-[var(--color-surface-2)] text-[var(--color-muted)]'
              }`}
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {statusLabel}
            </p>
          </div>
          <p className="text-center text-[11px] leading-5 text-[var(--color-muted)]">A personal comparison to your calibration—not a medical assessment.</p>
        </section>
      </div>

      {settings.showPreview && (
        <section className="zg-card mt-5 overflow-hidden p-3">
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-[#152019]">
            <video ref={videoRef} playsInline muted autoPlay className="h-full w-full scale-x-[-1] object-cover" />
            {settings.showSkeleton && personPresent && <SkeletonOverlay landmarks={landmarks} width={640} height={360} mirror />}
            {!personPresent && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/45 px-4 text-center text-sm text-white/80">
                {perf.lastError
                  ? perf.lastError
                  : presenceReason === 'low light'
                    ? 'Low light — waiting for a clearer view'
                    : 'Looking for you…'}
              </div>
            )}
          </div>
        </section>
      )}
      {!settings.showPreview && (
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          aria-hidden="true"
          className="pointer-events-none fixed bottom-0 right-0 h-px w-px opacity-[0.01]"
        />
      )}

      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Recovery signals</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Health supports the work</h2>
          </div>
          <div className="flex gap-3">
            <EvidenceLink {...EVIDENCE.eyes}>Eye care</EvidenceLink>
            <EvidenceLink {...EVIDENCE.movement}>Movement</EvidenceLink>
          </div>
        </div>

        {settings.enableGaze ? (
          <div className="zg-card grid divide-y divide-[var(--color-border)] overflow-hidden sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Meter label="Attention signal" value={personPresent && !wellness.metricsPaused ? wellness.focus : -1} copy="A directional cue from gaze and head position—not a measure of your ability." />
            <Meter label="Eye strain signal" value={personPresent && !wellness.metricsPaused ? wellness.eyeStrain : -1} invert copy={`${wellness.blinksPerMin.toFixed(0)} blinks/min · ${fmtMin(wellness.continuousWorkSeconds)} on screen`} />
            <Meter label="Fatigue signal" value={personPresent ? wellness.tiredness : -1} invert copy={wellness.advice} />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <WellbeingCard
              eyebrow="Eyes"
              title="Look beyond the screen"
              copy="At each reset, look at something about 20 feet away for 20 seconds and blink fully."
              action="Enable optional eye signals"
              onAction={() => {
                patchSettings({ enableGaze: true });
                setToast('Enabling eye signals…');
                void runtime
                  .ensureMl()
                  .then(({ faceReady }) => {
                    if (faceReady) setToast('Eye signals active');
                  })
                  .catch(() => {});
              }}
              evidence={EVIDENCE.eyes}
            />
            <WellbeingCard
              eyebrow="Movement"
              title="Change position often"
              copy="Use the five-minute reset to stand, walk, stretch, or work in another position."
              evidence={EVIDENCE.movement}
            />
          </div>
        )}
      </section>

      {settings.showPerf && (
        <section className="mt-5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 font-mono text-[11px] text-[var(--color-muted)]">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>mode {resolvedMode}</span>
            <span>· delegate {perf.delegate}</span>
            <span>· {perf.analyzeFps ? `${perf.analyzeFps.toFixed(1)} Hz` : '0.0 Hz'}</span>
            <span>· infer {perf.inferMs.toFixed(1)} ms</span>
            <span>· {presenceReason}</span>
            {metrics && <span>· conf {(metrics.confidence * 100).toFixed(0)}%</span>}
          </div>
          {metrics && (
            <div className="mt-1">
              fwd {(metrics.forwardHead * 100).toFixed(0)} · pitch {(metrics.headPitch * 100).toFixed(0)} · tilt{' '}
              {(metrics.headTilt * 100).toFixed(0)} · lean {(metrics.leanIn * 100).toFixed(0)} · trunk{' '}
              {(metrics.trunkLean * 100).toFixed(0)}
            </div>
          )}
          {settings.enableGaze && wellness.gaze?.facePresent && (
            <div className="mt-1">
              gaze x{wellness.gaze.gazeX.toFixed(2)} y{wellness.gaze.gazeY.toFixed(2)} · screen{' '}
              {(wellness.gaze.lookingAtScreen * 100).toFixed(0)}% · EAR {wellness.gaze.ear.toFixed(2)}
            </div>
          )}
        </section>
      )}

      <section className="mt-8">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Today</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">A useful view, not a scoreboard</h2>
          </div>
          <button type="button" className="text-xs font-semibold text-[var(--color-giraffe)]" onClick={() => setScreen('stats')}>See insights →</button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Comfortable posture" value={stats.samples > 0 ? `${goodPct}%` : '—'} />
          <Stat label="Screen focus" value={settings.enableGaze ? fmtMin(wellness.continuousWorkSeconds) : 'Optional'} />
          <Stat label="Posture nudges" value={String(stats.alertCount)} />
          <Stat label="Recovery cues" value={String(stats.breakAlerts)} />
        </div>
      </section>

      {history.length > 0 && (
        <section className="zg-card mt-5 p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Your recent rhythm</p>
              <p className="mt-0.5 text-xs text-[var(--color-muted)]">{Math.round(historyTotals.totalMin / 60)}h tracked · {Math.round(historyTotals.goodMin / 60)}h comfortably aligned{avgFocus ? ` · attention ${avgFocus}` : ''}</p>
            </div>
            <button type="button" className="text-xs font-semibold text-[var(--color-giraffe)]" onClick={() => setScreen('stats')}>Open</button>
          </div>
          <GitGraph days={history} compact />
        </section>
      )}

      <footer className="mt-auto pt-10 text-center text-[11px] leading-5 text-[var(--color-muted)]">
        Camera analysis and history stay on this device. Minimize freely; the desktop app can continue from the tray.
      </footer>
    </main>
  );
}

function Meter({ label, value, invert = false, copy }: { label: string; value: number; invert?: boolean; copy: string }) {
  const display = value < 0 ? 0 : value;
  const color = value < 0 ? 'var(--color-muted)' : barColor(display, invert);
  return (
    <article className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{label}</h3>
        <span className="text-lg font-semibold tabular-nums" style={{ color }}>{value < 0 ? '—' : Math.round(value)}</span>
      </div>
      <div className="metric-bar mt-3"><div className="h-full rounded-full transition-all duration-300" style={{ width: `${display}%`, background: color }} /></div>
      <p className="mt-3 text-xs leading-5 text-[var(--color-muted)]">{copy}</p>
    </article>
  );
}

function WellbeingCard({ eyebrow, title, copy, action, onAction, evidence }: { eyebrow: string; title: string; copy: string; action?: string; onAction?: () => void; evidence: { href: string; title: string } }) {
  return (
    <article className="zg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">{eyebrow}</p>
        <EvidenceLink {...evidence} />
      </div>
      <h3 className="mt-3 text-base font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">{copy}</p>
      {action && onAction && <button type="button" onClick={onAction} className="mt-4 text-xs font-semibold text-[var(--color-giraffe)]">{action} →</button>}
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="zg-card px-4 py-4">
      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)]">{label}</div>
      <div className="mt-1.5 text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}
