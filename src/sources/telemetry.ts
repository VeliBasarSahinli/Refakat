import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { SERVICE_UUID, TELEMETRY_UUID, type Packet, decodePacket, encodePacket, parseDashboard, parseJsonPacket } from '../core/protocol';
import type { TelemetryKind } from '../core/types';
import type { SimHost } from './simHost';

export type LinkStatus = 'off' | 'connecting' | 'on' | 'lost';
export type LinkError = 'noBluetooth' | 'bluetoothOff' | 'cancelled' | 'badUrl' | 'failed' | 'noBridge' | 'noRobot' | 'noLan';

export interface LinkEvents {
  packet(p: Packet): void;
  status(s: LinkStatus): void;
}
export interface TelemetrySource {
  readonly kind: TelemetryKind;
  /** Resolves with the robot's name. Rejects with a LinkError. */
  connect(ev: LinkEvents): Promise<string>;
  disconnect(): Promise<void>;
}

/** Simulated robot. Packets go through the real encoder and decoder. */
export class SimTelemetry implements TelemetrySource {
  readonly kind = 'sim';
  private timer = 0;
  private seq = 0;
  constructor(private host: SimHost) {}
  async connect(ev: LinkEvents) {
    ev.status('on');
    const send = () => { const raw = this.host.packet(this.seq++), p = raw && decodePacket(encodePacket(raw)); if (p) ev.packet(p); };
    send();
    this.timer = window.setInterval(send, 1000);
    return 'Refakat simulator';
  }
  async disconnect() { clearInterval(this.timer); }
}

/** Bluetooth Low Energy on Android, iOS and browsers with Web Bluetooth. */
export class BleTelemetry implements TelemetrySource {
  readonly kind = 'ble';
  private id: string | null = null;
  private wanted = false;

  async connect(ev: LinkEvents) {
    if (!Capacitor.isNativePlatform() && !('bluetooth' in navigator)) throw 'noBluetooth' satisfies LinkError;
    const { BleClient } = await import('@capacitor-community/bluetooth-le');
    let name = 'Robot';
    try {
      await BleClient.initialize({ androidNeverForLocation: true });
      if (!(await BleClient.isEnabled())) throw 'bluetoothOff';
      ev.status('connecting');
      const dev = await BleClient.requestDevice({ services: [SERVICE_UUID] });
      this.id = dev.deviceId; name = dev.name ?? dev.deviceId;
    } catch (e) { throw e === 'bluetoothOff' ? e : ('cancelled' satisfies LinkError); }
    this.wanted = true;
    const id = this.id!;
    const open = async () => {
      await BleClient.connect(id, () => { if (this.wanted) { ev.status('lost'); void retry(); } });
      await BleClient.startNotifications(id, SERVICE_UUID, TELEMETRY_UUID, (v) => { const p = decodePacket(v); if (p) ev.packet(p); });
      ev.status('on');
    };
    const retry = async () => {
      while (this.wanted) {
        try { await open(); return; } catch { await new Promise((r) => setTimeout(r, 400)); }
      }
    };
    try { await open(); } catch { this.wanted = false; throw 'failed' satisfies LinkError; }
    return name;
  }
  async disconnect() {
    this.wanted = false;
    if (!this.id) return;
    const { BleClient } = await import('@capacitor-community/bluetooth-le');
    await BleClient.disconnect(this.id).catch(() => {});
    this.id = null;
  }
}

/** JSON over WebSocket, for robots without Bluetooth (for example a Raspberry Pi on Wi-Fi). */
export class WsTelemetry implements TelemetrySource {
  readonly kind = 'ws';
  private ws: WebSocket | null = null;
  private wanted = false;
  constructor(private url: string) {}
  connect(ev: LinkEvents) {
    this.wanted = true;
    ev.status('connecting');
    return new Promise<string>((ok, bad) => {
      let first = true;
      const open = () => {
        let ws: WebSocket;
        try { ws = this.ws = new WebSocket(this.url); } catch { this.wanted = false; bad('badUrl' satisfies LinkError); return; }
        ws.onopen = () => { ev.status('on'); first = false; ok(new URL(this.url).host); };
        ws.onmessage = (m) => { const p = typeof m.data === 'string' ? parseJsonPacket(m.data) : null; if (p) ev.packet(p); };
        ws.onclose = () => {
          if (!this.wanted) return;
          if (first) { this.wanted = false; bad('failed' satisfies LinkError); return; }
          ev.status('lost');
          setTimeout(() => this.wanted && open(), 400);
        };
      };
      open();
    });
  }
  async disconnect() { this.wanted = false; this.ws?.close(); this.ws = null; }
}

const DASHBOARD = 'http://192.168.4.1/s';
/** Android only: android/app/src/main/java/app/refakat/cdtp/RobotWifiPlugin.java */
const RobotWifi = registerPlugin<{
  allow(): Promise<{ allowed: boolean }>;
  read(o: { direct: boolean; connectMs: number; readMs: number }): Promise<{ text: string }>;
  diagnose(): Promise<{ text: string }>;
}>('RobotWifi');
const onAndroid = () => Capacitor.getPlatform() === 'android';

/**
 * The team's balance robot over its own Wi-Fi. Only its status address is read, once per second; nothing is ever sent to it.
 * A browser page may not read another address, so on the web the request goes through the "npm run robot" server.
 */
export class HttpTelemetry implements TelemetrySource {
  readonly kind = 'http';
  /** What the last failed request said, shown next to the error. */
  fault = '';
  private wanted = false;
  private seq = 0;

  /** Android: false = tie the request to the Wi-Fi network, true = let Android choose the route. Whichever works is kept. */
  private direct = false;

  private async read(ms: number): Promise<string> {
    if (onAndroid()) return (await RobotWifi.read({ direct: this.direct, connectMs: Math.min(ms, 1500), readMs: ms })).text;
    if (Capacitor.isNativePlatform()) {
      const r = await CapacitorHttp.get({ url: DASHBOARD, connectTimeout: ms, readTimeout: ms });
      return typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
    }
    const r = await fetch(new URL('robot/s', document.baseURI), { cache: 'no-store', signal: AbortSignal.timeout(ms) });
    if (r.status === 404 || (r.ok && !r.headers.get('content-type')?.includes('json'))) throw 'noBridge';
    if (!r.ok) throw `HTTP ${r.status}`;
    return r.text();
  }

  async connect(ev: LinkEvents) {
    this.wanted = true;
    ev.status('connecting');
    const once = async (ms: number) => { const text = await this.read(ms), p = parseDashboard(text, this.seq++); if (!p) throw `? ${text.slice(0, 60)}`; if (this.wanted) ev.packet(p); };
    if (onAndroid() && !(await RobotWifi.allow()).allowed) { this.wanted = false; throw 'noLan' satisfies LinkError; }
    // The robot's web server handles one client at a time and waits up to 5 s for a silent one, such as a browser
    // that also has the robot's panel open. So the first answer may take a while.
    const until = performance.now() + 13000;
    for (;;) {
      try { await once(6500); break; } catch (e) {
        if (!this.wanted) throw 'cancelled' satisfies LinkError;
        this.fault = e instanceof Error ? e.message || e.name : String((e as { message?: string })?.message ?? e);
        this.direct = !this.direct;
        if (e === 'noBridge' || performance.now() > until) {
          this.wanted = false;
          if (onAndroid()) this.fault += `\n${await RobotWifi.diagnose().then((r) => r.text, String)}`;
          throw (e === 'noBridge' ? 'noBridge' : 'noRobot') satisfies LinkError;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    void (async () => {
      let missed = 0;
      for (let due = performance.now() + 1000; this.wanted; due = Math.max(due + 1000, performance.now())) {
        await new Promise((r) => setTimeout(r, due - performance.now()));
        if (!this.wanted) return;
        // One value per second. When an answer is slow, ask a second time instead of waiting: a single lost
        // radio packet must not become a gap of more than 2 s.
        let got = false, open = 2;
        await new Promise<void>((next) => {
          const ask = () => void this.read(1500).then((text) => {
            const p = got || !this.wanted ? null : parseDashboard(text, this.seq);
            if (p) { got = true; this.seq++; missed = 0; ev.packet(p); next(); }
          }).catch(() => {}).finally(() => { if (--open === 0) next(); });
          ask();
          setTimeout(() => { if (got || !this.wanted) { open--; next(); } else ask(); }, 450);
        });
        // The phone may have left and rejoined the Wi-Fi: try the other route.
        if (!got && ++missed % 2 === 0) this.direct = !this.direct;
      }
    })();
    return 'DengeRobot';
  }
  async disconnect() { this.wanted = false; }
}
