import type { V7Actor, V7Data, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { v7Distance, v7Interior, v7Visible } from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import {
  EXERTION,
  EXERTION_REVISION,
  EXERTION_UNIT,
} from './long-ex27-exertion-physics.js';
import { CONTACT_REVISION, contactOf } from './long-ex27-contact-physics.js';
import { LAYER_KIND, LAYER_REVISION } from './long-ex27-insulation-physics.js';
import {
  WARMING,
  WARMING_REVISION,
  isWarmingFire,
  warmingStage,
} from './long-ex27-fire-physics.js';
import {
  THERMO_REVISION,
  thermoRecord,
  thermoRuns,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: assess physiological cold response. The constants, the person's record, the readings
 * and report of an evidence-only assessment of the acting body, and the hook that completes a
 * paid monitoring round after the ordinary body update (forestPhysiology). The hook adds no heat,
 * food, healing or reserve: it only reads the body after the round. It does nothing unless this
 * revision is installed and the person paid a monitoring round this round. */
export const COLD_RESPONSE_ID = 'assess-cold-response';
export const COLD_RESPONSE_REVISION = `${COLD_RESPONSE_ID}@1`;
/** The person's record of the current or last step and the dated reports (newest last). */
export const COLD_RESPONSE_STATE = `long:work:${COLD_RESPONSE_ID}`;
export const COLD_RESPONSE_REPORTS = `long:${COLD_RESPONSE_ID}:reports`;
export const COLD_RESPONSE_KNOWLEDGE = `${COLD_RESPONSE_ID}:report`;
export const COLD_RESPONSE = {
  /** World Agent specification: 0.2 energy a paid round (probe's observation effort), keeping
   * 10; health at least 20 (below it the body has collapsed, tend-small-warming-fire@1). */
  observe: EXERTION.observe,
  reserve: EXERTION.reserve,
  collapse: WARMING.collapse,
  /** forestPhysiology: cold damage below 7, 0.18 health per degree a round. */
  cold: EXERTION.cold,
  hot: EXERTION.hot,
  damage: 0.18,
  /** A net change smaller than this is no resolved change (controlled-exertion@1). */
  resolution: EXERTION.resolution,
  /** No physiological heat source is implemented: this operation adds none. */
  additionalHeat: 0,
  keep: 6,
} as const;
const P = COLD_RESPONSE;
export const COLD_RESPONSE_EVENTS = {
  assessed: 'physiological-assessment-completed',
  monitoring: 'physiological-monitoring-started',
  monitored: 'physiological-monitoring-completed',
  refused: 'physiological-assessment-refused',
  stopped: 'physiological-response-stopped',
} as const;
const EVENTS = COLD_RESPONSE_EVENTS;
export const COLD_RESPONSE_STATUS = [
  'feasible',
  'infeasible-under-stated-conditions',
  'unresolved',
] as const;
export type ColdResponseStatus = (typeof COLD_RESPONSE_STATUS)[number];
export type ColdResponseVisual =
  'unresolved' | 'observed' | 'refused' | 'interrupted' | 'completed';

/** What a later release needs before any additional heat; kept for the development record. */
export const COLD_RESPONSE_MISSING = [
  'an observable involuntary response state (presence, onset and severity)',
  "its applicability on this world's temperature scale, which is not a clinical scale",
  'depletion and fatigue of the response',
  'fresh safety checks before every supported round',
  'a maximum rate and duration',
  "an auditable conversion of actual reserves to heat that separates heat already in the body's basal update from additional heat, debits each source once, is bounded by its energy equivalent and the body's heat capacity, and accounts for losses",
  'any satiety coupling, implemented explicitly and conserved',
] as const;
/** The items reserve-thermoregulation@1 implements, removed from the list only in a report for a
 * person for whom that revision runs. */
const THERMO_IMPLEMENTS: readonly string[] = [
  COLD_RESPONSE_MISSING[3],
  COLD_RESPONSE_MISSING[4],
  COLD_RESPONSE_MISSING[5],
];
/** reserve-thermoregulation@1, gated: null unless that revision is installed and this person has
 * learned it, so every report without it is unchanged. */
function thermoNote(w: V7World, a: V7Actor): V7Data | null {
  if (!thermoRuns(w, a)) return null;
  const last = thermoRecord(a)?.lastStep ?? null;
  return {
    revision: THERMO_REVISION,
    status: 'implemented for you',
    implements: [...THERMO_IMPLEMENTS],
    mechanism:
      "after each round's ordinary body update, below 7: at most 0.5 energy of your reserve released as heat at 0.1167 per energy, never above 7, with fresh health, energy and satiety checks; no satiety coupling",
    lastStep: last
      ? {
          tick: last.tick,
          state: last.state,
          reserveDebit: last.reserveDebit,
          generatedHeat: last.generatedHeat,
        }
      : null,
  };
}
const UNKNOWN = {
  presence: 'unknown',
  onset: 'unknown',
  severity: 'unknown',
  safeCapacity: 'unknown',
  metabolicConversion: 'unknown',
} as const;

export interface ColdReadings extends V7Data {
  tick: number;
  body: {
    temperature: number;
    health: number;
    energy: number;
    satiety: number;
  };
  air: number;
  indoor: boolean;
  enclosure: {
    id: string;
    kind: string;
    revision: string;
    insulation: number;
  } | null;
  insulation: number;
  contact: string | null;
  layers: string[];
  fires: string[];
}
export interface ColdResponseRecord extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  mode: 'assess' | 'monitor';
  status: 'committed' | 'completed' | 'interrupted';
  tick: number;
  paidEnergy: number;
  start: ColdReadings;
  report: string | null;
  stopReason: string | null;
}

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);

export function coldResponseRecord(a: V7Actor): ColdResponseRecord | null {
  const raw = a.extensionState[COLD_RESPONSE_STATE];
  return isData(raw) && raw.operation === COLD_RESPONSE_ID
    ? (raw as ColdResponseRecord)
    : null;
}
export function coldResponseReports(a: V7Actor): V7Data[] {
  const raw = a.extensionState[COLD_RESPONSE_REPORTS];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}

/** Fresh readings of the acting body and the place it stands, now. The enclosure is the object
 * whose interior holds the body now (not a claimed location); its insulation is the value the
 * ordinary body update uses. Contact, placed layers and fire beds are read from the person's own
 * records and what is in sight. */
export function coldReadings(w: V7World, a: V7Actor): ColdReadings {
  const v = a.vitals,
    climate = forestClimate(w, a.position),
    inside = w.objects.filter((o) => v7Interior(a.position, o.spatial)),
    shelter = inside.find((o) => o.data.insulation !== undefined) ?? null,
    sight = (p: { x: number; y: number }) =>
      v7Distance(a.position, p) <= w.config.vision &&
      v7Visible(w, a.position, p);
  return {
    tick: w.tick,
    body: {
      temperature: round(v.temperature),
      health: round(v.health),
      energy: round(v.energy),
      satiety: round(v.satiety),
    },
    air: round(climate.temperature),
    indoor: climate.indoor,
    enclosure: shelter
      ? {
          id: shelter.id,
          kind: shelter.kind,
          revision: shelter.revision,
          insulation: Number(shelter.data.insulation ?? 0),
        }
      : null,
    insulation: Math.max(
      0,
      Number(a.extensionState.insulation ?? 0),
      ...inside.map((o) => Number(o.data.insulation ?? 0)),
    ),
    contact: w.revisions.includes(CONTACT_REVISION)
      ? (contactOf(w, a)?.contact ?? null)
      : null,
    layers: w.objects
      .filter(
        (o) =>
          o.kind === LAYER_KIND &&
          o.revision === LAYER_REVISION &&
          o.data.person === a.id,
      )
      .map((o) => o.id),
    fires: w.objects
      .filter(
        (o) =>
          w.revisions.includes(WARMING_REVISION) &&
          isWarmingFire(o) &&
          ['burning', 'smoldering'].includes(warmingStage(o, w.tick)) &&
          sight(o.spatial),
      )
      .map((o) => o.id),
  };
}

/** Sources read, with revisions; references whose state is reported for the body now. */
function sources(w: V7World, a: V7Actor, r: ColdReadings): V7Data[] {
  const has = (rev: string) =>
    w.revisions.includes(rev) ? 'installed' : 'not installed';
  return [
    { id: a.id, kind: 'body', revision: `vitals at round ${String(r.tick)}` },
    ...(r.enclosure
      ? [
          {
            id: r.enclosure.id,
            kind: `enclosure now holding your body (${r.enclosure.kind})`,
            revision: r.enclosure.revision,
            insulation: r.enclosure.insulation,
          },
        ]
      : []),
    {
      id: CONTACT_REVISION,
      kind: 'reference',
      revision: has(CONTACT_REVISION),
      state: r.contact
        ? `you are in contact ${r.contact}`
        : 'no open contact of yours',
    },
    {
      id: LAYER_REVISION,
      kind: 'reference',
      revision: has(LAYER_REVISION),
      state: r.layers.length
        ? `your placed layers: ${r.layers.join(', ')}`
        : 'no placed layer of yours',
    },
    {
      id: WARMING_REVISION,
      kind: 'reference',
      revision: has(WARMING_REVISION),
      state: r.fires.length
        ? `burning beds in sight: ${r.fires.join(', ')}`
        : 'no burning bed in sight',
    },
    {
      id: EXERTION_REVISION,
      kind: 'reference',
      revision: has(EXERTION_REVISION),
      state: `refuses effort below ${String(P.cold)}; unchanged and not used here`,
    },
  ];
}

/** The report of one completed round. Measured readings stay apart from values modelled from
 * this world's rules; unrepresented signals are unknown, never absent or feasible. Without an
 * implemented response mechanism the status is unresolved. */
export function coldResponseReport(
  w: V7World,
  a: V7Actor,
  actionId: string,
  mode: 'assess' | 'monitor',
  start: ColdReadings,
  end: ColdReadings | null,
): V7Data {
  const now = end ?? start,
    t = start.body.temperature,
    cold = t < P.cold;
  const change = end
    ? (() => {
        const d = (k: keyof ColdReadings['body']) =>
          round(end.body[k] - start.body[k]);
        const net = d('temperature');
        return {
          over: `round ${String(end.tick)}, start to the end of its ordinary body update`,
          temperature: net,
          energy: d('energy'),
          satiety: d('satiety'),
          health: d('health'),
          result:
            net > P.resolution
              ? 'measured warming'
              : net < -P.resolution
                ? 'measured cooling'
                : 'no resolved change',
          attribution:
            'not attributed to any involuntary response: no source ledger exists; the change is the ordinary update (air, enclosure, insulation and any contact or fire heat) and the 0.2 energy paid. Slower cooling is not warming.',
        };
      })()
    : null;
  const status: ColdResponseStatus = 'unresolved',
    controller = thermoNote(w, a);
  return {
    report: actionId,
    actor: a.id,
    mode,
    observedAt: w.tick,
    status,
    findings: {
      coldExposure: cold
        ? `supported: your body ${fixed(t)} is below ${String(P.cold)}, where this world's cold damage applies`
        : `not shown by your body: ${fixed(t)} is at or above ${String(P.cold)}`,
      rewarming: controller
        ? `represented for you by ${THERMO_REVISION}, a separate controller; this report adds no heat`
        : 'unresolved: whether an involuntary response can safely add heat is not represented in this world',
      support:
        'unavailable in this release: nothing induces, amplifies or supports a response, and there is no fallback to controlled-exertion',
      exertion: `controlled-exertion refuses below ${String(P.cold)} and is unchanged; its 0.1167 per energy rate is not evidence for this response`,
    },
    measured: {
      label:
        'measured: fresh readings of your own body and the place you stand',
      start,
      end,
    },
    modelled: {
      label:
        "modelled: values from this world's stated rules, not observations",
      thermalDamageAtStart: round(
        Math.max(0, P.cold - t, t - P.hot) * P.damage,
      ),
      thermalDamageRule: `health falls ${String(P.damage)} a round per degree below ${String(P.cold)} or above ${String(P.hot)}`,
      hungerPerRound: round(w.config.hunger * w.config.dt),
      additionalHeat: P.additionalHeat,
      additionalHeatBasis: controller
        ? `this assessment adds none; ${THERMO_REVISION} reports its own heat in its events`
        : 'no physiological heat source is implemented, so none is added',
    },
    signals: {
      represented: ['body temperature', 'health', 'energy', 'satiety'],
      shivering: { ...UNKNOWN },
      basis:
        'this world represents no involuntary muscle response; a missing variable is not an observed absence',
    },
    change,
    limitations: [
      'only your own body, your own records and what is in sight are read',
      mode === 'assess'
        ? 'readings are taken at the start of the round; monitor records the change over a round'
        : "readings are taken at the start of the round and after this round's ordinary body update",
      "this world's temperature scale is its own, not a clinical scale",
    ],
    missingMechanism: controller
      ? COLD_RESPONSE_MISSING.filter((m) => !THERMO_IMPLEMENTS.includes(m))
      : [...COLD_RESPONSE_MISSING],
    ...(controller ? { controller } : {}),
    sources: sources(w, a, now),
    paid: { energy: P.observe, rounds: 1, completion: 'completed' },
  };
}

/** Event metadata, including the reusable visual description; it confers nothing. */
export function coldResponseMeta(
  w: V7World,
  a: V7Actor,
  actionId: string | null,
  mode: string,
  phase: string,
  completion: string,
  state: ColdResponseVisual,
  refs: string[],
  delta: V7Data | null,
): V7Data {
  return {
    operation: COLD_RESPONSE_ID,
    actor: a.id,
    actionId,
    round: w.tick,
    mode,
    phase,
    completion,
    status: completion === 'refused' ? 'refused' : 'unresolved',
    evidenceRefs: refs,
    uncertainty:
      'involuntary response presence, onset, severity, safe capacity and conversion are unknown',
    delta,
    attribution: delta ? 'ordinary body update; none to any response' : null,
    reward: 'none',
    visual: {
      component: 'physiological-response',
      mode: mode === 'monitor' ? 'monitor' : 'assess',
      state,
      units: {
        temperature: EXERTION_UNIT,
        reserves: 'energy, satiety and health units of this world',
      },
      label:
        'measured: your body and the place you stand; modelled: values from stated rules, kept apart',
      animate: false,
    },
  };
}
export function coldResponseEvent(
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
  e.interface = COLD_RESPONSE_ID;
  return e.id;
}
/** Stores a completed report on the person and its dated summary in the person's memory. */
export function coldResponseKeep(
  w: V7World,
  a: V7Actor,
  report: V7Data,
  evidence: string | null,
): void {
  a.extensionState[COLD_RESPONSE_REPORTS] = [
    ...coldResponseReports(a),
    report,
  ].slice(-P.keep);
  a.memory.knowledge ??= {};
  a.memory.knowledge[COLD_RESPONSE_KNOWLEDGE] = {
    key: COLD_RESPONSE_KNOWLEDGE,
    subject: COLD_RESPONSE_ID,
    property: 'physiological cold response',
    value: {
      report: text(report.report),
      mode: text(report.mode),
      status: text(report.status),
      findings: report.findings as Record<string, string>,
    },
    method: 'own body and the place you stand, read without exertion',
    condition: `round ${String(w.tick)}`,
    evidence: evidence ?? '',
    tick: w.tick,
    verified: false,
  };
}

/** Ends a committed step once without a report: elapsed time and paid energy stay spent. */
export function coldResponseInterrupt(
  w: V7World,
  a: V7Actor,
  r: ColdResponseRecord,
  reason: string,
  cause: string,
): void {
  r.status = 'interrupted';
  r.stopReason = reason;
  coldResponseEvent(
    w,
    a,
    EVENTS.stopped,
    `Step ${r.actionId} ended without a report: ${reason}. The ${String(r.paidEnergy)} energy paid is not refunded; earlier reports stay.`,
    {
      ...coldResponseMeta(
        w,
        a,
        r.actionId,
        r.mode,
        'stop',
        'interrupted',
        'interrupted',
        [],
        null,
      ),
      cause,
      paidEnergy: r.paidEnergy,
    },
    r.actionId,
  );
}

/** Completes this round's paid monitoring step after the ordinary body update, reading only the
 * body as the update left it. Returns nothing and changes no vital. */
export function coldResponseAfterPhysiology(w: V7World, a: V7Actor): void {
  if (!w.revisions.includes(COLD_RESPONSE_REVISION)) return;
  const r = coldResponseRecord(a);
  if (r?.status !== 'committed' || r.mode !== 'monitor' || r.tick !== w.tick)
    return;
  if (a.vitals.health <= 0) {
    coldResponseInterrupt(w, a, r, 'the body died during the round', 'death');
    return;
  }
  const end = coldReadings(w, a),
    report = coldResponseReport(w, a, r.actionId, 'monitor', r.start, end),
    change = report.change as V7Data;
  r.status = 'completed';
  r.report = r.actionId;
  const id = coldResponseEvent(
    w,
    a,
    EVENTS.monitored,
    `Monitored your body over the round (0.2 energy): body ${fixed(r.start.body.temperature)} to ${fixed(end.body.temperature)} (${signed(Number(change.temperature))}, ${text(change.result)}), energy ${signed(Number(change.energy))}, satiety ${signed(Number(change.satiety))}, health ${signed(Number(change.health))}. Not attributed to any response; no heat was added. Rewarming by an involuntary response: unresolved.`,
    {
      ...coldResponseMeta(
        w,
        a,
        r.actionId,
        'monitor',
        'monitoring',
        'completed',
        'completed',
        [a.id, ...(end.enclosure ? [end.enclosure.id] : [])],
        change,
      ),
      report,
      energy: P.observe,
    },
    r.actionId,
  );
  coldResponseKeep(w, a, report, id);
}
