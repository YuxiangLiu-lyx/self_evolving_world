import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { renewableAccessToken } from './chatgpt-renewal.js';
import { requestDigest } from './parallel-decisions.js';
import { continuousRequest, V7TransportError } from './continuous-provider.js';
import type { V7Provider } from './continuous-provider.js';
import type {
  ProviderConfig,
  ProviderKind,
  RoleId,
} from './provider-config.js';
import { parseStrictJson } from './provider-schema.js';
import type { StrictJson } from './provider-schema.js';
import {
  anthropicTransport,
  chatgptTransport,
  fromResponsesRequest,
  ModelTransportError,
  openaiCompatibleTransport,
} from './provider-transports.js';
import type {
  ModelReply,
  ModelRequest,
  ModelTransport,
  ModelUsage,
  ResponsesRequest,
} from './provider-transports.js';

/** One provider call of a run. Never holds a key; errors are redacted before they arrive. */
export interface ProviderLedgerEntry {
  at: string;
  role: RoleId;
  provider: ProviderKind;
  model: string;
  /** `call`: a first request; `repair`: the one retry after invalid output; `test`: a connection test. */
  kind: 'call' | 'repair' | 'test';
  outcome: 'valid' | 'invalid' | 'failed';
  schema: string;
  usage: ModelUsage | null;
  elapsedMs: number;
  status: number | null;
  error?: string;
  /** The run's attempt id when the call belongs to one. */
  attempt?: string;
  /** The digest of the pipeline request it answers (`requestDigest`), joining the entry to the
   * archived call record with the same input. */
  request?: string;
}
export interface ProviderLedger {
  append(entry: ProviderLedgerEntry): void;
  entries(): ProviderLedgerEntry[];
}
export function memoryLedger(): ProviderLedger {
  const list: ProviderLedgerEntry[] = [];
  return { append: (e) => list.push(e), entries: () => [...list] };
}
/** An append-only JSONL ledger file; a torn last line is ignored when read. */
export function fileLedger(path: string): ProviderLedger {
  return {
    append: (entry) => {
      mkdirSync(dirname(path), { recursive: true });
      appendFileSync(path, `${JSON.stringify(entry)}\n`);
    },
    entries: () =>
      existsSync(path)
        ? readFileSync(path, 'utf8')
            .split('\n')
            .flatMap((line) => {
              if (!line.trim()) return [];
              try {
                return [JSON.parse(line) as ProviderLedgerEntry];
              } catch {
                return [];
              }
            })
        : [],
  };
}

export interface OutputCounts {
  calls: number;
  valid: number;
  invalid: number;
  repaired: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
}
/** Outcomes per `role|provider|model`. `invalid` counts every invalid reply, including a
 * first reply that a repair then fixed; `repaired` counts those fixes. */
export function outputCounts(
  entries: readonly ProviderLedgerEntry[],
): Record<string, OutputCounts> {
  const out: Record<string, OutputCounts> = {};
  for (const e of entries) {
    const key = `${e.role}|${e.provider}|${e.model}`;
    const c = (out[key] ??= {
      calls: 0,
      valid: 0,
      invalid: 0,
      repaired: 0,
      failed: 0,
      inputTokens: 0,
      outputTokens: 0,
    });
    c.calls += 1;
    c[e.outcome] += 1;
    if (e.kind === 'repair' && e.outcome === 'valid') c.repaired += 1;
    c.inputTokens += e.usage?.inputTokens ?? 0;
    c.outputTokens += e.usage?.outputTokens ?? 0;
  }
  return out;
}
/** Calls per role, every kind included (the launcher's budget counts these). */
export function callsByRole(
  entries: readonly ProviderLedgerEntry[],
): Record<RoleId, number> {
  const out: Record<RoleId, number> = { decision: 0, world: 0, developer: 0 };
  for (const e of entries) out[e.role] += 1;
  return out;
}

/** Thrown before a call that the run's budget does not allow; no request is sent. */
export class BudgetExhausted extends Error {
  constructor(readonly role: RoleId) {
    super(`The ${role} call budget is spent; no request was sent.`);
  }
}

export interface RoleResult {
  text: string;
  valid: boolean;
  value: unknown;
  /** The validation error of the final reply, when it is still invalid. */
  error: string | null;
  /** The reply whose text is returned. */
  reply: ModelReply;
  calls: number;
}
export interface RoleModel {
  role: RoleId;
  config: ProviderConfig;
  complete(
    request: ModelRequest,
    options?: {
      attempt?: string;
      repair?: boolean;
      kind?: 'call' | 'test';
      /** The pipeline request's digest, kept in the ledger. */
      request?: string;
    },
  ): Promise<RoleResult>;
}

/** Validation of a reply: the schema, and for the experiments' bounded decision envelope a
 * JSON object in `result_json`. */
export function validateReply(text: string, request: ModelRequest): StrictJson {
  const checked = parseStrictJson(text, request.schema);
  if (!checked.ok || request.schemaName !== 'bounded_decision') return checked;
  const result = (checked.value as { result_json?: unknown }).result_json;
  if (typeof result !== 'string') return checked;
  try {
    const inner = JSON.parse(result) as unknown;
    if (typeof inner !== 'object' || inner === null || Array.isArray(inner))
      return { ok: false, error: 'result_json must hold a JSON object.' };
  } catch {
    return {
      ok: false,
      error:
        'result_json is not valid JSON; it must be a JSON object encoded as a string.',
    };
  }
  return checked;
}
export const repairPrompt = (error: string): string =>
  `Your previous reply could not be used. ${error} Reply again with exactly one JSON value that matches the required schema: no code fence, no other text. Keep the same decision if it was valid in content.`;

/**
 * A role's model: every reply is validated strictly; one invalid reply gets one repair retry.
 * Every request is written to the ledger with role, provider, model and redacted error.
 * `beforeCall` is the budget gate: it throws `BudgetExhausted` to send nothing.
 */
export function roleModel(options: {
  role: RoleId;
  config: ProviderConfig;
  transport: ModelTransport;
  ledger: ProviderLedger;
  redact: (text: string) => string;
  beforeCall?: (role: RoleId) => void;
  now?: () => number;
}): RoleModel {
  const now = options.now ?? Date.now;
  const send = async (
    request: ModelRequest,
    kind: ProviderLedgerEntry['kind'],
    attempt: string | undefined,
    digest?: string,
  ): Promise<{ reply: ModelReply; checked: StrictJson }> => {
    options.beforeCall?.(options.role);
    const start = now();
    const base = {
      role: options.role,
      provider: options.config.kind,
      model: options.config.model,
      kind,
      schema: request.schemaName,
      ...(attempt ? { attempt } : {}),
      ...(digest ? { request: digest } : {}),
    };
    try {
      const reply = await options.transport(request);
      const checked = validateReply(reply.text, request);
      options.ledger.append({
        at: new Date(start).toISOString(),
        ...base,
        outcome: checked.ok ? 'valid' : 'invalid',
        usage: reply.usage,
        elapsedMs: now() - start,
        status: reply.http.status,
        ...(checked.ok ? {} : { error: options.redact(checked.error) }),
      });
      return { reply, checked };
    } catch (error) {
      const failure =
        error instanceof ModelTransportError
          ? new ModelTransportError(
              options.redact(error.message),
              options.redact(error.evidence),
              error.usage,
              error.status,
            )
          : new ModelTransportError(
              options.redact(
                error instanceof Error ? error.message : String(error),
              ),
              '',
            );
      options.ledger.append({
        at: new Date(start).toISOString(),
        ...base,
        outcome: 'failed',
        usage: failure.usage,
        elapsedMs: now() - start,
        status: failure.status,
        error: failure.message,
      });
      throw failure;
    }
  };
  return {
    role: options.role,
    config: options.config,
    complete: async (
      request,
      { attempt, repair = true, kind = 'call', request: digest } = {},
    ) => {
      const first = await send(request, kind, attempt, digest);
      if (first.checked.ok || !repair)
        return {
          text: first.reply.text,
          valid: first.checked.ok,
          value: first.checked.ok ? first.checked.value : null,
          error: first.checked.ok ? null : first.checked.error,
          reply: first.reply,
          calls: 1,
        };
      const retry: ModelRequest = {
        ...request,
        input: [
          ...request.input,
          { role: 'assistant', content: first.reply.text },
          { role: 'user', content: repairPrompt(first.checked.error) },
        ],
      };
      let second: { reply: ModelReply; checked: StrictJson };
      try {
        second = await send(retry, 'repair', attempt, digest);
      } catch (error) {
        // A budget stop or failed repair keeps the invalid first reply; the caller rejects it.
        if (error instanceof BudgetExhausted) throw error;
        return {
          text: first.reply.text,
          valid: false,
          value: null,
          error: first.checked.error,
          reply: first.reply,
          calls: 2,
        };
      }
      return {
        text: second.reply.text,
        valid: second.checked.ok,
        value: second.checked.ok ? second.checked.value : null,
        error: second.checked.ok ? null : second.checked.error,
        reply: second.reply,
        calls: 2,
      };
    },
  };
}

/** The transport of a configuration. Keys are read through `key` at each request only. */
export function providerTransport(
  config: ProviderConfig,
  key: () => string | undefined,
  options: {
    fetch?: typeof fetch;
    chatgptToken?: () => Promise<string>;
    anthropicBaseUrl?: string;
  } = {},
): ModelTransport {
  if (config.kind === 'chatgpt-signin')
    return chatgptTransport(
      options.chatgptToken ?? (() => renewableAccessToken()),
      options.fetch,
    );
  if (config.kind === 'openai-compatible')
    return openaiCompatibleTransport(
      {
        baseUrl: config.baseUrl ?? '',
        key,
        ...(config.effort ? { effort: config.effort } : {}),
      },
      options.fetch,
    );
  return anthropicTransport(
    {
      key,
      ...(config.effort ? { effort: config.effort } : {}),
      ...((config.baseUrl ?? options.anthropicBaseUrl)
        ? { baseUrl: config.baseUrl ?? options.anthropicBaseUrl }
        : {}),
    },
    options.fetch,
  );
}

/**
 * The provider of the experiment pipeline for decision agents (`ordinary`) and the World Agent
 * (`world`): the experiments' request builder, an optional request edit (the launcher's goal
 * text), the role's model with strict validation and one repair. The pipeline then parses the
 * text with its own parsers. The usage it records is that of the returned reply; a repair
 * request appears only in the provider ledger.
 */
export function pipelineProvider(options: {
  decision: RoleModel;
  world: RoleModel;
  edit?: (
    request: ResponsesRequest,
    role: 'ordinary' | 'world',
  ) => ResponsesRequest;
  attempt?: () => string | undefined;
}): V7Provider {
  return async (role, input) => {
    const model = role === 'ordinary' ? options.decision : options.world;
    const built = continuousRequest(
      model.config.model,
      role,
      input,
    ) as ResponsesRequest;
    const request = fromResponsesRequest(
      options.edit ? options.edit(built, role) : built,
    );
    try {
      const attempt = options.attempt?.();
      const result = await model.complete(request, {
        ...(attempt ? { attempt } : {}),
        request: requestDigest(role, input),
      });
      return {
        text: result.text,
        responseId: result.reply.responseId,
        usage: result.reply.usage,
        http: result.reply.http,
        evidence: result.reply.evidence,
      };
    } catch (error) {
      if (error instanceof ModelTransportError)
        throw new V7TransportError(error.message, error.evidence, error.usage);
      throw error;
    }
  };
}

export const CONNECTION_TEST: Omit<ModelRequest, 'model'> = {
  instructions:
    'This is a connection test of a local world launcher. Reply with exactly {"ok":true}.',
  input: [{ role: 'user', content: 'Reply with {"ok":true}.' }],
  schemaName: 'connection_test',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['ok'],
    properties: { ok: { type: 'boolean' } },
  },
  maxOutputTokens: 1024,
  textLimit: 1000,
};
/** One tiny call for a role: OK, or the redacted error. */
export async function testConnection(options: {
  role: RoleId;
  config: ProviderConfig;
  transport: ModelTransport;
  ledger: ProviderLedger;
  redact: (text: string) => string;
}): Promise<{ ok: true; elapsedMs: number } | { ok: false; error: string }> {
  const start = Date.now();
  try {
    const result = await roleModel(options).complete(
      { ...CONNECTION_TEST, model: options.config.model },
      { repair: false, kind: 'test' },
    );
    if (!result.valid)
      return {
        ok: false,
        error: options.redact(
          `The model answered, but not with the required JSON: ${result.error ?? ''}`,
        ),
      };
    return { ok: true, elapsedMs: Date.now() - start };
  } catch (error) {
    return {
      ok: false,
      error: options.redact(
        error instanceof Error ? error.message : String(error),
      ),
    };
  }
}
