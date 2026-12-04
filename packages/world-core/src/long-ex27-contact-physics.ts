import type {
  V7Actor,
  V7Data,
  V7Json,
  V7Vital,
  V7World,
} from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { v7Distance, v7Interior, v7Visible } from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { LAYER } from './long-ex27-insulation-physics.js';

/** ex27: passive thermal contact. The constants, the person and contact records, the per-round
 * checks and the two physiology hooks. contactShielding is read by the ordinary body update
 * (forestPhysiology) after this round's exchange with the air, enclosure and insulation and before
 * any added heat; contactAfterPhysiology settles the measurement at the end of the same update.
 * Both return or do nothing unless this revision is installed and the person paid a trial round
 * of a contact this round. */
export const CONTACT_ID = 'passive-thermal-contact';
export const CONTACT_REVISION = `${CONTACT_ID}@1`;
/** The person's own record: current or last contact, assessment, trial rounds, measurements. */
export const CONTACT_STATE = `long:work:${CONTACT_ID}`;
/** World-state key of one contact record. */
export const contactKey = (id: string) => `long:${CONTACT_ID}:${id}`;
export const CONTACT = {
  /** World Agent specification: every paid step (assess, offer, join, a trial round) costs 0.2
   * energy, the probe observation effort, and must keep a 10-energy reserve. */
  step: 0.2,
  reserve: 10,
  /** Bodies touch or nearly touch when the gap between their discs is at most 0.1 m. */
  gap: 0.1,
  /** Explicit conservative simulation coefficient, not an anatomical measurement: each touching
   * participant shields 10% of the otherwise exposed surface; at most two count (20%). */
  shield: 0.1,
  partners: 2,
  /** Participants of one contact, the offering person included. */
  size: 3,
  /** Trial rounds per assessment: trial, then at most one continue in the next round. */
  rounds: 2,
  /** An assessment is fresh for 5 rounds and only until your next trial round. */
  fresh: 5,
  /** Below this health a body has collapsed and cannot act deliberately (the ex25 unsafe-effort
   * line, LAYER.collapse). */
  collapse: LAYER.collapse,
  /** forestPhysiology thermal damage: 0.18 health per degree below 7 or above 34 a round. */
  cold: 7,
  hot: 34,
  damage: 0.18,
  /** A temperature difference smaller than this is reported as no resolved difference. */
  resolution: 0.0005,
  /** Rounds of measurements kept on a contact record. */
  kept: 6,
} as const;
export const CONTACT_EVENTS = {
  assessed: `${CONTACT_ID}-assessed`,
  offered: `${CONTACT_ID}-offered`,
  joined: `${CONTACT_ID}-joined`,
  started: `${CONTACT_ID}-started`,
  continued: `${CONTACT_ID}-continued`,
  measured: `${CONTACT_ID}-measured`,
  interrupted: `${CONTACT_ID}-interrupted`,
  paused: `${CONTACT_ID}-paused`,
  ended: `${CONTACT_ID}-ended`,
  left: `${CONTACT_ID}-left`,
} as const;
export const CONTACT_UNIT =
  "body temperature in degrees of this world's scale (comfortable about 22; damage below 7 or above 34)";

/** The person's record. status: none, joined, left (by leave) or ended (the contact ended). */
export interface ContactPerson extends V7Data {
  operation: string;
  contact: string | null;
  status: string;
  joinedTick: number;
  at: V7Data | null;
  assessedTick: number;
  trialTick: number;
  block: number;
  lastTrialTick: number;
  bodyBefore: number;
  healthBefore: number;
  paidEnergy: number;
  rounds: number;
  pending: V7Data | null;
  lastMeasurement: V7Data | null;
  stopReason: string | null;
}
/** One contact. status: offered, joined, active (a trial round is running), paused or ended. */
export interface ContactRecord extends V7Data {
  operation: string;
  contact: string;
  offeredBy: string;
  offeredTick: number;
  invited: string[];
  position: V7Data;
  participants: string[];
  joins: V7Data[];
  status: string;
  rounds: number;
  lastTrialTick: number;
  pendingTick: number;
  measurements: V7Data[];
  stop: V7Data | null;
}

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;
const isData = (v: V7Json | undefined): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: V7Json | undefined) => (typeof v === 'number' ? v : 0);

export function contactPerson(a: V7Actor): ContactPerson | null {
  const raw = a.extensionState[CONTACT_STATE];
  return isData(raw) && raw.operation === CONTACT_ID
    ? (raw as ContactPerson)
    : null;
}
/** The person's record, created empty when absent. */
export function contactPersonOf(a: V7Actor): ContactPerson {
  const existing = contactPerson(a);
  if (existing) return existing;
  const p: ContactPerson = {
    operation: CONTACT_ID,
    contact: null,
    status: 'none',
    joinedTick: -1,
    at: null,
    assessedTick: -1,
    trialTick: -1,
    block: 0,
    lastTrialTick: -1,
    bodyBefore: 0,
    healthBefore: 0,
    paidEnergy: 0,
    rounds: 0,
    pending: null,
    lastMeasurement: null,
    stopReason: null,
  };
  a.extensionState[CONTACT_STATE] = p;
  return p;
}
export function contactRecord(
  w: V7World,
  id: string | null,
): ContactRecord | null {
  if (!id) return null;
  const raw = w.state[contactKey(id)];
  return isData(raw) && raw.operation === CONTACT_ID
    ? (raw as ContactRecord)
    : null;
}
export const contactRecords = (w: V7World): ContactRecord[] =>
  Object.entries(w.state)
    .filter(([k, v]) => k.startsWith(`long:${CONTACT_ID}:`) && isData(v))
    .map(([, v]) => v as ContactRecord)
    .filter((c) => c.operation === CONTACT_ID);
export const contactOpen = (c: ContactRecord | null): c is ContactRecord =>
  !!c && c.status !== 'ended';
/** People whose own record says they joined this contact and have not left it. */
export const contactMembers = (w: V7World, c: ContactRecord): V7Actor[] =>
  w.actors.filter((a) => {
    const p = contactPerson(a);
    return p?.contact === c.contact && p.status === 'joined';
  });
/** The open contact this person has joined, or null. */
export function contactOf(w: V7World, a: V7Actor): ContactRecord | null {
  const p = contactPerson(a);
  if (p?.status !== 'joined') return null;
  const c = contactRecord(w, p.contact);
  return contactOpen(c) ? c : null;
}
/** Gap between two body discs (m). */
export const contactGap = (a: V7Actor, b: V7Actor) =>
  round(v7Distance(a.position, b.position) - a.radius - b.radius);
/** Bodies touch or nearly touch: gap at most 0.1 m and no wall between them. */
export const contactTouching = (w: V7World, a: V7Actor, b: V7Actor) =>
  a.id !== b.id &&
  contactGap(a, b) <= CONTACT.gap + 1e-9 &&
  v7Visible(w, a.position, b.position);
/** Pairs of the given people whose bodies touch now. */
export function contactPairs(w: V7World, people: V7Actor[]): string[][] {
  const pairs: string[][] = [];
  people.forEach((a, i) => {
    for (const b of people.slice(i + 1))
      if (contactTouching(w, a, b)) pairs.push([a.id, b.id]);
  });
  return pairs;
}
const moved = (a: V7Actor, p: ContactPerson) =>
  !p.at || v7Distance(a.position, { x: num(p.at.x), y: num(p.at.y) }) > 1e-6;
/** Thermal damage of forestPhysiology for a body temperature. */
const damage = (t: number) =>
  Math.max(0, CONTACT.cold - t, t - CONTACT.hot) * CONTACT.damage;

/** Contact metadata for events and viewers, from the records and actual positions only. */
export function contactSummary(w: V7World, c: ContactRecord): V7Data {
  const people = contactMembers(w, c),
    pairs = c.status === 'ended' ? [] : contactPairs(w, people),
    stop = c.stop;
  return {
    operation: CONTACT_ID,
    contact: c.contact,
    status: c.status,
    offeredBy: c.offeredBy,
    invited: c.invited,
    participants: people.map((a) => a.id),
    positions: people.map((a) => ({
      id: a.id,
      x: a.position.x,
      y: a.position.y,
    })),
    pairs,
    rounds: c.rounds,
    lastTrialTick: c.lastTrialTick,
    stopReason: stop ? (stop.reason ?? null) : null,
    visual: {
      component: CONTACT_ID,
      contact: c.contact,
      state:
        c.status === 'ended'
          ? Array.isArray(stop?.causes) &&
            stop.causes.some((x) => x === 'worsening' || x === 'accounting')
            ? 'failed'
            : 'ended'
          : c.status,
      // Contact is drawn only between independently joined people whose bodies touch now.
      pairs,
      active: c.status === 'active',
      progress: { rounds: c.rounds, perAssessment: CONTACT.rounds },
      stopReason: stop ? (stop.reason ?? null) : null,
    },
  };
}
export function contactEvent(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  target: string,
): void {
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = CONTACT_ID;
}

/** Ends an open contact once: every involved person's record ends with it; completed
 * measurements stay and nothing is refunded. */
export function contactEnd(
  w: V7World,
  c: ContactRecord,
  reasons: string[],
  causes: string[],
): void {
  if (c.status === 'ended') return;
  const involved = w.actors.filter((a) => {
    const p = contactPerson(a);
    return (
      p?.contact === c.contact && (p.status === 'joined' || p.status === 'left')
    );
  });
  const last = contactSummary(w, c),
    reason = reasons.join('; ');
  c.status = 'ended';
  c.pendingTick = -1;
  c.stop = { tick: w.tick, reason, causes };
  for (const a of involved) {
    const p = contactPerson(a);
    if (!p) continue;
    if (p.status === 'joined') p.status = 'ended';
    p.stopReason = reason;
    p.block = 0;
    p.pending = null;
  }
  const data = {
    ...contactSummary(w, c),
    participantsBefore: last.participants ?? [],
    causes,
  };
  for (const a of involved)
    contactEvent(
      w,
      a,
      CONTACT_EVENTS.ended,
      `Contact ${c.contact} ended: ${reason}. Nothing continues after it; completed measurements stay and paid energy is not refunded.`,
      data,
      c.contact,
    );
}

/** The per-round check after the environment and before the body update: leave, death,
 * collapse, movement, lost touch, energy below the reserve and a trial round without a complete
 * measurement end the contact; otherwise its participants and joins are brought up to date. */
export function contactSweep(w: V7World): void {
  for (const c of contactRecords(w).filter(contactOpen)) {
    const people = contactMembers(w, c),
      reasons: string[] = [],
      causes: string[] = [];
    const add = (cause: string, text: string) => {
      if (!causes.includes(cause)) causes.push(cause);
      reasons.push(text);
    };
    for (const a of w.actors) {
      const p = contactPerson(a);
      if (p?.contact === c.contact && p.status === 'left')
        add('leave', `${a.name} left`);
    }
    for (const a of people) {
      const p = contactPerson(a);
      if (!p) continue;
      if (a.vitals.health <= 0) add('death', `${a.name} is not alive`);
      else if (a.vitals.health < CONTACT.collapse)
        add(
          'inability',
          `${a.name}'s health is below 20, where a body has collapsed and cannot act`,
        );
      if (moved(a, p))
        add('movement', `${a.name} moved from where they joined`);
      if (people.length > 1 && !people.some((b) => contactTouching(w, a, b)))
        add('lost touch', `${a.name} no longer touches another participant`);
      if (
        p.trialTick !== w.tick &&
        a.vitals.energy < CONTACT.reserve + CONTACT.step - 1e-9
      )
        add(
          'reserve',
          `${a.name}'s energy is below 10.2, so no further paid round keeps the 10 reserve`,
        );
    }
    if (c.pendingTick >= 0 && c.pendingTick < w.tick)
      add('accounting', 'the last trial round has no complete measurement');
    if (!people.length && !causes.includes('leave'))
      add('leave', 'no participant remains');
    if (reasons.length) {
      contactEnd(w, c, reasons, causes);
      continue;
    }
    for (const a of people)
      if (!c.participants.includes(a.id)) {
        const p = contactPerson(a);
        c.participants.push(a.id);
        c.joins.push({
          person: a.id,
          tick: p?.joinedTick ?? w.tick,
          position: { x: a.position.x, y: a.position.y },
        });
      }
    if (c.status === 'offered' && people.length > 1) c.status = 'joined';
  }
}

/** Physiology hook, after this round's exchange with the air, enclosure and insulation and
 * before fire or exertion heat. Returns its input unchanged unless this revision is installed and
 * the person paid a trial round of an open contact this round. The round runs only when every
 * participant paid it; then each touching participant (at most two) shields 10% of this round's
 * outward loss, the part of the exchange by which the body cools toward colder air. Inward gain
 * is never changed and no heat is added. */
export function contactShielding(
  w: V7World,
  a: V7Actor,
  before: number,
  temperature: number,
): number {
  if (!w.revisions.includes(CONTACT_REVISION)) return temperature;
  const p = contactPerson(a);
  if (p?.status !== 'joined' || p.trialTick !== w.tick) return temperature;
  const c = contactRecord(w, p.contact);
  if (!contactOpen(c)) return temperature;
  const people = contactMembers(w, c),
    missing = people.filter(
      (m) => m.vitals.health <= 0 || contactPerson(m)?.trialTick !== w.tick,
    ),
    ran = people.length > 1 && !missing.length,
    partners = ran ? people.filter((m) => contactTouching(w, a, m)) : [],
    fraction = round(
      CONTACT.shield * Math.min(CONTACT.partners, partners.length),
    ),
    loss = round(Math.max(0, before - temperature)),
    avoided = round(loss * fraction),
    result = round(temperature + avoided);
  p.pending = {
    tick: w.tick,
    ran,
    missing: missing.map((m) => m.name),
    bodyBefore: before,
    withoutContact: temperature,
    shielded: result,
    outwardLoss: loss,
    avoided,
    fraction,
    partners: partners.map((m) => m.id),
  };
  c.pendingTick = w.tick;
  if (ran) c.status = 'active';
  return result;
}

/** Settles this round's contact measurement at the end of the same body update, with the final
 * body temperature and health; the contact round closes once every participant who paid it is
 * settled. Does nothing unless this revision is installed and contactShielding acted on this
 * person this round. */
export function contactAfterPhysiology(
  w: V7World,
  a: V7Actor,
  before: V7Vital,
): void {
  if (!w.revisions.includes(CONTACT_REVISION)) return;
  const p = contactPerson(a),
    m = p?.pending;
  if (!p || !m || m.tick !== w.tick) return;
  p.pending = null;
  const c = contactRecord(w, p.contact);
  if (!c) return;
  const ran = m.ran === true,
    fraction = num(m.fraction),
    avoided = num(m.avoided),
    loss = num(m.outwardLoss),
    after = a.vitals.temperature,
    without = round(after - avoided),
    net = round(after - before.temperature),
    alone = round(without - before.temperature),
    healthChange = round(a.vitals.health - before.health),
    avoidedInjury = round(damage(without) - damage(after)),
    resolved = (x: number) => Math.abs(x) > CONTACT.resolution,
    climate = forestClimate(w, a.position),
    enclosure =
      w.objects.find(
        (o) => v7Interior(a.position, o.spatial) && o.data.insulation,
      ) ?? null,
    outward = loss > 0;
  const result = !ran
    ? 'no trial round: not every participant paid this round'
    : !outward
      ? 'no thermal benefit: your body was not warmer than the air, so there was no outward loss to shield'
      : !resolved(avoided)
        ? 'no resolved difference'
        : resolved(net) && net < 0
          ? 'reduced loss, still cooling'
          : 'reduced loss, no net cooling';
  const state = !ran
    ? 'paused'
    : resolved(avoided)
      ? resolved(net) && net > 0
        ? 'measured-warming'
        : 'reduced-loss'
      : resolved(net) && net < 0
        ? 'cooling'
        : 'no-benefit';
  const partners = Array.isArray(m.partners) ? m.partners : [];
  const measurement: V7Data = {
    tick: w.tick,
    contact: c.contact,
    unit: CONTACT_UNIT,
    ran,
    round: ran ? c.rounds + 1 : null,
    blockRound: p.block,
    bodyBefore: before.temperature,
    withoutContactAfter: without,
    after,
    netChange: net,
    changeWithoutContact: alone,
    exchangeWithoutContact: num(m.withoutContact),
    exchangeWithContact: num(m.shielded),
    laterHeat: round(after - num(m.shielded)),
    outwardLoss: loss,
    avoidedLoss: avoided,
    fraction,
    touching: partners,
    healthBefore: before.health,
    healthAfter: a.vitals.health,
    healthChange,
    avoidedInjury,
    air: climate.temperature,
    enclosure: enclosure?.id ?? null,
    joules:
      'unavailable: the engine has no body heat capacity; values are body-temperature degrees',
    result,
    provenance:
      "exchangeWithoutContact is this round's exchange with air, enclosure and insulation; the shielding cuts only its outward loss (exchangeWithContact); laterHeat (fire, exertion) is added after it and is the same with or without contact, so withoutContactAfter = after - avoidedLoss. Modelled in the thermal engine; no heat passes between bodies.",
    visual: {
      component: CONTACT_ID,
      contact: c.contact,
      state,
      participants: c.participants,
      pairs: ran ? contactPairs(w, contactMembers(w, c)) : [],
      fraction,
      progress: { round: ran ? c.rounds + 1 : null, blockRound: p.block },
      temperature: { before: before.temperature, without, after },
      result,
    },
  };
  p.lastMeasurement = measurement;
  if (ran) p.rounds += 1;
  if (ran) {
    const question = [
        String(Math.round(fraction * 100)),
        outward ? 'body warmer than air' : 'body not warmer than air',
        enclosure ? 'enclosed' : 'open',
      ].join(':'),
      key = `${CONTACT_ID}:measured:${question}`,
      knowledge = (a.memory.knowledge ??= {}),
      newInformation = !(key in knowledge);
    contactEvent(
      w,
      a,
      CONTACT_EVENTS.measured,
      `Trial round ${String(c.rounds + 1)}: ${String(partners.length)} touching participant(s) shield ${String(Math.round(fraction * 100))}% of your exposed surface. Body ${fixed(before.temperature)} to ${fixed(after)} (${signed(net)}); the same round without contact gives ${fixed(without)} (${signed(alone)}). Avoided loss ${fixed(avoided)} of ${fixed(loss)}: ${result}. Health ${signed(healthChange)}.`,
      {
        operation: CONTACT_ID,
        actor: a.id,
        measurement,
        question,
        newInformation,
        reward: 'none: no authorized experience mapping for this operation',
      },
      c.contact,
    );
    knowledge[key] = {
      key,
      subject: CONTACT_ID,
      property: 'measured effect of passive body contact on body temperature',
      value: {
        net,
        withoutContact: alone,
        avoided,
        fraction,
        result,
        air: climate.temperature,
      },
      method:
        'same-round body update with and without the contact shielding (thermal engine)',
      condition: question,
      evidence: w.events.at(-1)?.id ?? '',
      tick: w.tick,
      verified: false,
    };
  } else
    contactEvent(
      w,
      a,
      CONTACT_EVENTS.interrupted,
      `No trial round: ${(Array.isArray(m.missing) ? m.missing : []).map((x) => (typeof x === 'string' ? x : '')).join(', ')} did not pay this round, and a round runs only when every participant does. Nothing was shielded; your 0.2 energy is not refunded. Assess afresh and trial to resume.`,
      { operation: CONTACT_ID, actor: a.id, measurement },
      c.contact,
    );
  contactClose(w, c);
}

/** Closes the contact round once every participant who paid it is settled: a run round counts;
 * any participant's lower body temperature or health, or energy below 10.2, ends the contact;
 * otherwise it pauses until participants continue or assess afresh. */
function contactClose(w: V7World, c: ContactRecord): void {
  if (c.status === 'ended' || c.pendingTick !== w.tick) return;
  const people = contactMembers(w, c),
    due = people.filter((a) => contactPerson(a)?.trialTick === w.tick),
    records = due.map((a) => contactPerson(a)?.lastMeasurement ?? null);
  if (records.some((r) => r?.tick !== w.tick)) return;
  c.pendingTick = -1;
  const ran = records.some((r) => r?.ran === true);
  if (ran) {
    c.rounds += 1;
    c.lastTrialTick = w.tick;
    c.measurements = [
      ...c.measurements,
      {
        tick: w.tick,
        round: c.rounds,
        people: due.map((a, i) => ({
          person: a.id,
          fraction: records[i]?.fraction ?? 0,
          avoidedLoss: records[i]?.avoidedLoss ?? 0,
          netChange: records[i]?.netChange ?? 0,
          healthChange: records[i]?.healthChange ?? 0,
        })),
      },
    ].slice(-CONTACT.kept);
    const worse = due.filter((_, i) => {
        const r = records[i];
        return (
          num(r?.netChange) < -CONTACT.resolution ||
          num(r?.healthChange) < -1e-9
        );
      }),
      low = people.filter(
        (a) => a.vitals.energy < CONTACT.reserve + CONTACT.step - 1e-9,
      );
    if (worse.length || low.length) {
      contactEnd(
        w,
        c,
        [
          ...(worse.length
            ? [
                `body temperature or health of ${worse.map((a) => a.name).join(', ')} fell during the trial round: present means are insufficient for safe rewarming; a verified heat source or dry insulation is needed`,
              ]
            : []),
          ...(low.length
            ? [
                `energy of ${low.map((a) => a.name).join(', ')} is below 10.2, so no further paid round keeps the 10 reserve`,
              ]
            : []),
        ],
        [
          ...(worse.length ? ['worsening'] : []),
          ...(low.length ? ['reserve'] : []),
        ],
      );
      return;
    }
  }
  c.status = 'paused';
  const data = contactSummary(w, c);
  for (const a of people)
    contactEvent(
      w,
      a,
      CONTACT_EVENTS.paused,
      ran
        ? `Contact ${c.contact} paused after trial round ${String(c.rounds)}. Each participant may continue in the next round if it was their first round since assessing; otherwise assess afresh and trial. Nothing continues by itself.`
        : `Contact ${c.contact} paused: the round did not run. Assess afresh and trial to resume; nothing continues by itself.`,
      data,
      c.contact,
    );
}
