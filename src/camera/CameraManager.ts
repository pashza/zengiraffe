export interface CameraDevice {
  deviceId: string;
  label: string;
  /** Heuristic: label looks like IR / Hello / depth */
  isIr?: boolean;
}

export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'live'
  | 'reconnecting'
  | 'error'
  | 'stopped';

export interface CameraManagerOptions {
  width?: number;
  height?: number;
  deviceId?: string | null;
  onStatus?: (status: CameraStatus, detail?: string) => void;
  onTrackEnded?: () => void;
}

/**
 * Single-stream webcam manager with exponential-backoff reconnect.
 * Never opens a new stream per frame — one MediaStream for the session.
 */
export class CameraManager {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private status: CameraStatus = 'idle';
  private opts: CameraManagerOptions;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private intentionalStop = false;

  constructor(opts: CameraManagerOptions = {}) {
    this.opts = opts;
  }

  getStatus(): CameraStatus {
    return this.status;
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  getVideo(): HTMLVideoElement | null {
    return this.video;
  }

  setVideoElement(el: HTMLVideoElement | null) {
    if (el) {
      this.video = el;
      if (this.stream) {
        el.srcObject = this.stream;
        void el.play().catch(() => undefined);
      }
      return;
    }
    if (this.stream) {
      if (this.video) this.video.srcObject = null;
      const v = document.createElement('video');
      v.playsInline = true;
      v.muted = true;
      v.autoplay = true;
      v.srcObject = this.stream;
      void v.play().catch(() => undefined);
      this.video = v;
    } else {
      this.video = null;
    }
  }

  updateOptions(partial: Partial<CameraManagerOptions>) {
    this.opts = { ...this.opts, ...partial };
  }

  static async listDevices(): Promise<CameraDevice[]> {
    // Need permission before labels populate on some browsers
    const devices = await navigator.mediaDevices.enumerateDevices();
    const irRe = /ir\b|infrared|hello|tof|depth|nir\b|near.?ir/i;
    return devices
      .filter((d) => d.kind === 'videoinput')
      .map((d, i) => {
        const label = d.label || `Camera ${i + 1}`;
        return {
          deviceId: d.deviceId,
          label,
          isIr: irRe.test(label),
        };
      });
  }

  /** Find an IR/Hello device if the OS exposes one as videoinput. */
  static async findIrDevice(): Promise<CameraDevice | null> {
    const all = await CameraManager.listDevices();
    return all.find((d) => d.isIr) ?? null;
  }

  async start(deviceId?: string | null): Promise<HTMLVideoElement> {
    this.stopped = false;
    this.intentionalStop = false;
    if (deviceId !== undefined) this.opts.deviceId = deviceId;
    this.clearReconnect();
    this.stopTracksOnly();
    await this.acquire();
    if (!this.video) {
      const v = document.createElement('video');
      v.playsInline = true;
      v.muted = true;
      v.autoplay = true;
      this.video = v;
    }
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => undefined);
    return this.video;
  }

  async switchDevice(deviceId: string | null) {
    this.opts.deviceId = deviceId;
    await this.stopTracksOnly();
    this.reconnectAttempt = 0;
    await this.acquire();
    if (this.video && this.stream) {
      this.video.srcObject = this.stream;
      await this.video.play().catch(() => undefined);
    }
  }

  stop() {
    this.intentionalStop = true;
    this.stopped = true;
    this.clearReconnect();
    this.stopTracksOnly();
    this.setStatus('stopped');
  }

  /** True when video has enough data for inference */
  isReady(): boolean {
    const v = this.video;
    return !!(
      v &&
      this.stream &&
      v.readyState >= 2 &&
      v.videoWidth > 0 &&
      v.videoHeight > 0
    );
  }

  private setStatus(s: CameraStatus, detail?: string) {
    this.status = s;
    this.opts.onStatus?.(s, detail);
  }

  private clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private stopTracksOnly() {
    if (this.stream) {
      for (const t of this.stream.getTracks()) {
        t.onended = null;
        t.stop();
      }
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
  }

  private async acquire(): Promise<void> {
    this.clearReconnect();
    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'requesting');

    const width = this.opts.width ?? 640;
    const height = this.opts.height ?? 480;
    const videoConstraints: MediaTrackConstraints = {
      width: { ideal: width },
      height: { ideal: height },
      frameRate: { ideal: 24, max: 30 },
    };
    if (this.opts.deviceId) {
      videoConstraints.deviceId = { exact: this.opts.deviceId };
    } else {
      videoConstraints.facingMode = 'user';
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: videoConstraints,
      });
      this.stream = stream;
      this.reconnectAttempt = 0;
      this.bindTracks(stream);
      this.setStatus('live');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const errName = err instanceof DOMException ? err.name : '';
      // Retry without exact device if device vanished
      if (this.opts.deviceId && /device|notfound|not found/i.test(msg)) {
        this.opts.deviceId = null;
        await this.acquire();
        return;
      }
      if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errName === 'SecurityError'
      ) {
        const friendly =
          'Camera permission was denied — allow camera access in your browser address bar and try again.';
        this.setStatus('error', friendly);
        throw new Error(friendly);
      }
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        const friendly = 'No camera found — connect a webcam and try again.';
        this.setStatus('error', friendly);
        throw new Error(friendly);
      }
      this.setStatus('error', msg);
      this.scheduleReconnect();
      throw err;
    }
  }

  private bindTracks(stream: MediaStream) {
    for (const track of stream.getVideoTracks()) {
      track.onended = () => {
        if (this.intentionalStop || this.stopped) return;
        this.opts.onTrackEnded?.();
        this.setStatus('reconnecting', 'Camera track ended');
        this.scheduleReconnect();
      };
    }
  }

  private scheduleReconnect() {
    if (this.stopped || this.intentionalStop) return;
    this.clearReconnect();
    const attempt = this.reconnectAttempt++;
    // 0.5s, 1s, 2s, 4s … cap 15s
    const delay = Math.min(15000, 500 * 2 ** Math.min(attempt, 5));
    this.reconnectTimer = setTimeout(() => {
      void this.acquire()
        .then(() => {
          if (this.video && this.stream) {
            this.video.srcObject = this.stream;
            void this.video.play().catch(() => undefined);
          }
        })
        .catch(() => {
          /* status already set; another reconnect scheduled */
        });
    }, delay);
  }
}
