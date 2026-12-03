import { LAUNCHER_LIMITS } from '../apps/simulator/src/long-launcher.js';
import type {
  LauncherLayout,
  LauncherPerson,
} from '../apps/simulator/src/long-launcher.js';
import { parseProviderConfig } from '../apps/simulator/src/provider-config.js';
import type { ProviderConfig } from '../apps/simulator/src/provider-config.js';

/**
 * The settings of a local run, as the page sends them and as `runs/<run>/config.json` keeps
 * them: people, goal text, layout, rounds, call budgets and a provider and model per role.
 * Keys are never part of it; a key-like field anywhere is refused.
 */
export type DeveloperRole =
  | {
      mode: 'built-in';
      provider: ProviderConfig;
      turns: number;
      validations: number;
      minutes: number;
    }
  | {
      mode: 'cli';
      cli: 'claude' | 'codex';
      model?: string;
      turns: number;
      validations: number;
      minutes: number;
    };
export interface LauncherConfig {
  version: 1;
  people: LauncherPerson[];
  goal: string;
  layout: LauncherLayout;
  rounds: number;
  budget: { decision: number; world: number; developer: number };
  roles: {
    decision: ProviderConfig;
    world: ProviderConfig;
    developer: DeveloperRole;
  };
}

const SECRET = /key|token|secret|password|authorization|bearer/i;
const record = (value: unknown, what: string): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${what} must be an object.`);
  return value as Record<string, unknown>;
};
/** Refuse any key-like field name, at any depth. */
function refuseSecrets(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      refuseSecrets(v, `${path}[${String(i)}]`);
    });
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [k, v] of Object.entries(value)) {
    if (SECRET.test(k))
      throw new Error(
        `${path}.${k}: keys are entered separately and never saved with a run.`,
      );
    refuseSecrets(v, `${path}.${k}`);
  }
}
const integer = (value: unknown, what: string, min: number, max: number) => {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    throw new Error(
      `${what} must be a whole number from ${String(min)} to ${String(max)}.`,
    );
  return value;
};
const NAME = /^[A-Za-z][A-Za-z0-9 '.-]{0,23}$/;
const LEANING = /^[A-Za-z][A-Za-z ,'-]{0,39}$/;

export function parseLauncherConfig(value: unknown): LauncherConfig {
  refuseSecrets(value, 'config');
  const raw = record(value, 'The configuration');
  if (!Array.isArray(raw.people))
    throw new Error('people must be a list of names and leanings.');
  const people = raw.people.map((p, i) => {
    const person = record(p, `Person ${String(i + 1)}`);
    const name = typeof person.name === 'string' ? person.name.trim() : '';
    const leaning =
      typeof person.leaning === 'string' ? person.leaning.trim() : '';
    if (!NAME.test(name))
      throw new Error(
        `Person ${String(i + 1)} needs a name of 1-24 letters, digits, spaces, dots, apostrophes or hyphens, starting with a letter.`,
      );
    if (!LEANING.test(leaning))
      throw new Error(
        `${name} needs a leaning of 1-40 letters (for example "calm" or "fairness").`,
      );
    return { name, leaning };
  });
  integer(
    people.length,
    'The number of people',
    LAUNCHER_LIMITS.minPeople,
    LAUNCHER_LIMITS.maxPeople,
  );
  if (new Set(people.map((p) => p.name.toLowerCase())).size !== people.length)
    throw new Error('Names must be different.');
  const goal = typeof raw.goal === 'string' ? raw.goal.trim() : '';
  if (goal.length < 10 || goal.length > 600)
    throw new Error('The goal text must be 10 to 600 characters.');
  const layoutRaw = record(raw.layout, 'layout');
  let layout: LauncherLayout;
  if (layoutRaw.kind === 'ring' || layoutRaw.kind === 'showcase')
    layout = { kind: layoutRaw.kind };
  else if (layoutRaw.kind === 'random')
    layout = {
      kind: 'random',
      seed: integer(layoutRaw.seed, 'The random seed', 1, 0xffffffff),
    };
  else throw new Error('layout.kind must be ring, showcase or random.');
  const rounds = integer(raw.rounds, 'Rounds', 1, LAUNCHER_LIMITS.maxRounds);
  const budgetRaw = record(raw.budget, 'budget');
  const budget = {
    decision: integer(
      budgetRaw.decision,
      'The decision call budget',
      1,
      1_000_000,
    ),
    world: integer(
      budgetRaw.world,
      'The World Agent call budget',
      0,
      1_000_000,
    ),
    developer: integer(
      budgetRaw.developer,
      'The developer call budget',
      0,
      1_000_000,
    ),
  };
  const roles = record(raw.roles, 'roles');
  const dev = record(roles.developer, 'roles.developer');
  const limits = {
    turns: integer(dev.turns ?? 12, 'Developer turns', 1, 50),
    validations: integer(dev.validations ?? 4, 'Developer validations', 1, 20),
    minutes: integer(dev.minutes ?? 30, 'Developer minutes', 1, 240),
  };
  let developer: DeveloperRole;
  if (dev.mode === 'cli') {
    if (dev.cli !== 'claude' && dev.cli !== 'codex')
      throw new Error('The developer CLI must be claude or codex.');
    const model =
      typeof dev.model === 'string' && dev.model.trim()
        ? dev.model.trim()
        : undefined;
    if (
      model !== undefined &&
      !/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,99}$/.test(model)
    )
      throw new Error('The developer CLI model name is invalid.');
    developer = {
      mode: 'cli',
      cli: dev.cli,
      ...(model ? { model } : {}),
      ...limits,
    };
  } else if (dev.mode === 'built-in' || dev.mode === undefined)
    developer = {
      mode: 'built-in',
      provider: parseProviderConfig(dev.provider, 'developer'),
      ...limits,
    };
  else throw new Error('The developer mode must be built-in or cli.');
  return {
    version: 1,
    people,
    goal,
    layout,
    rounds,
    budget,
    roles: {
      decision: parseProviderConfig(roles.decision, 'decision'),
      world: parseProviderConfig(roles.world, 'world'),
      developer,
    },
  };
}
