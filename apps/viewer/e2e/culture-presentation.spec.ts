import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './validators.js';

/*
 * Culture presentation checks. Expected values are read here directly from the
 * retained archives with code independent of the viewer modules under test.
 */
const root = process.cwd();
interface ArchiveEvent {
  id: string;
  tick: number;
  actor: string | null;
  type: string;
  success: boolean;
  description: string;
  target: string | null;
  data: Record<string, unknown>;
}
interface ArchiveRound {
  tick: number;
  events: ArchiveEvent[];
  tasks: Record<string, { startedAt: number }>;
}
const json = (path: string): unknown =>
  JSON.parse(readFileSync(resolve(root, path), 'utf8')) as unknown;
const roundCache = new Map<string, ArchiveRound[]>();
function archiveRound(run: string, tick: number): ArchiveRound {
  let rounds = roundCache.get(run);
  if (!rounds) {
    const index = json(`experiment/${run}/replay.json`) as {
      segments: { path: string }[];
    };
    rounds = index.segments.flatMap(
      (s) =>
        (json(`experiment/${run}/${s.path}`) as { rounds: ArchiveRound[] })
          .rounds,
    );
    roundCache.set(run, rounds);
  }
  const round = rounds.find((r) => r.tick === tick);
  if (!round) throw new Error(`No round ${String(tick)} in ${run}.`);
  return round;
}
function acceptedCall(run: string, actor: string, tick: number): string | null {
  const execution = json(`experiment/${run}/execution.json`) as {
    attempts: {
      id: string;
      role: string;
      actor: string;
      tick: number;
      status: string;
    }[];
  };
  return (
    execution.attempts
      .filter(
        (a) =>
          a.role === 'ordinary' &&
          a.status === 'accepted' &&
          a.actor === actor &&
          a.tick === tick,
      )
      .at(-1)?.id ?? null
  );
}
interface ExpectedSpeech {
  event: string;
  speaker: string;
  text: string;
  listeners: string[];
  call: string | null;
}
function expectedSpeech(run: string, tick: number): ExpectedSpeech[] {
  const round = archiveRound(run, tick);
  return round.events
    .filter(
      (e) =>
        e.success && e.actor && ['told', 'invited', 'message'].includes(e.type),
    )
    .map((e) => {
      const speaker = e.actor ?? '';
      const cursor = round.tasks[speaker];
      return {
        event: e.id,
        speaker,
        text:
          e.type === 'message'
            ? e.description
            : typeof e.data.text === 'string'
              ? e.data.text
              : '',
        listeners:
          e.type === 'message'
            ? [
                typeof e.data.recipient === 'string'
                  ? e.data.recipient
                  : (e.target ?? ''),
              ]
            : round.events
                .filter((h) => h.type === 'heard' && h.data.source === e.id)
                .map((h) => h.actor ?? ''),
        call: cursor ? acceptedCall(run, speaker, cursor.startedAt) : null,
      };
    });
}
async function openRound(
  page: Page,
  run: string,
  tick: number,
  actor: string,
): Promise<void> {
  await page.goto(
    `/observatory.html?experiment=${run}&round=${String(tick)}&actor=${actor}`,
  );
  await expect(page.locator('#round')).toHaveText(
    new RegExp(`^${String(tick)} / `),
    { timeout: 120_000 },
  );
  await expect(page.locator('#status')).toContainText('Verified', {
    timeout: 120_000,
  });
}

const ANCHORS: [string, number, string][] = [
  ['ex24', 70, 'moss'],
  ['ex20', 12, 'moss'],
  ['ex16', 270, 'kai'],
  ['ex25', 201, 'bram'],
  ['ex26', 55, 'sol'],
];
for (const [run, tick, actor] of ANCHORS)
  test(`${run} round ${String(tick)} shows every archived word with its listeners and call`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const expected = expectedSpeech(run, tick);
    expect(expected.length).toBeGreaterThan(0);
    await openRound(page, run, tick, actor);
    const bubbles = page.locator('#speech-bubbles [data-speech-event]');
    await expect(bubbles).toHaveCount(expected.length);
    for (const speech of expected) {
      const bubble = page.locator(
        `#speech-bubbles [data-speech-event="${speech.event}"]`,
      );
      await expect(bubble).toHaveAttribute('data-call', speech.call ?? '');
      await expect(bubble).toHaveAttribute('data-speaker', speech.speaker);
      await expect(bubble).toHaveAttribute(
        'data-listeners',
        speech.listeners.join(' '),
      );
      await expect(bubble.locator('.speech-source')).toHaveText(
        `Round ${String(tick)} · ${speech.call ?? 'no call'} · ${speech.event}`,
      );
      const entry = page.locator(
        `#speech-list [data-speech-entry="${speech.event}"]`,
      );
      // The list keeps the exact archived string, never a paraphrase.
      expect(await entry.locator('.speech-text').textContent()).toBe(
        speech.text,
      );
      for (const listener of speech.listeners)
        await expect(
          page.locator(
            `#speech-layer [data-listener="${listener}"][data-source="${speech.event}"]`,
          ),
        ).toHaveCount(1);
    }
  });

test('long words are shortened in the bubble and the full archived text opens on request', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const [speech] = expectedSpeech('ex24', 70);
  if (!speech) throw new Error('Missing ex24 round-70 speech.');
  expect(speech.text.length).toBeGreaterThan(140);
  await openRound(page, 'ex24', 70, 'moss');
  const bubble = page.locator(
    `#speech-bubbles [data-speech-event="${speech.event}"]`,
  );
  const short = (await bubble.locator('.speech-text').textContent()) ?? '';
  expect(short.endsWith(' …')).toBe(true);
  expect(speech.text.startsWith(short.slice(0, -2))).toBe(true);
  await bubble.getByRole('button', { name: 'Full text' }).click();
  expect(await bubble.locator('.speech-text').textContent()).toBe(speech.text);
  await bubble.getByRole('button', { name: 'Shorter' }).click();
  expect(await bubble.locator('.speech-text').textContent()).toBe(short);
  await page.locator('#speech-toggle').click();
  await expect(page.locator('#speech-bubbles')).toBeHidden();
  await expect(page.locator('#speech-layer')).toBeHidden();
  await expect(page.locator('#speech-list')).toBeVisible();
  await page.locator('#speech-toggle').click();
  await expect(bubble).toBeVisible();
});

test('an invitation shows its place and round, and attendance highlights the people present', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const invited = archiveRound('ex20', 12).events.find(
    (e) => e.type === 'invited',
  );
  if (!invited) throw new Error('Missing ex20 invitation.');
  const meeting = invited.data.meeting as {
    x: number;
    y: number;
    round: number;
  };
  const sign = invited.data.sign as string;
  await openRound(page, 'ex20', 12, 'moss');
  await expect(
    page.locator(`#speech-layer [data-meeting="${sign}"]`),
  ).toHaveCount(1);
  await expect(
    page.locator(`#speech-bubbles [data-speech-event="${invited.id}"]`),
  ).toContainText(
    `Meet at (${String(meeting.x)}, ${String(meeting.y)}) · round ${String(meeting.round)}`,
  );
  const attendance = archiveRound('ex20', meeting.round).events.find(
    (e) => e.type === 'attendance' && e.data.invitation === sign,
  );
  if (!attendance) throw new Error('Missing ex20 attendance.');
  const present = attendance.data.present as string[];
  const came = attendance.data.came as string[];
  await page.locator('#time').fill(String(meeting.round));
  await expect(page.locator('#round')).toHaveText(
    new RegExp(`^${String(meeting.round)} / `),
    { timeout: 120_000 },
  );
  const ids = (selector: string, attribute: string) =>
    page
      .locator(selector)
      .evaluateAll(
        (nodes, name) => nodes.map((n) => n.getAttribute(name)).sort(),
        attribute,
      );
  await expect
    .poll(() => ids('#speech-layer [data-present]', 'data-present'))
    .toEqual([...present].sort());
  expect(await ids('#speech-layer [data-came]', 'data-came')).toEqual(
    [...came].sort(),
  );
  await expect(
    page.locator(`#speech-list [data-attendance-entry="${attendance.id}"]`),
  ).toContainText(
    `Round ${String(meeting.round)} · ${attendance.id} · ${sign}`,
  );
});

/* Timeline and highlight bookmarks. Expected marks are recomputed here from the
 * verification files and the archive, independently of the build script. */
const GROUPS: Record<string, string[]> = {
  naming: ['naming', 'name-adoption'],
  narrative: ['narrative'],
  continuation: ['narrative-continuation'],
  norm: ['norm', 'norm-repetition'],
  invitation: ['invitation'],
  work: ['valued-object'],
};
function expectedMarks(run: string, labels: string): string[] {
  const verification = json(
    `docs/presentation/labels/${labels}/verification.json`,
  ) as {
    entries: {
      item: string;
      verdict: string;
      categories: string[];
      confirmed?: string[];
    }[];
  };
  const positives = json(
    `docs/presentation/labels/${labels}/positives.json`,
  ) as { items: { id: string; event: string | null }[] };
  const marks: string[] = [];
  for (const entry of verification.entries) {
    const verified =
      entry.verdict === 'agree'
        ? entry.categories
        : entry.verdict === 'partial'
          ? (entry.confirmed ?? [])
          : [];
    const event = positives.items.find((i) => i.id === entry.item)?.event;
    if (!event) continue;
    for (const [group, names] of Object.entries(GROUPS))
      if (verified.some((c) => names.includes(c)))
        marks.push(`${event} ${group}`);
  }
  const index = json(`experiment/${run}/replay.json`) as {
    segments: { path: string }[];
  };
  for (const s of index.segments)
    for (const round of (
      json(`experiment/${run}/${s.path}`) as { rounds: ArchiveRound[] }
    ).rounds)
      for (const e of round.events)
        if (e.type === 'attendance') marks.push(`${e.id} invitation`);
  return marks.sort();
}
const shownMarks = (page: Page) =>
  page
    .locator('#culture-timeline [data-timeline-mark]')
    .evaluateAll((nodes) =>
      nodes
        .map(
          (n) =>
            `${n.getAttribute('data-timeline-mark') ?? ''} ${n.getAttribute('data-category') ?? ''}`,
        )
        .sort(),
    );

for (const [run, labels, tick, actor] of [
  ['ex24', 'ex24-1-80', 70, 'moss'],
  ['ex16', 'ex16-1-400', 60, 'moss'],
  ['ex25', 'ex25-121-220', 190, 'bram'],
] as const)
  test(`${run} timeline marks exactly the verified labels of ${labels}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await openRound(page, run, tick, actor);
    await expect(page.locator('#culture-timeline')).toBeVisible();
    await expect
      .poll(() => shownMarks(page))
      .toEqual(expectedMarks(run, labels));
    await expect(page.locator('#culture-timeline .ct-note')).toContainText(
      `docs/presentation/labels/${labels}`,
    );
  });

test('a run without verified labels says so', async ({ page }) => {
  test.setTimeout(180_000);
  await openRound(page, 'ex17', 10, 'lin');
  await expect(page.locator('#culture-timeline .ct-note')).toHaveText(
    'No verified labels exist for this run; only attendance events are shown.',
  );
  await expect(
    page.locator('#culture-timeline [data-timeline-mark]'),
  ).toHaveCount(0);
});

test('clicking a timeline mark moves the replay to its round and person', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openRound(page, 'ex24', 10, 'lin');
  const mark = page.locator(
    '#culture-timeline [data-timeline-mark="event-73-kai-808"][data-category="continuation"]',
  );
  await mark.hover();
  await expect(page.locator('#culture-tooltip')).toContainText(
    'Round 73 · Kai',
  );
  await mark.click();
  // Moving from round 10 verifies 63 rounds; slower machines need more than the default wait.
  await expect(page.locator('#round')).toHaveText('73 / 80', {
    timeout: 120_000,
  });
  await expect(page.locator('#actor')).toHaveValue('kai');
  const entry = page.locator(
    '#culture-now [data-timeline-entry="event-73-kai-808"][data-category="continuation"]',
  );
  const event = archiveRound('ex24', 73).events.find(
    (e) => e.id === 'event-73-kai-808',
  );
  expect(await entry.locator('.ct-entry-text').textContent()).toBe(
    event?.data.text,
  );
  // Only showcase runs have a settlement map.
  await expect(page.locator('#settlement-map')).toBeHidden();
});

interface AuthoredBookmark {
  id: string;
  experiment: string;
  tick: number;
  actor: string;
  title: string;
  quotes: string[];
}
const AUTHORED = (
  json('docs/presentation/bookmarks.json') as { bookmarks: AuthoredBookmark[] }
).bookmarks;

test('every highlight has a bookmark link that opens its round with verbatim quotes', async ({
  page,
}) => {
  test.setTimeout(600_000);
  expect(AUTHORED.map((b) => b.id)).toHaveLength(20);
  for (const b of AUTHORED) {
    await page.goto(
      `/observatory.html?experiment=${b.experiment}&round=${String(b.tick)}&actor=${b.actor}&bookmark=${b.id}`,
    );
    await expect(page.locator('#round')).toHaveText(
      new RegExp(`^${String(b.tick)} / `),
      { timeout: 120_000 },
    );
    const card = page.locator(`#bookmark-card[data-bookmark="${b.id}"]`);
    await expect(card).toBeVisible();
    await expect(card.locator('h3')).toHaveText(b.title);
    expect(await card.locator('.bookmark-quote').allTextContents()).toEqual(
      b.quotes,
    );
    await expect(page.locator('#actor')).toHaveValue(b.actor);
  }
});

test('the highlight drawer opens a bookmark in another run', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openRound(page, 'ex16', 60, 'moss');
  await page.locator('#bookmarks-toggle').click();
  const links = page.locator('#bookmarks-panel [data-bookmark]');
  await expect(links).toHaveCount(20);
  expect(
    await links.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('href')),
    ),
  ).toEqual(
    AUTHORED.map(
      (b) =>
        `./observatory.html?experiment=${b.experiment}&round=${String(b.tick)}&actor=${b.actor}&bookmark=${b.id}`,
    ),
  );
  await page.locator('#bookmarks-panel [data-bookmark="C1"]').click();
  await expect(page.locator('#round')).toHaveText('190 / 220', {
    timeout: 120_000,
  });
  await expect(page.locator('#archive')).toHaveValue('ex25');
  await expect(
    page.locator('#bookmark-card[data-bookmark="C1"]'),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get('bookmark')).toBe('C1');
  await page.locator('#bookmark-card [data-bookmark-round="186"]').click();
  await expect(page.locator('#round')).toHaveText('186 / 220', {
    timeout: 120_000,
  });
  await expect(
    page.locator('#bookmark-card[data-bookmark="C1"]'),
  ).toBeVisible();
});

/* Goal sentence pairs, side by side at one shared round. */
async function paneSpeech(page: Page, side: string): Promise<string[]> {
  return page
    .locator(`[data-pane="${side}"] [data-speech-entry]`)
    .evaluateAll((nodes) =>
      nodes.map(
        (n) =>
          `${n.getAttribute('data-speech-entry') ?? ''} ${n.querySelector('.speech-text')?.textContent ?? ''}`,
      ),
    );
}
const expectedPane = (run: string, tick: number): string[] =>
  expectedSpeech(run, tick).map(
    (s) => `${s.event} ${s.text || '(no spoken note)'}`,
  );

test('a goal sentence pair replays both archives at the same round with their own words', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto('/observatory-compare.html?pair=ex23-ex24&round=70');
  await expect(page.locator('#status')).toHaveText(
    'Verified recorded state of both archives at round 70',
    { timeout: 120_000 },
  );
  await expect(page.locator('[data-pane="original"]')).toHaveAttribute(
    'data-run',
    'ex23',
  );
  await expect(page.locator('[data-pane="open"]')).toHaveAttribute(
    'data-run',
    'ex24',
  );
  for (const side of ['original', 'open'])
    await expect(page.locator(`[data-pane="${side}"]`)).toHaveAttribute(
      'data-tick',
      '70',
    );
  expect(await paneSpeech(page, 'original')).toEqual(expectedPane('ex23', 70));
  expect(await paneSpeech(page, 'open')).toEqual(expectedPane('ex24', 70));
  await expect(
    page.locator('[data-pane="open"] [data-speech-entry="event-70-moss-784"]'),
  ).toHaveAttribute('data-call', 'ordinary-129');
  await page.locator('#time').fill('73');
  await expect(page.locator('#status')).toHaveText(
    'Verified recorded state of both archives at round 73',
    { timeout: 120_000 },
  );
  expect(await paneSpeech(page, 'original')).toEqual(expectedPane('ex23', 73));
  expect(await paneSpeech(page, 'open')).toEqual(expectedPane('ex24', 73));
  // Events of each side are the archived events of that round, minus the listed exclusions.
  const shown = await page
    .locator('[data-pane="open"] .pane-events [data-event]')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-event')));
  expect(shown).toEqual(
    archiveRound('ex24', 73)
      .events.filter(
        (e) => !['heard', 'wellbeing', 'satisfaction'].includes(e.type),
      )
      .map((e) => e.id),
  );
});

test('a shorter run of a pair holds its last round and says so', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto('/observatory-compare.html?pair=ex21-ex22&round=60');
  await expect(page.locator('#status')).toHaveText(
    'Verified recorded state of both archives at round 60',
    { timeout: 120_000 },
  );
  await expect(page.locator('[data-pane="original"]')).toHaveAttribute(
    'data-tick',
    '44',
  );
  await expect(page.locator('[data-pane="original"] .pane-note')).toHaveText(
    'EX21 ended at round 44; its last round is shown.',
  );
  await expect(page.locator('[data-pane="open"]')).toHaveAttribute(
    'data-tick',
    '60',
  );
  await expect(page.locator('[data-pane="open"] .pane-note')).toBeHidden();
  await page.locator('#pair').selectOption('ex19-ex20');
  await expect(page.locator('[data-pane="open"]')).toHaveAttribute(
    'data-run',
    'ex20',
  );
  await expect(page.locator('#status')).toHaveText(
    'Verified recorded state of both archives at round 60',
    { timeout: 120_000 },
  );
  expect(new URL(page.url()).searchParams.get('pair')).toBe('ex19-ex20');
});

/* World growth: requests, World Agent decisions, handoffs, mastery and use, recomputed
 * here from execution.json, the World Agent calls, declarations and replay events. */
interface Attempt {
  id: string;
  role: string;
  actor: string;
  tick: number;
  status: string;
}
function expectedGrowth(run: string, tick: number) {
  const execution = json(`experiment/${run}/execution.json`) as {
    attempts: Attempt[];
    developments: { id: string; tick: number; status: string }[];
    world: { abilities: { id: string; revision: string }[] };
  };
  const final = execution.attempts
    .filter(
      (a) => a.role === 'world' && a.status === 'accepted' && a.tick === tick,
    )
    .map((a) => ({
      id: a.id,
      call: json(`experiment/${run}/calls/${a.id}.json`) as {
        input: {
          packet: {
            requests: Record<string, { args: Record<string, string> }>;
          };
        };
        response: { text: string };
      },
    }))
    .filter(
      (c) =>
        typeof (JSON.parse(c.call.response.text) as { result_json: unknown })
          .result_json === 'string',
    )
    .at(-1);
  if (!final)
    throw new Error(`No World Agent review at ${run} ${String(tick)}.`);
  const reviews = (
    JSON.parse(
      (JSON.parse(final.call.response.text) as { result_json: string })
        .result_json,
    ) as { reviews: { actor: string; decision: string }[] }
  ).reviews;
  const handoffs = execution.developments
    .filter((d) => d.tick === tick)
    .map((d) => ({
      ...d,
      packages: (
        json(`experiment/${run}/development/${d.id}-declaration.json`) as {
          packages: string[];
        }
      ).packages,
    }));
  const installed = handoffs
    .filter((h) => h.status === 'accepted')
    .flatMap((h) => h.packages);
  const index = json(`experiment/${run}/replay.json`) as {
    segments: { path: string }[];
  };
  const rounds = index.segments.flatMap(
    (s) =>
      (
        json(`experiment/${run}/${s.path}`) as {
          rounds: (ArchiveRound & {
            events: (ArchiveEvent & { interface: string | null })[];
          })[];
        }
      ).rounds,
  );
  const abilities = execution.world.abilities
    .filter((a) => installed.includes(a.revision))
    .map((a) => {
      const learned = rounds.flatMap((r) =>
        r.events
          .filter((e) => e.type === 'mastered' && e.data.ability === a.id)
          .map((e) => `${e.actor ?? ''}@${String(r.tick)}`),
      );
      const uses = new Map<string, Set<number>>();
      for (const r of rounds)
        for (const e of r.events)
          if (e.success && e.actor && e.interface === a.id)
            uses.set(e.actor, (uses.get(e.actor) ?? new Set()).add(r.tick));
      return {
        id: a.id,
        learned: learned.join(' '),
        uses: [...uses]
          .map(([actor, set]) => `${actor}:${String(set.size)}`)
          .join(' '),
      };
    });
  const requested = (actor: string) => {
    const round = rounds.find((r) => r.tick === tick + 1);
    const event = round?.events.find(
      (e) => e.type === 'requested' && e.actor === actor,
    );
    const start = round?.tasks[actor]?.startedAt;
    return {
      event: event?.id ?? null,
      call:
        event && start !== undefined ? acceptedCall(run, actor, start) : null,
    };
  };
  return {
    world: final.id,
    requests: Object.entries(final.call.input.packet.requests).map(
      ([actor, r]) => ({
        actor,
        name: r.args.name ?? '',
        function: r.args.function ?? '',
        decision: reviews.find((v) => v.actor === actor)?.decision ?? '',
        ...requested(actor),
      }),
    ),
    handoffs,
    abilities,
  };
}

for (const [run, tick, label] of [
  ['ex16', 221, "Wren's hand-twisted cord"],
  ['ex16', 234, "Wren's cord knot"],
  ['ex26', 154, "Kai's emergency food search"],
] as const)
  test(`world growth shows ${label} as recorded`, async ({ page }) => {
    test.setTimeout(180_000);
    const expected = expectedGrowth(run, tick);
    await openRound(page, run, tick + 1, expected.requests[0]?.actor ?? 'lin');
    const card = page.locator(
      `#world-growth [data-growth-tick="${String(tick)}"]`,
    );
    await expect(card).toHaveClass(/current/);
    await expect(card.locator('.growth-source').last()).toHaveText(
      `World Agent call ${expected.world}`,
    );
    for (const r of expected.requests) {
      const box = card.locator(`[data-requester="${r.actor}"]`);
      expect(await box.locator('[data-field="name"]').textContent()).toBe(
        r.name,
      );
      expect(await box.locator('[data-field="function"]').textContent()).toBe(
        r.function,
      );
      await expect(box.locator('.growth-decision')).toHaveAttribute(
        'data-decision',
        r.decision,
      );
      await expect(box.locator('.growth-source')).toHaveText(
        `Round ${String(tick + 1)} · ${r.call ?? 'no call'} · ${r.event ?? ''}`,
      );
    }
    for (const h of expected.handoffs)
      await expect(card.locator(`[data-handoff="${h.id}"] strong`)).toHaveText(
        `${h.id} · ${h.status} · ${h.packages.join(', ')}`,
      );
    expect(expected.abilities.length).toBeGreaterThan(0);
    for (const a of expected.abilities) {
      const box = card.locator(`[data-ability="${a.id}"]`);
      await expect(box.locator('.growth-learned')).toHaveAttribute(
        'data-learned',
        a.learned,
      );
      await expect(box.locator('.growth-uses')).toHaveAttribute(
        'data-uses',
        a.uses,
      );
    }
  });

test('world growth lists every review and handoff of a run and moves to a request round', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const execution = json('experiment/ex16/execution.json') as {
    attempts: Attempt[];
    developments: { tick: number }[];
  };
  const ticks = [
    ...new Set([
      ...execution.attempts
        .filter((a) => a.role === 'world' && a.status === 'accepted')
        .map((a) => a.tick),
      ...execution.developments.map((d) => d.tick),
    ]),
  ]
    .sort((a, b) => a - b)
    .map(String);
  await openRound(page, 'ex16', 100, 'wren');
  expect(
    await page
      .locator('#world-growth [data-growth-tick]')
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute('data-growth-tick')),
      ),
  ).toEqual(ticks);
  await expect(
    page.locator('#world-growth [data-growth-tick="221"]'),
  ).toHaveClass(/later/);
  await page.locator('#world-growth [data-growth-go="235"]').click();
  await expect(page.locator('#round')).toHaveText('235 / 400', {
    timeout: 120_000,
  });
  await expect(page.locator('#actor')).toHaveValue('wren');
  await expect(
    page.locator('#world-growth [data-growth-tick="234"]'),
  ).toHaveClass(/current/);
});

/* The lantern story line, recomputed from the verified labels of ex18 and ex25. */
function expectedStory(): { key: string; continues: string | null }[] {
  const parts: {
    key: string;
    run: string;
    tick: number;
    person: string;
    call: string;
    text: string;
    continuation: boolean;
    link: {
      item: string | null;
      tick: number;
      call: string;
      by: string;
    } | null;
  }[] = [];
  for (const [run, labels] of [
    ['ex18', 'ex18-1-120'],
    ['ex25', 'ex25-121-220'],
  ] as const) {
    const verification = json(
      `docs/presentation/labels/${labels}/verification.json`,
    ) as {
      entries: {
        item: string;
        tick: number;
        call: string;
        person: string;
        verdict: string;
        categories: string[];
        confirmed?: string[];
      }[];
    };
    const positives = json(
      `docs/presentation/labels/${labels}/positives.json`,
    ) as {
      items: {
        id: string;
        event: string | null;
        links: {
          field: string;
          item: string | null;
          tick: number;
          call: string;
          by: string;
        }[];
      }[];
    };
    for (const e of verification.entries) {
      const verified =
        e.verdict === 'agree'
          ? e.categories
          : e.verdict === 'partial'
            ? (e.confirmed ?? [])
            : [];
      const item = positives.items.find((i) => i.id === e.item);
      if (
        !item?.event ||
        !verified.some(
          (c) => c === 'narrative' || c === 'narrative-continuation',
        )
      )
        continue;
      const event = archiveRound(run, e.tick).events.find(
        (x) => x.id === item.event,
      );
      parts.push({
        key: `${run}/${e.item}`,
        run,
        tick: e.tick,
        person: e.person,
        call: e.call,
        text: typeof event?.data.text === 'string' ? event.data.text : '',
        continuation: verified.includes('narrative-continuation'),
        link: item.links.find((l) => l.field === 'continues') ?? null,
      });
    }
  }
  const parent = (p: (typeof parts)[number]) => {
    const l = p.link;
    if (!p.continuation || !l) return undefined;
    return l.item
      ? parts.find(
          (x) => x.run === p.run && x.key === `${p.run}/${l.item ?? ''}`,
        )
      : parts.find(
          (x) =>
            x.run !== p.run &&
            x.tick === l.tick &&
            x.call === l.call &&
            x.person === l.by,
        );
  };
  const members = new Set(
    parts
      .filter((p) => p.text.toLowerCase().includes('lantern'))
      .map((p) => p.key),
  );
  for (let grown = true; grown;) {
    grown = false;
    for (const p of parts) {
      const q = parent(p);
      if (!members.has(p.key) && q && members.has(q.key)) {
        members.add(p.key);
        grown = true;
      }
    }
  }
  return parts
    .filter((p) => members.has(p.key))
    .sort((a, b) => a.tick - b.tick || (a.key < b.key ? -1 : 1))
    .map((p) => {
      const q = parent(p);
      return { key: p.key, continues: q && members.has(q.key) ? q.key : null };
    });
}

test('the lantern story line joins verified parts across ex18 and ex25 and marks the newcomer', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const expected = expectedStory();
  await page.goto('/observatory-story.html?thread=lantern');
  await expect(page.locator('#status')).toHaveText(
    `The lantern story · ${String(expected.length)} verified parts`,
  );
  expect(
    await page
      .locator('[data-segment]')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-segment'))),
  ).toEqual(expected.map((p) => p.key));
  for (const p of expected) {
    const segment = page.locator(`[data-segment="${p.key}"]`);
    if (p.continues)
      await expect(segment.locator('[data-continues]')).toHaveAttribute(
        'data-continues',
        p.continues,
      );
    else await expect(segment.locator('[data-continues]')).toHaveCount(0);
  }
  await expect(page.locator('.story-edges [data-edge]')).toHaveCount(
    expected.filter((p) => p.continues).length,
  );
  // Only Bram's part is a newcomer's, and it continues Lin's round-186 part.
  await expect(page.locator('.story-segment.newcomer')).toHaveCount(1);
  const bram = page.locator('[data-segment="ex25/u0018"]');
  await expect(bram).toHaveClass(/newcomer/);
  await expect(bram.locator('.newcomer-badge')).toHaveText('Newcomer');
  await expect(bram.locator('[data-continues]')).toHaveAttribute(
    'data-continues',
    'ex25/u0015',
  );
  const event = archiveRound('ex25', 190).events.find(
    (e) => e.id === 'event-190-bram-2531',
  );
  expect(await bram.locator('.segment-text').textContent()).toBe(
    event?.data.text,
  );
  await expect(bram.locator('[data-call]')).toHaveAttribute(
    'href',
    'https://github.com/YuxiangLiu-lyx/self_evolving_world/blob/final-project-2026-11-28/experiment/ex25/calls/ordinary-143.json',
  );
  await bram.locator('[data-replay]').click();
  await expect(page.locator('#round')).toHaveText('190 / 220', {
    timeout: 120_000,
  });
  await expect(
    page.locator('#speech-bubbles [data-speech-event="event-190-bram-2531"]'),
  ).toHaveAttribute('data-call', 'ordinary-143');
});

/* The 3-minute cut of docs/presentation/demo-script.md, on a 1280 × 720 projector screen. */
async function onScreen(page: Page, selector: string): Promise<void> {
  // Within the window, allowing a pixel of rounding after scrollIntoView.
  await expect
    .poll(
      () =>
        page
          .locator(selector)
          .first()
          .evaluate((node) => {
            const box = node.getBoundingClientRect();
            return box.top >= -1 && box.bottom <= innerHeight + 1;
          }),
      { message: `${selector} is on the first screen` },
    )
    .toBe(true);
}
test('the 3-minute cut shows its key moments on the first screen of a 1280 × 720 window', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/observatory-compare.html?pair=ex23-ex24&round=70');
  await expect(page.locator('#status')).toHaveText(
    'Verified recorded state of both archives at round 70',
    { timeout: 120_000 },
  );
  await onScreen(
    page,
    '[data-pane="open"] [data-speech-entry="event-70-moss-784"]',
  );
  await onScreen(page, '[data-pane="original"] .pane-words');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.goto('/observatory-story.html?thread=lantern#segment-ex25-u0018');
  await expect(page.locator('#status')).toContainText('verified parts');
  await onScreen(page, '[data-segment="ex25/u0018"]');
  await page.goto(
    '/observatory.html?experiment=ex16&round=222&actor=wren#world-growth',
  );
  await expect(page.locator('#round')).toHaveText('222 / 400', {
    timeout: 120_000,
  });
  await onScreen(page, '#world-growth [data-growth-tick="221"]');
  await page.goto(
    '/observatory.html?experiment=ex16&round=400&actor=wren&bookmark=A4#bookmark-card',
  );
  await expect(page.locator('#round')).toHaveText('400 / 400', {
    timeout: 120_000,
  });
  await onScreen(page, '#bookmark-card[data-bookmark="A4"]');
  await expect(
    page.locator('#bookmark-card .bookmark-quote').nth(1),
  ).toHaveText(
    'The frapped 2-turn lashing held 10 N (separate) for 60 s between both hands.',
  );
});

/* The settlement map of a showcase run: positions are compared with the verified scene. */
test('a showcase run shows its settlement map through the replay round', async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const config = json('experiment/ex27/configuration.json') as {
    longDevelopment: { scenario: string };
  };
  expect(config.longDevelopment.scenario).toBe('culture-v2-showcase');
  const observed = (json('experiment/ex27/replay.json') as { observed: number })
    .observed;
  await openRound(page, 'ex27', 40, 'lin');
  const panel = page.locator('#settlement-map');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.map-round')).toHaveText(
    `EX27 · rounds 0–40 of ${String(observed)}`,
  );
  const positions = (selector: string, id: string) =>
    page
      .locator(selector)
      .evaluateAll(
        (nodes, attribute) =>
          nodes
            .map((n): [string, number, number] => [
              n.getAttribute(attribute) ?? '',
              Number(n.getAttribute('data-x')),
              Number(n.getAttribute('data-y')),
            ])
            .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
        id,
      );
  const scene = await positions(
    '#scene [data-scene-actor]',
    'data-scene-actor',
  );
  const marks = await positions(
    '#settlement-map [data-mark="now"]',
    'data-person',
  );
  expect(marks.map((m) => m[0])).toEqual(scene.map((s) => s[0]));
  for (const [i, [, x, y]] of marks.entries()) {
    expect(Math.abs(x - (scene[i]?.[1] ?? NaN))).toBeLessThan(0.006);
    expect(Math.abs(y - (scene[i]?.[2] ?? NaN))).toBeLessThan(0.006);
  }
  // The stage-1 record of ex27 reports no first contact through round 80.
  await expect(panel.locator('[data-mark="contact"]')).toHaveCount(0);
  await expect(panel.locator('.map-none')).toHaveText(
    'No first contact between groups through round 40',
  );
  const shot = async (name: string): Promise<void> => {
    const path = info.outputPath(`${name}.png`);
    await panel.screenshot({ path, animations: 'disabled' });
    await info.attach(`review:${name}`, { path, contentType: 'image/png' });
  };
  await shot('showcase-map-1440');
  await panel.locator('.map-go').click();
  await expect(page.locator('#round')).toHaveText(
    `${String(observed)} / ${String(observed)}`,
    { timeout: 120_000 },
  );
  await expect(panel.locator('.map-round')).toHaveText(
    `EX27 · rounds 0–${String(observed)}`,
  );
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await shot('showcase-map-1280');
  await page.goto('/observatory-story.html?thread=lantern');
  await expect(page.locator('#map-link')).toHaveAttribute(
    'href',
    `./observatory.html?experiment=ex27&round=${String(observed)}#settlement-map`,
  );
});
