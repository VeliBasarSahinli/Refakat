import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PACKET_SIZE, type Packet, decodePacket, encodePacket, parseJsonPacket } from '../src/core/protocol';
import { GENESIS, canonical, createKey, hashBytes, intact, roundLog, seal, verify } from '../src/core/integrity';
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
  test('the C header writes the same bytes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'refakat-')), c = join(dir, 'a.c'), bin = join(dir, 'a');
    writeFileSync(c, `#include <stdio.h>\n#include "${resolve('firmware/refakat_protocol.h')}"
int main(void){refakat_state_t s={513,70000123u,-3.27f,11432,78,REFAKAT_CHARGING|REFAKAT_MOTORS_ON,REFAKAT_CMD_LEFT};
uint8_t b[REFAKAT_PACKET_SIZE];refakat_encode(&s,b);for(int i=0;i<REFAKAT_PACKET_SIZE;i++)printf("%02x",b[i]);return 0;}`);
    execFileSync('cc', ['-Wall', '-Werror', '-o', bin, c]);
    expect(execFileSync(bin).toString()).toBe(Buffer.from(encodePacket(P).buffer).toString('hex'));
  });
});

describe('sealed records', () => {
  const log: TestLog = roundLog({
    task: 'balance', expected: null, startT: 1000.123, endT: 6000.456, endedBy: 'operator', phoneMoved: [],
    telemetry: [1, 2, 3, 4].map((i) => ({ ...P, t: 1000 * i + 500.77, tiltDeg: 1 })),
    track: Array.from({ length: 40 }, (_, i) => ({ t: 1000 + i * 125, robot: { x: 0.001234567, y: 0, yaw: 0, tilt: null }, dock: null, box: { x: 0, y: 0, z: 0.15 }, motion: 'static' as const, direction: null })),
  });
  const video = new Uint8Array([1, 2, 3]);
  const rec: TestRecord = {
    id: 'a', version: 1, index: 0, createdAt: '2026-12-22T09:00:00.000Z', appVersion: '1', device: 'test',
    sources: { telemetry: 'sim', video: 'sim', robotName: 'x', scenario: 'ok' }, profile: DEFAULT_PROFILE, focal: { value: 1, calibrated: true },
    log, evaluation: evaluate(log, true), video: { mime: 'video/mp4', bytes: 3, sha256: hashBytes(video) }, snapshots: { start: null, end: null }, prevHash: GENESIS,
  };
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
  test('swapped video and broken chain are detected', async () => {
    const s = await seal(rec, null);
    expect(intact(await verify(s, GENESIS, new Uint8Array([9])))).toBe(false);
    expect(intact(await verify(s, 'f'.repeat(64), video))).toBe(false);
  });
});
