import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  continuousRegistry,
  v7Distance,
  v7Step,
} from '@self-evolving-world/world-core';
import type {
  V7Action,
  V7Point,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../apps/simulator/src/long-scenario.js';
import {
  SHOWCASE_ARRIVALS,
  SHOWCASE_COLD,
  SHOWCASE_SETTLEMENTS,
} from '../apps/simulator/src/long-showcase.js';

/**
 * Confirms the showcase distances on the actual map with the actual navigation: one person
 * walks from their start to another settlement's centre while everyone else waits, and the
 * rounds and the walked length are recorded. Writes docs/presentation/showcase-layout.json
 * and the start-layout map (.svg, and .png through the browser). No model is called.
 *
 *   pnpm exec tsx scripts/long-showcase-layout.ts
 */
const root = process.cwd();
const ROUTES: [string, string][] = [
  ['meadow', 'solitary'],
  ['meadow', 'pair'],
  ['meadow', 'harsh'],
  ['harsh', 'meadow'],
  ['pair', 'meadow'],
  ['solitary', 'meadow'],
  ['pair', 'harsh'],
  ['pair', 'solitary'],
];
const settlement = (id: string) => {
  const found = SHOWCASE_SETTLEMENTS.find((s) => s.id === id);
  if (!found) throw new Error(`Unknown settlement ${id}.`);
  return found;
};
/** A simple walker: navigation goes only through observed ground, so the walker hops about
 * four units at a time toward the goal and turns away from water or a blocked hop. */
function walk(
  genesis: V7World,
  walker: string,
  goal: V7Point,
): { rounds: number; length: number; arrived: boolean; path: V7Point[] } {
  let world = genesis;
  const registry = continuousRegistry(world);
  const path: V7Point[] = [];
  let length = 0,
    hop: V7Point | null = null,
    turn = 0,
    resting = false;
  const TURNS = [0, 25, -25, 50, -50, 75, -75, 100, -100, 130, -130];
  for (let round = 1; round <= 200; round++) {
    const actor = world.actors.find((a) => a.id === walker);
    if (!actor) throw new Error(`Unknown walker ${walker}.`);
    path.push({ ...actor.position });
    if (v7Distance(actor.position, goal) < 1.5)
      return { rounds: round - 1, length, arrived: true, path };
    if (!hop || v7Distance(actor.position, hop) < 0.3) {
      const base = Math.atan2(
        goal.y - actor.position.y,
        goal.x - actor.position.x,
      );
      const reach = Math.min(4, v7Distance(actor.position, goal));
      for (let k = 0; k < TURNS.length; k++) {
        const angle =
          base + ((TURNS[(turn + k) % TURNS.length] ?? 0) * Math.PI) / 180;
        const candidate = {
          x: Math.min(
            world.config.width - 1,
            Math.max(1, actor.position.x + Math.cos(angle) * reach),
          ),
          y: Math.min(
            world.config.height - 1,
            Math.max(1, actor.position.y + Math.sin(angle) * reach),
          ),
        };
        if (
          world.terrain[Math.floor(candidate.y)]?.[Math.floor(candidate.x)] !==
          '~'
        ) {
          hop = candidate;
          break;
        }
      }
    }
    // Walking costs energy: rest when it runs low, as people do.
    resting = actor.vitals.energy < 4 || (resting && actor.vitals.energy < 30);
    const actions: Record<string, V7Action> = Object.fromEntries(
      world.actors.map((a) => [
        a.id,
        a.id === walker && resting
          ? { interface: 'rest', args: {} }
          : a.id === walker && hop
            ? {
                interface: 'navigate',
                args: { target: '', x: hop.x, y: hop.y },
              }
            : { interface: 'wait', args: {} },
      ]),
    );
    const result = v7Step(world, actions, registry);
    if (result.paused) throw new Error(result.paused);
    const moved = result.world.actors.find((a) => a.id === walker);
    const step = moved ? v7Distance(actor.position, moved.position) : 0;
    length += step;
    // A failed hop: try the next turn from the same place.
    if (
      step < 1e-6 &&
      !result.world.events.some(
        (e) => e.actor === walker && e.type === 'arrived',
      )
    ) {
      hop = null;
      turn += 1;
    } else if (step > 0) turn = 0;
    world = result.world;
  }
  return { rounds: 200, length, arrived: false, path };
}

const genesis = initialLongWorld('long-ex99', 'long-culture-v2-showcase');
// Goals a little off each centre, on open ground beside the start ring.
const goalOf = (id: string): V7Point => {
  const c = settlement(id).center;
  return { x: c.x + 0.4, y: c.y + 1.2 };
};
const routes = ROUTES.map(([from, to]) => {
  const walker = settlement(from).people[0] ?? '';
  const result = walk(genesis, walker, goalOf(to));
  const start = genesis.actors.find((a) => a.id === walker)?.position;
  return {
    from,
    to,
    walker,
    straight:
      Math.round(v7Distance(start ?? goalOf(from), goalOf(to)) * 10) / 10,
    walked: Math.round(result.length * 10) / 10,
    rounds: result.rounds,
    arrived: result.arrived,
    path: result.path.map((p) => [
      Math.round(p.x * 100) / 100,
      Math.round(p.y * 100) / 100,
    ]),
  };
});
for (const r of routes)
  console.log(
    `${r.from} -> ${r.to} (${r.walker}): straight ${String(r.straight)}, walked ${String(r.walked)} in ${String(r.rounds)} rounds${r.arrived ? '' : ' (not arrived)'}`,
  );
const summary = {
  note: 'One person walks from their start to the other settlement while everyone else waits; actual terrain, obstacles and navigation of the showcase genesis. Vision and hearing reach 5 units; walking speed is at most 0.8 per round.',
  settlements: SHOWCASE_SETTLEMENTS.map((s) => ({
    id: s.id,
    center: s.center,
    people: s.people,
  })),
  cold: SHOWCASE_COLD,
  arrivals: SHOWCASE_ARRIVALS,
  routes,
};
writeFileSync(
  resolve(root, 'docs/presentation/showcase-layout.json'),
  JSON.stringify(summary, null, 1) + '\n',
);

// ---- The start-layout map ----------------------------------------------------------------
const S = 22; // pixels per unit
const W = genesis.config.width * S,
  H = genesis.config.height * S;
const ground: Record<string, string> = {
  f: '#2f5d3a',
  '.': '#8fb069',
  ',': '#6f9a5a',
  '~': '#3d7bb5',
  '=': '#8aa6b8',
  ':': '#9a958c',
};
const COLORS: Record<string, string> = {
  meadow: '#f2c14e',
  pair: '#e07a5f',
  solitary: '#b08fd8',
  harsh: '#7fd1e8',
};
const NAMES: Record<string, string> = {
  meadow: 'Meadow (4)',
  pair: 'Pair (2)',
  solitary: 'Solitary (1)',
  harsh: 'Cold basin (3)',
};
const cells: string[] = [];
genesis.terrain.forEach((row, y) => {
  Array.from({ length: row.length }, (_, x) => row.charAt(x)).forEach(
    (c, x) => {
      cells.push(
        `<rect x="${String(x * S)}" y="${String(y * S)}" width="${String(S)}" height="${String(S)}" fill="${ground[c] ?? '#8fb069'}"/>`,
      );
    },
  );
});
const owner = (id: string) => {
  const index = /^commons-[a-z]+-(\d+)-/.exec(id)?.[1];
  const person = index === undefined ? null : genesis.actors[Number(index)]?.id;
  return SHOWCASE_SETTLEMENTS.find((s) => person && s.people.includes(person))
    ?.id;
};
const objects = genesis.objects
  .map((o) => {
    const x = o.spatial.x * S,
      y = o.spatial.y * S;
    if (o.kind === 'cave')
      return `<circle cx="${String(x)}" cy="${String(y)}" r="${String(S * 0.9)}" fill="#3b3530" stroke="#111" stroke-width="2"/>`;
    if (o.kind === 'animal')
      return `<text x="${String(x)}" y="${String(y + 6)}" font-size="18" text-anchor="middle">${o.id.startsWith('wolf') ? '🐺' : o.id.startsWith('boar') ? '🐗' : '🦌'}</text>`;
    const food =
      (genesis.resources.find((r) => r.id === o.data.resource)?.nutrition ??
        0) > 0;
    if (!food || Number(o.data.stock) <= 0) return '';
    const group = owner(o.id);
    if (group)
      return `<circle cx="${String(x)}" cy="${String(y)}" r="${String(S * 0.34)}" fill="${COLORS[group] ?? '#fff'}" stroke="#222" stroke-width="1.5"/>`;
    if (o.id.startsWith('wild-'))
      return `<circle cx="${String(x)}" cy="${String(y)}" r="${String(S * 0.26)}" fill="#ffffff" stroke="#222" stroke-width="1.5"/>`;
    return `<circle cx="${String(x)}" cy="${String(y)}" r="${String(S * 0.14)}" fill="#e9e3c9" opacity="0.8"/>`;
  })
  .join('');
const trails = routes
  .filter((r) => ['harsh', 'pair', 'solitary'].includes(r.from))
  .filter((r) => r.to === 'meadow')
  .map(
    (r) =>
      `<polyline points="${r.path.map(([x, y]) => `${String((x ?? 0) * S)},${String((y ?? 0) * S)}`).join(' ')}" fill="none" stroke="#ffffff" stroke-width="3" stroke-dasharray="8 6" opacity="0.85"/>`,
  )
  .join('');
const people = genesis.actors
  .map((a) => {
    const group = SHOWCASE_SETTLEMENTS.find((s) => s.people.includes(a.id))?.id;
    return `<circle cx="${String(a.position.x * S)}" cy="${String(a.position.y * S)}" r="${String(S * 0.42)}" fill="${COLORS[group ?? ''] ?? '#fff'}" stroke="#000" stroke-width="2.5"/><text x="${String(a.position.x * S)}" y="${String(a.position.y * S - S * 0.65)}" font-size="15" font-weight="700" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${a.name}</text>`;
  })
  .join('');
const labels = SHOWCASE_SETTLEMENTS.map(
  (s) =>
    `<text x="${String(s.center.x * S)}" y="${String((s.center.y + (s.id === 'harsh' ? 5 : -3.6)) * S)}" font-size="26" font-weight="800" text-anchor="middle" fill="${COLORS[s.id] ?? '#fff'}" stroke="#000" stroke-width="5" paint-order="stroke">${NAMES[s.id] ?? s.id}</text>`,
).join('');
const arrivals = SHOWCASE_ARRIVALS.map(
  (a) =>
    `<text x="${String(a.at.x * S)}" y="${String(a.at.y * S + 9)}" font-size="30" font-weight="900" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="4" paint-order="stroke">+</text><text x="${String(a.at.x * S)}" y="${String(a.at.y * S + 34)}" font-size="15" font-weight="700" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${a.id.charAt(0).toUpperCase() + a.id.slice(1)}, round ${String(a.tick)}</text>`,
).join('');
const cold = `<circle cx="${String(SHOWCASE_COLD.x * S)}" cy="${String(SHOWCASE_COLD.y * S)}" r="${String(SHOWCASE_COLD.radius * S)}" fill="#bfe6ff" opacity="0.28" stroke="#d8f1ff" stroke-width="3"/><circle cx="${String(SHOWCASE_COLD.x * S)}" cy="${String(SHOWCASE_COLD.y * S)}" r="${String((SHOWCASE_COLD.radius + SHOWCASE_COLD.fade) * S)}" fill="none" stroke="#d8f1ff" stroke-width="2" stroke-dasharray="6 6" opacity="0.8"/>`;
const legend = `<g transform="translate(12,12)"><rect width="318" height="140" rx="10" fill="#000" opacity="0.62"/><text x="14" y="26" font-size="15" fill="#fff">● settlement food  ○ small berry bush on a route</text><text x="14" y="50" font-size="15" fill="#fff">· other wild plants (unknown at the start)</text><text x="14" y="74" font-size="15" fill="#fff">blue disc: local cold (fades to the dashed ring)</text><text x="14" y="98" font-size="15" fill="#fff">dashes: walked routes toward the meadow</text><text x="14" y="122" font-size="15" fill="#fff">+ arrivals during the run</text></g>`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(W)}" height="${String(H)}" viewBox="0 0 ${String(W)} ${String(H)}" font-family="Helvetica, Arial, sans-serif">${cells.join('')}${cold}${trails}${objects}${people}${labels}${arrivals}${legend}</svg>`;
writeFileSync(resolve(root, 'docs/presentation/showcase-layout.svg'), svg);
const { chromium } = await import('@playwright/test');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
await page.screenshot({
  path: resolve(root, 'docs/presentation/showcase-layout.png'),
});
await browser.close();
console.log('Wrote docs/presentation/showcase-layout.{json,svg,png}.');
