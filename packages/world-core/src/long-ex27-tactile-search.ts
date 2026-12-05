import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Spatial,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Clone, v7Id, v7RoundNumber } from './continuous-data.js';
import {
  v7Obstacles,
  v7ShapesOverlap,
  v7Visible,
} from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { forestPhysiology } from './forest-environment.js';
import { FOREST_BASE } from './forest-foundation.js';
import { COLD_RESPONSE } from './long-ex27-cold-response-physics.js';
import { LOCAL_SCAN } from './long-ex27-local-scan.js';
import { foodAssessmentRehearse } from './long-ex27-food-assessment.js';
import {
  handExaminationEntity,
  handExaminationPreview,
} from './long-ex27-hand-examination.js';
import type {
  HandExaminationPatch,
  HandExaminationReason,
} from './long-ex27-hand-examination.js';
import {
  TACTILE_EXAMINATION_PATHS,
  tactileExaminationSense,
} from './long-ex27-tactile-examination.js';
import type { TactileExaminationTouch } from './long-ex27-tactile-examination.js';

/** ex27: search reachable surfaces by touch. search sweeps one reachable floor patch (side at
 * most 0.1 m, depth 0) once, in five lanes from the near edge, without moving and without
 * needing light. It shares examine-material-by-touch@1's reach from the body's surface, hand path
 * and known-geometry key (pure exports), and needs a hand path established by light or by a
 * tactile-assess of the unchanged patch. A contact is the swept band covering a loose item's
 * represented resting point; items outside the swept band are never reported. A contacted item is
 * nudged and returned (displacement 0); touch reports its firmness and wetness from the
 * material's represented hardness and moisture, and identity only as ordinary sight gives it in
 * adequate light. The sweep stops at a wall or fixed object in the patch, or at the energy
 * ceiling, and reports covered, obstructed and unexamined lanes. collect is a separate step for
 * an identified item or source: the existing pickup or gather handler, rehearsed on a discarded
 * copy, makes the exact transfer and charges its own cost. The safety dependency is resolved by
 * keeping the existing lines (body 7, the next update's 7 and health 20): the world represents no
 * hand temperature, contact heat flow, grip, motor control or withdrawal capacity, so a distinct
 * cold-compatible contact rule cannot be grounded. Nothing is created, eaten or rewarded. */

const ID = 'search-surfaces-by-touch';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
const STATE = `long:work:${ID}`;
const REPORTS = `long:${ID}:reports`;
const KNOWLEDGE = `${ID}:report`;
const MODES = ['search', 'collect', 'resume', 'cancel'] as const;
const P = {
  /** World Agent specification: one round and at most 0.5 energy a footprint, keeping 10;
   * health 20 is the collapse line; body 7 is where cold damage begins. */
  search: 0.5,
  reserve: COLD_RESPONSE.reserve,
  collapse: COLD_RESPONSE.collapse,
  cold: COLD_RESPONSE.cold,
  light: LOCAL_SCAN.light,
  hand: 0.65,
  side: 0.1,
  minSide: 0.01,
  /** One slow sweep in five equal lanes from the near edge; each lane costs 0.1 energy. */
  lanes: 5,
  keep: 8,
} as const;
const LANE = round(P.search / P.lanes);
const EVENTS = {
  started: 'touch-search-started',
  contact: 'touch-search-contact',
  obstruction: 'touch-search-obstruction',
  partial: 'touch-search-partial-stop',
  negative: 'touch-search-negative',
  completed: 'touch-search-completed',
  acquired: 'touch-search-acquired',
  refused: 'touch-search-refused',
  interrupted: 'touch-search-interrupted',
  cancelled: 'touch-search-cancelled',
} as const;
const FEEL: Record<string, string> = {
  ':': 'hard, rough rock surface',
  f: 'soft ground surface',
  '.': 'soft ground surface',
  ',': 'wet, soft ground surface',
};
/** The safety dependency, resolved explicitly. */
const SAFETY = {
  resolution:
    'existing lines kept: body 7+, the next ordinary body update 7+ and health 20+ before any contact',
  obstacle:
    "the world represents body core temperature, energy, health, this motion's energy and the patch's air temperature and moisture, but no hand or skin temperature, no heat flow through a touched surface, no cold-dependent grip, motor control or ability to withdraw the hand, and no pain; body 7 is the only represented line where cold harm begins, so no distinct cold-compatible contact rule can be grounded and none is implemented",
  hunger:
    'the health-20 line is also reached by ordinary hunger damage; nothing here lowers that damage',
};
const NEVER =
  'no movement, digging, reaching into cavities, lifting fixed objects, eating or tasting; creates or reveals no food; no nutrition, warmth, healing, comfort or reward';
const UNKNOWN = [
  'composition, toxicity and edibility are not revealed by touch',
  'sharpness, irritation and pain are not represented: unknown, never presumed safe',
  'unexamined lanes say nothing about what lies there',
];

type Mode = 'search' | 'collect';
type Status =
  | 'refused'
  | 'searching'
  | 'completed-negative'
  | 'contact-observed'
  | 'partial-stop'
  | 'acquired'
  | 'interrupted'
  | 'cancelled';
type Reason = HandExaminationReason;
type Touch = TactileExaminationTouch;
interface Sweep {
  axis: 'x' | 'y';
  lanes: number;
  allowed: number;
  covered: number;
  obstructedBy: string[];
  attempted: number;
  paid: number;
  contacts: V7Stack[];
  stop: string;
}
interface SearchRecord extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  mode: Mode;
  status: Status;
  purpose: string;
  target: string | null;
  targetRevision: string;
  patch: HandExaminationPatch;
  key: string;
  maxEnergy: number;
  startTick: number;
  endTick: number | null;
  paidEnergy: number;
  committed: boolean;
  coveredLanes: number;
  report: string | null;
  stopReason: string | null;
}

function round(x: number) {
  return v7RoundNumber(x);
}
const two = (x: number) => x.toFixed(2);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const open = (r: SearchRecord | null): r is SearchRecord =>
  !!r && r.status === 'searching';
const strings = (a: V7Actor, key: string): string[] => {
  const raw = a.extensionState[key];
  return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
};
function record(a: V7Actor): SearchRecord | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as SearchRecord) : null;
}
function reports(a: V7Actor): V7Data[] {
  const raw = a.extensionState[REPORTS];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}
const lit = (w: V7World, a: V7Actor, at: { x: number; y: number }) => {
  const k = forestClimate(w, at);
  return (
    (k.indoor ? k.light : k.daylight) > P.light && v7Visible(w, a.position, at)
  );
};
/** Lanes the energy ceiling allows (0.1 energy each, at most five). */
const allowance = (maxEnergy: number) =>
  Math.min(P.lanes, Math.floor(maxEnergy / LANE + 1e-9));
const band = (v: number, cuts: [number, string][], last: string) =>
  cuts.find(([c]) => v < c)?.[1] ?? last;

/** The next ordinary body update on a discarded copy of the world after spending `cost`. */
function after(w: V7World, a: V7Actor, cost: number) {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id);
  if (!me) return null;
  me.vitals.energy = round(Math.max(0, me.vitals.energy - cost));
  forestPhysiology(copy, me);
  return {
    temperature: round(me.vitals.temperature),
    health: round(me.vitals.health),
  };
}

/** The body lines every contact step keeps, with the next update previewed at its cost. */
function bodyChecks(
  a: V7Actor,
  next: { temperature: number; health: number } | null,
): Reason[] {
  const v = a.vitals,
    out: Reason[] = [],
    add = (code: string, why: string) => out.push({ code, text: why });
  if (v.health < P.collapse)
    add(
      'health-below-20',
      `your health ${two(v.health)} is below 20: the body has collapsed`,
    );
  if (v.temperature < P.cold)
    add(
      'body-below-7',
      `your body temperature ${two(v.temperature)} is below 7, where cold damage has begun: hand contact is refused`,
    );
  if (!next) add('no-body', 'your body could not be found');
  else if (next.temperature < P.cold)
    add(
      'predicted-below-7',
      `the ordinary body update this round would bring your temperature to ${two(next.temperature)}, below 7`,
    );
  if (next && next.health < P.collapse)
    add(
      'predicted-health-below-20',
      `the ordinary body update this round would bring your health to ${two(next.health)}, below 20`,
    );
  return out;
}

/** One slow sweep, lane by lane from the near edge; pure. A lane meeting a wall, terrain obstacle
 * or fixed object stops the sweep there; the energy ceiling stops it before a lane it cannot pay. */
function sweep(w: V7World, a: V7Actor, t: Touch, maxEnergy: number): Sweep {
  const p = t.s.patch,
    h = p.side / 2,
    dx = p.x - a.position.x,
    dy = p.y - a.position.y,
    axis: 'x' | 'y' = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y',
    dir = (axis === 'x' ? dx : dy) >= 0 ? 1 : -1,
    width = p.side / P.lanes,
    walls = v7Obstacles(w),
    allowed = allowance(maxEnergy);
  let covered = 0;
  const obstructedBy: string[] = [];
  for (let i = 0; i < allowed; i++) {
    const offset = dir * (-h + width * (i + 0.5)),
      lane: V7Spatial = {
        x: axis === 'x' ? p.x + offset : p.x,
        y: axis === 'y' ? p.y + offset : p.y,
        angle: 0,
        shape: {
          kind: 'rectangle',
          width: axis === 'x' ? width : p.side,
          height: axis === 'x' ? p.side : width,
        },
        solid: true,
        interaction: 0,
        entrances: [],
      };
    obstructedBy.push(
      ...t.s.objects
        .filter((o: V7Object) =>
          v7ShapesOverlap(lane, { ...o.spatial, solid: true }),
        )
        .map((o) => o.id),
    );
    if (walls.some((o) => v7ShapesOverlap(lane, o)))
      obstructedBy.push('wall or terrain obstacle');
    if (obstructedBy.length) break;
    covered++;
  }
  const near = (axis === 'x' ? p.x : p.y) - dir * h,
    far = near + dir * width * covered,
    lo = Math.min(near, far) - 1e-9,
    hi = Math.max(near, far) + 1e-9;
  const contacts = covered
    ? t.s.items.filter((x) => {
        const v = axis === 'x' ? x.position.x : x.position.y;
        return v >= lo && v <= hi;
      })
    : [];
  const attempted = covered + (obstructedBy.length ? 1 : 0);
  return {
    axis,
    lanes: P.lanes,
    allowed,
    covered,
    obstructedBy: [...new Set(obstructedBy)],
    attempted,
    paid: round(LANE * attempted),
    contacts,
    stop: obstructedBy.length
      ? `the hand met ${[...new Set(obstructedBy)].join(', ')} in lane ${String(covered + 1)} and stopped; no probing behind it`
      : covered < P.lanes
        ? `the energy ceiling allowed ${String(covered)} of ${String(P.lanes)} lanes`
        : 'the whole footprint was swept once at the surface',
  };
}

/** Every reason a search may not run now, in order; the first is the refusal. */
function searchChecks(
  w: V7World,
  a: V7Actor,
  t: Touch,
  purpose: string,
  maxEnergy: number,
  maxRounds: number,
): Reason[] {
  const v = a.vitals,
    out: Reason[] = [],
    add = (code: string, why: string) => out.push({ code, text: why });
  if (v.health <= 0) return [{ code: 'not-alive', text: 'you are not alive' }];
  const planned = round(LANE * allowance(maxEnergy)),
    need = round(planned + P.reserve);
  if (!purpose) add('no-purpose', 'state a purpose for the search');
  if (allowance(maxEnergy) < 1)
    add(
      'energy-ceiling',
      `the energy ceiling ${String(maxEnergy)} is below one lane's ${String(LANE)}`,
    );
  if (maxRounds < 1)
    add(
      'time-ceiling',
      'the time ceiling is below the one round a sweep takes',
    );
  if (v.energy + 1e-8 < need)
    add(
      `energy-below-${String(need)}`,
      `energy ${two(v.energy)} is below ${String(need)}: the sweep costs up to ${String(planned)} and keeps 10`,
    );
  out.push(...bodyChecks(a, handExaminationPreview(w, a, 'hand-trial')));
  if (t.water)
    add('submerged', 'the patch is open or shallow water: submerged contact');
  if (!t.reach)
    add(
      'out-of-reach',
      `the hand would have to reach ${two(t.hand)} m beyond your body, more than ${String(P.hand)} m; you do not move`,
    );
  if (!t.s.sight || !t.path)
    add(
      'obstructed-path',
      'a wall, solid object or terrain obstacle lies on the hand path to the patch',
    );
  if (t.s.hot.length)
    add(
      'hot-surface',
      `a burning or smoldering fire bed (${t.s.hot.join(', ')}) touches the patch`,
    );
  if (t.occupants.length)
    add(
      'occupied',
      'another person occupies the patch or the hand path: no contact with a person',
    );
  if (
    !out.some((x) => x.code === 'obstructed-path') &&
    !t.lit &&
    !strings(a, TACTILE_EXAMINATION_PATHS).includes(t.key)
  )
    add(
      'hand-path-unknown',
      'the hand path is not established: neither light to see it nor a tactile-assess (examine-material-by-touch) of this unchanged patch',
    );
  return out;
}

function meta(
  w: V7World,
  a: V7Actor,
  r: {
    actionId: string | null;
    mode: string;
    status: Status;
    start: number | null;
    end: number | null;
  },
  t: Touch | null,
  extra: {
    reasons?: Reason[];
    s?: Sweep;
    paid?: number;
    performed?: boolean;
    contact?: V7Data[];
    target?: string | null;
    revision?: string | null;
  } = {},
): V7Data {
  const s = extra.s ?? null,
    p = t?.s.patch ?? null,
    h = p ? p.side / 2 : 0,
    performed = !!extra.performed;
  return {
    operation: ID,
    actor: a.id,
    round: w.tick,
    actionId: r.actionId,
    mode: r.mode,
    status: r.status,
    position: { x: round(a.position.x), y: round(a.position.y) },
    targetReference: extra.target ?? t?.s.inside?.id ?? null,
    targetRevision:
      extra.revision ??
      (t ? (t.s.inside?.revision ?? 'foundation-forest@1') : null),
    patch: p,
    bounds: p
      ? {
          minX: round(p.x - h),
          maxX: round(p.x + h),
          minY: round(p.y - h),
          maxY: round(p.y + h),
          depth: 0,
        }
      : null,
    coverage: s
      ? {
          lanes: s.lanes,
          covered: s.covered,
          obstructed: s.obstructedBy.length ? 1 : 0,
          unexamined: s.lanes - s.covered - (s.obstructedBy.length ? 1 : 0),
          fraction: round(s.covered / s.lanes),
          area: p ? round((p.area * s.covered) / s.lanes) : 0,
        }
      : null,
    elapsedWork: {
      energy: extra.paid ?? 0,
      rounds: performed ? 1 : 0,
    },
    contactEvidence: extra.contact ?? [],
    confidence:
      r.status === 'completed-negative'
        ? 'no loose item rests in the swept lanes'
        : performed
          ? 'contact certain; identity only as ordinary sight gives it'
          : 'none',
    outcome: r.status,
    reasonCodes: (extra.reasons ?? []).map((x) => x.code),
    reward: 'none',
    visual: {
      component: 'touch-search',
      state: r.status,
      handMotion: performed && r.mode === 'search',
      footprintShown: performed && !!s && s.covered > 0,
      darknessKept: true,
      foodShown: false,
      edibleIcon: false,
      inHand: r.status === 'acquired',
      eatingShown: false,
      nutritionShown: false,
      animate: false,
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

function refuse(
  c: V7ActionContext,
  mode: string,
  reasons: Reason[],
  t: Touch | null,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    first = reasons[0]?.text ?? 'refused',
    body = reasons.some((x) =>
      [
        'body-below-7',
        'predicted-below-7',
        'health-below-20',
        'predicted-health-below-20',
      ].includes(x.code),
    );
  say(
    w,
    a,
    EVENTS.refused,
    `Search refused before any cost: ${first}. Nothing was spent and nothing was touched.${
      reasons.length > 1
        ? ` Also: ${reasons
            .slice(1)
            .map((x) => x.text)
            .join('; ')}.`
        : ''
    }${body ? ` ${SAFETY.resolution}; ${SAFETY.obstacle}.` : ''} This says nothing about what lies around you.`,
    {
      ...meta(
        w,
        a,
        {
          actionId: null,
          mode,
          status: 'refused',
          start: w.tick,
          end: w.tick,
        },
        t,
        { reasons },
      ),
      reason: first,
      safety: body ? SAFETY : null,
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

function interrupt(
  w: V7World,
  a: V7Actor,
  r: SearchRecord,
  status: 'interrupted' | 'cancelled',
  reason: string,
): void {
  r.status = status;
  r.endTick = w.tick;
  r.stopReason = reason;
  say(
    w,
    a,
    status === 'cancelled' ? EVENTS.cancelled : EVENTS.interrupted,
    `Search ${r.actionId} ended (${reason}). ${r.committed ? `The ${String(r.paidEnergy)} energy paid stays spent and ${String(r.coveredLanes)} swept lane(s) stay recorded` : 'Nothing had been spent and no lane was swept'}; nothing is refunded.`,
    {
      ...meta(
        w,
        a,
        {
          actionId: r.actionId,
          mode: r.mode,
          status,
          start: r.startTick,
          end: w.tick,
        },
        null,
        { paid: r.paidEnergy, target: r.target, revision: r.targetRevision },
      ),
      patch: r.patch,
      cause: reason,
      paidEnergy: r.paidEnergy,
    },
    r.actionId,
  );
}

/** One contacted loose item: firmness and wetness felt; identity only by sight in light. */
function contactOf(c: V7ActionContext, t: Touch, x: V7Stack): V7Data {
  const res = c.world.resources.find((r) => r.id === x.resource),
    hardness = res?.properties?.hardness ?? null,
    moisture = res?.properties?.moisture ?? null,
    felt = {
      firmness:
        hardness === null
          ? 'not represented'
          : band(
              hardness,
              [
                [1, 'yields to light pressure'],
                [4, 'firm'],
              ],
              'hard',
            ),
      wetness:
        moisture === null
          ? 'not represented'
          : band(
              moisture,
              [
                [0.3, 'dry'],
                [0.7, 'damp'],
              ],
              'moist',
            ),
      shape: 'not represented for loose items: unknown',
      handling: 'nudged gently and returned; displacement 0; not lifted',
    };
  if (t.lit)
    return {
      ...handExaminationEntity(c, t.s, x),
      felt,
      identified: true,
      confidence: 'kind as ordinary sight labels it; nothing beyond it',
    };
  return {
    id: x.id,
    kind: 'loose object contact',
    felt,
    identity:
      'not established: touch alone does not identify material and the light is too low to see it',
    identified: false,
    confidence: 'contact certain; identity none',
    safeEdibility: 'not established: unknown material is not food',
    acquisition: 'not acquired: collect needs an identified item',
  };
}

function search(
  c: V7ActionContext,
  t: Touch,
  r: SearchRecord,
  maxRounds: number,
): V7HandlerResult {
  const { world: w, actor: a } = c;
  a.extensionState[STATE] = r;
  // Recheck immediately before contact; a failure here ends the step before commitment, free.
  const late = searchChecks(w, a, t, r.purpose, r.maxEnergy, maxRounds);
  if (late.length) {
    interrupt(
      w,
      a,
      r,
      'interrupted',
      `before commitment: ${late[0]?.text ?? ''}`,
    );
    return { complete: true, writes: [] };
  }
  const s = sweep(w, a, t, r.maxEnergy),
    k = forestClimate(w, t.s.patch);
  v7Spend(a, s.paid);
  r.paidEnergy = s.paid;
  r.committed = true;
  r.coveredLanes = s.covered;
  const run = { actionId: r.actionId, mode: 'search', start: r.startTick },
    base = { paid: s.paid, performed: true, s, target: r.target };
  say(
    w,
    a,
    EVENTS.started,
    `Sweeping the ${two(t.s.patch.side)} m footprint at (${two(t.s.patch.x)}, ${two(t.s.patch.y)}) by touch at depth 0; you stay where you are.`,
    meta(w, a, { ...run, status: 'searching', end: null }, t, base),
    r.actionId,
  );
  const contacts = s.contacts.map((x) => contactOf(c, t, x));
  for (const x of contacts)
    say(
      w,
      a,
      EVENTS.contact,
      `Contact: a loose object (${text((x.felt as V7Data).firmness)}, ${text((x.felt as V7Data).wetness)}); ${x.identified ? text(x.identity) : 'identity not established'}. Returned where it lay.`,
      {
        ...meta(w, a, { ...run, status: 'searching', end: null }, t, {
          ...base,
          contact: [x],
        }),
        contact: x,
      },
      r.actionId,
    );
  if (s.obstructedBy.length)
    say(
      w,
      a,
      EVENTS.obstruction,
      `Obstruction: ${s.stop}.`,
      {
        ...meta(w, a, { ...run, status: 'searching', end: null }, t, base),
        obstructedBy: s.obstructedBy,
      },
      r.actionId,
    );
  const status: Status =
    s.covered < P.lanes
      ? 'partial-stop'
      : contacts.length
        ? 'contact-observed'
        : 'completed-negative';
  const ground = [
    ...new Set(t.s.kinds.map((g) => FEEL[g] ?? 'ground surface')),
  ];
  const measured: V7Data = {
    lanesCovered: s.covered,
    lanes: s.lanes,
    areaCovered: round((t.s.patch.area * s.covered) / s.lanes),
    depthReached: 0,
    displacement: 0,
    looseObjectContacts: contacts.length,
    surfaceFeel: ground.join(', '),
    dampness: round(k.moisture),
    temperatureAtPatch: k.temperature,
    light: t.s.light,
  };
  const report: V7Data = {
    report: r.actionId,
    actor: a.id,
    mode: 'search',
    purpose: r.purpose,
    observedAt: w.tick,
    viewpoint: { x: round(a.position.x), y: round(a.position.y) },
    target: r.target,
    targetRevision: r.targetRevision,
    patch: t.s.patch,
    sweepAxis: s.axis,
    coverage: {
      covered: s.covered,
      obstructed: s.obstructedBy.length ? 1 : 0,
      unexamined: s.lanes - s.attempted,
    },
    obstructedBy: s.obstructedBy,
    contacts,
    measured,
    unknown: [
      ...UNKNOWN,
      ...(t.lit ? [] : ['low light: contacts stay unidentified']),
    ],
    negativeScope: contacts.length
      ? null
      : `only the ${String(s.covered)} swept lane(s) of this footprint; nothing beyond them`,
    result: status,
    stopReason: s.stop,
    safety: SAFETY.resolution,
    never: NEVER,
    paid: { energy: s.paid, rounds: 1 },
  };
  r.status = status;
  r.endTick = w.tick;
  r.report = r.actionId;
  r.stopReason = s.stop;
  const type =
    status === 'partial-stop'
      ? EVENTS.partial
      : status === 'completed-negative'
        ? EVENTS.negative
        : EVENTS.completed;
  const evidence = say(
    w,
    a,
    type,
    `Touch search ${status === 'partial-stop' ? 'stopped early' : 'finished'} (${String(s.paid)} energy, 1 round): ${String(s.covered)} of ${String(s.lanes)} lanes swept; ${contacts.length ? `${String(contacts.length)} loose object contact(s), returned where they lay` : 'no loose object in the swept lanes'}. ${s.stop}. Nothing uncovered or taken.`,
    {
      ...meta(w, a, { ...run, status, end: w.tick }, t, {
        ...base,
        contact: contacts,
      }),
      report,
      paidEnergy: s.paid,
    },
    r.actionId,
  );
  remember(w, a, r, report, evidence);
  return { complete: true, writes: [] };
}

function remember(
  w: V7World,
  a: V7Actor,
  r: SearchRecord,
  report: V7Data,
  evidence: string | null,
): void {
  a.extensionState[REPORTS] = [...reports(a), report].slice(-P.keep);
  a.memory.knowledge ??= {};
  a.memory.knowledge[KNOWLEDGE] = {
    key: KNOWLEDGE,
    subject: ID,
    property: r.mode === 'search' ? 'touch search' : 'collection',
    value: {
      report: r.actionId,
      mode: r.mode,
      target: r.target ?? 'floor patch',
      patch: r.patch,
      result: r.status,
      lanesCovered: r.coveredLanes,
    },
    method: r.mode === 'search' ? 'touch' : 'pickup or gather',
    condition: `round ${String(w.tick)}`,
    evidence: evidence ?? '',
    tick: w.tick,
    verified: false,
  };
}

function bounds(c: V7ActionContext): {
  patch: HandExaminationPatch;
  error: string | null;
} {
  const { actor: a, action } = c,
    num = (key: string, d: number) =>
      action.args[key] === undefined ? d : Number(action.args[key]),
    side = num('side', P.side),
    x = num('x', a.position.x),
    y = num('y', a.position.y);
  const patch: HandExaminationPatch = {
    x: round(x),
    y: round(y),
    side: round(side),
    area: round(side * side),
    depth: 0,
  };
  if (!(side >= P.minSide && side <= P.side + 1e-12))
    return { patch, error: 'side is 0.01 to 0.1 m (at most 0.01 m2)' };
  if (!Number.isFinite(x) || !Number.isFinite(y))
    return { patch, error: 'x and y are numbers' };
  return { patch, error: null };
}
const ceilings = (c: V7ActionContext) => {
  const e = c.action.args.maxEnergy,
    t = c.action.args.maxRounds;
  return {
    maxEnergy: e === undefined ? P.search : Math.min(P.search, Number(e)),
    maxRounds: t === undefined ? 1 : Number(t),
  };
};

function request(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c,
    purpose = text(action.args.purpose).trim(),
    target = text(action.args.target).replace(/^object:/, '') || null,
    { maxEnergy, maxRounds } = ceilings(c);
  const { patch, error } = bounds(c);
  if (error)
    return refuse(c, 'search', [{ code: 'bounds', text: error }], null);
  const t = tactileExaminationSense(w, a, null, patch);
  const reasons = searchChecks(w, a, t, purpose, maxEnergy, maxRounds);
  if (target && t.s.inside?.id !== target)
    reasons.push({
      code: 'unknown-target',
      text: `the patch does not lie within ${target}; give the place it lies in or no target`,
    });
  if (reasons.length) return refuse(c, 'search', reasons, t);
  const prior = record(a);
  if (open(prior))
    interrupt(w, a, prior, 'interrupted', 'superseded by a new request');
  return search(
    c,
    t,
    {
      operation: ID,
      actionId: v7Id(w, 'search'),
      actor: a.id,
      mode: 'search',
      status: 'searching',
      purpose,
      target: t.s.inside?.id ?? null,
      targetRevision: t.s.inside?.revision ?? 'foundation-forest@1',
      patch: t.s.patch,
      key: t.key,
      maxEnergy,
      startTick: w.tick,
      endTick: null,
      paidEnergy: 0,
      committed: false,
      coveredLanes: 0,
      report: null,
      stopReason: null,
    },
    maxRounds,
  );
}

/** The item or source is identified when ordinary sight shows it in adequate light now, or (an
 * item) when your own committed search identified that exact item. */
function identified(
  w: V7World,
  a: V7Actor,
  id: string,
  at: { x: number; y: number },
) {
  if (lit(w, a, at)) return true;
  return reports(a).some(
    (r) =>
      Array.isArray(r.contacts) &&
      r.contacts.some((x) => isData(x) && x.id === id && x.identified === true),
  );
}

/** A separate explicit step: the existing pickup or gather handler, rehearsed first on a
 * discarded copy, makes the exact atomic transfer and charges its own coded cost. */
function collect(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c,
    purpose = text(action.args.purpose).trim(),
    target = text(action.args.target).replace(/^(item|object):/, ''),
    { maxEnergy, maxRounds } = ceilings(c),
    quantity =
      action.args.quantity === undefined
        ? undefined
        : Number(action.args.quantity);
  const item =
      w.stacks.find((s) => s.id === target && s.owner === null) ?? null,
    source = item ? null : (w.objects.find((o) => o.id === target) ?? null),
    at =
      item?.position ??
      (source ? { x: source.spatial.x, y: source.spatial.y } : null),
    ability = item ? 'pickup' : 'gather',
    v = a.vitals,
    reasons: Reason[] = [],
    add = (code: string, why: string) => reasons.push({ code, text: why });
  if (v.health <= 0)
    return refuse(
      c,
      'collect',
      [{ code: 'not-alive', text: 'you are not alive' }],
      null,
    );
  if (!purpose) add('no-purpose', 'state a purpose for the collection');
  if (maxRounds < 1)
    add(
      'time-ceiling',
      'the time ceiling is below the one round collection takes',
    );
  if (!at) {
    add(
      'unknown-target',
      `${target || 'no target'} is not a ground item or source here`,
    );
    return refuse(c, 'collect', reasons, null);
  }
  if (!identified(w, a, target, at))
    add(
      'not-identified',
      `${target} is not identified: touch detects without identifying; collection needs ordinary sight in adequate light or your own search that identified it`,
    );
  const run = foodAssessmentRehearse(w, a, a.position, [
    () => ({
      ability,
      handler: `forest.${ability}`,
      args: { target, ...(quantity === undefined ? {} : { quantity }) },
    }),
  ]);
  const cost = run.energy ?? 0;
  if (!run.passed)
    add(
      'live-check-failed',
      `the ${ability} checks fail now: ${run.failure ?? 'unknown'}`,
    );
  else {
    if (v.energy - cost < P.reserve - 1e-8)
      add(
        `energy-below-${String(round(cost + P.reserve))}`,
        `energy ${two(v.energy)} is below ${String(round(cost + P.reserve))}: ${ability} costs ${String(cost)} and keeps 10`,
      );
    if (cost > maxEnergy + 1e-9 && action.args.maxEnergy !== undefined)
      add(
        'energy-ceiling',
        `${ability} costs ${String(cost)}, above the energy ceiling`,
      );
  }
  reasons.push(...bodyChecks(a, after(w, a, cost)));
  if (reasons.length) return refuse(c, 'collect', reasons, null);
  const handler = FOREST_BASE.handlers[`forest.${ability}`];
  if (!handler)
    return refuse(
      c,
      'collect',
      [{ code: 'unavailable', text: `${ability} is not available` }],
      null,
    );
  const before = new Set(w.stacks.map((s) => s.id)),
    energy = v.energy,
    actionId = v7Id(w, 'collect');
  handler({
    world: w,
    actor: a,
    action: {
      interface: ability,
      args: { target, ...(quantity === undefined ? {} : { quantity }) },
    },
    work: { remaining: 1, spend: () => undefined },
    emit: (type, description, data = {}, ref = null) => {
      forestEvent(w, type, description, a.position, a.id, data, ref);
    },
  });
  const got =
      w.stacks.find((s) => !before.has(s.id) && s.owner === a.id) ?? null,
    paid = round(energy - a.vitals.energy);
  const r: SearchRecord = {
    operation: ID,
    actionId,
    actor: a.id,
    mode: 'collect',
    status: 'acquired',
    purpose,
    target,
    targetRevision: source?.revision ?? 'foundation-forest@1',
    patch: { x: round(at.x), y: round(at.y), side: 0, area: 0, depth: 0 },
    key: '',
    maxEnergy,
    startTick: w.tick,
    endTick: w.tick,
    paidEnergy: paid,
    committed: true,
    coveredLanes: 0,
    report: actionId,
    stopReason: null,
  };
  a.extensionState[STATE] = r;
  const moved = got ? round(got.quantity) : 0;
  const transfer: V7Data = {
    from: target,
    item: got?.id ?? null,
    resource: got?.resource ?? null,
    quantity: moved,
    via: ability,
  };
  const report: V7Data = {
    report: actionId,
    actor: a.id,
    mode: 'collect',
    purpose,
    observedAt: w.tick,
    transfer,
    eating: 'not eaten: eat stays a separate request',
    never: NEVER,
    paid: { energy: paid, rounds: 1 },
  };
  const evidence = say(
    w,
    a,
    EVENTS.acquired,
    `Collected ${String(moved)} ${got?.resource ?? ''} from ${target} by ${ability} (${String(paid)} energy, 1 round); not eaten.`,
    {
      ...meta(
        w,
        a,
        {
          actionId,
          mode: 'collect',
          status: 'acquired',
          start: w.tick,
          end: w.tick,
        },
        null,
        { paid, performed: true, target, revision: r.targetRevision },
      ),
      transfer,
      report,
      paidEnergy: paid,
    },
    actionId,
  );
  remember(w, a, r, report, evidence);
  return { complete: true, writes: [] };
}

/** Continues an open search that was not committed, after fresh checks; never repeats paid work. */
function resume(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = record(a);
  if (!open(r))
    return refuse(
      c,
      'resume',
      [
        {
          code: 'nothing-open',
          text: 'no search is open: completed work is not repeated',
        },
      ],
      null,
    );
  if (r.committed) {
    interrupt(
      w,
      a,
      r,
      'interrupted',
      'resume: its paid sweep was already committed; nothing is repeated or charged',
    );
    return { complete: true, writes: [] };
  }
  const t = tactileExaminationSense(w, a, null, r.patch),
    { maxRounds } = ceilings(c),
    reasons = searchChecks(w, a, t, r.purpose, r.maxEnergy, maxRounds);
  if (
    t.key !== r.key ||
    (t.s.inside?.revision ?? 'foundation-forest@1') !== r.targetRevision
  )
    reasons.push({
      code: 'changed',
      text: 'the footprint, its surroundings, the place revision or your position changed: make a fresh request',
    });
  if (reasons.length) return refuse(c, 'resume', reasons, t);
  return search(c, t, r, maxRounds);
}

/** Immediate and free: ends an open search, or confirms nothing is open. */
function cancel(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = record(a);
  if (open(r)) {
    interrupt(w, a, r, 'cancelled', 'cancelled by you');
    return { complete: true, writes: [] };
  }
  say(
    w,
    a,
    EVENTS.cancelled,
    'Cancelled: no search was open and nothing runs in the background. Nothing was spent.',
    {
      ...meta(
        w,
        a,
        {
          actionId: record(a)?.actionId ?? null,
          mode: 'cancel',
          status: 'cancelled',
          start: w.tick,
          end: w.tick,
        },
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
  if (mode === 'search') return request(c);
  if (mode === 'collect') return collect(c);
  if (mode === 'resume') return resume(c);
  if (mode === 'cancel') return cancel(c);
  return refuse(
    c,
    mode,
    [{ code: 'mode', text: `mode is one of ${MODES.join(', ')}` }],
    null,
  );
}

export const LONG_EX27_TACTILE_SEARCH: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Search one reachable floor patch by touch without moving and without needing light: one slow five-lane sweep at depth 0 that reports coverage, obstruction and contacts apart from what stays unknown, and a separate collect step through the live pickup or gather checks. Keeps the body-7, next-update and health-20 lines; creates, reveals and eats nothing.',
  reuse: {
    experiment:
      'examine-material-by-touch@1: its 0.65 m reach from the body, hand path and known-geometry key, and the hand paths its tactile-assess establishes; examine-material-by-hand@1: its survey, next-round preview and entity report; assess-food-acquisition@1: pickup and gather rehearsed on a discarded copy; controlled-exertion@1: refusal below body 7; scan-local-surroundings@1: the 0.1 low-light line; pickup (base:pickup:1) and gather (base:gather:1) make the transfer; eat (base:eat:1) stays separate',
    source:
      'long-ex27-tactile-examination.ts (tactileExaminationSense, TACTILE_EXAMINATION_PATHS: pure exports added, package unchanged); long-ex27-hand-examination.ts (handExaminationPreview, handExaminationEntity); long-ex27-food-assessment.ts (foodAssessmentRehearse); FOREST_BASE handlers forest.pickup and forest.gather; forestPhysiology on a discarded copy; LOCAL_SCAN; COLD_RESPONSE; continuous-geometry.ts (v7Obstacles, v7ShapesOverlap, v7Visible); forest-climate.ts (forestClimate, forestEvent); continuous-base.ts (v7Spend, v7ObjectSchema); the openRemember record layout, written directly',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the lane sweep, swept-band contacts, felt firmness and wetness, ceilings, partial stops and the collect step. No hook, process or reward.',
  },
  abilities: [
    {
      id: ID,
      name: 'Search reachable surfaces by touch',
      function:
        'Without moving or needing light, sweep one reachable floor patch (side 0.01-0.1 m, depth 0) once by touch for a stated purpose and record coverage, obstruction and contacts; then, as a separate step, collect an identified loose item or source through the live pickup or gather checks.',
      equivalence: 'environment:reachable-surface:tactile-search:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          target: { type: 'string', maxLength: 200 },
          x: { type: 'number' },
          y: { type: 'number' },
          side: { type: 'number', minimum: 0.01, maximum: 0.1 },
          purpose: { type: 'string', maxLength: 200 },
          quantity: { type: 'number', minimum: 0.1 },
          maxEnergy: { type: 'number', minimum: 0, maximum: 0.5 },
          maxRounds: { type: 'integer', minimum: 0, maximum: 1 },
        }),
        required: ['mode'],
      },
      references: { target: 'optional-exact-visible' },
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. search: 1 round, 0.1 energy a lane (at most 0.5 for five), keeping 10; needs health 20+, body 7+ and the next body update 7+ with health 20+ (no cold exemption: hand and contact cold are not represented), the whole patch within 0.65 m of your body, no water, fire bed or person in it, a clear hand path established by light or by a tactile-assess (examine-material-by-touch) of the unchanged patch. Patch x, y (default where you stand), side; target, if given, is the place the patch lies in. maxEnergy and maxRounds are strict ceilings. Refused before any cost otherwise. collect: 1 round and the pickup or gather energy; same body lines; only an identified item or source (sight in adequate light, or your own search that identified it) that passes the live pickup or gather checks. resume: an open unpaid search after fresh checks. cancel: free.',
      effects:
        'search: sweeps the patch in five lanes from the near edge at depth 0 and stops at a wall or fixed object or the energy ceiling; reports lanes covered, obstructed and unexamined, ground feel, dampness and temperature, and each loose object whose resting point lies in a swept lane, nudged and returned, with felt firmness and wetness; identity only as sight gives it in adequate light, otherwise none. A negative covers the swept lanes only. collect: the exact item or stock moves to you by pickup or gather; nothing is eaten. No food, warmth, healing or reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completed event never carries a qualified flag: searching earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One paid sweep per request, committed with its coverage and report. A step ended before commitment costs nothing; paid energy is never refunded. resume rechecks body, path, place revision and budget and never repeats paid work. Death ends an open step; reports stay.',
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
    if (open(r)) interrupt(w, a, r, 'interrupted', 'ended by death');
  },
};

export {
  ID as TACTILE_SEARCH_ID,
  REVISION as TACTILE_SEARCH_REVISION,
  EVENTS as TACTILE_SEARCH_EVENTS,
};
