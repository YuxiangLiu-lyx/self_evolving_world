import type {
  V7Event,
  V7Point,
  V7World,
} from '@self-evolving-world/world-core';
import { continuousScene, sceneSvg } from './continuous-scene.js';
import { speechRecords } from './continuous-speech.js';
import { placeBubbles, speechBubble } from './observatory-speech.js';
import { logsView } from './world-logs-view.js';
import {
  BANNER_MS,
  capabilityName,
  grownKey,
  grownSoFar,
  holdWords,
  isGoing,
  MOVE_MS,
  separateBoxes,
  roleSummary,
  ROLES,
  worldSummary,
} from './world-launcher-model.js';
import type {
  HeldWords,
  InFlight,
  Preset,
  ProviderSettings,
  RequestStatus,
  Role,
  RunSettings,
} from './world-launcher-model.js';
import './observatory-culture.css';
import './world-launcher.css';

/**
 * The local launcher page (`pnpm world`): world settings, a provider and model per role, keys
 * that stay in the launcher's memory, Start / Stop / Resume, and the live run drawn with the
 * observatory's own scene. It talks only to its own server on 127.0.0.1. The form shows the
 * saved settings of the run being watched and is locked while a run is going.
 */
interface Session {
  signedIn: boolean;
  keys: Record<Role, boolean>;
  environmentKeys: string[];
  cli: { claude: boolean; codex: boolean };
  defaults: {
    people: { name: string; leaning: string }[];
    leanings: string[];
    goal: string;
    limits: { minPeople: number; maxPeople: number; maxRounds: number };
  };
  runs: string[];
  startError: string | null;
  active: { id: string; state: string; message: string } | null;
}
interface Counts {
  calls: number;
  valid: number;
  invalid: number;
  repaired: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
}
interface Status {
  id: string;
  state: string;
  message: string;
  tick: number;
  rounds: number;
  phase: string;
  reason: string | null;
  calls: Record<Role, number>;
  budget: Record<Role, number>;
  outcomes: Record<string, Counts>;
  developer: {
    handoffs: number;
    registered: number;
    rate: number | null;
    last: string | null;
  };
  requests: RequestStatus[];
  config: RunSettings;
}

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};
async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers:
      body === undefined
        ? {}
        : { 'content-type': 'application/json', 'x-launcher': '1' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const value = (await response.json()) as T & { error?: string };
  if (!response.ok)
    throw new Error(value.error ?? `HTTP ${String(response.status)}`);
  return value;
}

const app = document.querySelector<HTMLElement>('#launcher');
if (!app) throw new Error('Missing launcher root.');
const notice = el('p', { class: 'notice', role: 'status' });
const say = (text: string, error = false) => {
  notice.textContent = text;
  notice.classList.toggle('error', error);
};

// --- World settings -----------------------------------------------------------------------
const peopleBox = el('div', { class: 'people' });
const countInput = el('input', {
  type: 'number',
  min: '2',
  max: '12',
  value: '6',
  id: 'count',
});
const goalInput = el('textarea', { id: 'goal', rows: '3' });
const layoutSelect = el(
  'select',
  { id: 'layout' },
  el('option', { value: 'ring' }, 'Ring around one clearing'),
  el('option', { value: 'showcase' }, 'Four settlements (showcase layout)'),
  el('option', { value: 'random' }, 'Random, with a seed'),
);
const seedInput = el('input', {
  type: 'number',
  min: '1',
  value: '7',
  id: 'seed',
});
const roundsInput = el('input', {
  type: 'number',
  min: '1',
  max: '2000',
  value: '60',
  id: 'rounds',
});
const budgetInputs: Record<Role, HTMLInputElement> = {
  decision: el('input', { type: 'number', min: '1', value: '400' }),
  world: el('input', { type: 'number', min: '0', value: '40' }),
  developer: el('input', { type: 'number', min: '0', value: '120' }),
};
let defaults: Session['defaults'] | null = null;
function renderPeople(given?: RunSettings['people']): void {
  const n = Math.max(2, Math.min(12, Number(countInput.value) || 2));
  const old =
    given ??
    [...peopleBox.querySelectorAll<HTMLElement>('.person')].map((row) => ({
      name: row.querySelector<HTMLInputElement>('.name')?.value ?? '',
      leaning: row.querySelector<HTMLInputElement>('.leaning')?.value ?? '',
    }));
  const extra = ['Juno', 'Tarn', 'Edda', 'Rook', 'Pell', 'Nia'];
  peopleBox.replaceChildren(
    ...Array.from({ length: n }, (_, i) => {
      const fallback = defaults?.people[i] ?? {
        name: extra[i - 6] ?? `Person ${String(i + 1)}`,
        leaning: defaults?.leanings[i % 6] ?? 'calm',
      };
      const person = old[i] ?? fallback;
      return el(
        'div',
        { class: 'person' },
        el('input', {
          class: 'name',
          value: person.name,
          'aria-label': `Name ${String(i + 1)}`,
        }),
        el('input', {
          class: 'leaning',
          value: person.leaning,
          'aria-label': `Leaning ${String(i + 1)}`,
          list: 'leanings',
        }),
      );
    }),
  );
}
countInput.addEventListener('change', () => {
  renderPeople();
});

// --- Roles --------------------------------------------------------------------------------
interface RoleCard {
  root: HTMLElement;
  kind: HTMLSelectElement;
  model: HTMLInputElement;
  baseUrl: HTMLInputElement;
  effort: HTMLSelectElement;
  key: HTMLInputElement;
  keyState: HTMLElement;
  result: HTMLElement;
  sync: () => void;
  mode?: HTMLSelectElement;
  cliModel?: HTMLInputElement;
  limits?: Record<'turns' | 'validations' | 'minutes', HTMLInputElement>;
}
const MODELS: Record<string, string> = {
  'chatgpt-signin': 'gpt-6.1-sol',
  anthropic: 'claude-opus-5-5',
  'openai-compatible': '',
};
const signInState = el('span', { class: 'signin-state' });
function roleCard(role: Role, title: string): RoleCard {
  const kind = el(
    'select',
    { class: 'kind' },
    el('option', { value: 'chatgpt-signin' }, 'ChatGPT sign-in'),
    el(
      'option',
      { value: 'openai-compatible' },
      'OpenAI-compatible (OpenAI, OpenRouter, Ollama, vLLM)',
    ),
    el('option', { value: 'anthropic' }, 'Anthropic API'),
  );
  const model = el('input', {
    class: 'model',
    value: MODELS['chatgpt-signin'] ?? '',
    placeholder: 'model name',
  });
  const baseUrl = el('input', {
    class: 'base-url',
    placeholder: 'https://api.openai.com/v1 or http://localhost:11434/v1',
  });
  const effort = el(
    'select',
    { class: 'effort-level' },
    el('option', { value: '' }, 'default'),
    el('option', { value: 'low' }, 'low'),
    el('option', { value: 'medium' }, 'medium'),
    el('option', { value: 'high' }, 'high'),
  );
  if (role !== 'developer') effort.value = 'low';
  const key = el('input', {
    type: 'password',
    autocomplete: 'off',
    placeholder: 'API key (kept in memory only)',
  });
  const keyState = el('span', { class: 'key-state' });
  const result = el('span', { class: 'result' });
  const saveKey = el('button', { type: 'button' }, 'Use key');
  const test = el('button', { type: 'button' }, 'Test connection');
  const signIn = el('button', { type: 'button' }, 'Sign in with ChatGPT');
  const providerRows = el(
    'div',
    { class: 'provider' },
    el('label', {}, 'Provider ', kind),
    el('label', {}, 'Model ', model),
    el('label', { class: 'base' }, 'Base URL ', baseUrl),
    el('label', { class: 'effort' }, 'Effort ', effort),
    el('div', { class: 'keyrow' }, key, saveKey, keyState),
    el(
      'div',
      { class: 'signin' },
      signIn,
      ' ',
      role === 'decision' ? signInState : '',
    ),
  );
  const card: RoleCard = {
    root: el(
      'fieldset',
      { class: 'role', 'data-role': role },
      el('legend', {}, title),
    ),
    kind,
    model,
    baseUrl,
    effort,
    key,
    keyState,
    result,
    sync: () => undefined,
  };
  if (role === 'developer') {
    const mode = el(
      'select',
      { id: 'developer-mode' },
      el('option', { value: 'built-in' }, 'Built-in developer'),
      el('option', { value: 'claude' }, 'Claude Code CLI (claude -p)'),
      el('option', { value: 'codex' }, 'Codex CLI (codex exec)'),
    );
    const cliModel = el('input', {
      id: 'cli-model',
      placeholder: 'CLI model (optional)',
    });
    const limit = (id: string, value: string, max: string) =>
      el('input', { id, type: 'number', min: '1', max, value });
    const limits = {
      turns: limit('developer-turns', '12', '50'),
      validations: limit('developer-validations', '4', '20'),
      minutes: limit('developer-minutes', '30', '240'),
    };
    card.mode = mode;
    card.cliModel = cliModel;
    card.limits = limits;
    card.root.append(
      el('label', {}, 'Developer ', mode),
      el('label', { class: 'cli' }, 'CLI model ', cliModel),
      el(
        'div',
        { class: 'limits' },
        el('label', {}, 'Replies per handoff ', limits.turns),
        el('label', {}, 'Validations ', limits.validations),
        el('label', {}, 'Minutes ', limits.minutes),
      ),
    );
    mode.addEventListener('change', () => {
      sync();
    });
  }
  card.root.append(providerRows, el('div', { class: 'actions' }, test, result));
  const sync = () => {
    const cli = card.mode && card.mode.value !== 'built-in';
    providerRows.hidden = !!cli;
    card.root
      .querySelector<HTMLElement>('.cli')
      ?.toggleAttribute('hidden', !cli);
    (providerRows.querySelector('.base') as HTMLElement).hidden =
      kind.value !== 'openai-compatible';
    (providerRows.querySelector('.effort') as HTMLElement).hidden =
      kind.value === 'chatgpt-signin';
    (providerRows.querySelector('.keyrow') as HTMLElement).hidden =
      kind.value === 'chatgpt-signin';
    (providerRows.querySelector('.signin') as HTMLElement).hidden =
      kind.value !== 'chatgpt-signin';
  };
  card.sync = sync;
  kind.addEventListener('change', () => {
    model.value = MODELS[kind.value] ?? '';
    sync();
  });
  sync();
  saveKey.addEventListener('click', () => {
    void api<{ has: boolean }>('/api/key', { role, key: key.value })
      .then((r) => {
        key.value = '';
        keyState.textContent = r.has ? 'key set for this session' : 'no key';
      })
      .catch((e: unknown) => {
        say(String(e), true);
      });
  });
  test.addEventListener('click', () => {
    result.textContent = 'testing…';
    void api<{ ok: boolean; error?: string }>('/api/test', {
      role,
      config: roleConfig(role, card),
    })
      .then((r) => {
        result.textContent = r.ok ? 'OK' : (r.error ?? 'failed');
        result.className = `result ${r.ok ? 'ok' : 'bad'}`;
      })
      .catch((e: unknown) => {
        result.textContent = String(e);
        result.className = 'result bad';
      });
  });
  signIn.addEventListener('click', () => {
    void api('/api/login', {}).then(() => {
      say(
        'Sign-in opened in your browser (see the terminal). The page shows only whether a session exists.',
      );
    });
  });
  return card;
}
function providerConfig(card: RoleCard) {
  return {
    kind: card.kind.value,
    model: card.model.value.trim(),
    ...(card.kind.value === 'openai-compatible'
      ? { baseUrl: card.baseUrl.value.trim() }
      : {}),
    ...(card.kind.value !== 'chatgpt-signin' && card.effort.value
      ? { effort: card.effort.value }
      : {}),
  };
}
function roleConfig(role: Role, card: RoleCard): unknown {
  if (role !== 'developer') return providerConfig(card);
  const mode = card.mode?.value ?? 'built-in';
  const limits = {
    turns: Number(card.limits?.turns.value),
    validations: Number(card.limits?.validations.value),
    minutes: Number(card.limits?.minutes.value),
  };
  return mode === 'built-in'
    ? { mode: 'built-in', provider: providerConfig(card), ...limits }
    : {
        mode: 'cli',
        cli: mode,
        ...(card.cliModel?.value.trim()
          ? { model: card.cliModel.value.trim() }
          : {}),
        ...limits,
      };
}
/** Show a provider exactly as saved: no default model and no default effort. */
function fillProvider(card: RoleCard, p: ProviderSettings): void {
  card.kind.value = p.kind;
  card.model.value = p.model;
  card.baseUrl.value = p.baseUrl ?? '';
  card.effort.value = p.effort ?? '';
  card.sync();
}
const cards: Record<Role, RoleCard> = {
  decision: roleCard('decision', 'Decision agents'),
  world: roleCard('world', 'World Agent'),
  developer: roleCard('developer', 'Developer'),
};

/** Fill every field and role card from saved settings (which never hold a key). */
function fillForm(c: RunSettings): void {
  countInput.value = String(c.people.length);
  renderPeople(c.people);
  goalInput.value = c.goal;
  layoutSelect.value = c.layout.kind;
  if (c.layout.kind === 'random') seedInput.value = String(c.layout.seed);
  roundsInput.value = String(c.rounds);
  for (const role of ROLES) budgetInputs[role].value = String(c.budget[role]);
  fillProvider(cards.decision, c.roles.decision);
  fillProvider(cards.world, c.roles.world);
  const dev = c.roles.developer,
    card = cards.developer;
  if (dev.mode === 'built-in') fillProvider(card, dev.provider);
  if (card.mode) card.mode.value = dev.mode === 'cli' ? dev.cli : 'built-in';
  if (card.cliModel)
    card.cliModel.value = dev.mode === 'cli' ? (dev.model ?? '') : '';
  if (card.limits) {
    card.limits.turns.value = String(dev.turns);
    card.limits.validations.value = String(dev.validations);
    card.limits.minutes.value = String(dev.minutes);
  }
  card.sync();
}

function config(): RunSettings {
  const people = [...peopleBox.querySelectorAll<HTMLElement>('.person')].map(
    (row) => ({
      name: row.querySelector<HTMLInputElement>('.name')?.value ?? '',
      leaning: row.querySelector<HTMLInputElement>('.leaning')?.value ?? '',
    }),
  );
  return {
    people,
    goal: goalInput.value,
    layout:
      layoutSelect.value === 'random'
        ? { kind: 'random', seed: Number(seedInput.value) }
        : { kind: layoutSelect.value },
    rounds: Number(roundsInput.value),
    budget: {
      decision: Number(budgetInputs.decision.value),
      world: Number(budgetInputs.world.value),
      developer: Number(budgetInputs.developer.value),
    },
    roles: {
      decision: roleConfig('decision', cards.decision),
      world: roleConfig('world', cards.world),
      developer: roleConfig('developer', cards.developer),
    },
  } as RunSettings;
}

// --- Run controls -------------------------------------------------------------------------
const runSelect = el('select', { id: 'runs' });
const startButton = el('button', { type: 'button', class: 'primary' }, 'Start');
const stopButton = el('button', { type: 'button' }, 'Stop');
const resumeButton = el('button', { type: 'button' }, 'Resume');
const openButton = el('button', { type: 'button' }, 'Open in observatory');
let current: string | null = new URLSearchParams(location.search).get('run');
/** The run whose settings the form shows; null while the form holds the user's own. */
let filledFor: string | null = null;
let going = false;
const settings = el('fieldset', { class: 'settings' });
const formSource = el('p', { class: 'form-source' });
/** Lock every setting (and Start) while a run is going; Stop stays usable. */
function lockForm(): void {
  settings.disabled = going;
  presetBox.disabled = going;
  startButton.disabled = going || !confirmBox.hidden;
  resumeButton.disabled = going;
  stopButton.disabled = !going;
}
function showSource(id: string, state: string): void {
  formSource.textContent = isGoing(state)
    ? `Settings of ${id}, locked while it runs.`
    : `Settings of ${id} (${state}). Start begins a new run with them.`;
}

// Start asks first: one line with every role's provider and model.
const confirmText = el('p', { class: 'confirm-roles' });
const confirmWorld = el('p', { class: 'confirm-world' });
const confirmButton = el(
  'button',
  { type: 'button', class: 'primary' },
  'Confirm start',
);
const cancelButton = el('button', { type: 'button' }, 'Cancel');
const confirmBox = el(
  'div',
  { class: 'confirm', role: 'group', 'aria-label': 'Confirm start' },
  confirmText,
  confirmWorld,
  el('div', { class: 'controls' }, confirmButton, cancelButton),
);
confirmBox.hidden = true;
let pending: RunSettings | null = null;
function closeConfirm(): void {
  pending = null;
  confirmBox.hidden = true;
  lockForm();
}
startButton.addEventListener('click', () => {
  pending = config();
  confirmText.textContent = roleSummary(pending);
  confirmWorld.textContent = `Start ${worldSummary(pending)}?`;
  confirmBox.hidden = false;
  lockForm();
  confirmButton.focus();
});
cancelButton.addEventListener('click', closeConfirm);
confirmButton.addEventListener('click', () => {
  const chosen = pending;
  closeConfirm();
  if (!chosen) return;
  void api<{ id: string }>('/api/start', { config: chosen })
    .then((r) => {
      current = r.id;
      filledFor = null;
      going = true;
      lockForm();
      say(`Started ${r.id}.`);
      void refreshSession();
    })
    .catch((e: unknown) => {
      say(e instanceof Error ? e.message : String(e), true);
    });
});

// Saved settings from docs/try-configs/*.json, checked by the launcher.
const presetBox = el('fieldset', { class: 'presets' });
function showPresets(presets: Preset[]): void {
  presetBox.replaceChildren(
    ...presets.map((p) => {
      const button = el(
        'button',
        { type: 'button', title: p.error ?? p.file },
        `Load preset: ${p.name}`,
      );
      button.disabled = !p.config;
      button.addEventListener('click', () => {
        if (!p.config) return;
        fillForm(p.config);
        formSource.textContent = `Preset ${p.file}.`;
        say(`Loaded ${p.file}. Check the settings, then press Start.`);
      });
      return button;
    }),
  );
}
stopButton.addEventListener('click', () => {
  void api('/api/stop', {})
    .then(() => {
      say('Stopping at the next round boundary; the run is checkpointed.');
    })
    .catch((e: unknown) => {
      say(String(e), true);
    });
});
resumeButton.addEventListener('click', () => {
  const id = runSelect.value || current;
  if (!id) return;
  current = id;
  void api('/api/resume', { id })
    .then(() => {
      say(`Resuming ${id}. Keys must have been entered again after a restart.`);
    })
    .catch((e: unknown) => {
      say(e instanceof Error ? e.message : String(e), true);
    });
});
openButton.addEventListener('click', () => {
  const id = current ?? runSelect.value;
  if (!id) return;
  void api<{ url: string }>('/api/open', { id })
    .then((r) => {
      window.open(r.url, '_blank', 'noopener');
    })
    .catch((e: unknown) => {
      say(String(e), true);
    });
});
runSelect.addEventListener('change', () => {
  current = runSelect.value || current;
  feed.replaceChildren();
  lastTick = -1;
  held.clear();
  banner.hidden = true;
  shown.clear();
  sceneKey = '';
  backToLive();
});

// --- Live view ----------------------------------------------------------------------------
const map = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
map.setAttribute('class', 'map');
map.setAttribute('role', 'img');
map.setAttribute('aria-label', 'Live world map');
const statusLine = el('p', { class: 'status' });
const callsBox = el('div', { class: 'calls' });
const outcomesTable = el('table', { class: 'outcomes' });
const developerLine = el('p', { class: 'developer' });
const requestsList = el('ol', { class: 'requests' });
const feed = el('ol', { class: 'feed' });
let lastTick = -1;
// The map's stage: the scene and, over it, the latest words of each person.
const bubbles = el('div', { class: 'speech-bubbles', id: 'live-bubbles' });
// Who is waiting for a model: a marker over each such person, and one for the World Agent and
// the developer.
const thinkingBox = el('div', { class: 'thinking-markers', id: 'thinking' });
const stage = el('div', { class: 'stage' });
stage.append(map, bubbles, thinkingBox);
/** Where each person is drawn now (between two snapshots while moving). */
const shown = new Map<string, V7Point>();
/** The observatory's placement, then, since people often stand close together, no overlap. */
function layoutWords(): void {
  // A bubble stays with its speaker while the speaker moves.
  for (const b of bubbles.querySelectorAll<HTMLElement>('.speech-bubble')) {
    const at = shown.get(b.dataset.speaker ?? '');
    if (at) {
      b.dataset.x = String(at.x);
      b.dataset.y = String(at.y);
    }
  }
  placeBubbles(map, stage, bubbles);
  const list = [...bubbles.querySelectorAll<HTMLElement>('.speech-bubble')];
  for (const b of list) b.classList.remove('moved');
  const tops = separateBoxes(
    list.map((b) => ({
      left: b.offsetLeft,
      top: b.offsetTop,
      width: b.offsetWidth,
      height: b.offsetHeight,
    })),
    stage.clientHeight,
  );
  list.forEach((b, i) => {
    const top = tops[i] ?? b.offsetTop;
    if (top !== b.offsetTop) {
      b.style.top = `${String(Math.round(top))}px`;
      b.classList.add('moved');
    }
  });
}
/** The markers of people waiting for their decision, beside each person's head. */
function layoutThinking(): void {
  const matrix = map.getScreenCTM();
  const box = stage.getBoundingClientRect();
  if (!matrix) return;
  for (const marker of thinkingBox.querySelectorAll<HTMLElement>(
    '.thinking[data-actor]',
  )) {
    const at = shown.get(marker.dataset.actor ?? '');
    if (!at) continue;
    const p = new DOMPoint(at.x, at.y).matrixTransform(matrix);
    const x = p.x - box.left,
      y = p.y - box.top,
      width = marker.offsetWidth,
      margin = 6;
    // Right of the head, or left of it near the map's right edge; always on the map.
    const right = x + 10 + width <= box.width - margin;
    const left = Math.max(margin, right ? x + 10 : x - 10 - width);
    const top = Math.max(
      margin,
      Math.min(box.height - marker.offsetHeight - margin, y - 30),
    );
    marker.style.left = `${String(Math.round(left))}px`;
    marker.style.top = `${String(Math.round(top))}px`;
  }
}
function layoutOverlays(): void {
  layoutWords();
  layoutThinking();
}
new ResizeObserver(layoutOverlays).observe(stage);
// --- People move smoothly from one live snapshot to the next ----------------------------
let sceneKey = '';
let moveFrame = 0;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
function placeActor(id: string, at: V7Point): void {
  map
    .querySelector(`[data-scene-actor="${CSS.escape(id)}"]`)
    ?.setAttribute('transform', `translate(${String(at.x)} ${String(at.y)})`);
}
/** Glide everyone who moved from where they were drawn to the new snapshot's position. */
function animateMoves(world: V7World): void {
  window.cancelAnimationFrame(moveFrame);
  const moves = world.actors.flatMap((a) => {
    const from = shown.get(a.id);
    if (!from || (from.x === a.position.x && from.y === a.position.y)) {
      shown.set(a.id, { ...a.position });
      return [];
    }
    return [{ id: a.id, from, to: { ...a.position } }];
  });
  if (!moves.length || reducedMotion.matches) {
    for (const m of moves) shown.set(m.id, m.to);
    layoutOverlays();
    return;
  }
  for (const m of moves) placeActor(m.id, m.from);
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / MOVE_MS);
    const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    for (const m of moves) {
      const at = {
        x: m.from.x + (m.to.x - m.from.x) * ease,
        y: m.from.y + (m.to.y - m.from.y) * ease,
      };
      shown.set(m.id, at);
      placeActor(m.id, at);
    }
    layoutOverlays();
    if (t < 1) moveFrame = window.requestAnimationFrame(step);
  };
  moveFrame = window.requestAnimationFrame(step);
}
let thinkingKey = '';
/** "thinking…" over each person whose decision is being asked for, and the World Agent and the
 * developer when they work. */
function drawThinking(calls: readonly InFlight[], developing: boolean): void {
  const people = [
    ...new Set(calls.filter((c) => c.role === 'ordinary').map((c) => c.actor)),
  ].sort();
  const world = calls.some((c) => c.role === 'world');
  const key = `${people.join(',')}|${String(world)}|${String(developing)}`;
  if (key !== thinkingKey) {
    thinkingKey = key;
    thinkingBox.replaceChildren(
      ...people.map((actor) =>
        el(
          'span',
          { class: 'thinking', 'data-actor': actor, title: names(actor) },
          'thinking…',
        ),
      ),
      ...(world || developing
        ? [
            el(
              'div',
              { class: 'agents' },
              ...(world
                ? [
                    el(
                      'span',
                      { class: 'thinking agent' },
                      'World Agent is reviewing a request…',
                    ),
                  ]
                : []),
              ...(developing
                ? [
                    el(
                      'span',
                      { class: 'thinking agent' },
                      'The developer is writing code…',
                    ),
                  ]
                : []),
            ),
          ]
        : []),
    );
  }
  layoutThinking();
}
const held = new Map<string, HeldWords>();
let names: (id: string) => string = (id) => id;
/** Each person's latest words for a few seconds, verbatim; long ones cut with " …". */
function drawWords(world: V7World, words: readonly V7Event[]): void {
  const shown = holdWords(held, speechRecords(words), Date.now());
  const stacks = new Map<string, number>();
  bubbles.replaceChildren(
    ...shown.flatMap((record) => {
      const at =
        world.actors.find((a) => a.id === record.speaker)?.position ??
        record.position;
      if (!at) return [];
      const stack = stacks.get(record.speaker) ?? 0;
      stacks.set(record.speaker, stack + 1);
      return [
        speechBubble(record, names, at, stack, {
          open: false,
          meta: true,
          source: null,
        }),
      ];
    }),
  );
  layoutWords();
}
// A registered capability: a banner for about ten seconds and the list beside the map.
const banner = el('div', {
  class: 'grown-banner',
  role: 'status',
  'aria-live': 'polite',
});
banner.hidden = true;
// Over the top of the map, so that the map never moves when it comes and goes.
stage.append(banner);
const grownList = el('ol', { class: 'grown' });
const grownEmpty = el('p', { class: 'grown-empty' }, 'Nothing yet.');
let seen: { run: string; keys: Set<string> } | null = null;
let bannerTimer = 0;
function showBanner(items: RequestStatus[]): void {
  banner.replaceChildren(
    el('p', { class: 'grown-kicker' }, 'The world grew a capability'),
    ...items.map((r) =>
      el(
        'p',
        { class: 'grown-line' },
        el('strong', {}, capabilityName(r)),
        ` requested by ${names(r.actor)}${r.name ? ` (“${r.name}”)` : ''}, round ${String(r.tick)}`,
      ),
    ),
  );
  banner.hidden = false;
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => {
    banner.hidden = true;
  }, BANNER_MS);
}
function drawGrown(s: Status): void {
  const grown = grownSoFar(s.requests);
  const keys = new Set(grown.map(grownKey));
  // Only capabilities registered while the page watches get a banner.
  if (seen?.run === s.id) {
    const fresh = grown.filter((r) => !seen?.keys.has(grownKey(r)));
    if (fresh.length) showBanner(fresh);
  }
  seen = { run: s.id, keys };
  grownList.replaceChildren(
    ...grown.map((r) =>
      el(
        'li',
        {},
        el('strong', {}, capabilityName(r)),
        el('span', {}, `${names(r.actor)} · round ${String(r.tick)}`),
      ),
    ),
  );
  grownEmpty.hidden = grown.length > 0;
}
function describe(event: V7Event, world: V7World): string {
  const who =
    world.actors.find((a) => a.id === event.actor)?.name ??
    event.actor ??
    'world';
  const text =
    typeof event.data.text === 'string' ? `: “${event.data.text}”` : '';
  return `${String(world.tick)} · ${who} · ${event.type}${event.interface ? ` (${event.interface})` : ''}${event.success ? '' : ' — failed'}${text}`;
}
function drawWorld(world: V7World): void {
  names = (id) => world.actors.find((a) => a.id === id)?.name ?? id;
  // Draw again only when the world changed, so that a movement in progress goes on.
  const key = `${String(world.tick)}|${String(world.events.length)}|${world.actors
    .map((a) => `${a.id}:${String(a.position.x)},${String(a.position.y)}`)
    .join(';')}`;
  if (key !== sceneKey) {
    sceneKey = key;
    const frame = continuousScene(world, null);
    map.setAttribute(
      'viewBox',
      `0 0 ${String(frame.width)} ${String(frame.height)}`,
    );
    // sceneSvg escapes every recorded text before it builds the markup.
    map.innerHTML = sceneSvg(frame, '');
    animateMoves(world);
  }
  if (world.tick !== lastTick) {
    lastTick = world.tick;
    for (const event of world.events
      .filter((e) => e.actor && e.type !== 'waited')
      .slice(0, 30))
      feed.prepend(el('li', {}, describe(event, world)));
    while (feed.children.length > 200) feed.lastElementChild?.remove();
  }
}
function drawStatus(s: Status): void {
  statusLine.textContent = `${s.id}: ${s.state} · round ${String(s.tick)} of ${String(s.rounds)} · ${s.phase}${s.reason ? ` · ${s.reason}` : ''}${s.message ? ` · ${s.message}` : ''}`;
  callsBox.replaceChildren(
    ...(['decision', 'world', 'developer'] as Role[]).map((role) => {
      const used = s.calls[role],
        budget = s.budget[role];
      const bar = el('progress', {
        max: String(Math.max(1, budget)),
        value: String(Math.min(used, budget)),
      });
      return el(
        'div',
        { class: 'call' },
        `${role}: ${String(used)} / ${String(budget)} calls `,
        bar,
      );
    }),
  );
  outcomesTable.replaceChildren(
    el(
      'tr',
      {},
      ...[
        'Role',
        'Provider',
        'Model',
        'Calls',
        'Invalid',
        'Repaired',
        'Failed',
        'Tokens in/out',
      ].map((h) => el('th', {}, h)),
    ),
    ...Object.entries(s.outcomes).map(([key, c]) => {
      const [role = '', provider = '', model = ''] = key.split('|');
      return el(
        'tr',
        {},
        ...[
          role,
          provider,
          model,
          String(c.calls),
          String(c.invalid),
          String(c.repaired),
          String(c.failed),
          `${String(c.inputTokens)} / ${String(c.outputTokens)}`,
        ].map((v) => el('td', {}, v)),
      );
    }),
  );
  developerLine.textContent = s.developer.handoffs
    ? `Developer: ${String(s.developer.registered)} of ${String(s.developer.handoffs)} handoffs registered (${String(Math.round((s.developer.rate ?? 0) * 100))}%).${s.developer.last ? ` Last: ${s.developer.last}` : ''}`
    : 'Developer: no handoff yet.';
  requestsList.replaceChildren(
    ...s.requests
      .slice(-40)
      .reverse()
      .map((r) =>
        el(
          'li',
          { class: `request ${r.status.split(' ')[0] ?? ''}` },
          `round ${String(r.tick)} · ${r.actor}: ${r.name || 'request'} — ${r.status}${r.ability ? ` (${r.ability})` : ''}`,
        ),
      ),
  );
}
// --- Map and Logs tabs ---------------------------------------------------------------------
const mapTab = el(
  'button',
  {
    type: 'button',
    role: 'tab',
    id: 'tab-map',
    'aria-selected': 'true',
    'aria-controls': 'map-panel',
  },
  'Map',
);
const logsTab = el(
  'button',
  {
    type: 'button',
    role: 'tab',
    id: 'tab-logs',
    'aria-selected': 'false',
    'aria-controls': 'logs-panel',
  },
  'Logs',
);
const tabs = el(
  'div',
  { class: 'view-tabs', role: 'tablist', 'aria-label': 'Live view' },
  mapTab,
  logsTab,
);
// A round chosen in the log, shown on the map instead of the live world until Back to live.
let pastRound: number | null = null;
const pastLabel = el('span', {});
const liveButton = el('button', { type: 'button' }, 'Back to live');
const pastBar = el(
  'p',
  { class: 'past-round', role: 'status' },
  pastLabel,
  liveButton,
);
pastBar.hidden = true;
function backToLive(): void {
  pastRound = null;
  pastBar.hidden = true;
}
liveButton.addEventListener('click', () => {
  backToLive();
  void poll();
});
const logs = logsView({
  showRound: (round) => {
    if (!current) return;
    const id = current;
    selectTab('map');
    void api<{ world: V7World }>(
      `/api/runs/${id}/rounds/${String(round)}`,
    ).then(({ world }) => {
      if (current !== id) return;
      pastRound = round;
      pastLabel.textContent = `Round ${String(round)} from the log, as it ended. `;
      pastBar.hidden = false;
      drawWorld(world);
      bubbles.replaceChildren();
      thinkingBox.replaceChildren();
      thinkingKey = '';
    });
  },
});
const mapPanel = el('div', {
  class: 'map-panel',
  id: 'map-panel',
  role: 'tabpanel',
  'aria-labelledby': 'tab-map',
});
mapPanel.append(
  pastBar,
  el(
    'div',
    { class: 'stage-row' },
    stage,
    el(
      'aside',
      { class: 'grown-box', 'aria-label': 'Grown so far' },
      el('h3', {}, 'Grown so far'),
      grownEmpty,
      grownList,
    ),
  ),
);
function selectTab(which: 'map' | 'logs'): void {
  mapTab.setAttribute('aria-selected', String(which === 'map'));
  logsTab.setAttribute('aria-selected', String(which === 'logs'));
  mapPanel.hidden = which !== 'map';
  logs.root.hidden = which !== 'logs';
  if (which === 'logs') void logs.update().catch(() => undefined);
  else layoutOverlays();
}
mapTab.addEventListener('click', () => {
  selectTab('map');
});
logsTab.addEventListener('click', () => {
  selectTab('logs');
});
logs.root.hidden = true;
async function poll(): Promise<void> {
  if (!current) return;
  logs.setRun(current);
  // The Logs tab follows the run while it is open.
  if (!logs.root.hidden) void logs.update().catch(() => undefined);
  try {
    const [s, live] = await Promise.all([
      api<Status>(`/api/runs/${current}/status`),
      api<{
        world: V7World | null;
        words?: V7Event[];
        inFlight?: InFlight[];
      }>(`/api/runs/${current}/live`),
    ]);
    if (live.world && pastRound === null) {
      drawWorld(live.world);
      drawWords(live.world, live.words ?? live.world.events);
    }
    if (pastRound === null)
      drawThinking(live.inFlight ?? [], s.state === 'developing');
    drawStatus(s);
    drawGrown(s);
    // The form shows what the watched run really uses, once per run, never a key.
    if (s.id !== filledFor) {
      fillForm(s.config);
      filledFor = s.id;
    }
    showSource(s.id, s.state);
    if (s.id === activeId) {
      going = isGoing(s.state);
      lockForm();
    }
  } catch (error) {
    statusLine.textContent =
      error instanceof Error ? error.message : String(error);
  }
}
let activeId: string | null = null;
let shownStartError: string | null = null;
async function refreshSession(): Promise<void> {
  const s = await api<Session>('/api/session');
  activeId = s.active?.id ?? null;
  going = isGoing(s.active?.state);
  lockForm();
  // A failed `pnpm world -- --start file`: the same reason as in the terminal.
  if (s.startError && s.startError !== shownStartError) say(s.startError, true);
  shownStartError = s.startError;
  defaults ??= s.defaults;
  if (!goalInput.value) goalInput.value = s.defaults.goal;
  if (!peopleBox.children.length) renderPeople();
  signInState.textContent = s.signedIn
    ? 'ChatGPT session found.'
    : 'Not signed in.';
  for (const role of ['decision', 'world', 'developer'] as Role[])
    cards[role].keyState.textContent = s.keys[role]
      ? 'key set for this session'
      : s.environmentKeys.length
        ? `environment: ${s.environmentKeys.join(', ')}`
        : 'no key';
  const devMode = cards.developer.mode;
  if (devMode)
    for (const option of devMode.options)
      if (option.value === 'claude' || option.value === 'codex')
        option.disabled = !s.cli[option.value];
  runSelect.replaceChildren(
    el('option', { value: '' }, 'Choose a saved run'),
    ...s.runs.map((id) => el('option', { value: id }, id)),
  );
  if (current && !s.runs.includes(current)) current = null;
  if (s.active) current ??= s.active.id;
  runSelect.value = current ?? '';
}

settings.append(
  el('h2', {}, 'World'),
  el('label', {}, 'People (2–12) ', countInput),
  peopleBox,
  el(
    'datalist',
    { id: 'leanings' },
    ...['freedom', 'belonging', 'beauty', 'fairness', 'mastery', 'calm'].map(
      (l) => el('option', { value: l }),
    ),
  ),
  el('label', { class: 'wide' }, 'Goal ', goalInput),
  el('label', {}, 'Spawn layout ', layoutSelect),
  el('label', {}, 'Seed ', seedInput),
  el('label', {}, 'Rounds ', roundsInput),
  el('h2', {}, 'Roles'),
  cards.decision.root,
  cards.world.root,
  cards.developer.root,
  el('h2', {}, 'Budget (calls per role)'),
  el(
    'div',
    { class: 'budget' },
    ...ROLES.map((r) => el('label', {}, `${r} `, budgetInputs[r])),
  ),
);
app.append(
  el(
    'header',
    {},
    el('h1', {}, 'Self-evolving world: local launcher'),
    el(
      'p',
      {},
      'Runs the experiments’ world on this machine with your own models. Keys stay in this launcher’s memory.',
    ),
  ),
  notice,
  el(
    'div',
    { class: 'layout' },
    el(
      'section',
      { class: 'setup' },
      el('h2', {}, 'Run'),
      presetBox,
      el(
        'div',
        { class: 'controls' },
        startButton,
        stopButton,
        runSelect,
        resumeButton,
        openButton,
      ),
      el(
        'p',
        { class: 'saved-note' },
        'Every run is saved automatically under runs/<time>/. Choose a saved run to watch it and read its logs (the Logs tab beside the map).',
      ),
      confirmBox,
      formSource,
      settings,
    ),
    el(
      'section',
      { class: 'live' },
      statusLine,
      tabs,
      mapPanel,
      logs.root,
      el(
        'div',
        { class: 'panels' },
        el(
          'div',
          {},
          el('h3', {}, 'Calls used'),
          callsBox,
          developerLine,
          el('h3', {}, 'Outputs per model'),
          outcomesTable,
        ),
        el('div', {}, el('h3', {}, 'Capability requests'), requestsList),
        el('div', {}, el('h3', {}, 'Events'), feed),
      ),
    ),
  ),
);
void refreshSession().catch((e: unknown) => {
  say(String(e), true);
});
void api<Preset[]>('/api/presets')
  .then(showPresets)
  .catch((e: unknown) => {
    say(String(e), true);
  });
setInterval(() => {
  void poll();
}, 1500);
setInterval(() => {
  void refreshSession();
}, 10_000);
