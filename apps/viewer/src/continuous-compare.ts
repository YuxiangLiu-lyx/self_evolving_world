import type { V7Cursor } from '@self-evolving-world/world-core';
import { continuousScene, sceneSvg } from './continuous-scene.js';
import type { SceneFrame } from './continuous-scene.js';
import type { SceneIndex } from './continuous-history.js';
import {
  attendanceRecords,
  callAttribution,
  speechRecords,
} from './continuous-speech.js';
import {
  attendanceEntry,
  node,
  speechEntry,
} from './continuous-speech-list.js';
import { drawForestCanvas } from './forest-canvas.js';
import { fitCamera } from './observatory-camera.js';
import {
  PAIRS_PATH,
  parsePairs,
  presentationLoader,
} from './observatory-presentation.js';
import type { GoalPair, RunPresentation } from './observatory-presentation.js';
import { ReplayClient } from './replay-client.js';
import { replayPlayback } from './replay-playback.js';
import './observatory.css';
import './observatory-culture.css';
import './continuous-compare.css';
import { warnAboutEngine } from './engine-math.js';

// Replays verify only where math matches the recording engine; say so before loading.
warnAboutEngine();

/*
 * Split comparison of a goal-sentence pair: the same seed with the original goal
 * sentence and with the open goal, side by side at the same round. Each side replays
 * its own archive in its own verifying worker; nothing here changes either archive.
 */
const root = document.getElementById('compare');
if (!root) throw new Error('Missing compare root.');
root.innerHTML = `<header class="obs-header"><div class="brand"><div class="brand-mark" aria-hidden="true">♧</div><div><div class="eyebrow">Self-evolving world</div><h1>Goal sentence pairs</h1><p>Same seed, same world, one sentence apart</p></div></div><div class="header-controls"><a href="./observatory.html">World Observatory ↗</a><select id="pair" aria-label="Goal sentence pair"></select></div></header><main class="compare-layout"><div class="timeline-card compare-controls"><div class="playback"><button id="previous" aria-label="Previous round">‹</button><button id="play">Play</button><button id="next" aria-label="Next round">›</button><input id="time" type="range" min="0" max="0" value="0" aria-label="Shared round"/><span class="round-value" id="round">0</span></div><p class="timeline-note">Both sides read saved, verified state at the same round; playback never advances either experiment.</p></div><div class="compare-panes" id="panes"></div></main><div id="status" class="obs-status" role="status">Loading pairs…</div>`;
const el = (id: string): HTMLElement => {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing compare element: ${id}`);
  return e;
};
const slider = el('time') as HTMLInputElement;
const pairSelect = el('pair') as HTMLSelectElement;
const load = presentationLoader();
const HIDDEN_EVENTS = new Set(['heard', 'wellbeing', 'satisfaction']);

function pane(side: 'original' | 'open') {
  const box = node('section', `compare-pane pane-${side}`);
  box.dataset.pane = side;
  const title = node('div', 'pane-title');
  const stage = node('div', 'world-stage pane-stage');
  const canvas = document.createElement('canvas');
  canvas.className = 'pane-canvas';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('world-canvas');
  svg.setAttribute('role', 'img');
  const tag = node('div', 'stage-tag');
  const note = node('p', 'pane-note');
  note.hidden = true;
  stage.append(canvas, svg, tag);
  const words = node('section', 'speech-list pane-words');
  words.setAttribute('aria-label', 'Words this round');
  const events = node('section', 'pane-events');
  events.setAttribute('aria-label', 'Events this round');
  box.append(title, stage, note, words, events);
  let id = '',
    index: SceneIndex | null = null,
    client: ReplayClient | undefined,
    run: RunPresentation | null = null,
    shown: { frame: SceneFrame; tasks: Record<string, V7Cursor> } | null = null,
    sequence = 0;
  async function open(next: string): Promise<void> {
    const token = ++sequence;
    id = next;
    client?.dispose();
    client = new ReplayClient(
      new Worker(new URL('./replay-worker.ts', import.meta.url), {
        type: 'module',
      }),
    );
    shown = null;
    box.dataset.run = id;
    const response = await fetch(`./experiments/${id}/replay.json`, {
      cache: 'no-store',
    });
    if (!response.ok)
      throw new Error(`Archive unavailable (${String(response.status)}).`);
    const value = (await response.json()) as SceneIndex;
    run = await load(id);
    if (token !== sequence) return;
    index = value;
    title.replaceChildren(
      node(
        'span',
        'eyebrow',
        side === 'original' ? 'Original goal sentence' : 'Open goal',
      ),
      node('h2', '', `${id.toUpperCase()} · ${String(index.observed)} rounds`),
    );
  }
  function names(frame: SceneFrame) {
    const all = frame.continuous?.actors ?? frame.actors;
    return (who: string) => all.find((a) => a.id === who)?.name ?? who;
  }
  function draw(): void {
    if (!shown) return;
    const { frame } = shown;
    const forest = !!frame.continuous?.config.forest;
    canvas.hidden = !forest;
    svg.toggleAttribute('hidden', forest);
    const camera = fitCamera(
      { width: frame.width, height: frame.height },
      { width: stage.clientWidth, height: stage.clientHeight },
    );
    if (forest) drawForestCanvas(canvas, frame, '', camera);
    else {
      svg.innerHTML = sceneSvg(frame, '', false);
      svg.setAttribute(
        'viewBox',
        `${String(camera.x)} ${String(camera.y)} ${String(camera.size)} ${String(camera.size)}`,
      );
    }
  }
  function render(requested: number): void {
    if (!shown) return;
    const { frame, tasks } = shown;
    draw();
    tag.textContent = `${id.toUpperCase()} · ROUND ${String(frame.tick).padStart(4, '0')}`;
    box.dataset.tick = String(frame.tick);
    note.hidden = requested <= frame.tick;
    note.textContent = `${id.toUpperCase()} ended at round ${String(frame.tick)}; its last round is shown.`;
    const name = names(frame);
    const records = speechRecords(
      frame.events,
      run ? callAttribution(run.calls, tasks) : undefined,
    );
    const attendance = attendanceRecords(frame.events);
    words.replaceChildren(node('h3', 'speech-list-title', 'Words this round'));
    if (records.length || attendance.length)
      words.append(
        ...records.map((r) => speechEntry(r, name, !!run)),
        ...attendance.map((a) => attendanceEntry(a, name)),
      );
    else words.append(node('p', 'timeline-note', 'Nobody spoke this round.'));
    const listed = frame.events.filter((e) => !HIDDEN_EVENTS.has(e.type));
    const hidden = frame.events.length - listed.length;
    events.replaceChildren(
      node('h3', 'speech-list-title', 'Events this round'),
      ...listed.map((e) => {
        const entry = node(
          'article',
          `event-entry ${e.success ? '' : 'failed'}`.trim(),
        );
        entry.dataset.event = e.id;
        entry.append(
          node('small', '', `${e.actor ? name(e.actor) : 'World'} · ${e.type}`),
          node('span', '', e.description),
        );
        return entry;
      }),
      node(
        'p',
        'timeline-note',
        `${String(hidden)} heard, wellbeing and satisfaction records are not listed; heard words appear above.`,
      ),
    );
  }
  async function seek(requested: number): Promise<void> {
    if (!index || !client) return;
    const token = sequence;
    const at = Math.max(
      index.segments[0]?.start ?? 0,
      Math.min(index.observed, requested),
    );
    const part = index.segments.find((p) => p.start <= at && p.end >= at);
    if (!part) throw new Error('Missing indexed segment.');
    const value = await client.seek(
      {
        url: new URL(`./experiments/${id}/${part.path}`, location.href).href,
        part,
        tick: at,
      },
      () => undefined,
    );
    if (!value || token !== sequence) return;
    shown = { frame: continuousScene(value.world, null), tasks: value.tasks };
    render(requested);
  }
  return {
    element: box,
    open,
    seek,
    redraw: draw,
    get observed(): number {
      return index?.observed ?? 0;
    },
  };
}

const left = pane('original'),
  right = pane('open');
el('panes').append(left.element, right.element);
let pairs: GoalPair[] = [],
  tick = 0,
  maximum = 0,
  sequence = 0;
function status(text: string, error = false): void {
  el('status').textContent = text;
  el('status').classList.toggle('error', error);
}
async function seek(requested: number): Promise<void> {
  const token = ++sequence;
  tick = Math.max(0, Math.min(maximum, requested));
  slider.value = String(tick);
  el('round').textContent = `${String(tick)} / ${String(maximum)}`;
  const url = new URL(location.href);
  url.searchParams.set('round', String(tick));
  history.replaceState(null, '', url);
  status(`Verifying both archives at round ${String(tick)}…`);
  try {
    await Promise.all([left.seek(tick), right.seek(tick)]);
    if (token === sequence)
      status(
        `Verified recorded state of both archives at round ${String(tick)}`,
      );
  } catch (error) {
    if (token !== sequence) return;
    playback.stop();
    status(error instanceof Error ? error.message : 'Replay failed.', true);
  }
}
const playback = replayPlayback(
  async () => {
    if (tick >= maximum) return false;
    await seek(tick + 1);
    return tick < maximum;
  },
  (playing) => {
    el('play').textContent = playing ? 'Pause' : 'Play';
  },
);
async function openPair(pair: GoalPair, round: number): Promise<void> {
  playback.stop();
  pairSelect.value = `${pair.original}-${pair.open}`;
  const url = new URL(location.href);
  url.searchParams.set('pair', pairSelect.value);
  history.replaceState(null, '', url);
  await Promise.all([left.open(pair.original), right.open(pair.open)]);
  maximum = Math.max(left.observed, right.observed);
  slider.max = String(maximum);
  await seek(round);
}
pairSelect.addEventListener('change', () => {
  const pair = pairs.find(
    (p) => `${p.original}-${p.open}` === pairSelect.value,
  );
  if (pair) void openPair(pair, tick);
});
slider.addEventListener('input', () => {
  playback.stop();
  void seek(Number(slider.value));
});
el('previous').addEventListener('click', () => {
  playback.stop();
  void seek(tick - 1);
});
el('next').addEventListener('click', () => {
  playback.stop();
  void seek(tick + 1);
});
el('play').addEventListener('click', () => {
  if (playback.playing) playback.stop();
  else playback.start();
});
window.addEventListener('resize', () => {
  left.redraw();
  right.redraw();
});
try {
  const response = await fetch(`./${PAIRS_PATH}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Goal sentence pairs unavailable.');
  pairs = parsePairs((await response.json()) as unknown);
  pairSelect.replaceChildren(
    ...pairs.map((p) => {
      const option = document.createElement('option');
      option.value = `${p.original}-${p.open}`;
      option.textContent = `${p.original.toUpperCase()} (original) · ${p.open.toUpperCase()} (open) · seed ${String(p.seed)}`;
      return option;
    }),
  );
  const query = new URL(location.href).searchParams;
  const pair =
    pairs.find((p) => `${p.original}-${p.open}` === query.get('pair')) ??
    pairs[0];
  const round = Number(query.get('round') ?? 0);
  if (pair) await openPair(pair, Number.isFinite(round) ? round : 0);
  else status('No goal sentence pair is published.');
} catch (error) {
  status(error instanceof Error ? error.message : 'Pairs failed.', true);
}
