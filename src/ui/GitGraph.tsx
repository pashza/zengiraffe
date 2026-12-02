import { useEffect, useMemo, useRef, useState } from 'react';
import type { DaySummary } from '@/stats/db';

export function GitGraph({
  days,
  maxWeeks = 52,
  compact = false,
}: {
  days: DaySummary[];
  maxWeeks?: number;
  compact?: boolean;
}) {
  const byDate = useMemo(() => {
    const map = new Map<string, DaySummary>();
    for (const d of days) map.set(d.date, d);
    return map;
  }, [days]);

  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { grid, streak, bestStreak, totalDays, cellSize, gap } = useMemo(() => {
    const GAP = 2;
    const minCell = compact ? 5 : 7;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const lastWeekStart = new Date(today);
    lastWeekStart.setDate(today.getDate() - today.getDay());
    const weeksToShow = Math.min(
      maxWeeks,
      Math.max(4, Math.floor((width + GAP) / (minCell + GAP))),
    );
    const start = new Date(lastWeekStart);
    start.setDate(lastWeekStart.getDate() - (weeksToShow - 1) * 7);

    const cells: { date: string; day: DaySummary | null }[] = [];
    for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
      const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
      cells.push({ date: iso, day: byDate.get(iso) ?? null });
    }
    const cols: { date: string; day: DaySummary | null }[][] = [];
    for (let i = 0; i < cells.length; i += 7) cols.push(cells.slice(i, i + 7));

    const cellSize = Math.max(2, Math.floor((width - (cols.length - 1) * GAP) / cols.length));

    let best = 0;
    let current = 0;
    let total = 0;
    for (const c of cells) {
      if (c.day && c.day.minutes > 0) {
        current++;
        total++;
        best = Math.max(best, current);
      } else {
        current = 0;
      }
    }
    let streak = 0;
    for (let i = cells.length - 1; i >= 0; i--) {
      if (cells[i].day && cells[i].day!.minutes > 0) streak++;
      else break;
    }
    return { grid: cols, streak, bestStreak: best, totalDays: total, cellSize, gap: GAP };
  }, [byDate, compact, maxWeeks, width]);

  return (
    <div ref={wrapRef} className="w-full">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-medium">Daily posture</h3>
        <div className="text-xs text-[var(--color-muted)]">
          {streak}-day streak · {bestStreak} best · {totalDays} tracked
        </div>
      </div>
      {width > 0 ? (
        <div
          className="flex"
          style={{ gap, height: cellSize * 7 + gap * 6 }}
        >
          {grid.map((week, wi) => (
            <div key={wi} className="flex flex-col" style={{ gap, width: cellSize }}>
              {week.map((cell) => (
                <DayCell key={cell.date} cell={cell} size={cellSize} />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="h-20 w-full animate-pulse rounded-lg bg-[var(--color-surface-2)]" />
      )}
      {!compact && (
        <div className="mt-3 flex items-center gap-3 text-xs text-[var(--color-muted)]">
          <span>Less</span>
          <div className="flex" style={{ gap }}>
            {['bg-[#e5e9e3]', 'bg-[#d4e2d6]', 'bg-[#aac9b1]', 'bg-[#78a888]', 'bg-[#46755a]'].map(
              (cls, i) => (
                <div
                  key={i}
                  className={`rounded-sm ${cls}`}
                  style={{ width: 12, height: 12 }}
                />
              ),
            )}
          </div>
          <span>More</span>
        </div>
      )}
    </div>
  );
}

function DayCell({
  cell,
  size,
}: {
  cell: { date: string; day: DaySummary | null };
  size: number;
}) {
  const min = cell.day?.minutes ?? 0;
  const colorClass =
    min === 0
      ? 'bg-[#e5e9e3]'
      : min < 15
        ? 'bg-[#d4e2d6]'
        : min < 45
          ? 'bg-[#aac9b1]'
          : min < 90
            ? 'bg-[#78a888]'
            : 'bg-[#46755a]';
  return (
    <div
      className={`rounded-sm ${colorClass}`}
      style={{ width: size, height: size }}
      title={`${cell.date}: ${min} min tracked${cell.day ? ` · score ${cell.day.avgScore ?? '-'} · focus ${cell.day.avgFocus ?? '-'}` : ''}`}
    />
  );
}
