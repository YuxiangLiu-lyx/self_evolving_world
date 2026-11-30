import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  BOOKMARKS_PATH,
  PAIRS_PATH,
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
  LabelWindow,
  PresentationIndex,
  RunPresentation,
  TimelineMark,
} from '../apps/viewer/src/observatory-presentation.js';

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
  success: boolean;
  description: string;
  target: string | null;
  data: Record<string, unknown>;
}
/** Every recorded round's events, keyed by tick, from the archive's indexed segments. */
export function archiveEvents(directory: string): Map<number, ArchiveEvent[]> {
  const index = object(read(resolve(directory, 'replay.json')));
  const rounds = new Map<number, ArchiveEvent[]>();
  const segments = Array.isArray(index.segments) ? index.segments : [];
  for (const part of segments) {
    const segment = object(read(resolve(directory, text(object(part).path))));
    for (const round of Array.isArray(segment.rounds) ? segment.rounds : []) {
      const r = object(round);
      if (typeof r.tick === 'number' && Array.isArray(r.events))
        rounds.set(r.tick, r.events as ArchiveEvent[]);
    }
  }
  return rounds;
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
  events: Map<number, ArchiveEvent[]> = archiveEvents(directory),
): RunPresentation {
  const labels = labelWindow(root, id);
  return {
    version: PRESENTATION_VERSION,
    id,
    calls: decisionCalls(read(resolve(directory, 'execution.json'))),
    labels,
    timeline: labels ? timelineMarks(root, labels, events) : [],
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

/**
 * Presentation files for the published culture runs. `runs` lists the archives that
 * passed the publication integrity check; nothing here changes an archive. An archive
 * without culture runs publishes nothing; bookmarks of unpublished runs are left out.
 */
export function presentationAssets(
  root: string,
  runs: readonly { id: string; directory: string }[],
): Map<string, string> {
  const assets = new Map<string, string>();
  const events = new Map<string, Map<number, ArchiveEvent[]>>();
  const culture = runs.filter((run) => cultureRun(run.directory));
  if (!culture.length) return assets;
  for (const run of culture) {
    const value = archiveEvents(run.directory);
    events.set(run.id, value);
    assets.set(
      presentationPath(run.id),
      JSON.stringify(runPresentation(root, run.id, run.directory, value)),
    );
  }
  const index: PresentationIndex = {
    version: PRESENTATION_VERSION,
    runs: culture.map((run) => run.id),
  };
  assets.set(PRESENTATION_INDEX, JSON.stringify(index));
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
  return assets;
}
