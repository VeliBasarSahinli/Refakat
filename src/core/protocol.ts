import type { Command, Telemetry } from './types';

/** BLE identifiers. Must match firmware/refakat_robot/refakat_protocol.h */
export const SERVICE_UUID = '5a1d0001-8f3b-4c6e-9b1a-2f6d0c7e4a10';
export const TELEMETRY_UUID = '5a1d0002-8f3b-4c6e-9b1a-2f6d0c7e4a10';
export const PACKET_VERSION = 1;
export const PACKET_SIZE = 14;

const COMMANDS: Command[] = ['none', 'forward', 'back', 'left', 'right', 'stop'];

export type Packet = Omit<Telemetry, 't'>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

export function encodePacket(p: Packet): DataView {
  const v = new DataView(new ArrayBuffer(PACKET_SIZE));
  v.setUint8(0, PACKET_VERSION);
  v.setUint16(1, p.seq & 0xffff, true);
  v.setUint32(3, p.uptimeMs >>> 0, true);
  v.setInt16(7, clamp(p.tiltDeg * 100, -18000, 18000), true);
  v.setUint16(9, clamp(p.batteryMv ?? 0, 0, 65535), true);
  v.setUint8(11, clamp(p.batteryPct ?? 0, 0, 100));
  v.setUint8(12, (p.charging ? 1 : 0) | (p.docked ? 2 : 0) | (p.motorsOn ? 4 : 0) | (p.fallen ? 8 : 0));
  v.setUint8(13, Math.max(0, COMMANDS.indexOf(p.command)));
  return v;
}

/** Returns null for anything that is not a valid v1 packet. */
export function decodePacket(v: DataView): Packet | null {
  if (v.byteLength < PACKET_SIZE || v.getUint8(0) !== PACKET_VERSION) return null;
  const flags = v.getUint8(12);
  const tilt = v.getInt16(7, true) / 100;
  const pct = v.getUint8(11);
  if (Math.abs(tilt) > 180 || pct > 100) return null;
  return {
    seq: v.getUint16(1, true),
    uptimeMs: v.getUint32(3, true),
    tiltDeg: tilt,
    batteryMv: v.getUint16(9, true),
    batteryPct: pct,
    charging: !!(flags & 1),
    docked: !!(flags & 2),
    motorsOn: !!(flags & 4),
    fallen: !!(flags & 8),
    command: COMMANDS[v.getUint8(13)] ?? 'none',
  };
}

/** JSON form used over WebSocket. Same field names as Packet. */
export function parseJsonPacket(text: string): Packet | null {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const n = (k: string) => (typeof o[k] === 'number' && Number.isFinite(o[k]) ? (o[k] as number) : null);
  const tiltDeg = n('tiltDeg'), batteryPct = n('batteryPct');
  if (tiltDeg === null || batteryPct === null || typeof o.charging !== 'boolean') return null;
  if (Math.abs(tiltDeg) > 180 || batteryPct < 0 || batteryPct > 100) return null;
  return {
    seq: n('seq') ?? 0, uptimeMs: n('uptimeMs') ?? 0, tiltDeg, batteryPct,
    batteryMv: n('batteryMv') ?? 0, charging: o.charging, docked: o.docked === true,
    motorsOn: o.motorsOn !== false, fallen: o.fallen === true,
    command: COMMANDS.includes(o.command as Command) ? (o.command as Command) : 'none',
  };
}

/** The balance firmware cuts the motors beyond this lean ("tiltMax"). */
const DASHBOARD_FALL_DEG = 30;

/**
 * Status of the team's balance firmware, GET http://192.168.4.1/s
 * (github.com/ayganyavuz/ytu-cdtp-denge-robotu, firmware/balance). It already uses "leaning forward = positive".
 * It reports no battery, charging or command today; mv, pct, chg, dock, cmd and ms are read as soon as the firmware adds them.
 */
export function parseDashboard(text: string, seq: number): Packet | null {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || typeof o.state !== 'string' || typeof o.tilt !== 'number' || !(Math.abs(o.tilt) <= 180)) return null;
  const n = (k: string, hi: number) => (typeof o[k] === 'number' && (o[k] as number) >= 0 && (o[k] as number) <= hi ? (o[k] as number) : null);
  return {
    seq, uptimeMs: n('ms', 0xffffffff) ?? 0, tiltDeg: o.tilt, batteryMv: n('mv', 65535), batteryPct: n('pct', 100),
    charging: typeof o.chg === 'boolean' ? o.chg : null, docked: o.dock === true,
    motorsOn: o.state === 'DENGEDE', fallen: o.state === 'DEVRILDI' || Math.abs(o.tilt) > DASHBOARD_FALL_DEG,
    command: COMMANDS.includes(o.cmd as Command) ? (o.cmd as Command) : 'none',
  };
}
