/*
 * Cinema shots: short archive moments played as camera shots. The shots are authored in
 * `docs/presentation/cinema.json` by archive references only; the build resolves every
 * text, speaker, listener and call from the archives and publishes the result here.
 */
export const CINEMA_PATH = 'presentation/cinema/shots.json';
export const CINEMA_VERSION = 1;

/** Where a beat's words or event come from. `kind` names the archive record; an `archive`
 * source is a whole archive file, named by its path in the run's directory. */
export interface CinemaSource {
  run: string;
  round: number;
  kind: 'event' | 'call' | 'world' | 'development' | 'memory' | 'archive';
  id: string;
}
export type CinemaCamera = 'wide' | 'group' | 'close';
export type CinemaBeatKind =
  | 'open'
  | 'speech'
  | 'request'
  | 'card'
  | 'view'
  | 'goals'
  | 'stats'
  | 'source';
/**
 * Tokens per actor-round of one run's recorded rounds `from`+1 … `through`: an actor-round
 * is one living person in one round; each call counts its measured usage, or its
 * reservation where usage is unknown (`reserved` such calls).
 */
export interface CinemaCost {
  run: string;
  from: number;
  through: number;
  actorRounds: number;
  calls: number;
  reserved: number;
  tokens: number;
  perActorRound: number;
}
/** One accepted development package, with the rounds in which people used it successfully. */
export interface CinemaCapability {
  package: string;
  name: string;
  /** The development handoff that installed it, and its round. */
  development: string;
  round: number;
  /** People whose request the World Agent sent to development in that round. */
  askedBy: string[];
  /** Actor-rounds in which a person's action with it succeeded. */
  uses: number;
  /** Distinct people with at least one such round. */
  people: number;
}
/** A closing statistics card, computed at build time from one published archive. */
export interface CinemaStats {
  run: string;
  /** The last recorded round. */
  through: number;
  rounds: number;
  genesis: number;
  /** Scheduled arrivals; `arrived` when their round is within the record. */
  arrivals: { actor: string; name: string; round: number; arrived: boolean }[];
  alive: number;
  dead: number;
  /** Every recorded death, including those followed by a return. */
  deaths: number;
  capabilities: CinemaCapability[];
  cost: CinemaCost;
  /** The same measure for earlier runs, over their whole records. */
  baselines: CinemaCost[];
}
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
  /** The text is whole sentences of a longer recorded text, not all of it. */
  excerpt: boolean;
  /** Verbatim archive values shown beside the text, as [label, value]. */
  fields: [string, string][];
  goals: CinemaGoal[];
  /** The computed statistics of a `stats` beat; null for every other kind. */
  stats: CinemaStats | null;
  sources: CinemaSource[];
}
export interface CinemaPane {
  run: string;
  label: string;
}
/** A shorter selection of a shot's moments for a talk: it plays by itself. */
export interface CinemaTalk {
  /** Playing time to aim for; screens are never held too briefly to reach it. */
  seconds: number;
  /** One line under the title, where the cut needs its own. */
  summary: string;
  rounds: number[];
  beats: CinemaBeat[];
  /** Spoken lines recorded in the talk's rounds, per pane (shown or not). */
  spoken: number[];
}
export interface CinemaShot {
  id: string;
  title: string;
  summary: string;
  panes: CinemaPane[];
  /** Every round the shot shows, ascending, for prefetching verified worlds. */
  rounds: number[];
  beats: CinemaBeat[];
  talk: CinemaTalk | null;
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
  'stats',
  'source',
];
const SOURCE_KINDS: readonly CinemaSource['kind'][] = [
  'event',
  'call',
  'world',
  'development',
  'memory',
  'archive',
];
function source(value: unknown): CinemaSource {
  const s = record(value);
  const kind = SOURCE_KINDS.find((k) => k === s.kind);
  if (!kind) throw new Error('Invalid cinema source.');
  return { run: string(s.run), round: round(s.round), kind, id: string(s.id) };
}
const amount = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new Error('Invalid cinema statistic.');
  return value;
};
function cost(value: unknown): CinemaCost {
  const c = record(value);
  return {
    run: string(c.run),
    from: round(c.from),
    through: round(c.through),
    actorRounds: round(c.actorRounds),
    calls: round(c.calls),
    reserved: round(c.reserved),
    tokens: round(c.tokens),
    perActorRound: amount(c.perActorRound),
  };
}
function stats(value: unknown): CinemaStats | null {
  if (value === null || value === undefined) return null;
  const s = record(value);
  return {
    run: string(s.run),
    through: round(s.through),
    rounds: round(s.rounds),
    genesis: round(s.genesis),
    arrivals: list(s.arrivals).map((a) => {
      const arrival = record(a);
      return {
        actor: string(arrival.actor),
        name: string(arrival.name),
        round: round(arrival.round),
        arrived: arrival.arrived === true,
      };
    }),
    alive: round(s.alive),
    dead: round(s.dead),
    deaths: round(s.deaths),
    capabilities: list(s.capabilities).map((c) => {
      const capability = record(c);
      return {
        package: string(capability.package),
        name: string(capability.name),
        development: string(capability.development),
        round: round(capability.round),
        askedBy: list(capability.askedBy).map(string),
        uses: round(capability.uses),
        people: round(capability.people),
      };
    }),
    cost: cost(s.cost),
    baselines: list(s.baselines).map(cost),
  };
}

function beat(value: unknown): CinemaBeat {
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
    stats: stats(b.stats),
    sources: list(b.sources).map(source),
  };
}
function talk(value: unknown): CinemaTalk | null {
  if (value === null) return null;
  const t = record(value);
  return {
    seconds: round(t.seconds),
    summary: string(t.summary),
    rounds: list(t.rounds).map(round),
    beats: list(t.beats).map(beat),
    spoken: list(t.spoken).map(round),
  };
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
        beats: list(s.beats).map(beat),
        talk: talk(s.talk),
      };
    }),
  };
}

/** The text of a statistics card. Every number comes from the computed statistics. */
export interface CinemaStatsCard {
  tiles: { label: string; value: string; note: string }[];
  capabilities: { name: string; detail: string; use: string }[];
  /** A line for capabilities beyond the listed ones, or ''. */
  more: string;
  costs: {
    run: string;
    window: string;
    value: string;
    /** The value over the largest value shown, for the bar length. */
    share: number;
    current: boolean;
  }[];
  costNote: string;
  footer: string;
}
/** Rows of capabilities the card lists at most; beyond this the most used are listed and
 * one row summarises the rest. The page lowers it until the card fits its window. */
export const STATS_CAPABILITIES = 12;
const count = (n: number): string => n.toLocaleString('en-US');
const plural = (n: number, one: string, many: string): string =>
  `${count(n)} ${n === 1 ? one : many}`;

/**
 * The lines of a statistics card; `name` turns a person id into a display name. At most
 * `rows` rows of capabilities: all of them when they fit, else the `rows - 1` most used and
 * a row that summarises the rest.
 */
export function statsCard(
  s: CinemaStats,
  name: (id: string) => string,
  rows = STATS_CAPABILITIES,
): CinemaStatsCard {
  const arrived = s.arrivals.filter((a) => a.arrived);
  const returns = s.deaths - s.dead;
  const used = s.capabilities.filter((c) => c.uses > 0).length;
  const listed =
    s.capabilities.length <= rows
      ? s.capabilities
      : [...s.capabilities]
          .sort((a, b) => b.uses - a.uses || a.round - b.round)
          .slice(0, Math.max(0, rows - 1))
          .sort((a, b) => a.round - b.round);
  const rest = s.capabilities.filter((c) => !listed.includes(c));
  const all = [s.cost, ...s.baselines];
  const top = Math.max(...all.map((c) => c.perActorRound), 1);
  return {
    tiles: [
      {
        label: 'People',
        value: count(s.genesis + arrived.length),
        note: [
          `${count(s.genesis)} from the start`,
          ...s.arrivals.map((a) =>
            a.arrived
              ? `${a.name} joined at round ${String(a.round)}`
              : `${a.name} due at round ${String(a.round)}`,
          ),
        ].join(' · '),
      },
      {
        label: `Alive at round ${String(s.through)}`,
        value: count(s.alive),
        note: `${count(s.dead)} dead · ${
          s.deaths
            ? `${plural(s.deaths, 'death', 'deaths')}, ${count(returns)} followed by a return`
            : 'no deaths'
        }`,
      },
      {
        label: 'Rounds observed',
        value: count(s.rounds),
        note: `rounds ${String(s.cost.from)}–${String(s.through)}`,
      },
      {
        label: 'Capabilities grown',
        value: count(s.capabilities.length),
        note: `${count(used)} of ${count(s.capabilities.length)} used successfully`,
      },
    ],
    capabilities: listed.map((c) => ({
      name: c.name,
      detail: `round ${String(c.round)}${
        c.askedBy.length ? ` · asked by ${c.askedBy.map(name).join(', ')}` : ''
      }`,
      use: c.uses
        ? `used in ${plural(c.uses, 'round', 'rounds')} by ${plural(c.people, 'person', 'people')}`
        : 'no successful use yet',
    })),
    more: rest.length
      ? `${plural(rest.length, 'more capability', 'more capabilities')}, used in ${plural(
          rest.reduce((a, c) => a + c.uses, 0),
          'round',
          'rounds',
        )}`
      : '',
    costs: all.map((c, i) => ({
      run: c.run.toUpperCase(),
      window: `rounds ${String(c.from)}–${String(c.through)}`,
      value: count(Math.round(c.perActorRound)),
      share: c.perActorRound / top,
      current: i === 0,
    })),
    costNote: `${s.run.toUpperCase()}: ${count(s.cost.tokens)} tokens over ${count(s.cost.actorRounds)} actor-rounds. An actor-round is one living person in one round; tokens are measured usage, or the reservation where usage is unknown.`,
    footer: `Computed when this page was built from ${[s.run, ...s.baselines.map((b) => b.run)].map((r) => `experiment/${r}/`).join(', ')}: execution.json, replay segments and development records.`,
  };
}

/** Characters a viewer reads on a statistics card: the figures and names, not the notes. */
export function statsReading(card: CinemaStatsCard): number {
  return (
    card.tiles.reduce((a, t) => a + t.label.length + t.value.length, 0) +
    card.capabilities.reduce((a, c) => a + c.name.length + c.use.length, 0) +
    card.more.length +
    card.costs.reduce((a, c) => a + c.run.length + c.value.length, 0)
  );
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

/** The fastest a talk screen may be read: 20 characters per second plus time to find it. */
export function talkMinimum(characters: number): number {
  return Math.max(2.5, 0.7 + characters / 20);
}
/**
 * Seconds each talk screen holds. Every screen gets at least its reading time; time left
 * before the target is shared in proportion to text length, up to a slow 11 characters
 * per second. A talk cut whose minimum exceeds the target simply runs longer.
 */
export function talkHolds(
  characters: readonly number[],
  travel: number,
  target: number,
): number[] {
  const least = characters.map(talkMinimum);
  const spare = target - travel - least.reduce((a, b) => a + b, 0);
  const total = characters.reduce((a, b) => a + b, 0);
  if (spare <= 0 || total === 0) return least;
  return least.map((m, i) =>
    Math.max(
      m,
      Math.min(
        m + (spare * (characters[i] ?? 0)) / total,
        2 + (characters[i] ?? 0) / 11,
      ),
    ),
  );
}

/** Seconds the clock needs to travel forward between two recorded rounds. */
export function travelSeconds(rounds: number): number {
  return rounds <= 0 ? 0.45 : Math.min(3.2, 0.7 + rounds * 0.3);
}

/** Pixel-art props share one grid: this many art pixels per world unit. */
export const ART_PIXELS = 81;
/** Whole device pixels per art pixel at a camera scale (CSS pixels per world unit). */
export function blockSize(scale: number, dpr: number): number {
  return Math.max(1, Math.round((scale * dpr) / ART_PIXELS));
}
/** The camera scale nearest to `scale` at which an art pixel is a whole number of device
 * pixels, and at most `limit`. */
export function snapScale(
  scale: number,
  dpr: number,
  limit = Infinity,
): number {
  let block = blockSize(scale, dpr);
  while (block > 1 && (block * ART_PIXELS) / dpr > limit + 1e-6) block--;
  return (block * ART_PIXELS) / dpr;
}
