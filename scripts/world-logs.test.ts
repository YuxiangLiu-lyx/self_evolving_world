import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RunLogs } from './world-logs.js';
import { runFiles, runLogs } from './world-logs.js';
import {
  FIXTURE_ABILITY,
  FIXTURE_KEYS,
  FIXTURE_REQUESTS,
  FIXTURE_WORDS,
  PLANTED,
  SECRETS,
  fixtureConfig,
  fixtureDeveloperFetch,
  fixtureModels,
  plantSecrets,
} from './world-logs-fixture.js';
import { Launcher } from './world-server.js';

// The fixture run starts a worker and validates two packages.
vi.setConfig({ testTimeout: 900_000, hookTimeout: 900_000 });

// A temporary repository root whose runs/ is the test's own; the code is the real one (links).
mkdirSync(resolve('validation-results'), { recursive: true });
const root = mkdtempSync(resolve('validation-results', 'world-logs-tests-'));
for (const name of [
  'node_modules',
  'scripts',
  'apps',
  'packages',
  'tsconfig.json',
  'tsconfig.base.json',
  'package.json',
])
  symlinkSync(resolve(name), resolve(root, name));
afterAll(() => {
  if (!process.env.SEW_KEEP_TEST_RUNS)
    rmSync(root, { recursive: true, force: true });
});

function launcher(): Launcher {
  writeFileSync(resolve(root, 'session.json'), '{}');
  const l = new Launcher({
    root,
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    chatgptToken: () => Promise.resolve(FIXTURE_KEYS.developer),
    fetch: fixtureDeveloperFetch,
    sessionPath: resolve(root, 'session.json'),
    restartDelayMs: 200,
  });
  l.setKey('decision', FIXTURE_KEYS.decision);
  l.setKey('world', FIXTURE_KEYS.world);
  return l;
}
/** The entries of a zip written by the launcher (sizes in the local headers, deflated). */
function unzip(zip: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let at = 0;
  while (zip.readUInt32LE(at) === 0x04034b50) {
    const method = zip.readUInt16LE(at + 8);
    const packed = zip.readUInt32LE(at + 18);
    const size = zip.readUInt32LE(at + 22);
    const nameLength = zip.readUInt16LE(at + 26);
    const extra = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 30, at + 30 + nameLength);
    const start = at + 30 + nameLength + extra;
    const data = zip.subarray(start, start + packed);
    const body = method === 8 ? inflateRawSync(data) : data;
    expect(body.length, name).toBe(size);
    out.set(name, body.toString('utf8'));
    at = start + packed;
  }
  expect(zip.readUInt32LE(at)).toBe(0x02014b50);
  return out;
}

let l: Launcher, id: string, dir: string, logs: RunLogs;
beforeAll(async () => {
  const models = await fixtureModels();
  l = launcher();
  try {
    id = l.start(fixtureConfig(models.decision.url, models.world.url));
    while (!['complete', 'failed', 'stopped'].includes(l.active?.state ?? ''))
      await new Promise((done) => setTimeout(done, 200));
  } finally {
    l.active?.worker?.kill('SIGKILL');
    await models.close();
  }
  expect(l.active?.state).toBe('complete');
  dir = resolve(root, 'runs', id);
  plantSecrets(dir);
  logs = JSON.parse(l.logs(id)) as RunLogs;
});

describe('the live log view of a launcher run', () => {
  it('states where the run is saved and shows its settings, round and use per role, never a key', () => {
    expect(logs.id).toBe(id);
    expect(logs.folder).toBe(`runs/${id}/`);
    const h = logs.header;
    expect(h.people.map((p) => `${p.name}:${p.leaning}`)).toEqual([
      'Lin:freedom',
      'Moss:belonging',
      'Sol:beauty',
    ]);
    expect(h.layout).toEqual({ kind: 'ring' });
    expect(h.goal).toContain('healthy and safe');
    expect(h.roles.decision).toMatchObject({
      kind: 'openai-compatible',
      model: 'fake-decision',
    });
    expect(h.roles.world).toMatchObject({
      kind: 'anthropic',
      model: 'claude-fake-world',
    });
    expect(h.roles.developer).toMatchObject({
      mode: 'built-in',
      provider: { kind: 'chatgpt-signin', model: 'gpt-fake-developer' },
    });
    expect(h.startedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(h.round).toBe(6);
    expect(h.phase).toBe('complete');
    // Five decision replies plus one repair, two World Agent reviews, three developer replies.
    expect(h.usage.decision).toEqual({
      calls: 6,
      input: 5400,
      output: 360,
    });
    expect(h.usage.world.calls).toBe(2);
    expect(h.usage.developer.calls).toBe(3);
  });

  it('shows each round newest first: decisions verbatim, then movement, words, actions and failures', () => {
    expect(logs.rounds.map((r) => r.round)).toEqual([6, 5, 4, 3, 2, 1]);
    const round = (n: number) => logs.rounds.find((r) => r.round === n);
    const person = (n: number, actor: string) =>
      round(n)?.people.find((p) => p.actor === actor);
    // Lin decided in round 1: intention, steps and words verbatim.
    const lin = person(1, 'lin');
    expect(lin?.decision).toMatchObject({
      intention: 'Ask for a counting capability, then rest.',
      words: [FIXTURE_WORDS.lin],
      errors: [],
    });
    expect(lin?.decision?.steps[0]).toBe(`tell: “${FIXTURE_WORDS.lin}”`);
    expect(lin?.decision?.steps[2]).toBe('wait × 200');
    expect(lin?.said).toEqual([FIXTURE_WORDS.lin]);
    expect(lin?.events.map((e) => e.type)).toContain('told');
    // Moss walks: from the start point 0.8 units per round, from → to.
    const moss = person(1, 'moss');
    expect(moss?.move?.distance).toBeCloseTo(0.8, 5);
    const start = JSON.parse(
      readFileSync(resolve(dir, 'experiment/ex1/initial.json'), 'utf8'),
    ) as { actors: { id: string; position: { x: number; y: number } }[] };
    expect(moss?.move?.from).toEqual(
      start.actors.find((a) => a.id === 'moss')?.position,
    );
    expect(person(2, 'moss')?.move?.from).toEqual(moss?.move?.to);
    expect(moss?.action).toMatch(/^navigate \(x [\d.]+, y [\d.]+\)$/);
    // In round 2 Moss follows the plan of round 1 without a new decision.
    expect(person(2, 'moss')?.decision).toBeNull();
    expect(person(2, 'moss')?.following).toBe(
      'Walk east for a while. (step 1 of 2)',
    );
    // Sol's first reply was invalid; the repair gave the plan the log shows.
    expect(person(1, 'sol')?.decision?.intention).toBe('Greet the others.');
    expect(person(1, 'sol')?.said).toEqual([FIXTURE_WORDS.sol]);
    // Lin's use of the new capability in round 4.
    expect(person(4, 'lin')?.events.map((e) => e.type)).toContain(
      'carried-items-counted',
    );
    expect(logs.eventTypes).toEqual(
      expect.arrayContaining(['moved', 'told', 'requested', 'mastered']),
    );
  });

  it('lists every model call with its outcome, the repaired call included, and opens its request and reply', () => {
    const outcomes = logs.calls.map((c) => `${c.role}:${c.outcome}`);
    expect(outcomes.filter((o) => o === 'decision:invalid')).toHaveLength(1);
    expect(outcomes.filter((o) => o === 'decision:repaired')).toHaveLength(1);
    expect(logs.calls.every((c) => c.outcome !== 'in flight')).toBe(true);
    // Newest first, numbered in ledger order.
    expect(logs.calls.map((c) => c.index)).toEqual(
      [...logs.calls.map((c) => c.index)].sort((a, b) => b - a),
    );
    const repaired = logs.calls.find((c) => c.outcome === 'repaired');
    expect(repaired).toMatchObject({
      role: 'decision',
      actor: 'sol',
      round: 1,
      model: 'fake-decision',
      provider: 'openai-compatible',
    });
    expect(repaired?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(repaired?.tokens).toEqual({ input: 900, output: 60 });
    const detail = JSON.parse(l.call(id, repaired?.index ?? -1)) as {
      row: string;
      request: string;
      response: string;
    };
    expect(detail.row).toContain('repair');
    expect(detail.request).toContain('Repair: the invalid reply');
    expect(detail.response).toContain('Greet the others.');
    const invalid = logs.calls.find((c) => c.outcome === 'invalid');
    const first = JSON.parse(l.call(id, invalid?.index ?? -1)) as {
      response: string;
    };
    expect(first.response).toContain('not valid JSON');
    // The developer's first turn carries the handoff brief; a later turn the results before it.
    const developers = logs.calls.filter((c) => c.role === 'developer');
    const later = JSON.parse(l.call(id, developers[0]?.index ?? -1)) as {
      request: string;
    };
    expect(later.request).toMatch(/^Turn 2 of development-2/);
    expect(later.request).toContain('Validation FAILED');
    const developer = developers.at(-1);
    const turn = JSON.parse(l.call(id, developer?.index ?? -1)) as {
      request: string;
      response: string;
    };
    expect(turn.request).toContain('The development handoff development-1');
    expect(turn.request).toContain(FIXTURE_REQUESTS.lin);
    expect(turn.response).toContain('"actions"');
  });

  it('follows each capability request: review, developer, validation, registration, learning and use', () => {
    const lin = logs.requests.find((c) => c.actor === 'lin');
    expect(lin).toMatchObject({
      round: 2,
      name: FIXTURE_REQUESTS.lin,
      outcome: 'registered',
      ability: FIXTURE_ABILITY,
      learned: { round: 3, actor: 'lin' },
      used: { round: 4, actor: 'lin' },
      tried: null,
    });
    expect(lin?.review).toMatchObject({
      decision: 'develop',
      specification: expect.stringContaining('Count every unit') as string,
    });
    expect(lin?.development?.validations).toEqual([
      expect.objectContaining({ passed: true }),
    ]);
    expect(lin?.development?.result).toMatchObject({
      status: 'registered',
      package: `${FIXTURE_ABILITY}@1`,
    });
    expect(lin?.development?.turns[0]?.tools).toEqual([
      'write_file work/package.ts',
      'write_file work/package.test.ts',
      'run_validation',
    ]);
    // Sol's request: developed, the package does not type-check, the handoff ends rejected.
    const sol = logs.requests.find((c) => c.actor === 'sol');
    expect(sol).toMatchObject({
      round: 3,
      name: FIXTURE_REQUESTS.sol,
      outcome: 'rejected (developer)',
      learned: null,
      used: null,
    });
    expect(sol?.development?.validations).toEqual([
      expect.objectContaining({ passed: false }),
    ]);
    expect(sol?.development?.validations[0]?.text).toMatch(/^Validation /);
    expect(sol?.development?.result?.status).toBe('rejected');
    // The launcher's own status agrees with the log.
    expect(l.status(id).requests.map((r) => `${r.actor}:${r.status}`)).toEqual(
      expect.arrayContaining(['lin:registered', 'sol:rejected (developer)']),
    );
  });

  it('reads only the saved files: another reader, or the rounds after one seen, give the same logs', () => {
    const again = l.logs(id);
    expect(again).toBe(JSON.stringify(logs));
    // A new launcher (a page reload after a restart) reads the same.
    expect(launcher().logs(id)).toBe(again);
    const later = JSON.parse(l.logs(id, 4)) as RunLogs;
    expect(later.rounds.map((r) => r.round)).toEqual([6, 5]);
    expect(later.calls).toEqual(logs.calls);
    expect(later.requests).toEqual(logs.requests);
    // The map shows a round as it ended: that round's saved world.
    const shown = JSON.parse(l.roundWorld(id, 2)) as {
      world: { tick: number; actors: { id: string; position: unknown }[] };
    };
    expect(shown.world.tick).toBe(2);
    expect(shown.world.actors.find((a) => a.id === 'moss')?.position).toEqual(
      logs.rounds
        .find((r) => r.round === 2)
        ?.people.find((p) => p.actor === 'moss')?.move?.to,
    );
  });

  it('shows calls in flight only while a worker runs the run, whatever its last snapshot says', () => {
    // A stale snapshot with a request in flight, newer than the worker's exit (as after a copy).
    const live = resolve(dir, 'state', 'live.json');
    const saved = readFileSync(live, 'utf8');
    try {
      writeFileSync(
        live,
        JSON.stringify({
          ...(JSON.parse(saved) as Record<string, unknown>),
          inFlight: [
            {
              digest: '0123456789abcdef',
              role: 'ordinary',
              actor: 'lin',
              round: 7,
              since: '2026-12-08T00:00:00.000Z',
              ahead: false,
            },
          ],
        }),
      );
      // No worker of this launcher runs it: nothing in flight, and the run is complete.
      const shown = JSON.parse(l.logs(id)) as RunLogs;
      expect(shown.calls.some((c) => c.outcome === 'in flight')).toBe(false);
      expect(shown.header.phase).toBe('complete');
      // While a worker runs it, the request in flight is shown.
      const going = runLogs(id, dir, 0, true);
      expect(going.calls[0]).toMatchObject({
        outcome: 'in flight',
        actor: 'lin',
        round: 7,
      });
    } finally {
      writeFileSync(live, saved);
    }
  });

  it('never shows or downloads a key or a session string, though the files hold them', () => {
    // The planted strings are really in the run's files.
    const raw = runFiles(dir)
      .map((f) => readFileSync(resolve(dir, f.path), 'utf8'))
      .join('\n');
    expect(raw).toContain(PLANTED.jwt);
    expect(raw).toContain(PLANTED.token);
    expect(raw).toContain(FIXTURE_KEYS.world);
    const shown: string[] = [l.logs(id), l.logs(id, 3)];
    for (const c of logs.calls) shown.push(l.call(id, c.index));
    for (let round = 0; round <= 6; round++)
      shown.push(l.roundWorld(id, round));
    for (const f of logs.files) {
      const got = l.file(id, f.path);
      expect(got.name).toBe(f.path.split('/').at(-1));
      shown.push(got.body.toString('utf8'));
    }
    const zipped = unzip(l.zip(id));
    expect([...zipped.keys()].sort()).toEqual(
      logs.files.map((f) => `${id}/${f.path}`).sort(),
    );
    shown.push(...zipped.values());
    for (const text of shown)
      for (const secret of SECRETS) expect(text).not.toContain(secret);
    // What was around them stays.
    const card = logs.requests.find((c) => c.actor === 'lin');
    expect(card?.development?.turns.at(-1)?.notes).toContain(
      '"access_token": "[REDACTED]"',
    );
    expect(logs.calls.find((c) => c.outcome === 'invalid')?.error).toContain(
      'Bearer [REDACTED]',
    );
    // A path outside the run folder is refused.
    expect(() => l.file(id, '../../package.json')).toThrow();
  });
});
