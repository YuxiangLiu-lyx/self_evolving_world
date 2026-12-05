import { describe, expect, it } from 'vitest';
import { v7Distance, v7Signature } from '@self-evolving-world/world-core';
import { continuousRequest } from '../src/continuous-provider.js';
import { longOrdinaryInput } from '../src/long-context.js';
import {
  DEFAULT_PEOPLE,
  launcherGoalEdit,
  launcherIds,
  launcherRunWorld,
  launcherWorld,
  OPEN_GOAL_TEXT,
} from '../src/long-launcher.js';
import { initialLongWorld } from '../src/long-scenario.js';
import { SHOWCASE_LAYOUT } from '../src/long-showcase.js';

const scope = 'run-launcher-test';
const tendencies = (actor: { extensionState: Record<string, unknown> }) =>
  actor.extensionState['long:tendencies'] as { leaning?: string };

describe('launcher world', () => {
  it('is exactly the culture v2 world with the six culture v2 people on the ring', () => {
    const world = launcherWorld({
      scope,
      people: DEFAULT_PEOPLE,
      layout: { kind: 'ring' },
      rounds: 80,
    });
    expect(v7Signature(world)).toBe(
      v7Signature(initialLongWorld(scope, 'long-culture-v2')),
    );
  });
  it('places the page people with their leanings, from two to twelve', () => {
    for (const count of [2, 3, 7, 12]) {
      const people = Array.from({ length: count }, (_, i) => ({
        name: `Person ${String(i + 1)}`,
        leaning: i % 2 ? 'patience' : 'courage',
      }));
      const world = launcherWorld({
        scope,
        people,
        layout: { kind: 'ring' },
        rounds: 40,
      });
      expect(world.actors.map((a) => a.name)).toEqual(
        people.map((p) => p.name),
      );
      expect(world.actors.map((a) => tendencies(a).leaning)).toEqual(
        people.map((p) => p.leaning),
      );
      expect(new Set(world.actors.map((a) => a.id)).size).toBe(count);
      for (const a of world.actors)
        for (const b of world.actors)
          if (a !== b)
            expect(v7Distance(a.position, b.position)).toBeGreaterThan(
              a.radius * 2,
            );
    }
    expect(
      launcherIds([
        { name: 'Ana', leaning: 'x' },
        { name: 'ana', leaning: 'y' },
        { name: '9 Lives', leaning: 'z' },
      ]).map((p) => p.id),
    ).toEqual(['ana', 'ana-2', 'p-9-lives']);
  });
  it('starts person i where the showcase run starts its person i, and the random layout follows its seed', () => {
    const people = DEFAULT_PEOPLE.slice(0, 5);
    const showcase = launcherWorld({
      scope,
      people,
      layout: { kind: 'showcase' },
      rounds: 40,
    });
    showcase.actors.forEach((actor, i) => {
      expect(
        v7Distance(actor.position, SHOWCASE_LAYOUT.start(showcase, i, 12)),
      ).toBeLessThan(1.5);
    });
    const a = launcherWorld({
      scope,
      people,
      layout: { kind: 'random', seed: 42 },
      rounds: 40,
    });
    const b = launcherWorld({
      scope,
      people,
      layout: { kind: 'random', seed: 42 },
      rounds: 40,
    });
    const c = launcherWorld({
      scope,
      people,
      layout: { kind: 'random', seed: 43 },
      rounds: 40,
    });
    expect(v7Signature(a)).toBe(v7Signature(b));
    expect(v7Signature(a.actors.map((x) => x.position))).not.toBe(
      v7Signature(c.actors.map((x) => x.position)),
    );
  });
  it('keeps one window of the chosen rounds and the call budgets', () => {
    const world = launcherRunWorld(
      {
        scope,
        people: DEFAULT_PEOPLE.slice(0, 3),
        layout: { kind: 'ring' },
        rounds: 25,
      },
      { decision: 300, world: 30 },
    );
    expect(world.config.longDevelopment?.firstWindow).toBe(25);
    expect(world.config.longDevelopment?.checkpoints).toEqual([25]);
    expect(world.config.longDevelopment?.tokenCeilings).toBeUndefined();
    expect(world.config.budgets).toMatchObject({
      ordinary: 1_000_000,
      world: 1_000_000,
    });
  });
  it('states the page goal where the request states the open goal, and nothing else changes', () => {
    const world = launcherWorld({
      scope,
      people: DEFAULT_PEOPLE,
      layout: { kind: 'ring' },
      rounds: 80,
    });
    const actor = world.actors[0]?.id ?? '';
    const request = continuousRequest(
      'm',
      'ordinary',
      longOrdinaryInput(world, actor, undefined),
    ) as {
      instructions: string;
      input: { role: string; content: string }[];
    };
    expect(request.instructions.startsWith(OPEN_GOAL_TEXT)).toBe(true);
    expect(launcherGoalEdit(request, OPEN_GOAL_TEXT)).toBe(request);
    const goal =
      'Look after each other and find out what this place can teach you.';
    const edited = launcherGoalEdit(request, goal);
    expect(edited.instructions).toBe(
      goal + request.instructions.slice(OPEN_GOAL_TEXT.length),
    );
    const before = JSON.parse(request.input[0]?.content ?? '{}') as {
      packet: { goal: string };
    };
    const after = JSON.parse(edited.input[0]?.content ?? '{}') as {
      packet: { goal: string };
    };
    expect(before.packet.goal).toBe(OPEN_GOAL_TEXT);
    expect(after.packet.goal).toBe(goal);
    expect(
      JSON.stringify({ ...after, packet: { ...after.packet, goal: '' } }),
    ).toBe(
      JSON.stringify({ ...before, packet: { ...before.packet, goal: '' } }),
    );
  });
});
