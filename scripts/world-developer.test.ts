import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { v7Install } from '@self-evolving-world/world-core';
import type { V7Review, V7World } from '@self-evolving-world/world-core';
import { initialLongWorld } from '../apps/simulator/src/long-scenario.js';
import {
  memoryLedger,
  outputCounts,
  roleModel,
} from '../apps/simulator/src/provider-role.js';
import type { ModelTransport } from '../apps/simulator/src/provider-transports.js';
import { codeViews, staticIssues } from './world-developer-check.js';
import { DeveloperSandbox } from './world-developer-sandbox.js';
import {
  prepareHandoff,
  runBuiltInDeveloper,
  runCliDeveloper,
} from './world-developer.js';
import type { DeveloperHandoff } from './world-developer.js';
import {
  loadRunPackages,
  registryEntries,
  runRegistry,
} from './world-registry.js';

// Each validation type-checks, runs the package's tests and installs it in a child process.
vi.setConfig({ testTimeout: 900_000 });

const base = resolve('validation-results', 'world-developer-tests');
mkdirSync(base, { recursive: true });
const runs: string[] = [];
const newRun = () => {
  const dir = mkdtempSync(resolve(base, 'run-'));
  runs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of runs) rmSync(dir, { recursive: true, force: true });
});

const world: V7World = initialLongWorld('local-test', 'long-culture-v2');
const scope = world.config.development?.scope ?? '';
const requester = world.actors[0]?.id ?? '';
const review: V7Review = {
  actor: requester,
  decision: 'develop',
  ability: null,
  reason: 'No interface counts carried items.',
  specification:
    'Count every unit the person carries, in one round, without changing anything; emit an event with the total.',
  learning: 2,
};
const handoff = (attempt: string): DeveloperHandoff => ({
  attempt,
  tick: world.tick,
  scope,
  requests: {
    [requester]: {
      interface: 'request',
      args: { need: 'count carried items' },
    },
  },
  reviews: [review],
});

export const GOOD_PACKAGE = `import type {
  V7ActionContext,
  V7HandlerResult,
  V7Package,
} from '@self-evolving-world/world-core';
import { v7ObjectSchema } from '@self-evolving-world/world-core';

const ID = 'count-carried-items';
const EVENT = 'carried-items-counted';

function execute(c: V7ActionContext): V7HandlerResult {
  const carried = c.world.stacks.filter((s) => s.owner === c.actor.id);
  const total = carried.reduce((n, s) => n + s.quantity, 0);
  c.emit(EVENT, \`\${c.actor.name} counts \${String(total)} carried units.\`, {
    total,
    stacks: carried.length,
  });
  return { complete: true, writes: [] };
}

export const PACKAGE: V7Package = {
  id: ID,
  version: 1,
  scope: '${scope}',
  dependencies: ['foundation-open@1'],
  description: 'Count the units a person carries; changes nothing.',
  abilities: [
    {
      id: ID,
      name: 'Count carried items',
      function: 'Count every unit the person carries and report the total.',
      equivalence: 'inventory:count:carried:1',
      parameters: v7ObjectSchema({}),
      references: {},
      prerequisites: [],
      learning: 2,
      costs: 'One round of attention; nothing is spent.',
      effects: 'Emits carried-items-counted with the total; no change.',
      handler: 'run.count-carried-items',
      revision: 'count-carried-items@1',
      authored: false,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: { duration: 1, interruption: 'cancel', progress: 'Atomic count.' },
    },
  ],
  handlers: { 'run.count-carried-items': execute },
  processes: {},
  visualComponents: [],
  events: [EVENT],
  resources: [],
  satisfaction: [],
};
export const ASSIGNMENTS: Record<string, string> = { ${requester}: ID };
export const REVIEW =
  'One atomic round counts the owned stacks of the person and emits the total; nothing moves or changes. Assumption: carried means owned.';
`;
const GOOD_TEST = `import { describe, expect, it } from 'vitest';
import { continuousRegistry, v7Install, v7Registry } from '@self-evolving-world/world-core';
import { WORLD } from '../fixture/world.js';
import { PACKAGE } from './package.js';

describe('count-carried-items', () => {
  it('installs into the current world and counts', () => {
    const registry = v7Registry([...continuousRegistry(WORLD).packages, PACKAGE]);
    const world = v7Install(WORLD, registry, 'count-carried-items@1');
    expect(world.abilities.some((a) => a.id === 'count-carried-items')).toBe(true);
    const actor = world.actors[0];
    if (!actor) throw new Error('No person.');
    const events: string[] = [];
    const handler = PACKAGE.handlers['run.count-carried-items'];
    if (!handler) throw new Error('No handler.');
    const result = handler({
      world,
      actor,
      action: { interface: 'count-carried-items', args: {} },
      work: { remaining: 1, spend() {} },
      emit: (type) => events.push(type),
    });
    expect(result.complete).toBe(true);
    expect(events).toEqual(['carried-items-counted']);
  });
});
`;
const FAILING_TEST = GOOD_TEST.replace(
  "toEqual(['carried-items-counted'])",
  "toEqual(['something-else'])",
);

const reply = (actions: unknown[], notes = 'step') =>
  JSON.stringify({ notes, actions });
const tool = (
  name: string,
  path: string | null = null,
  content: string | null = null,
) => ({
  tool: name,
  path,
  content,
});
/** A scripted fake developer model behind the real role layer. */
function scripted(replies: string[]) {
  let i = 0;
  const transport: ModelTransport = () => {
    const text = replies[Math.min(i, replies.length - 1)] ?? '{}';
    i += 1;
    return Promise.resolve({
      text,
      responseId: `fake-${String(i)}`,
      usage: { inputTokens: 1000, outputTokens: 200 },
      http: { status: 200, requestId: null, contentType: 'application/json' },
      evidence: '',
    });
  };
  const ledger = memoryLedger();
  return {
    ledger,
    calls: () => i,
    model: roleModel({
      role: 'developer',
      config: {
        kind: 'openai-compatible',
        model: 'scripted',
        baseUrl: 'http://127.0.0.1:1',
      },
      transport,
      ledger,
      redact: (t) => t,
    }),
  };
}

describe('developer sandbox', () => {
  it('refuses writes outside the working directory and reads of other files', () => {
    const run = newRun();
    const dir = prepareHandoff(run, handoff('development-9'), world);
    const sandbox = new DeveloperSandbox(process.cwd(), dir);
    for (const path of [
      '../escape.ts',
      '/tmp/escape.ts',
      'work/../../escape.ts',
      'work/sub/escape.ts',
      'work/package.json',
      'work/Package.ts',
      'fixture/world.ts',
      'handoff.json',
      'scripts/world-developer.ts',
    ])
      expect(sandbox.write(path, 'export const x = 1;\n')).toMatch(/^Refused/);
    for (const path of [
      'package.json',
      'apps/simulator/src/chatgpt-auth.ts',
      '../handoff.json',
      'handoff.json',
      '/etc/passwd',
      '~/.config/self-evolving-world/chatgpt-session.json',
      'work/../world.json',
    ])
      expect(sandbox.read(path)).toMatch(/^Refused/);
    expect(existsSync(resolve(run, 'escape.ts'))).toBe(false);
    expect(readdirSync(resolve(dir, 'work'))).toEqual([]);
    // A planted link is neither followed for writing nor read.
    symlinkSync(
      resolve(dir, 'handoff.json'),
      resolve(dir, 'work', 'linked.ts'),
    );
    symlinkSync(
      resolve(run, 'dangling.ts'),
      resolve(dir, 'work', 'dangling.ts'),
    );
    expect(sandbox.write('work/linked.ts', 'x')).toMatch(/^Refused/);
    expect(sandbox.write('work/dangling.ts', 'x')).toMatch(/^Refused/);
    expect(sandbox.read('work/linked.ts')).toMatch(/^Refused/);
    expect(existsSync(resolve(run, 'dangling.ts'))).toBe(false);
    expect(sandbox.write('work/package.ts', 'export const x = 1;\n')).toMatch(
      /^Wrote/,
    );
    expect(sandbox.read('contract/continuous-types.ts')).toContain(
      'export interface V7Package',
    );
    expect(sandbox.read('fixture/README.md')).toContain(requester);
  });
  it('allows only world-core imports and refuses host access, even inside template expressions', () => {
    expect(
      staticIssues({
        'package.ts': GOOD_PACKAGE,
        'package.test.ts': GOOD_TEST,
      }),
    ).toEqual([]);
    const bad = (code: string) =>
      staticIssues({ 'package.ts': code, 'package.test.ts': GOOD_TEST });
    expect(bad("import { readFileSync } from 'node:fs';\n").join()).toContain(
      'node:fs',
    );
    expect(bad('const k = process.env.KEY;\n').join()).toContain('process');
    expect(bad('const m = await import("x");\n').join()).toContain(
      'dynamic import',
    );
    expect(bad('const t = `${process.env.KEY}`;\n').join()).toContain(
      'process',
    );
    expect(bad('fetch("https://example.com");\n').join()).toContain('network');
    expect(bad('const x = Math.random();\n').join()).toContain('randomness');
    expect(bad("const f = ''.constructor.constructor;\n").join()).toContain(
      'prototype',
    );
    expect(bad("const s = 'process and fetch are words here';\n")).toEqual([]);
    expect(staticIssues({ 'package.ts': GOOD_PACKAGE })).toContain(
      'No test file: write at least work/package.test.ts.',
    );
    expect(codeViews('const a = `x ${b} y`;').bare).toBe(
      'const a = `  ${b}  `;',
    );
  });
});

describe('built-in developer', () => {
  it('registers a known-good package written within a few turns', async () => {
    const run = newRun();
    const fake = scripted([
      reply(
        [tool('list_files'), tool('read_file', 'fixture/README.md')],
        'look first',
      ),
      reply([
        tool('write_file', 'work/package.ts', GOOD_PACKAGE),
        tool('write_file', 'work/package.test.ts', GOOD_TEST),
        tool('run_validation'),
      ]),
    ]);
    const outcome = await runBuiltInDeveloper({
      runDir: run,
      handoff: handoff('development-1'),
      world,
      model: fake.model,
      redact: (t) => t,
    });
    expect(outcome).toMatchObject({
      status: 'registered',
      package: 'count-carried-items@1',
      assignments: { [requester]: 'count-carried-items' },
      turns: 2,
      validations: 1,
    });
    expect(fake.calls()).toBe(2);
    expect(
      outputCounts(fake.ledger.entries())[
        'developer|openai-compatible|scripted'
      ],
    ).toMatchObject({
      valid: 2,
      invalid: 0,
    });
    expect(registryEntries(run).map((e) => e.key)).toEqual([
      'count-carried-items@1',
    ]);
    const packages = await loadRunPackages(run);
    const installed = v7Install(
      world,
      runRegistry(world, packages),
      'count-carried-items@1',
    );
    expect(
      installed.abilities.some((a) => a.id === 'count-carried-items'),
    ).toBe(true);
    const dir = resolve(run, 'development', 'development-1');
    expect(
      readFileSync(resolve(dir, 'transcript.jsonl'), 'utf8').trim().split('\n'),
    ).toHaveLength(2);
    expect(
      JSON.parse(readFileSync(resolve(dir, 'result.json'), 'utf8')),
    ).toMatchObject({
      status: 'registered',
    });
  });
  it('rejects a developer that keeps failing once its limits are reached, registering nothing', async () => {
    const run = newRun();
    const fake = scripted([
      'not json at all',
      'still not json',
      reply([
        tool('write_file', 'work/package.ts', GOOD_PACKAGE),
        tool('write_file', 'work/package.test.ts', FAILING_TEST),
        tool('run_validation'),
      ]),
    ]);
    const outcome = await runBuiltInDeveloper({
      runDir: run,
      handoff: handoff('development-2'),
      world,
      model: fake.model,
      redact: (t) => t,
      limits: { turns: 3, validations: 1 },
    });
    expect(outcome.status).toBe('rejected');
    expect(outcome.package).toBeNull();
    expect(outcome.turns).toBe(3);
    expect(outcome.validations).toBe(1);
    expect(outcome.lastValidation).toContain('[FAIL] tests');
    expect(outcome.reason).toContain('limit');
    expect(registryEntries(run)).toEqual([]);
    expect(existsSync(resolve(run, 'registry'))).toBe(false);
    expect(
      outputCounts(fake.ledger.entries())[
        'developer|openai-compatible|scripted'
      ],
    ).toMatchObject({
      invalid: 2,
    });
  });
});

describe('external CLI developer', () => {
  const fakeCli = (body: string) => {
    const bin = mkdtempSync(resolve(base, 'bin-'));
    runs.push(bin);
    const path = resolve(bin, 'claude');
    writeFileSync(path, `#!/usr/bin/env node\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  };
  it('uses the same directory, gate and registry', async () => {
    const run = newRun();
    const command = fakeCli(`import('node:fs').then(({ writeFileSync }) => {
  writeFileSync('work/package.ts', ${JSON.stringify(GOOD_PACKAGE)});
  writeFileSync('work/package.test.ts', ${JSON.stringify(GOOD_TEST)});
  console.log('done');
});`);
    const outcome = await runCliDeveloper({
      cli: 'claude',
      command,
      runDir: run,
      handoff: handoff('development-3'),
      world,
      redact: (t) => t,
    });
    expect(outcome).toMatchObject({
      status: 'registered',
      developer: 'claude-cli',
      package: 'count-carried-items@1',
      validations: 1,
    });
    expect(registryEntries(run)).toHaveLength(1);
  });
  it('rejects a CLI that writes outside its working directory', async () => {
    const run = newRun();
    const command = fakeCli(
      "import('node:fs').then((fs) => fs.writeFileSync('fixture/README.md', 'changed'));",
    );
    const outcome = await runCliDeveloper({
      cli: 'claude',
      command,
      runDir: run,
      handoff: handoff('development-4'),
      world,
      redact: (t) => t,
    });
    expect(outcome).toMatchObject({ status: 'rejected', validations: 0 });
    expect(outcome.reason).toContain('outside its working directory');
    expect(registryEntries(run)).toEqual([]);
  });
});
