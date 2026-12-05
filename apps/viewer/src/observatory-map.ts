import { node } from './continuous-speech-list.js';
import {
  mapGlyph,
  mapRound,
  settlementMapLegend,
  settlementMapSvg,
} from './settlement-map.js';
import type { SettlementMap } from './settlement-map.js';

/** A legend glyph as a small inline SVG icon. */
function icon(svg: string): HTMLElement {
  const box = node('span', 'map-icon');
  box.innerHTML = `<svg viewBox="-0.8 -0.8 1.6 1.6" aria-hidden="true">${svg}</svg>`;
  return box;
}

/**
 * The settlement map of a showcase run: every person's trail from the first recorded round
 * through the round shown in the replay, their starts, the arrival points and the first
 * contacts between starting groups up to that round. Positions are the recorded ones; the
 * panel never changes the replay except through its "go to" button.
 */
export function settlementMapView(host: {
  after: HTMLElement;
  navigate: (round: number) => void;
}) {
  const panel = node('details', 'map-panel');
  panel.id = 'settlement-map';
  panel.open = true;
  panel.hidden = true;
  host.after.after(panel);
  const summary = node('summary', 'map-summary', 'Settlement map');
  const round = node('span', 'map-round');
  summary.append(round);
  const note = node(
    'p',
    'map-note',
    "Each person's recorded position at every round through the round shown, coloured by where they started. A first contact is the first round in which someone of one starting group saw someone of another.",
  );
  const figure = node('div', 'map-figure');
  const side = node('div', 'map-legend');
  const body = node('div', 'map-body');
  body.append(figure, side);
  panel.append(summary, note, body);
  let key = '';

  function legend(map: SettlementMap, at: number): void {
    const l = settlementMapLegend(map, at);
    const groups = node('ul', 'map-groups');
    for (const g of l.groups) {
      const item = node('li', '');
      item.dataset.group = g.id;
      const dot = node('span', 'map-dot');
      dot.style.background = g.color;
      item.append(
        dot,
        node('strong', '', g.label),
        node('small', '', g.people),
      );
      groups.append(item);
    }
    const marks = node('ul', 'map-marks');
    const mark = (svg: string, label: string): void => {
      const item = node('li', '');
      item.append(icon(svg), node('span', '', label));
      marks.append(item);
    };
    mark(mapGlyph('start', 0, 0, '#8fa58f', 0.9), 'Start');
    mark(mapGlyph('now', 0, 0, '#8fa58f', 0.9), `Round ${String(at)}`);
    mark(
      '<path d="M-.6 .2L0 0" stroke="#8fa58f" stroke-width=".08" opacity=".55" stroke-linecap="round"/><path d="M0 0L.6 -.2" stroke="#8fa58f" stroke-width=".32" stroke-linecap="round"/>',
      'Trail, thickening over time',
    );
    mark(mapGlyph('arrival', 0, 0, '#8fa58f', 0.9), 'Arrival point');
    mark(mapGlyph('contact', 0, 0, undefined, 0.85), 'First contact');
    mark(mapGlyph('cave', 0, 0, undefined, 0.9), 'Cave');
    if (map.cold.length)
      mark(
        '<circle r=".5" fill="#cfeaf8" stroke="#7aa9c2" stroke-width=".07" stroke-dasharray=".16 .12"/>',
        'Local cold',
      );
    const contacts = node('div', 'map-contacts');
    contacts.dataset.contacts = String(l.contacts.length);
    contacts.append(node('h4', '', 'First contacts between groups'));
    if (l.none) contacts.append(node('p', 'map-none', l.none));
    else {
      const items = node('ol', '');
      for (const c of l.contacts) {
        const item = node('li', '');
        item.dataset.contact = String(c.tick);
        item.append(
          icon(mapGlyph('contact', 0, 0, undefined, 0.85)),
          node('span', '', c.text),
        );
        items.append(item);
      }
      contacts.append(items);
    }
    side.replaceChildren(contacts, groups, marks);
    if (at < map.through) {
      const go = node(
        'button',
        'map-go',
        `Show the whole run (round ${String(map.through)})`,
      );
      go.addEventListener('click', () => {
        host.navigate(map.through);
      });
      contacts.append(go);
    }
  }

  return {
    /** Draw the map through the replay's round; hide it for runs without one. */
    update(map: SettlementMap | null, tick: number): void {
      panel.hidden = !map;
      if (!map) {
        key = '';
        return;
      }
      const at = mapRound(map, tick);
      const next = `${map.id}\u0000${String(at)}`;
      if (next === key) return;
      key = next;
      panel.dataset.round = String(at);
      round.textContent = `${map.id.toUpperCase()} · rounds ${String(map.from)}–${String(at)}${at < map.through ? ` of ${String(map.through)}` : ''}`;
      figure.innerHTML = settlementMapSvg(map, { through: at });
      legend(map, at);
    },
  };
}
