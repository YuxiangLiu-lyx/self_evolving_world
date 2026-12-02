/*
 * Cinema art: the Ashen sheets already published under `presentation/ex9/assets/`, cropped,
 * chroma-keyed and (for the two newcomers) hue-shifted at display time. No image file is
 * added or changed; `presentation/cinema/provenance.json` records the mapping.
 */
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
};
const ROWS = {
  field: [0, 256, 512, 768, 1024, 1280, 1536],
  elder: [0, 249, 494, 751, 1006, 1251, 1536],
};
interface Shift {
  /** Hue range in degrees that is moved, and by how much. */
  from: number;
  to: number;
  by: number;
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
    if (h < shift.from || h > shift.to || s < 0.1) continue;
    h = (h + shift.by) % 360;
    const chroma = (1 - Math.abs(2 * l - 1)) * Math.min(1, s * 1.15),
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
    ground.width = ground.height = 627;
    const lift = ground.getContext('2d');
    if (lift) {
      lift.filter = 'brightness(1.25)';
      lift.drawImage(materials, 627, 0, 627, 627, 0, 0, 627, 627);
    }
    const water = document.createElement('canvas');
    water.width = water.height = 313;
    water
      .getContext('2d')
      ?.drawImage(details, 0, 940, 313, 313, 0, 0, 313, 313);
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
    return {
      tree: cell(trees, 4),
      rock: cell(details, 3),
      herb: cell(details, 6),
      ground,
      water,
      people,
    };
  })());
}

/** Draws a sprite with its foot at (x, y), `height` pixels tall. */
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
