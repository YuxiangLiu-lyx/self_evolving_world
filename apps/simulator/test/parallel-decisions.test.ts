import { describe, expect, it } from 'vitest';
import { v7Signature } from '@self-evolving-world/world-core';
import type { ContinuousModelInput } from '../src/continuous-provider.js';
import type { V7Provider } from '../src/continuous-provider.js';
import {
  continueContinuousExecution,
  newContinuousExecution,
} from '../src/continuous-run.js';
import type {
  V7CallRecord,
  V7Execution,
  V7Sink,
} from '../src/continuous-run.js';
import { launcherRunWorld } from '../src/long-launcher.js';
import { parallelDecisions, requestDigest } from '../src/parallel-decisions.js';

const PEOPLE = [
  { name: 'Lin', leaning: 'freedom' },
  { name: 'Moss', leaning: 'belonging' },
  { name: 'Sol', leaning: 'beauty' },
  { name: 'Ivo', leaning: 'mastery' },
];
const plan = (actor: string, tick: number, wait: number) =>
  JSON.stringify({
    queries: [],
    result_json: JSON.stringify({
      intention: `Talk, then rest (${actor}, round ${String(tick + 1)}).`,
      steps: [
        {
          action: {
            interface: 'tell',
            args: { text: `${actor} speaks in round ${String(tick + 1)}.` },
          },
          repeat: 1,
          until: null,
          guard: null,
        },
        {
          action: { interface: 'wait', args: {} },
          repeat: wait,
          until: null,
          guard: null,
        },
      ],
      repeat: 1,
      until: null,
      interrupts: [],
      notes: [],
      preferences: [],
      projects: [],
      cares: null,
      views: {},
    }),
  });
const QUERY = JSON.stringify({
  queries: [{ section: 'state', ids: [], search: 'food', offset: 0, part: 0 }],
  result_json: null,
});
/** Replies that depend only on the request: a query batch first in even rounds, then a plan
 * whose length differs per person, so that people decide in different rounds. Each reply comes
 * after a delay that also depends only on the request, so parallel replies arrive out of order. */
function fakeModel(): {
  provider: V7Provider;
  peak: () => number;
  calls: () => number;
} {
  let open = 0,
    peak = 0,
    calls = 0;
  return {
    peak: () => peak,
    calls: () => calls,
    provider: async (_role, input: ContinuousModelInput) => {
      if (!('longContext' in input)) throw new Error('Expected a long input.');
      calls += 1;
      open += 1;
      peak = Math.max(peak, open);
      const { actor } = input.longContext;
      const searched = (input as { retrieval: unknown[] }).retrieval.length > 0;
      const text =
        input.tick % 2 === 0 && !searched
          ? QUERY
          : plan(actor, input.tick, 1 + (actor.length % 3));
      const digest = requestDigest('ordinary', input);
      await new Promise((done) =>
        setTimeout(done, 5 + (parseInt(digest.slice(0, 4), 16) % 25)),
      );
      open -= 1;
      return {
        text,
        responseId: `fake-${digest}`,
        usage: { inputTokens: 1000, outputTokens: 100 },
        http: { status: 200, requestId: null, contentType: 'application/json' },
        evidence: 'deterministic fake',
      };
    },
  };
}
async function run(parallel: boolean) {
  const world = launcherRunWorld(
    {
      scope: 'run-parallel-test',
      people: PEOPLE,
      layout: { kind: 'ring' },
      rounds: 5,
    },
    { decision: 200, world: 10 },
  );
  const start = newContinuousExecution('fake-model', 'chatgpt-plan', world);
  const records: V7CallRecord[] = [];
  let latest: V7Execution | null = null;
  const sink: V7Sink = {
    save: (state) => {
      latest = state;
      return Promise.resolve();
    },
    call: (record) => {
      records.push(structuredClone(record));
      return Promise.resolve();
    },
    findCall: () => Promise.resolve(null),
    round: () => Promise.resolve(),
    checkpoint: () => Promise.resolve(),
  };
  const model = fakeModel();
  const wrapped = parallel
    ? parallelDecisions({ provider: model.provider, state: () => latest })
    : null;
  const done = await continueContinuousExecution(
    start,
    wrapped?.provider ?? model.provider,
    sink,
  );
  return { done, records, model, wrapped };
}
/** The state without the controller's timing of each attempt (when it asked, how long it waited). */
const timeless = (state: V7Execution) =>
  v7Signature({
    ...state,
    attempts: state.attempts.map((a) => ({
      ...a,
      startedAt: '',
      elapsedMs: 0,
    })),
  });
const callsOf = (records: V7CallRecord[]) =>
  records.map((r) => ({
    id: r.attempt.id,
    actor: r.attempt.actor,
    tick: r.attempt.tick,
    status: r.attempt.status,
    input: v7Signature(r.input),
    text: r.response?.text ?? null,
  }));

describe('parallel decision calls', () => {
  it('give the same calls, world and state as one call at a time, with calls in parallel', async () => {
    const one = await run(false),
      many = await run(true);
    expect(one.done.world.tick).toBe(5);
    expect(one.records.length).toBeGreaterThan(8);
    // The controller asked for the same requests in the same order and got the same replies.
    expect(callsOf(many.records)).toEqual(callsOf(one.records));
    expect(timeless(many.done)).toBe(timeless(one.done));
    expect(v7Signature(many.done.world)).toBe(v7Signature(one.done.world));
    // Nothing was sent twice or in vain, and people's requests overlapped.
    expect(many.model.calls()).toBe(one.model.calls());
    expect(many.wrapped?.unused()).toBe(0);
    // Round 1: three people's query batches and their follow-up decisions came from requests
    // sent ahead (the first person's from the controller itself).
    expect(many.wrapped?.answeredAhead()).toBeGreaterThanOrEqual(6);
    expect(one.model.peak()).toBe(1);
    expect(many.model.peak()).toBeGreaterThanOrEqual(3);
    expect(many.wrapped?.inFlight()).toEqual([]);
  });
  it('reports who is waiting for a reply while requests are in flight', async () => {
    const seen: string[][] = [];
    const world = launcherRunWorld(
      {
        scope: 'run-parallel-test',
        people: PEOPLE,
        layout: { kind: 'ring' },
        rounds: 1,
      },
      { decision: 50, world: 10 },
    );
    let latest: V7Execution | null = null;
    const model = fakeModel();
    const wrapped = parallelDecisions({
      provider: model.provider,
      state: () => latest,
      onChange: (calls) => seen.push(calls.map((c) => c.actor).sort()),
    });
    await continueContinuousExecution(
      newContinuousExecution('fake-model', 'chatgpt-plan', world),
      wrapped.provider,
      {
        save: (state) => {
          latest = state;
          return Promise.resolve();
        },
        call: () => Promise.resolve(),
        findCall: () => Promise.resolve(null),
        round: () => Promise.resolve(),
        checkpoint: () => Promise.resolve(),
      },
    );
    expect(seen).toContainEqual(['ivo', 'lin', 'moss', 'sol']);
    expect(seen.at(-1)).toEqual([]);
  });
  it('sends a request again when a reply sent ahead failed', async () => {
    const world = launcherRunWorld(
      {
        scope: 'run-parallel-test',
        people: PEOPLE.slice(0, 2),
        layout: { kind: 'ring' },
        rounds: 1,
      },
      { decision: 50, world: 10 },
    );
    let latest: V7Execution | null = null,
      failed = false;
    const model = fakeModel();
    const flaky: V7Provider = (role, input) => {
      if (
        !failed &&
        'longContext' in input &&
        input.longContext.actor === 'moss'
      ) {
        failed = true;
        return Promise.reject(new Error('Network failure.'));
      }
      return model.provider(role, input);
    };
    const wrapped = parallelDecisions({
      provider: flaky,
      state: () => latest,
    });
    // The controller treats the failure as its own and the next request goes out again.
    let retried = false;
    const done = await continueContinuousExecution(
      newContinuousExecution('fake-model', 'chatgpt-plan', world),
      async (role, input) => {
        try {
          return await wrapped.provider(role, input);
        } catch {
          retried = true;
          return wrapped.provider(role, input);
        }
      },
      {
        save: (state) => {
          latest = state;
          return Promise.resolve();
        },
        call: () => Promise.resolve(),
        findCall: () => Promise.resolve(null),
        round: () => Promise.resolve(),
        checkpoint: () => Promise.resolve(),
      },
    );
    expect(retried).toBe(true);
    expect(done.world.tick).toBe(1);
  });
});
