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
