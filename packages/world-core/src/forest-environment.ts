import { materialRefresh } from './material-lots.js';
import { rootWater, rootAge } from './collective-root-physics.js';
import {
  leanPhysiology,
  leanAfterPhysiology,
} from './collective-shelter-exposure.js';
import { collectiveFoodProfile } from './collective-food-profile.js';
import {
  preservationAge,
  preservationExchange,
  preservationOnTray,
  preservationReleaseSurface,
} from './open-preservation-physics.js';
import { refugePhysiology } from './open-shelter-exposure.js';
import { simpleShelterPhysiology } from './long-shelter-exposure.js';
import { sharedShelterPhysiology } from './long-shared-shelter-exposure.js';
import { branchScreenPhysiology } from './long-branch-screen-exposure.js';
import { ventilatedRackDecay } from './long-ex24-ventilated-storage-physics.js';
import { weatherShelterPhysiology } from './long-ex24-weather-shelter-physics.js';
import { leanToPhysiology } from './long-ex27-lean-to-physics.js';
import { exertionHeat } from './long-ex27-exertion-physics.js';
import {
  boundedExertionAfterPhysiology,
  boundedExertionHeat,
} from './long-ex27-bounded-exertion-physics.js';
import { rewarmingAfterPhysiology } from './long-ex27-metabolic-rewarming-physics.js';
import { stationaryAfterPhysiology } from './long-ex27-stationary-exertion-physics.js';
import {
  capacityAfterPhysiology,
  capacityExertionHeat,
} from './long-ex27-capacity-exertion-physics.js';
import {
  smallFireBurn,
  smallFireExposure,
} from './long-ex21-small-combustion-physics.js';
import { openConditions } from './open-physical.js';
import { forestEvent, forestClimate, forestGrowth } from './forest-climate.js';
export { forestEvent, forestClimate, forestGrowth } from './forest-climate.js';
import { openPlants, openAnimals } from './open-ecology.js';
import { fireExposure } from './forest-fire-exposure.js';
import type { V7Actor, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { insulationLayerExchange } from './long-ex27-insulation-physics.js';
import {
  warmingFireBurn,
  warmingFireExposure,
} from './long-ex27-fire-physics.js';
import {
  contactAfterPhysiology,
  contactShielding,
} from './long-ex27-contact-physics.js';
import { coldResponseAfterPhysiology } from './long-ex27-cold-response-physics.js';
import { thermoregulationAfterPhysiology } from './long-ex27-thermoregulation-physics.js';
import { reserveHeatAfterPhysiology } from './long-ex27-reserve-heat-control-physics.js';
import { shiverAfterPhysiology } from './long-ex27-cold-thermogenesis-physics.js';
import { sustainedAfterPhysiology } from './long-ex27-sustained-exertion-physics.js';
import { localProtectionAfterPhysiology } from './long-ex27-local-protection-physics.js';
import {
  v7Distance,
  v7Inside,
  v7Interior,
  v7Obstacles,
  v7SegmentClear,
  v7Visible,
} from './continuous-geometry.js';

export const FOREST_EVENTS = [
  'moved',
  'arrived',
  'rested',
  'waited',
  'picked-up',
  'ate',
  'gathered',
  'dropped',
  'given',
  'message',
  'requested',
  'review-rejected',
  'learning',
  'mastered',
  'already-mastered',
  'failed',
  'wellbeing',
  'satisfaction',
  'ripened',
  'injured',
  'died',
  'respawned',
  'season-changed',
  'weather-changed',
  'animal-alert',
  'spoiled',
  'discovered',
  'target-changed',
  'actor-seen',
];

function animals(world: V7World): void {
  const obstacles = v7Obstacles(world);
  for (const animal of world.objects.filter((o) => o.kind === 'animal')) {
    const species =
        typeof animal.data.species === 'string'
          ? animal.data.species
          : 'unknown',
      home = { x: Number(animal.data.homeX), y: Number(animal.data.homeY) };
    const nearest = world.actors
      .filter(
        (a) =>
          a.vitals.health > 0 && v7Visible(world, animal.spatial, a.position),
      )
      .sort(
        (a, b) =>
          v7Distance(animal.spatial, a.position) -
          v7Distance(animal.spatial, b.position),
      )[0];
    const distance = nearest
      ? v7Distance(animal.spatial, nearest.position)
      : Infinity;
    const predator = species === 'wolf',
      defensive = species === 'boar';
    const hunting =
      predator &&
      world.tick % 120 < 75 &&
      distance < 5 &&
      v7Distance(animal.spatial, home) < 7;
    const defending = defensive && distance < 1.5;
    const fleeing = !predator && !defending && distance < 3;
    const mode = hunting
      ? 'hunting'
      : defending
        ? 'defending'
        : fleeing
          ? 'fleeing'
          : 'foraging';
    if (mode !== animal.data.mode && nearest && (hunting || defending))
      forestEvent(
        world,
        'animal-alert',
        `${animal.name} is ${mode}; its posture and movement changed.`,
        animal.spatial,
        nearest.id,
        { species, distance, mode },
        animal.id,
      );
    animal.data.mode = mode;
    animal.visual.state = mode;
    if (
      (hunting || defending) &&
      nearest &&
      distance < 0.8 &&
      world.tick >= Number(animal.data.nextAttack ?? 0)
    ) {
      const before = nearest.vitals.health,
        damage = predator ? 14 : 10;
      nearest.vitals.health = Math.max(0, before - damage);
      animal.data.nextAttack = world.tick + 6;
      forestEvent(
        world,
        'injured',
        `${animal.name} injured ${nearest.name}.`,
        nearest.position,
        nearest.id,
        { cause: species, before, after: nearest.vitals.health, damage },
        animal.id,
      );
    }
    let target = {
      x: home.x + 2.2 * Math.cos(world.time / 23 + animal.createdAt),
      y: home.y + 2.2 * Math.sin(world.time / 31 + animal.createdAt),
    };
    if (hunting && nearest) target = nearest.position;
    if (fleeing && nearest)
      target = {
        x: animal.spatial.x + (animal.spatial.x - nearest.position.x) * 2,
        y: animal.spatial.y + (animal.spatial.y - nearest.position.y) * 2,
      };
    const food = world.objects
      .filter(
        (o) =>
          o.kind !== 'animal' &&
          Number(o.data.stock) > 0 &&
          world.resources.some(
            (r) => r.id === o.data.resource && r.nutrition > 0,
          ) &&
          v7Distance(home, o.spatial) < 5,
      )
      .sort(
        (a, b) =>
          v7Distance(animal.spatial, a.spatial) -
          v7Distance(animal.spatial, b.spatial),
      )[0];
    if (mode === 'foraging' && food && !predator) {
      target = food.spatial;
      if (v7Distance(animal.spatial, food.spatial) < 1 && world.tick % 25 === 0)
        food.data.stock = Number(food.data.stock) - 1;
    }
    const length = v7Distance(animal.spatial, target),
      speed = hunting ? 0.32 : fleeing ? 0.4 : 0.12;
    const next = {
      x:
        animal.spatial.x +
        ((target.x - animal.spatial.x) / Math.max(1e-6, length)) *
          Math.min(speed, length),
      y:
        animal.spatial.y +
        ((target.y - animal.spatial.y) / Math.max(1e-6, length)) *
          Math.min(speed, length),
    };
    if (
      v7Inside(world, next, 0.2) &&
      v7SegmentClear(animal.spatial, next, 0.18, obstacles)
    ) {
      animal.spatial.angle = Math.atan2(
        next.y - animal.spatial.y,
        next.x - animal.spatial.x,
      );
      animal.spatial.x = v7RoundNumber(next.x);
      animal.spatial.y = v7RoundNumber(next.y);
    }
  }
}
export function forestEnvironment(world: V7World): void {
  if (!world.config.forest) return;
  const climate = forestClimate(world, { x: 5, y: 5 });
  const oldSeason = world.state.season;
  world.state.season = climate.season;
  if (oldSeason !== climate.season)
    for (const actor of world.actors.filter((a) => a.vitals.health > 0))
      forestEvent(
        world,
        'season-changed',
        `Season: ${climate.season}; daylight and temperatures have changed gradually.`,
        actor.position,
        actor.id,
        { season: climate.season },
      );
  if (world.config.development) {
    openPlants(world);
    for (const actor of world.actors) {
      const local = openConditions(world, actor.position),
        key = `open:local:${actor.id}`;
      if (world.state[key] !== undefined && world.state[key] !== local.regime)
        forestEvent(
          world,
          'local-hazard',
          `Visible local soil changed to ${local.regime}.`,
          actor.position,
          actor.id,
          {
            regime: local.regime,
            moisture: local.moisture,
            drought: local.drought,
            waterlogging: local.waterlogging,
          },
        );
      world.state[key] = local.regime;
    }
  }
  for (const object of world.objects.filter(
    (o) =>
      Number(o.data.interval) > 0 &&
      (!world.config.development || o.data.resource === 'fish'),
  )) {
    if (world.config.experience)
      object.data.depletion = Math.max(
        0,
        Number(object.data.depletion ?? 0) - 0.005,
      );
    object.data.growth =
      Number(object.data.growth ?? 0) + forestGrowth(world, object);
    const interval = Number(object.data.interval);
    if (object.data.growth >= interval) {
      object.data.growth = object.data.growth % interval;
      if (Number(object.data.stock) < Number(object.data.capacity)) {
        object.data.stock = Number(object.data.stock) + 1;
        object.data.produced = Number(object.data.produced ?? 0) + 1;
        object.visual.state = 'ready';
        forestEvent(
          world,
          'ripened',
          `${object.name} has new visible growth.`,
          object.spatial,
          null,
          { stock: object.data.stock },
          object.id,
        );
      }
    }
  }
  for (const item of world.stacks) {
    for (const stack of item.componentLots ?? [item]) {
      const originalLocation = { owner: stack.owner, position: stack.position };
      if (item.componentLots) {
        stack.owner = item.owner;
        stack.position = item.position;
      }
      rootWater(world, stack);
      // Ex10, or the opt-in food water representation; a no-op for food without its record.
      if (world.state.foodPreservation === 1 || world.state.foodWater === 1)
        preservationExchange(world, stack);
      const resource = collectiveFoodProfile(world, stack),
        lifetime = resource?.properties?.decay ?? 0;
      if (!lifetime) {
        if (item.componentLots) Object.assign(stack, originalLocation);
        continue;
      }
      const owner = world.actors.find((a) => a.id === stack.owner),
        position = preservationOnTray(stack)
          ? stack.position
          : (owner?.position ?? stack.position);
      const temperature = forestClimate(world, position).temperature;
      const preservation = world.config.experience
        ? Math.min(
            1,
            ...world.objects
              .filter((o) => v7Interior(position, o.spatial))
              .map((o) => Math.max(0.1, Number(o.data.preservation ?? 1))),
          )
        : 1;
      const increment = rootAge(
        world,
        stack,
        preservationAge(
          stack,
          Math.max(0.15, (temperature + 4) / 24) * preservation,
        ),
      );
      // ex24 prepare-ventilated-food-storage@1: the increment is returned unchanged unless that
      // revision is installed and this stack is the recorded lot on an intact rack.
      stack.decay =
        (stack.decay ?? 0) +
        ventilatedRackDecay(world, stack, increment, temperature);
      if (stack.decay >= lifetime) {
        forestEvent(
          world,
          'spoiled',
          `${String(stack.quantity)} ${resource?.name ?? stack.resource} spoiled.`,
          position,
          stack.owner,
          { quantity: stack.quantity, resource: stack.resource },
          stack.id,
        );
        preservationReleaseSurface(world, stack);
        stack.quantity = 0;
      }
      if (item.componentLots) Object.assign(stack, originalLocation);
    }
    materialRefresh(item);
  }
  world.stacks = world.stacks.filter((s) => s.quantity > 0);
  if (world.config.development) openAnimals(world);
  else animals(world);
}

export function forestPhysiology(world: V7World, actor: V7Actor): void {
  if (actor.vitals.health <= 0) return;
  const before = { ...actor.vitals },
    climate = forestClimate(world, actor.position);
  const insulation = Math.max(
    0,
    Number(actor.extensionState.insulation ?? 0),
    ...world.objects
      .filter((o) => v7Interior(actor.position, o.spatial))
      .map((o) => Number(o.data.insulation ?? 0)),
  );
  const shelter =
    world.state.shelterConstruction === 1
      ? world.objects.find(
          (o) =>
            o.kind === 'insulating-shelter' &&
            Number(o.data.remainingService) > 0 &&
            v7Interior(actor.position, o.spatial),
        )
      : undefined;
  // ex24 construct-weather-shelter@1 and ex27 assemble-weather-shelter@1: each returns its
  // input unchanged unless its revision is installed and the person is the admitted occupant of
  // its shelter; neither stacks.
  // ex27 place-thermal-insulation@1: the exchange is exactly shelterTemperature of these
  // arguments unless that revision is installed and a placed loose layer lies on this person (or
  // a measurement was asked this round); then each layer's resistance joins the insulation in
  // series on its own share of the body path.
  const exposure = insulationLayerExchange(
    world,
    actor,
    before.temperature,
    leanToPhysiology(
      world,
      actor,
      weatherShelterPhysiology(
        world,
        actor,
        branchScreenPhysiology(
          world,
          actor,
          sharedShelterPhysiology(
            world,
            actor,
            simpleShelterPhysiology(
              world,
              actor,
              leanPhysiology(
                world,
                actor,
                refugePhysiology(world, actor, climate.temperature),
              ),
            ),
          ),
        ),
      ),
    ),
    insulation,
    !!shelter,
  );
  actor.vitals.temperature = insulationExposure(
    world,
    actor,
    before.temperature,
    exposure.temperature,
    exposure.shelteredColdLoss,
    climate,
    (type, item, data) => {
      forestEvent(
        world,
        type,
        type === 'insulation-exposure-measured'
          ? `Portable insulation avoided ${Number(data.avoidedCooling).toFixed(3)} cooling; ${Number(data.remainingCooling).toFixed(3)} remaining; net temperature ${Number(data.netChange).toFixed(3)}.`
          : type === 'rain-canopy-exposure-measured'
            ? `Covered mantle moisture ${Number(data.before).toFixed(2)} to ${Number(data.after).toFixed(2)}; actual drying avoided ${Number(data.avoidedCooling).toFixed(4)} cooling.`
            : 'The mantle is worn out; it now provides no protection.',
        actor.position,
        actor.id,
        data,
        item,
      );
      const event = world.events.at(-1);
      if (event)
        event.interface =
          type === 'rain-canopy-exposure-measured'
            ? 'rain-canopy-work'
            : 'portable-insulation';
    },
  );
  if (shelter) {
    const coldDiscomfort = (temperature: number) =>
      Math.min(1, Math.max(0, 16 - temperature) / 12);
    const measurement = {
      tick: world.tick,
      target: shelter.id,
      actor: actor.id,
      ambient: climate.temperature,
      beforeTemperature: before.temperature,
      ...exposure,
      coldDiscomfort: coldDiscomfort(exposure.temperature),
      unshelteredColdDiscomfort: coldDiscomfort(
        exposure.unshelteredTemperature,
      ),
      meaning:
        'Cold loss is the body-temperature cooling contribution below the existing comfort threshold, not direct health damage. Ambient temperature is unchanged.',
    };
    actor.extensionState['shelter:exposure'] = measurement;
    forestEvent(
      world,
      'shelter-exposure-measured',
      'Measured actual interior cold exposure against the same-round unsheltered temperature update.',
      actor.position,
      actor.id,
      measurement,
      shelter.id,
    );
  }
  // ex27 passive-thermal-contact@1: returns its input unchanged unless that revision is installed
  // and the person paid a trial round of a contact this round. Touching participants then shield
  // part of this round's outward loss (the exchange after enclosure and insulation above), before
  // any fire or exertion heat below; inward gain is never changed.
  actor.vitals.temperature = contactShielding(
    world,
    actor,
    before.temperature,
    actor.vitals.temperature,
  );
  actor.vitals.temperature = fireExposure(
    world,
    actor,
    actor.vitals.temperature,
    (id, data) => {
      forestEvent(
        world,
        'fire-exposure-measured',
        'Actual finite fire heat reached this actor before thermal damage.',
        actor.position,
        actor.id,
        data,
        id,
      );
      const e = world.events.at(-1);
      if (e) e.interface = 'tend-fire';
    },
  );
  // ex21 small-combustion-source@1: heat from burning beds, only where that revision is installed.
  actor.vitals.temperature = smallFireExposure(
    world,
    actor,
    actor.vitals.temperature,
  );
  // ex27 tend-small-warming-fire@1: returns its input unchanged unless that revision is installed
  // and one of its beds burns or the person asked for a measurement this round; then the ex21 heat
  // law acts on that operation's burning beds alone.
  actor.vitals.temperature = warmingFireExposure(
    world,
    actor,
    before.temperature,
    actor.vitals.temperature,
  );
  // ex27 controlled-exertion@1: returns its input unchanged unless that revision is installed and
  // the person paid an effort round of it this round. Its heat enters after this round's exchange,
  // insulation and fire heat, so the input is the same-round value at rest.
  actor.vitals.temperature = exertionHeat(
    world,
    actor,
    actor.vitals.temperature,
  );
  // ex27 bounded-measured-exertion@1: returns its input unchanged unless that revision is installed
  // and the person committed a trial round of it this round; the same placement as above.
  actor.vitals.temperature = boundedExertionHeat(
    world,
    actor,
    actor.vitals.temperature,
  );
  // ex27 capacity-checked-stationary-exertion@1: returns its input unchanged unless that revision
  // is installed and the person committed an effort round of it this round; the same placement as
  // above. It is the only conversion of that round's debit.
  actor.vitals.temperature = capacityExertionHeat(
    world,
    actor,
    actor.vitals.temperature,
  );
  const starvation = before.satiety <= 0 ? world.config.starvation : 0;
  const thermal =
    Math.max(0, 7 - actor.vitals.temperature, actor.vitals.temperature - 34) *
    0.18;
  actor.vitals.health = v7RoundNumber(
    Math.max(0, before.health - starvation - thermal),
  );
  smallFireBurn(world, actor);
  // ex27 tend-small-warming-fire@1: burns on its burning beds, only where that revision is installed.
  warmingFireBurn(world, actor);
  actor.vitals.satiety = v7RoundNumber(
    Math.max(0, before.satiety - world.config.hunger * world.config.dt),
  );
  if (actor.vitals.health < before.health)
    forestEvent(
      world,
      'injured',
      `Physiological damage: ${starvation > 0 ? 'starvation' : 'thermal exposure'}.`,
      actor.position,
      actor.id,
      {
        before: before.health,
        after: actor.vitals.health,
        starvation,
        thermal,
        satiety: before.satiety,
        temperature: actor.vitals.temperature,
      },
    );
  leanAfterPhysiology(world, actor);
  // ex27 passive-thermal-contact@1: settles the measurement of a contact round with this round's
  // final body temperature and health; nothing unless that revision is installed and it acted above.
  contactAfterPhysiology(world, actor, before);
  // ex27 assess-cold-response@1: reads the body after this round's update to complete a paid
  // monitoring round; changes no vital, and does nothing unless that revision is installed and
  // the person paid a monitoring round this round.
  coldResponseAfterPhysiology(world, actor);
  // ex27 reserve-thermoregulation@1: does nothing unless that revision is installed and this person
  // has learned it. Then, once a round, after the ordinary update above (which it never changes),
  // it may release a bounded share of the energy reserve as body heat while the body is below 7.
  thermoregulationAfterPhysiology(world, actor, before);
  // ex27 bounded-reserve-heat-control@1: does nothing unless that revision is installed and the
  // person has a manual round of it pending this round. Then, after the step above and sharing its
  // per-round ledger, it rechecks and commits that round's reserve debit and heat once, or nothing.
  reserveHeatAfterPhysiology(world, actor, before);
  // ex27 stationary-cold-thermogenesis@1: does nothing unless that revision is installed and the
  // person has a supported round of it pending this round. Then, after the automatic step and any
  // manual reserve-heat round above (whose shared ledger it reads and counts), it rechecks and
  // commits that round's additional debit and heat once, or ends the run with nothing spent.
  shiverAfterPhysiology(world, actor, before);
  // ex27 bounded-measured-exertion@1: measures a trial round with this round's final body and ends
  // it; nothing unless that revision is installed and its heat hook acted above this round.
  boundedExertionAfterPhysiology(world, actor);
  // ex27 bounded-metabolic-rewarming@1: settles the execution record of a step committed this
  // round from the underlying operation's own measurement and this round's final body; changes no
  // vital, and does nothing unless that revision is installed and a step of it was committed.
  rewarmingAfterPhysiology(world, actor);
  // ex27 bounded-stationary-exertion@1: settles the record of a rest round committed this round
  // with this round's final body; changes no vital, and does nothing unless that revision is
  // installed and a round of it was committed this round.
  stationaryAfterPhysiology(world, actor);
  // ex27 capacity-checked-stationary-exertion@1: lowers this person's own fatigue by its recovery
  // rule in a round without vigorous bouts and settles a round of it committed this round with
  // this round's final body; changes no vital, and does nothing unless that revision is installed
  // and the person has a record of it.
  capacityAfterPhysiology(world, actor);
  // ex27 capacity-bounded-sustained-work@1: labels this round's events of a round of it settled
  // just above with its mode and rule; changes no vital and adds no heat, and does nothing unless
  // that revision is installed and the person committed a round of it this round.
  sustainedAfterPhysiology(world, actor);
  // ex27 bounded-local-thermal-protection@1: settles a measurement this person asked this round
  // from the handlers' own same-round records and this round's final body; changes no vital, and
  // does nothing unless that revision is installed and the person asked one this round.
  localProtectionAfterPhysiology(world, actor);
}
import { insulationExposure } from './forest-insulation-exposure.js';
