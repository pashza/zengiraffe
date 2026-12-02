import { useEffect, useMemo, useState } from 'react';
import type { RuntimeApi } from '@/hooks/usePostureRuntime';
import {
  clearStats,
  getStatsBundle,
  type DaySummary,
  type FocusProfile,
} from '@/stats/db';
import { GitGraph } from '@/ui/GitGraph';
import { useAppStore } from '@/store/useAppStore';
import { EVIDENCE, EvidenceLink } from './EvidenceLink';

export function Stats({ runtime }: { runtime: RuntimeApi }) {
  const setScreen = useAppStore((s) => s.setScreen);
  const setToast = useAppStore((s) => s.setToast);
  const [days, setDays] = useState<DaySummary[]>([]);
  const [profile, setProfile] = useState<FocusProfile[]>([]);
  const [range, setRange] = useState<7 | 30 | 90 | 365>(30);

  useEffect(() => {
    void getStatsBundle(range).then(({ days: d, profile: p }) => {
      setDays(d);
      setProfile(p);
    });
  }, [range]);

  const totals = useMemo(() => {
    const totalMin = days.reduce((a, d) => a + d.minutes, 0);
    const slouchMin = days.reduce((a, d) => a + d.slouchMinutes, 0);
    const avgScore =
      days.filter((d) => d.avgScore != null).length > 0
        ? Math.round(
            days.reduce((a, d) => a + (d.avgScore ?? 0), 0) /
              days.filter((d) => d.avgScore != null).length,
          )
        : null;
    return { totalMin, comfortableMin: Math.max(0, totalMin - slouchMin), avgScore };
  }, [days]);

  const doExport = async (format: 'json' | 'csv') => {
    try {
      const from = Date.now() - range * 24 * 60 * 60 * 1000;
      const { blob, filename } = await runtime.exportStats(format, from);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setToast(`Exported ${format.toUpperCase()}: ${filename}`);
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Export failed');
    }
  };

  const doClear = async () => {
    if (!confirm('Delete all local stats? This cannot be undone.')) return;
    await clearStats();
    setDays([]);
    setProfile([]);
    setToast('Stats cleared');
  };

  return (
    <div className="mx-auto min-h-full max-w-2xl px-4 py-6">
      <header className="mb-8 flex items-center justify-between">
        <div>
          <p className="eyebrow">Your patterns</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Work & wellbeing insights</h2>
          <p className="mt-1 text-xs text-[var(--color-muted)]">Private, local, and meant for reflection—not judgment.</p>
        </div>
        <button type="button" className="text-sm font-medium text-[var(--color-giraffe)]" onClick={() => setScreen('monitor')}>
          Done
        </button>
      </header>

      <div className="mb-4 flex gap-2">
        {([7, 30, 90, 365] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setRange(d)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${
              range === d
                ? 'border-[var(--color-giraffe)] bg-[var(--color-giraffe)]/15 text-[var(--color-giraffe)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface)]'
            }`}
          >
            {d}d
          </button>
        ))}
      </div>

      <div className="mb-6 grid grid-cols-3 gap-3">
        <Stat label="Time supported" value={totals.totalMin ? `${Math.round(totals.totalMin / 60)}h` : '—'} />
        <Stat label="Comfortable" value={totals.comfortableMin ? `${Math.round(totals.comfortableMin / 60)}h` : '—'} />
        <Stat label="Avg posture" value={totals.avgScore != null ? String(totals.avgScore) : '—'} />
      </div>

      {days.length > 0 && (
        <section className="zg-card mb-6 p-5">
          <div className="mb-3 flex justify-end"><EvidenceLink {...EVIDENCE.posture}>Why posture changes help</EvidenceLink></div>
          <GitGraph days={days} />
        </section>
      )}

      {days.length === 0 && (
        <p className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-muted)]">
          No data yet. Start a session to build your history.
        </p>
      )}

      {days.length > 0 && (
        <section className="mb-6 zg-card p-5">
          <h3 className="mb-3 text-sm font-medium">Daily summary</h3>
          <div className="max-h-72 overflow-auto space-y-2 pr-1">
            {days.map((d) => (
              <div
                key={d.date}
                className="flex items-center justify-between rounded-lg bg-[var(--color-surface-2)] px-3 py-2 text-sm"
              >
                <div className="text-[var(--color-muted)]">{d.date}</div>
                <div className="flex gap-4 text-xs tabular-nums">
                  <span>{d.minutes} min</span>
                  <span>{d.goodPct ?? '—'}% comfortable</span>
                  {d.avgFocus != null && <span className="hidden sm:inline">attention {d.avgFocus}</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {profile.length > 0 && (
        <section className="mb-6 zg-card p-5">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold">Attention by hour</h3>
              <p className="mt-1 text-xs text-[var(--color-muted)]">A directional camera signal, not a measure of productivity or ability.</p>
            </div>
            <EvidenceLink {...EVIDENCE.breaks}>Recovery research</EvidenceLink>
          </div>
          <div className="grid grid-cols-6 gap-2 sm:grid-cols-8 md:grid-cols-12">
            {profile.map((p) => {
              const avg = p.focusSamples > 0 ? p.focusSum / p.focusSamples : 0;
              const h = p.hour;
              return (
                <div
                  key={p.hour}
                  className="rounded-lg bg-[var(--color-surface-2)] p-2 text-center text-xs"
                  title={`${h}:00 focus ${Math.round(avg)}`}
                >
                  <div className="text-[var(--color-muted)]">{h}</div>
                  <div
                    className="mt-1 h-8 rounded"
                    style={{
                      background:
                        avg >= 60
                          ? 'var(--color-good)'
                          : avg >= 35
                            ? 'var(--color-warn)'
                            : 'var(--color-bad)',
                      opacity: p.totalMinutes > 0 ? 0.7 + avg / 333 : 0.15,
                    }}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="mb-6 space-y-3">
        <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--color-muted)]">
          Export
        </h3>
        <p className="text-sm text-[var(--color-muted)]">
          JSON includes day summaries + focus profile. CSV is raw minute-by-minute snapshots.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            className="zg-btn-primary px-4 py-2.5 text-sm"
            onClick={() => void doExport('json')}
          >
            Export JSON
          </button>
          <button
            type="button"
            className="rounded-xl border border-[var(--color-border)] px-4 py-2.5 text-sm"
            onClick={() => void doExport('csv')}
          >
            Export CSV
          </button>
        </div>
      </section>

      <button
        type="button"
        className="w-full rounded-xl border border-[var(--color-bad)]/40 py-2.5 text-sm text-[var(--color-bad)]"
        onClick={() => void doClear()}
      >
        Clear local history
      </button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="zg-card px-3 py-3 text-center">
      <div className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}
