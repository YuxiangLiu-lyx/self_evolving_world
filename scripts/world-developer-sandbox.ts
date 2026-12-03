import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';

/**
 * The files a developer may read: the package contract and two existing packages (with one
 * test) as examples, by fixed virtual names. Nothing else in the repository is readable.
 */
export const READABLE: Readonly<Record<string, string>> = {
  'contract/continuous-types.ts': 'packages/world-core/src/continuous-types.ts',
  'contract/continuous-registry.ts':
    'packages/world-core/src/continuous-registry.ts',
  'examples/eat-oldest-owned-food.ts':
    'packages/world-core/src/long-ex24-food-stack-selection.ts',
  'examples/eat-oldest-owned-food.test.ts':
    'apps/simulator/test/long-ex24-food-stack-selection.test.ts',
  'examples/tend-rooted-plants.ts':
    'packages/world-core/src/long-ex26-tend-plants.ts',
};
/** Files a developer may write: flat kebab-case TypeScript files in its working directory. */
export const WORK_FILE = /^work\/([a-z][a-z0-9-]{0,60}(?:\.test)?\.ts)$/;
export const MAX_WORK_FILES = 8;
export const MAX_FILE_CHARACTERS = 200_000;
const READ_LIMIT = 60_000;

const refused = (why: string) => `Refused: ${why}`;

/**
 * The developer's only access to files. Reads are limited to `READABLE`, the handoff's fixture
 * summary and its own working copy; writes are limited to `work/` files matching `WORK_FILE`.
 * There is no shell and no network. Every refusal is returned as a tool result.
 */
export class DeveloperSandbox {
  readonly workDir: string;
  constructor(
    readonly root: string,
    readonly handoffDir: string,
  ) {
    this.workDir = resolve(handoffDir, 'work');
    mkdirSync(this.workDir, { recursive: true });
  }
  #workPath(path: string): string | null {
    const match = WORK_FILE.exec(path);
    if (!match?.[1]) return null;
    if (
      realpathSync(this.workDir) !==
      resolve(realpathSync(this.handoffDir), 'work')
    )
      return null;
    return resolve(this.workDir, match[1]);
  }
  /** The working files, by name. */
  workFiles(): Record<string, string> {
    return Object.fromEntries(
      readdirSync(this.workDir)
        .filter((name) => WORK_FILE.test(`work/${name}`))
        .filter((name) => lstatSync(resolve(this.workDir, name)).isFile())
        .sort()
        .map((name) => [
          name,
          readFileSync(resolve(this.workDir, name), 'utf8'),
        ]),
    );
  }
  list(): string {
    const lines = Object.entries(READABLE).map(
      ([name, path]) =>
        `${name} (${String(readFileSync(resolve(this.root, path), 'utf8').split('\n').length)} lines, read-only)`,
    );
    lines.push('fixture/README.md (read-only)');
    lines.push(
      'fixture/world.ts (read-only; tests import it as ../fixture/world.js)',
    );
    for (const [name, text] of Object.entries(this.workFiles()))
      lines.push(`work/${name} (${String(text.split('\n').length)} lines)`);
    return lines.join('\n');
  }
  read(path: string | null): string {
    if (!path) return refused('read_file needs a path.');
    const repoPath = READABLE[path];
    if (repoPath)
      return bounded(readFileSync(resolve(this.root, repoPath), 'utf8'));
    if (path === 'fixture/README.md')
      return readFileSync(
        resolve(this.handoffDir, 'fixture', 'README.md'),
        'utf8',
      );
    if (path === 'fixture/world.ts')
      return `${readFileSync(resolve(this.handoffDir, 'fixture', 'world.ts'), 'utf8').slice(0, 1500)}\n... (the world snapshot continues; see fixture/README.md for its contents)`;
    const file = this.#workPath(path);
    if (!file)
      return refused(
        `${path} is not readable. Readable: the contract and example files listed by list_files, fixture/README.md, fixture/world.ts and work/*.ts.`,
      );
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return refused(`${path} does not exist.`);
    if (!stat.isFile()) return refused(`${path} is not a regular file.`);
    return bounded(readFileSync(file, 'utf8'));
  }
  write(path: string | null, content: string | null): string {
    if (!path || content === null)
      return refused('write_file needs a path and content.');
    const file = this.#workPath(path);
    if (!file)
      return refused(
        `${path} is outside the working directory or not a flat kebab-case .ts name. Write only work/<name>.ts or work/<name>.test.ts.`,
      );
    if (content.length > MAX_FILE_CHARACTERS)
      return refused(
        `${path} exceeds ${String(MAX_FILE_CHARACTERS)} characters.`,
      );
    // lstat, not exists: a dangling link must not be followed.
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (stat && !stat.isFile())
      return refused(`${path} is not a regular file.`);
    if (!stat && Object.keys(this.workFiles()).length >= MAX_WORK_FILES)
      return refused(`At most ${String(MAX_WORK_FILES)} files may be written.`);
    writeFileSync(file, content);
    return `Wrote ${path} (${String(content.split('\n').length)} lines).`;
  }
}
function bounded(text: string): string {
  return text.length <= READ_LIMIT
    ? text
    : `${text.slice(0, READ_LIMIT)}\n... (truncated at ${String(READ_LIMIT)} characters of ${String(text.length)})`;
}
