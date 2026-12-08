import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, relative, resolve, sep } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import type { V7Event, V7World } from '@self-evolving-world/world-core';
import { continuousRequest } from '../apps/simulator/src/continuous-provider.js';
import type { V7CallRecord } from '../apps/simulator/src/continuous-run.js';
import { parseLongDecision } from '../apps/simulator/src/long-context.js';
import { launcherGoalEdit } from '../apps/simulator/src/long-launcher.js';
import { requestDigest } from '../apps/simulator/src/parallel-decisions.js';
import type { CallInFlight } from '../apps/simulator/src/parallel-decisions.js';
import { fileLedger } from '../apps/simulator/src/provider-role.js';
import type { ProviderLedgerEntry } from '../apps/simulator/src/provider-role.js';
import type { LauncherConfig } from './world-config.js';
import { readConfig, REGISTERED, runPaths } from './world-run.js';

/**
 * The log view of a launcher run, read only from the run's saved files (`runs/<id>/`), so that
 * a reload shows the same logs: the run header, each round per person (decision, words, events
 * and movement), every model call with its request and reply, one card per capability request,
 * the files, and the run folder as a zip. Every text passes `redact` before it leaves.
 */

interface Point {
  x: number;
  y: number;
}
export interface LogEvent {
  type: string;
  interface: string | null;
  success: boolean;
  /** The event's own description, verbatim. */
  text: string;
  /** Words said or heard, verbatim. */
  words: string | null;
  ability: string | null;
}
export interface LogDecision {
  /** The call records of this person's decision in this round, in order. */
  attempts: string[];
  /** Query batches before the plan. */
  queries: number;
  intention: string | null;
  steps: string[];
  /** The words its steps will say, verbatim. */
  words: string[];
  errors: string[];
}
export interface PersonLog {
  actor: string;
  name: string;
  decision: LogDecision | null;
  /** The plan the person follows when it did not decide in this round. */
  following: string | null;
  action: string | null;
  move: { from: Point; to: Point; distance: number } | null;
  said: string[];
  events: LogEvent[];
  failures: string[];
}
export interface RoundLog {
  round: number;
  /** The round being decided now: its decisions so far, before the round itself is written. */
  pending?: true;
  people: PersonLog[];
  /** Events without a person (installations, the world's own changes). */
  world: LogEvent[];
  reviews: { actor: string; decision: string; ability: string | null }[];
}
export interface CallRow {
  /** The ledger line, or -1 - k for the k-th request in flight. */
  index: number;
  at: string;
  role: 'decision' | 'world' | 'developer';
  provider: string;
  model: string;
  outcome: 'valid' | 'invalid' | 'repaired' | 'failed' | 'in flight';
  latencyMs: number | null;
  tokens: { input: number; output: number } | null;
  actor: string | null;
  round: number | null;
  /** The archived call record or the development handoff it belongs to. */
  attempt: string | null;
  error: string | null;
  /** In flight only: sent ahead of the controller. */
  ahead: boolean;
}
export interface RequestCard {
  key: string;
  round: number;
  actor: string;
  name: string;
  request: Record<string, unknown>;
  review: {
    decision: string;
    ability: string | null;
    reason: string;
    specification: string | null;
  } | null;
  development: {
    attempt: string;
    turns: { turn: number; at: string; notes: string; tools: string[] }[];
    validations: { file: string; passed: boolean; text: string }[];
    result: {
      status: string;
      package: string | null;
      reason: string;
      review: string;
    } | null;
  } | null;
  outcome:
    | 'reviewing'
    | 'developing'
    | 'registered'
    | 'reused'
    | 'rejected'
    | 'rejected (developer)';
  ability: string | null;
  learned: { round: number; actor: string } | null;
  /** The first successful use. */
  used: { round: number; actor: string } | null;
  /** The first attempt that failed, when it came before any successful use. */
  tried: { round: number; actor: string; text: string } | null;
}
export interface RunLogs {
  id: string;
  folder: string;
  header: {
    people: { id: string; name: string; leaning: string }[];
    goal: string;
    layout: LauncherConfig['layout'];
    rounds: number;
    roles: LauncherConfig['roles'];
    startedAt: string | null;
    round: number;
    phase: string;
    usage: Record<
      'decision' | 'world' | 'developer',
      { calls: number; input: number; output: number }
    >;
  };
  rounds: RoundLog[];
  calls: CallRow[];
  requests: RequestCard[];
  files: { path: string; size: number }[];
  eventTypes: string[];
}

/** Session strings that must never leave: bearer tokens, JWT-shaped tokens and token fields. Keys
 * are removed by the launcher's own redaction (its keys and key variables) before this. */
export function redactSessionStrings(text: string): string {
  return (
    text
      .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/g, 'Bearer [REDACTED]')
      .replace(
        /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
        '[REDACTED]',
      )
      // A token field, also when its quotes are escaped (JSON inside a JSON string).
      .replace(
        /(\\*"(?:access_?token|refresh_?token|id_?token|session_?token)\\*"\s*:\s*\\*")[^"\\]*/gi,
        '$1[REDACTED]',
      )
  );
}

// Parsed files by path, kept while their size and time stay the same (rounds never change).
const cache = new Map<string, { stamp: string; value: unknown }>();
function cached<T>(path: string, parse: (text: string) => T): T {
  const s = statSync(path);
  const stamp = `${String(s.size)}:${String(s.mtimeMs)}`;
  const hit = cache.get(path);
  if (hit?.stamp === stamp) return hit.value as T;
  const value = parse(readFileSync(path, 'utf8'));
  cache.set(path, { stamp, value });
  return value;
}
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- Callers name the shape of their own files.
function json<T>(path: string): T {
  return cached(path, (t) => JSON.parse(t) as T);
}
const lines = <T>(path: string): T[] =>
  existsSync(path)
    ? cached(path, (t) =>
        t.split('\n').flatMap((l) => {
          if (!l.trim()) return [];
          try {
            return [JSON.parse(l) as T];
          } catch {
            return [];
          }
        }),
      )
    : [];
const record = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** One action as a person would read it, with any words verbatim. */
export function describeAction(action: unknown): string {
  const a = record(action);
  const name = text(a.interface) ?? 'unknown';
  const args = record(a.args);
  if (typeof args.text === 'string') {
    const to = text(args.target) ?? text(args.to);
    return `${name}${to ? ` to ${to}` : ''}: “${args.text}”`;
  }
  const rest = Object.entries(args)
    // An empty target or note says nothing to a reader.
    .filter(([, v]) => v !== '' && v !== null)
    .map(([k, v]) => `${k} ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(', ');
  const line = rest ? `${name} (${rest})` : name;
  return line.length > 240 ? `${line.slice(0, 239)}…` : line;
}
function logEvent(e: V7Event): LogEvent {
  const words = text(e.data.text);
  return {
    type: e.type,
    interface: e.interface,
    success: e.success,
    text: e.description,
    words,
    ability: text(e.data.ability),
  };
}
const WORDS = new Set(['told', 'message', 'invited']);

interface JournalRound {
  record: {
    tick: number;
    actions: Record<string, unknown>;
    events: V7Event[];
    reviews: { actor: string; decision: string; ability: string | null }[];
    tasks: Record<string, unknown>;
  };
  state: { world: V7World };
}
interface ParsedRound {
  log: RoundLog;
  after: Record<string, Point>;
}
/** One round of the journal as the log shows it, without the decisions and the start points. */
function parseRound(path: string): ParsedRound {
  return cached(path, (raw) => {
    const { record: r, state } = JSON.parse(raw) as JournalRound;
    const world = state.world;
    const after = Object.fromEntries(
      world.actors.map((a) => [a.id, { x: a.position.x, y: a.position.y }]),
    );
    const people = world.actors.map((a): PersonLog => {
      const own = r.events.filter((e) => e.actor === a.id);
      const task = record(r.tasks[a.id]);
      const plan = record(task.plan);
      const steps = Array.isArray(plan.steps) ? plan.steps : [];
      const step = typeof task.step === 'number' ? task.step : null;
      return {
        actor: a.id,
        name: a.name,
        decision: null,
        following: text(plan.intention)
          ? `${String(plan.intention)}${step !== null && steps.length ? ` (step ${String(step + 1)} of ${String(steps.length)})` : ''}`
          : null,
        action: r.actions[a.id] ? describeAction(r.actions[a.id]) : null,
        move: null,
        said: own.flatMap((e) => {
          const words = text(e.data.text);
          return WORDS.has(e.type) && words !== null ? [words] : [];
        }),
        events: own.map(logEvent),
        failures: own.filter((e) => !e.success).map((e) => e.description),
      };
    });
    return {
      log: {
        round: r.tick,
        people,
        world: r.events.filter((e) => !e.actor).map(logEvent),
        reviews: r.reviews.map((v) => ({
          actor: v.actor,
          decision: v.decision,
          ability: v.ability,
        })),
      },
      after,
    };
  });
}

/** The archived call records of the run, by attempt id. */
function callRecords(dir: string): Map<string, V7CallRecord> {
  const calls = resolve(runPaths(dir).archive, 'calls');
  const out = new Map<string, V7CallRecord>();
  if (!existsSync(calls)) return out;
  for (const name of readdirSync(calls).filter((n) => n.endsWith('.json'))) {
    const r = json<V7CallRecord>(resolve(calls, name));
    out.set(r.attempt.id, r);
  }
  return out;
}
const digestOf = new WeakMap<V7CallRecord, string>();
function digest(r: V7CallRecord): string {
  let d = digestOf.get(r);
  if (!d) {
    d = requestDigest(r.attempt.role, r.input);
    digestOf.set(r, d);
  }
  return d;
}
/** One person's decision of a round from its call records. */
function decisionOf(records: V7CallRecord[]): LogDecision | null {
  if (!records.length) return null;
  const d: LogDecision = {
    attempts: records.map((r) => r.attempt.id),
    queries: 0,
    intention: null,
    steps: [],
    words: [],
    errors: [],
  };
  for (const r of records) {
    if (r.attempt.status !== 'accepted' || !r.response) {
      d.errors.push(r.attempt.error ?? r.attempt.status);
      continue;
    }
    try {
      const parsed = parseLongDecision(r.response.text);
      if (parsed.queries.length) {
        d.queries += 1;
        continue;
      }
      const plan = record(JSON.parse(parsed.decision ?? '{}'));
      d.intention = text(plan.intention);
      const steps = Array.isArray(plan.steps) ? plan.steps : [];
      d.steps = steps.map((s) => {
        const step = record(s);
        const repeat = typeof step.repeat === 'number' ? step.repeat : 1;
        return `${describeAction(step.action)}${repeat > 1 ? ` × ${String(repeat)}` : ''}`;
      });
      d.words = steps.flatMap((s) => {
        const args = record(record(record(s).action).args);
        return typeof args.text === 'string' ? [args.text] : [];
      });
    } catch (error) {
      d.errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  return d;
}

export interface ReviewLine {
  tick: number;
  actor: string;
  decision: string;
  ability: string | null;
  /** At most 600 characters. */
  reason: string;
  /** Whether the request's handoff registered a package (runs since the live log view). */
  registered?: boolean;
  request: Record<string, unknown> | null;
}
/** What each finished development handoff did for its requests (`tick:actor`): registered a
 * package assigned to the requester, or ended rejected. */
export function handoffOutcomes(
  dir: string,
): Map<string, 'registered' | 'rejected'> {
  const root = resolve(dir, 'development');
  const out = new Map<string, 'registered' | 'rejected'>();
  if (!existsSync(root)) return out;
  for (const name of readdirSync(root)) {
    const at = resolve(root, name);
    if (
      !existsSync(resolve(at, 'handoff.json')) ||
      !existsSync(resolve(at, 'result.json'))
    )
      continue;
    const handoff = json<{ tick: number; requests: Record<string, unknown> }>(
      resolve(at, 'handoff.json'),
    );
    const result = record(json<unknown>(resolve(at, 'result.json')));
    const assigned = Object.keys(record(result.assignments));
    for (const actor of Object.keys(record(handoff.requests)))
      out.set(
        `${String(handoff.tick)}:${actor}`,
        result.status === 'registered' && assigned.includes(actor)
          ? 'registered'
          : 'rejected',
      );
  }
  return out;
}
/** What became of a reviewed request. The kept reason may have lost the sentence that marks a
 * registration or a rejected handoff, so the review line's flag and the handoff results decide. */
export function reviewStatus(
  r: ReviewLine,
  handoffs: Map<string, 'registered' | 'rejected'>,
): 'registered' | 'reused' | 'rejected (developer)' | 'rejected' {
  const handoff = handoffs.get(`${String(r.tick)}:${r.actor}`);
  if (r.decision === 'reuse')
    return r.registered === true ||
      handoff === 'registered' ||
      r.reason.endsWith(REGISTERED)
      ? 'registered'
      : 'reused';
  return handoff === 'rejected' ||
    r.reason.includes('The development handoff was rejected')
    ? 'rejected (developer)'
    : 'rejected';
}
interface Handoff {
  attempt: string;
  tick: number;
  requests: Record<string, { args?: unknown }>;
  reviews: {
    actor: string;
    decision: string;
    ability: string | null;
    reason: string;
    specification?: string;
  }[];
}
interface Barrier {
  tick: number;
  requests: Record<string, { args?: unknown }>;
  reviews: Handoff['reviews'];
  developmentAttempt: string | null;
}
interface Development {
  handoff: Handoff;
  card: NonNullable<RequestCard['development']>;
}
function developments(dir: string): Development[] {
  const root = resolve(dir, 'development');
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((n) => existsSync(resolve(root, n, 'handoff.json')))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((name) => {
      const at = resolve(root, name);
      const handoff = json<Handoff>(resolve(at, 'handoff.json'));
      const turns = lines<Record<string, unknown>>(
        resolve(at, 'transcript.jsonl'),
      ).map((t) => {
        let notes: string, tools: string[];
        try {
          const reply = record(JSON.parse(String(t.reply)));
          notes = text(reply.notes) ?? '';
          tools = (Array.isArray(reply.actions) ? reply.actions : []).map(
            (x) => {
              const a = record(x);
              return `${text(a.tool) ?? '?'}${text(a.path) ? ` ${String(a.path)}` : ''}`;
            },
          );
        } catch {
          notes = 'A reply that was not valid JSON.';
          tools = [];
        }
        return {
          turn: typeof t.turn === 'number' ? t.turn : 0,
          at: text(t.at) ?? '',
          notes,
          tools,
        };
      });
      const validations = readdirSync(at)
        .filter((n) => /^validation-\d+\.txt$/.test(n))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .map((file) => {
          const body = cached(resolve(at, file), (t) => t);
          return {
            file: `development/${name}/${file}`,
            passed: body.startsWith('Validation PASSED'),
            text: body.length > 6000 ? `${body.slice(0, 6000)}\n…` : body,
          };
        });
      const resultPath = resolve(at, 'result.json');
      const r = existsSync(resultPath)
        ? record(json<unknown>(resultPath))
        : null;
      return {
        handoff,
        card: {
          attempt: handoff.attempt,
          turns,
          validations,
          result: r
            ? {
                status: text(r.status) ?? '',
                package: text(r.package),
                reason: text(r.reason) ?? '',
                review: text(r.review) ?? '',
              }
            : null,
        },
      };
    });
}
const abilityId = (ability: string | null) =>
  ability ? ability.replace(/@\d+$/, '') : null;

/** Every file of the run, relative to its folder. */
export function runFiles(dir: string): { path: string; size: number }[] {
  const out: { path: string; size: number }[] = [];
  const walk = (at: string) => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      const full = resolve(at, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && !e.name.endsWith('.tmp'))
        out.push({
          path: relative(dir, full).split(sep).join('/'),
          size: statSync(full).size,
        });
    }
  };
  walk(dir);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** The whole log view of a run, newest round and call first. */
export function runLogs(
  id: string,
  dir: string,
  after = 0,
  /** Whether a worker of this launcher runs it now. The launcher knows; without it, a worker
   * exit recorded after the last live snapshot means the run is not going. */
  going?: boolean,
): RunLogs {
  const config = readConfig(dir);
  const paths = runPaths(dir);
  const execution = json<{
    phase: string;
    world: { tick: number };
    barrier: Barrier | null;
  }>(resolve(paths.archive, 'execution.json'));
  const manifest = record(
    json<unknown>(resolve(paths.archive, 'manifest.json')),
  );
  const live = existsSync(resolve(paths.run, 'live.json'))
    ? record(json<unknown>(resolve(paths.run, 'live.json')))
    : {};
  // A run no worker runs has nothing in flight, whatever its last live snapshot says (a copied
  // run's file times say nothing, and a worker that crashed writes no exit).
  const exitPath = resolve(paths.run, 'exit.json');
  const exit = existsSync(exitPath) ? record(json<unknown>(exitPath)) : null;
  const ended =
    going !== undefined
      ? !going
      : exit !== null &&
        (!existsSync(resolve(paths.run, 'live.json')) ||
          Date.parse(text(exit.at) ?? '') >=
            statSync(resolve(paths.run, 'live.json')).mtimeMs - 1);
  const reason = text(exit?.reason) ?? '';
  const stopLabel =
    reason === 'stopped'
      ? 'stopped'
      : reason.startsWith('budget:')
        ? `stopped (the ${reason.slice(7)} call budget is spent)`
        : `stopped (${reason || 'the worker exited'})`;
  const tick = Math.max(
    execution.world.tick,
    typeof record(live.world).tick === 'number'
      ? Number(record(live.world).tick)
      : 0,
  );
  const records = callRecords(dir);
  const byDigest = new Map([...records.values()].map((r) => [digest(r), r]));
  const ledger = existsSync(resolve(dir, 'ledger.jsonl'))
    ? fileLedger(resolve(dir, 'ledger.jsonl')).entries()
    : [];
  const devs = developments(dir);

  // Rounds: the journal, with each round's start points from the round before.
  const journal = resolve(paths.journal, 'rounds');
  const files = existsSync(journal)
    ? readdirSync(journal)
        .filter((n) => /^\d{6}\.json$/.test(n))
        .sort()
    : [];
  const initial = json<V7World>(resolve(paths.archive, 'initial.json'));
  let before: Record<string, Point> = Object.fromEntries(
    initial.actors.map((a) => [a.id, { ...a.position }]),
  );
  const decisions = new Map<string, V7CallRecord[]>();
  for (const r of [...records.values()].sort(
    (a, b) =>
      Number(a.attempt.id.split('-').at(-1)) -
      Number(b.attempt.id.split('-').at(-1)),
  ))
    if (r.attempt.role === 'ordinary') {
      const key = `${String(r.attempt.tick + 1)}:${r.attempt.actor}`;
      decisions.set(key, [...(decisions.get(key) ?? []), r]);
    }
  const rounds: RoundLog[] = [];
  const mastered: { round: number; actor: string; ability: string }[] = [];
  const uses: {
    round: number;
    actor: string;
    ability: string;
    success: boolean;
    text: string;
  }[] = [];
  for (const name of files) {
    const parsed = parseRound(resolve(journal, name));
    const log: RoundLog = {
      ...parsed.log,
      people: parsed.log.people.map((p) => {
        const from = before[p.actor],
          to = parsed.after[p.actor];
        const distance =
          from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
        return {
          ...p,
          decision: decisionOf(
            decisions.get(`${String(parsed.log.round)}:${p.actor}`) ?? [],
          ),
          move:
            from && to && distance > 1e-6
              ? { from, to, distance: Math.round(distance * 100) / 100 }
              : null,
        };
      }),
    };
    for (const p of log.people)
      for (const e of p.events) {
        if (e.type === 'mastered' && e.ability)
          mastered.push({
            round: log.round,
            actor: p.actor,
            ability: e.ability,
          });
        if (e.interface)
          uses.push({
            round: log.round,
            actor: p.actor,
            ability: e.interface,
            success: e.success,
            text: e.text,
          });
      }
    before = parsed.after;
    if (log.round > after) rounds.push(log);
  }
  // Decisions of the round being decided now: shown before the round itself is written.
  const pending = [...decisions.keys()].filter(
    (k) =>
      Number(k.split(':')[0]) >
      (files.length ? Number(files.at(-1)?.slice(0, 6)) : 0),
  );
  if (pending.length) {
    const round = Number(pending[0]?.split(':')[0]);
    if (round > after)
      rounds.push({
        round,
        pending: true,
        people: initial.actors.map((a) => ({
          actor: a.id,
          name: a.name,
          decision: decisionOf(decisions.get(`${String(round)}:${a.id}`) ?? []),
          following: null,
          action: null,
          move: null,
          said: [],
          events: [],
          failures: [],
        })),
        world: [],
        reviews: [],
      });
  }
  rounds.sort((a, b) => b.round - a.round);

  // Calls: the provider ledger joined to the call records, and the requests in flight.
  const devFor = (attempt: string | undefined) =>
    devs.find((d) => d.handoff.attempt === attempt);
  const calls: CallRow[] = ledger
    .map((e: ProviderLedgerEntry, index): CallRow | null => {
      if (e.kind === 'test') return null;
      const r = e.request ? byDigest.get(e.request) : undefined;
      const dev = e.role === 'developer' ? devFor(e.attempt) : undefined;
      return {
        index,
        at: e.at,
        role: e.role,
        provider: e.provider,
        model: e.model,
        outcome:
          e.kind === 'repair' && e.outcome === 'valid' ? 'repaired' : e.outcome,
        latencyMs: e.elapsedMs,
        tokens: e.usage
          ? { input: e.usage.inputTokens, output: e.usage.outputTokens }
          : null,
        actor:
          r?.attempt.actor ??
          (dev ? (Object.keys(dev.handoff.requests)[0] ?? null) : null),
        round: r ? r.attempt.tick + 1 : dev ? dev.handoff.tick + 1 : null,
        attempt: r?.attempt.id ?? e.attempt ?? null,
        error: e.error ?? null,
        ahead: false,
      };
    })
    .filter((c): c is CallRow => c !== null);
  const flying =
    !ended && Array.isArray(live.inFlight)
      ? (live.inFlight as CallInFlight[])
      : [];
  const inFlight = flying.map((c, k): CallRow => ({
    index: -1 - k,
    at: c.since,
    role: c.role === 'ordinary' ? 'decision' : 'world',
    provider: config.roles[c.role === 'ordinary' ? 'decision' : 'world'].kind,
    model: config.roles[c.role === 'ordinary' ? 'decision' : 'world'].model,
    outcome: 'in flight',
    latencyMs: null,
    tokens: null,
    actor: c.role === 'world' ? 'world' : c.actor,
    round: c.round,
    attempt: null,
    error: null,
    ahead: c.ahead,
  }));

  // Capability requests: the World Agent's reviews, the waiting barrier and the handoffs.
  const reviews = lines<ReviewLine>(resolve(paths.run, 'reviews.jsonl'));
  const handoffs = handoffOutcomes(dir);
  const cards = new Map<string, RequestCard>();
  const card = (round: number, actor: string, args: unknown): RequestCard => {
    const key = `${String(round)}:${actor}`;
    const old = cards.get(key);
    if (old) return old;
    const request = record(args);
    const made: RequestCard = {
      key,
      round,
      actor,
      name: text(request.name) ?? '',
      request,
      review: null,
      development: null,
      outcome: 'reviewing',
      ability: null,
      learned: null,
      used: null,
      tried: null,
    };
    cards.set(key, made);
    return made;
  };
  for (const r of reviews) {
    const c = card(r.tick + 1, r.actor, r.request);
    c.review = {
      decision: r.decision,
      ability: r.ability,
      reason: r.reason,
      specification: null,
    };
    c.ability = r.ability;
    c.outcome = reviewStatus(r, handoffs);
  }
  const barrier = execution.barrier;
  if (barrier)
    for (const [actor, action] of Object.entries(barrier.requests)) {
      const c = card(barrier.tick + 1, actor, action.args);
      const review = barrier.reviews.find((r) => r.actor === actor);
      if (review && !c.review)
        c.review = {
          decision: review.decision,
          ability: review.ability,
          reason: review.reason,
          specification: review.specification ?? null,
        };
      if (!reviews.some((r) => r.tick === barrier.tick && r.actor === actor))
        c.outcome = review?.decision === 'develop' ? 'developing' : 'reviewing';
    }
  for (const d of devs)
    for (const [actor, action] of Object.entries(d.handoff.requests)) {
      const c = card(d.handoff.tick + 1, actor, action.args);
      c.development = d.card;
      // The World Agent's own review, with its specification, as the developer received it.
      const review = d.handoff.reviews.find((r) => r.actor === actor);
      if (review)
        c.review = {
          decision: review.decision,
          ability: c.review?.ability ?? review.ability,
          reason: review.reason,
          specification: review.specification ?? null,
        };
      if (c.outcome === 'reviewing') c.outcome = 'developing';
      if (c.outcome === 'registered' && !c.ability && d.card.result?.package)
        c.ability = d.card.result.package;
    }
  for (const c of cards.values()) {
    const id = abilityId(c.ability);
    if (!id || !['registered', 'reused'].includes(c.outcome)) continue;
    c.learned =
      mastered.find((m) => m.ability === id && m.round >= c.round) ?? null;
    const own = uses.filter((u) => u.ability === id && u.round >= c.round);
    const first = own.find((u) => u.success);
    c.used = first ? { round: first.round, actor: first.actor } : null;
    const failed = own.find((u) => !u.success);
    c.tried =
      failed && (!first || failed.round < first.round)
        ? { round: failed.round, actor: failed.actor, text: failed.text }
        : null;
  }

  const sum = (role: 'decision' | 'world' | 'developer') => {
    const own = ledger.filter((e) => e.role === role && e.kind !== 'test');
    return {
      calls: own.length,
      input: own.reduce((n, e) => n + (e.usage?.inputTokens ?? 0), 0),
      output: own.reduce((n, e) => n + (e.usage?.outputTokens ?? 0), 0),
    };
  };
  const types = new Set<string>();
  for (const r of rounds) {
    for (const p of r.people) for (const e of p.events) types.add(e.type);
    for (const e of r.world) types.add(e.type);
  }
  return {
    id,
    folder: `runs/${id}/`,
    header: {
      people: initial.actors.map((a, i) => ({
        id: a.id,
        name: a.name,
        leaning: config.people[i]?.leaning ?? '',
      })),
      goal: config.goal,
      layout: config.layout,
      rounds: config.rounds,
      roles: config.roles,
      startedAt: text(manifest.createdAt),
      round: tick,
      phase:
        execution.phase === 'window-complete'
          ? 'complete'
          : ended
            ? stopLabel
            : execution.phase === 'development'
              ? 'developing'
              : execution.phase,
      usage: {
        decision: sum('decision'),
        world: sum('world'),
        developer: sum('developer'),
      },
    },
    rounds,
    calls: [...inFlight, ...calls.reverse()],
    requests: [...cards.values()].sort(
      (a, b) => b.round - a.round || a.actor.localeCompare(b.actor),
    ),
    files: runFiles(dir),
    eventTypes: [...types].sort(),
  };
}

const pretty = (t: string) => {
  try {
    return JSON.stringify(JSON.parse(t), null, 2);
  } catch {
    return t;
  }
};
/** One call's request and reply, as far as the run's files keep them. */
export function callDetail(
  dir: string,
  index: number,
): { row: string; request: string; response: string } {
  const config = readConfig(dir);
  const ledger = fileLedger(resolve(dir, 'ledger.jsonl')).entries();
  const e = ledger[index];
  if (!e) throw new Error('No such call.');
  const row = `${e.role} · ${e.provider} · ${e.model} · ${e.kind} · ${e.outcome}`;
  if (e.role === 'developer') {
    const dev = developments(dir).find((d) => d.handoff.attempt === e.attempt);
    if (!dev) return { row, request: 'No handoff recorded.', response: '' };
    // The developer's turns in order; a repair belongs to the turn before it.
    const own = ledger
      .map((x, i) => ({ x, i }))
      .filter(({ x }) => x.role === 'developer' && x.attempt === e.attempt);
    const turn = own
      .slice(0, own.findIndex(({ i }) => i === index) + 1)
      .filter(({ x }) => x.kind === 'call').length;
    const transcript = lines<Record<string, unknown>>(
      resolve(dir, 'development', dev.handoff.attempt, 'transcript.jsonl'),
    );
    const previous = transcript.find((t) => t.turn === turn - 1);
    const reply = transcript.find((t) => t.turn === turn);
    return {
      row,
      request:
        turn <= 1
          ? `The development handoff ${dev.handoff.attempt} (the requests and the World Agent's reviews), with the package contract, examples and world fixture to read:\n\n${JSON.stringify({ requests: dev.handoff.requests, reviews: dev.handoff.reviews }, null, 2)}`
          : `Turn ${String(turn)} of ${dev.handoff.attempt}: the conversation so far, ending with the results of turn ${String(turn - 1)}:\n\n${text(previous?.results) ?? '(not kept)'}`,
      response:
        e.outcome === 'invalid'
          ? `The reply was not valid JSON for the schema (${e.error ?? ''}). Its text is not kept; the repair follows.`
          : e.outcome === 'failed'
            ? `The call failed: ${e.error ?? ''}`
            : reply
              ? pretty(String(reply.reply))
              : '(not yet written)',
    };
  }
  const records = callRecords(dir);
  const r = [...records.values()].find((x) => digest(x) === e.request);
  if (!r)
    return {
      row,
      request:
        'This request was sent ahead of the controller and not used, or its record is not written yet.',
      response: e.error ?? '',
    };
  const role = r.attempt.role;
  const model = config.roles[role === 'ordinary' ? 'decision' : 'world'].model;
  const built = continuousRequest(model, role, r.input) as {
    instructions: string;
    input: { role: string; content: string }[];
  };
  const sent =
    role === 'ordinary' ? launcherGoalEdit(built, config.goal) : built;
  const request = `${r.attempt.id} · ${r.attempt.actor} · round ${String(r.attempt.tick + 1)}\n\nInstructions:\n${sent.instructions}\n\n${sent.input.map((m) => `${m.role}:\n${pretty(m.content)}`).join('\n\n')}${e.kind === 'repair' ? `\n\nRepair: the invalid reply and its error (${ledger[index - 1]?.error ?? ''}) followed, with a request to answer again.` : ''}`;
  const response =
    e.outcome === 'invalid'
      ? `The reply was not valid JSON for the schema (${e.error ?? ''}). Its text is not kept; the repair follows.`
      : e.outcome === 'failed'
        ? `The call failed: ${e.error ?? ''}`
        : r.response
          ? pretty(r.response.text)
          : (r.attempt.error ?? '');
  return { row, request, response };
}

/** The world at the end of a round (round 0: the start), from the journal. */
export function roundWorld(dir: string, round: number): V7World {
  const paths = runPaths(dir);
  if (round <= 0) return json<V7World>(resolve(paths.archive, 'initial.json'));
  const path = resolve(
    paths.journal,
    'rounds',
    `${String(round).padStart(6, '0')}.json`,
  );
  if (!existsSync(path)) throw new Error('No such round.');
  // Not cached: the map needs one round at a time.
  return (JSON.parse(readFileSync(path, 'utf8')) as JournalRound).state.world;
}

/** A file of the run by its relative path; never outside the run's folder. */
export function runFile(
  dir: string,
  path: string,
): { name: string; body: Buffer } {
  const full = resolve(dir, path);
  // Only a file the folder lists: no path outside it, and none through a link.
  if (
    !full.startsWith(`${dir}${sep}`) ||
    !runFiles(dir).some((f) => resolve(dir, f.path) === full)
  )
    throw new Error('No such file.');
  return { name: basename(full), body: readFileSync(full) };
}

/** Text passes `redact`; anything with a NUL byte is kept as it is. */
export function redactFile(
  body: Buffer,
  redact: (t: string) => string,
): Buffer {
  if (body.includes(0)) return body;
  return Buffer.from(redact(body.toString('utf8')), 'utf8');
}

/** A zip archive (deflate, UTF-8 names) of the given files. */
export function zip(
  entries: { name: string; body: Buffer; time: Date }[],
): Buffer {
  const parts: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const packed = deflateRawSync(e.body);
    const crc = crc32(e.body) >>> 0;
    const t = e.time;
    const time =
      (t.getHours() << 11) |
      (t.getMinutes() << 5) |
      Math.floor(t.getSeconds() / 2);
    const date =
      ((Math.max(1980, t.getFullYear()) - 1980) << 9) |
      ((t.getMonth() + 1) << 5) |
      t.getDate();
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(e.body.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt16LE(8, 10);
    head.writeUInt16LE(time, 12);
    head.writeUInt16LE(date, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(packed.length, 20);
    head.writeUInt32LE(e.body.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(offset, 42);
    parts.push(local, name, packed);
    central.push(head, name);
    offset += local.length + name.length + packed.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}
/** The run folder as a zip, every file redacted, under `<id>/`. */
export function runZip(
  id: string,
  dir: string,
  redact: (t: string) => string,
): Buffer {
  return zip(
    runFiles(dir).map((f) => {
      const full = resolve(dir, f.path);
      return {
        name: `${id}/${f.path}`,
        body: redactFile(readFileSync(full), redact),
        time: statSync(full).mtime,
      };
    }),
  );
}
