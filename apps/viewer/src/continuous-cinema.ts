import { forestClimate } from '@self-evolving-world/world-core';
import type { V7Point, V7World } from '@self-evolving-world/world-core';
import { loadCinemaArt, personColor } from './continuous-cinema-art.js';
import type { CinemaArt } from './continuous-cinema-art.js';
import {
  ART_PIXELS,
  blockSize,
  CINEMA_PATH,
  parseCinema,
  screenSeconds,
  snapScale,
  STATS_CAPABILITIES,
  statsCard,
  statsReading,
  subtitleScreens,
  talkHolds,
  travelSeconds,
} from './continuous-cinema-data.js';
import type {
  CinemaBeat,
  CinemaData,
  CinemaShot,
  CinemaSource,
  CinemaStats,
  CinemaStatsCard,
} from './continuous-cinema-data.js';
import { drawCinema } from './continuous-cinema-scene.js';
import type { CinemaPerson, CinemaView } from './continuous-cinema-scene.js';
import type { SceneIndex } from './continuous-history.js';
import { ReplayClient } from './replay-client.js';
import './continuous-cinema.css';
import { warnAboutEngine } from './engine-math.js';

// Replays verify only where math matches the recording engine; say so before loading.
warnAboutEngine();

/*
 * Cinema shots page: plays the published shots over worlds replayed and verified in this
 * browser. Each beat shows one recorded round; words and events are the resolved archive
 * text. Only the camera, art, lighting and the motion between recorded rounds are added.
 */
const ABOUT =
  'Art, camera, lighting and the motion between recorded rounds are presentation. Words, private views, event texts, rounds, positions, objects, weather and call ids come from the archives, replayed and verified in this browser before each shot plays. No line, event or action is added.';
/** Characters per subtitle screen: two lines at both 1920 × 1080 and 1280 × 720. */
const LIMITS = { single: 116, split: 108, card: 200, view: 170 };
/** The talk cut allows a third line, so fewer thoughts are split across screens. */
const TALK_LIMITS = { ...LIMITS, single: 130, split: 132 };

interface Step {
  beat: number;
  screen: number;
  screens: number;
  text: string;
}
interface Pane {
  run: string;
  label: string;
  element: HTMLElement;
  canvas: HTMLCanvasElement;
  corner: HTMLElement;
  frames: Map<number, V7World>;
  view: CinemaView | null;
  strides: Map<string, number>;
  last: Map<string, V7Point>;
}

const found = document.getElementById('cinema');
if (!found) throw new Error('Missing cinema root.');
const root: HTMLElement = found;
root.className = 'cinema';
root.innerHTML = `<div class="cinema-stage" id="stage"></div>
<div class="cinema-overlay cinema-title" id="title" hidden></div>
<div class="cinema-overlay cinema-card" id="card" hidden></div>
<div class="cinema-overlay cinema-subtitle" id="subtitle" hidden></div>
<div class="cinema-overlay cinema-view" id="view" hidden></div>
<div class="cinema-overlay cinema-goals" id="goals" hidden></div>
<div class="cinema-overlay cinema-stats" id="stats" hidden></div>
<div class="cinema-overlay cinema-sources" id="sources" hidden></div>
<div class="cinema-overlay cinema-about" id="about" hidden><h2>About these shots</h2><p></p><small>Press A to close.</small></div>
<nav class="cinema-hud" id="hud" aria-label="Shot controls"><div class="hud-shots" id="shots"></div><span class="hud-step" id="step"></span><button id="play" type="button">Play</button><button id="about-button" type="button">About</button></nav>
<div class="cinema-fade" id="fade"></div>
<div class="cinema-status" id="status" role="status">Loading shots…</div>`;
const el = (id: string): HTMLElement => {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing cinema element: ${id}`);
  return e;
};
const stage = el('stage');
const overlays = {
  title: el('title'),
  card: el('card'),
  subtitle: el('subtitle'),
  view: el('view'),
  goals: el('goals'),
  stats: el('stats'),
  sources: el('sources'),
  about: el('about'),
};
const status = el('status');
const fade = el('fade');
const hud = el('hud');
const playButton = el('play');
const aboutText = overlays.about.querySelector('p');
if (aboutText) aboutText.textContent = ABOUT;

const params = new URLSearchParams(location.search);
/** `cut=talk`: the shorter cut of the shots that have one, which plays by itself. */
const talking = params.get('cut') === 'talk';
const autoplay = talking
  ? params.get('autoplay') !== '0'
  : params.get('autoplay') === '1';
root.dataset.cut = talking ? 'talk' : 'complete';
const clients = new Map<string, ReplayClient>();
const frameCache = new Map<string, Map<number, V7World>>();
let art: CinemaArt | undefined;
let data: CinemaData | undefined;
let shot: CinemaShot | undefined;
let shotAt = 0;
let steps: Step[] = [];
/** Seconds each talk step holds; empty in the complete cut. */
let holds: number[] = [];
let panes: Pane[] = [];
let index = 0;
let clock = 0;
let travel: {
  from: number;
  to: number;
  start: number;
  duration: number;
} | null = null;
let arrivedAt = 0;
let playing = false;
let loadToken = 0;
let names: Map<string, string> = new Map();

const node = (tag: string, className = '', text?: string): HTMLElement => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
};
const nameOf = (id: string): string => names.get(id) ?? id;
const ease = (t: number): number =>
  t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
const currentBeat = (): CinemaBeat | undefined => {
  const step = steps[index];
  return step ? shot?.beats[step.beat] : undefined;
};

function expand(s: CinemaShot): Step[] {
  const split = s.panes.length > 1;
  const limits = talking && s.talk ? TALK_LIMITS : LIMITS;
  return s.beats.flatMap((b, beat) => {
    const limit =
      b.kind === 'card'
        ? limits.card
        : b.kind === 'view'
          ? limits.view
          : split
            ? limits.split
            : limits.single;
    const screens =
      b.kind === 'speech' ||
      b.kind === 'request' ||
      b.kind === 'view' ||
      b.kind === 'card'
        ? subtitleScreens(b.text, limit)
        : [b.text];
    return screens.map((text, screen) => ({
      beat,
      screen,
      screens: screens.length,
      text,
    }));
  });
}

/** Characters a viewer has to read on a step, card labels and goal fields included. */
function readingLength(step: Step, beat: CinemaBeat): number {
  if (beat.kind === 'open')
    return (shot?.title.length ?? 0) + (shot?.summary.length ?? 0);
  if (beat.kind === 'stats' && beat.stats)
    return (
      (shot?.title.length ?? 0) + statsReading(statsCard(beat.stats, nameOf))
    );
  const own = step.screen === 0 ? beat.heading.length : 0;
  const fields = beat.fields.reduce((a, [k, v]) => a + k.length + v.length, 0);
  const goals = beat.goals.reduce(
    (a, g) =>
      a +
      g.goal.length +
      g.fields.reduce((b, [k, v]) => b + k.length + v.length, 0),
    0,
  );
  return step.text.length + own + (step.screen === 0 ? fields : 0) + goals;
}

/** Hold times of a talk cut: by text length, aiming at its playing time. */
function talkTimes(s: CinemaShot, seconds: number): number[] {
  let travelling = 0;
  steps.forEach((step, i) => {
    const before = steps[i - 1];
    const beat = s.beats[step.beat],
      previous = before ? s.beats[before.beat] : undefined;
    if (!beat || !previous || before?.beat === step.beat) return;
    travelling += beat.cut
      ? CUT_SECONDS
      : travelSeconds(beat.round - previous.round);
  });
  const held = talkHolds(
    steps.map((step) => {
      const beat = s.beats[step.beat];
      return beat ? readingLength(step, beat) : 0;
    }),
    travelling,
    seconds,
  );
  // The planned playing time, from the first screen to the end of the last hold.
  root.dataset.seconds = (travelling + held.reduce((a, b) => a + b, 0)).toFixed(
    1,
  );
  return held;
}

/** Seconds a step holds once its round is reached, for autoplay. */
function holdSeconds(step: Step, beat: CinemaBeat): number {
  const timed = holds[index];
  if (timed !== undefined) return timed;
  switch (beat.kind) {
    case 'open':
      return 5.5;
    case 'goals':
      return 12;
    case 'stats':
      return 16;
    case 'source':
      return 9;
    case 'view':
      return screenSeconds(step.text) + 1.6;
    case 'card':
      return Math.min(8, 3 + step.text.length / 24 + beat.fields.length * 0.5);
    default:
      return screenSeconds(step.text);
  }
}

async function verify(
  run: string,
  rounds: readonly number[],
  token: number,
  progress: (round: number, done: number) => void,
): Promise<Map<number, V7World> | null> {
  const cache = frameCache.get(run) ?? new Map<number, V7World>();
  frameCache.set(run, cache);
  const response = await fetch(`./experiments/${run}/replay.json`, {
    cache: 'no-store',
  });
  if (!response.ok)
    throw new Error(`Archive unavailable (${String(response.status)}).`);
  const index = (await response.json()) as SceneIndex;
  let client = clients.get(run);
  if (!client) {
    client = new ReplayClient(
      new Worker(new URL('./replay-worker.ts', import.meta.url), {
        type: 'module',
      }),
    );
    clients.set(run, client);
  }
  let done = 0;
  for (const round of rounds) {
    if (token !== loadToken) return null;
    if (!cache.has(round)) {
      const part = index.segments.find(
        (p) => p.start <= round && p.end >= round,
      );
      if (!part)
        throw new Error(`${run} round ${String(round)} is not recorded.`);
      const value = await client.seek(
        {
          url: new URL(`./experiments/${run}/${part.path}`, location.href).href,
          part,
          tick: round,
        },
        () => undefined,
      );
      if (!value || token !== loadToken) return null;
      cache.set(round, value.world);
    }
    progress(round, ++done);
  }
  return cache;
}

function buildPanes(s: CinemaShot): void {
  stage.replaceChildren();
  stage.dataset.panes = String(s.panes.length);
  panes = s.panes.map((p, i) => {
    const element = node('section', 'cinema-pane');
    element.dataset.pane = String(i);
    element.dataset.run = p.run;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute(
      'aria-label',
      `${p.run.toUpperCase()} replayed forest scene`,
    );
    const corner = node('div', 'cinema-corner');
    element.append(canvas, corner);
    stage.append(element);
    return {
      run: p.run,
      label: p.label,
      element,
      canvas,
      corner,
      frames: new Map(),
      view: null,
      strides: new Map(),
      last: new Map(),
    };
  });
  resize();
}

function resize(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const p of panes) {
    const w = Math.max(1, Math.round(p.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(p.canvas.clientHeight * dpr));
    if (p.canvas.width !== w || p.canvas.height !== h) {
      p.canvas.width = w;
      p.canvas.height = h;
    }
  }
}

/** The recorded world at or before a round (every shot round is prefetched). */
function worldAt(p: Pane, round: number): V7World {
  for (let r = round; r >= 0; r--) {
    const w = p.frames.get(r);
    if (w) return w;
  }
  const first = p.frames.values().next().value;
  if (!first) throw new Error('No verified world.');
  return first;
}

/** The beat that frames a pane at a step: its own latest beat, else its next. */
function framingBeat(pane: number, at: number): CinemaBeat | undefined {
  if (!shot) return undefined;
  const beats = shot.beats;
  const current = steps[at]?.beat ?? 0;
  const own = (b: CinemaBeat | undefined) =>
    b && b.pane === pane && b.kind !== 'goals' && b.kind !== 'source';
  const beat = beats[current];
  if (beat && (beat.pane === pane || panes.length === 1)) return beat;
  for (let i = current; i >= 0; i--) if (own(beats[i])) return beats[i];
  for (let i = current + 1; i < beats.length; i++)
    if (own(beats[i])) return beats[i];
  // A side the talk cut does not quote keeps the framing it has in the complete cut.
  return data?.shots[shotAt]?.beats.find(own) ?? beat;
}

/** Framings by pane, step and size, so consecutive beats can be compared. */
const framed = new Map<string, CinemaView>();
const ratio = (): number => Math.min(2, window.devicePixelRatio || 1);
function targetView(p: Pane, pane: number, at = index): CinemaView {
  const W = Math.max(1, p.canvas.clientWidth),
    H = Math.max(1, p.canvas.clientHeight);
  const key = `${shot?.id ?? ''}:${String(pane)}:${String(at)}:${String(W)}x${String(H)}@${String(ratio())}`;
  const cached = framed.get(key);
  if (cached) return { ...cached };
  const beat = shot?.beats[steps[at]?.beat ?? 0];
  // The screens of one beat keep one framing.
  if (at > 0 && steps[at - 1]?.beat === steps[at]?.beat) {
    const same = targetView(p, pane, at - 1);
    framed.set(key, same);
    return { ...same };
  }
  let view = frameFor(p, pane, at, W, H);
  // Consecutive beats change zoom by at most 1.6x, except into a cut or out of the title.
  const before = shot?.beats[steps[at - 1]?.beat ?? 0];
  if (at > 0 && beat && !beat.cut && before?.kind !== 'open') {
    const previous = targetView(p, pane, at - 1).scale;
    // One step of the pixel grid is always allowed, however coarse the screen makes it.
    const single =
      Math.abs(view.scale - previous) <= ART_PIXELS / ratio() + 1e-6;
    if (single) {
      // Keep the beat's own framing.
    } else if (view.scale > previous * 1.6 + 1e-6)
      view = frameFor(
        p,
        pane,
        at,
        W,
        H,
        snapScale(previous * 1.6, ratio(), previous * 1.6),
      );
    else if (view.scale < previous / 1.6 - 1e-6) {
      const step = ART_PIXELS / ratio();
      view = frameFor(
        p,
        pane,
        at,
        W,
        H,
        Math.ceil(previous / 1.6 / step - 1e-6) * step,
      );
    }
  }
  // Keep the camera over the recorded world.
  const world = worldAt(p, beat?.round ?? clock);
  const clamp = (v: number, half: number, size: number) =>
    half * 2 >= size ? size / 2 : Math.min(size - half, Math.max(half, v));
  const over = (v: CinemaView): CinemaView => ({
    x: clamp(v.x, W / 2 / v.scale, world.config.width),
    y: clamp(v.y, H / 2 / v.scale, world.config.height),
    scale: v.scale,
  });
  const kept = over(view);
  const west = kept.x > view.x + 1e-6;
  view = kept;
  // The title covers the left half of the screen. Near the world's west edge the camera
  // cannot move the framed person clear of it, so it steps in on the pixel grid, up to
  // twice as close, until they stand whole between the centre and the right edge.
  const subject = beat?.focus
    .map((id) => world.actors.find((a) => a.id === id)?.position)
    .find((q) => q !== undefined);
  const clear = (v: CinemaView) =>
    !subject ||
    ((subject.x - v.x - 0.7) * v.scale >= 0 &&
      (subject.x - v.x + 0.7) * v.scale <= W / 2);
  const step = ART_PIXELS / ratio();
  if (beat?.kind === 'open' && panes.length === 1 && west && !clear(view))
    for (let s = view.scale + step; s <= view.scale * 2 + 1e-6; s += step) {
      const closer = over(frameFor(p, pane, at, W, H, s));
      if (clear(closer)) {
        view = closer;
        break;
      }
    }
  framed.set(key, view);
  return { ...view };
}

/** The camera for one pane at one step. People stay at least 22% of the frame high in
 * group and close shots; titles are wide; split panes share one fixed scale. Every scale is
 * a whole multiple of the pixel-art grid; `forced` replaces the beat's own scale. */
function frameFor(
  p: Pane,
  pane: number,
  at: number,
  W: number,
  H: number,
  forced?: number,
): CinemaView {
  const beat = shot?.beats[steps[at]?.beat ?? 0];
  // The goal card quotes one person's goal: both sides show that person below the card.
  const framing =
    beat?.kind === 'goals' ? beat : (framingBeat(pane, at) ?? beat);
  const world = worldAt(p, beat?.round ?? clock);
  const position = (id: string) =>
    world.actors.find((a) => a.id === id)?.position;
  const ids = (framing?.focus ?? []).filter((id) => position(id));
  const people = (ids.length ? ids : world.actors.map((a) => a.id)).flatMap(
    (id) => {
      const q = position(id);
      return q ? [q] : [];
    },
  );
  const subject = people[0] ?? {
    x: world.config.width / 2,
    y: world.config.height / 2,
  };
  const kind = beat?.kind ?? 'open';
  const split = panes.length > 1;
  /** Fits people between the given screen fractions; drops the farthest until they fit. */
  const fit = (
    min: number,
    max: number,
    left: number,
    right: number,
    top: number,
    bottom: number,
  ): CinemaView => {
    let group = [...people];
    let scale: number;
    let box: { x0: number; x1: number; y0: number; y1: number };
    for (;;) {
      const xs = group.map((q) => q.x),
        ys = group.map((q) => q.y);
      box = {
        x0: Math.min(...xs) - 0.7,
        x1: Math.max(...xs) + 0.7,
        y0: Math.min(...ys) - 1.75,
        y1: Math.max(...ys) + 0.35,
      };
      scale = Math.min(
        ((right - left) * W) / (box.x1 - box.x0),
        ((bottom - top) * H) / (box.y1 - box.y0),
        max * H,
      );
      if (scale >= min * H || group.length <= 1) break;
      group = group
        .slice()
        .sort(
          (a, b) =>
            Math.hypot(a.x - subject.x, a.y - subject.y) -
            Math.hypot(b.x - subject.x, b.y - subject.y),
        )
        .slice(0, -1);
    }
    scale = Math.max(scale, min * H);
    const wanted = scale;
    scale = forced ?? snapScale(wanted, ratio(), wanted * 1.08);
    // On a small screen the next multiple down can leave one or two people tiny.
    if (!forced && scale < min * H - 1e-6 && group.length <= 2)
      scale = snapScale(wanted + (ART_PIXELS * 0.5) / ratio(), ratio());
    const cx = (box.x0 + box.x1) / 2,
      cy = (box.y0 + box.y1) / 2;
    return {
      x: cx - (((left + right) / 2 - 0.5) * W) / scale,
      y: cy - (((top + bottom) / 2 - 0.5) * H) / scale,
      scale,
    };
  };
  if (split) {
    // Both arms at one scale for the whole shot: only the camera pans.
    const scale = snapScale(0.17 * H, ratio());
    return fit(
      scale / H,
      scale / H,
      0.06,
      0.94,
      kind === 'goals' ? 0.62 : 0.2,
      kind === 'goals' ? 0.94 : 0.72,
    );
  }
  if (kind === 'open') return fit(0.07, 0.12, 0.4, 0.96, 0.12, 0.7);
  if (kind === 'source' || kind === 'stats')
    return fit(0.07, 0.11, 0.05, 0.95, 0.1, 0.9);
  if (kind === 'view') return fit(0.15, 0.22, 0.5, 0.97, 0.12, 0.82);
  const mode = framing?.camera ?? 'close';
  if (kind === 'card') {
    // Cards sit on the left; the person stands on the right third at one size throughout.
    const scale = forced ?? snapScale(H * 0.25, ratio());
    if (mode === 'group') return fit(0.15, 0.22, 0.48, 0.97, 0.12, 0.84);
    return {
      x: subject.x - (0.66 - 0.5) * (W / scale),
      y: subject.y - (0.8 - 0.5) * (H / scale),
      scale,
    };
  }
  if (mode === 'close') {
    const scale = forced ?? snapScale(H * 0.24, ratio());
    const others = people.slice(1);
    const lean = others.length
      ? Math.max(
          -1.1,
          Math.min(
            1.1,
            (others.reduce((a, o) => a + o.x, 0) / others.length - subject.x) *
              0.28,
          ),
        )
      : 0;
    return {
      x: subject.x + lean,
      y: subject.y - (0.64 - 0.5) * (H / scale),
      scale,
    };
  }
  return fit(0.15, 0.24, 0.08, 0.92, 0.1, 0.68);
}

function sceneAt(
  p: Pane,
  t: number,
): {
  world: V7World;
  people: CinemaPerson[];
  climate: { daylight: number; rain: number; wind: number; season: string };
} {
  const a = Math.floor(t),
    f = t - a;
  const wa = worldAt(p, a);
  const wb = f > 0 ? (p.frames.get(a + 1) ?? wa) : wa;
  const people = wa.actors.map((actor): CinemaPerson => {
    const next = wb.actors.find((x) => x.id === actor.id) ?? actor;
    const dx = next.position.x - actor.position.x,
      dy = next.position.y - actor.position.y;
    const point = {
      x: actor.position.x + dx * f,
      y: actor.position.y + dy * f,
    };
    const moving = f > 0 && Math.hypot(dx, dy) > 0.02;
    const last = p.last.get(actor.id);
    const step = last ? Math.hypot(point.x - last.x, point.y - last.y) : 0;
    const stride =
      (p.strides.get(actor.id) ?? 0) +
      (step < 0.5 ? (step * Math.PI * 2) / 0.65 : 0);
    p.strides.set(actor.id, stride);
    p.last.set(actor.id, point);
    return {
      id: actor.id,
      name: actor.name,
      point,
      facing: moving
        ? { x: dx, y: dy }
        : { x: Math.cos(actor.angle), y: Math.sin(actor.angle) },
      moving,
      stride,
    };
  });
  const at = wa.actors[0]?.position ?? { x: 0, y: 0 };
  const ca = forestClimate(wa, at),
    cb = forestClimate(wb, at);
  const mix = (x: number, y: number) => x + (y - x) * f;
  return {
    world: f > 0.5 ? wb : wa,
    people,
    climate: {
      daylight: mix(ca.daylight, cb.daylight),
      rain: mix(ca.rain ?? 0, cb.rain ?? 0),
      wind: mix(ca.wind ?? 0, cb.wind ?? 0),
      season: (f > 0.5 ? cb : ca).season,
    },
  };
}

/** Source ids with their own round where it differs from the round shown. */
function sourceLine(sources: readonly CinemaSource[], shown: number): string {
  return sources
    .map((x) =>
      x.kind === 'archive'
        ? `${x.run}/${x.id}`
        : x.kind === 'call' && x.round !== shown
          ? `${x.id} (decided r${String(x.round)})`
          : x.round !== shown && x.kind === 'event'
            ? `${x.id} (r${String(x.round)})`
            : x.id,
    )
    .join(' · ');
}

/** Archived words as one paragraph. Short words stay with the next word and hyphenated
 * words never break; the text itself is unchanged. */
function words(
  className: string,
  text: string,
  continues: boolean,
): HTMLElement {
  const p = node('p', continues ? `${className} continues` : className);
  const groups: string[] = [];
  for (const token of text.split(' ')) {
    const last = groups.at(-1);
    const previous = last?.split(' ').at(-1) ?? '';
    // "I", "a" and "of" stay with the next word, and a number with its unit.
    if (
      last !== undefined &&
      ((previous.length <= 2 && !/[.,;:!?]$/.test(previous)) ||
        (/^[\d.]+$/.test(previous) && /^[a-zA-Z]{1,2}[.,;]?$/.test(token)))
    )
      groups[groups.length - 1] = `${last} ${token}`;
    else groups.push(token);
  }
  groups.forEach((g, i) => {
    if (i) p.append(' ');
    if (g.includes(' ') || g.includes('-')) p.append(node('span', 'nowrap', g));
    else p.append(g);
  });
  return p;
}

function hideOverlays(): void {
  for (const [key, o] of Object.entries(overlays))
    if (key !== 'about') o.hidden = true;
}

/** Fills the overlays of the current step once its round is reached. */
function present(): void {
  hideOverlays();
  const step = steps[index];
  const beat = currentBeat();
  if (!step || !beat || !shot) return;
  const split = panes.length > 1;
  const paneClass = split ? `pane-${String(beat.pane)}` : 'pane-all';
  root.dataset.kind = beat.kind;
  if (beat.kind === 'open') {
    const o = overlays.title;
    o.replaceChildren(
      node(
        'div',
        'eyebrow',
        `Shot ${String(cutPosition() + 1)} of ${String(playable().length)}`,
      ),
      node('h1', '', shot.title),
      node('p', 'summary', shot.summary),
      node(
        'p',
        'meta',
        `${shot.panes.map((p) => `${p.run.toUpperCase()} · ${p.label}`).join('   |   ')}   ·   rounds ${String(shot.rounds[0] ?? 0)}–${String(shot.rounds.at(-1) ?? 0)}`,
      ),
    );
    o.hidden = false;
    return;
  }
  if (beat.kind === 'speech' || beat.kind === 'request') {
    const o = overlays.subtitle;
    o.className = `cinema-overlay cinema-subtitle ${paneClass}`;
    const who = node('div', 'who');
    const speaker = beat.speaker ?? '';
    const name = node('span', 'name', nameOf(speaker));
    name.style.color = personColor(speaker);
    who.append(name);
    if (beat.heading) who.append(node('span', 'kind', beat.heading));
    if (beat.excerpt) who.append(node('span', 'kind', 'Excerpt'));
    for (const [label, value] of beat.fields)
      who.append(node('span', 'chip', `${label}: ${value}`));
    if (step.screens > 1)
      who.append(
        node(
          'span',
          'page',
          `${String(step.screen + 1)}/${String(step.screens)}`,
        ),
      );
    o.replaceChildren(
      who,
      words('words', step.text, step.screen < step.screens - 1),
    );
    if (beat.listeners.length)
      o.append(
        node(
          'div',
          'heard',
          `heard by ${beat.listeners.map(nameOf).join(', ')}`,
        ),
      );
    o.dataset.event = beat.sources.find((s) => s.kind === 'event')?.id ?? '';
    o.dataset.call = beat.sources.find((s) => s.kind === 'call')?.id ?? '';
    o.hidden = false;
    return;
  }
  if (beat.kind === 'view') {
    const o = overlays.view;
    const label = node('div', 'label');
    label.append(
      node('span', 'private', 'Private view'),
      node(
        'span',
        '',
        `${nameOf(beat.speaker ?? '')} about ${nameOf(beat.subject ?? '')}`,
      ),
    );
    o.replaceChildren(
      label,
      words('words', step.text, step.screen < step.screens - 1),
    );
    if (step.screens > 1)
      o.append(
        node(
          'span',
          'page',
          `${String(step.screen + 1)}/${String(step.screens)}`,
        ),
      );
    o.append(node('small', 'note', 'Recorded in memory; nobody heard this.'));
    o.dataset.call = beat.sources.find((s) => s.kind === 'call')?.id ?? '';
    o.hidden = false;
    return;
  }
  if (beat.kind === 'card') {
    const o = overlays.card;
    o.className = `cinema-overlay cinema-card ${paneClass}`;
    const head = node('div', 'heading');
    head.append(node('span', '', beat.heading));
    if (beat.speaker) {
      const who = node('span', 'who', nameOf(beat.speaker));
      who.style.color = personColor(beat.speaker);
      head.append(who);
    }
    if (beat.listeners.length)
      head.append(node('span', 'who', beat.listeners.map(nameOf).join(', ')));
    o.replaceChildren(head);
    if (beat.excerpt)
      o.append(node('div', 'excerpt', 'Reason, first sentence'));
    o.append(
      words(
        /@\d+$/.test(step.text) ? 'words mono' : 'words',
        step.text,
        step.screen < step.screens - 1,
      ),
    );
    if (step.screens > 1)
      o.append(
        node(
          'span',
          'page',
          `${String(step.screen + 1)}/${String(step.screens)}`,
        ),
      );
    if (beat.fields.length) {
      const list = node('dl', 'fields');
      for (const [label, value] of beat.fields)
        list.append(node('dt', '', label), node('dd', '', value));
      o.append(list);
    }
    o.dataset.event = beat.sources.find((s) => s.kind === 'event')?.id ?? '';
    o.hidden = false;
    return;
  }
  if (beat.kind === 'stats' && beat.stats) {
    presentStats(beat.stats);
    return;
  }
  if (beat.kind === 'goals') {
    const o = overlays.goals;
    const keys = [
      ...new Set(beat.goals.flatMap((g) => g.fields.map(([k]) => k))),
    ];
    o.replaceChildren(
      ...beat.goals.map((g) => {
        const column = node('section', 'goal');
        column.dataset.pane = String(g.pane);
        const pane = shot?.panes[g.pane];
        column.append(
          node(
            'div',
            'eyebrow',
            `${(pane?.run ?? '').toUpperCase()} · ${pane?.label ?? ''}`,
          ),
          node('p', 'sentence', g.goal),
        );
        const list = node('dl', 'fields');
        for (const key of keys)
          list.append(
            node('dt', '', key),
            node(
              'dd',
              '',
              g.fields.find(([k]) => k === key)?.[1] ?? 'not recorded',
            ),
          );
        column.append(
          list,
          node(
            'small',
            '',
            `Goal sentence of ${nameOf(g.actor)}'s request · ${g.source.id}`,
          ),
        );
        const note = spokenNote(g.pane);
        if (note) column.append(node('div', 'spoken', note));
        return column;
      }),
    );
    o.hidden = false;
    return;
  }
  const o = overlays.sources;
  // Per run, one row per beat: the round shown, who, what, and the records it came from
  // with their own rounds where those differ.
  const what = (b: CinemaBeat): string =>
    b.kind === 'speech'
      ? b.heading || 'Words'
      : b.kind === 'request'
        ? 'Request'
        : b.kind === 'view'
          ? 'Private view'
          : b.kind === 'goals'
            ? 'Goal sentence'
            : b.kind === 'stats'
              ? 'Statistics'
              : b.heading;
  const groups = shot.panes.map((pane, at) => {
    const group = node('section', 'run');
    group.append(node('h3', '', `${pane.run.toUpperCase()} · ${pane.label}`));
    const table = node('div', 'table');
    for (const b of shot?.beats ?? []) {
      if (b.kind === 'open' || b.kind === 'source') continue;
      const rows =
        b.kind === 'goals'
          ? b.goals
              .filter((g) => g.pane === at)
              .map((g) => ({ who: g.actor, records: [g.source] }))
          : b.pane === at || shot?.panes.length === 1
            ? [{ who: b.speaker ?? '', records: b.sources }]
            : [];
      for (const { who, records } of rows) {
        const name = node(
          'span',
          'who',
          who ? nameOf(who) : b.kind === 'stats' ? 'Archive' : 'World',
        );
        if (who) name.style.color = personColor(who);
        const row = node('div', 'row');
        row.append(
          node('span', 'round', `r${String(b.round)}`),
          name,
          node('span', 'what', what(b)),
          node('span', 'ids', sourceLine(records, b.round)),
        );
        table.append(row);
      }
    }
    group.append(table);
    return group;
  });
  o.replaceChildren(
    node('div', 'eyebrow', 'Sources'),
    node('h2', '', shot.title),
    ...groups,
    node(
      'p',
      'paths',
      `Archive files: ${shot.panes.map((p) => `experiment/${p.run}/`).join(', ')} (replay segments, calls/, execution.json).`,
    ),
    node('p', 'about', ABOUT),
  );
  o.hidden = false;
}

/** The closing statistics card: figures, grown capabilities and the cost comparison, all
 * computed at build time from the published archives. A long list of capabilities gives
 * up rows, least used first, to a summary row until the card fits its window. */
function presentStats(stats: CinemaStats): void {
  const o = overlays.stats;
  o.hidden = false;
  for (let rows = STATS_CAPABILITIES; rows >= 2; rows--) {
    renderStats(stats, statsCard(stats, nameOf, rows));
    o.dataset.rows = String(rows);
    if (o.scrollHeight <= o.clientHeight + 1) return;
  }
}

function renderStats(stats: CinemaStats, card: CinemaStatsCard): void {
  const o = overlays.stats;
  const pane = shot?.panes.find((p) => p.run === stats.run);
  o.dataset.through = String(stats.through);
  const tiles = node('div', 'tiles');
  for (const [i, t] of card.tiles.entries()) {
    const tile = node('section', 'tile');
    tile.dataset.stat = ['people', 'alive', 'rounds', 'capabilities'][i] ?? '';
    tile.append(
      node('div', 'label', t.label),
      node('div', 'value', t.value),
      node('div', 'note', t.note),
    );
    tiles.append(tile);
  }
  const grown = node('section', 'grown');
  const list = node(
    'ol',
    card.capabilities.length > 6 ? 'capabilities two' : 'capabilities',
  );
  for (const c of card.capabilities) {
    const item = node('li');
    item.append(
      node('span', 'name', c.name),
      node('span', 'detail', c.detail),
      node('span', 'use', c.use),
    );
    list.append(item);
  }
  grown.append(
    node('h3', '', 'Capabilities grown and used'),
    card.capabilities.length
      ? list
      : node('p', 'none', 'No development package was accepted.'),
  );
  if (card.more) grown.append(node('p', 'more', card.more));
  const cost = node('section', 'cost');
  const bars = node('div', 'bars');
  for (const c of card.costs) {
    const row = node('div', c.current ? 'bar current' : 'bar');
    row.dataset.run = c.run.toLowerCase();
    const track = node('span', 'track');
    const fill = node('span', 'fill');
    fill.style.width = `${(c.share * 100).toFixed(1)}%`;
    track.append(fill);
    const who = node('span', 'run');
    who.append(node('strong', '', c.run), node('span', 'window', c.window));
    row.append(who, track, node('span', 'value', c.value));
    bars.append(row);
  }
  cost.append(
    node('h3', '', 'Tokens per actor-round'),
    bars,
    node('p', 'note', card.costNote),
  );
  const panels = node('div', 'panels');
  panels.append(grown, cost);
  o.replaceChildren(
    node(
      'div',
      'eyebrow',
      `${stats.run.toUpperCase()}${pane ? ` · ${pane.label}` : ''} · through round ${String(stats.through)}`,
    ),
    node('h2', '', shot?.title ?? ''),
    tiles,
    panels,
    node('p', 'footer', card.footer),
  );
}

/** In a split talk cut, how many lines a side spoke and how many are quoted: a side that is
 * not quoted was not silent. */
function spokenNote(pane: number): string {
  const spoken = data?.shots[shotAt]?.talk?.spoken[pane];
  if (!talking || panes.length < 2 || spoken === undefined || !shot) return '';
  const shown = shot.beats.filter(
    (b) => b.kind === 'speech' && b.pane === pane,
  ).length;
  return `${String(spoken)} spoken lines in rounds ${String(shot.rounds[0] ?? 0)}–${String(shot.rounds.at(-1) ?? 0)}, ${shown ? `${String(shown)} shown in part` : 'none shown here'}`;
}

function updateCorners(arrived: boolean): void {
  const beat = currentBeat();
  panes.forEach((p, i) => {
    const active = !!beat && (beat.pane === i || panes.length === 1);
    const round = arrived && beat ? beat.round : Math.round(clock);
    const first = `${p.run.toUpperCase()} · ${p.label}`;
    // The closing sources and the statistics card name their records themselves.
    const sources =
      arrived && active && beat.kind !== 'source' && beat.kind !== 'stats'
        ? beat.sources
        : [];
    const ids = sources.length ? ` · ${sourceLine(sources, round)}` : '';
    if (p.corner.dataset.text !== `${first}${String(round)}${ids}`) {
      p.corner.dataset.text = `${first}${String(round)}${ids}`;
      const line = node('div', 'round');
      line.append(
        node('span', 'number', `Round ${String(round)}`),
        node('span', 'ids', ids),
      );
      p.corner.replaceChildren(node('div', 'run', first), line);
      const note = spokenNote(i);
      if (note) p.corner.append(node('div', 'spoken', note));
    }
    p.element.classList.toggle(
      'inactive',
      panes.length > 1 &&
        !active &&
        !!beat &&
        beat.kind !== 'goals' &&
        beat.kind !== 'source' &&
        beat.kind !== 'open',
    );
  });
  root.dataset.round = String(arrived && beat ? beat.round : Math.round(clock));
}

function updateHud(): void {
  el('step').textContent = `${String(index + 1)} / ${String(steps.length)}`;
  playButton.textContent = playing ? 'Pause' : 'Play';
  root.dataset.step = String(index);
  root.dataset.beat = String(steps[index]?.beat ?? 0);
  root.dataset.steps = String(steps.length);
  root.dataset.state = playing
    ? 'playing'
    : arrivedAt && index === steps.length - 1
      ? 'ended'
      : 'paused';
}

/** How long a jump in time shows its round on black. */
const CUT_SECONDS = 1.6;
let cutTimer = 0;
/** A hard cut through black; a jump forward in time names the round it lands on. */
function cutTo(apply: () => void, round?: number): void {
  fade.textContent = round === undefined ? '' : `Round ${String(round)}`;
  fade.classList.add('on');
  window.clearTimeout(cutTimer);
  cutTimer = window.setTimeout(
    () => {
      apply();
      fade.classList.remove('on');
    },
    round === undefined ? 380 : CUT_SECONDS * 1000,
  );
}

function arrive(): void {
  travel = null;
  arrivedAt = performance.now();
  root.dataset.arrived = 'true';
  // Device pixels per art pixel at the settled camera scale of each pane: whole numbers.
  root.dataset.blocks = panes
    .map((p, i) => String((targetView(p, i).scale * ratio()) / ART_PIXELS))
    .join(' ');
  present();
  updateCorners(true);
  updateHud();
}

/** Moves to a step: the clock travels forward to its round, or cuts on jumps and backwards. */
function go(next: number): void {
  if (!shot || !steps.length) return;
  const target = Math.max(0, Math.min(steps.length - 1, next));
  const before = steps[index];
  const step = steps[target];
  const beat = step ? shot.beats[step.beat] : undefined;
  if (!step || !beat) return;
  const sameBeat = before?.beat === step.beat && target !== index;
  const backwards = target < index;
  index = target;
  arrivedAt = 0;
  root.dataset.arrived = 'false';
  hideOverlays();
  updateHud();
  if (sameBeat) {
    arrive();
    return;
  }
  if (beat.cut || backwards || Math.abs(beat.round - clock) > 40) {
    cutTo(
      () => {
        clock = beat.round;
        for (const p of panes) p.view = null;
        arrive();
      },
      beat.cut && !backwards ? beat.round : undefined,
    );
    return;
  }
  const distance = beat.round - clock;
  if (distance <= 0) {
    clock = beat.round;
    window.setTimeout(arrive, 450);
    travel = null;
    return;
  }
  travel = {
    from: clock,
    to: beat.round,
    start: performance.now(),
    duration: travelSeconds(distance) * 1000,
  };
}

async function open(position: number): Promise<void> {
  if (!data) return;
  const published = data.shots[position];
  if (!published) return;
  const next: CinemaShot =
    talking && published.talk
      ? {
          ...published,
          summary: published.talk.summary,
          beats: published.talk.beats,
          rounds: published.talk.rounds,
        }
      : published;
  const token = ++loadToken;
  shot = next;
  shotAt = position;
  root.dataset.shot = next.id;
  root.dataset.arrived = 'false';
  hideOverlays();
  fade.classList.add('on');
  steps = expand(next);
  holds =
    talking && published.talk ? talkTimes(next, published.talk.seconds) : [];
  index = 0;
  playing = false;
  travel = null;
  arrivedAt = 0;
  buildPanes(next);
  renderShotButtons();
  updateHud();
  // Last, so the verification progress shows on the dark screen while rounds load.
  root.dataset.state = 'loading';
  const total = next.rounds.length * next.panes.length;
  let done = 0;
  // Each run has its own worker, so the two arms of a split shot verify side by side.
  const loaded = await Promise.all(
    panes.map((p) =>
      verify(p.run, next.rounds, token, (round) => {
        if (token !== loadToken) return;
        done++;
        status.textContent = `Verifying ${p.run.toUpperCase()} round ${String(round)} (${String(done)} of ${String(total)})`;
      }),
    ),
  );
  if (token !== loadToken) return;
  for (const [i, frames] of loaded.entries()) {
    const p = panes[i];
    if (!frames || !p) return;
    p.frames = frames;
  }
  names = new Map(
    panes.flatMap((p) =>
      worldAt(p, next.rounds[0] ?? 0).actors.map(
        (a) => [a.id, a.name] as const,
      ),
    ),
  );
  status.textContent = `Verified recorded state: ${next.panes.map((p) => p.run.toUpperCase()).join(' and ')}, rounds ${String(next.rounds[0] ?? 0)}–${String(next.rounds.at(-1) ?? 0)}`;
  const requested = Number(params.get('beat'));
  const start =
    position === initialShot && Number.isSafeInteger(requested) && requested > 0
      ? Math.min(steps.length - 1, requested)
      : 0;
  clock = shot.beats[steps[start]?.beat ?? 0]?.round ?? next.rounds[0] ?? 0;
  index = start;
  for (const p of panes) p.view = null;
  fade.classList.remove('on');
  playing = autoplay;
  arrive();
  if (talking) void preload(token);
}

/** The shots of this cut, in order: all of them, or those with a talk cut. */
function playable(): CinemaShot[] {
  return (data?.shots ?? []).filter((s) => !talking || s.talk);
}

/** Replays the other talk shots in the background, so switching does not wait. */
async function preload(token: number): Promise<void> {
  for (const s of playable())
    if (s.talk && s.id !== shot?.id)
      for (const p of s.panes) {
        const ready = await verify(
          p.run,
          s.talk.rounds,
          token,
          () => undefined,
        );
        if (!ready) return;
      }
}

function renderShotButtons(): void {
  const box = el('shots');
  box.replaceChildren(
    ...playable().map((s, i) => {
      const button = node(
        'button',
        s.id === shot?.id ? 'current' : '',
        String(i + 1),
      );
      button.setAttribute('type', 'button');
      button.title = s.title;
      button.setAttribute('aria-label', `Shot ${String(i + 1)}: ${s.title}`);
      button.addEventListener('click', () => {
        void openShot(i);
      });
      return button;
    }),
  );
}

/** The current shot's place among the shots of this cut, or among all shots when this cut
 * does not hold it. */
function cutPosition(): number {
  const at = playable().findIndex((s) => s.id === shot?.id);
  return at >= 0 ? at : shotAt;
}

/** Opens the shot at this place among the shots of this cut. */
async function openShot(position: number): Promise<void> {
  const target = playable()[position];
  if (!data || !target) return;
  const url = new URL(location.href);
  url.searchParams.set('shot', target.id);
  url.searchParams.delete('beat');
  history.replaceState(null, '', url);
  await open(data.shots.indexOf(target)).catch(fail);
}

function fail(error: unknown): void {
  root.dataset.state = 'error';
  status.textContent = error instanceof Error ? error.message : String(error);
  status.classList.add('error');
}

/** The right edge of the private-view panel, in the pane canvas's coordinates. */
function leader(p: Pane): V7Point | null {
  const panel = overlays.view.getBoundingClientRect();
  const canvas = p.canvas.getBoundingClientRect();
  if (!panel.width) return null;
  return {
    x: panel.right - canvas.left,
    y: panel.top + panel.height / 2 - canvas.top,
  };
}

let lastFrame = performance.now();
let hudTimer = 0;
function showHud(): void {
  hud.classList.add('visible');
  window.clearTimeout(hudTimer);
  hudTimer = window.setTimeout(() => {
    hud.classList.remove('visible');
  }, 2600);
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (shot && art && panes.every((p) => p.frames.size)) {
    if (travel) {
      const t = Math.min(1, (now - travel.start) / travel.duration);
      clock = travel.from + (travel.to - travel.from) * ease(t);
      updateCorners(false);
      if (t >= 1) {
        clock = travel.to;
        arrive();
      }
    }
    const beat = currentBeat();
    const step = steps[index];
    if (
      playing &&
      arrivedAt &&
      step &&
      beat &&
      (now - arrivedAt) / 1000 > holdSeconds(step, beat)
    ) {
      if (index < steps.length - 1) go(index + 1);
      else {
        playing = false;
        updateHud();
      }
    }
    resize();
    const hold = arrivedAt ? Math.min(1, (now - arrivedAt) / 8000) : 0;
    panes.forEach((p, i) => {
      const target = targetView(p, i);
      // A slow push-in that stays short of the next pixel block, so props never jump in size.
      target.scale *=
        1 + Math.min(0.07, 0.4 / blockSize(target.scale, ratio())) * hold;
      const k = 1 - Math.exp(-dt / 0.85);
      if (!p.view) p.view = { ...target };
      else {
        p.view.x += (target.x - p.view.x) * k;
        p.view.y += (target.y - p.view.y) * k;
        p.view.scale *= (target.scale / p.view.scale) ** k;
      }
      const scene = sceneAt(p, clock);
      const active = !!beat && (beat.pane === i || panes.length === 1);
      const speaking =
        arrivedAt &&
        active &&
        (beat.kind === 'speech' ||
          beat.kind === 'request' ||
          beat.kind === 'view')
          ? beat.speaker
          : null;
      drawCinema(
        p.canvas,
        art as CinemaArt,
        {
          ...scene,
          speaker: speaking,
          highlight:
            arrivedAt && active && beat.kind === 'card'
              ? (beat.speaker ??
                (beat.listeners.length ? null : (beat.focus[0] ?? null)))
              : null,
          listeners:
            arrivedAt &&
            active &&
            (beat.kind === 'speech' || beat.kind === 'card')
              ? beat.listeners
              : [],
          quiet:
            !!arrivedAt &&
            active &&
            (beat.kind === 'speech' || beat.kind === 'request'),
          leader:
            arrivedAt && active && beat.kind === 'view' ? leader(p) : null,
          focus:
            (beat && active ? beat.focus : framingBeat(i, index)?.focus) ?? [],
          time: now / 1000,
          reserve:
            arrivedAt && (beat?.kind === 'speech' || beat?.kind === 'request')
              ? p.canvas.clientHeight * 0.3
              : 0,
          names:
            beat?.kind !== 'open' &&
            beat?.kind !== 'source' &&
            beat?.kind !== 'goals' &&
            beat?.kind !== 'stats',
        },
        p.view,
      );
    });
  }
  requestAnimationFrame(frame);
}

window.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  showHud();
  if (event.key === 'ArrowRight' || event.key === 'PageDown') {
    event.preventDefault();
    // A clicker has no digits: at the end of a talk cut the next press opens the next shot.
    if (talking && arrivedAt && index === steps.length - 1) {
      void openShot(cutPosition() + 1);
      return;
    }
    playing = false;
    go(index + 1);
  } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
    event.preventDefault();
    playing = false;
    go(index - 1);
  } else if (event.key === ' ') {
    event.preventDefault();
    playing = !playing;
    if (playing && index === steps.length - 1 && arrivedAt) go(0);
    updateHud();
  } else if (/^[0-9]$/.test(event.key)) {
    // 1-9 open the first nine shots and 0 the tenth.
    void openShot((Number(event.key) + 9) % 10);
  } else if (event.key === 'a' || event.key === 'A') {
    overlays.about.hidden = !overlays.about.hidden;
  } else if (event.key === 'Escape') {
    overlays.about.hidden = true;
  } else if (event.key === 'Home') {
    playing = false;
    go(0);
  }
});
window.addEventListener('mousemove', showHud);
window.addEventListener('resize', () => {
  resize();
  const beat = shot?.beats[steps[index]?.beat ?? -1];
  if (beat?.kind === 'stats' && beat.stats && !overlays.stats.hidden)
    presentStats(beat.stats);
});
playButton.addEventListener('click', () => {
  playing = !playing;
  updateHud();
});
el('about-button').addEventListener('click', () => {
  overlays.about.hidden = !overlays.about.hidden;
});

let initialShot = 0;
void (async () => {
  try {
    const [response, loaded] = await Promise.all([
      fetch(`./${CINEMA_PATH}`, { cache: 'no-store' }),
      loadCinemaArt(),
    ]);
    if (!response.ok)
      throw new Error(`Cinema shots unavailable (${String(response.status)}).`);
    data = parseCinema(await response.json());
    art = loaded;
    const wanted = params.get('shot') ?? '';
    const byId = data.shots.findIndex((s) => s.id === wanted);
    const byNumber = Number(wanted) - 1;
    initialShot =
      byId >= 0
        ? byId
        : Number.isSafeInteger(byNumber) && data.shots[byNumber]
          ? byNumber
          : 0;
    showHud();
    requestAnimationFrame(frame);
    await open(initialShot);
  } catch (error) {
    fail(error);
  }
})();
