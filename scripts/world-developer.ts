import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { V7Review, V7World } from '@self-evolving-world/world-core';
import type { RoleModel } from '../apps/simulator/src/provider-role.js';
import { BudgetExhausted } from '../apps/simulator/src/provider-role.js';
import type { ModelMessage } from '../apps/simulator/src/provider-transports.js';
import type { DeveloperHandoffFile } from './world-developer-check.js';
import {
  DeveloperSandbox,
  READABLE,
  WORK_FILE,
} from './world-developer-sandbox.js';
import { registerPackage, registryEntries } from './world-registry.js';

/**
 * The built-in developer: a small, bounded coding loop that implements one capability package
 * from the World Agent's specification with the developer role's provider and model. It works
 * only through four tools (list, read, write in its working directory, run the fixed
 * validation), stops as soon as validation passes, and registers the package in the run's own
 * registry only then. An external coding CLI can take its place with the same specification,
 * working directory, validation gate and limits.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface DeveloperLimits {
  /** Model turns (built-in) or CLI invocations (external). */
  turns: number;
  wallMs: number;
  validations: number;
  validationTimeoutMs: number;
}
export const DEFAULT_LIMITS: DeveloperLimits = {
  turns: 12,
  wallMs: 30 * 60_000,
  validations: 4,
  validationTimeoutMs: 600_000,
};
export type DeveloperKind = 'built-in' | 'claude-cli' | 'codex-cli';
export interface DeveloperOutcome {
  status: 'registered' | 'rejected';
  attempt: string;
  developer: DeveloperKind;
  package: string | null;
  assignments: Record<string, string>;
  review: string;
  reason: string;
  turns: number;
  validations: number;
  elapsedMs: number;
  lastValidation: string;
}
export interface DeveloperHandoff {
  attempt: string;
  tick: number;
  scope: string;
  requests: Record<string, unknown>;
  reviews: V7Review[];
}

export const DEVELOPER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['notes', 'actions'],
  properties: {
    notes: { type: 'string', maxLength: 2000 },
    actions: {
      type: 'array',
      minItems: 1,
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['tool', 'path', 'content'],
        properties: {
          tool: {
            type: 'string',
            enum: ['list_files', 'read_file', 'write_file', 'run_validation'],
          },
          path: { type: ['string', 'null'] },
          content: { type: ['string', 'null'] },
        },
      },
    },
  },
} as const;
interface DeveloperAction {
  tool: 'list_files' | 'read_file' | 'write_file' | 'run_validation';
  path: string | null;
  content: string | null;
}

/** The development rules of the harness's handoff briefs, for a package in the run's registry. */
export function developerInstructions(scope: string): string {
  return `You are the developer of a running world simulation, a TypeScript project. Implement the World Agent's specification as one capability package. You act only through tools; reply with JSON {notes, actions}. Tools: list_files (path null); read_file (path); write_file (path, content: the whole file); run_validation (type check, your tests, and installation into the current world). Several actions may share one reply; they run in order. There is no shell and no network. Stop when validation passes; it ends the handoff.
Files: work/package.ts exports PACKAGE: V7Package, ASSIGNMENTS: Record<string, string> (each develop requester's id to the ability id that serves it) and REVIEW: string (at least 40 characters: implementation, costs, duration, effects and every modeling assumption). work/package.test.ts tests it with vitest. You may add other flat work/<kebab-name>.ts files. Tests may import WORLD (the current world) from '../fixture/world.js'.
Rules for every package:
- Simplified but real: real costs, real effects and observable events. Implement the specification when it is coherent; deliver a reduced version only if it is contradictory or impossible, and say why in REVIEW.
- PACKAGE.scope is "${scope}", version 1, dependencies ["foundation-open@1"]. Each ability: learning equal to the reviewed duration, revision "<id>@1", authored false, execution and references contracts; unique ability ids, equivalence and handler ids, not used by existing interfaces; parameters naming a target need references.
- Imports only from '@self-evolving-world/world-core' (and in tests 'vitest' and '../fixture/world.js'), and './<file>.js' for your own files. No Node APIs, network, randomness, clocks, timers, process, require, dynamic import, eval, globalThis or prototype access. Strict TypeScript.
- Agent-visible text (ability fields, event names, satisfaction names) must never contain: culture, belief, religion, ritual, social, story, myth, legend, tradition, history.
- visualComponents: []. JSON.stringify(ability).length <= 3500.
- Nothing moves a person faster than navigate (0.8 per round) or reveals anything outside the person's own perception and memory. No free stock, no reward for requesting, naming or learning.
Read the contract and an example before writing. Keep notes short.`;
}

function fixtureReadme(world: V7World, handoff: DeveloperHandoff): string {
  const actors = world.actors.map(
    (a) =>
      `- ${a.id} (${a.name}) at ${a.position.x.toFixed(1)}, ${a.position.y.toFixed(1)}; health ${a.vitals.health.toFixed(0)}, satiety ${a.vitals.satiety.toFixed(0)}; carries ${
        world.stacks
          .filter((s) => s.owner === a.id)
          .map((s) => `${String(s.quantity)} ${s.resource} (${s.id})`)
          .join(', ') || 'nothing'
      }`,
  );
  return `# The current world (round ${String(world.tick)}, scope ${handoff.scope})

\`../fixture/world.js\` exports \`WORLD: V7World\`, a snapshot at this handoff. Install and test:

\`\`\`ts
import { continuousRegistry, v7Install, v7Registry } from '@self-evolving-world/world-core';
import { WORLD } from '../fixture/world.js';
import { PACKAGE } from './package.js';
const registry = v7Registry([...continuousRegistry(WORLD).packages, PACKAGE]);
const world = v7Install(WORLD, registry, \`\${PACKAGE.id}@1\`);
\`\`\`

Call a handler directly with a context: \`{ world, actor, action: { interface, args }, work: { remaining: 1, spend() {} }, emit(type, description, data, target) {} }\`.
Packages registered earlier in this run are not in \`continuousRegistry(WORLD)\`.

Map: ${String(world.config.width)} x ${String(world.config.height)}. People:
${actors.join('\n')}

Resources: ${world.resources.map((r) => r.id).join(', ')}
Existing interfaces (ids taken): ${world.abilities.map((a) => a.id).join(', ')}
Installed revisions: ${world.revisions.join(', ')}
Event types: ${(world.eventTypes ?? []).join(', ')}
`;
}

/** Create the handoff directory: the specification, the world snapshot and its fixture. */
export function prepareHandoff(
  runDir: string,
  handoff: DeveloperHandoff,
  world: V7World,
): string {
  const directory = resolve(runDir, 'development', handoff.attempt);
  mkdirSync(resolve(directory, 'work'), { recursive: true });
  mkdirSync(resolve(directory, 'fixture'), { recursive: true });
  const file: DeveloperHandoffFile = { ...handoff, runDir };
  writeFileSync(
    resolve(directory, 'handoff.json'),
    JSON.stringify(file, null, 1) + '\n',
  );
  writeFileSync(resolve(directory, 'world.json'), JSON.stringify(world));
  writeFileSync(
    resolve(directory, 'fixture', 'world.ts'),
    `import type { V7World } from '@self-evolving-world/world-core';\n/** The world at development handoff ${handoff.attempt}. Generated; read-only. */\nexport const WORLD = JSON.parse(${JSON.stringify(JSON.stringify(world))}) as V7World;\n`,
  );
  writeFileSync(
    resolve(directory, 'fixture', 'README.md'),
    fixtureReadme(world, handoff),
  );
  return directory;
}
function briefing(
  handoff: DeveloperHandoff,
  world: V7World,
  limits: DeveloperLimits,
  runDir: string,
): string {
  const develop = handoff.reviews.filter((r) => r.decision === 'develop');
  return `Development handoff ${handoff.attempt} at round ${String(handoff.tick)}; scope ${handoff.scope}.
World Agent reviews to implement (decision develop):
${JSON.stringify(develop, null, 1)}
The requests they answer:
${JSON.stringify(handoff.requests, null, 1)}
Packages registered earlier in this run: ${
    registryEntries(runDir)
      .map((e) => e.key)
      .join(', ') || 'none'
  }.
Existing interface ids: ${world.abilities.map((a) => a.id).join(', ')}.
Readable files: ${Object.keys(READABLE).join(', ')}, fixture/README.md, fixture/world.ts and your work/ files.
Limits: at most ${String(limits.turns)} replies and ${String(limits.validations)} validations.`;
}

/** The result line the check prints last, and the hashes of the files it validated. */
interface Validated {
  key: string;
  assignments: Record<string, string>;
  review: string;
}
export interface ValidationRun {
  ok: boolean;
  output: string;
}
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');
const trimTail = (text: string, limit = 6000) =>
  text.length <= limit ? text : `...${text.slice(-limit)}`;

/** The fixed validation command in a child process with a time limit and a minimal
 * environment (no keys). */
export function runValidation(
  directory: string,
  timeoutMs: number,
): Promise<ValidationRun> {
  return new Promise((done) => {
    const child = spawn(
      resolve(ROOT, 'node_modules/.bin/tsx'),
      [resolve(ROOT, 'scripts/world-developer-check.ts'), directory],
      {
        cwd: ROOT,
        env: {
          PATH: process.env.PATH ?? '',
          HOME: process.env.HOME ?? '',
          TMPDIR: process.env.TMPDIR ?? '/tmp',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      output += `\nValidation stopped at its time limit of ${String(Math.round(timeoutMs / 1000))} s.`;
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ ok: code === 0 && output.includes('Validation PASSED.'), output });
    });
  });
}
function validatedResult(output: string): Validated | null {
  const line = output
    .split('\n')
    .reverse()
    .find((l) => l.startsWith('RESULT '));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(7)) as Validated;
  } catch {
    return null;
  }
}

function workHashes(workDir: string): string {
  return readdirSync(workDir)
    .sort()
    .map(
      (name) =>
        `${name}:${sha256(readFileSync(resolve(workDir, name), 'utf8'))}`,
    )
    .join(',');
}

interface Session {
  runDir: string;
  directory: string;
  handoff: DeveloperHandoff;
  developer: DeveloperKind;
  limits: DeveloperLimits;
  redact: (text: string) => string;
  now: () => number;
  start: number;
  validations: number;
  lastValidation: string;
  validatedHashes: string | null;
}
function transcript(session: Session, entry: Record<string, unknown>): void {
  appendFileSync(
    resolve(session.directory, 'transcript.jsonl'),
    session.redact(
      JSON.stringify({ at: new Date(session.now()).toISOString(), ...entry }),
    ) + '\n',
  );
}
async function validate(
  session: Session,
): Promise<{ run: ValidationRun; result: Validated | null }> {
  session.validations += 1;
  const run = await runValidation(
    session.directory,
    session.limits.validationTimeoutMs,
  );
  const shown = session.redact(trimTail(run.output));
  session.lastValidation = shown;
  session.validatedHashes = workHashes(resolve(session.directory, 'work'));
  writeFileSync(
    resolve(session.directory, `validation-${String(session.validations)}.txt`),
    session.redact(run.output),
  );
  return {
    run: { ok: run.ok, output: shown },
    result: run.ok ? validatedResult(run.output) : null,
  };
}
function finish(
  session: Session,
  outcome: Omit<
    DeveloperOutcome,
    | 'attempt'
    | 'developer'
    | 'turns'
    | 'validations'
    | 'elapsedMs'
    | 'lastValidation'
  >,
  turns: number,
): DeveloperOutcome {
  const full: DeveloperOutcome = {
    attempt: session.handoff.attempt,
    developer: session.developer,
    ...outcome,
    turns,
    validations: session.validations,
    elapsedMs: session.now() - session.start,
    lastValidation: session.lastValidation,
  };
  writeFileSync(
    resolve(session.directory, 'result.json'),
    session.redact(JSON.stringify(full, null, 1)) + '\n',
  );
  return full;
}
function register(
  session: Session,
  result: Validated,
  turns: number,
): DeveloperOutcome {
  // Only the exact files that passed are registered.
  if (
    workHashes(resolve(session.directory, 'work')) !== session.validatedHashes
  )
    return rejected(
      session,
      'The working files changed after validation.',
      turns,
    );
  registerPackage(
    session.runDir,
    result.key,
    session.handoff.attempt,
    resolve(session.directory, 'work'),
  );
  return finish(
    session,
    {
      status: 'registered',
      package: result.key,
      assignments: result.assignments,
      review: result.review,
      reason: `Validation passed; ${result.key} is registered in this run.`,
    },
    turns,
  );
}
const rejected = (session: Session, reason: string, turns: number) =>
  finish(
    session,
    { status: 'rejected', package: null, assignments: {}, review: '', reason },
    turns,
  );

/** Older turns keep their structure but not their bulk: written contents and long results are
 * replaced by short notes; the last two turns are kept whole. */
function history(turns: { reply: string; results: string }[]): ModelMessage[] {
  return turns.flatMap((turn, i) => {
    const recent = i >= turns.length - 2;
    let reply = turn.reply;
    if (!recent)
      try {
        const parsed = JSON.parse(turn.reply) as {
          notes: string;
          actions: DeveloperAction[];
        };
        reply = JSON.stringify({
          notes: parsed.notes,
          actions: parsed.actions.map((a) =>
            a.tool === 'write_file' && a.content
              ? {
                  ...a,
                  content: `[${String(a.content.length)} characters; read ${a.path ?? 'the file'} for its current text]`,
                }
              : a,
          ),
        });
      } catch {
        reply = reply.slice(0, 400);
      }
    return [
      { role: 'assistant' as const, content: reply },
      {
        role: 'user' as const,
        content: recent ? turn.results : trimTail(turn.results, 600),
      },
    ];
  });
}

/** The built-in developer loop. */
export async function runBuiltInDeveloper(options: {
  runDir: string;
  handoff: DeveloperHandoff;
  world: V7World;
  model: RoleModel;
  redact: (text: string) => string;
  limits?: Partial<DeveloperLimits>;
  now?: () => number;
}): Promise<DeveloperOutcome> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const now = options.now ?? Date.now;
  const directory = prepareHandoff(
    options.runDir,
    options.handoff,
    options.world,
  );
  const session: Session = {
    runDir: options.runDir,
    directory,
    handoff: options.handoff,
    developer: 'built-in',
    limits,
    redact: options.redact,
    now,
    start: now(),
    validations: 0,
    lastValidation: '',
    validatedHashes: null,
  };
  const sandbox = new DeveloperSandbox(ROOT, directory);
  const opening = briefing(
    options.handoff,
    options.world,
    limits,
    options.runDir,
  );
  const turns: { reply: string; results: string }[] = [];
  let turn = 0;
  for (; turn < limits.turns;) {
    if (now() - session.start >= limits.wallMs) break;
    turn += 1;
    let result;
    try {
      result = await options.model.complete(
        {
          model: options.model.config.model,
          instructions: developerInstructions(options.handoff.scope),
          input: [{ role: 'user', content: opening }, ...history(turns)],
          schemaName: 'developer_turn',
          schema: DEVELOPER_SCHEMA,
          maxOutputTokens: 16_000,
          // The plan-funded stream reader accepts at most 100,000 characters.
          textLimit: 100_000,
        },
        { attempt: options.handoff.attempt },
      );
    } catch (error) {
      const reason =
        error instanceof BudgetExhausted
          ? 'The developer call budget is spent.'
          : `The developer model failed: ${options.redact(error instanceof Error ? error.message : String(error))}`;
      transcript(session, { turn, error: reason });
      if (error instanceof BudgetExhausted)
        return rejected(session, reason, turn);
      turns.push({ reply: '{}', results: `${reason} Continue.` });
      continue;
    }
    const left = () =>
      `(${String(limits.turns - turn)} replies and ${String(limits.validations - session.validations)} validations left)`;
    if (!result.valid) {
      const results = `Your reply was not valid for the tool schema: ${result.error ?? ''} ${left()}`;
      transcript(session, {
        turn,
        valid: false,
        reply: result.text.slice(0, 200_000),
        results,
      });
      turns.push({ reply: result.text.slice(0, 4000), results });
      continue;
    }
    const reply = result.value as { notes: string; actions: DeveloperAction[] };
    const outputs: string[] = [];
    for (const [i, action] of reply.actions.entries()) {
      const label = `[${String(i + 1)}] ${action.tool}${action.path ? ` ${action.path}` : ''}`;
      if (action.tool === 'list_files')
        outputs.push(`${label}:\n${sandbox.list()}`);
      else if (action.tool === 'read_file')
        outputs.push(`${label}:\n${sandbox.read(action.path)}`);
      else if (action.tool === 'write_file')
        outputs.push(`${label}: ${sandbox.write(action.path, action.content)}`);
      else if (session.validations >= limits.validations)
        outputs.push(`${label}: Refused: no validations left.`);
      else {
        const checked = await validate(session);
        outputs.push(`${label}:\n${checked.run.output}`);
        if (checked.run.ok && checked.result) {
          transcript(session, {
            turn,
            valid: true,
            reply: result.text,
            results: outputs.join('\n\n'),
          });
          return register(session, checked.result, turn);
        }
      }
    }
    const results = `${outputs.join('\n\n')}\n${left()}`;
    transcript(session, { turn, valid: true, reply: result.text, results });
    turns.push({ reply: result.text, results });
  }
  // Out of replies or time: validate unvalidated work once, if a validation is left.
  const work = resolve(directory, 'work');
  if (
    session.validations < limits.validations &&
    readdirSync(work).includes('package.ts') &&
    workHashes(work) !== session.validatedHashes
  ) {
    const checked = await validate(session);
    transcript(session, { turn, final: true, results: checked.run.output });
    if (checked.run.ok && checked.result)
      return register(session, checked.result, turn);
  }
  return rejected(
    session,
    now() - session.start >= limits.wallMs
      ? 'The developer reached its time limit without passing validation.'
      : 'The developer reached its turn or validation limit without passing validation.',
    turn,
  );
}

// -----------------------------------------------------------------------------------------
// External coding CLIs

export type DeveloperCli = 'claude' | 'codex';
/** Whether a CLI is on PATH (it answers `--version`). Being logged in shows in the connection test. */
export function cliAvailable(
  cli: DeveloperCli,
  command: string = cli,
): boolean {
  const result = spawnSync(command, ['--version'], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  return result.status === 0;
}
/** Environment for a CLI: the user's own, without the launcher's key variables. */
function cliEnvironment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        !/^(SEW_[A-Z]+_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|OPENROUTER_API_KEY)$/.test(
          entry[0],
        ),
    ),
  );
}
export function cliArguments(
  cli: DeveloperCli,
  directory: string,
  model?: string,
): string[] {
  return cli === 'claude'
    ? [
        '-p',
        '--permission-mode',
        'acceptEdits',
        '--allowedTools',
        'Read,Write,Edit,Glob,Grep',
        '--disallowedTools',
        'Bash,WebFetch,WebSearch,Task',
        ...(model ? ['--model', model] : []),
      ]
    : [
        'exec',
        '--sandbox',
        'workspace-write',
        '--skip-git-repo-check',
        '-C',
        directory,
        ...(model ? ['-m', model] : []),
        '-',
      ];
}
function runCli(
  command: string,
  args: string[],
  directory: string,
  prompt: string,
  timeoutMs: number,
): Promise<{ code: number | null; output: string }> {
  return new Promise((done) => {
    const child = spawn(command, args, {
      cwd: directory,
      env: cliEnvironment(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (c: string) => {
      output += c;
    });
    child.stderr.setEncoding('utf8').on('data', (c: string) => {
      output += c;
    });
    const timer = setTimeout(
      () => {
        child.kill('SIGKILL');
        output += '\nStopped at the time limit.';
      },
      Math.max(1000, timeoutMs),
    );
    child.on('error', (error) => {
      output += `\n${error.message}`;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code, output });
    });
    // A CLI that never reads its prompt must not break the launcher.
    child.stdin.on('error', () => undefined);
    child.stdin.end(prompt);
  });
}
/** Hashes of everything in the handoff directory outside `work/` and the runner's own files. */
function outsideWork(directory: string): string {
  const visit = (path: string): string[] =>
    readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
      const full = resolve(path, entry.name);
      const name = relative(directory, full);
      if (
        name === 'work' ||
        /^(transcript\.jsonl|result\.json|validation-\d+\.txt|tsconfig\.json)$/.test(
          name,
        )
      )
        return [];
      if (entry.isSymbolicLink()) return [`${name}:link`];
      if (entry.isDirectory()) return visit(full);
      return [`${name}:${sha256(readFileSync(full, 'utf8'))}`];
    });
  return visit(directory).sort().join(',');
}
function workIssue(directory: string): string | null {
  for (const entry of readdirSync(resolve(directory, 'work'), {
    withFileTypes: true,
  })) {
    if (
      !entry.isFile() ||
      lstatSync(resolve(directory, 'work', entry.name)).isSymbolicLink()
    )
      return `work/${entry.name} is not a regular file.`;
    if (!WORK_FILE.test(`work/${entry.name}`))
      return `work/${entry.name} is not an allowed file name.`;
  }
  return null;
}

/** An external coding CLI as the developer: same specification, directory, gate and limits. */
export async function runCliDeveloper(options: {
  cli: DeveloperCli;
  /** The executable; defaults to the CLI's name on PATH. */
  command?: string;
  model?: string;
  runDir: string;
  handoff: DeveloperHandoff;
  world: V7World;
  redact: (text: string) => string;
  limits?: Partial<DeveloperLimits>;
  now?: () => number;
}): Promise<DeveloperOutcome> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const now = options.now ?? Date.now;
  const directory = prepareHandoff(
    options.runDir,
    options.handoff,
    options.world,
  );
  mkdirSync(resolve(directory, 'context'), { recursive: true });
  for (const [name, path] of Object.entries(READABLE)) {
    mkdirSync(dirname(resolve(directory, 'context', name)), {
      recursive: true,
    });
    copyFileSync(resolve(ROOT, path), resolve(directory, 'context', name));
  }
  const brief = `${developerInstructions(options.handoff.scope)}\n\nYou are a coding CLI in ${directory}. Edit files only in work/. The contract and examples are in context/, the world fixture in fixture/ (read-only). The launcher runs validation after you finish; do not run commands.\n\n${briefing(options.handoff, options.world, limits, options.runDir)}`;
  writeFileSync(resolve(directory, 'BRIEF.md'), brief);
  const session: Session = {
    runDir: options.runDir,
    directory,
    handoff: options.handoff,
    developer: options.cli === 'claude' ? 'claude-cli' : 'codex-cli',
    limits,
    redact: options.redact,
    now,
    start: now(),
    validations: 0,
    lastValidation: '',
    validatedHashes: null,
  };
  let turn = 0;
  while (turn < limits.turns && session.validations < limits.validations) {
    const remaining = limits.wallMs - (now() - session.start);
    if (remaining <= 0) break;
    turn += 1;
    const before = outsideWork(directory);
    const prompt =
      turn === 1
        ? 'Read BRIEF.md and implement the package in work/ (package.ts and package.test.ts). Do not edit anything outside work/.'
        : `Validation failed:\n${session.lastValidation}\nFix the files in work/ only.`;
    const ran = await runCli(
      options.command ?? options.cli,
      cliArguments(options.cli, directory, options.model),
      directory,
      prompt,
      remaining,
    );
    transcript(session, {
      turn,
      cli: options.cli,
      exit: ran.code,
      output: trimTail(ran.output, 20_000),
    });
    if (outsideWork(directory) !== before)
      return rejected(
        session,
        'The CLI changed files outside its working directory.',
        turn,
      );
    const issue = workIssue(directory);
    if (issue)
      return rejected(
        session,
        `The CLI left an invalid working file: ${issue}`,
        turn,
      );
    const checked = await validate(session);
    transcript(session, { turn, validation: checked.run.output });
    if (checked.run.ok && checked.result)
      return register(session, checked.result, turn);
  }
  return rejected(
    session,
    now() - session.start >= limits.wallMs
      ? 'The CLI developer reached its time limit without passing validation.'
      : 'The CLI developer reached its turn or validation limit without passing validation.',
    turn,
  );
}
/** One tiny CLI call: OK, or the error. */
export async function testCli(
  cli: DeveloperCli,
  command: string = cli,
  model?: string,
) {
  if (!cliAvailable(cli, command))
    return { ok: false as const, error: `${cli} is not on PATH.` };
  const ran = await runCli(
    command,
    cliArguments(cli, process.cwd(), model),
    process.cwd(),
    'Reply with the single word OK and do nothing else.',
    120_000,
  );
  return /\bOK\b/.test(ran.output) && ran.code === 0
    ? { ok: true as const }
    : {
        ok: false as const,
        error: trimTail(ran.output, 600) || `exit ${String(ran.code)}`,
      };
}
