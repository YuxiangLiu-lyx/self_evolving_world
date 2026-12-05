import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Point,
  V7Stack,
  V7Work,
  V7World,
} from './continuous-types.js';
import { v7Load, v7ObjectSchema, v7Spend } from './continuous-base.js';
import {
  v7Clone,
  v7Id,
  v7Json,
  v7RoundNumber,
  v7Signature,
} from './continuous-data.js';
import {
  v7Distance,
  v7Interior,
  v7Reach,
  v7Travel,
} from './continuous-geometry.js';
import { v7NavigationTarget } from './continuous-navigation-target.js';
import { v7Observe } from './continuous-observation.js';
import { collectiveFoodProfile } from './collective-food-profile.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { FOREST_BASE } from './forest-foundation.js';
import { forestRoute } from './forest-routing.js';
import { openConditions } from './open-physical.js';
import { COLD_RESPONSE } from './long-ex27-cold-response-physics.js';
import {
  LOCAL_SCAN,
  LOCAL_SCAN_ID,
  LOCAL_SCAN_REPORTS,
  LOCAL_SCAN_REVISION,
  localScanCandidates,
  localScanFootprint,
  localScanUnsafe,
} from './long-ex27-local-scan.js';
import type { LocalScanArea } from './long-ex27-local-scan.js';

/** ex27: assess food acquisition from evidence only. One paid round (0.2 energy) compares the
 * ways the person could get food now: an owned edible item (eat), a source in sight with
 * visible units (navigate if needed, gather, eat) or, failing both, a further stationary scan
 * of lit cells in sight that the person's stored scans have not examined. Every action check
 * and cost comes from the action's own rule: gather and eat run their real handlers on a
 * discarded copy of the world (the source and the person are untouched) and travel follows
 * navigate's own route planner over remembered and visible geometry with navigate's step and
 * effort rule. Remembered sources are dated leads, never stocked; hidden stock is never read;
 * nutrition and harm come only from the person's own eating records. Nothing moves, gathers,
 * eats, warms, heals or rewards; no stock is created, reserved or replenished. */

const ID = 'assess-food-acquisition';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
const STATE = `long:work:${ID}`;
const REPORTS = `long:${ID}:reports`;
const KNOWLEDGE = `${ID}:report`;
const MODES = ['assess', 'reassess', 'cancel'] as const;
const P = {
  /** World Agent specification: one round and 0.2 energy, keeping 10, health 20+. */
  observe: COLD_RESPONSE.observe,
  reserve: COLD_RESPONSE.reserve,
  collapse: COLD_RESPONSE.collapse,
  /** forestPhysiology: cold damage below body 7, 0.18 health per degree a round. */
  cold: COLD_RESPONSE.cold,
  damage: COLD_RESPONSE.damage,
  /** Default ceilings: a one-round stationary trial of at most 0.2 energy. */
  defaults: { rounds: 1, distance: 0, energy: 0.2 },
  limits: { rounds: 40, distance: 20, energy: 20 },
  /** At most this many navigate steps are previewed for one route. */
  steps: 60,
  keep: 6,
  list: 8,
  cells: 12,
} as const;
const EVENTS = {
  started: 'assessment-started',
  completed: 'assessment-completed',
  refused: 'assessment-refused',
  cancelled: 'assessment-cancelled',
} as const;
const STATUS = [
  'established-acquisition',
  'information-trial-only',
  'no-option-established',
] as const;
type Status = (typeof STATUS)[number];
const LABEL: Record<Status, string> = {
  'established-acquisition':
    'acquisition option established; nothing executed or eaten',
  'information-trial-only':
    'information trial only; no food acquisition option is established',
  'no-option-established': 'no food acquisition option is established',
};
const ACTIONS = {
  navigate: 'navigate (base:navigate:1, kernel.navigate, foundation-forest@1)',
  gather: 'gather (base:gather:1, forest.gather, foundation-forest@1)',
  eat: 'eat (base:eat:1, forest.eat, foundation-forest@1)',
  scan: `${LOCAL_SCAN_ID} (${LOCAL_SCAN_REVISION})`,
} as const;
const NEVER =
  'no movement, gathering, eating or tasting; creates, reserves or replenishes no food or stock; no nutrition, warmth, healing or reward';

interface Ceilings {
  rounds: number;
  distance: number;
  energy: number;
}
interface Inputs {
  food: string;
  ceilings: Ceilings;
  item: V7Stack | null;
  source: string | null;
  record: string | null;
}
interface Ref extends V7Data {
  id: string;
  kind: string;
  revision: string | null;
  observedAt: number;
}
interface Leg {
  verified: boolean;
  distance: number | null;
  rounds: number | null;
  energy: number | null;
  open: boolean;
  note: string;
}
interface Option extends V7Data {
  sequence: string;
  target: string;
  resource: string;
  quantity: number;
  actions: string[];
  rounds: number | null;
  energy: number | null;
  distance: number | null;
  checks: string[];
  unknown: string[];
  blocked: string[];
  label: 'verified feasible' | 'conditional';
}
interface AssessRecord extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  mode: string;
  status: 'assessing' | 'completed' | 'interrupted';
  tick: number;
  paidEnergy: number;
  report: string | null;
  stopReason: string | null;
}

const round = (x: number) => v7RoundNumber(x);
const two = (x: number) => x.toFixed(2);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const edible = (w: V7World, resource: string) =>
  (w.resources.find((r) => r.id === resource)?.nutrition ?? 0) > 0;
const sought = (x: Inputs, resource: string) =>
  x.food === 'any' || x.food === resource;
const area = (w: V7World): LocalScanArea => ({
  sector: 'all',
  radius: w.config.vision,
  seek: 'exposed-food',
});
class Refusal extends Error {}

function record(a: V7Actor): AssessRecord | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as AssessRecord) : null;
}
function stored(a: V7Actor, key: string): V7Data[] {
  const raw = a.extensionState[key];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}
const enclosureAt = (w: V7World, p: V7Point) =>
  w.objects.find((o) => o.spatial.enclosure && v7Interior(p, o.spatial)) ??
  null;

/** Every check that needs no payment, before any cost; throws a Refusal. */
function inputs(c: V7ActionContext): Inputs {
  const { world: w, actor: a, action } = c;
  const v = a.vitals;
  if (v.health <= 0) throw new Refusal('you are not alive');
  if (v.health < P.collapse)
    throw new Refusal(
      `your health ${two(v.health)} is below 20: the body has collapsed`,
    );
  if (v.energy + 1e-8 < P.observe + P.reserve)
    throw new Refusal(
      `energy ${two(v.energy)} is below 10.2: an assessment costs 0.2 and keeps 10`,
    );
  const food = action.args.food === undefined ? 'any' : text(action.args.food);
  if (food !== 'any' && !edible(w, food))
    throw new Refusal(`food is any or an edible kind; ${food} is not`);
  const limit = (key: keyof Ceilings, arg: string, whole: boolean) => {
    const raw = action.args[arg];
    if (raw === undefined) return P.defaults[key];
    const n = Number(raw);
    if (
      typeof raw !== 'number' ||
      !Number.isFinite(n) ||
      n < (key === 'rounds' ? 1 : 0) ||
      n > P.limits[key] ||
      (whole && !Number.isInteger(n))
    )
      throw new Refusal(
        `${arg} is ${whole ? 'a whole number ' : ''}from ${key === 'rounds' ? '1' : '0'} to ${String(P.limits[key])}`,
      );
    return n;
  };
  const ceilings = {
    rounds: limit('rounds', 'maxRounds', true),
    distance: limit('distance', 'maxDistance', false),
    energy: limit('energy', 'maxEnergy', false),
  };
  const itemId = text(action.args.item),
    sourceId = text(action.args.source),
    recordKey = text(action.args.record);
  const item = itemId
    ? (w.stacks.find(
        (s) => s.id === itemId && s.owner === a.id && !s.reservedFor,
      ) ?? null)
    : null;
  if (itemId && !item)
    throw new Refusal(`${itemId} is not one of your own unreserved items`);
  if (sourceId) {
    const view = v7Observe(w, a.id);
    if (
      !view.objects.some((o) => o.id === sourceId) &&
      !view.stacks.some((s) => s.id === sourceId) &&
      !a.memory.objects.some((m) => m.object.id === sourceId)
    )
      throw new Refusal(
        `${sourceId} is not a source in your sight or your own records`,
      );
  }
  const reportIds = [
    ...stored(a, LOCAL_SCAN_REPORTS),
    ...stored(a, REPORTS),
  ].map((r) => text(r.report));
  if (
    recordKey &&
    !a.memory.knowledge?.[recordKey] &&
    !reportIds.includes(recordKey)
  )
    throw new Refusal(`${recordKey} is not a record or report of your own`);
  return {
    food,
    ceilings,
    item,
    source: sourceId || null,
    record: recordKey || null,
  };
}

/** Runs actions' own handlers on a discarded copy of the world, from a given position. Only
 * whether each check passes and the energy it takes are kept; nutrition and harm are not. */
function rehearse(
  w: V7World,
  a: V7Actor,
  at: V7Point,
  steps: ((
    copy: V7World,
    me: V7Actor,
  ) => {
    ability: string;
    handler: string;
    args: V7Data;
  })[],
): { passed: boolean; energy: number | null; failure: string | null } {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id);
  if (!me) return { passed: false, energy: null, failure: 'no body found' };
  me.position = { ...at };
  const start = me.vitals.energy,
    work: V7Work = { remaining: 1, spend: () => undefined };
  for (const make of steps) {
    const s = make(copy, me),
      handler = FOREST_BASE.handlers[s.handler];
    if (!handler)
      return {
        passed: false,
        energy: null,
        failure: `${s.handler} is not available`,
      };
    try {
      handler({
        world: copy,
        actor: me,
        action: { interface: s.ability, args: s.args },
        work,
        emit: (type, description, data = {}, target = null) => {
          forestEvent(
            copy,
            type,
            description,
            me.position,
            me.id,
            data,
            target,
          );
        },
      });
    } catch (error) {
      return {
        passed: false,
        energy: null,
        failure: `${s.ability}: ${error instanceof Error ? error.message : 'refused'}`,
      };
    }
  }
  return {
    passed: true,
    energy: round(start - me.vitals.energy),
    failure: null,
  };
}

/** Travel to a source by navigate's own rules: its target resolution and route planner over
 * remembered and visible geometry, its step (speed x dt / travel factor, ending at each
 * waypoint) and its effort (distance x travel factor x 2 x carried-mass factor). Nothing moves. */
function travel(c: V7ActionContext, o: V7Object): Leg & { arrival: V7Point } {
  const { world: w, actor: a } = c,
    here = { ...a.position };
  const none = (note: string): Leg & { arrival: V7Point } => ({
    verified: false,
    distance: null,
    rounds: null,
    energy: null,
    open: false,
    note,
    arrival: here,
  });
  if (v7Reach(a, o.spatial))
    return {
      verified: true,
      distance: 0,
      rounds: 0,
      energy: 0,
      open: false,
      note: 'within reach now: no travel',
      arrival: here,
    };
  if (w.state.forestRouting !== 1)
    return none('route unknown: navigate route planning is not available');
  let goal: V7Point;
  try {
    goal = v7NavigationTarget(w, a, {
      interface: 'navigate',
      args: { target: o.id },
    }).goal;
  } catch {
    return none('route unknown: the source is not in your records');
  }
  const route = forestRoute(w, a, goal, c.work);
  if (route.status !== 'reachable')
    return none(
      `route unknown: ${route.status} (${route.reasonCode}) over what you have seen`,
    );
  const load = v7Load(w, a),
    factor =
      1 +
      Math.max(0, load - 3) * 0.15 * (w.config.experience?.carryingScale ?? 1),
    path = [...route.path];
  let p = here,
    distance = 0,
    energy = 0,
    rounds = 0,
    open = !enclosureAt(w, p);
  while (path.length && rounds < P.steps) {
    const waypoint = path[0];
    if (!waypoint) break;
    const tf = w.config.development ? openConditions(w, p).travelFactor : 1,
      t = v7Travel(p, [waypoint], (w.config.speed * w.config.dt) / tf);
    distance += t.distance;
    energy += t.distance * tf * 2 * factor;
    rounds += 1;
    p = t.position;
    if (!enclosureAt(w, p)) open = true;
    if (!t.path.length) path.shift();
    if (v7Distance(p, goal) < 0.03 || v7Reach({ ...a, position: p }, o.spatial))
      return {
        verified: true,
        distance: round(distance),
        rounds,
        energy: round(energy),
        open,
        note: `verified continuous route over what you have seen (${String(route.path.length)} waypoint(s)); a new obstacle or person can still stop a step`,
        arrival: p,
      };
  }
  return none('route unknown: the planned route does not reach the source');
}

/** Exposure while a sequence runs: the ordinary body update continues; below body 7 the
 * modelled cold damage is (7 - body) x 0.18 health a round (not a forecast of survival). */
function exposure(a: V7Actor, rounds: number) {
  const t = a.vitals.temperature,
    perRound = t < P.cold ? round((P.cold - t) * P.damage) : 0;
  return { perRound, total: round(perRound * rounds) };
}

/** One candidate sequence: the checks and costs of its actions, or what stays unknown. */
function option(
  c: V7ActionContext,
  sequence: string,
  target: string,
  resource: string,
  quantity: number,
  leg: Leg | null,
  run: { passed: boolean; energy: number | null; failure: string | null },
  ceilings: Ceilings,
): Option {
  const { actor: a } = c,
    checks: string[] = [],
    unknown: string[] = [],
    blocked: string[] = [];
  const needed = [
    ...(leg && leg.rounds !== 0 ? (['navigate'] as const) : []),
    ...(sequence === 'gather-then-eat' ? (['gather'] as const) : []),
    'eat' as const,
  ];
  const actions = needed.map((name) => ACTIONS[name]);
  for (const name of needed)
    if (!a.mastered.includes(name)) blocked.push(`${name} is not mastered`);
  if (leg) {
    if (!leg.verified) unknown.push(leg.note);
    else if (leg.rounds) checks.push(`travel: ${leg.note}`);
    if (leg.distance !== null && leg.distance > ceilings.distance + 1e-9)
      blocked.push(
        `travel of ${String(leg.distance)} exceeds your movement ceiling ${String(ceilings.distance)}`,
      );
    if (leg.rounds && leg.open && a.vitals.temperature < P.cold)
      unknown.push(
        'safety unverified: the route crosses open ground with your body below 7 and cold exposure on the way is not previewed',
      );
  }
  if (run.passed)
    checks.push(
      `${sequence === 'gather-then-eat' ? 'gather and eat' : 'eat'} pass their own checks now (handlers rehearsed on a discarded copy)`,
    );
  else if (run.failure) blocked.push(run.failure);
  const known = a.memory.discoveries?.[resource],
    when = String(Number(known?.observedAt));
  if (!known)
    unknown.push(
      `${resource} is not in your own eating records: its effect and safety are unknown`,
    );
  else if (Number(known.toxicity ?? 0) > 0)
    unknown.push(
      `safety unverified: your record of round ${when} shows harm from ${resource}`,
    );
  else
    checks.push(
      `your record of round ${when}: ${resource} caused no harm then`,
    );
  const rounds =
    leg && leg.rounds === null
      ? null
      : (leg?.rounds ?? 0) + (sequence === 'gather-then-eat' ? 2 : 1);
  const energy =
    run.energy === null || (leg && leg.energy === null)
      ? null
      : round((leg?.energy ?? 0) + run.energy);
  if (rounds !== null) {
    const e = exposure(a, rounds);
    if (a.vitals.health - e.total < P.collapse)
      unknown.push(
        `safety unverified: modelled cold damage of ${String(e.total)} over ${String(rounds)} round(s) could bring health below 20`,
      );
  }
  return {
    sequence,
    target,
    resource,
    quantity,
    actions,
    rounds,
    energy,
    distance: leg ? leg.distance : 0,
    checks,
    unknown,
    blocked,
    label:
      !unknown.length && !blocked.length && rounds !== null && energy !== null
        ? 'verified feasible'
        : 'conditional',
  };
}

function meta(
  w: V7World,
  a: V7Actor,
  actionId: string | null,
  mode: string,
  status: Status | 'assessing' | 'refused' | 'cancelled',
  refs: Ref[],
  known: string[],
  unknown: string[],
  empty: string[],
): V7Data {
  const ages = refs.map((r) => r.observedAt);
  return {
    operation: ID,
    actor: a.id,
    actionId,
    round: w.tick,
    mode,
    status,
    evidenceRefs: refs.map((r) => ({
      id: r.id,
      kind: r.kind,
      revision: r.revision,
      observedAt: r.observedAt,
    })),
    known,
    unknown,
    reward: 'none',
    visual: {
      component: 'assessment-report',
      category: 'food-acquisition',
      status,
      label:
        status in LABEL
          ? LABEL[status as Status]
          : status === 'assessing'
            ? 'assessing; no result yet'
            : `${status}; no report`,
      evidenceTimestamp: {
        newest: ages.length ? Math.max(...ages) : null,
        oldest: ages.length ? Math.min(...ages) : null,
      },
      sourceRevision: [
        ...new Set(refs.map((r) => r.revision).filter((r) => r !== null)),
      ],
      uncertainty: unknown,
      observedEmpty: empty,
      movement: 'none',
      animate: false,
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

function refuse(
  c: V7ActionContext,
  mode: string,
  why: string,
): V7HandlerResult {
  const { world: w, actor: a } = c;
  say(
    w,
    a,
    EVENTS.refused,
    `Assessment refused before any cost: ${why}. Nothing was spent and no report was made.`,
    {
      ...meta(w, a, null, mode, 'refused', [], [], [], []),
      reason: why,
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

/** Ends a paid assessment that never completed, once: no report, nothing refunded. */
function interrupt(
  w: V7World,
  a: V7Actor,
  r: AssessRecord,
  reason: string,
  cause: string,
): void {
  r.status = 'interrupted';
  r.stopReason = reason;
  say(
    w,
    a,
    EVENTS.cancelled,
    `Assessment ${r.actionId} ended without a report: ${reason}. The ${String(r.paidEnergy)} energy paid is not refunded; a new request is a fresh checked assessment.`,
    {
      ...meta(w, a, r.actionId, r.mode, 'cancelled', [], [], [], []),
      cause,
      completion: 'interrupted',
      paidEnergy: r.paidEnergy,
    },
    r.actionId,
  );
}

function assess(c: V7ActionContext, mode: 'assess' | 'reassess') {
  const { world: w, actor: a } = c;
  let x: Inputs;
  try {
    x = inputs(c);
  } catch (error) {
    if (error instanceof Refusal) return refuse(c, mode, error.message);
    throw error;
  }
  const previous = stored(a, REPORTS).at(-1) ?? null;
  if (mode === 'reassess' && !previous)
    return refuse(c, mode, 'you hold no report to reassess: assess first');
  const open = record(a);
  if (open?.status === 'assessing')
    interrupt(w, a, open, 'its round ended before completion', 'interrupted');
  // Evidence: current sight, own items, own records and the stored scan reports themselves.
  const tick = w.tick,
    body = { ...a.vitals },
    view = v7Observe(w, a.id),
    inSight = new Set(view.objects.map((o) => o.id)),
    seen = localScanCandidates(w, a, area(w)).filter((k) =>
      sought(x, text(k.resource)),
    ),
    owned = w.stacks
      .filter((s) => s.owner === a.id && !s.reservedFor && s.quantity > 0)
      .map((s) => ({ s, profile: collectiveFoodProfile(w, s) }))
      .filter(
        ({ s, profile }) =>
          !!profile &&
          profile.nutrition > 0 &&
          (sought(x, s.resource) || sought(x, profile.id)),
      )
      .slice(0, P.list),
    remembered = a.memory.objects
      .filter((m) => {
        const r = m.object.data.resource;
        return (
          !inSight.has(m.object.id) &&
          typeof r === 'string' &&
          typeof m.object.data.stock === 'number' &&
          edible(w, r) &&
          sought(x, r)
        );
      })
      .sort(
        (m, n) => n.seenAt - m.seenAt || (m.object.id < n.object.id ? -1 : 1),
      )
      .slice(0, P.list),
    scans = stored(a, LOCAL_SCAN_REPORTS),
    examined = new Set(
      scans.flatMap((r) =>
        isData(r.footprint) && Array.isArray(r.footprint.examined)
          ? r.footprint.examined.map(text)
          : [],
      ),
    ),
    fresh = localScanFootprint(w, a, area(w)),
    unexamined = fresh.examined.filter((k) => !examined.has(k)),
    here = forestClimate(w, a.position),
    shelter = enclosureAt(w, a.position),
    empty = seen.filter((k) => k.status === 'empty').map((k) => text(k.id));
  const refs: Ref[] = [
    ...owned.map(({ s }) => ({
      id: s.id,
      kind: 'owned item',
      revision: null,
      observedAt: tick,
    })),
    ...seen.map((k) => ({
      id: text(k.id),
      kind: 'in sight now',
      revision: (k.revision as string | null) ?? null,
      observedAt: tick,
    })),
    ...remembered.map((m) => ({
      id: m.object.id,
      kind: 'remembered',
      revision: m.object.revision,
      observedAt: m.seenAt,
    })),
    ...scans.map((r) => ({
      id: text(r.report),
      kind: `stored ${LOCAL_SCAN_ID} report`,
      revision: LOCAL_SCAN_REVISION,
      observedAt: Number(r.observedAt),
    })),
    ...(x.record && a.memory.knowledge?.[x.record]
      ? [
          {
            id: x.record,
            kind: 'personal record',
            revision: null,
            observedAt: a.memory.knowledge[x.record]?.tick ?? tick,
          },
        ]
      : []),
  ];
  // Commit: one paid round.
  const actionId = v7Id(w, 'assessment');
  v7Spend(a, P.observe);
  const r: AssessRecord = {
    operation: ID,
    actionId,
    actor: a.id,
    mode,
    status: 'assessing',
    tick,
    paidEnergy: P.observe,
    report: null,
    stopReason: null,
  };
  a.extensionState[STATE] = r;
  say(
    w,
    a,
    EVENTS.started,
    `Assessing food acquisition (${mode}, 0.2 energy paid): your body, own items, what you see now, your own records and stored scans. You stay where you are.`,
    meta(w, a, actionId, mode, 'assessing', refs, [], [], empty),
    actionId,
  );
  // Candidate sequences, costed by the actions' own checks and rules.
  const options: Option[] = [];
  for (const { s, profile } of owned) {
    const n = s.quantity >= 1 ? 1 : round(s.quantity);
    const run = rehearse(w, a, a.position, [
      () => ({
        ability: 'eat',
        handler: 'forest.eat',
        args: { target: s.id, quantity: n },
      }),
    ]);
    options.push(
      option(
        c,
        'eat-owned',
        s.id,
        profile?.id ?? s.resource,
        n,
        null,
        run,
        x.ceilings,
      ),
    );
  }
  for (const k of seen.filter(
    (k) => k.status === 'exposed-units' && k.kind !== 'loose item',
  )) {
    const o = w.objects.find((o) => o.id === text(k.id));
    if (!o) continue;
    const leg = travel(c, o);
    const run = leg.verified
      ? rehearse(w, a, leg.arrival, [
          () => ({
            ability: 'gather',
            handler: 'forest.gather',
            args: { target: o.id, quantity: 1 },
          }),
          (copy, me) => ({
            ability: 'eat',
            handler: 'forest.eat',
            args: {
              target:
                [...copy.stacks]
                  .reverse()
                  .find((s) => s.owner === me.id && s.origin === o.id)?.id ??
                '',
              quantity: 1,
            },
          }),
        ])
      : { passed: false, energy: null, failure: null };
    options.push(
      option(
        c,
        'gather-then-eat',
        o.id,
        text(k.resource),
        1,
        leg,
        run,
        x.ceilings,
      ),
    );
  }
  const loose = seen
    .filter((k) => k.status === 'exposed-units' && k.kind === 'loose item')
    .map((k) => ({
      id: text(k.id),
      resource: text(k.resource),
      status:
        'loose item in sight: picking it up is outside this assessment (scan, navigate, gather, eat); its cost is not previewed',
    }));
  const established = options.filter((o) => o.label === 'verified feasible');
  // A further stationary scan, only over lit in-range cells no stored scan has examined.
  const after = a.vitals,
    scanWhy = localScanUnsafe(a),
    trialBlocked = [
      ...(a.mastered.includes(LOCAL_SCAN_ID)
        ? []
        : [`${LOCAL_SCAN_ID} is not mastered (study 1 round)`]),
      ...(scanWhy ? [scanWhy] : []),
      ...(x.ceilings.energy + 1e-9 < LOCAL_SCAN.observe
        ? [
            `its 0.2 energy exceeds your trial energy ceiling ${String(x.ceilings.energy)}`,
          ]
        : []),
    ];
  const trial =
    !established.length && unexamined.length
      ? {
          action: ACTIONS.scan,
          args: {
            mode: 'scan',
            sector: 'all',
            radius: w.config.vision,
            seek: 'exposed-food',
          },
          viewpoint: { x: round(a.position.x), y: round(a.position.y) },
          target: {
            unexaminedLitCells: unexamined.length,
            cells: unexamined.slice(0, P.cells),
          },
          purpose:
            'record a dated examined footprint of lit cells in sight that your stored scans have not examined; it uses ordinary sight only and may find no food',
          limits: { rounds: 1, distance: 0, energy: LOCAL_SCAN.observe },
          stopping:
            'ends after its one paid round; refused at no cost if health is below 20, energy below 10.2 or no cell is lit and in sight',
          cost: {
            rounds: 1,
            energy: LOCAL_SCAN.observe,
            movement: 0,
            material: 'none',
          },
          blocked: trialBlocked,
          uncertainty:
            'explicitly uncertain: it does not imply food will be found',
        }
      : null;
  const status: Status = established.length
    ? 'established-acquisition'
    : trial && !trial.blocked.length
      ? 'information-trial-only'
      : 'no-option-established';
  const t = exposure(a, 1);
  const unknown = [
    ...remembered.map(
      (m) =>
        `${m.object.id}: stock now unknown (last seen round ${String(m.seenAt)} with ${String(Number(m.object.data.stock))})`,
    ),
    ...options.flatMap((o) => o.unknown.map((u) => `${o.target}: ${u}`)),
    'food out of sight: not examined; route, cost, safety and identity beyond sight stay unknown',
    'obstructed and low-light cells: not certified by any scan',
  ];
  const missing = [
    ...(established.length
      ? []
      : [
          'an owned edible item or a source in sight with visible units whose every check and cost is established',
        ]),
    ...(owned.length ? [] : ['no edible item is owned']),
    ...options.flatMap((o) => o.blocked.map((b) => `${o.target}: ${b}`)),
    ...(trial ? trial.blocked : []),
  ];
  const known = [
    `body ${two(body.temperature)}, health ${two(body.health)}, energy ${two(body.energy)}, satiety ${two(body.satiety)}`,
    ...(empty.length ? [`observed empty now: ${empty.join(', ')}`] : []),
    `${String(fresh.examined.length)} lit cell(s) in sight now; ${String(unexamined.length)} not examined by your stored scans`,
  ];
  const sources = refs.map((ref) => ({ ...ref }));
  const fingerprint = v7Signature({
    food: x.food,
    ceilings: x.ceilings,
    owned: owned.map(({ s }) => [s.id, s.resource, s.quantity]),
    seen: seen.map((k) => [k.id, k.revision, k.stock]),
    remembered: remembered.map((m) => [
      m.object.id,
      m.seenAt,
      m.object.data.stock ?? null,
    ]),
    scans: scans.map((s) => s.report ?? null),
    unexamined,
    enclosure: shelter?.id ?? null,
    cold: body.temperature < P.cold,
    options: options.map((o) => [o.target, o.label, o.blocked, o.unknown]),
    status,
    trial: trial?.blocked ?? null,
    named: [x.item?.id ?? null, x.source, x.record],
  });
  const repeat = stored(a, REPORTS)
    .filter((p) => p.fingerprint === fingerprint && p.repeats === null)
    .at(-1);
  const report: V7Data = v7Json({
    report: actionId,
    actor: a.id,
    mode,
    observedAt: tick,
    status,
    acquisition: established.length
      ? `established: ${established.map((o) => `${o.sequence} ${o.target}`).join('; ')} (not executed)`
      : 'no food acquisition option is established',
    sought: x.food,
    ceilings: { ...x.ceilings },
    body: {
      temperature: round(body.temperature),
      health: round(body.health),
      energy: round(body.energy),
      energyAfterPayment: round(after.energy),
      satiety: round(body.satiety),
      indoor: here.indoor,
      enclosure: shelter?.id ?? null,
      coldLine: P.cold,
      modelledColdDamagePerRound: t.perRound,
    },
    evidence: {
      owned: owned.map(({ s, profile }) => ({
        id: s.id,
        resource: s.resource,
        kind: profile?.id ?? s.resource,
        quantity: s.quantity,
      })),
      inSight: seen,
      observedEmpty: empty,
      looseItems: loose,
      remembered: remembered.map((m) => ({
        id: m.object.id,
        revision: m.object.revision,
        resource: text(m.object.data.resource),
        lastSeen: m.seenAt,
        stockThen: m.object.data.stock ?? null,
        status:
          'dated lead from your own records: never treated as stocked now; not examined',
      })),
      scans: scans.map((s) => ({
        report: s.report ?? null,
        observedAt: s.observedAt ?? null,
        viewpoint: s.viewpoint ?? null,
        result: s.result ?? null,
        examinedCells:
          isData(s.footprint) && Array.isArray(s.footprint.examined)
            ? s.footprint.examined.length
            : 0,
        status:
          'the stored report itself, dated; a partial footprint is not full coverage',
      })),
      coverageNow: {
        litInSight: fresh.examined.length,
        unexamined: unexamined.length,
        obstructed: fresh.obstructed.length,
        dim: fresh.dim.length,
        lightAtViewpoint: fresh.viewLight,
        lowLightLine: LOCAL_SCAN.light,
      },
      named: {
        item: x.item?.id ?? null,
        source: x.source,
        record: x.record,
      },
      previous: previous ? (previous.report ?? null) : null,
    },
    sources,
    assumptions: [
      'only what you see now, own and recorded is evidence; hidden stock is never read',
      'a remembered source is never treated as stocked now',
      'gather and eat costs come from their own handlers rehearsed on a discarded copy; travel from navigate route planning and step rule over what you have seen',
      'safety of a food comes only from your own eating records',
      'other people are not assumed to give, agree or help',
    ],
    candidates: options,
    known,
    unknown,
    missing,
    trial,
    noTrial:
      status !== 'no-option-established'
        ? null
        : trial
          ? `no useful trial is yet established: the scan trial is blocked (${trial.blocked.join('; ')})`
          : 'no useful trial is yet established: fresh sight finds no lit, in-range cell that your stored scans have not examined, and travel out of sight is not prescribed',
    survival:
      'not certified: the ordinary body update, hunger and cold continue every round',
    never: NEVER,
    paid: { energy: P.observe, rounds: 1, completion: 'completed' },
    fingerprint,
    repeats: repeat ? text(repeat.report) : null,
    newInformation: !repeat,
  }) as V7Data;
  r.status = 'completed';
  r.report = actionId;
  const done = say(
    w,
    a,
    EVENTS.completed,
    `Assessed food acquisition (0.2 energy): ${LABEL[status]}${repeat ? `; evidence unchanged since report ${text(repeat.report)}, no new information` : ''}. ${trial && status === 'information-trial-only' ? `Uncertain trial: a stationary scan of ${String(unexamined.length)} unexamined lit cell(s), 1 round and 0.2 energy; it may find nothing.` : status === 'no-option-established' ? 'No useful trial is yet established.' : ''}${empty.length ? ` Observed empty: ${empty.join(', ')}.` : ''} Nothing was moved, gathered or eaten.`,
    {
      ...meta(w, a, actionId, mode, status, refs, known, unknown, empty),
      report,
      energy: P.observe,
    },
    actionId,
  );
  a.extensionState[REPORTS] = v7Json(
    [...stored(a, REPORTS), report].slice(-P.keep),
  );
  if (!repeat) {
    a.memory.knowledge ??= {};
    a.memory.knowledge[KNOWLEDGE] = {
      key: KNOWLEDGE,
      subject: ID,
      property: 'food acquisition',
      value: v7Json({
        report: actionId,
        status,
        acquisition: report.acquisition ?? null,
        observedEmpty: empty,
        trial: trial ? trial.target.unexaminedLitCells : null,
      }),
      method: 'evidence-only assessment; nothing moved, gathered or eaten',
      condition: `round ${String(tick)}, ${here.indoor ? `inside ${shelter?.id ?? 'an enclosure'}` : 'in the open'}`,
      evidence: done ?? '',
      tick,
      verified: false,
    };
  }
  return { complete: true, writes: [] };
}

/** Immediate and free: ends a paid assessment cut short, or confirms nothing is open. */
function cancel(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const r = record(a);
  if (r?.status === 'assessing') {
    interrupt(w, a, r, 'cancelled by you', 'cancel');
    return { complete: true, writes: [] };
  }
  say(
    w,
    a,
    EVENTS.cancelled,
    'Cancelled: no assessment was open and nothing runs in the background. Nothing was spent.',
    {
      ...meta(w, a, r?.actionId ?? null, 'cancel', 'cancelled', [], [], [], []),
      cause: 'cancel',
      completion: 'completed',
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode);
  if (mode === 'cancel') return cancel(c);
  if (mode === 'assess' || mode === 'reassess') return assess(c, mode);
  return refuse(c, mode, `mode is one of ${MODES.join(', ')}`);
}

export const LONG_EX27_FOOD_ASSESSMENT: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Assess food acquisition from evidence only: own items, what you see now, your own records and stored scans. Options are costed by the real checks of navigate, gather and eat without performing them; remembered sources are never treated as stocked. Moves, gathers and eats nothing.',
  reuse: {
    experiment:
      'scan-local-surroundings@1 (perception:local-area-scan:stationary-sight:1: its coverage and sight checks, its stored reports read in full, proposed as a trial only); navigate (base:navigate:1, kernel.navigate, foundation-forest@1: target resolution, route planner, step 0.8 per round, effort distance x 2 x carried mass); gather (base:gather:1, forest.gather) and eat (base:eat:1, forest.eat) handlers rehearsed on a discarded copy; assess-friction-ignition@1 and assess-cold-response@1 (refusal before cost, report layout, 0.18 cold damage line)',
    source:
      'long-ex27-local-scan.ts (localScanFootprint, localScanCandidates, localScanUnsafe, LOCAL_SCAN_REPORTS, LOCAL_SCAN: pure exports added, package unchanged); continuous-navigation-target.ts (v7NavigationTarget); forest-routing.ts (forestRoute); continuous-geometry.ts (v7Travel, v7Reach, v7Interior, v7Distance); open-physical.ts (openConditions); continuous-base.ts (v7Spend, v7Load, v7ObjectSchema); forest-foundation.ts (FOREST_BASE handlers); collective-food-profile.ts; continuous-observation.ts (v7Observe); forest-climate.ts (forestClimate, forestEvent); long-ex27-cold-response-physics.ts (COLD_RESPONSE); the openRemember record layout (open-foundation.ts), written directly so no trial event is emitted',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the evidence comparison, side-effect-free cost previews, status and dated report. No hook, process or reward.',
  },
  abilities: [
    {
      id: ID,
      name: 'Assess food acquisition',
      function:
        'Compare ways to get food from actual evidence only: own items, what you see now, your own records and stored scans. Costs options by the real checks of navigate, gather and eat without doing them, and states whether an option, only an uncertain information trial, or nothing is established.',
      equivalence: 'food:acquisition-options:evidence-assessment:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          food: { type: 'string', maxLength: 100 },
          item: { type: 'string', maxLength: 200 },
          source: { type: 'string', maxLength: 200 },
          record: { type: 'string', maxLength: 200 },
          maxRounds: { type: 'integer', minimum: 1, maximum: 40 },
          maxDistance: { type: 'number', minimum: 0, maximum: 20 },
          maxEnergy: { type: 'number', minimum: 0, maximum: 20 },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. assess and reassess: 1 round and 0.2 energy, no material, needing a living body, health 20+ and energy 10.2+ (10 kept); allowed below body 7 (no effort). Optional: food (any or an edible kind), item (own), source (in sight or in your records), record (your own), ceilings maxRounds (default 1), maxDistance (0) and maxEnergy (0.2): limits, not permission. Invalid input is refused before any cost. Hunger, cold and the body update continue. cancel: free; paid energy is not refunded.',
      effects:
        'A dated report in your memory: body readings, evidence with dates and revisions, assumptions, candidate sequences with the costs of their own action checks or explicit unknowns, missing needs and a status: established-acquisition (an owned item or a source in sight, every cost and safety established), information-trial-only (a stationary scan of lit unexamined cells in sight, which may find nothing) or no-option-established. Remembered sources stay dated leads. Unchanged evidence adds no information. No movement, gathering, eating, food, warmth, healing or reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completed event never carries a qualified flag: assessing earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One paid completion step; nothing is reserved and nothing runs on. A round cut short after payment gives no report and no refund; a new request is a fresh checked assessment. Death ends it; completed reports stay as dated evidence.',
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
    if (r?.status === 'assessing')
      interrupt(w, a, r, 'ended by death', 'death');
  },
};

export {
  ID as FOOD_ASSESSMENT_ID,
  REVISION as FOOD_ASSESSMENT_REVISION,
  EVENTS as FOOD_ASSESSMENT_EVENTS,
  STATUS as FOOD_ASSESSMENT_STATUS,
};

/** Pure helper exported unchanged for examine-material-by-hand@1, which previews pickup and
 * gather checks on a discarded copy of the world without performing them. */
export { rehearse as foodAssessmentRehearse };

/** Pure helper exported unchanged for examine-material-by-touch@1, which reports the same
 * modelled cold exposure for a one-round step. */
export { exposure as foodAssessmentExposure };

/** Pure helper exported unchanged for inspect-plant-tissue@1, which previews the navigate
 * distance, rounds and energy to a plant out of reach without moving anyone. */
export { travel as foodAssessmentTravel };
