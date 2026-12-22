// Drives the built app in Chrome with the simulated robot. Usage: npm run build && node tests/e2e/run.mjs [outDir]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { WebSocketServer } from 'ws';

const out = process.argv[2] ?? 'e2e-out', port = 4179;
mkdirSync(out, { recursive: true });
const srv = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const errors = [];
let failed = 0;
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) failed++; };
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
try {
  await new Promise((r) => setTimeout(r, 1500));
  const page = async (w, h) => {
    const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5, acceptDownloads: true });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.goto(`http://localhost:${port}`);
    return p;
  };
  const p = await page(390, 844);
  await p.screenshot({ path: `${out}/1-start.png`, fullPage: true });
  await p.getByRole('button', { name: 'Bağlan' }).click();
  await p.getByRole('button', { name: 'Aç', exact: true }).click();
  await p.getByText('Robot yönlendirmesi').click();
  const go = p.getByRole('button', { name: 'Testi başlat' });
  await p.waitForFunction(() => !document.querySelector('.go')?.disabled, null, { timeout: 15000 });
  await p.screenshot({ path: `${out}/2-ready.png`, fullPage: true });
  await go.click(); await p.waitForTimeout(4200);
  await p.screenshot({ path: `${out}/3-live.png` });
  await p.locator('.verdict').waitFor({ timeout: 40000 });
  ok((await p.locator('.verdict').innerText()) === 'Geçti', 'steering test passes by itself');
  await p.locator('.seal[data-ok=true]').waitFor({ timeout: 8000 });
  ok(true, 'record verifies');
  await p.locator('.record video').waitFor();
  const dur = await p.locator('.record video').evaluate((v) => new Promise((r) => { const f = () => r([v.duration, v.videoWidth]); v.readyState ? f() : (v.onloadedmetadata = f); }));
  ok(dur[1] > 0, `video recorded, ${dur}`);
  await p.screenshot({ path: `${out}/4-result.png`, fullPage: true });
  for (const n of ['PDF rapor', 'Video']) { const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: n, exact: true }).click()]); await d.saveAs(`${out}/${d.suggestedFilename()}`); ok(true, `download ${d.suggestedFilename()}`); }

  await p.getByRole('button', { name: 'Yeni test' }).click();
  await p.getByLabel('Simüle robot ne yapsın').selectOption('boxDrop');
  await p.waitForFunction(() => !document.querySelector('.go')?.disabled, null, { timeout: 15000 });
  await go.click(); await p.locator('.verdict').waitFor({ timeout: 40000 });
  ok((await p.locator('.verdict').innerText()) === 'Kaldı', 'dropped box fails');

  await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('refakat'); r.onsuccess = () => { const s = r.result.transaction('records', 'readwrite').objectStore('records'), g = s.get(1); g.onsuccess = () => { g.result.record.evaluation.verdict = 'PASS'; s.put(g.result, 1).onsuccess = () => ok(); }; }; }));
  await p.getByRole('button', { name: 'Raporlar' }).click();
  await p.screenshot({ path: `${out}/5-reports.png`, fullPage: true });
  await p.locator('.records button').first().click();
  await p.locator('.seal[data-ok=false]').waitFor({ timeout: 8000 });
  ok(true, 'hand-edited verdict is flagged');
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.screenshot({ path: `${out}/6-setup.png`, fullPage: true });
  { const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'İşaretçi sayfası (PDF)' }).click()]); await d.saveAs(`${out}/${d.suggestedFilename()}`); }

  // Real WebSocket robot, then a silent one
  const wss = new WebSocketServer({ port: 4181 }); let send = true, seq = 0;
  const tick = setInterval(() => send && wss.clients.forEach((c) => c.send(JSON.stringify({ seq: seq++, uptimeMs: seq * 1000, tiltDeg: 7.5, batteryMv: 11100, batteryPct: 41, charging: false }))), 1000);
  await p.getByRole('radio', { name: 'Wi-Fi' }).check({ force: true }); await p.getByLabel('Robot adresi').fill('ws://localhost:4181');
  await p.getByRole('radio', { name: 'Telefon kamerası' }).check({ force: true });
  await p.getByRole('button', { name: 'Test', exact: true }).click();
  await p.getByRole('button', { name: 'Yeni test' }).click();
  await p.getByRole('button', { name: 'Bağlan' }).click();
  await p.getByText('7,5°, %41').waitFor({ timeout: 5000 }); ok(true, 'WebSocket telemetry shown');
  send = false; await p.locator('b[data-on=lost]').waitFor({ timeout: 6000 }); ok(true, 'silent link reported as lost');
  await p.getByRole('button', { name: 'Aç', exact: true }).click(); await p.locator('.stage canvas:not([hidden])').waitFor(); await p.waitForTimeout(600);
  ok(await p.locator('.sim').count() === 0, 'camera opens, no simulation badge');
  clearInterval(tick); wss.close();

  const d = await page(1280, 760);
  await d.getByRole('button', { name: 'Bağlan' }).click(); await d.getByRole('button', { name: 'Aç', exact: true }).click();
  await d.getByText('Bütünleşik görev').click();
  await d.waitForFunction(() => !document.querySelector('.go')?.disabled, null, { timeout: 15000 });
  await d.getByRole('button', { name: 'Testi başlat' }).click(); await d.waitForTimeout(12500);
  await d.screenshot({ path: `${out}/7-desktop.png` });
  await d.locator('.verdict').waitFor({ timeout: 60000 });
  ok((await d.locator('.verdict').innerText()) === 'Geçti', 'integrated mission passes by itself');
  await d.screenshot({ path: `${out}/8-desktop-result.png` });
  const [m] = await Promise.all([d.waitForEvent('download'), d.locator('.actions .solid').click()]); await m.saveAs(`${out}/mission.pdf`);
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { failed++; console.log('FAIL', e.message.slice(0, 700), errors.join('|')); } finally { await browser.close(); process.kill(-srv.pid); }
process.exit(failed ? 1 : 0);
