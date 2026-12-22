import type { Direction, TaskId } from '../core/types';
import type { Packet } from '../core/protocol';
import { type ScenarioId, World } from '../sim/world';

/** One simulated robot shared by the simulated link and the simulated camera, so both show the same events. */
export class SimHost {
  private world = new World('balance', null, 'ok');
  private t0: number | null = null;
  prepare(task: TaskId, expected: Direction | null, scenario: ScenarioId) { this.world = new World(task, expected, scenario, (Math.random() * 1e6) | 0); this.t0 = null; }
  start(now: number) { this.t0 = now; }
  private time() { const n = performance.now(); return this.t0 === null ? n / 1000 - 1e5 : (n - this.t0) / 1000; }
  state() { return this.world.at(this.time()); }
  packet(seq: number): Packet | null { return this.world.packet(this.time(), seq, Math.round(performance.now())); }
}
