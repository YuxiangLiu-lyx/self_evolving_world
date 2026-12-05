/**
 * The settlement map of a showcase archive: its published data and a pure drawing of it.
 * The data is built from the verified replay (`scripts/showcase-map.ts`): each person's
 * position at every recorded round, their starting group, and the first round in which
 * someone of one starting group saw someone of another. The drawing is a string, so the
 * observatory panel and the slide image (`docs/presentation/showcase-map.png`) share it.
 */
export const SETTLEMENT_MAP_VERSION = 1;
export const settlementMapPath = (id: string): string =>
  `presentation/map/${id}.json`;

export interface MapPoint {
  x: number;
  y: number;
}
export interface SettlementMapPerson {
  id: string;
  name: string;
  /** Starting group: a settlement id, or `arrival` for someone who arrives during the run. */
  group: string;
  /** Every recorded round in which the person was alive, as `[round, x, y]`, in order. */
  trail: [number, number, number][];
}
export interface SettlementMapContact {
  tick: number;
  /** The two starting groups, as the showcase status names them (`arrival-ID` for arrivals). */
  groups: [string, string];
  /** The first person of each group who saw the other, in that order. */
  people: [string, string];
  /** Midway between the two people at that round. */
  at: MapPoint;
}
export interface SettlementMapArea {
  x: number;
  y: number;
  /** Full effect within this radius, fading to none over `fade` more units. */
  radius: number;
  fade: number;
  /** Degrees colder at full effect. */
  cold: number;
}
export interface SettlementMap {
  version: typeof SETTLEMENT_MAP_VERSION;
  id: string;
  /** The sealed replay, or the round summaries of a run in progress. */
  source: 'replay' | 'journal';
  from: number;
  through: number;
  width: number;
  height: number;
  /** One string per row of terrain codes, as in the archived initial world. */
  terrain: string[];
  /** How far a person sees, in map units. */
  sight: number;
  cold: SettlementMapArea[];
  caves: MapPoint[];
  settlements: {
    id: string;
    label: string;
    center: MapPoint;
    people: string[];
  }[];
  arrivals: { person: string; tick: number; at: MapPoint }[];
  people: SettlementMapPerson[];
  contacts: SettlementMapContact[];
}

// ---- Parsing ---------------------------------------------------------------------------------

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid settlement map.');
  return value as Record<string, unknown>;
};
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('Invalid settlement map list.');
  return value;
};
const string = (value: unknown): string => {
  if (typeof value !== 'string')
    throw new Error('Invalid settlement map text.');
  return value;
};
const number = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error('Invalid settlement map number.');
  return value;
};
const round = (value: unknown): number => {
  if (!Number.isSafeInteger(value) || (value as number) < 0)
    throw new Error('Invalid settlement map round.');
  return value as number;
};
const point = (value: unknown): MapPoint => {
  const p = record(value);
  return { x: number(p.x), y: number(p.y) };
};
const pair = (value: unknown): [string, string] => {
  const [a, b] = list(value);
  return [string(a), string(b)];
};
export function parseSettlementMap(value: unknown): SettlementMap {
  const m = record(value);
  if (m.version !== SETTLEMENT_MAP_VERSION)
    throw new Error('Invalid settlement map version.');
  if (m.source !== 'replay' && m.source !== 'journal')
    throw new Error('Invalid settlement map source.');
  return {
    version: SETTLEMENT_MAP_VERSION,
    id: string(m.id),
    source: m.source,
    from: round(m.from),
    through: round(m.through),
    width: round(m.width),
    height: round(m.height),
    terrain: list(m.terrain).map(string),
    sight: number(m.sight),
    cold: list(m.cold).map((value) => {
      const c = record(value);
      return {
        x: number(c.x),
        y: number(c.y),
        radius: number(c.radius),
        fade: number(c.fade),
        cold: number(c.cold),
      };
    }),
    caves: list(m.caves).map(point),
    settlements: list(m.settlements).map((value) => {
      const s = record(value);
      return {
        id: string(s.id),
        label: string(s.label),
        center: point(s.center),
        people: list(s.people).map(string),
      };
    }),
    arrivals: list(m.arrivals).map((value) => {
      const a = record(value);
      return { person: string(a.person), tick: round(a.tick), at: point(a.at) };
    }),
    people: list(m.people).map((value) => {
      const p = record(value);
      return {
        id: string(p.id),
        name: string(p.name),
        group: string(p.group),
        trail: list(p.trail).map((entry): [number, number, number] => {
          const [t, x, y] = list(entry);
          return [round(t), number(x), number(y)];
        }),
      };
    }),
    contacts: list(m.contacts).map((value) => {
      const c = record(value);
      return {
        tick: round(c.tick),
        groups: pair(c.groups),
        people: pair(c.people),
        at: point(c.at),
      };
    }),
  };
}

// ---- Legend ----------------------------------------------------------------------------------

/** Starting-group colours, as in the start-layout map (`docs/presentation/showcase-layout.png`). */
const GROUP_COLORS: Readonly<Record<string, string>> = {
  meadow: '#f2c14e',
  pair: '#e07a5f',
  solitary: '#b08fd8',
  harsh: '#7fd1e8',
  arrival: '#fbf7ea',
};
const SPARE_COLORS = ['#9fd28f', '#f29fc8', '#d8c07a', '#8fb8f2'];
export function groupColor(map: SettlementMap, group: string): string {
  const known = GROUP_COLORS[group];
  if (known) return known;
  const index = map.settlements.findIndex((s) => s.id === group);
  return SPARE_COLORS[Math.max(0, index) % SPARE_COLORS.length] ?? '#ffffff';
}
/** Terrain colours of the observatory scene (`continuous-scene.ts`), with their names. */
const TERRAIN: Readonly<Record<string, { color: string; name: string }>> = {
  f: { color: '#607f59', name: 'Forest' },
  '.': { color: '#8da36a', name: 'Meadow ground' },
  ',': { color: '#c0b38a', name: 'Wet bank' },
  '~': { color: '#6aa8ac', name: 'River' },
  '=': { color: '#c4bd98', name: 'Ford' },
  ':': { color: '#a2a78b', name: 'Rocky ground' },
};
const terrainColor = (code: string): string =>
  TERRAIN[code]?.color ?? '#8da36a';

export interface MapLegend {
  /** The round the map is drawn through. */
  through: number;
  rounds: string;
  groups: { id: string; label: string; color: string; people: string }[];
  /** First contacts through the round, earliest first. */
  contacts: { tick: number; text: string }[];
  /** Said when no group has met yet. */
  none: string | null;
  terrain: { color: string; name: string }[];
}
/** The round actually drawn: the request, kept inside the recorded rounds. */
export function mapRound(map: SettlementMap, through?: number): number {
  return Math.max(map.from, Math.min(map.through, through ?? map.through));
}
function nameOf(map: SettlementMap): (id: string) => string {
  const names = new Map(map.people.map((p) => [p.id, p.name]));
  return (id) => names.get(id) ?? id;
}
/** A starting group's display name: a settlement label, or the arriving person. */
export function groupLabel(map: SettlementMap, group: string): string {
  const settlement = map.settlements.find((s) => s.id === group);
  if (settlement) return settlement.label;
  if (group.startsWith('arrival-'))
    return `${nameOf(map)(group.slice('arrival-'.length))} (arrival)`;
  return group === 'arrival' ? 'Arrivals' : group;
}
export function settlementMapLegend(
  map: SettlementMap,
  through?: number,
): MapLegend {
  const at = mapRound(map, through);
  const name = nameOf(map);
  const groups = map.settlements.map((s) => ({
    id: s.id,
    label: s.label,
    color: groupColor(map, s.id),
    people: s.people.map(name).join(', '),
  }));
  if (map.arrivals.length)
    groups.push({
      id: 'arrival',
      label: 'Arrivals',
      color: groupColor(map, 'arrival'),
      people: map.arrivals
        .map(
          (a) =>
            `${name(a.person)} (${a.tick <= at ? 'arrived' : 'arrives'} round ${String(a.tick)})`,
        )
        .join(', '),
    });
  const contacts = map.contacts
    .filter((c) => c.tick <= at)
    .map((c) => ({
      tick: c.tick,
      text: `Round ${String(c.tick)}: ${groupLabel(map, c.groups[0])} – ${groupLabel(map, c.groups[1])} (${name(c.people[0])} saw ${name(c.people[1])})`,
    }));
  const used = new Set(map.terrain.join(''));
  return {
    through: at,
    rounds: `Rounds ${String(map.from)}–${String(at)}${at < map.through ? ` of ${String(map.through)}` : ''} · ${map.source === 'replay' ? 'verified replay' : 'round summaries of a run in progress'}`,
    groups,
    contacts,
    none: contacts.length
      ? null
      : `No first contact between groups through round ${String(at)}`,
    terrain: Object.entries(TERRAIN)
      .filter(([code]) => used.has(code))
      .map(([, t]) => t),
  };
}

// ---- Drawing ---------------------------------------------------------------------------------

const escape = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const f = (value: number): string => String(Math.round(value * 1000) / 1000);
const INK = '#10261f';
const SANS =
  "'DM Sans', system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const SERIF = "'Fraunces', Georgia, 'Times New Roman', serif";
const halo = (width: number): string =>
  `stroke="${INK}" stroke-width="${f(width)}" stroke-linejoin="round" paint-order="stroke"`;
const text = (
  x: number,
  y: number,
  size: number,
  content: string,
  attributes = '',
): string =>
  `<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}" ${attributes}>${escape(content)}</text>`;

/** Small legend glyphs, in units centred on (x, y). */
export function mapGlyph(
  kind: 'start' | 'now' | 'arrival' | 'contact' | 'cave' | 'cold' | 'gone',
  x: number,
  y: number,
  color = '#fbf7ea',
  scale = 1,
): string {
  const r = 0.42 * scale;
  switch (kind) {
    case 'start':
      return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="none" stroke="${INK}" stroke-width="${f(0.26 * scale)}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="none" stroke="${color}" stroke-width="${f(0.13 * scale)}"/>`;
    case 'now':
      return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 1.12)}" fill="${color}" stroke="${INK}" stroke-width="${f(0.12 * scale)}"/>`;
    case 'gone':
      return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 1.12)}" fill="#3c3f38" stroke="${color}" stroke-width="${f(0.12 * scale)}"/><path d="M${f(x - r * 0.5)} ${f(y - r * 0.5)}L${f(x + r * 0.5)} ${f(y + r * 0.5)}M${f(x + r * 0.5)} ${f(y - r * 0.5)}L${f(x - r * 0.5)} ${f(y + r * 0.5)}" stroke="${color}" stroke-width="${f(0.1 * scale)}" stroke-linecap="round"/>`;
    case 'arrival': {
      const a = 0.48 * scale;
      const d = `M${f(x - a)} ${f(y)}H${f(x + a)}M${f(x)} ${f(y - a)}V${f(y + a)}`;
      return `<path d="${d}" stroke="${INK}" stroke-width="${f(0.34 * scale)}" stroke-linecap="round"/><path d="${d}" stroke="${color}" stroke-width="${f(0.16 * scale)}" stroke-linecap="round"/>`;
    }
    case 'contact': {
      const points = Array.from({ length: 10 }, (_, i) => {
        const radius = (i % 2 ? 0.3 : 0.72) * scale,
          angle = -Math.PI / 2 + (i * Math.PI) / 5;
        return `${f(x + Math.cos(angle) * radius)},${f(y + Math.sin(angle) * radius)}`;
      }).join(' ');
      return `<polygon points="${points}" fill="#ffd84a" stroke="${INK}" stroke-width="${f(0.1 * scale)}" stroke-linejoin="round"/>`;
    }
    case 'cave':
      return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(0.62 * scale)}" ry="${f(0.44 * scale)}" fill="#3a3530" stroke="#1d1a17" stroke-width="${f(0.08 * scale)}"/><ellipse cx="${f(x)}" cy="${f(y + 0.08 * scale)}" rx="${f(0.3 * scale)}" ry="${f(0.2 * scale)}" fill="#15120f"/>`;
    case 'cold':
      return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.5 * scale)}" fill="#d6efff" fill-opacity="0.55" stroke="#e8f6ff" stroke-width="${f(0.07 * scale)}" stroke-dasharray="${f(0.16 * scale)} ${f(0.12 * scale)}"/>`;
  }
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const overlaps = (a: Box, b: Box): boolean =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
/** Greedy label placement: the first candidate offset that overlaps no placed box and stays
 * on the map; otherwise the first candidate. */
function placer(width: number, height: number) {
  const placed: Box[] = [];
  type Spot = { x: number; y: number; anchor: string };
  type Candidate = [number, number, string];
  const around = (x: number, y: number, size: number, gap: number) => {
    const h = size * 0.95;
    return [
      [x, y - gap, 'middle'],
      [x, y + gap + h * 0.8, 'middle'],
      [x + gap * 0.9, y + h * 0.35, 'start'],
      [x - gap * 0.9, y + h * 0.35, 'end'],
      [x + gap * 0.7, y - gap * 0.8, 'start'],
      [x - gap * 0.7, y - gap * 0.8, 'end'],
      [x + gap * 0.7, y + gap * 1.4, 'start'],
      [x - gap * 0.7, y + gap * 1.4, 'end'],
      [x, y - gap - h * 1.05, 'middle'],
      [x, y + gap + h * 1.85, 'middle'],
    ] satisfies Candidate[];
  };
  /** The first candidate `[x, baseline, text-anchor]` free of placed boxes; otherwise, unless
   * `strict`, the first one on the map. */
  const pick = (
    candidates: Candidate[],
    size: number,
    content: string,
    glyph: number,
    strict: boolean,
  ): Spot | null => {
    const w = Math.max(1, content.length * size * glyph),
      h = size * 0.95;
    const box = ([cx, cy, anchor]: Candidate): Box => {
      const x0 =
        anchor === 'middle' ? cx - w / 2 : anchor === 'start' ? cx : cx - w;
      return { x0, y0: cy - h * 0.8, x1: x0 + w, y1: cy + h * 0.2 };
    };
    const inside = (b: Box, margin: number): boolean =>
      b.x0 >= margin &&
      b.x1 <= width - margin &&
      b.y0 >= margin &&
      b.y1 <= height - margin;
    const chosen =
      candidates.find((c) => {
        const b = box(c);
        return inside(b, 0.1) && !placed.some((p) => overlaps(p, b));
      }) ??
      (strict
        ? undefined
        : (candidates.find((c) => inside(box(c), 0)) ?? candidates[0]));
    if (!chosen) return null;
    placed.push(box(chosen));
    return { x: chosen[0], y: chosen[1], anchor: chosen[2] };
  };
  const fallback = (candidates: Candidate[]): Spot => ({
    x: candidates[0]?.[0] ?? 0,
    y: candidates[0]?.[1] ?? 0,
    anchor: candidates[0]?.[2] ?? 'middle',
  });
  return {
    block(box: Box): void {
      placed.push(box);
    },
    /** A label around a point at (x, y), `gap` units from it. */
    place(
      x: number,
      y: number,
      size: number,
      content: string,
      gap: number,
    ): Spot {
      const candidates = around(x, y, size, gap);
      return (
        pick(candidates, size, content, 0.56, false) ?? fallback(candidates)
      );
    },
    /** As `place`, but null when every spot overlaps another label or mark. */
    free(
      x: number,
      y: number,
      size: number,
      content: string,
      gap: number,
    ): Spot | null {
      return pick(around(x, y, size, gap), size, content, 0.56, true);
    },
    /** The first free candidate among the given ones. */
    choose(
      candidates: Candidate[],
      size: number,
      content: string,
      glyph = 0.56,
    ): Spot {
      return (
        pick(candidates, size, content, glyph, false) ?? fallback(candidates)
      );
    },
  };
}

/** Terrain as merged runs of equal colour per row. */
function terrainLayer(map: SettlementMap): string {
  const paths = new Map<string, string[]>();
  map.terrain.forEach((row, y) => {
    for (let x = 0; x < map.width;) {
      const color = terrainColor(row.charAt(x)),
        start = x;
      while (x < map.width && terrainColor(row.charAt(x)) === color) x++;
      const d = paths.get(color) ?? [];
      d.push(
        `M${String(start)} ${String(y)}h${String(x - start)}v1h${String(start - x)}z`,
      );
      paths.set(color, d);
    }
  });
  return [...paths]
    .map(([color, d]) => `<path fill="${color}" d="${d.join('')}"/>`)
    .join('');
}

/** A person's alive stretches: consecutive recorded rounds, split where the person was not
 * alive (a death before a respawn), so that no line joins two separate lives. */
function stretches(
  trail: readonly [number, number, number][],
  through: number,
): [number, number, number][][] {
  const runs: [number, number, number][][] = [];
  let current: [number, number, number][] = [];
  for (const entry of trail) {
    if (entry[0] > through) break;
    const last = current.at(-1);
    if (last && entry[0] !== last[0] + 1) {
      runs.push(current);
      current = [];
    }
    current.push(entry);
  }
  if (current.length) runs.push(current);
  return runs;
}

export interface MapDrawing {
  /** The round drawn through (default: the last recorded round). */
  through?: number;
  /** Include the legend column (the slide image); the observatory shows its own legend. */
  legend?: boolean;
  /** Pixel width of the root element; omitted, the drawing fills its container. */
  pixelWidth?: number;
}

/** The map as an SVG document string. Units are map cells. */
export function settlementMapSvg(
  map: SettlementMap,
  options: MapDrawing = {},
): string {
  const at = mapRound(map, options.through);
  const span = Math.max(1, at - map.from);
  const W = map.width,
    H = map.height;
  const legendWidth = options.legend
    ? Math.max(16, Math.round((H * 16) / 9 - W))
    : 0;
  const totalWidth = W + legendWidth;
  const name = nameOf(map);
  const labels = placer(W, H);
  const parts: string[] = [];

  // Ground, cold, caves.
  parts.push(
    `<rect width="${f(W)}" height="${f(H)}" fill="#294d3d"/>`,
    terrainLayer(map),
    `<rect width="${f(W)}" height="${f(H)}" fill="#173d34" opacity="0.16"/>`,
  );
  map.cold.forEach((c, i) => {
    const outer = c.radius + c.fade,
      id = `cold-${String(i)}`;
    parts.push(
      `<radialGradient id="${id}" cx="${f(c.x)}" cy="${f(c.y)}" r="${f(outer)}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#dff3ff" stop-opacity="0.5"/><stop offset="${f(c.radius / outer)}" stop-color="#dff3ff" stop-opacity="0.4"/><stop offset="1" stop-color="#dff3ff" stop-opacity="0"/></radialGradient>`,
      `<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(outer)}" fill="url(#${id})"/>`,
      `<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(c.radius)}" fill="none" stroke="#eaf7ff" stroke-width="0.07" stroke-dasharray="0.35 0.25" opacity="0.9"/>`,
    );
  });
  for (const cave of map.caves) {
    parts.push(mapGlyph('cave', cave.x, cave.y));
    labels.block({
      x0: cave.x - 0.7,
      y0: cave.y - 0.5,
      x1: cave.x + 0.7,
      y1: cave.y + 0.5,
    });
  }

  // Settlements: a faint ring at the start position and the place name.
  const settlementLabels: string[] = [];
  for (const s of map.settlements) {
    const color = groupColor(map, s.id);
    parts.push(
      `<circle cx="${f(s.center.x)}" cy="${f(s.center.y)}" r="2.9" fill="${color}" fill-opacity="0.08" stroke="${color}" stroke-width="0.08" stroke-dasharray="0.4 0.3" opacity="0.85"/>`,
    );
    const { x, y } = s.center,
      size = 1.05;
    const p = labels.choose(
      [
        [x, y - 3.45, 'middle'],
        [x, y + 4.35, 'middle'],
        [x + 3.25, y + 0.35, 'start'],
        [x - 3.25, y + 0.35, 'end'],
      ],
      size,
      s.label,
      0.62,
    );
    settlementLabels.push(
      text(
        p.x,
        p.y,
        size,
        s.label,
        `font-family="${SERIF}" font-weight="700" text-anchor="${p.anchor}" fill="${color}" ${halo(0.24)}`,
      ),
    );
  }

  // Arrival points.
  const arrivalLabels: {
    x: number;
    y: number;
    content: string;
    done: boolean;
  }[] = [];
  for (const a of map.arrivals) {
    const done = a.tick <= at;
    parts.push(
      `<g opacity="${done ? '1' : '0.75'}">${mapGlyph('arrival', a.at.x, a.at.y, groupColor(map, 'arrival'))}</g>`,
    );
    labels.block({
      x0: a.at.x - 0.55,
      y0: a.at.y - 0.55,
      x1: a.at.x + 0.55,
      y1: a.at.y + 0.55,
    });
    arrivalLabels.push({
      x: a.at.x,
      y: a.at.y,
      content: `${name(a.person)} ${done ? 'arrived' : 'arrives'}, round ${String(a.tick)}`,
      done,
    });
  }

  // Trails: casing first, then colour, thin and faint early, thick and bright late.
  const chunk = Math.max(1, Math.ceil(span / 60));
  const casings: string[] = [],
    strokes: string[] = [];
  const visible = map.people.filter((p) => (p.trail[0]?.[0] ?? Infinity) <= at);
  for (const person of visible) {
    const color = groupColor(map, person.group);
    for (const run of stretches(person.trail, at)) {
      for (let i = 0; i < run.length - 1; i += chunk) {
        const piece = run.slice(i, i + chunk + 1);
        const [first] = piece;
        if (
          !first ||
          piece.every((p) => p[1] === first[1] && p[2] === first[2])
        )
          continue;
        const middle = piece[Math.floor(piece.length / 2)]?.[0] ?? at;
        const progress = Math.max(0, Math.min(1, (middle - map.from) / span));
        const width = 0.07 + 0.25 * progress,
          opacity = 0.28 + 0.72 * progress;
        const points = piece.map((p) => `${f(p[1])},${f(p[2])}`).join(' ');
        casings.push(
          `<polyline points="${points}" stroke-width="${f(width + 0.12)}" opacity="${f(0.18 + 0.32 * progress)}"/>`,
        );
        strokes.push(
          `<polyline data-trail="${escape(person.id)}" points="${points}" stroke="${color}" stroke-width="${f(width)}" opacity="${f(opacity)}"/>`,
        );
      }
    }
  }
  parts.push(
    `<g fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round">${casings.join('')}</g>`,
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${strokes.join('')}</g>`,
  );

  // Starts (hollow) and positions at the drawn round (filled).
  const markers: string[] = [],
    names: string[] = [];
  const positions = visible.map((person) => {
    const first = person.trail[0];
    const last = person.trail.filter((p) => p[0] <= at).at(-1);
    return { person, first, last, alive: last?.[0] === at };
  });
  for (const { person, first } of positions)
    if (first)
      markers.push(
        `<g data-mark="start" data-person="${escape(person.id)}">${mapGlyph(
          'start',
          first[1],
          first[2],
          groupColor(map, person.group),
          0.85,
        )}</g>`,
      );
  for (const { person, last, alive } of positions) {
    if (!last) continue;
    markers.push(
      `<g data-mark="${alive ? 'now' : 'gone'}" data-person="${escape(person.id)}" data-x="${f(last[1])}" data-y="${f(last[2])}">${mapGlyph(
        alive ? 'now' : 'gone',
        last[1],
        last[2],
        groupColor(map, person.group),
      )}</g>`,
    );
    labels.block({
      x0: last[1] - 0.5,
      y0: last[2] - 0.5,
      x1: last[1] + 0.5,
      y1: last[2] + 0.5,
    });
  }

  // First contacts through the drawn round.
  const contacts = map.contacts.filter((c) => c.tick <= at);
  const stars: string[] = [];
  for (const c of contacts) {
    stars.push(
      `<g data-mark="contact" data-round="${String(c.tick)}">${mapGlyph('contact', c.at.x, c.at.y, undefined, 1.25)}</g>`,
    );
    labels.block({
      x0: c.at.x - 0.9,
      y0: c.at.y - 0.9,
      x1: c.at.x + 0.9,
      y1: c.at.y + 0.9,
    });
  }
  for (const c of contacts) {
    const content = `round ${String(c.tick)}`;
    const p = labels.place(c.at.x, c.at.y, 0.62, content, 1.05);
    stars.push(
      text(
        p.x,
        p.y,
        0.62,
        content,
        `font-weight="800" text-anchor="${p.anchor}" fill="#ffe27a" ${halo(0.18)}`,
      ),
    );
  }
  for (const { person, last, alive } of positions) {
    if (!last) continue;
    const content = alive ? person.name : `${person.name} (not alive)`;
    const p = labels.place(last[1], last[2], 0.66, content, 0.72);
    names.push(
      text(
        p.x,
        p.y,
        0.66,
        content,
        `font-weight="700" text-anchor="${p.anchor}" fill="#fffaf0" ${halo(0.17)}`,
      ),
    );
  }
  for (const cave of map.caves) {
    const p = labels.free(cave.x, cave.y, 0.46, 'cave', 0.7);
    if (p)
      names.push(
        text(
          p.x,
          p.y,
          0.46,
          'cave',
          `font-weight="600" font-style="italic" text-anchor="${p.anchor}" fill="#e9e3c9" ${halo(0.13)}`,
        ),
      );
  }
  for (const a of arrivalLabels) {
    const p = labels.place(a.x, a.y, 0.52, a.content, 0.85);
    names.push(
      text(
        p.x,
        p.y,
        0.52,
        a.content,
        `font-weight="600" text-anchor="${p.anchor}" fill="#fbf7ea" opacity="${a.done ? '1' : '0.85'}" ${halo(0.14)}`,
      ),
    );
  }

  // Sight scale bar, bottom right.
  const scale = `<g transform="translate(${f(W - 1.2 - map.sight)} ${f(H - 1.3)})"><rect x="-0.5" y="-1.25" width="${f(map.sight + 1)}" height="1.75" rx="0.3" fill="${INK}" opacity="0.55"/><path d="M0 0H${f(map.sight)}M0 -0.25V0.25M${f(map.sight)} -0.25V0.25" stroke="#fbf7ea" stroke-width="0.1" stroke-linecap="round"/>${text(map.sight / 2, -0.4, 0.46, `${f(map.sight)} units: sight range`, 'font-weight="600" text-anchor="middle" fill="#fbf7ea"')}</g>`;

  parts.push(
    markers.join(''),
    settlementLabels.join(''),
    stars.join(''),
    names.join(''),
    scale,
  );
  if (options.legend) parts.push(legendColumn(map, at, W, legendWidth, H));

  const size =
    options.pixelWidth === undefined
      ? ''
      : ` width="${f(options.pixelWidth)}" height="${f((options.pixelWidth * H) / totalWidth)}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(totalWidth)} ${f(H)}"${size} font-family="${escape(SANS)}" role="img" aria-label="${escape(`Settlement map of ${map.id.toUpperCase()} through round ${String(at)}`)}">${parts.join('')}</svg>`;
}

/** The legend column of the slide image, to the right of the map. */
function legendColumn(
  map: SettlementMap,
  at: number,
  x0: number,
  width: number,
  height: number,
): string {
  const legend = settlementMapLegend(map, at);
  const pad = 1.1,
    left = x0 + pad,
    right = x0 + width - pad,
    indent = left + 1.2,
    body = 0.5,
    line = 0.64,
    muted = '#5d705f',
    ink = '#173d34',
    glyph = '#8fa58f';
  const out: string[] = [
    `<rect x="${f(x0)}" width="${f(width)}" height="${f(height)}" fill="#f5f6ef"/>`,
    `<path d="M${f(x0)} 0V${f(height)}" stroke="#c9d2c1" stroke-width="0.06"/>`,
  ];
  let y = 2;
  const heading = (label: string): void => {
    y += 0.6;
    out.push(
      text(
        left,
        y,
        0.4,
        label.toUpperCase(),
        `font-weight="700" letter-spacing="0.08" fill="#6c806f"`,
      ),
    );
    y += 0.85;
  };
  const lines = (
    content: string,
    x: number,
    size: number,
    attributes: string,
  ): void => {
    const bold = attributes.includes('font-weight="700"');
    for (const piece of wrap(content, right - x, size * (bold ? 1.1 : 1))) {
      out.push(text(x, y, size, piece, attributes));
      y += size * 1.3;
    }
  };
  out.push(
    text(
      left,
      y,
      0.4,
      `SELF-EVOLVING WORLD · ${map.id.toUpperCase()}`,
      'font-weight="700" letter-spacing="0.08" fill="#6c806f"',
    ),
  );
  y += 1.6;
  out.push(
    text(
      left,
      y,
      1.35,
      'Settlement map',
      `font-family="${escape(SERIF)}" font-weight="600" fill="${ink}"`,
    ),
  );
  y += 1.05;
  lines(legend.rounds, left, body, `fill="${muted}"`);

  heading('Starting groups');
  for (const g of legend.groups) {
    out.push(
      `<circle cx="${f(left + 0.42)}" cy="${f(y - 0.2)}" r="0.38" fill="${g.color}" stroke="${INK}" stroke-width="0.08"/>`,
      text(indent, y, 0.6, g.label, `font-weight="700" fill="${ink}"`),
    );
    y += 0.72;
    lines(g.people, indent, 0.46, `fill="${muted}"`);
    y += 0.2;
  }

  heading('On the map');
  const rows: [(cx: number, cy: number) => string, string][] = [
    [(cx, cy) => mapGlyph('start', cx, cy, glyph, 0.62), 'Start position'],
    [
      (cx, cy) => mapGlyph('now', cx, cy, glyph, 0.62),
      `Position at round ${String(at)}`,
    ],
    [
      (cx, cy) =>
        `<path d="M${f(cx - 0.45)} ${f(cy + 0.15)}L${f(cx)} ${f(cy)}" stroke="${glyph}" stroke-width="0.07" opacity="0.55" stroke-linecap="round"/><path d="M${f(cx)} ${f(cy)}L${f(cx + 0.45)} ${f(cy - 0.15)}" stroke="${glyph}" stroke-width="0.3" stroke-linecap="round"/>`,
      `Trail, thin and faint at round ${String(map.from)}, thick at round ${String(at)}`,
    ],
    [
      (cx, cy) => mapGlyph('arrival', cx, cy, glyph, 0.62),
      'Arrival point of a newcomer',
    ],
    [
      (cx, cy) => mapGlyph('contact', cx, cy, undefined, 0.6),
      'First contact between two groups, with its round',
    ],
    [(cx, cy) => mapGlyph('cave', cx, cy, undefined, 0.62), 'Cave'],
    ...map.cold.map((c): [(cx: number, cy: number) => string, string] => [
      (cx, cy) =>
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="0.36" fill="#cfeaf8" stroke="#7aa9c2" stroke-width="0.06" stroke-dasharray="0.14 0.1"/>`,
      `Local cold: ${f(c.cold)}° colder within ${f(c.radius)} units (dashed), none beyond ${f(c.radius + c.fade)}`,
    ]),
    [
      (cx, cy) =>
        `<path d="M${f(cx - 0.45)} ${f(cy)}H${f(cx + 0.45)}M${f(cx - 0.45)} ${f(cy - 0.14)}V${f(cy + 0.14)}M${f(cx + 0.45)} ${f(cy - 0.14)}V${f(cy + 0.14)}" stroke="${muted}" stroke-width="0.07" stroke-linecap="round"/>`,
      `Scale bar: ${f(map.sight)} units, how far a person sees`,
    ],
  ];
  for (const [draw, label] of rows) {
    out.push(draw(left + 0.42, y - 0.18));
    lines(label, indent, body, `fill="${ink}"`);
    y += 0.2;
  }

  heading('First contacts between groups');
  const ground = Math.ceil(legend.terrain.length / 2) * line + 2.2;
  const room = height - 1.4 - ground;
  if (legend.none)
    lines(legend.none, left, 0.54, `font-weight="700" fill="${ink}"`);
  legend.contacts.forEach((c, i) => {
    if (y > room - 0.7) {
      if (i < legend.contacts.length && !out.at(-1)?.includes('more</text>'))
        lines(
          `and ${String(legend.contacts.length - i)} more`,
          left,
          body,
          `fill="${muted}"`,
        );
      return;
    }
    out.push(mapGlyph('contact', left + 0.42, y - 0.18, undefined, 0.6));
    lines(c.text, indent, body, `fill="${ink}"`);
    y += 0.12;
  });

  y = Math.max(y, room - 0.6);
  heading('Ground');
  const column = (right - left) / 2;
  legend.terrain.forEach((t, i) => {
    const cx = left + (i % 2) * column,
      cy = y + Math.floor(i / 2) * line;
    out.push(
      `<rect x="${f(cx)}" y="${f(cy - 0.42)}" width="0.85" height="0.5" rx="0.08" fill="${t.color}" stroke="#94a08c" stroke-width="0.03"/>`,
      text(cx + 1.2, cy, 0.46, t.name, `fill="${ink}"`),
    );
  });

  out.push(
    text(
      left,
      height - 0.8,
      0.38,
      `experiment/${map.id} · one position per person and round · no model call`,
      'fill="#7a886e"',
    ),
  );
  return out.join('');
}

/** Greedy word wrap by an estimated glyph width. */
function wrap(content: string, width: number, size: number): string[] {
  const limit = Math.max(8, Math.floor(width / (size * 0.53)));
  const lines: string[] = [];
  let line = '';
  for (const word of content.split(' ')) {
    if (line && `${line} ${word}`.length > limit) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}
