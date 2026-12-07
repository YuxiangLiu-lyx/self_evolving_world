import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, expect } from './validators.js';
import { SERVER_SOURCE } from '../../../scripts/demo-build.js';

/*
 * The offline demo serves the production build from 127.0.0.1 with its own server.
 * Every page used in the walkthrough must work with every other host blocked.
 */
const PORT = 4181;
const ORIGIN = `http://127.0.0.1:${String(PORT)}`;
const PAGES: [string, string, string][] = [
  [
    'observatory.html?experiment=ex24&round=70&actor=moss&bookmark=B1',
    '#status',
    'Verified recorded state',
  ],
  [
    'observatory-compare.html?pair=ex23-ex24&round=70',
    '#status',
    'Verified recorded state of both archives at round 70',
  ],
  ['observatory-story.html?thread=lantern', '#status', 'verified parts'],
  [
    'observatory.html?experiment=ex16&round=222&actor=wren',
    '#status',
    'Verified recorded state',
  ],
];

test('the offline demo server serves every walkthrough page without any other host', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const folder = mkdtempSync(join(tmpdir(), 'demo-offline-'));
  const script = join(folder, 'serve.mjs');
  writeFileSync(script, SERVER_SOURCE);
  const server = spawn(process.execPath, [
    script,
    '--root',
    resolve(process.cwd(), 'apps/viewer/dist'),
    '--port',
    String(PORT),
  ]);
  try {
    await new Promise<void>((done, fail) => {
      server.stdout.on('data', (chunk: Buffer) => {
        if (chunk.toString().includes('Offline viewer ready')) done();
      });
      server.on('exit', (code) => {
        fail(new Error(`Demo server exited with ${String(code)}.`));
      });
    });
    const outside: string[] = [];
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (url.startsWith(`${ORIGIN}/`) || url.startsWith('data:'))
        await route.continue();
      else {
        outside.push(url);
        await route.fulfill({ status: 204, body: '' });
      }
    });
    for (const [path, selector, text] of PAGES) {
      await page.goto(`${ORIGIN}/${path}`);
      await expect(page.locator(selector)).toContainText(text, {
        timeout: 120_000,
      });
    }
    await expect(
      page.locator('#world-growth [data-growth-tick="221"]'),
    ).toHaveClass(/current/);
    expect(outside, 'Requests to any other host').toEqual([]);
  } finally {
    server.kill();
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a replaying page warns only when the browser rounds math unlike Chrome', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  // Chromium rounds like Node, where the archives are verified: no warning.
  await page.goto('./observatory.html?experiment=ex24&round=1&actor=moss');
  await expect(page.locator('#status')).toContainText('Verified', {
    timeout: 60_000,
  });
  await expect(page.locator('.engine-warning')).toHaveCount(0);
  // Safari and Firefox round Math.hypot without V8's compensated sum.
  const other = await context.newPage();
  await other.addInitScript(() => {
    Math.hypot = (...values: number[]) =>
      Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));
  });
  for (const path of [
    'observatory.html?experiment=ex24&round=1&actor=moss',
    'cinema.html?shot=a-name-spreads&autoplay=0',
    'observatory-compare.html?pair=ex23-ex24&round=1',
  ]) {
    await other.goto(`./${path}`);
    const warning = other.locator('.engine-warning');
    await expect(warning).toBeVisible();
    await expect(warning).toHaveAttribute('role', 'alert');
    await expect(warning).toContainText(
      'Open this page in Google Chrome or another Chromium browser',
    );
  }
});
