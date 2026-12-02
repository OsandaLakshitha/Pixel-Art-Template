export interface AsciiConfig {
  ramp: string;          // dark -> bright
  contrast: number;      // 1 = neutral
  gamma: number;         // <1 brightens midtones
  floor: number;         // min brightness for opaque cells (keeps dark hair visible)
  edgeStrength: number;  // Sobel detail boost
  sharpen: number;       // local-contrast (unsharp mask) amount, brings out facial features
  alphaThreshold: number;
  charAspect: number;    // cell height / cell width
  colsDesktop: number;
  colsMobile: number;
}

export const defaultConfig: AsciiConfig = {
  // 70-step density ramp for photographic tonal detail
  ramp: " .'`^\",:;Il!i><~+_-?][}{1)(|/\\tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  contrast: 1.25,
  gamma: 0.8,
  floor: 0.12,
  edgeStrength: 0.5,
  sharpen: 1.5,
  alphaThreshold: 0.45,
  charAspect: 1.6,
  colsDesktop: 260,
  colsMobile: 130,
};

export interface Cell { col: number; row: number; ci: number; b: number }
export interface AsciiGrid { cells: Cell[]; cols: number; rows: number }
export interface Crop { x: number; y: number; w: number; h: number }

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("Failed to load " + src));
    img.src = src;
  });
}

/** Bounding box of non-transparent pixels, so the subject fills the frame. */
export function alphaBounds(img: HTMLImageElement): Crop {
  const s = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 <= x0 || y1 <= y0) return { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
  const pad = 2;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  return { x: x0 / s, y: y0 / s, w: (x1 - x0 + 1) / s, h: (y1 - y0 + 1) / s };
}

const SS = 3; // supersampling per cell
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function convert(img: HTMLImageElement, crop: Crop, cols: number, rows: number, cfg: AsciiConfig): AsciiGrid {
  const W = cols * SS, H = rows * SS;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;

  const N = cols * rows;
  const lum = new Float32Array(N), alpha = new Float32Array(N);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    let sl = 0, sa = 0;
    for (let y = 0; y < SS; y++) for (let x = 0; x < SS; x++) {
      const i = ((r * SS + y) * W + q * SS + x) * 4;
      const a = d[i + 3] / 255;
      sl += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255 * a;
      sa += a;
    }
    const k = r * cols + q;
    alpha[k] = sa / (SS * SS);
    lum[k] = sa > 0 ? sl / sa : 0;
  }

  // 1) adaptive normalisation: stretch the subject's own tonal range (2%..98.5%)
  const hist = new Uint32Array(256); let cnt = 0;
  for (let k = 0; k < N; k++) if (alpha[k] >= cfg.alphaThreshold) { hist[Math.min(255, (lum[k] * 255) | 0)]++; cnt++; }
  const pct = (p: number) => { let acc = 0; const t = cnt * p; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= t) return i / 255; } return 1; };
  const lo = pct(0.02), span = Math.max(0.08, pct(0.985) - lo);
  const norm = new Float32Array(N);
  for (let k = 0; k < N; k++) norm[k] = clamp01((lum[k] - lo) / span);

  // 2) alpha-aware blur (radius 2) -> unsharp mask for local contrast on face/hair detail
  const R = 2;
  const sharp = new Float32Array(N);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    let s = 0, w = 0;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const rr = r + y, qq = q + x;
      if (rr < 0 || qq < 0 || rr >= rows || qq >= cols) continue;
      const kk = rr * cols + qq, a = alpha[kk];
      s += norm[kk] * a; w += a;
    }
    const k = r * cols + q;
    const blur = w > 0 ? s / w : norm[k];
    sharp[k] = clamp01(norm[k] + (norm[k] - blur) * cfg.sharpen);
  }

  const at = (q: number, r: number) => sharp[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, q))];
  const n = cfg.ramp.length - 1;
  const cells: Cell[] = [];
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    const k = r * cols + q;
    if (alpha[k] < cfg.alphaThreshold) continue;
    const gx = -at(q - 1, r - 1) - 2 * at(q - 1, r) - at(q - 1, r + 1) + at(q + 1, r - 1) + 2 * at(q + 1, r) + at(q + 1, r + 1);
    const gy = -at(q - 1, r - 1) - 2 * at(q, r - 1) - at(q + 1, r - 1) + at(q - 1, r + 1) + 2 * at(q, r + 1) + at(q + 1, r + 1);
    const edge = Math.min(1, Math.hypot(gx, gy) * 0.5);
    let v = (sharp[k] - 0.5) * cfg.contrast + 0.5 + edge * cfg.edgeStrength * 0.25;
    v = clamp01(v);
    v = cfg.floor + (1 - cfg.floor) * Math.pow(v, cfg.gamma);
    const ci = Math.max(1, Math.round(v * n));
    cells.push({ col: q, row: r, ci, b: v });
  }
  return { cells, cols, rows };
}
