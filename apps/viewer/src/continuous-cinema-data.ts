/*
 * Cinema shots: short archive moments played as camera shots. The shots are authored in
 * `docs/presentation/cinema.json` by archive references only; the build resolves every
 * text, speaker, listener and call from the archives and publishes the result here.
 */
export const CINEMA_PATH = 'presentation/cinema/shots.json';
export const CINEMA_VERSION = 1;

/** Where a beat's words or event come from. `kind` names the archive record. */
export interface CinemaSource {
  run: string;
  round: number;
  kind: 'event' | 'call' | 'world' | 'development' | 'memory';
  id: string;
}
export type CinemaCamera = 'wide' | 'group' | 'close';
export type CinemaBeatKind =
  'open' | 'speech' | 'request' | 'card' | 'view' | 'goals' | 'source';
/** One column of the goal-sentence card: a pane's goal sentence and recorded context. */
export interface CinemaGoal {
  pane: number;
  actor: string;
  goal: string;
  fields: [string, string][];
  source: CinemaSource;
}
export interface CinemaBeat {
  kind: CinemaBeatKind;
  /** The pane that speaks or acts: 0 in single-pane shots, 0 (left) or 1 (right) in split shots. */
  pane: number;
  /** The recorded round shown while the beat plays (every pane shows the same round). */
  round: number;
  camera: CinemaCamera;
  /** People the camera frames; the first is the subject. */
  focus: string[];
  /** A hard cut into this beat (a jump in time) instead of a camera move. */
  cut: boolean;
  speaker: string | null;
  /** The person a private view is about. */
  subject: string | null;
  /** People recorded as hearing the words (`heard` events), or present at an attendance. */
  listeners: string[];
  /** Presentation heading of a card or request (interface copy, not archive text). */
  heading: string;
  /** Verbatim archive text: the words, the event description or the private view. */
  text: string;
  /** The text is the first sentence of a longer recorded text. */
  excerpt: boolean;
  /** Verbatim archive values shown beside the text, as [label, value]. */
  fields: [string, string][];
  goals: CinemaGoal[];
  sources: CinemaSource[];
}
export interface CinemaPane {
  run: string;
  label: string;
}
export interface CinemaShot {
  id: string;
  title: string;
  summary: string;
  panes: CinemaPane[];
  /** Every round the shot shows, ascending, for prefetching verified worlds. */
  rounds: number[];
  beats: CinemaBeat[];
}
export interface CinemaData {
  version: typeof CINEMA_VERSION;
  shots: CinemaShot[];
}

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid cinema record.');
  return value as Record<string, unknown>;
};
const string = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Invalid cinema text.');
  return value;
};
const round = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid cinema round.');
  return value;
};
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('Invalid cinema list.');
  return value;
};
const pairs = (value: unknown): [string, string][] =>
  list(value).map((p) => {
    const [label, text] = list(p);
    return [string(label), string(text)];
  });
const KINDS: readonly CinemaBeatKind[] = [
  'open',
  'speech',
  'request',
  'card',
  'view',
  'goals',
  'source',
];
const SOURCE_KINDS: readonly CinemaSource['kind'][] = [
  'event',
  'call',
  'world',
  'development',
  'memory',
];
function source(value: unknown): CinemaSource {
  const s = record(value);
  const kind = SOURCE_KINDS.find((k) => k === s.kind);
  if (!kind) throw new Error('Invalid cinema source.');
  return { run: string(s.run), round: round(s.round), kind, id: string(s.id) };
}

export function parseCinema(value: unknown): CinemaData {
  const data = record(value);
  if (data.version !== CINEMA_VERSION) throw new Error('Invalid cinema data.');
  return {
    version: CINEMA_VERSION,
    shots: list(data.shots).map((value) => {
      const s = record(value);
      return {
        id: string(s.id),
        title: string(s.title),
        summary: string(s.summary),
        panes: list(s.panes).map((p) => {
          const pane = record(p);
          return { run: string(pane.run), label: string(pane.label) };
        }),
        rounds: list(s.rounds).map(round),
        beats: list(s.beats).map((value) => {
          const b = record(value);
          const kind = KINDS.find((k) => k === b.kind);
          const camera = (['wide', 'group', 'close'] as const).find(
            (c) => c === b.camera,
          );
          if (!kind || !camera) throw new Error('Invalid cinema beat.');
          return {
            kind,
            pane: round(b.pane),
            round: round(b.round),
            camera,
            focus: list(b.focus).map(string),
            cut: b.cut === true,
            speaker: b.speaker === null ? null : string(b.speaker),
            subject: b.subject === null ? null : string(b.subject),
            listeners: list(b.listeners).map(string),
            heading: string(b.heading),
            text: string(b.text),
            excerpt: b.excerpt === true,
            fields: pairs(b.fields),
            goals: list(b.goals).map((g) => {
              const goal = record(g);
              return {
                pane: round(goal.pane),
                actor: string(goal.actor),
                goal: string(goal.goal),
                fields: pairs(goal.fields),
                source: source(goal.source),
              };
            }),
            sources: list(b.sources).map(source),
          };
        }),
      };
    }),
  };
}

/**
 * Splits words into subtitle screens of at most `limit` characters: whole sentences where
 * they fit, else clauses, else words. Joining the screens with single spaces gives back the
 * text with its whitespace collapsed; nothing is dropped or shortened.
 */
export function subtitleScreens(text: string, limit: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= limit) return [clean];
  const sentences = clean.split(/(?<=[.!?]['"’”)]?) (?=\S)/);
  const pieces = sentences.flatMap((s) => (s.length <= limit ? [s] : split(s)));
  const pack = (cap: number): string[] => {
    const screens: string[] = [];
    for (const piece of pieces) {
      const last = screens.at(-1);
      if (last !== undefined && last.length + 1 + piece.length <= cap)
        screens[screens.length - 1] = `${last} ${piece}`;
      else screens.push(piece);
    }
    return screens;
  };
  // The fewest screens, then the smallest longest screen: balanced, never a stray word.
  const count = pack(limit).length;
  let low = Math.ceil(clean.length / count),
    high = limit;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const screens = pack(middle);
    if (screens.length <= count && screens.every((x) => x.length <= middle))
      high = middle;
    else low = middle + 1;
  }
  return pack(high);

  /** A long sentence in the fewest even screens, cut at a clause where one is near. */
  function split(sentence: string): string[] {
    const n = Math.ceil(sentence.length / limit);
    const cuts = (pattern: RegExp) =>
      [...sentence.matchAll(pattern)].map((m) => m.index + m[0].length - 1);
    const clauses = cuts(/[,;:\u2014] /g),
      // Before a connecting word, so a screen never ends on "to" or "and".
      joins = [
        ...sentence.matchAll(
          / (?=(?:and|or|but|to|with|into|for|that|which|while|so|because|then|before|after|without) )/g,
        ),
      ].map((m) => m.index),
      words = cuts(/ /g);
    const out: string[] = [];
    let start = 0;
    for (let k = 1; k < n; k++) {
      const ideal = start + (sentence.length - start) / (n - k + 1);
      const fits = (p: number) =>
        p > start &&
        p - start <= limit &&
        sentence.length - p <= limit * (n - k);
      const near = (list: number[], tolerance: number) =>
        list
          .filter((p) => fits(p) && Math.abs(p - ideal) <= tolerance)
          .sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal))[0];
      const at =
        near(clauses, limit * 0.3) ??
        near(joins, limit * 0.3) ??
        near(words, limit) ??
        start + limit;
      out.push(sentence.slice(start, at).trim());
      start = at;
    }
    out.push(sentence.slice(start).trim());
    return out;
  }
}

/** Reading time of one screen in seconds, for autoplay. */
export function screenSeconds(text: string): number {
  return Math.min(8, Math.max(2.8, 0.9 + text.length / 19));
}
