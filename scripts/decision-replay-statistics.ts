/* Exact statistics for the decision replays; pure functions with unit tests. */

export interface Rate {
  count: number;
  total: number;
  /** Null when the total is zero. */
  rate: number | null;
  low: number | null;
  high: number | null;
}
const Z = 1.959963984540054;
/** A proportion with its Wilson 95% interval. */
export function wilson(count: number, total: number): Rate {
  if (!total) return { count, total, rate: null, low: null, high: null };
  const p = count / total,
    z2 = Z * Z,
    centre = (p + z2 / (2 * total)) / (1 + z2 / total),
    half =
      (Z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) /
      (1 + z2 / total);
  return {
    count,
    total,
    rate: p,
    low: Math.max(0, centre - half),
    high: Math.min(1, centre + half),
  };
}
const logFactorial = (n: number): number => {
  let sum = 0;
  for (let i = 2; i <= n; i++) sum += Math.log(i);
  return sum;
};
const logChoose = (n: number, k: number) =>
  logFactorial(n) - logFactorial(k) - logFactorial(n - k);
/** Two-sided exact binomial test of one half; also the exact McNemar test of discordant pairs. */
export function signTest(positive: number, negative: number): number {
  const n = positive + negative;
  if (!n) return 1;
  const k = Math.min(positive, negative);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}
/** Two-sided Fisher exact test of a/(a+b) against c/(c+d), by probability of the table. */
export function fisher(a: number, b: number, c: number, d: number): number {
  const row = a + b,
    column = a + c,
    n = a + b + c + d;
  if (!n) return 1;
  const log = (x: number) =>
    logChoose(row, x) + logChoose(n - row, column - x) - logChoose(n, column);
  const observed = log(a);
  let sum = 0;
  for (let x = Math.max(0, column - (n - row)); x <= Math.min(row, column); x++)
    if (log(x) <= observed + 1e-9) sum += Math.exp(log(x));
  return Math.min(1, sum);
}

export interface Paired {
  /** Units with a valid value in both arms. */
  units: number;
  higher: number;
  lower: number;
  ties: number;
  /** Mean difference of the per-unit rates, first arm minus second. */
  difference: number | null;
  p: number;
}
/** Compares two arms by their rates in the same unit; ties carry no sign. */
export function paired(
  pairs: readonly (readonly [number | null, number | null])[],
): Paired {
  const valid = pairs.filter(
    (p): p is readonly [number, number] => p[0] !== null && p[1] !== null,
  );
  const higher = valid.filter(([a, b]) => a > b).length,
    lower = valid.filter(([a, b]) => a < b).length;
  return {
    units: valid.length,
    higher,
    lower,
    ties: valid.length - higher - lower,
    difference: valid.length
      ? valid.reduce((n, [a, b]) => n + a - b, 0) / valid.length
      : null,
    p: signTest(higher, lower),
  };
}
