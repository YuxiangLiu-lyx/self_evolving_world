import type {
  V7Object,
  V7Point,
  V7World,
} from '@self-evolving-world/world-core';
import {
  drawPixels,
  drawSprite,
  GROUND,
  personColor,
  raster,
  variant,
} from './continuous-cinema-art.js';
import { ART_PIXELS, blockSize } from './continuous-cinema-data.js';
import type { CinemaArt } from './continuous-cinema-art.js';

/*
 * Cinema scene renderer: a forest camp drawn from one verified world. Terrain, objects and
 * people come from the world; lighting, rain and sway follow its recorded climate. Nothing
 * is drawn that the world does not hold (no fire, lantern or bench).
 */
export interface CinemaView {
  /** World point at the center of the canvas. */
  x: number;
  y: number;
  /** CSS pixels per world unit. */
  scale: number;
}
export interface CinemaPerson {
  id: string;
  name: string;
  point: V7Point;
  facing: V7Point;
  moving: boolean;
  stride: number;
}
export interface CinemaFrame {
  world: V7World;
  people: CinemaPerson[];
  climate: { daylight: number; rain: number; wind: number; season: string };
  /** The person speaking or thinking: ringed and lifted. */
  speaker: string | null;
  /** The person a card is about: ringed and lifted. */
  highlight: string | null;
  /** People recorded as hearing the words: thin rings. */
  listeners: readonly string[];
  focus: readonly string[];
  /** Seconds since the page started, for rain and sway only. */
  time: number;
  /** Show name tags (hidden on title, goal and source cards). */
  names: boolean;
  /** Pixels at the bottom kept clear of tags and rings while subtitles are shown. */
  reserve: number;
  /** Spoken words: everyone but the speaker is dimmed. */
  quiet: boolean;
  /** A private view: the scene darkens and a dashed line joins this screen point to the speaker. */
  leader: V7Point | null;
}

const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
};
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const TINT: Readonly<Record<string, [number, number, number, number]>> = {
  f: [16, 40, 20, 110],
  '.': [150, 150, 90, 22],
  ':': [138, 130, 100, 120],
  ',': [44, 88, 76, 115],
  '~': [34, 74, 86, 255],
  '=': [44, 84, 92, 255],
};
const WATER = new Set(['~', '=']);
const tints = new WeakMap<V7World['terrain'], HTMLCanvasElement>();
/** One pixel per tile; drawn scaled with smoothing so terrain kinds blend at their edges. */
function tintMap(world: V7World): HTMLCanvasElement {
  const cached = tints.get(world.terrain);
  if (cached) return cached;
  const { width, height } = world.config;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas is unavailable.');
  const pixels = c.createImageData(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = TINT[world.terrain[y]?.[x] ?? '.'] ?? [0, 0, 0, 0];
      const i = (y * width + x) * 4;
      pixels.data[i] = r;
      pixels.data[i + 1] = g;
      pixels.data[i + 2] = b;
      pixels.data[i + 3] = a;
    }
  c.putImageData(pixels, 0, 0);
  tints.set(world.terrain, canvas);
  return canvas;
}
const patterns = new WeakMap<
  CanvasRenderingContext2D,
  { ground: CanvasPattern; water: CanvasPattern }
>();

const resourceOf = (o: V7Object): string =>
  typeof o.data.resource === 'string' ? o.data.resource : '';
const FRUIT = /berr|plum|apple|nut|acorn|hazel|walnut/;
const FUNGI = /mushroom|fungi/;
const FLAT_PLANT = /clay|sand/;
const FLAT = new Set([
  'fiber-mat',
  'cultivation-plot',
  'seed-sowing-patch',
  'placed-loose-material',
  'groove-drawing',
]);

interface Drawable {
  y: number;
  draw: () => void;
}
interface Tag {
  x: number;
  y: number;
  text: string;
  color: string;
  kind: 'name' | 'speaker' | 'sign';
}
interface Hole {
  x: number;
  y: number;
  rx: number;
  ry: number;
  /** World y of the feet (or the mat's centre). */
  foot: number;
}

export function drawCinema(
  canvas: HTMLCanvasElement,
  art: CinemaArt,
  frame: CinemaFrame,
  view: CinemaView,
): void {
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas is unavailable.');
  const dpr = canvas.width / Math.max(1, canvas.clientWidth);
  const W = canvas.width / dpr,
    H = canvas.height / dpr;
  const { world, climate, time } = frame;
  const s = view.scale;
  const sx = (x: number) => (x - view.x) * s + W / 2;
  const sy = (y: number) => (y - view.y) * s + H / 2;
  const wind = climate.wind;
  /** Sway in whole art pixels at the top of a prop. */
  const sway = (seed: number, amount: number) =>
    Math.round(
      amount * (0.25 + wind) * Math.sin(time * (1.1 + seed) + seed * 9),
    );
  const night = 1 - smooth(0.02, 0.42, climate.daylight);
  // Sprite variants are cached per tenth of night, so frames never run filters.
  const step = Math.round(night * 10) / 10;
  const autumn = climate.season === 'autumn';
  // Device pixels per art pixel: one whole number for every pixel-art prop in the frame.
  const block = blockSize(s, dpr);

  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.imageSmoothingEnabled = true;
  c.fillStyle = '#0d140e';
  c.fillRect(0, 0, W, H);

  // Ground, in world units.
  const x0 = view.x - W / 2 / s,
    y0 = view.y - H / 2 / s,
    x1 = view.x + W / 2 / s,
    y1 = view.y + H / 2 / s;
  const { width: ww, height: wh } = world.config;
  c.save();
  c.setTransform(
    dpr * s,
    0,
    0,
    dpr * s,
    dpr * (W / 2 - view.x * s),
    dpr * (H / 2 - view.y * s),
  );
  let fills = patterns.get(c);
  if (!fills) {
    const ground = c.createPattern(art.ground, 'repeat');
    const water = c.createPattern(art.water, 'repeat');
    if (ground && water) {
      ground.setTransform(new DOMMatrix([6 / GROUND, 0, 0, 6 / GROUND, 0, 0]));
      fills = { ground, water };
      patterns.set(c, fills);
    }
  }
  if (fills) {
    c.fillStyle = fills.ground;
    c.fillRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
  }
  c.drawImage(tintMap(world), 0, 0, ww, wh);
  const gx0 = Math.max(0, Math.floor(x0)),
    gy0 = Math.max(0, Math.floor(y0)),
    gx1 = Math.min(ww, Math.ceil(x1)),
    gy1 = Math.min(wh, Math.ceil(y1));
  const water = (x: number, y: number) =>
    WATER.has(world.terrain[y]?.[x] ?? '');
  if (fills) {
    // Texture inside the recorded water only, in device pixels; its edges keep the smooth blend.
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = false;
    fills.water.setTransform(
      new DOMMatrix([
        block,
        0,
        0,
        block,
        Math.round(sx(0) * dpr),
        Math.round(sy(0) * dpr),
      ]),
    );
    c.globalAlpha = 0.3;
    c.fillStyle = fills.water;
    c.beginPath();
    for (let y = gy0; y < gy1; y++)
      for (let x = gx0; x < gx1; x++)
        if (
          water(x, y) &&
          water(x - 1, y) &&
          water(x + 1, y) &&
          water(x, y - 1) &&
          water(x, y + 1)
        ) {
          const left = Math.round(sx(x) * dpr),
            top = Math.round(sy(y) * dpr);
          c.rect(
            left,
            top,
            Math.round(sx(x + 1) * dpr) - left,
            Math.round(sy(y + 1) * dpr) - top,
          );
        }
    c.fill();
    c.restore();
  }
  for (let y = gy0; y < gy1; y++)
    for (let x = gx0; x < gx1; x++) {
      if (!water(x, y)) continue;
      const seed = hash(`${String(x)},${String(y)}`);
      if (seed > 0.4) continue;
      const phase = (time * 0.25 + seed * 7) % 1;
      c.strokeStyle = `rgba(200, 220, 215, ${String(0.12 * Math.sin(phase * Math.PI))})`;
      c.lineWidth = 0.02;
      c.beginPath();
      const rx = x + 0.15 + hash(`${String(y)}:${String(x)}`) * 0.5,
        ry = y + 0.2 + seed * 1.5;
      c.moveTo(rx, ry);
      c.lineTo(rx + 0.2 + seed * 0.3, ry - 0.02);
      c.stroke();
    }
  // Beyond the recorded world: the ground fades to dark.
  c.fillStyle = 'rgba(6, 9, 8, 0.72)';
  if (x0 < 0) c.fillRect(x0 - 1, y0 - 1, -x0 + 1, y1 - y0 + 2);
  if (x1 > ww) c.fillRect(ww, y0 - 1, x1 - ww + 1, y1 - y0 + 2);
  if (y0 < 0)
    c.fillRect(
      Math.max(0, x0),
      y0 - 1,
      Math.min(ww, x1) - Math.max(0, x0),
      -y0 + 1,
    );
  if (y1 > wh)
    c.fillRect(
      Math.max(0, x0),
      wh,
      Math.min(ww, x1) - Math.max(0, x0),
      y1 - wh + 1,
    );
  if (autumn) {
    // Autumn colours the ground and foliage only; people keep their own colours.
    c.globalCompositeOperation = 'soft-light';
    c.fillStyle = 'rgba(205, 128, 50, 0.4)';
    c.fillRect(0, 0, ww, wh);
    c.globalCompositeOperation = 'source-over';
  }
  // Flat objects lie on the ground.
  const flats: V7Object[] = [];
  for (const o of world.objects) {
    const { x, y } = o.spatial;
    if (x < x0 - 2 || x > x1 + 2 || y < y0 - 2 || y > y1 + 2) continue;
    if (FLAT.has(o.kind)) {
      flats.push(o);
    } else if (o.kind === 'plant' && FLAT_PLANT.test(resourceOf(o)))
      patch(c, o, 0.32);
    else if (o.kind === 'plant' && /fish/.test(resourceOf(o)))
      ripple(c, o, time);
  }
  c.restore();

  for (const o of flats)
    blocky(
      c,
      o,
      'flat',
      sx(o.spatial.x),
      sy(o.spatial.y),
      0.9,
      block,
      dpr,
      (g, u, v) => {
        if (o.kind === 'fiber-mat') {
          mat(g, o, u, v);
          return;
        }
        const k = ART_PIXELS;
        g.setTransform(k, 0, 0, k, u - o.spatial.x * k, v - o.spatial.y * k);
        flat(g, o);
      },
    );

  // Depth-sorted upright things and people.
  const drawables: Drawable[] = [];
  const tags: Tag[] = [];
  const focus = frame.people.filter((p) => frame.focus.includes(p.id));
  // Where a canopy covers a person or the mat, it is cut away softly so nothing hides them.
  const keys: Hole[] = [
    ...frame.people.map((p) => ({
      x: sx(p.point.x),
      y: sy(p.point.y) - 0.72 * s,
      rx: 0.26 * s,
      ry: 0.84 * s,
      foot: p.point.y,
    })),
    ...flats
      .filter((o) => o.kind === 'fiber-mat')
      .map((o) => ({
        x: sx(o.spatial.x),
        y: sy(o.spatial.y),
        rx: 0.5 * s,
        ry: 0.42 * s,
        foot: o.spatial.y,
      })),
  ];
  const holesIn = (x: number, y: number, w: number, h: number, foot: number) =>
    keys.filter(
      (k) =>
        k.foot < foot &&
        Math.abs(k.x - x) < w / 2 + k.rx &&
        k.y + k.ry > y - h &&
        k.y - k.ry < y - h * 0.08,
    );
  const visible = (x: number, y: number, h: number) =>
    sx(x) > -h && sx(x) < W + h && sy(y) > -20 && sy(y) - h < H + 20;
  /** Art pixels for a height in world units, and that height on screen. */
  const tall = (units: number) => Math.max(1, Math.round(units * ART_PIXELS));
  const shown = (pixels: number) => (pixels * block) / dpr;
  const herb = (pixels: number) =>
    variant(
      raster(art.herb, pixels),
      `brightness(${(0.74 - 0.08 * step).toFixed(2)}) saturate(0.85)${autumn ? ' sepia(0.35)' : ''}`,
    );
  const tree = (pixels: number) =>
    autumn
      ? variant(
          raster(art.tree, pixels),
          'sepia(0.42) saturate(1.25) hue-rotate(-12deg)',
        )
      : raster(art.tree, pixels);
  for (const o of world.objects) {
    const { x, y } = o.spatial;
    const radius =
      o.spatial.shape.kind === 'circle' ? o.spatial.shape.radius : 0.4;
    const seed = hash(o.id);
    if (o.kind === 'tree') {
      // Three sizes per recorded radius, each rastered once on the shared grid.
      const pixels = tall(
        (2.2 + radius * 1.1) * (0.93 + Math.floor(seed * 3) * 0.07),
      );
      const h = shown(pixels);
      if (!visible(x, y, h)) continue;
      const tx = sx(x),
        ty = sy(y);
      const holes = holesIn(tx, ty, h * 0.95, h, y);
      const paint = (g: CanvasRenderingContext2D) => {
        shadow(g, tx, ty, radius * 1.6 * s, 0.35);
        drawPixels(
          g,
          tree(pixels),
          tx,
          ty,
          block,
          dpr,
          seed > 0.5,
          sway(seed, 1.6),
        );
      };
      drawables.push({
        y,
        draw: () => {
          if (holes.length)
            cutout(
              c,
              dpr,
              { x: tx - h * 0.7, y: ty - h * 1.05, w: h * 1.4, h: h * 1.25 },
              paint,
              holes,
              { x: Math.round(tx * dpr), y: Math.round(ty * dpr), block },
            );
          else {
            c.save();
            paint(c);
            c.restore();
          }
        },
      });
    } else if (o.kind === 'plant') {
      const resource = resourceOf(o);
      if (FLAT_PLANT.test(resource) || /fish/.test(resource)) continue;
      const pixels = tall(0.36 + radius * 0.38);
      const h = shown(pixels);
      if (!visible(x, y, h)) continue;
      drawables.push({
        y,
        draw: () => {
          if (FUNGI.test(resource)) {
            mushrooms(c, sx(x), sy(y), s, o.visual.color, seed);
            return;
          }
          drawPixels(
            c,
            herb(pixels),
            sx(x),
            sy(y),
            block,
            dpr,
            seed > 0.5,
            sway(seed, 1),
          );
          if (!FRUIT.test(resource)) return;
          // Fruit in the plant's recorded color with a dark rim, on the same grid.
          c.save();
          c.setTransform(1, 0, 0, 1, 0, 0);
          const px = Math.round(sx(x) * dpr),
            py = Math.round(sy(y) * dpr);
          for (let n = 0; n < 5; n++) {
            const fx = Math.round(
                (hash(`${String(n)}x${o.id}`) - 0.5) * pixels * 0.55,
              ),
              fy = Math.round(
                pixels * (0.25 + hash(`${String(n)}${o.id}`) * 0.5),
              );
            c.fillStyle = 'rgba(0, 0, 0, 0.45)';
            c.fillRect(
              px + (fx - 1) * block,
              py - (fy + 1) * block,
              4 * block,
              4 * block,
            );
            c.fillStyle = o.visual.color;
            c.fillRect(px + fx * block, py - fy * block, 2 * block, 2 * block);
          }
          c.restore();
        },
      });
    } else if (o.kind === 'rock') {
      const pixels = tall(0.3 + radius * 0.6);
      if (!visible(x, y, shown(pixels))) continue;
      drawables.push({
        y,
        draw: () => {
          drawPixels(
            c,
            raster(art.rock, pixels),
            sx(x),
            sy(y),
            block,
            dpr,
            seed > 0.5,
          );
        },
      });
    } else if (o.visual.component === 'sign') {
      const h = 0.72 * s;
      if (!visible(x, y, h)) continue;
      const hides = holesIn(sx(x), sy(y), 0.4 * s, h, y + 0.02).length > 0;
      // A sign at someone's feet stands just behind them.
      drawables.push({
        y: y - 0.01,
        draw: () => {
          c.save();
          c.globalAlpha = hides ? 0.35 : 1;
          blocky(c, o, 'sign', sx(x), sy(y), 1, block, dpr, (g, u, v) => {
            sign(g, o, u, v, ART_PIXELS, 0.72 * ART_PIXELS);
          });
          c.restore();
        },
      });
      // Name signs show their recorded name; invitations are read as spoken words.
      if (o.kind === 'name' && s > 55)
        tags.push({
          x: sx(x),
          y: sy(y) + 14,
          text: o.visual.label,
          color: '#eadfba',
          kind: 'sign',
        });
    } else if (o.kind === 'animal') {
      if (!visible(x, y, s)) continue;
      drawables.push({
        y,
        draw: () => {
          // Four breathing poses, drawn on the shared grid.
          const pose = Math.floor(time * 1.5 + seed * 4) % 4;
          shadow(c, sx(x), sy(y), 0.3 * s, 0.3);
          blocky(
            c,
            o,
            `pose${String(pose)}`,
            sx(x),
            sy(y),
            1.2,
            block,
            dpr,
            (g, u, v) => {
              animal(g, u, v, ART_PIXELS, o, seed, pose * 1.3);
            },
          );
        },
      });
    } else if (o.kind === 'cave') {
      if (!visible(x, y, 3 * s)) continue;
      drawables.push({
        y: y + 1,
        draw: () => {
          cave(c, art, o, sx, sy, s, block, dpr);
        },
      });
    } else if (o.kind === 'branch-screen') {
      if (!visible(x, y, s)) continue;
      drawables.push({
        y,
        draw: () => {
          blocky(c, o, 'screen', sx(x), sy(y), 1.4, block, dpr, (g, u, v) => {
            screen(
              g,
              o,
              (wx) => u + (wx - x) * ART_PIXELS,
              (wy) => v + (wy - y) * ART_PIXELS,
              ART_PIXELS,
              0,
              wind,
            );
          });
        },
      });
    } else if (o.kind === 'ventilated-food-rack') {
      if (!visible(x, y, s)) continue;
      drawables.push({
        y,
        draw: () => {
          blocky(c, o, 'rack', sx(x), sy(y), 1, block, dpr, (g, u, v) => {
            rack(g, o, u, v, ART_PIXELS);
          });
        },
      });
    } else if (!FLAT.has(o.kind) && visible(x, y, s)) {
      drawables.push({
        y,
        draw: () => {
          c.fillStyle = o.visual.color;
          c.strokeStyle = o.visual.accent;
          c.lineWidth = 1.5;
          c.beginPath();
          c.ellipse(
            sx(x),
            sy(y),
            radius * s,
            radius * s * 0.5,
            0,
            0,
            Math.PI * 2,
          );
          c.fill();
          c.stroke();
        },
      });
    }
  }
  const floor = H - frame.reserve;
  for (const p of frame.people) {
    const { x, y } = p.point;
    if (!visible(x, y, 2 * s)) continue;
    const subject = p.id === frame.speaker || p.id === frame.highlight;
    const ring = subject
      ? 'subject'
      : frame.listeners.includes(p.id) && sy(y) < floor
        ? 'listener'
        : 'none';
    const look =
      frame.quiet && !subject
        ? 'dim'
        : subject
          ? `brightness(${(1 + 0.32 * step).toFixed(2)})`
          : `brightness(${(1 + 0.14 * step).toFixed(2)})`;
    drawables.push({
      y,
      draw: () => {
        person(c, art, p, sx(x), sy(y), s, ring, look, time);
      },
    });
    // A label needs a person: none for someone almost wholly below the frame.
    if (frame.names && sy(y) - 0.75 * s < H)
      tags.push({
        x: sx(x),
        y: sy(y) - 1.5 * s - labelSize(s, H),
        text: p.name,
        color: personColor(p.id),
        kind: p.id === frame.speaker ? 'speaker' : 'name',
      });
  }
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.draw();

  const around = focus.length ? focus : frame.people;
  const cx = around.length
    ? around.reduce((a, p) => a + sx(p.point.x), 0) / around.length
    : W / 2;
  const cy = around.length
    ? around.reduce((a, p) => a + sy(p.point.y), 0) / around.length - s * 0.7
    : H / 2;
  light(c, W, H, climate, night, cx, cy, !!frame.leader);
  rain(c, W, H, climate, time);
  const speaker = frame.people.find((p) => p.id === frame.speaker);
  if (frame.leader && speaker) {
    c.save();
    c.strokeStyle = 'rgba(214, 198, 255, 0.75)';
    c.lineWidth = 2;
    c.setLineDash([7, 6]);
    c.beginPath();
    c.moveTo(frame.leader.x, frame.leader.y);
    c.lineTo(sx(speaker.point.x) - 0.2 * s, sy(speaker.point.y) - 1.25 * s);
    c.stroke();
    c.restore();
  }
  // Tags inside the frame and above the subtitles; the speaker's last, on top.
  const placed = tags
    .filter((t) => t.y < floor)
    .sort(
      (a, b) => Number(a.kind === 'speaker') - Number(b.kind === 'speaker'),
    );
  const people = placed.filter((t) => t.kind !== 'sign');
  for (const t of placed) {
    // A private view's panel covers the left: a sign label half under it is left out.
    if (t.kind === 'sign' && frame.leader && t.x < frame.leader.x + 110)
      continue;
    if (
      t.kind === 'sign' &&
      people.some((p) => Math.abs(p.x - t.x) < 110 && Math.abs(p.y - t.y) < 26)
    )
      continue;
    tag(c, t, s, W, H);
  }
}

const drawn = new Map<string, HTMLCanvasElement>();
/**
 * A small recorded object drawn once at one pixel per art pixel with hard edges, then
 * enlarged like every other prop. `paint` gets its foot point on the small canvas.
 */
function blocky(
  c: CanvasRenderingContext2D,
  o: V7Object,
  pose: string,
  x: number,
  y: number,
  reach: number,
  block: number,
  dpr: number,
  paint: (g: CanvasRenderingContext2D, u: number, v: number) => void,
): void {
  const half = Math.ceil(reach * ART_PIXELS);
  const key = `${o.id}|${o.visual.state}|${o.visual.color}|${pose}`;
  let image = drawn.get(key);
  if (!image) {
    image = document.createElement('canvas');
    image.width = image.height = 2 * half;
    const g = image.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    paint(g, half, Math.round(half * 1.5));
    const pixels = g.getImageData(0, 0, 2 * half, 2 * half);
    for (let i = 3; i < pixels.data.length; i += 4)
      pixels.data[i] = (pixels.data[i] ?? 0) >= 110 ? 255 : 0;
    g.putImageData(pixels, 0, 0);
    drawn.set(key, image);
  }
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingEnabled = false;
  c.drawImage(
    image,
    Math.round(x * dpr) - half * block,
    Math.round(y * dpr) - Math.round(half * 1.5) * block,
    2 * half * block,
    2 * half * block,
  );
  c.restore();
}

let scratch: HTMLCanvasElement | undefined;
/** Paints into a scratch layer, cuts soft holes, then copies the box back. */
function cutout(
  c: CanvasRenderingContext2D,
  dpr: number,
  box: { x: number; y: number; w: number; h: number },
  paint: (g: CanvasRenderingContext2D) => void,
  holes: readonly Hole[],
  grid: { x: number; y: number; block: number },
): void {
  const W = c.canvas.width,
    H = c.canvas.height;
  scratch ??= document.createElement('canvas');
  if (scratch.width !== W || scratch.height !== H) {
    scratch.width = W;
    scratch.height = H;
  }
  const g = scratch.getContext('2d');
  if (!g) return;
  const bx = Math.max(0, Math.floor(box.x * dpr)),
    by = Math.max(0, Math.floor(box.y * dpr)),
    bw = Math.min(W, Math.ceil((box.x + box.w) * dpr)) - bx,
    bh = Math.min(H, Math.ceil((box.y + box.h) * dpr)) - by;
  if (bw <= 0 || bh <= 0) return;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(bx, by, bw, bh);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.save();
  paint(g);
  g.restore();
  // The opening follows the prop's own pixel grid: a clear core and two stepped rims.
  g.globalCompositeOperation = 'destination-out';
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (const h of holes) {
    const cx =
        grid.x + Math.round((h.x * dpr - grid.x) / grid.block) * grid.block,
      cy = grid.y + Math.round((h.y * dpr - grid.y) / grid.block) * grid.block;
    for (const [grow, alpha] of [
      [0, 1],
      [2, 0.6],
      [4, 0.35],
    ] as const) {
      g.fillStyle = `rgba(0, 0, 0, ${String(alpha)})`;
      const rows = Math.round((h.ry * dpr) / grid.block) + grow,
        wide = Math.round((h.rx * dpr) / grid.block) + grow;
      for (let r = -rows; r < rows; r++) {
        // A standing figure's outline rather than an oval, with a leaf-like uneven edge.
        const half =
          Math.round(wide * (1 - Math.abs((r + 0.5) / rows) ** 4) ** 0.5) +
          Math.floor(
            hash(`${String(r)}:${String(Math.round(h.foot * 10))}`) * 3,
          );
        if (half)
          g.fillRect(
            cx - half * grid.block,
            cy + r * grid.block,
            2 * half * grid.block,
            grid.block,
          );
      }
    }
  }
  g.globalCompositeOperation = 'source-over';
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(scratch, bx, by, bw, bh, bx, by, bw, bh);
  c.restore();
}

function shadow(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  alpha: number,
): void {
  c.fillStyle = `rgba(0, 0, 0, ${String(alpha)})`;
  c.beginPath();
  c.ellipse(x, y, r, r * 0.38, 0, 0, Math.PI * 2);
  c.fill();
}

/** The recorded grass mat: an opaque over-under weave; unfinished weaving leaves its last rows open. */
function mat(
  g: CanvasRenderingContext2D,
  o: V7Object,
  u: number,
  v: number,
): void {
  const shape = o.spatial.shape;
  const size = Math.round(
    (shape.kind === 'rectangle' ? shape.width : shape.radius * 2) * ART_PIXELS,
  );
  const left = u - Math.round(size / 2),
    top = v - Math.round(size / 2);
  const rows = o.visual.state === 'weaving' ? Math.round(size * 0.75) : size;
  g.fillStyle = o.visual.accent;
  g.fillRect(left - 1, top - 1, size + 2, rows + 2);
  for (let y = 0; y < rows; y += 3)
    for (let x = 0; x < size; x += 3) {
      g.fillStyle = o.visual.color;
      g.fillRect(left + x, top + y, 3, 3);
      // A darker strand edge, alternating with the weave.
      g.fillStyle = 'rgba(70, 52, 28, 0.45)';
      if (((x + y) / 3) % 2) g.fillRect(left + x, top + y + 2, 3, 1);
      else g.fillRect(left + x + 2, top + y, 1, 3);
    }
}

function flat(c: CanvasRenderingContext2D, o: V7Object): void {
  const { x, y, angle } = o.spatial;
  const shape = o.spatial.shape;
  const w = shape.kind === 'rectangle' ? shape.width : shape.radius * 2;
  const h = shape.kind === 'rectangle' ? shape.height : shape.radius * 2;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  if (o.kind === 'placed-loose-material') {
    c.strokeStyle = o.visual.color;
    c.lineWidth = Math.max(0.04, Math.min(w, h));
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-Math.max(w, h) / 2, 0);
    c.lineTo(Math.max(w, h) / 2, 0);
    c.stroke();
  } else {
    // Plots, sowing patches and drawings: worked soil in the recorded colours, with
    // sprouts only where the record says something came up.
    const seed = hash(o.id);
    c.fillStyle = o.visual.color;
    c.globalAlpha = 0.5;
    for (let k = 0; k < 3; k++) {
      c.beginPath();
      c.ellipse(
        (hash(`${o.id}x${String(k)}`) - 0.5) * 0.12,
        (hash(`${o.id}y${String(k)}`) - 0.5) * 0.08,
        w / 2 + 0.06,
        h / 2 + 0.03,
        seed * 0.6,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.globalAlpha = 1;
    c.strokeStyle = 'rgba(40, 28, 16, 0.4)';
    c.lineWidth = 0.018;
    for (const t of [-0.3, 0, 0.3]) {
      c.beginPath();
      c.moveTo(-w * 0.38, t * h);
      c.lineTo(w * 0.38, t * h + 0.01);
      c.stroke();
    }
    const state = o.visual.state;
    c.strokeStyle = state === 'established' ? '#7fa65a' : o.visual.accent;
    c.lineWidth = 0.016;
    if (state === 'established' || state === 'dead')
      for (let k = 0; k < 5; k++) {
        const px = ((k % 3) - 1) * w * 0.25,
          py = (Math.floor(k / 3) - 0.5) * h * 0.4;
        c.beginPath();
        c.moveTo(px - 0.025, py - (state === 'dead' ? 0.01 : 0.05));
        c.lineTo(px, py);
        c.lineTo(px + 0.025, py - 0.05);
        c.stroke();
      }
  }
  c.restore();
}
function patch(c: CanvasRenderingContext2D, o: V7Object, r: number): void {
  c.fillStyle = o.visual.color;
  c.globalAlpha = 0.55;
  c.beginPath();
  c.ellipse(o.spatial.x, o.spatial.y, r, r * 0.6, 0, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = 1;
}
function ripple(c: CanvasRenderingContext2D, o: V7Object, time: number): void {
  c.strokeStyle = 'rgba(210, 225, 220, 0.35)';
  c.lineWidth = 0.02;
  const t = (time * 0.5 + hash(o.id)) % 1;
  c.beginPath();
  c.ellipse(
    o.spatial.x,
    o.spatial.y,
    0.12 + t * 0.25,
    (0.12 + t * 0.25) * 0.45,
    0,
    0,
    Math.PI * 2,
  );
  c.stroke();
}
function mushrooms(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  color: string,
  seed: number,
): void {
  for (let i = 0; i < 3; i++) {
    const dx = (i - 1) * s * 0.09 + (seed - 0.5) * s * 0.04,
      h = s * (0.08 + ((i + seed * 3) % 2) * 0.04);
    c.fillStyle = '#d9ccb0';
    c.fillRect(x + dx - s * 0.012, y - h, s * 0.024, h);
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x + dx, y - h, s * 0.05, s * 0.03, 0, Math.PI, 0);
    c.fill();
  }
}
/** A side silhouette in the animal's recorded colors: deer, boar or wolf. */
function animal(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  o: V7Object,
  seed: number,
  time: number,
): void {
  const kind = o.visual.label;
  const k = s * (kind === 'boar' ? 0.85 : 0.95);
  const dir = seed > 0.5 ? 1 : -1;
  const bob = Math.sin(time * 1.2 + seed * 7) * 0.012;
  c.save();
  c.translate(x, y);
  c.scale(dir * k, k);
  c.fillStyle = o.visual.color;
  c.strokeStyle = o.visual.color;
  c.lineCap = 'round';
  const legs = kind === 'boar' ? 0.2 : kind === 'wolf' ? 0.3 : 0.38;
  c.lineWidth = kind === 'boar' ? 0.05 : 0.032;
  for (const [lx, swing] of [
    [-0.22, -0.03],
    [-0.15, 0.02],
    [0.13, -0.02],
    [0.2, 0.03],
  ] as const) {
    c.beginPath();
    c.moveTo(lx, -legs - 0.02);
    c.lineTo(lx + swing, 0);
    c.stroke();
  }
  const top = -legs;
  c.beginPath();
  if (kind === 'boar') {
    c.ellipse(-0.02, top - 0.1, 0.3, 0.13, 0, 0, Math.PI * 2);
    c.moveTo(0.22, top - 0.16);
    c.lineTo(0.42, top - 0.06 + bob);
    c.lineTo(0.4, top + 0.02 + bob);
    c.lineTo(0.22, top);
  } else if (kind === 'wolf') {
    c.ellipse(0, top - 0.08, 0.27, 0.085, 0, 0, Math.PI * 2);
    c.moveTo(0.2, top - 0.12);
    c.lineTo(0.31, top - 0.26 + bob);
    c.lineTo(0.35, top - 0.34 + bob);
    c.lineTo(0.37, top - 0.25 + bob);
    c.lineTo(0.47, top - 0.2 + bob);
    c.lineTo(0.33, top - 0.13 + bob);
    c.lineTo(0.24, top - 0.02);
    c.moveTo(-0.25, top - 0.1);
    c.quadraticCurveTo(-0.42, top - 0.05, -0.44, top + 0.08);
    c.lineTo(-0.38, top + 0.06);
    c.quadraticCurveTo(-0.36, top - 0.02, -0.24, top - 0.04);
  } else {
    c.ellipse(0, top - 0.09, 0.26, 0.1, 0, 0, Math.PI * 2);
    c.moveTo(0.16, top - 0.15);
    c.lineTo(0.27, top - 0.42 + bob);
    c.lineTo(0.3, top - 0.5 + bob);
    c.lineTo(0.27, top - 0.58 + bob);
    c.lineTo(0.31, top - 0.52 + bob);
    c.lineTo(0.42, top - 0.47 + bob);
    c.lineTo(0.41, top - 0.42 + bob);
    c.lineTo(0.33, top - 0.4 + bob);
    c.lineTo(0.25, top - 0.06);
  }
  c.fill();
  c.fillStyle = o.visual.accent;
  c.beginPath();
  c.ellipse(-0.24, top - 0.12, 0.045, 0.035, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
/** A recorded sign: a stake with a small board in the sign's colors. */
function sign(
  c: CanvasRenderingContext2D,
  o: V7Object,
  x: number,
  y: number,
  s: number,
  h: number,
): void {
  c.strokeStyle = '#6b5438';
  c.lineWidth = Math.max(2, s * 0.035);
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x, y - h);
  c.stroke();
  const w = 0.34 * s,
    b = 0.2 * s;
  c.fillStyle = o.visual.color;
  c.strokeStyle = o.visual.accent;
  c.lineWidth = Math.max(1, s * 0.012);
  c.beginPath();
  c.roundRect(x - w / 2, y - h - b * 0.35, w, b, s * 0.02);
  c.fill();
  c.stroke();
  c.strokeStyle = 'rgba(70, 55, 35, 0.55)';
  c.lineWidth = Math.max(0.8, s * 0.008);
  for (const t of [0.35, 0.65]) {
    c.beginPath();
    c.moveTo(x - w * 0.36, y - h - b * 0.35 + b * t);
    c.lineTo(x + w * 0.36, y - h - b * 0.35 + b * t);
    c.stroke();
  }
}
/** A cave mouth: a dark opening ringed by the rock sprite, at its recorded size. */
function cave(
  c: CanvasRenderingContext2D,
  art: CinemaArt,
  o: V7Object,
  sx: (x: number) => number,
  sy: (y: number) => number,
  s: number,
  block: number,
  dpr: number,
): void {
  const shape = o.spatial.shape;
  const w = shape.kind === 'rectangle' ? shape.width : shape.radius * 2;
  const h = shape.kind === 'rectangle' ? shape.height : shape.radius * 2;
  const x = sx(o.spatial.x),
    y = sy(o.spatial.y + h / 2);
  c.save();
  c.fillStyle = 'rgba(8, 9, 8, 0.92)';
  c.beginPath();
  c.ellipse(x, y - h * 0.12 * s, w * 0.2 * s, h * 0.26 * s, 0, Math.PI, 0);
  c.lineTo(x + w * 0.2 * s, y);
  c.lineTo(x - w * 0.2 * s, y);
  c.fill();
  const stones = 9;
  for (let k = 0; k < stones; k++) {
    const a = Math.PI + (Math.PI * k) / (stones - 1);
    const units = (0.9 + hash(`${o.id}${String(k)}`) * 0.6) * 0.55;
    drawPixels(
      c,
      raster(art.rock, Math.round(units * ART_PIXELS)),
      x + Math.cos(a) * w * 0.34 * s,
      y + Math.sin(a) * h * 0.36 * s + units * s * 0.35,
      block,
      dpr,
      k % 2 === 0,
    );
  }
  c.restore();
}
function screen(
  c: CanvasRenderingContext2D,
  o: V7Object,
  sx: (x: number) => number,
  sy: (y: number) => number,
  s: number,
  time: number,
  wind: number,
): void {
  const shape = o.spatial.shape;
  const length =
    shape.kind === 'rectangle' ? Math.max(shape.width, shape.height) : 0.9;
  const alongY = shape.kind === 'rectangle' && shape.height >= shape.width;
  const posts = o.visual.state === 'in-progress' ? 4 : 7;
  const tall = 0.72 * s;
  const points = Array.from({ length: posts }, (_, i) => {
    const t = -length / 2 + (length * i) / (posts - 1);
    const damaged = o.visual.state === 'damaged' && i % 3 === 1;
    // A screen along the view axis is drawn slightly oblique so its face stays visible.
    return {
      x: sx(o.spatial.x + (alongY ? t * 0.45 : t)),
      y: sy(o.spatial.y + (alongY ? t : 0)),
      lean: (damaged ? 0.25 : 0) + wind * 0.02 * Math.sin(time * 1.4 + i),
    };
  });
  c.strokeStyle = o.visual.color;
  c.lineCap = 'round';
  c.lineWidth = Math.max(2, s * 0.05);
  for (const p of points) {
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(p.x + Math.sin(p.lean) * tall, p.y - Math.cos(p.lean) * tall);
    c.stroke();
  }
  if (o.visual.state === 'in-progress') return;
  c.strokeStyle = o.visual.accent;
  c.lineWidth = Math.max(1.5, s * 0.03);
  for (const level of [0.3, 0.55, 0.8]) {
    c.beginPath();
    points.forEach((p, i) => {
      const yy = p.y - level * tall + (i % 2 ? 2 : -2);
      if (i) c.lineTo(p.x + Math.sin(p.lean) * tall * level, yy);
      else c.moveTo(p.x + Math.sin(p.lean) * tall * level, yy);
    });
    c.stroke();
  }
}
function rack(
  c: CanvasRenderingContext2D,
  o: V7Object,
  x: number,
  y: number,
  s: number,
): void {
  const w = 0.4 * s,
    h = 0.6 * s;
  c.strokeStyle = o.visual.color;
  c.lineWidth = Math.max(2, s * 0.05);
  c.lineCap = 'round';
  for (const dx of [-w, w]) {
    c.beginPath();
    c.moveTo(x + dx, y);
    c.lineTo(x + dx, y - h);
    c.stroke();
  }
  c.strokeStyle = o.visual.accent;
  c.lineWidth = Math.max(1.5, s * 0.03);
  for (const level of [0.45, 0.75, 1]) {
    c.beginPath();
    c.moveTo(x - w, y - h * level);
    c.lineTo(x + w, y - h * level);
    c.stroke();
  }
}
function person(
  c: CanvasRenderingContext2D,
  art: CinemaArt,
  p: CinemaPerson,
  x: number,
  y: number,
  s: number,
  ring: 'subject' | 'listener' | 'none',
  look: string,
  time: number,
): void {
  const frames = art.people[p.id];
  const { x: dx, y: dy } = p.facing;
  const side = Math.abs(dx) > Math.abs(dy) * 1.2;
  const back = !side && dy < 0;
  const step = Math.sin(p.stride) >= 0 ? 0 : 1;
  const index = p.moving
    ? side
      ? step
        ? 7
        : 3
      : (back ? 5 : 1) + step
    : side
      ? 3
      : back
        ? 4
        : 0;
  const color = personColor(p.id);
  shadow(c, x, y, s * 0.34, 0.45);
  if (ring !== 'none') {
    c.strokeStyle = color;
    c.globalAlpha = ring === 'subject' ? 0.8 + 0.2 * Math.sin(time * 3) : 0.45;
    c.lineWidth = ring === 'subject' ? 3 : 1.5;
    c.beginPath();
    c.ellipse(x, y, s * 0.4, s * 0.15, 0, 0, Math.PI * 2);
    c.stroke();
    c.globalAlpha = 1;
  }
  const source = frames?.[index];
  if (!source) return;
  // A soft edge light keeps people readable against dark foliage; it is not a light source.
  // Filter and glow are baked into a cached copy; the glow scales with the figure.
  const glow = Math.round(source.height * (ring === 'subject' ? 0.075 : 0.04));
  const sprite = variant(
    source,
    look === 'dim' ? 'brightness(0.86) saturate(0.82)' : look,
    look === 'dim' ? 0 : glow,
    ring === 'subject'
      ? 'rgba(255, 238, 205, 0.75)'
      : 'rgba(255, 238, 205, 0.32)',
  );
  c.save();
  c.translate(x, y);
  if (p.moving) {
    c.translate(0, -s * 0.025 * Math.abs(Math.sin(p.stride)));
    c.rotate(0.018 * Math.sin(p.stride));
  }
  drawSprite(c, sprite, 0, 0, s * 1.48, side && dx < 0);
  c.restore();
}
/** Night is a cool blue multiply that keeps shadows open; rain greys, dusk warms, and a
 * vignette of at most a third centres on the people in frame. None is a light source. */
function light(
  c: CanvasRenderingContext2D,
  W: number,
  H: number,
  climate: CinemaFrame['climate'],
  night: number,
  cx: number,
  cy: number,
  inside: boolean,
): void {
  const { daylight, rain } = climate;
  const dusk =
    daylight > 0 ? Math.max(0, 1 - Math.abs(daylight - 0.32) / 0.3) : 0;
  const mix = (day: number, dark: number) =>
    Math.round(day + (dark - day) * night);
  c.save();
  if (night > 0) {
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = `rgb(${String(mix(255, 178))}, ${String(mix(255, 194))}, ${String(mix(255, 234))})`;
    c.fillRect(0, 0, W, H);
  }
  if (rain > 0.05) {
    c.globalCompositeOperation = 'multiply';
    const k = (v: number) => String(Math.round(255 - v * rain));
    c.fillStyle = `rgb(${k(20)}, ${k(16)}, ${k(10)})`;
    c.fillRect(0, 0, W, H);
  }
  if (dusk > 0) {
    c.globalCompositeOperation = 'soft-light';
    c.fillStyle = `rgba(255, 146, 70, ${String(0.5 * dusk)})`;
    c.fillRect(0, 0, W, H);
  }
  c.globalCompositeOperation = 'source-over';
  const radius = Math.max(W, H);
  const gradient = c.createRadialGradient(
    cx,
    cy,
    radius * 0.22,
    cx,
    cy,
    radius * 0.8,
  );
  gradient.addColorStop(0, 'rgba(4, 8, 18, 0)');
  gradient.addColorStop(1, `rgba(4, 8, 18, ${String(0.2 + 0.06 * night)})`);
  c.fillStyle = gradient;
  c.fillRect(0, 0, W, H);
  // Raise the shadows through blue rather than leaving night as black.
  const lift = (n: number, r: number) =>
    String(Math.round(n * night + r * Math.min(1, rain)));
  if (night > 0 || rain > 0.05) {
    c.globalCompositeOperation = 'screen';
    c.fillStyle = `rgb(${lift(22, 8)}, ${lift(32, 9)}, ${lift(58, 12)})`;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
  }
  if (inside) {
    c.fillStyle = 'rgba(6, 5, 16, 0.22)';
    c.fillRect(0, 0, W, H);
  }
  c.restore();
}
function rain(
  c: CanvasRenderingContext2D,
  W: number,
  H: number,
  climate: CinemaFrame['climate'],
  time: number,
): void {
  if (climate.rain < 0.05) return;
  const count = Math.round((climate.rain * W * H) / 4200);
  const slant = 0.1 + climate.wind * 0.45;
  c.save();
  c.lineCap = 'round';
  for (const [alpha, width] of [
    [0.16, 1],
    [0.26, 1.4],
  ] as const) {
    c.strokeStyle = `rgba(196, 212, 232, ${String(alpha)})`;
    c.lineWidth = width;
    c.beginPath();
    for (let i = 0; i < count / 2; i++) {
      const a = hash(`r${String(i)}${String(width)}`),
        b = hash(`s${String(i)}${String(width)}`);
      const speed = 700 + b * 500,
        length = 10 + b * 14 * width;
      const y = ((a * 9973 + time * speed) % (H + length)) - length;
      const x = (((b * 7919 + a * W + y * slant) % W) + W) % W;
      c.moveTo(x, y);
      c.lineTo(x - slant * length, y + length);
    }
    c.stroke();
  }
  c.restore();
}
/** Name labels follow the figure and the frame height, so they read alike at every size. */
const labelSize = (s: number, H: number): number =>
  Math.round(Math.max(H * 0.0195, Math.min(H * 0.028, s * 0.15)));
function tag(
  c: CanvasRenderingContext2D,
  t: Tag,
  s: number,
  W: number,
  H: number,
): void {
  const size =
    t.kind === 'sign'
      ? Math.round(Math.max(H * 0.016, Math.min(H * 0.02, s * 0.11)))
      : labelSize(s, H);
  c.save();
  c.font = `${t.kind === 'speaker' ? '700' : '600'} ${String(size)}px Inter, "Segoe UI", system-ui, sans-serif`;
  if (t.kind === 'sign')
    c.font = `italic 600 ${String(size)}px Georgia, "Times New Roman", serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const width = c.measureText(t.text).width;
  const padX = size * 0.6,
    h = size * 1.55;
  const dot = t.kind === 'sign' ? 0 : size * 0.32;
  const total = width + padX * 2 + dot * 2.4;
  // Labels cut by the frame edge are left out rather than shown in part.
  if (t.x - total / 2 < 6 || t.x + total / 2 > W - 6 || t.y - h / 2 < 4) {
    c.restore();
    return;
  }
  if (t.kind === 'sign') {
    c.fillStyle = 'rgba(30, 24, 14, 0.82)';
    roundRect(c, t.x - total / 2, t.y - h / 2, total, h, 3);
    c.fill();
    c.fillStyle = t.color;
    c.fillText(t.text, t.x, t.y + 0.5);
  } else {
    c.fillStyle =
      t.kind === 'speaker' ? 'rgba(10, 14, 22, 0.92)' : 'rgba(10, 14, 22, 0.7)';
    roundRect(c, t.x - total / 2, t.y - h / 2, total, h, h / 2);
    c.fill();
    if (t.kind === 'speaker') {
      c.strokeStyle = t.color;
      c.lineWidth = 2;
      c.stroke();
    }
    c.fillStyle = t.color;
    c.beginPath();
    c.arc(t.x - total / 2 + padX * 0.8 + dot / 2, t.y, dot, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#f3efe4';
    c.fillText(t.text, t.x + dot * 1.1, t.y + 0.5);
  }
  c.restore();
}
function roundRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}
