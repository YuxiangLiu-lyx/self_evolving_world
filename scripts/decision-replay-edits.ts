import {
  OPEN_LIFE_GOAL,
  ORIGINAL_GOAL,
} from '../apps/simulator/src/long-context.js';

/*
 * Pure edits of one archived ordinary request for `pnpm experiment:replay`, and the checks that
 * nothing outside the intended span changed. Nothing here reads a file, calls a model or
 * changes a simulator prompt.
 */

export type Json = null | boolean | number | string | Json[] | JsonObject;
export interface JsonObject {
  [key: string]: Json | undefined;
}
/** The parts of a bounded ordinary request that the edits read. */
export interface ReplayRequest {
  model: string;
  store: boolean;
  stream: boolean;
  max_output_tokens: number;
  instructions: string;
  input: { role: string; content: string }[];
  text: unknown;
}

const isObject = (value: unknown): value is JsonObject =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const asObject = (value: unknown, name: string): JsonObject => {
  if (!isObject(value)) throw new Error(`Expected an object: ${name}`);
  return value;
};
export function contentOf(request: ReplayRequest): JsonObject {
  const content = request.input[0]?.content;
  if (request.input.length !== 1 || content === undefined)
    throw new Error('Expected exactly one user input.');
  const value = JSON.parse(content) as unknown;
  if (JSON.stringify(value) !== content)
    throw new Error('The user input does not survive a JSON round trip.');
  return asObject(value, 'user input');
}
const withContent = (
  request: ReplayRequest,
  content: JsonObject,
  instructions = request.instructions,
): ReplayRequest => ({
  ...request,
  instructions,
  input: request.input.map((i) => ({ ...i, content: JSON.stringify(content) })),
});

// ---------------------------------------------------------------------------------------------
// Differences

/** JSON paths whose values differ, at the deepest differing level. */
export function differingPaths(a: unknown, b: unknown, path = ''): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length)
    return a.flatMap((x, i) =>
      differingPaths(x, b[i], `${path}[${String(i)}]`),
    );
  if (isObject(a) && isObject(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    const found = keys.flatMap((k) =>
      differingPaths(a[k], b[k], path ? `${path}.${k}` : k),
    );
    // Equal values in another order are still a different text.
    return found.length ? found : [path];
  }
  return [path];
}
const frame = (request: ReplayRequest) =>
  JSON.stringify({ ...request, instructions: '', input: [] });

// ---------------------------------------------------------------------------------------------
// The goal sentence

export const GOAL_ARMS = ['OLD', 'OPEN', 'OPEN-NOLEAN'] as const;
export type GoalArm = (typeof GOAL_ARMS)[number];
const leaningSentence = (leaning: string) => ` You tend to value ${leaning}.`;
/** What follows the goal in every culture prompt; it stays in every arm. */
const CULTURE_SENTENCE =
  ' Names, stories, views, values, explanations and impressions of other people are your own: form, share, revise or drop them freely; they need no evidence. Physical facts need evidence: never invent resources, completed progress or physical effects.';

export function actorLeaning(content: JsonObject): string {
  const packet = asObject(content.packet, 'packet');
  const memory = asObject(packet.memory, 'packet.memory');
  const leaning = asObject(memory.tendencies, 'tendencies').leaning;
  if (typeof leaning !== 'string' || !leaning)
    throw new Error('The actor has no recorded leaning.');
  return leaning;
}
/** The goal (and leaning) text at the start of a culture prompt. */
export function goalBlock(instructions: string, leaning: string): string {
  const blocks = [
    ORIGINAL_GOAL,
    `${OPEN_LIFE_GOAL}${leaningSentence(leaning)}`,
    OPEN_LIFE_GOAL,
  ];
  const found = blocks.find((b) =>
    instructions.startsWith(`${b}${CULTURE_SENTENCE}`),
  );
  if (!found)
    throw new Error(
      'The prompt does not start with a known goal followed by the culture sentence.',
    );
  return found;
}
export const armBlock = (arm: GoalArm, leaning: string): string =>
  arm === 'OLD'
    ? ORIGINAL_GOAL
    : arm === 'OPEN'
      ? `${OPEN_LIFE_GOAL}${leaningSentence(leaning)}`
      : OPEN_LIFE_GOAL;

/**
 * Replaces the goal sentence by one arm's sentence wherever the request states it: at the start
 * of the instructions, in its copy `packet.goal`, and in the markers `longContext.goal` and
 * `longContext.leaning` that accompany the open goal. The result is the request the simulator
 * would build for the same state under that goal (checked by the caller).
 */
export function goal(request: ReplayRequest, arm: GoalArm): ReplayRequest {
  const content = contentOf(request);
  const leaning = actorLeaning(content);
  const context = asObject(content.longContext, 'longContext');
  if (context.voice !== true || context.role !== 'ordinary')
    throw new Error('The goal edit needs an ordinary culture input.');
  const entries = Object.entries(context).filter(
    ([k]) => k !== 'goal' && k !== 'leaning',
  );
  const edited: JsonObject = {};
  for (const [key, value] of entries) {
    edited[key] = value;
    if (key === 'voice' && arm !== 'OLD') {
      edited.goal = 'open';
      if (arm === 'OPEN') edited.leaning = leaning;
    }
  }
  const before = goalBlock(request.instructions, leaning);
  const result = withContent(
    request,
    {
      ...content,
      longContext: edited,
      packet: {
        ...asObject(content.packet, 'packet'),
        goal: arm === 'OLD' ? ORIGINAL_GOAL : OPEN_LIFE_GOAL,
      },
    },
    armBlock(arm, leaning) + request.instructions.slice(before.length),
  );
  assertGoalEdit(request, result, arm);
  return result;
}
export const GOAL_PATHS = [
  'longContext.goal',
  'longContext.leaning',
  'packet.goal',
] as const;
/** Fails unless the two requests differ in the goal span only. */
export function assertGoalEdit(
  before: ReplayRequest,
  after: ReplayRequest,
  arm: GoalArm,
): void {
  if (frame(before) !== frame(after))
    throw new Error('The goal edit changed the model, limits or schema.');
  const a = contentOf(before),
    b = contentOf(after);
  const leaning = actorLeaning(a);
  const from = goalBlock(before.instructions, leaning),
    to = goalBlock(after.instructions, leaning);
  if (to !== armBlock(arm, leaning))
    throw new Error(`The edited instructions do not state the ${arm} goal.`);
  if (
    before.instructions.slice(from.length) !==
    after.instructions.slice(to.length)
  )
    throw new Error('The goal edit changed the instructions after the goal.');
  const outside = differingPaths(a, b).filter(
    (p) => !(GOAL_PATHS as readonly string[]).includes(p),
  );
  if (outside.length)
    throw new Error(`The goal edit touched ${outside.join(', ')}.`);
  const other = arm === 'OLD' ? OPEN_LIFE_GOAL : ORIGINAL_GOAL;
  if (JSON.stringify(after).includes(other))
    throw new Error('The other goal sentence is still in the request.');
}

// ---------------------------------------------------------------------------------------------
// One remembered item

export interface Note {
  pitch: number;
  beats: number;
}
/** What identifies one remembered item in an input. */
export interface Item {
  /** Recorded ids of the item: its events, its sign, its bout. */
  ids: string[];
  /** Distinctive words, compared without case. */
  texts: string[];
  /** A melody's exact notes. */
  phrase?: Note[];
  /** Other recorded names that contain a distinctive word and are not this item. */
  spare?: string[];
}
export interface Replacement {
  /** Exact spellings and what replaces them; each pair has the same length. */
  texts: [string, string][];
  phrase?: Note[];
}
export interface ItemEdit {
  request: ReplayRequest;
  /** Paths of the removed or rewritten records. */
  paths: string[];
}

export const isPhrase = (value: unknown): value is Note[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(
    (n) =>
      isObject(n) && typeof n.pitch === 'number' && typeof n.beats === 'number',
  );
export const phraseText = (notes: readonly Note[]): string =>
  JSON.stringify(notes.map((n) => ({ pitch: n.pitch, beats: n.beats })));

function leaves(value: unknown, found: string[] = []): string[] {
  if (typeof value === 'string') found.push(value);
  else if (isPhrase(value)) found.push(phraseText(value));
  else if (Array.isArray(value)) value.forEach((v) => leaves(v, found));
  else if (isObject(value))
    for (const [k, v] of Object.entries(value)) {
      found.push(k);
      leaves(v, found);
    }
  return found;
}
const idPattern = (id: string) =>
  new RegExp(`(?<![\\w-])${id.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`);
/** Every trace of the item in a value: an id, a distinctive word or the phrase. */
export function traces(value: unknown, item: Item): string[] {
  const all = leaves(value);
  const found = new Set<string>();
  for (const leaf of all) {
    for (const id of item.ids) if (idPattern(id).test(leaf)) found.add(id);
    let words = leaf.toLowerCase();
    for (const s of item.spare ?? [])
      words = words.replaceAll(s.toLowerCase(), ' ');
    for (const t of item.texts)
      if (words.includes(t.toLowerCase())) found.add(t);
    if (item.phrase && leaf.includes(phraseText(item.phrase)))
      found.add('phrase');
  }
  return [...found];
}

interface Listing {
  path: string;
  records: Json[];
  replace: (records: Json[]) => void;
}
/** The lists of an input that hold remembered, heard, observed or retrieved records. */
function listings(content: JsonObject): Listing[] {
  const found: Listing[] = [];
  const add = (owner: unknown, key: string, path: string): void => {
    if (!isObject(owner)) return;
    const value = owner[key];
    if (Array.isArray(value) && !isPhrase(value))
      found.push({
        path: `${path}.${key}`,
        records: value,
        replace: (records) => {
          const removed = value.length - records.length;
          owner[key] = records;
          // A paged listing states how many records exist and where its next page starts.
          if (key === 'records' && removed) {
            if (typeof owner.total === 'number') owner.total -= removed;
            if (typeof owner.next === 'number') owner.next -= removed;
          }
        },
      });
    else if (isObject(value)) add(value, 'records', `${path}.${key}`);
  };
  const packet = asObject(content.packet, 'packet');
  const { memory, observation } = packet;
  for (const key of [
    'views',
    'heard',
    'offers',
    'recentMessages',
    'knowledge',
    'records',
    'remembered',
  ])
    add(memory, key, 'packet.memory');
  for (const key of ['signs', 'objects', 'ground', 'events'])
    add(observation, key, 'packet.observation');
  if (Array.isArray(content.retrieval))
    content.retrieval.forEach((r, i) => {
      add(r, 'records', `retrieval[${String(i)}]`);
    });
  return found;
}
/** The ids by which one record is known elsewhere in the input. */
function ownIds(record: unknown): string[] {
  const found: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isObject(value))
      for (const [k, v] of Object.entries(value)) {
        if (
          ['id', 'source', 'bout', 'event'].includes(k) &&
          typeof v === 'string' &&
          /^(event|sign|voice)-/.test(v)
        )
          found.push(v);
        else visit(v);
      }
  };
  visit(record);
  return found;
}

const clone = (value: JsonObject): JsonObject =>
  JSON.parse(JSON.stringify(value)) as JsonObject;

/**
 * Removes every record that carries the item, with every record known by the removed records'
 * ids, and fails if a trace of the item remains anywhere in the request.
 */
export function ablate(request: ReplayRequest, item: Item): ItemEdit {
  const before = contentOf(request),
    content = clone(before),
    paths: string[] = [],
    known: Item = { ...item, ids: [...item.ids] };
  for (;;) {
    const ids = new Set(known.ids);
    let removed = false;
    for (const list of listings(content)) {
      const kept = list.records.filter((r) => {
        if (!traces(r, known).length) return true;
        for (const id of ownIds(r)) ids.add(id);
        return false;
      });
      if (kept.length === list.records.length) continue;
      list.replace(kept);
      paths.push(
        `${list.path}: ${String(list.records.length - kept.length)} removed`,
      );
      removed = true;
    }
    known.ids = [...ids];
    if (!removed) break;
  }
  const result = withContent(request, content);
  assertAblated(request, result, known);
  return { request: result, paths };
}
/** Fails unless `after` is `before` without whole records, and without a trace of the item. */
export function assertAblated(
  before: ReplayRequest,
  after: ReplayRequest,
  item: Item,
): void {
  if (
    frame(before) !== frame(after) ||
    before.instructions !== after.instructions
  )
    throw new Error('The ablation changed something besides the input.');
  const a = contentOf(before),
    b = contentOf(after);
  const left = [...traces(b, item), ...traces(after.instructions, item)];
  if (left.length)
    throw new Error(`Traces of the ablated item remain: ${left.join(', ')}.`);
  const rest = listings(b);
  const origin = listings(a);
  if (rest.map((l) => l.path).join() !== origin.map((l) => l.path).join())
    throw new Error('The ablation changed which lists exist.');
  for (const [i, list] of origin.entries()) {
    const kept = (rest[i]?.records ?? []).map((r) => JSON.stringify(r));
    let next = 0;
    const missing = list.records.filter((r) => {
      if (JSON.stringify(r) !== kept[next]) return true;
      next++;
      return false;
    });
    if (next !== kept.length)
      throw new Error(`The ablation rewrote a record of ${list.path}.`);
    if (missing.some((r) => !traces(r, item).length))
      throw new Error(`The ablation removed another record of ${list.path}.`);
    // Put the records back: everything else must be the same text.
    list.replace([]);
    rest[i]?.replace([]);
  }
  const outside = differingPaths(a, b);
  if (outside.length)
    throw new Error(`The ablation touched ${outside.join(', ')}.`);
}

/** Rewrites the item's words and phrase in one string, in either direction. */
function rewrite(
  text: string,
  item: Item,
  pairs: readonly [string, string][],
  phrases: readonly [string, string] | null,
): string {
  const spared = (item.spare ?? []).flatMap((s) => {
    const at: [number, number][] = [];
    for (let i = text.indexOf(s); i >= 0; i = text.indexOf(s, i + 1))
      at.push([i, i + s.length]);
    return at;
  });
  let result = text;
  for (const [from, to] of pairs) {
    if (from.length !== to.length)
      throw new Error(`The replacement of "${from}" has another length.`);
    for (let i = text.indexOf(from); i >= 0; i = text.indexOf(from, i + 1))
      if (!spared.some(([a, b]) => i < b && i + from.length > a))
        result = result.slice(0, i) + to + result.slice(i + to.length);
  }
  if (phrases) {
    const [from, to] = phrases;
    if (from.length !== to.length)
      throw new Error('The replacement phrase has another serialized length.');
    result = result.replaceAll(from, to);
    // The first part of a paged record can end inside the phrase.
    const marker = '"phrase":';
    const at = result.lastIndexOf(marker);
    const tail = at < 0 ? '' : result.slice(at + marker.length);
    if (tail && tail.length < from.length && from.startsWith(tail))
      result = result.slice(0, at + marker.length) + to.slice(0, tail.length);
  }
  return result;
}
function rewritten(
  value: Json,
  change: (text: string) => string,
  phrases: readonly [string, string] | null,
): Json {
  if (typeof value === 'string') return change(value);
  if (isPhrase(value))
    return phrases && phraseText(value) === phrases[0]
      ? (JSON.parse(phrases[1]) as Json)
      : value;
  if (Array.isArray(value))
    return value.map((v) => rewritten(v, change, phrases));
  if (isObject(value))
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        v === undefined ? v : rewritten(v, change, phrases),
      ]),
    );
  return value;
}

/**
 * Replaces the distinctive content of the item in every record that carries it, keeping ids,
 * speakers and everything else, and fails if the original content remains.
 */
export function swap(
  request: ReplayRequest,
  item: Item,
  replacement: Replacement,
): ItemEdit {
  const before = contentOf(request),
    content = clone(before),
    paths: string[] = [];
  const phrases: [string, string] | null =
    item.phrase && replacement.phrase
      ? [phraseText(item.phrase), phraseText(replacement.phrase)]
      : null;
  for (const { path, records } of listings(content))
    records.forEach((record, i) => {
      if (!traces(record, item).length) return;
      const value = rewritten(
        record,
        (text) => rewrite(text, item, replacement.texts, phrases),
        phrases,
      );
      if (JSON.stringify(value) === JSON.stringify(record)) return;
      records[i] = value;
      paths.push(`${path}[${String(i)}]`);
    });
  const result = withContent(request, content);
  assertSwapped(request, result, item, replacement, paths);
  return { request: result, paths };
}
/** The item's words after the swap, for the inverse check and the no-trace check. */
const swappedItem = (item: Item, replacement: Replacement): Item => ({
  ids: [],
  texts: replacement.texts.map(([, to]) => to),
  ...(replacement.phrase ? { phrase: replacement.phrase } : {}),
  ...(item.spare ? { spare: item.spare } : {}),
});
export function assertSwapped(
  before: ReplayRequest,
  after: ReplayRequest,
  item: Item,
  replacement: Replacement,
  paths: readonly string[],
): void {
  if (
    frame(before) !== frame(after) ||
    before.instructions !== after.instructions
  )
    throw new Error('The swap changed something besides the input.');
  const a = contentOf(before),
    b = contentOf(after);
  if (traces(a, swappedItem(item, replacement)).length)
    throw new Error('The replacement already occurs in the recorded input.');
  const left = traces(b, { ...item, ids: [] });
  if (left.length)
    throw new Error(`The swapped item remains: ${left.join(', ')}.`);
  const outside = differingPaths(a, b).filter(
    (p) => !paths.some((q) => p === q || p.startsWith(`${q}.`)),
  );
  if (outside.length)
    throw new Error(`The swap touched ${outside.join(', ')}.`);
  if (JSON.stringify(a).length !== JSON.stringify(b).length)
    throw new Error('The swap changed the length of the input.');
  // Undoing the replacement must give the recorded input back.
  const phrases: [string, string] | null =
    item.phrase && replacement.phrase
      ? [phraseText(replacement.phrase), phraseText(item.phrase)]
      : null;
  const back = rewritten(
    b,
    (text) =>
      rewrite(
        text,
        item,
        replacement.texts.map(([from, to]) => [to, from] as [string, string]),
        phrases,
      ),
    phrases,
  );
  if (JSON.stringify(back) !== JSON.stringify(a))
    throw new Error('Undoing the swap does not restore the recorded input.');
}
