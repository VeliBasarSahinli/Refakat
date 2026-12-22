import { CODES } from './markers';
import { homography } from './linalg';

export type P2 = [number, number];
/** Corners start at the tag's own top-left and run clockwise. */
export interface Detection { id: number; corners: P2[] }

interface Code { id: number; bits: number }

const N = 16;
const pack = (s: string) => [...s].reduce((a, c) => (a << 1) | (c === '1' ? 1 : 0), 0);
/** Rotate a packed 4x4 grid 90 degrees counter-clockwise. */
function rot(b: number): number {
  let r = 0;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++)
    r = (r << 1) | ((b >> (N - 1 - (x * 4 + (3 - y)))) & 1);
  return r;
}
const popcount = (v: number) => { let c = 0; while (v) { v &= v - 1; c++; } return c; };

export class Detector {
  private codes: Code[] = Object.entries(CODES).map(([id, s]) => ({ id: +id, bits: pack(s) }));
  private bin = new Uint8Array(0);
  private seen = new Uint8Array(0);
  private integral = new Uint32Array(0);
  private gray = new Uint8Array(0);

  detectRGBA(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Detection[] {
    if (this.gray.length !== w * h) this.gray = new Uint8Array(w * h);
    const g = this.gray;
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
    return this.detect(g, w, h);
  }

  detect(g: Uint8Array, w: number, h: number): Detection[] {
    this.threshold(g, w, h);
    const best = new Map<number, { d: Detection; area: number }>();
    const { bin, seen } = this;
    seen.fill(0);
    const pts: number[] = [];
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2, i = y * w + 2; x < w - 2; x++, i++) {
        if (!bin[i] || bin[i - 1] || seen[i]) continue;
        if (!this.trace(i, w, pts)) continue;
        const quad = this.quad(pts);
        if (!quad) continue;
        const fine = this.refine(g, w, h, quad);
        const det = fine && this.decode(g, w, h, fine);
        if (!det) continue;
        const area = Math.abs(signedArea(det.corners));
        const old = best.get(det.id);
        if (!old || old.area < area) best.set(det.id, { d: det, area });
      }
    }
    return [...best.values()].map((b) => b.d);
  }

  /** Dark pixels relative to their neighbourhood become 1. A 2 px frame stays 0 so tracing never leaves the image. */
  private threshold(g: Uint8Array, w: number, h: number) {
    const W = w + 1;
    if (this.bin.length !== w * h) {
      this.bin = new Uint8Array(w * h); this.seen = new Uint8Array(w * h); this.integral = new Uint32Array(W * (h + 1));
    }
    const { bin, integral: S } = this;
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; S[(y + 1) * W + x + 1] = S[y * W + x + 1] + row; }
    }
    const r = Math.max(7, Math.round(Math.max(w, h) / 80));
    bin.fill(0);
    for (let y = 2; y < h - 2; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 2; x < w - 2; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const sum = S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0];
        if ((g[y * w + x] + 7) * (y1 - y0) * (x1 - x0) < sum) bin[y * w + x] = 1;
      }
    }
  }

  /** Moore boundary tracing. Fills pts with x,y pairs. False when the outline is too short or too long. */
  private trace(start: number, w: number, pts: number[]): boolean {
    const { bin, seen } = this;
    const off = [1, w + 1, w, w - 1, -1, -w - 1, -w, -w + 1];
    pts.length = 0;
    let p = start, dir = 4; // the pixel to the left is background
    const maxLen = 6000;
    for (let n = 0; n < maxLen; n++) {
      pts.push(p % w, (p / w) | 0);
      seen[p] = 1;
      let k = 0, d = 0;
      for (; k < 8; k++) { d = (dir + 1 + k) & 7; if (bin[p + off[d]]) break; }
      if (k === 8) return false;
      p += off[d];
      dir = (d + 4) & 7;
      if (p === start) return pts.length >= 2 * 36;
    }
    return false;
  }

  private quad(pts: number[]): P2[] | null {
    const n = pts.length / 2;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += pts[2 * i]; cy += pts[2 * i + 1]; }
    cx /= n; cy /= n;
    const far = (x: number, y: number) => {
      let b = -1, bi = 0;
      for (let i = 0; i < n; i++) { const d = (pts[2 * i] - x) ** 2 + (pts[2 * i + 1] - y) ** 2; if (d > b) { b = d; bi = i; } }
      return bi;
    };
    const a = far(cx, cy), c = far(pts[2 * a], pts[2 * a + 1]);
    const ax = pts[2 * a], ay = pts[2 * a + 1], dx = pts[2 * c] - ax, dy = pts[2 * c + 1] - ay;
    const len = Math.hypot(dx, dy);
    if (len < 12) return null;
    let hi = 0, lo = 0, bi = -1, di = -1;
    for (let i = 0; i < n; i++) {
      const s = (dx * (pts[2 * i + 1] - ay) - dy * (pts[2 * i] - ax)) / len;
      if (s > hi) { hi = s; bi = i; } else if (s < lo) { lo = s; di = i; }
    }
    if (hi < len * 0.1 || -lo < len * 0.1) return null;
    const q = [a, bi, c, di].map((i) => [pts[2 * i], pts[2 * i + 1]] as P2);
    if (signedArea(q) < 0) q.reverse();
    // Every outline point must lie close to one of the four sides.
    const tol = Math.max(1.6, len * 0.03);
    let bad = 0;
    for (let i = 0; i < n; i += 2) {
      let m = Infinity;
      for (let k = 0; k < 4; k++) m = Math.min(m, segDist(pts[2 * i], pts[2 * i + 1], q[k], q[(k + 1) & 3]));
      if (m > tol && ++bad > n * 0.03) return null;
    }
    for (let k = 0; k < 4; k++) if (Math.hypot(q[k][0] - q[(k + 1) & 3][0], q[k][1] - q[(k + 1) & 3][1]) < 7) return null;
    return q;
  }

  /** Fit a line to the strongest dark-to-light step along each side, then intersect neighbours. */
  private refine(g: Uint8Array, w: number, h: number, q: P2[]): P2[] | null {
    const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    const lines: [number, number, number][] = [];
    for (let k = 0; k < 4; k++) {
      const a = q[k], b = q[(k + 1) & 3];
      const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey);
      let nx = ey / L, ny = -ex / L;
      if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
      const reach = Math.min(3.5, Math.max(2, L * 0.09)), step = 0.5, m = Math.round((2 * reach) / step);
      const cnt = Math.min(32, Math.max(6, Math.round(L * 0.8)));
      const xs: number[] = [], ys: number[] = [];
      for (let i = 0; i < cnt; i++) {
        const s = 0.12 + (0.76 * i) / (cnt - 1), px = a[0] + ex * s, py = a[1] + ey * s;
        let sw = 0, sd = 0, prev = sample(g, w, h, px - nx * (reach + step / 2), py - ny * (reach + step / 2));
        for (let j = 0; j <= m; j++) {
          const d = -reach + j * step;
          const cur = sample(g, w, h, px + nx * (d + step / 2), py + ny * (d + step / 2));
          const grad = cur - prev; prev = cur;
          if (grad > 3) { const wt = grad * grad; sw += wt; sd += wt * d; }
        }
        if (sw > 60) { const d = sd / sw; xs.push(px + nx * d); ys.push(py + ny * d); }
      }
      if (xs.length < 4) return null;
      const l = fitLine(xs, ys);
      if (!l) return null;
      lines.push(l);
    }
    const out: P2[] = [];
    for (let k = 0; k < 4; k++) {
      const l1 = lines[(k + 3) & 3], l2 = lines[k];
      const det = l1[0] * l2[1] - l2[0] * l1[1];
      if (Math.abs(det) < 0.05) return null;
      const x = (l1[1] * l2[2] - l2[1] * l1[2]) / det, y = (l2[0] * l1[2] - l1[0] * l2[2]) / det;
      if (Math.hypot(x - q[k][0], y - q[k][1]) > 6) return null;
      out.push([x, y]);
    }
    return out;
  }

  private decode(g: Uint8Array, w: number, h: number, q: P2[]): Detection | null {
    const H = homography([[0, 0], [6, 0], [6, 6], [0, 6]], q);
    if (!H) return null;
    const at = (x: number, y: number) => {
      const z = H[6] * x + H[7] * y + 1;
      return sample(g, w, h, (H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z);
    };
    const cell: number[] = [];
    let lo = 255, hi = 0;
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
      const v = (2 * at(x + 0.5, y + 0.5) + at(x + 0.3, y + 0.3) + at(x + 0.7, y + 0.3) + at(x + 0.3, y + 0.7) + at(x + 0.7, y + 0.7)) / 6;
      cell.push(v); lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    if (hi - lo < 28) return null;
    const th = (lo + hi) / 2;
    let bits = 0;
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
      const white = cell[y * 6 + x] > th;
      if (x === 0 || y === 0 || x === 5 || y === 5) { if (white) return null; } else bits = (bits << 1) | (white ? 1 : 0);
    }
    let r = bits;
    for (let k = 0; k < 4; k++) {
      for (const c of this.codes) if (popcount(c.bits ^ r) === 0) {
        // r is the reading turned k quarter-turns counter-clockwise, so the tag's top-left is corner k.
        return { id: c.id, corners: [q[k], q[(k + 1) & 3], q[(k + 2) & 3], q[(k + 3) & 3]] };
      }
      r = rot(r);
    }
    return null;
  }
}

/** Positive for clockwise on screen (y down). */
function signedArea(q: P2[]): number {
  let s = 0;
  for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
function segDist(x: number, y: number, a: P2, b: P2): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}
function sample(g: Uint8Array, w: number, h: number, x: number, y: number): number {
  x = Math.max(0, Math.min(w - 1.001, x)); y = Math.max(0, Math.min(h - 1.001, y));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
}
/** Total least squares line a*x + b*y + c = 0, refitted once without outliers. */
function fitLine(xs: number[], ys: number[]): [number, number, number] | null {
  let keep = xs.map((_, i) => i), l: [number, number, number] = [0, 0, 0];
  for (let pass = 0; pass < 2; pass++) {
    const n = keep.length;
    let mx = 0, my = 0;
    for (const i of keep) { mx += xs[i]; my += ys[i]; }
    mx /= n; my /= n;
    let a = 0, b = 0, c = 0;
    for (const i of keep) { const dx = xs[i] - mx, dy = ys[i] - my; a += dx * dx; b += dx * dy; c += dy * dy; }
    const th = Math.atan2(2 * b, a - c) / 2, nx = -Math.sin(th), ny = Math.cos(th);
    l = [nx, ny, -(nx * mx + ny * my)];
    const res = keep.map((i) => Math.abs(nx * xs[i] + ny * ys[i] + l[2]));
    const med = [...res].sort((p, q) => p - q)[n >> 1];
    const next = keep.filter((_, j) => res[j] <= Math.max(0.35, med * 3));
    if (next.length === n) break;
    if (next.length < 4) return null;
    keep = next;
  }
  return l;
}
