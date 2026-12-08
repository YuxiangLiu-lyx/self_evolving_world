import { describe, expect, it } from 'vitest';
import {
  isGoing,
  providerSummary,
  roleSummary,
  worldSummary,
} from '../src/world-launcher-model.js';
import type { RunSettings } from '../src/world-launcher-model.js';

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
