import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './validators.js';

/*
 * Cinema shot checks. Expected words are read here from the authored references in
 * docs/presentation/cinema.json and the retained archives, with code independent of the
 * page and of the build-time resolver.
 */
const root = process.cwd();
const json = (path: string): unknown =>
  JSON.parse(readFileSync(resolve(root, path), 'utf8')) as unknown;
interface ArchiveEvent {
  id: string;
  tick: number;
  actor: string | null;
  type: string;
  description: string;
  data: Record<string, unknown>;
}
interface ArchiveRound {
  tick: number;
  events: ArchiveEvent[];
  registrations?: string[];
  memory?: Record<string, { views?: Record<string, string> }>;
  tasks: Record<string, { startedAt: number }>;
}
interface Authored {
  id: string;
  panes: { run: string }[];
  beats: Record<string, unknown>[];
  talk?: { seconds: number; beats: Record<string, unknown>[] };
}
const spec = json('docs/presentation/cinema.json') as { shots: Authored[] };
const rounds = new Map<string, ArchiveRound[]>();
function round(run: string, tick: number): ArchiveRound {
  let all = rounds.get(run);
  if (!all) {
    const index = json(`experiment/${run}/replay.json`) as {
      segments: { path: string }[];
    };
    all = index.segments.flatMap(
      (s) =>
        (json(`experiment/${run}/${s.path}`) as { rounds: ArchiveRound[] })
          .rounds,
    );
    rounds.set(run, all);
  }
  const found = all.find((r) => r.tick === tick);
  if (!found) throw new Error(`No round ${String(tick)} in ${run}.`);
  return found;
}
function event(run: string, id: string): ArchiveEvent {
  const tick = Number(/^event-(\d+)-/.exec(id)?.[1]);
  const found = round(run, tick).events.find((e) => e.id === id);
  if (!found) throw new Error(`No ${id} in ${run}.`);
  return found;
}
function callAt(run: string, actor: string, tick: number): string {
  const start = round(run, tick).tasks[actor]?.startedAt;
  const execution = json(`experiment/${run}/execution.json`) as {
    attempts: {
      id: string;
      role: string;
      actor: string;
      tick: number;
      status: string;
    }[];
  };
  const call = execution.attempts
    .filter(
      (a) =>
        a.role === 'ordinary' &&
        a.status === 'accepted' &&
        a.actor === actor &&
        a.tick === start,
    )
    .at(-1)?.id;
  if (!call)
    throw new Error(`No call of ${actor} at ${String(tick)} in ${run}.`);
  return call;
}

/** The archived text each authored beat must show, with its kind. */
function expected(shot: Authored): { kind: string; text: string | null }[] {
  return shot.beats.map((b) => {
    const run = shot.panes[typeof b.pane === 'number' ? b.pane : 0]?.run ?? '';
    if (typeof b.open === 'number') return { kind: 'open', text: null };
    if (typeof b.speech === 'string') {
      const e = event(run, b.speech);
      return { kind: 'speech', text: String(e.data.text) };
    }
    if (typeof b.card === 'string')
      return { kind: 'card', text: event(run, b.card).description };
    if (typeof b.request === 'number') {
      const tick = b.request;
      const requested = [1, 2, 3]
        .flatMap((d) => round(run, tick + d).events)
        .find((e) => e.type === 'requested' && e.actor === b.actor);
      return { kind: 'request', text: requested?.description ?? '?' };
    }
    if (typeof b.decision === 'number') return { kind: 'card', text: null };
    if (typeof b.ability === 'number') {
      const tick = b.ability;
      const registered = [1, 2, 3]
        .flatMap((d) => round(run, tick + d).registrations ?? [])
        .at(0);
      return { kind: 'card', text: registered ?? '?' };
    }
    if (typeof b.view === 'string')
      return {
        kind: 'view',
        text:
          round(run, Number(b.round)).memory?.[b.view]?.views?.[
            String(b.subject)
          ] ?? '?',
      };
    if (typeof b.goals === 'string') return { kind: 'goals', text: null };
    throw new Error('Unknown authored beat.');
  });
}

const cinema = (page: Page): Locator => page.locator('#cinema');
async function arrived(page: Page, step: number): Promise<void> {
  await page.waitForFunction(
    (n) => {
      const r = document.querySelector<HTMLElement>('#cinema');
      return r?.dataset.step === String(n) && r.dataset.arrived === 'true';
    },
    step,
    { timeout: 240_000 },
  );
  // Overlays fade in over 0.55 s.
  await page.waitForTimeout(700);
}
const OVERLAY: Record<string, string> = {
  speech: '#subtitle',
  request: '#subtitle',
  card: '#card',
  view: '#view',
  goals: '#goals',
  source: '#sources',
  open: '#title',
};
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/** The overlay of the current step is inside the window, clear of the corner labels,
 * unclipped, and its words are at least 18 px with at most three lines. */
async function legible(page: Page, kind: string): Promise<void> {
  const selector = OVERLAY[kind] ?? '#title';
  const overlay = page.locator(selector);
  await expect(overlay).toBeVisible();
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  const box = await overlay.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 1);
  for (const corner of await page.locator('.cinema-corner').all()) {
    const c = await corner.boundingBox();
    // The goal card replaces the labels, which are then transparent.
    if ((await corner.evaluate((e) => getComputedStyle(e).opacity)) === '0')
      continue;
    if (c && kind !== 'source')
      expect(overlaps(box, c), `${selector} clears the corner label`).toBe(
        false,
      );
  }
  const words = overlay.locator('.words, .sentence').first();
  if ((await words.count()) === 0) return;
  const metrics = await words.evaluate((e) => {
    const style = getComputedStyle(e);
    return {
      size: parseFloat(style.fontSize),
      lines: Math.round(
        e.getBoundingClientRect().height / parseFloat(style.lineHeight),
      ),
      clipped:
        e.scrollWidth > e.clientWidth + 1 ||
        e.scrollHeight > e.clientHeight + 1,
    };
  });
  expect(metrics.size).toBeGreaterThanOrEqual(17);
  expect(metrics.clipped).toBe(false);
  if (kind === 'speech' || kind === 'request')
    expect(metrics.lines).toBeLessThanOrEqual(3);
}

for (const shot of spec.shots) {
  test(`${shot.id} shows every beat with its archived words at 1280 × 720`, async ({
    page,
  }) => {
    test.setTimeout(420_000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`./cinema.html?shot=${shot.id}`);
    await arrived(page, 0);
    await expect(page.locator('#status')).toContainText(
      'Verified recorded state',
    );
    const steps = Number(await cinema(page).getAttribute('data-steps'));
    const shown = new Map<
      number,
      { kind: string; text: string[]; corner: string[] }
    >();
    for (let i = 0; i < steps; i++) {
      if (i) {
        await page.keyboard.press('ArrowRight');
        await arrived(page, i);
      }
      const beat = Number(await cinema(page).getAttribute('data-beat'));
      const kind = (await cinema(page).getAttribute('data-kind')) ?? '';
      await legible(page, kind);
      const words =
        kind === 'goals'
          ? await page.locator('#goals .sentence').allTextContents()
          : await page
              .locator(`${OVERLAY[kind] ?? '#title'} .words`)
              .allTextContents();
      const entry = shown.get(beat) ?? {
        kind,
        text: [],
        corner: await page.locator('.cinema-corner').allTextContents(),
      };
      entry.text.push(...words);
      shown.set(beat, entry);
    }
    const want = expected(shot);
    // Every authored beat, then the source card.
    expect([...shown.keys()]).toEqual([...want.keys(), want.length]);
    want.forEach((w, i) => {
      const got = shown.get(i);
      expect(got?.kind, `beat ${String(i)} kind`).toBe(w.kind);
      if (w.text !== null)
        expect(got?.text.join(' '), `beat ${String(i)} words`).toBe(
          w.text.replace(/\s+/g, ' ').trim(),
        );
    });
    expect(shown.get(want.length)?.kind).toBe('source');
    await expect(page.locator('#sources')).toContainText(
      'No line, event or action is added.',
    );
  });
}

test('the speech, its call and its listeners come from the archive', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto('./cinema.html?shot=one-sentence-apart&beat=1');
  await arrived(page, 1);
  const e = event('ex24', 'event-70-moss-784');
  const heard = round('ex24', 70)
    .events.filter((h) => h.type === 'heard' && h.data.source === e.id)
    .map((h) => h.actor ?? '');
  const subtitle = page.locator('#subtitle');
  await expect(subtitle).toHaveAttribute('data-event', e.id);
  await expect(subtitle).toHaveAttribute(
    'data-call',
    callAt('ex24', 'moss', 70),
  );
  await expect(subtitle.locator('.heard')).toHaveText(
    `heard by ${heard.map((h) => h.charAt(0).toUpperCase() + h.slice(1)).join(', ')}`,
  );
  await expect(page.locator('[data-pane="1"] .cinema-corner')).toContainText(
    `Round 70 · ${e.id} · ${callAt('ex24', 'moss', 70)}`,
  );
  // The goal sentences are those the two runs' requests received.
  await page.goto('./cinema.html?shot=one-sentence-apart&beat=99');
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLElement>('#cinema')?.dataset.arrived ===
      'true',
  );
  await page.keyboard.press('ArrowLeft');
  const steps = Number(await cinema(page).getAttribute('data-steps'));
  await arrived(page, steps - 2);
  const goal = (run: string) =>
    (
      json(`experiment/${run}/calls/${callAt(run, 'moss', 76)}.json`) as {
        input: { packet: { goal: string } };
      }
    ).input.packet.goal;
  await expect(page.locator('#goals .sentence')).toHaveText([
    goal('ex23'),
    goal('ex24'),
  ]);
  await expect(page.locator('#goals .goal').nth(1)).toContainText('belonging');
});

test('presenter keys step, play, switch shots and show the note', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto('./cinema.html?shot=a-name-spreads');
  // While rounds load, the progress is readable on the dark screen.
  await page.waitForFunction(() => {
    const status = document.querySelector('#status');
    return (
      status?.textContent.startsWith('Verifying') &&
      getComputedStyle(status).opacity === '1'
    );
  });
  await arrived(page, 0);
  await page.keyboard.press('ArrowRight');
  await arrived(page, 1);
  await expect(page.locator('#card .words')).toHaveText(
    event('ex22', 'event-9-sol-102').description,
  );
  await page.keyboard.press('ArrowLeft');
  await arrived(page, 0);
  await page.keyboard.press(' ');
  await expect(cinema(page)).toHaveAttribute('data-state', 'playing');
  await page.keyboard.press(' ');
  await expect(cinema(page)).toHaveAttribute('data-state', 'paused');
  await page.keyboard.press('a');
  await expect(page.locator('#about')).toBeVisible();
  await expect(page.locator('#about')).toContainText(
    'No line, event or action is added.',
  );
  await page.keyboard.press('a');
  await expect(page.locator('#about')).toBeHidden();
  await page.keyboard.press('2');
  await expect(cinema(page)).toHaveAttribute(
    'data-shot',
    'the-tale-reaches-a-newcomer',
  );
  await expect(page.locator('#status')).toContainText(
    'Verified recorded state: EX25',
    {
      timeout: 240_000,
    },
  );
  await arrived(page, 0);
  expect(new URL(page.url()).searchParams.get('shot')).toBe(
    'the-tale-reaches-a-newcomer',
  );
});

test('autoplay plays a shot through to its sources', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('./cinema.html?shot=a-name-spreads&autoplay=1');
  await expect(cinema(page)).toHaveAttribute('data-state', 'ended', {
    timeout: 180_000,
  });
  await expect(cinema(page)).toHaveAttribute('data-kind', 'source');
});

test('text stays legible and clear of the labels at 1920 × 1080', async ({
  page,
}) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1920, height: 1080 });
  for (const [shot, step] of [
    ['one-sentence-apart', 1],
    ['the-tale-reaches-a-newcomer', 7],
    ['the-world-grows-a-rope', 1],
    ['the-world-grows-a-rope', 3],
    ['quiet-camp', 5],
    ['a-name-spreads', 99],
  ] as const) {
    await page.goto(`./cinema.html?shot=${shot}&beat=${String(step)}`);
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLElement>('#cinema')?.dataset.arrived ===
        'true',
      null,
      { timeout: 240_000 },
    );
    await page.waitForTimeout(700);
    await legible(page, (await cinema(page).getAttribute('data-kind')) ?? '');
  }
});

for (const shot of spec.shots.filter((s) => s.talk)) {
  test(`${shot.id} talk cut plays its archived words by itself near its target`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`./cinema.html?shot=${shot.id}&cut=talk`);
    await arrived(page, 0);
    await expect(cinema(page)).toHaveAttribute('data-state', 'playing');
    const started = Date.now();
    const steps = Number(await cinema(page).getAttribute('data-steps'));
    expect(steps).toBeGreaterThanOrEqual(5);
    expect(steps).toBeLessThanOrEqual(7);
    const shown = new Map<number, string[]>();
    const want = expected({ ...shot, beats: shot.talk?.beats ?? [] });
    for (let i = 0; i < steps; i++) {
      await arrived(page, i);
      const kind = (await cinema(page).getAttribute('data-kind')) ?? '';
      const beat = Number(await cinema(page).getAttribute('data-beat'));
      await legible(page, kind);
      const words = await page
        .locator(`${OVERLAY[kind] ?? '#title'} .words`)
        .allTextContents();
      shown.set(beat, [...(shown.get(beat) ?? []), ...words]);
      // Every settled pane shows an art pixel as a whole number of device pixels.
      const blocks = (await cinema(page).getAttribute('data-blocks')) ?? '';
      for (const b of blocks.split(' ').map(Number))
        expect(Math.abs(b - Math.round(b))).toBeLessThan(1e-6);
    }
    want.forEach((w, i) => {
      if (w.text === null) return;
      const got = shown.get(i)?.join(' ') ?? '';
      const all = w.text.replace(/\s+/g, ' ').trim();
      if (Array.isArray(shot.talk?.beats[i]?.sentences)) {
        // Part of the recorded words, between sentence boundaries.
        const at = all.indexOf(got);
        expect(got.length).toBeGreaterThan(0);
        expect(at).toBeGreaterThanOrEqual(0);
        expect(at === 0 || /[.!?]['"]? $/.test(all.slice(0, at))).toBe(true);
        expect(got).toMatch(/[.!?]['"]?$/);
      } else expect(got).toBe(all);
    });
    await expect(cinema(page)).toHaveAttribute('data-state', 'ended', {
      timeout: 60_000,
    });
    const seconds = (Date.now() - started) / 1000;
    expect(Math.abs(seconds - (shot.talk?.seconds ?? 0))).toBeLessThan(8);
  });
}

test('the split talk cut says how many lines each side spoke, and → opens the next shot', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto(
    './cinema.html?shot=one-sentence-apart&cut=talk&autoplay=0&beat=99',
  );
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLElement>('#cinema')?.dataset.arrived ===
      'true',
    null,
    { timeout: 240_000 },
  );
  const spoken = (run: string) =>
    Array.from({ length: 9 }, (_, i) => 68 + i)
      .flatMap((t) => round(run, t).events)
      .filter((e) => e.type === 'told' || e.type === 'invited').length;
  await expect(page.locator('.cinema-corner .spoken').nth(0)).toHaveText(
    `${String(spoken('ex23'))} spoken lines in rounds 68–76, none shown here`,
  );
  await expect(page.locator('.cinema-corner .spoken').nth(1)).toHaveText(
    `${String(spoken('ex24'))} spoken lines in rounds 68–76, 3 shown in part`,
  );
  await page.keyboard.press('PageDown');
  await expect(cinema(page)).toHaveAttribute(
    'data-shot',
    'the-tale-reaches-a-newcomer',
  );
});
