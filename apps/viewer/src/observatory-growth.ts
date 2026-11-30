import type {
  GrowthAbility,
  GrowthEntry,
  GrowthRequest,
  RunPresentation,
} from './observatory-presentation.js';
import { node } from './continuous-speech-list.js';

export interface GrowthState {
  id: string;
  run: RunPresentation | null;
  tick: number;
  names: (id: string) => string;
}
const SUMMARY_FIELDS = ['name', 'function'];

/**
 * World growth: every World Agent review and development handoff of the run in round
 * order, with the request as received, the decision, the installed packages, and who
 * later mastered and used each ability. Texts are archived strings, shown unchanged.
 */
export function growthView(host: {
  after: HTMLElement;
  navigate: (round: number, person: string | null) => void;
}) {
  const panel = node('details', 'growth-panel');
  panel.id = 'world-growth';
  panel.open = true;
  panel.hidden = true;
  host.after.after(panel);
  let key = '',
    shown = '';

  function fields(request: GrowthRequest): HTMLElement {
    const list = node('dl', 'growth-fields');
    for (const [k, v] of request.fields)
      list.append(node('dt', '', k), node('dd', '', v));
    return list;
  }
  function request(r: GrowthRequest, s: GrowthState): HTMLElement {
    const box = node('div', 'growth-request');
    box.dataset.requester = r.actor;
    const named = r.fields.filter(([k]) => SUMMARY_FIELDS.includes(k));
    box.append(node('h4', '', `${s.names(r.actor)} asked`));
    for (const [k, v] of named) {
      const line = node('p', `growth-${k}`, v);
      line.dataset.field = k;
      box.append(line);
    }
    const full = node('details', 'growth-more');
    full.append(node('summary', '', 'Full request'), fields(r));
    box.append(full);
    const decision = node('div', 'growth-decision');
    decision.dataset.decision = r.decision ?? '';
    decision.append(
      node(
        'strong',
        '',
        r.decision
          ? `World Agent: ${r.decision}${r.ability ? ` ${r.ability}` : ''}`
          : 'No World Agent review recorded',
      ),
    );
    if (r.reason) decision.append(node('p', 'growth-reason', r.reason));
    if (r.specification) {
      const spec = node('details', 'growth-more');
      spec.append(
        node('summary', '', 'Specification'),
        node('p', 'growth-long', r.specification),
      );
      decision.append(spec);
    }
    box.append(decision);
    box.append(
      node(
        'small',
        'growth-source',
        [
          r.round === null ? null : `Round ${String(r.round)}`,
          r.call ?? 'no call',
          r.event,
        ]
          .filter((x): x is string => !!x)
          .join(' · '),
      ),
    );
    return box;
  }
  function ability(a: GrowthAbility, s: GrowthState): HTMLElement {
    const box = node('div', 'growth-ability');
    box.dataset.ability = a.id;
    box.append(node('strong', '', `${a.name} · ${a.id}`));
    const learned = node(
      'p',
      'growth-learned',
      a.learned.length
        ? `Mastered by ${a.learned.map((l) => `${s.names(l.actor)} (round ${String(l.tick)})`).join(', ')}`
        : 'Nobody mastered it in the recorded rounds.',
    );
    learned.dataset.learned = a.learned
      .map((l) => `${l.actor}@${String(l.tick)}`)
      .join(' ');
    const used = node(
      'p',
      'growth-uses',
      a.uses.length
        ? `Used: ${a.uses.map((u) => `${s.names(u.actor)} ${String(u.rounds)} ${u.rounds === 1 ? 'round' : 'rounds'}`).join(', ')}`
        : 'Never used successfully in the recorded rounds.',
    );
    used.dataset.uses = a.uses
      .map((u) => `${u.actor}:${String(u.rounds)}`)
      .join(' ');
    box.append(learned, used);
    return box;
  }
  function entry(e: GrowthEntry, s: GrowthState): HTMLElement {
    const card = node('article', 'growth-entry');
    card.dataset.growthTick = String(e.tick);
    const head = node('div', 'growth-head');
    const people = [...new Set(e.requests.map((r) => s.names(r.actor)))];
    const when = node(
      'span',
      'eyebrow',
      `Round ${String(e.tick)}${people.length ? ` · ${people.join(', ')}` : ''}`,
    );
    when.append(node('span', 'growth-later', ' · later in this run'));
    head.append(when);
    const go = node('button', 'growth-go', `Go to round ${String(e.tick + 1)}`);
    go.dataset.growthGo = String(e.tick + 1);
    go.addEventListener('click', () => {
      host.navigate(e.tick + 1, e.requests[0]?.actor ?? null);
    });
    head.append(go);
    card.append(head);
    for (const r of e.requests) card.append(request(r, s));
    if (!e.requests.length)
      card.append(
        node(
          'p',
          'growth-reason',
          'No request was reviewed at this round; the handoff below records a technical pause.',
        ),
      );
    for (const h of e.handoffs) {
      const box = node('div', 'growth-handoff');
      box.dataset.handoff = h.id;
      box.append(
        node(
          'strong',
          '',
          `${h.id} · ${h.status}${h.packages.length ? ` · ${h.packages.join(', ')}` : ' · no package'}`,
        ),
      );
      const review = node('details', 'growth-more');
      review.append(
        node('summary', '', 'Developer review'),
        node('p', 'growth-long', h.review),
      );
      box.append(review);
      card.append(box);
    }
    if (e.requests.length && !e.handoffs.length)
      card.append(
        node('p', 'growth-reason', 'No development handoff at this round.'),
      );
    for (const a of e.abilities) card.append(ability(a, s));
    if (e.world)
      card.append(
        node('small', 'growth-source', `World Agent call ${e.world}`),
      );
    return card;
  }
  return {
    update(s: GrowthState): void {
      // Rebuild once per run; a round change only marks what lies ahead, keeping
      // open details and the scroll position.
      const next = `${s.id}\u0000${String(!!s.run)}`;
      if (next !== key) {
        key = next;
        shown = '';
        build(s);
      }
      const cards = [
        ...panel.querySelectorAll<HTMLElement>('[data-growth-tick]'),
      ];
      // The latest entry at or before this round is current.
      const current = cards
        .filter((c) => Number(c.dataset.growthTick) <= s.tick)
        .at(-1);
      for (const card of cards) {
        const later = Number(card.dataset.growthTick) > s.tick;
        card.classList.toggle('later', later);
        card.classList.toggle('current', card === current);
        const note = card.querySelector<HTMLElement>('.growth-later');
        if (note) note.hidden = !later;
      }
      const target = current?.dataset.growthTick ?? '';
      if (target !== shown) {
        shown = target;
        const list = panel.querySelector<HTMLElement>('.growth-list');
        if (list && current)
          list.scrollTop = Math.max(0, current.offsetTop - 4);
        else if (list) list.scrollTop = 0;
      }
    },
  };
  function build(s: GrowthState): void {
    const entries = s.run?.growth ?? [];
    panel.hidden = !s.run;
    const open = panel.open;
    panel.replaceChildren(
      node(
        'summary',
        'growth-summary',
        `World growth · ${String(entries.filter((e) => e.requests.length).length)} reviewed requests, ${String(entries.reduce((n, e) => n + e.handoffs.length, 0))} development handoffs`,
      ),
      node(
        'p',
        'growth-note',
        'From execution.json, the World Agent calls and the development declarations. Mastery and use count the whole recorded run.',
      ),
    );
    const list = node('div', 'growth-list');
    list.append(...entries.map((e) => entry(e, s)));
    panel.append(list);
    panel.open = open;
  }
}
