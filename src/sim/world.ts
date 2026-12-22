import type { Command, Direction, TaskId } from '../core/types';
import type { Packet } from '../core/protocol';

export type ScenarioId = 'ok' | 'fall' | 'boxDrop' | 'linkLoss' | 'short' | 'wrongWay' | 'missDock' | 'lateCharge' | 'noCharge' | 'shortHold';

export const SCENARIOS: Record<TaskId, ScenarioId[]> = {
  balance: ['ok', 'fall', 'boxDrop', 'linkLoss'],
  drive: ['ok', 'short', 'wrongWay', 'fall', 'boxDrop', 'linkLoss'],
  charge: ['ok', 'missDock', 'lateCharge', 'noCharge', 'linkLoss'],
  mission: ['ok', 'shortHold', 'boxDrop', 'fall', 'noCharge', 'linkLoss'],
};

/** Where the axle ends up when docked, and the station tag behind it. The tag faces the approach side (-y). */
const DOCKED_Y = 0.6;
export const DOCK = { x: 1, y: DOCKED_Y + 0.183 };
/** Drawing v3, page 10. */
const DOCKED_TILT = 8.1;

export interface WorldState {
  x: number; y: number; yaw: number; tilt: number;
  box: null | { x: number; y: number; yaw: number; z: number };
  charging: boolean; docked: boolean; motorsOn: boolean; fallen: boolean;
  mv: number; pct: number; command: Command; linkUp: boolean;
}

interface Seg { d: number; v?: number; w?: number; cmd?: Command }

const DT = 0.02;
const deg = Math.PI / 180;

/** A scripted robot. Time 0 is the moment the test starts; before that it just balances. */
export class World {
  private states: WorldState[] = [];
  private start: WorldState;
  readonly scenario: ScenarioId;

  constructor(readonly task: TaskId, expected: Direction | null, scenario: ScenarioId, seed = 1) {
    this.scenario = SCENARIOS[task].includes(scenario) ? scenario : 'ok';
    const s = this.scenario, dir = expected ?? 'forward';
    let pose = { x: 0, y: 0, yaw: 0 }, segs: Seg[] = [], event = 0;
    if (task === 'balance') { pose = { x: 0.5, y: 0, yaw: 0 }; segs = [{ d: 60 }]; event = 13; }
    if (task === 'drive') {
      const flip: Record<Direction, Direction> = { forward: 'back', back: 'forward', left: 'right', right: 'left' };
      const go = s === 'wrongWay' ? flip[dir] : dir, k = s === 'short' ? 0.5 : 1;
      pose = { x: go === 'forward' ? 0 : go === 'back' ? 1 : 0.5, y: 0, yaw: 0 };
      const move: Seg = go === 'forward' ? { d: 4 * k, v: 0.25 } : go === 'back' ? { d: 4 * k, v: -0.25 }
        : { d: 2 * k, w: go === 'left' ? 45 : -45 };
      segs = [{ d: 1.5 }, { ...move, cmd: go }, { d: 60, cmd: 'stop' }]; event = 3;
    }
    if (task === 'charge') {
      // Inside the 30 cm approach zone around the station
      pose = { x: 1, y: 0.42, yaw: 90 };
      const d = s === 'missDock' ? 0.6 : 1.8;
      segs = [{ d: 1.5 }, { d: 0.5, w: 16 }, { d: 0.5, w: -16 }, { d, v: 0.1 }, { d: 60 }]; event = 3;
    }
    if (task === 'mission') {
      segs = [{ d: 6.2 }, { d: 4, v: 0.25, cmd: 'forward' }, { d: 0.8, cmd: 'stop' }, { d: 2, w: 45, cmd: 'left' },
        { d: s === 'shortHold' ? 2 : 6.5, cmd: 'stop' }, { d: DOCKED_Y / 0.15, v: 0.15 }, { d: 60 }]; event = 9;
    }
    this.start = { ...pose, yaw: pose.yaw * deg, tilt: 0, box: null, charging: false, docked: false, motorsOn: true, fallen: false, mv: 11240, pct: 62, command: 'none', linkUp: true };
    this.run(segs, event, rng(seed));
  }

  private run(segs: Seg[], event: number, rand: () => number) {
    const st = { ...this.start };
    let v = 0, w = 0, prevV = 0, t = 0, noise = 0, dockT = -1, fallW = 0;
    const total = segs.reduce((a, s) => a + s.d, 0);
    let i = 0, left = segs[0].d;
    while (t < total) {
      while (left <= 1e-9 && i < segs.length - 1) left += segs[++i].d;
      const seg = segs[i];
      if (seg.cmd) st.command = seg.cmd;
      const k = DT / 0.22;
      v += ((seg.v ?? 0) - v) * k; w += ((seg.w ?? 0) - w) * k;
      const acc = (v - prevV) / DT; prevV = v;
      noise += (rand() - 0.5) * 0.5 - noise * 0.06;
      if (this.scenario === 'fall' && t > event) {
        st.fallen = Math.abs(st.tilt) > 40; fallW += 9 * DT * 20;
        st.tilt = Math.min(83, st.tilt + fallW * DT); v = 0; w = 0; st.motorsOn = !st.fallen;
        if (st.tilt > 50 && !st.box) st.box = { x: st.x + 0.42 * Math.cos(st.yaw), y: st.y + 0.42 * Math.sin(st.yaw), yaw: st.yaw + 0.5, z: 0.035 };
      } else if (st.docked) st.tilt += (DOCKED_TILT - st.tilt) * 0.05;
      else st.tilt = 1.3 * Math.sin(t * 2.3) + 0.6 * Math.sin(t * 5.1 + 1) + noise + acc * 9;
      st.x += v * Math.cos(st.yaw) * DT; st.y += v * Math.sin(st.yaw) * DT; st.yaw += w * deg * DT;
      if (this.scenario === 'boxDrop' && t > event && !st.box) {
        const a = st.yaw - Math.PI / 2;
        st.box = { x: st.x + 0.26 * Math.cos(a), y: st.y + 0.26 * Math.sin(a), yaw: st.yaw + 0.3, z: 0.035 };
      }
      if (dockT < 0 && (this.task === 'charge' || this.task === 'mission') && st.y > DOCKED_Y - 0.012 && Math.abs(v) < 0.03) { dockT = t; st.docked = true; st.motorsOn = false; }
      const delay = this.scenario === 'noCharge' ? Infinity : this.scenario === 'lateCharge' ? 7.5 : 1.8;
      if (dockT >= 0 && t - dockT > delay && !st.charging) { st.charging = true; st.mv += 160; }
      st.mv += st.charging ? 0.06 : -0.02;
      st.pct = st.charging ? 63 : 62;
      st.linkUp = !(this.scenario === 'linkLoss' && t > event && t < event + 4);
      this.states.push({ ...st, box: st.box && { ...st.box } });
      t += DT; left -= DT;
    }
  }

  /** State at time t (seconds since test start). */
  at(t: number): WorldState {
    if (t < 0) return { ...this.start, tilt: 1.3 * Math.sin(t * 2.3) + 0.6 * Math.sin(t * 5.1 + 1) };
    return this.states[Math.min(this.states.length - 1, Math.floor(t / DT))];
  }

  packet(t: number, seq: number, uptimeMs: number): Packet | null {
    const s = this.at(t);
    if (!s.linkUp) return null;
    return {
      seq, uptimeMs, tiltDeg: s.tilt, batteryMv: s.mv, batteryPct: s.pct, charging: s.charging,
      docked: s.docked, motorsOn: s.motorsOn, fallen: s.fallen, command: s.command,
    };
  }
}

export function rng(seed: number) {
  let a = seed * 0x9e3779b9;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
