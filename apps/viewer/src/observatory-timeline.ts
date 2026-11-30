import { CULTURE_CATEGORIES } from './observatory-presentation.js';
import type {
  Bookmark,
  CultureCategory,
  RunPresentation,
  TimelineMark,
} from './observatory-presentation.js';
import { speechPreview } from './continuous-speech.js';

export const CATEGORY_NAMES: Readonly<Record<CultureCategory, string>> = {
  naming: 'Naming',
  narrative: 'Narrative',
  continuation: 'Continuation',
  norm: 'Norm',
  invitation: 'Invitation and attendance',
  work: 'Valued work',
};
export interface TimelineState {
  id: string;
  run: RunPresentation | null;
  bookmarks: Bookmark[];
  tick: number;
  minimum: number;
  maximum: number;
  names: (id: string) => string;
}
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

/**
 * A strip of verified culture labels below the map, one row per category, plus the
 * highlight bookmarks of the run. Clicking a mark moves the replay to its round.
 */
export function timelineView(host: {
  after: HTMLElement;
  navigate: (round: number, person: string | null) => void;
  bookmark: (bookmark: Bookmark) => void;
}) {
  const section = node('section', 'culture-timeline');
  section.id = 'culture-timeline';
  section.setAttribute('aria-label', 'Verified culture events');
  section.hidden = true;
  host.after.after(section);
  const tooltip = node('div', 'ct-tooltip');
  tooltip.id = 'culture-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  let key = '';

  const at = (tick: number, s: TimelineState): string =>
    `${String(
      (100 * (tick - s.minimum)) / Math.max(1, s.maximum - s.minimum),
    )}%`;
  function show(target: HTMLElement, lines: string[]): void {
    tooltip.replaceChildren(
      ...lines.map((line, i) => node(i ? 'span' : 'strong', '', line)),
    );
    tooltip.hidden = false;
    const box = section.getBoundingClientRect();
    const mark = target.getBoundingClientRect();
    tooltip.style.left = `${String(Math.round(mark.left - box.left + mark.width / 2))}px`;
    tooltip.style.top = `${String(Math.round(mark.top - box.top))}px`;
  }
  function hide(): void {
    tooltip.hidden = true;
  }
  function markLines(m: TimelineMark, s: TimelineState): string[] {
    return [
      `Round ${String(m.tick)} · ${s.names(m.person)} · ${m.labels.join(', ')}`,
      speechPreview(m.subject ? `${m.subject}. ${m.text}` : m.text).text,
      `${m.call ?? 'no call'} · ${m.event}${m.item ? ` · label ${m.item}` : ''}`,
    ];
  }
  function cursor(s: TimelineState): HTMLElement {
    const c = node('div', 'ct-cursor');
    c.style.left = at(s.tick, s);
    return c;
  }
  function row(
    name: string,
    count: number,
    category: string,
    marks: HTMLElement[],
    s: TimelineState,
  ): HTMLElement {
    const r = node('div', `ct-row ct-${category}`);
    r.dataset.row = category;
    const label = node('span', 'ct-label');
    label.append(node('i', 'ct-swatch'), node('span', '', name));
    label.append(node('b', '', String(count)));
    const track = node('div', 'ct-track');
    if (s.run?.labels && category !== 'highlights') {
      const span = node('div', 'ct-window');
      const from = Math.max(s.minimum, s.run.labels.from);
      const through = Math.min(s.maximum, s.run.labels.through);
      span.style.left = at(from, s);
      span.style.width = `${String(
        (100 * Math.max(0, through - from)) /
          Math.max(1, s.maximum - s.minimum),
      )}%`;
      track.append(span);
    }
    track.append(...marks, cursor(s));
    r.append(label, track);
    return r;
  }
  function render(s: TimelineState): void {
    const marks = s.run?.timeline ?? [];
    const bookmarks = s.bookmarks.filter((b) => b.experiment === s.id);
    section.replaceChildren();
    section.hidden = !s.run;
    if (!s.run) return;
    const head = node('div', 'ct-head');
    head.append(node('h3', '', 'Verified culture events'));
    head.append(
      node(
        'span',
        'ct-note',
        s.run.labels
          ? `Labels: docs/presentation/labels/${s.run.labels.directory} · rounds ${String(s.run.labels.from)}–${String(s.run.labels.through)} · verdicts set by agents, awaiting a human check`
          : 'No verified labels exist for this run; only attendance events are shown.',
      ),
    );
    section.append(head);
    const grid = node('div', 'ct-grid');
    const stars = bookmarks.map((b) => {
      const star = node('button', 'ct-star', '★');
      star.dataset.timelineBookmark = b.id;
      star.dataset.tick = String(b.tick);
      star.style.left = at(b.tick, s);
      star.setAttribute(
        'aria-label',
        `Highlight ${b.id}, round ${String(b.tick)}: ${b.title}`,
      );
      const lines = [`${b.id} · Round ${String(b.tick)}`, b.title];
      star.addEventListener('mouseenter', () => {
        show(star, lines);
      });
      star.addEventListener('focus', () => {
        show(star, lines);
      });
      star.addEventListener('mouseleave', hide);
      star.addEventListener('blur', hide);
      star.addEventListener('click', () => {
        host.bookmark(b);
      });
      return star;
    });
    grid.append(row('Highlights', bookmarks.length, 'highlights', stars, s));
    for (const category of CULTURE_CATEGORIES) {
      const own = marks.filter((m) => m.category === category);
      grid.append(
        row(
          CATEGORY_NAMES[category],
          own.length,
          category,
          own.map((m) => {
            const b = node('button', 'ct-mark');
            b.dataset.timelineMark = m.event;
            b.dataset.category = category;
            b.dataset.tick = String(m.tick);
            b.dataset.person = m.person;
            b.classList.toggle('current', m.tick === s.tick);
            b.style.left = at(m.tick, s);
            const lines = markLines(m, s);
            b.setAttribute('aria-label', lines.join(' · '));
            b.addEventListener('mouseenter', () => {
              show(b, lines);
            });
            b.addEventListener('focus', () => {
              show(b, lines);
            });
            b.addEventListener('mouseleave', hide);
            b.addEventListener('blur', hide);
            b.addEventListener('click', () => {
              host.navigate(m.tick, m.person || null);
            });
            return b;
          }),
          s,
        ),
      );
    }
    const axis = node('div', 'ct-axis');
    for (const tick of [
      s.minimum,
      Math.round((s.minimum + s.maximum) / 2),
      s.maximum,
    ]) {
      const t = node('span', '', `Round ${String(tick)}`);
      t.style.left = at(tick, s);
      axis.append(t);
    }
    grid.append(axis);
    section.append(grid, tooltip);
    const current = marks.filter((m) => m.tick === s.tick);
    const now = node('div', 'ct-now');
    now.id = 'culture-now';
    if (current.length) {
      now.append(
        node('h4', '', `Verified at round ${String(s.tick)}`),
        ...current.map((m) => {
          const e = node('article', `ct-entry ct-${m.category}`);
          e.dataset.timelineEntry = m.event;
          e.dataset.category = m.category;
          e.append(
            node(
              'small',
              'ct-entry-head',
              `${CATEGORY_NAMES[m.category]} · ${s.names(m.person)} · ${m.labels.join(', ')}`,
            ),
          );
          if (m.subject) e.append(node('strong', '', m.subject));
          e.append(node('p', 'ct-entry-text', m.text));
          e.append(
            node(
              'small',
              'ct-entry-source',
              `Round ${String(m.tick)} · ${m.call ?? 'no call'} · ${m.event}${m.item ? ` · label ${m.item}` : ''}`,
            ),
          );
          return e;
        }),
      );
    }
    section.append(now);
  }
  return {
    update(s: TimelineState): void {
      // Rebuild only when the run, round or bookmarks change; a perspective change keeps it.
      const next = `${s.id}\u0000${String(s.tick)}\u0000${String(!!s.run)}\u0000${String(s.bookmarks.length)}\u0000${String(s.maximum)}`;
      if (next === key) return;
      key = next;
      render(s);
    },
  };
}
