import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * A submission ZIP small enough to share: every tracked source, document, report,
 * analysis and label file, the result and configuration files of every archive, and
 * only the call files that the presentation documents cite. The full archive stays in
 * the repository at its tag; MANIFEST.md says what is included, what is omitted and how
 * to get and reproduce the rest. Only tracked files are read, so untracked local
 * settings and credentials can never enter the ZIP.
 */
export const REPOSITORY_URL =
  'https://github.com/YuxiangLiu-lyx/self_evolving_world';
export const SUBMISSION_NAME = 'self-evolving-world';
export const SUBMISSION_DIRECTORY = 'dist/submission';
/** Large raw archive folders that stay in the repository; every other file of an
 * archive is included. `calls/` keeps the cited call files. */
export const OMITTED_ARCHIVE_FOLDERS: Readonly<Record<string, string>> = {
  calls: 'all but the cited call files',
  replay: 'replay segments',
  checkpoints: 'resumable checkpoints',
  windows: 'preserved earlier observation windows',
  sources: 'retained runtime source snapshots',
  'technical-pauses': 'technical pause evidence',
};
/** Root README.md is written by the team; local or secret files never ship. */
const EXCLUDED: { pattern: RegExp; reason: string }[] = [
  { pattern: /^README\.md$/, reason: 'written separately by the team' },
  {
    pattern:
      /(^|\/)(\.env(\..*)?|.*\.pem|.*\.key|id_(rsa|ed25519).*|.*credentials.*\.json|.*session\.json|settings\.local\.json)$/i,
    reason: 'credential or local configuration',
  },
];
const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /"(access|refresh|id)_token"\s*:\s*"[^"]{20,}"/,
  /\bBearer\s+(?!\[)[A-Za-z0-9._~+/-]{30,}/,
];

export interface ArchiveSummary {
  run: string;
  included: { files: number; bytes: number };
  citedCalls: string[];
  omitted: Record<string, { files: number; bytes: number }>;
}
export interface SubmissionPlan {
  files: string[];
  excluded: { path: string; reason: string }[];
  archives: ArchiveSummary[];
}

const runOf = (path: string): string | null =>
  /^experiment\/(ex[1-9]\d*)\//.exec(path)?.[1] ?? null;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/**
 * Call files cited by the presentation documents (reports, highlights, summary, human
 * check list, labels and bookmarks): explicit `experiment/exN/calls/…` paths, the call of
 * every label entry, every bookmark call, and bare `ordinary-N` or `world-N` ids in a
 * paragraph that names their run (or in a document that names only one run).
 */
export function citedCalls(
  documents: readonly { path: string; text: string }[],
): Map<string, Set<string>> {
  const cited = new Map<string, Set<string>>();
  const add = (run: string, call: string) => {
    cited.set(run, (cited.get(run) ?? new Set()).add(call));
  };
  for (const { path, text } of documents) {
    for (const m of text.matchAll(
      /experiment\/(ex[1-9]\d*)\/calls\/((?:ordinary|world)-\d+)\.json/g,
    ))
      add(m[1] ?? '', m[2] ?? '');
    const label =
      /^docs\/presentation\/labels\/(ex[1-9]\d*)-[^/]+\/(verification|positives)\.json$/.exec(
        path,
      );
    if (label) {
      const data = object(JSON.parse(text) as unknown);
      const list = (value: unknown): unknown[] =>
        Array.isArray(value) ? (value as unknown[]) : [];
      const items = [...list(data.entries), ...list(data.items)];
      for (const item of items) {
        const call = object(item).call;
        if (typeof call === 'string') add(label[1] ?? '', call);
      }
      continue;
    }
    if (path === 'docs/presentation/bookmarks.json') {
      const data = object(JSON.parse(text) as unknown);
      for (const b of Array.isArray(data.bookmarks) ? data.bookmarks : []) {
        const record = object(b);
        const run = record.experiment;
        if (typeof run !== 'string' || !Array.isArray(record.calls)) continue;
        for (const call of record.calls)
          if (typeof call === 'string') add(run, call);
      }
      continue;
    }
    if (!path.endsWith('.md')) continue;
    const documentRuns = new Set(text.match(/\bex[1-9]\d*\b/g) ?? []);
    for (const paragraph of text.split(/\n\s*\n/)) {
      const ids = paragraph.match(/\b(?:ordinary|world)-\d+\b/g);
      if (!ids) continue;
      const own = new Set(paragraph.match(/\bex[1-9]\d*\b/g) ?? []);
      const runs = own.size
        ? own
        : documentRuns.size === 1
          ? documentRuns
          : new Set<string>();
      for (const run of runs) for (const id of ids) add(run, id);
    }
  }
  return cited;
}

/** Which tracked files go into the ZIP, and why each other one stays out. */
export function submissionPlan(
  tracked: readonly string[],
  cited: Map<string, Set<string>>,
  size: (path: string) => number,
): SubmissionPlan {
  const files: string[] = [];
  const excluded: SubmissionPlan['excluded'] = [];
  const archives = new Map<string, ArchiveSummary>();
  const summary = (run: string): ArchiveSummary => {
    let s = archives.get(run);
    if (!s) {
      s = {
        run,
        included: { files: 0, bytes: 0 },
        citedCalls: [],
        omitted: {},
      };
      archives.set(run, s);
    }
    return s;
  };
  for (const path of tracked) {
    const rule = EXCLUDED.find((r) => r.pattern.test(path));
    if (rule) {
      excluded.push({ path, reason: rule.reason });
      continue;
    }
    const run = runOf(path);
    if (!run) {
      files.push(path);
      continue;
    }
    const rest = path.slice(`experiment/${run}/`.length).split('/');
    const folder = rest.length > 1 ? (rest[0] ?? '') : '';
    const s = summary(run);
    const call =
      folder === 'calls' ? (rest[1] ?? '').replace(/\.json$/, '') : '';
    const keep =
      !Object.hasOwn(OMITTED_ARCHIVE_FOLDERS, folder) ||
      (folder === 'calls' && rest.length === 2 && !!cited.get(run)?.has(call));
    if (keep) {
      files.push(path);
      s.included.files += 1;
      s.included.bytes += size(path);
      if (folder === 'calls') s.citedCalls.push(call);
    } else {
      const o = (s.omitted[folder] ??= { files: 0, bytes: 0 });
      o.files += 1;
      o.bytes += size(path);
    }
  }
  const number = (id: string) => Number(id.replace(/\D/g, ''));
  const kind = (id: string) => id.split('-')[0] ?? '';
  for (const s of archives.values())
    s.citedCalls.sort(
      (a, b) => kind(a).localeCompare(kind(b)) || number(a) - number(b),
    );
  return {
    files,
    excluded,
    archives: [...archives.values()].sort(
      (a, b) => number(a.run) - number(b.run),
    ),
  };
}

/** Paths of included text files that look like they hold a credential. */
export function secretFindings(
  files: readonly string[],
  read: (path: string) => string | null,
): string[] {
  return files.filter((path) => {
    const text = read(path);
    return text !== null && SECRET_PATTERNS.some((p) => p.test(text));
  });
}

const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

export function manifest(context: {
  plan: SubmissionPlan;
  commit: string;
  pushed: boolean;
  tag: string | null;
  archivesMatchTag: boolean;
  createdAt: string;
  totalBytes: number;
}): string {
  const { plan, commit, tag } = context;
  const areas = new Map<string, number>();
  for (const f of plan.files)
    if (!runOf(f)) {
      const area = f.includes('/')
        ? `${f.split('/')[0] ?? ''}/`
        : '(root files)';
      areas.set(area, (areas.get(area) ?? 0) + 1);
    }
  const lines = [
    '# Submission manifest',
    '',
    `Built ${context.createdAt} from commit \`${commit}\` of ${REPOSITORY_URL}.${context.pushed ? '' : ' This commit was not yet on GitHub when the ZIP was built; if the commit link below does not open, use the tag.'}`,
    tag
      ? `The latest tag is \`${tag}\`. ${context.archivesMatchTag ? `Every archive file under \`experiment/ex*/\` is identical at that tag and at this commit.` : `Some archive files differ between that tag and this commit; use the commit link below for this exact snapshot.`}`
      : 'The repository has no tag; use the commit link below.',
    '',
    '## Getting the complete archive',
    '',
    'This ZIP leaves out most raw archive files to stay small. The complete repository, with every archive file, is at:',
    '',
    `- this snapshot: ${REPOSITORY_URL}/tree/${commit}`,
    ...(tag
      ? [
          `- the tag: ${REPOSITORY_URL}/tree/${tag} (archives: ${REPOSITORY_URL}/tree/${tag}/experiment)`,
        ]
      : []),
    '',
    'To reproduce the checks and the viewer (Node 24.22.2 and pnpm 10.34.9, see `.node-version` and `package.json`):',
    '',
    '```sh',
    `git clone ${REPOSITORY_URL}.git`,
    'cd self_evolving_world',
    `git checkout ${commit}`,
    'pnpm install --frozen-lockfile',
    'pnpm exec playwright install chromium',
    'pnpm build',
    'pnpm experiment:check   # integrity of every archive, without model calls',
    'pnpm validate:audit     # every check, including full archive replays and browser tests',
    'pnpm demo:build         # offline viewer in dist/demo; start with node dist/demo/serve.mjs',
    '```',
    '',
    ...(tag
      ? [
          `\`git checkout ${tag}\` gives the same archives with the code of that tag.`,
          '',
        ]
      : []),
    'No step calls a model: replays reconstruct the recorded worlds from the retained actions and decisions. The walkthrough is `docs/presentation/demo-script.md`.',
    '',
    '## Included',
    '',
    `${String(plan.files.length)} files, ${mb(context.totalBytes)} before compression, plus this manifest and \`TEAM.txt\` (to fill in).`,
    '',
    '- All tracked source code, tests, configuration, documentation, reports, analyses (`experiment/analyses/`), presentation material and label results (`docs/presentation/labels/`).',
    '- For every archive `experiment/exN/`: every file outside the large raw folders listed under "Omitted", that is its manifest, configuration, results, report, execution summary, replay index, screenshots and charts, development declarations and validation logs, and stage notes.',
    '- The call files of `experiment/exN/calls/` that the presentation documents cite: reports, highlights, summary, human check list, label entries and bookmarks.',
    '',
    '| Area | Files |',
    '| --- | --- |',
    ...[...areas].sort().map(([a, n]) => `| \`${a}\` | ${String(n)} |`),
    '',
    '## Archives',
    '',
    '| Run | Included files | Included size | Cited calls | Omitted (files, size) |',
    '| --- | --- | --- | --- | --- |',
    ...plan.archives.map(
      (a) =>
        `| ${a.run} | ${String(a.included.files)} | ${mb(a.included.bytes)} | ${String(a.citedCalls.length)} | ${
          Object.entries(a.omitted)
            .sort()
            .map(
              ([folder, o]) =>
                `${folder || '(other)'}/: ${String(o.files)}, ${mb(o.bytes)}`,
            )
            .join('; ') || 'nothing'
        } |`,
    ),
    '',
    '### Cited call files',
    '',
    ...plan.archives
      .filter((a) => a.citedCalls.length)
      .map((a) => `- ${a.run}: ${a.citedCalls.join(', ')}`),
    '',
    '## Omitted',
    '',
    `- Archive folders, kept in the repository at the links above: ${Object.entries(
      OMITTED_ARCHIVE_FOLDERS,
    )
      .map(([folder, what]) => `\`${folder}/\` (${what})`)
      .join(', ')}.`,
    ...plan.excluded.map((e) => `- \`${e.path}\`: ${e.reason}.`),
    '- Everything that is not tracked by git: dependencies (`node_modules/`), builds (`dist/`), local validation output (`validation-results/`), local settings and credentials.',
    '',
    'Without the replay segments, the viewer and `pnpm experiment:check` need the full repository; the included files are enough to read the results, reports, analyses, labels and every cited decision.',
    '',
  ];
  return lines.join('\n');
}

export const TEAM_TEMPLATE = `Team members
============

Fill in one line per member.

Name:                                   UID:
Name:                                   UID:
Name:                                   UID:
Name:                                   UID:
`;

function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

/** Builds the ZIP and returns its path and size in bytes. */
export function buildSubmission(
  root: string,
  out = resolve(root, SUBMISSION_DIRECTORY),
  options: { allowDirty?: boolean; createdAt?: string } = {},
): { zip: string; bytes: number; plan: SubmissionPlan; pushed: boolean } {
  if (spawnSync('zip', ['-v'], { stdio: 'ignore' }).status !== 0)
    throw new Error('The zip command is required.');
  const dirty = git(root, 'status', '--porcelain', '--untracked-files=no');
  if (dirty && !options.allowDirty)
    throw new Error(
      'Tracked files have uncommitted changes; commit them or pass --allow-dirty.',
    );
  const tracked = git(root, 'ls-files', '-z')
    .split('\0')
    .filter((p) => p && existsSync(join(root, p)));
  const documents = tracked
    .filter((p) => p.startsWith('docs/presentation/') && /\.(md|json)$/.test(p))
    .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const size = (p: string) => statSync(join(root, p)).size;
  const plan = submissionPlan(tracked, citedCalls(documents), size);
  const secrets = secretFindings(plan.files, (p) => {
    if (!/\.(md|json|ts|js|mjs|cjs|txt|yml|yaml|html|css|svg|jsonc)$/.test(p))
      return null;
    return readFileSync(join(root, p), 'utf8');
  });
  if (secrets.length)
    throw new Error(
      `Possible credentials in ${secrets.join(', ')}; nothing was written.`,
    );
  const commit = git(root, 'rev-parse', 'HEAD');
  const tags = git(root, 'tag', '--sort=-creatordate')
    .split('\n')
    .filter(Boolean);
  const tag = tags[0] ?? null;
  const pushed =
    git(root, 'branch', '-r', '--contains', commit).trim().length > 0;
  const archivesMatchTag =
    !!tag &&
    spawnSync('git', ['diff', '--quiet', tag, commit, '--', 'experiment/ex*'], {
      cwd: root,
    }).status === 0;
  const totalBytes = plan.files.reduce((n, p) => n + size(p), 0);
  rmSync(out, { recursive: true, force: true });
  const stage = join(out, SUBMISSION_NAME);
  for (const p of plan.files) {
    mkdirSync(dirname(join(stage, p)), { recursive: true });
    copyFileSync(join(root, p), join(stage, p));
  }
  writeFileSync(
    join(stage, 'MANIFEST.md'),
    manifest({
      plan,
      commit,
      pushed,
      tag,
      archivesMatchTag,
      createdAt: options.createdAt ?? new Date().toISOString().slice(0, 10),
      totalBytes,
    }),
  );
  writeFileSync(join(stage, 'TEAM.txt'), TEAM_TEMPLATE);
  const zip = join(out, `${SUBMISSION_NAME}-submission.zip`);
  const result = spawnSync('zip', ['-q', '-r', '-X', zip, SUBMISSION_NAME], {
    cwd: out,
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('zip failed.');
  rmSync(stage, { recursive: true, force: true });
  return { zip, bytes: statSync(zip).size, plan, pushed };
}

function main(): void {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const at = args.indexOf('--out');
  const root = process.cwd();
  const { zip, bytes, plan, pushed } = buildSubmission(
    root,
    at >= 0 ? resolve(args[at + 1] ?? SUBMISSION_DIRECTORY) : undefined,
    { allowDirty: args.includes('--allow-dirty') },
  );
  const calls = plan.archives.reduce((n, a) => n + a.citedCalls.length, 0);
  if (!pushed)
    console.warn(
      'Warning: HEAD is not on GitHub yet; the manifest points readers to the tag.',
    );
  console.log(
    `${zip}\n${String(plan.files.length + 2)} files (${String(calls)} cited call files) · ZIP size ${(bytes / 1e6).toFixed(1)} MB (${String(bytes)} bytes)`,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
