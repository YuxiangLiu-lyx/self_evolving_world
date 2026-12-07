import { describe, expect, it } from 'vitest';
import {
  ENGINE_ADVICE,
  matchesRecordingMath,
  mismatchMessage,
  warnAboutEngine,
} from '../src/engine-math.js';

// A hypot without V8's scaling and compensated sum, as other engines round it.
const naive = (a: number, b: number): number => Math.sqrt(a * a + b * b);

/** The parts of a document that the warning touches. */
function page(): { doc: Document; added: { text: string; role: string }[] } {
  const added: { text: string; role: string }[] = [];
  const doc = {
    createElement: () => {
      const node = {
        className: '',
        textContent: '',
        style: {},
        role: '',
        setAttribute(name: string, value: string) {
          if (name === 'role') node.role = value;
        },
      };
      return node;
    },
    body: {
      prepend: (node: { textContent: string; role: string }) => {
        added.push({ text: node.textContent, role: node.role });
      },
    },
  } as unknown as Document;
  return { doc, added };
}

describe('engine math', () => {
  it('recognises the recording engine: Node runs V8 like Google Chrome', () => {
    expect(matchesRecordingMath()).toBe(true);
    expect(matchesRecordingMath(Math.hypot)).toBe(true);
  });

  it('tells a differently rounded hypot apart', () => {
    expect(matchesRecordingMath(naive)).toBe(false);
    // One unit in the last place on one case is enough (the spacing near 18.9 is 2^-48).
    expect(
      matchesRecordingMath((a, b) =>
        a === 18.1 && b === 5.4
          ? Math.hypot(a, b) + 2 ** -48
          : Math.hypot(a, b),
      ),
    ).toBe(false);
  });

  it('adds the advice to a replay mismatch only when the math differs', () => {
    expect(mismatchMessage(206, true)).toBe('Replay mismatch at 206.');
    expect(mismatchMessage(206)).toBe('Replay mismatch at 206.');
    expect(mismatchMessage(206, false)).toBe(
      `Replay mismatch at 206. ${ENGINE_ADVICE}`,
    );
    expect(ENGINE_ADVICE).toContain('Google Chrome');
  });

  it('warns at the top of the page only in a browser whose math differs', () => {
    const chrome = page();
    expect(warnAboutEngine(chrome.doc, true)).toBeNull();
    expect(chrome.added).toEqual([]);
    const safari = page();
    expect(warnAboutEngine(safari.doc, false)).not.toBeNull();
    expect(safari.added).toEqual([{ text: ENGINE_ADVICE, role: 'alert' }]);
  });
});
