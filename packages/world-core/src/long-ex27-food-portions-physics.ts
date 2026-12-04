import type {
  V7Actor,
  V7Data,
  V7Event,
  V7Resource,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { materialSlice } from './material-lots.js';

/** ex27 prepare-food-portions@1: the shared hooks of a raw food portion, one owned stack whose
 * flat component lots keep their own foods (material-lots.ts). Every hook below is inert unless
 * that revision is installed and the stack is such a portion, so every earlier world validates,
 * ages, weighs and eats exactly as before. Ageing needs no hook: forest-environment.ts already
 * ages each component lot by its own food's rule. Callers pass collectiveFoodProfile as
 * `profile`, so this module imports neither it nor the food accounting that imports it. */
export const FOOD_PORTION_REVISION = 'prepare-food-portions@1';
export const FOOD_PORTION_RESOURCE = 'raw-food-portion';
export const FOOD_PORTION_NAME = 'Raw assembled food portion';
export const FOOD_PORTION_COLOR = '#b98a63';

/** Whether this stack is a raw food portion of a world with that revision installed. */
export function foodPortionMixed(w: V7World, s: V7Stack): boolean {
  return (
    s.resource === FOOD_PORTION_RESOURCE &&
    w.revisions.includes(FOOD_PORTION_REVISION)
  );
}

/** collective-food-profile.ts collectiveFoodProfile, bound to the world by the caller. */
export type FoodPortionProfile = (lot: V7Stack) => V7Resource | undefined;
/** Exact integer tenths (forest-food-accounting.ts foodTenths), or null. */
function tenthsOf(quantity: number): number | null {
  const t = Math.round(quantity * 10);
  return Number.isSafeInteger(t) &&
    t >= 0 &&
    Math.abs(quantity * 10 - t) <= 1e-7
    ? t
    : null;
}

export interface FoodPortionMeal {
  /** Per-unit values of exactly these lots, for the ordinary eat physiology. */
  resource: V7Resource;
  /** The eaten lots, each with its own food and per-unit nutrition and toxicity. */
  constituents: V7Data[];
}

/** These lots as one food: their summed mass, nutrition and toxicity per unit, and the meal
 * quality, composition and method that eating each lot alone in one meal would record
 * (forest-experience.ts forestMeal), weighted by each lot's real nutrition. */
function combined(
  lots: V7Stack[],
  profile: FoodPortionProfile,
): FoodPortionMeal | undefined {
  let tenths = 0,
    mass = 0,
    nutrition = 0,
    toxicity = 0,
    quality = 0;
  const shares: Record<string, number> = {},
    methods: string[] = [],
    constituents: V7Data[] = [];
  for (const lot of lots) {
    const r = profile(lot),
      t = tenthsOf(lot.quantity);
    if (!r || t === null) return undefined;
    const q = t / 10,
      value = q * r.nutrition,
      life = r.properties?.decay ?? 0;
    tenths += t;
    // forest-food-accounting.ts foodUnitMass: a recorded physical unit mass, else the food's.
    mass += q * (lot.physical?.unitMass ?? r.mass);
    nutrition += value;
    toxicity += q * r.toxicity;
    quality +=
      value *
      Math.max(
        0,
        Math.min(
          1,
          (r.food?.quality ?? 0.8) * (life ? 1 - (lot.decay ?? 0) / life : 1),
        ),
      );
    const parts = r.food?.ingredients ?? [{ resource: r.id, share: 1 }],
      whole = parts.reduce((n, p) => n + p.share, 0);
    for (const p of parts)
      shares[p.resource] =
        (shares[p.resource] ?? 0) + (whole ? (value * p.share) / whole : 0);
    const method = r.food?.method ?? 'unprocessed';
    if (!methods.includes(method)) methods.push(method);
    constituents.push({
      item: lot.id,
      resource: r.id,
      quantity: q,
      unitNutrition: r.nutrition,
      unitToxicity: r.toxicity,
      decay: v7RoundNumber(lot.decay ?? 0),
    });
  }
  if (!tenths) return undefined;
  const units = tenths / 10;
  return {
    resource: {
      id: FOOD_PORTION_RESOURCE,
      name: FOOD_PORTION_NAME,
      mass: v7RoundNumber(mass / units),
      nutrition: v7RoundNumber(nutrition / units),
      toxicity: v7RoundNumber(toxicity / units),
      color: FOOD_PORTION_COLOR,
      food: {
        ingredients: Object.entries(shares).map(([resource, n]) => ({
          resource,
          share: nutrition > 0 ? n / nutrition : 0,
        })),
        method: methods.join(','),
        quality: nutrition > 0 ? quality / nutrition : 0,
      },
    },
    constituents,
  };
}

/** collective-food-profile.ts: a raw food portion's profile from its current constituents (its
 * carried mass, what a probe or pickup reads); undefined for every other stack and world. */
export function foodPortionProfile(
  w: V7World,
  s: V7Stack,
  profile: FoodPortionProfile,
): V7Resource | undefined {
  if (!foodPortionMixed(w, s) || !s.componentLots?.length) return undefined;
  return combined(s.componentLots, profile)?.resource;
}

/** continuous-base.ts eat: eating n units of a raw food portion eats exactly its first n units
 * of constituents, the same lots eat then debits, each with its own nutrition, toxicity and
 * freshness, in one meal. null for every other stack and world, and when n is not available,
 * so eat refuses as before. */
export function foodPortionMeal(
  w: V7World,
  s: V7Stack,
  n: number,
  profile: FoodPortionProfile,
): FoodPortionMeal | null {
  if (!foodPortionMixed(w, s) || !s.componentLots) return null;
  const tenths = tenthsOf(n),
    held = tenthsOf(s.quantity);
  if (tenths === null || held === null || tenths < 1 || tenths > held)
    return null;
  const lots = materialSlice(s, 0, tenths);
  if (lots.some((lot) => (profile(lot)?.nutrition ?? 0) <= 0))
    throw new Error(
      'A constituent of this portion is not edible; nothing was eaten.',
    );
  return combined(lots, profile) ?? null;
}

/** forest-foundation.ts eat: after a raw food portion is eaten, each eaten constituent's food is
 * recorded exactly as eating it alone records it, and no record is made for the portion itself.
 * false (nothing recorded) for every other meal and world. */
export function foodPortionDiscoveries(
  w: V7World,
  a: V7Actor,
  event: V7Event | undefined,
): boolean {
  if (
    !w.revisions.includes(FOOD_PORTION_REVISION) ||
    event?.data.resource !== FOOD_PORTION_RESOURCE ||
    !Array.isArray(event.data.constituents)
  )
    return false;
  a.memory.discoveries ??= {};
  for (const c of event.data.constituents) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    if (typeof c.resource !== 'string') continue;
    a.memory.discoveries[c.resource] = {
      nutrition: Number(c.unitNutrition),
      toxicity: Number(c.unitToxicity),
      observedAt: w.tick,
    };
  }
  return true;
}
