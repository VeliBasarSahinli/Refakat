import { Capacitor } from '@capacitor/core';
import type { Direction, Evaluation, SealedRecord, TaskId, Telemetry, TestLog, TestRecord, TrackPoint } from '../core/types';
import { evaluate } from '../core/evaluate';
import { RULES, RULES_VERSION } from '../core/rules';
import { hashBytes, roundLog, seal } from '../core/integrity';
import { SIM_FOCAL, SIM_W } from '../sim/scene';
import { SCENARIOS, type ScenarioId } from '../sim/world';
import { BleTelemetry, HttpTelemetry, type LinkError, type LinkStatus, SimTelemetry, type TelemetrySource, WsTelemetry } from '../sources/telemetry';
import { CameraVideo, SimVideo, type VideoError, type VideoSource } from '../sources/video';
import { SimHost } from '../sources/simHost';
import { type Settings, addRecord, chainHead, deviceKey, keepStorage } from '../store/db';
import { DEFAULT_PROFILE, robotFaces } from '../vision/markers';
import { Detector, type Detection } from '../vision/detector';
import { Tracker } from '../vision/tracker';
import { add, mulV, norm } from '../vision/linalg';
import { drawOverlay } from './overlay';

export const APP_VERSION = '1.2.6';
/** Used until the camera is calibrated: a typical phone main camera filming 16:9. */
const DEFAULT_FOCAL = 0.78;
const MAX_SIDE = 1280;

export interface State {
  task: TaskId;
  expected: Direction;
  scenario: ScenarioId;
  link: LinkStatus;
  linkError: LinkError | null;
  linkFault: string;
  robotName: string;
  video: 'off' | 'starting' | 'on';
  videoError: VideoError | null;
  phase: 'idle' | 'running' | 'saving';
  elapsed: number;
  telemetry: Telemetry | null;
  track: TrackPoint | null;
  live: Evaluation | null;
  sees: { robot: boolean; box: boolean; dock: boolean };
  /** Camera to robot tag, metres. Used for calibration. */
  tagDistance: number | null;
  calibrated: boolean;
  startError: 'robotNotVisible' | null;
  saveError: boolean;
  lastRecord: SealedRecord | null;
}

export class Session {
  private s: State = {
    task: 'balance', expected: 'forward', scenario: 'ok', link: 'off', linkError: null, linkFault: '', robotName: '', video: 'off', videoError: null,
    phase: 'idle', elapsed: 0, telemetry: null, track: null, live: null, sees: { robot: false, box: false, dock: false },
    tagDistance: null, calibrated: false, startError: null, saveError: false, lastRecord: null,
  };
  private subs = new Set<() => void>();
  private notifyT = 0;
  private host = new SimHost();
  private source: TelemetrySource | null = null;
  private cam: VideoSource | null = null;
  private tracker: Tracker | null = null;
  private dets: Detection[] = [];
  private worker: Worker | null = null;
  private inline: Detector | null = null;
  private busy = false;
  private grabT = 0;
  private drawT = 0;
  private pictureT = 0;
  private seenT = { robot: -1e9, box: -1e9, dock: -1e9 };
  private lastGrab = 0;
  private raf = 0;
  private view: HTMLCanvasElement | null = null;
  private grab = document.createElement('canvas');
  private log: TestLog | null = null;
  private createdAt = '';
  private snapStart: string | null = null;
  private rec: { mr: MediaRecorder; chunks: Blob[]; mime: string } | null = null;
  private lastPacketT = -1e9;
  private evalT = 0;
  private gravity: [number, number, number] | null = null;
  private gravity0: [number, number, number] | null = null;
  private wake: { release(): Promise<void> } | null = null;

  constructor(private settings: Settings) {
    this.host.prepare('balance', null, 'ok');
    // Runs whether or not the camera is open.
    setInterval(() => {
      if (this.s.link === 'on' && this.source && performance.now() - this.lastPacketT > RULES.maxGapS * 1000) this.set({ link: 'lost' });
      // No new pictures: do not go on showing the last thing that was seen.
      const now = performance.now();
      if (this.cam && this.s.video === 'on' && now - this.pictureT > 1200) {
        if (this.s.sees.robot || this.s.track) this.set({ sees: { robot: false, box: false, dock: false }, track: null, tagDistance: null });
        if (this.cam.kind === 'camera' && this.s.phase === 'idle' && document.visibilityState === 'visible' && now - this.pictureT > 2500) void this.startVideo();
      }
    }, 250);
  }

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  get = () => this.s;
  private set(p: Partial<State>, now = true) {
    this.s = { ...this.s, ...p };
    const t = performance.now();
    if (now || t - this.notifyT > 90) { this.notifyT = t; this.subs.forEach((f) => f()); }
  }

  /** Sources or sizes changed in settings: drop what no longer matches. */
  applySettings(next: Settings) {
    const old = this.settings;
    this.settings = next;
    if (this.source && (old.telemetry !== next.telemetry || old.wsUrl !== next.wsUrl)) void this.disconnect();
    if (this.cam && old.video !== next.video) this.stopVideo();
    if (old.profile !== next.profile || old.focal !== next.focal) this.tracker = null;
  }

  choose(p: Partial<Pick<State, 'task' | 'expected' | 'scenario'>>) {
    if (this.s.phase !== 'idle') return;
    const task = p.task ?? this.s.task, expected = p.expected ?? this.s.expected;
    let scenario = p.scenario ?? this.s.scenario;
    if (!SCENARIOS[task].includes(scenario)) scenario = 'ok';
    this.host.prepare(task, task === 'drive' ? expected : null, scenario);
    this.tracker = null;
    this.seenT = { robot: -1e9, box: -1e9, dock: -1e9 };
    this.set({ task, expected, scenario, startError: null, live: null, track: null, sees: { robot: false, box: false, dock: false } });
  }

  async connect() {
    await this.disconnect();
    const k = this.settings.telemetry;
    const src = k === 'sim' ? new SimTelemetry(this.host) : k === 'ble' ? new BleTelemetry() : k === 'http' ? new HttpTelemetry() : new WsTelemetry(this.settings.wsUrl);
    this.source = src;
    this.lastPacketT = performance.now();
    this.set({ link: 'connecting', linkError: null });
    try {
      const robotName = await src.connect({
        status: (link) => { if (this.source !== src) return; if (link === 'on') this.lastPacketT = performance.now(); this.set({ link }); },
        packet: (p) => {
          if (this.source !== src) return;
          const t = performance.now(), telemetry = { t, ...p };
          this.lastPacketT = t;
          if (this.log) this.log.telemetry.push(telemetry);
          this.set({ telemetry, link: 'on' });
        },
      });
      if (this.source === src) this.set({ robotName });
    } catch (e) {
      if (this.source === src) { this.source = null; this.set({ link: 'off', linkError: e as LinkError, linkFault: src instanceof HttpTelemetry && e === 'noRobot' ? src.fault : '' }); }
    }
  }
  async disconnect() {
    const s = this.source;
    this.source = null;
    this.set({ link: 'off', telemetry: null, robotName: '', linkError: null });
    await s?.disconnect();
  }

  async startVideo() {
    this.stopVideo();
    const cam = this.settings.video === 'sim' ? new SimVideo(this.host) : new CameraVideo();
    this.set({ video: 'starting', videoError: null });
    if (cam.kind === 'camera') void this.watchMotion();
    try { await cam.start(); } catch (e) { this.set({ video: 'off', videoError: typeof e === 'string' ? (e as VideoError) : 'noCamera' }); return; }
    this.cam = cam;
    this.pictureT = performance.now() + 3000;
    void this.keepAwake(true);
    this.startWorker();
    this.set({ video: 'on' });
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }
  stopVideo() {
    cancelAnimationFrame(this.raf);
    if (this.cam) void this.keepAwake(false);
    this.cam?.stop(); this.cam = null; this.tracker = null; this.dets = [];
    this.seenT = { robot: -1e9, box: -1e9, dock: -1e9 };
    this.set({ video: 'off', track: null, sees: { robot: false, box: false, dock: false }, tagDistance: null });
  }
  attach(c: HTMLCanvasElement | null) { this.view = c; }

  private startWorker() {
    if (this.worker || this.inline) return;
    try {
      const w = new Worker(new URL('../vision/vision.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<Detection[]>) => this.onDetections(e.data);
      w.onerror = () => { this.worker = null; this.inline = new Detector(); this.busy = false; };
      this.worker = w;
    } catch { this.inline = new Detector(); }
  }

  /** The phone must stay still during a test; its gravity sensor tells when it does not. */
  private async watchMotion() {
    const D = window.DeviceMotionEvent as (typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> }) | undefined;
    if (!D || this.gravity) return;
    try { if (D.requestPermission && (await D.requestPermission()) !== 'granted') return; } catch { return; }
    window.addEventListener('devicemotion', (e) => {
      const a = e.accelerationIncludingGravity;
      if (a?.x == null || a.y == null || a.z == null) return;
      const g = this.gravity, k = 0.08;
      this.gravity = g ? [g[0] + (a.x - g[0]) * k, g[1] + (a.y - g[1]) * k, g[2] + (a.z - g[2]) * k] : [a.x, a.y, a.z];
      if (!this.log || !this.gravity0) return;
      const n = this.gravity, m = this.gravity0;
      const c = (n[0] * m[0] + n[1] * m[1] + n[2] * m[2]) / (norm(n) * norm(m) || 1);
      if (Math.acos(Math.min(1, c)) > 0.07 && !this.log.phoneMoved.length) this.log.phoneMoved.push(performance.now());
    });
  }

  private frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    const cam = this.cam, now = performance.now();
    if (!cam) return;
    if (!cam.ready()) { this.tick(now); return; }
    this.pictureT = Math.max(this.pictureT, now);
    const { w: vw, h: vh } = cam.size(), k = Math.min(1, MAX_SIDE / Math.max(vw, vh));
    const w = Math.round(vw * k), h = Math.round(vh * k);
    if ((!this.busy || now - this.lastGrab > 4000) && now - this.lastGrab >= 66) this.analyse(cam, w, h, now);
    const v = this.view;
    // 30 pictures per second are enough; fast screens would only heat the phone.
    if (v && now - this.drawT >= 30) {
      this.drawT = now;
      if (v.width !== w || v.height !== h) { v.width = w; v.height = h; }
      const c = v.getContext('2d')!;
      cam.draw(c, w, h);
      const running = this.log && this.s.phase === 'running';
      drawOverlay(c, w, h, this.tracker, this.dets, this.log?.track ?? null,
        running ? { at: new Date(), elapsed: (now - this.log!.startT) / 1000, task: this.s.task, motion: this.s.track, tilt: this.s.telemetry?.tiltDeg ?? null } : null);
    }
    this.tick(now);
  };

  private tick(now: number) {
    if (this.log && this.s.phase === 'running') {
      this.log.endT = now;
      const p: Partial<State> = { elapsed: (now - this.log.startT) / 1000 };
      if (now - this.evalT > 400) {
        this.evalT = now;
        p.live = evaluate(this.log, false);
        if (p.live.done) { this.set(p); void this.finish('auto'); return; }
      }
      this.set(p, false);
    }
  }

  private analyse(cam: VideoSource, w: number, h: number, now: number) {
    const g = this.grab;
    if (g.width !== w || g.height !== h) {
      // Turning the phone during a test loses the start position.
      if (this.log && this.s.phase === 'running' && g.width && !this.log.phoneMoved.length) this.log.phoneMoved.push(now);
      g.width = w; g.height = h; this.tracker = null;
    }
    const c = g.getContext('2d', { willReadFrequently: true })!;
    cam.draw(c, w, h);
    const px = c.getImageData(0, 0, w, h);
    this.busy = true; this.grabT = this.lastGrab = now;
    if (this.worker) this.worker.postMessage({ buf: px.data.buffer, w, h }, [px.data.buffer]);
    else if (this.inline) this.onDetections(this.inline.detectRGBA(px.data, w, h));
  }

  private dockPose() {
    const p = this.settings.video === 'sim' ? DEFAULT_PROFILE : this.settings.profile;
    return { distanceM: p.dockDistance, tiltDeg: p.dockTilt };
  }

  private focal(w: number, h: number) {
    const cam = this.cam!;
    if (cam.kind === 'sim') return { value: (SIM_FOCAL / SIM_W) * Math.max(w, h), calibrated: true };
    const own = this.settings.focal[cam.label];
    return { value: (own ?? DEFAULT_FOCAL) * Math.max(w, h), calibrated: own !== undefined };
  }

  private onDetections(dets: Detection[]) {
    this.busy = false;
    if (!this.cam) return;
    const { width: w, height: h } = this.grab, f = this.focal(w, h);
    const profile = this.cam.kind === 'sim' ? DEFAULT_PROFILE : this.settings.profile;
    this.tracker ??= new Tracker(profile, { f: f.value, cx: w / 2, cy: h / 2 });
    this.dets = dets;
    const tel = this.s.telemetry, t = this.grabT;
    const p = this.tracker.update(dets, t, tel && t - tel.t < 2500 ? tel.tiltDeg : null, tel?.docked);
    if (this.log && this.s.phase === 'running' && t >= this.log.startT) this.log.track.push(p);
    const pose = this.tracker.poses.robot;
    let tagDistance: number | null = null;
    if (pose) {
      const face = robotFaces(profile).find((q) => q.id === pose.faces[0]);
      if (face) tagDistance = norm(add(pose.t, mulV(pose.R, face.center)));
    }
    const has = (ids: number[]) => dets.some((d) => ids.includes(d.id));
    // One blurred picture is no reason to say that something is out of sight.
    const seen = this.seenT, held = (k: keyof typeof seen, now: boolean) => { if (now) seen[k] = t; return t - seen[k] < 700; };
    const sees = { robot: held('robot', !!pose && this.tracker.steady), box: held('box', has([24, 36, 39, 43])), dock: held('dock', has([23])) || !!p.dock };
    this.set({ track: p, sees, tagDistance: tagDistance ?? (sees.robot ? this.s.tagDistance : null), calibrated: f.calibrated }, false);
  }

  /** New focal length (share of the long side) from a known real distance, for the camera in use. */
  calibrate(realM: number): { label: string; value: number } | null {
    const d = this.s.tagDistance;
    if (!d || !this.cam || this.cam.kind === 'sim') return null;
    const long = Math.max(this.grab.width, this.grab.height), v = (this.focal(this.grab.width, this.grab.height).value / long) * (realM / d);
    return v > 0.4 && v < 2.5 ? { label: this.cam.label, value: v } : null;
  }

  async start() {
    if (this.s.phase !== 'idle' || this.s.link !== 'on' || this.s.video !== 'on') return;
    if (!this.s.sees.robot || !this.tracker?.lock()) { this.set({ startError: 'robotNotVisible' }); return; }
    const now = performance.now(), { task, expected } = this.s;
    this.createdAt = new Date().toISOString();
    this.snapStart = this.snapshot();
    this.log = { task, expected: task === 'drive' ? expected : null, startT: now, endT: now, endedBy: 'operator', telemetry: [], track: [], phoneMoved: [], dock: this.dockPose() };
    this.gravity0 = this.gravity;
    this.host.start(now);
    this.evalT = now;
    this.startRecorder();
    this.set({ phase: 'running', elapsed: 0, live: null, startError: null, lastRecord: null, saveError: false });
    void this.keepAwake(true);
  }

  async finish(by: 'operator' | 'auto') {
    if (this.s.phase !== 'running' || !this.log) return;
    this.set({ phase: 'saving' });
    const log = roundLog({ ...this.log, endT: performance.now(), endedBy: by });
    const end = this.snapshot(), clip = await this.stopRecorder();
    this.log = null;
    const { w, h } = { w: this.grab.width, h: this.grab.height };
    const f = this.cam ? this.focal(w, h) : { value: 0, calibrated: false };
    const simVideo = this.settings.video === 'sim', simLink = this.settings.telemetry === 'sim';
    try {
      const head = await chainHead();
      const record: TestRecord = {
        id: crypto.randomUUID?.() ?? `${Date.now()}-${head.index}`, version: 1, index: head.index, rules: RULES_VERSION, createdAt: this.createdAt, appVersion: APP_VERSION,
        device: `${Capacitor.getPlatform()}; ${navigator.userAgent}`,
        sources: { telemetry: this.settings.telemetry, video: this.settings.video, robotName: this.s.robotName, scenario: simVideo || simLink ? this.s.scenario : null },
        profile: simVideo ? DEFAULT_PROFILE : this.settings.profile, focal: { value: Math.round(f.value * 10) / 10, calibrated: f.calibrated },
        log, evaluation: evaluate(log, true),
        video: clip && { mime: clip.mime, bytes: clip.data.byteLength, sha256: hashBytes(new Uint8Array(clip.data)) },
        snapshots: { start: this.snapStart, end }, prevHash: head.prevHash,
      };
      const sealed = await seal(record, await deviceKey());
      await addRecord(sealed, clip);
      void keepStorage();
      this.set({ phase: 'idle', lastRecord: sealed });
    } catch (e) { console.error(e); this.set({ phase: 'idle', saveError: true }); }
    this.host.prepare(this.s.task, this.s.task === 'drive' ? this.s.expected : null, this.s.scenario);
    this.tracker = null;
    this.set({ track: null, sees: { robot: false, box: false, dock: false } });
  }

  private snapshot(): string | null {
    if (!this.view) return null;
    const c = document.createElement('canvas'), k = 640 / Math.max(this.view.width, this.view.height);
    c.width = Math.round(this.view.width * k); c.height = Math.round(this.view.height * k);
    c.getContext('2d')!.drawImage(this.view, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75);
  }

  private startRecorder() {
    this.rec = null;
    if (!this.view?.captureStream || typeof MediaRecorder === 'undefined') return;
    const mime = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) return;
    try {
      const mr = new MediaRecorder(this.view.captureStream(20), { mimeType: mime, videoBitsPerSecond: 2_000_000 }), chunks: Blob[] = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.start(1000);
      this.rec = { mr, chunks, mime: mime.split(';')[0] };
    } catch { /* the timestamped log is still kept */ }
  }
  private async stopRecorder() {
    const r = this.rec;
    this.rec = null;
    if (!r) return null;
    if (r.mr.state !== 'inactive') await Promise.race([new Promise<void>((ok) => { r.mr.onstop = () => ok(); r.mr.stop(); }), new Promise((ok) => setTimeout(ok, 4000))]);
    const data = await new Blob(r.chunks, { type: r.mime }).arrayBuffer();
    return data.byteLength ? { mime: r.mime, data } : null;
  }

  private async keepAwake(on: boolean) {
    try {
      if (Capacitor.isNativePlatform()) {
        const { KeepAwake } = await import('@capacitor-community/keep-awake');
        await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
      } else if (on) this.wake = await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null;
      else { await this.wake?.release(); this.wake = null; }
    } catch { /* not supported */ }
  }
}
