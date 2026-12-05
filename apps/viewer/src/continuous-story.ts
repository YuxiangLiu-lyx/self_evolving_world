import { node } from './continuous-speech-list.js';
import {
  ARCHIVE_BLOB,
  STORIES_PATH,
  parseStories,
  presentationLoader,
} from './observatory-presentation.js';
import type { StorySegment, StoryThread } from './observatory-presentation.js';
import './observatory.css';
import './continuous-story.css';

/*
 * A story thread as one line: every verified narrative part in round order, indented by
 * how many verified continuations lead to it, each linked to its replay round and to the
 * original call file. Texts are the archived words; nothing is rewritten.
 */
const root = document.getElementById('story');
if (!root) throw new Error('Missing story root.');
root.innerHTML = `<header class="obs-header"><div class="brand"><div class="brand-mark" aria-hidden="true">♧</div><div><div class="eyebrow">Self-evolving world</div><h1>Story line</h1><p>Who told which part, and who carried it on</p></div></div><div class="header-controls"><a href="./observatory-compare.html">Goal sentence pairs ↗</a><a href="./observatory.html">World Observatory ↗</a><select id="thread" aria-label="Story thread"></select></div></header><main class="story-layout"><section class="story-intro" id="intro"></section><div class="story-line" id="line"><svg class="story-edges" id="edges" aria-hidden="true"></svg><ol class="story-segments" id="segments"></ol></div></main><div id="status" class="obs-status" role="status">Loading story threads…</div>`;
const el = (id: string): HTMLElement => {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing story element: ${id}`);
  return e;
};
const SVG = 'http://www.w3.org/2000/svg';
const INDENT = 34;
let current: StoryThread | null = null;

function depthOf(thread: StoryThread): Map<string, number> {
  const byKey = new Map(thread.segments.map((s) => [s.key, s]));
  const depth = new Map<string, number>();
  const visit = (s: StorySegment): number => {
    const known = depth.get(s.key);
    if (known !== undefined) return known;
    const parent = s.continues ? byKey.get(s.continues) : undefined;
    const d = parent ? visit(parent) + 1 : 0;
    depth.set(s.key, d);
    return d;
  };
  thread.segments.forEach(visit);
  return depth;
}
const anchor = (key: string): string => `segment-${key.replace('/', '-')}`;
function segment(
  s: StorySegment,
  thread: StoryThread,
  depth: number,
): HTMLElement {
  const name = (id: string) => thread.people[id] ?? id;
  const item = node('li', `story-segment${s.newcomer ? ' newcomer' : ''}`);
  item.id = anchor(s.key);
  item.dataset.segment = s.key;
  item.dataset.person = s.person;
  item.style.marginLeft = `${String(depth * INDENT)}px`;
  const head = node('div', 'segment-head');
  head.append(
    node('span', 'eyebrow', `${s.run.toUpperCase()} · Round ${String(s.tick)}`),
    node('strong', 'segment-teller', name(s.person)),
  );
  if (s.newcomer) head.append(node('span', 'newcomer-badge', 'Newcomer'));
  for (const c of s.categories) head.append(node('span', 'segment-label', c));
  item.append(head);
  if (s.subject) item.append(node('strong', 'segment-subject', s.subject));
  item.append(node('blockquote', 'segment-text', s.text));
  const parent = thread.segments.find((x) => x.key === s.continues);
  if (parent) {
    const link = node(
      'a',
      'segment-continues',
      `Continues ${name(parent.person)}, round ${String(parent.tick)} (${parent.run})`,
    );
    link.href = `#${anchor(parent.key)}`;
    link.dataset.continues = parent.key;
    item.append(link);
  } else
    item.append(
      node(
        'p',
        'segment-note',
        s.categories.includes('narrative-continuation')
          ? 'Its continuation target lies outside this thread.'
          : 'No verified continuation: a new part of the thread.',
      ),
    );
  item.append(
    node(
      'p',
      'segment-heard',
      `Heard by ${s.heard.map(name).join(', ') || 'nobody'}`,
    ),
  );
  const links = node('div', 'segment-links');
  const replay = node('a', '', 'Open in replay');
  replay.dataset.replay = s.key;
  replay.href = `./observatory.html?${new URLSearchParams({
    experiment: s.run,
    round: String(s.tick),
    actor: s.person,
  }).toString()}`;
  links.append(replay);
  if (s.call) {
    const path = `experiment/${s.run}/calls/${s.call}.json`;
    const call = node('a', '', `Call ${s.call}`);
    call.dataset.call = s.call;
    call.href = `${ARCHIVE_BLOB}${path}`;
    call.target = '_blank';
    call.rel = 'noopener';
    links.append(call, node('code', '', path));
  }
  links.append(node('code', '', s.event));
  item.append(links);
  return item;
}
function edges(thread: StoryThread): void {
  const svg = el('edges');
  const line = el('line').getBoundingClientRect();
  svg.setAttribute('width', String(line.width));
  svg.setAttribute('height', String(line.height));
  svg.replaceChildren();
  for (const s of thread.segments) {
    if (!s.continues) continue;
    const child = document.getElementById(anchor(s.key));
    const parent = document.getElementById(anchor(s.continues));
    if (!child || !parent) continue;
    const a = parent.getBoundingClientRect(),
      b = child.getBoundingClientRect();
    const x1 = a.left - line.left + 10,
      y1 = a.bottom - line.top,
      x2 = b.left - line.left + 10,
      y2 = b.top - line.top + 18;
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute(
      'd',
      `M${String(x1)} ${String(y1)} C${String(x1 - 26)} ${String((y1 + y2) / 2)} ${String(x2 - 26)} ${String((y1 + y2) / 2)} ${String(x2 - 2)} ${String(y2)}`,
    );
    path.setAttribute('class', s.newcomer ? 'edge newcomer' : 'edge');
    path.dataset.edge = `${s.key}>${s.continues}`;
    svg.append(path);
  }
}
function show(thread: StoryThread): void {
  current = thread;
  (el('thread') as HTMLSelectElement).value = thread.id;
  const intro = el('intro');
  const newcomers = [
    ...new Set(thread.segments.filter((s) => s.newcomer).map((s) => s.person)),
  ];
  intro.replaceChildren(
    node('h2', '', thread.title),
    node(
      'p',
      '',
      `Every part is a verified narrative label whose archived words contain "${thread.motif}", or a verified continuation of one. Labels: ${thread.runs.map((r) => `docs/presentation/labels/${r.labels}`).join(', ')}. A line joins a part to the part it continues only where that continuation was verified.`,
    ),
    node(
      'p',
      '',
      `${String(thread.segments.length)} parts by ${[...new Set(thread.segments.map((s) => thread.people[s.person] ?? s.person))].join(', ')}${newcomers.length ? `; newcomer parts: ${newcomers.map((id) => thread.people[id] ?? id).join(', ')}` : ''}.`,
    ),
  );
  const depth = depthOf(thread);
  const list = el('segments');
  list.replaceChildren();
  let run = '';
  for (const s of thread.segments) {
    if (s.run !== run) {
      run = s.run;
      const window = thread.runs.find((r) => r.id === run);
      list.append(
        node(
          'li',
          'story-run',
          `${run.toUpperCase()} · labels ${window?.labels ?? 'unavailable'}`,
        ),
      );
    }
    list.append(segment(s, thread, depth.get(s.key) ?? 0));
  }
  edges(thread);
  const url = new URL(location.href);
  url.searchParams.set('thread', thread.id);
  history.replaceState(null, '', url);
  el('status').textContent =
    `${thread.title} · ${String(thread.segments.length)} verified parts`;
  // A link to one part (#segment-RUN-ITEM) arrives before the parts exist; scroll now.
  if (location.hash.startsWith('#segment-'))
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
window.addEventListener('resize', () => {
  if (current) edges(current);
});
// The settlement map of the latest showcase run lives in the observatory; link to it.
void presentationLoader()
  .index()
  .then(
    (index) => {
      const latest = index.maps.at(-1);
      if (!latest) return;
      const link = document.createElement('a');
      link.id = 'map-link';
      link.href = `./observatory.html?${new URLSearchParams({
        experiment: latest.id,
        round: String(latest.through),
      }).toString()}#settlement-map`;
      link.textContent = `Settlement map (${latest.id.toUpperCase()}) ↗`;
      el('thread').before(link);
    },
    () => {
      // Without a presentation index there is no map to link to.
    },
  );
try {
  const response = await fetch(`./${STORIES_PATH}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Story threads unavailable.');
  const threads = parseStories((await response.json()) as unknown);
  const select = el('thread') as HTMLSelectElement;
  select.replaceChildren(
    ...threads.map((t) => {
      const option = document.createElement('option');
      option.value = t.id;
      option.textContent = t.title;
      return option;
    }),
  );
  select.addEventListener('change', () => {
    const t = threads.find((x) => x.id === select.value);
    if (t) show(t);
  });
  const requested =
    threads.find(
      (t) => t.id === new URL(location.href).searchParams.get('thread'),
    ) ?? threads[0];
  if (requested) show(requested);
  else el('status').textContent = 'No story thread is published.';
} catch (error) {
  el('status').textContent =
    error instanceof Error ? error.message : 'Story threads failed.';
  el('status').classList.add('error');
}
