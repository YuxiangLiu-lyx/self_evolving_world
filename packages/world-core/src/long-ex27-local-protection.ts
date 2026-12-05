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
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Clone, v7Json, v7Number, v7String } from './continuous-data.js';
import { v7Distance, v7Reach } from './continuous-geometry.js';
import { v7Observe } from './continuous-observation.js';
import { workKey } from './collective-work.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { forestPhysiology } from './forest-environment.js';
import { foodTenths } from './forest-food-accounting.js';
import { FOREST_BASE } from './forest-foundation.js';
import { foodAssessmentTravel } from './long-ex27-food-assessment.js';
import {
  rewarmingPreview,
  rewarmingPreviewData,
} from './long-ex27-metabolic-rewarming.js';
import { LONG_EX27_INSULATION } from './long-ex27-insulation.js';
import {
  LAYER,
  LAYER_ID,
  LAYER_REVISION,
  layerComposition,
  layerSummary,
  layerUnsuitable,
  layersOn,
} from './long-ex27-insulation-physics.js';
import {
  LONG_EX27_INSULATION_PREPARATION,
  PREPARE,
  PREPARE_ID,
  PREPARE_REVISION,
} from './long-ex27-insulation-preparation.js';
import {
  HAND_EXAMINATION_ID,
  HAND_EXAMINATION_REVISION,
  LONG_EX27_HAND_EXAMINATION,
} from './long-ex27-hand-examination.js';
import {
  LEAN_TO_COST,
  LEAN_TO_STAGES,
  LONG_EX27_LEAN_TO,
} from './long-ex27-lean-to.js';
import {
  PROTECTION_EVENTS as EVENTS,
  PROTECTION_ID as ID,
  PROTECTION_REVISION as REVISION,
  protectionEnsure as ensure,
  protectionEvent as event,
  protectionIsData as isData,
  protectionOpenRun as openRun,
  protectionRecord as record,
  protectionRound as round,
  protectionSave as save,
  protectionShown as shown,
  protectionText as text,
  protectionVisual as visualOf,
  protectionXy as xy,
} from './long-ex27-local-protection-physics.js';
import type {
  Limits,
  Rec,
  Run,
  StepRecord,
} from './long-ex27-local-protection-physics.js';
import {
  LEAN_TO,
  LEAN_TO_ID,
  LEAN_TO_KIND,
  LEAN_TO_REVISION,
  LEAN_TO_SLOTS,
  leanToExposure,
  leanToMeasure,
  leanToOccupants,
  leanToPanels,
  leanToRun,
  leanToUnsuitable,
} from './long-ex27-lean-to-physics.js';

/** ex27: bounded local thermal protection. A general controller that assesses and runs, one
 * explicitly confirmed and quoted round at a time, the represented local protections: a loose
 * fibre layer of place-thermal-insulation@1 and the tested lean-to of assemble-weather-shelter@1,
 * with material tests of prepare-insulating-material@1 and examine-material-by-hand@1 and
 * acquisition by foundation gather and pickup. Every paid round is the dependency's own handler,
 * called once with its own checks and costs; each quote is that handler rehearsed on a discarded
 * copy. Nothing here adds heat, insulation, material or mastery. */

const HANDLER = `long.${ID}`;
const MODES = [
  'assess',
  'acquire-step',
  'place-step',
  'measure',
  'recover',
  'resume',
  'cancel',
] as const;
/** Operation limits: 0.2 observation, a 15-energy floor, the 20 health and 7 body lines. */
const P = {
  observe: 0.2,
  floor: 15,
  health: 20,
  cold: 7,
  /** Forecast horizon in rounds, and the most perceived and remembered entries reported. */
  horizon: 24,
  listed: 8,
  leads: 6,
  /** Ceilings a run may declare. */
  maxRounds: 40,
  maxDistance: 20,
  maxEnergy: 25,
} as const;
/** The lean-to design's members and bark cover units, from its own slots and panels. */
const MEMBERS = LEAN_TO_SLOTS.length;
const COVER_UNITS =
  leanToPanels(leanToRun(LEAN_TO.piece)).reduce((n, p) => n + p.need, 0) / 10;
/** Represented materials of the existing handlers. */
const FIBRE = ['dry-grass', 'moss'];
/** Dependency event types that report a refusal, interruption or failure of their own step. */
const STOPPED = /fail|refused|interrupted|collapsed|stopped/;
const clean = (why: string) =>
  why.replace(/\s*Nothing was spent\.?\s*$/, '').replace(/\.$/, '');
const RELEVANT = ['bark', 'branch', ...FIBRE];

type Fn = (c: V7ActionContext) => V7HandlerResult;
type DepKey = 'prepare' | 'examine' | 'layer' | 'shelter' | 'gather' | 'pickup';
interface Dep {
  key: DepKey;
  ability: string;
  revision: string;
  handler: string;
  fn: Fn | undefined;
  /** Where its open process is kept: a collective job, the person's record, or none. */
  process: 'collective' | 'record' | 'none';
  open: string[];
}
const dep = (
  key: DepKey,
  ability: string,
  revision: string,
  handler: string,
  fn: Fn | undefined,
  process: Dep['process'],
  open: string[],
): Dep => ({ key, ability, revision, handler, fn, process, open });
/** The dependency contracts, resolved against the world at every use. */
const DEPS: Record<DepKey, Dep> = {
  prepare: dep(
    'prepare',
    PREPARE_ID,
    PREPARE_REVISION,
    `long.${PREPARE_ID}`,
    LONG_EX27_INSULATION_PREPARATION.handlers[`long.${PREPARE_ID}`],
    'record',
    ['paused'],
  ),
  examine: dep(
    'examine',
    HAND_EXAMINATION_ID,
    HAND_EXAMINATION_REVISION,
    `long.${HAND_EXAMINATION_ID}`,
    LONG_EX27_HAND_EXAMINATION.handlers[`long.${HAND_EXAMINATION_ID}`],
    'record',
    ['inspecting', 'testing'],
  ),
  layer: dep(
    'layer',
    LAYER_ID,
    LAYER_REVISION,
    `long.${LAYER_ID}`,
    LONG_EX27_INSULATION.handlers[`long.${LAYER_ID}`],
    'collective',
    ['active', 'paused'],
  ),
  shelter: dep(
    'shelter',
    LEAN_TO_ID,
    LEAN_TO_REVISION,
    `long.${LEAN_TO_ID}`,
    LONG_EX27_LEAN_TO.handlers[`long.${LEAN_TO_ID}`],
    'collective',
    ['active', 'paused'],
  ),
  gather: dep(
    'gather',
    'gather',
    'foundation-forest@1',
    'forest.gather',
    FOREST_BASE.handlers['forest.gather'],
    'none',
    [],
  ),
  pickup: dep(
    'pickup',
    'pickup',
    'foundation-forest@1',
    'forest.pickup',
    FOREST_BASE.handlers['forest.pickup'],
    'none',
    [],
  ),
};
/** Each step: its mode, dependency, the dependency's mode, whether it is physical work and
 * whether it is a material test (never food or a whole structural branch). */
const STEPS = {
  inspect: ['acquire-step', 'prepare', 'inspect', false, false],
  sample: ['acquire-step', 'prepare', 'sample', true, true],
  separate: ['acquire-step', 'prepare', 'separate', true, true],
  examine: ['acquire-step', 'examine', 'inspect', false, false],
  gather: ['acquire-step', 'gather', null, true, false],
  pickup: ['acquire-step', 'pickup', null, true, false],
  layer: ['place-step', 'layer', 'place', true, false],
  structure: ['place-step', 'shelter', 'assemble', true, false],
  enter: ['place-step', 'shelter', 'enter', true, false],
  remove: ['recover', 'layer', 'remove', true, false],
  dismantle: ['recover', 'shelter', 'dismantle', true, false],
} as const satisfies Record<
  string,
  readonly [string, DepKey, string | null, boolean, boolean]
>;
type StepKind = keyof typeof STEPS;
const STEP_KINDS = Object.keys(STEPS) as StepKind[];
/** Loose covers and ground refuges without a represented mechanism: their open checks. */
const UNRESOLVED: V7Data = {
  'bark-loose-cover': [
    `${LAYER_REVISION} accepts only owned dry-grass or moss; bark has no represented loose-layer density, conductivity, coverage or body-path share`,
    `bark is represented only as overlapped roofing of ${LEAN_TO_REVISION} (0.5 m2 a unit), acting through its tested cover`,
    'no measured trial of bark laid on a body exists; a minimal trial would need a represented bark layer rule first',
  ],
  'low-ground-refuge': [
    'no represented low refuge geometry, enclosure or exchange rule',
    `the only represented ground layer is a dry-grass or moss pad of ${LAYER_REVISION}`,
    `${HAND_EXAMINATION_REVISION} reaches depth 0: no loose soil layer or digging is represented`,
  ],
};

const nothing = (why: string) => new Error(`${why} Nothing was spent.`);
const idOf = (w: V7World, a: V7Actor) => `${a.id}:${ID}:${String(w.tick)}`;

/** The dependency's registered contract in this world and whether this person learned it. */
function contract(w: V7World, a: V7Actor, d: Dep) {
  const ability = w.abilities.find((x) => x.id === d.ability),
    missing = [
      ...(w.revisions.includes(d.revision)
        ? []
        : [`${d.revision} is not installed`]),
      ...(!ability
        ? [`${d.ability} is not registered`]
        : ability.handler !== d.handler
          ? [`${d.ability} is not handled by ${d.handler}`]
          : []),
      ...(d.fn ? [] : [`${d.handler} is missing`]),
    ];
  return {
    ability: d.ability,
    revision: d.revision,
    handler: d.handler,
    resolved: missing.length === 0,
    missing,
    learned: a.mastered.includes(d.ability),
    learning: ability?.learning ?? null,
  };
}

/** The dependency's own open process of this person, or its last one. */
function processOf(w: V7World, a: V7Actor, d: Dep) {
  if (d.process === 'none') return null;
  if (d.process === 'collective') {
    const id = text(a.extensionState[`collective:work:${d.ability}`]),
      j = w.state[workKey(id)];
    if (!id || !isData(j)) return null;
    const status = text(j.status);
    return { id, status, open: d.open.includes(status) };
  }
  const raw = a.extensionState[`long:work:${d.ability}`];
  if (!isData(raw)) return null;
  const id = text(raw.actionId),
    status = text(raw.status);
  return id ? { id, status, open: d.open.includes(status) } : null;
}

const ownedSnapshot = (w: V7World, a: V7Actor) =>
  new Map(
    w.stacks.filter((s) => s.owner === a.id).map((s) => [s.id, s.quantity]),
  );
/** What a call moved into this person's hands: new or grown owned lots. */
function gained(w: V7World, a: V7Actor, before: Map<string, number>) {
  return w.stacks
    .filter(
      (s) =>
        s.owner === a.id &&
        !s.reservedFor &&
        s.quantity > (before.get(s.id) ?? 0) + 1e-9,
    )
    .map((s) => ({
      item: s.id,
      resource: s.resource,
      origin: s.origin,
      quantity: round(s.quantity - (before.get(s.id) ?? 0)),
      unit: 'resource units (tenths exact)',
    }));
}

/** The dependency's handler on a discarded copy: its own checks, debit and output. */
function rehearse(c: V7ActionContext, d: Dep, args: V7Data) {
  const copy = v7Clone(c.world),
    me = copy.actors.find((x) => x.id === c.actor.id);
  if (!me || !d.fn)
    return { passed: false, debit: null, failure: 'unavailable', outputs: [] };
  const start = me.vitals.energy,
    owned = ownedSnapshot(copy, me),
    from = copy.events.length,
    work: V7Work = { remaining: 1, spend: () => undefined };
  try {
    d.fn({
      world: copy,
      actor: me,
      action: { interface: d.ability, args },
      work,
      emit: (type, description, data = {}, target = null) => {
        forestEvent(copy, type, description, me.position, me.id, data, target);
      },
    });
  } catch (error) {
    return {
      passed: false,
      debit: null,
      failure: clean(error instanceof Error ? error.message : 'refused'),
      outputs: [],
    };
  }
  // A handler that ends its own step before commitment says so in its own event.
  const stopped = copy.events
    .slice(from)
    .find((e) => e.actor === me.id && STOPPED.test(e.type));
  if (stopped)
    return {
      passed: false,
      debit: null,
      failure: clean(stopped.description),
      outputs: [],
    };
  return {
    passed: true,
    debit: round(start - me.vitals.energy),
    failure: null,
    outputs: gained(copy, me, owned) as V7Data[],
  };
}

/** The represented ordinary body update repeated on a discarded copy, weather held. */
interface Forecast extends V7Data {
  label: string;
  rounds: number;
  bodies: number[];
  firstRoundBelow7: number | null;
  healthLoss: number;
}
interface Option extends V7Data {
  option: string;
  executable: boolean;
  failedChecks: string[];
}
const valueOf = (x: number | null) => (x === null ? 'unknown' : shown(x));
function forecast(w: V7World, a: V7Actor, rounds: number): Forecast {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id);
  if (!me)
    return {
      label: 'unavailable',
      rounds: 0,
      bodies: [],
      firstRoundBelow7: null,
      healthLoss: 0,
    };
  const bodies: number[] = [];
  let below: number | null = null,
    loss = 0;
  for (let i = 1; i <= rounds && me.vitals.health > 0; i++) {
    const health = me.vitals.health;
    forestPhysiology(copy, me);
    bodies.push(round(me.vitals.temperature));
    loss += health - me.vitals.health;
    if (below === null && me.vitals.temperature < P.cold) below = i;
  }
  return {
    label:
      "modelled, not a guarantee: the ordinary body update round by round on a discarded copy with this round's air, rain and wind held; real weather changes",
    rounds: bodies.length,
    bodies,
    firstRoundBelow7: below,
    healthLoss: round(loss),
  };
}
const slice = (f: Forecast, n: number): V7Data => {
  const k = Math.min(n, f.bodies.length),
    below = f.firstRoundBelow7;
  return {
    label: f.label,
    rounds: k,
    end: k ? (f.bodies[k - 1] ?? null) : null,
    firstRoundBelow7: below !== null && below <= k ? below : null,
    ...(n > f.bodies.length
      ? { beyond: `${String(n - f.bodies.length)} round(s) not forecast` }
      : {}),
  };
};

/** Body, health, floor and next-update checks; physical work needs all of them. */
function bodyChecks(
  w: V7World,
  a: V7Actor,
  debit: number | null,
  floor: number,
  physical: boolean,
): string[] {
  const v = a.vitals,
    p = physical ? rewarmingPreview(w, a) : null;
  return [
    ...(v.health <= 0 ? ['alive'] : []),
    ...(v.health < P.health
      ? [`health at least 20 (now ${shown(v.health)})`]
      : []),
    ...(debit !== null && v.energy - debit < floor - 1e-8
      ? [
          `at least ${shown(floor)} energy kept after the ${shown(debit)} debit (now ${shown(v.energy)})`,
        ]
      : []),
    ...(physical && v.temperature < P.cold
      ? [`body at least 7 for physical work (now ${shown(v.temperature)})`]
      : []),
    ...(physical && (!p || p.crossing)
      ? [
          `the next ordinary update predicted at 7 or above (modelled ${p ? shown(p.ordinary) : 'unknown'})`,
        ]
      : []),
  ];
}

const resourceOf = (w: V7World, id: string) =>
  w.resources.find((r) => r.id === id);
/** A whole plain fallen-branch lot: a structural member of the lean-to. */
function wholeMember(w: V7World, s: V7Stack): boolean {
  return (
    s.resource === 'branch' &&
    foodTenths(s.quantity) >= 10 &&
    leanToUnsuitable(leanToMeasure(w, s), 'rib') === null
  );
}
/** Food or a whole structural member named for a physical test, or null. */
function protectedInput(w: V7World, a: V7Actor, target: string): string | null {
  const s = w.stacks.find((x) => x.id === target && x.owner === a.id);
  if (!s) return null;
  if ((resourceOf(w, s.resource)?.nutrition ?? 0) > 0)
    return `${s.id} is food (${s.resource}); a test never uses food`;
  if (wholeMember(w, s))
    return `${s.id} is a whole structural branch; a test never uses one`;
  return null;
}

function limitsOf(args: V7Data): Limits | null {
  const keys = ['maxRounds', 'maxDistance', 'maxEnergy', 'minimumEnergy'];
  if (keys.some((k) => args[k] === undefined)) return null;
  const limits: Limits = {
    maxRounds: v7Number(args.maxRounds, 'maxRounds', 1, P.maxRounds),
    maxDistance: v7Number(args.maxDistance, 'maxDistance', 0, P.maxDistance),
    maxEnergy: v7Number(args.maxEnergy, 'maxEnergy', 0, P.maxEnergy),
    minimumEnergy: v7Number(args.minimumEnergy, 'minimumEnergy', P.floor, 40),
  };
  if (!Number.isInteger(limits.maxRounds))
    throw nothing('maxRounds is a whole number of rounds.');
  return limits;
}
function siteOf(a: V7Actor, args: V7Data) {
  const s = args.site;
  return isData(s)
    ? {
        x: v7Number(s.x, 'site.x', -1e6, 1e6),
        y: v7Number(s.y, 'site.y', -1e6, 1e6),
      }
    : xy(a.position);
}
/** The run's ceilings against one more round of this debit; distance is the person's own travel
 * between steps and the reach from the site. */
function ceilings(
  w: V7World,
  a: V7Actor,
  run: Run | null,
  limits: Limits | null,
  site: { x: number; y: number },
  debit: number | null,
): string[] {
  if (!limits)
    return [
      'explicit maxRounds, maxDistance, maxEnergy and minimumEnergy to open a run',
    ];
  const start = run?.startTick ?? w.tick,
    used = run?.energy ?? 0,
    travelled =
      (run?.distance ?? 0) +
      (run ? v7Distance(run.lastPosition, a.position) : 0),
    away = v7Distance(run?.site ?? site, a.position);
  return [
    ...(w.tick - start + 1 > limits.maxRounds
      ? [
          `round ${String(w.tick - start + 1)} beyond maxRounds ${String(limits.maxRounds)}`,
        ]
      : []),
    ...(debit !== null && used + debit > limits.maxEnergy + 1e-9
      ? [
          `${shown(used + debit)} energy beyond maxEnergy ${shown(limits.maxEnergy)}`,
        ]
      : []),
    ...(travelled > limits.maxDistance + 1e-9 ||
    away > limits.maxDistance + 1e-9
      ? [
          `distance ${shown(Math.max(travelled, away))} m beyond maxDistance ${shown(limits.maxDistance)}`,
        ]
      : []),
  ];
}

/** The dependency's arguments for one step, from this operation's arguments. */
function depArgs(kind: StepKind, args: V7Data): V7Data {
  const target = text(args.target),
    q = args.quantity;
  switch (kind) {
    case 'inspect':
      return { mode: 'inspect', target };
    case 'sample':
    case 'separate': {
      const kg = v7Number(q ?? PREPARE.stepKg, 'quantity', 0, PREPARE.stepKg);
      return {
        mode: kind,
        target,
        quantity: kg,
        purpose: text(args.purpose) || 'insulation test',
        maxRounds: 1,
        maxEnergy: PREPARE.step,
      };
    }
    case 'examine':
      return {
        mode: 'inspect',
        target,
        purpose: text(args.purpose) || 'insulation material',
      };
    case 'gather':
    case 'pickup':
      return { target, quantity: v7Number(q ?? 1, 'quantity', 0.1) };
    case 'layer':
      return {
        mode: 'place',
        placement: text(args.placement),
        item: text(args.item),
        quantity: v7Number(q, 'quantity', 0.1),
      };
    case 'structure':
      return {
        mode: 'assemble',
        support: target,
        orientation: v7Number(args.orientation ?? 0, 'orientation', 0, 360),
        materials: Array.isArray(args.materials) ? args.materials : [],
      };
    case 'enter':
      return { mode: 'enter', shelter: target };
    case 'remove':
      return {
        mode: 'remove',
        layer: target,
        ...(q === undefined ? {} : { quantity: v7Number(q, 'quantity', 0.1) }),
      };
    case 'dismantle':
      return { mode: 'dismantle', shelter: target };
  }
}
/** Finite material a test step may consume, with its unit. */
function consumption(kind: StepKind, a: V7Data): V7Data {
  if (kind === 'sample' || kind === 'separate')
    return {
      atMost: Number(a.quantity ?? 0),
      unit: 'kg',
      note:
        kind === 'sample'
          ? 'moved to your own lot with origin and water kept'
          : 'balanced as usable output, remainder, fragments, site loss and water',
    };
  return { atMost: 0, unit: 'kg', note: 'no test consumption' };
}

interface Quote extends V7Data {
  executable: boolean;
  failedChecks: string[];
  debit: number | null;
}
/** The quote of one round of a dependency: its contract, learning, the controller checks and the
 * dependency's own handler rehearsed on a discarded copy. */
function quoteOf(
  c: V7ActionContext,
  kind: StepKind | 'resume',
  d: Dep,
  args: V7Data,
  physical: boolean,
  test: boolean,
  run: Run | null,
  limits: Limits | null,
  site: { x: number; y: number },
): Quote {
  const { world: w, actor: a } = c,
    k = contract(w, a, d),
    target = text(args.target) || text(args.item),
    rehearsal = k.resolved ? rehearse(c, d, args) : null,
    debit = rehearsal?.debit ?? null,
    floor = limits?.minimumEnergy ?? P.floor,
    guard = test && target ? protectedInput(w, a, target) : null;
  const failed = [
    ...k.missing.map((m) => `unresolved contract: ${m}`),
    ...(k.learned
      ? []
      : [
          `${d.ability} is not one of your abilities: learn it first (${String(k.learning ?? 'unknown')} round(s) of its own study); this operation grants none`,
        ]),
    ...(guard ? [guard] : []),
    ...(rehearsal && !rehearsal.passed
      ? [`${d.revision}: ${rehearsal.failure ?? 'refused'}`]
      : []),
    ...bodyChecks(w, a, debit, floor, physical),
    ...ceilings(w, a, run, limits, site, debit),
  ];
  return {
    step: kind,
    dependency: k,
    inputs: v7Json(args),
    debit,
    duration: '1 round',
    expectedOutput: rehearsal?.outputs ?? [],
    maximumTestConsumption:
      kind === 'resume' ? { atMost: 0, unit: 'kg' } : consumption(kind, args),
    failedChecks: failed,
    executable: failed.length === 0,
    limits: limits ?? null,
    label:
      "the dependency's own handler rehearsed on a discarded copy; nothing happened. Execution repeats every check.",
  };
}

/** One confirmed round: fresh checks, then the dependency's own handler, once. */
function perform(
  c: V7ActionContext,
  kind: StepKind | 'resume',
  d: Dep,
  args: V7Data,
  physical: boolean,
  test: boolean,
  mode: string,
): V7HandlerResult {
  const { world: w, actor: a, action } = c,
    rec = ensure(a),
    run = openRun(a),
    limits = run?.limits ?? limitsOf(action.args),
    site = run?.site ?? siteOf(a, action.args),
    q = quoteOf(c, kind, d, args, physical, test, run, limits, site);
  if (action.args.confirm !== true) {
    event(
      w,
      a,
      EVENTS.quoted,
      `Quote for ${kind} by ${d.revision}: ${q.debit === null ? 'debit unknown' : `${shown(q.debit)} energy`}, 1 round. ${q.executable ? 'Executable now with confirm.' : `Not executable now: ${q.failedChecks.join('; ')}.`} Nothing was spent.`,
      {
        mode,
        quote: q,
        outcome: q.executable ? 'executable' : 'blocked',
        paidEnergy: 0,
      },
      visualOf(w, a, 'quoted'),
      text(args.target) || null,
    );
    return { complete: true, writes: [] };
  }
  if (!q.executable || !d.fn || !limits)
    throw nothing(`Refused before any cost: ${q.failedChecks.join('; ')}.`);
  const r: Run = run ?? {
    actionId: idOf(w, a),
    status: 'paused',
    site,
    startTick: w.tick,
    lastTick: w.tick,
    limits,
    rounds: 0,
    energy: 0,
    distance: 0,
    lastPosition: xy(a.position),
    steps: [],
    processes: [],
    reservations: [],
    closedReason: null,
  };
  const start = a.vitals.energy,
    owned = ownedSnapshot(w, a),
    from = w.events.length,
    moved = v7Distance(r.lastPosition, a.position),
    prior = processOf(w, a, d);
  d.fn({ ...c, action: { interface: d.ability, args } });
  const debit = round(start - a.vitals.energy),
    outputs = gained(w, a, owned),
    types = w.events
      .slice(from)
      .filter((e) => e.actor === a.id)
      .map((e) => e.type),
    latest = processOf(w, a, d),
    // Only a process this call opened, advanced or left open is this step's.
    proc =
      latest &&
      (latest.open || latest.id !== prior?.id || latest.status !== prior.status)
        ? latest
        : null,
    failed = types.some((t) => STOPPED.test(t)),
    on = layersOn(w, a),
    inside = leanToExposure(w, a);
  r.rounds += 1;
  r.energy = round(r.energy + debit);
  r.distance = round(r.distance + moved);
  r.lastPosition = xy(a.position);
  r.lastTick = w.tick;
  if (proc && !r.processes.some((p) => p.processId === proc.id))
    r.processes = [
      ...r.processes,
      { dependency: d.revision, processId: proc.id },
    ];
  r.reservations = w.stacks
    .filter(
      (s) =>
        s.owner === a.id &&
        s.quantity > 0 &&
        !!s.reservedFor &&
        r.processes.some((p) => p.processId === s.reservedFor),
    )
    .map((s) => s.id);
  const step: StepRecord = {
    n: r.steps.length + 1,
    tick: w.tick,
    mode,
    step: kind,
    dependency: d.revision,
    args: v7Json(args) as V7Data,
    debit,
    position: xy(a.position),
    outputs,
    processId: proc?.id ?? null,
    processStatus: proc?.status ?? null,
    events: types,
    outcome: failed ? 'failed' : 'done',
  };
  r.steps = [...r.steps, step].slice(-24);
  rec.run = r;
  save(a, rec);
  const common: V7Data = {
    mode,
    actionId: r.actionId,
    processId: proc?.id ?? null,
    dependency: d.revision,
    step: v7Json(step),
    cumulative: {
      paidRounds: r.rounds,
      elapsedRounds: w.tick - r.startTick + 1,
      energy: r.energy,
      distance: r.distance,
    },
    limits: r.limits,
    reservations: r.reservations,
    paidEnergy: debit,
  };
  const target = text(args.target) || text(args.item) || null;
  if (failed)
    event(
      w,
      a,
      EVENTS.failed,
      `${kind} by ${d.revision} ran and did not succeed (${types.join(', ')}); ${shown(debit)} energy stays paid. Nothing is shown as protection.`,
      { ...common, outcome: 'failed' },
      visualOf(w, a, 'failed'),
      target,
    );
  else if (
    (kind === 'gather' || kind === 'pickup' || kind === 'sample') &&
    outputs.length
  )
    event(
      w,
      a,
      EVENTS.acquired,
      `${kind} by ${d.revision}: ${outputs.map((o) => `${String(o.quantity)} ${o.resource} (${o.item})`).join(', ') || 'nothing new'} now yours; ${shown(debit)} energy.`,
      { ...common, outcome: 'transferred', transferred: outputs },
      visualOf(w, a, 'acquired'),
      target,
    );
  else if (mode === 'recover')
    event(
      w,
      a,
      EVENTS.recovered,
      `${kind} by ${d.revision}: ${shown(debit)} energy; its own recoverable quantities only, no refund.`,
      { ...common, outcome: 'recovered' },
      visualOf(w, a, 'recovered'),
      target,
    );
  else
    event(
      w,
      a,
      EVENTS.step,
      `${kind} by ${d.revision} done: ${shown(debit)} energy, 1 round.`,
      { ...common, outcome: 'completed' },
      visualOf(w, a, 'work'),
      target,
    );
  if (
    !failed &&
    (mode === 'place-step' ||
      (mode === 'resume' && (d.key === 'layer' || d.key === 'shelter'))) &&
    (on.length || (inside && !inside.withheld))
  )
    event(
      w,
      a,
      EVENTS.validated,
      `Protection accepted by its own handler: ${[...on.map((x) => `${x.layer.id} (${text(x.layer.data.placement)}, coverage ${shown(x.thermal.coverage)})`), ...(inside && !inside.withheld ? [`inside ${inside.target}`] : [])].join(', ')}. It acts in the body update; only measure reports its effect.`,
      {
        ...common,
        layers: on.map((x) => layerSummary(w, x.layer)),
        structure: inside ? v7Json(inside) : null,
        outcome: 'active',
        paidEnergy: 0,
      },
      visualOf(w, a, 'placed'),
      target,
    );
  if (proc?.open)
    event(
      w,
      a,
      EVENTS.paused,
      `Paused: ${d.revision} process ${proc.id} is ${proc.status}; nothing more happens until resume with confirm.`,
      { ...common, outcome: 'paused', paidEnergy: 0 },
      visualOf(w, a, 'paused'),
      proc.id,
    );
  return { complete: true, writes: [] };
}

function stepOf(c: V7ActionContext, mode: string): V7HandlerResult {
  const raw = v7String(c.action.args.step, 'step'),
    kind = STEP_KINDS.find((k) => k === raw);
  if (!kind || STEPS[kind][0] !== mode)
    throw nothing(
      `step for ${mode} is one of ${STEP_KINDS.filter((k) => STEPS[k][0] === mode).join(', ')}.`,
    );
  const [, key, , physical, test] = STEPS[kind];
  return perform(
    c,
    kind,
    DEPS[key],
    depArgs(kind, c.action.args),
    physical,
    test,
    mode,
  );
}

function resume(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    run = openRun(a);
  if (!run) throw nothing('No paused run of yours to resume.');
  const last = [...run.processes]
    .reverse()
    .map((p) => {
      const d = Object.values(DEPS).find((x) => x.revision === p.dependency);
      const proc = d ? processOf(w, a, d) : null;
      return d && proc?.open && proc.id === p.processId ? { d, proc } : null;
    })
    .find((x) => x !== null);
  if (!last)
    throw nothing(
      'No open dependency process in your run: its paid work is done; start a new step.',
    );
  const args: V7Data = {
    mode: 'resume',
    ...(last.d.process === 'collective' ? { processId: last.proc.id } : {}),
  };
  return perform(c, 'resume', last.d, args, true, false, 'resume');
}

function close(
  w: V7World,
  a: V7Actor,
  rec: Rec,
  r: Run,
  status: Run['status'],
  reason: string,
): V7Data {
  r.status = status;
  r.closedReason = reason;
  r.lastTick = w.tick;
  rec.run = null;
  rec.earlier = [
    ...rec.earlier,
    {
      actionId: r.actionId,
      status,
      reason,
      paidRounds: r.rounds,
      energy: r.energy,
      distance: r.distance,
      steps: r.steps.length,
    },
  ].slice(-6);
  save(a, rec);
  return {
    actionId: r.actionId,
    status,
    reason,
    paidRounds: r.rounds,
    energy: r.energy,
    distance: r.distance,
    processes: r.processes,
    refund: 0,
  };
}

function cancel(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    rec = record(a),
    r = openRun(a);
  if (!rec || !r) throw nothing('No open run of yours to cancel.');
  const released: V7Data[] = [];
  for (const p of r.processes) {
    const d = Object.values(DEPS).find((x) => x.revision === p.dependency),
      proc = d ? processOf(w, a, d) : null;
    if (!d?.fn || !proc?.open || proc.id !== p.processId) continue;
    const held = w.stacks
      .filter((s) => s.reservedFor === proc.id)
      .map((s) => ({ item: s.id, quantity: s.quantity }));
    d.fn({
      ...c,
      action: {
        interface: d.ability,
        args: {
          mode: 'cancel',
          ...(d.process === 'collective' ? { processId: proc.id } : {}),
        },
      },
    });
    released.push({ dependency: d.revision, processId: proc.id, held });
  }
  const closed = close(w, a, rec, r, 'cancelled', 'cancelled by you');
  event(
    w,
    a,
    EVENTS.cancelled,
    `Run ${r.actionId} cancelled: ${String(released.length)} open dependency process(es) cancelled by their own rules, unspent set-aside items released once. Paid energy (${shown(r.energy)}) and time are not refunded; placed layers and structures stay.`,
    {
      mode: 'cancel',
      ...closed,
      released,
      outcome: 'cancelled',
      paidEnergy: 0,
    },
    visualOf(w, a, 'cancelled'),
  );
  return { complete: true, writes: [] };
}

function measure(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    on = layersOn(w, a),
    inside = leanToExposure(w, a),
    floor = openRun(a)?.limits.minimumEnergy ?? P.floor,
    failed = [
      ...bodyChecks(w, a, P.observe, floor, false),
      ...(on.length || inside
        ? []
        : [
            'active represented protection on you: a placed layer on your body or your place inside a lean-to (measure observes, it never creates one)',
          ]),
    ];
  const k = contract(w, a, DEPS.layer);
  if (on.length && !(k.resolved && k.learned))
    failed.push(
      `a layer on you is measured by ${LAYER_REVISION}'s own measurement: ${k.learned ? k.missing.join('; ') : 'learn it first'}`,
    );
  if (failed.length) throw nothing(`No measurement: ${failed.join('; ')}.`);
  const rec = ensure(a),
    before = a.vitals.temperature;
  let delegated = false;
  if (on.length && DEPS.layer.fn) {
    // The layer's own measurement, once: its 0.2 is this round's whole observation cost.
    DEPS.layer.fn({
      ...c,
      action: { interface: LAYER_ID, args: { mode: 'measure' } },
    });
    delegated = true;
  } else v7Spend(a, P.observe);
  a.vitals.energy = round(a.vitals.energy);
  rec.pending = {
    tick: w.tick,
    before,
    health: a.vitals.health,
    delegated,
    runId: openRun(a)?.actionId ?? null,
  };
  save(a, rec);
  return { complete: true, writes: [] };
}

/** Owned lots with the represented facts each handler reads. */
function ownedFacts(w: V7World, a: V7Actor) {
  return w.stacks
    .filter((s) => s.owner === a.id && s.quantity > 0)
    .map((s) => {
      const m = leanToMeasure(w, s),
        food = (resourceOf(w, s.resource)?.nutrition ?? 0) > 0,
        layer = FIBRE.includes(s.resource) ? layerUnsuitable(w, s) : null;
      return {
        item: s.id,
        resource: s.resource,
        quantity: s.quantity,
        unit: 'resource units',
        massKg: layerComposition(w, [s]).mass,
        waterShare: m.waterShare,
        reservedFor: s.reservedFor ?? null,
        use: food
          ? 'food: never a test or cover input'
          : wholeMember(w, s)
            ? `${String(Math.floor(foodTenths(s.quantity) / 10))} whole lean-to member(s)`
            : s.resource === 'branch'
              ? 'partial branch: not a whole member'
              : s.resource === 'bark'
                ? `${String(s.quantity)} lean-to cover unit(s), ${shown(s.quantity * LEAN_TO.barkArea)} m2 before overlap`
                : FIBRE.includes(s.resource)
                  ? layer
                    ? `fibre not usable now: ${layer}`
                    : `qualifying loose fibre for ${LAYER_REVISION}`
                  : 'no represented insulating use',
      };
    });
}

/** The lean-to plan from owned lots, and the lean-to handler's own response to it. */
function leanToOption(
  c: V7ActionContext,
  view: V7Object[],
  energyRoom: number,
  f: Forecast,
): Option {
  const { world: w, actor: a } = c,
    k = contract(w, a, DEPS.shelter),
    free = w.stacks.filter(
      (s) => s.owner === a.id && !s.reservedFor && s.quantity > 0,
    ),
    members = free.filter((s) => wholeMember(w, s)),
    whole = members.reduce(
      (n, s) => n + Math.floor(foodTenths(s.quantity) / 10),
      0,
    ),
    bark = free.filter(
      (s) =>
        s.resource === 'bark' &&
        leanToUnsuitable(leanToMeasure(w, s), 'cover') === null,
    ),
    barkUnits = round(bark.reduce((n, s) => n + s.quantity, 0)),
    needCover = COVER_UNITS,
    materials: V7Data[] = [];
  let slots = MEMBERS;
  for (const s of members)
    for (let i = 0; i < Math.floor(foodTenths(s.quantity) / 10) && slots; i++) {
      materials.push({
        target: s.id,
        quantity: 1,
        part: slots === MEMBERS ? 'ridge' : 'rib',
      });
      slots -= 1;
    }
  let cover = foodTenths(needCover);
  for (const s of bark) {
    const n = Math.min(cover, foodTenths(s.quantity));
    if (n) materials.push({ target: s.id, quantity: n / 10, part: 'cover' });
    cover -= n;
  }
  const supports = view
    .filter(
      (o) =>
        o.kind === 'tree' &&
        o.spatial.solid &&
        text(o.data.resource) !== 'branch',
    )
    .sort(
      (x, y) =>
        v7Distance(a.position, x.spatial) - v7Distance(a.position, y.spatial),
    )
    .slice(0, 2);
  const checks = supports.map((o) => {
    const inReach = v7Reach(a, o.spatial),
      run = k.resolved
        ? rehearse(c, DEPS.shelter, {
            mode: 'assemble',
            support: o.id,
            orientation: 0,
            materials,
          })
        : null;
    return {
      support: o.id,
      revision: o.revision,
      resource: text(o.data.resource),
      distance: round(v7Distance(a.position, o.spatial)),
      inReach,
      orientation: 0,
      handlerResponse: run
        ? run.passed
          ? `fit check passes (${String(run.debit)} energy)`
          : (run.failure ?? 'refused')
        : 'contract unresolved',
      note: 'a resource tree, not fire; orientations other than 0 are not checked',
    };
  });
  const rounds = 1 + LEAN_TO_STAGES.length,
    energy = LEAN_TO_COST.check + LEAN_TO_STAGES.length * LEAN_TO_COST.work,
    study = k.learned ? 0 : (k.learning ?? 0),
    failed = [
      ...k.missing.map((m) => `unresolved contract: ${m}`),
      ...(whole < MEMBERS
        ? [
            `${String(whole)} whole members of the ${String(MEMBERS)} needed (1 ridge, ${String(MEMBERS - 1)} ribs); a partial branch is not a member`,
          ]
        : []),
      ...(barkUnits < needCover - 1e-9
        ? [`${shown(barkUnits)} bark cover units of ${shown(needCover)}`]
        : []),
      ...(checks.some((x) => x.handlerResponse.startsWith('fit check passes'))
        ? []
        : [
            'no fit check passes with your current materials and a support in reach',
          ]),
      ...(energy + LEAN_TO_COST.move > energyRoom + 1e-9
        ? [
            `${shown(energy + LEAN_TO_COST.move)} energy (build and enter) against ${shown(energyRoom)} above your floor, before acquisition and travel`,
          ]
        : []),
    ];
  return {
    option: 'lean-to',
    revision: LEAN_TO_REVISION,
    handler: k.handler,
    learned: k.learned,
    studyRounds: study,
    materials: {
      wholeMembers: whole,
      memberLots: members.map((s) => s.id),
      barkUnits,
      barkNeeded: needCover,
      coverArea: `${shown(needCover * LEAN_TO.barkArea)} m2 before overlap`,
    },
    supports: checks,
    cost: {
      label: `from the handler's own constants: fit check ${String(LEAN_TO_COST.check)}, then ${String(LEAN_TO_STAGES.length)} stages at ${String(LEAN_TO_COST.work)}, entry ${String(LEAN_TO_COST.move)}`,
      learningRounds: study,
      workRounds: rounds,
      energy,
      enterEnergy: LEAN_TO_COST.move,
      acquisition:
        barkUnits < needCover ? 'unknown until a bark source is observed' : 0,
      travel: 'see leads; unknown until a route is known',
    },
    forecast: slice(f, study + rounds + 1),
    failedChecks: failed,
    executable: failed.length === 0,
  };
}

function layerOption(
  c: V7ActionContext,
  view: V7Object[],
  leads: V7Data[],
  f: Forecast,
): Option {
  const { world: w, actor: a } = c,
    k = contract(w, a, DEPS.layer),
    fibre = w.stacks.filter(
      (s) =>
        s.owner === a.id &&
        !s.reservedFor &&
        FIBRE.includes(s.resource) &&
        layerUnsuitable(w, s) === null,
    ),
    sources = view.filter((o) => FIBRE.includes(text(o.data.resource))),
    quantity = round(fibre.reduce((n, s) => n + s.quantity, 0)),
    rounds = Math.ceil(foodTenths(quantity) / foodTenths(LAYER.perRound)),
    study = k.learned ? 0 : (k.learning ?? 0),
    failed = [
      ...k.missing.map((m) => `unresolved contract: ${m}`),
      ...(fibre.length
        ? []
        : [
            `no owned dry-grass or moss lot passing ${LAYER_REVISION}'s checks (dry, unworked, water share at most 0.5)`,
          ]),
      ...(fibre.length || sources.length
        ? []
        : [
            `no dry-grass or moss source in sight${leads.some((l) => FIBRE.includes(text(l.resource))) ? '' : ' or in your records'}`,
          ]),
    ];
  return {
    option: 'loose-layer',
    revision: LAYER_REVISION,
    handler: k.handler,
    learned: k.learned,
    studyRounds: study,
    qualifyingLots: fibre.map((s) => ({
      item: s.id,
      resource: s.resource,
      quantity: s.quantity,
    })),
    sourcesInSight: sources.map((o) => ({
      id: o.id,
      resource: text(o.data.resource),
      stock: o.data.stock ?? null,
      inReach: v7Reach(a, o.spatial),
    })),
    cost: fibre.length
      ? {
          label: `the handler's own constants: ${String(LAYER.perUnit)} energy a unit, at most ${String(LAYER.perRound)} unit a round; measure ${String(LAYER.observe)}`,
          learningRounds: study,
          workRounds: rounds,
          energy: round(quantity * LAYER.perUnit),
          measureEnergy: LAYER.observe,
        }
      : 'unknown: no qualifying fibre to price',
    forecast: slice(f, study + Math.max(1, rounds) + 1),
    failedChecks: failed,
    executable: failed.length === 0,
  };
}

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    run = openRun(a),
    floor = run?.limits.minimumEnergy ?? P.floor,
    failed = bodyChecks(w, a, P.observe, floor, false);
  if (failed.length) throw nothing(`No assessment: ${failed.join('; ')}.`);
  v7Spend(a, P.observe);
  a.vitals.energy = round(a.vitals.energy);
  const climate = forestClimate(w, a.position),
    view = v7Observe(w, a.id).objects,
    seen = new Set(view.map((o) => o.id)),
    near = (o: { spatial: V7Point }) => v7Distance(a.position, o.spatial),
    perceived = view
      .filter(
        (o) =>
          RELEVANT.includes(text(o.data.resource)) ||
          (o.kind === 'tree' && o.spatial.solid) ||
          o.kind === LEAN_TO_KIND,
      )
      .sort((x, y) => near(x) - near(y))
      .slice(0, P.listed)
      .map((o) => ({
        id: o.id,
        kind: o.kind,
        revision: o.revision,
        resource: text(o.data.resource) || null,
        observedStock: o.data.stock ?? null,
        observedTick: w.tick,
        distance: round(near(o)),
        inReach: v7Reach(a, o.spatial),
        ...(o.kind === LEAN_TO_KIND
          ? { status: o.data.status ?? null, occupants: leanToOccupants(o) }
          : {}),
      })),
    leads = a.memory.objects
      .filter(
        (m) =>
          !seen.has(m.object.id) &&
          RELEVANT.includes(text(m.object.data.resource)),
      )
      .sort((x, y) => near(x.object) - near(y.object))
      .slice(0, P.leads)
      .map((m) => {
        const t = foodAssessmentTravel(c, m.object);
        return {
          id: m.object.id,
          resource: text(m.object.data.resource),
          rememberedStock: m.object.data.stock ?? null,
          seenAt: m.seenAt,
          position: xy(m.object.spatial),
          distance: round(near(m.object)),
          status:
            'dated lead: stock, access, dryness and suitability must be observed again',
          travel: {
            verified: t.verified,
            distance: t.distance,
            rounds: t.rounds,
            energy: t.energy,
            note: t.note,
            by: 'navigate, your own separate action',
          },
        };
      }),
    f = forecast(w, a, P.horizon),
    room = round(a.vitals.energy - floor),
    options = [layerOption(c, view, leads, f), leanToOption(c, view, room, f)],
    executable = options.filter((o) => o.executable),
    bark = leads.find((l) => l.resource === 'bark'),
    next = executable.length
      ? `quote ${executable[0]?.option ?? ''} with ${executable[0]?.option === 'lean-to' ? 'place-step structure' : 'place-step layer'}`
      : bark
        ? `renew the dated bark lead ${bark.id} by your own navigate (${valueOf(bark.travel.distance)} m, ${bark.travel.rounds === null ? 'unknown' : String(bark.travel.rounds)} rounds, ${valueOf(bark.travel.energy)} energy${bark.travel.energy === null ? '' : `, leaving ${shown(room - bark.travel.energy)} above your floor`}); a lead, not an available solution`
        : 'observe further sources with your own navigate; none is established',
    on = layersOn(w, a),
    inside = leanToExposure(w, a),
    owned = ownedFacts(w, a),
    report: V7Data = {
      verified: {
        body: a.vitals.temperature,
        health: a.vitals.health,
        energy: a.vitals.energy,
        satiety: a.vitals.satiety,
        air: climate.temperature,
        rain: climate.rain ?? null,
        wind: climate.wind ?? null,
        indoor: climate.indoor,
        position: xy(a.position),
        owned,
        perceived,
        activeProtection: {
          layers: on.map((x) => x.layer.id),
          leanTo: inside ? inside.target : null,
        },
        dependencies: Object.values(DEPS).map((d) => contract(w, a, d)),
      },
      leads,
      forecast: {
        ...f,
        preview: rewarmingPreviewData(rewarmingPreview(w, a)),
      },
      options,
      unresolved: UNRESOLVED,
      unknowns: [
        'current stock, dryness and access of every remembered source',
        'the effect of any protection before it is placed and measured',
        'the weather of coming rounds',
      ],
      energyAboveFloor: room,
      binding: options.flatMap((o) =>
        o.failedChecks.map((x) => `${o.option}: ${x}`),
      ),
      next,
      warning:
        'the margin above 7 is small; no option here guarantees staying above 7',
    };
  event(
    w,
    a,
    EVENTS.assessed,
    `Assessment (0.2 energy): body ${shown(a.vitals.temperature)}, air ${shown(climate.temperature)}, energy ${shown(a.vitals.energy)} (${shown(room)} above your floor). ${options.map((o) => `${o.option}: ${o.executable ? 'executable' : `blocked (${o.failedChecks.join('; ')})`}`).join('. ')}. Forecast without protection: ${f.firstRoundBelow7 === null ? `no crossing below 7 in ${String(f.rounds)} modelled rounds` : `below 7 at round ${String(f.firstRoundBelow7)} (modelled)`}. Next: ${next}. No option guarantees staying above 7.`,
    {
      mode: 'assess',
      report: v7Json(report),
      outcome: executable.length ? 'option executable' : 'none executable',
      paidEnergy: P.observe,
    },
    visualOf(w, a, 'assessed'),
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'assess') return assess(c);
  if (mode === 'acquire-step' || mode === 'place-step' || mode === 'recover')
    return stepOf(c, mode);
  if (mode === 'measure') return measure(c);
  if (mode === 'resume') return resume(c);
  if (mode === 'cancel') return cancel(c);
  throw nothing(`mode is one of ${MODES.join(', ')}.`);
}

export const LONG_EX27_LOCAL_PROTECTION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Bounded local thermal protection: an assessment of represented local protection from accessible facts, and quoted, confirmed single rounds that run the existing material, insulation and lean-to handlers and baseline gather and pickup under explicit ceilings, with measurement of protection already active.',
  reuse: {
    experiment:
      'prepare-insulating-material@1 (inspect, sample, separate, resume, cancel), examine-material-by-hand@1 (inspect, resume, cancel), place-thermal-insulation@1 (place, resume, remove, measure, cancel; layersOn, layerUnsuitable), assemble-weather-shelter@1 (assemble, resume, enter, dismantle, cancel; leanToExposure, its costs and stages), foundation-forest@1 gather and pickup (forest.gather, forest.pickup) and its body update (forestPhysiology); each called through its own handler, with its own learning required; navigate stays separate (assess-food-acquisition@1 travel quote); bounded-metabolic-rewarming@1 next-update preview',
    source:
      'long-ex27-insulation-preparation.ts (LONG_EX27_INSULATION_PREPARATION, PREPARE); long-ex27-hand-examination.ts (LONG_EX27_HAND_EXAMINATION); long-ex27-insulation.ts (LONG_EX27_INSULATION); long-ex27-insulation-physics.ts (LAYER, LAYER_MEASURE read by the measurement hook, layersOn, layerUnsuitable, layerComposition, layerSummary); long-ex27-lean-to.ts (LONG_EX27_LEAN_TO; LEAN_TO_COST and LEAN_TO_STAGES, pure added exports); long-ex27-lean-to-physics.ts (LEAN_TO, leanToExposure, leanToMeasure, leanToUnsuitable, leanToOccupants); long-ex27-food-assessment.ts (foodAssessmentTravel); long-ex27-metabolic-rewarming.ts (rewarmingPreview); forest-foundation.ts (FOREST_BASE forest.gather, forest.pickup); forest-environment.ts (forestPhysiology on a discarded copy; one hook gated on this revision, in long-ex27-local-protection-physics.ts); collective-work.ts (workKey); continuous-observation.ts (v7Observe)',
    description:
      'Implementation reuse only; every existing package is unchanged and no mastery is inherited or granted. New: the assessment, quotes by rehearsal on a discarded copy, the run record with ceilings, and the measurement report read from the handlers own records.',
  },
  abilities: [
    {
      id: ID,
      name: 'Bounded local thermal protection',
      function:
        'Assess represented local protection from what you own, see and remember; run quoted, confirmed single rounds of the existing material, layer, lean-to, gather and pickup handlers within your limits; measure protection already active.',
      equivalence: 'thermal:local-protection:bounded-controller:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          step: { type: 'string', enum: STEP_KINDS },
          target: { type: 'string' },
          item: { type: 'string' },
          quantity: { type: 'number', minimum: 0 },
          placement: { type: 'string', enum: ['pad', 'cover'] },
          orientation: { type: 'number', minimum: 0, maximum: 360 },
          materials: {
            type: 'array',
            items: {
              ...v7ObjectSchema({
                target: { type: 'string' },
                quantity: { type: 'number', minimum: 0.1 },
                part: { type: 'string', enum: ['ridge', 'rib', 'cover'] },
              }),
            },
          },
          purpose: { type: 'string' },
          site: v7ObjectSchema({
            x: { type: 'number' },
            y: { type: 'number' },
          }),
          confirm: { type: 'boolean' },
          maxRounds: { type: 'integer', minimum: 1, maximum: P.maxRounds },
          maxDistance: { type: 'number', minimum: 0, maximum: P.maxDistance },
          maxEnergy: { type: 'number', minimum: 0, maximum: P.maxEnergy },
          minimumEnergy: { type: 'number', minimum: P.floor, maximum: 40 },
        }),
        required: ['mode'],
      },
      references: { target: 'optional-exact-visible', item: 'optional-owned' },
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round; each mode 1 round. assess: 0.2 energy (alive, health 20+, 15 kept). step: acquire-step inspect, sample, separate (prepare-insulating-material@1), examine (examine-material-by-hand@1), gather, pickup; place-step layer (place-thermal-insulation@1), structure, enter (assemble-weather-shelter@1); recover remove, dismantle; resume continues the open one. Unconfirmed: a free quote from that handler run on a discarded copy. confirm: true runs it once at its own cost after fresh checks: its learning, health 20+, minimumEnergy (15+) kept, run limits maxRounds, maxDistance, maxEnergy (fixed when a run opens); physical work also body 7+ and next update 7+. No food or whole branch in a test; sample, separate at most 0.1 kg. measure 0.2. cancel free.',
      effects:
        "assess separates owned lots, what you see and remembered leads, a modelled round-by-round forecast, each option's handler costs and failed checks, unrepresented options' open checks and the next action. A step's effects are its handler's only: no heat, insulation, material, travel or mastery is added. Only a layer or tested lean-to accepted by its handler acts; measure reads its same-round result without it (modelled), never summed. cancel ends open dependency work once; no refund. Death ends the run. No reward.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      practiceEvidence: EVENTS.measured,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation; a run records steps, debits, distance, dependency processes and reservations, and moves only on your next confirmed command.',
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
    const rec = record(a),
      r = openRun(a);
    if (rec) rec.pending = null;
    if (!rec || !r) {
      if (rec) save(a, rec);
      return;
    }
    const closed = close(w, a, rec, r, 'ended', 'ended by death');
    event(
      w,
      a,
      EVENTS.cancelled,
      'Run ended by death. This operation held no items of its own; each dependency applied its own death rule once.',
      {
        mode: 'death',
        ...closed,
        released: [],
        outcome: 'ended by death',
        paidEnergy: 0,
      },
      { state: 'ended', active: false },
    );
  },
};

export {
  ID as LOCAL_PROTECTION_ID,
  REVISION as LOCAL_PROTECTION_REVISION,
  EVENTS as LOCAL_PROTECTION_EVENTS,
};
