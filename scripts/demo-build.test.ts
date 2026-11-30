import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { writeDemo } from './demo-build.js';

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
