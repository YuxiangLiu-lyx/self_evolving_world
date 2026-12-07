import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { START_SOURCE, writeDemo } from './demo-build.js';

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup.splice(0)) done();
});
function started(server: ChildProcess): Promise<void> {
  return new Promise((done, fail) => {
    server.stdout?.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('Offline viewer ready')) done();
    });
    server.on('exit', (code) => {
      fail(new Error(`Server exited with ${String(code)}.`));
    });
  });
}

it('copies the built viewer beside a local server, a start script and a README', async () => {
  const base = mkdtempSync(join(tmpdir(), 'demo-build-'));
  cleanup.push(() => {
    rmSync(base, { recursive: true, force: true });
  });
  const dist = join(base, 'dist');
  mkdirSync(join(dist, 'presentation/culture'), { recursive: true });
  writeFileSync(
    join(dist, 'observatory.html'),
    '<!doctype html><title>x</title>',
  );
  writeFileSync(join(dist, 'presentation/culture/index.json'), '{"version":1}');
  const out = join(base, 'demo');
  writeDemo(dist, out);
  for (const file of ['serve.mjs', 'start-demo.command', 'README.txt'])
    expect(existsSync(join(out, file))).toBe(true);
  expect(statSync(join(out, 'start-demo.command')).mode & 0o111).not.toBe(0);
  expect(readFileSync(join(out, 'site/observatory.html'), 'utf8')).toContain(
    '<title>x</title>',
  );
  const port = 4191;
  const server = spawn(process.execPath, [
    join(out, 'serve.mjs'),
    '--port',
    String(port),
  ]);
  cleanup.push(() => server.kill());
  await started(server);
  const get = (path: string) =>
    fetch(`http://127.0.0.1:${String(port)}${path}`);
  const page = await get('/observatory.html?experiment=ex24');
  expect(page.status).toBe(200);
  expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
  const data = await get('/presentation/culture/index.json');
  expect(data.headers.get('content-type')).toBe(
    'application/json; charset=utf-8',
  );
  expect(await data.text()).toBe('{"version":1}');
  // Nothing outside the site folder is served, including the server itself.
  expect((await get('/%2e%2e/serve.mjs')).status).toBe(404);
  expect((await get('/missing.json')).status).toBe(404);
});

it('refuses to write a demo without a built viewer', () => {
  const base = mkdtempSync(join(tmpdir(), 'demo-empty-'));
  cleanup.push(() => {
    rmSync(base, { recursive: true, force: true });
  });
  expect(() => {
    writeDemo(join(base, 'dist'), join(base, 'demo'));
  }).toThrow('No built viewer');
});

/** A demo folder with one page, for the server tests below. */
function demoFolder(name: string): string {
  const base = mkdtempSync(join(tmpdir(), name));
  cleanup.push(() => {
    rmSync(base, { recursive: true, force: true });
  });
  const dist = join(base, 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(
    join(dist, 'observatory.html'),
    '<!doctype html><title>x</title>',
  );
  writeDemo(dist, join(base, 'demo'));
  return join(base, 'demo');
}
/** Output and exit code of a server that is expected to stop by itself. */
function stopped(
  server: ChildProcess,
): Promise<{ code: number | null; text: string }> {
  return new Promise((done) => {
    let text = '';
    server.stdout?.on('data', (c: Buffer) => (text += c.toString()));
    server.stderr?.on('data', (c: Buffer) => (text += c.toString()));
    server.on('exit', (code) => {
      done({ code, text });
    });
  });
}

it('explains a port that is already in use, by a demo server or another program', async () => {
  const out = demoFolder('demo-port-');
  const port = 4192;
  const first = spawn(process.execPath, [
    join(out, 'serve.mjs'),
    '--port',
    String(port),
  ]);
  cleanup.push(() => first.kill());
  await started(first);
  const again = await stopped(
    spawn(process.execPath, [join(out, 'serve.mjs'), '--port', String(port)]),
  );
  expect(again.code).toBe(1);
  expect(again.text).toContain(
    `A demo server already answers at http://127.0.0.1:${String(port)}/observatory.html.`,
  );
  expect(again.text).not.toContain('EADDRINUSE');
  // Another program: a server without the observatory page.
  const other = createServer((_, response) => response.writeHead(404).end());
  await new Promise<void>((done) => other.listen(port + 1, '127.0.0.1', done));
  cleanup.push(() => other.close());
  const taken = await stopped(
    spawn(process.execPath, [
      join(out, 'serve.mjs'),
      '--port',
      String(port + 1),
    ]),
  );
  expect(taken.code).toBe(1);
  expect(taken.text).toContain(
    `Port ${String(port + 1)} is used by another program. Stop it, or run: node serve.mjs --port ${String(port + 2)}`,
  );
});

it('answers an unreadable file with an error and keeps serving', async () => {
  const out = demoFolder('demo-unreadable-');
  writeFileSync(join(out, 'site/locked.json'), '{}');
  chmodSync(join(out, 'site/locked.json'), 0o000);
  const port = 4194;
  const server = spawn(process.execPath, [
    join(out, 'serve.mjs'),
    '--port',
    String(port),
  ]);
  cleanup.push(() => server.kill());
  await started(server);
  const get = (path: string) =>
    fetch(`http://127.0.0.1:${String(port)}${path}`);
  expect((await get('/locked.json')).status).toBe(500);
  expect((await get('/observatory.html')).status).toBe(200);
});

it('starts the server, waits until it answers and opens a Chromium browser', () => {
  const out = demoFolder('demo-start-');
  const script = readFileSync(join(out, 'start-demo.command'), 'utf8');
  expect(script).toBe(START_SOURCE);
  // The shell accepts it, and the page opens only after the server answers.
  expect(spawnSync('sh', ['-n', join(out, 'start-demo.command')]).status).toBe(
    0,
  );
  expect(script.indexOf('until curl -fs -o /dev/null "$url"')).toBeLessThan(
    script.indexOf('open_page\nwait'),
  );
  expect(script).toContain('for app in "Google Chrome" "Microsoft Edge"');
  expect(script).toContain('Safari and Firefox cannot verify some replays');
  expect(readFileSync(join(out, 'README.txt'), 'utf8')).toContain(
    'use Google Chrome or another Chromium browser',
  );
});
