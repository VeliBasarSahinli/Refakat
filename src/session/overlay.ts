import type { TaskId, TrackPoint } from '../core/types';
import type { Detection } from '../vision/detector';
import type { Tracker } from '../vision/tracker';

const YELLOW = '#FFC21A', INK = '#10272B';
const EN: Record<string, string> = {
  moving: 'moving', turning: 'turning', static: 'static balance', recovering: 'recovering', fallen: 'fallen', lost: 'robot not visible',
  forward: 'forward', back: 'backward', left: 'left', right: 'right',
  balance: 'Static balance', drive: 'Robot steering', charge: 'Charging', mission: 'Integrated mission',
};

/** Everything drawn here also ends up in the recorded video, so the caption is English like the report. */
export function drawOverlay(
  c: CanvasRenderingContext2D, w: number, h: number, tr: Tracker | null, dets: Detection[], path: TrackPoint[] | null,
  run: { at: Date; elapsed: number; task: TaskId; motion: TrackPoint | null; tilt: number | null } | null,
) {
  const u = Math.max(w, h) / 1280;
  if (tr && path) {
    c.fillStyle = YELLOW;
    let last: [number, number] | null = null;
    for (const p of path) {
      if (!p.robot) continue;
      const q = tr.projectFloor(p.robot.x, p.robot.y);
      if (!q || (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 9 * u)) continue;
      last = q;
      c.beginPath(); c.arc(q[0], q[1], 3.2 * u, 0, 7); c.fill();
    }
  }
  c.lineJoin = 'round';
  for (const d of dets) {
    c.beginPath();
    d.corners.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.lineWidth = 5 * u; c.strokeStyle = INK; c.stroke();
    c.lineWidth = 2.5 * u; c.strokeStyle = YELLOW; c.stroke();
  }
  const ax = tr?.axis();
  if (ax) {
    const line = (a: [number, number], b: [number, number], col: string, lw: number, dash: number[]) => {
      c.beginPath(); c.setLineDash(dash.map((v) => v * u)); c.moveTo(...a); c.lineTo(...b); c.lineWidth = lw * u; c.strokeStyle = col; c.stroke(); c.setLineDash([]);
    };
    line(ax.base, ax.plumb, '#ffffff', 2, [7, 6]);
    line(ax.base, ax.top, YELLOW, 4, []);
  }
  if (!run) return;
  const s = (n: number) => Math.round(n * u), bar = s(44);
  c.fillStyle = INK; c.fillRect(0, h - bar, w, bar);
  c.font = `600 ${s(20)}px "Archivo Variable", Arial, sans-serif`; c.textBaseline = 'middle'; c.fillStyle = '#fff';
  const y = h - bar / 2 + 1, m = run.motion;
  c.textAlign = 'left';
  c.fillText(`${EN[run.task]}   ${run.elapsed.toFixed(1)} s`, s(16), y);
  c.textAlign = 'center';
  c.fillText(m ? `${EN[m.motion]}${m.direction ? ` ${EN[m.direction]}` : ''}${run.tilt === null ? '' : `   tilt ${run.tilt.toFixed(1)}°`}` : '', w / 2, y);
  c.textAlign = 'right';
  c.fillText(run.at.toISOString().replace('T', ' ').slice(0, 19) + ' UTC', w - s(16), y);
  c.textAlign = 'left';
}
