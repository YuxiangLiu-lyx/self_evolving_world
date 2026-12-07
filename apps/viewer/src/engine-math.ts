/*
 * Whether this browser's math agrees with the engine the archives are verified with.
 *
 * A replaying page recomputes every saved round and compares its digest. ECMAScript leaves
 * the last bit of `Math.hypot`, `Math.sin`, `Math.exp` and similar functions to the engine.
 * The archives are recorded and verified with V8 (Node, Google Chrome and other Chromium
 * browsers). WebKit (Safari) and Firefox round about a third of `Math.hypot` results on
 * world distances differently, so some recorded rounds cannot be verified there even though
 * the archive is intact. These cases are distances on the maps; V8 returns the third value.
 */
const HYPOT_V8: readonly (readonly [number, number, number])[] = [
  [23.7, -9.7, 25.608201811138553],
  [50, -10.2, 51.02979521808804],
  [-63.2, 5, 63.39747629046444],
  [43.95, -10.1, 45.09559291105951],
  [2.05, 0.25, 2.065187642806338],
  [-70.55, -7.7, 70.96895448011051],
  [-62.95, -13.2, 64.31906793478899],
  [-58.1, -6, 58.408989034223154],
  [11.4, 0.4, 11.407015385279358],
  [4.45, -11.95, 12.751666557748443],
  [-40.05, 2.35, 40.11888582700172],
  [18.1, 5.4, 18.88835620163915],
];

/** Whether `hypot` returns V8's result, bit for bit, on every reference case. */
export function matchesRecordingMath(
  hypot: (a: number, b: number) => number = Math.hypot,
): boolean {
  return HYPOT_V8.every(([a, b, v8]) => Object.is(hypot(a, b), v8));
}

/** What a page says when this browser's math differs from the recording engine. */
export const ENGINE_ADVICE =
  'This browser rounds some math results differently from Google Chrome and Node, where these archives are verified, so some recorded rounds cannot be verified here. Open this page in Google Chrome or another Chromium browser (Microsoft Edge, Brave, Arc).';

/** The message of a replay mismatch, with the advice when the browser's math differs. */
export function mismatchMessage(
  tick: number,
  matches: boolean = matchesRecordingMath(),
): string {
  const base = `Replay mismatch at ${String(tick)}.`;
  return matches ? base : `${base} ${ENGINE_ADVICE}`;
}

/**
 * Shows the advice at the top of the page when this browser's math differs, before any
 * round is verified. Chromium browsers see nothing.
 */
export function warnAboutEngine(
  doc: Document = document,
  matches: boolean = matchesRecordingMath(),
): HTMLElement | null {
  if (matches) return null;
  const note = doc.createElement('p');
  note.className = 'engine-warning';
  note.setAttribute('role', 'alert');
  note.textContent = ENGINE_ADVICE;
  Object.assign(note.style, {
    position: 'fixed',
    zIndex: '2147483647',
    top: '0',
    left: '0',
    right: '0',
    margin: '0',
    padding: '10px 16px',
    background: '#7a1f12',
    color: '#fff',
    font: '600 15px/1.4 system-ui, sans-serif',
    textAlign: 'center',
  });
  doc.body.prepend(note);
  return note;
}
