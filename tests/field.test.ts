import { describe, expect, test } from 'vitest';
import type { CriterionId } from '../src/core/types';
import { type Field, runField } from './field';

// The real robot sways and rolls a few centimetres while it "stands still", and a phone sees its small tags with noise.
const FRONT = [6, 24], ALL = [6, 12, 16, 21, 24, 36, 39, 43];
const QUALITY: Record<string, Partial<Field>> = {
  good: { px: 0.12 }, medium: { px: 0.3, focal: 0.74 }, poor: { px: 0.45, miss: 0.12, fps: 8, sway: 3.5, wander: 0.03 },
};
const run = (f: Field, seeds: number) => Array.from({ length: seeds }, (_, i) => runField({ ...f, seed: i + 1 }));
const failing = (r: ReturnType<typeof runField>) => r.result.criteria.filter((c) => c.status !== 'pass').map((c) => c.id);

const GOOD: [string, Field][] = [
  ['balance, front tags only', { task: 'balance', tags: FRONT, eye: [2, 0.05, 0.4] }],
  ['balance, all tags, from the side', { task: 'balance', tags: ALL, eye: [0.6, -1.9, 0.6] }],
  ['forward, towards the phone', { task: 'drive', expected: 'forward', tags: FRONT, eye: [2.6, 0.05, 0.5] }],
  ['back, away from the phone', { task: 'drive', expected: 'back', tags: FRONT, eye: [1.5, 0.05, 0.5] }],
  ['forward, seen from the side', { task: 'drive', expected: 'forward', tags: ALL, eye: [0.5, -2.1, 0.6] }],
  ['back, seen from the side', { task: 'drive', expected: 'back', tags: ALL, eye: [-0.5, -2.1, 0.6] }],
  ['left', { task: 'drive', expected: 'left', tags: ALL, eye: [1.8, 0.1, 0.5] }],
  ['right', { task: 'drive', expected: 'right', tags: ALL, eye: [1.8, 0.1, 0.5] }],
];
describe.each(Object.entries(QUALITY))('a swaying robot, %s picture', (name, q) => {
  test.each(GOOD)('%s passes', (_, f) => {
    const r = run({ ...f, ...q }, 12), bad = r.filter((x) => x.result.verdict !== 'PASS');
    expect(bad.length, JSON.stringify(bad.map(failing))).toBeLessThanOrEqual(name === 'poor' ? 1 : 0);
    // The start button must not flicker, and standing still must not be shown as driving.
    expect(r.reduce((a, x) => a + x.ready, 0) / r.length).toBeGreaterThan(name === 'poor' ? 0.6 : 0.9);
    if (f.task === 'balance') expect(Math.max(...r.map((x) => x.moving))).toBeLessThan(name === 'poor' ? 0.2 : 0.05);
  }, 120000);
});

const BAD: [string, Field, CriterionId][] = [
  ['falls', { task: 'balance', tags: FRONT, eye: [2, 0.05, 0.4], fallAt: 12 }, 'balanceTime'],
  ['drops the box', { task: 'balance', tags: ALL, eye: [2, 0.05, 0.4], dropAt: 12 }, 'box'],
  ['has no box', { task: 'balance', tags: [6], eye: [2, 0.05, 0.4] }, 'box'],
  ['drives only 0.6 m', { task: 'drive', expected: 'forward', tags: ALL, eye: [0.5, -2.1, 0.6], dist: 0.6 }, 'distance'],
  ['drives 1.4 m', { task: 'drive', expected: 'forward', tags: ALL, eye: [0.7, -2.3, 0.6], dist: 1.4 }, 'distance'],
  ['does not move', { task: 'drive', expected: 'forward', tags: ALL, eye: [0.5, -2.1, 0.6], dist: 0 }, 'distance'],
];
test.each(BAD)('a robot that %s never passes', (_, f, id) => {
  for (const q of [QUALITY.good, QUALITY.medium]) for (const r of run({ ...f, ...q }, 8)) { expect(r.result.verdict).toBe('FAIL'); expect(failing(r)).toContain(id); }
}, 120000);
