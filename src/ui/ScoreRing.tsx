interface Props {
  score: number;
  size?: number;
  threshold?: number;
}

function scoreColor(score: number, threshold: number): string {
  if (score < 0) return 'var(--color-muted)';
  if (score >= threshold) return 'var(--color-good)';
  if (score >= threshold - 15) return 'var(--color-warn)';
  return 'var(--color-bad)';
}

export function ScoreRing({ score, size = 160, threshold = 65 }: Props) {
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const display = score < 0 ? 0 : score;
  const offset = c - (display / 100) * c;
  const color = scoreColor(score, threshold);

  const label = score < 0 ? 'Posture score unknown' : `Posture score ${Math.round(score)} out of 100`;

  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--color-surface-2)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{
            transition: 'stroke-dashoffset 0.35s ease, stroke 0.35s ease',
            filter: score >= 0 ? `drop-shadow(0 0 8px ${color}55)` : undefined,
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-semibold tabular-nums tracking-tight" style={{ color }}>
          {score < 0 ? '—' : Math.round(score)}
        </span>
        <span className="text-[10px] uppercase tracking-[0.18em] text-[var(--color-muted)]">
          posture
        </span>
      </div>
    </div>
  );
}
