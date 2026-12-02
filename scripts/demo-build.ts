import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * An offline copy of the viewer for presentations: the production build with every
 * published archive file, a dependency-free local server and a start script. Browsers
 * block module scripts and workers on `file://`, so the pages are served from
 * 127.0.0.1 by Node; no network access is needed.
 */
export const DEMO_PORT = 4180;
/** Below `dist/`, which git, ESLint, Prettier and markdownlint already ignore. */
export const DEMO_DIRECTORY = 'dist/demo';

/** A standalone Node server for the copied site. It serves files below its root only. */
export const SERVER_SOURCE = `#!/usr/bin/env node
// Offline presentation server: serves ./site (or --root DIR) on 127.0.0.1 only.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(option('--root', join(here, 'site')));
const port = Number(option('--port', '${String(DEMO_PORT)}'));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
};
const server = createServer((request, response) => {
  let path;
  try {
    path = decodeURIComponent(new URL(request.url ?? '/', 'http://local').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  let file = normalize(join(root, path));
  if (file !== root && !file.startsWith(root + sep)) {
    response.writeHead(404).end();
    return;
  }
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    statSync(file);
  } catch {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'Content-Type': types[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  createReadStream(file).pipe(response);
});
server.listen(port, '127.0.0.1', () => {
  console.log('Offline viewer ready at http://127.0.0.1:' + String(port) + '/observatory.html');
});
`;
const START_SOURCE = `#!/bin/sh
# Double-click on macOS (or run in a terminal): starts the offline server and opens the observatory.
cd "$(dirname "$0")" || exit 1
(sleep 1; open "http://127.0.0.1:${String(DEMO_PORT)}/observatory.html" 2>/dev/null || xdg-open "http://127.0.0.1:${String(DEMO_PORT)}/observatory.html" 2>/dev/null) &
exec node serve.mjs
`;
const README = `Self-Evolving World: offline viewer
=====================================

This folder is a static copy of the replay viewer with every published experiment
archive. It needs Node.js but no network access.

Start:   double-click start-demo.command (macOS), or run: node serve.mjs
Open:    http://127.0.0.1:${String(DEMO_PORT)}/observatory.html
Stop:    Ctrl+C in the server window.

Pages:
  observatory.html          World Observatory: replay, speech bubbles, culture timeline,
                            highlight bookmarks and world growth
  observatory-compare.html  Goal sentence pairs side by side
  observatory-story.html    The lantern story line
  cinema.html               Cinema shots for presenting (keys: arrows, space, 1-5)
  ashen.html                Ashen-style replay preview of ex9 and ex13

Browsers do not run module scripts or workers from file:// pages, which is why the pages
are served locally instead of opened directly. Call links in the story line open the
repository on GitHub; every call file also exists in a local checkout of the repository
under the shown path.

The walkthrough is docs/presentation/demo-script.md in the repository.
`;

/** Copy a built viewer and the server into an offline demo folder. */
export function writeDemo(dist: string, out: string): void {
  if (!existsSync(join(dist, 'observatory.html')))
    throw new Error(`No built viewer in ${dist}; run pnpm build first.`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(dist, join(out, 'site'), { recursive: true });
  writeFileSync(join(out, 'serve.mjs'), SERVER_SOURCE);
  writeFileSync(join(out, 'start-demo.command'), START_SOURCE);
  chmodSync(join(out, 'start-demo.command'), 0o755);
  writeFileSync(join(out, 'README.txt'), README);
}

function main(): void {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const at = args.indexOf('--out');
  const out = resolve(
    at >= 0 ? (args[at + 1] ?? DEMO_DIRECTORY) : DEMO_DIRECTORY,
  );
  if (!args.includes('--skip-build')) {
    const build = spawnSync('pnpm', ['build'], { stdio: 'inherit' });
    if (build.status !== 0) process.exit(build.status ?? 1);
  }
  writeDemo(resolve('apps/viewer/dist'), out);
  console.log(
    `Offline viewer written to ${out}. Start it with: node ${join(out, 'serve.mjs')}`,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
