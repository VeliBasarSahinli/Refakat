// Installs the APK on the running emulator, connects it to a stand-in for the robot and runs a whole balance test.
// Results are also printed as GitHub annotations. Usage: node tests/android/run.mjs app.apk 37.0 [outDir]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { _android } from 'playwright-core';

const [apk, api, out = 'phone-out'] = process.argv.slice(2), pkg = 'app.refakat.cdtp';
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 5e7 });
/** The emulator's WebView is scaled, so coordinates are off: press the element itself. */
const press = (l) => l.evaluate((e) => e.click());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (kind, m) => console.log(`::${kind} title=Android API ${api}::${m.replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`);
const picture = (name) => { try { writeFileSync(`${out}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7 })); } catch { /* only a picture */ } };
/** Presses "Allow" in a system question, if there is one. */
const allow = () => {
  let xml = '';
  try { adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); xml = adb('shell', 'cat', '/sdcard/ui.xml'); } catch { return false; }
  const m = /resource-id="[^"]*permission_allow_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(xml);
  if (!m) return false;
  const [x1, y1, x2, y2] = m.slice(1).map(Number);
  adb('shell', 'input', 'tap', String((x1 + x2) >> 1), String((y1 + y2) >> 1));
  return true;
};

const hits = [];
createServer((q, a) => {
  hits.push(q.url);
  a.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
  a.end(`{"state":"DENGEDE","tilt":${(Math.sin(Date.now() / 900) * 1.5).toFixed(2)},"u":-83,"pos":12,"p":{"kp":70.00,"auto":0}}`);
}).listen(80, '192.168.4.1');

let code = 0;
try {
  adb('install', '-r', apk);
  adb('shell', 'am', 'start', '-W', '-n', `${pkg}/.MainActivity`);
  const [device] = await _android.devices();
  const page = await (await device.webView({ pkg }, { timeout: 60000 })).page();
  await press(page.getByRole('button', { name: 'Bağlan', exact: true }));
  let asked = false;
  for (let i = 0; i < 25 && !(await page.locator('b[data-on=on], .error').count()); i++) { asked = allow() || asked; await wait(1000); }
  picture('1-connected');
  const links = await page.locator('.links').innerText();
  if (!(await page.locator('b[data-on=on]').count())) throw new Error(`not connected (permission asked: ${asked})\n${links}\nrequests: ${hits.length}`);
  say('notice', `connected, permission asked: ${asked}, ${links.split('\n')[1]}`);

  await press(page.getByRole('button', { name: 'Ayarlar' }));
  await press(page.locator('input[name=vid]').first());
  await press(page.getByRole('button', { name: 'Test', exact: true }));
  await press(page.getByRole('button', { name: 'Aç', exact: true }));
  await page.waitForFunction(() => { const b = document.querySelector('.go'); return b && !b.disabled; }, null, { timeout: 60000 });
  await press(page.getByRole('button', { name: 'Testi başlat' }));
  await page.locator('.verdict').waitFor({ timeout: 90000 });
  picture('2-result');
  say('notice', (await page.locator('.record').innerText()).replace(/\n+/g, ' | ').slice(0, 500));
  if (!hits.every((u) => u === '/s')) throw new Error(`unexpected requests: ${[...new Set(hits)]}`);

  await page.locator('.seal[data-ok=true]').waitFor({ timeout: 15000 });
  await press(page.locator('.actions .solid')); await wait(6000);
  picture('3-share');
  const top = adb('shell', 'dumpsys', 'activity', 'activities');
  if (!/Chooser|intentresolver/i.test(top)) throw new Error('the PDF share window did not open');
  say('notice', 'PDF share window opened');
} catch (e) { code = 1; say('error', String(e.message).slice(0, 1500)); picture('failed'); }
writeFileSync(`${out}/log.txt`, adb('logcat', '-d', '-t', '3000'));
process.exit(code);
