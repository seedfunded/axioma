export type RecordingResolution = '720p' | '1080p' | '1440p' | '4k';

interface ResolutionSpec {
  label: string;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
}

export const RECORDING_PRESETS: Record<RecordingResolution, ResolutionSpec> = {
  '720p': { label: '720p', width: 1280, height: 720, fps: 60, bitrate: 6_000_000 },
  '1080p': { label: '1080p', width: 1920, height: 1080, fps: 60, bitrate: 12_000_000 },
  '1440p': { label: '1440p', width: 2560, height: 1440, fps: 30, bitrate: 20_000_000 },
  '4k': { label: '4K', width: 3840, height: 2160, fps: 30, bitrate: 35_000_000 },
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
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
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
 * Exports a crisp archival PNG plate of the live optical canvas.
 */
export function exportCanvasPlate(canvas: HTMLCanvasElement): void {
  if (canvas.width === 0 || canvas.height === 0) return;
  canvas.toBlob((blob) => {
    if (!blob) return;
    triggerDownload(blob, `axioma-plate-${formatTimestampSlug()}.png`);
  }, 'image/png');
}

/**
 * Resolution-scalable optical canvas recorder (720p -> 4K).
 * Draws each live rendered frame onto a target-resolution offscreen matte canvas
 * without stretching aspect ratio, negotiates the best cross-browser codec
 * (MP4 on Safari/modern Chromium, VP9/VP8 WebM on Chrome/Firefox), and downloads
 * the recording cleanly when stopped.
 */
export class OpticalCanvasRecorder {
  private readonly offscreen: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private active = false;
  private resolution: RecordingResolution = '1080p';
  private startedAtMs = 0;
  private ext: 'mp4' | 'webm' = 'webm';

  constructor() {
    this.offscreen = document.createElement('canvas');
    this.ctx = this.offscreen.getContext('2d', { alpha: false });
  }

  public get isRecording(): boolean {
    return this.active;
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
    onStop?: () => void
  ): boolean {
    if (this.active || !this.isSupported || !this.ctx) return false;
    if (sourceCanvas.width === 0 || sourceCanvas.height === 0) return false;

    const spec = RECORDING_PRESETS[resolution];
    this.resolution = resolution;
    this.offscreen.width = spec.width;
    this.offscreen.height = spec.height;

    // Paint initial frame immediately so stream starts with valid content
    this.pushFrame(sourceCanvas);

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
        if (blob.size > 0) {
          triggerDownload(
            blob,
            `axioma-${this.resolution}-${formatTimestampSlug()}.${this.ext}`
          );
        }
        this.cleanupStream();
        onStop?.();
      };

      this.recorder.start(250);
      this.active = true;
      this.startedAtMs = performance.now();
      return true;
    } catch {
      this.cleanupStream();
      return false;
    }
  }

  /**
   * Copies the current live optical canvas into the target-resolution recording frame
   * while preserving aspect ratio on an obsidian (#0C0D0E) matte.
   */
  public pushFrame(sourceCanvas: HTMLCanvasElement): void {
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
    this.ctx.imageSmoothingQuality = 'high';
    this.ctx.drawImage(sourceCanvas, dx, dy, dw, dh);
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    try {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.recorder.stop();
      } else {
        this.cleanupStream();
      }
    } catch {
      this.cleanupStream();
    }
  }

  private cleanupStream(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
  }
}
