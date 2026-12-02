import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { unlockZenAudio } from '@/audio/zenChime';
import { useAppStore } from '@/store/useAppStore';
import { EVIDENCE, EvidenceLink } from './EvidenceLink';

type SessionPhase = 'idle' | 'focus' | 'break';

type SavedTimer = {
  phase: SessionPhase;
  remaining: number;
  running: boolean;
  endsAt: number | null;
};

function restoreTimer(minutes: number): SavedTimer {
  try {
    const saved = JSON.parse(localStorage.getItem('zen-giraffe-focus-timer') ?? '') as SavedTimer;
    if (!['idle', 'focus', 'break'].includes(saved.phase)) throw new Error('Invalid timer');
    if (!saved.running || saved.endsAt == null) return saved;
    const remaining = Math.max(0, Math.ceil((saved.endsAt - Date.now()) / 1000));
    if (remaining > 0) return { ...saved, remaining };
    return saved.phase === 'focus'
      ? { phase: 'break', remaining: 5 * 60, running: false, endsAt: null }
      : { phase: 'idle', remaining: minutes * 60, running: false, endsAt: null };
  } catch {
    return { phase: 'idle', remaining: minutes * 60, running: false, endsAt: null };
  }
}

function formatClock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

export function FocusSession({
  minutes,
  onBoundaryNotify,
}: {
  minutes: number;
  onBoundaryNotify?: (message: string, phase: 'focus' | 'break') => void;
}) {
  const setToast = useAppStore((s) => s.setToast);
  const onBoundaryNotifyRef = useRef(onBoundaryNotify);
  onBoundaryNotifyRef.current = onBoundaryNotify;
  const initial = useMemo(() => restoreTimer(minutes), [minutes]);
  const [task, setTask] = useState(() => localStorage.getItem('zen-giraffe-focus-task') ?? '');
  const [phase, setPhase] = useState<SessionPhase>(initial.phase);
  const [remaining, setRemaining] = useState(initial.remaining);
  const [running, setRunning] = useState(initial.running);
  const [endsAt, setEndsAt] = useState<number | null>(initial.endsAt);

  useEffect(() => {
    localStorage.setItem('zen-giraffe-focus-task', task);
  }, [task]);

  useEffect(() => {
    localStorage.setItem(
      'zen-giraffe-focus-timer',
      JSON.stringify({ phase, remaining, running, endsAt } satisfies SavedTimer),
    );
  }, [endsAt, phase, remaining, running]);

  useEffect(() => {
    if (phase === 'idle') setRemaining(minutes * 60);
  }, [minutes, phase]);

  useEffect(() => {
    if (!running || endsAt == null) return;
    const tick = () => {
      const next = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setRemaining(next);
      if (next > 0) return;
      setRunning(false);
      setEndsAt(null);
      if (phase === 'focus') {
        const msg = 'Focus block complete. Look away, stand, or move for five minutes.';
        setPhase('break');
        setRemaining(5 * 60);
        setToast(msg);
        onBoundaryNotifyRef.current?.(msg, 'focus');
      } else {
        const msg = 'Reset complete. Choose what matters next.';
        setPhase('idle');
        setRemaining(minutes * 60);
        setToast(msg);
        onBoundaryNotifyRef.current?.(msg, 'break');
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [endsAt, minutes, phase, running, setToast]);

  const totalSeconds = phase === 'break' ? 5 * 60 : minutes * 60;
  const progress = useMemo(
    () => Math.min(100, Math.max(0, ((totalSeconds - remaining) / totalSeconds) * 100)),
    [remaining, totalSeconds],
  );

  const toggle = () => {
    void unlockZenAudio();
    if (running) {
      setRunning(false);
      setEndsAt(null);
      return;
    }
    if (phase === 'idle') setPhase('focus');
    setRunning(true);
    setEndsAt(Date.now() + remaining * 1000);
  };

  const reset = () => {
    setPhase('idle');
    setRunning(false);
    setEndsAt(null);
    setRemaining(minutes * 60);
  };

  const skipToNext = () => {
    setRunning(false);
    setEndsAt(null);
    if (phase === 'focus') {
      setPhase('break');
      setRemaining(5 * 60);
    } else {
      reset();
    }
  };

  return (
    <section className="zg-card focus-session overflow-hidden p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="eyebrow">Focus block</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight">
            {phase === 'break' ? 'Step away for a moment' : 'Make space for one thing'}
          </h2>
        </div>
        <EvidenceLink {...EVIDENCE.focus}>Why intervals?</EvidenceLink>
      </div>

      <label className="mt-6 block">
        <span className="sr-only">What do you want to finish?</span>
        <input
          value={task}
          onChange={(event) => setTask(event.target.value)}
          placeholder="What do you want to move forward?"
          className="focus-task-input w-full"
        />
      </label>

      <div className="mt-7 flex flex-col items-center gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div
          className="focus-clock"
          style={{ '--timer-progress': `${progress * 3.6}deg` } as CSSProperties}
          role="timer"
          aria-label={`${phase === 'break' ? 'Break' : 'Focus'} time remaining ${formatClock(remaining)}`}
        >
          <div className="focus-clock-inner">
            <span className="text-4xl font-semibold tabular-nums tracking-[-0.04em]">
              {formatClock(remaining)}
            </span>
            <span className="mt-1 text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--color-muted)]">
              {phase === 'break' ? 'reset' : running ? 'in focus' : 'ready'}
            </span>
          </div>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-44">
          <button type="button" onClick={toggle} className="zg-btn-primary px-4 py-3">
            {running ? 'Pause block' : phase === 'break' ? 'Start reset' : phase === 'focus' ? 'Resume block' : 'Begin focus'}
          </button>
          {phase !== 'idle' && (
            <div className="flex gap-2">
              <button type="button" onClick={reset} className="zg-btn-ghost flex-1 px-3 py-2 text-xs">
                Reset
              </button>
              <button type="button" onClick={skipToNext} className="zg-btn-ghost flex-1 px-3 py-2 text-xs">
                Skip
              </button>
            </div>
          )}
        </div>
      </div>

      <p className="mt-6 text-xs leading-relaxed text-[var(--color-muted)]">
        The interval is a boundary, not a performance promise. Use the reset to change posture, rest your eyes, or move.
      </p>
    </section>
  );
}
