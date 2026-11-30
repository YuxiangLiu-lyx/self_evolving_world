import { expect, it } from 'vitest';
import type { V7Cursor, V7Event } from '@self-evolving-world/world-core';
import {
  attendanceRecords,
  callAttribution,
  speechPreview,
  speechRecords,
} from '../src/continuous-speech.js';

const event = (
  e: Partial<V7Event> & Pick<V7Event, 'id' | 'type'>,
): V7Event => ({
  tick: 7,
  actor: null,
  interface: null,
  success: true,
  description: '',
  position: null,
  target: null,
  data: {},
  ...e,
});
const cursor = (startedAt: number) => ({ startedAt }) as V7Cursor;

it('reads spoken words, messages and invitations with their exact text and listeners', () => {
  const events = [
    event({
      id: 'e1',
      type: 'told',
      actor: 'moss',
      description: 'Hello there.',
      position: { x: 1, y: 2 },
      data: { text: 'Hello there.', by: 'moss' },
    }),
    event({
      id: 'h1',
      type: 'heard',
      actor: 'sol',
      data: { from: 'moss', text: 'Hello there.', source: 'e1' },
    }),
    event({
      id: 'h2',
      type: 'heard',
      actor: 'kai',
      data: { from: 'moss', text: 'Hello there.', source: 'e1' },
    }),
    event({
      id: 'm1',
      type: 'message',
      actor: 'kai',
      description: 'Body only.',
      target: 'sol',
      data: { recipient: 'sol', subject: 'A subject' },
    }),
    event({
      id: 'i1',
      type: 'invited',
      actor: 'lin',
      description: 'Lin invited listeners to meet at (3, 4) at round 9.',
      data: { text: '', sign: 's1', meeting: { x: 3, y: 4, round: 9 } },
    }),
    event({
      id: 'f1',
      type: 'told',
      actor: 'wren',
      success: false,
      data: { text: 'Never said.' },
    }),
  ];
  const records = speechRecords(events, (actor) =>
    actor === 'moss' ? 'ordinary-3' : null,
  );
  expect(records.map((r) => [r.event, r.kind, r.text, r.listeners])).toEqual([
    ['e1', 'tell', 'Hello there.', ['sol', 'kai']],
    ['m1', 'message', 'Body only.', ['sol']],
    ['i1', 'invitation', '', []],
  ]);
  expect(records[0]?.call).toBe('ordinary-3');
  expect(records[1]?.subject).toBe('A subject');
  expect(records[2]?.meeting).toEqual({ x: 3, y: 4, round: 9 });
  expect(records[2]?.sign).toBe('s1');
});

it('attributes a round to the accepted call of the decision its cursor started from', () => {
  const call = callAttribution(
    [
      ['moss', 65, 'ordinary-129'],
      ['sol', 60, 'ordinary-110'],
    ],
    { moss: cursor(65), sol: cursor(61) },
  );
  expect(call('moss')).toBe('ordinary-129');
  // A fallback plan has no accepted call at its decision tick.
  expect(call('sol')).toBeNull();
  expect(call('kai')).toBeNull();
});

it('lists present people and those who came from elsewhere', () => {
  expect(
    attendanceRecords([
      event({
        id: 'a1',
        type: 'attendance',
        data: {
          invitation: 's1',
          host: 'moss',
          round: 18,
          present: ['lin', 'moss', 'sol'],
          came: ['lin'],
        },
      }),
    ]),
  ).toEqual([
    {
      event: 'a1',
      tick: 7,
      invitation: 's1',
      host: 'moss',
      round: 18,
      present: ['lin', 'moss', 'sol'],
      came: ['lin'],
      position: null,
    },
  ]);
});

it('shortens long text at a word boundary without rewriting it', () => {
  const text = `${'word '.repeat(40)}end`;
  const preview = speechPreview(text);
  expect(preview.truncated).toBe(true);
  expect(text.startsWith(preview.text)).toBe(true);
  expect(preview.text.length).toBeLessThanOrEqual(140);
  expect(speechPreview('short')).toEqual({ text: 'short', truncated: false });
});
