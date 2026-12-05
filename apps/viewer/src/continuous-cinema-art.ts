/*
 * Cinema art: the Ashen sheets already published under `presentation/ex9/assets/`, cropped,
 * chroma-keyed and (for the two newcomers) hue-shifted at display time. No image file is
 * added or changed; `presentation/cinema/provenance.json` records the mapping.
 */
import { ART_PIXELS } from './continuous-cinema-data.js';

export interface CinemaSprite {
  image: HTMLCanvasElement;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Horizontal foot anchor inside the crop. */
  foot: number;
  /** Transparent margin baked around a prepared variant (see `variant`). */
  pad?: number;
}
export interface CinemaArt {
  tree: CinemaSprite;
  rock: CinemaSprite;
  herb: CinemaSprite;
  ground: HTMLCanvasElement;
  water: HTMLCanvasElement;
  /** Eight frames per person: front idle, front walk ×2, side, back idle, back walk ×2, side. */
  people: Record<string, CinemaSprite[]>;
}

/** Person colors, chosen to match each sprite's clothing. */
export const PERSON_COLORS: Readonly<Record<string, string>> = {
  lin: '#8fb6e0',
  moss: '#e57f50',
  sol: '#e5b53f',
  kai: '#4fb8a8',
  wren: '#e0607a',
  ivo: '#98c862',
  bram: '#b293f5',
  tova: '#f093c0',
  juno: '#5fae6e',
  tarn: '#b45f9c',
  edda: '#5b8fdc',
  rook: '#d4504f',
  pell: '#46c2d6',
  nia: '#9f78e6',
};
export const personColor = (id: string): string =>
  PERSON_COLORS[id] ?? '#d8d2c0';

/** Sprite sheet rows: [sheet, first row]. Rows of `field-people.png` and `elder.png`. */
const PEOPLE: Readonly<
  Record<string, { sheet: 'field' | 'elder'; row: number; shift?: Shift }>
> = {
  ivo: { sheet: 'field', row: 0 },
  lin: { sheet: 'field', row: 2 },
  moss: { sheet: 'field', row: 4 },
  kai: { sheet: 'elder', row: 0 },
  wren: { sheet: 'elder', row: 2 },
  sol: { sheet: 'elder', row: 4 },
  // Newcomers reuse a sheet with their clothing hue moved; skin, hair and leather keep theirs.
  bram: { sheet: 'field', row: 0, shift: { from: 45, to: 175, by: 175 } },
  tova: { sheet: 'field', row: 2, shift: { from: 185, to: 260, by: 145 } },
  // The showcase cast (ex27): the coat, tunic or shirt only, kept clear of skin and leather.
  juno: {
    sheet: 'elder',
    row: 4,
    shift: { from: 30, to: 60, by: 95, floor: 0.3, saturation: 0.4 },
  },
  tarn: { sheet: 'field', row: 0, shift: { from: 40, to: 175, by: 300 } },
  edda: {
    sheet: 'elder',
    row: 2,
    shift: { from: 320, to: 12, by: 200, floor: 0.25, saturation: 1 },
  },
  rook: {
    sheet: 'elder',
    row: 4,
    shift: { from: 30, to: 60, by: 320, floor: 0.3, saturation: 0.9 },
  },
  pell: { sheet: 'field', row: 0, shift: { from: 45, to: 175, by: 120 } },
  nia: {
    sheet: 'elder',
    row: 2,
    shift: { from: 320, to: 12, by: 280, floor: 0.25, saturation: 1 },
  },
};
const ROWS = {
  field: [0, 256, 512, 768, 1024, 1280, 1536],
  elder: [0, 249, 494, 751, 1006, 1251, 1536],
};
interface Shift {
  /** Hue range in degrees that is moved, and by how much; `from` above `to` wraps past 0. */
  from: number;
  to: number;
  by: number;
  /** Least saturation of a moved pixel (0.1). */
  floor?: number;
  /** Saturation factor of a moved pixel (1.15). */
  saturation?: number;
}
const BASE = './presentation/ex9/assets/';

async function sheet(file: string, keyed: boolean): Promise<HTMLCanvasElement> {
  const image = new Image();
  image.src = new URL(BASE + file, location.href).href;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  if (!c) throw new Error('Canvas is unavailable.');
  c.drawImage(image, 0, 0);
  if (keyed) {
    // The prop sheets use a magenta key.
    const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
    const d = pixels.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] ?? 0,
        g = d[i + 1] ?? 0,
        b = d[i + 2] ?? 0;
      if (r > 65 && b > 65 && g < Math.min(r, b) * 0.84) d[i + 3] = 0;
      else if (Math.min(r, b) > g) {
        // The key's purple rim becomes a neutral dark outline.
        const spill = Math.min(r, b) - g;
        d[i] = r - spill;
        d[i + 2] = b - spill;
      }
    }
    c.putImageData(pixels, 0, 0);
  }
  return canvas;
}

/** Trims transparent margins and finds the foot (mean column of the lowest rows). */
function crop(
  image: HTMLCanvasElement,
  x: number,
  y: number,
  width: number,
  height: number,
): CinemaSprite {
  const c = image.getContext('2d', { willReadFrequently: true });
  if (!c) throw new Error('Canvas is unavailable.');
  const pixels = c.getImageData(x, y, width, height).data;
  const alpha = (col: number, row: number) =>
    pixels[(row * width + col) * 4 + 3] ?? 0;
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++)
      if (alpha(col, row) > 120) {
        left = Math.min(left, col);
        right = Math.max(right, col);
        top = Math.min(top, row);
        bottom = Math.max(bottom, row);
      }
  if (right < left || bottom < top)
    throw new Error('Missing source sprite pixels.');
  let sum = 0,
    count = 0;
  for (
    let row = bottom - Math.round((bottom - top) * 0.06);
    row <= bottom;
    row++
  )
    for (let col = left; col <= right; col++)
      if (alpha(col, row) > 120) {
        sum += col;
        count++;
      }
  return {
    image,
    x: x + left,
    y: y + top,
    width: right - left + 1,
    height: bottom - top + 1,
    foot: (count ? sum / count : (left + right) / 2) - left,
  };
}

/** A copy of one band of a sheet with saturated pixels in a hue range rotated. */
function shifted(
  image: HTMLCanvasElement,
  top: number,
  bottom: number,
  shift: Shift,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  if (!c) throw new Error('Canvas is unavailable.');
  c.drawImage(
    image,
    0,
    top,
    image.width,
    bottom - top,
    0,
    top,
    image.width,
    bottom - top,
  );
  const pixels = c.getImageData(0, top, image.width, bottom - top);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    if ((d[i + 3] ?? 0) === 0) continue;
    const r = (d[i] ?? 0) / 255,
      g = (d[i + 1] ?? 0) / 255,
      b = (d[i + 2] ?? 0) / 255;
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b),
      l = (max + min) / 2,
      delta = max - min;
    if (delta < 0.05) continue;
    const s = delta / (1 - Math.abs(2 * l - 1));
    let h =
      max === r
        ? ((g - b) / delta) % 6
        : max === g
          ? (b - r) / delta + 2
          : (r - g) / delta + 4;
    h = (h * 60 + 360) % 360;
    const inside =
      shift.from <= shift.to
        ? h >= shift.from && h <= shift.to
        : h >= shift.from || h <= shift.to;
    if (!inside || s < (shift.floor ?? 0.1)) continue;
    h = (h + shift.by) % 360;
    const chroma =
        (1 - Math.abs(2 * l - 1)) * Math.min(1, s * (shift.saturation ?? 1.15)),
      x = chroma * (1 - Math.abs(((h / 60) % 2) - 1)),
      m = l - chroma / 2;
    const [rr, gg, bb] =
      h < 60
        ? [chroma, x, 0]
        : h < 120
          ? [x, chroma, 0]
          : h < 180
            ? [0, chroma, x]
            : h < 240
              ? [0, x, chroma]
              : h < 300
                ? [x, 0, chroma]
                : [chroma, 0, x];
    d[i] = Math.round((rr + m) * 255);
    d[i + 1] = Math.round((gg + m) * 255);
    d[i + 2] = Math.round((bb + m) * 255);
  }
  c.putImageData(pixels, 0, top);
  return canvas;
}

let loading: Promise<CinemaArt> | undefined;
export function loadCinemaArt(): Promise<CinemaArt> {
  return (loading ??= (async () => {
    const [trees, details, materials, field, elder] = await Promise.all([
      sheet('trees.png', true),
      sheet('details.png', true),
      sheet('materials.png', false),
      sheet('field-people.png', false),
      sheet('elder.png', false),
    ]);
    const cell = (image: HTMLCanvasElement, n: number) => {
      const x = Math.round((n % 4) * 313.5),
        y = Math.round(Math.floor(n / 4) * 313.5);
      return crop(
        image,
        x,
        y,
        Math.round(((n % 4) + 1) * 313.5) - x,
        Math.round((Math.floor(n / 4) + 1) * 313.5) - y,
      );
    };
    // The ground texture is lifted once here; the scene grades it per frame.
    const ground = document.createElement('canvas');
    ground.width = ground.height = GROUND;
    const lift = ground.getContext('2d');
    if (lift) {
      lift.filter = 'brightness(1.25)';
      lift.drawImage(seamless(materials, 627, 0, 627), 0, 0);
    }
    // Two world units of the water tile, on the art-pixel grid.
    const water = raster(
      { image: details, x: 0, y: 940, width: 313, height: 313, foot: 0 },
      2 * ART_PIXELS,
    ).image;
    const people: Record<string, CinemaSprite[]> = {};
    for (const [id, p] of Object.entries(PEOPLE)) {
      const rows = ROWS[p.sheet];
      const top = rows[p.row] ?? 0,
        bottom = rows[p.row + 2] ?? 1536;
      const base = p.sheet === 'field' ? field : elder;
      const image = p.shift ? shifted(base, top, bottom, p.shift) : base;
      people[id] = Array.from({ length: 8 }, (_, i) => {
        const row = p.row + Math.floor(i / 4),
          y = rows[row] ?? 0,
          end = rows[row + 1] ?? image.height;
        return crop(image, (i % 4) * 256, y, 256, end - y);
      });
    }
    const tree = cell(trees, 4);
    fillSpecks(tree);
    return {
      tree,
      rock: cell(details, 3),
      herb: cell(details, 6),
      ground,
      water,
      people,
    };
  })());
}

/** Restores contrast and a dark one-pixel outline on a strongly reduced raster. */
function outline(image: ImageData): void {
  const { width, height, data } = image;
  const solid = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    (data[(y * width + x) * 4 + 3] ?? 0) > 0;
  let sum = 0,
    count = 0;
  for (let i = 0; i < data.length; i += 4)
    if ((data[i + 3] ?? 0) > 0) {
      sum += ((data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0)) / 3;
      count++;
    }
  const mean = count ? sum / count : 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!solid(x, y)) continue;
      const edge =
        !solid(x - 1, y) ||
        !solid(x + 1, y) ||
        !solid(x, y - 1) ||
        !solid(x, y + 1);
      const i = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) {
        const v = mean + ((data[i + k] ?? 0) - mean) * 1.45;
        data[i + k] = Math.max(0, Math.min(255, v * (edge ? 0.42 : 1)));
      }
    }
}

/** Width of the ground tile once its edges are blended into each other. */
export const GROUND = 595;
/** A square of a sheet whose last columns and rows fade into its first, so it tiles unseen. */
function seamless(
  image: HTMLCanvasElement,
  x: number,
  y: number,
  size: number,
): HTMLCanvasElement {
  const c = image.getContext('2d', { willReadFrequently: true });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = GROUND;
  const o = canvas.getContext('2d');
  if (!c || !o) throw new Error('Canvas is unavailable.');
  const source = c.getImageData(x, y, size, size).data;
  const out = o.createImageData(GROUND, GROUND);
  const band = size - GROUND;
  const at = (u: number, v: number, k: number) =>
    source[(v * size + u) * 4 + k] ?? 0;
  for (let v = 0; v < GROUND; v++)
    for (let u = 0; u < GROUND; u++)
      for (let k = 0; k < 4; k++) {
        const fu = Math.min(1, u / band),
          fv = Math.min(1, v / band);
        const row = (w: number) =>
          fu < 1
            ? at(u + GROUND, w, k) * (1 - fu) + at(u, w, k) * fu
            : at(u, w, k);
        out.data[(v * GROUND + u) * 4 + k] =
          fv < 1 ? row(v + GROUND) * (1 - fv) + row(v) * fv : row(v);
      }
  o.putImageData(out, 0, 0);
  return canvas;
}

/** Pale background left in the forks of the tree sprite becomes bark-dark. */
function fillSpecks(s: CinemaSprite): void {
  const c = s.image.getContext('2d', { willReadFrequently: true });
  if (!c) return;
  const pixels = c.getImageData(s.x, s.y, s.width, s.height);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] ?? 0,
      g = d[i + 1] ?? 0,
      b = d[i + 2] ?? 0;
    if (
      (d[i + 3] ?? 0) > 0 &&
      Math.min(r, g, b) > 95 &&
      Math.max(r, g, b) - Math.min(r, g, b) < 58
    ) {
      d[i] = 46;
      d[i + 1] = 34;
      d[i + 2] = 24;
    }
  }
  c.putImageData(pixels, s.x, s.y);
}

const rasters = new WeakMap<CinemaSprite, Map<number, CinemaSprite>>();
/**
 * A pixel-art prop resampled once to `height` art pixels by averaging the source area under
 * each art pixel, with hard edges. The sheets' own pixels differ from prop to prop; after
 * this every prop lies on the same grid and is only ever enlarged by whole numbers.
 */
export function raster(s: CinemaSprite, height: number): CinemaSprite {
  const sizes = rasters.get(s) ?? new Map<number, CinemaSprite>();
  rasters.set(s, sizes);
  const cached = sizes.get(height);
  if (cached) return cached;
  const ratio = s.height / height;
  const width = Math.max(1, Math.round(s.width / ratio));
  const source = s.image
    .getContext('2d', { willReadFrequently: true })
    ?.getImageData(s.x, s.y, s.width, s.height).data;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d');
  if (!c || !source) throw new Error('Canvas is unavailable.');
  const out = c.createImageData(width, height);
  const stepX = s.width / width;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      let alpha = 0,
        count = 0;
      for (
        let v = Math.floor(y * ratio);
        v < Math.max(Math.floor(y * ratio) + 1, Math.floor((y + 1) * ratio));
        v++
      )
        for (
          let u = Math.floor(x * stepX);
          u < Math.max(Math.floor(x * stepX) + 1, Math.floor((x + 1) * stepX));
          u++
        ) {
          const i = (v * s.width + u) * 4,
            a = (source[i + 3] ?? 0) / 255;
          for (let k = 0; k < 3; k++)
            sum[k] = (sum[k] ?? 0) + (source[i + k] ?? 0) * a;
          alpha += a;
          count++;
        }
      const i = (y * width + x) * 4;
      for (let k = 0; k < 3; k++)
        out.data[i + k] = alpha ? Math.round((sum[k] ?? 0) / alpha) : 0;
      out.data[i + 3] = alpha / count >= 0.5 ? 255 : 0;
    }
  // Averaging many source pixels washes out a small prop's outline and contrast.
  if (ratio > 2.5) outline(out);
  c.putImageData(out, 0, 0);
  const made = {
    image: canvas,
    x: 0,
    y: 0,
    width,
    height,
    foot: s.foot / ratio,
  };
  sizes.set(height, made);
  return made;
}

/**
 * Draws a rastered prop with its foot at (x, y) in CSS pixels: every art pixel is `block`
 * whole device pixels, on whole device positions and without smoothing. Sway moves the
 * upper rows sideways by whole art pixels instead of rotating the grid.
 */
export function drawPixels(
  c: CanvasRenderingContext2D,
  s: CinemaSprite,
  x: number,
  y: number,
  block: number,
  dpr: number,
  flip: boolean,
  lean = 0,
): void {
  const foot = Math.round(flip ? s.width - s.foot : s.foot);
  const left = Math.round(x * dpr) - foot * block,
    top = Math.round(y * dpr) - s.height * block;
  const bands = lean ? 4 : 1;
  c.save();
  c.imageSmoothingEnabled = false;
  for (let i = 0; i < bands; i++) {
    const from = Math.round((s.height * i) / bands),
      rows = Math.round((s.height * (i + 1)) / bands) - from;
    const shift = Math.round(lean * (1 - (i + 0.5) / bands)) * block;
    c.setTransform(
      flip ? -1 : 1,
      0,
      0,
      1,
      flip ? left + shift + s.width * block : left + shift,
      top + from * block,
    );
    c.drawImage(
      s.image,
      0,
      from,
      s.width,
      rows,
      0,
      0,
      s.width * block,
      rows * block,
    );
  }
  c.restore();
}

/** Draws a painted sprite with its foot at (x, y), `height` pixels tall. */
export function drawSprite(
  c: CanvasRenderingContext2D,
  s: CinemaSprite,
  x: number,
  y: number,
  height: number,
  flip = false,
): void {
  const pad = s.pad ?? 0;
  const scale = height / (s.height - 2 * pad);
  c.save();
  c.translate(x, y);
  if (flip) c.scale(-1, 1);
  c.drawImage(
    s.image,
    s.x,
    s.y,
    s.width,
    s.height,
    -s.foot * scale,
    -height - pad * scale,
    s.width * scale,
    s.height * scale,
  );
  c.restore();
}

let serial = 0;
const ids = new WeakMap<CinemaSprite, number>();
const variants = new Map<string, CinemaSprite>();
/**
 * A cached copy of a sprite with a canvas filter and an optional soft glow baked in, so
 * frames never run filters or blurs. `glow` is the blur radius in source pixels.
 */
export function variant(
  s: CinemaSprite,
  filter: string,
  glow = 0,
  glowColor = 'transparent',
): CinemaSprite {
  let id = ids.get(s);
  if (id === undefined) {
    id = ++serial;
    ids.set(s, id);
  }
  const key = `${String(id)}|${filter}|${String(glow)}|${glowColor}`;
  const cached = variants.get(key);
  if (cached) return cached;
  const pad = Math.ceil(glow * 2);
  const canvas = document.createElement('canvas');
  canvas.width = s.width + pad * 2;
  canvas.height = s.height + pad * 2;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas is unavailable.');
  c.filter = filter;
  if (glow) {
    c.shadowColor = glowColor;
    c.shadowBlur = glow;
  }
  c.drawImage(
    s.image,
    s.x,
    s.y,
    s.width,
    s.height,
    pad,
    pad,
    s.width,
    s.height,
  );
  const made = {
    image: canvas,
    x: 0,
    y: 0,
    width: canvas.width,
    height: canvas.height,
    foot: s.foot + pad,
    pad,
  };
  variants.set(key, made);
  return made;
}
