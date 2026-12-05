import type {
  V7ActionContext,
  V7HandlerResult,
  V7Package,
} from './continuous-types.js';
import { v7ObjectSchema } from './continuous-base.js';
import { v7Id } from './continuous-data.js';
import {
  THERMO_EVENTS as EVENTS,
  THERMO_ID as ID,
  THERMO_REVISION as REVISION,
  thermoEvent,
  thermoRecordFor,
  thermoregulationDeath,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: reserve-powered involuntary thermoregulation. Once learned, a body process: the gated
 * hook in long-ex27-thermoregulation-physics.ts runs once per advancing round after the ordinary
 * body update, releasing at most 0.5 energy of the person's reserve as body heat while the body is
 * below 7 and every safety check passes. The only request is status: one round, no energy, a
 * report of that round's real step. It cannot start, force, increase or override the controller. */

const HANDLER = `long.${ID}`;
const MODES = ['status'] as const;

const text = (v: unknown) => (typeof v === 'string' ? v : '');

function refuse(
  c: V7ActionContext,
  mode: string,
  why: string,
): V7HandlerResult {
  const { world: w, actor: a } = c;
  thermoEvent(
    w,
    a,
    EVENTS.refused,
    `Refused before any cost: ${why}. Nothing was spent and the controller is unchanged.`,
    { operation: ID, actor: a.id, mode, reason: why, reward: 'none' },
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const mode = text(c.action.args.mode);
  if (mode !== 'status')
    return refuse(c, mode, `mode is one of ${MODES.join(', ')}`);
  const r = thermoRecordFor(a),
    statusId = v7Id(w, 'thermoregulation');
  r.statusTick = w.tick;
  r.statusId = statusId;
  thermoEvent(
    w,
    a,
    EVENTS.requested,
    "Status requested (no energy): this round's controller result is reported after the ordinary body update. A request cannot start, force, increase or override it.",
    {
      operation: ID,
      actor: a.id,
      statusId,
      state: r.state,
      paid: { energy: 0, rounds: 1 },
      reward: 'none',
    },
  );
  return { complete: true, writes: [] };
}

export const LONG_EX27_THERMOREGULATION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Reserve-powered involuntary thermoregulation for a person who has learned it: once per advancing round, after the ordinary body update, at most 0.5 energy of the actual reserve is released as body heat at 0.1167 degrees per energy while the body is below 7 and health, energy and satiety stay above their floors. status reports the round without changing it.',
  reuse: {
    experiment:
      'controlled-exertion@1 (body:controlled-exertion:gentle-in-place:1): the energy-to-heat rate EXERTION.heatPerEnergy, verified as a general energy-to-body-heat relation with no efficiency factor, the 7 line, the 10-energy reserve, units and the 0.001 resolution; its effort, room checks and refusal below 7 are unchanged and not used. assess-cold-response@1 (body:physiological-cold-response:evidence-assessment:1): fresh-reading pattern, measured apart from modelled values, refusal before cost; its report names this revision for a person who learned it. tend-small-warming-fire@1: the health-20 collapse line. foundation-forest@1 forestPhysiology: the ordinary body update (air, enclosure, insulation, contact, fire, injury, hunger 0.9) runs first and unchanged; forest.rest at foundation-forest@1: its rested recovery is read only to exclude it from the reserve check.',
    source:
      'long-ex27-exertion-physics.ts (EXERTION, EXERTION_UNIT, EXERTION_REVISION); long-ex27-fire-physics.ts (WARMING.collapse); forest-climate.ts (forestClimate, forestEvent); continuous-geometry.ts (v7Interior); continuous-data.ts (v7Id, v7RoundNumber); forest-environment.ts (a hook at the end of forestPhysiology, after the earlier ex27 hooks, gated on this revision and on the person having learned it); long-ex27-cold-response-physics.ts (its report gains a controller note, gated the same way)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the per-round controller, its checks, its single-step ledger, the status report and the death stop.',
  },
  abilities: [
    {
      id: ID,
      name: 'Reserve thermoregulation',
      function:
        'Once learned, your body releases a bounded share of its own energy reserve as heat each round while you are colder than 7, without movement. You can ask for its status.',
      equivalence: 'body:involuntary-thermoregulation:reserve-powered:1',
      parameters: {
        ...v7ObjectSchema({ mode: { type: 'string', enum: [...MODES] } }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        "Study 1 round, no energy and no heat. Then, each round your body is below 7 after the ordinary update: up to 0.5 energy, only if you are alive, health is 20+, energy stays 10+ after the debit (rest restored this round not counted) and satiety is 10+ after the round's 0.9 hunger. No satiety is debited by it. status: 1 round, no energy. Refused before any cost otherwise.",
      effects:
        "After the round's ordinary body update (air, enclosure, insulation, contact, fire, injury, hunger), one step adds debit x 0.1167 degrees: 0.0583 for 0.5 energy, never above 7 (a clipped step debits only its share). Natural warming is never reduced or capped. A thermoregulation-step event gives pre-state, the ordinary result, post-state, debit, heat, net change, warming or reduced cooling, state (active, limited, blocked, stopped) and stop reason. It stops at 7, health under 20, a reserve floor or death; no catch-up after pauses, no refund. Heat is lost by the ordinary exchange later. No movement, food, healing, item or reward.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // Status events never carry a qualified flag: asking earns no milestone.
      practiceEvidence: EVENTS.status,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'Atomic per round: each step debits, converts and heats once, after fresh checks, and is final. Nothing is reserved; paused rounds are never caught up. Death ends it.',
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
    thermoregulationDeath(w, a);
  },
};
