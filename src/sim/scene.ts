import { CODES, DEFAULT_PROFILE, type TagFace, type V3, boxFaces, faceAxes, robotFaces } from '../vision/markers';
import { type M3, add, cross, dot, fromCols, mul, mulV, scale, sub, T, unit } from '../vision/linalg';
import { DOCK, type WorldState } from './world';

type Ctx = CanvasRenderingContext2D;

export const SIM_W = 1280, SIM_H = 720;
/** Focal length of the simulated phone, in pixels. */
export const SIM_FOCAL = 980;
let EYE: V3 = [0, 0, 0];
/** World to camera. */
let W2C: M3;

/** Where the simulated phone stands. */
export function placeCamera(eye: V3, look: V3) {
  const z = unit(sub(look, eye)), x = unit(cross(z, [0, 0, 1]));
  EYE = eye;
  W2C = T(fromCols(x, cross(z, x), z));
}
placeCamera([0.15, -1.55, 0.95], [0.52, 0.25, 0.18]);

const project = (p: V3): [number, number] => {
  const c = mulV(W2C, sub(p, EYE)), z = Math.max(0.05, c[2]);
  return [SIM_W / 2 + (SIM_FOCAL * c[0]) / z, SIM_H / 2 + (SIM_FOCAL * c[1]) / z];
};

function poly(c: Ctx, pts: V3[], fill: string) {
  c.beginPath();
  pts.forEach((p, i) => { const [x, y] = project(p); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
  c.closePath(); c.fillStyle = fill; c.fill();
}

const rotZ = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const rotY = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];

interface Frame { R: M3; o: V3 }
const to = (f: Frame, p: V3): V3 => add(mulV(f.R, p), f.o);

/** Box-shaped solid between two corners in its own frame. Only the sides facing the camera are drawn. */
function solid(c: Ctx, f: Frame, a: V3, b: V3, rgb: V3) {
  const q = (x: number, y: number, z: number): V3 => to(f, [x ? b[0] : a[0], y ? b[1] : a[1], z ? b[2] : a[2]]);
  const sides: [V3, V3[]][] = [
    [[1, 0, 0], [q(1, 0, 0), q(1, 1, 0), q(1, 1, 1), q(1, 0, 1)]], [[-1, 0, 0], [q(0, 1, 0), q(0, 0, 0), q(0, 0, 1), q(0, 1, 1)]],
    [[0, 1, 0], [q(1, 1, 0), q(0, 1, 0), q(0, 1, 1), q(1, 1, 1)]], [[0, -1, 0], [q(0, 0, 0), q(1, 0, 0), q(1, 0, 1), q(0, 0, 1)]],
    [[0, 0, 1], [q(0, 0, 1), q(1, 0, 1), q(1, 1, 1), q(0, 1, 1)]], [[0, 0, -1], [q(0, 0, 0), q(0, 1, 0), q(1, 1, 0), q(1, 0, 0)]],
  ];
  for (const [n, pts] of sides) {
    const nw = mulV(f.R, n);
    if (dot(nw, sub(EYE, pts[0])) <= 0) continue;
    const l = 0.8 + 0.2 * Math.max(-0.6, dot(nw, unit([-0.4, -0.7, 0.9])));
    poly(c, pts, `rgb(${rgb.map((v) => Math.round(v * l)).join(',')})`);
  }
}

function tag(c: Ctx, f: Frame, face: TagFace) {
  const { right, down } = faceAxes(face.normal), s = face.size;
  const ctr = add(face.center, scale(face.normal, 0.001));
  if (dot(mulV(f.R, face.normal), sub(EYE, to(f, ctr))) <= 0) return;
  const at = (u: number, v: number) => to(f, add(ctr, add(scale(right, (u / 6 - 0.5) * s), scale(down, (v / 6 - 0.5) * s))));
  const q = (x: number, y: number, w: number, h: number, col: string) => poly(c, [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)], col);
  q(-0.55, -0.55, 7.1, 7.1, '#f3f5f4');
  q(0, 0, 6, 6, '#161a1b');
  const bits = CODES[face.id];
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    if (bits[y * 4 + x] !== '1') continue;
    let w = 1;
    while (x + w < 4 && bits[y * 4 + x + w] === '1') w++;
    q(x + 1, y + 1, w, 1, '#eef1f0');
    x += w - 1;
  }
  // Close the hairlines between stacked white rows.
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++)
    if (bits[y * 4 + x] === '1' && bits[y * 4 + 4 + x] === '1') q(x + 1.03, y + 1.9, 0.94, 0.2, '#eef1f0');
}

function wheel(c: Ctx, f: Frame, y: number) {
  const ring = (r: number, col: string) => {
    const pts: V3[] = [];
    for (let i = 0; i < 28; i++) { const a = (i / 28) * 2 * Math.PI; pts.push(to(f, [r * Math.cos(a), y, 0.0325 + r * Math.sin(a)])); }
    poly(c, pts, col);
  };
  ring(0.0325, '#22282a'); ring(0.028, '#f2b705'); ring(0.009, '#22282a');
}

/** Draws one simulated phone-camera frame. */
export function drawScene(c: Ctx, s: WorldState) {
  const g = c.createLinearGradient(0, 0, 0, SIM_H);
  g.addColorStop(0, '#cfd9d6'); g.addColorStop(0.3, '#c3cecb');
  c.fillStyle = g; c.fillRect(0, 0, SIM_W, SIM_H);
  // floor boards
  for (let i = -9; i < 18; i++) {
    const x0 = i * 0.32;
    poly(c, [[x0, -1.6, 0], [x0 + 0.32, -1.6, 0], [x0 + 0.32, 1.9, 0], [x0, 1.9, 0]], i % 2 ? '#b08d66' : '#a98560');
  }
  poly(c, [[-3, 1.9, 0], [6, 1.9, 0], [6, 1.9, 0.09], [-3, 1.9, 0.09]], '#e6ebe9');

  const world: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const yaw = rotZ(s.yaw), base: Frame = { R: yaw, o: [s.x, s.y, 0] };
  const R = mul(yaw, rotY((s.tilt * Math.PI) / 180));
  const body: Frame = { R, o: sub([s.x, s.y, 0.0325], mulV(R, [0, 0, 0.0325])) };
  const p = DEFAULT_PROFILE;

  const WHITE: V3 = [243, 245, 244], BLUE: V3 = [44, 62, 150];
  const drawDock = () => {
    // Front edge 39 mm ahead of the docked axle, 148 mm deep
    const f: Frame = { R: world, o: [DOCK.x, DOCK.y - 0.183, 0] };
    solid(c, f, [-0.062, 0.183, 0.04], [0.062, 0.187, 0.256], WHITE);
    solid(c, f, [-0.078, 0.063, 0], [0.078, 0.183, 0.036], [214, 220, 218]);
    solid(c, f, [-0.078, 0.063, 0.036], [0.078, 0.075, 0.044], [200, 208, 206]);
    solid(c, f, [-0.042, 0.039, 0], [0.042, 0.063, 0.022], BLUE);
    solid(c, f, [-0.022, 0.1, 0.036], [0.022, 0.12, 0.117], [46, 50, 52]);
    tag(c, { R: rotZ(-Math.PI / 2), o: [DOCK.x, DOCK.y, 0.196] }, { id: 23, normal: [1, 0, 0], center: [0, 0, 0], size: p.dockTag });
    const led: V3[] = [[-0.004, 0.0995, 0.107], [0.004, 0.0995, 0.107], [0.004, 0.0995, 0.115], [-0.004, 0.0995, 0.115]];
    poly(c, led.map((q) => to(f, q)), s.charging ? '#ff4a3a' : '#6d5450');
  };
  const drawBox = (f: Frame) => {
    solid(c, f, [-0.035, -0.035, -0.035], [0.035, 0.035, 0.035], WHITE);
    for (const face of boxFaces(p)) tag(c, f, face);
  };
  const drawRobot = () => {
    const side = dot(mulV(yaw, [0, 1, 0]), sub(EYE, [s.x, s.y, 0.1])) > 0 ? 1 : -1;
    poly(c, Array.from({ length: 24 }, (_, i) => to(base, [0.09 * Math.cos(i * 0.262), 0.13 * Math.sin(i * 0.262), 0.001])), 'rgba(40,30,20,.28)');
    if (!s.fallen) wheel(c, base, -side * 0.104);
    solid(c, body, [0.044, -0.04, 0.03], [0.06, 0.04, 0.0603], [70, 74, 78]);
    solid(c, body, [-0.06, -0.085, 0.0603], [0.06, 0.085, 0.0643], BLUE);
    solid(c, body, [-0.062, -0.087, 0.0643], [0.062, 0.087, 0.1833], WHITE);
    solid(c, body, [-0.06, -0.085, 0.1833], [0.06, 0.085, 0.1873], BLUE);
    solid(c, body, [-0.026, -0.058, 0.1873], [0.05, 0.058, 0.2193], [176, 184, 184]);
    for (const face of robotFaces(p)) tag(c, body, { ...face, center: add(face.center, [0, 0, p.robotTagHeight]) });
    if (!s.box) drawBox({ R: body.R, o: to(body, [0.012, 0, 0.255]) });
    wheel(c, base, side * 0.1175);
  };
  const items: [number, () => void][] = [[dist(DOCK.x, DOCK.y), drawDock], [dist(s.x, s.y), drawRobot]];
  if (s.box) { const b = s.box; items.push([dist(b.x, b.y), () => drawBox({ R: rotZ(b.yaw), o: [b.x, b.y, b.z] })]); }
  items.sort((a, b) => b[0] - a[0]).forEach(([, d]) => d());
}
const dist = (x: number, y: number) => Math.hypot(x - EYE[0], y - EYE[1]);
