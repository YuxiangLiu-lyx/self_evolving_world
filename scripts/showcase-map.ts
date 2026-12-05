import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { V7World } from '@self-evolving-world/world-core';
import { SHOWCASE_SETTLEMENTS } from '../apps/simulator/src/long-showcase.js';
import {
  SETTLEMENT_MAP_VERSION,
  settlementMapLegend,
  settlementMapSvg,
} from '../apps/viewer/src/settlement-map.js';
import type {
  SettlementMap,
  SettlementMapArea,
  SettlementMapContact,
} from '../apps/viewer/src/settlement-map.js';
import {
  continuousRead,
  reconstructContinuousSegment,
} from './continuous-store.js';
import type { V7ReplayIndex, V7ReplaySegment } from './continuous-store.js';
import { roundSummary, showcaseGroup } from './long-showcase-run.js';
import type { ShowcaseRoundSummary } from './long-showcase-run.js';
import { firstContacts, readSummaries } from './long-showcase-status.js';
import { showcasePaths } from './long-showcase-store.js';

/**
 * The settlement map of a showcase archive: each person's trail over time, coloured by their
 * starting group, and a star where two groups first came into sight of each other. The rounds
 * come from the sealed replay of `experiment/exN` or, with `--journal`, from a running run's
 * round summaries (`validation-results/showcase/exN/rounds`). The command writes JSON data,
 * an SVG and a PNG (through the browser). The observatory publishes the same data for every
 * showcase archive (`scripts/presentation-assets.ts`). No model is called.
 *
 *   pnpm showcase:map [-- ROOT [exN [OUT_PREFIX]]] [--journal] [--through N]
 *
 * Defaults: ROOT `.`, `ex27`, the sealed replay, `docs/presentation/showcase-map`.
 */

/** The scenario of the showcase configuration (`long-culture-v2-showcase`). */
export const SHOWCASE_SCENARIO = 'culture-v2-showcase';
/** Display names of the settlements of `SHOWCASE_SETTLEMENTS`. */
export const SETTLEMENT_LABELS: Readonly<Record<string, string>> = {
  meadow: 'Meadow',
  pair: 'Pair',
  solitary: 'Solitary',
  harsh: 'Cold basin',
};
/** The slide image: 1920 × 1080, the map with its legend column. */
export const MAP_IMAGE = { width: 1920, height: 1080 };

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(path, 'utf8')) as unknown;
const r2 = (value: number): number => Math.round(value * 100) / 100;

/** Whether an archive is a showcase run: its configuration names the showcase scenario. */
export function showcaseArchive(directory: string): boolean {
  const path = resolve(directory, 'configuration.json');
  if (!existsSync(path)) return false;
  return (
    object(object(readJson(path)).longDevelopment).scenario ===
    SHOWCASE_SCENARIO
  );
}

/** The map group of a person: their settlement, or `arrival`. */
export const mapGroup = (person: string): string =>
  showcaseGroup(person).startsWith('arrival-')
    ? 'arrival'
    : showcaseGroup(person);

/**
 * Trails and first contacts from round summaries. A trail holds `[round, x, y]` for every
 * round in which the person was alive, in round order (positions to 0.01). A first contact is
 * the first round in which someone of one starting group saw someone of another
 * (`firstContacts`, as the run's status reports it), placed midway between the two.
 */
export function showcaseTrails(rounds: readonly ShowcaseRoundSummary[]): {
  trails: Record<string, [number, number, number][]>;
  contacts: SettlementMapContact[];
} {
  const ordered = [...rounds].sort((a, b) => a.tick - b.tick);
  const trails: Record<string, [number, number, number][]> = {};
  for (const summary of ordered)
    for (const [person, p] of Object.entries(summary.people))
      if (p.alive)
        (trails[person] ??= []).push([summary.tick, r2(p.x), r2(p.y)]);
  const contacts = firstContacts(ordered).map((c): SettlementMapContact => {
    const at = ordered.find((r) => r.tick === c.tick);
    const a = at?.people[c.people[0]],
      b = at?.people[c.people[1]];
    if (!a || !b)
      throw new Error(
        `First contact at round ${String(c.tick)} has no positions.`,
      );
    return {
      tick: c.tick,
      groups: c.groups,
      people: c.people,
      at: { x: r2((a.x + b.x) / 2), y: r2((a.y + b.y) / 2) },
    };
  });
  return { trails, contacts };
}

/** Round summaries of every world in the sealed replay of an archive. */
export function replaySummaries(directory: string): ShowcaseRoundSummary[] {
  const index = continuousRead<V7ReplayIndex>(
    resolve(directory, 'replay.json'),
  );
  const summaries = new Map<number, ShowcaseRoundSummary>();
  for (const part of index.segments)
    for (const world of reconstructContinuousSegment(
      continuousRead<V7ReplaySegment>(resolve(directory, part.path)),
    ))
      if (!summaries.has(world.tick))
        summaries.set(world.tick, roundSummary(world));
  return [...summaries.values()].sort((a, b) => a.tick - b.tick);
}

/** Round summaries of a run in progress: its genesis and the run's round files. */
export function journalSummaries(
  root: string,
  id: string,
): ShowcaseRoundSummary[] {
  const initial = continuousRead<V7World>(
    resolve(root, 'experiment', id, 'initial.json'),
  );
  const summaries = new Map<number, ShowcaseRoundSummary>([
    [initial.tick, roundSummary(initial)],
  ]);
  for (const s of readSummaries(showcasePaths(root, id)))
    summaries.set(s.tick, s);
  return [...summaries.values()].sort((a, b) => a.tick - b.tick);
}

/** The published map of a showcase archive from its round summaries. */
export function settlementMap(
  directory: string,
  id: string,
  rounds: readonly ShowcaseRoundSummary[],
  source: SettlementMap['source'],
): SettlementMap {
  const first = rounds[0],
    last = rounds.at(-1);
  if (!first || !last) throw new Error(`${id} has no recorded rounds.`);
  const initial = continuousRead<V7World>(resolve(directory, 'initial.json'));
  const showcase = object(
    object(
      object(readJson(resolve(directory, 'configuration.json')))
        .longDevelopment,
    ).showcase,
  );
  const list = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value) ? value.map(object) : [];
  const num = (value: unknown): number =>
    typeof value === 'number' ? value : 0;
  const arrivals = list(showcase.arrivals).map((a) => {
    const actor = object(a.actor),
      at = object(a.at);
    return {
      person: typeof actor.id === 'string' ? actor.id : '',
      name: typeof actor.name === 'string' ? actor.name : '',
      tick: num(a.tick),
      at: { x: num(at.x), y: num(at.y) },
    };
  });
  const cold = list(showcase.cold).map((c): SettlementMapArea => ({
    x: num(c.x),
    y: num(c.y),
    radius: num(c.radius),
    fade: num(c.fade),
    cold: num(c.cold),
  }));
  const { trails, contacts } = showcaseTrails(rounds);
  const people = [
    ...initial.actors.map((a) => ({ id: a.id, name: a.name })),
    ...arrivals.map((a) => ({ id: a.person, name: a.name })),
  ];
  return {
    version: SETTLEMENT_MAP_VERSION,
    id,
    source,
    from: first.tick,
    through: last.tick,
    width: initial.config.width,
    height: initial.config.height,
    terrain: initial.terrain,
    sight: initial.config.vision,
    cold,
    caves: initial.objects
      .filter((o) => o.kind === 'cave')
      .map((o) => ({ x: o.spatial.x, y: o.spatial.y })),
    settlements: SHOWCASE_SETTLEMENTS.map((s) => ({
      id: s.id,
      label: SETTLEMENT_LABELS[s.id] ?? s.id,
      center: { ...s.center },
      people: [...s.people],
    })),
    arrivals: arrivals.map((a) => ({
      person: a.person,
      tick: a.tick,
      at: a.at,
    })),
    people: people.map((p) => ({
      ...p,
      group: mapGroup(p.id),
      trail: trails[p.id] ?? [],
    })),
    contacts,
  };
}

/** Write `OUT.json` (in the repository's Prettier format, so a committed copy passes the
 * format check), `OUT.svg` and, when Playwright is installed, `OUT.png`. */
export async function writeSettlementMap(
  map: SettlementMap,
  out: string,
): Promise<string[]> {
  mkdirSync(dirname(out), { recursive: true });
  const { format, resolveConfig } = await import('prettier');
  const data = `${out}.json`;
  writeFileSync(
    data,
    await format(JSON.stringify(map), {
      ...(await resolveConfig(data)),
      filepath: data,
    }),
  );
  const svg = settlementMapSvg(map, {
    legend: true,
    pixelWidth: MAP_IMAGE.width,
  });
  writeFileSync(`${out}.svg`, svg + '\n');
  const written = [`${out}.json`, `${out}.svg`];
  if (existsSync(resolve('node_modules/@playwright/test'))) {
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: MAP_IMAGE });
      await page.setContent(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${map.id} settlement map</title></head><body style="margin:0;background:#f5f6ef">${svg}</body></html>`,
      );
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `${out}.png`,
        clip: { x: 0, y: 0, ...MAP_IMAGE },
      });
      written.push(`${out}.png`);
    } finally {
      await browser.close();
    }
  }
  return written;
}

async function main(args: string[]): Promise<void> {
  const flags = new Set(['--journal']);
  const positional: string[] = [];
  let through = Infinity;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (arg === '--') continue;
    if (arg === '--through') {
      through = Number(args[++i]);
      if (!Number.isSafeInteger(through) || through < 0)
        throw new Error('--through needs a round number.');
    } else if (!flags.has(arg)) {
      if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}.`);
      positional.push(arg);
    }
  }
  const journal = args.includes('--journal');
  const [root = '.', id = 'ex27', out = 'docs/presentation/showcase-map'] =
    positional;
  const directory = resolve(root, 'experiment', id);
  if (!showcaseArchive(directory))
    throw new Error(`${id} is not a showcase archive (${SHOWCASE_SCENARIO}).`);
  const rounds = (
    journal ? journalSummaries(root, id) : replaySummaries(directory)
  ).filter((r) => r.tick <= through);
  const map = settlementMap(
    directory,
    id,
    rounds,
    journal ? 'journal' : 'replay',
  );
  const written = await writeSettlementMap(map, resolve(out));
  const legend = settlementMapLegend(map);
  console.log(
    `${id} through round ${String(map.through)}: ${legend.none ?? `${String(legend.contacts.length)} first contacts`}; wrote ${written.join(', ')}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
