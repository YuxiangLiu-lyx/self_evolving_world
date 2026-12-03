import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  continuousRegistry,
  v7Registry,
} from '@self-evolving-world/world-core';
import type {
  V7Package,
  V7Registry,
  V7World,
} from '@self-evolving-world/world-core';

/**
 * The capability registry of one local run, `runs/<run>/registry/`. A package enters it only
 * after its handoff passed validation; each entry records the sha256 of every file, and a
 * package is loaded only when its files still match. The repository's own packages and the
 * world core are never modified.
 */
export interface RegistryEntry {
  key: string;
  attempt: string;
  directory: string;
  files: Record<string, string>;
  registeredAt: string;
}
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');
export const registryDir = (runDir: string) => resolve(runDir, 'registry');
const indexPath = (runDir: string) =>
  resolve(registryDir(runDir), 'index.json');

export function registryEntries(runDir: string): RegistryEntry[] {
  return existsSync(indexPath(runDir))
    ? (JSON.parse(readFileSync(indexPath(runDir), 'utf8')) as RegistryEntry[])
    : [];
}

/** Copy a validated package (its non-test files) into the run registry. */
export function registerPackage(
  runDir: string,
  key: string,
  attempt: string,
  workDir: string,
): RegistryEntry {
  if (!/^[a-z][a-z0-9-]{0,60}@[1-9]\d{0,3}$/.test(key))
    throw new Error(`Invalid package key ${key}.`);
  const entries = registryEntries(runDir);
  if (entries.some((e) => e.key === key))
    throw new Error(`${key} is already registered in this run.`);
  const directory = key.replace('@', '-v');
  const target = resolve(registryDir(runDir), directory);
  mkdirSync(target, { recursive: true });
  const files: Record<string, string> = {};
  for (const name of readdirSync(workDir).sort())
    if (/^[a-z][a-z0-9-]{0,60}\.ts$/.test(name) && !name.endsWith('.test.ts')) {
      copyFileSync(resolve(workDir, name), resolve(target, name));
      files[name] = sha256(readFileSync(resolve(target, name), 'utf8'));
    }
  if (!files['package.ts']) throw new Error('A package needs work/package.ts.');
  const entry: RegistryEntry = {
    key,
    attempt,
    directory,
    files,
    registeredAt: new Date().toISOString(),
  };
  writeFileSync(
    indexPath(runDir),
    JSON.stringify([...entries, entry], null, 1) + '\n',
  );
  return entry;
}

const loaded = new Map<string, V7Package>();
/** Load the run's registered packages in registration order, each checked against its hashes. */
export async function loadRunPackages(runDir: string): Promise<V7Package[]> {
  const out: V7Package[] = [];
  for (const entry of registryEntries(runDir)) {
    const directory = resolve(registryDir(runDir), entry.directory);
    for (const [name, hash] of Object.entries(entry.files))
      if (sha256(readFileSync(resolve(directory, name), 'utf8')) !== hash)
        throw new Error(
          `Registered package ${entry.key} was changed after validation (${name}); it is not loaded.`,
        );
    const cacheKey = `${directory}#${Object.values(entry.files).join(',')}`;
    let pkg = loaded.get(cacheKey);
    if (!pkg) {
      const module = (await import(
        pathToFileURL(resolve(directory, 'package.ts')).href
      )) as { PACKAGE?: V7Package };
      if (
        !module.PACKAGE ||
        `${module.PACKAGE.id}@${String(module.PACKAGE.version)}` !== entry.key
      )
        throw new Error(`Registered package ${entry.key} does not export it.`);
      pkg = module.PACKAGE;
      loaded.set(cacheKey, pkg);
    }
    out.push(pkg);
  }
  return out;
}

/** The registry of a run's world: the repository's registry for it plus the run's packages. */
export function runRegistry(
  world: V7World,
  packages: readonly V7Package[],
): V7Registry {
  return v7Registry([...continuousRegistry(world).packages, ...packages]);
}
