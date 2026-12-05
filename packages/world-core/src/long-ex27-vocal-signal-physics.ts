import type { V7Actor, V7Data, V7Point, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import {
  v7Distance,
  v7SegmentClear,
  v7SegmentDistance,
  v7ShapeDistance,
  v7Walls,
} from './continuous-geometry.js';
import { v7Observe } from './continuous-observation.js';
import { EXPRESSION_LIMITS } from './expression.js';
import { forestClimate } from './forest-climate.js';

/** ex27: audible vocal signal. The bounded vocal-production model and the conservative
 * audibility model of one brief spoken call (model vocal-acoustics@1). Every level is an
 * A-weighted sound pressure level in dB re 20 uPa; distances are world units read as metres, as
 * the earlier packages of this run read them (assemble-weather-shelter@1, controlled-exertion@1).
 * Each uncertain input is a [low, high] bound; delivery uses the conservative side only. */
export const VOCAL_ID = 'audible-vocal-signal';
export const VOCAL_REVISION = `${VOCAL_ID}@1`;
export const VOCAL_MODEL = 'vocal-acoustics@1';
/** The versioned layout shared by every event of a call, emitter side and listener side. */
export const VOCAL_SCHEMA = 'vocal-signal-events@1';
/** The caller's record of the current or last call. */
export const VOCAL_STATE = `long:work:${VOCAL_ID}`;
/** A listener's own record of the calls already delivered to them (no duplicate delivery). */
export const VOCAL_RECEIVED = `long:${VOCAL_ID}:received`;
export const VOCAL_EVENTS = {
  attempt: 'speech-attempt',
  emitted: 'speech-emitted',
  interrupted: 'speech-interrupted',
} as const;
/** Listener-side kinds, delivered as foundation-expression@1 heard events. */
export const VOCAL_KINDS = {
  detection: 'acoustic-detection',
  reception: 'intelligible-reception',
} as const;
export const VOCAL = {
  /** Reviewed action effort and the energy kept after it. */
  energy: 0.1,
  reserve: 10,
  /** tell's text bound (foundation-expression@1). */
  characters: EXPRESSION_LIMITS.tell,
  /** A slow speaking rate (120 words a minute), so the duration is an upper estimate. */
  wordsPerSecond: 2,
  /** One brief utterance: at most 20 s, hence 40 words. */
  seconds: 20,
  words: 40,
  /** Air absorption near 1 kHz, 10 C, 70 % humidity (ISO 9613-1: about 5 dB/km), upper bound. */
  airPerMetre: 0.005,
  /** Ground and terrain excess attenuation, upper bound; never negative. */
  ground: 2,
  /** Each small solid (tree, rock) crossing the path: 0 to 6 dB; at most 12 dB in all. */
  solid: 6,
  solids: 12,
  /** Diffraction through an enclosure opening: Maekawa's barrier law at 1 kHz, at most 20 dB. */
  wavelength: 0.343,
  opening: 20,
  /** Listener hearing is not represented: 0 dB (normal) to 25 dB (mild loss). */
  hearing: [0, 25],
  /** Words need speech at least the noise and 15 dB above hearing; a voice is detected up to
   * 10 dB below the noise (speech intelligibility index band audibility, ANSI S3.5-1997). */
  wordsMargin: 0,
  wordsAboveHearing: 15,
  detectMargin: -10,
  /** Validity of the model: nothing is claimed beyond 50 m. */
  validity: 50,
  keepReceived: 8,
} as const;
/** Source level at 1 m by vocal effort (ISO 9921:2003 normal 60, raised 66, loud 72 dB(A)); the
 * low end is 6 dB lower for an unrepresented weaker effort or facing away (speech directivity). */
export const VOCAL_BANDS = {
  conversational: [54, 60],
  raised: [60, 66],
  loud: [66, 72],
} as const;
export type VocalBand = keyof typeof VOCAL_BANDS;
/** Background noise components, dB(A) (typical outdoor values; the world gives rain and wind
 * strengths from 0 to 1 without rates or speeds). */
export const VOCAL_NOISE = {
  ambient: [25, 35],
  wind: { low: [20, 20], high: [25, 25] },
  rain: { low: [30, 20], high: [35, 30] },
} as const;
export const VOCAL_PROVENANCE = {
  source:
    'ISO 9921:2003 vocal effort levels at 1 m; -6 dB lower bound for weaker effort or facing away',
  spreading: 'spherical, 20 log10(r / 1 m), r at least 1 m',
  attenuation:
    'ISO 9613-1 air absorption (5 dB/km upper) and 0-2 dB ground; never negative',
  obstruction:
    'enclosure walls block; an opening adds 0 to Maekawa 10 log10(3 + 20 N) at 1 kHz (at most 20 dB); small solids 0-6 dB each, 12 in all',
  noise:
    'ambient 25-35 dB(A); wind 20+20w to 25+25w; rain 30+20r to 35+30r; indoors the low bound drops rain and wind',
  hearing: 'not represented: 0-25 dB (normal to mild loss)',
  criteria:
    'words: conservative level at least noise and hearing + 15; a voice: at least noise - 10 and hearing; best case below noise - 10: nothing',
  power:
    'about 1e-5 W radiated at 60 dB(A) at 1 m (sound power level 71 dB re 1 pW), about 2e-4 J in 20 s',
  units: 'dB(A) re 20 uPa, metres, seconds',
} as const;

const r2 = (x: number) => Math.round(x * 100) / 100;
const db = (x: number) => v7RoundNumber(Math.round(x * 10) / 10);
/** Energetic sum of levels. */
const sum = (levels: number[]) =>
  10 * Math.log10(levels.reduce((n, x) => n + 10 ** (x / 10), 0));
const spread = (r: number) => 20 * Math.log10(Math.max(1, r));

export function vocalWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
/** The planned duration of a call, seconds. */
export function vocalSeconds(words: number): number {
  return r2(words / VOCAL.wordsPerSecond);
}

/** Background noise at a place, from the world's climate there. Unknown rain or wind (a world
 * without them) takes 0 for the low bound and 1 for the high bound. */
export function vocalNoise(w: V7World, p: V7Point): V7Data {
  const c = forestClimate(w, p);
  const rain = typeof c.rain === 'number' ? c.rain : null,
    wind = typeof c.wind === 'number' ? c.wind : null;
  const part = (bound: readonly [number, number], x: number): number =>
    bound[0] + bound[1] * x;
  const windLow = part(VOCAL_NOISE.wind.low, wind ?? 0),
    windHigh = part(VOCAL_NOISE.wind.high, wind ?? 1),
    rainLow = (rain ?? 0) > 0 ? [part(VOCAL_NOISE.rain.low, rain ?? 0)] : [],
    rainHigh = (rain ?? 1) > 0 ? [part(VOCAL_NOISE.rain.high, rain ?? 1)] : [];
  return {
    rain,
    wind,
    indoor: c.indoor,
    low: db(
      sum([VOCAL_NOISE.ambient[0], ...(c.indoor ? [] : [windLow, ...rainLow])]),
    ),
    high: db(sum([VOCAL_NOISE.ambient[1], windHigh, ...rainHigh])),
  };
}

function enclosures(w: V7World) {
  return w.objects.filter((o) => o.spatial.enclosure);
}
/** The opening of an enclosure: the middle of the gap in its front wall (v7Walls). */
function openingOf(o: V7World['objects'][number]): V7Point | null {
  const s = o.spatial;
  if (!s.enclosure || s.shape.kind !== 'rectangle') return null;
  const y = s.shape.height / 2 - s.enclosure.wall / 2;
  return {
    x: s.x - y * Math.sin(s.angle),
    y: s.y + y * Math.cos(s.angle),
  };
}

/** The sound path between two places: direct when no enclosure wall is crossed, otherwise the
 * shortest route through one opening with its diffraction allowance, otherwise blocked. Small
 * solids crossing the route add their allowance. */
export function vocalPath(w: V7World, from: V7Point, to: V7Point): V7Data {
  const walls = enclosures(w).flatMap((o) => v7Walls(o.spatial));
  const direct = v7Distance(from, to);
  let legs: [V7Point, V7Point][] = [[from, to]],
    length = direct,
    opening = 0,
    via: string | null = null;
  if (!v7SegmentClear(from, to, 0, walls)) {
    let best: { length: number; at: V7Point; id: string } | null = null;
    for (const o of enclosures(w)) {
      const at = openingOf(o);
      if (
        !at ||
        !v7SegmentClear(from, at, 0, walls) ||
        !v7SegmentClear(at, to, 0, walls)
      )
        continue;
      const route = v7Distance(from, at) + v7Distance(at, to);
      if (!best || route < best.length) best = { length: route, at, id: o.id };
    }
    if (!best)
      return {
        route: 'blocked',
        distance: r2(direct),
        length: null,
        obstruction: null,
      };
    const fresnel = (2 * (best.length - direct)) / VOCAL.wavelength;
    opening = Math.min(VOCAL.opening, 10 * Math.log10(3 + 20 * fresnel));
    legs = [
      [from, best.at],
      [best.at, to],
    ];
    length = best.length;
    via = best.id;
  }
  const solids = w.objects.filter(
    (o) =>
      o.spatial.solid &&
      !o.spatial.enclosure &&
      o.spatial.shape.kind === 'circle' &&
      legs.some(
        ([a, b]) =>
          o.spatial.shape.kind === 'circle' &&
          v7SegmentDistance(a, b, o.spatial) < o.spatial.shape.radius &&
          v7ShapeDistance(a, o.spatial) > 0 &&
          v7ShapeDistance(b, o.spatial) > 0,
      ),
  ).length;
  return {
    route: via ? 'opening' : 'direct',
    via,
    distance: r2(direct),
    length: r2(length),
    obstruction: [
      0,
      db(opening + Math.min(VOCAL.solids, VOCAL.solid * solids)),
    ],
    solids,
  };
}

/** The received level bounds over a route of this length and obstruction. */
export function vocalLevels(
  band: VocalBand,
  length: number,
  obstruction: [number, number],
): [number, number] {
  const [low, high] = VOCAL_BANDS[band];
  return [
    db(
      low -
        spread(length) -
        VOCAL.ground -
        VOCAL.airPerMetre * length -
        obstruction[1],
    ),
    db(high - spread(length) - obstruction[0]),
  ];
}

export type VocalHearing =
  'intelligible' | 'detected' | 'unresolved' | 'none' | 'blocked' | 'beyond';
/** A listener's private result: words, a voice only, uncertain (nothing delivered), nothing,
 * blocked by walls, or beyond the model. */
export function vocalHearing(
  w: V7World,
  band: VocalBand,
  from: V7Point,
  listener: V7Actor,
): { hearing: VocalHearing; level: [number, number] | null; noise: V7Data } {
  const noise = vocalNoise(w, listener.position),
    path = vocalPath(w, from, listener.position);
  if (path.route === 'blocked' || typeof path.length !== 'number')
    return { hearing: 'blocked', level: null, noise };
  if (path.length > VOCAL.validity)
    return { hearing: 'beyond', level: null, noise };
  const level = vocalLevels(
    band,
    path.length,
    path.obstruction as [number, number],
  );
  return { hearing: classify(level, noise), level, noise };
}
function classify(level: [number, number], noise: V7Data): VocalHearing {
  const [low, high] = level,
    nLow = Number(noise.low),
    nHigh = Number(noise.high);
  if (
    low >= nHigh + VOCAL.wordsMargin &&
    low >= VOCAL.hearing[1] + VOCAL.wordsAboveHearing
  )
    return 'intelligible';
  if (low >= nHigh + VOCAL.detectMargin && low >= VOCAL.hearing[1])
    return 'detected';
  if (high >= nLow + VOCAL.detectMargin && high >= VOCAL.hearing[0])
    return 'unresolved';
  return 'none';
}

/** The largest open-ground distance (1 m to the 50 m validity) at which a decreasing level
 * still meets a floor: 0 if not even at 1 m, null if still met at 50 m. */
function reach(level: (r: number) => number, floor: number): number | null {
  if (level(1) < floor) return 0;
  if (level(VOCAL.validity) >= floor) return null;
  let lo = 1,
    hi: number = VOCAL.validity;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (level(mid) >= floor) lo = mid;
    else hi = mid;
  }
  return r2(lo);
}

/** The caller's supported ranges over open ground from the actual place, with the noise there:
 * conservative words and voice distances and the best-case limit beyond which nothing reaches.
 * Walls, openings and solids only shorten them; they are not a guaranteed circle. */
export function vocalRanges(w: V7World, band: VocalBand, at: V7Point): V7Data {
  const noise = vocalNoise(w, at),
    nLow = Number(noise.low),
    nHigh = Number(noise.high);
  const low = (r: number) => vocalLevels(band, r, [0, 0])[0],
    high = (r: number) => vocalLevels(band, r, [0, 0])[1];
  const words = reach(
      low,
      Math.max(
        nHigh + VOCAL.wordsMargin,
        VOCAL.hearing[1] + VOCAL.wordsAboveHearing,
      ),
    ),
    voice = reach(low, Math.max(nHigh + VOCAL.detectMargin, VOCAL.hearing[1])),
    limit = reach(high, Math.max(nLow + VOCAL.detectMargin, VOCAL.hearing[0]));
  return {
    model: VOCAL_MODEL,
    unit: 'm',
    band,
    source: [...VOCAL_BANDS[band]],
    noise,
    wordsWithin: words ?? VOCAL.validity,
    voiceWithin: voice ?? VOCAL.validity,
    nothingBeyond: limit,
    unresolved:
      limit === null
        ? `beyond ${String(voice ?? VOCAL.validity)} m, up to and past the model's 50 m validity`
        : `${String(voice ?? VOCAL.validity)} to ${String(limit)} m`,
    note: 'conservative over open ground; enclosure walls block except through an opening, and solids shorten it; not a guaranteed circle',
  };
}

/** No eligible hearer is reported only from the caller's own sight: the whole best-case reach
 * lies within sight, no enclosure wall stands within it, and no living person is seen in it. */
export function vocalNoHearer(
  w: V7World,
  a: V7Actor,
  limit: number | null,
): boolean {
  if (limit === null || limit > w.config.vision) return false;
  const walls = enclosures(w).flatMap((o) => v7Walls(o.spatial));
  if (walls.some((s) => v7ShapeDistance(a.position, s) <= limit)) return false;
  return !v7Observe(w, a.id).actors.some(
    (o) => o.alive && v7Distance(a.position, o.position) <= limit,
  );
}
