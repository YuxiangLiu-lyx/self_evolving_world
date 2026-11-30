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
