import { type M3, T, add, col, cross, dot, fromCols, homography, mul, mulV, rodrigues, rotAngle, scale, solve, sub, unit } from './linalg';
import { type TagFace, type V3, faceAxes, faceCorners } from './markers';
import type { Detection } from './detector';

/** Object pose in the camera frame (x right, y down, z forward). */
export interface Pose { R: M3; t: V3; err: number; faces: number[] }

export interface Camera { f: number; cx: number; cy: number }

export interface Prior { pose: Pose | null; up: V3 }

/** Joint pose of an object carrying one or more known tags. */
export function solvePose(dets: Detection[], faces: TagFace[], cam: Camera, prior: Prior): Pose | null {
  const X: V3[] = [], u: [number, number][] = [], starts: Pose[] = [], ids: number[] = [];
  for (const d of dets) {
    const face = faces.find((f) => f.id === d.id);
    if (!face) continue;
    ids.push(d.id);
    X.push(...faceCorners(face));
    const img = d.corners.map(([x, y]) => [(x - cam.cx) / cam.f, (y - cam.cy) / cam.f] as [number, number]);
    u.push(...img);
    const single = tagPose(img, face.size);
    if (!single) continue;
    const { right, down } = faceAxes(face.normal);
    const M = fromCols(right, down, cross(right, down));
    for (const { R, t } of single) {
      const Rb = mul(R, T(M));
      starts.push({ R: Rb, t: sub(t, mulV(Rb, face.center)), err: 0, faces: ids });
    }
  }
  if (!starts.length) return null;
  if (prior.pose) starts.push({ ...prior.pose });
  let best: Pose | null = null, bestCost = Infinity;
  for (const s of starts) {
    const p = refine(s, X, u, cam.f);
    if (!p || p.t[2] < 0.15) continue;
    // Small tags have two near-equal solutions; prefer the upright one that agrees with the last frame.
    const lean = Math.acos(Math.max(-1, Math.min(1, dot(col(p.R, 2), prior.up))));
    let cost = p.err * p.err + 0.05 * (lean / 0.35) ** 2;
    if (prior.pose) cost += 0.12 * (rotAngle(p.R, prior.pose.R) / 0.4) ** 2;
    if (cost < bestCost) { bestCost = cost; best = p; }
  }
  if (!best || best.err > 3) return null;
  best.faces = ids;
  return best;
}

/** Both candidate poses of a square tag. Tag frame: x right, y down, z into the surface. */
function tagPose(img: [number, number][], size: number): { R: M3; t: V3 }[] | null {
  const h = size / 2;
  const H = homography([[-h, -h], [h, -h], [h, h], [-h, h]], img);
  if (!H) return null;
  let a: V3 = [H[0], H[3], H[6]], b: V3 = [H[1], H[4], H[7]], t: V3 = [H[2], H[5], 1];
  const k = 2 / (Math.hypot(...a) + Math.hypot(...b));
  a = scale(a, k); b = scale(b, k); t = scale(t, k);
  const s = unit(add(unit(a), unit(b))), d0 = sub(unit(a), unit(b));
  const d = unit(sub(d0, scale(s, dot(d0, s))));
  const r1 = unit(add(s, d)), r2 = unit(sub(s, d)), R = fromCols(r1, r2, cross(r1, r2));
  const flip = mul(mul(rodrigues(scale(unit(t), Math.PI)), R), [-1, 0, 0, 0, -1, 0, 0, 0, 1]);
  return [{ R, t }, { R: flip, t }];
}

/** Levenberg-Marquardt on the reprojection error. err is RMS in pixels. */
function refine(s: Pose, X: V3[], u: [number, number][], f: number): Pose | null {
  let R = s.R, t = s.t, lam = 1e-3;
  const cost = (R: M3, t: V3) => {
    let c = 0;
    for (let i = 0; i < X.length; i++) {
      const p = add(mulV(R, X[i]), t);
      if (p[2] <= 0.01) return Infinity;
      c += (p[0] / p[2] - u[i][0]) ** 2 + (p[1] / p[2] - u[i][1]) ** 2;
    }
    return c;
  };
  let c = cost(R, t);
  if (!Number.isFinite(c)) return null;
  for (let it = 0; it < 12; it++) {
    const A = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0]), g = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < X.length; i++) {
      const q = mulV(R, X[i]), p = add(q, t), z = 1 / p[2], x = p[0] * z, y = p[1] * z;
      const row = (dx: number, dy: number, dz: number, e: number) => {
        // d(p)/d(w) = -[q]x, d(p)/d(t) = I
        const J = [dz * q[1] - dy * q[2], dx * q[2] - dz * q[0], dy * q[0] - dx * q[1], dx, dy, dz];
        for (let a = 0; a < 6; a++) { g[a] -= J[a] * e; for (let b = 0; b < 6; b++) A[a][b] += J[a] * J[b]; }
      };
      row(z, 0, -x * z, x - u[i][0]);
      row(0, z, -y * z, y - u[i][1]);
    }
    let ok = false;
    for (let tries = 0; tries < 5 && !ok; tries++) {
      const d = solve(A.map((r, i) => r.map((v, j) => (i === j ? v * (1 + lam) + 1e-12 : v))), [...g]);
      if (!d) break;
      const R2 = mul(rodrigues([d[0], d[1], d[2]]), R), t2 = add(t, [d[3], d[4], d[5]]), c2 = cost(R2, t2);
      if (c2 < c) { ok = true; lam *= 0.3; const gain = (c - c2) / (c || 1); R = R2; t = t2; c = c2; if (gain < 1e-4) it = 99; } else lam *= 8;
    }
    if (!ok) break;
  }
  return { R, t, err: Math.sqrt(c / X.length) * f, faces: s.faces };
}
