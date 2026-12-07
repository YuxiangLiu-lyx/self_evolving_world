import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from './validators.js';
import { parseLauncherConfig } from '../../../scripts/world-config.js';
import type { LauncherConfig } from '../../../scripts/world-config.js';
import { createRun, newRunDirectory } from '../../../scripts/world-run.js';
import { startLauncherServer } from '../../../scripts/world-server.js';

/*
 * The local launcher page (`pnpm world`) against its own server in a temporary repository
 * root: the real presets, saved runs made by the launcher's own code, and no model call.
 */
const REPO = process.cwd();
const preset = (name: string): LauncherConfig =>
  parseLauncherConfig(
    JSON.parse(
      readFileSync(resolve(REPO, `docs/try-configs/${name}.json`), 'utf8'),
    ),
  );
/** A saved run with settings unlike any preset, stopped at round 2. */
const SAVED: LauncherConfig = {
  version: 1,
  people: [
    { name: 'Ada', leaning: 'mastery' },
    { name: 'Bo', leaning: 'calm' },
    { name: 'Cy', leaning: 'fairness' },
    { name: 'Di', leaning: 'beauty' },
  ],
  goal: 'Stay well, and find out what this place allows.',
  layout: { kind: 'random', seed: 11 },
  rounds: 45,
  budget: { decision: 90, world: 9, developer: 33 },
  roles: {
    decision: { kind: 'anthropic', model: 'claude-haiku-5-5', effort: 'low' },
    world: {
      kind: 'openai-compatible',
      model: 'qwen3:32b',
      baseUrl: 'http://localhost:11434/v1',
    },
    developer: {
      mode: 'built-in',
      provider: { kind: 'anthropic', model: 'claude-opus-5-5', effort: 'high' },
      turns: 7,
      validations: 3,
      minutes: 20,
    },
  },
};

async function launcherRoot() {
  const root = mkdtempSync(join(tmpdir(), 'world-launcher-'));
  const built = spawnSync(
    'pnpm',
    [
      '--filter',
      '@self-evolving-world/viewer',
      'exec',
      'vite',
      'build',
      '--config',
      'vite.world.config.ts',
      '--logLevel',
      'warn',
      '--outDir',
      resolve(root, 'apps/viewer/dist-world'),
      '--emptyOutDir',
    ],
    { cwd: REPO, encoding: 'utf8' },
  );
  expect(built.status, built.stderr).toBe(0);
  cpSync(resolve(REPO, 'docs/try-configs'), resolve(root, 'docs/try-configs'), {
    recursive: true,
  });
  const dir = newRunDirectory(root, new Date('2026-12-01T10:00:00Z'));
  createRun(root, dir, SAVED);
  const server = await startLauncherServer({
    root,
    env: { PATH: process.env.PATH },
    // No ChatGPT session file is read or needed: none exists here.
    sessionPath: resolve(root, 'no-session.json'),
  });
  return {
    root,
    server,
    saved: dir.split('/').at(-1) ?? '',
    close: async () => {
      await server.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
const values = (list: Locator) =>
  list.evaluateAll((nodes) =>
    nodes.map((n) => (n as HTMLInputElement | HTMLSelectElement).value),
  );
const role = (page: Page, id: string) =>
  page.locator(`fieldset[data-role="${id}"]`);
async function review(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  await info.attach(`review:${name}`, { path, contentType: 'image/png' });
}

test('the launcher form shows saved settings, loads presets, asks before Start and locks while a run goes', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const fixture = await launcherRoot();
  const { server } = fixture;
  try {
    await page.goto(server.url);
    // Presets: every docs/try-configs file, checked by the launcher.
    const presets = page.locator('.presets button');
    await expect(presets).toHaveText([
      'Load preset: api-keys',
      'Load preset: chatgpt-signin',
      'Load preset: demo',
    ]);
    await page.getByRole('button', { name: 'Load preset: demo' }).click();
    const demo = preset('demo');
    expect(demo).toMatchObject({
      rounds: 30,
      layout: { kind: 'ring' },
      roles: {
        decision: { kind: 'chatgpt-signin' },
        world: { kind: 'chatgpt-signin' },
        developer: {
          mode: 'built-in',
          provider: { kind: 'chatgpt-signin' },
          turns: 8,
          minutes: 10,
        },
      },
    });
    expect(demo.people).toHaveLength(3);
    await expect(page.locator('#rounds')).toHaveValue('30');
    await expect(page.locator('#count')).toHaveValue('3');
    await expect(page.locator('.person .name')).toHaveCount(3);
    await expect(page.locator('#developer-turns')).toHaveValue('8');
    await expect(page.locator('#developer-minutes')).toHaveValue('10');

    // Start asks first, with one line of providers and models per role.
    const received: unknown[] = [];
    server.launcher.start = (raw: unknown) => {
      received.push(raw);
      return fixture.saved;
    };
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    const confirm = page.getByRole('group', { name: 'Confirm start' });
    await expect(confirm.locator('.confirm-roles')).toHaveText(
      'Decision agents: ChatGPT sign-in, gpt-6.1-sol · World Agent: ChatGPT sign-in, gpt-6.1-sol · Developer: built-in on ChatGPT sign-in, gpt-6.1-sol (8 replies, 10 min per handoff)',
    );
    await expect(confirm.locator('.confirm-world')).toHaveText(
      'Start 3 people, 30 rounds, ring layout?',
    );
    await review(page, info, 'launcher-confirm-1440');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    expect(received).toEqual([]);
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await confirm.getByRole('button', { name: 'Confirm start' }).click();
    await expect(page.locator('.notice')).toHaveText(
      `Started ${fixture.saved}.`,
    );
    // The page sends exactly the preset's settings, once.
    expect(received).toHaveLength(1);
    expect(parseLauncherConfig(received[0])).toEqual(demo);

    // A saved run: the form shows its settings, field by field.
    await page.goto(`${server.url}?run=${fixture.saved}`);
    await expect(page.locator('.form-source')).toHaveText(
      `Settings of ${fixture.saved} (stopped). Start begins a new run with them.`,
    );
    await expect(page.locator('#count')).toHaveValue('4');
    expect(await values(page.locator('.person .name'))).toEqual(
      SAVED.people.map((p) => p.name),
    );
    expect(await values(page.locator('.person .leaning'))).toEqual(
      SAVED.people.map((p) => p.leaning),
    );
    await expect(page.locator('#goal')).toHaveValue(SAVED.goal);
    await expect(page.locator('#layout')).toHaveValue('random');
    await expect(page.locator('#seed')).toHaveValue('11');
    await expect(page.locator('#rounds')).toHaveValue('45');
    const shown = async (id: string) =>
      values(role(page, id).locator('.kind, .model, .base-url, .effort-level'));
    expect(await shown('decision')).toEqual([
      'anthropic',
      'claude-haiku-5-5',
      '',
      'low',
    ]);
    expect(await shown('world')).toEqual([
      'openai-compatible',
      'qwen3:32b',
      'http://localhost:11434/v1',
      '',
    ]);
    expect(await shown('developer')).toEqual([
      'anthropic',
      'claude-opus-5-5',
      '',
      'high',
    ]);
    await expect(role(page, 'world').locator('.base-url')).toBeVisible();
    await expect(role(page, 'decision').locator('.base-url')).toBeHidden();
    await expect(page.locator('#developer-mode')).toHaveValue('built-in');
    expect(
      await values(
        page.locator(
          '#developer-turns, #developer-validations, #developer-minutes',
        ),
      ),
    ).toEqual(['7', '3', '20']);
    expect(await values(page.locator('.budget input'))).toEqual([
      '90',
      '9',
      '33',
    ]);
    await expect(page.locator('fieldset.settings')).not.toHaveAttribute(
      'disabled',
    );
    await expect(page.locator('#rounds')).toBeEnabled();

    // While the run goes, the form is locked and Start is off; Stop is on.
    server.launcher.active = {
      id: fixture.saved,
      dir: resolve(fixture.root, 'runs', fixture.saved),
      config: SAVED,
      state: 'running',
      message: 'Running.',
      worker: null,
      stop: false,
      crashes: [],
    };
    await page.goto(server.url);
    await expect(page.locator('.form-source')).toHaveText(
      `Settings of ${fixture.saved}, locked while it runs.`,
    );
    await expect(page.locator('fieldset.settings')).toHaveAttribute(
      'disabled',
    );
    await expect(page.locator('#rounds')).toBeDisabled();
    await expect(page.locator('#rounds')).toHaveValue('45');
    await expect(
      page.getByRole('button', { name: 'Load preset: demo' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Start', exact: true }),
    ).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Stop' })).toBeEnabled();
    await review(page, info, 'launcher-locked-1440');
    server.launcher.active = null;

    // A failed `--start`: the terminal's reason is on the page too.
    expect(() =>
      server.launcher.startFile('docs/try-configs/missing.json'),
    ).toThrow('Could not start docs/try-configs/missing.json');
    await page.goto(server.url);
    await expect(page.locator('.notice')).toContainText(
      'Could not start docs/try-configs/missing.json',
    );
    await expect(page.locator('.notice')).toHaveClass(/error/);
  } finally {
    await fixture.close();
  }
});
