import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CINEMA_VERSION } from '../apps/viewer/src/continuous-cinema-data.js';
import type {
  CinemaBeat,
  CinemaCamera,
  CinemaData,
  CinemaGoal,
  CinemaShot,
  CinemaSource,
  CinemaTalk,
} from '../apps/viewer/src/continuous-cinema-data.js';
import type { GrowthEntry } from '../apps/viewer/src/observatory-presentation.js';
import {
  actorRoundCost,
  archiveFacts,
  runStatistics,
} from './cinema-statistics.js';
import type { RunFacts } from './cinema-statistics.js';

/** Authored cinema shots; every text is resolved against the archives at build time. */
export const CINEMA_SOURCE = 'docs/presentation/cinema.json';
/** Beats further apart than this many rounds start with a hard cut. */
const CUT_GAP = 40;

interface CinemaEvent {
  id: string;
  tick: number;
  actor: string | null;
  type: string;
  success: boolean;
  description: string;
  data: Record<string, unknown>;
}
/** What the resolver needs of one published run. */
export interface CinemaRun {
  directory: string;
  events: Map<number, CinemaEvent[]>;
  starts: Map<number, Record<string, number>>;
  /** Accepted ordinary calls as `[actor, decision tick, id]`. */
  calls: [string, number, string][];
  growth: GrowthEntry[];
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown): string =>
  typeof value === 'string' ? value : '';
const read = (path: string): unknown =>
  JSON.parse(readFileSync(path, 'utf8')) as unknown;
const camera = (value: unknown, fallback: CinemaCamera): CinemaCamera =>
  value === 'wide' || value === 'group' || value === 'close' ? value : fallback;

/** One recorded replay round, read from the segment that holds it. */
function replayRound(directory: string, tick: number): Record<string, unknown> {
  const index = object(read(resolve(directory, 'replay.json')));
  const part = (Array.isArray(index.segments) ? index.segments : [])
    .map(object)
    .find((p) => Number(p.start) <= tick && Number(p.end) >= tick);
  if (!part) throw new Error(`Round ${String(tick)} is not recorded.`);
  const segment = object(read(resolve(directory, text(part.path))));
  const found = (Array.isArray(segment.rounds) ? segment.rounds : [])
    .map(object)
    .find((r) => r.tick === tick);
  if (!found) throw new Error(`Round ${String(tick)} is not recorded.`);
  return found;
}

/** The accepted call whose plan produced an actor's action in a round (round cursor start). */
function callAt(run: CinemaRun, actor: string, tick: number): string | null {
  const start = run.starts.get(tick)?.[actor];
  if (start === undefined) return null;
  return run.calls.find(([a, t]) => a === actor && t === start)?.[2] ?? null;
}

const SPOKEN = new Set(['told', 'invited']);

/** All the words, or the whole consecutive sentences `[first, last]` (from 1) of them. */
function chosenSentences(words: string, chosen: unknown): string {
  if (!Array.isArray(chosen)) return words;
  const [first, last] = chosen.map(Number);
  const sentences = words.split(/(?<=[.!?]['"’”)]?) (?=\S)/);
  if (!first || !last || first > last || last > sentences.length) return '';
  return sentences.slice(first - 1, last).join(' ');
}

/** Every string in a value, including JSON documents nested in strings. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') {
    try {
      const nested = JSON.parse(value) as unknown;
      if (nested && typeof nested === 'object')
        return [value, ...strings(nested)];
    } catch {
      // Plain text.
    }
    return [value];
  }
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === 'object')
    return Object.values(value).flatMap(strings);
  return [];
}

/** The baseline runs of a `stats` beat. */
function baselinesOf(beat: unknown): string[] {
  const stats = object(object(beat).stats);
  return Array.isArray(stats.baselines) ? stats.baselines.map(text) : [];
}

/** Every run a shot needs: its panes' and its statistics baselines'. */
function shotRuns(s: Record<string, unknown>): string[] {
  const list = (value: unknown): unknown[] =>
    Array.isArray(value) ? (value as unknown[]) : [];
  return [
    ...list(s.panes).map((p) => text(object(p).run)),
    ...[...list(s.beats), ...list(object(s.talk).beats)].flatMap(baselinesOf),
  ];
}

/**
 * Resolves the authored shots against the published runs. An unknown event, a wrong
 * speaker, a missing call, view or growth record fails the build. Shots whose runs,
 * statistics baselines included, are not all published are left out.
 */
export function resolveCinema(
  authored: unknown,
  runs: ReadonlyMap<string, CinemaRun>,
): CinemaData {
  const data = object(authored);
  if (data.version !== CINEMA_VERSION || !Array.isArray(data.shots))
    throw new Error('Invalid cinema shots.');
  const facts = new Map<string, RunFacts>();
  const shots = data.shots
    .map(object)
    .filter((s) => shotRuns(s).every((run) => runs.has(run)))
    .map((s) => resolveShot(s, runs, facts));
  return { version: CINEMA_VERSION, shots };
}

function resolveShot(
  s: Record<string, unknown>,
  runs: ReadonlyMap<string, CinemaRun>,
  facts: Map<string, RunFacts>,
): CinemaShot {
  const id = text(s.id);
  const fail = (message: string): never => {
    throw new Error(`Cinema shot ${id}: ${message}`);
  };
  const panes = (Array.isArray(s.panes) ? s.panes : []).map((p) => ({
    run: text(object(p).run),
    label: text(object(p).label),
  }));
  if (!id || !panes.length) fail('needs an id and panes.');
  const runOf = (pane: number): { id: string; run: CinemaRun } => {
    const run = panes[pane]?.run ?? '';
    const value = runs.get(run);
    if (!value) return fail(`pane ${String(pane)} has no published run.`);
    return { id: run, run: value };
  };
  const eventOf = (run: CinemaRun, eventId: string): CinemaEvent => {
    const tick = Number(/^event-(\d+)-/.exec(eventId)?.[1]);
    const e = run.events.get(tick)?.find((x) => x.id === eventId);
    if (!e?.success) return fail(`${eventId} is not a recorded success.`);
    return e;
  };
  const growthOf = (run: CinemaRun, tick: number, actor: string) => {
    const entry = run.growth.find((g) => g.tick === tick);
    const request = entry?.requests.find((r) => r.actor === actor);
    if (!entry || !request)
      return fail(`no ${actor} request at tick ${String(tick)}.`);
    return { entry, request };
  };
  const base = (pane: number, round: number): CinemaBeat => ({
    kind: 'open',
    pane,
    round,
    camera: 'close',
    focus: [],
    cut: false,
    speaker: null,
    subject: null,
    listeners: [],
    heading: '',
    text: '',
    excerpt: false,
    fields: [],
    goals: [],
    stats: null,
    sources: [],
  });
  /** A published archive's statistics facts, read once per build. */
  const factsOf = (id: string): RunFacts => {
    const run = runs.get(id) ?? fail(`${id} is not published.`);
    const known = facts.get(id) ?? archiveFacts(run.directory, id);
    facts.set(id, known);
    return known;
  };
  const resolveBeats = (authored: unknown): CinemaBeat[] =>
    (Array.isArray(authored) ? authored : []).map((value): CinemaBeat => {
      const b = object(value);
      const pane = typeof b.pane === 'number' ? b.pane : 0;
      const { id: runId, run } = runOf(pane);
      const source = (
        kind: CinemaSource['kind'],
        round: number,
        sourceId: string,
      ): CinemaSource => ({ run: runId, round, kind, id: sourceId });
      const callSource = (callId: string): CinemaSource =>
        source(
          'call',
          run.calls.find(([, , c]) => c === callId)?.[1] ??
            fail(`${callId} is not an accepted call.`),
          callId,
        );
      const focus = Array.isArray(b.focus) ? b.focus.map(text) : null;
      if (typeof b.open === 'number')
        return {
          ...base(pane, b.open),
          camera: camera(b.camera, 'wide'),
          focus: focus ?? [],
          heading: text(s.title),
          text: text(s.summary),
        };
      if (typeof b.speech === 'string' || typeof b.card === 'string') {
        const e = eventOf(run, text(b.speech ?? b.card));
        const heard = (run.events.get(e.tick) ?? [])
          .filter((h) => h.type === 'heard' && h.data.source === e.id)
          .flatMap((h) => (h.actor ? [h.actor] : []));
        // Only a person's own action has a call; world records name the person they reach.
        const own =
          !!e.actor && e.id.startsWith(`event-${String(e.tick)}-${e.actor}-`);
        const call = own && e.actor ? callAt(run, e.actor, e.tick) : null;
        const sources = [
          source('event', e.tick, e.id),
          ...(call ? [callSource(call)] : []),
        ];
        if (typeof b.speech === 'string') {
          if (!SPOKEN.has(e.type) || !e.actor)
            return fail(`${e.id} is not spoken words.`);
          if (!call) return fail(`${e.id} has no attributed call.`);
          const meeting = object(e.data.meeting);
          const words = chosenSentences(text(e.data.text), b.sentences);
          if (!words) return fail(`${e.id} has no such sentences.`);
          return {
            ...base(pane, e.tick),
            kind: 'speech',
            camera: camera(b.camera, 'close'),
            focus: focus ?? [e.actor, ...heard],
            speaker: e.actor,
            listeners: [...new Set(heard)],
            heading: e.type === 'invited' ? 'Invitation' : '',
            text: words,
            excerpt: words !== text(e.data.text),
            fields:
              e.type === 'invited' && typeof meeting.round === 'number'
                ? [['Meet at round', String(meeting.round)]]
                : [],
            sources,
          };
        }
        const present = Array.isArray(e.data.present)
          ? e.data.present.map(text)
          : [];
        const people = e.actor ? [e.actor] : present;
        return {
          ...base(pane, e.tick),
          kind: 'card',
          camera: camera(b.camera, e.actor ? 'close' : 'group'),
          focus: focus ?? people,
          cut: b.cut === true,
          speaker: own ? e.actor : null,
          listeners: present,
          heading: text(b.heading),
          text: e.description,
          sources,
        };
      }
      if (typeof b.request === 'number') {
        const { request } = growthOf(run, b.request, text(b.actor));
        const field = (name: string) =>
          request.fields.find(([n]) => n === name)?.[1] ?? '';
        if (!request.call || !request.event || request.round === null)
          return fail(`request at ${String(b.request)} has no call or event.`);
        if (eventOf(run, request.event).description !== field('function'))
          return fail(
            `request at ${String(b.request)} differs from its event.`,
          );
        return {
          ...base(pane, b.request),
          kind: 'request',
          camera: camera(b.camera, 'close'),
          focus: focus ?? [request.actor],
          speaker: request.actor,
          heading: 'Request to the World Agent',
          text: field('function'),
          fields: [['name', field('name')]],
          sources: [
            callSource(request.call),
            source('event', request.round, request.event),
          ],
        };
      }
      if (typeof b.decision === 'number') {
        const { entry, request } = growthOf(run, b.decision, text(b.actor));
        if (!entry.world || !request.decision || !request.reason)
          return fail(`decision at ${String(b.decision)} is incomplete.`);
        const [first] = request.reason.split(/(?<=[.!?]) (?=\S)/);
        return {
          ...base(pane, b.decision),
          kind: 'card',
          camera: camera(b.camera, 'close'),
          focus: focus ?? [request.actor],
          heading: 'World Agent',
          text: first ?? '',
          excerpt: first !== request.reason,
          fields: [['decision', request.decision]],
          sources: [source('world', b.decision, entry.world)],
        };
      }
      if (typeof b.ability === 'number') {
        const { entry, request } = growthOf(run, b.ability, text(b.actor));
        const handoff = entry.handoffs.find((h) => h.packages.length);
        const ability = handoff?.packages[0];
        if (!entry.world || !handoff || !ability || !request.decision)
          return fail(`no developed ability at ${String(b.ability)}.`);
        const registered = [1, 2, 3]
          .map((d) => d + entry.tick)
          .find((t) => {
            const r = replayRound(run.directory, t);
            return (
              Array.isArray(r.registrations) &&
              r.registrations.includes(ability)
            );
          });
        if (registered === undefined)
          return fail(
            `${ability} is not registered after ${String(b.ability)}.`,
          );
        return {
          ...base(pane, registered),
          kind: 'card',
          camera: camera(b.camera, 'close'),
          focus: focus ?? [request.actor],
          heading: 'New capability',
          text: ability,
          fields: [
            ['World Agent decision', request.decision],
            ['development', handoff.id],
            ['status', handoff.status],
          ],
          sources: [
            source('world', entry.tick, entry.world),
            source('development', registered, handoff.id),
          ],
        };
      }
      if (typeof b.view === 'string') {
        const actor = b.view;
        const subject = text(b.subject);
        const round = Number(b.round);
        const memory = object(
          object(replayRound(run.directory, round).memory)[actor],
        );
        const view = text(object(memory.views)[subject]);
        if (!view)
          return fail(
            `${actor} has no view of ${subject} at ${String(round)}.`,
          );
        const call = [...run.calls]
          .reverse()
          .find(
            ([a, t, callId]) =>
              a === actor &&
              t <= round &&
              strings(
                object(read(resolve(run.directory, 'calls', `${callId}.json`)))
                  .response,
              ).some((x) => x.includes(view)),
          )?.[2];
        if (!call)
          return fail(`no call records ${actor}'s view of ${subject}.`);
        return {
          ...base(pane, round),
          kind: 'view',
          camera: camera(b.camera, 'group'),
          focus: focus ?? [actor, subject],
          speaker: actor,
          subject,
          heading: 'Private view',
          text: view,
          sources: [
            source('memory', round, `memory.${actor}.views.${subject}`),
            callSource(call),
          ],
        };
      }
      if (typeof b.goals === 'string') {
        const actor = b.goals;
        const round = Number(b.round);
        const goals = panes.map((_, p): CinemaGoal => {
          const { id: paneRun, run: r } = runOf(p);
          const call =
            callAt(r, actor, round) ??
            fail(`no ${actor} call at round ${String(round)} in ${paneRun}.`);
          const input = object(
            object(read(resolve(r.directory, 'calls', `${call}.json`))).input,
          );
          const context = object(input.longContext);
          const goal = text(object(input.packet).goal);
          if (!goal) return fail(`${call} has no goal sentence.`);
          return {
            pane: p,
            actor,
            goal,
            fields: (['goal', 'leaning'] as const).flatMap(
              (k): [string, string][] =>
                typeof context[k] === 'string'
                  ? [[`longContext.${k}`, context[k]]]
                  : [],
            ),
            source: {
              run: paneRun,
              round: r.calls.find(([, , c]) => c === call)?.[1] ?? round,
              kind: 'call',
              id: call,
            },
          };
        });
        return {
          ...base(pane, round),
          kind: 'goals',
          camera: 'wide',
          focus: focus ?? [actor],
          heading: 'Goal sentence',
          goals,
        };
      }
      if (b.stats !== undefined) {
        const baselines = baselinesOf(b).map((id) =>
          actorRoundCost(factsOf(id)),
        );
        const stats = runStatistics(factsOf(runId), run.growth, baselines);
        return {
          ...base(pane, stats.through),
          kind: 'stats',
          camera: 'wide',
          focus: focus ?? [],
          heading: text(s.title),
          stats,
          sources: [
            ...stats.capabilities.map((c) =>
              source('development', c.round, c.development),
            ),
            ...[stats.cost, ...baselines].map((c): CinemaSource => ({
              run: c.run,
              round: c.through,
              kind: 'archive',
              id: 'execution.json',
            })),
          ],
        };
      }
      return fail('has an unknown beat.');
    });
  /** Any beat may start with an authored hard cut, as between two places. */
  const cuts = (list: CinemaBeat[], authored: unknown): CinemaBeat[] =>
    list.map((b, i) =>
      Array.isArray(authored) && object(authored[i]).cut === true
        ? { ...b, cut: true }
        : b,
    );
  /** Checks the order, cuts across jumps in time and lists every round shown. */
  const order = (list: CinemaBeat[]): number[] => {
    if (!list.length) fail('has no beats.');
    const rounds = new Set<number>();
    list.forEach((b, i) => {
      const previous = list[i - 1];
      if (previous && b.round - previous.round > CUT_GAP) b.cut = true;
      if (previous && b.round < previous.round)
        fail(`beat ${String(i)} goes back in time.`);
      const from = previous && !b.cut ? previous.round : b.round;
      for (let r = from; r <= b.round; r++) rounds.add(r);
    });
    return [...rounds].sort((a, b) => a - b);
  };
  const beats = cuts(resolveBeats(s.beats), s.beats);
  const rounds = order(beats);
  const last = beats.at(-1) ?? fail('has no beats.');
  const seen = new Set<string>();
  const sources = beats
    .flatMap((b) => [...b.sources, ...b.goals.map((g) => g.source)])
    .filter((x) => {
      const key = `${x.run}:${x.kind}:${x.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  beats.push({
    ...base(last.pane, last.round),
    kind: 'source',
    camera: 'wide',
    focus: last.focus,
    heading: 'Sources',
    sources,
  });
  const cut = object(s.talk);
  let talk: CinemaTalk | null = null;
  if (Array.isArray(cut.beats)) {
    const chosen = cuts(resolveBeats(cut.beats), cut.beats);
    const shown = order(chosen);
    talk = {
      seconds: Number(cut.seconds),
      summary: text(cut.summary) || text(s.summary),
      rounds: shown,
      beats: chosen,
      spoken: panes.map(
        (_, p) =>
          shown.flatMap((r) =>
            (runOf(p).run.events.get(r) ?? []).filter(
              (e) => e.success && SPOKEN.has(e.type),
            ),
          ).length,
      ),
    };
    if (!Number.isSafeInteger(talk.seconds)) fail('talk needs seconds.');
  }
  return {
    id,
    title: text(s.title),
    summary: text(s.summary),
    panes,
    rounds,
    beats,
    talk,
  };
}
