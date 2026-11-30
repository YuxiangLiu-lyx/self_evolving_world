import type { Bookmark, BookmarkQuote } from './observatory-presentation.js';

/** The page URL that opens a bookmark in the observatory. */
export function bookmarkHref(b: Bookmark, page = './observatory.html'): string {
  const query = new URLSearchParams({
    experiment: b.experiment,
    round: String(b.tick),
    actor: b.actor,
    bookmark: b.id,
  });
  return `${page}?${query.toString()}`;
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
const QUOTE_SOURCE: Record<BookmarkQuote['kind'], string> = {
  event: 'event',
  response: 'decision of',
  input: 'input received in',
};

/**
 * Highlight bookmarks, in the record form of the Ashen replay's milestones: a header
 * drawer lists every highlight, and a chapter card shows the open one's verbatim quotes
 * and sources while the replay is at one of its cited rounds.
 */
export function bookmarksView(host: {
  controls: HTMLElement;
  cardAfter: HTMLElement;
  open: (bookmark: Bookmark) => void;
  seek: (round: number) => void;
}) {
  const toggle = node('button', 'bookmarks-toggle', 'Highlights');
  toggle.id = 'bookmarks-toggle';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'bookmarks-panel');
  toggle.hidden = true;
  host.controls.prepend(toggle);
  const panel = node('section', 'bookmarks-panel');
  panel.id = 'bookmarks-panel';
  panel.setAttribute('aria-label', 'Highlight bookmarks');
  panel.hidden = true;
  host.controls.after(panel);
  const card = node('section', 'bookmark-card');
  card.id = 'bookmark-card';
  card.setAttribute('aria-live', 'polite');
  card.hidden = true;
  host.cardAfter.after(card);
  let all: Bookmark[] = [];
  let active: string | null = new URLSearchParams(location.search).get(
    'bookmark',
  );
  let key = '';

  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });
  function choose(b: Bookmark): void {
    active = b.id;
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    const url = new URL(location.href);
    url.searchParams.set('experiment', b.experiment);
    url.searchParams.set('round', String(b.tick));
    url.searchParams.set('actor', b.actor);
    url.searchParams.set('bookmark', b.id);
    history.replaceState(null, '', url);
    host.open(b);
  }
  function list(): void {
    panel.replaceChildren(node('h3', '', 'Highlights'));
    panel.append(
      node(
        'p',
        'bookmarks-note',
        'From docs/presentation/highlights.md; every quote below is checked against the archive.',
      ),
    );
    // Grouped by experiment part (A–D), in the order of the highlights document.
    for (const part of [...new Set(all.map((b) => b.id.charAt(0)))]) {
      const own = all.filter((x) => x.id.charAt(0) === part);
      const group = node('div', 'bookmarks-group');
      group.append(
        node(
          'h4',
          '',
          `Experiment ${part} · ${[...new Set(own.map((b) => b.experiment))].join(', ')}`,
        ),
      );
      for (const b of own) {
        const link = node('a', 'bookmark-link');
        link.href = bookmarkHref(b);
        link.dataset.bookmark = b.id;
        link.append(
          node('b', '', b.id),
          node('span', '', `${b.experiment} · ${String(b.tick)}`),
          node('span', '', b.title),
        );
        link.addEventListener('click', (event) => {
          event.preventDefault();
          choose(b);
        });
        group.append(link);
      }
      panel.append(group);
    }
  }
  function chapter(b: Bookmark, names: (id: string) => string): void {
    card.replaceChildren();
    card.dataset.bookmark = b.id;
    const head = node('div', 'bookmark-head');
    head.append(
      node('span', 'eyebrow', `Highlight ${b.id} · ${b.experiment}`),
      node('h3', '', b.title),
    );
    card.append(head);
    for (const q of b.quotes) {
      const quote = node('blockquote', 'bookmark-quote', q.text);
      quote.dataset.quoteSource = q.source;
      quote.dataset.quoteKind = q.kind;
      card.append(
        quote,
        node(
          'small',
          'bookmark-source',
          `Round ${String(q.tick)} · ${QUOTE_SOURCE[q.kind]} ${q.source}`,
        ),
      );
    }
    const rounds = node('div', 'bookmark-rounds');
    rounds.append(node('span', '', `${names(b.actor)} · cited rounds`));
    for (const tick of [...new Set(b.ticks)].sort((x, y) => x - y)) {
      const button = node('button', '', String(tick));
      button.dataset.bookmarkRound = String(tick);
      button.addEventListener('click', () => {
        host.seek(tick);
      });
      rounds.append(button);
    }
    card.append(rounds);
    const files = [
      ...b.calls.map(
        (c) =>
          `experiment/${b.experiment}/calls/${c.id}.json${c.status === 'accepted' ? '' : ` (${c.status})`}`,
      ),
      ...b.events,
    ];
    card.append(
      node('small', 'bookmark-files', `Sources: ${files.join(' · ')}`),
    );
  }
  return {
    load(bookmarks: Bookmark[]): void {
      all = bookmarks;
      toggle.hidden = !all.length;
      toggle.textContent = `Highlights (${String(all.length)})`;
      list();
      key = '';
    },
    choose,
    update(id: string, tick: number, names: (id: string) => string): void {
      // The open bookmark's card shows at its cited rounds; any other bookmark's
      // card shows at its own round.
      const b =
        all.find(
          (x) =>
            x.id === active &&
            x.experiment === id &&
            (x.tick === tick || x.ticks.includes(tick)),
        ) ?? all.find((x) => x.experiment === id && x.tick === tick);
      const next = `${b?.id ?? ''}\u0000${id}\u0000${String(tick)}`;
      if (next === key) return;
      key = next;
      card.hidden = !b;
      if (b) chapter(b, names);
      for (const link of panel.querySelectorAll<HTMLElement>('[data-bookmark]'))
        link.classList.toggle('current', link.dataset.bookmark === b?.id);
    },
  };
}
