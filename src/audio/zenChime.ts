/**
 * Zen Giraffe alert sounds — WebAudio, no asset files.
 * Styles: bowl | gong | triangle | wind
 * Loud enough to cut through music when volume is high.
 */

export type ChimeStyle = 'bowl' | 'gong' | 'triangle' | 'wind';
export type ZenChimeKind = 'posture' | 'wellness' | 'preview';

export const CHIME_STYLES: {
  id: ChimeStyle;
  label: string;
  blurb: string;
}[] = [
  { id: 'gong', label: 'Zen gong', blurb: 'Deep bowl-gong strike — calm but present' },
  { id: 'triangle', label: 'Psy triangle', blurb: 'Bright metal ding — the classic wake-up' },
  { id: 'bowl', label: 'Singing bowl', blurb: 'Soft rising tones — stand tall' },
  { id: 'wind', label: 'Wind chime', blurb: 'Airy cascade — gentle nudge' },
];

let sharedCtx: AudioContext | null = null;
let unlocked = false;
let masterGain: GainNode | null = null;
let currentVolume = 0.85;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AC();
    masterGain = sharedCtx.createGain();
    masterGain.gain.value = currentVolume;
    masterGain.connect(sharedCtx.destination);
  }
  return sharedCtx;
}

function out(): AudioNode {
  getCtx();
  return masterGain ?? (sharedCtx as AudioContext).destination;
}

/** 0..1 linear perceived-ish volume */
export function setChimeVolume(v: number) {
  currentVolume = Math.max(0, Math.min(1, v));
  if (masterGain) {
    masterGain.gain.setTargetAtTime(currentVolume, sharedCtx!.currentTime, 0.02);
  }
}

export function getChimeVolume(): number {
  return currentVolume;
}

export async function unlockZenAudio(): Promise<boolean> {
  const ctx = getCtx();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const o = ctx.createOscillator();
    o.connect(g);
    g.connect(out());
    o.start();
    o.stop(ctx.currentTime + 0.01);
    unlocked = true;
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export function isZenAudioUnlocked(): boolean {
  return unlocked && !!sharedCtx && sharedCtx.state === 'running';
}

function envGain(ctx: AudioContext, peak: number, attack: number, decay: number, start: number) {
  const g = ctx.createGain();
  const t0 = ctx.currentTime + start;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  g.connect(out());
  return { g, t0 };
}

/** Soft metallic partials */
function partial(
  ctx: AudioContext,
  freq: number,
  start: number,
  dur: number,
  peak: number,
  type: OscillatorType = 'sine',
  detune = 0,
) {
  const { g, t0 } = envGain(ctx, peak, 0.008, dur, start);
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (detune) o.detune.setValueAtTime(detune, t0);
  o.connect(g);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

/** Noise burst for metal strike */
function noiseHit(ctx: AudioContext, start: number, dur: number, peak: number, hpHz: number) {
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = hpHz;
  const { g, t0 } = envGain(ctx, peak, 0.002, dur * 0.9, start);
  src.connect(hp);
  hp.connect(g);
  src.start(t0);
  src.stop(t0 + dur);
}

// ---- Styles ----

function playBowl(ctx: AudioContext, kind: ZenChimeKind) {
  const rise = kind === 'wellness' ? [659.25, 523.25] : [392, 440, 523.25];
  const times = kind === 'wellness' ? [0, 0.32] : [0, 0.28, 0.55];
  rise.forEach((f, i) => {
    partial(ctx, f, times[i], 1.4, 0.55, 'sine');
    partial(ctx, f * 2.01, times[i], 1.0, 0.18, 'sine');
    partial(ctx, f * 2.76, times[i], 0.7, 0.06, 'triangle');
  });
  if (kind === 'preview') {
    partial(ctx, 659.25, 1.05, 1.2, 0.35, 'sine');
    partial(ctx, 523.25, 1.3, 1.4, 0.3, 'sine');
  }
}

/** Deep zen gong  inharmonic partials + long bloom */
function playGong(ctx: AudioContext, kind: ZenChimeKind) {
  const fund = kind === 'wellness' ? 98 : 82.4; // G2 / E2-ish
  noiseHit(ctx, 0, 0.12, 0.45, 200);
  // classic gong-ish ratios (not harmonic)
  const parts: [number, number, number][] = [
    [1, 0.7, 3.8],
    [1.5, 0.45, 3.2],
    [2.01, 0.35, 2.8],
    [2.74, 0.28, 2.4],
    [3.87, 0.18, 2.0],
    [5.12, 0.12, 1.6],
    [6.7, 0.08, 1.2],
  ];
  for (const [r, peak, dur] of parts) {
    partial(ctx, fund * r, 0, dur, peak, 'sine');
    partial(ctx, fund * r * 1.003, 0, dur * 0.9, peak * 0.35, 'sine', 6);
  }
  // shimmer after-strike
  partial(ctx, fund * 9.2, 0.05, 1.4, 0.06, 'triangle');
  if (kind === 'posture' || kind === 'preview') {
    // second softer strike (scheduled in audio time — works while minimized)
    const t2 = kind === 'preview' ? 0.9 : 0.55;
    noiseHit(ctx, t2, 0.08, 0.28, 250);
    partial(ctx, fund * 1.5, t2, 2.5, 0.35, 'sine');
    partial(ctx, fund * 2.74, t2, 2.0, 0.2, 'sine');
  }
  if (kind === 'wellness') {
    partial(ctx, fund * 1.2, 0.4, 3.0, 0.4, 'sine');
  }
}

/**
 * Psy / chill triangle  bright metallic "ting"
 * High fundamental + strong odd partials, short noise tick.
 */
function playTriangle(ctx: AudioContext, kind: ZenChimeKind) {
  const hits = kind === 'wellness' ? [0, 0.22] : kind === 'preview' ? [0, 0.18, 0.4] : [0, 0.2];
  hits.forEach((t, i) => {
    const f = 2093 + i * 40; // ~C7 bright
    noiseHit(ctx, t, 0.04, 0.55, 3000);
    // triangle-ish inharmonic stack
    partial(ctx, f, t, 1.8, 0.65, 'triangle');
    partial(ctx, f * 2.76, t, 1.2, 0.28, 'sine');
    partial(ctx, f * 5.4, t, 0.7, 0.12, 'sine');
    partial(ctx, f * 8.9, t, 0.4, 0.06, 'sine');
    // slight pitch drop like a real triangle
    const { g, t0 } = envGain(ctx, 0.4, 0.005, 1.5, t);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.01, t0);
    o.frequency.exponentialRampToValueAtTime(f * 0.97, t0 + 1.2);
    o.connect(g);
    o.start(t0);
    o.stop(t0 + 1.6);
  });
}

function playWind(ctx: AudioContext, kind: ZenChimeKind) {
  const notes =
    kind === 'wellness'
      ? [880, 740, 659]
      : [523.25, 659.25, 783.99, 987.77, 1174.66];
  notes.forEach((f, i) => {
    const t = i * 0.11;
    partial(ctx, f, t, 1.6, 0.28 - i * 0.03, 'sine');
    partial(ctx, f * 2.01, t, 1.0, 0.08, 'triangle');
  });
}

export interface PlayChimeOpts {
  style?: ChimeStyle;
  kind?: ZenChimeKind;
  volume?: number;
}

export async function playZenChime(
  kindOrOpts: ZenChimeKind | PlayChimeOpts = 'posture',
  maybeStyle?: ChimeStyle,
  maybeVolume?: number,
): Promise<void> {
  let kind: ZenChimeKind = 'posture';
  let style: ChimeStyle = 'gong';
  let volume: number | undefined;

  if (typeof kindOrOpts === 'string') {
    kind = kindOrOpts;
    if (maybeStyle) style = maybeStyle;
    if (maybeVolume != null) volume = maybeVolume;
  } else {
    kind = kindOrOpts.kind ?? 'posture';
    style = kindOrOpts.style ?? 'gong';
    volume = kindOrOpts.volume;
  }

  const ctx = getCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') await ctx.resume();
  } catch {
    return;
  }

  if (volume != null) setChimeVolume(volume);
  else if (masterGain) masterGain.gain.setTargetAtTime(currentVolume, ctx.currentTime, 0.01);

  switch (style) {
    case 'triangle':
      playTriangle(ctx, kind);
      break;
    case 'bowl':
      playBowl(ctx, kind);
      break;
    case 'wind':
      playWind(ctx, kind);
      break;
    case 'gong':
    default:
      playGong(ctx, kind);
      break;
  }
}
