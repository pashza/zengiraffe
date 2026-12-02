import {
  playZenChime,
  setChimeVolume,
  type ChimeStyle,
  type ZenChimeKind,
} from '@/audio/zenChime';
import { isTauri, nativeNotify } from '@/native/tauriBridge';

export interface AlertControllerOptions {
  graceSeconds: number;
  cooldownSeconds: number;
  enabled: boolean;
  focusMode: boolean;
  sound: boolean;
  wellnessAlerts: boolean;
  chimeStyle: ChimeStyle;
  chimeVolume: number;
  onAlert?: (message: string, kind?: 'posture' | 'wellness') => void;
}

function iconUrl() {
  try {
    return new URL('giraffe.png', window.location.href).href;
  } catch {
    return '/giraffe.png';
  }
}

export class AlertController {
  private belowSince: number | null = null;
  private lastAlertAt = 0;
  private lastWellnessAt = 0;
  /** Wellness sticky: only re-alert after metrics recover then rise again */
  private wellnessLatched = false;
  private wellnessHighSince: number | null = null;
  private opts: AlertControllerOptions;

  constructor(opts: AlertControllerOptions) {
    this.opts = opts;
  }

  update(opts: Partial<AlertControllerOptions>) {
    this.opts = { ...this.opts, ...opts };
    if (opts.chimeVolume != null) setChimeVolume(opts.chimeVolume);
  }

  reset() {
    this.belowSince = null;
    this.wellnessLatched = false;
    this.wellnessHighSince = null;
  }

  tick(score: number, isBad: boolean, now = Date.now()): boolean {
    if (!isBad || score < 0) {
      this.belowSince = null;
      return false;
    }

    if (this.belowSince == null) this.belowSince = now;

    const held = (now - this.belowSince) / 1000;
    if (held < this.opts.graceSeconds) return false;

    // Sound can still fire even if OS notifications are off — only DND mutes everything
    if (this.opts.focusMode) return false;
    if (!this.opts.enabled && !this.opts.sound) return false;

    if (now - this.lastAlertAt < this.opts.cooldownSeconds * 1000) return false;

    this.lastAlertAt = now;
    this.belowSince = now;
    const msg = `Posture check — score ${Math.round(score)}. Stretch tall, giraffe.`;
    void this.fire(msg, 'posture');
    this.opts.onAlert?.(msg, 'posture');
    return true;
  }

  tickWellness(
    w: {
      breakSuggested: boolean;
      eyeStrain: number;
      tiredness: number;
      advice: string;
      metricsPaused?: boolean;
    },
    now = Date.now(),
    personPresent = true,
  ): boolean {
    if (this.opts.focusMode) return false;
    if (!this.opts.wellnessAlerts) return false;
    if (!this.opts.enabled && !this.opts.sound) return false;
    if (!personPresent) {
      this.wellnessHighSince = null;
      // Leaving desk clears latch so a fresh alert can fire after return + recovery
      if (this.wellnessLatched) {
        /* keep latch until recovered metrics if still high when they return */
      }
      return false;
    }
    // Never spam from frozen/low-light eye metrics
    if (w.metricsPaused) {
      this.wellnessHighSince = null;
      return false;
    }

    const high =
      w.breakSuggested || w.eyeStrain >= 72 || w.tiredness >= 78;
    const recovered = w.eyeStrain < 55 && w.tiredness < 55 && !w.breakSuggested;

    if (recovered) {
      this.wellnessLatched = false;
      this.wellnessHighSince = null;
      return false;
    }

    if (!high) {
      this.wellnessHighSince = null;
      return false;
    }

    // Still high after we already alerted — wait for recovery (sticky)
    if (this.wellnessLatched) return false;

    if (this.wellnessHighSince == null) this.wellnessHighSince = now;
    // Grace: condition must hold ~30s before first toast
    if (now - this.wellnessHighSince < 30_000) return false;

    // Longer independent wellness cooldown (min 5 min)
    const wellnessCdMs = Math.max(this.opts.cooldownSeconds * 1000, 300_000);
    if (now - this.lastWellnessAt < wellnessCdMs) return false;

    this.lastWellnessAt = now;
    this.wellnessLatched = true;
    this.wellnessHighSince = null;
    const msg = w.breakSuggested
      ? `Break time — ${w.advice}`
      : w.eyeStrain >= 72
        ? `Eye strain high (${w.eyeStrain}) — ${w.advice}`
        : `Fatigue rising (${w.tiredness}) — ${w.advice}`;
    void this.fire(msg, 'wellness');
    this.opts.onAlert?.(msg, 'wellness');
    return true;
  }

  notifySessionBoundary(message: string, phase: 'focus' | 'break') {
    if (!this.opts.enabled && !this.opts.sound) return;
    const kind = phase === 'focus' ? 'wellness' : 'posture';
    void this.fire(message, kind);
    if (phase === 'focus') {
      this.opts.onAlert?.(message, 'wellness');
    }
  }

  private async fire(
    message: string,
    kind: ZenChimeKind | 'posture' | 'wellness',
    forceSound = false,
  ) {
    const chimeKind: ZenChimeKind =
      kind === 'wellness' ? 'wellness' : kind === 'preview' ? 'preview' : 'posture';

    if (this.opts.sound || forceSound) {
      void playZenChime({
        kind: chimeKind,
        style: this.opts.chimeStyle,
        volume: this.opts.chimeVolume,
      });
    }

    // OS notification path
    if (!this.opts.enabled && kind !== 'preview') return;

    const title = kind === 'wellness' ? 'Zen Giraffe · Rest' : 'Zen Giraffe';

    // Tauri desktop: native toast (Windows/macOS/Linux) — reliable even minimized
    if (isTauri()) {
      void nativeNotify(title, message);
      return;
    }

    const tag =
      kind === 'wellness'
        ? 'zen-giraffe-wellness'
        : kind === 'preview'
          ? `zen-giraffe-preview-${Date.now()}`
          : 'zen-giraffe-posture';

    const icon = iconUrl();
    const opts = {
      body: message,
      icon,
      badge: icon,
      // silent:false lets Windows play system sound as backup; we also play our chime
      silent: false,
      tag,
      renotify: true,
      requireInteraction: false,
      data: { url: '/', kind },
    } as NotificationOptions;

    const scheduleClose = (n: Notification) => {
      setTimeout(() => {
        try {
          n.close();
        } catch {
          /* ignore */
        }
      }, 5000);
    };

    let shown = false;

    // 1) Service worker (best when PWA in browser)
    try {
      if ('serviceWorker' in navigator) {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((r) => setTimeout(() => r(null), 1500)),
        ]);
        if (reg?.showNotification) {
          await reg.showNotification(title, opts);
          // Service-worker notifications cannot be closed from the page;
          // requireInteraction:false lets the OS auto-dismiss them.
          shown = true;
        }
      }
    } catch {
      /* fall through */
    }

    // 2) Page Notification API (works on localhost / secure origins)
    if (!shown && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const n = new Notification(title, opts);
        n.onclick = () => {
          window.focus();
          n.close();
        };
        scheduleClose(n);
        shown = true;
      } catch {
        /* ignore */
      }
    }

    // 3) If still nothing and permission default, try request (only helps on user gesture)
    if (
      !shown &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'default' &&
      kind === 'preview'
    ) {
      try {
        const p = await Notification.requestPermission();
        if (p === 'granted') {
          const n = new Notification(title, opts);
          n.onclick = () => {
            window.focus();
            n.close();
          };
          scheduleClose(n);
        }
      } catch {
        /* ignore */
      }
    }
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const res = await Notification.requestPermission();
  return res === 'granted';
}

export function notificationPermissionLabel(): string {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}
