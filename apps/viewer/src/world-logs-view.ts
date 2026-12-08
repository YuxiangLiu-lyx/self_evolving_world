/**
 * The launcher page's Logs tab: the log view of the watched run, read by the launcher from the
 * run's saved files (`GET /api/runs/<id>/logs`), so that a reload shows the same logs. It
 * updates while the tab is open, newest round and call first.
 */

interface Point {
  x: number;
  y: number;
}
interface LogEvent {
  type: string;
  interface: string | null;
  success: boolean;
  text: string;
  words: string | null;
  ability: string | null;
}
interface PersonLog {
  actor: string;
  name: string;
  decision: {
    attempts: string[];
    queries: number;
    intention: string | null;
    steps: string[];
    words: string[];
    errors: string[];
  } | null;
  following: string | null;
  action: string | null;
  move: { from: Point; to: Point; distance: number } | null;
  said: string[];
  events: LogEvent[];
  failures: string[];
}
interface RoundLog {
  round: number;
  pending?: boolean;
  people: PersonLog[];
  world: LogEvent[];
  reviews: { actor: string; decision: string; ability: string | null }[];
}
interface CallRow {
  index: number;
  at: string;
  role: string;
  provider: string;
  model: string;
  outcome: string;
  latencyMs: number | null;
  tokens: { input: number; output: number } | null;
  actor: string | null;
  round: number | null;
  attempt: string | null;
  error: string | null;
  ahead: boolean;
}
interface RequestCard {
  key: string;
  round: number;
  actor: string;
  name: string;
  request: Record<string, unknown>;
  review: {
    decision: string;
    ability: string | null;
    reason: string;
    specification: string | null;
  } | null;
  development: {
    attempt: string;
    turns: { turn: number; at: string; notes: string; tools: string[] }[];
    validations: { file: string; passed: boolean; text: string }[];
    result: {
      status: string;
      package: string | null;
      reason: string;
      review: string;
    } | null;
  } | null;
  outcome: string;
  ability: string | null;
  learned: { round: number; actor: string } | null;
  used: { round: number; actor: string } | null;
  tried: { round: number; actor: string; text: string } | null;
}
interface Usage {
  calls: number;
  input: number;
  output: number;
}
interface Provider {
  kind: string;
  model: string;
  baseUrl?: string;
  effort?: string;
}
export interface RunLogs {
  id: string;
  folder: string;
  header: {
    people: { id: string; name: string; leaning: string }[];
    goal: string;
    layout: { kind: string; seed?: number };
    rounds: number;
    roles: {
      decision: Provider;
      world: Provider;
      developer:
        | {
            mode: 'built-in';
            provider: Provider;
            turns: number;
            validations: number;
            minutes: number;
          }
        | {
            mode: 'claude' | 'codex';
            model?: string;
            turns: number;
            validations: number;
            minutes: number;
          };
    };
    startedAt: string | null;
    round: number;
    phase: string;
    usage: Record<'decision' | 'world' | 'developer', Usage>;
  };
  rounds: RoundLog[];
  calls: CallRow[];
  requests: RequestCard[];
  files: { path: string; size: number }[];
  eventTypes: string[];
}

type Child = Node | string;
const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};
const PROVIDERS: Record<string, string> = {
  'chatgpt-signin': 'ChatGPT sign-in',
  'openai-compatible': 'OpenAI-compatible',
  anthropic: 'Anthropic',
};
const provider = (p: Provider) =>
  `${PROVIDERS[p.kind] ?? p.kind}, ${p.model}${p.baseUrl ? ` at ${p.baseUrl}` : ''}${p.effort ? `, effort ${p.effort}` : ''}`;
const at = (p: Point) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`;
const size = (n: number) =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(1)} MB`
    : n >= 1000
      ? `${(n / 1000).toFixed(1)} kB`
      : `${String(n)} B`;
const seconds = (ms: number | null) =>
  ms === null ? '' : `${(ms / 1000).toFixed(1)} s`;
const clock = (iso: string) => iso.slice(11, 19);
const OUTCOMES: Record<string, string> = {
  reviewing: 'The World Agent is reviewing it',
  developing: 'The developer is working on it',
  registered: 'Registered',
  reused: 'Answered with an existing capability',
  rejected: 'Rejected by the World Agent',
  'rejected (developer)': 'Rejected: the developer’s package did not pass',
};

export function logsView(options: {
  /** Show the end of a round on the map. */
  showRound: (round: number) => void;
}) {
  let run: string | null = null;
  let logs: RunLogs | null = null;
  const finals = new Map<number, RoundLog>();
  let pending: RoundLog[] = [];
  let shownRounds = '',
    shownCalls = '',
    shownCards = '',
    shownHeader = '',
    openCall: number | null = null;

  const saved = el('p', { class: 'saved' });
  const zip = el(
    'a',
    { class: 'download-zip', download: '' },
    'Download the run folder (.zip)',
  );
  const fileList = el('ul', { class: 'log-files' });
  const fileCount = el('summary', {}, 'Files');
  const header = el('div', { class: 'log-header' });
  const personFilter = el('select', {
    id: 'log-person',
    'aria-label': 'Person',
  });
  const typeFilter = el('select', {
    id: 'log-type',
    'aria-label': 'Event type',
  });
  const roundsList = el('div', { class: 'log-rounds-list' });
  const callsBody = el('tbody');
  const callDetail = el('div', { class: 'call-detail', hidden: '' });
  const cards = el('div', { class: 'request-cards' });
  const cardsEmpty = el('p', { class: 'empty' }, 'No capability request yet.');
  const root = el(
    'section',
    {
      class: 'logs',
      id: 'logs-panel',
      role: 'tabpanel',
      'aria-labelledby': 'tab-logs',
    },
    el('div', { class: 'log-top' }, saved, zip),
    el('details', { class: 'log-files-box' }, fileCount, fileList),
    header,
    el(
      'div',
      { class: 'log-columns' },
      el(
        'section',
        { class: 'log-rounds', 'aria-label': 'Rounds' },
        el('h3', {}, 'Rounds, newest first'),
        el(
          'div',
          { class: 'log-filters' },
          el('label', {}, 'Person ', personFilter),
          el('label', {}, 'Event type ', typeFilter),
        ),
        roundsList,
      ),
      el(
        'div',
        { class: 'log-side' },
        el(
          'section',
          { class: 'log-calls', 'aria-label': 'Model calls' },
          el('h3', {}, 'Model calls, newest first'),
          el(
            'div',
            { class: 'calls-scroll' },
            el(
              'table',
              { class: 'calls-table' },
              el(
                'thead',
                {},
                el(
                  'tr',
                  {},
                  ...[
                    'Time',
                    'Call',
                    'For',
                    'Latency',
                    'Tokens in/out',
                    'Result',
                  ].map((h) => el('th', {}, h)),
                ),
              ),
              callsBody,
            ),
          ),
          callDetail,
        ),
        el(
          'section',
          { class: 'log-requests', 'aria-label': 'Capability requests' },
          el('h3', {}, 'Capability requests'),
          cardsEmpty,
          cards,
        ),
      ),
    ),
  );

  const names = (id: string | null) =>
    id === null
      ? ''
      : id === 'world'
        ? 'World Agent'
        : (logs?.header.people.find((p) => p.id === id)?.name ?? id);

  function drawHeader(l: RunLogs): void {
    const key = JSON.stringify([l.header, l.files.length]);
    if (key === shownHeader) return;
    shownHeader = key;
    saved.replaceChildren(
      'Every run is saved automatically. This one is in ',
      el('code', {}, l.folder),
      '.',
    );
    zip.setAttribute('href', `/api/runs/${l.id}/zip`);
    fileCount.textContent = `Files (${String(l.files.length)})`;
    fileList.replaceChildren(
      ...l.files.map((f) =>
        el(
          'li',
          {},
          el(
            'a',
            {
              href: `/api/runs/${l.id}/files/${f.path.split('/').map(encodeURIComponent).join('/')}`,
              download: '',
            },
            f.path,
          ),
          ` ${size(f.size)}`,
        ),
      ),
    );
    const h = l.header;
    const dev = h.roles.developer;
    const row = (k: string, v: Child) =>
      el('tr', {}, el('th', {}, k), el('td', {}, v));
    header.replaceChildren(
      el(
        'table',
        { class: 'log-run' },
        row(
          'Run',
          `${l.id} · round ${String(h.round)} of ${String(h.rounds)} · ${h.phase}`,
        ),
        row(
          'Started',
          h.startedAt ? new Date(h.startedAt).toLocaleString() : 'unknown',
        ),
        row(
          'People',
          h.people.map((p) => `${p.name} (${p.leaning})`).join(', '),
        ),
        row(
          'Layout',
          `${h.layout.kind}${h.layout.seed !== undefined ? `, seed ${String(h.layout.seed)}` : ''}`,
        ),
        row('Goal', h.goal),
        row('Decision agents', provider(h.roles.decision)),
        row('World Agent', provider(h.roles.world)),
        row(
          'Developer',
          `${dev.mode === 'built-in' ? `built-in on ${provider(dev.provider)}` : `${dev.mode} CLI${dev.model ? `, ${dev.model}` : ''}`}; ${String(dev.turns)} replies, ${String(dev.validations)} validations, ${String(dev.minutes)} min per handoff`,
        ),
      ),
      el(
        'table',
        { class: 'log-usage' },
        el(
          'tr',
          {},
          ...['Role', 'Calls', 'Tokens in', 'Tokens out'].map((x) =>
            el('th', {}, x),
          ),
        ),
        ...(['decision', 'world', 'developer'] as const).map((role) =>
          el(
            'tr',
            { 'data-role': role },
            el('td', {}, role),
            el('td', {}, String(h.usage[role].calls)),
            el('td', {}, h.usage[role].input.toLocaleString('en-US')),
            el('td', {}, h.usage[role].output.toLocaleString('en-US')),
          ),
        ),
      ),
    );
  }

  function fillSelect(
    select: HTMLSelectElement,
    all: string,
    list: [string, string][],
  ): void {
    const value = select.value;
    select.replaceChildren(
      el('option', { value: '' }, all),
      ...list.map(([v, label]) => el('option', { value: v }, label)),
    );
    select.value = list.some(([v]) => v === value) ? value : '';
  }
  function drawRounds(): void {
    const rounds = [
      ...pending,
      ...[...finals.values()].sort((a, b) => b.round - a.round),
    ];
    const person = personFilter.value,
      type = typeFilter.value;
    const key = JSON.stringify([
      rounds.map((r) => [
        r.round,
        r.pending ?? false,
        r.people.map((p) => p.decision?.attempts.length ?? 0),
      ]),
      person,
      type,
      logs?.header.phase,
    ]);
    if (key === shownRounds) return;
    shownRounds = key;
    roundsList.replaceChildren(
      ...rounds.map((r) => {
        const people = r.people
          .filter((p) => !person || p.actor === person)
          .map((p) => ({
            p,
            events: p.events.filter((e) => !type || e.type === type),
          }))
          // With an event type chosen, only the people with such events.
          .filter(({ events }) => !type || events.length > 0);
        // The world's own events belong to no person: shown when everyone is.
        const world = person
          ? []
          : r.world.filter((e) => !type || e.type === type);
        return el(
          'article',
          {
            class: `log-round${r.pending ? ' pending' : ''}`,
            'data-round': String(r.round),
          },
          el(
            'h4',
            {},
            r.pending
              ? logs?.header.phase.startsWith('stopped')
                ? `Round ${String(r.round)}: decided, not run (the run stopped first)`
                : `Round ${String(r.round)}: deciding…`
              : el(
                  'button',
                  {
                    type: 'button',
                    class: 'show-round',
                    title: 'Show this round on the map',
                  },
                  `Round ${String(r.round)}`,
                ),
          ),
          ...people.map(({ p, events }) => personBlock(p, events)),
          ...(world.length
            ? [
                el(
                  'div',
                  { class: 'log-person', 'data-actor': '' },
                  el('h5', {}, 'World'),
                  el('ul', { class: 'log-events' }, ...world.map(eventLine)),
                ),
              ]
            : []),
          ...(r.reviews.length && !person
            ? [
                el(
                  'p',
                  { class: 'log-reviews' },
                  `World Agent: ${r.reviews.map((v) => `${names(v.actor)} → ${v.decision}${v.ability ? ` (${v.ability})` : ''}`).join('; ')}`,
                ),
              ]
            : []),
        );
      }),
    );
    for (const b of roundsList.querySelectorAll<HTMLButtonElement>(
      '.show-round',
    ))
      b.addEventListener('click', () => {
        options.showRound(
          Number(b.closest<HTMLElement>('[data-round]')?.dataset.round),
        );
      });
  }
  function eventLine(e: LogEvent): HTMLLIElement {
    return el(
      'li',
      { class: e.success ? '' : 'failed', 'data-type': e.type },
      el('span', { class: 'event-type' }, e.type),
      ` ${e.words && !e.text.includes(e.words) ? `${e.text} “${e.words}”` : e.text}${e.success ? '' : ' (failed)'}`,
    );
  }
  function personBlock(p: PersonLog, events: LogEvent[]): HTMLElement {
    const d = p.decision;
    return el(
      'div',
      { class: 'log-person', 'data-actor': p.actor },
      el('h5', {}, p.name),
      ...(d
        ? [
            el(
              'div',
              { class: 'log-decision' },
              el(
                'p',
                {},
                el('strong', {}, 'Decided: '),
                d.intention ??
                  (d.errors.length ? 'no valid plan' : 'still deciding'),
                d.queries
                  ? ` (after ${String(d.queries)} look-up${d.queries > 1 ? 's' : ''})`
                  : '',
              ),
              ...(d.steps.length
                ? [
                    el(
                      'ol',
                      { class: 'log-steps' },
                      ...d.steps.map((s) => el('li', {}, s)),
                    ),
                  ]
                : []),
              ...d.errors.map((e) =>
                el('p', { class: 'failed' }, `Rejected reply: ${e}`),
              ),
            ),
          ]
        : p.following
          ? [
              el(
                'p',
                { class: 'log-following' },
                el('strong', {}, 'Follows: '),
                p.following,
              ),
            ]
          : []),
      ...(p.action ? [el('p', {}, el('strong', {}, 'Did: '), p.action)] : []),
      ...p.said.map((w) =>
        el('p', { class: 'log-said' }, el('strong', {}, 'Said: '), `“${w}”`),
      ),
      ...(p.move
        ? [
            el(
              'p',
              { class: 'log-move' },
              el('strong', {}, 'Moved: '),
              `${at(p.move.from)} → ${at(p.move.to)}, ${p.move.distance.toFixed(2)} units`,
            ),
          ]
        : []),
      ...p.failures.map((f) =>
        el('p', { class: 'failed' }, el('strong', {}, 'Failed: '), f),
      ),
      ...(events.length
        ? [el('ul', { class: 'log-events' }, ...events.map(eventLine))]
        : []),
    );
  }

  function drawCalls(l: RunLogs): void {
    const key = JSON.stringify(l.calls.map((c) => [c.index, c.outcome]));
    if (key === shownCalls) return;
    shownCalls = key;
    callsBody.replaceChildren(
      ...l.calls.map((c) => {
        const tr = el(
          'tr',
          {
            class: `call ${c.outcome.replace(' ', '-')}`,
            'data-index': String(c.index),
            ...(c.index >= 0
              ? {
                  tabindex: '0',
                  role: 'button',
                  title: 'Show the request and the reply',
                }
              : {}),
          },
          el('td', { class: 'nowrap' }, clock(c.at)),
          el('td', {}, `${c.role} · ${c.model}`),
          el(
            'td',
            {},
            `${names(c.actor)}${c.round ? `, round ${String(c.round)}` : ''}`,
          ),
          el(
            'td',
            {},
            c.outcome === 'in flight'
              ? c.ahead
                ? 'sent ahead'
                : 'waiting'
              : seconds(c.latencyMs),
          ),
          el(
            'td',
            {},
            c.tokens
              ? `${c.tokens.input.toLocaleString('en-US')} / ${c.tokens.output.toLocaleString('en-US')}`
              : '',
          ),
          el('td', { class: 'outcome' }, c.outcome),
        );
        if (c.index >= 0) {
          const open = () => {
            void showCall(c.index);
          };
          tr.addEventListener('click', open);
          tr.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              open();
            }
          });
        }
        return tr;
      }),
    );
  }
  async function showCall(index: number): Promise<void> {
    if (!run) return;
    openCall = index;
    const response = await fetch(`/api/runs/${run}/calls/${String(index)}`);
    const d = (await response.json()) as {
      row?: string;
      request?: string;
      response?: string;
      error?: string;
    };
    if (openCall !== index) return;
    callDetail.hidden = false;
    callDetail.replaceChildren(
      el(
        'div',
        { class: 'call-detail-head' },
        el(
          'strong',
          {},
          `Call ${String(index + 1)}: ${d.row ?? d.error ?? ''}`,
        ),
        Object.assign(el('button', { type: 'button' }, 'Close'), {
          onclick: () => {
            callDetail.hidden = true;
            openCall = null;
          },
        }),
      ),
      el('h4', {}, 'Request'),
      el('pre', { class: 'call-request' }, d.request ?? ''),
      el('h4', {}, 'Response'),
      el('pre', { class: 'call-response' }, d.response ?? ''),
    );
  }

  function drawCards(l: RunLogs): void {
    const key = JSON.stringify(l.requests);
    if (key === shownCards) return;
    shownCards = key;
    cardsEmpty.hidden = l.requests.length > 0;
    cards.replaceChildren(
      ...l.requests.map((c) => {
        const req = Object.entries(c.request).filter(([k]) => k !== 'name');
        const dev = c.development;
        return el(
          'article',
          {
            class: `request-card ${c.outcome.split(' ')[0] ?? ''}`,
            'data-request': c.key,
          },
          el(
            'h4',
            {},
            `${names(c.actor)}, round ${String(c.round)}: “${c.name || 'a capability'}”`,
          ),
          el(
            'p',
            { class: 'card-outcome' },
            OUTCOMES[c.outcome] ?? c.outcome,
            c.ability ? ` · ${c.ability}` : '',
          ),
          el(
            'details',
            { class: 'card-request' },
            el('summary', {}, 'Request'),
            el(
              'dl',
              {},
              ...req.flatMap(([k, v]) => [
                el('dt', {}, k),
                el('dd', {}, typeof v === 'string' ? v : JSON.stringify(v)),
              ]),
            ),
          ),
          ...(c.review
            ? [
                el(
                  'div',
                  { class: 'card-review' },
                  el(
                    'p',
                    {},
                    el('strong', {}, 'World Agent review: '),
                    `${c.review.decision}${c.review.ability ? ` (${c.review.ability})` : ''}. ${c.review.reason}`,
                  ),
                  ...(c.review.specification
                    ? [
                        el(
                          'p',
                          {},
                          el('strong', {}, 'Specification: '),
                          c.review.specification,
                        ),
                      ]
                    : []),
                ),
              ]
            : [
                el(
                  'p',
                  { class: 'card-review' },
                  'Waiting for the World Agent’s review.',
                ),
              ]),
          ...(dev
            ? [
                el(
                  'div',
                  { class: 'card-development' },
                  el(
                    'p',
                    {},
                    el('strong', {}, `Developer (${dev.attempt}): `),
                    `${String(dev.turns.length)} replies, ${String(dev.validations.length)} validations`,
                  ),
                  el(
                    'ol',
                    { class: 'card-turns' },
                    ...dev.turns.map((t) =>
                      el(
                        'li',
                        {},
                        `${clock(t.at)} ${t.notes}${t.tools.length ? ` [${t.tools.join('; ')}]` : ''}`,
                      ),
                    ),
                  ),
                  ...dev.validations.map((v) =>
                    el(
                      'details',
                      {
                        class: `card-validation ${v.passed ? 'passed' : 'failed'}`,
                      },
                      el(
                        'summary',
                        {},
                        `${v.passed ? 'Validation passed' : 'Validation failed'} (${v.file})`,
                      ),
                      el('pre', {}, v.text),
                    ),
                  ),
                  ...(dev.result
                    ? [
                        el(
                          'p',
                          { class: 'card-result' },
                          el('strong', {}, 'Outcome: '),
                          `${dev.result.status}${dev.result.package ? ` ${dev.result.package}` : ''}. ${dev.result.reason}`,
                        ),
                        ...(dev.result.review
                          ? [
                              el(
                                'p',
                                {},
                                el('strong', {}, 'Developer’s note: '),
                                dev.result.review,
                              ),
                            ]
                          : []),
                      ]
                    : [
                        el(
                          'p',
                          { class: 'card-result' },
                          'The developer is still working.',
                        ),
                      ]),
                ),
              ]
            : []),
          ...(c.outcome === 'registered' || c.outcome === 'reused'
            ? [
                el(
                  'p',
                  { class: 'card-after' },
                  c.learned
                    ? `Learned by ${names(c.learned.actor)} in round ${String(c.learned.round)}. `
                    : 'Not learned yet. ',
                  c.tried
                    ? `Tried by ${names(c.tried.actor)} in round ${String(c.tried.round)}; it failed: ${c.tried.text} `
                    : '',
                  c.used
                    ? `Used by ${names(c.used.actor)} in round ${String(c.used.round)}.`
                    : 'Not used successfully yet.',
                ),
              ]
            : []),
        );
      }),
    );
  }

  /** Fetch what is new and draw it. */
  async function update(): Promise<void> {
    if (!run) return;
    const after = finals.size ? Math.max(...finals.keys()) : 0;
    const response = await fetch(
      `/api/runs/${run}/logs?after=${String(after)}`,
    );
    if (!response.ok) return;
    const l = (await response.json()) as RunLogs;
    if (l.id !== run) return;
    logs = l;
    pending = l.rounds.filter((r) => r.pending);
    for (const r of l.rounds.filter((x) => !x.pending)) finals.set(r.round, r);
    fillSelect(
      personFilter,
      'Everyone',
      l.header.people.map((p) => [p.id, p.name]),
    );
    const types = new Set(
      [...typeFilter.options].map((o) => o.value).filter(Boolean),
    );
    for (const t of l.eventTypes) types.add(t);
    fillSelect(
      typeFilter,
      'All events',
      [...types].sort().map((t) => [t, t]),
    );
    drawHeader(l);
    drawRounds();
    drawCalls(l);
    drawCards(l);
  }
  personFilter.addEventListener('change', drawRounds);
  typeFilter.addEventListener('change', drawRounds);
  return {
    root,
    update,
    /** Watch another run: start over. */
    setRun(id: string | null): void {
      if (id === run) return;
      run = id;
      logs = null;
      finals.clear();
      pending = [];
      shownRounds = shownCalls = shownCards = shownHeader = '';
      openCall = null;
      callDetail.hidden = true;
      roundsList.replaceChildren();
      callsBody.replaceChildren();
      cards.replaceChildren();
    },
  };
}
