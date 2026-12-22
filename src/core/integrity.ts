import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { evaluate } from './evaluate';
import { RULES_VERSION } from './rules';
import type { SealedRecord, TestLog, TestRecord } from './types';

export const GENESIS = '0'.repeat(64);

/** JSON with sorted keys, so equal content always gives equal text. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
}

export const hashBytes = (b: Uint8Array) => bytesToHex(sha256(b));
export const hashRecord = (r: TestRecord) => hashBytes(utf8ToBytes(canonical(r)));

/** Shorter numbers keep the stored log small; done before the verdict so both match. */
export function roundLog(log: TestLog): TestLog {
  const r = (n: number, k: number) => Math.round(n * k) / k;
  return {
    ...log, startT: r(log.startT, 10), endT: r(log.endT, 10), phoneMoved: log.phoneMoved.map((t) => r(t, 10)),
    telemetry: log.telemetry.map((s) => ({ ...s, t: r(s.t, 10) })),
    track: log.track.map((p) => ({
      ...p, t: r(p.t, 10),
      robot: p.robot && { x: r(p.robot.x, 1e4), y: r(p.robot.y, 1e4), yaw: r(p.robot.yaw, 100), tilt: p.robot.tilt === null ? null : r(p.robot.tilt, 100) },
      dock: p.dock && { x: r(p.dock.x, 1e4), y: r(p.dock.y, 1e4) },
      box: p.box && { x: r(p.box.x, 1e4), y: r(p.box.y, 1e4), z: r(p.box.z, 1e4) },
    })),
  };
}

const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };

/** The private key cannot be exported, not even by this app. Null where the platform has no WebCrypto. */
export async function createKey(): Promise<CryptoKeyPair | null> {
  if (!globalThis.crypto?.subtle) return null;
  return (await crypto.subtle.generateKey(ALG, false, ['sign', 'verify'])) as CryptoKeyPair;
}

export async function seal(record: TestRecord, key: CryptoKeyPair | null): Promise<SealedRecord> {
  const hash = hashRecord(record);
  if (!key) return { record, hash, signature: null, publicKey: null };
  const sig = await crypto.subtle.sign(SIG, key.privateKey, utf8ToBytes(hash) as BufferSource);
  return { record, hash, signature: bytesToHex(new Uint8Array(sig)), publicKey: await crypto.subtle.exportKey('jwk', key.publicKey) };
}

export interface Check { content: boolean; signature: boolean | null; chain: boolean; /** Null when the report was judged by an older rule set. */ verdict: boolean | null; video: boolean | null }

export async function verify(s: SealedRecord, prevHash: string, video: Uint8Array | null): Promise<Check> {
  const content = hashRecord(s.record) === s.hash;
  let signature: boolean | null = null;
  if (s.signature && s.publicKey && globalThis.crypto?.subtle) {
    try {
      const k = await crypto.subtle.importKey('jwk', s.publicKey, ALG, false, ['verify']);
      const raw = Uint8Array.from(s.signature.match(/../g)!.map((h) => parseInt(h, 16)));
      signature = await crypto.subtle.verify(SIG, k, raw, utf8ToBytes(s.hash) as BufferSource);
    } catch { signature = false; }
  }
  return {
    content, signature,
    chain: s.record.prevHash === prevHash,
    verdict: s.record.rules === RULES_VERSION ? canonical(evaluate(s.record.log, true)) === canonical(s.record.evaluation) : null,
    video: s.record.video ? !!video && hashBytes(video) === s.record.video.sha256 : null,
  };
}
export const intact = (c: Check) => c.content && c.signature !== false && c.chain && c.verdict !== false && c.video !== false;
