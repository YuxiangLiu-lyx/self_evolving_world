import { createHash } from 'node:crypto';
import { v7Distance, v7Observe } from '@self-evolving-world/world-core';
import type { V7World, V7Plan } from '@self-evolving-world/world-core';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import type {
  V7Provider,
  V7ProviderResult,
} from '../apps/simulator/src/continuous-provider.js';
import type { LongInput } from '../apps/simulator/src/long-context.js';

/**
 * A deterministic stand-in for the model, used by the dry run and the resume tests. It never
 * calls a model. A person eats known food when hungry, walks to the nearest known food source
 * it has seen and gathers there, rests when tired, explores toward a pseudo-random point
 * otherwise, and sometimes speaks to a person in sight. It reads the world directly; it is a
 * test policy, not an agent.
 */
export interface StubOptions {
  /** One person asks for a new function at the first decision at or after this round. */
  request?: { actor: string; tick: number };
  /** Set by the provider once any development handoff exists, so the request is made once. */
  requested?: boolean;
}
const unit = (text: string) =>
  createHash('sha256').update(text).digest().readUInt32BE(0) / 2 ** 32;
type Step = V7Plan['steps'][number];
const step = (
  name: string,
  args: Record<string, string | number>,
  repeat = 1,
  until: Step['until'] = null,
): Step => ({ action: { interface: name, args }, repeat, until, guard: null });

function known(world: V7World, id: string): string[] {
  const actor = world.actors.find((a) => a.id === id);
  return Object.keys(actor?.memory.discoveries ?? {}).filter(
    (r) => (world.resources.find((x) => x.id === r)?.nutrition ?? 0) > 0,
  );
}
/** The ordinary plan of the stub for one person. */
export function stubPlan(
  world: V7World,
  id: string,
  decisions: number,
  options: StubOptions = {},
): V7Plan {
  const actor = world.actors.find((a) => a.id === id);
  if (!actor) throw new Error(`Unknown person ${id}.`);
  const foods = known(world, id);
  const steps: Step[] = [];
  const sight = v7Observe(world, id);
  if (sight.actors.length && decisions % 3 === 1)
    steps.push(
      step('tell', {
        text: `${actor.name} is looking for food near here.`,
      }),
    );
  if (
    options.request &&
    options.request.actor === id &&
    world.tick >= options.request.tick &&
    !options.requested
  )
    steps.push(
      step('request', {
        name: 'signal',
        function: 'Make a short signal that others nearby notice.',
        conditions: 'none',
        inputs: 'none',
        costs: 'unknown',
        effects: 'A short visible signal.',
      }),
    );
  const owned = world.stacks.filter(
    (s) => s.owner === id && foods.includes(s.resource),
  );
  if (actor.vitals.satiety < 70 && owned[0])
    steps.push(
      step(
        'eat',
        { target: `item:${owned[0].id}`, quantity: 1 },
        Math.max(1, Math.min(3, Math.floor(owned[0].quantity))),
        { path: 'self.satiety', comparison: 'gte', value: 90 },
      ),
    );
  if (actor.vitals.energy < 15)
    steps.push(
      step('rest', {}, 20, {
        path: 'self.energy',
        comparison: 'gte',
        value: 30,
      }),
    );
  const sources = actor.memory.objects
    .map((m) => m.object)
    .filter(
      (o) =>
        typeof o.data.resource === 'string' &&
        foods.includes(o.data.resource) &&
        Number(o.data.stock) > 0,
    )
    .sort(
      (a, b) =>
        v7Distance(actor.position, a.spatial) -
          v7Distance(actor.position, b.spatial) || (a.id < b.id ? -1 : 1),
    );
  const source = sources[0];
  if (source && steps.length < 5) {
    steps.push(step('navigate', { target: source.id, x: 0, y: 0 }));
    steps.push(
      step('gather', { target: source.id, quantity: 1 }, 3, {
        path: `self.inventory.${typeof source.data.resource === 'string' ? source.data.resource : ''}`,
        comparison: 'gte',
        value: 3,
      }),
    );
  } else if (steps.length < 6) {
    const angle = unit(`${id}:${String(world.tick)}`) * 2 * Math.PI,
      distance = 6 + 4 * unit(`${id}:${String(world.tick)}:d`);
    const x = Math.min(
        world.config.width - 1.5,
        Math.max(1.5, actor.position.x + Math.cos(angle) * distance),
      ),
      y = Math.min(
        world.config.height - 1.5,
        Math.max(1.5, actor.position.y + Math.sin(angle) * distance),
      );
    const dry = world.terrain[Math.floor(y)]?.[Math.floor(x)] !== '~';
    steps.push(
      dry
        ? step('navigate', {
            target: '',
            x: Math.round(x * 100) / 100,
            y: Math.round(y * 100) / 100,
          })
        : step('wait', {}),
    );
  }
  if (!steps.length) steps.push(step('wait', {}));
  return {
    intention: 'Stub policy.',
    steps: steps.slice(0, 6),
    repeat: 1,
    until: null,
    interrupts: [],
    notes: actor.memory.notes,
    preferences: actor.memory.preferences,
  };
}

/** The stub as a provider over the live run state. */
export function stubProvider(
  current: () => V7Execution,
  options: StubOptions = {},
): V7Provider {
  return (role, input) => {
    const state = current(),
      context = (input as LongInput).longContext;
    const attempt = state.attempts.find((a) => a.id === state.pendingCall?.id);
    let decision: unknown;
    if (role === 'world') {
      const requests = Object.keys(state.barrier?.requests ?? {});
      decision = {
        reviews: requests.map((actor) => ({
          actor,
          decision: 'develop',
          ability: null,
          reason: 'Stub review.',
          specification: 'A fixture signal.',
          learning: 1,
          experienceReview: 'None.',
          visualReview: 'None.',
        })),
      };
    } else {
      const decisions = state.attempts.filter(
        (a) => a.actor === context.actor && a.status === 'accepted',
      ).length;
      decision = stubPlan(state.world, context.actor, decisions, {
        ...options,
        requested: state.developments.length > 0,
      });
    }
    const text = JSON.stringify({
      queries: [],
      result_json: JSON.stringify(decision),
    });
    const result: V7ProviderResult = {
      text,
      responseId: `stub-${attempt?.id ?? 'unknown'}`,
      usage: {
        inputTokens: attempt?.requestMeasure?.inputEstimate ?? 0,
        outputTokens: Math.ceil(text.length / 4),
      },
      http: { status: 200, requestId: null, contentType: 'application/json' },
      evidence: '',
    };
    return Promise.resolve(result);
  };
}
