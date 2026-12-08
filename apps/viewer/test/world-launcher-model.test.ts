import { describe, expect, it } from 'vitest';
import type { SpeechRecord } from '../src/continuous-speech.js';
import {
  BANNER_MS,
  capabilityName,
  grownKey,
  grownSoFar,
  holdWords,
  isGoing,
  separateBoxes,
  providerSummary,
  roleSummary,
  WORDS_MS,
  worldSummary,
} from '../src/world-launcher-model.js';
import type {
  HeldWords,
  RequestStatus,
  RunSettings,
} from '../src/world-launcher-model.js';

const DEMO: RunSettings = {
  people: [
    { name: 'Lin', leaning: 'freedom' },
    { name: 'Moss', leaning: 'belonging' },
    { name: 'Sol', leaning: 'beauty' },
  ],
  goal: 'Keep yourself healthy and safe.',
  layout: { kind: 'ring' },
  rounds: 30,
  budget: { decision: 120, world: 20, developer: 40 },
  roles: {
    decision: { kind: 'chatgpt-signin', model: 'gpt-6.1-sol' },
    world: { kind: 'chatgpt-signin', model: 'gpt-6.1-sol' },
    developer: {
      mode: 'built-in',
      provider: { kind: 'chatgpt-signin', model: 'gpt-6.1-sol' },
      turns: 8,
      validations: 4,
      minutes: 10,
    },
  },
};

describe('launcher page text', () => {
  it('names every role with its provider and model in one line before Start', () => {
    expect(roleSummary(DEMO)).toBe(
      'Decision agents: ChatGPT sign-in, gpt-6.1-sol · World Agent: ChatGPT sign-in, gpt-6.1-sol · Developer: built-in on ChatGPT sign-in, gpt-6.1-sol (8 replies, 10 min per handoff)',
    );
    expect(worldSummary(DEMO)).toBe('3 people, 30 rounds, ring layout');
    const mixed: RunSettings = {
      ...DEMO,
      layout: { kind: 'random', seed: 11 },
      roles: {
        decision: {
          kind: 'anthropic',
          model: 'claude-haiku-5-5',
          effort: 'low',
        },
        world: {
          kind: 'openai-compatible',
          model: 'qwen3:32b',
          baseUrl: 'http://localhost:11434/v1',
        },
        developer: {
          mode: 'cli',
          cli: 'codex',
          turns: 12,
          validations: 4,
          minutes: 30,
        },
      },
    };
    expect(roleSummary(mixed)).toBe(
      'Decision agents: Anthropic, claude-haiku-5-5 (low effort) · World Agent: OpenAI-compatible at localhost:11434, qwen3:32b · Developer: Codex CLI, its default model (12 replies, 30 min per handoff)',
    );
    expect(worldSummary(mixed)).toBe(
      '3 people, 30 rounds, random layout (seed 11)',
    );
    expect(providerSummary({ kind: 'openai-compatible', model: '' })).toBe(
      'OpenAI-compatible, no model',
    );
  });
  it('treats running, developing and stopping as going', () => {
    expect(['running', 'developing', 'stopping'].every(isGoing)).toBe(true);
    expect(
      ['stopped', 'complete', 'failed', '', null, undefined].some(isGoing),
    ).toBe(false);
  });
});

const said = (
  event: string,
  speaker: string,
  tick: number,
  text = 'Hello.',
): SpeechRecord => ({
  event,
  tick,
  kind: 'tell',
  speaker,
  text,
  subject: null,
  listeners: [],
  position: null,
  meeting: null,
  sign: null,
  call: null,
});

describe('live words and grown capabilities', () => {
  it('shows each person’s latest words for a few seconds, once', () => {
    const held = new Map<string, HeldWords>();
    const first = [
      said('e1', 'lin', 4),
      said('e2', 'lin', 5),
      said('e3', 'moss', 5),
    ];
    // Lin's later words replace the earlier ones; one bubble per person.
    expect(holdWords(held, first, 1000).map((r) => r.event)).toEqual([
      'e2',
      'e3',
    ]);
    // The same recent words on the next poll keep their first time.
    expect(holdWords(held, first, 1000 + WORDS_MS - 1)).toHaveLength(2);
    expect(holdWords(held, first, 1000 + WORDS_MS)).toEqual([]);
    // Words already shown do not come back while they stay among the recent words.
    expect(holdWords(held, first, 1000 + 3 * WORDS_MS)).toEqual([]);
    // New words do.
    const next = [...first, said('e4', 'moss', 6, 'Over here.')];
    expect(
      holdWords(held, next, 1000 + 3 * WORDS_MS).map((r) => r.text),
    ).toEqual(['Over here.']);
  });
  it('lists registered capabilities in round order, by the requester’s words', () => {
    const requests: RequestStatus[] = [
      {
        tick: 9,
        actor: 'moss',
        name: 'tie a knot',
        ability: 'cord-knot@1',
        status: 'registered',
      },
      {
        tick: 3,
        actor: 'lin',
        name: 'count apples',
        ability: 'apple-count@1',
        status: 'registered',
      },
      { tick: 4, actor: 'sol', name: 'fly', ability: null, status: 'rejected' },
      {
        tick: 5,
        actor: 'sol',
        name: 'rest',
        ability: 'rest@1',
        status: 'reused',
      },
    ];
    const grown = grownSoFar(requests);
    expect(grown.map(capabilityName)).toEqual(['apple-count@1', 'cord-knot@1']);
    expect(grown.map(grownKey)).toEqual([
      '3|lin|apple-count@1',
      '9|moss|cord-knot@1',
    ]);
    expect(
      capabilityName({
        tick: 1,
        actor: 'a',
        name: '',
        ability: null,
        status: 'registered',
      }),
    ).toBe('a capability');
    expect(BANNER_MS).toBe(10_000);
  });
});

describe('bubbles of people standing close together', () => {
  it('moves overlapping bubbles apart, up when there is room and down otherwise', () => {
    const box = (left: number, top: number) => ({
      left,
      top,
      width: 200,
      height: 60,
    });
    // Three people side by side: the second and third bubbles move above the first.
    expect(
      separateBoxes([box(100, 200), box(150, 205), box(120, 210)], 600),
    ).toEqual([200, 134, 68]);
    // No room above: below the one it overlaps.
    expect(separateBoxes([box(100, 10), box(150, 20)], 600)).toEqual([10, 76]);
    // Bubbles apart from each other stay where they are.
    expect(separateBoxes([box(0, 100), box(400, 100)], 600)).toEqual([
      100, 100,
    ]);
  });
});
