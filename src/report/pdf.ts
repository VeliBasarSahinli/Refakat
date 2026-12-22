import { jsPDF } from 'jspdf';
import type { SealedRecord } from '../core/types';
import { RULES } from '../core/rules';
import { type Check, intact } from '../core/integrity';
import { CODES, type RobotProfile, TAG_LABELS } from '../vision/markers';
import { type Key, type Lang, translator, value } from '../ui/strings';
import bold from './Archivo-Bold.ttf?inline';
import regular from './Archivo-Regular.ttf?inline';

const INK = '#10272B', SOFT = '#56696B', LINE = '#C5D1CE', YELLOW = '#FFC21A', PASS = '#0A7043', FAIL = '#B3261E';
const t = translator('en');

function doc() {
  const d = new jsPDF({ unit: 'mm', format: 'a4' });
  const b64 = (u: string) => u.slice(u.indexOf(',') + 1);
  d.addFileToVFS('r.ttf', b64(regular)); d.addFont('r.ttf', 'Archivo', 'normal');
  d.addFileToVFS('b.ttf', b64(bold)); d.addFont('b.ttf', 'Archivo', 'bold');
  d.setFont('Archivo', 'normal');
  return d;
}

export function reportPdf(s: SealedRecord, check: Check, team: string): Blob {
  const r = s.record, ev = r.evaluation, m = ev.metrics, d = doc(), L = 18, R = 192, pass = ev.verdict === 'PASS';
  const text = (v: string, x: number, y: number, size = 9.5, o: { b?: boolean; c?: string; right?: boolean; w?: number } = {}) => {
    d.setFont('Archivo', o.b ? 'bold' : 'normal'); d.setFontSize(size); d.setTextColor(o.c ?? INK);
    d.text(v, x, y, { align: o.right ? 'right' : 'left', maxWidth: o.w });
  };
  const rule = (y: number, c = LINE, w = 0.25) => { d.setDrawColor(c); d.setLineWidth(w); d.line(L, y, R, y); };
  const when = new Date(r.createdAt), sim = [r.sources.telemetry === 'sim' && 'robot data', r.sources.video === 'sim' && 'camera'].filter(Boolean) as string[];

  text('Refakat test report', L, 20, 11, { b: true });
  text(`Report ${r.index + 1}`, R, 20, 11, { right: true });
  rule(23.5, INK, 0.5);
  text(t(`task.${r.log.task}`) + (r.log.expected ? `: ${t(`dir.${r.log.expected}`).toLowerCase()}` : ''), L, 36, 20, { b: true });
  text(`${when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, ${when.toLocaleTimeString('en-GB')}` + (team ? `   ${team}` : ''), L, 43, 10, { c: SOFT });
  d.setFillColor(pass ? PASS : FAIL); d.rect(R - 46, 27.5, 46, 16.5, 'F');
  text(pass ? 'Passed' : 'Failed', R - 42, 38.8, 22, { b: true, c: '#FFFFFF' });

  let y = 51;
  if (sim.length) {
    d.setFillColor(YELLOW); d.rect(L, y - 1, R - L, 8, 'F');
    text(`Simulated ${sim.join(' and ')}. This report is not evidence of real robot performance.`, L + 3, y + 4.4, 9.5, { b: true });
    y += 12;
  }

  text('Criterion', L, y + 4, 8.5, { c: SOFT }); text('Measured', 92, y + 4, 8.5, { c: SOFT }); text('Required', 134, y + 4, 8.5, { c: SOFT }); text('Result', R, y + 4, 8.5, { c: SOFT, right: true });
  y += 6; rule(y);
  for (const c of ev.criteria) {
    y += 6.4;
    text(t(`c.${c.id}` as Key), L, y - 1.8, 9.5, { b: c.status !== 'pass' });
    text(value(t, c.measured, 'en'), 92, y - 1.8); text(value(t, c.required, 'en'), 134, y - 1.8);
    text(c.status === 'pass' ? 'Passed' : 'Failed', R, y - 1.8, 9.5, { b: true, right: true, c: c.status === 'pass' ? PASS : FAIL });
    rule(y);
  }

  // Charts
  y += 9;
  const W = 82, H = 36, dur = Math.max(1, m.durationS), t0 = r.log.startT;
  const chart = (x: number, title: string, unit: string, series: [number, number][], lo: number, hi: number, bands: [number, number][], step: boolean) => {
    text(title, x, y, 9.5, { b: true });
    const X = (v: number) => x + 9 + ((W - 9) * v) / dur, Y = (v: number) => y + 4 + H - (H * (Math.min(hi, Math.max(lo, v)) - lo)) / (hi - lo);
    d.setFillColor('#E3EEE9');
    for (const [a, b] of bands) d.rect(X(0), Y(b), W - 9, Y(a) - Y(b), 'F');
    d.setDrawColor(LINE); d.setLineWidth(0.2);
    for (let i = 0; i <= 4; i++) { const v = lo + ((hi - lo) * i) / 4; d.line(X(0), Y(v), X(dur), Y(v)); text(v.toFixed(hi - lo < 4 ? 1 : 0), x + 7.5, Y(v) + 1, 7, { c: SOFT, right: true }); }
    d.setDrawColor(INK); d.setLineWidth(0.45);
    for (let i = 1; i < series.length; i++) {
      const [a, b] = [series[i - 1], series[i]];
      if (step && b[0] - a[0] > RULES.maxGapS) continue;
      d.line(X(a[0]), Y(a[1]), X(b[0]), Y(b[1]));
    }
    for (const e of ev.events) { d.setDrawColor('#D79A00'); d.setLineWidth(0.3); d.line(X(e.t), y + 4, X(e.t), y + 4 + H); }
    text('0 s', X(0), y + H + 8, 7, { c: SOFT }); text(`${dur.toFixed(1)} s`, X(dur), y + H + 8, 7, { c: SOFT, right: true });
    text(unit, x + W, y, 7.5, { c: SOFT, right: true });
  };
  const tilt = r.log.telemetry.map((p) => [(p.t - t0) / 1000, p.tiltDeg] as [number, number]);
  const peak = Math.max(8, ...tilt.map((p) => Math.abs(p[1])));
  const seen = r.log.track.filter((p) => p.robot), o = seen[0]?.robot ?? { x: 0, y: 0 };
  const dist = seen.filter((_, i) => i % 3 === 0).map((p) => [(p.t - t0) / 1000, Math.hypot(p.robot!.x - o.x, p.robot!.y - o.y)] as [number, number]);
  const far = Math.max(1.4, ...dist.map((p) => p[1]));
  chart(L, 'Tilt reported by the robot', 'degrees', tilt, -Math.ceil(peak / 4) * 4, Math.ceil(peak / 4) * 4, [], true);
  chart(R - W, 'Distance from start, camera', 'metres', dist, 0, Math.ceil(far * 5) / 5, r.log.task === 'mission' || (r.log.task === 'drive' && (r.log.expected === 'forward' || r.log.expected === 'back')) ? [[RULES.distanceMin, RULES.distanceMax]] : [], false);
  y += H + 16;

  // Start and end pictures
  const pic = (img: string | null, x: number, label: string) => {
    if (!img) return;
    const p = d.getImageProperties(img), k = Math.min(82 / p.width, 47 / p.height);
    text(label, x, y, 9.5, { b: true });
    d.addImage(img, 'JPEG', x, y + 2, p.width * k, p.height * k);
  };
  if (r.snapshots.start || r.snapshots.end) {
    if (y > 235) { d.addPage(); y = 22; }
    pic(r.snapshots.start, L, 'At the start'); pic(r.snapshots.end, R - 82, 'At the end');
    y += 56;
  }

  const block = (title: string, rows: [string, string][]) => {
    const h = 8 + rows.reduce((a, [, v]) => a + 4.8 * d.setFontSize(9).splitTextToSize(v, 128).length, 0);
    if (y + h > 280) { d.addPage(); y = 22; }
    text(title, L, y, 11, { b: true }); y += 2; rule(y); y += 5;
    for (const [k, v] of rows) {
      text(k, L, y, 9, { c: SOFT });
      d.setFont('Archivo', 'normal'); d.setFontSize(9); d.setTextColor(INK);
      const lines = d.splitTextToSize(v, 128) as string[];
      lines.forEach((l, i) => d.text(l, 64, y + i * 4.8)); y += 4.8 * lines.length;
    }
    y += 6;
  };
  const num = (v: number | null, k: number, u: string) => (v === null ? 'not measured' : `${v.toFixed(k)}${u.startsWith('°') ? '' : ' '}${u}`);
  block('Measurements', [
    ['Duration', `${m.durationS.toFixed(1)} s, ended ${r.log.endedBy === 'auto' ? 'by the app when the end condition was met' : 'by the operator'}`],
    ['Net displacement', num(m.distanceM, 2, 'm')], ['Path length', num(m.pathM, 2, 'm')],
    ['Detected direction', m.direction ? t(`dir.${m.direction}`) : 'none'], ['Heading change', num(m.yawDeg, 0, '° (left is positive)')],
    ['Final position', m.finalX === null ? 'not measured' : `${m.finalX.toFixed(2)} m forward, ${m.finalY!.toFixed(2)} m to the left of the start`],
    ['Largest tilt', num(m.maxTiltDeg, 1, '°')], ['Robot packets', `${m.packets} received, longest gap ${m.maxGapS.toFixed(1)} s`],
    ...ev.events.map((e) => [t(`e.${e.id}` as Key), `at ${e.t.toFixed(1)} s`] as [string, string]),
  ]);
  block('How it was measured', [
    ['Robot data', `${t(`src.${r.sources.telemetry}`)}${r.sources.robotName ? `, ${r.sources.robotName}` : ''}, one packet per second`],
    ['Camera', `${t(`src.${r.sources.video}`)}, focal length ${r.focal.value.toFixed(0)} px, ${r.focal.calibrated ? 'calibrated' : 'not calibrated (typical value used)'}`],
    ...(r.sources.scenario ? [['Simulated scenario', t(`sc.${r.sources.scenario}` as Key)] as [string, string]] : []),
    ['Timing', 'Robot data arrives once per second, so charging and fall times can read up to 1 s late.'],
    ['App version', r.appVersion], ['Device', r.device],
  ]);
  block('Integrity', [
    ['Check at export', intact(check) ? `Record is unaltered: contents, ${check.verdict === null ? '' : 'verdict, '}video and position in the report chain all match.` : 'RECORD HAS BEEN ALTERED. Do not accept this report.'],
    ['Signature', check.signature === null ? 'not available on this device' : check.signature ? 'valid (ECDSA P-256, key stays on the device)' : 'NOT VALID'],
    ['Record SHA-256', s.hash], ['Previous record', r.prevHash], ['Video SHA-256', r.video ? `${r.video.sha256} (${(r.video.bytes / 1e6).toFixed(1)} MB)` : 'no video recorded'],
  ]);

  const n = d.getNumberOfPages();
  for (let i = 1; i <= n; i++) { d.setPage(i); text(`Report ${r.index + 1}, ${s.hash.slice(0, 16)}`, L, 290, 7.5, { c: SOFT }); text(`Page ${i} of ${n}`, R, 290, 7.5, { c: SOFT, right: true }); }
  return d.output('blob');
}

/** Real-size tags, ready to cut out. */
export function tagSheet(p: RobotProfile, lang: Lang): Blob {
  const d = doc(), tt = translator(lang), mm = (k: 'robotTag' | 'dockTag' | 'boxTag') => p[k] * 1000;
  const tag = (id: number, x: number, y: number, s: number, label: string) => {
    const c = s / 6, bits = CODES[id];
    d.setDrawColor(LINE); d.setLineWidth(0.2); d.setLineDashPattern([2, 2], 0); d.rect(x - c, y - c, s + 2 * c, s + 2 * c); d.setLineDashPattern([], 0);
    d.setFillColor('#000000'); d.rect(x, y, s, s, 'F'); d.setFillColor('#FFFFFF');
    for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) if (bits[r * 4 + q] === '1') {
      const right = q < 3 && bits[r * 4 + q + 1] === '1', below = r < 3 && bits[(r + 1) * 4 + q] === '1';
      d.rect(x + (q + 1) * c, y + (r + 1) * c, c + (right ? 0.1 : 0), c + (below ? 0.1 : 0), 'F');
    }
    d.setFontSize(9); d.setTextColor(INK); d.text(label, x + s / 2, y + s + c + 4, { align: 'center', maxWidth: s + 2 * c + 10 });
  };
  const note = () => { d.setFontSize(9); d.setTextColor(SOFT); d.text(lang === 'tr' ? 'Yüzde 100 ölçekte yazdır. Siyah karenin kenarı yazan ölçüde olmalı.' : 'Print at 100% scale. The black square must measure what the label says.', 105, 293, { align: 'center' }); };
  let first = true;
  for (const kind of ['robotTag', 'dockTag', 'boxTag'] as const) {
    const s = mm(kind), cw = s * 1.334 + 6, ch = s * 1.334 + 9, cols = Math.max(1, Math.floor(196 / cw)), rows = Math.max(1, Math.floor(286 / ch));
    TAG_LABELS.filter((l) => l.kind === kind).forEach((l, i) => {
      const k = i % (cols * rows);
      if (k === 0) { if (!first) d.addPage(); first = false; note(); }
      tag(l.id, 105 - (cols * cw) / 2 + (k % cols) * cw + (cw - s) / 2, 4 + s / 6 + Math.floor(k / cols) * ch, s, `${tt(`tag.${l.key}`)}, ${s.toFixed(0)} mm`);
    });
  }
  return d.output('blob');
}
