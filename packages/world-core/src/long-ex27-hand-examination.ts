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
  v7Distance,
  v7Interior,
  v7Obstacles,
  v7Reach,
  v7ShapesOverlap,
  v7Visible,
} from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { forestPhysiology } from './forest-environment.js';
import { COLD_RESPONSE } from './long-ex27-cold-response-physics.js';
import { isWarmingFire, warmingStage } from './long-ex27-fire-physics.js';
import { LOCAL_SCAN } from './long-ex27-local-scan.js';
import { foodAssessmentRehearse } from './long-ex27-food-assessment.js';

/** ex27: examine reachable material by hand. One reachable surface patch (at most 0.1 by 0.1 m)
 * or one reachable target, without moving. inspect looks at it by ordinary sight in adequate
 * light (the 0.1 low-light line of scan-local-surroundings@1) and reports what is seen apart
 * from what stays unknown. hand-trial touches it with bare hands under the temperature-7 effort
 * line, with the next body update previewed on a discarded copy of the world. The world
 * represents ground only as a cell kind (rocky ground, meadow ground, forest floor, wet bank,
 * water) with moisture, and loose material only as items lying on the ground; it represents no
 * loose soil layer, depth profile, concealment, sharpness or pain. So a trial measures what is
 * represented: loose items are lifted or nudged and set back where they lay (zero displacement),
 * the hand stops at the ground surface (depth reached 0) and loose-soil testing is reported as
 * unavailable. Nothing is uncovered, created, acquired, eaten or rewarded. */

const ID = 'examine-material-by-hand';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
/** The person's record of the current or last examination, and the dated reports. */
const STATE = `long:work:${ID}`;
const REPORTS = `long:${ID}:reports`;
const KNOWLEDGE = `${ID}:report`;
/** Every completed examination's mode and patch signature, kept without limit for deduplication. */
const DONE = `long:${ID}:done`;
const MODES = ['inspect', 'hand-trial', 'resume', 'cancel'] as const;
const P = {
  /** World Agent specification: inspect 0.2 energy (probe's observation effort), hand-trial
   * 0.5, each one round, keeping the 10-energy reserve; health 20 is the collapse line. */
  inspect: COLD_RESPONSE.observe,
  trial: 0.5,
  reserve: COLD_RESPONSE.reserve,
  collapse: COLD_RESPONSE.collapse,
  /** controlled-exertion@1: below body 7 cold damage has begun and effort is refused. */
  cold: COLD_RESPONSE.cold,
  /** scan-local-surroundings@1: the world's low-light line. */
  light: LOCAL_SCAN.light,
  /** The patch bounds: side at most 0.1 m (0.01 m2), depth at most 0.01 m. */
  side: 0.1,
  minSide: 0.01,
  depth: 0.01,
  keep: 8,
} as const;
const EVENTS = {
  refused: 'hand-examination-refused',
  started: 'hand-examination-started',
  completed: 'hand-examination-completed',
  interrupted: 'hand-examination-interrupted',
  cancelled: 'hand-examination-cancelled',
} as const;
const GROUND: Record<string, string> = {
  f: 'forest floor',
  '.': 'meadow ground',
  ':': 'rocky ground',
  ',': 'wet bank',
  '~': 'water',
  '=': 'shallow water',
};
const WATER = ['~', '='];
const NEVER =
  'no movement, digging, gathering, pickup, eating or tasting; creates, uncovers or acquires no food or material; no nutrition, warmth, healing, comfort or reward';
const UNKNOWN = {
  inspect: [
    'composition below the visible surface is not observed',
    'safety to touch or to eat is not established by looking',
    'identity beyond the kind ordinary sight shows is not established',
  ],
  trial: [
    'the ground has no represented loose layer, compaction or depth profile: loose-soil testing is unavailable',
    'sharpness, irritation and pain are not represented: unknown, never presumed safe',
    'nothing is represented as lying under a surface or an item, so nothing can be uncovered',
  ],
};

type Mode = 'inspect' | 'hand-trial';
type Status =
  | 'refused'
  | 'inspecting'
  | 'testing'
  | 'completed-negative'
  | 'observed-material'
  | 'interrupted'
  | 'cancelled';
interface Patch extends V7Data {
  x: number;
  y: number;
  side: number;
  area: number;
  depth: number;
}
interface Reason extends V7Data {
  code: string;
  text: string;
}
interface Survey {
  subject: { kind: 'patch' | 'item' | 'object'; id: string | null };
  item: V7Stack | null;
  object: V7Object | null;
  patch: Patch;
  kinds: string[];
  light: number;
  reach: boolean;
  sight: boolean;
  inside: { id: string; revision: string } | null;
  items: V7Stack[];
  objects: V7Object[];
  walls: boolean;
  hot: string[];
  signature: string;
}
interface ExamRecord extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  mode: Mode;
  status: Status;
  purpose: string;
  target: string | null;
  patch: Patch;
  signature: string;
  startTick: number;
  endTick: number | null;
  paidEnergy: number;
  committed: boolean;
  report: string | null;
  stopReason: string | null;
}

const round = (x: number) => v7RoundNumber(x);
const two = (x: number) => x.toFixed(2);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const open = (r: ExamRecord | null): r is ExamRecord =>
  !!r && (r.status === 'inspecting' || r.status === 'testing');
const cost = (mode: Mode) => (mode === 'inspect' ? P.inspect : P.trial);
const need = (mode: Mode) => round(cost(mode) + P.reserve);

function record(a: V7Actor): ExamRecord | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as ExamRecord) : null;
}
function reports(a: V7Actor): V7Data[] {
  const raw = a.extensionState[REPORTS];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}
function done(a: V7Actor): string[] {
  const raw = a.extensionState[DONE];
  return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
}
const doneKey = (mode: Mode, signature: string) => `${mode}|${signature}`;
const square = (p: Patch): V7Spatial => ({
  x: p.x,
  y: p.y,
  angle: 0,
  shape: { kind: 'rectangle', width: p.side, height: p.side },
  solid: true,
  interaction: 0,
  entrances: [],
});
const levelAt = (w: V7World, p: { x: number; y: number }) => {
  const k = forestClimate(w, p);
  return round(k.indoor ? k.light : k.daylight);
};

/** What is there now, read with ordinary sight's own rules; pure. */
function survey(
  w: V7World,
  a: V7Actor,
  target: string | null,
  patch: Patch,
): Survey {
  const item = target
    ? (w.stacks.find((s) => s.id === target && s.owner === null) ?? null)
    : null;
  const object = target
    ? (w.objects.find((o) => o.id === target) ?? null)
    : null;
  const centre = item
    ? item.position
    : object
      ? { x: object.spatial.x, y: object.spatial.y }
      : { x: patch.x, y: patch.y };
  const here: Patch = { ...patch, x: round(centre.x), y: round(centre.y) };
  const box = square(here),
    h = here.side / 2,
    corners = [
      [-h, -h],
      [h, -h],
      [-h, h],
      [h, h],
      [0, 0],
    ].map(([dx = 0, dy = 0]) => ({ x: here.x + dx, y: here.y + dy })),
    span = a.radius + w.config.interaction;
  const kinds = [
    ...new Set(
      corners.map((c) => w.terrain[Math.floor(c.y)]?.[Math.floor(c.x)] ?? '.'),
    ),
  ];
  const reach = item
    ? v7Distance(a.position, item.position) <= span + 1e-9
    : object
      ? v7Reach(a, object.spatial)
      : corners.every((c) => v7Distance(a.position, c) <= span + 1e-9);
  const enclosure =
    w.objects.find(
      (o) => o.spatial.enclosure && v7Interior(centre, o.spatial),
    ) ?? null;
  const items = item
    ? [item]
    : w.stacks.filter(
        (s) =>
          s.owner === null &&
          !s.reservedFor &&
          Math.abs(s.position.x - here.x) <= h + 1e-9 &&
          Math.abs(s.position.y - here.y) <= h + 1e-9,
      );
  const objects = object
    ? [object]
    : w.objects.filter(
        (o) =>
          !o.spatial.enclosure &&
          v7ShapesOverlap(box, { ...o.spatial, solid: true }),
      );
  const hot = w.objects
    .filter(
      (o) =>
        isWarmingFire(o) &&
        ['burning', 'smoldering'].includes(warmingStage(o, w.tick)) &&
        v7ShapesOverlap(box, { ...o.spatial, solid: true }),
    )
    .map((o) => o.id);
  const signature = JSON.stringify({
    target: target ?? null,
    patch: item || object ? null : [here.x, here.y, here.side],
    kinds,
    items: items.map((s) => [
      s.id,
      s.resource,
      round(s.quantity),
      round(s.position.x),
      round(s.position.y),
    ]),
    objects: objects.map((o) => [o.id, o.revision, o.data.stock ?? null]),
  });
  return {
    subject: {
      kind: item ? 'item' : object ? 'object' : 'patch',
      id: item?.id ?? object?.id ?? null,
    },
    item,
    object,
    patch: here,
    kinds,
    light: levelAt(w, centre),
    reach,
    sight: v7Visible(w, a.position, centre),
    inside: enclosure
      ? { id: enclosure.id, revision: enclosure.revision }
      : null,
    items,
    objects,
    walls:
      !item && !object && v7Obstacles(w).some((o) => v7ShapesOverlap(box, o)),
    hot,
    signature,
  };
}

/** The next ordinary body update on a discarded copy of the world, after this mode's cost.
 * The examination adds no heat, so this is the round as it would be at rest. */
function preview(w: V7World, a: V7Actor, mode: Mode) {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id);
  if (!me) return null;
  me.vitals.energy = round(Math.max(0, me.vitals.energy - cost(mode)));
  forestPhysiology(copy, me);
  return {
    temperature: round(me.vitals.temperature),
    health: round(me.vitals.health),
  };
}

const sheltered = (w: V7World, a: V7Actor) =>
  w.objects.find(
    (o) =>
      v7Interior(a.position, o.spatial) &&
      (!!o.spatial.enclosure || o.data.insulation !== undefined),
  ) ?? null;

/** Every reason this mode may not run now, in order; the first is the refusal. */
function checks(
  w: V7World,
  a: V7Actor,
  mode: Mode,
  s: Survey,
  purpose: string,
): Reason[] {
  const v = a.vitals,
    out: Reason[] = [],
    add = (code: string, why: string) => out.push({ code, text: why });
  if (v.health <= 0) return [{ code: 'not-alive', text: 'you are not alive' }];
  if (v.health < P.collapse)
    add(
      'health-below-20',
      `your health ${two(v.health)} is below 20: the body has collapsed`,
    );
  if (v.energy + 1e-8 < need(mode))
    add(
      `energy-below-${String(need(mode))}`,
      `energy ${two(v.energy)} is below ${String(need(mode))}: ${mode} costs ${String(cost(mode))} and keeps 10`,
    );
  if (mode === 'hand-trial' && v.temperature < P.cold)
    add(
      'body-below-7',
      `your body temperature ${two(v.temperature)} is below 7, where cold damage has begun: hand work is refused (inspect has no manipulation)`,
    );
  if (!purpose) add('no-purpose', 'state a purpose for the examination');
  if (s.kinds.some((k) => WATER.includes(k)))
    add('not-a-surface', 'the patch is open water, not a surface to examine');
  if (!s.reach)
    add(
      'out-of-reach',
      `it is not within arm's reach (${two(a.radius + w.config.interaction)} m from you); you do not move`,
    );
  if (!s.sight)
    add(
      'not-in-sight',
      'a wall stands between you and it: it is not observable',
    );
  if (s.light <= P.light)
    add(
      'low-light',
      `light ${String(s.light)} there is at or below the 0.1 low-light line: the surface cannot be observed adequately`,
    );
  if (mode === 'hand-trial') {
    if (s.subject.kind === 'object')
      add(
        'not-loose',
        `${s.subject.id ?? ''} is a fixed source, not a loose piece: its units are separated only by gather`,
      );
    if (!sheltered(w, a))
      add(
        'not-sheltered',
        'you are not in a sheltered place (inside an enclosure or shelter), so your posture is not a stable sheltered one',
      );
    if (s.hot.length)
      add(
        'hot-surface',
        `a burning or smoldering fire bed (${s.hot.join(', ')}) touches the patch: not safe to touch`,
      );
    if (s.walls)
      add('obstructed', 'a wall, solid object or water occupies the patch');
    const fixed = s.subject.kind === 'patch' ? s.objects : [];
    if (fixed.length)
      add(
        'roots-or-structure',
        `${fixed.map((o) => o.id).join(', ')} stands in the patch: no digging through roots or structure`,
      );
    if (!out.length) {
      const next = preview(w, a, mode);
      if (!next) add('no-body', 'your body could not be found');
      else if (next.temperature < P.cold)
        add(
          'predicted-below-7',
          `the ordinary body update this round would bring your temperature to ${two(next.temperature)}, below 7`,
        );
      else if (next.health < P.collapse)
        add(
          'predicted-health-below-20',
          `the ordinary body update this round would bring your health to ${two(next.health)}, below 20`,
        );
    }
  }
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
  s: Survey | null,
  extra: {
    reasons?: Reason[];
    measured?: V7Data;
    unknown?: string[];
    refs?: V7Data[];
    performed?: boolean;
  } = {},
): V7Data {
  const sourceId = s?.subject.id ?? s?.inside?.id ?? null;
  const sourceRevision = s?.item
    ? null
    : (s?.object?.revision ?? s?.inside?.revision ?? 'foundation-forest@1');
  return {
    operation: ID,
    actor: a.id,
    round: w.tick,
    actionId: r.actionId,
    mode: r.mode,
    status: r.status,
    sourceId,
    sourceRevision: s ? sourceRevision : null,
    patch: s?.patch ?? null,
    startTick: r.start,
    endTick: r.end,
    displacement: { measured: r.status === 'refused' ? null : 0, unit: 'm' },
    examinedFootprint: s
      ? {
          center: { x: s.patch.x, y: s.patch.y },
          side: s.patch.side,
          area: s.patch.area,
        }
      : null,
    evidenceRefs: extra.refs ?? [],
    reasonCodes: (extra.reasons ?? []).map((x) => x.code),
    measured: extra.measured ?? {},
    unknown: extra.unknown ?? [],
    identityStatus:
      'kind as ordinary sight shows it; nothing identified beyond it',
    safetyStatus: 'not established',
    transferStatus: 'none: nothing transferred',
    reward: 'none',
    visual: {
      component: 'hand-examination',
      state: r.status,
      patchHighlight: !!extra.performed,
      handMotion: !!extra.performed && r.mode === 'hand-trial',
      disturbedGeometry: false,
      edibleIcon: false,
      animate: false,
      label:
        r.status === 'completed-negative'
          ? 'examined: no loose material found here'
          : r.status === 'observed-material'
            ? 'examined: material observed, nothing taken'
            : r.status,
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
  s: Survey | null,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    first = reasons[0]?.text ?? 'refused';
  say(
    w,
    a,
    EVENTS.refused,
    `Examination refused before any cost: ${first}. Nothing was spent and nothing was touched.${
      reasons.length > 1
        ? ` Also: ${reasons
            .slice(1)
            .map((x) => x.text)
            .join('; ')}.`
        : ''
    }`,
    {
      ...meta(
        w,
        a,
        { actionId: null, mode, status: 'refused', start: w.tick, end: w.tick },
        s,
        { reasons },
      ),
      reason: first,
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

/** Ends an open record once: completed work and records stay, nothing is refunded. */
function interrupt(
  w: V7World,
  a: V7Actor,
  r: ExamRecord,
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
    `Examination ${r.actionId} ended (${reason}). ${r.committed ? `The ${String(r.paidEnergy)} energy paid stays spent` : 'Nothing had been spent'}; nothing is refunded or undone.`,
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
      ),
      cause: reason,
      paidEnergy: r.paidEnergy,
    },
    r.actionId,
  );
}

/** One observed entity, with appearance, identity, safe edibility, accessibility and
 * acquisition as separate fields. */
function entity(c: V7ActionContext, s: Survey, x: V7Stack | V7Object) {
  const { world: w, actor: a } = c,
    isItem = 'resource' in x && 'quantity' in x,
    resource = isItem ? x.resource : text(x.data.resource),
    known = resource ? a.memory.discoveries?.[resource] : undefined,
    familiar =
      !!known &&
      Number(known.nutrition ?? 0) > 0 &&
      Number(known.toxicity ?? 0) <= 0,
    units = isItem ? round(x.quantity) : Number(x.data.stock ?? 0),
    reach = isItem
      ? v7Distance(a.position, x.position) <=
        a.radius + w.config.interaction + 1e-9
      : v7Reach(a, x.spatial);
  let acquisition = 'not acquired: this examination transfers nothing';
  if (familiar && reach && units >= 0.1 && s.light > P.light) {
    const action = isItem ? 'pickup' : 'gather',
      contract = w.abilities.find((b) => b.id === action),
      quantity = isItem ? Math.min(1, Math.floor(units * 10 + 1e-9) / 10) : 1;
    const run = foodAssessmentRehearse(w, a, a.position, [
      () => ({
        ability: action,
        handler: `forest.${action}`,
        args: { target: x.id, quantity },
      }),
    ]);
    acquisition = `not acquired; a separate ${action} request would decide it: its contract is "${contract?.costs ?? 'unavailable'}"; its own live checks for ${String(quantity)} unit(s) ${run.passed ? `pass now on a discarded copy (energy ${String(run.energy)}, 1 round)` : `fail now: ${run.failure ?? 'unknown'}`}; eating stays a separate eat request`;
  }
  return {
    id: x.id,
    kind: isItem ? 'loose item' : x.kind,
    revision: isItem ? null : x.revision,
    appearance: isItem
      ? `${two(units)} unit(s) of ${resource} lying on the ground`
      : `${x.name}${resource ? `, ${String(units)} visible unit(s) of ${resource}` : ''}`,
    identity: resource
      ? `${resource} as ordinary sight labels it; ${known ? 'a kind in your own eating records' : 'not in your own eating records: unknown material is not food'}`
      : 'no material kind is shown',
    safeEdibility: familiar
      ? `not certified: your own record of round ${String(Number(known.observedAt))} shows no harm from ${resource} then; this specimen was not tasted`
      : 'not established',
    accessibility: reach ? 'within reach' : 'not within reach',
    acquisition,
  };
}

function perform(
  c: V7ActionContext,
  mode: Mode,
  s: Survey,
  purpose: string,
  resumed: ExamRecord | null,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    paid = cost(mode),
    actionId = resumed?.actionId ?? v7Id(w, 'examination'),
    start = resumed?.startTick ?? w.tick;
  const r: ExamRecord = resumed ?? {
    operation: ID,
    actionId,
    actor: a.id,
    mode,
    status: mode === 'inspect' ? 'inspecting' : 'testing',
    purpose,
    target: s.subject.id,
    patch: s.patch,
    signature: s.signature,
    startTick: start,
    endTick: null,
    paidEnergy: 0,
    committed: false,
    report: null,
    stopReason: null,
  };
  a.extensionState[STATE] = r;
  // Recheck immediately before acting; a failure here ends the step before commitment, free.
  const late = checks(w, a, mode, s, purpose);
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
  v7Spend(a, paid);
  r.paidEnergy = paid;
  r.committed = true;
  const refs = [
    ...s.items.map((x) => ({ id: x.id, kind: 'item', revision: null })),
    ...s.objects.map((o) => ({ id: o.id, kind: o.kind, revision: o.revision })),
    ...(s.inside
      ? [{ id: s.inside.id, kind: 'enclosure', revision: s.inside.revision }]
      : []),
  ];
  say(
    w,
    a,
    EVENTS.started,
    `${mode === 'inspect' ? 'Inspecting' : 'Testing by hand'} ${s.subject.id ?? `the ${two(s.patch.side)} m patch at (${two(s.patch.x)}, ${two(s.patch.y)})`}; ${String(paid)} energy paid; you stay where you are.`,
    meta(w, a, { actionId, mode, status: r.status, start, end: null }, s, {
      refs,
      performed: true,
    }),
    actionId,
  );
  const seen = [...s.items, ...s.objects].map((x) => entity(c, s, x));
  const ground = s.kinds.map((k) => GROUND[k] ?? k);
  const mass = s.items.reduce((sum, x) => {
    const unit =
      x.physical?.unitMass ??
      w.resources.find((q) => q.id === x.resource)?.mass ??
      0;
    return sum + unit * Math.min(s.item ? 1 : x.quantity, x.quantity);
  }, 0);
  const found =
    s.items.length > 0 || (mode === 'inspect' && s.objects.length > 0);
  const status: Status = found ? 'observed-material' : 'completed-negative';
  const stop =
    mode === 'inspect'
      ? null
      : s.item
        ? 'first limit: one loose piece lifted and set back where it lay'
        : s.kinds.includes(':')
          ? 'resistance at the surface: rocky ground; no digging through rock'
          : 'first limit: the hand met the ground surface; no hand-movable loose layer is represented';
  const measured: V7Data =
    mode === 'inspect'
      ? {
          light: s.light,
          ground: ground.join(', '),
          looseItems: s.items.length,
          objects: s.objects.length,
        }
      : {
          areaExamined: s.patch.area,
          depthReached: 0,
          depthLimit: s.patch.depth,
          displacement: 0,
          looseItemsHandled: s.items.length,
          massHandled: round(mass),
          light: s.light,
        };
  const unknown = [
    ...UNKNOWN.inspect,
    ...(mode === 'hand-trial' ? UNKNOWN.trial : []),
  ];
  const report: V7Data = {
    report: actionId,
    actor: a.id,
    mode,
    purpose,
    observedAt: w.tick,
    viewpoint: { x: round(a.position.x), y: round(a.position.y) },
    subject: s.subject.id ?? 'surface patch',
    patch: s.patch,
    inside: s.inside,
    signature: s.signature,
    surface: {
      appearance: `${ground.join(' and ')}${s.inside ? ` inside ${s.inside.id}` : ''}`,
      identity: 'ground kind as ordinary sight shows it',
      safeEdibility: 'not food',
      accessibility:
        mode === 'hand-trial'
          ? `touched; depth reached 0 of ${String(s.patch.depth)} m; ${stop ?? ''}`
          : 'within reach and in adequate light; not touched',
      acquisition: 'nothing acquired',
    },
    observed: seen,
    exposed: [],
    changedGeometry: null,
    displacement: {
      measured: 0,
      unit: 'm',
      note: 'every piece stays where it lay',
    },
    measured,
    unknown,
    unavailable:
      mode === 'hand-trial'
        ? ['loose-soil testing: no ground kind has a represented loose layer']
        : [],
    result: status,
    stopReason: stop,
    sources: refs,
    never: NEVER,
    paid: { energy: paid, rounds: 1 },
  };
  r.status = status;
  r.endTick = w.tick;
  r.report = actionId;
  r.stopReason = stop;
  const completedEvent = say(
    w,
    a,
    EVENTS.completed,
    `Examination ${status === 'observed-material' ? 'observed material' : 'found no loose material'} (${String(paid)} energy): ${ground.join(' and ')}${s.items.length ? `; ${String(s.items.length)} loose item(s) ${mode === 'inspect' ? 'seen' : 'handled and left where they lay'}` : ''}${s.objects.length ? `; ${s.objects.map((o) => o.id).join(', ')} seen` : ''}.${stop ? ` ${stop}.` : ''} Displacement 0; nothing uncovered or taken.`,
    {
      ...meta(w, a, { actionId, mode, status, start, end: w.tick }, s, {
        refs,
        measured,
        unknown,
        performed: true,
      }),
      report,
      paidEnergy: paid,
    },
    actionId,
  );
  a.extensionState[REPORTS] = [...reports(a), report].slice(-P.keep);
  a.extensionState[DONE] = [...done(a), doneKey(mode, s.signature)];
  a.memory.knowledge ??= {};
  a.memory.knowledge[KNOWLEDGE] = {
    key: KNOWLEDGE,
    subject: ID,
    property: 'hand examination',
    value: {
      report: actionId,
      mode,
      subject: s.subject.id ?? 'surface patch',
      patch: s.patch,
      result: status,
      displacement: 0,
      observed: seen.map((x) => x.id),
    },
    method: mode === 'inspect' ? 'inspection by sight' : 'bare-hand trial',
    condition: `round ${String(w.tick)}, light ${String(s.light)} at the patch`,
    evidence: completedEvent ?? '',
    tick: w.tick,
    verified: false,
  };
  return { complete: true, writes: [] };
}

function bounds(c: V7ActionContext): { patch: Patch; error: string | null } {
  const { actor: a, action } = c,
    num = (k: string, d: number) =>
      action.args[k] === undefined ? d : Number(action.args[k]),
    side = num('side', P.side),
    depth = num('depth', P.depth),
    x = num('x', a.position.x),
    y = num('y', a.position.y);
  const patch: Patch = {
    x: round(x),
    y: round(y),
    side: round(side),
    area: round(side * side),
    depth: round(depth),
  };
  if (!(side >= P.minSide && side <= P.side + 1e-12))
    return { patch, error: 'side is 0.01 to 0.1 m (at most 0.01 m2)' };
  if (!(depth >= 0 && depth <= P.depth + 1e-12))
    return { patch, error: 'depth is 0 to 0.01 m' };
  if (!Number.isFinite(x) || !Number.isFinite(y))
    return { patch, error: 'x and y are numbers' };
  return { patch, error: null };
}

function request(c: V7ActionContext, mode: Mode): V7HandlerResult {
  const { world: w, actor: a, action } = c,
    purpose = text(action.args.purpose).trim(),
    raw = text(action.args.target),
    target = raw ? raw.replace(/^(item|object):/, '') : null;
  const { patch, error } = bounds(c);
  if (error) return refuse(c, mode, [{ code: 'bounds', text: error }], null);
  if (
    target &&
    !w.stacks.some((s) => s.id === target && s.owner === null) &&
    !w.objects.some((o) => o.id === target)
  )
    return refuse(
      c,
      mode,
      [
        {
          code: 'unknown-target',
          text: `${target} is not a ground item or object here`,
        },
      ],
      null,
    );
  const s = survey(w, a, target, patch),
    reasons = checks(w, a, mode, s, purpose);
  const repeat = done(a).includes(doneKey(mode, s.signature));
  if (repeat)
    reasons.push(
      mode === 'inspect'
        ? {
            code: 'nothing-new',
            text: 'nothing new can be observed: your earlier inspection covers this unchanged patch',
          }
        : {
            code: 'already-tried',
            text: 'this unchanged patch was already tried by hand: repeated negative evidence authorises no new trial',
          },
    );
  if (reasons.length) return refuse(c, mode, reasons, s);
  const prior = record(a);
  if (open(prior))
    interrupt(w, a, prior, 'interrupted', 'superseded by a new request');
  return perform(c, mode, s, purpose, null);
}

/** Continues an open step that was not completed, after fresh checks; never repeats paid work. */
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
          text: 'no examination is open: completed work is not repeated',
        },
      ],
      null,
    );
  const s = survey(w, a, r.target, r.patch);
  if (r.committed) {
    interrupt(
      w,
      a,
      r,
      'interrupted',
      'resume: its paid step was already committed; nothing is repeated or charged and no new report is made',
    );
    return { complete: true, writes: [] };
  }
  const reasons = checks(w, a, r.mode, s, r.purpose);
  if (s.signature !== r.signature)
    reasons.push({
      code: 'changed',
      text: 'the patch or its source changed since the request: make a fresh request',
    });
  if (done(a).includes(doneKey(r.mode, s.signature)))
    reasons.push({
      code: r.mode === 'inspect' ? 'nothing-new' : 'already-tried',
      text: 'this unchanged patch already has a completed examination by this method',
    });
  if (reasons.length) return refuse(c, 'resume', reasons, s);
  return perform(c, r.mode, s, r.purpose, r);
}

/** Immediate and free: ends an open step, or confirms nothing is open. Nothing is refunded. */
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
    'Cancelled: no examination was open and nothing runs in the background. Nothing was spent.',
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
  if (mode === 'inspect' || mode === 'hand-trial') return request(c, mode);
  if (mode === 'resume') return resume(c);
  if (mode === 'cancel') return cancel(c);
  return refuse(
    c,
    mode,
    [{ code: 'mode', text: `mode is one of ${MODES.join(', ')}` }],
    null,
  );
}

export const LONG_EX27_HAND_EXAMINATION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Examine one reachable surface patch or loose piece without moving: inspect by sight in adequate light, or a bounded bare-hand trial above body 7. Reports what was seen and touched apart from what stays unknown; moves, digs, uncovers, takes and eats nothing.',
  reuse: {
    experiment:
      'probe (open-baseline:probe:1, open.probe, foundation-open@1): its 0.2 observation effort; scan-local-surroundings@1: the 0.1 low-light line, sight rule and examined footprint; controlled-exertion@1: refusal below body 7; assess-cold-response@1 and assess-food-acquisition@1: refusal before cost, report and lifecycle layout, gather and pickup rehearsed on a discarded copy; pickup (base:pickup:1), gather (base:gather:1) and eat (base:eat:1) stay separate actions, their contracts read from the world',
    source:
      'forest-environment.ts (forestPhysiology on a discarded copy, unchanged); long-ex27-food-assessment.ts (foodAssessmentRehearse: a pure export added, package unchanged); long-ex27-local-scan.ts (LOCAL_SCAN); long-ex27-cold-response-physics.ts (COLD_RESPONSE); long-ex27-fire-physics.ts (isWarmingFire, warmingStage); continuous-geometry.ts (v7Reach, v7Visible, v7Interior, v7Obstacles, v7ShapesOverlap, v7Distance); forest-climate.ts (forestClimate, forestEvent); continuous-base.ts (v7Spend, v7ObjectSchema); the openRemember record layout (open-foundation.ts), written directly',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the patch bounds, the represented-material hand trial, deduplication and the examination events. No hook, process or reward.',
  },
  abilities: [
    {
      id: ID,
      name: 'Examine material by hand',
      function:
        'Without moving, examine one reachable surface patch (at most 0.1 by 0.1 m, 0.01 m deep) or one reachable loose item or object for a stated purpose: inspect it by sight, or try it once with bare hands, and record what was seen and touched apart from what stays unknown.',
      equivalence: 'environment:reachable-material:hand-examination:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          target: { type: 'string', maxLength: 200 },
          x: { type: 'number' },
          y: { type: 'number' },
          side: { type: 'number', minimum: 0.01, maximum: 0.1 },
          depth: { type: 'number', minimum: 0, maximum: 0.01 },
          purpose: { type: 'string', maxLength: 200 },
        }),
        required: ['mode'],
      },
      references: { target: 'optional-exact-visible' },
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. inspect: 1 round, 0.2 energy; needs health 20+, energy 10.2+, light above 0.1 there, and a surface in sight within reach; allowed below body 7. hand-trial: 1 round, 0.5 energy; needs health 20+, energy 10.5+, body 7+ and the next body update not below 7 (or health 20), a sheltered place, light, reach, no wall, fire, plant or object in the patch; a loose item, never a fixed source. Patch: x, y (default where you stand), side 0.01-0.1 m, depth 0-0.01 m; purpose required. Refused before any cost otherwise, or when the unchanged patch already has a report by that mode. resume: an open step after fresh checks, never repaid. cancel: free.',
      effects:
        'A dated report: ground kind, light, items and objects seen, each with appearance, identity, safe edibility, accessibility and acquisition apart; unknowns listed. A trial lifts one loose item or nudges loose items in the patch and sets them back (displacement 0); the hand stops at the ground (depth 0): no ground has a represented loose layer, so loose-soil testing is unavailable. Nothing is uncovered. A familiar food in reach lists pickup or gather with its live check; nothing is taken. No movement, digging, eating, warmth, healing or reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completed event never carries a qualified flag: examining earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One paid step per request, committed with its report. A step ended before commitment costs nothing; paid energy is never refunded. resume revalidates reach, body, energy, light and the patch and never repeats paid work. Death ends an open step; reports stay.',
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
  ID as HAND_EXAMINATION_ID,
  REVISION as HAND_EXAMINATION_REVISION,
  EVENTS as HAND_EXAMINATION_EVENTS,
};

/** Pure helpers exported unchanged for examine-material-by-touch@1, which shares this patch
 * square, survey signature, sheltered-place rule, next-round preview and entity report. */
export { survey as handExaminationSurvey };
export { preview as handExaminationPreview };
export { sheltered as handExaminationSheltered };
export { entity as handExaminationEntity };
export { square as handExaminationSquare };
export type {
  Patch as HandExaminationPatch,
  Survey as HandExaminationSurvey,
  Reason as HandExaminationReason,
};
