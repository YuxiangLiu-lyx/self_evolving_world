import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import {
  durableJson,
  ledgerTotals,
  readJson,
  readLedger,
} from './long-showcase-store.js';
import type { ShowcasePaths } from './long-showcase-store.js';
import { showcaseGroup } from './long-showcase-run.js';
import type { ShowcaseRoundSummary } from './long-showcase-run.js';
import { durableWrite } from './continuous-store.js';

/** Supervisor bookkeeping shown in the status file. */
export interface SupervisorRecord {
  pid: number | null;
  startedAt: string | null;
  restarts: number;
  crashes: string[];
  lastExit: { code: number | null; reason: string; at: string } | null;
  stopped: string | null;
}
export function readSupervisor(paths: ShowcasePaths): SupervisorRecord {
  const path = resolve(paths.run, 'supervisor.json');
  return existsSync(path)
    ? readJson<SupervisorRecord>(path)
    : {
        pid: null,
        startedAt: null,
        restarts: 0,
        crashes: [],
        lastExit: null,
        stopped: null,
      };
}
/** Round summaries in round order. */
export function readSummaries(paths: ShowcasePaths): ShowcaseRoundSummary[] {
  const directory = resolve(paths.run, 'rounds');
  return existsSync(directory)
    ? readdirSync(directory)
        .filter((n) => /^\d{6}\.json$/.test(n))
        .sort()
        .map((n) => readJson<ShowcaseRoundSummary>(resolve(directory, n)))
    : [];
}
/** The first round in which someone of one group saw someone of another, per pair of groups. */
export function firstContacts(summaries: readonly ShowcaseRoundSummary[]) {
  const first = new Map<
    string,
    { groups: [string, string]; tick: number; people: [string, string] }
  >();
  for (const summary of summaries)
    for (const [a, b] of summary.sightings) {
      const groups = [showcaseGroup(a), showcaseGroup(b)].sort() as [
        string,
        string,
      ];
      const key = groups.join('|');
      if (!first.has(key))
        first.set(key, { groups, tick: summary.tick, people: [a, b] });
    }
  return [...first.values()].sort((x, y) => x.tick - y.tick);
}

/** Write status.json and status.md: round, who is alive, each person's state and place,
 * capabilities grown and used, first contacts, calls and tokens against the budget, and
 * restarts. */
export function writeShowcaseStatus(
  paths: ShowcasePaths,
  state: V7Execution,
  note: string,
  hard: { calls: number; tokens: number },
  deadline: number | null,
): void {
  const summaries = readSummaries(paths),
    totals = ledgerTotals(readLedger(paths)),
    supervisor = readSupervisor(paths);
  const uses: Record<string, number> = {};
  for (const s of summaries)
    for (const [k, n] of Object.entries(s.uses)) uses[k] = (uses[k] ?? 0) + n;
  const grown = state.world.abilities.filter((a) => !a.authored);
  const status = {
    run: paths.id,
    updatedAt: new Date().toISOString(),
    note,
    phase: state.phase,
    reason: state.reason,
    round: state.world.tick,
    windowTarget: state.windowTarget,
    deadline: deadline === null ? null : new Date(deadline).toISOString(),
    alive: state.world.actors.filter((a) => a.vitals.health > 0).length,
    people: state.world.actors.map((a) => ({
      id: a.id,
      group: showcaseGroup(a.id),
      health: a.vitals.health,
      satiety: a.vitals.satiety,
      temperature: a.vitals.temperature,
      x: a.position.x,
      y: a.position.y,
      deaths: a.life?.deaths ?? 0,
      learning: a.learning?.ability ?? null,
    })),
    capabilities: grown.map((a) => ({
      id: a.id,
      revision: a.revision,
      used: uses[a.id] ?? 0,
      mastered: state.world.actors
        .filter((p) => p.mastered.includes(a.id))
        .map((p) => p.id),
    })),
    contacts: firstContacts(summaries),
    budget: {
      calls: totals.calls,
      callLimit: hard.calls,
      tokens: totals.tokens,
      tokenLimit: hard.tokens,
      unresolved: totals.unresolved,
      transportFailures: totals.failed,
      attempts: state.attempts.length,
    },
    developments: {
      handoffs: state.developments.length,
      pending:
        state.phase === 'development'
          ? {
              attempt: state.barrier?.developmentAttempt ?? null,
              requests: state.barrier?.requests ?? {},
              reviews: state.barrier?.reviews ?? [],
            }
          : null,
    },
    supervisor,
  };
  durableJson(resolve(paths.run, 'status.json'), status);
  const people = status.people
    .map(
      (p) =>
        `| ${p.id} | ${p.group} | ${p.health.toFixed(0)} | ${p.satiety.toFixed(0)} | ${p.temperature.toFixed(1)} | (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) | ${String(p.deaths)} |`,
    )
    .join('\n');
  const contacts = status.contacts.length
    ? status.contacts
        .map(
          (c) =>
            `- round ${String(c.tick)}: ${c.groups.join(' and ')} (${c.people.join(' saw ')})`,
        )
        .join('\n')
    : '- none yet';
  durableWrite(
    resolve(paths.run, 'status.md'),
    `# Showcase run ${paths.id}

Updated ${status.updatedAt}. ${note}

- Phase: ${status.phase}${status.reason ? ` (${status.reason})` : ''}
- Round: ${String(status.round)} of the window to ${String(status.windowTarget)}; deadline ${status.deadline ?? 'none'}
- Alive: ${String(status.alive)} of ${String(status.people.length)}
- Calls: ${String(totals.calls)} of ${String(hard.calls)}; tokens: ${String(totals.tokens)} of ${String(hard.tokens)}; transport failures ${String(totals.failed)}
- Development handoffs: ${String(state.developments.length)}${status.developments.pending ? `; waiting: ${String(status.developments.pending.attempt)}` : ''}
- Supervisor: ${String(supervisor.restarts)} restarts${supervisor.stopped ? `; stopped: ${supervisor.stopped}` : ''}

| Person | Group | Health | Satiety | Temperature | Place | Deaths |
| --- | --- | ---: | ---: | ---: | --- | ---: |
${people}

## Capabilities grown

${grown.length ? status.capabilities.map((c) => `- ${c.id}: used ${String(c.used)} times; mastered by ${c.mastered.join(', ') || 'nobody'}`).join('\n') : '- none yet'}

## First contacts between groups

${contacts}
`,
  );
}
