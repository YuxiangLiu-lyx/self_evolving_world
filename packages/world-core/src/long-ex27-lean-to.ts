import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Point,
  V7Spatial,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import {
  v7Id,
  v7Json,
  v7Number,
  v7Record,
  v7RoundNumber,
  v7String,
} from './continuous-data.js';
import {
  v7Distance,
  v7Inside,
  v7Obstacles,
  v7Reach,
  v7SegmentClear,
  v7SegmentDistance,
  v7ShapesOverlap,
} from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { foodSetQuantity, foodTenths } from './forest-food-accounting.js';
import { materialPortion } from './material-lots.js';
import { openConditions } from './open-physical.js';
import { openRemember } from './open-foundation.js';
import {
  collectiveJobs,
  workCreate,
  workFind,
  workPay,
  workReserve,
  workStop,
} from './collective-work.js';
import type { CollectiveWork } from './collective-work.js';
import { ex19MaterialGround } from './long-ex19-material-contact.js';
import { SIMPLE_SHELTER_WEAR } from './long-simple-shelter.js';
import {
  SHELTER_RAIN_KG,
  shelterDrying,
} from './long-ex24-weather-shelter-physics.js';
import {
  LEAN_TO as G,
  LEAN_TO_ID as ID,
  LEAN_TO_KIND as KIND,
  LEAN_TO_PART as PART,
  LEAN_TO_REVISION as REVISION,
  LEAN_TO_SLOTS as SLOTS,
  leanToApproach,
  leanToBodies,
  leanToCover,
  leanToFits,
  leanToInterior,
  leanToLie,
  leanToLocal,
  leanToMeasure,
  leanToMembers,
  leanToOccupants,
  leanToOpenEnd,
  leanToPanelCover,
  leanToPanelList,
  leanToPanels,
  leanToPoint,
  leanToRun,
  leanToSides,
  leanToSpatial,
  leanToStructure,
  leanToThroughEnd,
  leanToUnsuitable,
} from './long-ex27-lean-to-physics.js';
import type {
  LeanToDesignMember,
  LeanToMeasure,
  LeanToPanel,
  LeanToPiece,
  LeanToSide,
} from './long-ex27-lean-to-physics.js';

/** ex27: assemble a simple weather shelter. A one-person lean-to: a fallen-branch ridge resting
 * in the low fork of a standing tree and on the ground, eight leaning ribs and overlapping bark
 * cover. A paid fit check commits exact owned inputs; four frame rounds, six cover rounds and a
 * structural load test move them into one shelter object. Only a tested shelter admits one
 * occupant by an explicit entry; protection, wear, displacement and the water ledger follow the
 * actual cover and weather (long-ex27-lean-to-physics). Repair, a weather test and dismantling
 * use the same exact inputs and ledgers. */

const HANDLER = `long.${ID}`;
const STATE = `long:work:${ID}`;
const MODES = [
  'inspect',
  'assemble',
  'test',
  'repair',
  'enter',
  'exit',
  'dismantle',
  'resume',
  'cancel',
] as const;
const PARTS = ['ridge', 'rib', 'cover', 'load'] as const;
/** World Agent specification costs (energy). */
const COST = {
  check: 1,
  work: 2,
  reading: 1,
  move: 0.5,
  dismantle: 1,
} as const;
const EVENTS = {
  inspected: 'weather-lean-to-inspected',
  started: 'weather-lean-to-started',
  installed: 'weather-lean-to-installed',
  paused: 'weather-lean-to-paused',
  resumed: 'weather-lean-to-resumed',
  cancelled: 'weather-lean-to-cancelled',
  passed: 'weather-lean-to-test-passed',
  failed: 'weather-lean-to-test-failed',
  inconclusive: 'weather-lean-to-test-inconclusive',
  entered: 'weather-lean-to-entered',
  exited: 'weather-lean-to-exited',
  leaking: 'weather-lean-to-leaking',
  damaged: 'weather-lean-to-damaged',
  displaced: 'weather-lean-to-cover-displaced',
  collapsed: 'weather-lean-to-collapsed',
  repaired: 'weather-lean-to-repaired',
  removed: 'weather-lean-to-removed',
  dismantled: 'weather-lean-to-dismantled',
  measured: 'weather-lean-to-exposure-measured',
} as const;

const RIBS = SLOTS.filter((s) => s.part === 'rib').map((s) => s.slot);
/** Eleven paid rounds after the fit check: 4 frame, 6 cover (from the foot up), 1 load test. */
const STAGES: {
  stage: string;
  slots?: string[];
  panels?: string[];
  test?: boolean;
}[] = [
  { stage: 'ridge', slots: ['ridge'] },
  { stage: 'high-ribs', slots: RIBS.slice(0, 3) },
  { stage: 'middle-ribs', slots: RIBS.slice(3, 6) },
  { stage: 'low-ribs', slots: RIBS.slice(6) },
  { stage: 'foot-cover', panels: ['A-3', 'B-3'] },
  { stage: 'lower-cover', panels: ['A-2', 'B-2'] },
  { stage: 'cover-A-1', panels: ['A-1'] },
  { stage: 'cover-B-1', panels: ['B-1'] },
  { stage: 'cover-A-0', panels: ['A-0'] },
  { stage: 'cover-B-0', panels: ['B-0'] },
  { stage: 'structural-test', test: true },
];
const RUN = leanToRun(G.piece);
/** Unmodelled requirements, reported by every fit check. */
const UNMODELLED = [
  'fork position, height and soundness (taken at 0.8 m, 0.1 m out)',
  'drainage, overhead and rolling hazards (only wet, waterlogged or hazard ground is seen)',
  'rib bearing and side restraint (ribs on both sides are counted)',
  'lying length (the body is a disc)',
];

type Take = { escrow: string; tenths: number };
interface Plan extends V7Data {
  members: { slot: string; escrow: string }[];
  cover: { panel: string; takes: Take[] }[];
  rounds: number[];
}
interface Job extends CollectiveWork {
  plan: Plan;
  previous: string;
}
interface Entry {
  stack: V7Stack;
  tenths: number;
  part: string;
  m: LeanToMeasure;
}

const round = (x: number) => v7RoundNumber(x);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const nothing = (why: string) => new Error(`${why} Nothing was spent.`);
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);
const jobs = (w: V7World) => collectiveJobs(w, ID).map((j) => j as Job);
const statusOf = (o: V7Object) => text(o.data.status) || 'planned';
const tenthsOf = (s: { quantity: number }) => foodTenths(s.quantity);
const color = (w: V7World, resource: string) =>
  w.resources.find((r) => r.id === resource)?.color ?? '#8d704e';
const shelters = (w: V7World) => w.objects.filter((o) => o.kind === KIND);
const run = (o: V7Object) => Number(o.data.run ?? RUN);
const xy = (p: V7Point) => ({ x: p.x, y: p.y });
function omit(value: object, keys: string[]): V7Data {
  const out: V7Data = {};
  for (const [k, v] of Object.entries(value) as [string, unknown][])
    if (!keys.includes(k) && v !== undefined) out[k] = v7Json(v);
  return out;
}
const PIECE_KEYS = [
  'part',
  'slot',
  'x',
  'side',
  'condition',
  'broken',
  'mass',
  'solids',
  'diameter',
  'strength',
  'length',
  'area',
  'waterShare',
  'waterResistance',
  'installedAt',
  'sourceOwner',
];
const coverLots = (o: V7Object) =>
  leanToPanelList(o).flatMap((p) => p.lots as unknown as LeanToPiece[]);
/** The point beside the high end on the shelter's entrance side, where parts are laid. */
function entrance(o: V7Object): V7Point {
  const a = leanToApproach(text(o.data.entrance) === 'B' ? 'B' : 'A');
  return leanToPoint(o.spatial, run(o), a.x, a.y);
}
function support(w: V7World, o: V7Object) {
  return w.objects.find(
    (x) => x.id === text(o.data.support) && x.spatial.solid,
  );
}
function sync(a: V7Actor, j: Job) {
  a.extensionState[STATE] = {
    workId: j.id,
    mode: j.mode,
    status: j.status,
    shelter: j.target,
    completedRounds: j.completedWork,
    remainingRounds: j.remainingWork,
    paidEnergy: round(j.paidEnergy),
    next:
      j.mode === 'assemble'
        ? (STAGES[j.completedWork]?.stage ?? null)
        : j.remainingWork > 0
          ? `${j.mode} round ${String(j.completedWork + 1)}`
          : null,
    reason: text(j.reason) || null,
  };
}

/** A standing tree: a solid tree whose resource is not a pile of fallen branches. */
function standing(o: V7Object | undefined): o is V7Object {
  return (
    !!o &&
    o.kind === 'tree' &&
    o.spatial.solid &&
    o.spatial.shape.kind === 'circle' &&
    text(o.data.resource) !== 'branch'
  );
}
function supportOf(c: V7ActionContext): V7Object {
  const id = text(c.action.args.support),
    o = c.world.objects.find((o) => o.id === id);
  if (!id) throw nothing('Name a visible standing tree as support.');
  if (!standing(o))
    throw nothing(
      `${id} is not a standing tree; a pile of fallen branches, rock or plant has no low fork.`,
    );
  if (!v7Reach(c.actor, o.spatial))
    throw nothing('Move within reach of the support first.');
  return o;
}
function orientationOf(c: V7ActionContext) {
  try {
    return v7Number(c.action.args.orientation ?? 0, 'orientation', 0, 360);
  } catch (error) {
    throw nothing(error instanceof Error ? error.message : 'orientation');
  }
}

/** Own unreserved items named with a part; one item may serve two parts within its quantity. */
function entries(c: V7ActionContext): Entry[] {
  const raw = c.action.args.materials;
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 24)
    throw nothing('materials lists up to 24 {target, quantity, part} entries.');
  const used = new Map<string, number>();
  const read = (v: unknown) => {
    try {
      const r = v7Record(v);
      return {
        tenths: foodTenths(v7Number(r.quantity, 'quantity', 0.1)),
        part: v7String(r.part, 'part'),
        id: v7String(r.target, 'target'),
      };
    } catch (error) {
      throw nothing(
        `materials: ${error instanceof Error ? error.message : 'unusable entry'}`,
      );
    }
  };
  return raw.map((v: unknown) => {
    const { tenths, part, id } = read(v);
    if (!(PARTS as readonly string[]).includes(part))
      throw nothing(`part is one of ${PARTS.join(', ')}.`);
    const stack = c.world.stacks.find(
      (s) => s.id === id && s.owner === c.actor.id,
    );
    if (!stack) throw nothing(`${id} is not one of your carried items.`);
    if (stack.reservedFor)
      throw nothing(`${id} is reserved for unfinished work.`);
    const total = (used.get(id) ?? 0) + tenths;
    if (total > tenthsOf(stack))
      throw nothing(`${id} holds ${String(stack.quantity)}, less than named.`);
    if (part !== 'cover' && tenths % 10)
      throw nothing('Ridge, ribs and load are named in whole units.');
    used.set(id, total);
    return { stack, tenths, part, m: leanToMeasure(c.world, stack) };
  });
}

interface Survey {
  deficits: string[];
  members: { slot: string; entry: Entry }[];
  cover: { panel: LeanToPanel; takes: { entry: Entry; tenths: number }[] }[];
  loads: Entry[];
  measured: V7Data[];
}
/** Record-level measures of the named items against the needed slots and panels; the plan
 * takes exactly what is needed, in the order named. */
function survey(list: Entry[], slots: string[], panels: LeanToPanel[]): Survey {
  const deficits: string[] = [],
    measured: V7Data[] = [],
    bad = new Set<string>();
  const ok = (e: Entry) => {
    const why = leanToUnsuitable(e.m, e.part);
    measured.push({
      item: e.stack.id,
      part: e.part,
      quantity: e.tenths / 10,
      resource: e.m.resource,
      unitMass: e.m.unitMass,
      waterShare: e.m.waterShare,
      flexibility: e.m.flexibility,
      condition: round(e.m.condition),
      length: e.m.member?.length ?? null,
      diameter: e.m.member?.diameter ?? null,
      coverPerUnit: e.m.sheet?.area ?? null,
      waterResistance: e.m.sheet?.waterResistance ?? null,
      suitable: !why,
    });
    if (why && !bad.has(e.stack.id)) {
      bad.add(e.stack.id);
      deficits.push(`${e.stack.id}: ${why}`);
    }
    return !why;
  };
  const members: Survey['members'] = [];
  for (const kind of ['ridge', 'rib'] as const) {
    const need = slots.filter((s) => (s === 'ridge') === (kind === 'ridge'));
    let n = 0;
    for (const e of list.filter((e) => e.part === kind)) {
      if (!ok(e)) continue;
      for (let i = 0; i < e.tenths / 10 && n < need.length; i++)
        members.push({ slot: need[n++] ?? '', entry: e });
    }
    if (n < need.length)
      deficits.push(
        `${kind}: ${String(n)} of ${String(need.length)} suitable whole fallen-branch units named`,
      );
  }
  const pool = list
    .filter((e) => e.part === 'cover')
    .filter(ok)
    .map((entry) => ({ entry, left: entry.tenths }));
  const cover: Survey['cover'] = [];
  let short = 0;
  for (const panel of panels) {
    const takes: { entry: Entry; tenths: number }[] = [];
    let got = 0;
    for (const q of pool) {
      if (got >= panel.need) break;
      const n = Math.min(q.left, panel.need - got);
      if (!n) continue;
      q.left -= n;
      got += n;
      takes.push({ entry: q.entry, tenths: n });
    }
    short += panel.need - got;
    cover.push({ panel, takes });
  }
  if (short)
    deficits.push(
      `cover: ${String(short / 10)} more bark units are needed (${String(panels.reduce((n, p) => n + p.need, 0) / 10)} in all, 0.5 m2 each)`,
    );
  const loads = list.filter((e) => e.part === 'load').filter(ok);
  return { deficits, members, cover, loads, measured };
}
/** Test-load entries that are still own, unreserved whole units; others are left out. */
function loadEntries(c: V7ActionContext): Entry[] {
  const raw = c.action.args.materials,
    used = new Map<string, number>();
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((v: unknown) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return [];
    const r = v as V7Data,
      stack = c.world.stacks.find(
        (s) => s.id === r.target && s.owner === c.actor.id && !s.reservedFor,
      ),
      quantity = Number(r.quantity);
    if (r.part !== 'load' || !stack || !Number.isInteger(quantity)) return [];
    const total = (used.get(stack.id) ?? 0) + quantity;
    if (quantity < 1 || total > stack.quantity) return [];
    const m = leanToMeasure(c.world, stack);
    if (m.treated) return [];
    used.set(stack.id, total);
    return [{ stack, tenths: quantity * 10, part: 'load', m }];
  });
}
const designMember = (slot: string, m: LeanToMeasure): LeanToDesignMember => ({
  slot,
  side: SLOTS.find((s) => s.slot === slot)?.side ?? null,
  diameter: m.member?.diameter ?? 0,
  strength: m.member?.strength ?? 0,
  condition: m.condition,
  mass: m.unitMass,
});
const loadMass = (list: Entry[]) =>
  round(list.reduce((n, e) => n + (e.m.unitMass * e.tenths) / 10, 0));

/** Wet, waterlogged or hazard ground at a point, or null. */
function ground(w: V7World, p: V7Point): string | null {
  if (!v7Inside(w, p, 0.05)) return 'outside the world';
  if (ex19MaterialGround(w, p))
    return 'water, a wet bank or waterlogged ground';
  return openConditions(w, p).hazards.length ? 'a ground hazard' : null;
}
/** The first side whose stand beside the high end is clear and leads in by a clear path. */
function way(
  w: V7World,
  s: V7Spatial,
  r: number,
  skip: string | null,
): { side: LeanToSide; stand: V7Point; lie: V7Point } | null {
  const obstacles = v7Obstacles(w),
    lieAt = leanToLie(r),
    lie = leanToPoint(s, RUN, lieAt.x, lieAt.y);
  for (const side of leanToSides(s)) {
    const a = leanToApproach(side),
      stand = leanToPoint(s, RUN, a.x, a.y);
    if (
      !ground(w, stand) &&
      v7Inside(w, stand, r) &&
      v7SegmentClear(stand, stand, r, obstacles) &&
      v7SegmentClear(stand, lie, r, obstacles) &&
      v7Distance(stand, lie) <= G.step + 1e-9 &&
      leanToThroughEnd(s, RUN, stand, lie) &&
      w.actors.every(
        (x) =>
          x.id === skip ||
          x.vitals.health <= 0 ||
          v7Distance(x.position, stand) >= x.radius + r,
      )
    )
      return { side, stand, lie };
  }
  return null;
}

/** The paid site and fit check: accessible findings only. */
function fitCheck(
  c: V7ActionContext,
  tree: V7Object,
  orientation: number,
  plan: Survey | null,
) {
  const w = c.world,
    a = c.actor,
    s = leanToSpatial(tree.spatial, orientation, RUN),
    problems: string[] = [],
    corners = [0, RUN / 2, RUN].flatMap((x) =>
      [-G.half, 0, G.half].map((y) => leanToPoint(s, RUN, x, y)),
    ),
    wet = corners.map((p) => ground(w, p)).find((x) => x);
  if (wet) problems.push(`the floor has ${wet}`);
  const blocking = w.objects
    .filter((o) => o.id !== tree.id && v7ShapesOverlap(s, o.spatial))
    .map((o) => o.id);
  if (blocking.length)
    problems.push(`the floor overlaps ${blocking.join(', ')}`);
  if (v7ShapesOverlap({ ...s, solid: true }, tree.spatial))
    problems.push('the floor overlaps the support');
  const onFloor = (p: V7Point) => {
    const q = leanToLocal(s, RUN, p);
    return q.x >= 0 && q.x <= RUN && Math.abs(q.y) <= G.half;
  };
  if (w.actors.some((x) => x.vitals.health > 0 && onFloor(x.position)))
    problems.push('a person is on the floor');
  if (forestClimate(w, s).indoor) problems.push('the site is enclosed');
  const door = way(w, s, a.radius, a.id);
  if (!door)
    problems.push(
      'no clear stand beside the high end with a clear path of at most 0.8 m in',
    );
  const interior = leanToInterior(RUN, a.radius);
  if (interior.length < interior.needed || interior.width < interior.needed)
    problems.push(
      `the interior (${String(interior.length)} m long, ${String(interior.width)} m wide at your body) is under ${String(interior.needed)} m`,
    );
  const design = plan
    ? leanToStructure(
        RUN,
        plan.members.map((p) => designMember(p.slot, p.entry.m)),
        plan.cover.flatMap((k) =>
          k.takes.map((t) => ({
            side: k.panel.side,
            mass: (t.entry.m.unitMass * t.tenths) / 10,
            solids: (t.entry.m.unitSolids * t.tenths) / 10,
          })),
        ),
        0,
      )
    : null;
  if (design && !plan?.deficits.length && !design.held)
    problems.push('the design load check failed');
  const point = (p: V7Point) => ({ x: p.x, y: p.y });
  return {
    spatial: s,
    side: door?.side ?? 'A',
    problems,
    finding: {
      support: tree.id,
      supportRevision: tree.revision,
      orientation,
      suitable: !problems.length && !plan?.deficits.length,
      problems: [...(plan?.deficits ?? []), ...problems],
      floor: { x: s.x, y: s.y, length: RUN, width: 2 * G.half },
      ridgeHigh: point(leanToPoint(s, RUN, 0, 0)),
      ridgeFoot: point(leanToPoint(s, RUN, RUN, 0)),
      stand: door ? point(door.stand) : null,
      lie: door ? point(door.lie) : null,
      interior,
      needs: {
        ridge: 1,
        ribs: RIBS.length,
        barkUnits: leanToPanels(RUN).reduce((n, p) => n + p.need, 0) / 10,
      },
      materials: v7Json(plan?.measured ?? []),
      design: design ? v7Json(design) : null,
      ground: openConditions(w, s).regime,
      unmodelled: UNMODELLED,
      energy: COST.check,
    },
  };
}
function remember(c: V7ActionContext, key: string, value: V7Data) {
  openRemember(c, {
    key,
    subject: 'weather-lean-to',
    property: 'site, inputs or shelter condition',
    value: v7Json(value),
    method: 'direct inspection by handling and looking',
    condition: 'accessible condition only; nothing was changed',
    verified: false,
  });
}

function summary(w: V7World, j: Job): V7Data {
  const o = w.objects.find((o) => o.id === j.target);
  return {
    operation: ID,
    workId: j.id,
    mode: j.mode,
    shelter: j.target,
    status: j.status,
    completedRounds: j.completedWork,
    remainingRounds: j.remainingWork,
    paidEnergy: round(j.paidEnergy),
    reserved: v7Json(
      j.escrow.filter((id) =>
        w.stacks.some((s) => s.id === id && s.reservedFor === j.id),
      ),
    ),
    reason: text(j.reason) || null,
    view: o?.data.view ?? null,
  };
}

/** Moves `tenths` of an escrowed stack into the shelter as one installed piece. */
function install(
  w: V7World,
  s: V7Stack,
  part: string,
  slot: string,
  owner: string,
  tenths = tenthsOf(s),
): LeanToPiece {
  const portion = materialPortion(s, tenths),
    m = leanToMeasure(w, portion),
    at = SLOTS.find((x) => x.slot === slot),
    piece = {
      ...omit(portion, ['reservedFor', 'owner', 'position', 'processing']),
      part,
      slot,
      condition: round(m.condition),
      mass: round(m.unitMass * portion.quantity),
      solids: round(m.unitSolids * portion.quantity),
      waterShare: m.waterShare,
      installedAt: w.tick,
      sourceOwner: owner,
      ...(m.member && part !== 'cover'
        ? {
            x: at?.x ?? 0,
            side: at?.side ?? null,
            length: m.member.length,
            diameter: m.member.diameter,
            strength: m.member.strength,
          }
        : {}),
      ...(m.sheet && part === 'cover'
        ? {
            area: round((m.sheet.area * tenths) / 10),
            waterResistance: m.sheet.waterResistance,
          }
        : {}),
    } as unknown as LeanToPiece;
  foodSetQuantity(s, tenthsOf(s) - tenths);
  return piece;
}
/** A removed piece becomes an unowned ground stack beside the high end, with its condition. */
function release(w: V7World, o: V7Object, p: LeanToPiece): string {
  const id = v7Id(w, 'item');
  const stack: V7Stack = {
    ...(omit(p, PIECE_KEYS) as unknown as V7Stack),
    id,
    owner: null,
    position: entrance(o),
    quantityTenths: tenthsOf(p),
    processing: {
      [PART]: {
        shelter: o.id,
        part: p.part,
        slot: p.slot,
        condition: round(p.condition),
        ...(p.broken === true ? { broken: true } : {}),
        removedAt: w.tick,
      },
    },
  };
  w.stacks.push(stack);
  return id;
}

/** Recomputes the drawing and condition metadata from the actual installed pieces. */
function refresh(w: V7World, o: V7Object) {
  const members = leanToMembers(o),
    panels = leanToPanelList(o),
    status = statusOf(o),
    cover = (o.data.cover ?? {}) as V7Data,
    water = (o.data.water ?? {}) as V7Data,
    occupants = leanToOccupants(o),
    structure = (o.data.structure ?? {}) as V7Data,
    rounds = Number(o.data.rounds ?? 0),
    lots = coverLots(o),
    covered = leanToCover(o),
    r = run(o),
    point = (x: number, y: number) => xy(leanToPoint(o.spatial, r, x, y));
  o.visual.state = status;
  o.data.view = {
    component: KIND,
    type: 'one-person lean-to of fallen branches and bark against a standing tree',
    status,
    structure: text(structure.result) || 'untested',
    weather:
      text((o.data.weather as V7Data | undefined)?.result) || 'unverified',
    stage: o.data.stage ?? null,
    work: {
      completed: rounds,
      required: STAGES.length + 1,
      fraction: round(rounds / (STAGES.length + 1)),
    },
    orientation: o.data.orientation ?? 0,
    floor: { length: r, width: 2 * G.half },
    ridge: {
      high: point(0, 0),
      foot: point(r, 0),
      forkHeight: G.fork,
    },
    entrance: {
      side: o.data.entrance ?? 'A',
      stand: xy(entrance(o)),
      lie: point(leanToLie(0.22).x, 0),
      ...leanToOpenEnd(o),
    },
    members: members.map((m) => ({
      slot: m.slot,
      condition: round(m.condition),
      broken: m.broken === true,
    })),
    wood: members[0] ? color(w, members[0].resource) : null,
    panels: panels.map((p) => ({
      id: p.id,
      laid: p.area > 0 ? round(Math.min(1, p.laid / p.area)) : 0,
      cover: leanToPanelCover(o, p),
    })),
    coveredFraction: covered,
    gaps: panels.filter((p) => leanToPanelCover(o, p) < 1).map((p) => p.id),
    material: lots[0] ? color(w, lots[0].resource) : null,
    wetness: Number(cover.waterShare ?? 0),
    dripping: Number(water.beneath ?? 0) > 0,
    saturated: water.saturated === true,
    occupants: occupants.length,
    occupied: occupants.length > 0,
  };
}

function pause(c: V7ActionContext, j: Job, reason: string): V7HandlerResult {
  j.status = 'paused';
  j.reason = reason;
  const o = c.world.objects.find((o) => o.id === j.target);
  if (o) refresh(c.world, o);
  c.emit(
    EVENTS.paused,
    `${reason} Completed rounds, installed parts and reserved inputs are kept; nothing was spent.`,
    summary(c.world, j),
    j.target,
  );
  sync(c.actor, j);
  return { complete: true, writes: [j.id] };
}
const cost = (j: Job) => (j.mode === 'dismantle' ? COST.dismantle : COST.work);
/** Escrow ids the remaining rounds still need. */
function needed(j: Job): string[] {
  if (j.mode === 'dismantle') return [];
  if (j.mode === 'repair') {
    const done = j.plan.rounds.filter((n) => n <= j.completedWork).length;
    return [
      ...j.plan.members.slice(done).map((m) => m.escrow),
      ...j.plan.cover.flatMap((k) => k.takes.map((t) => t.escrow)),
    ];
  }
  const next = STAGES.slice(j.completedWork),
    slots = next.flatMap((t) => t.slots ?? []),
    panels = next.flatMap((t) => t.panels ?? []);
  return [
    ...j.plan.members
      .filter((m) => slots.includes(m.slot))
      .map((m) => m.escrow),
    ...j.plan.cover
      .filter((k) => panels.includes(k.panel))
      .flatMap((k) => k.takes.map((t) => t.escrow)),
  ];
}
/** Why the next paid round cannot be worked now, or null. */
function recheck(c: V7ActionContext, j: Job, o: V7Object): string | null {
  const w = c.world;
  if (j.mode !== 'dismantle' && !support(w, o)) return 'The support is gone.';
  if (!v7Reach(c.actor, o.spatial)) return 'The site is beyond reach.';
  if (leanToBodies(w, o).length)
    return 'A person is on the floor; work waits until it is clear.';
  const r = run(o),
    wet = [0, r / 2, r]
      .map((x) => ground(w, leanToPoint(o.spatial, r, x, 0)))
      .find((x) => x);
  if (wet && j.mode !== 'dismantle') return `The floor now has ${wet}.`;
  if (c.actor.vitals.energy + 1e-9 < cost(j))
    return `Not enough energy for the next paid round (needs ${String(cost(j))}).`;
  if (
    needed(j).some(
      (id) => !w.stacks.some((x) => x.id === id && x.reservedFor === j.id),
    )
  )
    return 'A reserved input is missing.';
  return null;
}

/** One paid round of assembly, repair or dismantling; `explicit` refuses at no cost. */
function advance(
  c: V7ActionContext,
  j: Job,
  explicit: boolean,
): V7HandlerResult {
  const w = c.world,
    o = w.objects.find((o) => o.id === j.target && o.kind === KIND);
  if (!open(j) || !o) throw nothing('This shelter work is already settled.');
  const problem = recheck(c, j, o);
  if (problem) {
    if (explicit) throw nothing(problem);
    return pause(c, j, problem);
  }
  const resumed = j.status === 'paused';
  if (!workPay(c, j, cost(j)))
    throw new Error('Energy changed before the paid round.');
  c.actor.vitals.energy = round(c.actor.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  if (resumed)
    c.emit(
      EVENTS.resumed,
      'Unfinished shelter work resumed after rechecking reach, support, floor, inputs and energy.',
      summary(w, j),
      o.id,
    );
  if (j.mode === 'assemble') return assembleRound(c, j, o);
  if (j.mode === 'repair') return repairRound(c, j, o);
  return dismantleRound(c, j, o);
}

/** Installs the escrowed members of these slots; returns what was installed. */
function placeMembers(
  w: V7World,
  j: Job,
  o: V7Object,
  slots: string[],
  who: string,
) {
  const out: V7Data[] = [];
  for (const m of j.plan.members.filter((m) => slots.includes(m.slot))) {
    const s = w.stacks.find((x) => x.id === m.escrow && x.reservedFor === j.id);
    if (!s) continue;
    const piece = install(
      w,
      s,
      m.slot === 'ridge' ? 'ridge' : 'rib',
      m.slot,
      who,
    );
    o.data.members = [
      ...leanToMembers(o).filter((x) => x.slot !== m.slot),
      piece,
    ];
    out.push({ slot: m.slot, item: piece.id });
  }
  return out;
}
function placeCover(
  w: V7World,
  j: Job,
  o: V7Object,
  ids: string[],
  who: string,
) {
  const out: V7Data[] = [],
    panels = leanToPanelList(o);
  for (const k of j.plan.cover.filter((k) => ids.includes(k.panel))) {
    const p = panels.find((x) => x.id === k.panel);
    if (!p) continue;
    const lots: LeanToPiece[] = [];
    for (const t of k.takes) {
      const s = w.stacks.find(
        (x) => x.id === t.escrow && x.reservedFor === j.id,
      );
      if (!s) continue;
      lots.push(
        install(w, s, 'cover', p.id, who, Math.min(t.tenths, tenthsOf(s))),
      );
    }
    p.lots = [...(p.lots as unknown as LeanToPiece[]), ...lots] as V7Data[];
    p.laid = round(
      (p.lots as unknown as LeanToPiece[]).reduce(
        (n, l) => n + Number(l.area ?? 0),
        0,
      ),
    );
    p.condition = 1;
    out.push({ panel: p.id, laid: p.laid, area: p.area });
  }
  o.data.panels = panels;
  return out;
}

/** The structural load test: installed self-weight, the cover's full water and any named load. */
function loadTest(c: V7ActionContext, o: V7Object, loads: Entry[]) {
  const w = c.world,
    members = leanToMembers(o),
    load = loadMass(loads),
    s = leanToStructure(
      run(o),
      members.map((m) => ({
        slot: m.slot,
        side: (m.side ?? null) as LeanToSide | null,
        diameter: Number(m.diameter ?? 0),
        strength: Number(m.strength ?? 0),
        condition: m.broken === true ? 0 : m.condition,
        mass: m.mass,
      })),
      leanToPanelList(o).flatMap((p) =>
        (p.lots as unknown as LeanToPiece[]).map((l) => ({
          side: p.side,
          mass: l.mass,
          solids: l.solids,
        })),
      ),
      load,
    ),
    held = !!support(w, o);
  for (const m of members)
    if (s.broken.includes(m.slot)) {
      m.condition = 0;
      m.broken = true;
    }
  o.data.members = members;
  const passed = s.held && held && !s.broken.length,
    status =
      !held || s.broken.includes('ridge')
        ? 'collapsed'
        : passed
          ? 'complete'
          : 'failed';
  // Test load is taken back if every member holds; after a break it falls beside the high end.
  const dropped: string[] = [];
  if (s.broken.length)
    for (const e of loads) {
      const part: V7Stack = {
        ...materialPortion(e.stack, e.tenths),
        id: v7Id(w, 'item'),
        owner: null,
        position: entrance(o),
      };
      foodSetQuantity(e.stack, tenthsOf(e.stack) - e.tenths);
      w.stacks.push(part);
      dropped.push(part.id);
    }
  w.stacks = w.stacks.filter((x) => x.quantity > 0);
  const result = {
    test: 'load',
    tick: w.tick,
    by: c.actor.id,
    result: passed ? 'passed' : 'failed',
    load,
    loadItems: loads.map((e) => ({
      item: e.stack.id,
      quantity: e.tenths / 10,
    })),
    durationRounds: 1,
    movement: s.deflection,
    footFriction: s.footFriction,
    ridgeLoad: s.ridgeLoad,
    members: v7Json(s.members),
    broken: s.broken,
    supportPresent: held,
    dropped,
  };
  o.data.structure = result;
  log(o, result);
  o.data.status = status;
  if (passed) resetInterval(w, o);
  refresh(w, o);
  const type = passed ? EVENTS.passed : EVENTS.failed;
  c.emit(
    type,
    passed
      ? `Load test passed: ridge and ribs held ${String(round(s.ridgeLoad))} N on the ridge with ${String(load)} kg of test load, moving ${String(Math.round(s.deflection * 1000))} mm. Weather protection is unverified until rain is measured.`
      : `Load test failed${s.broken.length ? `: ${s.broken.join(', ')} broke and stay as fragments` : ''}${held ? '' : '; the support is gone'}. ${status === 'collapsed' ? 'The frame collapsed.' : 'No protection until repaired and tested.'}`,
    { ...result, shelter: o.id, status },
    o.id,
  );
  if (status === 'collapsed') collapse(w, o, 'the ridge broke under test');
  return passed;
}
/** The last three test results in brief; the full last results stay in structure and weather. */
function log(o: V7Object, t: V7Data) {
  o.data.tests = [
    ...(Array.isArray(o.data.tests) ? o.data.tests : []),
    { test: t.test ?? null, tick: t.tick ?? null, result: t.result ?? null },
  ].slice(-3);
}
function resetInterval(w: V7World, o: V7Object) {
  o.data.interval = {
    since: w.tick,
    above: 0,
    beneath: 0,
    runoff: 0,
    rounds: 0,
  };
  o.data.weather = { result: 'unverified' };
}

function assembleRound(
  c: V7ActionContext,
  j: Job,
  o: V7Object,
): V7HandlerResult {
  const w = c.world,
    n = j.completedWork,
    stage = STAGES[n - 1] ?? { stage: '' },
    added = [
      ...placeMembers(w, j, o, stage.slots ?? [], c.actor.id),
      ...placeCover(w, j, o, stage.panels ?? [], c.actor.id),
    ];
  w.stacks = w.stacks.filter((s) => s.quantity > 0);
  o.data.stage = stage.stage;
  o.data.rounds = n + 1;
  if (!stage.test) {
    o.data.status = 'in-progress';
    refresh(w, o);
    c.emit(
      EVENTS.installed,
      `Paid round ${String(n + 1)} of ${String(STAGES.length + 1)} (${stage.stage}). An unfinished shelter gives no protection.`,
      { ...summary(w, j), stage: stage.stage, added: v7Json(added) },
      o.id,
    );
    sync(c.actor, j);
    return {
      complete: false,
      remaining: j.remainingWork,
      writes: [j.id, o.id],
    };
  }
  j.status = 'completed';
  j.outputs = [o.id];
  o.data.workId = null;
  const loads = loadEntries(c);
  loadTest(c, o, loads);
  sync(c.actor, j);
  return {
    complete: true,
    remaining: 0,
    writes: [j.id, o.id, ...loads.map((e) => e.stack.id)],
  };
}

/** The object's current shelter named in `shelter`, within reach; `builder` also requires it. */
function shelterOf(c: V7ActionContext, builder: boolean): V7Object {
  const id = text(c.action.args.shelter),
    o = c.world.objects.find((o) => o.id === id && o.kind === KIND);
  if (!o) throw nothing('shelter must name a weather lean-to in view.');
  if (!v7Reach(c.actor, o.spatial))
    throw nothing('The shelter is beyond reach.');
  if (builder && o.data.owner !== c.actor.id)
    throw nothing('Only the person who built this shelter may do that.');
  return o;
}
function idle(c: V7ActionContext, o: V7Object) {
  if (jobs(c.world).some((j) => j.target === o.id && open(j)))
    throw nothing('Work on this shelter is still open; resume or cancel it.');
}

function inspect(c: V7ActionContext): V7HandlerResult {
  const w = c.world,
    a = c.actor;
  if (!text(c.action.args.shelter)) {
    const tree = supportOf(c),
      orientation = orientationOf(c),
      plan = survey(
        entries(c),
        SLOTS.map((s) => s.slot),
        leanToPanels(RUN),
      );
    if (a.vitals.energy + 1e-9 < COST.check)
      throw nothing('The fit check needs 1 energy.');
    v7Spend(a, COST.check);
    const { finding } = fitCheck(c, tree, orientation, plan);
    remember(
      c,
      `weather-lean-to:site:${tree.id}:${String(orientation)}`,
      finding,
    );
    c.emit(
      EVENTS.inspected,
      finding.suitable
        ? 'Site, support and named inputs pass the fit check. Nothing was reserved.'
        : `Fit check found: ${finding.problems.join('; ')}. Nothing was reserved.`,
      finding,
      tree.id,
    );
    return { complete: true, writes: [] };
  }
  const o = shelterOf(c, false);
  if (a.vitals.energy + 1e-9 < COST.check)
    throw nothing('Inspection needs 1 energy.');
  v7Spend(a, COST.check);
  const value = {
    shelter: o.id,
    owner: text(o.data.owner),
    status: statusOf(o),
    structure: o.data.structure ?? null,
    weather: o.data.weather ?? null,
    defects: v7Json(defects(o)),
    water: o.data.water ?? null,
    supportPresent: !!support(w, o),
    occupants: leanToOccupants(o),
    view: o.data.view ?? null,
  };
  remember(c, `${o.id}:condition`, value);
  c.emit(
    EVENTS.inspected,
    `Shelter ${statusOf(o)}; ${String(defects(o).length)} defect(s); ${String(Math.round(leanToCover(o) * 100))}% covered.`,
    { ...value, energy: COST.check },
    o.id,
  );
  return { complete: true, writes: [o.id] };
}

/** Round 1: record checks refuse at no cost; the paid fit check then reserves on a pass. */
function assemble(c: V7ActionContext): V7HandlerResult {
  const w = c.world,
    a = c.actor;
  if (workFind(c))
    throw nothing('Unfinished shelter work exists; resume or cancel it first.');
  const tree = supportOf(c),
    orientation = orientationOf(c),
    plan = survey(
      entries(c),
      SLOTS.map((s) => s.slot),
      leanToPanels(RUN),
    );
  if (plan.deficits.length)
    throw nothing(`Measured shortfall: ${plan.deficits.join('; ')}.`);
  if (a.vitals.energy + 1e-9 < COST.check)
    throw nothing('The fit check needs 1 energy.');
  v7Spend(a, COST.check);
  const check = fitCheck(c, tree, orientation, plan),
    finding = check.finding;
  remember(
    c,
    `weather-lean-to:site:${tree.id}:${String(orientation)}`,
    finding,
  );
  c.emit(
    EVENTS.inspected,
    check.problems.length
      ? `Fit check found: ${check.problems.join('; ')}. Nothing was reserved.`
      : 'Site, support and inputs pass the fit check; the inputs are reserved and assembly continues.',
    finding,
    tree.id,
  );
  if (check.problems.length) return { complete: true, writes: [] };
  const j = workCreate(c, 'assemble', STAGES.length) as Job;
  j.paidEnergy = COST.check;
  j.lastPaid = w.tick;
  j.previous = 'planned';
  const o: V7Object = {
    id: v7Id(w, 'shelter'),
    kind: KIND,
    name: 'Weather lean-to',
    spatial: check.spatial,
    visual: {
      component: KIND,
      color: color(w, 'branch'),
      accent: color(w, 'bark'),
      label: 'Weather lean-to',
      state: 'planned',
    },
    data: {
      status: 'planned',
      owner: a.id,
      workId: j.id,
      support: tree.id,
      supportRevision: tree.revision,
      supportRadius:
        tree.spatial.shape.kind === 'circle' ? tree.spatial.shape.radius : 0,
      orientation,
      run: RUN,
      entrance: check.side,
      stage: 'fit-check',
      rounds: 1,
      members: [],
      panels: v7Json(leanToPanels(RUN)),
      cover: { held: 0 },
      water: { saturated: false, beneath: 0 },
      occupants: [],
      tests: [],
    },
    createdBy: a.id,
    createdAt: w.tick,
    revision: REVISION,
  };
  w.objects.push(o);
  j.target = o.id;
  j.x = check.spatial.x;
  j.y = check.spatial.y;
  // Exact inputs: one unit per member, the planned tenths of each cover stack.
  const covering = new Map<V7Stack, number>();
  for (const k of plan.cover)
    for (const t of k.takes)
      covering.set(
        t.entry.stack,
        (covering.get(t.entry.stack) ?? 0) + t.tenths,
      );
  workReserve(c, j, [
    ...plan.members.map((m) => ({ stack: m.entry.stack, quantity: 1 })),
    ...[...covering].map(([stack, n]) => ({ stack, quantity: n / 10 })),
  ]);
  const ids = [...j.escrow],
    members = plan.members.map((m) => ({
      slot: m.slot,
      escrow: ids.shift() ?? '',
    })),
    lots = new Map<V7Stack, string>();
  for (const [stack] of covering) lots.set(stack, ids.shift() ?? '');
  j.plan = {
    members,
    cover: plan.cover.map((k) => ({
      panel: k.panel.id,
      takes: k.takes.map((t) => ({
        escrow: lots.get(t.entry.stack) ?? '',
        tenths: t.tenths,
      })),
    })),
    rounds: [],
  };
  for (const s of w.stacks.filter((s) => s.reservedFor === j.id))
    s.position = { ...a.position };
  w.stacks = w.stacks.filter((x) => x.quantity > 0);
  refresh(w, o);
  c.emit(
    EVENTS.started,
    `The ${String(j.escrow.length)} exact inputs are reserved to this shelter and stay carried until paid rounds build them in; ${String(STAGES.length)} paid rounds remain.`,
    { ...summary(w, j), plan: v7Json(j.plan), sources: v7Json(j.sources) },
    o.id,
  );
  sync(a, j);
  return { complete: false, remaining: STAGES.length, writes: [j.id, o.id] };
}

/** Defects: broken or worn members, panels with gaps or displaced cover. */
/** A panel needs new cover when it is short of its area or worn into gaps (a collapse alone
 * does not make sound cover defective). */
const worn = (p: LeanToPanel) =>
  p.laid + 1e-9 < p.area || p.condition < G.sound;
function defects(o: V7Object) {
  return [
    ...leanToMembers(o)
      .filter((m) => m.broken === true || m.condition < G.sound)
      .map((m) => ({
        part: m.slot,
        condition: round(m.condition),
        broken: m.broken === true,
      })),
    ...leanToPanelList(o)
      .filter(worn)
      .map((p) => ({
        part: p.id,
        condition: round(p.condition),
        cover: leanToPanelCover(o, p),
      })),
  ];
}

function repair(c: V7ActionContext): V7HandlerResult {
  const w = c.world,
    o = shelterOf(c, true);
  idle(c, o);
  if (!['complete', 'failed', 'untested', 'collapsed'].includes(statusOf(o)))
    throw nothing(
      `A ${statusOf(o)} shelter is not repaired; dismantle it to recover its parts.`,
    );
  if (!support(w, o)) throw nothing('The support is gone; dismantle instead.');
  if (leanToBodies(w, o).length)
    throw nothing('A person is on the floor; repair waits until it is clear.');
  const slots = leanToMembers(o)
      .filter((m) => m.broken === true || m.condition < G.sound)
      .map((m) => m.slot),
    panels = leanToPanels(run(o)).filter((p) => {
      const now = leanToPanelList(o).find((x) => x.id === p.id);
      return !now || worn(now);
    });
  if (!slots.length && !panels.length)
    throw nothing(
      'Nothing to repair: every member is sound and every panel covered.',
    );
  const plan = survey(entries(c), slots, panels);
  if (plan.deficits.length)
    throw nothing(
      `Measured shortfall for the repair: ${plan.deficits.join('; ')}.`,
    );
  if (c.actor.vitals.energy + 1e-9 < COST.work)
    throw nothing('A repair round needs 2 energy.');
  const area = panels.reduce((n, p) => n + p.area, 0),
    rounds = 2 * slots.length + Math.ceil(area - 1e-9),
    j = workCreate(c, 'repair', rounds) as Job;
  j.target = o.id;
  j.previous = statusOf(o);
  j.x = o.spatial.x;
  j.y = o.spatial.y;
  const covering = new Map<V7Stack, number>();
  for (const k of plan.cover)
    for (const t of k.takes)
      covering.set(
        t.entry.stack,
        (covering.get(t.entry.stack) ?? 0) + t.tenths,
      );
  workReserve(c, j, [
    ...plan.members.map((m) => ({ stack: m.entry.stack, quantity: 1 })),
    ...[...covering].map(([stack, n]) => ({ stack, quantity: n / 10 })),
  ]);
  const ids = [...j.escrow],
    lots = new Map<V7Stack, string>(),
    members = plan.members.map((m) => ({
      slot: m.slot,
      escrow: ids.shift() ?? '',
    }));
  for (const [stack] of covering) lots.set(stack, ids.shift() ?? '');
  j.plan = {
    members,
    cover: plan.cover.map((k) => ({
      panel: k.panel.id,
      takes: k.takes.map((t) => ({
        escrow: lots.get(t.entry.stack) ?? '',
        tenths: t.tenths,
      })),
    })),
    // The round at which each member is replaced (its second round).
    rounds: members.map((_, i) => 2 * i + 2),
  };
  for (const s of w.stacks.filter((s) => s.reservedFor === j.id))
    s.position = { ...c.actor.position };
  w.stacks = w.stacks.filter((x) => x.quantity > 0);
  o.data.workId = j.id;
  c.emit(
    EVENTS.started,
    `Repair inputs reserved: ${String(slots.length)} member(s) at 2 rounds each and ${String(Math.round(area * 100) / 100)} m2 of cover at 1 round per m2 or part; ${String(rounds)} paid rounds.`,
    { ...summary(w, j), plan: v7Json(j.plan), sources: v7Json(j.sources) },
    o.id,
  );
  return advance(c, j, true);
}
function repairRound(c: V7ActionContext, j: Job, o: V7Object): V7HandlerResult {
  const w = c.world,
    n = j.completedWork,
    removed: string[] = [],
    added: V7Data[] = [];
  j.plan.members.forEach((m, i) => {
    if (j.plan.rounds[i] !== n) return;
    const old = leanToMembers(o).find((x) => x.slot === m.slot);
    if (old) removed.push(release(w, o, old));
    o.data.members = leanToMembers(o).filter((x) => x.slot !== m.slot);
    added.push(...placeMembers(w, j, o, [m.slot], c.actor.id));
  });
  if (n === j.initialWork && j.plan.cover.length) {
    const panels = leanToPanelList(o);
    for (const k of j.plan.cover) {
      const p = panels.find((x) => x.id === k.panel);
      if (!p) continue;
      for (const l of p.lots as unknown as LeanToPiece[])
        removed.push(release(w, o, { ...l, condition: p.condition }));
      p.lots = [];
      p.laid = 0;
    }
    o.data.panels = panels;
    added.push(
      ...placeCover(
        w,
        j,
        o,
        j.plan.cover.map((k) => k.panel),
        c.actor.id,
      ),
    );
  }
  w.stacks = w.stacks.filter((s) => s.quantity > 0);
  const done = n >= j.initialWork;
  if (done) {
    j.status = 'completed';
    j.outputs = [o.id];
    o.data.workId = null;
    // Replaced members repeat the load test; new cover repeats the weather test.
    o.data.status = j.plan.members.length ? 'untested' : j.previous;
    if (j.plan.members.length) o.data.structure = { result: 'untested' };
    resetInterval(w, o);
  }
  refresh(w, o);
  c.emit(
    done ? EVENTS.repaired : EVENTS.installed,
    done
      ? `Repair finished; removed parts lie beside the high end. ${j.plan.members.length ? 'The frame needs a new load test.' : 'Weather protection is unverified until rain is measured again.'}`
      : `Paid repair round ${String(n)} of ${String(j.initialWork)}.`,
    { ...summary(w, j), removed, added: v7Json(added) },
    o.id,
  );
  sync(c.actor, j);
  return done
    ? { complete: true, remaining: 0, writes: [j.id, o.id, ...removed] }
    : { complete: false, remaining: j.remainingWork, writes: [j.id, o.id] };
}

function dismantle(c: V7ActionContext): V7HandlerResult {
  const w = c.world,
    o = shelterOf(c, true);
  idle(c, o);
  if (leanToBodies(w, o).length)
    throw nothing(
      'A person is on the floor; dismantling waits until it is clear.',
    );
  if (c.actor.vitals.energy + 1e-9 < COST.dismantle)
    throw nothing('A dismantling round needs 1 energy.');
  const j = workCreate(c, 'dismantle', 4) as Job;
  j.target = o.id;
  j.previous = statusOf(o);
  j.plan = { members: [], cover: [], rounds: [] };
  j.x = o.spatial.x;
  j.y = o.spatial.y;
  o.data.workId = j.id;
  o.data.status = 'dismantling';
  o.data.occupants = [];
  return advance(c, j, true);
}
function dismantleRound(
  c: V7ActionContext,
  j: Job,
  o: V7Object,
): V7HandlerResult {
  const w = c.world,
    n = j.completedWork,
    out: string[] = [];
  if (n === 1) {
    const panels = leanToPanelList(o);
    for (const p of panels) {
      for (const l of p.lots as unknown as LeanToPiece[])
        out.push(release(w, o, { ...l, condition: p.condition }));
      p.lots = [];
      p.laid = 0;
    }
    o.data.panels = panels;
    o.data.cover = { held: 0 };
  } else {
    const take = leanToMembers(o).filter((m) =>
      n === 2 ? m.side === 'A' : n === 3 ? m.side === 'B' : true,
    );
    for (const m of take) out.push(release(w, o, m));
    o.data.members = leanToMembers(o).filter((m) => !take.includes(m));
  }
  if (n < 4) {
    refresh(w, o);
    c.emit(
      EVENTS.removed,
      `Dismantling round ${String(n)} of 4: ${String(out.length)} part(s) laid beside the high end.`,
      { ...summary(w, j), output: out },
      o.id,
    );
    sync(c.actor, j);
    return {
      complete: false,
      remaining: j.remainingWork,
      writes: [j.id, o.id, ...out],
    };
  }
  w.objects = w.objects.filter((x) => x.id !== o.id);
  j.status = 'completed';
  c.emit(
    EVENTS.dismantled,
    'The shelter was taken down; every remaining part lies beside where its high end was, with its condition and origin. Nothing is refunded.',
    { shelter: o.id, output: out, energy: round(j.paidEnergy) },
    null,
  );
  sync(c.actor, j);
  return { complete: true, remaining: 0, writes: [j.id, ...out] };
}

/** Settles an object after its open work stopped. */
function settle(w: V7World, j: Job, o: V7Object | undefined) {
  if (!o) return;
  o.data.workId = null;
  if (j.mode === 'assemble') {
    if (!leanToMembers(o).length && !coverLots(o).length) {
      w.objects = w.objects.filter((x) => x.id !== o.id);
      return;
    }
    o.data.status = 'unfinished';
  } else if (j.mode === 'dismantle') o.data.status = 'unfinished';
  else
    o.data.status = j.plan.members.some(
      (_, i) => (j.plan.rounds[i] ?? 0) <= j.completedWork,
    )
      ? 'untested'
      : j.previous;
  refresh(w, o);
}
function cancel(c: V7ActionContext): V7HandlerResult {
  const j = workFind(c) as Job | undefined;
  if (!j || !open(j)) throw nothing('No unfinished shelter work of yours.');
  const o = c.world.objects.find((o) => o.id === j.target),
    returned = j.escrow.filter((id) =>
      c.world.stacks.some((s) => s.id === id && s.reservedFor === j.id),
    );
  j.x = c.actor.position.x;
  j.y = c.actor.position.y;
  workStop(
    c.world,
    c.actor,
    j,
    'Cancelled; reserved inputs not yet built in returned once. Spent energy and time are not refunded.',
    false,
  );
  settle(c.world, j, o);
  sync(c.actor, j);
  c.emit(
    EVENTS.cancelled,
    'Shelter work cancelled: reserved inputs not yet built in are back in your carried items, once; built-in parts stay until dismantled.',
    { ...summary(c.world, j), returned, cause: 'cancel' },
    j.target,
  );
  return { complete: true, writes: [j.id, ...returned] };
}

/** One person enters by the open high end: a clear straight path of at most 0.8 m. */
function enter(c: V7ActionContext): V7HandlerResult {
  const w = c.world,
    a = c.actor,
    id = text(c.action.args.shelter),
    o = w.objects.find((o) => o.id === id && o.kind === KIND);
  if (!o) throw nothing('shelter must name a weather lean-to in view.');
  idle(c, o);
  if (statusOf(o) !== 'complete')
    throw nothing(
      `The shelter is ${statusOf(o)}; only a tested complete shelter is entered.`,
    );
  if (leanToOccupants(o).includes(a.id))
    throw nothing('You are already inside.');
  if (leanToOccupants(o).length || leanToBodies(w, o).length)
    throw nothing('The one-person floor is taken.');
  const r = run(o),
    lieAt = leanToLie(a.radius),
    lie = leanToPoint(o.spatial, r, lieAt.x, lieAt.y),
    far = v7Distance(a.position, lie);
  if (far > G.step + 1e-9 || !leanToThroughEnd(o.spatial, r, a.position, lie))
    throw nothing(
      `Stand beside the high end within 0.8 m of the lying spot (${String(lie.x)}, ${String(lie.y)}), for example at (${String(entrance(o).x)}, ${String(entrance(o).y)}).`,
    );
  if (
    !v7SegmentClear(a.position, lie, a.radius, v7Obstacles(w)) ||
    w.actors.some(
      (x) =>
        x.id !== a.id &&
        x.vitals.health > 0 &&
        v7SegmentDistance(a.position, lie, x.position) < x.radius + a.radius,
    ) ||
    !leanToFits(o, lie, a.radius)
  )
    throw nothing('The way in is blocked.');
  if (a.vitals.energy + 1e-9 < COST.move)
    throw nothing('Entering needs 0.5 energy.');
  v7Spend(a, COST.move);
  a.angle = round(Math.atan2(lie.y - a.position.y, lie.x - a.position.x));
  a.position = { ...lie };
  o.data.occupants = [a.id];
  refresh(w, o);
  c.emit(
    EVENTS.entered,
    `${a.name} crawled in by the open high end and lies on the floor under the cover.`,
    {
      shelter: o.id,
      at: xy(lie),
      moved: round(far),
      energy: COST.move,
      view: o.data.view ?? null,
    },
    o.id,
  );
  return { complete: true, writes: [o.id] };
}
function exit(c: V7ActionContext): V7HandlerResult {
  const w = c.world,
    a = c.actor,
    o = w.objects.find(
      (o) =>
        o.kind === KIND &&
        (o.id === text(c.action.args.shelter) ||
          !text(c.action.args.shelter)) &&
        leanToOccupants(o).includes(a.id),
    );
  if (!o) throw nothing('You are not inside a weather lean-to.');
  const r = run(o),
    obstacles = v7Obstacles(w),
    out = leanToSides(o.spatial)
      .map((side) => {
        const p = leanToApproach(side);
        return leanToPoint(o.spatial, r, p.x, p.y);
      })
      .find(
        (p) =>
          !ground(w, p) &&
          v7Inside(w, p, a.radius) &&
          v7Distance(a.position, p) <= G.step + 1e-9 &&
          leanToThroughEnd(o.spatial, r, a.position, p) &&
          v7SegmentClear(a.position, p, a.radius, obstacles) &&
          w.actors.every(
            (x) =>
              x.id === a.id ||
              x.vitals.health <= 0 ||
              v7SegmentDistance(a.position, p, x.position) >=
                x.radius + a.radius,
          ),
      );
  if (!out)
    throw nothing(
      'The way out by the high end is blocked or too far; move back to the lying spot.',
    );
  if (a.vitals.energy + 1e-9 < COST.move)
    throw nothing('Leaving needs 0.5 energy.');
  v7Spend(a, COST.move);
  const moved = v7Distance(a.position, out);
  a.angle = round(Math.atan2(out.y - a.position.y, out.x - a.position.x));
  a.position = { ...out };
  o.data.occupants = leanToOccupants(o).filter((x) => x !== a.id);
  refresh(w, o);
  c.emit(
    EVENTS.exited,
    `${a.name} crawled out by the open high end.`,
    {
      shelter: o.id,
      at: xy(out),
      moved: round(moved),
      energy: COST.move,
      cause: 'exit',
    },
    o.id,
  );
  return { complete: true, writes: [o.id] };
}

/** test: a weather reading of a complete shelter, or the builder's load test of its frame. */
function test(c: V7ActionContext): V7HandlerResult {
  const w = c.world,
    o = shelterOf(c, false),
    status = statusOf(o);
  idle(c, o);
  if (['untested', 'failed'].includes(status)) {
    if (o.data.owner !== c.actor.id)
      throw nothing('Only the person who built this shelter load-tests it.');
    if (leanToBodies(w, o).length)
      throw nothing(
        'A person is on the floor; the load test waits until it is clear.',
      );
    const loads = entries(c).filter((e) => e.part === 'load');
    if (c.actor.vitals.energy + 1e-9 < COST.work)
      throw nothing('The load test needs 2 energy.');
    v7Spend(c.actor, COST.work);
    loadTest(c, o, loads);
    return { complete: true, writes: [o.id, ...loads.map((e) => e.stack.id)] };
  }
  if (status !== 'complete')
    throw nothing(
      `A ${status} shelter has nothing to test; repair or dismantle it.`,
    );
  if (c.actor.vitals.energy + 1e-9 < COST.reading)
    throw nothing('A weather test reading needs 1 energy.');
  v7Spend(c.actor, COST.reading);
  const i = (o.data.interval ?? {}) as V7Data,
    above = Number(i.above ?? 0),
    beneath = Number(i.beneath ?? 0),
    share = above > 0 ? round(beneath / above) : null,
    result =
      above < G.conclusive
        ? 'inconclusive'
        : (share ?? 1) <= G.leak
          ? 'passed'
          : 'failed',
    reading = {
      test: 'weather',
      tick: w.tick,
      by: c.actor.id,
      result,
      since: Number(i.since ?? w.tick),
      rounds: Number(i.rounds ?? 0),
      rainAbove: round(above),
      rainBeneath: round(beneath),
      runoff: round(Number(i.runoff ?? 0)),
      leakShare: share,
      cover: leanToCover(o),
    };
  log(o, reading);
  resetInterval(w, o);
  o.data.weather = reading;
  refresh(w, o);
  remember(c, `${o.id}:weather-test:${String(w.tick)}`, reading);
  c.emit(
    result === 'passed'
      ? EVENTS.passed
      : result === 'failed'
        ? EVENTS.failed
        : EVENTS.inconclusive,
    result === 'inconclusive'
      ? `Too little rain since round ${String(reading.since)} (${String(reading.rainAbove)} kg above the roof) to test the cover; protection stays unverified.`
      : `Weather test ${result} for rounds ${String(reading.since)}-${String(w.tick)}: ${String(reading.rainBeneath)} of ${String(reading.rainAbove)} kg of rain reached the floor. This holds for that interval only.`,
    { ...reading, shelter: o.id },
    o.id,
  );
  return { complete: true, writes: [o.id] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode),
    own = workFind(c) as Job | undefined;
  if (
    own &&
    open(own) &&
    c.operation?.first === false &&
    [own.mode, 'resume'].includes(mode)
  )
    return advance(c, own, false);
  if (mode === 'resume') {
    if (!own || !open(own))
      throw nothing('No unfinished shelter work of yours.');
    return advance(c, own, true);
  }
  if (mode === 'inspect') return inspect(c);
  if (mode === 'assemble') return assemble(c);
  if (mode === 'test') return test(c);
  if (mode === 'repair') return repair(c);
  if (mode === 'enter') return enter(c);
  if (mode === 'exit') return exit(c);
  if (mode === 'dismantle') return dismantle(c);
  if (mode === 'cancel') return cancel(c);
  throw nothing('Unknown shelter mode.');
}

/** Broken support or ridge: the frame comes down onto its footprint and holds nobody. */
function collapse(w: V7World, o: V7Object, why: string) {
  const occupants = leanToOccupants(o);
  o.data.status = 'collapsed';
  o.data.occupants = [];
  refresh(w, o);
  forestEvent(
    w,
    EVENTS.collapsed,
    `The frame collapsed (${why}); it gives no protection and its parts stay until dismantled.`,
    o.spatial,
    null,
    { shelter: o.id, occupants, cause: why },
    o.id,
  );
}
/** Occupancy follows the actual body: dead or moved bodies are no longer inside. */
function occupancy(w: V7World, o: V7Object) {
  for (const id of leanToOccupants(o)) {
    const a = w.actors.find((a) => a.id === id);
    if (a && a.vitals.health > 0 && leanToFits(o, a.position, a.radius))
      continue;
    o.data.occupants = leanToOccupants(o).filter((x) => x !== id);
    forestEvent(
      w,
      EVENTS.exited,
      'The occupant is no longer on the floor.',
      a?.position ?? o.spatial,
      id,
      { shelter: o.id, cause: a && a.vitals.health > 0 ? 'moved' : 'death' },
      o.id,
    );
  }
}
/** Cover wear by the simple-shelter weather law; gaps below 0.75, displaced below 0.5. */
function wear(w: V7World, o: V7Object) {
  const climate = forestClimate(w, o.spatial),
    rain = climate.indoor ? 0 : (climate.rain ?? 0),
    wind = climate.wind ?? 0,
    amount =
      SIMPLE_SHELTER_WEAR.base +
      SIMPLE_SHELTER_WEAR.rain * rain +
      SIMPLE_SHELTER_WEAR.wind * wind,
    panels = leanToPanelList(o);
  for (const p of panels) {
    if (!p.lots.length) continue;
    const before = p.condition;
    p.condition = round(Math.max(0, before - amount));
    if (before >= G.sound && p.condition < G.sound)
      forestEvent(
        w,
        EVENTS.damaged,
        `Weather wear opened gaps in cover panel ${p.id}; protection now follows the measured gaps.`,
        o.spatial,
        null,
        {
          shelter: o.id,
          panel: p.id,
          condition: p.condition,
          wear: round(amount),
        },
        o.id,
      );
    if (p.condition < G.loose) {
      const items = (p.lots as unknown as LeanToPiece[]).map((l) =>
        release(w, o, { ...l, condition: p.condition }),
      );
      p.lots = [];
      p.laid = 0;
      forestEvent(
        w,
        EVENTS.displaced,
        `Weather displaced cover panel ${p.id}; its bark lies beside the high end and the gap stays open until repaired.`,
        o.spatial,
        null,
        { shelter: o.id, panel: p.id, items },
        o.id,
      );
    }
  }
  o.data.panels = panels;
}
/** Water ledger: rain above = reaching the floor through gaps + shed as runoff + held; held
 * water evaporates at the representation's limit. */
function waterBalance(w: V7World, o: V7Object) {
  const climate = forestClimate(w, o.spatial),
    rain = climate.indoor ? 0 : (climate.rain ?? 0),
    r = run(o),
    lots = coverLots(o),
    panels = leanToPanelList(o),
    roof = leanToCover(o),
    above = rain * SHELTER_RAIN_KG * r * 2 * G.half,
    beneath = above * (1 - roof),
    intercepted = above - beneath,
    mass = lots.reduce((n, l) => n + l.mass, 0),
    solids = lots.reduce((n, l) => n + l.solids, 0),
    shed =
      solids > 0
        ? lots.reduce(
            (n, l) => n + l.solids * Number(l.waterResistance ?? 0),
            0,
          ) / solids
        : 0,
    capacity = G.hold * solids,
    cover = (o.data.cover ?? {}) as V7Data,
    water = (o.data.water ?? {}) as V7Data,
    held0 = Math.min(Number(cover.held ?? 0), capacity),
    absorbed = Math.min(
      intercepted * (1 - shed),
      Math.max(0, capacity - held0),
    ),
    runoff = intercepted - absorbed,
    evaporated = Math.min(
      held0 + absorbed,
      shelterDrying(
        w,
        o.spatial,
        panels.reduce((n, p) => n + p.area, 0) * roof,
      ),
    ),
    held = held0 + absorbed - evaporated,
    saturated = capacity > 0 && rain > 0 && held0 + absorbed + 1e-9 >= capacity,
    total = (k: string, x: number) => round(Number(water[k] ?? 0) + x);
  o.data.cover = {
    mass: round(mass),
    solids: round(solids),
    held: round(held),
    capacity: round(capacity),
    waterShare: mass > 0 ? round((mass - solids + held) / (mass + held)) : 0,
  };
  o.data.water = {
    tick: w.tick,
    rain: round(rain),
    above: round(above),
    beneath: round(beneath),
    runoff: round(runoff),
    absorbed: round(absorbed),
    evaporated: round(evaporated),
    saturated,
    totalAbove: total('totalAbove', above),
    totalBeneath: total('totalBeneath', beneath),
    totalRunoff: total('totalRunoff', runoff),
    totalEvaporated: total('totalEvaporated', evaporated),
  };
  if (statusOf(o) === 'complete') {
    const i = (o.data.interval ?? { since: w.tick }) as V7Data;
    o.data.interval = {
      since: Number(i.since ?? w.tick),
      above: round(Number(i.above ?? 0) + above),
      beneath: round(Number(i.beneath ?? 0) + beneath),
      runoff: round(Number(i.runoff ?? 0) + runoff),
      rounds: Number(i.rounds ?? 0) + 1,
    };
    if (beneath > 0 && !(Number(water.beneath ?? 0) > 0))
      forestEvent(
        w,
        EVENTS.leaking,
        `Rain is reaching the floor through gaps in the cover: ${String(round(beneath))} kg this round.`,
        o.spatial,
        null,
        { shelter: o.id, beneath: round(beneath), cover: roof },
        o.id,
      );
  }
}

function environment(w: V7World) {
  for (const j of jobs(w).filter(open)) {
    const a = w.actors.find((a) => a.id === j.owner);
    if (!a) continue;
    for (const s of w.stacks.filter((s) => s.reservedFor === j.id))
      s.position = { ...a.position };
    if (j.status === 'active' && j.lastPaid < w.tick) {
      j.status = 'paused';
      j.reason =
        'Not worked this round; completed rounds and reserved inputs are kept.';
      forestEvent(
        w,
        EVENTS.paused,
        'Shelter work paused because it was not worked this round; nothing was charged.',
        a.position,
        a.id,
        summary(w, j),
        j.target,
      );
      const e = w.events.at(-1);
      if (e?.type === EVENTS.paused) e.interface = ID;
    }
    sync(a, j);
  }
  for (const o of shelters(w)) {
    occupancy(w, o);
    if (
      !support(w, o) &&
      leanToMembers(o).length &&
      statusOf(o) !== 'collapsed'
    )
      collapse(w, o, 'the support is gone');
    if (coverLots(o).length) wear(w, o);
    waterBalance(w, o);
    refresh(w, o);
  }
}

/** ex27: Ivo's simple weather shelter. */
export const LONG_EX27_LEAN_TO: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Assemble a one-person lean-to of fallen branches and bark against a standing tree: a paid fit check, exact escrow, four frame and six cover rounds and a load test into one shelter object, explicit entry and exit, rain and wind protection for the occupant through a gated exposure hook, a water ledger and weather test, cover wear and displacement, repair and dismantling.',
  reuse: {
    experiment:
      'ex24 construct-weather-shelter@1 (exact escrow, staged paid rounds into one object, part provenance and release, rated rain and wind shields, water ledger, wear and gap rule, never-stacking gated exposure hook); ex15 simple-shelter@1 (bark 0.5 m2 per unit, branch as one 2 m member, weather wear law); ex16 bark-separation@1 (the 2 m member basis); ex10 resting-shelter@1 (wind-driven rain slant, material-geometry law version 2); ex21 small-combustion-source@1 (unit composition, rigidity limit); ex27 prepare-food-portions@1 (work, pause, resume, cancel and death pattern)',
    source:
      'long-ex24-weather-shelter.ts and its physics (WEATHER_SHELTER rating and shields, SHELTER_RAIN_KG, shelterDrying, shelterRainMmPerHour, shelterWindMs); long-simple-shelter.ts (SIMPLE_SHELTER_WEAR); long-shelter-exposure.ts and long-branch-screen-exposure.ts (hook pattern); long-bark-separation.ts; open-shelter-material.ts; long-ex21-small-combustion-physics.ts (smallFireComposition); long-ex19-material-contact.ts (ex19MaterialGround); forest-thermal.ts (shelterTemperature); open-physical.ts (openConditions, openMaterial); collective-work.ts; material-lots.ts; open-foundation.ts (openRemember)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the lean-to geometry against a standing tree, member and cover measures, the load test, explicit entry and exit, the occupant exposure hook gated on this revision, the weather test interval, repair and the drawing record.',
  },
  abilities: [
    {
      id: ID,
      name: 'Assemble a simple weather shelter',
      function:
        "Build, test, enter, leave, repair or dismantle a one-person lean-to: a fallen-branch ridge from a standing tree's low fork to the ground, ribs both sides, overlapping bark.",
      equivalence: 'shelter:fork-ridge-bark-lean-to:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          support: { type: 'string' },
          orientation: { type: 'number', minimum: 0, maximum: 360 },
          shelter: { type: 'string' },
          materials: {
            type: 'array',
            items: v7ObjectSchema({
              target: { type: 'string' },
              quantity: { type: 'number', minimum: 0.1 },
              part: { type: 'string', enum: [...PARTS] },
            }),
          },
          processId: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: {
        support: 'optional-exact-visible',
        shelter: 'optional-exact-visible',
        materials: 'owned',
      },
      prerequisites: [],
      learning: 3,
      costs:
        'Study 3 rounds. assemble: support (a visible standing tree in reach, not fallen branches), orientation (degrees from the tree along the ridge), materials [{target, quantity, part}] of own plain items: 1 ridge and 8 rib whole fallen-branch units, 5.2 bark as cover. Wrong items or shortfalls are refused at no cost. Round 1 is the fit check (1 energy; a failed check reserves nothing), then 4 frame, 6 cover and 1 load-test rounds at 2 energy (12 rounds, 23 energy); the same action continues, resume pays the next round, cancel is free. inspect (site or shelter): 1 energy. test: 1 energy reads rain above and below since the last reading; 2 energy load-tests an untested frame, with optional own load units. enter, exit: 0.5 energy. repair (builder): 2 rounds per ridge or rib, 1 per m2 of cover, 2 energy each. dismantle (builder, empty): 4 rounds at 1 energy. Too little energy pauses.',
      effects:
        "The ridge (2 m) rests in a fork assumed 0.8 m up, 0.1 m out from the tree, and on the ground 1.83 m away; ribs every 0.5 m on both sides, feet 0.5 m out; bark covers 0.5 m2 a unit, overlapped. Inputs move into one shelter with their mass and origin. The load test bends ridge and ribs (wood 45 MPa less 60% of its water share, safety 2) under their weight, the cover's full water and any load, and records deflection; an overloaded member breaks and stays as a fragment; a broken ridge collapses the frame. Only a tested shelter admits one occupant, crawling in beside the tree. For that body the cover above cuts rain chill up to 80% and the whole cover wind chill up to 50%, less for gaps, a saturated cover or wind into the open end; air and cold are unchanged; over 5 mm/h or 5 m/s, water on the floor or a second body void it. Bark sheds 90% of rain, holds the rest up to its dry mass and dries; cover wears 0.0005 + 0.002 x (rain + wind) a round: gaps below 0.75, displaced below 0.5. Cancel returns unbuilt inputs once; death drops them where you died. No reward or refund.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The test events never carry a qualified flag: building or testing earns no milestone.
      practiceEvidence: EVENTS.passed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: null,
        interruption: 'cancel',
        progress:
          'assemble: a fit check, then 11 paid rounds kept across interruption; repair and dismantle likewise; other modes take one round.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  visualComponents: [],
  events: Object.values(EVENTS),
  resources: [],
  satisfaction: [],
  afterEnvironment: environment,
  onDeath(w, a) {
    for (const j of jobs(w).filter((j) => j.owner === a.id && open(j))) {
      const o = w.objects.find((o) => o.id === j.target);
      j.x = a.position.x;
      j.y = a.position.y;
      workStop(
        w,
        a,
        j,
        'Performer died; reserved inputs not yet built in lie where the person died.',
        true,
      );
      settle(w, j, o);
      forestEvent(
        w,
        EVENTS.cancelled,
        'Shelter work ended by death: reserved inputs not yet built in lie where the person died, once; built-in parts stay at the site. Nothing is refunded.',
        a.position,
        a.id,
        { ...summary(w, j), cause: 'death' },
        j.target,
      );
      sync(a, j);
    }
    for (const o of shelters(w).filter((o) =>
      leanToOccupants(o).includes(a.id),
    )) {
      o.data.occupants = leanToOccupants(o).filter((x) => x !== a.id);
      refresh(w, o);
      forestEvent(
        w,
        EVENTS.exited,
        'Occupancy ended by death; the shelter stays as it is.',
        a.position,
        a.id,
        { shelter: o.id, cause: 'death' },
        o.id,
      );
    }
  },
};

/** Pure added exports for bounded-local-thermal-protection@1, which quotes this handler's own
 * round costs and stages; nothing above changed. */
export { COST as LEAN_TO_COST, STAGES as LEAN_TO_STAGES };
