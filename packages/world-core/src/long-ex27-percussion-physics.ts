import type {
  V7Data,
  V7Point,
  V7Resource,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { forestEvent } from './forest-climate.js';
import {
  SMALL_FIRE,
  SMALL_FIRE_EXPOSURE,
} from './long-ex21-small-combustion-physics.js';
import { EXERTION } from './long-ex27-exertion-physics.js';
import { WARMING } from './long-ex27-fire-physics.js';

/** ex27 percussion-fire-start@1: the declared values, the material support rule, the test-strike
 * contact model and the event helper of assessing and starting a fire by percussion. They are
 * modeling values of this operation, not discovered facts, and change no other rule. */
export const PERCUSSION_ID = 'percussion-fire-start';
export const PERCUSSION_REVISION = `${PERCUSSION_ID}@1`;
/** The person's own record of the current or last action. */
export const PERCUSSION_STATE = `long:work:${PERCUSSION_ID}`;
/** The person's own results of performed pair tests. */
export const PERCUSSION_TESTS = `long:${PERCUSSION_ID}:tests`;

export const PERCUSSION = {
  version: 1,
  /** probe's observation effort (assess) and physical trial effort and sample (test-pair). */
  observe: 0.2,
  test: 0.5,
  sample: 0.1,
  /** World Agent specification: one bounded strike round costs 1 energy, at most two rounds an
   * action; every paid step keeps 10 energy. */
  strike: 1,
  attempts: 2,
  reserve: 10,
  /** Below this health a body has collapsed and cannot do hand work (tend-small-warming-fire). */
  collapse: WARMING.collapse,
  /** The established cold-exertion safeguard: strenuous striking is refused below 7. */
  cold: EXERTION.cold,
  /** No other person within this distance of the strikes (the particle path) or the bed. */
  hazard: WARMING.hazard,
  /** No loose combustible within this distance of a test site (the bed clearance, 0.45 m). */
  clearance: SMALL_FIRE_EXPOSURE,
  /** A test piece must be rigid: flexibility index at most this (the ex21 friction-piece rule). */
  rigid: SMALL_FIRE.rigid,
  /** small-combustion-source@1: one energy unit is at most 21.6 kJ of hand work. */
  workPerEnergy: SMALL_FIRE.workPerEnergy,
  /** Declared test: 10 controlled strikes of the striker sample at a hand speed of 3 m/s. */
  strikes: 10,
  speed: 3,
  /** World contact rule (open-hardness-physics scratchStroke, ex23 crack-and-separate-casing@1):
   * one abrasive contact detaches 0.0001 kg; a surface harder by 0.5 marks the other unworn. */
  quantum: 0.0001,
  margin: 0.5,
  /** A remembered sighting older than this many rounds is labelled stale. */
  stale: 10,
} as const;

export const PERCUSSION_EVENTS = {
  assessed: `${PERCUSSION_ID}-assessed`,
  tested: `${PERCUSSION_ID}-pair-tested`,
  released: `${PERCUSSION_ID}-sample-released`,
  ended: `${PERCUSSION_ID}-ended`,
} as const;

/** One performed pair test, kept on the person. */
export interface PercussionTest extends V7Data {
  action: string;
  tick: number;
  striker: string;
  piece: string;
  sparks: number;
  result: string;
}

const round = (x: number) => v7RoundNumber(x);
const hardness = (r: V7Resource) => r.properties?.hardness ?? 0;

/** Why a pair cannot shed oxidizing particles, as a test reports it. A supported pair needs a
 * represented siliceous composition of the striker and a represented iron-sulfide composition of
 * the struck piece, with particle-mass, oxidation-heat and loss coefficients. Material definitions
 * here hold hardness, flexibility, fuel, decay, growth and moisture only: no mineral composition
 * is represented, so every pair is unsupported in this version, the particle and tinder model is
 * not implemented and ignition stays unavailable. Hardness, colour and name are not composition. */
export function percussionUnsupported(
  striker: V7Resource,
  piece: V7Resource,
): string {
  return `no sparks: composition not represented as iron-sulfide-bearing (${piece.id} struck by ${striker.id}; ${striker.id} is not represented as siliceous either)`;
}

/** The represented per-unit composition of a stack (kg), as the world contact rule reads it. */
export function percussionUnit(w: V7World, s: V7Stack) {
  if (s.physical) return { ...s.physical };
  const r = w.resources.find((x) => x.id === s.resource),
    mass = r?.mass ?? 0,
    water = mass * (r?.properties?.moisture ?? 0);
  return { unitMass: mass, unitWater: water, unitSolids: mass - water };
}

/** The test strikes of a striker sample on a piece sample: the world contact rule's wear of each
 * (a striker no harder than the piece loses one quantum a strike; a piece softer by the margin
 * loses one), the impact work 1/2 m v^2 of each strike and its bound by the paid effort. With no
 * oxidizing particle the work is lost entirely as contact heat, deformation and sound. */
export function percussionStrikes(
  striker: V7Resource,
  piece: V7Resource,
  strikerMass: number,
  paid: number,
) {
  const n = PERCUSSION.strikes,
    hs = hardness(striker),
    hp = hardness(piece);
  const strikerWorn = hs <= hp ? n * PERCUSSION.quantum : 0,
    pieceWorn = hs - hp >= PERCUSSION.margin ? n * PERCUSSION.quantum : 0;
  const perStrike = 0.5 * strikerMass * PERCUSSION.speed ** 2,
    work = n * perStrike,
    bound = paid * PERCUSSION.workPerEnergy;
  return {
    strikes: n,
    strikerWorn: round(strikerWorn),
    pieceWorn: round(pieceWorn),
    ledger: {
      strikeJoules: round(perStrike),
      workJoules: round(Math.min(work, bound)),
      boundJoules: round(bound),
      particleJoules: 0,
      oxidationJoules: 0,
      lostJoules: round(Math.min(work, bound)),
    },
  };
}

/** Debits worn dry matter from a sample in place; returns the mass actually removed (kg). */
export function percussionWear(w: V7World, s: V7Stack, worn: number): number {
  if (worn <= 0 || s.quantity <= 0) return 0;
  const unit = percussionUnit(w, s),
    taken = Math.min(worn, unit.unitSolids * s.quantity);
  if (taken <= 0) return 0;
  const solids = round(unit.unitSolids - taken / s.quantity);
  s.physical = {
    unitMass: round(unit.unitWater + solids),
    unitWater: round(unit.unitWater),
    unitSolids: solids,
  };
  return round(taken);
}

export function percussionEvent(
  w: V7World,
  actor: string | null,
  type: string,
  description: string,
  data: V7Data,
  target: string | null,
  position: V7Point,
): void {
  forestEvent(w, type, description, position, actor, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = PERCUSSION_ID;
}
