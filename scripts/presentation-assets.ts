import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  BOOKMARKS_PATH,
  PAIRS_PATH,
  STORIES_PATH,
  CATEGORY_LABELS,
  CULTURE_CATEGORIES,
  PRESENTATION_INDEX,
  PRESENTATION_VERSION,
  presentationPath,
} from '../apps/viewer/src/observatory-presentation.js';
import type {
  Bookmark,
  BookmarkQuote,
  GoalPair,
  GrowthEntry,
  GrowthRequest,
  LabelWindow,
  PresentationIndex,
  RunPresentation,
  StorySegment,
  StoryThread,
  TimelineMark,
} from '../apps/viewer/src/observatory-presentation.js';
import { CINEMA_PATH } from '../apps/viewer/src/continuous-cinema-data.js';
import { settlementMapPath } from '../apps/viewer/src/settlement-map.js';
import { CINEMA_SOURCE, resolveCinema } from './presentation-cinema.js';
import type { CinemaRun } from './presentation-cinema.js';
import {
  replaySummaries,
  settlementMap,
  showcaseArchive,
} from './showcase-map.js';

/** Authored highlight bookmarks; quotes are resolved against the archives at build time. */
export const BOOKMARKS_SOURCE = 'docs/presentation/bookmarks.json';
export const LABELS_SOURCE = 'docs/presentation/labels';

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const read = (path: string): unknown =>
  JSON.parse(readFileSync(path, 'utf8')) as unknown;
const text = (value: unknown): string =>
  typeof value === 'string' ? value : '';

interface ArchiveEvent {
  id: string;
  tick: number;
  actor: string | null;
  type: string;
  interface: string | null;
  success: boolean;
  description: string;
  target: string | null;
  data: Record<string, unknown>;
}
/** Every recorded round's events and each actor's round cursor start (the decision
 * tick of the plan that produced the round's action), keyed by tick. */
export function archiveRounds(directory: string): {
  events: Map<number, ArchiveEvent[]>;
  starts: Map<number, Record<string, number>>;
} {
  const index = object(read(resolve(directory, 'replay.json')));
  const events = new Map<number, ArchiveEvent[]>();
  const starts = new Map<number, Record<string, number>>();
  const segments = Array.isArray(index.segments) ? index.segments : [];
  for (const part of segments) {
    const segment = object(read(resolve(directory, text(object(part).path))));
    for (const round of Array.isArray(segment.rounds) ? segment.rounds : []) {
      const r = object(round);
      if (typeof r.tick !== 'number' || !Array.isArray(r.events)) continue;
      events.set(r.tick, r.events as ArchiveEvent[]);
      starts.set(
        r.tick,
        Object.fromEntries(
          Object.entries(object(r.tasks)).flatMap(([actor, cursor]) => {
            const start = object(cursor).startedAt;
            return typeof start === 'number' ? [[actor, start]] : [];
          }),
        ),
      );
    }
  }
  return { events, starts };
}
/** Every recorded round's events, keyed by tick. */
export function archiveEvents(directory: string): Map<number, ArchiveEvent[]> {
  return archiveRounds(directory).events;
}

/** Whether an archive is a culture run: its configuration enables the culture scenario. */
export function cultureRun(directory: string): boolean {
  const config = object(read(resolve(directory, 'configuration.json')));
  return !!object(config.longDevelopment).culture;
}

/**
 * Goal sentence pairs: two culture runs of one seed, one with the original goal sentence
 * (`goal: 'original'`) and one with the open goal (`goal: 'open'`), neither imported from
 * another run. Seeds with any other combination form no pair.
 */
export function goalPairs(
  runs: readonly { id: string; directory: string }[],
): GoalPair[] {
  const bySeed = new Map<number, { original: string[]; open: string[] }>();
  for (const run of runs) {
    const config = object(read(resolve(run.directory, 'configuration.json')));
    const manifest = object(read(resolve(run.directory, 'manifest.json')));
    const goal = object(object(config.longDevelopment).culture).goal;
    if (manifest.importedFrom || typeof config.seed !== 'number') continue;
    if (goal !== 'original' && goal !== 'open') continue;
    const entry = bySeed.get(config.seed) ?? { original: [], open: [] };
    entry[goal].push(run.id);
    bySeed.set(config.seed, entry);
  }
  return [...bySeed]
    .flatMap(([seed, entry]) =>
      entry.original.length === 1 && entry.open.length === 1
        ? [
            {
              seed,
              original: entry.original[0] ?? '',
              open: entry.open[0] ?? '',
            },
          ]
        : [],
    )
    .sort((a, b) => a.seed - b.seed);
}

/**
 * The accepted ordinary call of every decision, as `[actor, tick, id]`. A query batch
 * precedes its plan at the same tick, so the last accepted attempt wins, exactly as the
 * culture labels attribute calls (`scripts/culture-metrics.ts`, `cultureInput`).
 */
export function decisionCalls(execution: unknown): RunPresentation['calls'] {
  const attempts = object(execution).attempts;
  if (!Array.isArray(attempts)) throw new Error('Execution has no attempts.');
  const accepted = new Map<string, [string, number, string]>();
  for (const value of attempts) {
    const a = object(value);
    if (
      a.role !== 'ordinary' ||
      a.status !== 'accepted' ||
      typeof a.actor !== 'string' ||
      typeof a.id !== 'string' ||
      !Number.isSafeInteger(a.tick)
    )
      continue;
    const tick = a.tick as number;
    accepted.set(`${a.actor}\u0000${String(tick)}`, [a.actor, tick, a.id]);
  }
  return [...accepted.values()].sort(
    (x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0),
  );
}

/** A JSON document stored as a string, or an empty object. */
function parsed(value: unknown): Record<string, unknown> {
  try {
    return object(JSON.parse(text(value)) as unknown);
  } catch {
    return {};
  }
}

/**
 * World growth of a run, one entry per tick with a World Agent review or a development
 * handoff: each request as the World Agent received it with its review, each handoff's
 * declared packages, and for each installed ability who mastered it and in how many rounds
 * each person's action with it succeeded. Every text is copied verbatim from the archive.
 */
export function growthEntries(
  directory: string,
  rounds: ReturnType<typeof archiveRounds>,
  calls: RunPresentation['calls'],
): GrowthEntry[] {
  const { events, starts } = rounds;
  const execution = object(read(resolve(directory, 'execution.json')));
  const attempts = (
    Array.isArray(execution.attempts) ? execution.attempts : []
  ).map(object);
  const developments = (
    Array.isArray(execution.developments) ? execution.developments : []
  ).map(object);
  const world = object(execution.world);
  const abilities = (Array.isArray(world.abilities) ? world.abilities : []).map(
    object,
  );
  const callOf = new Map(
    calls.map(([actor, tick, id]) => [`${actor}\u0000${String(tick)}`, id]),
  );
  const learned = new Map<string, { actor: string; tick: number }[]>();
  const used = new Map<string, Map<string, Set<number>>>();
  for (const [tick, list] of events)
    for (const e of list) {
      const ability = text(e.data.ability);
      if (e.type === 'mastered' && e.actor && ability)
        learned.set(ability, [
          ...(learned.get(ability) ?? []),
          { actor: e.actor, tick },
        ]);
      if (e.success && e.actor && e.interface) {
        const byActor = used.get(e.interface) ?? new Map<string, Set<number>>();
        const rounds = byActor.get(e.actor) ?? new Set<number>();
        rounds.add(tick);
        byActor.set(e.actor, rounds);
        used.set(e.interface, byActor);
      }
    }
  const reviewed = attempts.filter(
    (a) => a.role === 'world' && a.status === 'accepted',
  );
  const ticks = [
    ...new Set([
      ...reviewed.map((a) => Number(a.tick)),
      ...developments.map((d) => Number(d.tick)),
    ]),
  ].sort((a, b) => a - b);
  return ticks.map((tick): GrowthEntry => {
    // The World Agent's final call of this tick: query batches precede the result.
    const final = reviewed
      .filter((a) => a.tick === tick)
      .map((a) => {
        const id = text(a.id);
        const call = object(read(resolve(directory, 'calls', `${id}.json`)));
        return {
          id,
          call,
          result: parsed(object(call.response).text).result_json,
        };
      })
      .filter((c) => typeof c.result === 'string')
      .at(-1);
    const reviews = final
      ? (Array.isArray(parsed(final.result).reviews)
          ? (parsed(final.result).reviews as unknown[])
          : []
        ).map(object)
      : [];
    const asked = final
      ? object(object(object(final.call.input).packet).requests)
      : {};
    const requests = Object.entries(asked).map(
      ([actor, value]): GrowthRequest => {
        const review = reviews.find((r) => r.actor === actor);
        // The request action resolves in the round after the review; that round's
        // cursor names the decision, and so the call, that produced it.
        const round = tick + 1;
        const requested = events
          .get(round)
          ?.find((e) => e.type === 'requested' && e.actor === actor);
        const start = starts.get(round)?.[actor];
        return {
          actor,
          round: requested ? round : null,
          event: requested?.id ?? null,
          call:
            requested && start !== undefined
              ? (callOf.get(`${actor}\u0000${String(start)}`) ?? null)
              : null,
          fields: Object.entries(object(object(value).args)).map(
            ([k, v]): [string, string] => [k, text(v)],
          ),
          decision: review ? text(review.decision) || null : null,
          ability:
            review && typeof review.ability === 'string'
              ? review.ability
              : null,
          reason: review ? text(review.reason) || null : null,
          specification:
            review && typeof review.specification === 'string'
              ? review.specification
              : null,
        };
      },
    );
    const handoffs = developments
      .filter((d) => Number(d.tick) === tick)
      .map((d) => {
        const path = resolve(
          directory,
          'development',
          `${text(d.id)}-declaration.json`,
        );
        const declaration = existsSync(path) ? object(read(path)) : {};
        return {
          id: text(d.id),
          status: text(d.status),
          packages: Array.isArray(declaration.packages)
            ? declaration.packages.map(text)
            : [],
          review: text(declaration.review) || text(d.reason),
        };
      });
    const installed = handoffs
      .filter((h) => h.status === 'accepted')
      .flatMap((h) => h.packages);
    return {
      tick,
      world: final?.id ?? null,
      requests,
      handoffs,
      abilities: abilities
        .filter((a) => installed.includes(text(a.revision)))
        .map((a) => {
          const id = text(a.id);
          return {
            id,
            name: text(a.name),
            package: text(a.revision),
            learned: learned.get(id) ?? [],
            uses: [...(used.get(id) ?? new Map<string, Set<number>>())].map(
              ([actor, rounds]) => ({ actor, rounds: rounds.size }),
            ),
          };
        }),
    };
  });
}

/** The run's label directory with the widest window (`exN-FROM-THROUGH[-suffix]`). */
export function labelWindow(root: string, id: string): LabelWindow | null {
  const base = resolve(root, LABELS_SOURCE);
  if (!existsSync(base)) return null;
  const windows = readdirSync(base, { withFileTypes: true }).flatMap((d) => {
    const m = new RegExp(`^${id}-(\\d+)-(\\d+)(-[a-z0-9]+)?$`).exec(d.name);
    return d.isDirectory() &&
      m &&
      existsSync(join(base, d.name, 'verification.json'))
      ? [{ directory: d.name, from: Number(m[1]), through: Number(m[2]) }]
      : [];
  });
  windows.sort(
    (a, b) =>
      b.through - b.from - (a.through - a.from) ||
      a.directory.length - b.directory.length ||
      (a.directory < b.directory ? -1 : 1),
  );
  return windows[0] ?? null;
}

/** The exact archived words of an event and, for a message, its subject. */
function eventWords(e: ArchiveEvent): { text: string; subject: string | null } {
  if (e.type === 'message')
    return { text: e.description, subject: text(e.data.subject) || null };
  if (e.type === 'attendance') return { text: e.description, subject: null };
  return { text: text(e.data.text), subject: null };
}

/**
 * Timeline marks of verified labels: an entry's categories when the verifier agreed,
 * its confirmed categories when partial, none when it disagreed. Only items with an
 * archived event are shown, and the item text must equal the archived words.
 */
export function timelineMarks(
  root: string,
  window: LabelWindow,
  events: Map<number, ArchiveEvent[]>,
): TimelineMark[] {
  const directory = resolve(root, LABELS_SOURCE, window.directory);
  const verification = object(read(join(directory, 'verification.json')));
  const positives = object(read(join(directory, 'positives.json')));
  const eventOf = new Map(
    (Array.isArray(positives.items) ? positives.items : []).map((value) => {
      const item = object(value);
      return [text(item.id), text(item.event) || null] as const;
    }),
  );
  const marks: TimelineMark[] = [];
  for (const value of Array.isArray(verification.entries)
    ? verification.entries
    : []) {
    const entry = object(value);
    const categories = Array.isArray(entry.categories)
      ? entry.categories.filter((c): c is string => typeof c === 'string')
      : [];
    const confirmed = Array.isArray(entry.confirmed)
      ? entry.confirmed.filter((c): c is string => typeof c === 'string')
      : [];
    const verified =
      entry.verdict === 'agree'
        ? categories
        : entry.verdict === 'partial'
          ? confirmed
          : [];
    const item = text(entry.item);
    const eventId = eventOf.get(item);
    const tick = entry.tick;
    if (!verified.length || !eventId || typeof tick !== 'number') continue;
    const event = events.get(tick)?.find((e) => e.id === eventId);
    if (!event)
      throw new Error(
        `Label ${window.directory}/${item}: event ${eventId} is not archived.`,
      );
    const words = eventWords(event);
    const labelled = words.subject
      ? `${words.subject}. ${words.text}`
      : words.text;
    if (labelled !== text(entry.text))
      throw new Error(
        `Label ${window.directory}/${item}: text differs from ${eventId}.`,
      );
    for (const category of CULTURE_CATEGORIES) {
      const labels = verified.filter((l) =>
        CATEGORY_LABELS[category].includes(l),
      );
      if (labels.length)
        marks.push({
          tick,
          category,
          labels,
          person: text(entry.person),
          event: eventId,
          call: text(entry.call) || null,
          item,
          subject: words.subject,
          text: words.text,
        });
    }
  }
  for (const [tick, list] of events)
    for (const e of list)
      if (e.type === 'attendance' && e.success)
        marks.push({
          tick,
          category: 'invitation',
          labels: ['attendance'],
          person: text(e.data.host),
          event: e.id,
          call: null,
          item: null,
          subject: null,
          text: e.description,
        });
  return marks.sort(
    (a, b) =>
      a.tick - b.tick ||
      CULTURE_CATEGORIES.indexOf(a.category) -
        CULTURE_CATEGORIES.indexOf(b.category),
  );
}

export function runPresentation(
  root: string,
  id: string,
  directory: string,
  rounds: ReturnType<typeof archiveRounds> = archiveRounds(directory),
): RunPresentation {
  const { events } = rounds;
  const labels = labelWindow(root, id);
  const calls = decisionCalls(read(resolve(directory, 'execution.json')));
  return {
    version: PRESENTATION_VERSION,
    id,
    calls,
    labels,
    timeline: labels ? timelineMarks(root, labels, events) : [],
    growth: growthEntries(directory, rounds, calls),
  };
}

/** Every string in a value, including JSON documents nested in strings. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === 'object')
        return [value, ...strings(parsed)];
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

/**
 * Bookmarks with every quote resolved to its archived source: one of the cited events,
 * else a cited call's decision, else the input that call's person received. A quote
 * found nowhere, an unknown event or a wrong actor fails the build.
 */
export function resolveBookmarks(
  root: string,
  authored: unknown,
  eventsOf: (run: string) => Map<number, ArchiveEvent[]>,
): Bookmark[] {
  const data = object(authored);
  if (!Array.isArray(data.bookmarks)) throw new Error('Invalid bookmarks.');
  return data.bookmarks.map((value) => {
    const b = object(value);
    const run = text(b.experiment);
    const id = text(b.id);
    const events = Array.isArray(b.events) ? b.events.map(text) : [];
    const calls = Array.isArray(b.calls) ? b.calls.map(text) : [];
    const rounds = eventsOf(run);
    const found = events.map((eventId) => {
      const tick = Number(/^event-(\d+)-/.exec(eventId)?.[1]);
      const e = rounds.get(tick)?.find((x) => x.id === eventId);
      if (!e) throw new Error(`Bookmark ${id}: ${eventId} is not archived.`);
      return e;
    });
    const execution = object(
      read(resolve(root, 'experiment', run, 'execution.json')),
    );
    const attempts = (
      Array.isArray(execution.attempts) ? execution.attempts : []
    ).map(object);
    const callRecords = calls.map((callId) => {
      const attempt = attempts.find((a) => a.id === callId);
      if (!attempt)
        throw new Error(`Bookmark ${id}: ${callId} is not a recorded call.`);
      const call = object(
        read(resolve(root, 'experiment', run, 'calls', `${callId}.json`)),
      );
      return {
        id: callId,
        tick: Number(attempt.tick),
        status: text(attempt.status),
        response: strings(object(call.response).text),
        input: strings(call.input),
      };
    });
    const first = found[0];
    const actor =
      first?.actor ?? text(attempts.find((a) => a.id === calls[0])?.actor);
    if (text(b.actor) !== actor || text(b.sourceActor) !== actor)
      throw new Error(`Bookmark ${id}: actor differs from its first source.`);
    const quotes = (Array.isArray(b.quotes) ? b.quotes : []).map(
      (q): BookmarkQuote => {
        const quote = text(q);
        const e = found.find((x) =>
          [x.description, ...strings(x.data)].some((s) => s.includes(quote)),
        );
        if (e)
          return { text: quote, kind: 'event', source: e.id, tick: e.tick };
        for (const kind of ['response', 'input'] as const) {
          const call = callRecords.find((c) =>
            c[kind].some((s) => s.includes(quote)),
          );
          if (call)
            return { text: quote, kind, source: call.id, tick: call.tick };
        }
        throw new Error(`Bookmark ${id}: quote not found in its sources.`);
      },
    );
    const tick = Number(b.tick);
    if (first ? first.tick !== tick : callRecords[0]?.tick !== tick)
      throw new Error(`Bookmark ${id}: tick differs from its first source.`);
    return {
      id,
      experiment: run,
      tick,
      actor,
      sourceActor: actor,
      title: text(b.title),
      type: text(b.type),
      ticks: Array.isArray(b.ticks) ? b.ticks.map(Number) : [tick],
      events,
      calls: callRecords.map((c) => ({
        id: c.id,
        tick: c.tick,
        status: c.status,
      })),
      quotes,
    };
  });
}

/** Declared story threads: verified narratives whose archived words contain the motif,
 * with every verified continuation of them, across the listed runs. */
export const STORY_THREADS = [
  {
    id: 'lantern',
    title: 'The lantern story',
    motif: 'lantern',
    runs: ['ex18', 'ex25'],
  },
] as const;

/**
 * A story thread from the verified labels of its runs. A segment is a verified
 * `narrative` or `narrative-continuation` item with an archived event; it joins the thread
 * when its archived words contain the motif or when it verifiably continues a member. An
 * edge exists only where the continuation label was verified; a link across runs (an
 * imported run continuing its source) is matched by the source's tick, call and person.
 */
export function storyThread(
  root: string,
  thread: (typeof STORY_THREADS)[number],
  runs: readonly { id: string; directory: string }[],
  roundsOf: (run: string) => ReturnType<typeof archiveRounds>,
): StoryThread {
  type Candidate = StorySegment & {
    links: {
      run: string;
      item: string | null;
      tick: number;
      call: string;
      by: string;
    }[];
    continuation: boolean;
  };
  const candidates: Candidate[] = [];
  const windows: { id: string; labels: string }[] = [];
  const people: Record<string, string> = {};
  for (const run of thread.runs) {
    const directory = runs.find((r) => r.id === run)?.directory;
    const window = labelWindow(root, run);
    if (!directory || !window)
      throw new Error(`Story ${thread.id}: ${run} has no published labels.`);
    windows.push({ id: run, labels: window.directory });
    const initial = object(read(resolve(directory, 'initial.json')));
    for (const actor of Array.isArray(initial.actors) ? initial.actors : []) {
      const a = object(actor);
      people[text(a.id)] = text(a.name);
    }
    const manifest = object(read(resolve(directory, 'manifest.json')));
    const newcomers = new Set(
      (Array.isArray(object(manifest.newcomers).placements)
        ? (object(manifest.newcomers).placements as unknown[])
        : []
      ).map((p) => text(object(p).id)),
    );
    const { events } = roundsOf(run);
    const labels = resolve(root, LABELS_SOURCE, window.directory);
    const verification = object(read(join(labels, 'verification.json')));
    const positives = object(read(join(labels, 'positives.json')));
    const items = new Map(
      (Array.isArray(positives.items) ? positives.items : []).map((value) => {
        const item = object(value);
        return [text(item.id), item] as const;
      }),
    );
    for (const value of Array.isArray(verification.entries)
      ? verification.entries
      : []) {
      const entry = object(value);
      const list = (v: unknown) =>
        Array.isArray(v)
          ? v.filter((c): c is string => typeof c === 'string')
          : [];
      const verified =
        entry.verdict === 'agree'
          ? list(entry.categories)
          : entry.verdict === 'partial'
            ? list(entry.confirmed)
            : [];
      const story = verified.filter(
        (c) => c === 'narrative' || c === 'narrative-continuation',
      );
      const item = text(entry.item);
      const positive = items.get(item);
      const eventId = text(positive?.event);
      if (!story.length || !eventId || typeof entry.tick !== 'number') continue;
      const event = events.get(entry.tick)?.find((e) => e.id === eventId);
      if (!event)
        throw new Error(`Story ${thread.id}: ${eventId} is not archived.`);
      const words = eventWords(event);
      const heard =
        event.type === 'message'
          ? [text(event.data.recipient) || (event.target ?? '')]
          : (events.get(entry.tick) ?? [])
              .filter((e) => e.type === 'heard' && e.data.source === eventId)
              .map((e) => e.actor ?? '');
      candidates.push({
        key: `${run}/${item}`,
        run,
        tick: entry.tick,
        person: text(entry.person),
        newcomer: newcomers.has(text(entry.person)),
        call: text(entry.call) || null,
        event: eventId,
        item,
        categories: story,
        subject: words.subject,
        text: words.text,
        heard,
        continues: null,
        continuation: story.includes('narrative-continuation'),
        links: (Array.isArray(positive?.links) ? positive.links : [])
          .map(object)
          .filter((l) => l.field === 'continues')
          .map((l) => ({
            run,
            item: text(l.item) || null,
            tick: Number(l.tick),
            call: text(l.call),
            by: text(l.by),
          })),
      });
    }
  }
  const target = (c: Candidate): Candidate | undefined => {
    if (!c.continuation) return undefined;
    for (const link of c.links) {
      const found = link.item
        ? candidates.find((x) => x.run === c.run && x.item === link.item)
        : candidates.find(
            (x) =>
              x.run !== c.run &&
              x.tick === link.tick &&
              x.call === link.call &&
              x.person === link.by,
          );
      if (found) return found;
    }
    return undefined;
  };
  const motif = thread.motif.toLowerCase();
  const members = new Set(
    candidates
      .filter((c) =>
        `${c.subject ?? ''} ${c.text}`.toLowerCase().includes(motif),
      )
      .map((c) => c.key),
  );
  for (let grown = true; grown;) {
    grown = false;
    for (const c of candidates) {
      const t = target(c);
      if (!members.has(c.key) && t && members.has(t.key)) {
        members.add(c.key);
        grown = true;
      }
    }
  }
  return {
    id: thread.id,
    title: thread.title,
    motif: thread.motif,
    runs: windows,
    people,
    segments: candidates
      .filter((c) => members.has(c.key))
      .sort((a, b) => a.tick - b.tick || (a.key < b.key ? -1 : 1))
      .map((c): StorySegment => {
        const t = target(c);
        return {
          key: c.key,
          run: c.run,
          tick: c.tick,
          person: c.person,
          newcomer: c.newcomer,
          call: c.call,
          event: c.event,
          item: c.item,
          categories: c.categories,
          subject: c.subject,
          text: c.text,
          heard: c.heard,
          continues: t && members.has(t.key) ? t.key : null,
        };
      }),
  };
}

/**
 * Presentation files for the published culture runs. `runs` lists the archives that
 * passed the publication integrity check; nothing here changes an archive. An archive
 * without culture runs publishes nothing; bookmarks of unpublished runs are left out.
 * A showcase run (its configuration's scenario is the showcase) also publishes its
 * settlement map, listed in the index.
 */
export function presentationAssets(
  root: string,
  runs: readonly { id: string; directory: string }[],
): Map<string, string> {
  const assets = new Map<string, string>();
  const events = new Map<string, Map<number, ArchiveEvent[]>>();
  const archived = new Map<string, ReturnType<typeof archiveRounds>>();
  const culture = runs.filter((run) => cultureRun(run.directory));
  if (!culture.length) return assets;
  const cinemaRuns = new Map<string, CinemaRun>();
  const maps: PresentationIndex['maps'] = [];
  for (const run of culture) {
    const rounds = archiveRounds(run.directory);
    events.set(run.id, rounds.events);
    archived.set(run.id, rounds);
    const presentation = runPresentation(root, run.id, run.directory, rounds);
    cinemaRuns.set(run.id, {
      directory: run.directory,
      ...rounds,
      calls: presentation.calls,
      growth: presentation.growth,
    });
    assets.set(presentationPath(run.id), JSON.stringify(presentation));
    if (showcaseArchive(run.directory)) {
      const map = settlementMap(
        run.directory,
        run.id,
        replaySummaries(run.directory),
        'replay',
      );
      assets.set(settlementMapPath(run.id), JSON.stringify(map));
      maps.push({ id: run.id, through: map.through });
    }
  }
  const index: PresentationIndex = {
    version: PRESENTATION_VERSION,
    runs: culture.map((run) => run.id),
    maps,
  };
  assets.set(PRESENTATION_INDEX, JSON.stringify(index));
  const threads = STORY_THREADS.filter((t) =>
    t.runs.every((run) => archived.has(run)),
  ).map((t) =>
    storyThread(root, t, culture, (run) => {
      const value = archived.get(run);
      if (!value) throw new Error(`Story run ${run} is not published.`);
      return value;
    }),
  );
  assets.set(
    STORIES_PATH,
    JSON.stringify({ version: PRESENTATION_VERSION, threads }),
  );
  assets.set(
    PAIRS_PATH,
    JSON.stringify({
      version: PRESENTATION_VERSION,
      pairs: goalPairs(culture),
    }),
  );
  const source = resolve(root, BOOKMARKS_SOURCE);
  if (existsSync(source)) {
    const authored = object(read(source));
    const kept = (
      Array.isArray(authored.bookmarks) ? authored.bookmarks : []
    ).filter((b) => events.has(text(object(b).experiment)));
    assets.set(
      BOOKMARKS_PATH,
      JSON.stringify({
        version: PRESENTATION_VERSION,
        bookmarks: resolveBookmarks(root, { bookmarks: kept }, (run) => {
          const value = events.get(run);
          if (!value) throw new Error(`Bookmark run ${run} is not published.`);
          return value;
        }),
      }),
    );
  }
  const cinema = resolve(root, CINEMA_SOURCE);
  if (existsSync(cinema)) {
    const shots = resolveCinema(read(cinema), cinemaRuns);
    if (shots.shots.length) assets.set(CINEMA_PATH, JSON.stringify(shots));
  }
  return assets;
}
