/**
 * Published presentation data of the culture archives: a read-only index built at
 * build time from retained archive files (see `scripts/presentation-assets.ts`).
 * Besides identifiers it carries only named fields copied verbatim from the archive:
 * spoken words, highlight quotes, request arguments and World Agent review fields. A
 * showcase run also has a settlement map: recorded positions per round and first
 * contacts derived from them (`settlement-map.ts`).
 */
import { parseSettlementMap, settlementMapPath } from './settlement-map.js';
import type { SettlementMap } from './settlement-map.js';

export const PRESENTATION_VERSION = 1;
export const PRESENTATION_INDEX = 'presentation/culture/index.json';
export const BOOKMARKS_PATH = 'presentation/culture/bookmarks.json';
export const PAIRS_PATH = 'presentation/culture/pairs.json';
export const STORIES_PATH = 'presentation/culture/stories.json';
/** Every archive is immutable; this tag holds all of ex7–ex26 for raw call links. */
export const ARCHIVE_BLOB =
  'https://github.com/YuxiangLiu-lyx/self_evolving_world/blob/final-project-2026-11-28/';
export const presentationPath = (id: string): string =>
  `presentation/culture/${id}.json`;

export interface PresentationIndex {
  version: typeof PRESENTATION_VERSION;
  runs: string[];
  /** Showcase runs with a settlement map (`settlementMapPath`) and its last round. */
  maps: { id: string; through: number }[];
}
/** The six display groups of verified labels, in their fixed display order. */
export const CULTURE_CATEGORIES = [
  'naming',
  'narrative',
  'continuation',
  'norm',
  'invitation',
  'work',
] as const;
export type CultureCategory = (typeof CULTURE_CATEGORIES)[number];
/** Verified label categories shown in each display group; others are not shown. */
export const CATEGORY_LABELS: Readonly<
  Record<CultureCategory, readonly string[]>
> = {
  naming: ['naming', 'name-adoption'],
  narrative: ['narrative'],
  continuation: ['narrative-continuation'],
  norm: ['norm', 'norm-repetition'],
  invitation: ['invitation'],
  work: ['valued-object'],
};
/** One timeline mark: a verified label of an archived event, or an attendance event. */
export interface TimelineMark {
  tick: number;
  category: CultureCategory;
  /** Verified label categories of this group, or `attendance`. */
  labels: string[];
  person: string;
  event: string;
  call: string | null;
  item: string | null;
  subject: string | null;
  /** The exact archived text: spoken or sent words, a name, or an attendance description. */
  text: string;
}
export interface LabelWindow {
  directory: string;
  from: number;
  through: number;
}
/** A person's request as the World Agent received it, with its review. */
export interface GrowthRequest {
  actor: string;
  /** The round and `requested` event of the request action (the round after the review). */
  round: number | null;
  event: string | null;
  /** The accepted ordinary call whose plan produced the request action. */
  call: string | null;
  /** Every argument of the request, verbatim, in recorded order. */
  fields: [string, string][];
  decision: string | null;
  ability: string | null;
  reason: string | null;
  specification: string | null;
}
export interface GrowthHandoff {
  id: string;
  status: string;
  packages: string[];
  /** The developer's declared review, or the recorded reason when no declaration exists. */
  review: string;
}
export interface GrowthAbility {
  id: string;
  name: string;
  package: string;
  learned: { actor: string; tick: number }[];
  /** Rounds in which a person's action with this interface succeeded. */
  uses: { actor: string; rounds: number }[];
}
/** One decision point of world growth: World Agent reviews and development handoffs of one tick. */
export interface GrowthEntry {
  tick: number;
  world: string | null;
  requests: GrowthRequest[];
  handoffs: GrowthHandoff[];
  abilities: GrowthAbility[];
}
/** One run. `calls` holds the accepted ordinary call of each decision as
 * `[actor, decision tick, call id]`. */
export interface RunPresentation {
  version: typeof PRESENTATION_VERSION;
  id: string;
  calls: [string, number, string][];
  labels: LabelWindow | null;
  timeline: TimelineMark[];
  growth: GrowthEntry[];
}
/** Where a quote is found: an event, or a call's decision (`response`) or the input
 * the person received (`input`). */
export interface BookmarkQuote {
  text: string;
  kind: 'event' | 'response' | 'input';
  source: string;
  tick: number;
}
/** A highlight bookmark in the Ashen bookmark record form (tick, actor, sourceActor,
 * title, type) with its cited events and calls and verbatim quotes. */
export interface Bookmark {
  id: string;
  experiment: string;
  tick: number;
  actor: string;
  sourceActor: string;
  title: string;
  type: string;
  ticks: number[];
  events: string[];
  /** Cited calls with their recorded decision tick and status (accepted, rejected or failed). */
  calls: { id: string; tick: number; status: string }[];
  quotes: BookmarkQuote[];
}

/** Two runs of one seed: the original goal sentence and the open goal. */
export interface GoalPair {
  seed: number;
  original: string;
  open: string;
}

/** One told or sent part of a story thread, with its verified labels. */
export interface StorySegment {
  /** `run/item` of its verified label entry. */
  key: string;
  run: string;
  tick: number;
  person: string;
  newcomer: boolean;
  call: string | null;
  event: string;
  item: string;
  categories: string[];
  subject: string | null;
  text: string;
  /** People with a `heard` event of these words (or a message's recipient). */
  heard: string[];
  /** The segment this one continues, when the continuation label was verified. */
  continues: string | null;
}
export interface StoryThread {
  id: string;
  title: string;
  motif: string;
  runs: { id: string; labels: string }[];
  /** Display names of everyone in the thread's runs, from their initial worlds. */
  people: Record<string, string>;
  segments: StorySegment[];
}

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid presentation data.');
  return value as Record<string, unknown>;
};
const runId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^ex[1-9]\d*$/.test(value))
    throw new Error('Invalid presentation run.');
  return value;
};
const string = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Invalid presentation text.');
  return value;
};
const nullable = (value: unknown): string | null =>
  value === null ? null : string(value);
const tick = (value: unknown): number => {
  if (!Number.isSafeInteger(value) || (value as number) < 0)
    throw new Error('Invalid presentation round.');
  return value as number;
};
const strings = (value: unknown): string[] => {
  if (!Array.isArray(value)) throw new Error('Invalid presentation list.');
  return value.map(string);
};
export function parsePresentationIndex(value: unknown): PresentationIndex {
  const data = record(value);
  if (data.version !== PRESENTATION_VERSION || !Array.isArray(data.runs))
    throw new Error('Invalid presentation index.');
  return {
    version: PRESENTATION_VERSION,
    runs: data.runs.map(runId),
    maps: (data.maps === undefined ? [] : list(data.maps)).map((value) => {
      const m = record(value);
      return { id: runId(m.id), through: tick(m.through) };
    }),
  };
}
function parseMark(value: unknown): TimelineMark {
  const m = record(value);
  if (!CULTURE_CATEGORIES.includes(m.category as CultureCategory))
    throw new Error('Invalid timeline category.');
  return {
    tick: tick(m.tick),
    category: m.category as CultureCategory,
    labels: strings(m.labels),
    person: string(m.person),
    event: string(m.event),
    call: nullable(m.call),
    item: nullable(m.item),
    subject: nullable(m.subject),
    text: string(m.text),
  };
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid presentation list.');
  return value;
}
function parseGrowth(value: unknown): GrowthEntry {
  const g = record(value);
  return {
    tick: tick(g.tick),
    world: nullable(g.world),
    requests: list(g.requests).map((value) => {
      const r = record(value);
      return {
        actor: string(r.actor),
        round: r.round === null ? null : tick(r.round),
        event: nullable(r.event),
        call: nullable(r.call),
        fields: list(r.fields).map((pair): [string, string] => {
          const [k, v] = list(pair);
          return [string(k), string(v)];
        }),
        decision: nullable(r.decision),
        ability: nullable(r.ability),
        reason: nullable(r.reason),
        specification: nullable(r.specification),
      };
    }),
    handoffs: list(g.handoffs).map((value) => {
      const h = record(value);
      return {
        id: string(h.id),
        status: string(h.status),
        packages: strings(h.packages),
        review: string(h.review),
      };
    }),
    abilities: list(g.abilities).map((value) => {
      const a = record(value);
      return {
        id: string(a.id),
        name: string(a.name),
        package: string(a.package),
        learned: list(a.learned).map((value) => {
          const l = record(value);
          return { actor: string(l.actor), tick: tick(l.tick) };
        }),
        uses: list(a.uses).map((value) => {
          const u = record(value);
          return { actor: string(u.actor), rounds: tick(u.rounds) };
        }),
      };
    }),
  };
}
export function parseRunPresentation(value: unknown): RunPresentation {
  const data = record(value);
  if (
    data.version !== PRESENTATION_VERSION ||
    !Array.isArray(data.calls) ||
    !Array.isArray(data.timeline) ||
    !Array.isArray(data.growth)
  )
    throw new Error('Invalid run presentation.');
  const calls = data.calls.map((entry): [string, number, string] => {
    if (
      !Array.isArray(entry) ||
      entry.length !== 3 ||
      typeof entry[0] !== 'string' ||
      !Number.isSafeInteger(entry[1]) ||
      typeof entry[2] !== 'string'
    )
      throw new Error('Invalid call attribution.');
    return [entry[0], entry[1] as number, entry[2]];
  });
  const labels =
    data.labels === null
      ? null
      : (() => {
          const l = record(data.labels);
          return {
            directory: string(l.directory),
            from: tick(l.from),
            through: tick(l.through),
          };
        })();
  return {
    version: PRESENTATION_VERSION,
    id: runId(data.id),
    calls,
    labels,
    timeline: data.timeline.map(parseMark),
    growth: data.growth.map(parseGrowth),
  };
}
export function parseBookmarks(value: unknown): Bookmark[] {
  const data = record(value);
  if (data.version !== PRESENTATION_VERSION || !Array.isArray(data.bookmarks))
    throw new Error('Invalid bookmarks.');
  return data.bookmarks.map((value) => {
    const b = record(value);
    if (!Array.isArray(b.ticks) || !Array.isArray(b.quotes))
      throw new Error('Invalid bookmark.');
    return {
      id: string(b.id),
      experiment: runId(b.experiment),
      tick: tick(b.tick),
      actor: string(b.actor),
      sourceActor: string(b.sourceActor),
      title: string(b.title),
      type: string(b.type),
      ticks: b.ticks.map(tick),
      events: strings(b.events),
      calls: (Array.isArray(b.calls) ? b.calls : []).map((value) => {
        const c = record(value);
        return {
          id: string(c.id),
          tick: tick(c.tick),
          status: string(c.status),
        };
      }),
      quotes: b.quotes.map((value) => {
        const q = record(value);
        if (q.kind !== 'event' && q.kind !== 'response' && q.kind !== 'input')
          throw new Error('Invalid bookmark quote.');
        return {
          text: string(q.text),
          kind: q.kind,
          source: string(q.source),
          tick: tick(q.tick),
        };
      }),
    };
  });
}

export function parsePairs(value: unknown): GoalPair[] {
  const data = record(value);
  if (data.version !== PRESENTATION_VERSION || !Array.isArray(data.pairs))
    throw new Error('Invalid goal sentence pairs.');
  return data.pairs.map((value) => {
    const p = record(value);
    if (!Number.isSafeInteger(p.seed)) throw new Error('Invalid pair seed.');
    return {
      seed: p.seed as number,
      original: runId(p.original),
      open: runId(p.open),
    };
  });
}

export function parseStories(value: unknown): StoryThread[] {
  const data = record(value);
  if (data.version !== PRESENTATION_VERSION || !Array.isArray(data.threads))
    throw new Error('Invalid story threads.');
  return data.threads.map((value) => {
    const t = record(value);
    return {
      id: string(t.id),
      title: string(t.title),
      motif: string(t.motif),
      runs: list(t.runs).map((value) => {
        const r = record(value);
        return { id: runId(r.id), labels: string(r.labels) };
      }),
      people: Object.fromEntries(
        Object.entries(record(t.people)).map(([k, v]) => [k, string(v)]),
      ),
      segments: list(t.segments).map((value) => {
        const g = record(value);
        return {
          key: string(g.key),
          run: runId(g.run),
          tick: tick(g.tick),
          person: string(g.person),
          newcomer: g.newcomer === true,
          call: nullable(g.call),
          event: string(g.event),
          item: string(g.item),
          categories: strings(g.categories),
          subject: nullable(g.subject),
          text: string(g.text),
          heard: strings(g.heard),
          continues: nullable(g.continues),
        };
      }),
    };
  });
}

const defaultFetcher = async (path: string): Promise<unknown> => {
  const response = await fetch(`./${path}`, { cache: 'no-store' });
  if (!response.ok)
    throw new Error(
      `Presentation data unavailable (${String(response.status)}).`,
    );
  return (await response.json()) as unknown;
};
/** Loads the run's presentation, or null when the run has none. The index is
 * read once, so archives without data cause no further request. */
export function presentationLoader(
  fetcher: (path: string) => Promise<unknown> = defaultFetcher,
) {
  let index: Promise<PresentationIndex> | undefined;
  let bookmarks: Promise<Bookmark[]> | undefined;
  const runs = new Map<string, Promise<RunPresentation>>();
  const maps = new Map<string, Promise<SettlementMap>>();
  const loadIndex = (): Promise<PresentationIndex> =>
    (index ??= fetcher(PRESENTATION_INDEX).then(parsePresentationIndex));
  const run = async (id: string): Promise<RunPresentation | null> => {
    if (!(await loadIndex()).runs.includes(id)) return null;
    let loading = runs.get(id);
    if (!loading) {
      loading = fetcher(presentationPath(id)).then((value) => {
        const parsed = parseRunPresentation(value);
        if (parsed.id !== id) throw new Error('Presentation run mismatch.');
        return parsed;
      });
      runs.set(id, loading);
    }
    return loading;
  };
  return Object.assign(run, {
    index: loadIndex,
    bookmarks: (): Promise<Bookmark[]> =>
      (bookmarks ??= fetcher(BOOKMARKS_PATH).then(parseBookmarks)),
    /** The run's settlement map, or null when the run is not a showcase run. */
    map: async (id: string): Promise<SettlementMap | null> => {
      if (!(await loadIndex()).maps.some((m) => m.id === id)) return null;
      let loading = maps.get(id);
      if (!loading) {
        loading = fetcher(settlementMapPath(id)).then((value) => {
          const parsed = parseSettlementMap(value);
          if (parsed.id !== id) throw new Error('Settlement map run mismatch.');
          return parsed;
        });
        maps.set(id, loading);
      }
      return loading;
    },
  });
}
