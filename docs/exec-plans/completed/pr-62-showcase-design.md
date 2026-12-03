# PR-62: showcase run design, configuration, resume safety and dry run

## Requirement summary

The user asked for one showcase run of 24–48 hours that applies what the earlier runs taught,
plus presentation material from it, and that survives any interruption. This first PR makes
no model call. It fixes the design and the hard budget, adds the configuration and the world
and harness rules the run needs, makes the run resumable from any interruption, and confirms
everything with a stub dry run. The run starts under the supervisor once this PR merges.

## Requirements

- R1: A cost model from the ledgers and timings of ex25, ex26 and culture v2 with its
  extension: wall time per round, calls and tokens per actor-round, development handoff time.
  It chooses the agent and round counts, the expected calls and tokens, a hard budget of the
  model plus 20%, and shows the separate replay cap. It is written in
  [showcase-design.md](../../presentation/showcase-design.md) before the first call.
- R2: Configuration `long-culture-v2-showcase`:
  - the culture v2 open goal with each person's leaning and the culture sentence, with no new
    agent-visible text;
  - the symbol layer, private memory and the heard list of 6;
  - mixed leanings in every group, each leaning at least once;
  - the ADR 0026 long-context settings;
  - World Agent development under the unattended rule;
  - the 18 baseline interfaces only.
- R3: Heterogeneous starts, as positions only:
  - a meadow cluster of 4 with abundant food;
  - a pair with moderate food, farther away;
  - one solitary person, far but reachable;
  - 3 people in a cold, food-poor area whose nearest abundant land lies toward the meadow;
  - two arrivals at about 35% and 60%, between settlements.

  The spacing follows the D report and is confirmed on the actual map and pathing. Local cold
  is a deterministic world rule with tests.

- R4: The global cold season starts at about 30% of the planned rounds and is at full strength
  by about 50%; the cold area is under pressure from round 0.
- R5: A long plan is cut short for:
  - a person coming into view;
  - a heard event;
  - satiety below a threshold;
  - an injury;
  - body temperature leaving the safe band.

  Missing triggers become a deterministic harness rule, not prompt text, with tests.

- R6: Resume safety:
  - durable writes (temporary file, flush, atomic rename);
  - checkpoints every 20 rounds with content hashes, and an append-only round journal;
  - a call cache keyed by run, round, actor and attempt;
  - resumable development handoffs with rollback of half-registered packages;
  - one resume command with checkpoint fallback;
  - a detached supervisor under `caffeinate` with backoff and the stop conditions;
  - network-loss retries within the overload rule;
  - `RESUME.md`, with the run pinned to its own worktree and start commit;
  - SIGKILL tests at four points and a corrupt-checkpoint test, each ending byte-identical to
    an uninterrupted stub run.
- R7: A stub dry run of about 50 rounds or more confirms:
  - spawns, distances and paths;
  - resource levels and season timing;
  - replan triggers;
  - checkpoint, resume and supervisor restart.

  A start-layout map image is rendered for the slides.

- R8: The design doc lists the observation questions a–f.

## Scope and exclusions

- No model call, no archive change, no change to the transport layer or to any earlier run's
  behaviour: every new rule is gated by `longDevelopment.showcase` or the new tag.
- The run itself, stage archives and presentation material follow in later PRs.

## Acceptance criteria

- `pnpm validate` passes, including the new scenario and resume tests.
- The prompt test shows byte-identical instructions to culture v2 for every person.
- The four SIGKILL points and the corrupt checkpoint each end byte-identical to the
  uninterrupted stub run.
- The dry run report and the layout image are committed.

## Results

- R1: [showcase-design.md](../../presentation/showcase-design.md), "Size and cost model":
  - size: ten agents, 300 rounds and two arrivals (3,315 actor-rounds);
  - expected: 1,142 calls and 10.47M tokens;
  - hard budget: 1,375 calls (1,260 ordinary, 115 World Agent) and 12.6M tokens;
  - expected wall time: 18–24 hours.
- R2: `apps/simulator/src/long-showcase.ts` and `long-scenario.ts`. The prompt test is in
  `apps/simulator/test/long-culture-showcase.test.ts`.
- R3: the layout and its walked routes are in the design doc; `scripts/long-showcase-layout.ts`
  writes `docs/presentation/showcase-layout.{json,svg,png}`. Local cold is in
  `packages/world-core/src/long-showcase-climate.ts`; scarcity uses placement alone.
- R4: the pressure schedule (90, 150, recovery after 700) and a late-summer start (time 375).
- R5: injury, temperature and satiety 8 already existed. Words, sight after 20 rounds and
  satiety 25 are added in `packages/world-core/src/long-showcase.ts`, for plans at least 3
  rounds old, with the existing reasons.
- R6: `scripts/long-showcase*.ts`, durable writes in `scripts/continuous-store.ts` and the call
  cache in `apps/simulator/src/continuous-run.ts`. Tests: `scripts/long-showcase.test.ts`.
- R7: [showcase-dry-run.json](../../presentation/showcase-dry-run.json).
- R8: the design doc, "Observation questions".

## Limitations

- The cost model extrapolates from runs with six to eight people. Twelve people in sight of
  each other may raise the tokens per call.
- Development handoffs dominate the wall time, and their number is not known in advance; the
  deadline bounds them.
- The dry run's behaviour is the stub's. Its contact times say nothing about what the model's
  people will do.
