import type {
  V7ActionContext,
  V7Actor,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Id, v7RoundNumber } from './continuous-data.js';
import {
  COLD_RESPONSE as P,
  COLD_RESPONSE_EVENTS as EVENTS,
  COLD_RESPONSE_ID as ID,
  COLD_RESPONSE_REVISION as REVISION,
  COLD_RESPONSE_STATE,
  coldReadings,
  coldResponseEvent,
  coldResponseInterrupt,
  coldResponseKeep,
  coldResponseMeta,
  coldResponseRecord,
  coldResponseReport,
} from './long-ex27-cold-response-physics.js';
import type { ColdResponseRecord } from './long-ex27-cold-response-physics.js';

/** ex27: assess physiological cold response. A general, evidence-only operation on the acting
 * body. assess reads fresh body and local readings and reports; monitor pays a round whose
 * actual change is read after the ordinary body update (the hook in
 * long-ex27-cold-response-physics.ts); stop is free. No involuntary response is represented in
 * this world, so nothing is induced, amplified or supported and no heat is added: the status is
 * unresolved and the missing mechanism is reported. */

const HANDLER = `long.${ID}`;
const MODES = ['assess', 'monitor', 'stop'] as const;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const fixed = (x: number) => x.toFixed(3);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** The first reason a paid step may not start now, or null; read before any cost. */
function unsafe(a: V7Actor): string | null {
  const v = a.vitals;
  if (v.health <= 0) return 'you are not alive';
  if (v.health < P.collapse)
    return `your health ${shown(v.health)} is below 20: the body has collapsed`;
  if (v.energy + 1e-8 < P.observe + P.reserve)
    return `energy ${shown(v.energy)} is below 10.2: a step costs 0.2 and keeps 10`;
  return null;
}

function refuse(
  c: V7ActionContext,
  mode: string,
  why: string,
): V7HandlerResult {
  const { world: w, actor: a } = c;
  coldResponseEvent(
    w,
    a,
    EVENTS.refused,
    `Refused before any cost: ${why}. Nothing was spent and no report was made.`,
    {
      ...coldResponseMeta(
        w,
        a,
        null,
        mode,
        'refusal',
        'refused',
        'refused',
        [],
        null,
      ),
      reason: why,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

/** Closes a step committed in an earlier round that never reported (a round cut short). */
function closeStale(w: V7World, a: V7Actor): void {
  const r = coldResponseRecord(a);
  if (r?.status === 'committed')
    coldResponseInterrupt(
      w,
      a,
      r,
      'its round ended before the report; a new request is a fresh step with fresh checks',
      'superseded',
    );
}

/** One paid round of assess or monitor, after fresh checks. */
function step(c: V7ActionContext, mode: 'assess' | 'monitor'): V7HandlerResult {
  const { world: w, actor: a } = c;
  const why = unsafe(a);
  if (why) return refuse(c, mode, why);
  closeStale(w, a);
  const start = coldReadings(w, a),
    actionId = v7Id(w, 'physiological');
  v7Spend(a, P.observe);
  const record: ColdResponseRecord = {
    operation: ID,
    actionId,
    actor: a.id,
    mode,
    status: mode === 'assess' ? 'completed' : 'committed',
    tick: w.tick,
    paidEnergy: P.observe,
    start,
    report: mode === 'assess' ? actionId : null,
    stopReason: null,
  };
  a.extensionState[COLD_RESPONSE_STATE] = record;
  const refs = [a.id, ...(start.enclosure ? [start.enclosure.id] : [])],
    t = start.body.temperature,
    place = start.enclosure
      ? `inside ${start.enclosure.id} (insulation ${String(start.enclosure.insulation)})`
      : start.indoor
        ? 'enclosed'
        : 'in the open';
  if (mode === 'monitor') {
    coldResponseEvent(
      w,
      a,
      EVENTS.monitoring,
      `Monitoring round paid (0.2 energy): body ${fixed(t)}, health ${shown(start.body.health)}, energy ${shown(start.body.energy)}, satiety ${shown(start.body.satiety)}, air ${shown(start.air)} ${place}. The round's actual change is read after its ordinary body update; nothing is added.`,
      coldResponseMeta(
        w,
        a,
        actionId,
        mode,
        'monitoring',
        'committed',
        'observed',
        refs,
        null,
      ),
      actionId,
    );
    return { complete: true, writes: [] };
  }
  const report = coldResponseReport(w, a, actionId, mode, start, null);
  const id = coldResponseEvent(
    w,
    a,
    EVENTS.assessed,
    `Assessed your cold response (0.2 energy): body ${fixed(t)}, health ${shown(start.body.health)}, air ${shown(start.air)} ${place}. Cold exposure ${t < P.cold ? 'supported' : 'not shown'}; rewarming by an involuntary response unresolved; support unavailable in this release (missing: an observable response state and an auditable heat source). Shivering presence, onset, severity, safe capacity and conversion are unknown. No heat was added.`,
    {
      ...coldResponseMeta(
        w,
        a,
        actionId,
        mode,
        'assessment',
        'completed',
        'unresolved',
        refs,
        { energy: -P.observe },
      ),
      report,
      energy: P.observe,
    },
    actionId,
  );
  coldResponseKeep(w, a, report, id);
  return { complete: true, writes: [] };
}

/** Immediate and free: ends a committed step without a report, or confirms nothing is open. */
function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const r = coldResponseRecord(a);
  if (r?.status === 'committed') {
    coldResponseInterrupt(w, a, r, 'stopped by you', 'stop');
    return { complete: true, writes: [] };
  }
  coldResponseEvent(
    w,
    a,
    EVENTS.stopped,
    'Stopped: nothing of this operation was open and nothing runs in the background. Nothing was spent.',
    {
      ...coldResponseMeta(
        w,
        a,
        r?.actionId ?? null,
        r?.mode ?? 'assess',
        'stop',
        'completed',
        'completed',
        [],
        null,
      ),
      cause: 'stop',
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode);
  if (mode === 'stop') return stop(c);
  if (mode === 'assess' || mode === 'monitor') return step(c, mode);
  return refuse(c, mode, `mode is one of ${MODES.join(', ')}`);
}

export const LONG_EX27_COLD_RESPONSE: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Assess physiological cold response of the acting body from evidence only: fresh body readings, the enclosure now holding the body and the air, measured apart from modelled values. monitor records the actual change over a paid round. No involuntary response is represented here, so nothing is induced or supported and no heat is added.',
  reuse: {
    experiment:
      'open foundation probe (open-baseline:probe:1, the 0.2 observation effort and its own-state reading); controlled-exertion@1 (the 7 and 34 lines, 10-energy reserve, units, the 0.001 resolution and measured warming or cooling wording; its heat is not inherited and its refusal below 7 is unchanged); foundation-forest@1 body update (forestPhysiology) unchanged; passive-thermal-contact@1, place-thermal-insulation@1 and tend-small-warming-fire@1 (their state for the body is reported); assess-friction-ignition@1 (refusal before cost as an event, report layout); cave-1 at revision foundation-forest@1 read as an enclosure',
    source:
      'long-ex27-exertion-physics.ts (EXERTION, EXERTION_UNIT, EXERTION_REVISION); long-ex27-contact-physics.ts (contactOf, CONTACT_REVISION); long-ex27-insulation-physics.ts (LAYER_KIND, LAYER_REVISION); long-ex27-fire-physics.ts (WARMING, isWarmingFire, warmingStage); continuous-base.ts (v7Spend, v7ObjectSchema); forest-climate.ts (forestClimate, forestEvent); continuous-geometry.ts (v7Interior, v7Distance, v7Visible); forest-environment.ts (a read-only hook at the end of forestPhysiology gated on this revision)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the checks, the report, the monitoring record and the read-only reading after the ordinary body update. No physiological heat model exists in this world, so none is reused or offered.',
  },
  abilities: [
    {
      id: ID,
      name: 'Assess cold response',
      function:
        'Assess and monitor how your own body is coping with cold from fresh readings: body, reserves, air and the enclosure holding you now. Reports whether an involuntary heat response can be relied on; it never induces or amplifies one.',
      equivalence: 'body:physiological-cold-response:evidence-assessment:1',
      parameters: {
        ...v7ObjectSchema({ mode: { type: 'string', enum: [...MODES] } }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. assess and monitor: 1 round and 0.2 energy each, needing a living body, health 20+ and energy 10.2+ (10 kept); allowed below body 7 (not effort). Cold, hunger and the ordinary body update continue. Refused before any cost otherwise. stop: immediate and free.',
      effects:
        "A dated report in your memory: actor, round, fresh body (temperature, health, energy, satiety), air, the enclosure now holding you and its insulation, contact, placed layers and burning beds, source ids and revisions, limitations, measured values apart from values modelled from this world's rules, and a status (feasible, infeasible-under-stated-conditions or unresolved). monitor adds the round's actual change in temperature, energy, satiety and health, attributed to no response. No involuntary response is represented, so its presence, onset, severity, safe capacity and conversion are unknown, rewarming is unresolved and support is unavailable, with the missing mechanism listed. Adds no heat, food, healing or reserve; controlled-exertion still refuses below 7; no reward.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completed event never carries a qualified flag: assessing earns no milestone.
      practiceEvidence: EVENTS.assessed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'Atomic per paid round: nothing is reserved and nothing runs in the background. A round cut short before payment has no cost or result; after payment its time and energy stay spent without a report. A new request is a fresh step with fresh checks. Death ends a step; completed reports stay.',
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
    const r = coldResponseRecord(a);
    if (r?.status === 'committed')
      coldResponseInterrupt(w, a, r, 'ended by death', 'death');
  },
};
