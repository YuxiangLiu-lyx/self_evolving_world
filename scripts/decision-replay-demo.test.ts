import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { continuousRead } from './continuous-store.js';
import {
  DEMO_STATE,
  WIDTH,
  bestCase,
  runDemo,
  stepText,
} from './decision-replay-demo.js';
import type { R2Case } from './decision-replay-report.js';
import { REPLAY_DIRECTORY } from './decision-replay-run.js';
import type { DecisionRecord } from './decision-replay-run.js';
import { PREREGISTRATION } from './decision-replay.js';
import type { Preregistration } from './decision-replay.js';

const root = process.cwd();
const value = continuousRead<Preregistration>(
  resolve(root, `${PREREGISTRATION}.json`),
);
const stored = (path: string) =>
  continuousRead<DecisionRecord>(resolve(root, REPLAY_DIRECTORY, path));
async function shown(
  study: 'r1' | 'r2',
  live: ((study: 'r1' | 'r2', key: string) => Promise<DecisionRecord>) | null,
): Promise<string> {
  const lines: string[] = [];
  await runDemo({
    root,
    study,
    value,
    live,
    print: (text) => {
      lines.push(text);
    },
  });
  return lines.join('\n');
}
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('demonstration', () => {
  it('prints the stored answers of both goals and the result of all states', async () => {
    const text = await shown('r1', null);
    for (const arm of ['old', 'open']) {
      const { result } = stored(
        `r1-goal/responses/${String(DEMO_STATE)}-${arm}-1.json`,
      );
      if (result.status !== 'plan') throw new Error('Expected a plan.');
      expect(flat(text)).toContain(`"${result.plan.intention}"`);
      for (const step of result.plan.steps)
        expect(flat(text)).toContain(flat(stepText(step)));
    }
    expect(text.match(/\[STORED ANSWER/g)).toHaveLength(2);
    expect(text).not.toContain('LIVE');
    expect(flat(text)).toContain(
      'No measurable effect of the goal sentence on a single decision.',
    );
    // Large print needs short lines.
    for (const line of text.split('\n'))
      expect(line.length).toBeLessThanOrEqual(WIDTH);
  });

  it('labels a live answer, and a stored one when the call fails', async () => {
    const asked: string[] = [];
    const text = await shown('r1', (study, key) => {
      asked.push(`${study} ${key}`);
      return asked.length === 1
        ? Promise.resolve(stored(`r1-goal/responses/${key}.json`))
        : Promise.reject(new Error('The call failed.'));
    });
    expect(asked).toEqual([
      `r1 ${String(DEMO_STATE)}-old-1`,
      `r1 ${String(DEMO_STATE)}-open-1`,
    ]);
    expect(text.indexOf('[LIVE ANSWER]')).toBeGreaterThan(0);
    expect(flat(text)).toContain('No live answer: The call failed.');
    expect(text.indexOf('[STORED ANSWER')).toBeGreaterThan(
      text.indexOf('[LIVE ANSWER]'),
    );
  });

  it('prints the clearest transmission case with and without the item', async () => {
    const text = flat(await shown('r2', null));
    expect(text).toContain('comes from Moss and Lin');
    expect(text).toContain('=> The plan takes up the heard words.');
    expect(text).toContain('=> The plan does not take up the heard words.');
    expect(text).toContain('as recorded 8 of 8, with the item removed 0 of 8');
    expect(text.match(/\[STORED ANSWER/g)).toHaveLength(2);
  });

  it('takes the case with the largest difference', () => {
    const given = (
      id: string,
      originalMinusAblated: number | null,
    ): R2Case => ({
      id,
      title: id,
      arms: [],
      originalMinusAblated,
      fisher: 1,
      verdict: 'fails',
    });
    expect(
      bestCase([given('a', null), given('b', 0.5), given('c', 0.5)]).id,
    ).toBe('b');
  });
});
