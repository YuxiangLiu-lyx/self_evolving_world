import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Id, v7Json, v7RoundNumber, v7String } from './continuous-data.js';
import { v7Distance, v7Interior, v7Visible } from './continuous-geometry.js';
import { forestClimate } from './forest-climate.js';
import { shelterTemperature } from './forest-thermal.js';
import { openRemember } from './open-foundation.js';
import { EXERTION, EXERTION_REVISION } from './long-ex27-exertion-physics.js';
import { layersOn } from './long-ex27-insulation-physics.js';
import {
  CONTACT as X,
  CONTACT_EVENTS as EVENTS,
  CONTACT_ID as ID,
  CONTACT_REVISION as REVISION,
  CONTACT_UNIT,
  contactEnd,
  contactEvent,
  contactGap,
  contactKey,
  contactMembers,
  contactOf,
  contactPairs,
  contactPerson,
  contactPersonOf,
  contactRecord,
  contactRecords,
  contactSummary,
  contactSweep,
  contactTouching,
} from './long-ex27-contact-physics.js';
import type { ContactRecord } from './long-ex27-contact-physics.js';

/** ex27: passive thermal contact. A general operation for independently agreed close body contact
 * of up to three people without exertion. assess is a paid self-check of the body, the air and
 * the people in view; offer opens a contact naming one or two people; each named person joins it
 * on their own while touching; trial and continue are each person's own paid trial rounds, at
 * most two per assessment; leave is free. A round runs only when every participant paid it; its
 * shielding of the outward heat loss and the measurement against the same round without contact
 * are applied by the gated hooks in long-ex27-contact-physics.ts, which also close the round. */

const HANDLER = `long.${ID}`;
const MODES = [
  'assess',
  'offer',
  'join',
  'trial',
  'continue',
  'leave',
] as const;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const nothing = (why: string) => new Error(`${why} Nothing was spent.`);

/** The insulation the ordinary body update uses (forestPhysiology), unchanged. */
function insulationAt(w: V7World, a: V7Actor): number {
  return Math.max(
    0,
    Number(a.extensionState.insulation ?? 0),
    ...w.objects
      .filter((o) => v7Interior(a.position, o.spatial))
      .map((o) => Number(o.data.insulation ?? 0)),
  );
}
/** Living people this person sees now (within vision and not behind a wall). */
const inView = (w: V7World, a: V7Actor) =>
  w.actors.filter(
    (o) =>
      o.id !== a.id &&
      o.vitals.health > 0 &&
      v7Distance(a.position, o.position) <= w.config.vision &&
      v7Visible(w, a.position, o.position),
  );
/** The first reason this person may not pay a step now, or null. */
function unable(a: V7Actor): string | null {
  if (a.vitals.health <= 0) return 'you are not alive.';
  if (a.vitals.health < X.collapse)
    return `your health ${shown(a.vitals.health)} is below 20, where a body has collapsed and cannot act deliberately.`;
  if (a.vitals.energy < X.reserve + X.step - 1e-9)
    return `energy ${shown(a.vitals.energy)} is below 10.2: a 0.2 step must keep the 10-energy reserve.`;
  return null;
}
function pay(c: V7ActionContext): void {
  v7Spend(c.actor, X.step);
  const p = contactPersonOf(c.actor);
  p.paidEnergy = round(p.paidEnergy + X.step);
}

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const why = unable(a);
  if (why) throw nothing(`No assessment: ${why}`);
  pay(c);
  const climate = forestClimate(w, a.position),
    inside = w.objects.filter((o) => v7Interior(a.position, o.spatial)),
    insulation = insulationAt(w, a),
    body = a.vitals.temperature,
    exchange = shelterTemperature(
      body,
      climate.temperature,
      insulation,
      false,
    ).temperature,
    loss = round(Math.max(0, body - exchange)),
    outward = climate.temperature < body,
    owned = w.stacks.filter((s) => s.owner === a.id && s.quantity > 0),
    layers = layersOn(w, a).length,
    people = inView(w, a)
      .map((o) => ({
        id: o.id,
        name: o.name,
        position: { x: o.position.x, y: o.position.y },
        gap: contactGap(a, o),
        touching: contactTouching(w, a, o),
      }))
      .sort((x, y) => x.gap - y.gap || x.id.localeCompare(y.id))
      .slice(0, 6),
    contact = contactOf(w, a);
  const findings: V7Data = {
    unit: CONTACT_UNIT,
    alive: true,
    body,
    health: a.vitals.health,
    energy: a.vitals.energy,
    injury:
      body < X.cold
        ? 'cold damage continues at a body temperature below 7'
        : body > X.hot
          ? 'heat damage continues above 34'
          : 'no damage from body temperature',
    air: climate.temperature,
    indoor: climate.indoor,
    enclosure: inside[0]?.id ?? null,
    insulation,
    layersOnYou: layers,
    inventory: owned.length
      ? [...new Set(owned.map((s) => s.resource))].slice(0, 8)
      : 'empty: no fuel, ignition material or insulation fibre is carried',
    outwardLoss: outward
      ? `your body is warmer than the air: about ${shown(loss)} degrees a round is lost outward (modelled, without layers or shelters you occupy); one touching participant would avoid about ${shown(loss * X.shield)}, two about ${shown(loss * X.shield * X.partners)}`
      : 'your body is not warmer than the air: there is no outward loss to shield, so contact gives no thermal benefit here; inward warming is never reduced',
    people: v7Json(people),
    contact: contact?.contact ?? null,
    ...(w.revisions.includes(EXERTION_REVISION) && body < EXERTION.cold
      ? { exertion: 'controlled-exertion refuses effort below 7 now' }
      : {}),
    unavailable: [
      'no heat passes between bodies and no one is a heat source',
      "others' body temperatures and health are not observed",
      'body temperature is a simulation reading, not a clinical core temperature',
    ],
  };
  openRemember(c, {
    key: `${ID}:assessment`,
    subject: ID,
    property: 'passive contact prerequisites',
    value: v7Json(findings),
    method:
      'own body, the air where you are, your inventory and people in view, observed; the exchange is modelled',
    condition: `${climate.indoor ? 'inside' : 'outside'}, air ${shown(climate.temperature)}, body ${shown(body)}`,
    verified: false,
  });
  const p = contactPersonOf(a);
  p.assessedTick = w.tick;
  contactEvent(
    w,
    a,
    EVENTS.assessed,
    `Assessed (0.2 energy): body ${shown(body)}, health ${shown(a.vitals.health)}, air ${shown(climate.temperature)}${inside[0] ? ` inside ${inside[0].id}` : ''}. ${outward ? 'Your body is warmer than the air, so touching people could shield part of the outward loss.' : 'Your body is not warmer than the air: there is no outward loss to shield and no thermal benefit from contact here.'} ${String(people.filter((x) => x.touching).length)} person(s) touch you now. Nothing here is a warming result.`,
    {
      operation: ID,
      actor: a.id,
      mode: 'assess',
      status: 'assessed',
      position: { x: a.position.x, y: a.position.y },
      ...findings,
      visual: { component: ID, state: 'assessed', active: false, pairs: [] },
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

function offer(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const raw = c.action.args.partners;
  if (
    !Array.isArray(raw) ||
    !raw.length ||
    !raw.every((x) => typeof x === 'string')
  )
    throw nothing('partners is a list of 1 or 2 people you see.');
  const names = raw.filter((x): x is string => typeof x === 'string');
  if (names.length > X.size - 1)
    throw nothing(
      `At most ${String(X.size - 1)} partners: a contact has at most ${String(X.size)} participants including you.`,
    );
  if (contactOf(w, a))
    throw nothing('You are already in an open contact: leave it first.');
  const why = unable(a);
  if (why) throw nothing(`No offer: ${why}`);
  const seen = inView(w, a),
    partners = names.map((n) =>
      seen.find((o) => o.id === n || o.name.toLowerCase() === n.toLowerCase()),
    );
  const unseen = names.filter((_, i) => !partners[i]);
  if (unseen.length)
    throw nothing(
      `${unseen.join(', ')}: not a living person you see now; an offer names people in view.`,
    );
  const ids = [...new Set(partners.flatMap((o) => (o ? [o.id] : [])))];
  if (ids.length !== names.length) throw nothing('Name each partner once.');
  pay(c);
  const id = v7Id(w, 'contact'),
    record: ContactRecord = {
      operation: ID,
      contact: id,
      offeredBy: a.id,
      offeredTick: w.tick,
      invited: ids,
      position: { x: a.position.x, y: a.position.y },
      participants: [a.id],
      joins: [
        {
          person: a.id,
          tick: w.tick,
          position: { x: a.position.x, y: a.position.y },
        },
      ],
      status: 'offered',
      rounds: 0,
      lastTrialTick: -1,
      pendingTick: -1,
      measurements: [],
      stop: null,
    };
  w.state[contactKey(id)] = record;
  const p = contactPersonOf(a);
  Object.assign(p, {
    contact: id,
    status: 'joined',
    joinedTick: w.tick,
    at: { x: a.position.x, y: a.position.y },
    block: 0,
    pending: null,
    stopReason: null,
  });
  const listed = ids
    .map((x) => w.actors.find((o) => o.id === x)?.name ?? x)
    .join(' and ');
  contactEvent(
    w,
    a,
    EVENTS.offered,
    `${a.name} offers passive body contact to ${listed} as contact ${id} at (${shown(a.position.x)}, ${shown(a.position.y)}). Each named person may join it on their own while their body touches a participant's; the offer itself does nothing.`,
    { ...contactSummary(w, record), mode: 'offer' },
    id,
  );
  return { complete: true, writes: [] };
}

function join(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const id = v7String(c.action.args.contact, 'contact');
  const record = contactRecord(w, id);
  if (!record || record.status === 'ended')
    throw nothing(`No open contact ${id}.`);
  if (!record.invited.includes(a.id))
    throw nothing(`Contact ${id} was not offered to you.`);
  const current = contactOf(w, a);
  if (current)
    throw nothing(
      current.contact === id
        ? `You already joined contact ${id}.`
        : 'You are already in another open contact: leave it first.',
    );
  const people = contactMembers(w, record).filter((o) => o.vitals.health > 0);
  if (people.length >= X.size)
    throw nothing(`Contact ${id} already has ${String(X.size)} participants.`);
  if (!people.some((o) => contactTouching(w, a, o)))
    throw nothing(
      `Your body does not touch a participant of contact ${id}: the gap must be at most 0.1 m. Nobody is moved; travel there first.`,
    );
  const why = unable(a);
  if (why) throw nothing(`No join: ${why}`);
  pay(c);
  const p = contactPersonOf(a);
  Object.assign(p, {
    contact: id,
    status: 'joined',
    joinedTick: w.tick,
    at: { x: a.position.x, y: a.position.y },
    block: 0,
    pending: null,
    stopReason: null,
  });
  contactEvent(
    w,
    a,
    EVENTS.joined,
    `${a.name} joined contact ${id} while touching ${people
      .filter((o) => contactTouching(w, a, o))
      .map((o) => o.name)
      .join(' and ')}. A trial round runs only when every participant pays it.`,
    {
      ...contactSummary(w, record),
      mode: 'join',
      joiner: a.id,
      position: { x: a.position.x, y: a.position.y },
    },
    id,
  );
  return { complete: true, writes: [] };
}

/** trial or continue: this person's own paid trial round. */
function trial(c: V7ActionContext, next: boolean): V7HandlerResult {
  const { world: w, actor: a } = c;
  const record = contactOf(w, a),
    p = contactPerson(a);
  if (!record || !p) throw nothing('You have not joined an open contact.');
  const named = c.action.args.contact;
  if (typeof named === 'string' && named && named !== record.contact)
    throw nothing(`You are in contact ${record.contact}, not ${named}.`);
  const people = contactMembers(w, record);
  if (people.length < 2)
    throw nothing('Nobody else has joined this contact yet.');
  const why = unable(a);
  if (why) throw nothing(`No trial round: ${why}`);
  if (!people.some((o) => contactTouching(w, a, o)))
    throw nothing('Your body touches no other participant now.');
  if (next) {
    if (p.block >= X.rounds)
      throw nothing(
        'Two trial rounds were used since your assessment: assess afresh, then trial.',
      );
    if (
      p.block !== 1 ||
      p.trialTick !== w.tick - 1 ||
      record.lastTrialTick !== w.tick - 1
    )
      throw nothing(
        'continue follows only directly after your first trial round when that round ran: assess afresh, then trial.',
      );
  } else if (
    p.assessedTick < w.tick - X.fresh ||
    p.assessedTick <= p.lastTrialTick
  )
    throw nothing(
      'A trial needs your own assessment within the last 5 rounds and after your last trial round.',
    );
  pay(c);
  Object.assign(p, {
    trialTick: w.tick,
    lastTrialTick: w.tick,
    block: next ? 2 : 1,
    bodyBefore: a.vitals.temperature,
    healthBefore: a.vitals.health,
    pending: null,
  });
  contactEvent(
    w,
    a,
    next ? EVENTS.continued : EVENTS.started,
    `${next ? 'Continued' : 'Started'} trial round ${String(p.block)} of ${String(X.rounds)} in contact ${record.contact} (0.2 energy), staying where you are. It runs only if every participant pays this round; its measurement follows this round's body update.`,
    {
      ...contactSummary(w, record),
      mode: next ? 'continue' : 'trial',
      actor: a.id,
      blockRound: p.block,
      paidEnergy: p.paidEnergy,
      touching: contactPairs(w, people).filter((x) => x.includes(a.id)),
    },
    record.contact,
  );
  return { complete: true, writes: [] };
}

function leave(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const record = contactOf(w, a),
    p = contactPerson(a);
  if (!record || !p) throw nothing('You are in no open contact to leave.');
  p.status = 'left';
  p.block = 0;
  contactEvent(
    w,
    a,
    EVENTS.left,
    `${a.name} left contact ${record.contact} (free). The contact ends; nothing is refunded.`,
    { ...contactSummary(w, record), mode: 'leave', actor: a.id },
    record.contact,
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'assess') return assess(c);
  if (mode === 'offer') return offer(c);
  if (mode === 'join') return join(c);
  if (mode === 'trial') return trial(c, false);
  if (mode === 'continue') return trial(c, true);
  if (mode === 'leave') return leave(c);
  throw nothing(`mode is one of ${MODES.join(', ')}.`);
}

export const LONG_EX27_CONTACT: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Passive thermal contact: independently agreed close body contact of up to three people without exertion; each touching partner shields 10% (at most 20%) of the outward heat loss of the existing body exchange, measured against the same round without contact.',
  reuse: {
    experiment:
      'foundation-forest@1 body exchange (forestPhysiology, shelterTemperature) and cave insulation, unchanged; place-thermal-insulation@1 (insulationLayerExchange stays the exchange this acts after, layersOn, measurement pattern, the health-20 collapse line); controlled-exertion@1 (assessment and trial pattern, its refusal below 7, exertionHeat stays after this); tend-small-warming-fire@1 (warmingFireExposure stays after this); probe (0.2 observation effort); continuous-v1 collision and sight; navigate and tell stay the separate travel and message interfaces; forest.rest is not used: no rest or recovery is executed',
    source:
      'forest-thermal.ts (shelterTemperature); long-ex27-insulation-physics.ts (layersOn, LAYER.collapse); long-ex27-exertion-physics.ts (EXERTION.cold, EXERTION_REVISION); continuous-base.ts (v7Spend, v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestClimate, forestEvent); continuous-geometry.ts (v7Distance, v7Visible, v7Interior); continuous-data.ts (v7Id, v7Json, v7String, v7RoundNumber); forest-environment.ts (forestPhysiology: two gated hook calls)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability is inherited. No existing body-contact, huddling or shared-warmth code was found to reuse. New: the contact and person records, the per-round checks, and the shielding of the outward loss and its measurement by hooks gated on this revision.',
  },
  abilities: [
    {
      id: ID,
      name: 'Passive thermal contact',
      function:
        'Agree with one or two people in view to stay in close body contact without exertion, so the surface your touching partners cover loses less heat to colder air; assessed first, bounded, and measured against the same round without contact.',
      equivalence: 'thermal:passive-body-contact:shielding:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          partners: { type: 'array', items: { type: 'string' } },
          contact: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. Each mode takes 1 round; each paid step costs 0.2 energy and needs 10.2, keeping a 10 reserve, and health at least 20. assess: your body, health, energy, the air and enclosure where you are, your inventory, people in view with the gap between your bodies, and whether your body is warmer than the air (only then is there an outward loss to shield); modelled, nothing measured. offer: partners, 1 or 2 people in view; opens a contact at your place with you as first participant; it does nothing by itself. join: contact, an offer naming you, while your body is within 0.1 m of a participant; at most 3 participants. trial: needs your own assess within the last 5 rounds and after your last trial round, 2+ participants and one touching you; trial round 1. continue: round 2, only in the next round and only if round 1 ran. leave: free, immediate. Nobody is moved; travel and messages are separate. Refusals cost nothing.',
      effects:
        "A trial round runs only when every participant independently paid trial or continue this round and touches another. Each touching participant shields 10% of your otherwise exposed surface, at most 20%: this round's outward loss to colder air (the existing exchange after enclosure and insulation layers) is cut by that share. If your body is not warmer than the air there is no outward loss: no thermal benefit, and inward warming is never reduced. No heat passes between bodies; nobody is a heat source; fire and exertion heat are untouched. Each person gets a measurement: body before, the same round without contact, actual after, net change, avoided loss, share, round and health change. Slower cooling is not warming. After 2 rounds a fresh assess and trial are needed. The contact ends on leave, death, health below 20, any participant moving, lost touch, energy below 10.2, or any participant's lower body temperature or health after a round. No rest, healing, item or reward; paid energy is not refunded.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The measurement event never carries a qualified flag: contact earns no milestone.
      practiceEvidence: EVENTS.measured,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation. The contact record keeps participants, joins, rounds, measurements and its stop; each person keeps their assessment, trial rounds and paid energy. A round runs only when all participants paid it; a stop condition ends the contact once.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  afterEnvironment(w) {
    contactSweep(w);
  },
  onDeath(w, a) {
    for (const c of contactRecords(w).filter(
      (c) =>
        c.status !== 'ended' && contactMembers(w, c).some((m) => m.id === a.id),
    ))
      contactEnd(w, c, [`${a.name} died`], ['death']);
  },
};
