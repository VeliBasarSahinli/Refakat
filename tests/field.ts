import type { Direction, TaskId, TestLog } from '../src/core/types';
import { evaluate } from '../src/core/evaluate';
import type { Detection } from '../src/vision/detector';
import { type M3, T, add, cross, dot, fromCols, mul, mulV, sub, unit } from '../src/vision/linalg';
import { DEFAULT_PROFILE, type RobotProfile, type TagFace, type V3, boxFaces, faceCorners, robotFaces } from '../src/vision/markers';
import { Tracker } from '../src/vision/tracker';
import { rng } from '../src/sim/world';

/** One test day with the real robot, without drawing pictures: corner positions with noise go straight to the tracker. */
export interface Field {
  task: TaskId; expected?: Direction;
  /** Tags that are fixed to the robot. */
  tags: number[];
  /** Phone position, metres, and the robot's heading, degrees. */
  eye: V3; heading?: number;
  /** Noise of a tag corner, pixels, and share of frames in which a tag is missed. */
  px?: number; miss?: number; fps?: number;
  /** Robot sway: tilt degrees, position metres, period seconds, constant lean. */
  sway?: number; wander?: number; period?: number; lean?: number;
  /** Real focal length as a share of the long side; the app assumes 0.78. */
  focal?: number;
  dist?: number; seed?: number; profile?: RobotProfile; dropAt?: number; fallAt?: number;
}
const rotZ = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const rotY = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const D = Math.PI / 180;

export function runField(o: Field) {
  const { px = 0.25, miss = 0.05, fps = 12, sway = 2.5, wander = 0.02, period = 2.2, lean = 1, focal = 0.78, dist = 1, seed = 1, profile = DEFAULT_PROFILE } = o;
  const rand = rng(seed), gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const W = 1280, H = 720, f = focal * W, app = 0.78 * W;
  const tr = new Tracker(profile, { f: app, cx: W / 2, cy: H / 2 });
  const head = (o.heading ?? 0) * D, look: V3 = [0.5 * dist * Math.cos(head) * (o.task === 'drive' && (o.expected === 'forward' || o.expected === 'back') ? (o.expected === 'forward' ? 1 : -1) : 0), 0, 0.15];
  const z = unit(sub(look, o.eye)), x = unit(cross(z, [0, 0, 1])), W2C = T(fromCols(x, cross(z, x), z));
  const phase = rand() * 6;
  const state = (t: number) => {
    const u = Math.max(0, Math.min(1, (t - 1.5) / 3.5)), s = u * u * (3 - 2 * u), mv = o.task === 'drive' ? s : 0;
    const k = o.expected === 'forward' ? 1 : o.expected === 'back' ? -1 : 0, r = o.expected === 'left' ? 90 : o.expected === 'right' ? -90 : 0;
    const w = (2 * Math.PI) / period, along = k * dist * mv + wander * Math.sin(w * t + phase) + wander * 0.4 * Math.sin(w * 2.3 * t);
    let tilt = lean + sway * Math.sin(w * t + phase + 1) + 0.3 * sway * Math.sin(w * 2.7 * t);
    if (o.fallAt !== undefined && t > o.fallAt) tilt += Math.min(80, 160 * (t - o.fallAt) ** 2);
    return { x: along * Math.cos(head), y: along * Math.sin(head), yaw: head + (r * mv + 1.5 * Math.sin(w * 0.6 * t)) * D, tilt };
  };
  const see = (t: number): Detection[] => {
    const s = state(t), R = mul(rotZ(s.yaw), rotY(s.tilt * D)), h = profile.robotTagHeight, axle: V3 = [s.x, s.y, 0.0625], out: Detection[] = [];
    const place = (faces: TagFace[], up: number, drop: V3 | null) => {
      for (const face of faces) {
        if (!o.tags.includes(face.id) || rand() < miss) continue;
        const to = (p: V3): V3 => (drop ? add(p, drop) : add(axle, mulV(R, add(p, [0, 0, up - 0.0625]))));
        const n = drop ? face.normal : mulV(R, face.normal), view = unit(sub(o.eye, to(face.center)));
        if (dot(n, view) < 0.3) continue;
        const corners = faceCorners(face).map((p) => { const c = mulV(W2C, sub(to(p), o.eye)); return [W / 2 + (f * c[0]) / c[2] + px * gauss(), H / 2 + (f * c[1]) / c[2] + px * gauss()] as [number, number]; });
        if (corners.some(([a, b]) => a < 3 || b < 3 || a > W - 3 || b > H - 3)) continue;
        if (Math.hypot(corners[0][0] - corners[1][0], corners[0][1] - corners[1][1]) < 13) continue;
        out.push({ id: face.id, corners });
      }
    };
    place(robotFaces(profile), h, null);
    place(boxFaces(profile), h + 0.12, o.dropAt !== undefined && t > o.dropAt ? [s.x + 0.25, s.y + 0.1, 0.035] : null);
    return out;
  };
  const log: TestLog = { task: o.task, expected: o.expected ?? null, startT: 0, endT: 0, endedBy: 'auto', telemetry: [], track: [], phoneMoved: [], dock: { distanceM: 0.17, tiltDeg: 8 } };
  let next = 0.4, last = state(-1.6).tilt, readyFrames = 0, preFrames = 0;
  for (let t = -1.6, i = 0; ; t += 1 / fps, i++) {
    const p = tr.update(see(t), t * 1000, last, false);
    if (t < 0) { preFrames++; if (p.motion === 'static' || p.motion === 'recovering') readyFrames++; if (t + 1 / fps >= 0) tr.lock(); continue; }
    log.track.push(p);
    if (t >= next) { next += 1; last = state(t).tilt; log.telemetry.push({ t: t * 1000, seq: 0, uptimeMs: 0, tiltDeg: last, batteryMv: null, batteryPct: null, charging: null, docked: false, motorsOn: o.fallAt === undefined || t < o.fallAt, fallen: Math.abs(last) > 30, command: 'none' }); }
    log.endT = t * 1000;
    if (i % 5 === 0 && evaluate(log, false).done) break;
  }
  const result = evaluate(log, true);
  return { log, result, ready: readyFrames / preFrames, false: log.track.filter((p) => p.motion === 'fallen').length, moving: log.track.filter((p) => p.motion === 'moving' || p.motion === 'turning').length / log.track.length };
}
