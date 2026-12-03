import { readDecisionStream } from './responses.js';
import { anthropicSchema } from './provider-schema.js';
import type { Effort } from './provider-config.js';

/** One provider-neutral JSON request: instructions, the conversation and the output schema. */
export interface ModelMessage {
  role: 'user' | 'assistant';
  content: string;
}
export interface ModelRequest {
  model: string;
  instructions: string;
  input: ModelMessage[];
  schemaName: string;
  schema: unknown;
  maxOutputTokens?: number;
  /** Largest accepted reply text, in characters (the experiments' bound). */
  textLimit?: number;
}
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}
export interface ModelReply {
  text: string;
  responseId: string;
  usage: ModelUsage | null;
  http: {
    status: number;
    requestId: string | null;
    contentType: string | null;
  };
  /** The response body with every key removed, for offline diagnosis. */
  evidence: string;
}
/** A request that produced no usable reply. The message and evidence carry no key. */
export class ModelTransportError extends Error {
  constructor(
    message: string,
    readonly evidence: string,
    readonly usage: ModelUsage | null = null,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}
export type ModelTransport = (request: ModelRequest) => Promise<ModelReply>;

/** The Responses request shape the experiments build (`continuousRequest`). */
export interface ResponsesRequest {
  model: string;
  store?: boolean;
  stream?: boolean;
  max_output_tokens?: number;
  instructions: string;
  input: { role: string; content: string }[];
  text: {
    format: { type: string; name: string; strict: boolean; schema: unknown };
  };
}
/** The neutral form of an experiment request; `responsesBody` restores it byte for byte. */
export function fromResponsesRequest(
  request: ResponsesRequest,
  textLimit = 100_000,
): ModelRequest {
  return {
    model: request.model,
    instructions: request.instructions,
    input: request.input.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    })),
    schemaName: request.text.format.name,
    schema: request.text.format.schema,
    ...(request.max_output_tokens === undefined
      ? {}
      : { maxOutputTokens: request.max_output_tokens }),
    textLimit,
  };
}
/** The body the experiments send to the Responses endpoint, in the same key order. */
export function responsesBody(request: ModelRequest): ResponsesRequest {
  return {
    model: request.model,
    store: false,
    stream: true,
    ...(request.maxOutputTokens === undefined
      ? {}
      : { max_output_tokens: request.maxOutputTokens }),
    instructions: request.instructions,
    input: request.input.map((m) => ({ role: m.role, content: m.content })),
    text: {
      format: {
        type: 'json_schema',
        name: request.schemaName,
        strict: true,
        schema: request.schema,
      },
    },
  };
}

const BODY_LIMIT = 2_000_000;
async function boundedText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '',
    size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > BODY_LIMIT)
        throw new ModelTransportError(
          'The response exceeded the 2 MB limit.',
          '',
        );
      text += decoder.decode(chunk.value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
function httpError(
  status: number,
  body: string,
  redact: (text: string) => string,
): ModelTransportError {
  let detail: string;
  try {
    const error = record(record(JSON.parse(body) as unknown).error);
    const type = [error.type, error.code].find((v) => typeof v === 'string');
    const message = typeof error.message === 'string' ? error.message : '';
    detail = `${typeof type === 'string' ? `${type}: ` : ''}${message}`.slice(
      0,
      300,
    );
  } catch {
    detail = body.slice(0, 200);
  }
  const limit =
    status === 402 ||
    /insufficient_quota|billing|spend.?limit|usage.?limit|credit balance/i.test(
      body,
    );
  return new ModelTransportError(
    redact(
      `HTTP ${String(status)}${detail ? ` ${detail}` : ''}${limit ? ' (usage limit)' : ''}`,
    ),
    redact(body.slice(0, 20_000)),
    null,
    status,
  );
}
const network = (error: unknown, redact: (text: string) => string) =>
  error instanceof ModelTransportError
    ? error
    : new ModelTransportError(
        redact(
          `Request failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
        '',
      );

/**
 * `chatgpt-signin`: the existing plan-funded Responses endpoint, sign-in token and stream
 * reader (`readDecisionStream`), unchanged. The body is `responsesBody(request)`, which equals
 * the experiments' request for their own inputs.
 */
export function chatgptTransport(
  token: () => Promise<string>,
  transport: typeof fetch = fetch,
): ModelTransport {
  return async (request) => {
    let current = '',
      evidence = '',
      usage: ModelUsage | null = null;
    const redact = (text: string) =>
      current ? text.split(current).join('[REDACTED]') : text;
    try {
      current = await token();
      const response = await transport('https://api.openai.com/v1/responses', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(120_000),
        headers: {
          Authorization: `Bearer ${current}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(responsesBody(request)),
      });
      const decision = await readDecisionStream(
        response,
        async (capture) => {
          evidence = redact(capture.body);
          const values = capture.contentType?.includes('json')
            ? [capture.body]
            : capture.body.split(/\r?\n\r?\n/).map((frame) =>
                frame
                  .split(/\r?\n/)
                  .find((x) => x.startsWith('data:'))
                  ?.slice(5)
                  .trim(),
              );
          for (const raw of values) {
            if (!raw || raw === '[DONE]') continue;
            try {
              const item = record(JSON.parse(raw) as unknown);
              const u = record(
                record(
                  item.type === 'response.completed' ? item.response : item,
                ).usage,
              );
              if (
                typeof u.input_tokens === 'number' &&
                typeof u.output_tokens === 'number'
              )
                usage = {
                  inputTokens: u.input_tokens,
                  outputTokens: u.output_tokens,
                };
            } catch {
              // Not a JSON frame.
            }
          }
          await Promise.resolve();
        },
        request.textLimit ?? 100_000,
        true,
      );
      if (current && decision.text.includes(current))
        throw new Error('Credential echo rejected.');
      return {
        text: decision.text,
        responseId: decision.responseId,
        usage,
        http: {
          status: response.status,
          requestId: response.headers.get('x-request-id'),
          contentType: response.headers.get('content-type'),
        },
        evidence,
      };
    } catch (error) {
      throw new ModelTransportError(
        redact(error instanceof Error ? error.message : 'Transport failed.'),
        evidence,
        usage,
      );
    }
  };
}

/** `openai-compatible`: Chat Completions with a strict JSON schema response format. */
export function openaiCompatibleTransport(
  options: {
    baseUrl: string;
    key: () => string | undefined;
    effort?: Effort;
    timeoutMs?: number;
  },
  transport: typeof fetch = fetch,
): ModelTransport {
  const url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const official = new URL(options.baseUrl).hostname === 'api.openai.com';
  return async (request) => {
    const key = options.key();
    const redact = (text: string) =>
      key ? text.split(key).join('[REDACTED]') : text;
    let response: Response, body: string;
    try {
      response = await transport(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(options.timeoutMs ?? 600_000),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
        },
        body: JSON.stringify({
          model: request.model,
          messages: [
            { role: 'system', content: request.instructions },
            ...request.input,
          ],
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: request.schemaName,
              strict: true,
              schema: request.schema,
            },
          },
          ...(request.maxOutputTokens === undefined
            ? {}
            : official
              ? { max_completion_tokens: request.maxOutputTokens }
              : { max_tokens: request.maxOutputTokens }),
          ...(options.effort ? { reasoning_effort: options.effort } : {}),
          stream: false,
        }),
      });
      body = await boundedText(response);
    } catch (error) {
      throw network(error, redact);
    }
    if (!response.ok) throw httpError(response.status, body, redact);
    let parsed: Record<string, unknown>;
    try {
      parsed = record(JSON.parse(body) as unknown);
    } catch {
      throw new ModelTransportError(
        'The server returned a body that is not JSON.',
        redact(body.slice(0, 20_000)),
        null,
        response.status,
      );
    }
    const u = record(parsed.usage);
    const usage =
      typeof u.prompt_tokens === 'number' &&
      typeof u.completion_tokens === 'number'
        ? {
            inputTokens: count(u.prompt_tokens),
            outputTokens: count(u.completion_tokens),
          }
        : null;
    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const message = record(record(choices[0]).message);
    const text =
      typeof message.content === 'string'
        ? message.content
        : Array.isArray(message.content)
          ? message.content
              .map((part) => record(part).text)
              .filter((t): t is string => typeof t === 'string')
              .join('')
          : '';
    if (!choices.length)
      throw new ModelTransportError(
        'The reply has no choices.',
        redact(body.slice(0, 20_000)),
        usage,
        response.status,
      );
    if (text.length > (request.textLimit ?? 100_000))
      throw new ModelTransportError(
        'The reply exceeded the bounded text limit.',
        '',
        usage,
        response.status,
      );
    return {
      text: redact(text),
      responseId: typeof parsed.id === 'string' ? parsed.id : '',
      usage,
      http: {
        status: response.status,
        requestId:
          response.headers.get('x-request-id') ??
          response.headers.get('request-id'),
        contentType: response.headers.get('content-type'),
      },
      evidence: redact(body),
    };
  };
}

export const ANTHROPIC_VERSION = '2026-10-21';
/** `anthropic`: the Messages API with `output_config.format` (JSON schema). */
export function anthropicTransport(
  options: {
    key: () => string | undefined;
    effort?: Effort;
    /** Tests point this at a local fake server. */
    baseUrl?: string;
    timeoutMs?: number;
  },
  transport: typeof fetch = fetch,
): ModelTransport {
  const url = `${(options.baseUrl ?? 'https://api.anthropic.com').replace(/\/+$/, '')}/v1/messages`;
  return async (request) => {
    const key = options.key();
    if (!key)
      throw new ModelTransportError(
        'No Anthropic API key is set for this role.',
        '',
      );
    const redact = (text: string) => text.split(key).join('[REDACTED]');
    let response: Response, body: string;
    try {
      response = await transport(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(options.timeoutMs ?? 600_000),
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model: request.model,
          max_tokens: request.maxOutputTokens ?? 16_000,
          system: request.instructions,
          messages: request.input,
          output_config: {
            format: {
              type: 'json_schema',
              schema: anthropicSchema(request.schema),
            },
            ...(options.effort ? { effort: options.effort } : {}),
          },
        }),
      });
      body = await boundedText(response);
    } catch (error) {
      throw network(error, redact);
    }
    if (!response.ok) throw httpError(response.status, body, redact);
    let parsed: Record<string, unknown>;
    try {
      parsed = record(JSON.parse(body) as unknown);
    } catch {
      throw new ModelTransportError(
        'The server returned a body that is not JSON.',
        redact(body.slice(0, 20_000)),
        null,
        response.status,
      );
    }
    const u = record(parsed.usage);
    const usage =
      typeof u.input_tokens === 'number' && typeof u.output_tokens === 'number'
        ? {
            inputTokens:
              count(u.input_tokens) +
              count(u.cache_creation_input_tokens) +
              count(u.cache_read_input_tokens),
            outputTokens: count(u.output_tokens),
          }
        : null;
    const blocks = Array.isArray(parsed.content) ? parsed.content : [];
    const text = blocks
      .map(record)
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => String(b.text))
      .join('');
    if (text.length > (request.textLimit ?? 100_000))
      throw new ModelTransportError(
        'The reply exceeded the bounded text limit.',
        '',
        usage,
        response.status,
      );
    return {
      text: redact(text),
      responseId: typeof parsed.id === 'string' ? parsed.id : '',
      usage,
      http: {
        status: response.status,
        requestId: response.headers.get('request-id'),
        contentType: response.headers.get('content-type'),
      },
      evidence: redact(body),
    };
  };
}
