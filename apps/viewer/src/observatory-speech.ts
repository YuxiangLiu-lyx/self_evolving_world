import type { V7Cursor } from '@self-evolving-world/world-core';
import type { SceneFrame } from './continuous-scene.js';
import {
  attendanceRecords,
  callAttribution,
  invitationPlaces,
  MEETING_RADIUS,
  speechPreview,
  speechRecords,
} from './continuous-speech.js';
import type { AttendanceRecord, SpeechRecord } from './continuous-speech.js';

const SVG = 'http://www.w3.org/2000/svg';
export interface SpeechState {
  frame: SceneFrame;
  tasks: Record<string, V7Cursor>;
  calls: readonly (readonly [string, number, string])[] | null;
}
const KIND_LABEL: Record<SpeechRecord['kind'], string> = {
  tell: 'said',
  message: 'message',
  invitation: 'invitation',
};

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
function shape(
  tag: string,
  attributes: Record<string, string | number>,
): SVGElement {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
  return e;
}

/**
 * Speech bubbles over the observatory map and a text list of the same words. The
 * overlay mirrors the scene's camera; it never changes the scene, the replay or time.
 */
export function speechView(host: {
  stage: HTMLElement;
  scene: SVGSVGElement;
  tools: HTMLElement;
  listBefore: HTMLElement;
}) {
  const layer = document.createElementNS(SVG, 'svg');
  layer.id = 'speech-layer';
  layer.classList.add('speech-layer');
  layer.setAttribute('aria-hidden', 'true');
  const bubbles = node('div', 'speech-bubbles');
  bubbles.id = 'speech-bubbles';
  host.scene.after(layer, bubbles);
  const toggle = node('button', '', 'Speech');
  toggle.id = 'speech-toggle';
  toggle.setAttribute('aria-pressed', 'true');
  host.tools.append(toggle);
  const list = node('section', 'speech-list');
  list.id = 'speech-list';
  list.setAttribute('aria-label', 'Words this round');
  list.hidden = true;
  host.listBefore.before(list);
  let shown = true;
  const expanded = new Set<string>();
  let last: SpeechState | null = null;

  function layout(): void {
    const box = host.scene.getAttribute('viewBox');
    if (box) layer.setAttribute('viewBox', box);
    const matrix = layer.getScreenCTM();
    const stage = host.stage.getBoundingClientRect();
    for (const bubble of bubbles.querySelectorAll<HTMLElement>(
      '[data-speech-event]',
    )) {
      const x = Number(bubble.dataset.x),
        y = Number(bubble.dataset.y);
      if (!matrix) continue;
      const p = new DOMPoint(x, y).matrixTransform(matrix);
      const anchor = p.x - stage.left,
        head = p.y - stage.top - Number(bubble.dataset.stack ?? 0) * 12;
      // Keep the whole bubble on the stage; its tail still points at the speaker.
      const width = bubble.offsetWidth,
        height = bubble.offsetHeight,
        margin = 6,
        gap = 26;
      const left = Math.max(
        margin,
        Math.min(stage.width - width - margin, anchor - width / 2),
      );
      const below = head - gap - height < margin;
      const top = below ? head + gap / 2 : head - gap - height;
      bubble.classList.toggle('below', below);
      bubble.style.left = `${String(Math.round(left))}px`;
      bubble.style.top = `${String(Math.round(top))}px`;
      bubble.style.setProperty(
        '--tail',
        `${String(Math.round(Math.max(12, Math.min(width - 12, anchor - left))))}px`,
      );
      bubble.classList.toggle(
        'offstage',
        anchor < 0 || anchor > stage.width || head < 0 || head > stage.height,
      );
    }
  }
  new MutationObserver(layout).observe(host.scene, {
    attributes: true,
    attributeFilter: ['viewBox'],
  });
  new ResizeObserver(layout).observe(host.stage);

  function names(frame: SceneFrame): (id: string) => string {
    const all = frame.continuous?.actors ?? frame.actors;
    return (id) => all.find((a) => a.id === id)?.name ?? id;
  }
  function where(frame: SceneFrame, actor: string, fallback: SpeechRecord) {
    const a = frame.actors.find((b) => b.id === actor);
    return a ? a.position : fallback.position;
  }
  let indexed = false;
  function source(record: SpeechRecord): string {
    const call = record.call ?? (indexed ? 'no call' : 'call not indexed');
    return `Round ${String(record.tick)} · ${call} · ${record.event}`;
  }
  function audience(record: SpeechRecord, name: (id: string) => string) {
    const people = record.listeners.map(name).join(', ');
    return record.kind === 'message'
      ? `Delivered to ${people || 'nobody'}`
      : `Heard by ${people || 'nobody'}`;
  }
  function header(record: SpeechRecord, name: (id: string) => string) {
    return record.kind === 'message'
      ? `${name(record.speaker)} → ${record.listeners.map(name).join(', ')} · message`
      : `${name(record.speaker)} · ${KIND_LABEL[record.kind]}`;
  }
  function meeting(record: SpeechRecord): string | null {
    return record.meeting
      ? `Meet at (${String(record.meeting.x)}, ${String(record.meeting.y)}) · round ${String(record.meeting.round)}`
      : null;
  }
  function bubble(
    record: SpeechRecord,
    name: (id: string) => string,
    frame: SceneFrame,
    stack: number,
  ): HTMLElement | null {
    const at = where(frame, record.speaker, record);
    if (!at) return null;
    const b = node('article', `speech-bubble kind-${record.kind}`);
    b.dataset.speechEvent = record.event;
    b.dataset.speaker = record.speaker;
    b.dataset.listeners = record.listeners.join(' ');
    b.dataset.call = record.call ?? '';
    b.dataset.x = String(at.x);
    b.dataset.y = String(at.y);
    b.dataset.stack = String(stack);
    b.append(node('header', 'speech-head', header(record, name)));
    if (record.subject)
      b.append(node('strong', 'speech-subject', record.subject));
    const open = expanded.has(record.event);
    const preview = speechPreview(record.text);
    const body = node(
      'p',
      'speech-text',
      open || !preview.truncated ? record.text : `${preview.text} …`,
    );
    body.dataset.full = String(open || !preview.truncated);
    b.append(body);
    if (preview.truncated) {
      const more = node(
        'button',
        'speech-more',
        open ? 'Shorter' : 'Full text',
      );
      more.setAttribute('aria-expanded', String(open));
      more.addEventListener('click', (event) => {
        event.stopPropagation();
        if (open) expanded.delete(record.event);
        else expanded.add(record.event);
        if (last) update(last);
      });
      b.append(more);
    }
    const place = meeting(record);
    if (place) b.append(node('p', 'speech-meta', place));
    b.append(node('p', 'speech-meta', audience(record, name)));
    b.append(node('small', 'speech-source', source(record)));
    b.addEventListener('click', () => {
      for (const other of bubbles.children) other.classList.remove('front');
      b.classList.add('front');
    });
    return b;
  }
  function entry(record: SpeechRecord, name: (id: string) => string) {
    const e = node('article', `speech-entry kind-${record.kind}`);
    e.dataset.speechEntry = record.event;
    e.append(node('small', 'speech-head', header(record, name)));
    if (record.subject)
      e.append(node('strong', 'speech-subject', record.subject));
    e.append(node('p', 'speech-text', record.text || '(no spoken note)'));
    const place = meeting(record);
    if (place) e.append(node('p', 'speech-meta', place));
    e.append(node('p', 'speech-meta', audience(record, name)));
    e.append(node('small', 'speech-source', source(record)));
    return e;
  }
  function attendanceEntry(a: AttendanceRecord, name: (id: string) => string) {
    const e = node('article', 'speech-entry kind-attendance');
    e.dataset.attendanceEntry = a.event;
    e.append(
      node(
        'small',
        'speech-head',
        `Meeting · host ${a.host ? name(a.host) : 'unknown'} · round ${String(a.round)}`,
      ),
    );
    e.append(
      node(
        'p',
        'speech-meta',
        `Present: ${a.present.map(name).join(', ') || 'nobody'} · came from elsewhere: ${a.came.map(name).join(', ') || 'nobody'}`,
      ),
    );
    e.append(
      node(
        'small',
        'speech-source',
        `Round ${String(a.tick)} · ${a.event} · ${a.invitation}`,
      ),
    );
    return e;
  }
  function drawLayer(
    frame: SceneFrame,
    records: SpeechRecord[],
    attendance: AttendanceRecord[],
  ): void {
    layer.replaceChildren();
    if (frame.continuous)
      for (const place of invitationPlaces(frame.objects)) {
        const g = shape('g', { 'data-meeting': place.sign });
        g.append(
          shape('circle', {
            cx: place.x,
            cy: place.y,
            r: MEETING_RADIUS,
            class: 'speech-meeting',
          }),
        );
        const label = shape('text', {
          x: place.x,
          y: place.y - MEETING_RADIUS - 0.25,
          'text-anchor': 'middle',
          class: 'speech-meeting-label',
        });
        label.textContent = `Meeting · round ${String(place.round)}`;
        g.append(label);
        layer.append(g);
      }
    for (const record of records) {
      const from = where(frame, record.speaker, record);
      if (!from) continue;
      layer.append(
        shape('circle', {
          cx: from.x,
          cy: from.y,
          r: 0.62,
          class: `speech-speaker kind-${record.kind}`,
          'data-speaker': record.speaker,
          'data-source': record.event,
        }),
      );
      for (const listener of record.listeners) {
        const to = frame.actors.find((a) => a.id === listener)?.position;
        if (!to) continue;
        layer.append(
          shape('line', {
            x1: from.x,
            y1: from.y,
            x2: to.x,
            y2: to.y,
            class: `speech-link kind-${record.kind}`,
          }),
          shape('circle', {
            cx: to.x,
            cy: to.y,
            r: 0.55,
            class: 'speech-listener',
            'data-listener': listener,
            'data-source': record.event,
          }),
        );
      }
    }
    for (const a of attendance)
      for (const id of a.present) {
        const at = frame.actors.find((b) => b.id === id)?.position;
        if (!at) continue;
        layer.append(
          shape('circle', {
            cx: at.x,
            cy: at.y,
            r: 0.75,
            class: a.came.includes(id)
              ? 'attendance-present attendance-came'
              : 'attendance-present',
            'data-present': id,
            ...(a.came.includes(id) ? { 'data-came': id } : {}),
            'data-source': a.event,
          }),
        );
      }
  }
  function update(state: SpeechState): void {
    last = state;
    indexed = !!state.calls;
    const { frame } = state;
    const records = frame.legacy
      ? []
      : speechRecords(
          frame.events,
          state.calls ? callAttribution(state.calls, state.tasks) : undefined,
        );
    const attendance = frame.legacy ? [] : attendanceRecords(frame.events);
    const name = names(frame);
    drawLayer(frame, records, attendance);
    const stacks = new Map<string, number>();
    bubbles.replaceChildren(
      ...records.flatMap((r) => {
        const stack = stacks.get(r.speaker) ?? 0;
        stacks.set(r.speaker, stack + 1);
        const b = bubble(r, name, frame, stack);
        return b ? [b] : [];
      }),
    );
    list.replaceChildren();
    if (records.length || attendance.length) {
      list.append(node('h3', 'speech-list-title', 'Words this round'));
      list.append(
        ...records.map((r) => entry(r, name)),
        ...attendance.map((a) => attendanceEntry(a, name)),
      );
    }
    list.hidden = !records.length && !attendance.length;
    layer.toggleAttribute('hidden', !shown);
    bubbles.hidden = !shown;
    layout();
  }
  toggle.addEventListener('click', () => {
    shown = !shown;
    toggle.setAttribute('aria-pressed', String(shown));
    if (last) update(last);
  });
  return { update, layout };
}
