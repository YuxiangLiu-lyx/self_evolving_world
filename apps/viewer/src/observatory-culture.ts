import type { V7Cursor } from '@self-evolving-world/world-core';
import type { SceneFrame } from './continuous-scene.js';
import { presentationLoader } from './observatory-presentation.js';
import type { RunPresentation } from './observatory-presentation.js';
import { speechView } from './observatory-speech.js';
import './observatory-culture.css';

export interface CultureState {
  frame: SceneFrame;
  tasks: Record<string, V7Cursor>;
}

/**
 * The culture presentation add-on of the observatory. It mounts into existing
 * observatory elements and only reads verified frames and published presentation
 * data; it has no path that changes the replay, an archive or world time.
 */
export function observatoryCulture(root: HTMLElement) {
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
  const load = presentationLoader();
  let data: RunPresentation | null = null,
    state: CultureState | null = null,
    token = 0;
  function paint(): void {
    if (state)
      speech.update({
        frame: state.frame,
        tasks: state.tasks,
        calls: data?.calls ?? null,
      });
  }
  return {
    /** A newly opened archive; its presentation data arrives asynchronously. */
    open(id: string): void {
      const current = ++token;
      data = null;
      state = null;
      void load(id).then(
        (value) => {
          if (current !== token) return;
          data = value;
          paint();
        },
        () => {
          // Speech stays visible from the verified frame; calls show as not indexed.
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
