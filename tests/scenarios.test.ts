import { describe, expect, test } from 'vitest';
import type { CriterionId, Direction, TaskId } from '../src/core/types';
import type { ScenarioId } from '../src/sim/world';
import { SIM_FOCAL, placeCamera } from '../src/sim/scene';
import { runScenario } from './pipeline';

const failed = (r: Awaited<ReturnType<typeof runScenario>>) => r.result.criteria.filter((c) => c.status !== 'pass').map((c) => c.id);

const PASSING: [TaskId, Direction | null][] = [
  ['balance', null], ['drive', 'forward'], ['drive', 'back'], ['drive', 'left'], ['drive', 'right'], ['charge', null], ['mission', null],
];
const FAILING: [TaskId, Direction | null, ScenarioId, CriterionId][] = [
  ['balance', null, 'fall', 'balanceTime'], ['balance', null, 'boxDrop', 'box'], ['balance', null, 'linkLoss', 'link'],
  ['drive', 'forward', 'short', 'distance'], ['drive', 'left', 'short', 'turnAngle'], ['drive', 'forward', 'wrongWay', 'direction'],
  ['drive', 'left', 'wrongWay', 'direction'], ['drive', 'forward', 'fall', 'upright'], ['drive', 'forward', 'boxDrop', 'box'], ['drive', 'forward', 'linkLoss', 'link'],
  ['charge', null, 'missDock', 'docked'], ['charge', null, 'lateCharge', 'chargeStart'], ['charge', null, 'noCharge', 'chargeStart'], ['charge', null, 'linkLoss', 'link'],
  ['mission', null, 'shortHold', 'targetHold'], ['mission', null, 'boxDrop', 'box'], ['mission', null, 'fall', 'upright'], ['mission', null, 'noCharge', 'chargeStart'], ['mission', null, 'linkLoss', 'link'],
];

describe('camera frames to verdict', async () => {
  test.each(PASSING)('%s %s passes', async (task, dir) => {
    const r = await runScenario(task, dir, 'ok');
    expect(failed(r)).toEqual([]);
    expect(r.result.verdict).toBe('PASS');
    expect(r.maxErr).toBeLessThan(0.05);
  }, 60000);

  test.each(FAILING)('%s %s with %s fails on %s', async (task, dir, sc, id) => {
    const r = await runScenario(task, dir, sc);
    expect(r.result.verdict).toBe('FAIL');
    expect(failed(r)).toContain(id);
  }, 60000);

  test('still works from further away with strong noise', async () => {
    placeCamera([0.05, -1.95, 1.05], [0.5, 0.2, 0.16]);
    const r = await runScenario('mission', null, 'ok', { noise: 10 });
    placeCamera([0.15, -1.55, 0.95], [0.52, 0.25, 0.18]);
    expect(failed(r)).toEqual([]);
  }, 60000);

  test('a 10% wrong focal length does not change the verdict', async () => {
    for (const k of [0.9, 1.1]) expect(failed(await runScenario('drive', 'forward', 'ok', { focal: SIM_FOCAL * k }))).toEqual([]);
  }, 60000);
});
