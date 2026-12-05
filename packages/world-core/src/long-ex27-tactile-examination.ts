import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7Spatial,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Id, v7RoundNumber } from './continuous-data.js';
import {
  v7Distance,
  v7Obstacles,
  v7SegmentClear,
  v7ShapesOverlap,
} from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { COLD_RESPONSE } from './long-ex27-cold-response-physics.js';
import { LOCAL_SCAN } from './long-ex27-local-scan.js';
import { foodAssessmentExposure } from './long-ex27-food-assessment.js';
import {
  handExaminationEntity,
  handExaminationPreview,
  handExaminationSheltered,
  handExaminationSquare,
  handExaminationSurvey,
} from './long-ex27-hand-examination.js';
import type {
  HandExaminationPatch,
  HandExaminationReason,
  HandExaminationSurvey,
} from './long-ex27-hand-examination.js';

/** ex27: examine reachable material by touch, with no daylight requirement. It shares the code
 * of examine-material-by-hand@1 (its patch square, survey and signature, sheltered-place rule,
 * next-round preview on a discarded copy and entity report) through pure exports, so that
 * package stays byte-identical. tactile-assess reads only the person's own body, the known
 * geometry around the patch (walls, water, fixed objects, fire beds, other bodies) and the
 * person's own evidence; it never touches, and never reads what lies on the patch or any stock.
 * When it finds no known hazard it establishes the hand path of that unchanged patch.
 * tactile-trial touches one bounded patch at depth 0, or the reachable surface of one loose
 * item, in place: contacts are detected, nothing is lifted, moved, opened, uncovered, taken or
 * eaten. Touch reveals ground firmness, dampness and temperature as the world represents them
 * and the presence of loose objects; material identity needs light (ordinary sight), and
 * composition, toxicity and edibility stay unknown. Nothing is created or rewarded. */

const ID = 'examine-material-by-touch';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
/** The person's record of the current or last step, and the dated reports. */
const STATE = `long:work:${ID}`;
const REPORTS = `long:${ID}:reports`;
const KNOWLEDGE = `${ID}:report`;
/** Every completed trial's patch signature digest, kept without limit for deduplication. */
const DONE = `long:${ID}:done`;
/** Hand paths established by a completed assessment (known-geometry keys), most recent last. */
const PATHS = `long:${ID}:paths`;
const MODES = ['tactile-assess', 'tactile-trial', 'resume', 'cancel'] as const;
const P = {
  /** World Agent specification: assess 0.2 energy, trial 0.5, each one round, keeping the
   * 10-energy reserve; health 20 is the collapse line; body 7 is the cold-damage line. */
  assess: COLD_RESPONSE.observe,
  trial: 0.5,
  reserve: COLD_RESPONSE.reserve,
  collapse: COLD_RESPONSE.collapse,
  cold: COLD_RESPONSE.cold,
  /** scan-local-surroundings@1: below this light ordinary sight gives no identity evidence. */
  light: LOCAL_SCAN.light,
  /** The hand reaches at most 0.65 m beyond the body's surface. */
  hand: 0.65,
  side: 0.1,
  minSide: 0.01,
  keep: 8,
  paths: 16,
} as const;
const EVENTS = {
  assessment: 'tactile-assessment',
  started: 'tactile-trial-started',
  contact: 'tactile-contact-observed',
  completed: 'tactile-trial-completed',
  refused: 'tactile-examination-refused',
  interrupted: 'tactile-examination-interrupted',
  cancelled: 'tactile-examination-cancelled',
} as const;
const FEEL: Record<string, string> = {
  ':': 'hard, rough rock surface',
  f: 'soft ground surface',
  '.': 'soft ground surface',
  ',': 'wet, soft ground surface',
};
const WATER = ['~', '='];
const NEVER =
  'no movement, digging, harvesting, opening, probing behind obstacles, pickup, gathering, eating or tasting; creates, uncovers, consumes or acquires no food or material; reads no stock; no nutrition, warmth, healing, comfort or reward';
const UNKNOWN = {
  touch: [
    'composition, full identity, toxicity and edibility are not revealed by touch',
    'sharpness, irritation and pain are not represented: unknown, never presumed safe',
    'nothing is represented as lying under a surface or an item, so nothing can be uncovered',
  ],
  dark: 'low light: no visual identity evidence; contacts stay unidentified',
  assess:
    'what lies on the patch is established only by contact: an assessment does not touch and reads no contents or stock',
};

type Mode = 'tactile-assess' | 'tactile-trial';
type Status =
  | 'refused'
  | 'assessing'
  | 'testing'
  | 'assessed'
  | 'completed-negative'
  | 'contact-observed'
  | 'interrupted'
  | 'cancelled';
type Reason = HandExaminationReason;
interface Touch {
  s: HandExaminationSurvey;
  /** The farthest point the hand must reach, measured from the body's surface. */
  hand: number;
  reach: boolean;
  /** No wall, solid object or terrain obstacle lies on the straight hand path. */
  path: boolean;
  occupants: string[];
  water: boolean;
  lit: boolean;
  /** Known geometry only: never loose items or stock. */
  key: string;
  /** Digest of the hand-examination survey signature: it detects any change to the patch
   * without storing what lies there unperceived. */
  signature: string;
}
interface TouchRecord extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  mode: Mode;
  status: Status;
  purpose: string;
  target: string | null;
  patch: HandExaminationPatch;
  signature: string;
  key: string;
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
const open = (r: TouchRecord | null): r is TouchRecord =>
  !!r && (r.status === 'assessing' || r.status === 'testing');
const cost = (mode: Mode) => (mode === 'tactile-assess' ? P.assess : P.trial);
const need = (mode: Mode) => round(cost(mode) + P.reserve);
const strings = (a: V7Actor, key: string): string[] => {
  const raw = a.extensionState[key];
  return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
};

/** A short deterministic digest (two 32-bit FNV-1a variants), so that stored signatures never
 * carry what was not perceived. */
function digest(value: string): string {
  let h1 = 0x811c9dc5,
    h2 = 0x5bd1e995;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ code, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function record(a: V7Actor): TouchRecord | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as TouchRecord) : null;
}
function reports(a: V7Actor): V7Data[] {
  const raw = a.extensionState[REPORTS];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}
const body = (o: V7Actor): V7Spatial => ({
  x: o.position.x,
  y: o.position.y,
  angle: 0,
  shape: { kind: 'circle', radius: o.radius },
  solid: true,
  interaction: 0,
  entrances: [],
});

/** The hand-examination survey plus what touch needs: reach from the body's surface, the hand
 * path, other bodies and the known-geometry key. Pure. */
function sense(
  w: V7World,
  a: V7Actor,
  target: string | null,
  patch: HandExaminationPatch,
): Touch {
  const s = handExaminationSurvey(w, a, target, patch),
    centre = { x: s.patch.x, y: s.patch.y },
    h = s.patch.side / 2,
    corners = [
      [-h, -h],
      [h, -h],
      [-h, h],
      [h, h],
    ].map(([dx = 0, dy = 0]) => ({ x: centre.x + dx, y: centre.y + dy })),
    points = s.item || s.object ? [centre] : corners;
  const hand = round(
    Math.max(0, ...points.map((p) => v7Distance(a.position, p) - a.radius)),
  );
  const box = handExaminationSquare(s.patch);
  const others = w.actors.filter((o) => o.id !== a.id && o.vitals.health > 0);
  const occupants = others
    .filter(
      (o) =>
        v7ShapesOverlap(box, body(o)) ||
        !v7SegmentClear(a.position, centre, 0, [body(o)]),
    )
    .map((o) => o.id);
  // A fixed object is reached by the ordinary reach rule; elsewhere the straight hand path must
  // be clear of every wall, solid object and terrain obstacle.
  const path =
    s.sight &&
    (!!s.object || v7SegmentClear(a.position, centre, 0, v7Obstacles(w)));
  const water = s.kinds.some((k) => WATER.includes(k));
  const fixed = s.subject.kind === 'patch' ? s.objects : [];
  return {
    s,
    hand,
    reach: s.object ? s.reach : hand <= P.hand + 1e-9,
    path,
    occupants,
    water,
    lit: s.light > P.light && s.sight,
    key: JSON.stringify({
      at: [round(a.position.x), round(a.position.y)],
      target,
      patch: [s.patch.x, s.patch.y, s.patch.side],
      kinds: s.kinds,
      walls: s.walls,
      path,
      fixed: fixed.map((o) => [o.id, o.revision]),
      hot: s.hot,
      occupants,
      inside: s.inside?.id ?? null,
    }),
    signature: digest(s.signature),
  };
}

/** Known hazards of the patch and hand path, from geometry the world represents. */
function hazards(t: Touch, mode: Mode): Reason[] {
  const s = t.s,
    out: Reason[] = [],
    add = (code: string, why: string) => out.push({ code, text: why });
  if (t.water)
    add('submerged', 'the patch is open or shallow water: submerged contact');
  if (!t.reach)
    add(
      'out-of-reach',
      `the hand would have to reach ${two(t.hand)} m beyond your body, more than ${String(P.hand)} m; you do not move`,
    );
  if (mode === 'tactile-trial' && s.subject.kind === 'object')
    add(
      'not-loose',
      `${s.subject.id ?? ''} is a fixed object, not a loose item: no probing or harvesting`,
    );
  if (s.walls || !t.path)
    add(
      'obstructed',
      'a wall, solid object or terrain obstacle lies on the hand path or in the patch: no probing behind obstacles',
    );
  if (s.hot.length)
    add(
      'hot-surface',
      `a burning or smoldering fire bed (${s.hot.join(', ')}) touches the patch: hot contact`,
    );
  if (t.occupants.length)
    add(
      'occupied',
      'another person occupies the patch or the hand path: no contact with a person',
    );
  const fixed = s.subject.kind === 'patch' ? s.objects : [];
  if (fixed.length)
    add(
      'roots-or-structure',
      `${fixed.map((o) => o.id).join(', ')} stands in the patch: no digging through roots or structure`,
    );
  return out;
}

const known = (a: V7Actor, t: Touch) =>
  t.lit || strings(a, PATHS).includes(t.key);

/** Every reason this mode may not run now, in order; the first is the refusal. */
function checks(
  w: V7World,
  a: V7Actor,
  mode: Mode,
  t: Touch,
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
  if (mode === 'tactile-trial' && v.temperature < P.cold)
    add(
      'body-below-7',
      `your body temperature ${two(v.temperature)} is below 7, where cold damage has begun: hand contact is refused (tactile-assess does not touch)`,
    );
  if (!purpose) add('no-purpose', 'state a purpose for the examination');
  if (mode === 'tactile-assess') {
    if (!t.s.sight)
      add(
        'behind-wall',
        'a wall stands between you and the patch: there is no hand path and nothing beyond it is perceived',
      );
    if (v7Distance(a.position, t.s.patch) > w.config.vision + 1e-9)
      add(
        'beyond-perception',
        `the patch is more than ${String(w.config.vision)} m away, beyond what you perceive`,
      );
    return out;
  }
  const found = hazards(t, mode);
  out.push(...found);
  if (!handExaminationSheltered(w, a))
    add(
      'not-sheltered',
      'you are not in a sheltered place (inside an enclosure or shelter): no sheltered stationary posture',
    );
  if (!found.length && !known(a, t))
    add(
      'hand-path-unknown',
      'the safety of this hand path is unknown: neither a current tactile-assess of this unchanged patch nor light to see it establishes it, so contact is blocked',
    );
  if (!out.length) {
    const next = handExaminationPreview(w, a, 'hand-trial');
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
  return out;
}

/** What a refused trial still lacks, in plain terms; never a claim about what is there. */
function missing(reasons: Reason[]): string[] {
  const codes = reasons.map((r) => r.code),
    out: string[] = [];
  if (
    codes.some((c) =>
      [
        'body-below-7',
        'predicted-below-7',
        'predicted-health-below-20',
        'health-below-20',
      ].includes(c),
    )
  )
    out.push(
      'safer body conditions: body 7+ with the next ordinary update staying 7+ and health 20+',
    );
  if (
    codes.some((c) =>
      [
        'hand-path-unknown',
        'out-of-reach',
        'obstructed',
        'submerged',
        'hot-surface',
        'occupied',
        'roots-or-structure',
        'not-loose',
      ].includes(c),
    )
  )
    out.push(
      'a reachable safe patch: within 0.65 m, clear, with its hand path established',
    );
  if (codes.includes('not-sheltered')) out.push('a sheltered stationary place');
  if (codes.some((c) => c.startsWith('energy-below')))
    out.push('enough energy above the 10 reserve');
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
    progress: number;
  },
  t: Touch | null,
  extra: {
    reasons?: Reason[];
    measured?: V7Data;
    unknown?: string[];
    refs?: V7Data[];
    performed?: boolean;
    paid?: number;
  } = {},
): V7Data {
  const s = t?.s ?? null,
    contact = r.mode === 'tactile-trial' && !!extra.performed;
  const targetReference = s?.subject.id ?? s?.inside?.id ?? null;
  const targetRevision = s?.item
    ? null
    : (s?.object?.revision ?? s?.inside?.revision ?? 'foundation-forest@1');
  const h = s ? s.patch.side / 2 : 0;
  return {
    operation: ID,
    actor: a.id,
    round: w.tick,
    actionId: r.actionId,
    mode: r.mode,
    status: r.status,
    progress: { completedSteps: r.progress, steps: 1 },
    targetReference,
    targetRevision: s ? targetRevision : null,
    patch: s?.patch ?? null,
    bounds: s
      ? {
          minX: round(s.patch.x - h),
          maxX: round(s.patch.x + h),
          minY: round(s.patch.y - h),
          maxY: round(s.patch.y + h),
          depth: 0,
          coverage: s.item ? 'item-surface' : 'surface-patch',
        }
      : null,
    startTick: r.start,
    endTick: r.end,
    effortPaid: { energy: extra.paid ?? 0, rounds: extra.performed ? 1 : 0 },
    evidenceModality: !extra.performed
      ? 'none'
      : contact
        ? t?.lit
          ? 'touch, with ordinary sight in adequate light'
          : 'touch only'
        : 'own readings and known geometry; no contact',
    identityConfidence:
      contact && t?.lit
        ? 'kind as ordinary sight labels it; nothing beyond it'
        : 'none',
    displacement: { measured: r.status === 'refused' ? null : 0, unit: 'm' },
    evidenceRefs: extra.refs ?? [],
    reasonCodes: (extra.reasons ?? []).map((x) => x.code),
    measured: extra.measured ?? {},
    unknown: extra.unknown ?? [],
    safetyStatus: 'not established',
    transferStatus: 'none: nothing transferred',
    reward: 'none',
    visual: {
      component: 'tactile-examination',
      state: r.status,
      patchHighlight: !!extra.performed && !!s,
      handMotion: contact,
      disturbedGeometry: false,
      edibleIcon: false,
      concealedSilhouette: false,
      stockShown: false,
      animate: false,
      negativeScope:
        r.status === 'completed-negative' ? 'this bounded patch only' : null,
      label:
        r.status === 'completed-negative'
          ? 'touched: no loose object in this bounded patch'
          : r.status === 'contact-observed'
            ? 'touched: loose object contact, nothing taken'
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
  t: Touch | null,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    first = reasons[0]?.text ?? 'refused',
    lacking = mode === 'tactile-trial' ? missing(reasons) : [];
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
    }${lacking.length ? ` Missing: ${lacking.join('; ')}. This says nothing about what lies around you.` : ''}`,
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
          progress: 0,
        },
        t,
        { reasons },
      ),
      reason: first,
      missing: lacking,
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
  r: TouchRecord,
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
          progress: r.committed ? 1 : 0,
        },
        null,
        { paid: r.paidEnergy },
      ),
      patch: r.patch,
      targetReference: r.target,
      cause: reason,
      paidEnergy: r.paidEnergy,
    },
    r.actionId,
  );
}

/** One loose-object contact: in adequate light it is the hand examination's entity report; in
 * low light only the contact itself is known. */
function contactOf(c: V7ActionContext, t: Touch, x: V7Stack): V7Data {
  if (t.lit)
    return {
      ...handExaminationEntity(c, t.s, x),
      contact:
        'touched on its reachable surface in place; not lifted, opened or moved',
      identityConfidence: 'kind as ordinary sight labels it; nothing beyond it',
    };
  return {
    id: x.id,
    kind: 'loose object contact',
    revision: null,
    appearance: 'not seen in this light; a loose object resting on the surface',
    contact:
      'touched on its reachable surface in place; not lifted, opened or moved',
    identity:
      'not established: touch alone does not identify material and the light is too low to see it',
    identityConfidence: 'none',
    safeEdibility: 'not established: unknown material is not food',
    accessibility: 'within reach',
    acquisition:
      'not acquired: this trial transfers nothing; a separate pickup request would run its own checks',
  };
}

function begin(
  c: V7ActionContext,
  mode: Mode,
  t: Touch,
  purpose: string,
  resumed: TouchRecord | null,
): TouchRecord | null {
  const { world: w, actor: a } = c,
    actionId = resumed?.actionId ?? v7Id(w, 'touch'),
    r: TouchRecord = resumed ?? {
      operation: ID,
      actionId,
      actor: a.id,
      mode,
      status: mode === 'tactile-assess' ? 'assessing' : 'testing',
      purpose,
      target: t.s.subject.id,
      patch: t.s.patch,
      signature: t.signature,
      key: t.key,
      startTick: w.tick,
      endTick: null,
      paidEnergy: 0,
      committed: false,
      report: null,
      stopReason: null,
    };
  a.extensionState[STATE] = r;
  // Recheck immediately before acting; a failure here ends the step before commitment, free.
  const late = checks(w, a, mode, t, purpose);
  if (late.length) {
    interrupt(
      w,
      a,
      r,
      'interrupted',
      `before commitment: ${late[0]?.text ?? ''}`,
    );
    return null;
  }
  v7Spend(a, cost(mode));
  r.paidEnergy = cost(mode);
  r.committed = true;
  return r;
}

function finish(
  w: V7World,
  a: V7Actor,
  r: TouchRecord,
  report: V7Data,
  evidence: string | null,
  property: string,
): void {
  a.extensionState[REPORTS] = [...reports(a), report].slice(-P.keep);
  a.memory.knowledge ??= {};
  a.memory.knowledge[KNOWLEDGE] = {
    key: KNOWLEDGE,
    subject: ID,
    property,
    value: {
      report: r.actionId,
      mode: r.mode,
      subject: r.target ?? 'surface patch',
      patch: r.patch,
      result: r.status,
      displacement: 0,
    },
    method:
      r.mode === 'tactile-assess' ? 'assessment without contact' : 'touch',
    condition: `round ${String(w.tick)}`,
    evidence: evidence ?? '',
    tick: w.tick,
    verified: false,
  };
}

function assess(
  c: V7ActionContext,
  t: Touch,
  purpose: string,
  resumed: TouchRecord | null,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = begin(c, 'tactile-assess', t, purpose, resumed);
  if (!r) return { complete: true, writes: [] };
  const s = t.s,
    k = forestClimate(w, s.patch),
    found = hazards(t, 'tactile-trial'),
    established = !found.length;
  if (established)
    a.extensionState[PATHS] = [
      ...strings(a, PATHS).filter((x) => x !== t.key),
      t.key,
    ].slice(-P.paths);
  const next = handExaminationPreview(w, a, 'hand-trial'),
    risk = foodAssessmentExposure(a, 1),
    then = checks(w, a, 'tactile-trial', t, purpose);
  const shelter = handExaminationSheltered(w, a);
  const report: V7Data = {
    report: r.actionId,
    actor: a.id,
    mode: 'tactile-assess',
    purpose,
    observedAt: w.tick,
    viewpoint: { x: round(a.position.x), y: round(a.position.y) },
    subject: s.subject.id ?? 'surface patch',
    patch: s.patch,
    inside: s.inside,
    reach: {
      handDistance: t.hand,
      limit: P.hand,
      withinReach: t.reach,
    },
    obstruction: found
      .filter((x) =>
        ['obstructed', 'roots-or-structure', 'not-loose'].includes(x.code),
      )
      .map((x) => x.text),
    exposure: {
      sheltered: shelter?.id ?? null,
      airTemperatureAtPatch: k.temperature,
      ...(k.rain !== undefined ? { rain: k.rain, wind: k.wind } : {}),
    },
    proposedCoverage: s.item
      ? { kind: 'item-surface', item: s.item.id, depth: 0 }
      : {
          kind: 'surface-patch',
          center: { x: s.patch.x, y: s.patch.y },
          side: s.patch.side,
          area: s.patch.area,
          depth: 0,
        },
    coldRisk: {
      body: round(a.vitals.temperature),
      coldLine: P.cold,
      damagePerRound: risk.perRound,
      nextUpdateAfterTrial: next,
    },
    costs: {
      paid: { energy: P.assess, rounds: 1 },
      trial: {
        energy: P.trial,
        rounds: 1,
        needs:
          'health 20+, energy 10.5+, body 7+ and the next update 7+ (health 20+), sheltered, reach, an established hand path',
      },
    },
    hazards: found.map((x) => x.text),
    handPath: established
      ? 'established for this unchanged patch from known geometry: no wall, water, fire bed, person or fixed object on it'
      : 'not established: a known hazard is listed',
    unresolved: [...UNKNOWN.touch, UNKNOWN.assess],
    trialMissing: missing(then),
    trialRefusals: then.map((x) => x.code),
    contents: 'not examined',
    never: NEVER,
  };
  r.status = 'assessed';
  r.endTick = w.tick;
  r.report = r.actionId;
  const evidence = say(
    w,
    a,
    EVENTS.assessment,
    `Assessed ${s.subject.id ?? `the ${two(s.patch.side)} m patch at (${two(s.patch.x)}, ${two(s.patch.y)})`} without touching (${String(P.assess)} energy): hand ${two(t.hand)} m of ${String(P.hand)}; ${found.length ? `hazards: ${found.map((x) => x.code).join(', ')}` : 'hand path established'}; body ${two(a.vitals.temperature)}.${then.length ? ` A trial now would be refused (${then.map((x) => x.code).join(', ')}).` : ' A trial now passes its checks.'} Contents are not read.`,
    {
      ...meta(
        w,
        a,
        {
          actionId: r.actionId,
          mode: 'tactile-assess',
          status: 'assessed',
          start: r.startTick,
          end: w.tick,
          progress: 1,
        },
        t,
        {
          performed: true,
          paid: P.assess,
          unknown: report.unresolved as string[],
        },
      ),
      report,
      paidEnergy: P.assess,
    },
    r.actionId,
  );
  finish(w, a, r, report, evidence, 'tactile assessment');
  return { complete: true, writes: [] };
}

function trial(
  c: V7ActionContext,
  t: Touch,
  purpose: string,
  resumed: TouchRecord | null,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = begin(c, 'tactile-trial', t, purpose, resumed);
  if (!r) return { complete: true, writes: [] };
  const s = t.s,
    k = forestClimate(w, s.patch),
    paid = P.trial,
    run = {
      actionId: r.actionId,
      mode: 'tactile-trial',
      start: r.startTick,
    };
  const refs = [
    ...s.items.map((x) => ({ id: x.id, kind: 'item', revision: null })),
    ...(s.inside
      ? [{ id: s.inside.id, kind: 'enclosure', revision: s.inside.revision }]
      : []),
  ];
  say(
    w,
    a,
    EVENTS.started,
    `Touching ${s.subject.id ?? `the ${two(s.patch.side)} m patch at (${two(s.patch.x)}, ${two(s.patch.y)})`} at depth 0; ${String(paid)} energy paid; you stay where you are.`,
    meta(w, a, { ...run, status: 'testing', end: null, progress: 0 }, t, {
      performed: true,
      paid,
    }),
    r.actionId,
  );
  const contacts = s.items.map((x) => contactOf(c, t, x));
  for (const x of contacts)
    say(
      w,
      a,
      EVENTS.contact,
      `Contact: ${text(x.appearance)}; ${text(x.identity)}. Left where it lay.`,
      {
        ...meta(
          w,
          a,
          { ...run, status: 'testing', end: null, progress: 0 },
          t,
          {
            performed: true,
            paid,
            refs: [{ id: text(x.id), kind: 'item', revision: null }],
          },
        ),
        contact: x,
      },
      r.actionId,
    );
  const status: Status = contacts.length
    ? 'contact-observed'
    : 'completed-negative';
  const ground = s.kinds.map((g) => FEEL[g] ?? 'ground surface');
  const stop = s.item
    ? 'its reachable surface was touched in place; nothing behind or under it was probed'
    : s.kinds.includes(':')
      ? 'resistance at the surface: rocky ground; no digging'
      : 'the hand met the ground surface; no hand-movable loose layer is represented';
  const measured: V7Data = {
    coverage: s.item ? 'item-surface' : 'surface-patch',
    areaCovered: s.item ? null : s.patch.area,
    depthReached: 0,
    displacement: 0,
    looseObjectContacts: contacts.length,
    surfaceFeel: [...new Set(ground)].join(', '),
    dampness: round(k.moisture),
    temperatureAtPatch: k.temperature,
    light: s.light,
  };
  const unknown = [...UNKNOWN.touch, ...(t.lit ? [] : [UNKNOWN.dark])];
  const report: V7Data = {
    report: r.actionId,
    actor: a.id,
    mode: 'tactile-trial',
    purpose,
    observedAt: w.tick,
    viewpoint: { x: round(a.position.x), y: round(a.position.y) },
    subject: s.subject.id ?? 'surface patch',
    patch: s.patch,
    inside: s.inside,
    signature: t.signature,
    surface: {
      feel: [...new Set(ground)].join(' and '),
      identity: 'ground firmness and dampness as felt; not food',
      accessibility: `touched at depth 0; ${stop}`,
      acquisition: 'nothing acquired',
    },
    contacts,
    exposed: [],
    changedGeometry: null,
    displacement: {
      measured: 0,
      unit: 'm',
      note: 'every piece stays where it lay',
    },
    measured,
    unknown,
    negativeScope: contacts.length
      ? null
      : 'only this bounded patch was examined; it says nothing beyond it',
    result: status,
    stopReason: stop,
    sources: refs,
    never: NEVER,
    paid: { energy: paid, rounds: 1 },
  };
  r.status = status;
  r.endTick = w.tick;
  r.report = r.actionId;
  r.stopReason = stop;
  const evidence = say(
    w,
    a,
    EVENTS.completed,
    `Touch trial ${status === 'contact-observed' ? `found ${String(contacts.length)} loose object contact(s), left where they lay` : 'found no loose object in this bounded patch'} (${String(paid)} energy): ${[...new Set(ground)].join(' and ')}. ${stop}. Displacement 0; nothing uncovered or taken.`,
    {
      ...meta(w, a, { ...run, status, end: w.tick, progress: 1 }, t, {
        refs,
        measured,
        unknown,
        performed: true,
        paid,
      }),
      report,
      paidEnergy: paid,
    },
    r.actionId,
  );
  a.extensionState[DONE] = [...strings(a, DONE), t.signature];
  finish(w, a, r, report, evidence, 'touch trial');
  return { complete: true, writes: [] };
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
  const t = sense(w, a, target, patch),
    reasons = checks(w, a, mode, t, purpose);
  if (mode === 'tactile-trial' && strings(a, DONE).includes(t.signature))
    reasons.push({
      code: 'already-covered',
      text: 'your completed trial already covers this unchanged patch: repeated contact yields no new finding',
    });
  if (reasons.length) return refuse(c, mode, reasons, t);
  const prior = record(a);
  if (open(prior))
    interrupt(w, a, prior, 'interrupted', 'superseded by a new request');
  return mode === 'tactile-assess'
    ? assess(c, t, purpose, null)
    : trial(c, t, purpose, null);
}

/** Continues an open step that was not committed, after fresh checks; never repeats paid work. */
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
  const t = sense(w, a, r.target, r.patch),
    reasons = checks(w, a, r.mode, t, r.purpose);
  if (t.key !== r.key || t.signature !== r.signature)
    reasons.push({
      code: 'changed',
      text: 'the patch, its surroundings or your place changed since the request: make a fresh request',
    });
  if (r.mode === 'tactile-trial' && strings(a, DONE).includes(t.signature))
    reasons.push({
      code: 'already-covered',
      text: 'this unchanged patch already has a completed trial',
    });
  if (reasons.length) return refuse(c, 'resume', reasons, t);
  return r.mode === 'tactile-assess'
    ? assess(c, t, r.purpose, r)
    : trial(c, t, r.purpose, r);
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
          progress: 0,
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
  if (mode === 'tactile-assess' || mode === 'tactile-trial')
    return request(c, mode);
  if (mode === 'resume') return resume(c);
  if (mode === 'cancel') return cancel(c);
  return refuse(
    c,
    mode,
    [{ code: 'mode', text: `mode is one of ${MODES.join(', ')}` }],
    null,
  );
}

export const LONG_EX27_TACTILE_EXAMINATION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Examine one reachable surface patch or loose item by touch without moving and without needing light: assess it without contact, or touch it once in place above body 7. Reports contact evidence apart from what stays unknown; moves, digs, uncovers, takes and eats nothing.',
  reuse: {
    experiment:
      'examine-material-by-hand@1: its patch square, survey and signature, sheltered-place rule, next-round preview, entity report and step lifecycle; assess-food-acquisition@1: its cold exposure and option reporting (pickup rehearsed on a discarded copy, via the hand entity report); controlled-exertion@1: refusal below body 7; scan-local-surroundings@1: the 0.1 low-light line; probe (open.probe): the 0.2 observation effort; pickup (base:pickup:1), gather (base:gather:1) and eat (base:eat:1) stay separate actions',
    source:
      'long-ex27-hand-examination.ts (handExaminationSurvey, handExaminationPreview, handExaminationSheltered, handExaminationEntity, handExaminationSquare: pure exports added, package unchanged); long-ex27-food-assessment.ts (foodAssessmentExposure: a pure export added, package unchanged; foodAssessmentRehearse through the entity report); forestPhysiology on a discarded copy via the preview; LOCAL_SCAN; COLD_RESPONSE; continuous-geometry.ts (v7Distance, v7Obstacles, v7SegmentClear, v7ShapesOverlap); forest-climate.ts (forestClimate, forestEvent); continuous-base.ts (v7Spend, v7ObjectSchema); the openRemember record layout, written directly',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: tactile-assess, the established hand path, the 0.65 m reach from the body, the depth-0 touch trial and its events. No hook, process or reward.',
  },
  abilities: [
    {
      id: ID,
      name: 'Examine material by touch',
      function:
        'Without moving and without needing light, examine one reachable surface patch (side 0.01-0.1 m, depth 0) or the reachable surface of one loose item for a stated purpose: assess it without contact, or touch it once in place, and record what was felt apart from what stays unknown.',
      equivalence: 'environment:reachable-material:tactile-examination:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          target: { type: 'string', maxLength: 200 },
          x: { type: 'number' },
          y: { type: 'number' },
          side: { type: 'number', minimum: 0.01, maximum: 0.1 },
          purpose: { type: 'string', maxLength: 200 },
        }),
        required: ['mode'],
      },
      references: { target: 'optional-exact-visible' },
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. No light needed. tactile-assess: 1 round, 0.2 energy; needs health 20+, energy 10.2+, the patch within 5 m with no wall between; allowed below body 7; it never touches. tactile-trial: 1 round, 0.5 energy; needs health 20+, energy 10.5+, body 7+ and the next body update not below 7 (or health 20), a sheltered place, the whole patch within 0.65 m of your body, no wall, water, fire bed, person, plant or object in the patch or on the hand path, and a hand path established by a tactile-assess of the unchanged patch (or light to see it); a loose item, never a fixed object. Patch: x, y (default where you stand), side 0.01-0.1 m; purpose required. Refused before any cost otherwise, or when the unchanged patch already has a trial. resume: an open unpaid step after fresh checks, never repaid. cancel: free.',
      effects:
        'tactile-assess: a dated report of reach, obstruction, exposure, proposed coverage, cold risk with the next body update, costs, known hazards and what stays unknown; it reads no contents or stock and, with no known hazard, establishes the hand path. tactile-trial: touches the patch at depth 0 or the item surface in place: ground feel, dampness and temperature, and each loose object contact; identity only as ordinary sight shows it in adequate light, otherwise none. Displacement 0; nothing uncovered or taken. A negative result covers this patch only. No movement, digging, eating, warmth, healing or reward.',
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
          'One paid step per request, committed with its report. A step ended before commitment costs nothing; paid energy is never refunded. resume revalidates body, energy, reach, the hand path and the patch and never repeats paid work. Death ends an open step; reports stay.',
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
  ID as TACTILE_EXAMINATION_ID,
  REVISION as TACTILE_EXAMINATION_REVISION,
  EVENTS as TACTILE_EXAMINATION_EVENTS,
};

/** Pure helpers exported unchanged for search-surfaces-by-touch@1, which shares this hand reach,
 * hand path and known-geometry key and reads the hand paths a tactile-assess established. */
export { sense as tactileExaminationSense, PATHS as TACTILE_EXAMINATION_PATHS };
export type { Touch as TactileExaminationTouch };
