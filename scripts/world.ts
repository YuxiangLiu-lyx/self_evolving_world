import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildPages, startLauncherServer } from './world-server.js';
import { runPaths } from './world-run.js';

/**
 * `pnpm world [-- --port N] [--no-build]`: build the launcher page (and the observatory when it
 * is missing), then serve the local launcher on 127.0.0.1. Ctrl+C asks a running run to stop at
 * its next round boundary; Resume continues it later.
 */
const args = process.argv.slice(2).filter((a) => a !== '--');
const portAt = args.indexOf('--port');
const port = portAt >= 0 ? Number(args[portAt + 1]) : 4190;
if (!Number.isSafeInteger(port) || port < 1 || port > 65535)
  throw new Error('Usage: pnpm world [-- --port N] [--no-build]');
const root = process.cwd();
if (!args.includes('--no-build')) buildPages(root);
const server = await startLauncherServer({ root, port });
console.log(
  `Self-evolving world launcher: ${server.url} (this machine only). Ctrl+C stops the launcher.`,
);
process.on('SIGINT', () => {
  const run = server.launcher.active;
  if (run?.worker) {
    const stop = resolve(runPaths(run.dir).run, 'stop');
    if (!existsSync(stop)) writeFileSync(stop, `${new Date().toISOString()}\n`);
    console.log(
      `Asked ${run.id} to stop at its next round boundary; resume it from the page.`,
    );
  }
  void server.close().then(() => process.exit(0));
});
