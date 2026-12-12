import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
 * cited calls plus complete calls and replay segments for the main presentation runs.
 * The full archive stays at the exact commit; MANIFEST.md describes omissions and how
 * to get and reproduce the rest. Only tracked files are read, so untracked local
 * settings and credentials can never enter the ZIP.
 */
export const REPOSITORY_URL =
  'https://github.com/YuxiangLiu-lyx/self_evolving_world';
export const SUBMISSION_NAME = 'self-evolving-world';
export const SUBMISSION_DIRECTORY = 'dist/submission';
/** Rest/wait, cost, skill growth, shared stories and the final showcase. */
export const EVIDENCE_RUNS = new Set([
  'ex13',
  'ex14',
  'ex15',
  'ex16',
  'ex17',
  'ex18',
  'ex23',
  'ex24',
  'ex25',
  'ex27',
]);
/** Large raw archive folders that stay in the repository; every other file of an
 * archive is included. `calls/` keeps the cited call files. */
export const OMITTED_ARCHIVE_FOLDERS: Readonly<Record<string, string>> = {
  calls: 'uncited calls outside the selected evidence runs',
  replay: 'replay segments outside the selected evidence runs',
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
      (EVIDENCE_RUNS.has(run) && (folder === 'calls' || folder === 'replay')) ||
      (folder === 'calls' && rest.length === 2 && !!cited.get(run)?.has(call));
    if (keep) {
      files.push(path);
      s.included.files += 1;
      s.included.bytes += size(path);
      if (folder === 'calls' && cited.get(run)?.has(call))
        s.citedCalls.push(call);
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
  teamIssues: string[];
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
    context.teamIssues.length
      ? '**CANDIDATE — pending member information. Do not submit this ZIP.**'
      : '**Member entries supplied in TEAM.txt.**',
    ...context.teamIssues.map((issue) => `- ${issue}`),
    '',
    `Built ${context.createdAt} from clean, pushed commit \`${commit}\` of ${REPOSITORY_URL}.`,
    tag
      ? `The latest tag is \`${tag}\`. ${context.archivesMatchTag ? `Every archive file under \`experiment/ex*/\` is identical at that tag and at this commit.` : `Some archive files differ between that tag and this commit; use the commit link below for this exact snapshot.`}`
      : 'The repository has no tag; use the commit link below.',
    '',
    '## Using this ZIP',
    '',
    '- Open `docs/submission/evidence/talk.webm` in Chromium or a WebM player. This retained recording includes all eight talk shots, including ex27. No installation or model is needed.',
    '- Read `docs/submission/evidence-index.md` for the claim-to-evidence map, limitations, recording provenance and commands tested with the included files.',
    '- Verify extracted bytes with `shasum -a 256 -c FILES.sha256` from the top-level `self-evolving-world/` folder.',
    "- The ZIP is not a complete offline viewer build. It omits runtime source snapshots and many other archives' replay/call files. `pnpm build`, `pnpm dev`, `pnpm demo:build`, `pnpm experiment:check` and full validation require the complete checkout below. Existing repository guides describe that checkout unless the evidence index explicitly says otherwise.",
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
    'Run these commands in a separate complete checkout, not inside the ZIP (Node 24.22.2 and pnpm 10.34.9, see `.node-version` and `package.json`):',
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
          context.archivesMatchTag
            ? `\`git checkout ${tag}\` gives the same archives with the code of that tag.`
            : `The tag \`${tag}\` is not this snapshot; use the commit above.`,
          '',
        ]
      : []),
    'No step calls a model: replays reconstruct the recorded worlds from the retained actions and decisions. The walkthrough is `docs/presentation/demo-script.md`.',
    '',
    '## Included',
    '',
    `${String(plan.files.length)} tracked files, ${mb(context.totalBytes)} before compression, plus this manifest, \`FILES.sha256\` and a generated pending \`TEAM.txt\` only when no tracked team file exists.`,
    '',
    '- All tracked source code, tests, configuration, documentation, reports, analyses (`experiment/analyses/`), presentation material and label results (`docs/presentation/labels/`).',
    '- For every archive `experiment/exN/`: every file outside the large raw folders listed under "Omitted", that is its manifest, configuration, results, report, execution summary, replay index, screenshots and charts, development declarations and validation logs, and stage notes.',
    '- The call files of `experiment/exN/calls/` that the presentation documents cite: reports, highlights, summary, human check list, label entries and bookmarks.',
    `- Complete top-level \`calls/\` and \`replay/\` folders for ${[...EVIDENCE_RUNS].join(', ')}. Earlier nested windows and source snapshots remain omitted. Included segments permit the specific offline metrics in the evidence index; they do not make every viewer/build command self-contained.`,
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
        `| [${a.run}](${REPOSITORY_URL}/tree/${commit}/experiment/${a.run}) | ${String(a.included.files)} | ${mb(a.included.bytes)} | ${String(a.citedCalls.length)} | ${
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
    "For an omitted path, append it to the exact snapshot URL above. Do not substitute a moving main-branch link for this commit. The included evidence is not a claim that every historical document's references or reproduction commands are self-contained.",
    '',
  ];
  return lines.join('\n');
}

export const TEAM_TEMPLATE = `Team members
============

Status: pending-member-information
This candidate is not ready to submit.
The complete member list, each real name and each UID require confirmation.
No membership or UID is inferred from Git authors or account names.
Supply one confirmed entry per member in the format: Name: <full name>  UID: <UID>
`;

/** Structural checks only: the student must confirm the real roster. */
export function teamIssues(team: string): string[] {
  const entries = team.split(/\r?\n/).filter((line) => /^Name:/.test(line));
  const issues: string[] = [];
  if (!entries.length) issues.push('Missing confirmed member names and UIDs.');
  const seen = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const match = /^Name:\s*(.+?)\s+UID:\s*(U\d{8})\s*$/.exec(entry);
    if (
      !match ||
      /[<>[\]]|\b(pending|unknown|placeholder|todo|tbd)\b/i.test(match[1] ?? '')
    ) {
      issues.push(
        `Member ${String(index + 1)} needs a real name and a UID in U######## format.`,
      );
      continue;
    }
    const uid = match[2] ?? '';
    if (seen.has(uid))
      issues.push(`Member ${String(index + 1)} repeats a UID.`);
    seen.add(uid);
  }
  if (/pending-member-information/i.test(team) && !issues.length)
    issues.push('TEAM.txt still marks the roster as pending.');
  return issues;
}

function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

/** Builds the ZIP and returns its path and size in bytes. */
export function buildSubmission(
  root: string,
  out = resolve(root, SUBMISSION_DIRECTORY),
  options: { createdAt?: string } = {},
): {
  zip: string;
  bytes: number;
  plan: SubmissionPlan;
  pushed: boolean;
  teamIssues: string[];
} {
  if (spawnSync('zip', ['-v'], { stdio: 'ignore' }).status !== 0)
    throw new Error('The zip command is required.');
  const dirty = git(root, 'status', '--porcelain', '--untracked-files=no');
  if (dirty)
    throw new Error(
      'Tracked files have uncommitted changes; commit them before packaging.',
    );
  const tracked = git(root, 'ls-files', '-z')
    .split('\0')
    .filter((p) => p && existsSync(join(root, p)));
  if (existsSync(join(root, 'TEAM.txt')) && !tracked.includes('TEAM.txt'))
    throw new Error(
      'TEAM.txt is untracked; review and commit it before packaging.',
    );
  const team = tracked.includes('TEAM.txt')
    ? readFileSync(join(root, 'TEAM.txt'), 'utf8')
    : TEAM_TEMPLATE;
  const issues = teamIssues(team);
  const documents = tracked
    .filter((p) => p.startsWith('docs/presentation/') && /\.(md|json)$/.test(p))
    .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const size = (p: string) => statSync(join(root, p)).size;
  const plan = submissionPlan(tracked, citedCalls(documents), size);
  const secrets = secretFindings(plan.files, (p) => {
    const data = readFileSync(join(root, p));
    return data.includes(0) ? null : data.toString('utf8');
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
    git(
      root,
      'for-each-ref',
      '--format=%(refname)',
      '--contains',
      commit,
      'refs/remotes/origin/',
    ).length > 0;
  if (!pushed)
    throw new Error(
      'HEAD is not on origin; push the clean commit before packaging.',
    );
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
      teamIssues: issues,
    }),
  );
  writeFileSync(join(stage, 'TEAM.txt'), team);
  const contents = [
    ...new Set([...plan.files, 'MANIFEST.md', 'TEAM.txt']),
  ].sort();
  writeFileSync(
    join(stage, 'FILES.sha256'),
    contents
      .map(
        (path) =>
          `${createHash('sha256')
            .update(readFileSync(join(stage, path)))
            .digest('hex')}  ${path}\n`,
      )
      .join(''),
  );
  const zip = join(
    out,
    `${SUBMISSION_NAME}-${issues.length ? 'candidate-pending-team' : 'submission'}.zip`,
  );
  const result = spawnSync('zip', ['-q', '-r', '-X', zip, SUBMISSION_NAME], {
    cwd: out,
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('zip failed.');
  rmSync(stage, { recursive: true, force: true });
  return { zip, bytes: statSync(zip).size, plan, pushed, teamIssues: issues };
}

function main(): void {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const at = args.indexOf('--out');
  const root = process.cwd();
  if (args.includes('--allow-dirty'))
    throw new Error('--allow-dirty is not supported for submission packages.');
  const {
    zip,
    bytes,
    plan,
    teamIssues: issues,
  } = buildSubmission(
    root,
    at >= 0 ? resolve(args[at + 1] ?? SUBMISSION_DIRECTORY) : undefined,
  );
  const calls = plan.archives.reduce((n, a) => n + a.citedCalls.length, 0);
  if (issues.length)
    console.warn(`CANDIDATE — pending member information: ${issues.join(' ')}`);
  console.log(
    `${zip}\n${String(plan.files.length + (plan.files.includes('TEAM.txt') ? 2 : 3))} files (${String(calls)} cited call files) · ZIP size ${(bytes / 1e6).toFixed(1)} MB (${String(bytes)} bytes)`,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
