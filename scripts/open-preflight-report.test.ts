import { expect, it } from 'vitest';
import { v7Clone } from '@self-evolving-world/world-core';
import { initialLongWorld } from '../apps/simulator/src/long-scenario.js';
import { openPreflight } from './open-preflight.js';

it('reports a lost life instead of failing, only when asked', () => {
  // A starving person at health 8 dies in the first round.
  const world = v7Clone(
    initialLongWorld('long-preflight', 'long-culture-v2-showcase'),
  );
  const rook = world.actors.find((a) => a.id === 'rook');
  if (!rook) throw new Error('Missing Rook');
  rook.vitals.health = 8;
  rook.vitals.satiety = 0;
  expect(() => openPreflight(3, world)).toThrow(
    'Isolated baseline lost a life: rook at 1',
  );
  expect(openPreflight(3, world, undefined, { report: true })).toMatchObject({
    report: true,
    deaths: { rook: [1] },
  });
});
