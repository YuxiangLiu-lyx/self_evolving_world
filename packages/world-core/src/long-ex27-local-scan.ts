import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Json,
  V7Package,
  V7Point,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Id, v7RoundNumber } from './continuous-data.js';
import {
  v7Distance,
  v7Interior,
  v7SegmentClear,
  v7ShapeDistance,
  v7Visible,
  v7Walls,
} from './continuous-geometry.js';
import { v7Observe } from './continuous-observation.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { COLD_RESPONSE } from './long-ex27-cold-response-physics.js';

/** ex27: a stationary scan of a chosen local sector for exposed sources of one sought category.
 * It adds no sense: candidates are exactly what ordinary sight (v7Observe: range config.vision,
 * enclosure walls block the line of sight) shows now, with only the data ordinary sight shows.
 * What it adds is an explicit examined footprint: every cell of the selected area is tested with
 * the same line-of-sight rule and the light at that cell (the world's 0.1 low-light line), so a
 * negative result covers only lit cells in sight and names the obstructed and dim ones. One paid
 * round (0.2 energy) commits the observations and the footprint at once; nothing runs on, moves,
 * gathers, eats, reserves or creates anything, and nothing is rewarded. */

const ID = 'scan-local-surroundings';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
/** The person's record of the current or last scan, and the dated reports (newest last). */
const STATE = `long:work:${ID}`;
const REPORTS = `long:${ID}:reports`;
const KNOWLEDGE = `${ID}:report`;
const MODES = ['scan', 'cancel'] as const;
const SECTORS = [
  'all',
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
] as const;
const SEEK = ['exposed-food', 'any'] as const;
type Sector = (typeof SECTORS)[number];
type Seek = (typeof SEEK)[number];
const SCAN = {
  /** probe's observation effort and the 10-energy reserve and 20-health collapse line of
   * assess-cold-response@1. */
  observe: COLD_RESPONSE.observe,
  reserve: COLD_RESPONSE.reserve,
  collapse: COLD_RESPONSE.collapse,
  /** The light at which the world tells people they are in daylight rather than low light
   * (forest-perception; the surface-sight line of the ex19 operations). */
  light: 0.1,
  /** A sector spans 45 degrees either side of its direction. */
  half: 45,
  keep: 6,
  leads: 6,
} as const;
const EVENTS = {
  started: 'search-started',
  observed: 'observation-recorded',
  progress: 'search-progress',
  completed: 'search-completed',
  interrupted: 'search-interrupted',
  failed: 'search-failed',
  cancelled: 'search-cancelled',
} as const;
const BEARING: Record<Exclude<Sector, 'all'>, number> = {
  north: 0,
  northeast: 45,
  east: 90,
  southeast: 135,
  south: 180,
  southwest: 225,
  west: 270,
  northwest: 315,
};
type Result = 'completed-negative' | 'completed-candidates';
type Visual =
  'scanning' | Result | 'partial' | 'blocked' | 'failed' | 'cancelled';

interface Area {
  sector: Sector;
  radius: number;
  seek: Seek;
}
interface Footprint {
  examined: string[];
  obstructed: string[];
  dim: string[];
  outside: number;
  blockers: { id: string; revision: string }[];
  viewLight: number;
  daylight: number;
  indoor: boolean;
  inside: string | null;
}
interface Candidate extends V7Data {
  id: string;
  revision: string | null;
  kind: string;
  resource: string;
  x: number;
  y: number;
  distance: number;
  bearing: number;
}
interface ScanRecord extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  status: 'scanning' | 'completed' | 'interrupted';
  tick: number;
  paidEnergy: number;
  viewpoint: { x: number; y: number };
  sector: string;
  radius: number;
  seek: string;
  observed: { event: string; target: string; tick: number }[];
  report: string | null;
  stopReason: string | null;
}

const round = (x: number) => v7RoundNumber(x);
const two = (x: number) => x.toFixed(2);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const cell = (x: number, y: number) => `${String(x)},${String(y)}`;
/** Degrees clockwise from north; y grows southward. */
const bearingOf = (from: V7Point, to: V7Point) =>
  round(
    ((Math.atan2(to.x - from.x, from.y - to.y) * 180) / Math.PI + 360) % 360,
  );
/** The bearings of a sector, from and to, clockwise from north. */
function span(sector: Sector): { from: number; to: number } {
  if (sector === 'all') return { from: 0, to: 360 };
  const b = BEARING[sector];
  return { from: (b - SCAN.half + 360) % 360, to: (b + SCAN.half) % 360 };
}
function inSector(from: V7Point, to: V7Point, sector: Sector): boolean {
  if (sector === 'all' || v7Distance(from, to) < 1e-9) return true;
  const d = Math.abs(bearingOf(from, to) - BEARING[sector]) % 360;
  return Math.min(d, 360 - d) <= SCAN.half + 1e-9;
}

function record(a: V7Actor): ScanRecord | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as ScanRecord) : null;
}
function reports(a: V7Actor): V7Data[] {
  const raw = a.extensionState[REPORTS];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}
function foodKind(w: V7World, resource: string): boolean {
  return (w.resources.find((r) => r.id === resource)?.nutrition ?? 0) > 0;
}

/** Every world cell of the selected area, tested from where the person stands with ordinary
 * sight's own rule (cell centre, range, enclosure walls) and the light at that cell. Pure. */
function footprint(w: V7World, a: V7Actor, area: Area): Footprint {
  const p = a.position,
    r = area.radius,
    here = forestClimate(w, p),
    walls = w.objects.filter((o) => o.spatial.enclosure),
    blockers = new Map<string, string>();
  const out: Footprint = {
    examined: [],
    obstructed: [],
    dim: [],
    outside: 0,
    blockers: [],
    viewLight: round(here.light),
    daylight: round(here.daylight),
    indoor: here.indoor,
    inside: walls.find((o) => v7Interior(p, o.spatial))?.id ?? null,
  };
  for (let y = Math.floor(p.y - r); y <= Math.floor(p.y + r); y++)
    for (let x = Math.floor(p.x - r); x <= Math.floor(p.x + r); x++) {
      const c = { x: x + 0.5, y: y + 0.5 };
      if (v7Distance(p, c) > r + 1e-9 || !inSector(p, c, area.sector)) continue;
      if (x < 0 || y < 0 || x >= w.config.width || y >= w.config.height) {
        out.outside += 1;
        continue;
      }
      if (!v7Visible(w, p, c)) {
        out.obstructed.push(cell(x, y));
        for (const o of walls)
          if (!v7SegmentClear(p, c, 0, v7Walls(o.spatial)))
            blockers.set(o.id, o.revision);
        continue;
      }
      const k = forestClimate(w, c),
        level = k.indoor ? k.light : k.daylight;
      (level > SCAN.light ? out.examined : out.dim).push(cell(x, y));
    }
  out.blockers = [...blockers].map(([id, revision]) => ({ id, revision }));
  return out;
}

/** Sources of the sought category in the selected area, exactly as ordinary sight lists them
 * now: in-sight non-animal sources with a visible stock and unowned exposed items. Your own
 * items are inventory and are not candidates. */
function candidates(w: V7World, a: V7Actor, area: Area): V7Data[] {
  const view = v7Observe(w, a.id),
    p = a.position,
    known = new Map(a.memory.objects.map((m) => [m.object.id, m.seenAt])),
    sought = (resource: string) => area.seek === 'any' || foodKind(w, resource),
    lit = (q: V7Point) => {
      const k = forestClimate(w, q);
      return (k.indoor ? k.light : k.daylight) > SCAN.light;
    },
    familiar = (resource: string) =>
      a.memory.discoveries?.[resource]
        ? 'a kind familiar from your own records; that supports identification, not safety'
        : 'not a kind in your own records; identification and safety are not established',
    base = (
      id: string,
      revision: string | null,
      kind: string,
      resource: string,
      q: V7Point,
    ): Candidate => ({
      id,
      revision,
      kind,
      resource,
      x: round(q.x),
      y: round(q.y),
      distance: round(v7Distance(p, q)),
      bearing: bearingOf(p, q),
    });
  const out: V7Data[] = [];
  for (const o of view.objects) {
    const resource = o.data.resource,
      stock = o.data.stock;
    if (
      o.kind === 'animal' ||
      o.spatial.enclosure ||
      typeof resource !== 'string' ||
      typeof stock !== 'number' ||
      !sought(resource) ||
      v7ShapeDistance(p, o.spatial) > area.radius + 1e-9 ||
      !inSector(p, o.spatial, area.sector)
    )
      continue;
    const units = Math.floor(stock + 1e-9),
      bright = lit(o.spatial),
      seen = known.get(o.id);
    out.push({
      ...base(o.id, o.revision, o.kind, resource, o.spatial),
      stock: round(stock),
      capacity: typeof o.data.capacity === 'number' ? o.data.capacity : null,
      stage: typeof o.data.stage === 'string' ? o.data.stage : null,
      exposure: 'in open sight now',
      evidence:
        units >= 1
          ? `${String(units)} ripe unit(s) in sight, as ordinary sight shows them`
          : 'observably empty: no ripe unit in sight (stock 0); not harvestable now',
      status: units >= 1 ? 'exposed-units' : 'empty',
      light: bright
        ? 'lit'
        : 'low light: the count is what ordinary sight shows; colour and surface cues are not resolved',
      identification: familiar(resource),
      record:
        seen === undefined
          ? 'new to your sight records'
          : `in your sight records, last seen round ${String(seen)}`,
      reference: 'observed reference, not inventory: not owned or reserved',
    });
  }
  for (const s of view.stacks) {
    if (
      s.owner !== null ||
      s.reservedFor ||
      !sought(s.resource) ||
      v7Distance(p, s.position) > area.radius + 1e-9 ||
      !inSector(p, s.position, area.sector)
    )
      continue;
    out.push({
      ...base(s.id, null, 'loose item', s.resource, s.position),
      stock: round(s.quantity),
      capacity: null,
      stage: null,
      exposure: 'lying exposed in sight now',
      evidence: `${two(s.quantity)} unit(s) lying in sight`,
      status: s.quantity > 0 ? 'exposed-units' : 'empty',
      light: lit(s.position)
        ? 'lit'
        : 'low light: the amount is what ordinary sight shows; surface cues are not resolved',
      identification: familiar(s.resource),
      record: 'loose items are not kept in your source records',
      reference: 'observed reference, not inventory: not owned or reserved',
    });
  }
  return out;
}

/** Remembered sources of the sought category that this scan did not report: dated leads from
 * the person's own records, never re-examined or refreshed here. */
function leads(w: V7World, a: V7Actor, area: Area, shown: Set<string>) {
  return a.memory.objects
    .filter((m) => {
      const resource = m.object.data.resource;
      return (
        !shown.has(m.object.id) &&
        typeof resource === 'string' &&
        typeof m.object.data.stock === 'number' &&
        (area.seek === 'any' || foodKind(w, resource))
      );
    })
    .sort((m, n) => n.seenAt - m.seenAt || (m.object.id < n.object.id ? -1 : 1))
    .slice(0, SCAN.leads)
    .map((m) => ({
      id: m.object.id,
      revision: m.object.revision,
      resource: text(m.object.data.resource),
      lastSeen: m.seenAt,
      stockThen: m.object.data.stock ?? null,
      status: 'dated lead from your own records; not examined by this scan',
    }));
}

function meta(
  w: V7World,
  a: V7Actor,
  actionId: string | null,
  area: Area | null,
  phase: string,
  completion: string,
  state: Visual,
  targets: { id: string; revision: string | null }[],
  print: Footprint | null,
): V7Data {
  const p = { x: round(a.position.x), y: round(a.position.y) };
  return {
    operation: ID,
    actor: a.id,
    actionId,
    tick: w.tick,
    viewpoint: p,
    phase,
    completion,
    result: state,
    sought: area?.seek ?? null,
    observedTargets: targets,
    visibilityLimits: print
      ? {
          range: area?.radius ?? null,
          sight: w.config.vision,
          lightAtViewpoint: print.viewLight,
          lowLightLine: SCAN.light,
          occlusion: 'enclosure walls block the line of sight',
          obstructedCells: print.obstructed.length,
          dimCells: print.dim.length,
          blockers: print.blockers,
        }
      : null,
    reward: 'none',
    visual: {
      component: 'local-search',
      state,
      boundary: area
        ? {
            center: p,
            radius: area.radius,
            sector: area.sector,
            ...span(area.sector),
            examinedCells: print?.examined ?? [],
          }
        : null,
      label:
        state === 'completed-negative'
          ? `no ${area?.seek === 'any' ? 'exposed source with units' : 'exposed food'} detected here (this footprint only)`
          : state === 'completed-candidates'
            ? 'observed candidates: not collected, not owned'
            : state,
      animate: state === 'scanning',
      highlight: 'none',
    },
  };
}
function say(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  target: string | null,
): string | null {
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type !== type) return null;
  e.interface = ID;
  return e.id;
}

/** The first reason a paid scan may not start now, or null; read before any cost. Sight is not
 * impaired by anything represented here; below health 20 the body has collapsed. */
function unsafe(a: V7Actor): string | null {
  const v = a.vitals;
  if (v.health <= 0) return 'you are not alive';
  if (v.health < SCAN.collapse)
    return `your health ${two(v.health)} is below 20: the body has collapsed and cannot keep watch`;
  if (v.energy + 1e-8 < SCAN.observe + SCAN.reserve)
    return `energy ${two(v.energy)} is below 10.2: a scan costs 0.2 and keeps 10`;
  return null;
}
function refuse(
  c: V7ActionContext,
  area: Area | null,
  why: string,
  state: 'failed' | 'blocked',
  print: Footprint | null = null,
): V7HandlerResult {
  const { world: w, actor: a } = c;
  say(
    w,
    a,
    EVENTS.failed,
    `Scan refused before any cost: ${why}. Nothing was spent and nothing was examined.`,
    {
      ...meta(w, a, null, area, 'refusal', 'refused', state, [], print),
      reason: why,
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

/** Ends an uncompleted paid scan once: committed observations keep their dates, the rest of
 * the area is certified by nothing, and the paid energy is not refunded. */
function interrupt(
  w: V7World,
  a: V7Actor,
  r: ScanRecord,
  reason: string,
  cause: string,
): void {
  r.status = 'interrupted';
  r.stopReason = reason;
  say(
    w,
    a,
    EVENTS.interrupted,
    `Scan ${r.actionId} ended unfinished: ${reason}. ${String(r.observed.length)} committed observation(s) keep their dates; no coverage is certified; the ${String(r.paidEnergy)} energy paid is not refunded.`,
    {
      ...meta(
        w,
        a,
        r.actionId,
        null,
        'interruption',
        'interrupted',
        'partial',
        [],
        null,
      ),
      cause,
      committed: r.observed,
      certified: false,
      paidEnergy: r.paidEnergy,
    },
    r.actionId,
  );
}

function scan(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c,
    sector = text(action.args.sector),
    seek =
      action.args.seek === undefined ? 'exposed-food' : text(action.args.seek),
    radius =
      action.args.radius === undefined
        ? w.config.vision
        : Number(action.args.radius);
  if (!SECTORS.includes(sector as Sector))
    return refuse(c, null, `choose a sector: ${SECTORS.join(', ')}`, 'failed');
  if (!SEEK.includes(seek as Seek))
    return refuse(c, null, `seek is one of ${SEEK.join(', ')}`, 'failed');
  if (!(radius >= 1 && radius <= w.config.vision))
    return refuse(
      c,
      null,
      `radius is from 1 to your sight range ${String(w.config.vision)}`,
      'failed',
    );
  const area: Area = { sector: sector as Sector, radius, seek: seek as Seek };
  const why = unsafe(a);
  if (why) return refuse(c, area, why, 'failed');
  const print = footprint(w, a, area);
  if (!print.examined.length)
    return refuse(
      c,
      area,
      print.obstructed.length + print.dim.length
        ? `no cell of the selected area is both in sight and lit now (${String(print.obstructed.length)} obstructed, ${String(print.dim.length)} in low light)`
        : 'the selected area lies outside the world',
      'blocked',
      print,
    );
  const open = record(a);
  if (open?.status === 'scanning')
    interrupt(
      w,
      a,
      open,
      'its round ended before completion; a new request is a fresh scan',
      'superseded',
    );
  const previous = reports(a).at(-1) ?? null,
    found = candidates(w, a, area),
    actionId = v7Id(w, 'scan'),
    p = { x: round(a.position.x), y: round(a.position.y) };
  v7Spend(a, SCAN.observe);
  const r: ScanRecord = {
    operation: ID,
    actionId,
    actor: a.id,
    status: 'scanning',
    tick: w.tick,
    paidEnergy: SCAN.observe,
    viewpoint: p,
    sector,
    radius,
    seek,
    observed: [],
    report: null,
    stopReason: null,
  };
  a.extensionState[STATE] = r;
  say(
    w,
    a,
    EVENTS.started,
    `Scanning the ${sector === 'all' ? 'whole circle' : `${sector} sector`} to ${String(radius)} for ${seek === 'any' ? 'any exposed source' : 'exposed food'} from (${two(p.x)}, ${two(p.y)}); 0.2 energy paid; you stay where you are.`,
    meta(w, a, actionId, area, 'scan', 'committed', 'scanning', [], print),
    actionId,
  );
  for (const k of found) {
    const id = say(
      w,
      a,
      EVENTS.observed,
      `Observed ${text(k.id)} (${text(k.resource)}): ${text(k.evidence)}; ${text(k.light) === 'lit' ? 'lit' : 'low light'}.`,
      {
        ...meta(
          w,
          a,
          actionId,
          area,
          'observation',
          'committed',
          'scanning',
          [{ id: text(k.id), revision: k.revision as string | null }],
          null,
        ),
        observation: k,
      },
      text(k.id),
    );
    r.observed = [
      ...r.observed,
      { event: id ?? '', target: text(k.id), tick: w.tick },
    ];
  }
  say(
    w,
    a,
    EVENTS.progress,
    `Committed footprint: ${String(print.examined.length)} lit cell(s) in sight examined; ${String(print.obstructed.length)} obstructed and ${String(print.dim.length)} in low light not certified.`,
    {
      ...meta(
        w,
        a,
        actionId,
        area,
        'footprint',
        'committed',
        'scanning',
        [],
        print,
      ),
      examined: print.examined,
      obstructed: print.obstructed,
      dim: print.dim,
    },
    actionId,
  );
  const exposed = found.filter((k) => k.status === 'exposed-units'),
    result: Result = exposed.length
      ? 'completed-candidates'
      : 'completed-negative',
    targets = found.map((k) => ({
      id: text(k.id),
      revision: k.revision as string | null,
    })),
    empty = found.filter((k) => k.status === 'empty').map((k) => text(k.id)),
    finding =
      result === 'completed-negative'
        ? `no ${seek === 'any' ? 'exposed source with units' : 'exposed food'} detected in this examined footprint under these conditions; this is not evidence of absence elsewhere`
        : `${String(exposed.length)} candidate(s) with exposed units in sight: ${exposed.map((k) => text(k.id)).join(', ')}; observed references only, not collected`;
  const report: V7Data = {
    report: actionId,
    actor: a.id,
    observedAt: w.tick,
    viewpoint: { ...p, inside: print.inside },
    selected: {
      sector,
      radius,
      sought: seek,
      bearings:
        sector === 'all'
          ? 'all directions'
          : `${String(span(area.sector).from)} to ${String(span(area.sector).to)} degrees clockwise from north`,
    },
    sensory: {
      sense: 'sight, the same rule as ordinary sight',
      range: radius,
      sightRange: w.config.vision,
      lightAtViewpoint: print.viewLight,
      daylight: print.daylight,
      indoor: print.indoor,
      lowLightLine: SCAN.light,
      occlusion:
        'enclosure walls block the line of sight; nothing is seen through them',
    },
    footprint: {
      examined: print.examined,
      obstructed: print.obstructed,
      dim: print.dim,
      outsideWorld: print.outside,
      blockers: print.blockers,
      unit: 'world cells of 1 by 1, tested at their centres',
    },
    result,
    finding,
    candidates: found,
    empty,
    uncertainty: [
      'only cells both in sight and lit are certified; obstructed and low-light cells are not',
      'outside the selected area nothing was examined',
      'sources, stock and items are what ordinary sight shows; nothing buried, concealed or behind walls is seen',
      'identification of a familiar kind is not evidence of safety; nothing was tasted',
    ],
    datedLeads: leads(w, a, area, new Set(found.map((k) => text(k.id)))),
    previous: previous
      ? {
          report: text(previous.report),
          observedAt: previous.observedAt ?? null,
          viewpoint: previous.viewpoint ?? null,
          result: previous.result ?? null,
          status: 'earlier dated footprint; not re-certified by this scan',
        }
      : null,
    never:
      'no movement, gathering, eating or tasting; no food, nutrition, healing, energy or heat is created',
    paid: { energy: SCAN.observe, rounds: 1, completion: 'completed' },
  };
  r.status = 'completed';
  r.report = actionId;
  const done = say(
    w,
    a,
    EVENTS.completed,
    `Scan completed (0.2 energy): ${finding}. Examined ${String(print.examined.length)} lit cell(s) in sight; ${String(print.obstructed.length)} obstructed, ${String(print.dim.length)} in low light${empty.length ? `; observably empty: ${empty.join(', ')}` : ''}.`,
    {
      ...meta(
        w,
        a,
        actionId,
        area,
        'completion',
        'completed',
        result,
        targets,
        print,
      ),
      report,
      energy: SCAN.observe,
    },
    actionId,
  );
  a.extensionState[REPORTS] = [...reports(a), report].slice(-SCAN.keep);
  a.memory.knowledge ??= {};
  a.memory.knowledge[KNOWLEDGE] = {
    key: KNOWLEDGE,
    subject: ID,
    property: 'local scan',
    value: {
      report: actionId,
      viewpoint: p,
      sector,
      radius,
      sought: seek,
      result,
      finding,
      examinedCells: print.examined.length,
      obstructedCells: print.obstructed.length,
      dimCells: print.dim.length,
      candidates: found.map((k): V7Json => ({
        id: text(k.id),
        revision: k.revision as string | null,
        stock: k.stock as number,
        status: text(k.status),
      })),
    },
    method: 'stationary scan by sight',
    condition: `round ${String(w.tick)}, light ${String(print.viewLight)} where you stand`,
    evidence: done ?? '',
    tick: w.tick,
    verified: false,
  };
  return { complete: true, writes: [] };
}

/** Immediate and free: ends an uncompleted scan, or confirms nothing is open. */
function cancel(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const r = record(a);
  if (r?.status === 'scanning') {
    interrupt(w, a, r, 'cancelled by you', 'cancel');
    return { complete: true, writes: [] };
  }
  say(
    w,
    a,
    EVENTS.cancelled,
    'Cancelled: no scan was open and nothing runs in the background. Nothing was spent.',
    {
      ...meta(
        w,
        a,
        r?.actionId ?? null,
        null,
        'cancel',
        'completed',
        'cancelled',
        [],
        null,
      ),
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode);
  if (mode === 'cancel') return cancel(c);
  if (mode === 'scan') return scan(c);
  return refuse(c, null, `mode is one of ${MODES.join(', ')}`, 'failed');
}

export const LONG_EX27_LOCAL_SCAN: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Scan a chosen local sector without moving for exposed sources of one sought category. Uses ordinary sight only (range, walls, light) and records a dated report with an explicit examined footprint, so a negative result covers only what was really examined.',
  reuse: {
    experiment:
      'ordinary sight of foundation-forest@1 (v7Observe and its line-of-sight rule; cave-1 walls at foundation-forest@1 block sight); probe (open-baseline:probe:1, open.probe, foundation-open@1): its 0.2 observation effort and its visible-state reading of stock and stage for already-visible subjects, applied through ordinary sight; probe itself is not invoked, so there is no second charge and no trial mode; assess-cold-response@1 (health 20 collapse line, 10-energy reserve, refusal before cost as an event); navigate (base:navigate:1, kernel.navigate, foundation-forest@1), gather (base:gather:1) and eat (base:eat:1) stay separate actions that a scan never performs',
    source:
      'continuous-observation.ts (v7Observe); continuous-geometry.ts (v7Visible, v7SegmentClear, v7Walls, v7Interior, v7Distance, v7ShapeDistance); forest-climate.ts (forestClimate light and daylight, forestEvent); continuous-base.ts (v7Spend, v7ObjectSchema); long-ex27-cold-response-physics.ts (COLD_RESPONSE); the 0.1 low-light line of forest-perception.ts; the knowledge record layout of openRemember (open-foundation.ts), written directly so that no trial event is emitted',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the selected area, the per-cell footprint with obstructed and low-light cells, the dated report and the scan events. No new sense, hook or process.',
  },
  abilities: [
    {
      id: ID,
      name: 'Scan local surroundings',
      function:
        'Without moving, scan a chosen sector around you for exposed sources of a sought category (exposed food by default) and record what was really examined: the lit cells in sight, the obstructed and low-light ones, and the sources seen with their visible stock.',
      equivalence: 'perception:local-area-scan:stationary-sight:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          sector: { type: 'string', enum: [...SECTORS] },
          radius: { type: 'number', minimum: 1, maximum: 5 },
          seek: { type: 'string', enum: [...SEEK] },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. scan: 1 round and 0.2 energy, no material, needing a living body, health 20+ and energy 10.2+ (10 kept); allowed below body 7 (no effort). sector (all or one of eight 90-degree sectors), radius 1-5 (default 5), seek exposed-food or any. Refused before any cost when a check fails or no cell of the area is in sight and lit. Hunger, cold and the ordinary body update continue. cancel: immediate and free.',
      effects:
        'A dated report in your memory: viewpoint, round, selected area, light and range, the examined footprint (lit cells in sight), obstructed and low-light cells, and each source seen there with id, revision, visible stock or emptiness, light and identification basis (familiar kind supports identification, never safety). A negative result covers this footprint only. Seen sources are observed references, not inventory. Earlier reports stay dated. No movement, gathering, eating or tasting; creates no food, nutrition, healing, energy or heat; no reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completed event never carries a qualified flag: scanning earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'Atomic per paid round: the observations and the footprint are committed together. A scan left unfinished certifies nothing beyond its committed observations; time and energy paid stay spent. A new request is a fresh paid scan from where you stand. Death ends an open scan; completed reports stay.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  onDeath(w, a) {
    const r = record(a);
    if (r?.status === 'scanning') interrupt(w, a, r, 'ended by death', 'death');
  },
};

export {
  ID as LOCAL_SCAN_ID,
  REVISION as LOCAL_SCAN_REVISION,
  EVENTS as LOCAL_SCAN_EVENTS,
};

/** Pure helpers exported unchanged for assess-food-acquisition@1, which reads the stored scan
 * reports and repeats the same coverage and sight checks without scanning. */
export {
  footprint as localScanFootprint,
  candidates as localScanCandidates,
  unsafe as localScanUnsafe,
  REPORTS as LOCAL_SCAN_REPORTS,
  SCAN as LOCAL_SCAN,
};
export type { Area as LocalScanArea, Footprint as LocalScanCoverage };
