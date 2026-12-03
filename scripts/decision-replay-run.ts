import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import type { V7Plan } from '@self-evolving-world/world-core';
import {
  V7TransportError,
  continuousProvider,
  continuousRequest,
} from '../apps/simulator/src/continuous-provider.js';
import type { V7ProviderResult } from '../apps/simulator/src/continuous-provider.js';
import type { LongInput } from '../apps/simulator/src/long-context.js';
import {
  chainInput,
  echoMatches,
  echoedRequest,
  extendChain,
  parseDecision,
  sha256,
  wire,
} from './decision-replay-archive.js';
import type { Parsed, ReplayArchive } from './decision-replay-archive.js';
import { continuousRead } from './continuous-store.js';
import { CALL_LIMITS } from './decision-replay-design.js';
import type { Case, R2Arm } from './decision-replay-design.js';
import { ablate, contentOf, goal, swap } from './decision-replay-edits.js';
import type { GoalArm, ReplayRequest } from './decision-replay-edits.js';

/* Sending one replayed decision: ledger, existing transport, recovery rules and records. */

export const REPLAY_DIRECTORY = 'experiment/analyses/replay';
export const LEDGER_PATH = `${REPLAY_DIRECTORY}/call-ledger.json`;

/** Atomic replacement: an interrupted run never leaves a half-written file. */
export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(`${path}.tmp`, path);
}

// ---------------------------------------------------------------------------------------------
// Ledger

export type Experiment = 'r1' | 'r2' | 'r3' | 'probe' | 'annotation' | 'demo';
export interface LedgerCall {
  n: number;
  experiment: Experiment;
  key: string;
  model: string;
  requestSha256: string;
  startedAt: string;
  finishedAt: string | null;
  /** `not-sent`: the session could not be used, so no request left this machine. */
  status: 'started' | 'completed' | 'failed' | 'not-sent';
  responseId: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  error: string | null;
}
export interface LedgerFile {
  format: 'self-evolving-world/replay-ledger';
  version: 1;
  limit: number;
  calls: LedgerCall[];
}
export class CallLimit extends Error {}
/** Every call is written before it is sent, so an interrupted call still counts. */
export class CallLedger {
  private readonly file: LedgerFile;
  constructor(
    readonly path: string,
    limit: number = CALL_LIMITS.total,
  ) {
    this.file = existsSync(path)
      ? continuousRead<LedgerFile>(path)
      : {
          format: 'self-evolving-world/replay-ledger',
          version: 1,
          limit,
          calls: [],
        };
  }
  used(experiment?: Experiment): number {
    return this.file.calls.filter(
      (c) =>
        c.status !== 'not-sent' && (!experiment || c.experiment === experiment),
    ).length;
  }
  get limit(): number {
    return this.file.limit;
  }
  get calls(): readonly LedgerCall[] {
    return this.file.calls;
  }
  start(call: {
    experiment: Experiment;
    key: string;
    model: string;
    requestSha256: string;
  }): LedgerCall {
    if (this.used() >= this.file.limit)
      throw new CallLimit(
        `The ledger limit of ${String(this.file.limit)} calls is reached; nothing was sent.`,
      );
    const entry: LedgerCall = {
      n: this.file.calls.length + 1,
      ...call,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      status: 'started',
      responseId: null,
      usage: null,
      error: null,
    };
    this.file.calls.push(entry);
    writeJson(this.path, this.file);
    return entry;
  }
  finish(entry: LedgerCall, change: Partial<LedgerCall>): void {
    Object.assign(entry, { finishedAt: new Date().toISOString() }, change);
    writeJson(this.path, this.file);
  }
}

// ---------------------------------------------------------------------------------------------
// Transport

/** A failed call. `retry` is false when sending the same request again cannot help. */
export class ReplayTransportError extends Error {
  constructor(
    message: string,
    readonly evidence: string,
    readonly usage: V7ProviderResult['usage'],
    readonly status: number | null,
    readonly retryAfter: number,
    readonly kind: 'session' | 'fatal' | 'incomplete' | 'recoverable',
  ) {
    super(message);
  }
}
export type Send = (request: ReplayRequest) => Promise<V7ProviderResult>;
/** Retry-after in seconds, from either header form. */
export function retryAfterSeconds(
  value: string | null,
  now = Date.now(),
): number {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, (date - now) / 1000) : 0;
}
/**
 * Sends a prepared request through `continuousProvider`, the transport of the simulated runs.
 * The provider builds its body from the input; the wrapped `transport` replaces that body by
 * the prepared request, so edits never need a change in the simulator.
 */
export function replaySender(
  token: () => Promise<string>,
  transport: typeof fetch = fetch,
): Send {
  return async (request) => {
    // Written by the callbacks below.
    const seen: { status: number | null; retryAfter: number; token: boolean } =
      { status: null, retryAfter: 0, token: false };
    const input = contentOf(request) as unknown as LongInput;
    const provider = continuousProvider(
      async () => {
        const value = await token();
        seen.token = true;
        return value;
      },
      request.model,
      async (url, init) => {
        const response = await transport(url, { ...init, body: wire(request) });
        seen.status = response.status;
        seen.retryAfter = retryAfterSeconds(
          response.headers.get('retry-after'),
        );
        return response;
      },
    );
    try {
      return await provider('ordinary', input);
    } catch (error) {
      const e = error instanceof V7TransportError ? error : null;
      const message = error instanceof Error ? error.message : 'Failed call.';
      const { status } = seen;
      throw new ReplayTransportError(
        message,
        e?.evidence ?? '',
        e?.usage ?? null,
        status,
        seen.retryAfter,
        !seen.token || status === 401 || status === 403
          ? 'session'
          : message.includes('response.incomplete')
            ? 'incomplete'
            : status !== null && status >= 400 && status < 500 && status !== 429
              ? 'fatal'
              : 'recoverable',
      );
    }
  };
}

export const RECOVERY = {
  extraSeconds: 60,
  perHour: 6,
  windowMs: 3_600_000,
  rejections: 3,
} as const;
/** The run must stop; the message says why. */
export class ReplayStop extends Error {}

export interface Session {
  ledger: CallLedger;
  send: Send;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (line: string) => void;
  recoveries: number[];
  rejected: number;
  /** Where complete response bodies are kept; git ignores the default. */
  raw: string | null;
}
export function newSession(options: {
  ledger: CallLedger;
  send: Send;
  raw?: string | null;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (line: string) => void;
}): Session {
  return {
    ledger: options.ledger,
    send: options.send,
    raw: options.raw ?? null,
    sleep:
      options.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms))),
    now: options.now ?? Date.now,
    log: options.log ?? (() => undefined),
    recoveries: [],
    rejected: 0,
  };
}
export interface Sent {
  ledger: number;
  startedAt: string;
  elapsedMs: number;
  /** Null when the answer was cut off at the output limit. */
  result: V7ProviderResult | null;
  error: string | null;
}
/** One answered call; transport failures are recovered within the limits, never hidden. */
export async function sendCounted(
  session: Session,
  experiment: Experiment,
  key: string,
  request: ReplayRequest,
): Promise<Sent> {
  for (;;) {
    const entry = session.ledger.start({
      experiment,
      key,
      model: request.model,
      requestSha256: sha256(wire(request)),
    });
    const started = session.now();
    const raw = (evidence: string) => {
      if (!session.raw || !evidence) return;
      mkdirSync(session.raw, { recursive: true });
      writeFileSync(
        join(session.raw, `call-${String(entry.n).padStart(4, '0')}.sse`),
        evidence,
      );
    };
    const sent = {
      ledger: entry.n,
      startedAt: entry.startedAt,
    };
    try {
      const result = await session.send(request);
      raw(result.evidence);
      session.ledger.finish(entry, {
        status: 'completed',
        responseId: result.responseId,
        usage: result.usage,
      });
      return {
        ...sent,
        elapsedMs: session.now() - started,
        result,
        error: null,
      };
    } catch (error) {
      if (!(error instanceof ReplayTransportError)) {
        session.ledger.finish(entry, {
          status: 'failed',
          error: error instanceof Error ? error.message : 'Failed call.',
        });
        throw error;
      }
      raw(error.evidence);
      session.ledger.finish(entry, {
        status:
          error.kind === 'session' && error.status === null
            ? 'not-sent'
            : 'failed',
        usage: error.usage,
        error: error.message,
      });
      if (error.kind === 'session')
        throw new ReplayStop(
          `The ChatGPT session cannot be used (${error.message}). Run \`pnpm experiment:login\`, then repeat this command.`,
        );
      if (error.kind === 'fatal')
        throw new ReplayStop(`The request was refused: ${error.message}`);
      if (error.kind === 'incomplete')
        return {
          ...sent,
          elapsedMs: session.now() - started,
          result: null,
          error: error.message,
        };
      const now = session.now();
      session.recoveries = session.recoveries.filter(
        (t) => now - t < RECOVERY.windowMs,
      );
      if (session.recoveries.length >= RECOVERY.perHour)
        throw new ReplayStop(
          `${String(RECOVERY.perHour)} recoveries within 60 minutes; stopped after: ${error.message}`,
        );
      session.recoveries.push(now);
      const wait = error.retryAfter + RECOVERY.extraSeconds;
      session.log(
        `${key}: ${error.message} Waiting ${wait.toFixed(0)} s (recovery ${String(session.recoveries.length)} of ${String(RECOVERY.perHour)} this hour).`,
      );
      await session.sleep(wait * 1000);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Decisions

export interface Turn {
  ledger: number;
  startedAt: string;
  elapsedMs: number;
  requestSha256: string;
  requestBytes: number;
  remainingQueryBatches: number;
  /** The complete answer text, verbatim. */
  text: string | null;
  responseId: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  http: V7ProviderResult['http'] | null;
  /** Model the server named, and whether it echoed exactly this request. */
  serverModel: string | null;
  echoEqual: boolean | null;
  /** The complete response body is kept outside git; its hash ties it to this record. */
  bodySha256: string | null;
  bodyBytes: number | null;
  parsed:
    | { status: 'plan'; plan: V7Plan }
    | { status: 'queries'; queries: unknown[] }
    | { status: 'invalid'; error: string };
}
export interface DecisionRecord {
  format: 'self-evolving-world/replayed-decision';
  version: 1;
  experiment: Experiment;
  key: string;
  unit: string;
  arm: string;
  replicate: number;
  archive: string;
  call: string;
  actor: string;
  tick: number;
  model: string;
  preregistration: string;
  recordedSha256: string;
  editedPaths: string[];
  turns: Turn[];
  result:
    { status: 'plan'; plan: V7Plan } | { status: 'invalid'; error: string };
}
export interface Edited {
  request: ReplayRequest;
  paths: string[];
}
/** The goal arm of a state, checked against the simulator's own builder. */
export function goalRequest(
  archive: ReplayArchive,
  call: string,
  arm: GoalArm,
): Edited {
  const request = goal(archive.verified(call).request, arm);
  const input = contentOf(request) as unknown as LongInput;
  if (
    wire(continuousRequest(request.model, 'ordinary', input)) !== wire(request)
  )
    throw new Error(
      `${archive.id}/${call}: the ${arm} request is not what the simulator would build.`,
    );
  return {
    request,
    paths:
      wire(request) === wire(archive.verified(call).request)
        ? []
        : ['instructions: goal', 'longContext.goal/leaning', 'packet.goal'],
  };
}
export function itemRequest(
  request: ReplayRequest,
  given: Case,
  arm: R2Arm,
): Edited {
  if (arm === 'ORIGINAL') return { request, paths: [] };
  if (arm === 'SWAPPED') return swap(request, given.item, given.replacement);
  const edited = ablate(request, given.item);
  const text = wire(edited.request).toLowerCase();
  const left = given.alsoGone.filter((t) =>
    text.includes(JSON.stringify(t).slice(1, -1).toLowerCase()),
  );
  if (left.length)
    throw new Error(`Words of the removed records remain: ${left.join(', ')}.`);
  return edited;
}

export interface Unit {
  experiment: Experiment;
  key: string;
  unit: string;
  arm: string;
  replicate: number;
  archive: ReplayArchive;
  call: string;
  preregistration: string;
  /** Another model than the archive's; only the cross-model check sets it. */
  model?: string;
  edit: (request: ReplayRequest) => Edited;
  /** Turns the words of a swapped query back into the recorded ones. */
  restore?: (text: string) => string;
}
/** Asks for one decision and answers its read-only queries from the recorded world. */
export async function replayDecision(
  session: Session,
  unit: Unit,
): Promise<DecisionRecord> {
  const { archive, call } = unit,
    { attempt, input } = archive.call(call),
    recorded = archive.verified(call),
    world = archive.worldOf(call);
  let edited = unit.edit(recorded.request),
    remaining = input.longContext.remainingQueryBatches,
    chain = remaining > 0 ? archive.chainOf(call) : null;
  const turns: Turn[] = [];
  let result: DecisionRecord['result'];
  const first = edited;
  for (;;) {
    const request = unit.model
      ? { ...edited.request, model: unit.model }
      : edited.request;
    const body = wire(request);
    const sent = await sendCounted(session, unit.experiment, unit.key, request);
    const answer = sent.result;
    const parsed: Parsed = answer
      ? parseDecision(answer.text, world, attempt.actor, remaining)
      : { status: 'invalid', error: sent.error ?? 'No answer.' };
    const echo = answer ? echoedRequest(answer.evidence) : null;
    turns.push({
      ledger: sent.ledger,
      startedAt: sent.startedAt,
      elapsedMs: Math.round(sent.elapsedMs),
      requestSha256: sha256(body),
      requestBytes: Buffer.byteLength(body),
      remainingQueryBatches: remaining,
      text: answer?.text ?? null,
      responseId: answer?.responseId ?? null,
      usage: answer?.usage ?? null,
      http: answer?.http ?? null,
      serverModel: typeof echo?.model === 'string' ? echo.model : null,
      echoEqual: echo ? echoMatches(echo, request) : null,
      bodySha256: answer ? sha256(answer.evidence) : null,
      bodyBytes: answer ? Buffer.byteLength(answer.evidence) : null,
      parsed,
    });
    if (parsed.status !== 'queries') {
      result = parsed;
      break;
    }
    if (!chain) throw new Error('A query answer without a recorded chain.');
    const restore = unit.restore ?? ((text: string) => text);
    chain = extendChain(
      chain,
      parsed.queries.map((q) => ({
        ...q,
        search: restore(q.search),
        ids: q.ids.map(restore),
      })),
    );
    const next = chainInput(chain);
    remaining = next.longContext.remainingQueryBatches;
    edited = unit.edit(archive.request(call, next));
  }
  session.rejected = result.status === 'invalid' ? session.rejected + 1 : 0;
  return {
    format: 'self-evolving-world/replayed-decision',
    version: 1,
    experiment: unit.experiment,
    key: unit.key,
    unit: unit.unit,
    arm: unit.arm,
    replicate: unit.replicate,
    archive: archive.id,
    call,
    actor: attempt.actor,
    tick: attempt.tick,
    model: unit.model ?? recorded.request.model,
    preregistration: unit.preregistration,
    recordedSha256: recorded.sha256,
    editedPaths: first.paths,
    turns,
    result,
  };
}
export function readRecords(directory: string): DecisionRecord[] {
  const folder = join(directory, 'responses');
  return existsSync(folder)
    ? readdirSync(folder)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => continuousRead<DecisionRecord>(join(folder, f)))
    : [];
}
/** Rejected answers at the end of the stored decisions, in the order they were asked. */
export const trailingRejections = (
  records: readonly DecisionRecord[],
): number => {
  const ordered = [...records].sort(
    (a, b) => (b.turns[0]?.ledger ?? 0) - (a.turns[0]?.ledger ?? 0),
  );
  const at = ordered.findIndex((r) => r.result.status !== 'invalid');
  return at < 0 ? ordered.length : at;
};
/** Runs every planned decision that has no record yet, one at a time. */
export async function runUnits(
  session: Session,
  directory: string,
  units: readonly Unit[],
  limit?: { experiment: Experiment; calls: number; reserve: number },
): Promise<{ done: number; remaining: number }> {
  const existing = readRecords(directory),
    known = new Set(existing.map((r) => r.key));
  session.rejected = trailingRejections(existing);
  let done = 0;
  const open = units.filter((u) => !known.has(u.key));
  for (const unit of open) {
    if (session.rejected >= RECOVERY.rejections)
      throw new ReplayStop(
        `${String(session.rejected)} rejected outputs in a row; stopped before ${unit.key}.`,
      );
    if (
      limit &&
      session.ledger.used(limit.experiment) + limit.reserve > limit.calls
    )
      throw new ReplayStop(
        `The limit of ${String(limit.calls)} calls for ${limit.experiment} leaves no room for another decision.`,
      );
    const record = await replayDecision(session, unit);
    writeJson(join(directory, 'responses', `${unit.key}.json`), record);
    done++;
    session.log(
      `${unit.key}: ${record.result.status === 'plan' ? record.result.plan.steps.map((s) => s.action.interface).join('+') : `invalid: ${record.result.error}`} [${String(session.ledger.used())}/${String(session.ledger.limit)} calls]`,
    );
  }
  return { done, remaining: open.length - done };
}
