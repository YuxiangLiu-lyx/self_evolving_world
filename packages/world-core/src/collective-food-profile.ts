import { barkProfile } from './collective-bark-material.js';
import { rootFoodProfile } from './collective-root-food.js';
import { hearthFoodProfile } from './long-thermal-physics.js';
import { foodPortionProfile } from './long-ex27-food-portions-physics.js';
import type { V7Resource, V7Stack, V7World } from './continuous-types.js';
/** Per-stack edible properties only after the corresponding scoped package is installed. */
export function collectiveFoodProfile(
  w: V7World,
  s: V7Stack,
): V7Resource | undefined {
  const peeled = barkProfile(w, s);
  if (peeled) return peeled;
  const preparedRoot = rootFoodProfile(w, s);
  if (preparedRoot) return preparedRoot;
  const heated = hearthFoodProfile(w, s);
  if (heated) return heated;
  // ex27 prepare-food-portions@1: undefined unless that revision is installed and this is a raw
  // food portion, whose profile then comes from its own current constituents.
  const portion = foodPortionProfile(w, s, (lot) =>
    collectiveFoodProfile(w, lot),
  );
  if (portion) return portion;
  const base = w.resources.find((r) => r.id === s.resource);
  if (
    !w.revisions.includes('prepare-food@1') ||
    s.resource !== 'hand-mashed-food' ||
    !s.processing?.edible
  )
    return base;
  return s.processing.edible as unknown as V7Resource;
}
