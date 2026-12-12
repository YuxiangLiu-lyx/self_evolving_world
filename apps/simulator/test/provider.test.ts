import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  continuousProvider,
  continuousRequest,
} from '../src/continuous-provider.js';
import type { V7CallRecord } from '../src/continuous-run.js';
import {
  environmentKeyName,
  parseProviderConfig,
} from '../src/provider-config.js';
import type { ProviderConfig, RoleId } from '../src/provider-config.js';
import { KeyRing, printableRequest } from '../src/provider-keys.js';
import {
  BudgetExhausted,
  callsByRole,
  fileLedger,
  memoryLedger,
  outputCounts,
  pipelineProvider,
  providerTransport,
  roleModel,
  testConnection,
} from '../src/provider-role.js';
import type { ProviderLedger } from '../src/provider-role.js';
import { anthropicSchema, parseStrictJson } from '../src/provider-schema.js';
import {
  fromResponsesRequest,
  responsesBody,
} from '../src/provider-transports.js';
import type {
  ModelRequest,
  ResponsesRequest,
} from '../src/provider-transports.js';
import {
  anthropicReply,
  errorReply,
  fakeServer,
  openaiReply,
  responsesStream,
} from './provider-servers.js';

// Construct the synthetic credential so the source does not resemble a real key.
const FAKE_KEY = ['sk', 'fake-launcher-key-0123456789abcdef'].join('-');
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'count', 'tags'],
  properties: {
    answer: { type: 'string', maxLength: 40 },
    count: { type: 'integer', minimum: 1 },
    tags: { type: 'array', maxItems: 2, items: { type: 'string' } },
  },
};
const VALID = JSON.stringify({ answer: 'yes', count: 2, tags: ['a'] });
const request = (model: string): ModelRequest => ({
  model,
  instructions: 'Answer in JSON.',
  input: [{ role: 'user', content: 'Question?' }],
  schemaName: 'answer',
  schema: SCHEMA,
  maxOutputTokens: 500,
});
const archived = (name: string) =>
  JSON.parse(
    readFileSync(`experiment/ex16/calls/${name}.json`, 'utf8'),
  ) as V7CallRecord;

let closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.map((close) => close()));
  closers = [];
});
async function server(...replies: Parameters<typeof fakeServer>[0]) {
  const s = await fakeServer(replies);
  closers.push(s.close);
  return s;
}
function model(
  role: RoleId,
  config: ProviderConfig,
  ledger: ProviderLedger,
  ring: KeyRing,
  anthropicBaseUrl?: string,
  beforeCall?: (role: RoleId) => void,
) {
  return roleModel({
    role,
    config,
    ledger,
    redact: (t) => ring.redactAll(t),
    transport: providerTransport(config, () => ring.get(role), {
      ...(anthropicBaseUrl ? { anthropicBaseUrl } : {}),
    }),
    ...(beforeCall ? { beforeCall } : {}),
  });
}

describe('provider configuration and keys', () => {
  it('validates each kind and refuses keys in a configuration', () => {
    expect(
      parseProviderConfig(
        {
          kind: 'openai-compatible',
          model: 'llama3.1:8b',
          baseUrl: 'http://localhost:11434/v1/',
        },
        'decision',
      ),
    ).toEqual({
      kind: 'openai-compatible',
      model: 'llama3.1:8b',
      baseUrl: 'http://localhost:11434/v1',
    });
    expect(
      parseProviderConfig(
        { kind: 'anthropic', model: 'claude-opus-5-5', effort: 'low' },
        'world',
      ),
    ).toEqual({ kind: 'anthropic', model: 'claude-opus-5-5', effort: 'low' });
    expect(() =>
      parseProviderConfig(
        { kind: 'anthropic', model: 'claude-opus-5-5', apiKey: FAKE_KEY },
        'world',
      ),
    ).toThrow('never saved');
    expect(() =>
      parseProviderConfig(
        {
          kind: 'chatgpt-signin',
          model: 'gpt-6.1-sol',
          baseUrl: 'https://x.y',
        },
        'decision',
      ),
    ).toThrow('base URL');
    expect(() =>
      parseProviderConfig(
        {
          kind: 'openai-compatible',
          model: 'gpt',
          baseUrl: `https://user:${FAKE_KEY}@api.example.com/v1`,
        },
        'developer',
      ),
    ).toThrow('credentials');
    expect(() =>
      parseProviderConfig({ kind: 'other', model: 'm' }, 'developer'),
    ).toThrow('kind');
  });
  it('names the environment variable of each role and provider', () => {
    const openai: ProviderConfig = {
      kind: 'openai-compatible',
      model: 'gpt-5',
      baseUrl: 'https://api.openai.com/v1',
    };
    expect(
      environmentKeyName('world', openai, {
        OPENAI_API_KEY: 'x',
        SEW_WORLD_API_KEY: 'y',
      }),
    ).toBe('SEW_WORLD_API_KEY');
    expect(environmentKeyName('world', openai, { OPENAI_API_KEY: 'x' })).toBe(
      'OPENAI_API_KEY',
    );
    expect(
      environmentKeyName(
        'decision',
        { kind: 'anthropic', model: 'claude-haiku-5-5' },
        { ANTHROPIC_API_KEY: 'k' },
      ),
    ).toBe('ANTHROPIC_API_KEY');
    expect(
      environmentKeyName(
        'decision',
        { ...openai, baseUrl: 'http://localhost:11434/v1' },
        { OPENAI_API_KEY: 'x' },
      ),
    ).toBeUndefined();
  });
  it('never serializes, prints or echoes a key', () => {
    const ring = new KeyRing();
    ring.set('decision', FAKE_KEY);
    expect(JSON.stringify({ ring })).not.toContain(FAKE_KEY);
    expect(inspect(ring)).not.toContain(FAKE_KEY);
    expect(String(ring)).not.toContain(FAKE_KEY);
    expect(ring.redact(`echo ${FAKE_KEY} echo`)).toBe('echo [REDACTED] echo');
    expect(
      ring.redactAll(
        `Authorization: Bearer abcdefghijklmnop12 and ${['sk', 'anotherkeythatisnotstored99'].join('-')}`,
      ),
    ).not.toMatch(/abcdefghijklmnop12|anotherkeythatisnotstored99/);
    const printed = printableRequest(
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': FAKE_KEY, 'content-type': 'application/json' },
      JSON.stringify({ note: FAKE_KEY }),
      (t) => ring.redactAll(t),
    );
    expect(printed).not.toContain(FAKE_KEY);
    expect(printed).toContain('content-type');
  });
});

describe('strict JSON validation', () => {
  it('accepts only one exact JSON value matching the schema', () => {
    expect(parseStrictJson(VALID, SCHEMA)).toEqual({
      ok: true,
      value: { answer: 'yes', count: 2, tags: ['a'] },
    });
    expect(
      parseStrictJson(`\`\`\`json\n${VALID}\n\`\`\``, SCHEMA),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining('code fence') as unknown,
    });
    expect(parseStrictJson(`${VALID} trailing`, SCHEMA).ok).toBe(false);
    const wrong = parseStrictJson(
      JSON.stringify({
        answer: 'yes',
        count: 0,
        tags: ['a', 'b', 'c'],
        extra: 1,
      }),
      SCHEMA,
    );
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) {
      expect(wrong.error).toContain('at least 1');
      expect(wrong.error).toContain('more than 2 items');
      expect(wrong.error).toContain('unexpected field "extra"');
    }
  });
  it('sends Anthropic a schema without unsupported constraints', () => {
    const request = continuousRequest(
      'claude-test',
      'ordinary',
      archived('ordinary-1').input,
    ) as ResponsesRequest;
    const sent = JSON.stringify(anthropicSchema(request.text.format.schema));
    expect(sent).not.toMatch(/"(minimum|maxItems|maxLength)"/);
    expect(sent).toContain('"anyOf":[{"type":"string"},{"type":"null"}]');
  });
});

describe('openai-compatible provider', () => {
  it('sends a strict schema request with the key and reads usage', async () => {
    const s = await server(openaiReply(VALID));
    const ring = new KeyRing();
    ring.set('decision', FAKE_KEY);
    const ledger = memoryLedger();
    const config = parseProviderConfig(
      {
        kind: 'openai-compatible',
        model: 'local-model',
        baseUrl: `${s.url}/v1`,
      },
      'decision',
    );
    const result = await model('decision', config, ledger, ring).complete(
      request('local-model'),
    );
    expect(result).toMatchObject({ valid: true, calls: 1 });
    expect(result.reply.usage).toEqual({ inputTokens: 120, outputTokens: 30 });
    const call = s.calls[0];
    expect(call?.path).toBe('/v1/chat/completions');
    expect(call?.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
    expect(call?.body).toMatchObject({
      model: 'local-model',
      messages: [
        { role: 'system', content: 'Answer in JSON.' },
        { role: 'user', content: 'Question?' },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'answer', strict: true, schema: SCHEMA },
      },
      max_tokens: 500,
      stream: false,
    });
    expect(ledger.entries()).toMatchObject([
      {
        role: 'decision',
        provider: 'openai-compatible',
        model: 'local-model',
        kind: 'call',
        outcome: 'valid',
      },
    ]);
  });
  it('repairs one invalid reply with one retry and counts both', async () => {
    const s = await server(
      openaiReply(`\`\`\`json\n${VALID}\n\`\`\``),
      openaiReply(VALID),
    );
    const ledger = memoryLedger();
    const config = parseProviderConfig(
      { kind: 'openai-compatible', model: 'm1', baseUrl: s.url },
      'world',
    );
    const result = await model('world', config, ledger, new KeyRing()).complete(
      request('m1'),
    );
    expect(result).toMatchObject({ valid: true, calls: 2, text: VALID });
    expect(s.calls[0]?.headers.authorization).toBeUndefined();
    const retry = s.calls[1]?.body.messages as {
      role: string;
      content: string;
    }[];
    expect(retry.map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
    ]);
    expect(retry[3]?.content).toContain('code fence');
    expect(outputCounts(ledger.entries())).toMatchObject({
      'world|openai-compatible|m1': {
        calls: 2,
        invalid: 1,
        valid: 1,
        repaired: 1,
      },
    });
  });
  it('returns a still-invalid reply after one repair, for the pipeline to reject', async () => {
    const s = await server(
      openaiReply('not json'),
      openaiReply('{"answer":1}'),
    );
    const ledger = memoryLedger();
    const config = parseProviderConfig(
      { kind: 'openai-compatible', model: 'm2', baseUrl: s.url },
      'decision',
    );
    const result = await model(
      'decision',
      config,
      ledger,
      new KeyRing(),
    ).complete(request('m2'));
    expect(result.valid).toBe(false);
    expect(result.error).toContain('expected string');
    expect(s.calls).toHaveLength(2);
    expect(
      outputCounts(ledger.entries())['decision|openai-compatible|m2'],
    ).toMatchObject({
      invalid: 2,
      repaired: 0,
    });
  });
});

describe('anthropic provider', () => {
  it('uses the Messages API with output_config.format and sums cached input', async () => {
    const s = await server(anthropicReply(VALID));
    const ring = new KeyRing();
    ring.set('world', FAKE_KEY);
    const ledger = memoryLedger();
    const config = parseProviderConfig(
      { kind: 'anthropic', model: 'claude-opus-5-5', effort: 'low' },
      'world',
    );
    const result = await model('world', config, ledger, ring, s.url).complete(
      request('claude-opus-5-5'),
    );
    expect(result.valid).toBe(true);
    expect(result.reply.usage).toEqual({ inputTokens: 100, outputTokens: 25 });
    const call = s.calls[0];
    expect(call?.path).toBe('/v1/messages');
    expect(call?.headers['x-api-key']).toBe(FAKE_KEY);
    expect(call?.headers['anthropic-version']).toBe('2026-10-21');
    expect(call?.body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 500,
      system: 'Answer in JSON.',
      messages: [{ role: 'user', content: 'Question?' }],
      output_config: { format: { type: 'json_schema' }, effort: 'low' },
    });
    expect(JSON.stringify(call?.body)).not.toMatch(
      /"(minimum|maxItems|maxLength)"/,
    );
  });
  it('repairs a reply that misses a field', async () => {
    const s = await server(
      anthropicReply('{"answer":"yes","count":2}'),
      anthropicReply(VALID),
    );
    const ring = new KeyRing();
    ring.set('decision', FAKE_KEY);
    const ledger = memoryLedger();
    const result = await model(
      'decision',
      { kind: 'anthropic', model: 'claude-haiku-5-5' },
      ledger,
      ring,
      s.url,
    ).complete(request('claude-haiku-5-5'));
    expect(result).toMatchObject({ valid: true, calls: 2 });
    expect(
      (s.calls[1]?.body.messages as { content: string }[])[1]?.content,
    ).toBe('{"answer":"yes","count":2}');
    expect(ledger.entries().map((e) => [e.kind, e.outcome])).toEqual([
      ['call', 'invalid'],
      ['repair', 'valid'],
    ]);
  });
  it('refuses to send without a key and reports HTTP errors without the key', async () => {
    const s = await server(
      errorReply(401, 'authentication_error', `invalid x-api-key ${FAKE_KEY}`),
    );
    const ledger = memoryLedger();
    const empty = model(
      'decision',
      { kind: 'anthropic', model: 'claude-haiku-5-5' },
      ledger,
      new KeyRing(),
      s.url,
    );
    await expect(empty.complete(request('claude-haiku-5-5'))).rejects.toThrow(
      'No Anthropic API key',
    );
    expect(s.calls).toHaveLength(0);
    const ring = new KeyRing();
    ring.set('decision', FAKE_KEY);
    const keyed = model(
      'decision',
      { kind: 'anthropic', model: 'claude-haiku-5-5' },
      ledger,
      ring,
      s.url,
    );
    const error = await keyed
      .complete(request('claude-haiku-5-5'))
      .catch((e: unknown) => e);
    expect(String(error)).toContain('HTTP 401 authentication_error');
    expect(String(error)).not.toContain(FAKE_KEY);
    expect(JSON.stringify(ledger.entries())).not.toContain(FAKE_KEY);
  });
});

describe('experiment pipeline provider', () => {
  it('builds the experiments request and sends the ChatGPT body byte for byte', async () => {
    const raw = archived('ordinary-1');
    const reply = raw.response?.text ?? '';
    const bodies: string[] = [];
    const fetchStub: typeof fetch = (_url, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return Promise.resolve(
        new Response(responsesStream(reply), {
          headers: { 'content-type': 'text/event-stream' },
        }),
      );
    };
    await continuousProvider(
      'offline-token-value',
      'gpt-6.1-sol',
      fetchStub,
    )('ordinary', raw.input);
    const config: ProviderConfig = {
      kind: 'chatgpt-signin',
      model: 'gpt-6.1-sol',
    };
    const ledger = memoryLedger();
    const decision = roleModel({
      role: 'decision',
      config,
      ledger,
      redact: (t) => t,
      transport: providerTransport(config, () => undefined, {
        fetch: fetchStub,
        chatgptToken: () => Promise.resolve('offline-token-value'),
      }),
    });
    const result = await pipelineProvider({ decision, world: decision })(
      'ordinary',
      raw.input,
    );
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toBe(bodies[0]);
    expect(result.text).toBe(reply);
    expect(result.usage).toEqual({ inputTokens: 200, outputTokens: 40 });
    expect(ledger.entries()[0]).toMatchObject({
      schema: 'bounded_decision',
      outcome: 'valid',
    });
  });
  it('restores the experiments body from its neutral form', () => {
    for (const name of ['ordinary-1', 'world-28']) {
      const raw = archived(name);
      const built = continuousRequest(
        'gpt-6.1-sol',
        raw.attempt.role,
        raw.input,
      ) as ResponsesRequest;
      expect(JSON.stringify(responsesBody(fromResponsesRequest(built)))).toBe(
        JSON.stringify(built),
      );
    }
  });
  it('sends the same instructions and schema to other providers and repairs an empty result_json object', async () => {
    const raw = archived('ordinary-1');
    const s = await server(
      openaiReply(JSON.stringify({ queries: [], result_json: '[1,2]' })),
      openaiReply(raw.response?.text ?? ''),
    );
    const config: ProviderConfig = {
      kind: 'openai-compatible',
      model: 'local',
      baseUrl: s.url,
    };
    const ledger = memoryLedger();
    const decision = model('decision', config, ledger, new KeyRing());
    const result = await pipelineProvider({ decision, world: decision })(
      'ordinary',
      raw.input,
    );
    const built = continuousRequest(
      'local',
      'ordinary',
      raw.input,
    ) as ResponsesRequest;
    const messages = s.calls[0]?.body.messages as { content: string }[];
    expect(messages[0]?.content).toBe(built.instructions);
    expect(messages[1]?.content).toBe(built.input[0]?.content);
    expect(result.text).toBe(raw.response?.text);
    expect(ledger.entries().map((e) => e.outcome)).toEqual([
      'invalid',
      'valid',
    ]);
    expect(ledger.entries()[0]?.error).toContain(
      'result_json must hold a JSON object',
    );
  });
});

describe('budget, connection test and key absence', () => {
  it('sends nothing once the budget gate refuses', async () => {
    const s = await server(openaiReply(VALID));
    let left = 1;
    const ledger = memoryLedger();
    const m = model(
      'decision',
      { kind: 'openai-compatible', model: 'm', baseUrl: s.url },
      ledger,
      new KeyRing(),
      undefined,
      (role) => {
        if (left-- <= 0) throw new BudgetExhausted(role);
      },
    );
    await m.complete(request('m'));
    await expect(m.complete(request('m'))).rejects.toBeInstanceOf(
      BudgetExhausted,
    );
    expect(s.calls).toHaveLength(1);
    expect(callsByRole(ledger.entries())).toEqual({
      decision: 1,
      world: 0,
      developer: 0,
    });
  });
  it('tests a connection with one tiny call', async () => {
    const ok = await server(anthropicReply('{"ok":true}'));
    const ring = new KeyRing();
    ring.set('developer', FAKE_KEY);
    const config: ProviderConfig = {
      kind: 'anthropic',
      model: 'claude-sonnet-5-5',
    };
    const ledger = memoryLedger();
    const passed = await testConnection({
      role: 'developer',
      config,
      ledger,
      redact: (t) => ring.redactAll(t),
      transport: providerTransport(config, () => ring.get('developer'), {
        anthropicBaseUrl: ok.url,
      }),
    });
    expect(passed.ok).toBe(true);
    expect(ok.calls).toHaveLength(1);
    expect(ledger.entries()[0]).toMatchObject({
      kind: 'test',
      outcome: 'valid',
    });
    const bad = await server(
      errorReply(
        403,
        'permission_error',
        `key ${FAKE_KEY} cannot use this model`,
      ),
    );
    const failed = await testConnection({
      role: 'developer',
      config,
      ledger,
      redact: (t) => ring.redactAll(t),
      transport: providerTransport(config, () => ring.get('developer'), {
        anthropicBaseUrl: bad.url,
      }),
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.error).toContain('HTTP 403');
      expect(failed.error).not.toContain(FAKE_KEY);
    }
  });
  it('writes no file that contains the key, even when servers echo it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'provider-keys-'));
    try {
      const ring = new KeyRing();
      for (const role of ['decision', 'world', 'developer'] as const)
        ring.set(role, FAKE_KEY);
      const echo = JSON.stringify({
        answer: FAKE_KEY.slice(0, 30),
        count: 1,
        tags: [],
      });
      const openai = await server(
        openaiReply(`not json ${FAKE_KEY}`),
        openaiReply(echo),
        errorReply(429, 'rate_limit_error', `slow down ${FAKE_KEY}`),
      );
      const anthropic = await server(
        anthropicReply(`{"answer":"${FAKE_KEY}"}`),
        errorReply(500, 'api_error', `failure for ${FAKE_KEY}`),
      );
      const ledger = fileLedger(join(dir, 'ledger.jsonl'));
      const a = model(
        'decision',
        { kind: 'openai-compatible', model: 'm', baseUrl: openai.url },
        ledger,
        ring,
      );
      const b = model(
        'world',
        { kind: 'anthropic', model: 'claude-haiku-5-5' },
        ledger,
        ring,
        anthropic.url,
      );
      const outputs: unknown[] = [];
      outputs.push(await a.complete(request('m')));
      outputs.push(
        await a.complete(request('m')).catch((e: unknown) => String(e)),
      );
      outputs.push(await b.complete(request('claude-haiku-5-5')));
      expect(ledger.entries().length).toBeGreaterThanOrEqual(5);
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isFile())
          expect(readFileSync(path, 'utf8')).not.toContain(FAKE_KEY);
      }
      expect(JSON.stringify(outputs)).not.toContain(FAKE_KEY);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
