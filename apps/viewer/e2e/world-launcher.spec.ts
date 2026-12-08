import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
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
import {
  FIXTURE_ABILITY,
  FIXTURE_KEYS,
  FIXTURE_REQUESTS,
  FIXTURE_WORDS,
  SECRETS,
  fixtureConfig,
  fixtureDeveloperFetch,
  fixtureModels,
  plantSecrets,
} from '../../../scripts/world-logs-fixture.js';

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

/** Build the launcher page into a temporary root. */
function buildPage(root: string): void {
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
}
async function launcherRoot() {
  const root = mkdtempSync(join(tmpdir(), 'world-launcher-'));
  buildPage(root);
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

/** A root whose launcher starts real workers: the repository's code through links, and a page
 * of its own (`apps/` is a real folder, so the build does not touch the repository's). */
function workerRoot(): string {
  mkdirSync(resolve(REPO, 'validation-results'), { recursive: true });
  const root = mkdtempSync(resolve(REPO, 'validation-results', 'world-logs-'));
  for (const name of [
    'node_modules',
    'scripts',
    'packages',
    'tsconfig.json',
    'tsconfig.base.json',
    'package.json',
  ])
    symlinkSync(resolve(REPO, name), resolve(root, name));
  mkdirSync(resolve(root, 'apps'));
  symlinkSync(resolve(REPO, 'apps/simulator'), resolve(root, 'apps/simulator'));
  buildPage(root);
  return root;
}

test('the Logs tab follows the current run round by round, from its saved files, and shows no secret', async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const root = workerRoot();
  // Slow replies, so that the page sees the rounds come in.
  const models = await fixtureModels(500);
  writeFileSync(resolve(root, 'session.json'), '{}');
  const server = await startLauncherServer({
    root,
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    chatgptToken: () => Promise.resolve(FIXTURE_KEYS.developer),
    fetch: fixtureDeveloperFetch,
    sessionPath: resolve(root, 'session.json'),
    restartDelayMs: 200,
  });
  try {
    server.launcher.setKey('decision', FIXTURE_KEYS.decision);
    server.launcher.setKey('world', FIXTURE_KEYS.world);
    const id = server.launcher.start(
      fixtureConfig(models.decision.url, models.world.url),
    );
    await page.goto(`${server.url}?run=${id}`);
    await expect(page.locator('.saved-note')).toContainText(
      'Every run is saved automatically',
    );
    // The Logs tab sits beside the Map tab and shows the run being watched.
    const tabs = page.getByRole('tablist', { name: 'Live view' });
    await expect(tabs.getByRole('tab')).toHaveText(['Map', 'Logs']);
    await tabs.getByRole('tab', { name: 'Logs' }).click();
    const panel = page.locator('#logs-panel');
    await expect(panel).toBeVisible();
    await expect(page.locator('#map-panel')).toBeHidden();
    await expect(panel.locator('.saved')).toHaveText(
      `Every run is saved automatically. This one is in runs/${id}/.`,
    );
    // Rounds arrive while the tab is open, without a reload.
    const done = panel.locator('.log-round:not(.pending)');
    await expect(done.first()).toBeVisible({ timeout: 60_000 });
    const early = await done.count();
    await expect(panel.locator('.log-run')).toContainText(
      `${id} · round 6 of 6 · complete`,
      { timeout: 240_000 },
    );
    expect(early).toBeLessThan(6);
    await expect(done).toHaveCount(6);
    await expect(done.locator('h4')).toHaveText([
      'Round 6',
      'Round 5',
      'Round 4',
      'Round 3',
      'Round 2',
      'Round 1',
    ]);
    await expect(
      panel.locator('.log-usage tr[data-role="decision"]'),
    ).toHaveText('decision65,400360');
    // The secrets a model or tool might echo, planted in the saved files: the reload below
    // reads them and must show none.
    plantSecrets(resolve(root, 'runs', id));
    await page.reload();
    await tabs.getByRole('tab', { name: 'Logs' }).click();
    await expect(done).toHaveCount(6);
    const header = panel.locator('.log-run');
    for (const text of [
      'Lin (freedom), Moss (belonging), Sol (beauty)',
      'OpenAI-compatible, fake-decision',
      'Anthropic, claude-fake-world',
      'built-in on ChatGPT sign-in, gpt-fake-developer; 2 replies, 1 validations, 5 min per handoff',
      'ring',
    ])
      await expect(header).toContainText(text);

    // Round 1: decisions and words verbatim, and Moss walking from → to.
    const round1 = panel.locator('.log-round[data-round="1"]');
    const lin = round1.locator('.log-person[data-actor="lin"]');
    await expect(lin.locator('.log-decision')).toContainText(
      'Decided: Ask for a counting capability, then rest.',
    );
    await expect(lin.locator('.log-said')).toHaveText(
      `Said: “${FIXTURE_WORDS.lin}”`,
    );
    await expect(
      round1.locator('.log-person[data-actor="moss"] .log-move'),
    ).toContainText('→');
    await expect(
      round1.locator('.log-person[data-actor="moss"] .log-move'),
    ).toContainText('0.80 units');
    // Filters: one person, then one event type.
    await page.locator('#log-person').selectOption('moss');
    expect(
      new Set(
        await panel
          .locator('.log-round .log-person')
          .evaluateAll((n) => n.map((x) => x.getAttribute('data-actor'))),
      ),
    ).toEqual(new Set(['moss']));
    await page.locator('#log-person').selectOption('');
    await page.locator('#log-type').selectOption('told');
    await expect(panel.locator('.log-events li')).toHaveCount(2);
    expect(
      new Set(
        await panel
          .locator('.log-events li')
          .evaluateAll((n) => n.map((x) => x.getAttribute('data-type'))),
      ),
    ).toEqual(new Set(['told']));
    await page.locator('#log-type').selectOption('');

    // Model calls: the repaired one opens its request and reply.
    const repaired = panel.locator('.calls-table tr.repaired');
    await expect(repaired).toHaveCount(1);
    await expect(repaired).toContainText('Sol, round 1');
    await repaired.click();
    const detail = panel.locator('.call-detail');
    await expect(detail.locator('.call-request')).toContainText(
      'Repair: the invalid reply',
    );
    await expect(detail.locator('.call-response')).toContainText(
      'Greet the others.',
    );
    await panel.locator('.calls-table tr.invalid').click();
    await expect(detail.locator('.call-response')).toContainText(
      'Bearer [REDACTED]',
    );

    // Capability requests: one card each, from request to use.
    const cards = panel.locator('.request-card');
    await expect(cards).toHaveCount(2);
    const linCard = cards.filter({ hasText: FIXTURE_REQUESTS.lin });
    await expect(linCard.locator('.card-outcome')).toHaveText(
      `Registered · ${FIXTURE_ABILITY}`,
    );
    await expect(linCard.locator('.card-review')).toContainText(
      'World Agent review: develop',
    );
    await expect(linCard.locator('.card-validation')).toHaveText(
      /^Validation passed/,
    );
    await expect(linCard.locator('.card-after')).toHaveText(
      'Learned by Lin in round 3. Used by Lin in round 4.',
    );
    const solCard = cards.filter({ hasText: FIXTURE_REQUESTS.sol });
    await expect(solCard.locator('.card-outcome')).toHaveText(
      'Rejected: the developer’s package did not pass',
    );
    await expect(solCard.locator('.card-validation summary')).toHaveText(
      /^Validation failed/,
    );
    await review(page, info, 'launcher-logs-1440');

    // Nothing secret anywhere on the page, the call details included.
    const pageText = await page.content();
    for (const secret of SECRETS) expect(pageText).not.toContain(secret);

    // Downloads: the folder as a zip and any single file, redacted.
    const zipped = await page.request.get(`${server.url}api/runs/${id}/zip`);
    expect(zipped.status()).toBe(200);
    expect(zipped.headers()['content-disposition']).toBe(
      `attachment; filename="${id}.zip"`,
    );
    expect((await zipped.body()).subarray(0, 2).toString()).toBe('PK');
    await panel.locator('.log-files-box summary').click();
    const ledgerLink = panel.locator('.log-files a', {
      hasText: /^ledger\.jsonl$/,
    });
    const ledger = await page.request.get(
      new URL((await ledgerLink.getAttribute('href')) ?? '', server.url).href,
    );
    const ledgerText = await ledger.text();
    expect(ledgerText).toContain('"kind":"repair"');
    for (const secret of SECRETS) expect(ledgerText).not.toContain(secret);

    // A round of the log on the map, then back to the live world.
    await panel.locator('.log-round[data-round="2"] .show-round').click();
    await expect(page.locator('#map-panel')).toBeVisible();
    await expect(page.locator('.past-round')).toContainText(
      'Round 2 from the log, as it ended.',
    );
    await page.getByRole('button', { name: 'Back to live' }).click();
    await expect(page.locator('.past-round')).toBeHidden();

    // A reload shows the same logs: they are read from the saved files.
    await tabs.getByRole('tab', { name: 'Logs' }).click();
    const before = await panel
      .locator('.log-rounds-list, .calls-table tbody, .request-cards')
      .allInnerTexts();
    await page.reload();
    await tabs.getByRole('tab', { name: 'Logs' }).click();
    await expect(done).toHaveCount(6);
    await expect(cards).toHaveCount(2);
    expect(
      await panel
        .locator('.log-rounds-list, .calls-table tbody, .request-cards')
        .allInnerTexts(),
    ).toEqual(before);
  } finally {
    server.launcher.active?.worker?.kill('SIGKILL');
    await server.close();
    await models.close();
    rmSync(root, { recursive: true, force: true });
  }
});
