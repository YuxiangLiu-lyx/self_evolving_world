import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import {
  v7Id,
  v7Json,
  v7Number,
  v7RoundNumber,
  v7Signature,
  v7String,
} from './continuous-data.js';
import { v7Distance, v7Reach, v7Visible } from './continuous-geometry.js';
import { forestEvent } from './forest-climate.js';
import { foodSetQuantity, foodTenths } from './forest-food-accounting.js';
import { materialPortion } from './material-lots.js';
import { openRemember } from './open-foundation.js';
import { barkSubstrate } from './open-bark-accounting.js';
import {
  collectiveJobs,
  workCreate,
  workFind,
  workPay,
  workStop,
} from './collective-work.js';
import type { CollectiveWork } from './collective-work.js';
import { fallenBranchBarkModel } from './long-bark-separation.js';
import { LEAN_TO_KIND, leanToOccupants } from './long-ex27-lean-to-physics.js';

/** ex27: separate accessible bark by hand. A general hand-only operation on sources whose bark
 * the world represents: fallen-branch pieces, with the stated model of bark-separation@1 (ex15:
 * 10% of a 1.1-mass, 2 m piece is bark that lifts by hand from the broken ends). inspect looks;
 * trial is one bounded pull that lifts a flap; collect is a persistent action that separates and
 * tears free at most 0.1 m2 a round. Detached bark becomes plain carried bark in whole tenths of
 * a unit (the lean-to's 0.5 m2 per unit); the remainder of each sheet is debris. The worked
 * piece keeps a conserved record of its remaining, lifted, removed and debris bark. Standing
 * trees carry no represented loose edge, rot, split or separable layer and are refused. */

const ID = 'separate-accessible-bark';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
/** The person's own record of the current or last action. */
const STATE = `long:work:${ID}`;
/** The record of this operation on a worked piece (`processing.accessibleBark`). */
const RECORD = 'accessibleBark';
/** Integer mass accounting in millionths. */
const MICRO = 1e6;
const MODES = ['inspect', 'trial', 'collect', 'resume', 'cancel'] as const;
/** World Agent specification: costs and limits (energy, m2). */
export const HAND_BARK = {
  observe: 0.2,
  trialEnergy: 1,
  trialArea: 0.05,
  roundEnergy: 2,
  roundArea: 0.1,
  minRequest: 0.01,
  maxRequest: 3,
} as const;
const EVENTS = {
  inspected: `${ID}-inspected`,
  pulled: `${ID}-pulled`,
  started: `${ID}-started`,
  detached: `${ID}-detached`,
  transferred: `${ID}-transferred`,
  paused: `${ID}-paused`,
  resumed: `${ID}-resumed`,
  cancelled: `${ID}-cancelled`,
  stopped: `${ID}-stopped`,
  completed: `${ID}-completed`,
} as const;
/** Stack treatments other packages represent; a stack with any of them is not a plain piece. */
const TREATED = [
  'physical',
  'materialLayer',
  'mantle',
  'frictionKit',
  'waterCup',
  'fuelMoisture',
  'canopyDrying',
  'componentLots',
] as const;

/** Per unit of quantity, in millionths of mass. bark = still attached (including a lifted
 * flap); lifted = the flap, still attached at its far end; removed = left as whole-tenth sheets;
 * debris = the rest of each detached sheet, left at the work spot. */
interface Piece extends V7Data {
  model: string;
  revision: string;
  source: string;
  pieceLength: number;
  circumference: number;
  start: number;
  bark: number;
  lifted: number;
  removed: number;
  debris: number;
  wood: number;
  lastWork: string;
  tick: number;
}
interface Job extends CollectiveWork {
  source: string;
  sourceKind: string;
  patch: string;
  piece: string;
  pieces: string[];
  requested: number;
  limit: number;
  separated: number;
  detached: number;
  tenths: number;
  debris: number;
  product: string;
  sheets: V7Data[];
  transfers: string[];
  signature: string;
  stopReason: string | null;
}
type Kind =
  | 'pile'
  | 'branch'
  | 'piece'
  | 'loose-bark'
  | 'detached-bark'
  | 'standing'
  | 'unresolved'
  | 'none';
interface Source {
  id: string;
  kind: Kind;
  object?: V7Object;
  stack?: V7Stack;
  record?: Piece;
}

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);
const refuse = (why: string) => new Error(`${why} Nothing was spent.`);
const jobs = (w: V7World) => collectiveJobs(w, ID).map((j) => j as Job);

function basis(w: V7World) {
  const m = fallenBranchBarkModel(w);
  return {
    ...m,
    barkMicro: Math.round(m.barkPerUnit * MICRO),
    woodMicro: Math.round(m.woodPerUnit * MICRO),
    tenthMicro: Math.round((m.arealMass * m.areaPerBarkUnit * MICRO) / 10),
    trialMicro: Math.round(HAND_BARK.trialArea * m.arealMass * MICRO),
    roundMicro: Math.round(HAND_BARK.roundArea * m.arealMass * MICRO),
  };
}
const area = (w: V7World, micro: number) =>
  round(micro / MICRO / basis(w).arealMass);
const mass = (micro: number) => round(micro / MICRO);

function recordOf(s: V7Stack): Piece | null {
  const r = s.processing?.[RECORD];
  return r && typeof r === 'object' && !Array.isArray(r)
    ? ({ ...r } as Piece)
    : null;
}
const plain = (s: V7Stack) =>
  !Object.keys(s.processing ?? {}).length &&
  TREATED.every((k) => s[k] === undefined);
function fresh(w: V7World, source: string, job: string): Piece {
  const b = basis(w);
  return {
    model: b.model,
    revision: REVISION,
    source,
    pieceLength: b.pieceLength,
    circumference: b.circumference,
    start: b.barkMicro,
    bark: b.barkMicro,
    lifted: 0,
    removed: 0,
    debris: 0,
    wood: b.woodMicro,
    lastWork: job,
    tick: w.tick,
  };
}
function setPiece(w: V7World, s: V7Stack, r: Piece) {
  if (r.bark + r.removed + r.debris !== r.start || r.lifted > r.bark)
    throw new Error('Bark separation must conserve the piece bark.');
  const unit = round((r.wood + r.bark) / MICRO),
    water = basis(w).water;
  s.processing = { ...(s.processing ?? {}), [RECORD]: v7Json(r) };
  s.physical = {
    unitMass: unit,
    unitWater: round(unit * water),
    unitSolids: round(unit * (1 - water)),
  };
}
function condition(r: Piece): string {
  if (r.bark <= 0) return 'bark-removed';
  const stripped = r.removed + r.debris > 0;
  if (stripped)
    return r.lifted ? 'partly-stripped-flap-lifted' : 'partly-stripped';
  return r.lifted ? 'flap-lifted-at-end' : 'intact-bark';
}
/** Visible geometry and the conserved ledger of one piece (one unit). */
function pieceView(w: V7World, s: V7Stack, r: Piece): V7Data {
  const c = r.circumference,
    length = (micro: number) => round(area(w, micro) / c);
  return {
    piece: s.id,
    source: r.source,
    condition: condition(r),
    pieceLength: r.pieceLength,
    circumference: c,
    attachedArea: area(w, r.bark),
    liftedArea: area(w, r.lifted),
    liftedLength: length(r.lifted),
    removedArea: area(w, r.removed),
    debrisArea: area(w, r.debris),
    exposedWoodArea: area(w, r.removed + r.debris),
    strippedLength: length(r.removed + r.debris),
    barkMass: mass(r.bark),
    woodMass: mass(r.wood),
    waterShare: basis(w).water,
    position: { ...s.position },
    lastWork: r.lastWork,
  };
}

/** What the world represents at this exact id, with reach checked; refusals cost nothing. */
function resolve(c: V7ActionContext, id: string): Source {
  const { world: w, actor: a } = c,
    { object: o, stack: s, layer } = barkSubstrate(w, id);
  if (!o && !s) throw refuse(`${id} is not available.`);
  if (o) {
    if (!v7Reach(a, o.spatial) || !v7Visible(w, a.position, o.spatial))
      throw refuse(
        `Move within interaction reach of ${id}, in clear sight, first.`,
      );
    const resource = typeof o.data.resource === 'string' ? o.data.resource : '';
    const kind: Kind =
      resource === 'branch'
        ? 'pile'
        : resource === 'bark'
          ? 'loose-bark'
          : layer
            ? 'unresolved'
            : o.kind === 'tree'
              ? 'standing'
              : 'none';
    return { id, kind, object: o };
  }
  if (!s) throw refuse(`${id} is not available.`);
  if (s.owner !== null && s.owner !== a.id)
    throw refuse(`${id} is another person's item.`);
  if (
    s.owner === null &&
    v7Distance(a.position, s.position) > a.radius + w.config.interaction
  )
    throw refuse(`Move within reach of ${id} first.`);
  const record = recordOf(s);
  const kind: Kind =
    s.resource === 'bark'
      ? 'detached-bark'
      : s.resource !== 'branch'
        ? 'none'
        : record?.revision === REVISION
          ? 'piece'
          : plain(s)
            ? 'branch'
            : 'unresolved';
  return { id, kind, stack: s, ...(record ? { record } : {}) };
}
const patchOf = (id: string) => `${id}:edge`;
/** Whole pieces the source can still give, or 0. */
function piecesLeft(src: Source): number {
  if (src.kind === 'pile')
    return Math.floor(Number(src.object?.data.stock ?? 0));
  if (src.kind === 'branch')
    return Math.floor((src.stack?.quantity ?? 0) + 1e-9);
  if (src.kind === 'piece')
    return src.stack?.quantity === 1 && (src.record?.bark ?? 0) > 0 ? 1 : 0;
  return 0;
}
/** Why no hand work can start on this source now, or null. */
function unworkable(c: V7ActionContext, src: Source): string | null {
  const why: Record<Kind, string> = {
    pile: 'No fallen piece is left at this source.',
    branch:
      'A branch portion under one unit is not a whole 2 m piece; its bark geometry is not represented.',
    piece:
      'No attached bark remains on this piece, or it is a part of a worked piece whose geometry is not represented.',
    'loose-bark':
      'This bark is represented as loose stock: gather collects it; there is nothing to separate.',
    'detached-bark':
      'This is bark already detached: carry or pick it up; there is nothing to separate.',
    standing:
      'No hand-separable edge: no loose edge, rot, crack or split and no separable bark layer is represented on this standing tree, so its bark counts as tightly attached; cutting, levering and climbing are not included.',
    unresolved:
      'No bark composition this operation can use is represented here; it stays unresolved, not ruled out.',
    none: 'No bark is represented on this source.',
  };
  if (piecesLeft(src) < 1) return why[src.kind];
  const s = src.stack;
  if (s?.reservedFor)
    return jobs(c.world).some(
      (j) => j.id === s.reservedFor && j.owner === c.actor.id,
    )
      ? 'Your open action holds this piece: resume or cancel it.'
      : 'This piece is claimed by unfinished work.';
  return null;
}
function checkPatch(c: V7ActionContext, src: Source) {
  const p = c.action.args.patch;
  if (p === undefined || p === '') return;
  if (p !== patchOf(src.id))
    throw refuse(
      `No accessible edge called ${JSON.stringify(p)} is represented on ${src.id} (its edge is ${patchOf(src.id)}); an edge is not created by naming it.`,
    );
}
function posture(w: V7World, a: V7Actor): string | null {
  return w.objects.some(
    (o) => o.kind === LEAN_TO_KIND && leanToOccupants(o).includes(a.id),
  )
    ? 'you are lying in a lean-to, without safe standing access'
    : null;
}

/** The piece to work: a recorded piece itself, or one unit drawn from a pile or split from a
 * plain branch stack, where it lies (ground) or stays carried. */
function draw(c: V7ActionContext, src: Source, j: Job): V7Stack {
  const w = c.world;
  if (src.kind === 'piece' && src.stack) return src.stack;
  let piece: V7Stack;
  if (src.kind === 'pile' && src.object) {
    const o = src.object,
      left = Number(o.data.stock) - 1;
    o.data.stock = left;
    o.visual.state =
      left > 0 ? 'ready' : o.data.interval ? 'growing' : 'exhausted';
    piece = {
      id: v7Id(w, 'item'),
      resource: 'branch',
      quantity: 1,
      quantityTenths: 10,
      owner: null,
      position: { ...c.actor.position },
      origin: o.id,
      harvestedAt: w.tick,
    };
    w.stacks.push(piece);
  } else if (src.stack) {
    const s = src.stack;
    if (foodTenths(s.quantity) === 10) piece = s;
    else {
      piece = { ...materialPortion(s, 10), id: v7Id(w, 'item') };
      foodSetQuantity(s, foodTenths(s.quantity) - 10);
      w.stacks.push(piece);
    }
  } else throw new Error('No piece to draw.');
  setPiece(w, piece, fresh(w, src.id, j.id));
  j.pieces.push(piece.id);
  return piece;
}

function summary(w: V7World, j: Job): V7Data {
  return {
    operation: ID,
    revision: REVISION,
    actionId: j.id,
    actor: j.owner,
    mode: j.mode,
    status: j.status,
    source: j.source,
    sourceKind: j.sourceKind,
    patch: j.patch,
    piece: j.piece || null,
    pieces: [...j.pieces],
    requestedArea: j.requested,
    separatedArea: area(w, j.separated),
    detachedArea: area(w, j.detached),
    productUnits: j.tenths / 10,
    debrisMass: mass(j.debris),
    debrisArea: area(w, j.debris),
    products: [...j.outputs],
    transfers: [...j.transfers],
    rounds: j.completedWork,
    remainingRounds: j.remainingWork,
    paidEnergy: round(j.paidEnergy),
    position: { x: j.x, y: j.y },
    stopReason: j.stopReason,
  };
}
function sync(w: V7World, a: V7Actor, j: Job) {
  a.extensionState[STATE] = v7Json(summary(w, j));
}
function event(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  target: string,
): string {
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = ID;
  return e?.id ?? '';
}
const visual = (state: string, hands: boolean, extra: V7Data = {}) => ({
  component: ID,
  state,
  hands,
  ...extra,
});

/** Rounds still needed for the requested bound, at one piece per round, as now represented. */
function estimate(c: V7ActionContext, j: Job, src: Source | null): number {
  const b = basis(c.world),
    current = c.world.stacks.find((s) => s.id === j.piece),
    r = current ? recordOf(current) : null;
  let left = j.limit - j.separated,
    on = r ? r.bark - r.lifted : 0,
    more = src && src.kind !== 'piece' ? piecesLeft(src) : 0,
    rounds = 0;
  while (left > 0 && rounds < 1000) {
    if (on <= 0) {
      if (more <= 0) break;
      more--;
      on = b.barkMicro;
    }
    const m = Math.min(b.roundMicro, on, left);
    on -= m;
    left -= m;
    rounds++;
  }
  return rounds;
}

/** Plain carried bark in whole tenths: one product stack per action. */
function deliver(c: V7ActionContext, j: Job, origin: string, tenths: number) {
  let p = c.world.stacks.find(
    (s) =>
      s.id === j.product &&
      s.owner === c.actor.id &&
      s.resource === 'bark' &&
      !s.reservedFor &&
      plain(s),
  );
  if (!p) {
    p = {
      id: v7Id(c.world, 'item'),
      resource: 'bark',
      quantity: 0,
      quantityTenths: 0,
      owner: c.actor.id,
      position: { ...c.actor.position },
      origin,
      harvestedAt: c.world.tick,
    };
    c.world.stacks.push(p);
    j.product = p.id;
    j.outputs.push(p.id);
  }
  foodSetQuantity(p, foodTenths(p.quantity) + tenths);
  return p;
}

/** The lifted sheet comes free: the piece loses exactly it; whole tenths move to carried bark
 * in the same step, the remainder is debris at the spot. */
function detach(
  c: V7ActionContext,
  j: Job,
  s: V7Stack,
  r: Piece,
  sheet: number,
) {
  const w = c.world,
    b = basis(w),
    tenths = Math.floor(sheet / b.tenthMicro),
    debris = sheet - tenths * b.tenthMicro,
    next: Piece = {
      ...r,
      bark: r.bark - sheet,
      lifted: 0,
      removed: r.removed + tenths * b.tenthMicro,
      debris: r.debris + debris,
      lastWork: j.id,
      tick: w.tick,
    };
  setPiece(w, s, next);
  j.detached += sheet;
  j.tenths += tenths;
  j.debris += debris;
  const product = tenths ? deliver(c, j, s.origin, tenths) : null,
    sheetArea = area(w, sheet),
    piece = {
      piece: s.id,
      area: sheetArea,
      width: r.circumference,
      length: round(sheetArea / r.circumference),
      mass: mass(sheet),
      usableUnits: tenths / 10,
      usableArea: round((tenths * b.areaPerBarkUnit) / 10),
      debrisMass: mass(debris),
      debrisArea: area(w, debris),
      form: tenths ? 'detached sheet' : 'fragments only',
      product: product?.id ?? null,
    };
  j.sheets = [...j.sheets, piece];
  event(
    w,
    c.actor,
    EVENTS.detached,
    tenths
      ? `A ${shown(sheetArea)} m2 sheet came free of ${s.id}: ${String(tenths / 10)} bark unit of usable sheet; ${shown(mass(debris))} mass of edge debris stays here.`
      : `Only ${shown(sheetArea)} m2 came free of ${s.id}, under one tenth of a bark unit: fragments left here as debris, no usable bark.`,
    {
      ...summary(w, j),
      sheet: piece,
      pieceState: pieceView(w, s, next),
      visual: visual(tenths ? 'detached-sheet' : 'fragments', true, {
        surface: condition(next),
        sheet: { length: piece.length, width: piece.width },
      }),
    },
    s.id,
  );
  if (product) {
    const id = event(
      w,
      c.actor,
      EVENTS.transferred,
      `${String(tenths / 10)} bark unit moved into your carried bark ${product.id} (now ${String(product.quantity)}).`,
      {
        ...summary(w, j),
        from: s.id,
        product: product.id,
        units: tenths / 10,
        quantityAfter: product.quantity,
        visual: visual('transferred', false, { product: product.id }),
      },
      product.id,
    );
    j.transfers = [...j.transfers, id];
  }
  return next;
}

/** Ends an open action once: the claim is released, partial work and products stay. */
function settle(
  w: V7World,
  a: V7Actor,
  j: Job,
  status: 'cancelled' | 'stopped' | 'completed',
  reason: string,
) {
  for (const s of w.stacks.filter((s) => s.reservedFor === j.id))
    delete s.reservedFor;
  if (status === 'completed') j.status = 'completed';
  else workStop(w, a, j, reason, false);
  j.status = status;
  j.stopReason = reason;
  j.remainingWork = 0;
  j.piece = '';
  sync(w, a, j);
}
function end(
  c: V7ActionContext,
  j: Job,
  status: 'cancelled' | 'stopped' | 'completed',
  reason: string,
): V7HandlerResult {
  settle(c.world, c.actor, j, status, reason);
  event(
    c.world,
    c.actor,
    EVENTS[status],
    `${status === 'completed' ? 'Completed' : status === 'cancelled' ? 'Cancelled' : 'Stopped'}: ${reason}. Detached bark stays yours; partial stripping stays on the piece; nothing is refunded.`,
    { ...summary(c.world, j), visual: visual(status, false) },
    j.id,
  );
  return { complete: true, writes: [j.id] };
}
function pause(
  c: V7ActionContext,
  j: Job,
  reason: string,
  extra: V7Data = {},
): V7HandlerResult {
  j.status = 'paused';
  j.reason = reason;
  event(
    c.world,
    c.actor,
    EVENTS.paused,
    `Paused before work: ${reason}. Nothing was spent; the claim and products stay.`,
    { ...summary(c.world, j), ...extra, visual: visual('paused', false) },
    j.id,
  );
  sync(c.world, c.actor, j);
  return { complete: true, writes: [j.id] };
}

/** One paid collection round after fresh checks. */
function advance(c: V7ActionContext, j: Job): V7HandlerResult {
  const { world: w, actor: a } = c,
    b = basis(w);
  if (!open(j)) throw refuse('This collection is already settled.');
  const resumed = j.status === 'paused';
  let s = j.piece ? w.stacks.find((x) => x.id === j.piece) : undefined;
  if (j.piece) {
    const r = s ? recordOf(s) : null;
    if (
      !s ||
      !r ||
      s.reservedFor !== j.id ||
      foodTenths(s.quantity) !== 10 ||
      (s.owner !== null && s.owner !== a.id) ||
      v7Signature(r) !== j.signature
    )
      return end(
        c,
        j,
        'stopped',
        'the claimed piece is gone or changed outside this work; detached bark is unaffected',
      );
    if (
      s.owner === null &&
      v7Distance(a.position, s.position) > a.radius + w.config.interaction
    )
      return pause(c, j, `${s.id} is out of reach`);
  }
  const lying = posture(w, a);
  if (lying) return pause(c, j, lying);
  let src: Source | null = null;
  if (!s) {
    try {
      src = resolve(c, j.source);
    } catch {
      return pause(c, j, `${j.source} is not within reach`);
    }
    if (piecesLeft(src) < 1 || unworkable(c, src))
      return end(
        c,
        j,
        'completed',
        `${j.source} has no further workable piece`,
      );
  }
  if (a.vitals.energy + 1e-9 < HAND_BARK.roundEnergy)
    return pause(
      c,
      j,
      `a round needs ${String(HAND_BARK.roundEnergy)} energy`,
      {
        requiredEnergy: HAND_BARK.roundEnergy,
      },
    );
  if (!s && src) {
    s = draw(c, src, j);
    s.reservedFor = j.id;
    j.piece = s.id;
  }
  if (!s) throw new Error('No piece to work.');
  const r = recordOf(s);
  if (!r) throw new Error('Missing piece record.');
  const m = Math.min(b.roundMicro, r.bark - r.lifted, j.limit - j.separated),
    cost = round((HAND_BARK.roundEnergy * m) / b.roundMicro);
  if (!workPay(c, j, cost)) throw new Error('Energy changed before the round.');
  a.vitals.energy = round(a.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  j.x = a.position.x;
  j.y = a.position.y;
  if (resumed)
    event(
      w,
      a,
      EVENTS.resumed,
      `Collection resumed on ${s.id} after fresh checks.`,
      { ...summary(w, j), visual: visual('resumed', true) },
      j.id,
    );
  j.separated += m;
  const next = detach(c, j, s, r, r.lifted + m);
  j.signature = v7Signature(next);
  if (next.bark <= 0) {
    delete s.reservedFor;
    j.piece = '';
  }
  if (j.separated >= j.limit)
    return end(c, j, 'completed', 'the requested area was separated');
  const after = (() => {
    try {
      return resolve(c, j.source);
    } catch {
      return null;
    }
  })();
  if (!j.piece && (!after || after.kind === 'piece' || piecesLeft(after) < 1))
    return end(c, j, 'completed', `${j.source} has no further workable piece`);
  j.remainingWork = Math.max(1, estimate(c, j, after));
  sync(w, a, j);
  return {
    complete: false,
    remaining: j.remainingWork,
    writes: [j.id, s.id, j.source, ...j.outputs],
  };
}

function requested(c: V7ActionContext, fallback?: number): number {
  const v = c.action.args.maxArea;
  if (v === undefined && fallback !== undefined) return fallback;
  try {
    return v7Number(v, 'maxArea', HAND_BARK.minRequest, HAND_BARK.maxRequest);
  } catch {
    throw refuse(
      `maxArea (m2, ${String(HAND_BARK.minRequest)} to ${String(HAND_BARK.maxRequest)}) bounds the separation.`,
    );
  }
}
/** Checks shared by trial and collect, all before any cost. */
function startable(c: V7ActionContext, energy: number): Source {
  const existing = workFind(c);
  if (existing && open(existing))
    throw refuse(
      `Your collection ${existing.id} is open: resume or cancel it first.`,
    );
  const src = resolve(c, v7String(c.action.args.source, 'source'));
  const why = unworkable(c, src);
  if (why) throw refuse(why);
  checkPatch(c, src);
  const lying = posture(c.world, c.actor);
  if (lying) throw refuse(`No work: ${lying}.`);
  if (c.actor.vitals.energy + 1e-9 < energy)
    throw refuse(
      `This needs ${String(energy)} energy before it starts; you have ${shown(c.actor.vitals.energy)}.`,
    );
  return src;
}
function init(c: V7ActionContext, j: Job, src: Source, limit: number) {
  const b = basis(c.world);
  j.source = src.id;
  j.sourceKind = src.kind;
  j.patch = patchOf(src.id);
  j.target = src.id;
  j.piece = '';
  j.pieces = [];
  j.requested = limit;
  j.limit = Math.round(limit * b.arealMass * MICRO);
  j.separated = 0;
  j.detached = 0;
  j.tenths = 0;
  j.debris = 0;
  j.product = '';
  j.sheets = [];
  j.transfers = [];
  j.signature = '';
  j.stopReason = null;
}

/** Inspection status for each kind of source. */
const STATUS: Record<Kind, [string, string]> = {
  pile: ['hand-separable-edge', 'no-whole-piece'],
  branch: ['hand-separable-edge', 'no-whole-piece'],
  piece: ['hand-separable-edge', 'no-attached-bark'],
  'loose-bark': ['loose-stock', 'loose-stock'],
  'detached-bark': ['already-detached', 'already-detached'],
  standing: ['no-hand-separable-edge', 'no-hand-separable-edge'],
  unresolved: ['unresolved', 'unresolved'],
  none: ['no-represented-bark', 'no-represented-bark'],
};
/** Visible facts only: edges, piece size, cracks or rot, condition. */
function finding(
  c: V7ActionContext,
  src: Source,
): { value: V7Data; status: string; resource: string } {
  const w = c.world,
    b = basis(w),
    edge = piecesLeft(src) > 0,
    status = STATUS[src.kind][edge ? 0 : 1],
    o = src.object,
    s = src.stack,
    r = src.record;
  const resource =
    s?.resource ??
    (typeof o?.data.resource === 'string' ? o.data.resource : '');
  const value: V7Data = {
    source: src.id,
    sourceKind: src.kind,
    resource,
    sourceRevision: o?.revision ?? r?.lastWork ?? null,
    status,
    patches: [],
    note: edge ? '' : (unworkable(c, src) ?? ''),
  };
  if (!['pile', 'branch', 'piece'].includes(src.kind))
    return { value, status, resource };
  if (s && r) value.state = pieceView(w, s, r);
  else value.pieces = piecesLeft(src);
  if (edge)
    value.patches = [
      {
        patch: patchOf(src.id),
        edge: !r
          ? 'bark edge exposed at the broken end of each fallen piece'
          : r.lifted
            ? 'lifted flap at the worked end'
            : 'separation line at the worked end',
        condition: r ? condition(r) : 'intact-bark',
        pieceLength: b.pieceLength,
        circumference: b.circumference,
        barkAreaPerPiece: b.barkAreaPerUnit,
        arealMass: b.arealMass,
        thickness: 'not represented',
        waterShare: b.water,
        rotOrCracks: 'none represented',
        separation:
          'stated model: lifts along the grain from the broken end at safe hand force; a trial measures it',
      },
    ];
  return { value, status, resource };
}
function inspect(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    src = resolve(c, v7String(c.action.args.source, 'source')),
    held = src.stack?.reservedFor;
  if (held && !jobs(w).some((j) => j.id === held && j.owner === a.id))
    throw refuse('This piece is claimed by unfinished work.');
  if (a.vitals.energy + 1e-9 < HAND_BARK.observe)
    throw refuse(`Inspection needs ${String(HAND_BARK.observe)} energy.`);
  v7Spend(a, HAND_BARK.observe);
  const { value, status, resource } = finding(c, src);
  openRemember(c, {
    key: `${src.id}:accessible-bark`,
    subject: resource || src.id,
    property: 'hand-accessible bark edges',
    value,
    method: `close look at visible surfaces (${String(HAND_BARK.observe)} energy)`,
    condition: 'visible surface only; nothing pulled',
    verified: false,
  });
  event(
    w,
    a,
    EVENTS.inspected,
    `Inspection of ${src.id}: ${status}. Only visible facts were recorded; nothing was pulled.`,
    {
      ...value,
      operation: ID,
      revision: REVISION,
      energy: HAND_BARK.observe,
      visual: visual(
        status === 'hand-separable-edge' ? 'inspected' : 'no-usable-patch',
        false,
      ),
    },
    src.id,
  );
  return { complete: true, writes: [] };
}

/** One bounded pull: lifts a flap that stays attached unless it reaches the far end. */
function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    b = basis(w),
    src = startable(c, HAND_BARK.trialEnergy),
    bound = Math.min(HAND_BARK.trialArea, requested(c, HAND_BARK.trialArea));
  if (src.record && src.record.bark - src.record.lifted <= 0)
    throw refuse('Its bark is already lifted to the far end.');
  const j = workCreate(c, 'trial', 1) as Job;
  init(c, j, src, bound);
  const s = draw(c, src, j),
    r = recordOf(s);
  if (!r) throw new Error('Missing piece record.');
  const m = Math.min(b.trialMicro, r.bark - r.lifted, j.limit),
    cost = round((HAND_BARK.trialEnergy * m) / b.trialMicro);
  j.piece = s.id;
  if (!workPay(c, j, cost)) throw new Error('Energy changed before the pull.');
  a.vitals.energy = round(a.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  j.separated = m;
  const lifted: Piece = {
      ...r,
      lifted: r.lifted + m,
      lastWork: j.id,
      tick: w.tick,
    },
    free = lifted.lifted >= lifted.bark;
  setPiece(w, s, lifted);
  const measured = {
    piece: s.id,
    edge: 'broken end',
    pulledLength: round(area(w, m) / r.circumference),
    liftedArea: area(w, m),
    liftedMass: mass(m),
    force: 'within safe hand force',
    behaviour: 'separated along the grain',
    damage: {
      woodExposedUnderFlap: area(w, lifted.lifted),
      strippedBefore: area(w, r.removed + r.debris),
    },
    detached: free,
    paidEnergy: cost,
  };
  event(
    w,
    a,
    EVENTS.pulled,
    free
      ? `Bounded pull at the edge of ${s.id}: ${shown(area(w, m))} m2 lifted and the flap reached the far end.`
      : `Bounded pull at the edge of ${s.id}: a ${shown(measured.pulledLength)} m flap (${shown(area(w, m))} m2) lifted along the grain and stays attached; nothing came free.`,
    {
      ...summary(w, j),
      measured,
      pieceState: pieceView(w, s, lifted),
      visual: visual(free ? 'pulled-free' : 'flap-lifted', true, {
        surface: condition(lifted),
      }),
    },
    s.id,
  );
  if (free) detach(c, j, s, lifted, lifted.lifted);
  openRemember(c, {
    key: `${src.id}:hand-pull`,
    subject: 'branch',
    property: 'bounded hand pull at the bark edge',
    value: v7Json(measured),
    method: 'own bounded hand pull',
    condition: `fallen piece ${s.id}`,
    verified: false,
  });
  j.status = 'completed';
  j.remainingWork = 0;
  j.piece = '';
  sync(w, a, j);
  return { complete: true, writes: [j.id, s.id, src.id, ...j.outputs] };
}

function collect(c: V7ActionContext): V7HandlerResult {
  const existing = workFind(c) as Job | undefined;
  if (existing && open(existing) && c.operation?.first === false)
    return advance(c, existing);
  if (c.operation?.first === false)
    throw refuse('The bound collection is already settled.');
  const src = startable(c, HAND_BARK.roundEnergy),
    bound = requested(c);
  const j = workCreate(c, 'collect', 1) as Job;
  init(c, j, src, bound);
  j.initialWork = Math.max(1, estimate(c, j, src));
  j.remainingWork = j.initialWork;
  event(
    c.world,
    c.actor,
    EVENTS.started,
    `Collection from ${src.id} opened for at most ${shown(bound)} m2; no bark is supplied before paid work.`,
    { ...summary(c.world, j), visual: visual('started', false) },
    j.id,
  );
  return advance(c, j);
}

function resume(c: V7ActionContext): V7HandlerResult {
  const j = workFind(c) as Job | undefined;
  if (!j || !open(j))
    throw refuse('No unfinished collection of yours to resume.');
  if (
    c.operation?.first !== false &&
    c.actor.vitals.energy + 1e-9 < HAND_BARK.roundEnergy
  )
    throw refuse(`A round needs ${String(HAND_BARK.roundEnergy)} energy.`);
  return advance(c, j);
}

function cancel(c: V7ActionContext): V7HandlerResult {
  const j = workFind(c) as Job | undefined;
  if (!j || !open(j))
    throw refuse('No unfinished collection of yours to cancel.');
  j.x = c.actor.position.x;
  j.y = c.actor.position.y;
  return end(c, j, 'cancelled', 'cancelled by you');
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'inspect') return inspect(c);
  if (mode === 'trial') return trial(c);
  if (mode === 'collect') return collect(c);
  if (mode === 'resume') return resume(c);
  if (mode === 'cancel') return cancel(c);
  throw refuse(`mode is one of ${MODES.join(', ')}.`);
}

export const LONG_EX27_BARK: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Separate accessible bark by hand: inspect a source for a hand-separable edge, test it with a bounded pull and separate bark into carried bark with a conserved record on the worked piece.',
  reuse: {
    experiment:
      'bark-separation@1 (ex15 fallen-branch bark model, after bark-extraction@1 of ex12: 10% of branch mass, 0.5 m2 per bark unit, 2 m pieces); inspect-strip-bark@1 (ex10 represented-layer check); prepare-food-portions@1 and assemble-weather-shelter@1 (work record, pause and death pattern; the lean-to cover basis)',
    source:
      'long-bark-separation.ts (fallenBranchBarkModel, an added export); open-bark-accounting.ts (barkSubstrate); collective-work.ts (workCreate, workFind, workPay, workStop, collectiveJobs); continuous-base.ts (v7Spend, v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestEvent); continuous-geometry.ts (v7Reach, v7Visible, v7Distance); material-lots.ts (materialPortion); forest-food-accounting.ts (foodTenths, foodSetQuantity); long-ex27-lean-to-physics.ts (LEAN_TO_KIND, leanToOccupants)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: work on sources in place, the bounded pull, the per-round ceiling, the piece record and the pause, cancel and death handling.',
  },
  abilities: [
    {
      id: ID,
      name: 'Separate accessible bark by hand',
      function:
        'Inspect a reachable source for a hand-separable bark edge, test it with one bounded pull, and separate bark from it by hand into carried bark; resume or cancel unfinished work.',
      equivalence: 'bark:accessible-edge:hand-separation:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          source: { type: 'string' },
          patch: { type: 'string' },
          maxArea: {
            type: 'number',
            minimum: HAND_BARK.minRequest,
            maximum: HAND_BARK.maxRequest,
          },
          processId: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: { source: 'optional-exact-visible' },
      prerequisites: [],
      learning: 2,
      costs:
        'Study: 2 rounds. Each mode takes one round. source: an exact visible source in reach (an object within interaction reach, a ground item in reach or your own carried item); patch, if named, must be the edge inspect reports (source:edge). inspect: 0.2 energy; reports visible facts only (edges, piece size, cracks or rot, condition) and may find no usable patch. trial: needs 1 energy; one bounded hand pull lifting at most 0.05 m2 (or maxArea), 1 energy per 0.05 m2 lifted. collect: needs maxArea (0.01 to 3 m2, the bound of the whole action) and 2 energy before each round; each round separates at most 0.1 m2 and costs 2 energy per 0.1 m2 separated; the action continues round by round. resume: the next round of your paused collection after fresh checks. cancel: ends it, no energy. Refused before any cost: unknown, unseen or out-of-reach source, no hand-separable edge, an open collection, lying in a lean-to, too little energy. Hands only: no cutting, climbing, felling, levering or blade.',
      effects:
        "Represented bark (the fallen-branch model of bark-separation@1): a fallen-branch unit is one 2 m piece whose 1.1 mass holds 0.11 bark, 0.183 m2 around 0.092 m, lifting by hand from the broken ends; thickness is not represented. Standing trees have no represented loose edge, rot, split or separable layer: their bark counts as tightly attached and is refused. Loose bark stock stays gather's, ground bark pickup's. On a pile one piece is drawn and worked where it lies beside you; a carried stack gives one piece, still carried. A trial flap stays attached unless it reaches the far end. A collect round tears the separated strip and any flap free. Each detached sheet becomes plain carried bark in whole tenths (0.05 m2, the lean-to's 0.5 m2 a unit); the rest is debris left there. The piece loses exactly that bark and keeps a record (attached, lifted, removed, debris, exposed wood); it never regrows and is no plain lean-to piece. A round not worked pauses; a lost or changed piece stops the work; cancel and death release the claim once; partial work stays; items follow ordinary rules. Nothing is refunded or duplicated; no shelter, comfort or reward follows.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completion event never carries a qualified flag: separating bark earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: {
        abilities: [],
        resources: ['branch', 'bark'],
        knowledge: [],
      },
      execution: {
        duration: null,
        interruption: 'cancel',
        progress:
          'inspect and trial complete in one round. collect keeps its id, source, piece, bound, separated, detached and debris mass, products, transfers, rounds and paid energy; each round is paid once; resume continues after revalidation; completion, stop, cancellation and death settle once.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  afterEnvironment(w) {
    for (const j of jobs(w).filter(open)) {
      const a = w.actors.find((a) => a.id === j.owner);
      if (!a || a.vitals.health <= 0) continue;
      for (const s of w.stacks.filter(
        (s) => s.reservedFor === j.id && s.owner === a.id,
      ))
        s.position = { ...a.position };
      // No unattended work: a round without paid work leaves the action paused.
      if (j.status === 'active' && j.lastPaid < w.tick) {
        j.status = 'paused';
        j.reason = 'Not worked this round; the claim and products stay.';
        event(
          w,
          a,
          EVENTS.paused,
          'Collection paused because it was not worked this round; nothing progressed.',
          { ...summary(w, j), visual: visual('paused', false) },
          j.id,
        );
      }
      sync(w, a, j);
    }
  },
  onDeath(w, a) {
    for (const j of jobs(w).filter((j) => j.owner === a.id && open(j))) {
      j.x = a.position.x;
      j.y = a.position.y;
      settle(w, a, j, 'stopped', 'ended by death');
      event(
        w,
        a,
        EVENTS.stopped,
        'Stopped by death: the claim is released once; partial stripping stays on the piece and carried items follow the ordinary rules. Nothing is refunded.',
        { ...summary(w, j), cause: 'death', visual: visual('stopped', false) },
        j.id,
      );
    }
  },
};
