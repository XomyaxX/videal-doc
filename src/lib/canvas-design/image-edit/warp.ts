import { allocBuffer, cloneBuffer, sampleBilinear, sampleBilinearZero, setPixel, type ImageBuffer } from "./buffer";
import type { LiquifyOp, Pt } from "./types";

const MAX_EDGE = 16000;

/** Решение 8×8 (частное с выбором главного элемента). null — вырождено. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    if (Math.abs(M[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const div = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

export function invertMat3(m: number[]): number[] | null {
  const a = m[0];
  const b = m[1];
  const c = m[2];
  const d = m[3];
  const e = m[4];
  const f = m[5];
  const g = m[6];
  const h = m[7];
  const i = m[8];
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const D = c * h - b * i;
  const E = a * i - c * g;
  const F = b * g - a * h;
  const G = b * f - c * e;
  const H = c * d - a * f;
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  return [A * inv, D * inv, G * inv, B * inv, E * inv, H * inv, C * inv, F * inv, I * inv];
}

/** Гомография 3×3 (h33 = 1) из четырёх пар точек. */
export function homographyFromQuads(src: [Pt, Pt, Pt, Pt], dst: [Pt, Pt, Pt, Pt]): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const x = src[i].x;
    const y = src[i].y;
    const u = dst[i].x;
    const v = dst[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomography(H: number[], p: Pt): Pt {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  if (Math.abs(w) < 1e-12) return { x: p.x, y: p.y };
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

export function applyAffine(m: number[], x: number, y: number): Pt {
  return { x: m[0] * x + m[1] * y + m[2], y: m[3] * x + m[4] * y + m[5] };
}

/** | 1  tan(kx)  0 |
 *  | tan(ky)  1  0 |  x' = x + y·tan(kx°), y' = y + x·tan(ky°). */
export function skewMatrix(kxDeg: number, kyDeg: number): number[] {
  const kx = Math.tan((kxDeg * Math.PI) / 180);
  const ky = Math.tan((kyDeg * Math.PI) / 180);
  return [1, kx, 0, ky, 1, 0, 0, 0, 1];
}

export function scaleMatrix(sx: number, sy: number): number[] {
  return [sx, 0, 0, 0, sy, 0, 0, 0, 1];
}

export function scaledSize(w: number, h: number, sx: number, sy: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round(w * sx)), height: Math.max(1, Math.round(h * sy)) };
}

export function scaleBuffer(src: ImageBuffer, sx: number, sy: number): ImageBuffer {
  let fx = sx;
  let fy = sy;
  if (!Number.isFinite(fx) || !Number.isFinite(fy)) return cloneBuffer(src);
  fx = Math.min(8, Math.max(0.05, fx));
  fy = Math.min(8, Math.max(0.05, fy));
  let dw = Math.max(1, Math.round(src.width * fx));
  let dh = Math.max(1, Math.round(src.height * fy));
  const edge = Math.max(dw, dh);
  if (edge > MAX_EDGE) {
    const k = MAX_EDGE / edge;
    dw = Math.max(1, Math.round(dw * k));
    dh = Math.max(1, Math.round(dh * k));
  }
  if (dw === src.width && dh === src.height) return cloneBuffer(src);
  const out = allocBuffer(dw, dh);
  for (let y = 0; y < dh; y++) {
    const syy = ((y + 0.5) * src.height) / dh - 0.5;
    for (let x = 0; x < dw; x++) {
      const sxx = ((x + 0.5) * src.width) / dw - 0.5;
      setPixel(out, x, y, sampleBilinear(src, sxx, syy));
    }
  }
  return out;
}

function mapCorners(src: ImageBuffer, map: (x: number, y: number) => Pt): { pts: Pt[]; minX: number; minY: number; dw: number; dh: number } {
  const w = src.width;
  const h = src.height;
  const corners = [map(0, 0), map(w, 0), map(w, h), map(0, h)];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of corners) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  let dw = Math.max(1, Math.round(maxX - minX));
  let dh = Math.max(1, Math.round(maxY - minY));
  const edge = Math.max(dw, dh);
  if (edge > MAX_EDGE) {
    const k = MAX_EDGE / edge;
    dw = Math.max(1, Math.round(dw * k));
    dh = Math.max(1, Math.round(dh * k));
  }
  return { pts: corners, minX, minY, dw, dh };
}

export function skewBuffer(src: ImageBuffer, kxDeg: number, kyDeg: number): ImageBuffer {
  if (!kxDeg && !kyDeg) return cloneBuffer(src);
  const m = skewMatrix(kxDeg, kyDeg);
  const cx = src.width / 2;
  const cy = src.height / 2;
  const around = (x: number, y: number): Pt => {
    const q = applyAffine(m, x - cx, y - cy);
    return { x: q.x + cx, y: q.y + cy };
  };
  const box = mapCorners(src, around);
  const dst = box.pts.map((p) => ({ x: p.x - box.minX, y: p.y - box.minY }));
  const srcC: [Pt, Pt, Pt, Pt] = [
    { x: 0, y: 0 },
    { x: src.width, y: 0 },
    { x: src.width, y: src.height },
    { x: 0, y: src.height },
  ];
  const H = homographyFromQuads(srcC, dst as [Pt, Pt, Pt, Pt]);
  if (!H) return cloneBuffer(src);
  const inv = invertMat3(H);
  if (!inv) return cloneBuffer(src);
  const out = allocBuffer(box.dw, box.dh);
  for (let y = 0; y < box.dh; y++) {
    for (let x = 0; x < box.dw; x++) {
      const s = applyHomography(inv, { x: x + 0.5, y: y + 0.5 });
      setPixel(out, x, y, sampleBilinearZero(src, s.x - 0.5, s.y - 0.5));
    }
  }
  return out;
}

const UNIT: [Pt, Pt, Pt, Pt] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

function isUnitQuad(corners: [Pt, Pt, Pt, Pt]): boolean {
  return corners.every((p, i) => Math.abs(p.x - UNIT[i].x) < 1e-6 && Math.abs(p.y - UNIT[i].y) < 1e-6);
}

export function perspectiveBuffer(src: ImageBuffer, corners: [Pt, Pt, Pt, Pt]): ImageBuffer {
  if (isUnitQuad(corners)) return cloneBuffer(src);
  const w = src.width;
  const h = src.height;
  const dst = corners.map((p) => ({ x: p.x * w, y: p.y * h }));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of dst) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  let dw = Math.max(1, Math.round(maxX - minX));
  let dh = Math.max(1, Math.round(maxY - minY));
  const edge = Math.max(dw, dh);
  if (edge > MAX_EDGE) {
    const k = MAX_EDGE / edge;
    dw = Math.max(1, Math.round(dw * k));
    dh = Math.max(1, Math.round(dh * k));
  }
  const srcC: [Pt, Pt, Pt, Pt] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const dstC = dst.map((p) => ({ x: p.x - minX, y: p.y - minY })) as [Pt, Pt, Pt, Pt];
  const H = homographyFromQuads(srcC, dstC);
  if (!H) return cloneBuffer(src);
  const inv = invertMat3(H);
  if (!inv) return cloneBuffer(src);
  const out = allocBuffer(dw, dh);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const s = applyHomography(inv, { x: x + 0.5, y: y + 0.5 });
      setPixel(out, x, y, sampleBilinearZero(src, s.x - 0.5, s.y - 0.5));
    }
  }
  return out;
}

export function identityGrid(cols: number, rows: number): Pt[] {
  const pts: Pt[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      pts.push({ x: cols === 1 ? 0 : i / (cols - 1), y: rows === 1 ? 0 : j / (rows - 1) });
    }
  }
  return pts;
}

/** Билинейно по клеткам. u,v и ответ — доли 0..1 (или за ними, если вершину утащили). */
export function warpPoint(points: Pt[], cols: number, rows: number, u: number, v: number): Pt {
  if (points.length !== cols * rows || cols < 2 || rows < 2) return { x: u, y: v };
  const uu = Math.min(1, Math.max(0, u));
  const vv = Math.min(1, Math.max(0, v));
  const gx = uu * (cols - 1);
  const gy = vv * (rows - 1);
  let i = Math.floor(gx);
  let j = Math.floor(gy);
  let s = gx - i;
  let t = gy - j;
  if (i >= cols - 1) {
    i = cols - 2;
    s = 1;
  }
  if (j >= rows - 1) {
    j = rows - 2;
    t = 1;
  }
  const p00 = points[j * cols + i];
  const p10 = points[j * cols + i + 1];
  const p01 = points[(j + 1) * cols + i];
  const p11 = points[(j + 1) * cols + i + 1];
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  return {
    x: lerp(lerp(p00.x, p10.x, s), lerp(p01.x, p11.x, s), t),
    y: lerp(lerp(p00.y, p10.y, s), lerp(p01.y, p11.y, s), t),
  };
}

export function warpBuffer(src: ImageBuffer, points: Pt[], cols: number, rows: number): ImageBuffer {
  if (points.length !== cols * rows) return cloneBuffer(src);
  const out = allocBuffer(src.width, src.height);
  const w = src.width;
  const h = src.height;
  for (let y = 0; y < h; y++) {
    const v = h === 1 ? 0 : y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = w === 1 ? 0 : x / (w - 1);
      const s = warpPoint(points, cols, rows, u, v);
      const sx = s.x * (w - 1);
      const sy = s.y * (h - 1);
      setPixel(out, x, y, sampleBilinearZero(src, sx, sy));
    }
  }
  return out;
}

/**
 * Смещение точки вперёд. За радиусом — нуль.
 * Вздутие отталкивает от центра, сжатие притягивает, сдвиг — вдоль dir на amount·falloff·radius.
 */
export function liquifyDelta(
  x: number,
  y: number,
  cx: number,
  cy: number,
  radius: number,
  mode: LiquifyOp["mode"],
  amount: number,
  dirX = 1,
  dirY = 0,
): Pt {
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  if (radius <= 0 || dist >= radius || amount === 0) return { x: 0, y: 0 };
  const t = 1 - dist / radius;
  const fall = t * t * (3 - 2 * t);
  if (mode === "shift") {
    const len = Math.hypot(dirX, dirY) || 1;
    return { x: (dirX / len) * amount * fall * radius, y: (dirY / len) * amount * fall * radius };
  }
  if (dist < 1e-6) return { x: 0, y: 0 };
  const sign = mode === "bloat" ? 1 : -1;
  const k = sign * amount * fall;
  return { x: dx * k, y: dy * k };
}

export function liquifyBuffer(src: ImageBuffer, op: LiquifyOp): ImageBuffer {
  if (!op.amount || op.points.length === 0) return cloneBuffer(src);
  const w = src.width;
  const h = src.height;
  const radius = Math.max(1, op.size * Math.min(w, h));
  const dxs = new Float32Array(w * h);
  const dys = new Float32Array(w * h);
  const mag = new Float32Array(w * h);
  const raw = op.points.map((p) => ({ x: p.x * (w - 1), y: p.y * (h - 1) }));
  const stamps: { x: number; y: number; dirX: number; dirY: number }[] = [];
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[Math.max(0, i - 1)];
    const next = raw[Math.min(raw.length - 1, i + 1)];
    stamps.push({ x: raw[i].x, y: raw[i].y, dirX: next.x - prev.x, dirY: next.y - prev.y });
  }
  const r = Math.ceil(radius);
  for (const s of stamps) {
    const x0 = Math.max(0, Math.floor(s.x - r));
    const y0 = Math.max(0, Math.floor(s.y - r));
    const x1 = Math.min(w - 1, Math.ceil(s.x + r));
    const y1 = Math.min(h - 1, Math.ceil(s.y + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = liquifyDelta(x, y, s.x, s.y, radius, op.mode, op.amount, s.dirX || 1, s.dirY);
        const m = Math.hypot(d.x, d.y);
        const i = y * w + x;
        if (m > mag[i]) {
          mag[i] = m;
          dxs[i] = d.x;
          dys[i] = d.y;
        }
      }
    }
  }
  const out = allocBuffer(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      setPixel(out, x, y, sampleBilinear(src, x - dxs[i], y - dys[i]));
    }
  }
  return out;
}
