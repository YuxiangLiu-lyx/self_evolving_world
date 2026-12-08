import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from './validators.js';
import { parseLauncherConfig } from '../../../scripts/world-config.js';
import type { LauncherConfig } from '../../../scripts/world-config.js';
import type { V7Data, V7Event, V7World } from '@self-evolving-world/world-core';
import {
  createRun,
  newRunDirectory,
  runPaths,
} from '../../../scripts/world-run.js';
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
  const world = createRun(root, dir, SAVED).world;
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
    dir,
    world,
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
      'Load preset: live',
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
    await expect(page.locator('fieldset.settings')).toHaveAttribute('disabled');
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

/** A recorded review line of the run, as the worker appends it. */
const reviewLine = (
  tick: number,
  actor: string,
  ability: string,
  name: string,
) =>
  JSON.stringify({
    tick,
    actor,
    decision: 'reuse',
    ability,
    reason: 'Reviewed. Implemented at the preserved round boundary.',
    request: { name },
  }) + '\n';
const LONG =
  'I am going to walk the whole east ridge before the light goes, count every apple tree I can find on the way, and come back to tell you which ones are worth the climb tomorrow.';

test('the live view shows each person’s words, a banner when a capability is registered and what was grown', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const fixture = await launcherRoot();
  const { server } = fixture;
  try {
    const [ada, bo] = fixture.world.actors;
    if (!ada?.position || !bo?.position) throw new Error('No actors.');
    const event = (
      id: string,
      type: string,
      actor: string,
      data: V7Data,
    ): V7Event => ({
      id,
      tick: 5,
      actor,
      type,
      interface: null,
      success: true,
      description: '',
      position: null,
      target: null,
      data,
    });
    // Words of rounds 4 and 5 kept by the worker; Ada's are long, Bo's short.
    const words = [
      event('e4-told-bo', 'told', bo.id, { text: 'Too early.' }),
      event('e5-told-ada', 'told', ada.id, { text: LONG }),
      event('e5-heard-bo', 'heard', bo.id, { source: 'e5-told-ada' }),
      event('e5-told-bo', 'told', bo.id, { text: 'Bring me one.' }),
      event('e5-heard-ada', 'heard', ada.id, { source: 'e5-told-bo' }),
    ];
    const paths = runPaths(fixture.dir);
    writeFileSync(
      resolve(paths.run, 'live.json'),
      JSON.stringify({
        phase: 'running',
        // Bo stands right beside Ada, as people often do: their bubbles must not overlap.
        world: {
          ...fixture.world,
          tick: 5,
          events: [],
          actors: fixture.world.actors.map((a) =>
            a.id === bo.id
              ? {
                  ...a,
                  position: { x: ada.position.x + 0.6, y: ada.position.y },
                }
              : a,
          ),
        },
        words,
      }),
    );
    const reviews = resolve(paths.run, 'reviews.jsonl');
    writeFileSync(
      reviews,
      reviewLine(3, ada.id, 'apple-count@1', 'count apples'),
    );
    await page.goto(`${server.url}?run=${fixture.saved}`);

    // Each person's latest words, verbatim; the long ones cut with an ellipsis.
    const bubbles = page.locator('#live-bubbles .speech-bubble');
    await expect(bubbles).toHaveCount(2);
    const adaBubble = bubbles.filter({ hasText: 'Ada · said' });
    const cut = (await adaBubble.locator('.speech-text').textContent()) ?? '';
    expect(cut.endsWith(' …')).toBe(true);
    expect(LONG.startsWith(cut.slice(0, -2))).toBe(true);
    expect(cut.length).toBeLessThan(LONG.length);
    await expect(adaBubble.locator('.speech-meta')).toHaveText('Heard by Bo');
    const boBubble = bubbles.filter({ hasText: 'Bo · said' });
    await expect(boBubble.locator('.speech-text')).toHaveText('Bring me one.');
    await expect(boBubble.locator('.speech-meta')).toHaveText('Heard by Ada');
    // The bubbles sit on the map.
    const map = await page.locator('.stage').boundingBox();
    for (const box of [
      await adaBubble.boundingBox(),
      await boBubble.boundingBox(),
    ]) {
      expect(box && map).toBeTruthy();
      if (!box || !map) continue;
      expect(box.x).toBeGreaterThanOrEqual(map.x);
      expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width + 1);
      expect(box.y).toBeGreaterThanOrEqual(map.y);
    }

    const [a, b] = [
      await adaBubble.boundingBox(),
      await boBubble.boundingBox(),
    ];
    if (!a || !b) throw new Error('No bubble boxes.');
    expect(
      a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height,
      'bubbles overlap',
    ).toBe(false);

    // Grown so far: the capability registered before the page opened, without a banner.
    const grown = page.locator('.grown li');
    await expect(grown).toHaveText(['apple-count@1Ada · round 3']);
    const banner = page.locator('.grown-banner');
    await expect(banner).toBeHidden();

    // A capability registered while the page watches: a banner, and the list grows.
    appendFileSync(reviews, reviewLine(5, bo.id, 'cord-knot@1', 'tie a knot'));
    await expect(banner).toBeVisible();
    await expect(banner).toHaveText(
      'The world grew a capabilitycord-knot@1 requested by Bo (“tie a knot”), round 5',
    );
    await expect(grown).toHaveText([
      'apple-count@1Ada · round 3',
      'cord-knot@1Bo · round 5',
    ]);
    // Larger type for the audience at 1440 px and wider.
    const size = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
    expect(await size('.status')).toBeGreaterThanOrEqual(20);
    expect(await size('#live-bubbles .speech-text')).toBeGreaterThanOrEqual(16);
    await review(page, info, 'launcher-live-1440');
    await page.setViewportSize({ width: 1280, height: 900 });
    expect(await size('.status')).toBeLessThan(18);
    await page.setViewportSize({ width: 1440, height: 1100 });

    // Words leave after a few seconds and do not come back; the banner after about ten.
    await expect(bubbles).toHaveCount(0, { timeout: 15_000 });
    await expect(banner).toBeHidden({ timeout: 15_000 });
    await page.waitForTimeout(2_000);
    await expect(bubbles).toHaveCount(0);
  } finally {
    await fixture.close();
  }
});

test('the live map shows who is waiting for a model and moves people smoothly between snapshots', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const fixture = await launcherRoot();
  const { server } = fixture;
  try {
    const [ada, bo] = fixture.world.actors;
    if (!ada || !bo) throw new Error('No actors.');
    const paths = runPaths(fixture.dir);
    const live = (world: V7World, inFlight: unknown[]) => {
      writeFileSync(
        resolve(paths.run, 'live.json'),
        JSON.stringify({ phase: 'running', world, words: [], inFlight }),
      );
    };
    const call = (actor: string, role: 'ordinary' | 'world') => ({
      digest: '0123456789abcdef',
      role,
      actor,
      round: 1,
      since: '2026-12-01T10:00:00.000Z',
      ahead: actor === bo.id,
    });
    // Ada's and Bo's decisions are in flight together, and the World Agent reviews a request.
    live({ ...fixture.world, events: [] }, [
      call(ada.id, 'ordinary'),
      call(bo.id, 'ordinary'),
      call('world', 'world'),
    ]);
    await page.goto(`${server.url}?run=${fixture.saved}`);
    const markers = page.locator('#thinking .thinking[data-actor]');
    await expect(markers).toHaveCount(2);
    await expect(markers).toHaveText(['thinking…', 'thinking…']);
    await expect(page.locator('#thinking .thinking.agent')).toHaveText(
      'World Agent is reviewing a request…',
    );
    // Each marker sits beside its person's head on the map.
    const person = page.locator(`[data-scene-actor="${ada.id}"]`);
    const seen = await person.boundingBox();
    const mark = await markers
      .and(page.locator(`[data-actor="${ada.id}"]`))
      .boundingBox();
    if (!seen || !mark) throw new Error('No person or marker box.');
    const centre = seen.x + seen.width / 2;
    expect(
      Math.min(
        Math.abs(mark.x - centre),
        Math.abs(mark.x + mark.width - centre),
      ),
    ).toBeLessThan(40);
    expect(Math.abs(mark.y + mark.height - seen.y)).toBeLessThan(40);
    // Every marker stays on the map, also beside a person at its edge.
    const stage = await page.locator('.stage').boundingBox();
    if (!stage) throw new Error('No stage.');
    for (const box of await Promise.all(
      (await markers.all()).map((m) => m.boundingBox()),
    )) {
      expect(
        box && box.x >= stage.x && box.x + box.width <= stage.x + stage.width,
      ).toBe(true);
    }
    await review(page, info, 'launcher-thinking-1440');

    // Ada walks three units east in round 1: she glides there instead of jumping.
    const from = ada.position,
      to = { x: from.x + 3, y: from.y };
    live(
      {
        ...fixture.world,
        tick: 1,
        events: [],
        actors: fixture.world.actors.map((a) =>
          a.id === ada.id ? { ...a, position: to } : a,
        ),
      },
      [],
    );
    const xs: number[] = [];
    const end = Date.now() + 10_000;
    while (Date.now() < end) {
      const transform = (await person.getAttribute('transform')) ?? '';
      const x = Number(/translate\(([-\d.e]+)/.exec(transform)?.[1]);
      xs.push(x);
      if (Math.abs(x - to.x) < 1e-6) break;
      await page.waitForTimeout(30);
    }
    expect(xs.at(-1)).toBeCloseTo(to.x, 6);
    expect(
      xs.some((x) => x > from.x + 0.3 && x < to.x - 0.3),
      `positions seen: ${xs.join(', ')}`,
    ).toBe(true);
    // Nothing is in flight any more: no markers.
    await expect(markers).toHaveCount(0);
    await expect(page.locator('#thinking .thinking.agent')).toHaveCount(0);
  } finally {
    await fixture.close();
  }
});
