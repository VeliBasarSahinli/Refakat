// Drives the built app in Chrome with the simulated robot. Usage: npm run build && node tests/e2e/run.mjs [outDir]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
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
  await p.getByRole('radio', { name: 'WebSocket' }).check({ force: true }); await p.getByLabel('Robot adresi').fill('ws://localhost:4181');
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

  // The team's balance robot through "npm run robot": same address, same answer format, one request at a time
  const bot = { state: 'BEKLEMEDE', hits: [], mute: false, lossy: false };
  const fake = createServer((q, a) => {
    bot.hits.push(q.url); if (bot.mute || (bot.lossy && bot.hits.length % 5 === 0)) return;
    a.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
    a.end(`{"state":"${bot.state}","tilt":${(Math.sin(Date.now() / 900) * 1.5).toFixed(2)},"u":-83,"pos":12,"p":{"kp":70.00,"auto":0}}`);
  }).listen(4182);
  const run = spawn('node', ['tools/robot.mjs'], { stdio: 'ignore', detached: true, env: { ...process.env, ROBOT: 'http://localhost:4182', PORT: '4190' } });
  try {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, ignoreHTTPSErrors: true }), r = await c.newPage();
    await r.addInitScript(() => { const m = navigator.mediaDevices, g = m?.getUserMedia.bind(m); if (g) m.getUserMedia = async (o) => (window.lastStream = await g(o)); });
    r.on('pageerror', (e) => errors.push(e.message));
    for (let i = 0; i < 40; i++) { try { await r.goto('https://localhost:4191'); break; } catch { await r.waitForTimeout(500); } }
    ok(await r.evaluate(() => isSecureContext), 'phone address is a secure page');
    await r.getByRole('button', { name: 'Aç', exact: true }).click(); await r.locator('.stage canvas:not([hidden])').waitFor();
    ok(await r.locator('.sim').count() === 0, 'robot mode starts with the real camera');
    // A phone may end the camera while the app is in the background
    await r.evaluate(() => { window.oldStream = window.lastStream; window.lastStream.getTracks().forEach((k) => k.stop()); });
    await r.waitForFunction(() => window.lastStream !== window.oldStream && window.lastStream.active, null, { timeout: 12000 }); ok(true, 'a camera that stopped is opened again');
    // Settings stored by 1.2.5: 9 cm tags and the simulated camera
    await r.evaluate(() => new Promise((done, fail) => {
      const q = indexedDB.open('refakat'); q.onerror = fail;
      q.onsuccess = () => { const x = q.result.transaction('misc', 'readwrite'); x.objectStore('misc').put({ lang: 'tr', telemetry: 'http', video: 'sim', team: 'Ekip 7', chassis: 3, focal: { cam: 0.8 }, profile: { robotTag: 0.09, robotLength: 0.124, robotWidth: 0.174, robotTagHeight: 0.124, boxTag: 0.05, boxLength: 0.07, boxWidth: 0.07, dockTag: 0.09, dockDistance: 0.17, dockTilt: 8.1 } }, 'settings'); x.oncomplete = () => { q.result.close(); done(); }; };
    }));
    await r.reload(); await r.getByRole('button', { name: 'Ayarlar' }).click();
    const kept = await r.evaluate(() => ({ dims: [...document.querySelectorAll('.dims input')].map((e) => e.value), video: [...document.querySelectorAll('input[name=vid]')].findIndex((e) => e.checked), team: document.querySelector('input[maxlength="60"]').value }));
    ok(kept.dims[0] === '7.5' && kept.dims[7] === '7.5' && kept.video === 1 && kept.team === 'Ekip 7', `old settings are renewed for the 7.5 cm tags ${JSON.stringify(kept)}`);
    await r.getByRole('button', { name: 'Test', exact: true }).click(); await r.getByRole('button', { name: 'Aç', exact: true }).click();
    await r.getByRole('button', { name: 'Bağlan' }).click(); await r.locator('b[data-on=on]').first().waitFor({ timeout: 6000 });
    ok(!(await r.locator('.links').innerText()).includes('%'), 'balance robot connected, no invented battery value');
    await r.locator('.checks li[data-ok=false]', { hasText: 'motorlar açık' }).waitFor(); ok(true, 'motors off is shown');
    // Real robot data with the simulated picture: motors on, whole 30 s test
    await r.getByRole('button', { name: 'Ayarlar' }).click(); await r.screenshot({ path: `${out}/9-robot-setup.png` });
    await r.locator('input[name=vid]').first().check({ force: true }); await r.getByRole('button', { name: 'Test', exact: true }).click();
    bot.state = 'DENGEDE'; await r.getByRole('button', { name: 'Aç', exact: true }).click();
    await r.waitForFunction(() => document.querySelectorAll('.checks li').length === 4 && !document.querySelector('.checks li[data-ok=false]'), null, { timeout: 15000 });
    await r.screenshot({ path: `${out}/10-robot-ready.png`, fullPage: true });
    bot.lossy = true;
    await r.getByRole('button', { name: 'Testi başlat' }).click(); await r.waitForTimeout(5000); await r.screenshot({ path: `${out}/11-robot-live.png` });
    await r.locator('.verdict').waitFor({ timeout: 45000 });
    ok((await r.locator('.verdict').innerText()) === 'Geçti', 'balance test passes although one answer in five is lost'); bot.lossy = false;
    await r.screenshot({ path: `${out}/12-robot-result.png`, fullPage: true });
    const n = bot.hits.length; await r.waitForTimeout(5000); const rate = (bot.hits.length - n) / 5;
    ok(rate >= 0.8 && rate <= 1.4 && bot.hits.every((u) => u === '/s'), `reads only the status address, ${rate} per second`);
    ok(await r.evaluate(async () => (await fetch('robot/cmd?c=s')).headers.get('content-type')?.includes('html') ?? true) && !bot.hits.some((u) => u.includes('cmd')), 'commands are not forwarded');
    bot.mute = true; await r.getByRole('button', { name: 'Yeni test' }).click(); await r.locator('b[data-on=lost]').waitFor({ timeout: 6000 });
    bot.mute = false; await r.locator('b[data-on=on]').first().waitFor({ timeout: 6000 }); ok(true, 'silent robot is reported as lost, then reconnects');
    // The robot's web server can be held up for 5 s by a silent browser connection
    await r.getByRole('button', { name: 'Bağlantıyı kes' }).click(); bot.mute = true;
    await r.getByRole('button', { name: 'Bağlan', exact: true }).click(); await r.waitForTimeout(5000); bot.mute = false;
    await r.locator('b[data-on=on]').first().waitFor({ timeout: 9000 }); ok(true, 'connects to a robot that is busy for 5 s');
    await r.getByRole('button', { name: 'Bağlantıyı kes' }).click(); bot.mute = true;
    await r.getByRole('button', { name: 'Bağlan', exact: true }).click(); await r.locator('.error small').waitFor({ timeout: 25000 });
    await r.screenshot({ path: `${out}/13-robot-error.png` }); ok(true, 'a robot that never answers is reported with the technical detail');
  } finally { process.kill(-run.pid); fake.closeAllConnections(); fake.close(); }
  // The same choice on a page that cannot reach the robot (GitHub Pages)
  await d.getByRole('button', { name: 'Ayarlar' }).click(); await d.getByRole('radio', { name: 'Denge robotu' }).check({ force: true });
  await d.getByRole('button', { name: 'Test', exact: true }).click(); await d.getByRole('button', { name: 'Yeni test' }).click();
  await d.getByRole('button', { name: 'Bağlan' }).click(); await d.getByText('npm run robot').waitFor({ timeout: 6000 }); ok(true, 'explains why this address cannot reach the robot');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { failed++; console.log('FAIL', e.message.slice(0, 700), errors.join('|')); } finally { await browser.close(); process.kill(-srv.pid); }
process.exit(failed ? 1 : 0);
