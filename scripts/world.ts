import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildPages,
  DEFAULT_PORT,
  startLauncherServer,
} from './world-server.js';
import { runPaths } from './world-run.js';

/**
 * `pnpm world [-- --port N] [--no-build] [--start settings.json]`: build the launcher page (and
 * the observatory when it is missing), then serve the local launcher on 127.0.0.1. `--start`
 * starts a run with saved settings (keys from environment variables), as the page's Start does.
 * Ctrl+C asks a running run to stop at its next round boundary; Resume continues it later.
 */
const USAGE = `Usage: pnpm world [-- --port N] [--no-build] [--start settings.json]\nThe page is served on 127.0.0.1, port ${String(DEFAULT_PORT)} unless --port is given.`;
const args = process.argv.slice(2).filter((a) => a !== '--');
const option = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const port = Number(option('--port') ?? DEFAULT_PORT);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535)
  throw new Error(USAGE);
const startFile = option('--start');
if (args.includes('--start') && !startFile) throw new Error(USAGE);
const root = process.cwd();
if (!args.includes('--no-build')) buildPages(root);
const server = await startLauncherServer({ root, port });
console.log(
  `Self-evolving world launcher: ${server.url} (this machine only). Ctrl+C stops the launcher.`,
);
if (startFile) {
  try {
    const id = server.launcher.startFile(startFile);
    console.log(
      `Started ${id} from ${startFile}: open ${server.url} to watch it; files in runs/${id}/.`,
    );
  } catch (error) {
    console.error(
      `${error instanceof Error ? error.message : String(error)}\nThe page at ${server.url} shows the same reason. Fix it, then press Start there or run the command again.`,
    );
  }
}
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
