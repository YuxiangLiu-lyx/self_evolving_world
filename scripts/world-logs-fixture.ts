/**
 * A launcher run for the log view's tests, made by the launcher's own code with fake models and
 * no paid call. In six rounds it holds movement (Moss walks), speech (Lin and Sol speak), a
 * repaired call (Sol's first reply is not JSON), two capability requests reviewed by the World
 * Agent, one developer handoff that registers a package (Lin's) and one the developer cannot
 * finish (Sol's), and the learning and first use of the registered capability.
 *
 * The decision agents use an OpenAI-compatible fake server, the World Agent an Anthropic fake
 * server, and the developer ChatGPT sign-in through an injected `fetch`.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';

/** Synthetic keys constructed at runtime; none may reach a saved file, a view or a download. */
export const FIXTURE_KEYS = {
  decision: ['sk', 'fake-decision-key-1111111111111111'].join('-'),
  world: ['sk', 'ant-fake-world-key-22222222222222222'].join('-'),
  developer: ['sk', 'fake-developer-token-333333333333'].join('-'),
};

interface FakeServer {
  url: string;
  calls: () => number;
  close: () => Promise<void>;
}
async function fakeServer(
  handler: (body: Record<string, unknown>) => unknown,
  delayMs: number,
): Promise<FakeServer> {
  let calls = 0;
  const server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', (c: string) => (text += c));
    request.on('end', () => {
      calls += 1;
      const body = JSON.stringify(
        handler(JSON.parse(text) as Record<string, unknown>),
      );
      setTimeout(() => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(body);
      }, delayMs);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    calls: () => calls,
    close: () =>
      new Promise<void>((done) =>
        server.close(() => {
          done();
        }),
      ),
  };
}

const step = (action: unknown, repeat: number) => ({
  action,
  repeat,
  until: null,
  guard: null,
});
const plan = (intention: string, steps: unknown[]) =>
  JSON.stringify({
    queries: [],
    result_json: JSON.stringify({
      intention,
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
const WAIT = { interface: 'wait', args: {} };
const tell = (text: string) => ({ interface: 'tell', args: { text } });
const request = (name: string, fn: string) => ({
  interface: 'request',
  args: {
    name,
    function: fn,
    conditions: 'I carry some items.',
    inputs: 'None.',
    costs: 'One round of attention.',
    effects: 'A reported total; nothing changes.',
  },
});
/** The capability the developer registers for Lin. */
export const FIXTURE_ABILITY = 'count-carried-items';
/** Words spoken in the fixture, verbatim. */
export const FIXTURE_WORDS = {
  lin: 'I will ask for a way to count what I carry.',
  sol: 'Good morning, everyone.',
};
export const FIXTURE_REQUESTS = {
  lin: 'Count what I carry',
  sol: 'Weigh what I carry',
};

/** One decision reply: a function of the person, the round and whether it is a repair. */
function decide(
  actor: string,
  tick: number,
  repair: boolean,
  position: { x: number; y: number } | null,
): string {
  if (actor === 'lin')
    return tick === 0
      ? plan('Ask for a counting capability, then rest.', [
          step(tell(FIXTURE_WORDS.lin), 1),
          step(
            request(
              FIXTURE_REQUESTS.lin,
              'Count every unit I carry and report the total.',
            ),
            1,
          ),
          step(WAIT, 200),
        ])
      : // Lin decides again once the capability is mastered (round 4) and uses it.
        tick >= 3
        ? plan('Count what I carry with the new capability.', [
            step({ interface: FIXTURE_ABILITY, args: {} }, 1),
            step(WAIT, 200),
          ])
        : plan('Rest.', [step(WAIT, 200)]);
  if (actor === 'moss')
    return plan('Walk east for a while.', [
      step(
        {
          interface: 'navigate',
          args: {
            target: '',
            x: (position?.x ?? 15) + 3,
            y: (position?.y ?? 15) + 1,
          },
        },
        4,
      ),
      step(WAIT, 200),
    ]);
  // Sol: the first reply is not JSON, the repair is; a request from round 3.
  if (tick === 0 && !repair) return 'Let me think about this first.';
  if (tick === 0)
    return plan('Greet the others.', [
      step(tell(FIXTURE_WORDS.sol), 1),
      step(WAIT, 1),
    ]);
  if (tick < 2) return plan('Wait a little.', [step(WAIT, 1)]);
  return plan('Ask for a weighing capability, then rest.', [
    step(
      request(
        FIXTURE_REQUESTS.sol,
        'Weigh every unit I carry and report the weight.',
      ),
      1,
    ),
    step(WAIT, 200),
  ]);
}

/** The World Agent: every request is to be developed. */
function review(body: Record<string, unknown>) {
  const messages = body.messages as { content: string }[];
  const input = JSON.parse(messages[0]?.content ?? '{}') as {
    packet: { requests: Record<string, unknown> };
  };
  const reviews = Object.keys(input.packet.requests).map((actor) => ({
    actor,
    decision: 'develop',
    ability: null,
    reason: 'No current interface counts or weighs carried items.',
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
/** A package that does not type-check: its validation fails. */
const badPackage = `export const PACKAGE: number = 'not a package';\n`;

const completed = (text: string) => {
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
  return new Response(
    `event: response.completed\ndata: ${JSON.stringify(event)}\n\n`,
    { headers: { 'content-type': 'text/event-stream' } },
  );
};
/** The developer (ChatGPT sign-in through `fetch`): Lin's package passes; Sol's does not
 * type-check, and with one validation the handoff ends rejected. */
export const fixtureDeveloperFetch: typeof fetch = (_url, init) => {
  const body = JSON.parse(
    typeof init?.body === 'string' ? init.body : '{}',
  ) as { input: { content: string }[] };
  const brief = body.input[0]?.content ?? '';
  const scope = /scope ([a-z0-9-]+)\./.exec(brief)?.[1] ?? '';
  const requester = /"actor": "([a-z0-9-]+)"/.exec(brief)?.[1] ?? 'lin';
  const learning = Number(/"learning": (\d+)/.exec(brief)?.[1] ?? '2');
  const first = body.input.length === 1;
  const reply =
    requester !== 'sol'
      ? {
          notes: 'Write the counting package and validate it.',
          actions: [
            {
              tool: 'write_file',
              path: 'work/package.ts',
              content: goodPackage(scope, requester, learning),
            },
            {
              tool: 'write_file',
              path: 'work/package.test.ts',
              content: goodTest,
            },
            { tool: 'run_validation', path: null, content: null },
          ],
        }
      : first
        ? {
            notes: 'Write the weighing package and validate it.',
            actions: [
              {
                tool: 'write_file',
                path: 'work/package.ts',
                content: badPackage,
              },
              { tool: 'run_validation', path: null, content: null },
            ],
          }
        : {
            notes: 'Look at the files again.',
            actions: [{ tool: 'list_files', path: null, content: null }],
          };
  return Promise.resolve(completed(JSON.stringify(reply)));
};

/** The fake decision and World Agent servers. `delayMs` slows each reply, so that a page can
 * watch the rounds come in. */
export async function fixtureModels(delayMs = 0) {
  const decision = await fakeServer((body) => {
    const messages = body.messages as { content: string }[];
    const content = messages[1]?.content ?? '{}';
    const input = JSON.parse(content) as {
      longContext: { actor: string };
      tick: number;
    };
    const at = /"position":\{"x":([\d.]+),"y":([\d.]+)\}/.exec(content);
    return {
      id: 'chatcmpl-fake',
      choices: [
        {
          message: {
            role: 'assistant',
            content: decide(
              input.longContext.actor,
              input.tick,
              messages.length > 2,
              at ? { x: Number(at[1]), y: Number(at[2]) } : null,
            ),
          },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 900, completion_tokens: 60 },
    };
  }, delayMs);
  const world = await fakeServer(review, delayMs);
  return {
    decision,
    world,
    close: async () => {
      await decision.close();
      await world.close();
    },
  };
}

/** The fixture run's settings (no key: keys are given to the launcher). */
export function fixtureConfig(decisionUrl: string, worldUrl: string) {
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
        turns: 2,
        validations: 1,
        minutes: 5,
      },
    },
  };
}

/** Session strings planted in the run's files after it ends, as a model or a tool might have
 * echoed them; the views and downloads must show none of them. */
export const PLANTED = {
  jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0LXNlc3Npb24ifQ.c2lnbmF0dXJlLW9mLXRoZS10ZXN0',
  token: 'planted-access-token-value-4444',
  bearer: 'planted-bearer-value-5555',
};
/** Every string that must never be shown or downloaded. */
export const SECRETS = [
  ...Object.values(FIXTURE_KEYS),
  PLANTED.jwt,
  PLANTED.token,
  PLANTED.bearer,
];

/** Plant the session strings and two keys where a reader would show them: the error of the
 * invalid decision reply (calls table and call detail), a developer turn (request card) and the
 * worker log (file downloads). */
export function plantSecrets(runDir: string): void {
  const ledger = resolve(runDir, 'ledger.jsonl');
  const rows = readFileSync(ledger, 'utf8').split('\n');
  const invalid = rows.findIndex((line) =>
    line.includes('"outcome":"invalid"'),
  );
  if (invalid < 0) throw new Error('The fixture run has no invalid reply.');
  const entry = JSON.parse(rows[invalid] ?? '{}') as { error?: string };
  entry.error = `${entry.error ?? ''} Upstream echoed Authorization: Bearer ${PLANTED.bearer} for ${FIXTURE_KEYS.decision}.`;
  rows[invalid] = JSON.stringify(entry);
  writeFileSync(ledger, rows.join('\n'));
  appendFileSync(
    resolve(runDir, 'development', 'development-1', 'transcript.jsonl'),
    JSON.stringify({
      turn: 9,
      at: new Date(0).toISOString(),
      valid: true,
      reply: JSON.stringify({
        notes: `Echoed {"access_token": "${PLANTED.token}"} and ${PLANTED.jwt}.`,
        actions: [{ tool: 'list_files', path: null, content: null }],
      }),
      results: `Seen: ${FIXTURE_KEYS.world}`,
    }) + '\n',
  );
  appendFileSync(
    resolve(runDir, 'state', 'supervisor.log'),
    `Planted: ${FIXTURE_KEYS.world} ${PLANTED.jwt} "accessToken": "${PLANTED.token}"\n`,
  );
}
