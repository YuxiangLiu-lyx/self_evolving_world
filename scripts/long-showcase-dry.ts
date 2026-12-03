import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { forestClimate, v7Distance } from '@self-evolving-world/world-core';
import type { V7World } from '@self-evolving-world/world-core';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import {
  SHOWCASE_PEOPLE,
  SHOWCASE_SETTLEMENTS,
} from '../apps/simulator/src/long-showcase.js';
import { showcaseGroup } from './long-showcase-run.js';
import {
  firstContacts,
  readSummaries,
  readSupervisor,
} from './long-showcase-status.js';
import { ledgerTotals, readJson, readLedger } from './long-showcase-store.js';
import type { ShowcasePaths } from './long-showcase-store.js';

/** The decision reasons, sorted into the triggers that caused them. Reactions reuse existing
 * reasons, so a reason that names none of the existing event types was a reaction to a person
 * coming into sight; one that names `heard` or `message`, to words. */
const EXISTING =
  /died|respawned|mastered|animal-alert|season-changed|spoiled|shelter-protection-expired|injured/;
export function triggerCounts(state: V7Execution): Record<string, number> {
  const counts: Record<string, number> = {};
  const add = (key: string) => {
    counts[key] = (counts[key] ?? 0) + 1;
  };
  for (const attempt of state.attempts.filter((a) => a.role === 'ordinary')) {
    const reason = attempt.reason;
    if (
      reason.startsWith('Important observed change requires a fresh decision')
    ) {
      if (/\bheard\b|\bmessage\b/.test(reason)) add('words (heard or message)');
      else if (EXISTING.test(reason))
        add('existing event (injury, season, ...)');
      else add('person back in sight');
    } else if (reason === 'New urgent physiological risk requires a decision.')
      add('physiology (satiety 25 or 8, health, energy, temperature)');
    else add(reason.replace(/[:.].*$/, ''));
  }
  return counts;
}
const round = (n: number) => Math.round(n * 10) / 10;
function worldAt(paths: ShowcasePaths, tick: number): V7World | null {
  const path = resolve(
    paths.journal,
    'rounds',
    `${String(tick).padStart(6, '0')}.json`,
  );
  return existsSync(path)
    ? readJson<{ state: V7Execution }>(path).state.world
    : null;
}
/** Food left in each settlement's own sources. */
function food(world: V7World): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const o of world.objects) {
    const index = /^commons-[a-z]+-(\d+)-/.exec(o.id)?.[1];
    if (index === undefined) continue;
    const person = SHOWCASE_PEOPLE[Number(index)]?.id ?? '';
    const group = showcaseGroup(person);
    const nutrition =
      world.resources.find((r) => r.id === o.data.resource)?.nutrition ?? 0;
    totals[group] = (totals[group] ?? 0) + Number(o.data.stock) * nutrition;
  }
  return totals;
}

/** What the dry run confirms, from its files alone. */
export function showcaseDryReport(
  paths: ShowcasePaths,
  rounds: number,
  reason: string,
) {
  const state = readJson<V7Execution>(resolve(paths.archive, 'execution.json'));
  const genesis = worldAt(paths, 1);
  const ticks = [1, Math.floor(rounds / 2), rounds];
  const log = existsSync(resolve(paths.run, 'fixture.log'))
    ? readFileSync(resolve(paths.run, 'fixture.log'), 'utf8').trim().split('\n')
    : [];
  const estimates = state.attempts
    .filter((a) => a.role === 'ordinary')
    .map((a) => a.requestMeasure?.inputEstimate ?? 0);
  return {
    note: 'Stub policy under the real supervisor, with one SIGKILL of the worker in mid-run and one development handoff. No model was called; behaviour is the stub’s, not an agent’s.',
    rounds,
    supervisor: { result: reason, restarts: readSupervisor(paths).restarts },
    rebuilds: log.filter((l) => l.startsWith('Rebuilt')),
    checkpoints: readdirSync(resolve(paths.run, 'checkpoints')).filter((n) =>
      n.endsWith('.json'),
    ).length,
    spawns: SHOWCASE_SETTLEMENTS.map((s) => ({
      group: s.id,
      people: (genesis?.actors ?? [])
        .filter((a) => s.people.includes(a.id))
        .map((a) => ({
          id: a.id,
          x: round(a.position.x),
          y: round(a.position.y),
          fromCenter: round(v7Distance(a.position, s.center)),
        })),
    })),
    arrivals: state.world.actors
      .filter((a) => a.bornAt > 0)
      .map((a) => ({ id: a.id, bornAt: a.bornAt })),
    climate: ticks.map((tick) => {
      const world = worldAt(paths, tick);
      if (!world) return { tick };
      return {
        tick,
        season: world.state.season,
        pressure: round(
          forestClimate(world, { x: 14, y: 15 }).pressure?.intensity ?? 0,
        ),
        ambient: Object.fromEntries(
          SHOWCASE_SETTLEMENTS.map((s) => [
            s.id,
            round(forestClimate(world, s.center).temperature),
          ]),
        ),
        body: Object.fromEntries(
          SHOWCASE_SETTLEMENTS.map((s) => {
            const people = world.actors.filter((a) => s.people.includes(a.id));
            return [
              s.id,
              round(
                people.reduce((n, a) => n + a.vitals.temperature, 0) /
                  Math.max(1, people.length),
              ),
            ];
          }),
        ),
        foodNutrition: food(world),
      };
    }),
    triggers: triggerCounts(state),
    contacts: firstContacts(readSummaries(paths)),
    final: state.world.actors.map((a) => ({
      id: a.id,
      group: showcaseGroup(a.id),
      health: round(a.vitals.health),
      satiety: round(a.vitals.satiety),
      deaths: a.life?.deaths ?? 0,
    })),
    calls: ledgerTotals(readLedger(paths)),
    ordinaryInputEstimate: {
      mean: Math.round(
        estimates.reduce((n, x) => n + x, 0) / Math.max(1, estimates.length),
      ),
      max: Math.max(0, ...estimates),
    },
  };
}
