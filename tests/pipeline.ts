import { createCanvas } from '@napi-rs/canvas';
import type { Direction, TaskId, TestLog } from '../src/core/types';
import { decodePacket, encodePacket } from '../src/core/protocol';
import { evaluate } from '../src/core/evaluate';
import { Detector } from '../src/vision/detector';
import { Tracker } from '../src/vision/tracker';
import { DEFAULT_PROFILE } from '../src/vision/markers';
import { SIM_FOCAL, SIM_H, SIM_W, drawScene } from '../src/sim/scene';
import { type ScenarioId, World, rng } from '../src/sim/world';

// One canvas for all runs; the native pixel copies are only freed by the garbage collector.
const cv = createCanvas(SIM_W, SIM_H), ctx = cv.getContext('2d');

/** Runs the full chain without a browser: rendered frame with noise -> tags -> poses -> log -> verdict. */
export async function runScenario(task: TaskId, expected: Direction | null, scenario: ScenarioId, opts: { fps?: number; noise?: number; focal?: number } = {}) {
  const { fps = 8, noise = 6, focal = SIM_FOCAL } = opts;
  const world = new World(task, expected, scenario, 3);
  const det = new Detector(), tr = new Tracker(DEFAULT_PROFILE, { f: focal, cx: SIM_W / 2, cy: SIM_H / 2 });
  const rand = rng(9), grain = new Int8Array(SIM_W * SIM_H + 4096).map(() => (rand() + rand() + rand() - 1.5) * noise * 1.6);
  const gray = new Uint8Array(SIM_W * SIM_H);
  const log: TestLog = { task, expected, startT: 0, endT: 0, endedBy: 'auto', telemetry: [], track: [], phoneMoved: [], dock: { distanceM: DEFAULT_PROFILE.dockDistance, tiltDeg: DEFAULT_PROFILE.dockTilt } };
  let nextTel = 0.35, seq = 0, detectMs = 0, frames = 0, maxErr = 0;
  for (let t = -1.5; ; t += 1 / fps) {
    const s = world.at(t);
    drawScene(ctx as unknown as CanvasRenderingContext2D, s);
    const d = ctx.getImageData(0, 0, SIM_W, SIM_H).data, shift = (rand() * 4096) | 0;
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = Math.max(0, Math.min(255, ((d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8) + grain[i + shift]));
    if (frames % 25 === 0) { (globalThis as { gc?: () => void }).gc?.(); await new Promise((r) => setImmediate(r)); }
    const m = performance.now(), dets = det.detect(gray, SIM_W, SIM_H);
    detectMs += performance.now() - m; frames++;
    const tel = log.telemetry[log.telemetry.length - 1];
    const p = tr.update(dets, t * 1000, tel && t * 1000 - tel.t < 2500 ? tel.tiltDeg : null, tel?.docked);
    if (t < 0) { if (t + 1 / fps >= 0) tr.lock(); continue; }
    log.track.push(p);
    if (p.robot && scenario !== 'fall') {
      const o = world.at(0), c = Math.cos(o.yaw), q = Math.sin(o.yaw), dx = s.x - o.x, dy = s.y - o.y;
      maxErr = Math.max(maxErr, Math.hypot(p.robot.x - (c * dx + q * dy), p.robot.y - (c * dy - q * dx)));
    }
    if (t >= nextTel) {
      nextTel += 1;
      const pk = world.packet(t, seq++, t * 1000);
      if (pk) log.telemetry.push({ t: t * 1000, ...decodePacket(encodePacket(pk))! });
    }
    log.endT = t * 1000;
    if (frames % 4 === 0 && evaluate(log, false).done) break;
    if (t > 100) break;
  }
  return { log, result: evaluate(log, true), detectMs: detectMs / frames, maxErr, canvas: cv };
}
