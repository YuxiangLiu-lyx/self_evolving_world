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
  // Headers are sent only once the file opens, so an unreadable file is a 500, not a crash.
  const stream = createReadStream(file);
  stream.on('open', () => {
    response.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    stream.pipe(response);
  });
  stream.on('error', () => {
    if (response.headersSent) response.destroy();
    else response.writeHead(500).end();
  });
});
const origin = 'http://127.0.0.1:' + String(port);
server.on('error', async (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  // Tell an older demo server apart from another program on the same port.
  let demo = false;
  try {
    demo = (await fetch(origin + '/observatory.html')).ok;
  } catch {}
  console.error(
    demo
      ? 'A demo server already answers at ' + origin + '/observatory.html. Use it, or stop it first (Ctrl+C in its window) if it may serve an older build.'
      : 'Port ' + String(port) + ' is used by another program. Stop it, or run: node serve.mjs --port ' + String(port + 1),
  );
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  console.log('Offline viewer ready at ' + origin + '/observatory.html');
  console.log('Cinema talk cut: ' + origin + '/cinema.html?shot=one-sentence-apart&cut=talk');
  console.log('Use Google Chrome or another Chromium browser: Safari and Firefox cannot verify some replays.');
});
`;
/**
 * Double-click on macOS (or run in a terminal). Starts the server, waits until the page
 * answers and opens it in Google Chrome, or another Chromium browser: the replays are
 * verified with V8's math, which Safari and Firefox round differently.
 */
export const START_SOURCE = `#!/bin/sh
# Starts the offline server, waits until it answers and opens the observatory in Google Chrome.
cd "$(dirname "$0")" || exit 1
url="http://127.0.0.1:${String(DEMO_PORT)}/observatory.html"
open_page() {
  for app in "Google Chrome" "Microsoft Edge" "Brave Browser" "Arc" "Chromium"; do
    if open -Ra "$app" 2>/dev/null; then
      open -a "$app" "$url"
      return
    fi
  done
  for command in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge; do
    if command -v "$command" >/dev/null 2>&1; then
      "$command" "$url" >/dev/null 2>&1 &
      return
    fi
  done
  echo "No Chromium browser found. Opening the default browser; Safari and Firefox cannot verify some replays." >&2
  open "$url" 2>/dev/null || xdg-open "$url" 2>/dev/null
}
node serve.mjs &
server=$!
tries=0
until curl -fs -o /dev/null "$url"; do
  if ! kill -0 "$server" 2>/dev/null; then
    echo "The demo server did not start; see the message above." >&2
    exit 1
  fi
  tries=$((tries + 1))
  if [ "$tries" -ge 80 ]; then
    echo "The demo server did not answer at $url within 20 seconds." >&2
    kill "$server" 2>/dev/null
    exit 1
  fi
  sleep 0.25
done
open_page
wait "$server"
`;
const README = `Self-Evolving World: offline viewer
=====================================

This folder is a static copy of the replay viewer with every published experiment
archive. It needs Node.js but no network access.

Start:   double-click start-demo.command (macOS), or run: node serve.mjs
Open:    http://127.0.0.1:${String(DEMO_PORT)}/observatory.html in Google Chrome
Stop:    Ctrl+C in the server window.

Browser: use Google Chrome or another Chromium browser (Microsoft Edge, Brave, Arc).
         Each page replays and verifies the saved rounds with V8's math; Safari and
         Firefox round some results differently and stop with "Replay mismatch".
         start-demo.command opens Chrome when it is installed.
Check:   in the repository, pnpm demo:check plays every walkthrough page and cinema
         shot in Google Chrome and reports how long each takes to verify.

Pages:
  observatory.html          World Observatory: replay, speech bubbles, culture timeline,
                            highlight bookmarks and world growth
  observatory-compare.html  Goal sentence pairs side by side
  observatory-story.html    The lantern story line
  cinema.html               Cinema shots for presenting (keys: arrows, space, 1-9 and 0)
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
