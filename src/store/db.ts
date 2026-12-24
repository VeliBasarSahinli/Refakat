import { Capacitor } from '@capacitor/core';
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import type { SealedRecord, TelemetryKind, VideoKind } from '../core/types';
import { GENESIS, createKey } from '../core/integrity';
import { DEFAULT_PROFILE, type RobotProfile } from '../vision/markers';

export interface Settings {
  lang: 'tr' | 'en';
  telemetry: TelemetryKind;
  video: VideoKind;
  wsUrl: string;
  team: string;
  profile: RobotProfile;
  /** Which set of default sizes the stored ones belong to: 3 = 9 cm tags, 4 = 7.5 cm tags. */
  chassis: number;
  /** Camera label to focal length, as a share of the frame's long side. */
  focal: Record<string, number>;
}
/** The phone app and "npm run robot" start with the real robot and the real camera; the website starts with the simulation. */
const ROBOT = import.meta.env.VITE_ROBOT === '1' || Capacitor.isNativePlatform();
export const DEFAULT_SETTINGS: Settings = {
  lang: 'tr', telemetry: ROBOT ? 'http' : 'sim', video: ROBOT ? 'camera' : 'sim', wsUrl: 'ws://192.168.4.1:81', team: '', profile: DEFAULT_PROFILE, focal: {}, chassis: 4,
};

interface Schema extends DBSchema {
  records: { key: number; value: SealedRecord };
  videos: { key: string; value: { mime: string; data: ArrayBuffer } };
  misc: { key: string; value: unknown };
}
let db: Promise<IDBPDatabase<Schema>> | null = null;
const open = () => (db ??= openDB<Schema>('refakat', 1, {
  upgrade(d) { d.createObjectStore('records'); d.createObjectStore('videos'); d.createObjectStore('misc'); },
}));

export async function loadSettings(): Promise<Settings> {
  try {
    const s = (await (await open()).get('misc', 'settings')) as Partial<Settings> | undefined;
    // Sizes stored for older tags are wrong for the printed ones: replace them, and go back to the real robot and camera.
    const known = s?.chassis === DEFAULT_SETTINGS.chassis;
    return { ...DEFAULT_SETTINGS, ...s, ...(known || !ROBOT ? {} : { telemetry: DEFAULT_SETTINGS.telemetry, video: DEFAULT_SETTINGS.video }), chassis: DEFAULT_SETTINGS.chassis, profile: { ...DEFAULT_PROFILE, ...(known ? s?.profile : {}) } };
  } catch { return DEFAULT_SETTINGS; }
}
export const saveSettings = async (s: Settings) => { try { await (await open()).put('misc', s, 'settings'); } catch { /* storage blocked */ } };

/** Records are only ever added. There is no function to change or delete one. */
export async function addRecord(s: SealedRecord, video: { mime: string; data: ArrayBuffer } | null) {
  const d = await open(), tx = d.transaction(['records', 'videos'], 'readwrite');
  await Promise.all([
    tx.objectStore('records').add(s, s.record.index),
    video ? tx.objectStore('videos').add(video, s.record.id) : null,
    tx.done,
  ]);
}
export const allRecords = async () => (await open()).getAll('records');
export const getVideo = async (id: string) => (await open()).get('videos', id);
export async function chainHead(): Promise<{ index: number; prevHash: string }> {
  const c = await (await open()).transaction('records').store.openCursor(null, 'prev');
  return c ? { index: c.key + 1, prevHash: c.value.hash } : { index: 0, prevHash: GENESIS };
}
export async function deviceKey(): Promise<CryptoKeyPair | null> {
  const d = await open(), old = (await d.get('misc', 'key')) as CryptoKeyPair | undefined;
  if (old) return old;
  const k = await createKey();
  if (k) await d.put('misc', k, 'key');
  return k;
}
/** Ask the browser not to clear stored reports when space runs low. */
export const keepStorage = () => navigator.storage?.persist?.().catch(() => false);
