import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PACKET_SIZE, type Packet, decodePacket, encodePacket, parseDashboard, parseJsonPacket } from '../src/core/protocol';
import { GENESIS, canonical, createKey, hashBytes, intact, roundLog, seal, verify } from '../src/core/integrity';
import { RULES_VERSION } from '../src/core/rules';
import { evaluate } from '../src/core/evaluate';
import type { TestLog, TestRecord } from '../src/core/types';
import { DEFAULT_PROFILE } from '../src/vision/markers';

const P: Packet = { seq: 513, uptimeMs: 70000123, tiltDeg: -3.27, batteryMv: 11432, batteryPct: 78, charging: true, docked: false, motorsOn: true, fallen: false, command: 'left' };

describe('robot link', () => {
  test('packet survives a round trip', () => expect(decodePacket(encodePacket(P))).toEqual(P));
  test('bad packets are refused', () => {
    expect(decodePacket(new DataView(new ArrayBuffer(5)))).toBeNull();
    expect(decodePacket(new DataView(new ArrayBuffer(PACKET_SIZE)))).toBeNull();
    const v = encodePacket(P); v.setUint8(11, 140);
    expect(decodePacket(v)).toBeNull();
    for (const s of ['x', 'null', '{}', '{"tiltDeg":400,"batteryPct":5,"charging":true}']) expect(parseJsonPacket(s)).toBeNull();
  });
  test('json form', () => expect(parseJsonPacket(JSON.stringify(P))).toEqual(P));
  // Exact output of webStatus() in the team's balance firmware (commit 5d9d6ec).
  const S = (state: string, tilt: string, more = '') => `{"state":"${state}","tilt":${tilt},"u":-83,"pos":12${more},"p":{"kp":70.00,"ki":20.00,"kd":2.000,"vp":1.600,"vi":1.000,"p0":24.75,"dz":60,"tdb":0.50,"ra":3.5,"ff":1.00,"ky":2.00,"kyi":4.00,"auto":0}}`;
  test('balance firmware status', () => {
    expect(parseDashboard(S('DENGEDE', '-1.25'), 7)).toEqual({ seq: 7, uptimeMs: 0, tiltDeg: -1.25, batteryMv: null, batteryPct: null, charging: null, docked: false, motorsOn: true, fallen: false, command: 'none' });
    expect(parseDashboard(S('BEKLEMEDE', '62.10'), 0)).toMatchObject({ motorsOn: false, fallen: true });
    expect(parseDashboard(S('DIK TUTULMASI BEKLENIYOR', '3.00'), 0)).toMatchObject({ motorsOn: false, fallen: false });
    expect(parseDashboard(S('DENGEDE', '0.40', ',"ms":5000,"cmd":"left","mv":11400,"pct":50,"chg":true,"dock":true'), 0)).toMatchObject({ uptimeMs: 5000, command: 'left', batteryMv: 11400, batteryPct: 50, charging: true, docked: true });
    for (const bad of ['', '<!DOCTYPE html>', '{}', S('DENGEDE', 'nan'), S('DENGEDE', '500.00')]) expect(parseDashboard(bad, 0)).toBeNull();
  });
  test('the C header writes the same bytes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'refakat-')), c = join(dir, 'a.c'), bin = join(dir, 'a');
    writeFileSync(c, `#include <stdio.h>\n#include "${resolve('firmware/refakat_robot/refakat_protocol.h')}"
int main(void){refakat_state_t s={513,70000123u,-3.27f,11432,78,REFAKAT_CHARGING|REFAKAT_MOTORS_ON,REFAKAT_CMD_LEFT};
uint8_t b[REFAKAT_PACKET_SIZE];refakat_encode(&s,b);for(int i=0;i<REFAKAT_PACKET_SIZE;i++)printf("%02x",b[i]);return 0;}`);
    execFileSync('cc', ['-Wall', '-Werror', '-o', bin, c]);
    expect(execFileSync(bin).toString()).toBe(Buffer.from(encodePacket(P).buffer).toString('hex'));
  });
});

describe('robot calculations', () => {
  test('tilt sign, filter and battery percentage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'refakat-')), c = join(dir, 'm.c'), bin = join(dir, 'm');
    // The robot leans 10 degrees forward while still: gravity must settle the filter there, from a gyro with a small drift.
    writeFileSync(c, `#include <stdio.h>\n#include "${resolve('firmware/refakat_robot/refakat_math.h')}"
int main(void){float a=10.0f/57.29578f,t=0;for(int i=0;i<2000;i++)t=refakat_filter(t,0.2f,refakat_accel_tilt(-sinf(a),cosf(a)),0.005f);
printf("%.2f %d %d %d %d",t,refakat_percent_3s(12600),refakat_percent_3s(11400),refakat_percent_3s(9000),refakat_percent_3s(0));return 0;}`);
    execFileSync('cc', ['-Wall', '-Werror', '-o', bin, c, '-lm']);
    const [t, ...pct] = execFileSync(bin).toString().split(' ').map(Number);
    expect(Math.abs(t - 10)).toBeLessThan(0.2);
    expect(pct).toEqual([100, 50, 0, 0]);
  });
});

describe('sealed records', () => {
  const log: TestLog = roundLog({
    task: 'balance', expected: null, startT: 1000.123, endT: 6000.456, endedBy: 'operator', phoneMoved: [], dock: { distanceM: 0.17, tiltDeg: 8.1 },
    telemetry: [1, 2, 3, 4].map((i) => ({ ...P, t: 1000 * i + 500.77, tiltDeg: 1 })),
    track: Array.from({ length: 40 }, (_, i) => ({ t: 1000 + i * 125, robot: { x: 0.001234567, y: 0, yaw: 0, tilt: null }, dock: null, box: { x: 0, y: 0, z: 0.15 }, motion: 'static' as const, direction: null })),
  });
  const video = new Uint8Array([1, 2, 3]);
  const rec: TestRecord = {
    id: 'a', version: 1, index: 0, rules: RULES_VERSION, createdAt: '2026-12-22T09:00:00.000Z', appVersion: '1', device: 'test',
    sources: { telemetry: 'sim', video: 'sim', robotName: 'x', scenario: 'ok' }, profile: DEFAULT_PROFILE, focal: { value: 1, calibrated: true },
    log, evaluation: evaluate(log, true), video: { mime: 'video/mp4', bytes: 3, sha256: hashBytes(video) }, snapshots: { start: null, end: null }, prevHash: GENESIS,
  };
  test('a robot propped up with its motors off cannot pass the balance test', () => {
    const long = (motorsOn: boolean): TestLog => ({
      ...log, startT: 0, endT: 31000, telemetry: Array.from({ length: 31 }, (_, i) => ({ ...P, t: 1000 * i + 500, tiltDeg: 1, motorsOn, batteryMv: null, batteryPct: null, charging: null })),
      track: Array.from({ length: 248 }, (_, i) => ({ ...log.track[0], t: i * 125 })),
    });
    expect(evaluate(long(true), true).verdict).toBe('PASS');
    expect(evaluate(long(false), true).criteria.filter((c) => c.status === 'fail').map((c) => c.id)).toEqual(['motors']);
  });
  test('an unknown charging state never counts as the start of charging', () => {
    const l: TestLog = { ...log, task: 'charge', telemetry: [null, null, true, true].map((charging, i) => ({ ...P, t: 1500 + 1000 * i, charging })) };
    expect(evaluate(l, true).metrics.chargeDelayS).toBeNull();
    expect(evaluate(l, true).events.map((e) => e.id)).not.toContain('charging');
  });
  test('a stopped-early balance test fails', () => expect(rec.evaluation.verdict).toBe('FAIL'));
  test('key order does not matter', () => expect(canonical({ b: 1, a: [2, { d: 3, c: undefined }] })).toBe('{"a":[2,{"d":3}],"b":1}'));
  test('untouched record verifies', async () => {
    const s = structuredClone(await seal(rec, await createKey()));
    expect(intact(await verify(s, GENESIS, video))).toBe(true);
  });
  test('turning FAIL into PASS is detected, even with a recomputed hash', async () => {
    const key = await createKey(), s = structuredClone(await seal(rec, key));
    s.record.evaluation.verdict = 'PASS';
    expect((await verify(s, GENESIS, video)).content).toBe(false);
    const redone = await seal(s.record, null);
    const c = await verify({ ...s, hash: redone.hash }, GENESIS, video);
    expect(c).toMatchObject({ content: true, signature: false, verdict: false });
  });
  test('a report judged by older rules is not re-judged', async () => {
    const old = { ...rec, rules: RULES_VERSION - 1, evaluation: { ...rec.evaluation, metrics: { ...rec.evaluation.metrics, pathM: 9 } } };
    const c = await verify(await seal(old, null), GENESIS, video);
    expect(c.verdict).toBeNull();
    expect(intact(c)).toBe(true);
  });
  test('swapped video and broken chain are detected', async () => {
    const s = await seal(rec, null);
    expect(intact(await verify(s, GENESIS, new Uint8Array([9])))).toBe(false);
    expect(intact(await verify(s, 'f'.repeat(64), video))).toBe(false);
  });
});
