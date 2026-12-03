import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  v7Install,
  v7Registry,
  v7Signature,
} from '@self-evolving-world/world-core';
import type {
  V7Package,
  V7Review,
  V7World,
} from '@self-evolving-world/world-core';
import { CULTURE_EXCLUDED_WORDS } from '../apps/simulator/src/long-culture.js';
import { abilityTextIssue } from './continuous-source.js';
import { loadRunPackages, runRegistry } from './world-registry.js';

/**
 * The developer's fixed validation command, run in a child process with a timeout:
 *   tsx scripts/world-developer-check.ts <handoff directory>
 * It checks the working files statically, type-checks them, runs their tests and validates
 * the package against the run's current world. It prints a report and exits 0 only if every
 * step passed. It never writes outside the handoff directory.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE = resolve(ROOT, 'packages/world-core/src/index.ts');
export const CHECK_STEP_TIMEOUT_MS = 240_000;

export interface DeveloperHandoffFile {
  attempt: string;
  tick: number;
  scope: string;
  runDir: string;
  requests: Record<string, unknown>;
  reviews: V7Review[];
}
interface Step {
  name: string;
  ok: boolean;
  output: string;
}

/** Identifiers and forms a package may not use: host access, dynamic code, randomness and
 * clocks, as the world core's own rules require. */
const BANNED: readonly [RegExp, string][] = [
  [/\bprocess\b/, 'process'],
  [/\brequire\s*\(/, 'require'],
  [/\bimport\s*\(/, 'dynamic import'],
  [/\bimport\.meta\b/, 'import.meta'],
  [/\bglobalThis\b|\bglobal\b(?!\w)/, 'global object'],
  [/\beval\b/, 'eval'],
  [/\bFunction\b/, 'Function constructor'],
  [/\bconstructor\b|__proto__|\bprototype\b/, 'prototype access'],
  [/\bfetch\b|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b/, 'network'],
  [
    /\bDeno\b|\bBun\b|\bWorker\b|\bSharedArrayBuffer\b|\bAtomics\b/,
    'host runtime',
  ],
  [/\bMath\.random\b|\bcrypto\b/, 'randomness'],
  [
    /\bDate\b|\bperformance\b|\bsetTimeout\b|\bsetInterval\b|\bsetImmediate\b|\bqueueMicrotask\b/,
    'clock or timer',
  ],
  [/['"`]node:|\bBuffer\b/, 'Node API'],
];
/** The harness briefs' agent-visible exclusions beyond the culture scope's own list. */
const EXTRA_EXCLUDED = /stor(y|ies)|myth|legend|tradition|history/i;
const IMPORT =
  /\b(?:import|export)\b[^'"`;]*?\bfrom\s*(['"`])([^'"`]+)\1|\bimport\s*(['"`])([^'"`]+)\3/g;

/**
 * Split source into code without comments (strings kept, for import specifiers) and bare code
 * (string and template text blanked, but template `${...}` expressions kept as code).
 */
export function codeViews(text: string): { code: string; bare: string } {
  let code = '',
    bare = '';
  const stack: ('code' | 'template')[] = ['code'];
  let braces: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? '',
      next = text[i + 1] ?? '';
    const mode = stack.at(-1);
    if (mode === 'template') {
      if (c === '\\') {
        code += c + next;
        bare += '  ';
        i++;
      } else if (c === '`') {
        stack.pop();
        code += c;
        bare += c;
      } else if (c === '$' && next === '{') {
        stack.push('code');
        braces.push(0);
        code += '${';
        bare += '${';
        i++;
      } else {
        code += c;
        bare += c === '\n' ? c : ' ';
      }
      continue;
    }
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      code += '\n';
      bare += '\n';
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
      code += ' ';
      bare += ' ';
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== '\n')
        j += text[j] === '\\' ? 2 : 1;
      code += text.slice(i, j + 1);
      bare += `${c}${' '.repeat(Math.max(0, j - i - 1))}${c}`;
      i = j;
      continue;
    }
    if (c === '`') {
      stack.push('template');
      code += c;
      bare += c;
      continue;
    }
    if (c === '{') braces[braces.length - 1] = (braces.at(-1) ?? 0) + 1;
    if (c === '}') {
      if (stack.length > 1 && (braces.at(-1) ?? 0) === 0) {
        stack.pop();
        braces = braces.slice(0, -1);
        code += c;
        bare += c;
        continue;
      }
      braces[braces.length - 1] = (braces.at(-1) ?? 0) - 1;
    }
    code += c;
    bare += c;
  }
  return { code, bare };
}

export function staticIssues(files: Record<string, string>): string[] {
  const issues: string[] = [];
  const names = Object.keys(files);
  if (!names.includes('package.ts')) issues.push('work/package.ts is missing.');
  if (!names.some((n) => n.endsWith('.test.ts')))
    issues.push('No test file: write at least work/package.test.ts.');
  for (const [name, text] of Object.entries(files)) {
    const test = name.endsWith('.test.ts');
    const { code, bare } = codeViews(text);
    for (const match of code.matchAll(IMPORT)) {
      const spec = match[2] ?? match[4] ?? '';
      const local = /^\.\/([a-z][a-z0-9-]{0,60}(?:\.test)?)\.js$/.exec(spec);
      const allowed =
        spec === '@self-evolving-world/world-core' ||
        (test && (spec === 'vitest' || spec === '../fixture/world.js')) ||
        (local?.[1] !== undefined && names.includes(`${local[1]}.ts`));
      if (!allowed)
        issues.push(`work/${name}: import of "${spec}" is not allowed.`);
    }
    for (const [pattern, label] of BANNED)
      if (pattern.test(bare))
        issues.push(`work/${name}: ${label} is not allowed.`);
  }
  return issues;
}

const trim = (text: string, limit = 4000) =>
  text.length <= limit ? text : `...${text.slice(-limit)}`;
function run(
  command: string,
  args: string[],
  cwd: string,
  env: Record<string, string> = {},
) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: CHECK_STEP_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: 16_000_000,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      TMPDIR: process.env.TMPDIR ?? '/tmp',
      NO_COLOR: '1',
      FORCE_COLOR: '0',
      ...env,
    },
  });
  return {
    ok: result.status === 0,
    output: trim(
      `${result.stdout}${result.stderr}${result.error ? `\n${result.error.message}` : ''}${result.signal ? `\nKilled: ${result.signal} (time limit ${String(CHECK_STEP_TIMEOUT_MS / 1000)} s).` : ''}`,
    ),
  };
}

/** Validate a package module against the world: exports, scope, assignments, text rules,
 * registry composition and installation. */
export function packageIssues(
  module: Record<string, unknown>,
  handoff: DeveloperHandoffFile,
  world: V7World,
  earlier: readonly V7Package[],
): string[] {
  const pkg = module.PACKAGE as V7Package | undefined;
  const assignments = module.ASSIGNMENTS as Record<string, unknown> | undefined;
  const review = module.REVIEW;
  if (!pkg || typeof pkg !== 'object')
    return ['package.ts must export PACKAGE.'];
  const issues: string[] = [];
  if (typeof review !== 'string' || review.trim().length < 40)
    issues.push('package.ts must export REVIEW, at least 40 characters.');
  if (!assignments || typeof assignments !== 'object')
    issues.push(
      'package.ts must export ASSIGNMENTS (requester id to ability id).',
    );
  if (pkg.scope !== handoff.scope)
    issues.push(`PACKAGE.scope must be "${handoff.scope}".`);
  if (pkg.version !== 1) issues.push('PACKAGE.version must be 1.');
  const id: unknown = pkg.id;
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,60}$/.test(id))
    issues.push('PACKAGE.id must be kebab-case.');
  if (!Array.isArray(pkg.abilities) || !pkg.abilities.length)
    issues.push('PACKAGE.abilities must list at least one ability.');
  if (!Array.isArray(pkg.visualComponents) || pkg.visualComponents.length)
    issues.push('PACKAGE.visualComponents must be [].');
  if (issues.length) return issues;
  const visible = JSON.stringify({
    abilities: pkg.abilities,
    events: pkg.events ?? [],
    satisfaction: pkg.satisfaction.map((r) => r.name),
  });
  if (CULTURE_EXCLUDED_WORDS.test(visible) || EXTRA_EXCLUDED.test(visible))
    issues.push(
      'Ability text, event names and satisfaction names must not contain the excluded vocabulary (culture, belief, religion, ritual, social, story, myth, legend, tradition, history).',
    );
  const tooLong = abilityTextIssue(world, pkg.abilities);
  if (tooLong) issues.push(tooLong);
  const key = `${pkg.id}@${String(pkg.version)}`;
  try {
    const registry = v7Registry([...runRegistry(world, earlier).packages, pkg]);
    const installed = v7Install(world, registry, key);
    const again = v7Install(world, registry, key);
    if (v7Signature(installed) !== v7Signature(again))
      issues.push('Installing the package twice gives different worlds.');
  } catch (error) {
    issues.push(
      `Installing ${key} into the current world failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const develop = handoff.reviews.filter((r) => r.decision === 'develop');
  for (const reviewed of develop) {
    const ability = assignments?.[reviewed.actor];
    const found = pkg.abilities.find((a) => a.id === ability);
    if (typeof ability !== 'string' || !found)
      issues.push(
        `ASSIGNMENTS must map requester "${reviewed.actor}" to an ability of this package.`,
      );
    else if (found.learning !== reviewed.learning)
      issues.push(
        `Ability ${found.id} must keep the reviewed learning duration ${String(reviewed.learning)} for ${reviewed.actor}.`,
      );
  }
  return issues;
}

export interface CheckResult {
  key: string;
  assignments: Record<string, string>;
  review: string;
}
export async function checkHandoff(
  directory: string,
): Promise<{ ok: boolean; report: string; result: CheckResult | null }> {
  const handoff = JSON.parse(
    readFileSync(resolve(directory, 'handoff.json'), 'utf8'),
  ) as DeveloperHandoffFile;
  const work = resolve(directory, 'work');
  const files = Object.fromEntries(
    readdirSync(work)
      .filter((n) => /^[a-z][a-z0-9-]{0,60}(?:\.test)?\.ts$/.test(n))
      .map((n) => [n, readFileSync(resolve(work, n), 'utf8')]),
  );
  const steps: Step[] = [];
  let result: CheckResult | null = null;
  const issues = staticIssues(files);
  steps.push({ name: 'static', ok: !issues.length, output: issues.join('\n') });
  if (!issues.length) {
    writeFileSync(
      resolve(directory, 'tsconfig.json'),
      JSON.stringify({
        extends: resolve(ROOT, 'tsconfig.base.json'),
        compilerOptions: {
          noEmit: true,
          lib: ['ES2023'],
          types: [],
          skipLibCheck: true,
          // Correctness, not house style: generated code need not satisfy these. The world core's
          // own flags (exactOptionalPropertyTypes) stay, since its source is checked too.
          noUnusedLocals: false,
          noUnusedParameters: false,
          noUncheckedIndexedAccess: false,
          paths: { '@self-evolving-world/world-core': [CORE] },
        },
        include: ['work/*.ts', 'fixture/*.ts'],
      }),
    );
    const tsc = run(
      resolve(ROOT, 'node_modules/.bin/tsc'),
      ['-p', resolve(directory, 'tsconfig.json')],
      directory,
    );
    steps.push({ name: 'typecheck', ...tsc });
    if (tsc.ok) {
      const tests = run(
        resolve(ROOT, 'node_modules/.bin/vitest'),
        [
          'run',
          '--config',
          resolve(ROOT, 'scripts/world-developer.vitest.config.ts'),
        ],
        ROOT,
        { SEW_DEVELOPER_DIR: directory },
      );
      steps.push({ name: 'tests', ...tests });
      if (tests.ok) {
        const world = JSON.parse(
          readFileSync(resolve(directory, 'world.json'), 'utf8'),
        ) as V7World;
        let found: string[];
        try {
          const module = (await import(
            pathToFileURL(resolve(work, 'package.ts')).href
          )) as Record<string, unknown>;
          found = packageIssues(
            module,
            handoff,
            world,
            await loadRunPackages(handoff.runDir),
          );
          const pkg = module.PACKAGE as V7Package;
          const assigned = module.ASSIGNMENTS as Record<string, string>;
          if (!found.length)
            result = {
              key: `${pkg.id}@${String(pkg.version)}`,
              assignments: Object.fromEntries(
                handoff.reviews
                  .filter((r) => r.decision === 'develop')
                  .map((r) => [r.actor, String(assigned[r.actor])]),
              ),
              review: String(module.REVIEW),
            };
        } catch (error) {
          found = [
            `package.ts could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
          ];
        }
        steps.push({
          name: 'package',
          ok: !found.length,
          output: found.join('\n'),
        });
      }
    }
  }
  const ok = steps.length === 4 && steps.every((s) => s.ok);
  const report = [
    `Validation ${ok ? 'PASSED' : 'FAILED'}.`,
    ...steps.map(
      (s) =>
        `[${s.ok ? 'pass' : 'FAIL'}] ${s.name}${s.output.trim() ? `\n${s.output.trim()}` : ''}`,
    ),
    ...(steps.length < 4
      ? ['Later steps did not run because an earlier step failed.']
      : []),
  ].join('\n');
  return { ok, report, result: ok ? result : null };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const directory = process.argv[2];
  if (!directory) {
    console.error(
      'Usage: tsx scripts/world-developer-check.ts <handoff directory>',
    );
    process.exitCode = 2;
  } else {
    const checked = await checkHandoff(resolve(directory));
    console.log(checked.report);
    if (checked.result) console.log(`RESULT ${JSON.stringify(checked.result)}`);
    process.exitCode = checked.ok ? 0 : 1;
  }
}
