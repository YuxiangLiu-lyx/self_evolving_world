import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { V7Event } from '@self-evolving-world/world-core';
import type { V7CallRecord } from '../apps/simulator/src/continuous-run.js';
import { requestDigest } from '../apps/simulator/src/parallel-decisions.js';
import { fileLedger } from '../apps/simulator/src/provider-role.js';
import { parseLauncherConfig } from './world-config.js';
import { DEFAULT_PORT, Launcher, startLauncherServer } from './world-server.js';
import { registryEntries } from './world-registry.js';
import {
  createRun,
  newRunDirectory,
  recentWords,
  runPaths,
  savedState,
} from './world-run.js';

// Each run starts worker processes; the development case also validates a package.
vi.setConfig({ testTimeout: 900_000 });

// Runtime values are unchanged; source files contain no credential-shaped literals.
const KEYS = {
  decision: ['sk', 'fake-decision-key-1111111111111111'].join('-'),
  world: ['sk', 'ant-fake-world-key-22222222222222222'].join('-'),
  developer: ['sk', 'fake-developer-token-333333333333'].join('-'),
};
// A temporary repository root: runs/ is created inside it; tsx, scripts and node_modules are the
// real ones (links), so workers run the actual code.
const root = mkdtempSync(
  resolve('validation-results', 'world-launcher-tests-'),
);
for (const name of [
  'node_modules',
  'scripts',
  'apps',
  'packages',
  'tsconfig.json',
  'tsconfig.base.json',
  'package.json',
])
  symlinkSync(resolve(name), resolve(root, name));
/** A raw request, so that the Host header can be chosen. */
function raw(
  url: string,
  options: {
    method?: string;
    host?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
) {
  return new Promise<{ status: number; text: string }>((done, fail) => {
    const target = new URL(url);
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port: target.port,
        path: target.pathname,
        method: options.method ?? 'GET',
        headers: { host: options.host ?? target.host, ...options.headers },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (text += c));
        res.on('end', () => {
          done({ status: res.statusCode ?? 0, text });
        });
      },
    );
    req.on('error', fail);
    req.end(options.body);
  });
}
afterAll(() => {
  if (!process.env.SEW_KEEP_TEST_RUNS)
    rmSync(root, { recursive: true, force: true });
});

interface Fake {
  url: string;
  close: () => Promise<void>;
  calls: number;
}
async function fake(
  handler: (body: Record<string, unknown>) => unknown,
): Promise<Fake> {
  const state = { calls: 0 };
  const server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', (c: string) => (text += c));
    request.on('end', () => {
      state.calls += 1;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify(handler(JSON.parse(text) as Record<string, unknown>)),
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    get calls() {
      return state.calls;
    },
    close: () =>
      new Promise<void>((done) =>
        server.close(() => {
          done();
        }),
      ),
  };
}
const plan = (steps: unknown[]) =>
  JSON.stringify({
    queries: [],
    result_json: JSON.stringify({
      intention: 'Stay here for now.',
      steps,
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
const step = (action: unknown, repeat: number) => ({
  action,
  repeat,
  until: null,
  guard: null,
});
const WAIT = { interface: 'wait', args: {} };
const REQUEST = {
  interface: 'request',
  args: {
    name: 'Count what I carry',
    function: 'Count every unit I carry and report the total.',
    conditions: 'I carry some items.',
    inputs: 'None.',
    costs: 'One round of attention.',
    effects: 'A reported total; nothing changes.',
  },
};
/** Decision agents (OpenAI-compatible): the first person requests once, everyone waits. */
function decisionServer(mode: 'request' | 'every-round') {
  return fake((body) => {
    const messages = body.messages as { content: string }[];
    const input = JSON.parse(messages[1]?.content ?? '{}') as {
      longContext: { actor: string };
      tick: number;
    };
    const content =
      mode === 'every-round'
        ? plan([step(WAIT, 1)])
        : input.longContext.actor === 'lin' && input.tick === 0
          ? plan([step(REQUEST, 1), step(WAIT, 200)])
          : plan([step(WAIT, 200)]);
    return {
      id: 'chatcmpl-fake',
      choices: [
        { message: { role: 'assistant', content }, finish_reason: 'stop' },
      ],
      usage: { prompt_tokens: 900, completion_tokens: 60 },
    };
  });
}
/** World Agent (Anthropic): develop every request, or (`invalid`) answer with no valid JSON. */
function worldServer(mode: 'develop' | 'invalid' = 'develop') {
  return fake((body) => {
    if (mode === 'invalid')
      return {
        id: 'msg_fake',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: 'I cannot review this.' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 700, output_tokens: 10 },
      };
    const messages = body.messages as { content: string }[];
    const input = JSON.parse(messages[0]?.content ?? '{}') as {
      packet: { requests: Record<string, unknown> };
    };
    const reviews = Object.keys(input.packet.requests).map((actor) => ({
      actor,
      decision: 'develop',
      ability: null,
      reason: 'No current interface counts carried items.',
      specification:
        'Count every unit the person carries in one round; change nothing; emit the total.',
      learning: 2,
      experienceReview: 'No experience reward.',
      visualReview: 'No visual.',
    }));
    return {
      id: 'msg_fake',
      type: 'message',
      role: 'assistant',
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            queries: [],
            result_json: JSON.stringify({ reviews }),
          }),
        },
      ],
      stop_reason: 'end_turn',
      usage: { input_tokens: 700, output_tokens: 80 },
    };
  });
}
const goodPackage = (
  scope: string,
  requester: string,
  learning: number,
) => `import type { V7ActionContext, V7HandlerResult, V7Package } from '@self-evolving-world/world-core';
import { v7ObjectSchema } from '@self-evolving-world/world-core';
const ID = 'count-carried-items';
function execute(c: V7ActionContext): V7HandlerResult {
  const total = c.world.stacks.filter((s) => s.owner === c.actor.id).reduce((n, s) => n + s.quantity, 0);
  c.emit('carried-items-counted', \`\${c.actor.name} counts \${String(total)} carried units.\`, { total });
  return { complete: true, writes: [] };
}
export const PACKAGE: V7Package = {
  id: ID, version: 1, scope: '${scope}', dependencies: ['foundation-open@1'],
  description: 'Count the units a person carries; changes nothing.',
  abilities: [{
    id: ID, name: 'Count carried items', function: 'Count every unit the person carries and report the total.',
    equivalence: 'inventory:count:carried:1', parameters: v7ObjectSchema({}), references: {}, prerequisites: [],
    learning: ${String(learning)}, costs: 'One round of attention; nothing is spent.', effects: 'Emits the total; no change.',
    handler: 'run.count-carried-items', revision: 'count-carried-items@1', authored: false,
    dependencies: { abilities: [], resources: [], knowledge: [] },
    execution: { duration: 1, interruption: 'cancel', progress: 'Atomic count.' },
  }],
  handlers: { 'run.count-carried-items': execute }, processes: {}, visualComponents: [],
  events: ['carried-items-counted'], resources: [], satisfaction: [],
};
export const ASSIGNMENTS: Record<string, string> = { ${requester}: ID };
export const REVIEW = 'One atomic round counts the owned stacks of the person and emits the total; nothing changes.';
`;
const goodTest = `import { describe, expect, it } from 'vitest';
import { continuousRegistry, v7Install, v7Registry } from '@self-evolving-world/world-core';
import { WORLD } from '../fixture/world.js';
import { PACKAGE } from './package.js';
describe('count', () => {
  it('installs', () => {
    const world = v7Install(WORLD, v7Registry([...continuousRegistry(WORLD).packages, PACKAGE]), 'count-carried-items@1');
    expect(world.abilities.some((a) => a.id === 'count-carried-items')).toBe(true);
  });
});
`;
/** Developer (ChatGPT sign-in, through an injected fetch): writes the package and validates. */
const developerFetch: typeof fetch = (_url, init) => {
  const body = JSON.parse(
    typeof init?.body === 'string' ? init.body : '{}',
  ) as {
    input: { content: string }[];
  };
  const brief = body.input[0]?.content ?? '';
  const scope = /scope ([a-z0-9-]+)\./.exec(brief)?.[1] ?? '';
  const requester = /"actor": "([a-z0-9-]+)"/.exec(brief)?.[1] ?? 'lin';
  const learning = Number(/"learning": (\d+)/.exec(brief)?.[1] ?? '2');
  const text = JSON.stringify({
    notes: 'Write and validate.',
    actions: [
      {
        tool: 'write_file',
        path: 'work/package.ts',
        content: goodPackage(scope, requester, learning),
      },
      { tool: 'write_file', path: 'work/package.test.ts', content: goodTest },
      { tool: 'run_validation', path: null, content: null },
    ],
  });
  const event = {
    type: 'response.completed',
    response: {
      id: 'resp_fake',
      status: 'completed',
      output: [
        {
          type: 'message',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text }],
        },
      ],
      usage: { input_tokens: 3000, output_tokens: 900 },
    },
  };
  return Promise.resolve(
    new Response(
      `event: response.completed\ndata: ${JSON.stringify(event)}\n\n`,
      {
        headers: { 'content-type': 'text/event-stream' },
      },
    ),
  );
};

function launcher(): Launcher {
  const sessionDir = mkdtempSync(resolve(root, 'session-'));
  writeFileSync(resolve(sessionDir, 'present.json'), '{}');
  const l = new Launcher({
    root,
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    chatgptToken: () => Promise.resolve(KEYS.developer),
    fetch: developerFetch,
    sessionPath: resolve(sessionDir, 'present.json'),
    restartDelayMs: 200,
  });
  l.setKey('decision', KEYS.decision);
  l.setKey('world', KEYS.world);
  return l;
}
function config(
  decisionUrl: string,
  worldUrl: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    people: [
      { name: 'Lin', leaning: 'freedom' },
      { name: 'Moss', leaning: 'belonging' },
      { name: 'Sol', leaning: 'beauty' },
    ],
    goal: 'Keep yourself healthy and safe; that is required. Beyond that, how you live, what you do and what you care about is up to you.',
    layout: { kind: 'ring' },
    rounds: 6,
    budget: { decision: 100, world: 10, developer: 10 },
    roles: {
      decision: {
        kind: 'openai-compatible',
        model: 'fake-decision',
        baseUrl: `${decisionUrl}/v1`,
      },
      world: {
        kind: 'anthropic',
        model: 'claude-fake-world',
        baseUrl: worldUrl,
      },
      developer: {
        mode: 'built-in',
        provider: { kind: 'chatgpt-signin', model: 'gpt-fake-developer' },
      },
    },
    ...overrides,
  };
}
async function until(check: () => boolean, ms = 600_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out.');
    await new Promise((done) => setTimeout(done, 200));
  }
}
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(resolve(dir, e.name))
      : e.isFile()
        ? [resolve(dir, e.name)]
        : [],
  );
function expectNoKeys(runDir: string): void {
  for (const path of files(runDir)) {
    const text = readFileSync(path, 'utf8');
    for (const key of Object.values(KEYS))
      expect(text.includes(key), `${path} holds a key`).toBe(false);
  }
}

describe('launcher configuration', () => {
  it('refuses keys anywhere and checks the bounds', () => {
    const base = config('http://127.0.0.1:1', 'http://127.0.0.1:2');
    expect(parseLauncherConfig(base).roles.world).toEqual({
      kind: 'anthropic',
      model: 'claude-fake-world',
      baseUrl: 'http://127.0.0.1:2',
    });
    expect(() =>
      parseLauncherConfig({ ...base, apiKey: KEYS.decision }),
    ).toThrow('never saved');
    expect(() =>
      parseLauncherConfig({
        ...base,
        roles: {
          ...base.roles,
          decision: { ...base.roles.decision, key: 'x' },
        },
      }),
    ).toThrow('never saved');
    expect(() =>
      parseLauncherConfig({ ...base, people: base.people.slice(0, 1) }),
    ).toThrow('2 to 12');
    expect(() => parseLauncherConfig({ ...base, rounds: 0 })).toThrow('Rounds');
  });
});

describe('presets and a failed --start', () => {
  it('offers every docs/try-configs file, checked, and keeps a failed start for the page', () => {
    const dir = mkdtempSync(resolve('validation-results', 'world-presets-'));
    try {
      mkdirSync(resolve(dir, 'docs'));
      cpSync('docs/try-configs', resolve(dir, 'docs/try-configs'), {
        recursive: true,
      });
      const demo = JSON.parse(
        readFileSync('docs/try-configs/demo.json', 'utf8'),
      ) as { roles: { decision: Record<string, unknown> } };
      writeFileSync(
        resolve(dir, 'docs/try-configs/leaky.json'),
        JSON.stringify({
          ...demo,
          roles: {
            ...demo.roles,
            decision: { ...demo.roles.decision, apiKey: KEYS.decision },
          },
        }),
      );
      const l = new Launcher({
        root: dir,
        env: { PATH: process.env.PATH },
        sessionPath: resolve(dir, 'no-session.json'),
      });
      const presets = l.presets();
      expect(presets.map((p) => [p.name, p.file])).toEqual([
        ['api-keys', 'docs/try-configs/api-keys.json'],
        ['chatgpt-signin', 'docs/try-configs/chatgpt-signin.json'],
        ['demo', 'docs/try-configs/demo.json'],
        ['leaky', 'docs/try-configs/leaky.json'],
        ['live', 'docs/try-configs/live.json'],
      ]);
      expect(presets[3]?.config).toBeNull();
      expect(presets[3]?.error).toContain('never saved');
      // The short live preset: 4 people close together (the ring) for 3 rounds, every role on
      // ChatGPT sign-in and the built-in developer on, so that every feature can happen.
      expect(presets[4]?.error).toBeNull();
      expect(presets[4]?.config).toMatchObject({
        people: [
          { name: 'Lin' },
          { name: 'Moss' },
          { name: 'Sol' },
          { name: 'Ivo' },
        ],
        layout: { kind: 'ring' },
        rounds: 3,
        roles: {
          decision: { kind: 'chatgpt-signin' },
          world: { kind: 'chatgpt-signin' },
          developer: {
            mode: 'built-in',
            provider: { kind: 'chatgpt-signin' },
          },
        },
      });
      expect(JSON.stringify(presets)).not.toContain(KEYS.decision);
      // The talk preset: 3 people on the ring for 30 rounds, ChatGPT sign-in for every role.
      expect(presets[2]?.config).toMatchObject({
        people: [{ name: 'Lin' }, { name: 'Moss' }, { name: 'Sol' }],
        layout: { kind: 'ring' },
        rounds: 30,
        roles: {
          decision: { kind: 'chatgpt-signin' },
          world: { kind: 'chatgpt-signin' },
          developer: {
            mode: 'built-in',
            provider: { kind: 'chatgpt-signin' },
            turns: 8,
            minutes: 10,
          },
        },
      });
      // A failed `--start` throws for the terminal and keeps the reason for the page.
      expect(l.session().startError).toBeNull();
      expect(() => l.startFile('docs/try-configs/demo.json')).toThrow(
        'Could not start docs/try-configs/demo.json: Not signed in with ChatGPT',
      );
      expect(l.session().startError).toContain('Not signed in with ChatGPT');
      expect(() => l.startFile('docs/try-configs/missing.json')).toThrow(
        'Could not start docs/try-configs/missing.json',
      );
      expect(() => l.startFile('docs/try-configs/leaky.json')).toThrow(
        'never saved',
      );
      expect(l.session().startError).not.toContain(KEYS.decision);
      expect(l.active).toBeNull();
      expect(readdirSync(dir)).not.toContain('runs');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the live view', () => {
  it('keeps the words of the last rounds, once each, for the page', () => {
    const event = (id: string, tick: number, type: string): V7Event => ({
      id,
      tick,
      actor: 'lin',
      type,
      interface: null,
      success: true,
      description: '',
      position: null,
      target: null,
      data: {},
    });
    let words = recentWords(
      [],
      [event('a', 1, 'told'), event('b', 1, 'moved'), event('c', 1, 'heard')],
      1,
    );
    expect(words.map((e) => e.id)).toEqual(['a', 'c']);
    // The same round seen again adds nothing; a later round adds its words.
    words = recentWords(words, [event('a', 1, 'told')], 1);
    words = recentWords(
      words,
      [event('d', 5, 'message'), event('e', 5, 'invited')],
      5,
    );
    expect(words.map((e) => e.id)).toEqual(['a', 'c', 'd', 'e']);
    // Words older than twelve rounds leave; at most `limit` stay.
    expect(recentWords(words, [], 13).map((e) => e.id)).toEqual(['d', 'e']);
    expect(recentWords(words, [], 5, 12, 3).map((e) => e.id)).toEqual([
      'c',
      'd',
      'e',
    ]);
  });
  it('shows a new run’s initial world before the worker’s first round', () => {
    const dir = mkdtempSync(resolve('validation-results', 'world-live-'));
    try {
      const runDir = newRunDirectory(dir);
      createRun(
        dir,
        runDir,
        parseLauncherConfig(config('http://a', 'http://b')),
      );
      const l = new Launcher({
        root: dir,
        env: { PATH: process.env.PATH },
        sessionPath: resolve(dir, 'no-session.json'),
      });
      const live = JSON.parse(l.live(runDir.split('/').at(-1) ?? '')) as {
        world: { tick: number; actors: { name: string }[] } | null;
        words: unknown[];
      };
      expect(live.world?.tick).toBe(0);
      expect(live.world?.actors.map((a) => a.name)).toEqual([
        'Lin',
        'Moss',
        'Sol',
      ]);
      expect(live.words).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('a local run end to end (no paid calls)', () => {
  it('runs with a different provider per role, develops and registers a capability, and stores no key', async () => {
    const decision = await decisionServer('request');
    const world = await worldServer();
    const l = launcher();
    try {
      const id = l.start(config(decision.url, world.url));
      await until(() =>
        ['complete', 'failed', 'stopped'].includes(l.active?.state ?? ''),
      );
      expect(l.active?.message).toContain('complete');
      const runDir = resolve(root, 'runs', id);
      const state = savedState(runDir);
      expect(state.world.tick).toBe(6);
      expect(state.world.revisions).toContain('count-carried-items@1');
      expect(registryEntries(runDir).map((e) => e.key)).toEqual([
        'count-carried-items@1',
      ]);
      const entries = fileLedger(resolve(runDir, 'ledger.jsonl')).entries();
      expect(new Set(entries.map((e) => `${e.role}:${e.provider}`))).toEqual(
        new Set([
          'decision:openai-compatible',
          'world:anthropic',
          'developer:chatgpt-signin',
        ]),
      );
      const status = l.status(id);
      // The page shows the run's saved settings: the models, never a key.
      expect(status.config).toEqual(
        parseLauncherConfig(config(decision.url, world.url)),
      );
      for (const key of Object.values(KEYS))
        expect(JSON.stringify(status)).not.toContain(key);
      expect(
        status.requests.some(
          (r) => r.actor === 'lin' && r.status === 'registered',
        ),
      ).toBe(true);
      expect(status.developer).toMatchObject({
        handoffs: 1,
        registered: 1,
        rate: 1,
      });
      expect(
        statSync(resolve(runPaths(runDir).archive, 'replay.json')).isFile(),
      ).toBe(true);
      expect(
        readFileSync(
          resolve(runDir, 'development', 'development-1', 'transcript.jsonl'),
          'utf8',
        ),
      ).toContain('write_file');
      // The existing observatory opens the archive: a replay and a catalogue entry it accepts.
      expect(await l.openReplay(id)).toBe(
        `/view/${id}/observatory.html?experiment=ex1`,
      );
      const entry = (
        JSON.parse(l.catalogue(id)) as {
          experiments: Record<string, unknown>[];
        }
      ).experiments[0];
      expect(entry).toMatchObject({
        id: 'ex1',
        steps: 6,
        schedule: 'continuous-v1',
        totalActions: 18,
      });
      expect(String(entry?.objective).length).toBeGreaterThanOrEqual(20);
      // The live snapshot carries the recent words for the page's bubbles.
      const live = JSON.parse(l.live(id)) as {
        world: { tick: number };
        words: unknown[];
      };
      expect(live.world.tick).toBe(6);
      expect(Array.isArray(live.words)).toBe(true);
      // Nothing is in flight once the run is complete.
      expect(live).toMatchObject({ inFlight: [] });
      // Every decision and World Agent call of the ledger names the request it answered, and
      // every archived call record is found there by the digest of its input.
      const calls = readdirSync(resolve(runPaths(runDir).archive, 'calls')).map(
        (name) =>
          JSON.parse(
            readFileSync(
              resolve(runPaths(runDir).archive, 'calls', name),
              'utf8',
            ),
          ) as V7CallRecord,
      );
      const digests = new Set(
        entries.filter((e) => e.role !== 'developer').map((e) => e.request),
      );
      expect(calls.length).toBeGreaterThan(3);
      for (const record of calls)
        expect(
          digests.has(requestDigest(record.attempt.role, record.input)),
        ).toBe(true);
      expectNoKeys(runDir);
    } finally {
      // No worker may outlive its temporary root.
      l.active?.worker?.kill('SIGKILL');
      await decision.close();
      await world.close();
    }
  });
  it('stops at a round boundary, checkpoints, and resumes without repeating a call', async () => {
    const decision = await decisionServer('every-round');
    const world = await worldServer();
    const l = launcher();
    try {
      const id = l.start(config(decision.url, world.url, { rounds: 24 }));
      const runDir = resolve(root, 'runs', id);
      await until(() => {
        try {
          return savedState(runDir).world.tick >= 4;
        } catch {
          return false;
        }
      });
      l.stop();
      await until(() => l.active?.state === 'stopped');
      const stoppedAt = savedState(runDir).world.tick;
      expect(stoppedAt).toBeLessThan(24);
      expect(
        readdirSync(resolve(runPaths(runDir).run, 'checkpoints')).length,
      ).toBeGreaterThan(1);
      l.resume(id);
      await until(() =>
        ['complete', 'failed', 'stopped'].includes(l.active?.state ?? ''),
      );
      expect(l.active?.state).toBe('complete');
      const state = savedState(runDir);
      expect(state.world.tick).toBe(24);
      const answered = state.attempts.filter(
        (a) => a.role === 'ordinary' && a.status !== 'started',
      ).length;
      const calls = fileLedger(resolve(runDir, 'ledger.jsonl'))
        .entries()
        .filter((e) => e.role === 'decision').length;
      // Every decision was requested once: a stop never resends an answered call.
      expect(calls).toBe(answered);
      expect(decision.calls).toBe(answered);
      expectNoKeys(runDir);
    } finally {
      // No worker may outlive its temporary root.
      l.active?.worker?.kill('SIGKILL');
      await decision.close();
      await world.close();
    }
  });
  it('rejects requests the World Agent never reviewed validly, and goes on', async () => {
    const decision = await decisionServer('request');
    const world = await worldServer('invalid');
    const l = launcher();
    try {
      const id = l.start(config(decision.url, world.url, { rounds: 3 }));
      await until(() =>
        ['complete', 'failed', 'stopped'].includes(l.active?.state ?? ''),
      );
      expect(l.active?.state).toBe('complete');
      const runDir = resolve(root, 'runs', id);
      expect(savedState(runDir).world.tick).toBe(3);
      expect(registryEntries(runDir)).toEqual([]);
      expect(l.status(id).requests).toMatchObject([
        { actor: 'lin', status: 'rejected' },
      ]);
      // Two World Agent attempts, each with one repair request.
      expect(world.calls).toBe(4);
    } finally {
      // No worker may outlive its temporary root.
      l.active?.worker?.kill('SIGKILL');
      await decision.close();
      await world.close();
    }
  });
  it('stops when a role reaches its call budget', async () => {
    const decision = await decisionServer('every-round');
    const world = await worldServer();
    const l = launcher();
    try {
      const id = l.start(
        config(decision.url, world.url, {
          budget: { decision: 2, world: 10, developer: 10 },
        }),
      );
      await until(() =>
        ['complete', 'failed', 'stopped'].includes(l.active?.state ?? ''),
      );
      expect(l.active?.state).toBe('stopped');
      expect(l.active?.message).toContain('decision call budget');
      expect(decision.calls).toBe(2);
      expectNoKeys(resolve(root, 'runs', id));
    } finally {
      // No worker may outlive its temporary root.
      l.active?.worker?.kill('SIGKILL');
      await decision.close();
      await world.close();
    }
  });
});

describe('launcher server', () => {
  it('serves only this machine, needs its header for changes and never returns a key', async () => {
    const server = await startLauncherServer({
      root,
      env: { PATH: process.env.PATH },
    });
    try {
      const port = new URL(server.url).port;
      expect((await raw(`${server.url}api/session`)).status).toBe(200);
      // The test root has no docs/try-configs: no presets.
      expect(JSON.parse((await raw(`${server.url}api/presets`)).text)).toEqual(
        [],
      );
      expect(
        (
          await raw(`${server.url}api/session`, {
            host: `evil.example:${port}`,
          })
        ).status,
      ).toBe(403);
      const body = JSON.stringify({ role: 'world', key: KEYS.world });
      expect(
        (await raw(`${server.url}api/key`, { method: 'POST', body })).status,
      ).toBe(403);
      const set = await raw(`${server.url}api/key`, {
        method: 'POST',
        headers: { 'x-launcher': '1', 'content-type': 'application/json' },
        body,
      });
      expect(JSON.parse(set.text)).toEqual({ ok: true, has: true });
      const after = (await raw(`${server.url}api/session`)).text;
      expect(after).not.toContain(KEYS.world);
      expect(JSON.parse(after)).toMatchObject({
        keys: { world: true, decision: false },
      });
    } finally {
      await server.close();
    }
  });
});

/** Why Node's `fetch` refuses a URL, or null when it sends the request (whatever the answer). */
async function fetchRefusal(port: number): Promise<string | null> {
  try {
    await fetch(`http://127.0.0.1:${String(port)}/`, {
      signal: AbortSignal.timeout(3000),
    });
    return null;
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause;
    return cause instanceof Error && cause.message === 'bad port'
      ? 'bad port'
      : null;
  }
}
describe('the default port', () => {
  it('is one that Node’s fetch (and the Fetch standard) does not block', async () => {
    expect(DEFAULT_PORT).toBe(4280);
    expect(await fetchRefusal(DEFAULT_PORT)).toBeNull();
    // The former default is on the Fetch standard's list of blocked ports.
    expect(await fetchRefusal(4190)).toBe('bad port');
  });
});
