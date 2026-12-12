import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  buildSubmission,
  citedCalls,
  secretFindings,
  submissionPlan,
  teamIssues,
} from './submission-build.js';

const cleanup: string[] = [];
afterEach(() => {
  for (const path of cleanup.splice(0))
    rmSync(path, { recursive: true, force: true });
});
const sorted = (cited: Map<string, Set<string>>) =>
  Object.fromEntries(
    [...cited].map(([run, calls]) => [run, [...calls].sort()]),
  );

it('collects the calls that presentation documents cite', () => {
  const cited = citedCalls([
    {
      path: 'docs/presentation/highlights.md',
      text: 'See `experiment/ex16/calls/ordinary-508.json`.\n\nIn ex24, Moss (`ordinary-129`) and Kai (`ordinary-137`).\n\nA line with world-9 but no run.',
    },
    {
      path: 'docs/presentation/run-report-d-villages.md',
      text: 'Only ex26 here.\n\nKai to Wren (`ordinary-276`).',
    },
    {
      path: 'docs/presentation/labels/ex25-121-220/verification.json',
      text: JSON.stringify({ entries: [{ item: 'u1', call: 'ordinary-143' }] }),
    },
    {
      path: 'docs/presentation/bookmarks.json',
      text: JSON.stringify({
        bookmarks: [{ experiment: 'ex20', calls: ['ordinary-50'] }],
      }),
    },
  ]);
  expect(sorted(cited)).toEqual({
    ex16: ['ordinary-508'],
    ex20: ['ordinary-50'],
    ex24: ['ordinary-129', 'ordinary-137'],
    ex25: ['ordinary-143'],
    ex26: ['ordinary-276'],
  });
});

it('keeps selected evidence runs complete and omits uncited raw files elsewhere', () => {
  const tracked = [
    'README.md',
    'docs/presentation/ex9/README.md',
    'apps/viewer/src/main.ts',
    '.env.local',
    'config/settings.local.json',
    'experiment/README.md',
    'experiment/analyses/ex24/pr-44-b-goal-pairs.json',
    'experiment/ex24/manifest.json',
    'experiment/ex24/results.json',
    'experiment/ex24/development/development-1-declaration.json',
    'experiment/ex7/delivery/corrections.json',
    'experiment/ex24/calls/ordinary-129.json',
    'experiment/ex24/calls/ordinary-130.json',
    'experiment/ex24/replay/execution-000000-000080.json',
    'experiment/ex24/sources/runtime.json',
    'experiment/ex8/replay/segment.json',
    'experiment/ex8/calls/ordinary-1.json',
  ];
  const plan = submissionPlan(
    tracked,
    new Map([['ex24', new Set(['ordinary-129'])]]),
    () => 10,
  );
  expect(plan.files).toEqual([
    'docs/presentation/ex9/README.md',
    'apps/viewer/src/main.ts',
    'experiment/README.md',
    'experiment/analyses/ex24/pr-44-b-goal-pairs.json',
    'experiment/ex24/manifest.json',
    'experiment/ex24/results.json',
    'experiment/ex24/development/development-1-declaration.json',
    'experiment/ex7/delivery/corrections.json',
    'experiment/ex24/calls/ordinary-129.json',
    'experiment/ex24/calls/ordinary-130.json',
    'experiment/ex24/replay/execution-000000-000080.json',
  ]);
  expect(plan.excluded.map((e) => e.path)).toEqual([
    'README.md',
    '.env.local',
    'config/settings.local.json',
  ]);
  const ex24 = plan.archives.find((a) => a.run === 'ex24');
  expect(ex24?.citedCalls).toEqual(['ordinary-129']);
  expect(ex24?.omitted).toEqual({
    sources: { files: 1, bytes: 10 },
  });
  expect(plan.archives.find((a) => a.run === 'ex8')?.omitted).toEqual({
    calls: { files: 1, bytes: 10 },
    replay: { files: 1, bytes: 10 },
  });
});

it('rejects missing, partial, placeholder and duplicate team entries', () => {
  expect(teamIssues('')).not.toEqual([]);
  expect(teamIssues('Name: Fixture Person  UID:')).not.toEqual([]);
  expect(teamIssues('Name: [pending]  UID: U00000001')).not.toEqual([]);
  expect(
    teamIssues(
      'Name: Fixture One  UID: U00000001\nName: Fixture Two  UID: U00000001',
    ),
  ).not.toEqual([]);
  // Synthetic test identity; Unicode names remain supported.
  expect(teamIssues('Name: \u6d4b\u8bd5 Fixture  UID: U00000001')).toEqual([]);
});

it('flags files that look like they hold a credential, but not redacted ones', () => {
  const texts: Record<string, string> = {
    'a.json': '{"authorization":"Bearer [redacted]"}',
    'b.ts': `const key = 'sk-${'a'.repeat(32)}';`,
    // Built at run time so that this test file itself never matches the check.
    'c.txt': `${'-'.repeat(5)}BEGIN OPENSSH PRIVATE KEY${'-'.repeat(5)}`,
    'd.png': 'binary',
  };
  expect(
    secretFindings(Object.keys(texts), (p) =>
      p.endsWith('.png') ? null : (texts[p] ?? null),
    ),
  ).toEqual(['b.ts', 'c.txt']);
});

it('builds a ZIP of tracked files with a manifest and a team placeholder', () => {
  const root = mkdtempSync(join(tmpdir(), 'submission-'));
  cleanup.push(root);
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write('README.md', '# Team readme\n');
  write('package.json', '{}\n');
  write('docs/presentation/highlights.md', 'In ex1, `ordinary-1`.\n');
  write('experiment/ex1/manifest.json', '{}\n');
  write('experiment/ex1/calls/ordinary-1.json', '{}\n');
  write('experiment/ex1/calls/ordinary-2.json', '{}\n');
  write('experiment/ex1/replay/segment.json', '{}\n');
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-q',
    '-m',
    'fixture',
  );
  expect(() => buildSubmission(root, join(root, 'out'))).toThrow(
    'not on origin',
  );
  const remote = mkdtempSync(join(tmpdir(), 'submission-remote-'));
  cleanup.push(remote);
  execFileSync('git', ['init', '--bare', '-q', remote]);
  git('remote', 'add', 'origin', remote);
  git('push', '-q', 'origin', 'HEAD');
  write('.env', 'TOKEN=untracked\n');
  const out = join(root, 'out');
  const {
    zip,
    bytes,
    teamIssues: issues,
  } = buildSubmission(root, out, {
    createdAt: '2026-11-30',
  });
  expect(bytes).toBeGreaterThan(0);
  expect(zip).toContain('candidate-pending-team.zip');
  expect(issues).not.toEqual([]);
  const listed = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter((p) => !p.endsWith('/'))
    .sort();
  expect(listed).toEqual([
    'self-evolving-world/FILES.sha256',
    'self-evolving-world/MANIFEST.md',
    'self-evolving-world/TEAM.txt',
    'self-evolving-world/docs/presentation/highlights.md',
    'self-evolving-world/experiment/ex1/calls/ordinary-1.json',
    'self-evolving-world/experiment/ex1/manifest.json',
    'self-evolving-world/package.json',
  ]);
  const manifest = execFileSync(
    'unzip',
    ['-p', zip, 'self-evolving-world/MANIFEST.md'],
    { encoding: 'utf8' },
  );
  expect(manifest).toContain('- ex1: ordinary-1');
  expect(manifest).toContain('`README.md`: written separately by the team.');
  expect(manifest).toContain('CANDIDATE');
  expect(manifest).toContain('not a complete offline viewer build');
  expect(manifest).toContain(git('rev-parse', 'HEAD').toString().trim());
  // A real extraction verifies checksums as documented.
  const extracted = join(root, 'extracted');
  execFileSync('unzip', ['-q', zip, '-d', extracted]);
  execFileSync('shasum', ['-a', '256', '-c', 'FILES.sha256'], {
    cwd: join(extracted, 'self-evolving-world'),
    stdio: 'pipe',
  });
  const team = 'Team members\nName: Fixture Person  UID: U00000001\n';
  write('TEAM.txt', team);
  expect(() => buildSubmission(root, out)).toThrow('TEAM.txt is untracked');
  git('add', 'TEAM.txt');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'team fixture',
  );
  git('push', '-q', 'origin', 'HEAD');
  const complete = buildSubmission(root, out);
  expect(complete.zip).toContain('-submission.zip');
  expect(complete.teamIssues).toEqual([]);
  expect(
    execFileSync(
      'unzip',
      ['-p', complete.zip, 'self-evolving-world/TEAM.txt'],
      { encoding: 'utf8' },
    ),
  ).toBe(team);
  // Uncommitted changes to tracked files always stop the build.
  write('package.json', '{"changed":true}\n');
  expect(() => buildSubmission(root, out)).toThrow('uncommitted changes');
});
