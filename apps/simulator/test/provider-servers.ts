import { createServer } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One request a fake provider server received. */
export interface FakeCall {
  path: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}
export interface FakeReply {
  status?: number;
  body: unknown;
}
/**
 * A local fake provider on 127.0.0.1: it answers requests with the canned replies in order
 * (the last one repeats) and records every request. No paid call is made.
 */
export async function fakeServer(
  replies: readonly ((call: FakeCall) => FakeReply)[],
): Promise<{ url: string; calls: FakeCall[]; close: () => Promise<void> }> {
  const calls: FakeCall[] = [];
  const server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      text += chunk;
    });
    request.on('end', () => {
      const call: FakeCall = {
        path: request.url ?? '',
        headers: request.headers,
        body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
      };
      calls.push(call);
      const make = replies[Math.min(calls.length - 1, replies.length - 1)];
      const reply = make ? make(call) : { status: 500, body: { error: {} } };
      response.writeHead(reply.status ?? 200, {
        'content-type': 'application/json',
        'request-id': `req_${String(calls.length)}`,
      });
      response.end(
        typeof reply.body === 'string'
          ? reply.body
          : JSON.stringify(reply.body),
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    calls,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => {
          done();
        });
      }),
  };
}

/** A Chat Completions reply with the given text. */
export const openaiReply =
  (text: string, usage = { prompt_tokens: 120, completion_tokens: 30 }) =>
  (): FakeReply => ({
    body: {
      id: 'chatcmpl-fake',
      object: 'chat.completion',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: text },
          finish_reason: 'stop',
        },
      ],
      usage,
    },
  });
/** A Messages API reply with an (empty) thinking block and the given text. */
export const anthropicReply =
  (
    text: string,
    usage = {
      input_tokens: 90,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 10,
      output_tokens: 25,
    },
  ) =>
  (): FakeReply => ({
    body: {
      id: 'msg_fake',
      type: 'message',
      role: 'assistant',
      model: 'claude-fake',
      content: [
        { type: 'thinking', thinking: '', signature: 'sig' },
        { type: 'text', text },
      ],
      stop_reason: 'end_turn',
      usage,
    },
  });
/** An error reply in the provider's error shape. */
export const errorReply =
  (status: number, type: string, message: string) => (): FakeReply => ({
    status,
    body: { type: 'error', error: { type, message } },
  });
/** A Responses stream with one completed message, as the ChatGPT endpoint sends it. */
export function responsesStream(text: string): string {
  return `event: response.completed\ndata: ${JSON.stringify({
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
      usage: { input_tokens: 200, output_tokens: 40 },
    },
  })}\n\n`;
}
