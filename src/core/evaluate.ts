import { RULES } from './rules';
import type { Criterion, CriterionId, Direction, Evaluation, TestLog, TrackPoint } from './types';

interface Rest { from: number; to: number; x: number; y: number }

const f1 = (n: number) => n.toFixed(1), f2 = (n: number) => n.toFixed(2);

/**
 * Turns a raw log into a verdict. Pure and deterministic: the same log always gives the same result,
 * which is how stored reports are re-checked. With final = false, undecided criteria stay "pending".
 */
export function evaluate(log: TestLog, final: boolean): Evaluation {
  const { startT, endT, task } = log;
  const sec = (t: number) => (t - startT) / 1000;
  const dur = sec(endT);
  const tel = log.telemetry.filter((s) => s.t >= startT && s.t <= endT);
  const track = log.track.filter((p) => p.t >= startT && p.t <= endT);
  const seen = track.filter((p) => p.robot);
  const events: Evaluation['events'] = [];
  const mark = (t: number | null, id: string) => { if (t !== null) events.push({ t: Math.round((t - startT) / 10) / 100, id }); };

  // Robot link
  let maxGap = 0, prev = startT;
  for (const s of tel) { maxGap = Math.max(maxGap, s.t - prev); prev = s.t; }
  maxGap = Math.max(maxGap, endT - prev) / 1000;

  // Fall
  let fallT: number | null = null;
  for (const s of tel) if (s.fallen || Math.abs(s.tiltDeg) > RULES.fallTiltDeg) { fallT = s.t; break; }
  for (let i = 2; i < track.length; i++) {
    if (track[i].motion === 'fallen' && track[i - 1].motion === 'fallen' && track[i - 2].motion === 'fallen') {
      fallT = fallT === null ? track[i - 2].t : Math.min(fallT, track[i - 2].t); break;
    }
  }
  mark(fallT, 'fall');

  // Movement, all relative to the locked start pose
  const at = (from: number, to: number) => median2(seen.filter((p) => p.t >= from && p.t <= to));
  const start = at(startT, startT + 800) ?? { x: 0, y: 0 };
  const end = seen.length ? at(seen[seen.length - 1].t - 600, endT) : null;
  let yaw = 0, last = seen[0]?.robot?.yaw ?? 0, path = 0, anchor = { ...start };
  for (const p of seen) {
    yaw += wrapDeg(p.robot!.yaw - last); last = p.robot!.yaw;
    const d = Math.hypot(p.robot!.x - anchor.x, p.robot!.y - anchor.y);
    if (d > 0.04) { path += d; anchor = { x: p.robot!.x, y: p.robot!.y }; }
  }
  const rests = restIntervals(track);
  const firstMove = track.find((p) => p.motion === 'moving' || p.motion === 'turning')?.t ?? null;
  const lastMove = [...track].reverse().find((p) => p.motion === 'moving' || p.motion === 'turning')?.t ?? null;
  mark(firstMove, 'firstMove');
  const settled = lastMove === null ? 0 : (endT - stillSince(seen, lastMove)) / 1000;
  const disp = end ? Math.hypot(end.x - start.x, end.y - start.y) : null;

  // Station
  const dock = [...track].reverse().find((p) => p.dock)?.dock ?? null;
  const toDock = (r: { x: number; y: number }) => (dock ? Math.hypot(r.x - dock.x, r.y - dock.y) : Infinity);
  const dockMax = log.dock.distanceM + RULES.dockSlackM;
  const dockRest = rests.find((r) => toDock(r) <= dockMax && r.to - r.from >= 300) ?? null;
  let dockT = dockRest?.from ?? null;
  // The bumper switch (KW12) knows the moment of contact between two packets; the camera refines it inside that gap.
  const hit = tel.findIndex((s, i) => s.docked && i > 0 && !tel[i - 1].docked);
  if (dockT !== null && hit > 0 && tel[hit].t >= dockT - 1500) dockT = Math.min(tel[hit].t, Math.max(tel[hit - 1].t, dockT));
  mark(dockT, 'docked');

  // Charging must switch from off to on during the test
  let chargeT: number | null = null, chargeEnd = endT;
  for (let i = 1; i < tel.length; i++) {
    if (chargeT === null && tel[i].charging && tel[i - 1].charging === false) chargeT = tel[i].t;
    else if (chargeT !== null && !tel[i].charging) { chargeEnd = tel[i].t; break; }
  }
  mark(chargeT, 'charging');
  const chargeDelay = chargeT !== null && dockT !== null ? Math.max(0, (chargeT - dockT) / 1000) : null;
  const chargeHeld = chargeT !== null ? (chargeEnd - chargeT) / 1000 : 0;

  // Box
  const boxPts = smoothBox(track.filter((p) => p.box));
  const base = median3(boxPts.filter((p) => p.t <= (boxPts[0]?.t ?? 0) + 1500));
  let boxState: 'on' | 'dropped' | 'unseen' = 'unseen';
  if (base) {
    boxState = 'on';
    let since: number | null = null, n = 0;
    for (const p of boxPts) {
      const b = p.box!;
      if (Math.abs(b.z - base.z) > RULES.boxShiftM || Math.hypot(b.x - base.x, b.y - base.y) > RULES.boxSlideM) {
        since ??= p.t; n++;
        if (n >= 3 && p.t - since >= RULES.boxShiftS * 1000) { boxState = 'dropped'; mark(since, 'boxDropped'); break; }
      } else { since = null; n = 0; }
    }
    if (boxState === 'on' && endT - boxPts[boxPts.length - 1].t > RULES.boxSeenWithinS * 1000) boxState = 'unseen';
  }

  const trackedPct = track.length ? seen.length / track.length : 0;
  const direction = detectDirection(end && { x: end.x - start.x, y: end.y - start.y }, yaw, disp);
  let maxTilt: number | null = null;
  for (const s of tel) maxTilt = Math.max(maxTilt ?? 0, Math.abs(s.tiltDeg));

  const criteria: Criterion[] = [];
  /** ok = satisfied so far; dead = can no longer be satisfied. */
  const put = (id: CriterionId, required: string, measured: string, ok: boolean, dead = false) =>
    criteria.push({ id, required, measured, status: dead ? 'fail' : ok ? 'pass' : final ? 'fail' : 'pending' });
  /** Holds until broken: only a finished test can pass it. */
  const guard = (id: CriterionId, required: string, measured: string, ok: boolean, breakable = true) =>
    criteria.push({ id, required, measured, status: ok ? (final ? 'pass' : 'pending') : breakable || final ? 'fail' : 'pending' });

  let done = fallT !== null;
  const secs = (v: number | null) => (v === null ? '@none' : `${f1(v)} s`);
  const metres = (v: number | null) => (v === null ? '@none' : `${f2(v)} m`);

  if (task === 'balance') {
    const t = fallT !== null ? sec(fallT) : dur;
    put('balanceTime', `≥ ${RULES.balanceS} s`, `${f1(t)} s`, t >= RULES.balanceS, fallT !== null && t < RULES.balanceS);
    // A robot that is held or propped up with its motors off is not balancing.
    const own = tel.filter((s) => fallT === null || s.t < fallT), on = own.length > 0 && own.every((s) => s.motorsOn);
    guard('motors', '@motors.on', own.length ? (on ? '@motors.on' : '@motors.off') : '@none', on, own.length > 0);
    done ||= dur >= RULES.balanceS + 0.05;
  } else {
    guard('upright', `≤ ${RULES.fallTiltDeg}°`, maxTilt === null ? '@none' : `${f1(maxTilt)}°`, fallT === null);
  }

  if (task === 'drive') {
    const want = log.expected ?? 'forward';
    put('direction', `@dir.${want}`, direction ? `@dir.${direction}` : '@none', direction === want);
    if (want === 'forward' || want === 'back') {
      put('distance', `${RULES.distanceMin}–${RULES.distanceMax} m`, metres(disp),
        disp !== null && disp >= RULES.distanceMin && disp <= RULES.distanceMax);
    } else {
      const a = Math.abs(yaw);
      put('turnAngle', `${RULES.turnMin}–${RULES.turnMax}°`, `${a.toFixed(0)}°`, a >= RULES.turnMin && a <= RULES.turnMax);
    }
    put('settled', `≥ ${RULES.settleS} s`, `${f1(settled)} s`, settled >= RULES.settleS);
    done ||= direction !== null && settled >= RULES.settleS + 0.2;
  }

  if (task === 'mission') {
    const hold0 = firstMove === null ? dur : sec(firstMove);
    put('initialHold', `≥ ${RULES.initialHoldS} s`, `${f1(hold0)} s`, hold0 >= RULES.initialHoldS, firstMove !== null && hold0 < RULES.initialHoldS);
    const target = rests.filter((r) => firstMove !== null && r.from > firstMove && toDock(r) > dockMax &&
      Math.hypot(r.x - start.x, r.y - start.y) > 0.3).sort((a, b) => b.to - b.from - (a.to - a.from))[0] ?? null;
    const d = target && Math.hypot(target.x - start.x, target.y - start.y), h = target && (target.to - target.from) / 1000;
    if (target) mark(target.from, 'target');
    put('distance', `${RULES.distanceMin}–${RULES.distanceMax} m`, metres(d), d !== null && d >= RULES.distanceMin && d <= RULES.distanceMax);
    put('targetHold', `≥ ${RULES.targetHoldS} s`, secs(h), h !== null && h >= RULES.targetHoldS);
  }

  if (task === 'charge' || task === 'mission') {
    const dist = dock && end ? toDock(end) : null;
    put('docked', `≤ ${f2(dockMax)} m`, dock ? metres(dist) : '@noDock', dockT !== null);
    const after = dockT === null ? [] : tel.filter((s) => s.t > dockT + 1000).map((s) => s.tiltDeg);
    const spread = after.length > 1 ? Math.max(...after) - Math.min(...after) : null;
    const lean = after.length > 1 ? after.reduce((a, b) => a + b, 0) / after.length : null, want = log.dock.tiltDeg;
    put('dockTilt', `${f1(want - RULES.dockTiltSlack)}–${f1(want + RULES.dockTiltSlack)}°`, lean === null ? '@none' : `${f1(lean)}°`,
      lean !== null && Math.abs(lean - want) <= RULES.dockTiltSlack && spread! <= RULES.dockTiltSpread);
    put('chargeStart', `≤ ${RULES.chargeWithinS} s`, secs(chargeDelay), chargeDelay !== null && chargeDelay <= RULES.chargeWithinS && chargeHeld > 0,
      chargeDelay !== null && chargeDelay > RULES.chargeWithinS);
    const on = tel.filter((s) => chargeT !== null && s.t >= chargeT && s.t <= chargeEnd);
    const before = [...tel].reverse().find((s) => chargeT !== null && s.t < chargeT);
    const now = on[on.length - 1];
    const dMv = now && before && now.batteryMv !== null && before.batteryMv !== null ? Math.round(now.batteryMv - before.batteryMv) : null;
    put('battery', '≥ 0 mV', dMv === null ? '@none' : `${dMv >= 0 ? '+' : ''}${dMv} mV${now.batteryPct === null ? '' : `, ${now.batteryPct}%`}`,
      dMv !== null && dMv >= 0 && (now.batteryPct ?? 0) >= (before!.batteryPct ?? 0));
    done ||= (dockT !== null && chargeDelay !== null && chargeHeld >= RULES.chargeConfirmS) ||
      (dockT !== null && chargeT === null && (endT - dockT) / 1000 > RULES.chargeWithinS + 4);
  }

  guard('box', '@box.on', `@box.${boxState}`, boxState === 'on', boxState === 'dropped');
  guard('link', `≤ ${RULES.maxGapS} s`, `${f1(maxGap)} s`, maxGap <= RULES.maxGapS);
  const moved = log.phoneMoved.some((t) => t >= startT && t <= endT);
  guard('camera', `≥ ${RULES.trackedMin * 100}%`, moved ? '@phoneMoved' : `${(trackedPct * 100).toFixed(0)}%`,
    !moved && trackedPct >= RULES.trackedMin, moved);

  done ||= dur >= RULES.timeoutS[task];
  events.sort((a, b) => a.t - b.t);
  return {
    criteria, done, events,
    verdict: criteria.every((c) => c.status === 'pass') ? 'PASS' : 'FAIL',
    metrics: {
      durationS: dur, distanceM: disp, pathM: path, yawDeg: seen.length ? yaw : null,
      finalX: end ? end.x - start.x : null, finalY: end ? end.y - start.y : null,
      direction, maxTiltDeg: maxTilt, maxGapS: maxGap, packets: tel.length, chargeDelayS: chargeDelay, boxState, trackedPct,
    },
  };
}

function detectDirection(d: { x: number; y: number } | null, yaw: number, disp: number | null): Direction | null {
  if (!d || disp === null) return null;
  if (Math.abs(yaw) > 30 && disp < 0.4) return yaw > 0 ? 'left' : 'right';
  if (disp > 0.15) return d.x > 0 ? 'forward' : 'back';
  return null;
}

/** Stretches in which the robot stands still. Camera drop-outs up to 0.6 s do not break one. */
function restIntervals(track: TrackPoint[]): Rest[] {
  const out: Rest[] = [];
  let cur: TrackPoint[] = [], lost = 0;
  const flush = () => {
    const m = median2(cur.filter((p) => p.robot));
    if (m && cur.length > 2) out.push({ from: cur[0].t, to: cur[cur.length - 1].t, ...m });
    cur = [];
  };
  for (const p of track) {
    if (p.motion === 'static' || p.motion === 'recovering') { cur.push(p); lost = 0; }
    else if (p.motion === 'lost' && cur.length) { lost ||= p.t; if (p.t - lost > 600) { flush(); lost = 0; } }
    else if (cur.length) flush();
  }
  flush();
  return out;
}

/** The camera needs about a second to be sure that the robot stopped: look back for the moment it reached its last place. */
function stillSince(seen: TrackPoint[], lastMove: number): number {
  const end = seen.length ? seen[seen.length - 1].t : 0, tail = seen.filter((p) => p.t >= end - 600);
  const m = median2(tail);
  if (!m) return lastMove;
  const yaw = med(tail.map((p) => tail[0].robot!.yaw + wrapDeg(p.robot!.yaw - tail[0].robot!.yaw)));
  let from = end, away = 0;
  for (let i = seen.length - 1; i >= 0; i--) {
    const r = seen[i].robot!;
    if (Math.hypot(r.x - m.x, r.y - m.y) <= RULES.stillM && Math.abs(wrapDeg(r.yaw - yaw)) <= RULES.stillDeg) { from = seen[i].t; away = 0; }
    else if (++away >= 3) break;
  }
  return Math.min(lastMove, from);
}

/** Median of five sightings: one bad frame does not move the box. */
function smoothBox(p: TrackPoint[]): TrackPoint[] {
  return p.map((q, i) => ({ ...q, box: median3(p.slice(Math.max(0, i - 2), i + 3)) }));
}

const wrapDeg = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
const med = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
function median2(p: TrackPoint[]) {
  return p.length ? { x: med(p.map((q) => q.robot!.x)), y: med(p.map((q) => q.robot!.y)) } : null;
}
function median3(p: TrackPoint[]) {
  return p.length ? { x: med(p.map((q) => q.box!.x)), y: med(p.map((q) => q.box!.y)), z: med(p.map((q) => q.box!.z)) } : null;
}
