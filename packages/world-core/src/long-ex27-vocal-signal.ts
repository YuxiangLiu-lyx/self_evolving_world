import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Id, v7RoundNumber, v7String } from './continuous-data.js';
import { expressionHear } from './expression.js';
import {
  VOCAL as V,
  VOCAL_BANDS as BANDS,
  VOCAL_EVENTS as EVENTS,
  VOCAL_ID as ID,
  VOCAL_KINDS as KINDS,
  VOCAL_MODEL as MODEL,
  VOCAL_PROVENANCE,
  VOCAL_RECEIVED as RECEIVED,
  VOCAL_REVISION as REVISION,
  VOCAL_SCHEMA as SCHEMA,
  VOCAL_STATE as STATE,
  vocalHearing,
  vocalNoHearer,
  vocalRanges,
  vocalSeconds,
  vocalWords,
} from './long-ex27-vocal-signal-physics.js';
import type { VocalBand } from './long-ex27-vocal-signal-physics.js';

/** ex27: audible vocal signal. One stationary, brief, unaided spoken call per invocation. The
 * handler checks everything before the 0.1 energy and starts the utterance at the start of the
 * round; this package's own round barrier (afterEnvironment, after every action and before the
 * body update) resolves the sound from the caller's actual place to each living person through
 * the acoustic model only, never through sight, and delivers a private heard event (the
 * foundation-expression@1 perception path) to those it reaches. The caller's record never names,
 * counts or places a listener. Nothing is rewarded. */

const HANDLER = `long.${ID}`;
const MODES = ['call', 'cancel'] as const;
const INTENTS = ['ordinary', 'urgent'] as const;
const INTENSITIES = Object.keys(BANDS) as VocalBand[];
const VOICE_RULE =
  "conversational speech: supported for every living person by the world's own speech rules (foundation-forest@1 message, foundation-expression@1 tell); no breath, airway or voice organ state is represented, so none is checked or claimed";
const MISSING_EFFORT =
  'unresolved: no represented breath or voice reserve establishes effort above conversational speech; unavailable until such a model exists';
const NOT_USED =
  'body temperature, satiety and hand-work lines do not gate a call: no represented rule ties them to voice';

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));

/** The caller's record of the current or last call. */
export interface VocalRecord extends V7Data {
  operation: string;
  executionId: string;
  actor: string;
  tick: number;
  phase: 'emitting' | 'completed' | 'interrupted';
  position: { x: number; y: number };
  text: string;
  words: number;
  characters: number;
  plannedSeconds: number;
  intent: string;
  intensity: string;
  energyCharged: number;
  emittedText: string | null;
  elapsedSeconds: number | null;
  reason: string | null;
  range: V7Data | null;
  reception: string | null;
}
export function vocalRecord(a: V7Actor): VocalRecord | null {
  const raw = a.extensionState[STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === ID
    ? (raw as VocalRecord)
    : null;
}

/** An opaque, deterministic execution ID: listeners who catch no words learn nothing of the
 * caller from it. */
function executionId(a: V7Actor, tick: number): string {
  let h = 2166136261;
  for (const ch of `${a.id}:${String(tick)}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `vocal-call-${String(tick)}-${h.toString(16)}`;
}

/** A caller-side event: private to the caller (no position, so sight never carries it). */
function own(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  visual: V7Data,
): void {
  w.events.push({
    id: v7Id(w, 'event'),
    tick: w.tick,
    actor: a.id,
    type,
    interface: ID,
    success: true,
    description,
    position: null,
    target: null,
    data: {
      schema: SCHEMA,
      kind: type,
      operation: ID,
      revision: REVISION,
      model: MODEL,
      actor: a.id,
      tick: w.tick,
      ...data,
      reward: 'none',
      visual: {
        component: ID,
        deliveryBadge: false,
        listenerMarkers: false,
        rangeOverlay: false,
        ...visual,
      },
    },
  });
}

/** Fresh capacity checks: known inability and unresolved support, each listed. */
function capacity(
  a: V7Actor,
  intensity: VocalBand | null,
): { checks: V7Data; failed: string[] } {
  const alive = a.vitals.health > 0;
  const effort =
    intensity === null
      ? 'unknown intensity'
      : intensity === 'conversational'
        ? VOICE_RULE
        : `${intensity}: ${MISSING_EFFORT}`;
  return {
    checks: {
      alive,
      acting:
        'yes: the world runs only a living person’s own chosen action; no unconscious state is represented',
      voice: effort,
      notUsed: NOT_USED,
    },
    failed: [
      ...(alive ? [] : ['alive (known inability)']),
      ...(intensity !== null && intensity !== 'conversational'
        ? [`${intensity} voice ${MISSING_EFFORT}`]
        : []),
    ],
  };
}

function refuse(
  c: V7ActionContext,
  failed: string[],
  extra: V7Data,
): V7HandlerResult {
  own(
    c.world,
    c.actor,
    EVENTS.attempt,
    `Call refused before any cost: ${failed.join('; ')}. Nothing was spent and no sound was made.`,
    {
      status: 'refused',
      failedChecks: failed,
      paidEnergy: 0,
      emittedText: '',
      ...extra,
    },
    { state: 'refused', animate: false, speechBubble: false },
  );
  return { complete: true, writes: [] };
}

function call(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  // forest.message's payload check on the text (base.message): a missing text is not accepted.
  const text = v7String(action.args.text, 'message');
  const rawIntent = action.args.intent ?? 'ordinary',
    intent = INTENTS.find((x) => x === rawIntent) ?? null,
    rawIntensity = action.args.intensity ?? 'conversational',
    intensity = INTENSITIES.find((x) => x === rawIntensity) ?? null;
  const words = vocalWords(text),
    characters = text.length,
    plannedSeconds = vocalSeconds(words),
    cap = capacity(a, intensity);
  const failed = [
    ...(intent === null ? ['intent: ordinary or urgent'] : []),
    ...(intensity === null
      ? ['intensity: conversational, raised or loud']
      : []),
    ...(characters > V.characters || words > V.words
      ? [
          `one brief call: at most ${String(V.characters)} characters and ${String(V.words)} words (${String(V.seconds)} s); this text has ${String(characters)} characters and ${String(words)} words, and nothing is cut`,
        ]
      : []),
    ...cap.failed,
    ...(a.vitals.energy - V.energy < V.reserve - 1e-9
      ? [
          `energy: a call needs ${String(V.energy)} while keeping ${String(V.reserve)} (now ${shown(a.vitals.energy)})`,
        ]
      : []),
  ];
  const id = executionId(a, w.tick);
  if (failed.length)
    return refuse(c, failed, {
      executionId: id,
      capacity: cap.checks,
      words,
      characters,
      plannedSeconds,
    });
  v7Spend(a, V.energy);
  a.vitals.energy = round(a.vitals.energy);
  const band = intensity ?? 'conversational';
  const record: VocalRecord = {
    operation: ID,
    executionId: id,
    actor: a.id,
    tick: w.tick,
    phase: 'emitting',
    position: { ...a.position },
    text,
    words,
    characters,
    plannedSeconds,
    intent: intent ?? 'ordinary',
    intensity: band,
    energyCharged: V.energy,
    emittedText: null,
    elapsedSeconds: null,
    reason: null,
    range: null,
    reception: null,
  };
  a.extensionState[STATE] = record;
  own(
    w,
    a,
    EVENTS.attempt,
    `Calling out now in a ${band} voice${intent === 'urgent' ? ', urgently' : ''} (${String(words)} words, about ${String(plannedSeconds)} s, ${String(V.energy)} energy spent): "${text}" Where the sound reaches is resolved at the end of this round.`,
    {
      status: 'emitting',
      executionId: id,
      phase: 'emitting',
      intent,
      intensityBand: band,
      source: [...BANDS[band]],
      interval: { tick: w.tick, fromSecond: 0, toSecond: plannedSeconds },
      words,
      characters,
      plannedSeconds,
      paidEnergy: V.energy,
      capacity: cap.checks,
    },
    { state: 'speaking', animate: true, speechBubble: false },
  );
  return { complete: true, writes: [] };
}

function cancel(c: V7ActionContext): V7HandlerResult {
  const j = vocalRecord(c.actor);
  own(
    c.world,
    c.actor,
    EVENTS.attempt,
    'Cancel: no call is pending. A call is produced and resolved within its own round, so nothing waits to be cancelled; nothing was spent, nothing is refunded and nothing resumes.',
    {
      status: 'nothing-pending',
      executionId: j?.executionId ?? null,
      lastPhase: j?.phase ?? null,
      paidEnergy: 0,
      emittedText: '',
    },
    { state: 'idle', animate: false, speechBubble: false },
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'call') return call(c);
  if (mode === 'cancel') return cancel(c);
  throw new Error('mode is call or cancel.');
}

/** Listener-side delivery through the heard path, once per call and listener. */
function deliver(w: V7World, speaker: V7Actor, j: VocalRecord): void {
  const band = j.intensity as VocalBand;
  for (const listener of w.actors) {
    if (listener.id === speaker.id || listener.vitals.health <= 0) continue;
    const got = listener.extensionState[RECEIVED];
    const received = Array.isArray(got)
      ? got.filter((x): x is string => typeof x === 'string')
      : [];
    if (received.includes(j.executionId)) continue;
    const { hearing } = vocalHearing(w, band, j.position, listener);
    if (hearing !== 'intelligible' && hearing !== 'detected') continue;
    const words = hearing === 'intelligible';
    const base: V7Data = {
      schema: SCHEMA,
      kind: words ? KINDS.reception : KINDS.detection,
      operation: ID,
      revision: REVISION,
      model: MODEL,
      executionId: j.executionId,
      source: { executionId: j.executionId, tick: j.tick },
      interval: { tick: j.tick, fromSecond: 0, toSecond: j.plannedSeconds },
      status: 'completed',
      intensityBand: band,
      contentRef: words ? j.executionId : null,
      reward: 'none',
      visual: {
        component: ID,
        state: words ? 'words-heard' : 'voice-heard',
        private: true,
        animate: false,
        marker: false,
      },
    };
    expressionHear(
      w,
      listener,
      words
        ? `${speaker.name} called out${j.intent === 'urgent' ? ' urgently' : ''}: "${j.text}"`
        : 'You heard a voice calling, too faint to make out any words or who it was.',
      words
        ? {
            ...base,
            from: speaker.id,
            text: j.text,
            intent: j.intent,
          }
        : { ...base, from: null, text: '', words: 'not intelligible' },
    );
    listener.extensionState[RECEIVED] = [...received, j.executionId].slice(
      -V.keepReceived,
    );
  }
}

/** The round barrier: after every action and the environment, before the body update. */
function barrier(w: V7World): void {
  for (const a of w.actors) {
    const j = vocalRecord(a);
    if (j?.phase !== 'emitting' || j.tick !== w.tick) continue;
    const dead = a.vitals.health <= 0,
      injured = w.events.some(
        (e) => e.type === 'injured' && e.actor === a.id && e.tick === w.tick,
      );
    if (dead || injured) {
      j.phase = 'interrupted';
      j.emittedText = '';
      j.elapsedSeconds = null;
      j.reason = dead
        ? 'death during this round'
        : 'an injury during this round';
      j.reception = 'nothing delivered';
      own(
        w,
        a,
        EVENTS.interrupted,
        `Call interrupted by ${j.reason}: when it struck within the round is not represented, so no part of the words is established as spoken. The call is incomplete, nothing was delivered, the ${String(j.energyCharged)} energy is kept spent, and nothing resumes.`,
        {
          status: 'interrupted',
          executionId: j.executionId,
          phase: 'interrupted',
          cause: dead ? 'death' : 'injury',
          intensityBand: j.intensity,
          interval: { tick: j.tick, fromSecond: 0, toSecond: null },
          emittedText: '',
          elapsedSeconds: null,
          paidEnergy: j.energyCharged,
        },
        { state: 'interrupted', animate: false, speechBubble: false },
      );
      continue;
    }
    const band = j.intensity as VocalBand;
    const range = vocalRanges(w, band, j.position);
    const limit =
      typeof range.nothingBeyond === 'number' ? range.nothingBeyond : null;
    deliver(w, a, j);
    const none = vocalNoHearer(w, a, limit);
    j.phase = 'completed';
    j.emittedText = j.text;
    j.elapsedSeconds = j.plannedSeconds;
    j.range = range;
    j.reception = none
      ? 'no eligible hearer: you see nobody within the farthest distance any of it could reach'
      : 'unconfirmed: no response observed (that does not mean nobody heard)';
    const wordsWithin = Number(range.wordsWithin),
      voiceWithin = Number(range.voiceWithin);
    own(
      w,
      a,
      EVENTS.emitted,
      `Call completed: ${String(j.words)} words in about ${String(j.plannedSeconds)} s, ${String(j.energyCharged)} energy. Over open ground here, by conservative bounds, ${wordsWithin > 0 ? `the words carry about ${String(wordsWithin)} m` : 'the words are not established as understandable at any distance'} and ${voiceWithin > 0 ? `a voice about ${String(voiceWithin)} m` : 'not even a voice is established'}; ${limit === null ? 'reach beyond that is unresolved' : `beyond ${String(limit)} m nothing reaches, and between is unresolved`}. Walls block except through openings. Reception ${j.reception}.`,
      {
        status: 'completed',
        executionId: j.executionId,
        phase: 'completed',
        intent: j.intent,
        intensityBand: band,
        interval: { tick: j.tick, fromSecond: 0, toSecond: j.plannedSeconds },
        contentRef: j.executionId,
        emittedText: j.text,
        elapsedSeconds: j.plannedSeconds,
        paidEnergy: j.energyCharged,
        range,
        reception: j.reception,
        responsesObserved: [],
        provenance: { ...VOCAL_PROVENANCE },
      },
      { state: 'spoken', animate: true, speechBubble: true },
    );
  }
}

export const LONG_EX27_VOCAL_SIGNAL: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Audible vocal signal: one brief, stationary spoken call whose sound is resolved from the caller’s actual place through a bounded voice and conservative audibility model, and heard only by people it reaches.',
  reuse: {
    experiment:
      'message@foundation-forest@1 (handler forest.message, equivalence base:message:1) examined: its text check reused, its visible-recipient gate never used; foundation-expression@1 heard delivery (private heard event and bounded heard list, as vocal-music@1 uses it; tell’s 240-character bound), never its vision-radius hearer list; foundation-forest@1 climate (rain, wind, enclosure); the kernel’s afterEnvironment round barrier',
    source:
      'continuous-data.ts (v7String as base.message uses it, v7Id, v7RoundNumber); expression.ts (expressionHear, EXPRESSION_LIMITS); continuous-base.ts (v7Spend, v7ObjectSchema); continuous-observation.ts (v7Observe, the caller’s own sight only); continuous-geometry.ts (v7Distance, v7Walls, v7SegmentClear, v7SegmentDistance, v7ShapeDistance); forest-climate.ts (forestClimate; the forestEvent layout without a position); open-foundation.ts openRemember is not called: a call writes no knowledge and no information event',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the capacity checks, vocal-acoustics@1 and its per-listener resolution, the call record and the private delivery.',
  },
  abilities: [
    {
      id: ID,
      name: 'Audible vocal signal',
      function:
        'One brief, stationary spoken call in your own voice, heard only by people its sound actually reaches.',
      equivalence: 'voice:audible-signal:brief-call:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          text: { type: 'string', maxLength: V.characters },
          intent: { type: 'string', enum: [...INTENTS] },
          intensity: { type: 'string', enum: [...INTENSITIES] },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study: 1 round. call: one round, one utterance of text (at most 240 characters and 40 words, at 2 words a second at most 20 s; nothing is cut), 0.1 energy keeping 10; no materials, food, equipment or movement. Checked before any cost: text, intent, intensity, alive, energy. Voice: conversational speech is supported for every living person (the world’s own speech rules); no breath or voice organ state is represented, so none is claimed. raised and loud are unresolved (no represented reserve above conversational) and refused for free. Body temperature and satiety do not gate a call. A refused call spends nothing. cancel: free; a call never waits, so nothing is pending.',
      effects:
        'The words start with the round and are resolved at its end, before the body update. Model vocal-acoustics@1: conversational source 54-60 dB(A) at 1 m, spherical spreading from your place, 0-2 dB plus air loss up to 0.005 dB/m, enclosure walls block except through an opening (diffraction loss), solids 0-6 dB each; noise from ambient, rain and wind where each person is; unknown hearing 0-25 dB. By the conservative bounds a person gets your words when speech is at least the noise (and 40 dB), only a voice when within 10 dB below it; anyone less certain gets nothing, nothing beyond 50 m. Sight is never used. Each listener gets one private heard event and decides alone. Your report: status, words, seconds, energy, conservative ranges and reception unconfirmed (never who heard); no eligible hearer only when your own sight covers the whole reach. Death or injury that round interrupts: incomplete, nothing delivered. No food, warmth, healing, rescue or reward; nothing continues.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The attempt event never carries a qualified flag: a call earns no milestone.
      practiceEvidence: EVENTS.attempt,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per call: checks, then the utterance, resolved at the round barrier. Another call is a new action with fresh checks; nothing resumes or repeats.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  afterEnvironment: barrier,
};
