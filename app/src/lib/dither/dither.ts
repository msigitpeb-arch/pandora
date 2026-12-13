export const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
] as const;

export function hash2d(x: number, y: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export function valueNoise2d(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi);
  const b = hash2d(xi + 1, yi);
  const c = hash2d(xi, yi + 1);
  const d = hash2d(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fieldCellAlpha(x: number, y: number, grid = 6): number {
  const n =
    0.55 * valueNoise2d(x / 210, y / 210) +
    0.3 * valueNoise2d(x / 70 + 7, y / 70 + 3) +
    0.15 * hash2d(x, y);
  const dens = Math.min(1, Math.max(0, (n - 0.5) / 0.3));
  const row = Math.floor(y / grid) % 4;
  const col = Math.floor(x / grid) % 4;
  const threshold = (BAYER_4X4[row][col] + 0.5) / 16;
  if (dens <= threshold) return 0;
  return Number((0.2 + 0.34 * dens).toFixed(3));
}

export function paintDotField(canvas: HTMLCanvasElement): void {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const g = 6;
  ctx.clearRect(0, 0, w, h);
  for (let y = 0; y < h; y += g) {
    for (let x = 0; x < w; x += g) {
      const alpha = fieldCellAlpha(x, y, g);
      if (alpha <= 0) continue;
      ctx.fillStyle = `rgba(237,235,229,${alpha})`;
      ctx.fillRect(x, y, 1.6, 1.6);
    }
  }
}

export function paintDitherTitle(
  canvas: HTMLCanvasElement,
  lines: string[],
  center: boolean
): void {
  const w = canvas.width;
  const h = canvas.height;
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const o = off.getContext('2d');
  const ctx = canvas.getContext('2d');
  if (!o || !ctx || lines.length === 0) return;

  const size = Math.floor((h / lines.length) * 0.84);
  o.font = `700 ${size}px Geist, system-ui, sans-serif`;
  o.letterSpacing = `-${Math.round(size * 0.06)}px`;
  o.textAlign = center ? 'center' : 'left';
  o.textBaseline = 'middle';
  o.fillStyle = '#fff';
  lines.forEach((t, i) => o.fillText(t, center ? w / 2 : 0, ((i + 0.5) * h) / lines.length));

  const data = o.getImageData(0, 0, w, h).data;
  const px = 3;
  ctx.clearRect(0, 0, w, h);
  for (let y = 0; y < h - 1; y += px) {
    for (let x = 0; x < w - 1; x += px) {
      const a = data[((y + 1) * w + x + 1) * 4 + 3] / 255;
      if (a < 0.3) continue;
      const alpha = a < 0.7 ? 0.55 : 0.85 + 0.15 * hash2d(x, y);
      ctx.fillStyle = `rgba(237,235,229,${alpha.toFixed(3)})`;
      ctx.fillRect(x, y, 2.6, 2.6);
    }
  }
}
