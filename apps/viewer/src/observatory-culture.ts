import type { V7Cursor } from '@self-evolving-world/world-core';
import type { SceneFrame } from './continuous-scene.js';
import { bookmarksView } from './observatory-bookmarks.js';
import { growthView } from './observatory-growth.js';
import { settlementMapView } from './observatory-map.js';
import { presentationLoader } from './observatory-presentation.js';
import type { Bookmark, RunPresentation } from './observatory-presentation.js';
import type { SettlementMap } from './settlement-map.js';
import { speechView } from './observatory-speech.js';
import { timelineView } from './observatory-timeline.js';
import './observatory-culture.css';

export interface CultureState {
  frame: SceneFrame;
  tasks: Record<string, V7Cursor>;
  /** The archive's first and last recorded rounds. */
  minimum: number;
  maximum: number;
}
export interface CultureHost {
  /** Show a recorded round of an archive, observing the given person when present. */
  navigate(experiment: string, round: number, person: string | null): void;
}

/**
 * The culture presentation add-on of the observatory. It mounts into existing
 * observatory elements and only reads verified frames and published presentation
 * data; it has no path that changes the replay, an archive or world time.
 */
export function observatoryCulture(root: HTMLElement, host: CultureHost) {
  const find = (selector: string): Element => {
    const e = root.querySelector(selector);
    if (!e) throw new Error(`Missing observatory element: ${selector}`);
    return e;
  };
  const html = (selector: string): HTMLElement => {
    const e = find(selector);
    if (!(e instanceof HTMLElement))
      throw new Error(`Unexpected observatory element: ${selector}`);
    return e;
  };
  const scene = find('#scene');
  if (!(scene instanceof SVGSVGElement))
    throw new Error('Missing observatory scene.');
  const speech = speechView({
    stage: html('.world-stage'),
    scene,
    tools: html('.camera-tools'),
    listBefore: html('.events-head'),
  });
  let id = '';
  const open = (b: Bookmark) => {
    host.navigate(b.experiment, b.tick, b.actor);
  };
  const timeline = timelineView({
    after: html('.timeline-card'),
    navigate: (round, person) => {
      host.navigate(id, round, person);
    },
    bookmark: (b) => {
      bookmarks.choose(b);
    },
  });
  const bookmarks = bookmarksView({
    controls: html('.header-controls'),
    cardAfter: html('.timeline-card'),
    open,
    seek: (round) => {
      host.navigate(id, round, null);
    },
  });
  // Created after the timeline so that it follows the timeline below the map.
  const growth = growthView({
    after: html('#culture-timeline'),
    navigate: (round, person) => {
      host.navigate(id, round, person);
    },
  });
  // Created after world growth, so that it sits between the timeline and world growth.
  const settlements = settlementMapView({
    after: html('#culture-timeline'),
    navigate: (round) => {
      host.navigate(id, round, null);
    },
  });
  const pairs = document.createElement('a');
  pairs.id = 'compare-link';
  pairs.href = './observatory-compare.html';
  pairs.textContent = 'Goal sentence pairs ↗';
  const story = document.createElement('a');
  story.id = 'story-link';
  story.href = './observatory-story.html';
  story.textContent = 'Story line ↗';
  html('#ashen-link').before(pairs, story);
  const load = presentationLoader();
  let data: RunPresentation | null = null,
    map: SettlementMap | null = null,
    marks: Bookmark[] = [],
    state: CultureState | null = null,
    token = 0;
  void load.bookmarks().then(
    (value) => {
      marks = value;
      bookmarks.load(value);
      paint();
    },
    () => {
      // Without published bookmarks the drawer stays hidden.
    },
  );
  function paint(): void {
    if (!state) return;
    const { frame } = state;
    speech.update({ frame, tasks: state.tasks, calls: data?.calls ?? null });
    const all = frame.continuous?.actors ?? frame.actors;
    const names = (who: string) => all.find((a) => a.id === who)?.name ?? who;
    timeline.update({
      id,
      run: data,
      bookmarks: marks,
      tick: frame.tick,
      minimum: state.minimum,
      maximum: state.maximum,
      names,
    });
    bookmarks.update(id, frame.tick, names);
    growth.update({ id, run: data, tick: frame.tick, names });
    settlements.update(map?.id === id ? map : null, frame.tick);
    reveal();
  }
  // A link to a section (#world-growth, #culture-timeline, #bookmark-card, #settlement-map) arrives before
  // the section is filled; scroll to it once, when it first becomes visible.
  let revealed = !location.hash;
  function reveal(): void {
    if (revealed) return;
    const target = document.getElementById(location.hash.slice(1));
    if (!(target instanceof HTMLElement) || target.hidden) return;
    revealed = true;
    target.scrollIntoView();
  }
  return {
    /** A newly opened archive; its presentation data arrives asynchronously. */
    open(experiment: string): void {
      const current = ++token;
      id = experiment;
      data = null;
      map = null;
      state = null;
      void load(experiment).then(
        (value) => {
          if (current !== token) return;
          data = value;
          paint();
        },
        () => {
          // Speech stays visible from the verified frame; calls show as not indexed.
        },
      );
      void load.map(experiment).then(
        (value) => {
          if (current !== token) return;
          map = value;
          paint();
        },
        () => {
          // Without a published map the panel stays hidden.
        },
      );
    },
    /** The observatory rendered a verified frame. */
    render(next: CultureState): void {
      state = next;
      paint();
    },
  };
}
