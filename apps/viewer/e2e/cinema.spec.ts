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
    if (b.stats !== undefined) return { kind: 'stats', text: null };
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
  stats: '#stats',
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
  if (kind === 'stats') {
    // Nothing on the card is cut off, and its smallest text stays readable.
    const card = await overlay.evaluate((e) => ({
      clipped: e.scrollHeight > e.clientHeight + 1,
      smallest: Math.min(
        ...[...e.querySelectorAll('*')]
          .filter((x) => x.childElementCount === 0 && x.textContent.trim())
          .map((x) => parseFloat(getComputedStyle(x).fontSize)),
      ),
    }));
    expect(card.clipped).toBe(false);
    expect(card.smallest).toBeGreaterThanOrEqual(11);
  }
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
    const seen = new Set<string>();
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
      // The first step of each kind is also checked at 1920 × 1080, in the same page.
      if (!seen.has(kind)) {
        seen.add(kind);
        await page.setViewportSize({ width: 1920, height: 1080 });
        await page.waitForTimeout(400);
        await legible(page, kind);
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.waitForTimeout(300);
      }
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
    // The goal card shows the sentences the runs' requests received.
    shot.beats.forEach((b, i) => {
      if (typeof b.goals !== 'string') return;
      const actor = b.goals;
      expect(shown.get(i)?.text).toEqual(
        shot.panes.map(
          ({ run }) =>
            (
              json(
                `experiment/${run}/calls/${callAt(run, actor, Number(b.round))}.json`,
              ) as { input: { packet: { goal: string } } }
            ).input.packet.goal,
        ),
      );
    });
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
});

/** Tokens per actor-round of a whole archive, read here independently of the build. */
function perActorRound(run: string): { value: number; through: number } {
  const index = json(`experiment/${run}/replay.json`) as {
    segments: { path: string }[];
  };
  const recorded = index.segments.flatMap(
    (s) =>
      (
        json(`experiment/${run}/${s.path}`) as {
          rounds: { tick: number; actions: Record<string, unknown> }[];
        }
      ).rounds,
  );
  const execution = json(`experiment/${run}/execution.json`) as {
    attempts: {
      usage?: { inputTokens: number; outputTokens: number };
      reservedTokens: number;
    }[];
  };
  const tokens = execution.attempts.reduce(
    (a, x) =>
      a +
      (x.usage ? x.usage.inputTokens + x.usage.outputTokens : x.reservedTokens),
    0,
  );
  const actorRounds = recorded.reduce(
    (a, r) => a + Object.keys(r.actions).length,
    0,
  );
  return {
    value: tokens / actorRounds,
    through: Math.max(...recorded.map((r) => r.tick)),
  };
}

for (const shot of spec.shots) {
  const authored = shot.beats.find((b) => b.stats !== undefined);
  if (!authored) continue;
  test(`${shot.id} shows the statistics of the archives`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`./cinema.html?shot=${shot.id}`);
    await arrived(page, 0);
    const run = shot.panes[0]?.run ?? '';
    const card = page.locator('#stats');
    const { through } = perActorRound(run);
    await expect(card).toHaveAttribute('data-through', String(through));
    await expect(card.locator('.eyebrow')).toContainText(
      `through round ${String(through)}`,
    );
    const initial = (
      json(
        `experiment/${run}/${(json(`experiment/${run}/replay.json`) as { segments: { path: string }[] }).segments[0]?.path ?? ''}`,
      ) as { initial: { actors: unknown[] } }
    ).initial;
    await expect(card.locator('[data-stat="rounds"] .value')).toHaveText(
      String(through),
    );
    const world = (
      json(`experiment/${run}/execution.json`) as {
        world: { actors: { vitals: { health: number } }[] };
      }
    ).world;
    await expect(card.locator('[data-stat="people"] .value')).toHaveText(
      String(world.actors.length),
    );
    await expect(card.locator('[data-stat="people"] .note')).toContainText(
      `${String(initial.actors.length)} from the start`,
    );
    await expect(card.locator('[data-stat="alive"] .value')).toHaveText(
      String(world.actors.filter((a) => a.vitals.health > 0).length),
    );
    const baselines =
      (authored.stats as { baselines?: string[] }).baselines ?? [];
    for (const id of [run, ...baselines])
      await expect(card.locator(`.bar[data-run="${id}"] .value`)).toHaveText(
        Math.round(perActorRound(id).value).toLocaleString('en-US'),
      );
  });
}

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
  // 0 opens the tenth shot.
  await page.keyboard.press('0');
  await expect(cinema(page)).toHaveAttribute(
    'data-shot',
    spec.shots[9]?.id ?? '',
  );
});

test('the talk cut numbers and opens only its own shots', async ({ page }) => {
  test.setTimeout(240_000);
  const talks = spec.shots.filter((s) => s.talk).map((s) => s.id);
  const at = talks.indexOf('the-cold-basin');
  // From the last screen of one talk shot, a clicker press opens the next talk shot.
  await page.goto(
    './cinema.html?shot=the-cold-basin&cut=talk&autoplay=0&beat=99',
  );
  await expect(cinema(page)).toHaveAttribute('data-steps', /^[1-9]\d*$/);
  const steps = Number(await cinema(page).getAttribute('data-steps'));
  await arrived(page, steps - 1);
  await page.keyboard.press('ArrowRight');
  await expect(cinema(page)).toHaveAttribute('data-shot', talks[at + 1] ?? '');
  await arrived(page, 0);
  await expect(page.locator('#title .eyebrow')).toHaveText(
    `Shot ${String(at + 2)} of ${String(talks.length)}`,
  );
  // A digit picks a talk shot by its place in the talk cut.
  await page.keyboard.press(String(talks.length));
  await expect(cinema(page)).toHaveAttribute('data-shot', talks.at(-1) ?? '');
});

test('autoplay plays a shot through to its sources', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('./cinema.html?shot=a-name-spreads&autoplay=1');
  await expect(cinema(page)).toHaveAttribute('data-state', 'ended', {
    timeout: 180_000,
  });
  await expect(cinema(page)).toHaveAttribute('data-kind', 'source');
});

for (const shot of spec.shots.filter((s) => s.talk)) {
  test(`${shot.id} talk cut shows its archived words near its target time`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1280, height: 720 });
    // Every shot is stepped by hand, so checks never race the playback. One of them starts
    // by itself, as in a talk, and is then played through against the page's own plan.
    const real = shot.id === 'the-tale-reaches-a-newcomer';
    await page.goto(
      `./cinema.html?shot=${shot.id}&cut=talk${real ? '' : '&autoplay=0'}`,
    );
    await arrived(page, 0);
    const steps = Number(await cinema(page).getAttribute('data-steps'));
    // A paused shot of one screen is already on its last screen, so it has ended.
    await expect(cinema(page)).toHaveAttribute(
      'data-state',
      real ? 'playing' : steps === 1 ? 'ended' : 'paused',
    );
    const planned = Number(await cinema(page).getAttribute('data-seconds'));
    expect(Math.abs(planned - (shot.talk?.seconds ?? 0))).toBeLessThan(8);
    if (real) await page.keyboard.press(' ');
    // A closing statistics card is a talk shot of its own, with one screen.
    const card = shot.talk?.beats.some((b) => b.stats !== undefined) ?? false;
    expect(steps).toBeGreaterThanOrEqual(card ? 1 : 5);
    expect(steps).toBeLessThanOrEqual(7);
    const shown = new Map<number, string[]>();
    const want = expected({ ...shot, beats: shot.talk?.beats ?? [] });
    for (let i = 0; i < steps; i++) {
      if (i) await page.keyboard.press('ArrowRight');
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
    if (shot.id === 'one-sentence-apart') {
      // Each side says how many lines it spoke; → at the end opens the next shot.
      const spoken = (run: string) =>
        Array.from({ length: 9 }, (_, i) => 68 + i)
          .flatMap((t) => round(run, t).events)
          .filter((e) => e.type === 'told' || e.type === 'invited').length;
      await expect(page.locator('.cinema-corner .spoken')).toHaveText([
        `${String(spoken('ex23'))} spoken lines in rounds 68–76, none shown here`,
        `${String(spoken('ex24'))} spoken lines in rounds 68–76, 3 shown in part`,
      ]);
      await page.keyboard.press('PageDown');
      await expect(cinema(page)).toHaveAttribute(
        'data-shot',
        'the-tale-reaches-a-newcomer',
      );
    }
    if (!real) return;
    await page.keyboard.press('Home');
    await arrived(page, 0);
    await page.keyboard.press(' ');
    const started = Date.now();
    await expect(cinema(page)).toHaveAttribute('data-state', 'ended', {
      timeout: 90_000,
    });
    const seconds = (Date.now() - started) / 1000;
    expect(Math.abs(seconds - planned)).toBeLessThan(6);
  });
}
