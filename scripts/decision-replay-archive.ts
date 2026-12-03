import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  continuousRegistry,
  expressionArgumentIssue,
  v7Clone,
  v7Cursor,
  v7Install,
  v7ParsePlan,
  v7TaskAction,
  v7Validate,
} from '@self-evolving-world/world-core';
import type {
  V7Cursor,
  V7Plan,
  V7World,
} from '@self-evolving-world/world-core';
import { continuousRequest } from '../apps/simulator/src/continuous-provider.js';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import { forestPlanArguments } from '../apps/simulator/src/forest-plan-arguments.js';
import {
  longOrdinaryInput,
  longRetrieve,
  parseLongDecision,
} from '../apps/simulator/src/long-context.js';
import type {
  LongInput,
  LongQuery,
  LongRetrieval,
} from '../apps/simulator/src/long-context.js';
import { longRequestMeasure } from '../apps/simulator/src/long-tokens.js';
import {
  requestRevisionBoundaries,
  retainedRequestCompiler,
} from './continuous-request-audit.js';
import type { ContinuousSourceRevision } from './continuous-source.js';
import {
  continuousHash,
  continuousRead,
  reconstructContinuousSegment,
} from './continuous-store.js';
import type { V7ReplayIndex, V7ReplaySegment } from './continuous-store.js';
import type { ReplayRequest } from './decision-replay-edits.js';

/* Read-only access to one archive for `pnpm experiment:replay`. */

export const sha256 = (text: string): string =>
  createHash('sha256').update(text).digest('hex');
export const wire = (request: unknown): string => JSON.stringify(request);

export interface ArchivedCall {
  attempt: V7Execution['attempts'][number];
  input: LongInput;
  response: { text: string; evidence: string } | null;
  failureEvidence: string;
}
export interface Fidelity {
  archive: string;
  /** Ordinary calls of the archive, all checked. */
  calls: number;
  /** Request from the retained source revision equals the one from current code. */
  currentEqual: number;
  /** Recomputed request measure (bytes, tokens per module) equals the recorded one. */
  measureEqual: number;
  /** Calls whose retained response echoes the received instructions. */
  echoed: number;
  /** Of these, calls whose echoed model, instructions, limit and schema equal the request. */
  echoEqual: number;
}

/** What the server reported to have received, from the first event of a retained stream. */
export function echoedRequest(
  evidence: string,
): Record<string, unknown> | null {
  const line = evidence
    .split(/\r?\n/)
    .find((l) => l.startsWith('data:') && l.includes('"response.created"'));
  if (!line) return null;
  const event = JSON.parse(line.slice(5)) as { response?: unknown };
  return event.response && typeof event.response === 'object'
    ? (event.response as Record<string, unknown>)
    : null;
}
export function echoMatches(
  echo: Record<string, unknown>,
  request: ReplayRequest,
): boolean {
  const format = (value: unknown) =>
    (value as { format?: { name?: unknown; schema?: unknown } } | undefined)
      ?.format;
  return (
    echo.model === request.model &&
    echo.instructions === request.instructions &&
    echo.max_output_tokens === request.max_output_tokens &&
    format(echo.text)?.name === format(request.text)?.name &&
    continuousHash(format(echo.text)?.schema) ===
      continuousHash(format(request.text)?.schema)
  );
}

export type Parsed =
  | { status: 'plan'; plan: V7Plan }
  | { status: 'queries'; queries: LongQuery[] }
  | { status: 'invalid'; error: string };

/**
 * The checks of `invoke` in continuous-run.ts for an ordinary bounded decision, in the same
 * order and with the same exported parsers. A unit test compares it with every recorded
 * acceptance and rejection of two archives.
 */
export function parseDecision(
  text: string,
  world: V7World,
  actor: string,
  remaining: number,
): Parsed {
  try {
    const result = parseLongDecision(text);
    if (result.queries.length) {
      if (remaining <= 0)
        throw new Error(
          'Read-only query batch limit reached; submit a decision using retained results.',
        );
      longRetrieve(world, actor, 'ordinary', result.queries);
      return { status: 'queries', queries: result.queries };
    }
    const decision = result.decision ?? '';
    const culture = world.config.longDevelopment?.culture;
    const plan = v7ParsePlan(
      JSON.parse(decision) as unknown,
      world.eventTypes,
      !!world.config.development,
      !!culture?.voice,
    );
    for (const person of Object.keys(plan.views ?? {}))
      if (person === actor || !world.actors.some((a) => a.id === person))
        throw new Error('views keys must be the ids of other people.');
    if (decision.length * 2 > world.config.computation.inputBytes)
      throw new Error('Plan input exceeds parsing protection; world paused.');
    for (const step of plan.steps) {
      const ability = world.abilities.find(
        (a) => a.id === step.action.interface,
      );
      if (!ability)
        throw new Error(
          'Plan names an unimplemented interface; use the functional request interface.',
        );
      if (world.config.experience)
        step.action.args = forestPlanArguments(
          ability.parameters,
          step.action.args,
        );
      const bounded = culture?.symbols
        ? expressionArgumentIssue(step.action)
        : null;
      if (bounded) throw new Error(bounded);
      v7Validate(ability.parameters, step.action.args);
    }
    if (
      plan.steps.length > 6 ||
      (plan.projects?.length ?? 0) > 4 ||
      !v7TaskAction(world, actor, v7Cursor(plan, world.tick))
    )
      throw new Error('Expected a bounded executable personal plan.');
    return { status: 'plan', plan };
  } catch (error) {
    return {
      status: 'invalid',
      error: error instanceof Error ? error.message : 'Invalid decision.',
    };
  }
}

/** The state of a query chain: what the next input of the same decision needs. */
export interface Chain {
  world: V7World;
  actor: string;
  cursor: V7Cursor | undefined;
  retrieval: LongRetrieval | undefined;
}
export const chainInput = (chain: Chain): LongInput =>
  longOrdinaryInput(chain.world, chain.actor, chain.cursor, chain.retrieval);
/** The chain after one accepted query batch, as `acceptCall` in continuous-run.ts builds it. */
export function extendChain(chain: Chain, queries: LongQuery[]): Chain {
  const { world, actor, retrieval } = chain;
  return {
    ...chain,
    retrieval: {
      tick: world.tick,
      batches: (retrieval?.batches ?? 0) + 1,
      results: [
        ...(retrieval?.results ?? []),
        ...longRetrieve(world, actor, 'ordinary', queries),
      ],
    },
  };
}

export class ReplayArchive {
  readonly directory: string;
  readonly execution: V7Execution;
  private readonly history: ContinuousSourceRevision[];
  private readonly boundaries: number[];
  private readonly compiler = retainedRequestCompiler();
  /** Only the last one is kept: a retained builder evaluates hundreds of modules, each in a
   * context of its own. */
  private builder: {
    revision: number;
    build: typeof continuousRequest;
  } | null = null;
  private readonly frames = new Map<number, V7World>();
  private readonly wanted = new Set<number>();

  constructor(
    root: string,
    readonly id: string,
  ) {
    if (!/^ex[1-9]\d*$/.test(id)) throw new Error(`Not an archive: ${id}`);
    this.directory = resolve(root, 'experiment', id);
    this.execution = continuousRead<V7Execution>(this.path('execution.json'));
    this.history = continuousRead<ContinuousSourceRevision[]>(
      this.path('source-history.json'),
    );
    this.boundaries = requestRevisionBoundaries(
      this.history,
      this.execution.attempts,
    );
  }
  private path(file: string): string {
    return join(this.directory, file);
  }
  call(id: string): ArchivedCall {
    if (!/^ordinary-\d+$/.test(id)) throw new Error(`Not a call: ${id}`);
    const call = continuousRead<ArchivedCall>(this.path(`calls/${id}.json`));
    if (!('longContext' in call.input) || call.attempt.role !== 'ordinary')
      throw new Error(`${this.id}/${id} is not a bounded ordinary decision.`);
    return call;
  }
  get ordinaryCalls(): string[] {
    return this.execution.attempts
      .filter(
        (a) =>
          a.role === 'ordinary' &&
          existsSync(join(this.directory, 'calls', `${a.id}.json`)),
      )
      .map((a) => a.id);
  }
  /** The source revision a call was made with. */
  revisionOf(id: string): number {
    const position = this.execution.attempts.findIndex((a) => a.id === id);
    const index = this.boundaries.findLastIndex((b) => b <= position);
    const revision = this.history[index];
    if (position < 0 || !revision)
      throw new Error(`${this.id}/${id} has no retained source revision.`);
    return revision.id;
  }
  /** The request that the call's own source revision builds for an input. */
  request(id: string, input: LongInput = this.call(id).input): ReplayRequest {
    const revision = this.revisionOf(id);
    if (this.builder?.revision !== revision) {
      this.builder = null;
      const files = continuousRead<Record<string, string>>(
        this.path(`sources/revision-${String(revision)}.json`),
      );
      const recorded = this.history.find((h) => h.id === revision);
      if (continuousHash(files) !== recorded?.sourceHash)
        throw new Error(
          `${this.id} source revision ${String(revision)} failed integrity validation.`,
        );
      this.builder = { revision, build: this.compiler.build(files) };
    }
    // The retained builder runs in its own realm; its result is taken as plain data.
    return JSON.parse(
      wire(this.builder.build(this.execution.model, 'ordinary', input)),
    ) as ReplayRequest;
  }
  /** The hash of the request that current code builds for the recorded input. */
  currentSha256(id: string): string {
    return sha256(
      wire(
        continuousRequest(
          this.execution.model,
          'ordinary',
          this.call(id).input,
        ),
      ),
    );
  }
  /** Fails unless the rebuilt request agrees with everything recorded about the sent one. */
  verified(id: string): { request: ReplayRequest; sha256: string } {
    const request = this.request(id),
      call = this.call(id),
      check = this.compare(id, request);
    if (!check.current || !check.measure || check.echo === false)
      throw new Error(
        `${this.id}/${id} is not reproduced: ${JSON.stringify(check)}`,
      );
    if (call.attempt.status !== 'accepted')
      throw new Error(`${this.id}/${id} was not an accepted decision.`);
    return { request, sha256: sha256(wire(request)) };
  }
  private compare(id: string, request: ReplayRequest) {
    const call = this.call(id);
    const echo = echoedRequest(call.response?.evidence ?? call.failureEvidence);
    return {
      current:
        wire(request) ===
        wire(continuousRequest(this.execution.model, 'ordinary', call.input)),
      measure:
        continuousHash(
          longRequestMeasure(request, request.max_output_tokens),
        ) === continuousHash(call.attempt.requestMeasure),
      echo: echo ? echoMatches(echo, request) : null,
    };
  }
  fidelity(): Fidelity {
    const ids = this.ordinaryCalls;
    const checks = ids.map((id) => this.compare(id, this.request(id)));
    const count = (f: (c: (typeof checks)[number]) => boolean) =>
      checks.filter(f).length;
    return {
      archive: this.id,
      calls: ids.length,
      currentEqual: count((c) => c.current),
      measureEqual: count((c) => c.measure),
      echoed: count((c) => c.echo !== null),
      echoEqual: count((c) => c.echo === true),
    };
  }

  private segmentAt(tick: number): V7ReplaySegment {
    for (const { path } of continuousRead<V7ReplayIndex>(
      this.path('replay.json'),
    ).segments) {
      const segment = continuousRead<V7ReplaySegment>(this.path(path));
      if (
        segment.initial.tick <= tick &&
        tick <= (segment.rounds.at(-1)?.tick ?? segment.initial.tick)
      )
        return segment;
    }
    throw new Error(`${this.id} has no replay of round ${String(tick)}.`);
  }
  /** Calls whose worlds will be needed; one replay then serves them all. */
  want(calls: readonly string[]): void {
    for (const id of calls) {
      const attempt = this.execution.attempts.find((a) => a.id === id);
      if (attempt) this.wanted.add(attempt.tick);
    }
  }
  /** The world in which a call was decided, from the archive's verifying replay. */
  worldOf(id: string): V7World {
    const call = this.call(id),
      tick = call.attempt.tick;
    this.wanted.add(tick);
    if (!this.frames.has(tick)) {
      const segment = this.segmentAt(tick);
      const last = Math.max(...this.wanted);
      // Only the wanted rounds are kept: the frames of a long run do not fit in memory.
      for (const world of reconstructContinuousSegment({
        ...segment,
        rounds: segment.rounds.filter((r) => r.tick <= last),
      }))
        if (this.wanted.has(world.tick)) this.frames.set(world.tick, world);
    }
    const world = this.frames.get(tick);
    if (!world) throw new Error(`Missing round ${String(tick)}.`);
    // After a development in the same round the decision already sees the new capability.
    const total = (call.input.packet.abilities as { total?: unknown }).total;
    if (world.abilities.length === total) return world;
    const segment = this.segmentAt(tick),
      registry = continuousRegistry(segment.initial);
    return (
      segment.rounds.find((r) => r.tick === tick + 1)?.registrations ?? []
    ).reduce((w, key) => v7Install(w, registry, key), world);
  }
  /**
   * The query chain that led to a call. Its input must equal the recorded one, or the case
   * cannot be continued.
   */
  chainOf(id: string): Chain {
    const call = this.call(id),
      { tick, actor } = call.attempt,
      world = this.worldOf(id),
      segment = this.segmentAt(tick);
    const recorded =
      tick === segment.initial.tick
        ? segment.initialCursors
        : segment.rounds.find((r) => r.tick === tick)?.tasks;
    const cursor = recorded?.[actor] ? v7Clone(recorded[actor]) : undefined;
    if (cursor && !cursor.reason) {
      // Looking for the next action sets the reason that made a new decision necessary.
      v7TaskAction(world, actor, cursor);
      cursor.reason = call.attempt.reason;
    }
    let chain: Chain = { world, actor, cursor, retrieval: undefined };
    const before = this.execution.attempts.filter(
      (a) => a.role === 'ordinary' && a.actor === actor && a.tick === tick,
    );
    for (const attempt of before.slice(
      0,
      before.findIndex((a) => a.id === id),
    )) {
      const response = this.call(attempt.id).response;
      const parsed = response ? parseLongDecision(response.text) : null;
      if (attempt.status !== 'accepted' || !parsed?.queries.length)
        throw new Error(
          `${this.id}/${id} does not follow plain query batches.`,
        );
      chain = extendChain(chain, parsed.queries);
    }
    if (wire(chainInput(chain)) !== wire(call.input))
      throw new Error(
        `${this.id}/${id}: the rebuilt input differs from the recorded one.`,
      );
    return chain;
  }
}
