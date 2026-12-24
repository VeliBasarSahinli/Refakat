import type { Direction, Motion, TrackPoint } from '../core/types';
import { RULES } from '../core/rules';
import { type Detection } from './detector';
import { type M3, T, add, col, cross, dot, fromCols, mul, mulV, norm, scale, sub, unit } from './linalg';
import { type RobotProfile, type V3, boxFaces, dockFaces, robotFaces } from './markers';
import { type Camera, type Pose, solvePose } from './pose';

const DEG = 180 / Math.PI;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

interface Sample { t: number; x: number; y: number; yaw: number }

/** Turns tag detections into floor positions, headings and a motion state. */
export class Tracker {
  private robot: Pose | null = null;
  private robotT = -1e9;
  private box: Pose | null = null;
  private boxT = -1e9;
  private up: V3 = [0, -1, 0];
  private recent: { t: number; pose: Pose }[] = [];
  /** Camera to floor frame. */
  private G: M3 | null = null;
  private origin: V3 = [0, 0, 0];
  private dockSum: V3 = [0, 0, 0];
  private dockN = 0;
  private hist: Sample[] = [];
  private moving = false;
  private turning = false;
  private rest: { x: number; y: number; yaw: number } | null = null;
  private restT = 0;
  /** Latest poses in the camera frame, for drawing. */
  poses: { robot: Pose | null; box: Pose | null; dock: Pose | null } = { robot: null, box: null, dock: null };

  private faces;
  constructor(private profile: RobotProfile, public cam: Camera) {
    this.faces = { robot: robotFaces(profile), box: boxFaces(profile), dock: dockFaces(profile) };
  }

  /** Enough recent sightings to fix a start pose. */
  get steady() { return this.recent.length >= 5; }

  private toImage(p: V3): [number, number] | null {
    return p[2] > 0.05 ? [this.cam.cx + (this.cam.f * p[0]) / p[2], this.cam.cy + (this.cam.f * p[1]) / p[2]] : null;
  }
  /** Image position of a floor point given in the test frame. */
  projectFloor(x: number, y: number) {
    return this.G && this.toImage(add(this.origin, mulV(T(this.G), [x, y, -this.profile.robotTagHeight])));
  }
  /** The robot's body line, and the true vertical through its base, in the image. */
  axis(): { base: [number, number]; top: [number, number]; plumb: [number, number] } | null {
    const r = this.poses.robot;
    if (!r) return null;
    const zb = col(r.R, 2), h = this.profile.robotTagHeight;
    const b = sub(r.t, scale(zb, h)), len = h * 3;
    const base = this.toImage(b), top = this.toImage(add(b, scale(zb, len))), plumb = this.toImage(add(b, scale(this.up, len)));
    return base && top && plumb && { base, top, plumb };
  }

  /** Make the robot's present place the origin and its heading the x axis. */
  lock(): boolean {
    const r = this.recent;
    if (r.length < 3) return false;
    let u: V3 = [0, 0, 0], f: V3 = [0, 0, 0], o: V3 = [0, 0, 0];
    for (const { pose } of r) { u = add(u, unit(col(pose.R, 2))); f = add(f, col(pose.R, 0)); o = add(o, pose.t); }
    this.up = unit(u);
    this.setFrame(f, scale(o, 1 / r.length));
    this.hist = [];
    this.moving = this.turning = false;
    this.rest = null;
    return true;
  }

  private setFrame(forward: V3, origin: V3) {
    const z = this.up, x = unit(sub(forward, scale(z, dot(forward, z)))), y = cross(z, x);
    this.G = T(fromCols(x, y, z));
    this.origin = origin;
  }

  update(dets: Detection[], t: number, robotTilt: number | null, docked = false): TrackPoint {
    const { faces, cam } = this;
    const fresh = t - this.robotT < 500;
    const robot = solvePose(dets, faces.robot, cam, { pose: fresh ? this.robot : null, up: this.up });
    const dock = solvePose(dets, faces.dock, cam, { pose: null, up: this.up });
    const boxUp = robot ? unit(col(robot.R, 2)) : this.up;
    let box = solvePose(dets, faces.box, cam, { pose: t - this.boxT < 500 ? this.box : null, up: boxUp });
    if (robot) {
      this.robot = robot; this.robotT = t;
      this.recent.push({ t, pose: robot });
      while (this.recent.length && t - this.recent[0].t > 1200) this.recent.shift();
      if (!this.G) { this.up = unit(col(robot.R, 2)); this.setFrame(col(robot.R, 0), robot.t); }
    }
    if (box) { this.box = box; this.boxT = t; }
    if (dock && this.dockN < 200) { this.dockSum = add(this.dockSum, dock.t); this.dockN++; }
    this.poses = { robot, box, dock };

    const out: TrackPoint = { t, robot: null, dock: null, box: null, motion: 'lost', direction: null };
    const G = this.G;
    if (!G) return out;
    if (this.dockN) {
      const d = mulV(G, sub(scale(this.dockSum, 1 / this.dockN), this.origin));
      out.dock = { x: d[0], y: d[1] };
    }
    let camTilt: number | null = null;
    if (robot) {
      const p = mulV(G, sub(robot.t, this.origin)), R = mul(G, robot.R), fwd = col(R, 0), zb = col(R, 2);
      const yaw = Math.atan2(fwd[1], fwd[0]);
      const pitch = Math.atan2(zb[0] * Math.cos(yaw) + zb[1] * Math.sin(yaw), zb[2]) * DEG;
      // Pitch is only well measured when a side face is visible (it is then an in-plane rotation).
      if (robot.faces.includes(12) || robot.faces.includes(21)) camTilt = pitch;
      out.robot = { x: p[0], y: p[1], yaw: yaw * DEG, tilt: camTilt };
      this.hist.push({ t, x: p[0], y: p[1], yaw });
      if (box) {
        // Along the robot's heading but upright: the lean of a single small tag is too uncertain to use here.
        const d = mulV(G, sub(box.t, robot.t)), b: V3 = [d[0] * Math.cos(yaw) + d[1] * Math.sin(yaw), d[1] * Math.cos(yaw) - d[0] * Math.sin(yaw), d[2]];
        // A face seen edge-on gives a poor depth; ignore wild values.
        if (norm(b) < 3) out.box = { x: b[0], y: b[1], z: b[2] };
      }
      const leaning = Math.acos(Math.max(-1, Math.min(1, zb[2]))) * DEG;
      if (leaning > RULES.fallTiltDeg + 10) { out.motion = 'fallen'; return out; }
    }
    if (robotTilt !== null && Math.abs(robotTilt) > RULES.fallTiltDeg) { out.motion = 'fallen'; return out; }
    if (t - this.robotT > 700) { this.hist = []; this.rest = null; this.moving = this.turning = false; return out; }
    const { motion, direction } = this.classify(t, docked ? 0 : camTilt ?? robotTilt ?? 0);
    out.motion = motion; out.direction = direction;
    return out;
  }

  /**
   * A balancing robot is never quite still: it sways and rolls a few centimetres back and forth.
   * It counts as moving only once it leaves its resting place, and as resting again once it stops getting anywhere.
   */
  private classify(t: number, tilt: number): { motion: Motion; direction: Direction | null } {
    const h = this.hist;
    while (h.length && t - h[0].t > MOTION.windowMs) h.shift();
    const now = middle(h.filter((s) => t - s.t <= 350)), dt = Math.min(500, t - this.restT) / 1000;
    this.restT = t;
    if (!now) return { motion: 'static', direction: null };
    const rest = (this.rest ??= { ...now });
    const first = middle(h.filter((s) => s.t - h[0].t <= 350))!, full = t - h[0].t > MOTION.windowMs * 0.7;
    const along = (a: { x: number; y: number }) => (now.x - a.x) * Math.cos(now.yaw) + (now.y - a.y) * Math.sin(now.yaw);
    const turned = wrap(now.yaw - rest.yaw) * DEG, gone = Math.hypot(now.x - rest.x, now.y - rest.y);
    if (!this.moving && !this.turning) {
      if (Math.abs(turned) > MOTION.leaveDeg) this.turning = true;
      else if (gone > MOTION.leaveM) this.moving = true;
      else {
        // The resting place follows slow drift.
        const k = Math.min(1, dt / 3);
        rest.x += (now.x - rest.x) * k; rest.y += (now.y - rest.y) * k; rest.yaw += wrap(now.yaw - rest.yaw) * k;
      }
    } else {
      const dYaw = Math.abs(wrap(now.yaw - first.yaw)) * DEG, dPos = Math.hypot(now.x - first.x, now.y - first.y);
      this.turning = dYaw > MOTION.leaveDeg || (this.turning && (!full || dYaw > MOTION.stopDeg));
      this.moving = !this.turning && (dPos > MOTION.stopM || (this.moving && !full));
      if (!this.turning && !this.moving) this.rest = { x: (now.x + first.x) / 2, y: (now.y + first.y) / 2, yaw: now.yaw };
    }
    if (this.turning) {
      const w = full ? wrap(now.yaw - first.yaw) : wrap(now.yaw - rest.yaw);
      return { motion: 'turning', direction: w > 0 ? 'left' : 'right' };
    }
    if (this.moving) return { motion: 'moving', direction: (full ? along(first) : along(rest)) > 0 ? 'forward' : 'back' };
    if (Math.abs(tilt) > 4) return { motion: 'recovering', direction: null };
    return { motion: 'static', direction: null };
  }
}

const MOTION = { windowMs: 1100, leaveM: 0.08, stopM: 0.05, leaveDeg: 15, stopDeg: 9 };

/** Median place and heading: single bad frames do not count. */
function middle(s: Sample[]): { x: number; y: number; yaw: number } | null {
  if (!s.length) return null;
  const m = (v: number[]) => { const a = [...v].sort((p, q) => p - q), k = a.length >> 1; return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2; };
  return { x: m(s.map((q) => q.x)), y: m(s.map((q) => q.y)), yaw: s[0].yaw + m(s.map((q) => wrap(q.yaw - s[0].yaw))) };
}
