import { Capacitor } from '@capacitor/core';
import { SERVICE_UUID, TELEMETRY_UUID, type Packet, decodePacket, encodePacket, parseJsonPacket } from '../core/protocol';
import type { TelemetryKind } from '../core/types';
import type { SimHost } from './simHost';

export type LinkStatus = 'off' | 'connecting' | 'on' | 'lost';
export type LinkError = 'noBluetooth' | 'bluetoothOff' | 'cancelled' | 'badUrl' | 'failed';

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
