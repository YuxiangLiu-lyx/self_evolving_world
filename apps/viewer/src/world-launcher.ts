import type { V7Event, V7World } from '@self-evolving-world/world-core';
import { continuousScene, sceneSvg } from './continuous-scene.js';
import './world-launcher.css';

/**
 * The local launcher page (`pnpm world`): world settings, a provider and model per role, keys
 * that stay in the launcher's memory, Start / Stop / Resume, and the live run drawn with the
 * observatory's own scene. It talks only to its own server on 127.0.0.1.
 */
type Role = 'decision' | 'world' | 'developer';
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
  requests: {
    tick: number;
    actor: string;
    name: string;
    ability: string | null;
    status: string;
  }[];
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
function renderPeople(): void {
  const n = Math.max(2, Math.min(12, Number(countInput.value) || 2));
  const old = [...peopleBox.querySelectorAll<HTMLElement>('.person')].map(
    (row) => ({
      name: row.querySelector<HTMLInputElement>('.name')?.value ?? '',
      leaning: row.querySelector<HTMLInputElement>('.leaning')?.value ?? '',
    }),
  );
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
countInput.addEventListener('change', renderPeople);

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
  mode?: HTMLSelectElement;
  cliModel?: HTMLInputElement;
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
    {},
    el('option', { value: 'chatgpt-signin' }, 'ChatGPT sign-in'),
    el(
      'option',
      { value: 'openai-compatible' },
      'OpenAI-compatible (OpenAI, OpenRouter, Ollama, vLLM)',
    ),
    el('option', { value: 'anthropic' }, 'Anthropic API'),
  );
  const model = el('input', {
    value: MODELS['chatgpt-signin'] ?? '',
    placeholder: 'model name',
  });
  const baseUrl = el('input', {
    placeholder: 'https://api.openai.com/v1 or http://localhost:11434/v1',
  });
  const effort = el(
    'select',
    {},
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
    root: el('fieldset', { class: 'role' }, el('legend', {}, title)),
    kind,
    model,
    baseUrl,
    effort,
    key,
    keyState,
    result,
  };
  if (role === 'developer') {
    const mode = el(
      'select',
      {},
      el('option', { value: 'built-in' }, 'Built-in developer'),
      el('option', { value: 'claude' }, 'Claude Code CLI (claude -p)'),
      el('option', { value: 'codex' }, 'Codex CLI (codex exec)'),
    );
    const cliModel = el('input', { placeholder: 'CLI model (optional)' });
    card.mode = mode;
    card.cliModel = cliModel;
    card.root.append(
      el('label', {}, 'Developer ', mode),
      el('label', { class: 'cli' }, 'CLI model ', cliModel),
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
  return mode === 'built-in'
    ? { mode: 'built-in', provider: providerConfig(card) }
    : {
        mode: 'cli',
        cli: mode,
        ...(card.cliModel?.value.trim()
          ? { model: card.cliModel.value.trim() }
          : {}),
      };
}
const cards: Record<Role, RoleCard> = {
  decision: roleCard('decision', 'Decision agents'),
  world: roleCard('world', 'World Agent'),
  developer: roleCard('developer', 'Developer'),
};

function config(): unknown {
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
  };
}

// --- Run controls -------------------------------------------------------------------------
const runSelect = el('select', { id: 'runs' });
const startButton = el('button', { type: 'button', class: 'primary' }, 'Start');
const stopButton = el('button', { type: 'button' }, 'Stop');
const resumeButton = el('button', { type: 'button' }, 'Resume');
const openButton = el('button', { type: 'button' }, 'Open in observatory');
let current: string | null = null;
startButton.addEventListener('click', () => {
  void api<{ id: string }>('/api/start', { config: config() })
    .then((r) => {
      current = r.id;
      say(`Started ${r.id}.`);
      void refreshSession();
    })
    .catch((e: unknown) => {
      say(e instanceof Error ? e.message : String(e), true);
    });
});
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
  const frame = continuousScene(world, null);
  map.setAttribute(
    'viewBox',
    `0 0 ${String(frame.width)} ${String(frame.height)}`,
  );
  // sceneSvg escapes every recorded text before it builds the markup.
  map.innerHTML = sceneSvg(frame, '');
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
async function poll(): Promise<void> {
  if (!current) return;
  try {
    const [s, live] = await Promise.all([
      api<Status>(`/api/runs/${current}/status`),
      api<{ world: V7World | null }>(`/api/runs/${current}/live`),
    ]);
    drawStatus(s);
    if (live.world) drawWorld(live.world);
  } catch (error) {
    statusLine.textContent =
      error instanceof Error ? error.message : String(error);
  }
}
async function refreshSession(): Promise<void> {
  const s = await api<Session>('/api/session');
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
  if (s.active) {
    current ??= s.active.id;
    runSelect.value = s.active.id;
  }
}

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
      el('h2', {}, 'World'),
      el('label', {}, 'People (2–12) ', countInput),
      peopleBox,
      el(
        'datalist',
        { id: 'leanings' },
        ...[
          'freedom',
          'belonging',
          'beauty',
          'fairness',
          'mastery',
          'calm',
        ].map((l) => el('option', { value: l })),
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
        ...(['decision', 'world', 'developer'] as Role[]).map((r) =>
          el('label', {}, `${r} `, budgetInputs[r]),
        ),
      ),
      el(
        'div',
        { class: 'controls' },
        startButton,
        stopButton,
        runSelect,
        resumeButton,
        openButton,
      ),
    ),
    el(
      'section',
      { class: 'live' },
      statusLine,
      map,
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
setInterval(() => {
  void poll();
}, 1500);
setInterval(() => {
  void refreshSession();
}, 10_000);
