import type { V7Actor, V7Data, V7Point, V7World } from './continuous-types.js';
import { v7Json, v7RoundNumber } from './continuous-data.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import {
  LAYER_MEASURE,
  LAYER_REVISION,
  layersOn,
} from './long-ex27-insulation-physics.js';
import {
  LEAN_TO_REVISION,
  leanToExposure,
} from './long-ex27-lean-to-physics.js';

/** ex27 bounded-local-thermal-protection@1: its identity, record, events and the settling of a
 * measurement asked this round, after this round's body update. The hook changes no vital and
 * does nothing unless this revision is installed and the person asked a measurement this round. */

export const PROTECTION_ID = 'bounded-local-thermal-protection';
export const PROTECTION_REVISION = `${PROTECTION_ID}@1`;
export const PROTECTION_STATE = `long:work:${PROTECTION_ID}`;
/** The observation cost of assess and measure (probe's 0.2). */
export const PROTECTION_OBSERVE = 0.2;
export const PROTECTION_EVENTS = {
  assessed: 'local-protection-assessed',
  quoted: 'local-protection-quoted',
  acquired: 'local-protection-acquired',
  step: 'local-protection-step-completed',
  validated: 'local-protection-placement-validated',
  measured: 'local-protection-measured',
  paused: 'local-protection-paused',
  failed: 'local-protection-failed',
  cancelled: 'local-protection-cancelled',
  recovered: 'local-protection-recovered',
} as const;
const ID = PROTECTION_ID;
const REVISION = PROTECTION_REVISION;
const STATE = PROTECTION_STATE;

export interface Limits extends V7Data {
  maxRounds: number;
  maxDistance: number;
  maxEnergy: number;
  minimumEnergy: number;
}
export interface StepRecord extends V7Data {
  n: number;
  tick: number;
  mode: string;
  step: string;
  dependency: string;
  args: V7Data;
  debit: number;
  position: { x: number; y: number };
  outputs: V7Data[];
  processId: string | null;
  processStatus: string | null;
  events: string[];
  outcome: string;
}
export interface Run extends V7Data {
  actionId: string;
  status: 'paused' | 'cancelled' | 'ended';
  site: { x: number; y: number };
  startTick: number;
  lastTick: number;
  limits: Limits;
  rounds: number;
  energy: number;
  distance: number;
  lastPosition: { x: number; y: number };
  steps: StepRecord[];
  processes: { dependency: string; processId: string }[];
  reservations: string[];
  closedReason: string | null;
}
export interface Pending extends V7Data {
  tick: number;
  before: number;
  health: number;
  delegated: boolean;
  runId: string | null;
}
export interface Rec extends V7Data {
  operation: string;
  revision: string;
  actor: string;
  run: Run | null;
  earlier: V7Data[];
  pending: Pending | null;
}

export const protectionRound = (x: number) => v7RoundNumber(x);
export const protectionShown = (x: number) => String(protectionRound(x));
export const protectionText = (v: unknown) => (typeof v === 'string' ? v : '');
export const protectionIsData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export const protectionXy = (p: V7Point) => ({
  x: protectionRound(p.x),
  y: protectionRound(p.y),
});
export const protectionRecord = (a: V7Actor): Rec | null => {
  const raw = a.extensionState[STATE];
  return protectionIsData(raw) && raw.operation === ID ? (raw as Rec) : null;
};
export const protectionSave = (a: V7Actor, r: Rec) => {
  a.extensionState[STATE] = v7Json(r);
};
export const protectionEnsure = (a: V7Actor): Rec =>
  protectionRecord(a) ?? {
    operation: ID,
    revision: REVISION,
    actor: a.id,
    run: null,
    earlier: [],
    pending: null,
  };
export const protectionOpenRun = (a: V7Actor) => {
  const r = protectionRecord(a)?.run ?? null;
  return r?.status === 'paused' ? r : null;
};

export function protectionEvent(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  visual: V7Data,
  target: string | null = null,
): void {
  forestEvent(
    w,
    type,
    description,
    a.position,
    a.id,
    {
      operation: ID,
      revision: REVISION,
      actor: a.id,
      tick: w.tick,
      site: protectionXy(a.position),
      reward: 'none',
      ...data,
      visual: {
        component: 'thermal-protection-plan',
        label: description.slice(0, 80),
        active: false,
        ...visual,
      },
    },
    target,
  );
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = ID;
}

export const protectionVisual = (
  w: V7World,
  a: V7Actor,
  state: string,
): V7Data => {
  const on = layersOn(w, a),
    inside = leanToExposure(w, a);
  return {
    state,
    material:
      on.map((x) => protectionText(x.layer.data.placement)).join('+') || null,
    coverage: on.map((x) => x.thermal.coverage),
    wetness: on.map((x) => x.thermal.condition),
    structure: inside ? inside.target : null,
    active: on.length > 0 || (!!inside && !inside.withheld),
    plan: state === 'quoted' || state === 'assessed',
  };
};

/** After the body update: the measurement asked this round, from the handlers' own records. */
function measured(w: V7World, a: V7Actor): void {
  {
    const rec = protectionRecord(a),
      p = rec?.pending;
    if (!rec || !p || p.tick !== w.tick) return;
    rec.pending = null;
    const raw = a.extensionState[LAYER_MEASURE],
      layer =
        protectionIsData(raw) &&
        raw.measuredTick === w.tick &&
        protectionIsData(raw.measurement)
          ? raw.measurement
          : null,
      shelter = w.events.find(
        (e) =>
          e.tick === w.tick &&
          e.actor === a.id &&
          e.type === 'weather-lean-to-exposure-measured',
      )?.data,
      climate = forestClimate(w, a.position),
      components: V7Data[] = [
        ...(layer
          ? [
              {
                source: LAYER_REVISION,
                withProtection: layer.body ?? null,
                withoutProtection: layer.withoutLayers ?? null,
                avoided: layer.modelledDifference ?? null,
                outcome: layer.outcome ?? null,
                layers: layer.layers ?? [],
              },
            ]
          : []),
        ...(shelter
          ? [
              {
                source: LEAN_TO_REVISION,
                withProtection: shelter.shelteredBody ?? null,
                withoutProtection: shelter.unshelteredBody ?? null,
                avoided: shelter.avoidedCooling ?? null,
                withheld: shelter.withheld ?? null,
                rainReaching: shelter.rainReaching ?? null,
              },
            ]
          : []),
      ],
      after = a.vitals.temperature,
      net = protectionRound(after - p.before);
    protectionEvent(
      w,
      a,
      PROTECTION_EVENTS.measured,
      `Measured this round: body ${protectionShown(p.before)} to ${protectionShown(after)} (${net >= 0 ? '+' : ''}${protectionShown(net)}); ${components.length ? components.map((x) => `${protectionText(x.source)}: without it ${typeof x.withoutProtection === 'number' ? protectionShown(x.withoutProtection) : 'unknown'} (modelled), avoided ${typeof x.avoided === 'number' ? protectionShown(x.avoided) : 'unknown'}`).join('; ') : 'no protection acted this round'}. Effects are not added together; reduced cooling is not warming and not safety.`,
      {
        mode: 'measure',
        before: p.before,
        after,
        net,
        healthBefore: p.health,
        healthAfter: a.vitals.health,
        components,
        counterfactual:
          "modelled: each handler's same-round exchange with its own protection removed; components are separate, never summed",
        exposure: {
          air: climate.temperature,
          rain: climate.rain ?? null,
          wind: climate.wind ?? null,
          indoor: climate.indoor,
        },
        revisions: [LAYER_REVISION, LEAN_TO_REVISION].filter((x) =>
          w.revisions.includes(x),
        ),
        delegated: p.delegated,
        actionId: p.runId,
        outcome: components.length ? 'measured' : 'no protection acted',
        paidEnergy: PROTECTION_OBSERVE,
      },
      {
        ...protectionVisual(w, a, 'measured'),
        cooling: net < 0 ? 'reduced or ordinary cooling' : 'no cooling',
      },
    );
    protectionSave(a, rec);
  }
}

/** Physiology hook (forest-environment.ts): settles this person's measurement asked this round. */
export function localProtectionAfterPhysiology(w: V7World, a: V7Actor): void {
  if (!w.revisions.includes(PROTECTION_REVISION)) return;
  measured(w, a);
}
