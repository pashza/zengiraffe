import { useEffect, useState } from 'react';
import { unlockZenAudio, playZenChime } from '@/audio/zenChime';
import type { RuntimeApi } from '@/hooks/usePostureRuntime';
import { ensureNotificationPermission } from '@/monitor/alerts';
import { isTauri } from '@/native/tauriBridge';
import { useAppStore } from '@/store/useAppStore';
import { EVIDENCE, EvidenceLink } from './EvidenceLink';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DESKTOP_RELEASES_URL = 'https://github.com/pashza/zengiraffe/releases/latest';
const SOURCE_REPO_URL = 'https://github.com/pashza/zengiraffe';

const FEATURES = [
  {
    number: '01',
    title: 'Work with intention',
    copy: 'Name one priority, choose a clear interval, then take a real reset.',
    evidence: EVIDENCE.focus,
  },
  {
    number: '02',
    title: 'Stay comfortably aligned',
    copy: 'Calibrate to your body and receive a quiet nudge when your posture drifts.',
    evidence: EVIDENCE.posture,
  },
  {
    number: '03',
    title: 'Remember to recover',
    copy: 'Optional eye signals and movement cues help screen breaks become part of the work.',
    evidence: EVIDENCE.breaks,
  },
] as const;

export function Landing({ runtime }: { runtime: RuntimeApi }) {
  const setScreen = useAppStore((s) => s.setScreen);
  const setSetupStep = useAppStore((s) => s.setSetupStep);
  const calibration = useAppStore((s) => s.calibration);
  const setToast = useAppStore((s) => s.setToast);
  const settings = useAppStore((s) => s.settings);
  const [busy, setBusy] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const inDesktopApp = isTauri();

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const installPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
      setToast('Installed Zen Giraffe as an app');
    }
  };

  const start = async (skipToMonitor: boolean) => {
    setBusy(true);
    try {
      await unlockZenAudio();
      await runtime.startCamera();
      if (settings.notifications) {
        void ensureNotificationPermission();
      }
      await runtime.ensureMl();
      if (skipToMonitor && calibration) {
        runtime.startMonitoring();
        setScreen('monitor');
      } else {
        setSetupStep('camera');
        setScreen('setup');
      }
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Could not start camera');
    } finally {
      setBusy(false);
    }
  };

  const hearChime = async () => {
    await unlockZenAudio();
    const style = useAppStore.getState().settings.chimeStyle;
    const volume = useAppStore.getState().settings.chimeVolume;
    await playZenChime({ kind: 'preview', style, volume });
    setToast(`Chime: ${style} @ ${Math.round(volume * 100)}% — tweak in Settings`);
  };

  return (
    <main className="mx-auto flex min-h-full w-full max-w-6xl flex-col overflow-x-hidden px-5 py-6 sm:px-8 sm:py-8">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img src="/giraffe.png" alt="" className="h-9 w-9 rounded-xl shadow-[var(--shadow-glow)]" />
          <span className="text-sm font-semibold tracking-tight">Zen Giraffe</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-[var(--color-muted)] sm:inline">Private by design</span>
          <EvidenceLink {...EVIDENCE.privacy}>How private?</EvidenceLink>
        </div>
      </header>

      <section className="grid min-w-0 flex-1 items-center gap-12 py-16 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-20 lg:py-20">
        <div className="min-w-0">
          <p className="eyebrow">Focus and wellbeing, together</p>
          <h1 className="mt-4 max-w-2xl break-words text-4xl font-semibold leading-[1.08] tracking-[-0.045em] sm:text-5xl lg:text-[3.7rem]">
            Do focused work without forgetting your body.
          </h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-[var(--color-muted)] sm:text-lg">
            A quiet work companion that pairs focus blocks with posture, eye-care, and movement cues. Your camera is processed on this device.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              disabled={busy}
              onClick={() => void start(Boolean(calibration))}
              className="zg-btn-primary w-full px-6 py-3.5 sm:w-auto"
            >
              {busy ? 'Preparing your space…' : calibration ? 'Start a balanced work block' : 'Set up my work companion'}
            </button>
            <button type="button" onClick={() => void hearChime()} className="zg-btn-ghost w-full px-5 py-3.5 text-sm font-medium sm:w-auto">
              Preview a gentle nudge
            </button>
            {installPrompt && !inDesktopApp && (
              <button
                type="button"
                onClick={() => void installPwa()}
                className="zg-btn-ghost w-full px-5 py-3.5 text-sm font-medium text-[var(--color-giraffe)] sm:w-auto"
              >
                Install web app
              </button>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
            {calibration && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void start(false)}
                className="text-xs font-semibold text-[var(--color-muted)] underline decoration-[var(--color-border)] underline-offset-4 hover:text-[var(--color-giraffe)]"
              >
                Revisit camera setup
              </button>
            )}
            {!inDesktopApp && (
              <a
                href={DESKTOP_RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className="evidence-link text-xs"
                title="Download native desktop installers for Windows (.exe), macOS (.dmg), and Linux (.AppImage / .deb)"
              >
                Desktop app for Windows · macOS · Linux (tray &amp; native alerts)
                <span aria-hidden="true">↗</span>
              </a>
            )}
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-3">
            {FEATURES.map((feature) => (
              <article key={feature.number} className="min-w-0 border-t border-[var(--color-border)] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-[var(--color-giraffe)]">{feature.number}</span>
                  <EvidenceLink {...feature.evidence} />
                </div>
                <h2 className="mt-3 text-sm font-semibold">{feature.title}</h2>
                <p className="mt-1.5 text-xs leading-5 text-[var(--color-muted)]">{feature.copy}</p>
              </article>
            ))}
          </div>
        </div>

        <div className="relative mx-auto min-w-0 w-full max-w-lg">
          <div className="absolute -inset-8 -z-10 rounded-full bg-[#dfeadf]/60 blur-3xl" />
          <div className="zg-card p-4 sm:p-5">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-4">
              <div>
                <p className="eyebrow">Now</p>
                <p className="mt-1 text-sm font-semibold">Draft the first chapter</p>
              </div>
              <span className="rounded-full bg-[var(--color-surface-2)] px-3 py-1 text-[11px] font-semibold text-[var(--color-giraffe)]">In focus</span>
            </div>
            <div className="grid gap-4 py-6 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <div className="text-5xl font-semibold tabular-nums tracking-[-0.05em]">24:18</div>
                <p className="mt-2 text-xs text-[var(--color-muted)]">Then: look away, stand, breathe</p>
              </div>
              <div className="grid h-24 w-24 place-items-center rounded-full border-[7px] border-[#dce8dd] border-t-[var(--color-giraffe)]">
                <span className="text-xs font-semibold text-[var(--color-giraffe)]">Aligned</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 border-t border-[var(--color-border)] pt-4">
              <MiniSignal label="Posture" value="Steady" />
              <MiniSignal label="Eye care" value="18 min" />
              <MiniSignal label="Privacy" value="On device" />
            </div>
          </div>
          <p className="mt-4 text-center text-[11px] leading-5 text-[var(--color-muted)]">
            Not a medical device. Signals are gentle prompts, not diagnoses.
          </p>
        </div>
      </section>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-5 text-xs text-[var(--color-muted)]">
        <span>100% local camera processing · No account · Works offline</span>
        <div className="flex items-center gap-4">
          {!inDesktopApp && (
            <a
              href={DESKTOP_RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--color-giraffe)]"
            >
              Download desktop app
            </a>
          )}
          <a
            href={SOURCE_REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="hover:text-[var(--color-giraffe)]"
          >
            Open source (MIT)
          </a>
        </div>
      </footer>
    </main>
  );
}

function MiniSignal({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-[var(--color-surface-2)] px-2 py-3 sm:px-3">
      <div className="text-[10px] text-[var(--color-muted)]">{label}</div>
      <div className="mt-1 break-words text-xs font-semibold">{value}</div>
    </div>
  );
}
