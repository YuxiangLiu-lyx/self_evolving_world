import type { SpeechRecord } from './continuous-speech.js';

/**
 * Plain data and text of the local launcher page (`pnpm world`), kept apart from the DOM so
 * that tests can check them. The settings mirror `runs/<run>/config.json`, which never holds a
 * key.
 */
export type Role = 'decision' | 'world' | 'developer';
export const ROLES: readonly Role[] = ['decision', 'world', 'developer'];
export interface ProviderSettings {
  kind: string;
  model: string;
  baseUrl?: string;
  effort?: string;
}
export interface DeveloperLimits {
  turns: number;
  validations: number;
  minutes: number;
}
export type DeveloperSettings =
  | ({ mode: 'built-in'; provider: ProviderSettings } & DeveloperLimits)
  | ({
      mode: 'cli';
      cli: 'claude' | 'codex';
      model?: string;
    } & DeveloperLimits);
export interface RunSettings {
  people: { name: string; leaning: string }[];
  goal: string;
  layout: { kind: 'ring' | 'showcase' } | { kind: 'random'; seed: number };
  rounds: number;
  budget: Record<Role, number>;
  roles: {
    decision: ProviderSettings;
    world: ProviderSettings;
    developer: DeveloperSettings;
  };
}
/** A saved settings file the page offers to load, checked by the launcher. */
export interface Preset {
  name: string;
  file: string;
  config: RunSettings | null;
  error: string | null;
}

/** Run states in which the run's worker or developer is still going. */
export const GOING: readonly string[] = ['running', 'developing', 'stopping'];
export const isGoing = (state: string | null | undefined): boolean =>
  !!state && GOING.includes(state);

const PROVIDERS: Readonly<Record<string, string>> = {
  'chatgpt-signin': 'ChatGPT sign-in',
  'openai-compatible': 'OpenAI-compatible',
  anthropic: 'Anthropic',
};
function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
/** "ChatGPT sign-in, gpt-6.1-sol" or "Anthropic, claude-haiku-5-5 (low effort)". */
export function providerSummary(p: ProviderSettings): string {
  const name = PROVIDERS[p.kind] ?? p.kind;
  const where =
    p.kind === 'openai-compatible' && p.baseUrl ? ` at ${host(p.baseUrl)}` : '';
  const effort = p.effort ? ` (${p.effort} effort)` : '';
  return `${name}${where}, ${p.model || 'no model'}${effort}`;
}
/** One line with the provider and model of every role, shown before a run starts. */
export function roleSummary(c: RunSettings): string {
  const d = c.roles.developer;
  const developer =
    d.mode === 'built-in'
      ? `built-in on ${providerSummary(d.provider)}`
      : `${d.cli === 'claude' ? 'Claude Code CLI' : 'Codex CLI'}${d.model ? `, ${d.model}` : ', its default model'}`;
  return `Decision agents: ${providerSummary(c.roles.decision)} · World Agent: ${providerSummary(c.roles.world)} · Developer: ${developer} (${String(d.turns)} replies, ${String(d.minutes)} min per handoff)`;
}
/** "3 people, 30 rounds, ring layout". */
export function worldSummary(c: RunSettings): string {
  const layout =
    c.layout.kind === 'random'
      ? `random layout (seed ${String(c.layout.seed)})`
      : c.layout.kind === 'ring'
        ? 'ring layout'
        : 'four-settlement layout';
  return `${String(c.people.length)} people, ${String(c.rounds)} rounds, ${layout}`;
}

/** How long a person's latest words stay on the live map, and a new capability's banner. */
export const WORDS_MS = 8000;
export const BANNER_MS = 10_000;
export interface HeldWords {
  record: SpeechRecord;
  since: number;
}
/**
 * Each person's latest words, shown for `hold` ms after the page first saw them. `held` is
 * updated in place and keeps one entry per person, so that words already shown never come back
 * while they stay in the run's recent words. The result is in the order first seen.
 */
export function holdWords(
  held: Map<string, HeldWords>,
  records: readonly SpeechRecord[],
  now: number,
  hold = WORDS_MS,
): SpeechRecord[] {
  const latest = new Map<string, SpeechRecord>();
  for (const r of records) {
    const before = latest.get(r.speaker);
    if (!before || r.tick >= before.tick) latest.set(r.speaker, r);
  }
  for (const [speaker, record] of latest) {
    const old = held.get(speaker);
    if (
      !old ||
      (old.record.event !== record.event && record.tick >= old.record.tick)
    )
      held.set(speaker, { record, since: now });
  }
  return [...held.values()]
    .filter((h) => now - h.since < hold)
    .sort((a, b) => a.since - b.since)
    .map((h) => h.record);
}

/** A capability request as the launcher's status reports it. */
export interface RequestStatus {
  tick: number;
  actor: string;
  name: string;
  ability: string | null;
  status: string;
}
export const grownKey = (r: RequestStatus): string =>
  `${String(r.tick)}|${r.actor}|${r.ability ?? r.name}`;
/** Registered capabilities in round order: what the world has grown so far. */
export function grownSoFar(
  requests: readonly RequestStatus[],
): RequestStatus[] {
  return requests
    .filter((r) => r.status === 'registered')
    .sort((a, b) => a.tick - b.tick);
}
/** "warm-shelter@1" for the banner and list; the request's own name when there is no id. */
export const capabilityName = (r: RequestStatus): string =>
  r.ability ?? (r.name || 'a capability');

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
const overlaps = (a: Box, b: Box, gap: number): boolean =>
  a.left < b.left + b.width + gap &&
  b.left < a.left + a.width + gap &&
  a.top < b.top + b.height + gap &&
  b.top < a.top + a.height + gap;
/**
 * New tops for bubbles placed over their speakers, so that no two overlap: each bubble, in the
 * given order, moves up past any earlier one it overlaps, or below it when there is no room
 * above. Left positions stay, so every tail still points at its speaker's side.
 */
export function separateBoxes(
  boxes: readonly Box[],
  height: number,
  gap = 6,
): number[] {
  const placed: Box[] = [];
  return boxes.map((box) => {
    let at = { ...box };
    for (let tries = 0; tries < boxes.length * 2; tries++) {
      const hit = placed.find((p) => overlaps(at, p, gap));
      if (!hit) break;
      const up = hit.top - at.height - gap;
      at =
        up >= 0
          ? { ...at, top: up }
          : {
              ...at,
              top: Math.min(height - at.height, hit.top + hit.height + gap),
            };
    }
    placed.push(at);
    return at.top;
  });
}

/** How long a person glides from one live snapshot to the next (shorter than one poll). */
export const MOVE_MS = 1200;
/** A request on its way to the model, as the worker's live snapshot lists it. */
export interface InFlight {
  digest: string;
  role: 'ordinary' | 'world';
  actor: string;
  /** The round the request decides. */
  round: number;
  since: string;
  /** Sent ahead of the controller, in parallel with the person it is asking now. */
  ahead: boolean;
}
