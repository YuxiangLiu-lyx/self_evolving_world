import type { V7Point, V7World } from './continuous-types.js';
import { v7Distance } from './continuous-geometry.js';

/** Local cold of the showcase run (`longDevelopment.showcase.cold`), kept apart from the other
 * showcase rules so that the climate does not depend on observation. */
/** Degrees of local cold at a point: full within `radius`, fading to zero over `fade`. */
export function showcaseCold(world: V7World, point: V7Point): number {
  let cold = 0;
  for (const area of world.config.longDevelopment?.showcase?.cold ?? []) {
    const distance = v7Distance(point, area);
    const weight =
      distance <= area.radius
        ? 1
        : area.fade > 0
          ? Math.max(0, 1 - (distance - area.radius) / area.fade)
          : 0;
    cold = Math.max(cold, area.cold * weight);
  }
  return cold;
}
