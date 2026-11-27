export type RecordingResolution = '720p' | '1080p' | '1440p' | '4k';

interface ResolutionSpec {
  label: string;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
}

export const RECORDING_PRESETS: Record<RecordingResolution, ResolutionSpec> = {
  '720p': { label: '720p', width: 1280, height: 720, fps: 30, bitrate: 6_000_000 },
  '1080p': { label: '1080p', width: 1920, height: 1080, fps: 30, bitrate: 12_000_000 },
  '1440p': { label: '1440p', width: 2560, height: 1440, fps: 30, bitrate: 20_000_000 },
  '4k': { label: '4K', width: 3840, height: 2160, fps: 30, bitrate: 32_000_000 },
};

function formatTimestampSlug(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 4000);
}

function pickBestVideoMime(): { mimeType: string; ext: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates: { mimeType: string; ext: 'mp4' | 'webm' }[] = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: '', ext: 'webm' };
}

/**
 * Exports a crisp full-DPI PNG snapshot of the live optical canvas.
 */
export function exportCanvasSnapshot(canvas: HTMLCanvasElement): void {
  if (canvas.width === 0 || canvas.height === 0) return;
  canvas.toBlob((blob) => {
    if (!blob) return;
    triggerDownload(blob, `axioma-snapshot-${formatTimestampSlug()}.png`);
  }, 'image/png');
}

/**
 * Resolution-scalable optical canvas recorder (720p -> 4K).
 * Paces frame blits cleanly at 30 FPS to match webcam cadence without starving
 * the main thread, preserves aspect ratio on an obsidian (#0C0D0E) matte,
 * stops instantaneously on the first click, and negotiates MP4/WebM across browsers.
 */
export class OpticalCanvasRecorder {
  private readonly offscreen: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private active = false;
  private finalizing = false;
  private resolution: RecordingResolution = '1080p';
  private startedAtMs = 0;
  private lastPushMs = 0;
  private frameIntervalMs = 33.33;
  private ext: 'mp4' | 'webm' = 'webm';

  constructor() {
    this.offscreen = document.createElement('canvas');
    this.ctx = this.offscreen.getContext('2d', { alpha: false });
  }

  public get isRecording(): boolean {
    return this.active;
  }

  public get isFinalizing(): boolean {
    return this.finalizing;
  }

  public get isSupported(): boolean {
    return (
      typeof MediaRecorder !== 'undefined' &&
      typeof this.offscreen.captureStream === 'function'
    );
  }

  public getElapsedFormatted(): string {
    if (!this.active) return '00:00';
    const sec = Math.max(0, Math.floor((performance.now() - this.startedAtMs) / 1000));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  public start(
    sourceCanvas: HTMLCanvasElement,
    resolution: RecordingResolution,
    onFinalized?: () => void
  ): boolean {
    if (this.active || this.finalizing || !this.isSupported || !this.ctx) return false;
    if (sourceCanvas.width === 0 || sourceCanvas.height === 0) return false;

    const spec = RECORDING_PRESETS[resolution];
    this.resolution = resolution;
    this.frameIntervalMs = 1000 / spec.fps;
    this.offscreen.width = spec.width;
    this.offscreen.height = spec.height;
    this.lastPushMs = 0;

    // Paint initial frame immediately so the video stream starts cleanly
    this.blitFrame(sourceCanvas);

    const { mimeType, ext } = pickBestVideoMime();
    this.ext = ext;
    this.chunks = [];

    try {
      this.stream = this.offscreen.captureStream(spec.fps);
      const options: MediaRecorderOptions = {
        videoBitsPerSecond: spec.bitrate,
      };
      if (mimeType) options.mimeType = mimeType;

      this.recorder = new MediaRecorder(this.stream, options);
      this.recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
      };
      this.recorder.onstop = () => {
        const blob = new Blob(this.chunks, {
          type: mimeType || `video/${this.ext}`,
        });
        this.cleanupStream();
        this.finalizing = false;
        if (blob.size > 0) {
          triggerDownload(
            blob,
            `axioma-${this.resolution}-${formatTimestampSlug()}.${this.ext}`
          );
        }
        onFinalized?.();
      };

      this.recorder.start(500);
      this.active = true;
      this.finalizing = false;
      this.startedAtMs = performance.now();
      return true;
    } catch {
      this.cleanupStream();
      this.active = false;
      this.finalizing = false;
      return false;
    }
  }

  /**
   * Paces frame copies to the target recording FPS (30 FPS) so 1080p/4K recording
   * never stalls the live 60 FPS UI or MediaPipe inference.
   */
  public pushFrame(sourceCanvas: HTMLCanvasElement, nowMs: number): void {
    if (!this.active) return;
    if (this.lastPushMs > 0 && nowMs - this.lastPushMs < this.frameIntervalMs - 2) {
      return;
    }
    this.lastPushMs = nowMs;
    this.blitFrame(sourceCanvas);
  }

  private blitFrame(sourceCanvas: HTMLCanvasElement): void {
    if (!this.ctx || sourceCanvas.width === 0 || sourceCanvas.height === 0) return;
    const tw = this.offscreen.width;
    const th = this.offscreen.height;

    this.ctx.fillStyle = '#0C0D0E';
    this.ctx.fillRect(0, 0, tw, th);

    const scale = Math.min(tw / sourceCanvas.width, th / sourceCanvas.height);
    const dw = sourceCanvas.width * scale;
    const dh = sourceCanvas.height * scale;
    const dx = (tw - dw) * 0.5;
    const dy = (th - dh) * 0.5;

    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'medium';
    this.ctx.drawImage(sourceCanvas, dx, dy, dw, dh);
  }

  public stop(): void {
    if (!this.active || this.finalizing) return;
    this.active = false;
    this.finalizing = true;
    try {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.recorder.stop();
      } else {
        this.cleanupStream();
        this.finalizing = false;
      }
    } catch {
      this.cleanupStream();
      this.finalizing = false;
    }
  }

  private cleanupStream(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
  }
}
