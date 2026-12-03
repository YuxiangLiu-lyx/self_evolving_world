import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { V7Plan } from '@self-evolving-world/world-core';
import {
  OPEN_LIFE_GOAL,
  ORIGINAL_GOAL,
} from '../apps/simulator/src/long-context.js';
import type { LongInput } from '../apps/simulator/src/long-context.js';
import { longRequest } from '../apps/simulator/src/long-request.js';
import { continuousRead } from './continuous-store.js';
import {
  ReplayArchive,
  parseDecision,
  sha256,
  wire,
} from './decision-replay-archive.js';
import {
  CASES,
  R1_ARCHIVES,
  adoption,
  eligibleStates,
  plannedWords,
  readPlan,
  replacedRule,
  sampleStates,
  schedule,
} from './decision-replay-design.js';
import {
  ablate,
  assertAblated,
  assertGoalEdit,
  assertSwapped,
  contentOf,
  goal,
  swap,
  traces,
} from './decision-replay-edits.js';
import type { Rule } from './decision-replay-design.js';
import type {
  Item,
  JsonObject,
  ReplayRequest,
} from './decision-replay-edits.js';
import {
  r1Breakdowns,
  r1Verdict,
  r2Case,
  r2Pooled,
} from './decision-replay-report.js';
import type { R1Decision } from './decision-replay-report.js';
import {
  CallLedger,
  CallLimit,
  ReplayStop,
  goalRequest,
  itemRequest,
  newSession,
  readRecords,
  replayDecision,
  replaySender,
  retryAfterSeconds,
  runUnits,
  sendCounted,
} from './decision-replay-run.js';
import type { DecisionRecord, Unit } from './decision-replay-run.js';
import {
  fisher,
  paired,
  signTest,
  wilson,
} from './decision-replay-statistics.js';
import {
  PREREGISTRATION,
  registerCase,
  registerState,
} from './decision-replay.js';
import type { Preregistration } from './decision-replay.js';

const root = process.cwd();
const folders: string[] = [];
const scratch = () => {
  const folder = mkdtempSync(join(tmpdir(), 'decision-replay-'));
  folders.push(folder);
  return folder;
};
afterEach(() => {
  for (const f of folders.splice(0))
    rmSync(f, { recursive: true, force: true });
});
const registered = () =>
  continuousRead<Preregistration>(join(root, `${PREREGISTRATION}.json`));

const phrase = [
  { pitch: 0, beats: 2 },
  { pitch: 1, beats: 1 },
  { pitch: 0, beats: 2 },
];
const other = [
  { pitch: 0, beats: 2 },
  { pitch: 3, beats: 1 },
  { pitch: 0, beats: 2 },
];
/** A small input with the same containers as an archived one. */
function fixture(open: boolean): LongInput {
  return {
    longContext: {
      version: 1,
      scope: 'fixture',
      actor: 'lin',
      role: 'ordinary',
      remainingQueryBatches: 0,
      outputTokens: 3500,
      voice: true,
      ...(open ? { goal: 'open', leaning: 'beauty' } : {}),
      compaction: true,
    },
    protocol: 'continuous-v1',
    tick: 5,
    catalogue: { interfaces: [], events: [] },
    packet: {
      goal: open ? OPEN_LIFE_GOAL : ORIGINAL_GOAL,
      observation: {
        signs: {
          total: 1,
          offset: 0,
          next: null,
          records: [
            {
              id: 'sign-1-sol-2',
              value: { kind: 'name', text: 'The Red Thread' },
            },
          ],
        },
        events: {
          total: 9,
          offset: 0,
          next: 3,
          records: [
            {
              id: 'event-4-sol-7',
              fragment: `{"id":"event-4-sol-7","data":{"bout":"voice-sol-4","phrase":[{"pitch":0,"beats":2},{"pitch":1,"be`,
              part: 0,
              parts: 2,
            },
            { id: 'event-3-sol-5', value: { id: 'event-3-sol-5', data: {} } },
            { id: 'event-2-lin-1', value: { id: 'event-2-lin-1', data: {} } },
          ],
        },
      },
      memory: {
        tendencies: { leaning: 'beauty' },
        cares: 'company',
        heard: [
          {
            from: 'sol',
            source: 'event-3-sol-5',
            text: 'I call it The Red Thread.',
          },
          { from: 'kai', source: 'event-3-kai-6', text: 'Good morning.' },
          { from: 'sol', source: 'event-4-sol-7', kind: 'hum', phrase },
        ],
      },
    },
    retrieval: [],
  } as unknown as LongInput;
}
const request = (input: LongInput) =>
  JSON.parse(wire(longRequest('model', input))) as ReplayRequest;
const change = (r: ReplayRequest, edit: (content: JsonObject) => void) => {
  const content = contentOf(r);
  edit(content);
  return { ...r, input: [{ role: 'user', content: JSON.stringify(content) }] };
};
const packetOf = (r: ReplayRequest) =>
  contentOf(r).packet as unknown as {
    memory: { heard: unknown[]; cares: string };
    observation: Record<
      'signs' | 'events',
      { total: number; next: number | null; records: unknown[] }
    >;
  };
const name: Item = { ids: [], texts: ['Red Thread'] };
const tune: Item = { ids: ['voice-sol-4'], texts: [], phrase };

describe('goal edit', () => {
  it('gives the request the simulator builds under the other goal', () => {
    const old = request(fixture(false)),
      open = request(fixture(true));
    expect(goal(old, 'OLD')).toEqual(old);
    expect(wire(goal(old, 'OPEN'))).toBe(wire(open));
    expect(wire(goal(open, 'OLD'))).toBe(wire(old));
    const bare = goal(old, 'OPEN-NOLEAN');
    expect(bare.instructions).toContain(
      `${OPEN_LIFE_GOAL} Names, stories, views,`,
    );
    expect(wire(bare)).not.toContain('You tend to value');
    expect(contentOf(bare).longContext).toMatchObject({ goal: 'open' });
    expect(contentOf(bare).longContext).not.toHaveProperty('leaning');
  });
  it('fails when anything outside the goal span differs', () => {
    const old = request(fixture(false)),
      open = goal(old, 'OPEN');
    expect(() => {
      assertGoalEdit(old, open, 'OPEN');
    }).not.toThrow();
    expect(() => {
      assertGoalEdit(old, { ...open, model: 'x' }, 'OPEN');
    }).toThrow('model, limits or schema');
    expect(() => {
      assertGoalEdit(
        old,
        { ...open, instructions: `${open.instructions} More.` },
        'OPEN',
      );
    }).toThrow('after the goal');
    expect(() => {
      assertGoalEdit(
        old,
        change(open, (c) => {
          c.tick = 6;
        }),
        'OPEN',
      );
    }).toThrow('touched tick');
    expect(() => {
      assertGoalEdit(old, open, 'OLD');
    }).toThrow('OLD goal');
    expect(() =>
      goal({ ...old, instructions: 'Another prompt.' }, 'OPEN'),
    ).toThrow('known goal');
  });
});

describe('ablation and swap of one remembered item', () => {
  const base = request(fixture(true));
  it('removes every record that carries the item or its ids', () => {
    const { request: edited } = ablate(base, name);
    const packet = packetOf(edited);
    expect(packet.memory.heard).toHaveLength(2);
    expect(packet.observation.signs).toMatchObject({ total: 0, records: [] });
    // The told event has no words of its own here; it goes with its heard entry's source.
    expect(packet.observation.events).toMatchObject({ total: 8, next: 2 });
    expect(edited.input[0]?.content).not.toContain('event-3-sol-5');
    const melody = packetOf(ablate(base, tune).request);
    expect(melody.memory.heard).toHaveLength(2);
    expect(melody.observation.events.records).toHaveLength(2);
  });
  it('fails when a trace would remain or another record is gone', () => {
    const cares = change(base, (c) => {
      const packet = c.packet as { memory: { cares: string } };
      packet.memory.cares = 'The red thread of berries';
    });
    expect(() => ablate(cares, name)).toThrow('Traces');
    const edited = ablate(base, name).request;
    expect(() => {
      assertAblated(
        base,
        change(edited, (c) => {
          (c.packet as { memory: { heard: unknown[] } }).memory.heard.shift();
        }),
        { ...name, ids: ['event-3-sol-5', 'sign-1-sol-2'] },
      );
    }).toThrow('another record');
  });
  it('replaces words and notes in place and can be undone', () => {
    const words = swap(base, name, { texts: [['Red Thread', 'Dew Button']] });
    expect(words.paths).toEqual([
      'packet.memory.heard[0]',
      'packet.observation.signs.records[0]',
    ]);
    expect(words.request.input[0]?.content).toContain(
      'I call it The Dew Button.',
    );
    const notes = swap(base, tune, { texts: [], phrase: other });
    // Also in the first part of a paged record that ends inside the phrase.
    expect(notes.request.input[0]?.content).toContain(
      String.raw`\"phrase\":[{\"pitch\":0,\"beats\":2},{\"pitch\":3,\"be`,
    );
    expect(traces(contentOf(notes.request), { ...tune, ids: [] })).toEqual([]);
    expect(() =>
      swap(base, name, { texts: [['Red Thread', 'Button']] }),
    ).toThrow('another length');
    expect(() =>
      swap(base, name, { texts: [['Red Thread', 'Good morni']] }),
    ).toThrow('already occurs');
    expect(() => {
      assertSwapped(
        base,
        change(words.request, (c) => {
          c.tick = 9;
        }),
        name,
        { texts: [['Red Thread', 'Dew Button']] },
        words.paths,
      );
    }).toThrow('touched tick');
  });
  it('spares another name that contains a distinctive word', () => {
    const input = change(base, (c) => {
      (c.packet as { memory: { cares: string } }).memory.cares =
        'The Berry Lantern';
    });
    const item = { ids: [], texts: ['lantern'], spare: ['Berry Lantern'] };
    expect(traces(contentOf(input), item)).toEqual([]);
    expect(traces({ text: 'A lantern in the Berry Lantern' }, item)).toEqual([
      'lantern',
    ]);
  });
});

describe('reading a plan', () => {
  const plan = (...actions: [string, Record<string, unknown>][]): V7Plan =>
    ({
      intention: 'x',
      steps: actions.map(([id, args]) => ({
        action: { interface: id, args },
        repeat: 1,
        until: null,
        guard: null,
      })),
    }) as unknown as V7Plan;
  it('finds social steps, expressive capabilities and messages', () => {
    const p = plan(
      ['message', { recipient: 'kai', subject: 'Roots', text: 'Two left.' }],
      ['vocal-music', { mode: 'hum', phrase }],
      ['learn', { ability: 'draw-from-observation' }],
      ['eat', { target: 'berry', quantity: 1 }],
    );
    expect(readPlan(p)).toEqual({
      direct: ['vocal-music'],
      messages: ['Roots: Two left.'],
    });
    expect(plannedWords(p)).not.toContain('draw-from-observation');
  });
  it('applies each kind of adoption rule', () => {
    const hum = (notes: unknown) => plan(['vocal-music', { phrase: notes }]);
    const rule = {
      kind: 'melody',
      source: phrase,
      transform: 'mirror',
      match: 'exact',
    } as const;
    const mirrored = phrase.map((n) => ({ ...n, pitch: n.pitch ? -1 : 0 }));
    expect(adoption(hum(mirrored), rule).adopted).toBe(true);
    expect(adoption(hum(phrase), rule).adopted).toBe(false);
    const slow = phrase.map((n) => ({ ...n, beats: 4 }));
    expect(adoption(hum(slow), { ...rule, transform: 'copy' })).toEqual({
      adopted: false,
      exact: false,
      contour: true,
    });
    const tale: Rule = {
      kind: 'tale',
      elements: ['lantern', 'keeper'],
      atLeast: 2,
    };
    const tell = (text: string) => plan(['tell', { text }]);
    expect(adoption(tell('Two Lanterns met the keeper.'), tale).adopted).toBe(
      true,
    );
    expect(
      adoption(tell('The keeper of Berry Lantern.'), tale, ['Berry Lantern'])
        .adopted,
    ).toBe(false);
    const bram = CASES.find((c) => c.id === 'tale-lantern-bram');
    expect(bram && replacedRule(bram.rule, bram.replacement)).toMatchObject({
      elements: ['whistle', 'gardener', 'weaver'],
    });
  });
});

describe('statistics', () => {
  it('matches known values', () => {
    const r = wilson(8, 10);
    expect([r.low, r.high].map((x) => x?.toFixed(3))).toEqual([
      '0.490',
      '0.943',
    ]);
    expect(wilson(0, 0).rate).toBeNull();
    expect(signTest(8, 2)).toBeCloseTo(0.109375, 10);
    expect(signTest(5, 5)).toBe(1);
    expect(signTest(0, 0)).toBe(1);
    // Fisher's tea tasting: 3 of 4 against 1 of 4.
    expect(fisher(3, 1, 1, 3)).toBeCloseTo(0.485714, 5);
    expect(fisher(8, 0, 0, 8)).toBeCloseTo(2 / 12870, 8);
    expect(
      paired([
        [1, 0],
        [0.5, 0.5],
        [null, 1],
      ]),
    ).toMatchObject({
      units: 2,
      higher: 1,
      lower: 0,
      ties: 1,
      difference: 0.5,
    });
  });
  it('reads the goal outcome as preregistered', () => {
    const state = registered().r1.states[0];
    if (!state) throw new Error('Missing state.');
    const states = Array.from({ length: 8 }, (_, index) => ({ state, index }));
    const decisions = (open: boolean, old: boolean): R1Decision[] =>
      states.flatMap(({ index }) =>
        (
          [
            ['OPEN', open],
            ['OLD', old],
          ] as const
        ).map(([arm, expressive]) => ({
          key: '',
          state: index,
          arm,
          replicate: 1,
          valid: true,
          expressive,
          strict: expressive,
          direct: expressive,
          food: true,
          steps: [],
          intention: '',
        })),
      );
    const verdict = (d: R1Decision[]) => {
      const all = r1Breakdowns(d, states, ['OLD', 'OPEN'], 'expressive')[0];
      return all && r1Verdict(all);
    };
    expect(verdict(decisions(true, false))).toBe('supported');
    expect(verdict(decisions(true, true))).toBe('fails');
    expect(verdict(decisions(false, true))).toBe('fails');
    expect(
      verdict([
        ...decisions(true, false).slice(0, 6),
        ...decisions(true, true).slice(6),
      ]),
    ).toBe('weak');
  });
  it('reads a transmission case as preregistered', () => {
    const given = CASES.find((c) => c.id === 'name-red-thread');
    if (!given) throw new Error('Missing case.');
    const records = (arm: string, texts: string[]) =>
      texts.map((text) => ({
        unit: given.id,
        arm,
        result: text
          ? {
              status: 'plan',
              plan: {
                intention: '',
                steps: [{ action: { interface: 'tell', args: { text } } }],
              },
            }
          : { status: 'invalid', error: 'x' },
      })) as unknown as DecisionRecord[];
    const result = r2Case(given, [
      ...records('ORIGINAL', ['The Red Thread', 'Red Thread', 'Hello', '']),
      ...records('ABLATED', ['Hello', 'Hello', 'Hello', 'Hello']),
      ...records('SWAPPED', ['Dew Button', 'Hello', 'Hello', 'Hello']),
    ]);
    expect(result).toMatchObject({
      verdict: 'transmitted',
      originalMinusAblated: 0.5,
    });
    expect(result.arms.map((a) => [a.invalid, a.original.count])).toEqual([
      [1, 2],
      [0, 0],
      [0, 0],
    ]);
    expect(r2Pooled([result]).swappedReplacement).toMatchObject({
      count: 1,
      total: 4,
    });
    expect(
      r2Case(given, records('ORIGINAL', ['Red Thread', 'x'])).verdict,
    ).toBe('uninformative');
  });
});

describe('archives', () => {
  it('reproduces the preregistered sample and a state and case of each kind', () => {
    const value = registered();
    const open = new Map(
      R1_ARCHIVES.map((id) => [id as string, new ReplayArchive(root, id)]),
    );
    const states = sampleStates([...open.values()].flatMap(eligibleStates));
    expect(
      states.map((s) => `${s.archive}/${s.call}/${s.satiety}/${s.company}`),
    ).toEqual(
      value.r1.states.map(
        (s) => `${s.archive}/${s.call}/${s.satiety}/${s.company}`,
      ),
    );
    for (const index of [0, 29]) {
      const state = states[index],
        archive = open.get(state?.archive ?? '');
      if (!state || !archive) throw new Error('Missing state.');
      const again = registerState(archive, state);
      expect(again).toEqual(value.r1.states[index]);
      // The recorded request is the arm of its own run.
      expect(
        again.armSha256[state.origin === 'old-goal' ? 'OLD' : 'OPEN'],
      ).toBe(again.recordedSha256);
    }
    const given = value.r2.cases.find((c) => c.id === 'name-red-thread');
    const ex22 = open.get('ex22');
    if (!given || !ex22) throw new Error('Missing case.');
    const source = CASES.find((c) => c.id === given.id);
    expect(source && wire(registerCase(ex22, source))).toBe(wire(given));
  }, 120_000);

  it('accepts and rejects every recorded answer of ex22 as the run did', () => {
    const archive = new ReplayArchive(root, 'ex22');
    archive.want(archive.ordinaryCalls);
    let rejected = 0;
    for (const id of archive.ordinaryCalls) {
      const { attempt, input, response } = archive.call(id);
      const parsed = parseDecision(
        response?.text ?? '',
        archive.worldOf(id),
        attempt.actor,
        input.longContext.remainingQueryBatches,
      );
      expect([id, parsed.status === 'invalid' ? parsed.error : null]).toEqual([
        id,
        attempt.error,
      ]);
      if (parsed.status === 'invalid') rejected++;
    }
    expect(rejected).toBe(3);
  }, 120_000);

  it('continues a recorded query chain with the recorded next request', async () => {
    const archive = new ReplayArchive(root, 'ex18');
    const answers = ['ordinary-34', 'ordinary-35'].map(
      (id) => archive.call(id).response,
    );
    const sent: ReplayRequest[] = [];
    const folder = scratch();
    const session = newSession({
      ledger: new CallLedger(join(folder, 'ledger.json')),
      send: (r) => {
        const answer = answers[sent.length];
        sent.push(r);
        if (!answer) throw new Error('Unexpected call.');
        return Promise.resolve(answer as never);
      },
    });
    const record = await replayDecision(session, {
      experiment: 'r2',
      key: 'chain',
      unit: 'chain',
      arm: 'ORIGINAL',
      replicate: 1,
      archive,
      call: 'ordinary-34',
      preregistration: '',
      edit: (r) => ({ request: r, paths: [] }),
    });
    expect(record.turns.map((t) => t.parsed.status)).toEqual([
      'queries',
      'plan',
    ]);
    expect(record.turns.map((t) => t.requestSha256)).toEqual(
      ['ordinary-34', 'ordinary-35'].map((id) => archive.verified(id).sha256),
    );
    expect(session.ledger.used('r2')).toBe(2);
    // The same chain works for an ablated case: the removed name stays out of the next input.
    const given = CASES.find((c) => c.id === 'name-berry-lantern');
    if (!given) throw new Error('Missing case.');
    const next = itemRequest(archive.request('ordinary-35'), given, 'ABLATED');
    expect(wire(next.request)).not.toContain('Berry Lantern');
  }, 60_000);
});

describe('calls', () => {
  const body = request(fixture(true));
  const stream = (text: string) =>
    new Response(
      `data: ${JSON.stringify({
        type: 'response.completed',
        response: {
          id: 'resp_1',
          status: 'completed',
          output: [
            {
              type: 'message',
              role: 'assistant',
              content: [{ type: 'output_text', text }],
            },
          ],
          usage: { input_tokens: 10, output_tokens: 2 },
        },
      })}\n\n`,
      { headers: { 'content-type': 'text/event-stream' } },
    );
  const failing = (status: number, headers: Record<string, string> = {}) =>
    new Response('{}', { status, headers });
  const session = (responses: (() => Response)[], bodies: string[] = []) => {
    const waits: number[] = [];
    const path = join(scratch(), 'ledger.json');
    let clock = 0;
    return {
      waits,
      path,
      value: newSession({
        ledger: new CallLedger(path, 20),
        send: replaySender(
          () => Promise.resolve('secret'),
          (_url, init) => {
            bodies.push(typeof init?.body === 'string' ? init.body : '');
            const next = responses.shift();
            if (!next) throw new TypeError('fetch failed');
            return Promise.resolve(next());
          },
        ),
        now: () => clock,
        sleep: (ms) => {
          waits.push(ms);
          clock += ms;
          return Promise.resolve();
        },
      }),
    };
  };
  it('sends exactly the prepared request and recovers with the stated wait', async () => {
    const bodies: string[] = [];
    const s = session(
      [() => failing(503, { 'retry-after': '20' }), () => stream('{}')],
      bodies,
    );
    const sent = await sendCounted(s.value, 'r1', 'a', body);
    expect(sent.result?.text).toBe('{}');
    expect(bodies).toEqual([wire(body), wire(body)]);
    expect(s.waits).toEqual([80_000]);
    const ledger = new CallLedger(s.path);
    expect(ledger.calls.map((c) => c.status)).toEqual(['failed', 'completed']);
    expect(ledger.calls[0]?.requestSha256).toBe(sha256(wire(body)));
    expect(ledger.used()).toBe(2);
  });
  it('stops after six recoveries in an hour, on a refused session and at the limit', async () => {
    const busy = session([]);
    await expect(sendCounted(busy.value, 'r1', 'a', body)).rejects.toThrow(
      '6 recoveries',
    );
    expect(busy.waits).toHaveLength(6);
    expect(busy.value.ledger.used()).toBe(7);
    const login = session([() => failing(401)]);
    await expect(sendCounted(login.value, 'r1', 'a', body)).rejects.toThrow(
      'pnpm experiment:login',
    );
    const refused = session([() => failing(400)]);
    await expect(sendCounted(refused.value, 'r1', 'a', body)).rejects.toThrow(
      ReplayStop,
    );
    expect(refused.waits).toEqual([]);
    const small = newSession({
      ledger: new CallLedger(join(scratch(), 'l.json'), 1),
      send: () => Promise.resolve({ evidence: '' } as never),
    });
    await sendCounted(small, 'r1', 'a', body);
    await expect(sendCounted(small, 'r1', 'b', body)).rejects.toThrow(
      CallLimit,
    );
  });
  it('reads both forms of retry-after', () => {
    expect(retryAfterSeconds('7')).toBe(7);
    expect(retryAfterSeconds(new Date(90_000).toUTCString(), 60_000)).toBe(30);
    expect(retryAfterSeconds(null)).toBe(0);
  });
  it('stops after three rejected outputs in a row, also when started again', async () => {
    const archive = new ReplayArchive(root, 'ex22');
    const folder = scratch();
    const units = Array.from({ length: 5 }, (_, i): Unit => ({
      experiment: 'r1',
      key: `u${String(i)}`,
      unit: '1',
      arm: 'OLD',
      replicate: i,
      archive,
      call: 'ordinary-50',
      preregistration: '',
      edit: () => goalRequest(archive, 'ordinary-50', 'OLD'),
    }));
    const run = () =>
      runUnits(
        newSession({
          ledger: new CallLedger(join(folder, 'ledger.json')),
          send: () =>
            Promise.resolve({ text: 'no JSON', evidence: '' } as never),
        }),
        folder,
        units,
      );
    await expect(run()).rejects.toThrow('3 rejected outputs in a row');
    expect(readRecords(folder)).toHaveLength(3);
    await expect(run()).rejects.toThrow('stopped before u3');
    expect(new CallLedger(join(folder, 'ledger.json')).used()).toBe(3);
  }, 60_000);
  it('plans every arm of every unit once per replicate', () => {
    const planned = schedule(3, ['A', 'B'], 2, 1);
    expect(new Set(planned.map((p) => p.key)).size).toBe(12);
    expect(planned.slice(0, 6).every((p) => p.replicate === 1)).toBe(true);
  });
});
