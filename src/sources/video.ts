import type { VideoKind } from '../core/types';
import { SIM_H, SIM_W, drawScene } from '../sim/scene';
import type { SimHost } from './simHost';

export type VideoError = 'denied' | 'noCamera' | 'insecure';

export interface VideoSource {
  readonly kind: VideoKind;
  readonly label: string;
  size(): { w: number; h: number };
  ready(): boolean;
  start(): Promise<void>;
  stop(): void;
  draw(c: CanvasRenderingContext2D, w: number, h: number): void;
}

export class SimVideo implements VideoSource {
  readonly kind = 'sim'; readonly label = 'sim';
  constructor(private host: SimHost) {}
  size() { return { w: SIM_W, h: SIM_H }; }
  ready() { return true; }
  async start() {}
  stop() {}
  draw(c: CanvasRenderingContext2D, w: number, h: number) {
    c.save(); c.scale(w / SIM_W, h / SIM_H); drawScene(c, this.host.state()); c.restore();
  }
}

export class CameraVideo implements VideoSource {
  readonly kind = 'camera';
  label = 'camera';
  private el = document.createElement('video');
  private stream: MediaStream | null = null;
  size() { return { w: this.el.videoWidth, h: this.el.videoHeight }; }
  private shownT = 0;
  private shownAt = -1;
  /** False as well when the picture is frozen, for example after the app was in the background. */
  ready() {
    const now = performance.now();
    if (this.el.currentTime !== this.shownAt) { this.shownAt = this.el.currentTime; this.shownT = now; }
    const track = this.stream?.getVideoTracks()[0];
    return !!track && track.readyState === 'live' && !track.muted && this.el.readyState >= 2 && this.el.videoWidth > 0 && now - this.shownT < 1000;
  }
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw 'insecure' satisfies VideoError;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      });
    } catch (e) { throw ((e as DOMException).name === 'NotAllowedError' ? 'denied' : 'noCamera') satisfies VideoError; }
    this.label = this.stream.getVideoTracks()[0]?.label || 'camera';
    this.el.muted = true; this.el.playsInline = true; this.el.srcObject = this.stream;
    await this.el.play();
  }
  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.el.srcObject = null; }
  draw(c: CanvasRenderingContext2D, w: number, h: number) { c.drawImage(this.el, 0, 0, w, h); }
}
