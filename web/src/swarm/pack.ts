// Dry-stone packing: fills a solid letter with real box sizes, like a mason, so that nothing reads as a voxel grid.
// Everything is measured in cells of 6 cm. Every box size below is a whole number of cells, so boxes fit without overlap.

export const CELL = 0.06;
/** The page's own fonts (see fonts.css), one per script. */
export const FAMILY = '"Anek Latin Variable", "Anek Devanagari Variable", "Anek Tamil Variable", "Anek Telugu Variable"';

/** Box sizes in cells: length, width, height. One per product in the data; the box is as big as what is inside it. */
export const SIZES: Record<string, [number, number, number]> = {
  Lipstick: [3, 2, 2],
  'Wireless earbuds': [3, 3, 2],
  'Face wash': [4, 3, 2],
  Trimmer: [5, 3, 3],
  'Cotton T-shirt': [6, 5, 2],
  Kurta: [7, 5, 3],
  Pillow: [9, 7, 5],
};

/** A flat shape: `cells[y * width + x]` is 1 where the letter is solid. y = 0 is the bottom row. */
export interface Mask { width: number; height: number; cells: Uint8Array }

/** A place for one box: centre in metres (x from the left edge, y up, z backwards from the front face) and extents in cells. */
export interface Slot { size: number; x: number; y: number; z: number; w: number; h: number; d: number }

export interface PackOptions {
  depth: number;            // how deep the letter is, in cells
  stock: number[];          // how many boxes of each size are available
  solid?: boolean;          // fill the inside too (digits, stacks), or only the walls you can see (letters)
  seed?: number;
}

const WALL = 1, INSIDE = 2, USED = 3; // 0 = outside the letter

export function pack(mask: Mask, sizes: [number, number, number][], options: PackOptions): Slot[] {
  const { width: W, height: H } = mask;
  const D = options.depth;
  const stock = [...options.stock];
  let seed = (options.seed ?? 7) * 48271 + 11;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

  // A cell belongs to the wall if it is on the front, or within two cells of the outline.
  const grid = new Uint8Array(W * H * D);
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && mask.cells[y * W + x] === 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!solid(x, y)) continue;
    let edge = false;
    for (let j = -2; j <= 2 && !edge; j++) for (let i = -2; i <= 2; i++) if (!solid(x + i, y + j)) { edge = true; break; }
    for (let z = 0; z < D; z++) grid[(z * H + y) * W + x] = options.solid || edge || z < 2 ? WALL : INSIDE;
  }

  // Every way to turn every box.
  const turns = sizes.flatMap(([a, b, c], size) => {
    const seen = new Set<string>();
    return [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]
      .filter((t) => !seen.has(t.join()) && seen.add(t.join()))
      .map(([w, h, d]) => ({ size, w, h, d }));
  });
  const wanted = options.stock.map((n) => Math.max(1, n));

  const free = (x: number, y: number, z: number) =>
    x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < D && (grid[(z * H + y) * W + x] === WALL || grid[(z * H + y) * W + x] === INSIDE);
  const fits = (x: number, y: number, z: number, w: number, h: number, d: number) => {
    for (let k = 0; k < d; k++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!free(x + i, y + j, z + k)) return false;
    return true;
  };

  const slots: Slot[] = [];
  // Front to back, so the face is always complete.
  for (let z = 0; z < D; z++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (grid[(z * H + y) * W + x] !== WALL) continue;
    let run = 1; while (free(x + run, y, z)) run++;
    let rise = 1; while (free(x, y + rise, z)) rise++;

    let best: { size: number; x: number; y: number; w: number; h: number; d: number } | null = null;
    let bestScore = -Infinity;
    for (const t of turns) {
      if (stock[t.size] <= 0 || t.w > run + 8 || t.h > rise) continue;
      // Flush left, or flush with the right-hand edge so outlines stay crisp.
      for (const x0 of t.w <= run ? (t.w === run ? [x] : [x, x + run - t.w]) : [x + run - t.w]) {
        if (x0 > x || !fits(x0, y, z, t.w, t.h, t.d)) continue;
        // Never leave a one-cell sliver that no box can fill.
        const sliver = (run - (x0 + t.w - x) === 1 ? 1 : 0) + (rise - t.h === 1 ? 1 : 0);
        const face = t.w * t.h;
        const score = (stock[t.size] / wanted[t.size]) * 2.2 + Math.sqrt(face) * 0.32 - sliver * 3 - t.d * 0.06 + random() * 1.1;
        if (score > bestScore) { bestScore = score; best = { ...t, x: x0, y }; }
      }
    }
    if (!best) continue;
    for (let k = 0; k < best.d; k++) for (let j = 0; j < best.h; j++) for (let i = 0; i < best.w; i++)
      grid[((z + k) * H + best.y + j) * W + best.x + i] = USED;
    stock[best.size]--;
    slots.push({
      size: best.size, w: best.w, h: best.h, d: best.d,
      x: (best.x + best.w / 2) * CELL, y: (best.y + best.h / 2) * CELL, z: (z + best.d / 2) * CELL,
    });
  }
  return slots;
}

/** Draws text and reads it back as a mask. `height` is the height of the whole mask in cells. */
export function textMask(text: string, font: string, stretch: string, pixels: number, lineHeight = 1): Mask {
  const lines = text.split('\n');
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const S = 4; // draw at 4x, then a cell is solid if more than half of it is covered
  const style = () => { g.font = font.replace('SIZE', `${pixels * S}px`); g.fontStretch = stretch as CanvasFontStretch; g.textBaseline = 'alphabetic'; };
  style();
  const side = Math.ceil(pixels / 2);      // cells left free on both sides: every pixel is read back, so no more than the text needs
  canvas.width = (Math.ceil(Math.max(...lines.map((line) => g.measureText(line).width)) / S) + 2 * side) * S;
  canvas.height = Math.ceil(pixels * (lines.length * lineHeight + 1.2) * S);
  style();      // a new size makes the canvas forget it
  lines.forEach((line, i) => g.fillText(line, side * S, pixels * S * (1.1 + i * lineHeight)));
  const image = g.getImageData(0, 0, canvas.width, canvas.height).data;
  const cw = Math.floor(canvas.width / S), ch = Math.floor(canvas.height / S);
  const covered = new Uint8Array(cw * ch);
  let x0 = cw, x1 = 0, y0 = ch, y1 = 0;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    let sum = 0;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) sum += image[((y * S + j) * canvas.width + x * S + i) * 4 + 3];
    if (sum < 255 * S * S * 0.5) continue;
    covered[y * cw + x] = 1;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  // Round letters dip slightly below the line. Cut that off so every letter stands flat on the floor; keep true descenders.
  const baseline = Math.round(pixels * (1.1 + (lines.length - 1) * lineHeight)) - 1;
  if (y1 > baseline && y1 - baseline < pixels * 0.05) y1 = baseline;
  const width = x1 - x0 + 1, height = y1 - y0 + 1;
  const cells = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) cells[(height - 1 - y) * width + x] = covered[(y + y0) * cw + x + x0];
  return { width, height, cells };
}

/** Lines of text set as one block: every line is enlarged or reduced until it is exactly as wide as the others. Used on phones. */
export function justified(lines: string[], font: string, width: number, gap = 2): Mask {
  const rows = lines.map((line) => {
    let size = 60, row = textMask(line, font, 'normal', size);
    for (let k = 0; k < 4; k++) {
      const next = Math.max(20, Math.round((size * width) / row.width));
      if (next === size) break;
      size = next; row = textMask(line, font, 'normal', size);
    }
    return row;
  });
  const height = rows.reduce((h, r) => h + r.height, gap * (rows.length - 1)), cells = new Uint8Array(width * height);
  let y0 = height;
  for (const r of rows) {      // from the top line down
    y0 -= r.height;
    for (let y = 0; y < r.height; y++) for (let x = 0; x < Math.min(width, r.width); x++) cells[(y0 + y) * width + x] = r.cells[y * r.width + x];
    y0 -= gap;
  }
  return { width, height, cells };
}

/** The 24 ways a box can sit square to the room, as quaternions, each with the axis permutation it causes. */
const TURNS = (() => {
  const h = Math.SQRT1_2, out: { q: number[]; map: number[] }[] = [], seen = new Set<string>();
  const mul = (a: number[], b: number[]) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const spin = (q: number[], v: number[]) => { const [x, y, z, w] = q, [a, b, c] = v, tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
    return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx].map(Math.round); };
  const visit = (q: number[]) => {
    const cols = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => spin(q, v)), key = cols.join('|');
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ q, map: cols.map((c) => c.findIndex((x) => x !== 0)) });   // local axis i points along world axis map[i]
    visit(mul([h, 0, 0, h], q)); visit(mul([0, h, 0, h], q)); visit(mul([0, 0, h, h], q));
  };
  visit([0, 0, 0, 1]);
  return out;
})();

/** A rotation that makes a box of this size fill this slot. `random` picks which faces show. */
export function turnFor(size: [number, number, number], slot: Slot, random: () => number): number[] {
  const local = [size[0], size[2], size[1]], want = [slot.w, slot.h, slot.d];   // box x = length, y = height, z = width
  const fits = TURNS.filter((t) => local.every((v, i) => want[t.map[i]] === v));
  const q = fits[Math.floor(random() * fits.length)].q;
  // Nobody stacks boxes perfectly: a degree of twist, more around the vertical.
  const a = (random() - 0.5) * 0.02, b = (random() - 0.5) * 0.035, c = (random() - 0.5) * 0.012;
  const [x, y, z, w] = q, r = [a / 2, b / 2, c / 2];
  const o = [x + r[0] * w + r[1] * z - r[2] * y, y + r[1] * w + r[2] * x - r[0] * z, z + r[2] * w + r[0] * y - r[1] * x, w - r[0] * x - r[1] * y - r[2] * z];
  const n = Math.hypot(...o);
  return o.map((v) => v / n);
}
