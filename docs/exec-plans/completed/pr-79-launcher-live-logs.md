# PR-79: launcher with every feature, live logs and a short live preset

## Requirement summary

The user will start a new launcher run on stage, let it go for 1–3 rounds and open the same
run's logs while it is still running. The launcher keeps every feature: running a world, agent
actions, capability requests, the World Agent's review and developer handoffs that write,
validate and register code. Nothing is removed for the demo. The work comes in small PRs:

1. a default port that browsers and Node's `fetch` accept;
2. faster rounds and a readable wait: the independent decision calls of a round run in
   parallel, a short live preset, a "thinking…" marker and smooth movement;
3. a live log view of the current run, read from its saved files, with downloads;
4. real checks: the live preset twice and one verification run that grows a capability.

The ChatGPT credential file is never read; archives are immutable; refused tool calls are
recorded and skipped.

## Requirements

- R1: The default port of `pnpm world` is 4280, which is not on the Fetch standard's list of
  blocked ports (4190 is, so Node's `fetch` refused it). `--port` stays. `docs/try.md` and the
  terminal's usage hint name the new default.
- R2: In a launcher run, the decision calls of one round that do not depend on each other are
  sent in parallel: when the controller asks for one person's decision, the worker also sends the
  other people's requests of that round (the same requests the controller will build, including
  their query-batch follow-ups) and answers the controller from them. The controller, its order,
  the archive and resume stay as they are: for the same replies, a run gives the same archive
  files with and without parallel calls.
- R3: A preset `docs/try-configs/live.json`: 4 people close together, 3 rounds, ChatGPT sign-in
  for every role, the built-in developer enabled (every feature on). Targets: the first movement
  shows within about 20 s of Start and each round takes about 30 s or less.
- R4: While a call is in flight, a "thinking…" marker over each person whose call it is; people
  move smoothly between two live snapshots; speech bubbles keep their verbatim words.
- R5: A **Logs** tab beside the map shows the current run and updates after every round without
  a reload; any saved run can be selected. The page states that every run is saved
  automatically under `runs/<id>/`.
- R6: The log view shows (a) a run header: roles, providers, models, goal, people and layout
  (never a key), the start time, the current round, and calls and tokens per role; (b) per round
  and person, newest round first: the decision (intention, plan steps and words said, verbatim)
  and the resulting events (movement from → to, actions, failures), with filters by person and
  event type, and a click on a round shows that round on the map; (c) the model calls as they
  happen: role, model, latency, tokens and invalid, repaired or failed, where a row opens the
  request and the response with keys and session strings redacted; (d) one card per capability
  request that updates live: the request, the World Agent's review, the developer's progress and
  validation output, and the outcome.
- R7: Downloads: the run folder as a `.zip` and any single log file, redacted.
- R8: Everything in the log view is read from the run's saved files, so a reload shows the same
  logs.
- R9: Tests of the log view on a fixture run made by the launcher's own pipeline with fake
  providers, containing movement, speech, a capability request, a registered package, a rejected
  handoff and a repaired call; a reload shows the same logs; no secret string appears in any view
  or download.
- R10: Real checks on ChatGPT sign-in: the live preset twice, with the time to the first
  movement and the time per round; one verification run for every role (about 6 people, at most
  60 rounds and 400 calls) until the first package registers, stopped 5 rounds later, whose
  chain (request → review → developer → validation → registered → learned or used) is visible in
  the log view, with its package's code read for a real-or-hollow verdict, or, if nothing
  registers, the reason.

## Scope and exclusions

- PR #79: R1 and this plan. Then one PR for R2–R4, one for R5–R9 and one recording R10.
- No change to the world core, prompts, parsers or any archive. Parallel calls live in the
  launcher's worker; the experiments' controller is not changed.
- Launcher runs are local (`runs/` is git-ignored) and are not numbered experiments.

## Acceptance criteria

- R1: a test that the default port is not blocked by Node's `fetch` (while 4190 is).
- R2: a test that runs one launcher world with a deterministic fake provider with and without
  parallel calls and compares every archive file, and a test that the calls of a round overlap.
- R3–R4: the preset passes the launcher's checks; a browser test of the marker and the movement.
- R5–R9: unit tests of the log builder, the downloads and redaction on the fixture run; a browser
  test of the Logs tab (live update, filters, a round on the map, a call's request and response,
  the request cards, downloads, a reload).
- R10: real runs reported with their ids, timings and the package verdict.
- `pnpm validate` passes for every PR.

## Progress

- R1 (PR #79): the default port is 4280 (`DEFAULT_PORT` in `scripts/world-server.ts`); the usage
  hint names it, `docs/try.md` uses it, and a test checks that Node's `fetch` sends to it while
  it refuses 4190.
- R2–R4 (PR #80): `parallelDecisions` in the simulator sends the other people's requests of a
  round (and their query follow-ups) when the controller asks for the first, from a copy of the
  round-start world, and answers the controller by request digest; the controller is unchanged
  ([ADR-0043](../../decisions/0043-parallel-decision-calls.md)). Two findings while testing: an
  input field that is undefined in memory is absent from the archived JSON, so the digest is
  taken of the JSON form; and requests sent ahead all passed the budget gate before any was
  logged, so a budget of 2 spent 3 calls; the controller's own request now goes first and a
  request is sent ahead only while the budget minus the calls in flight has room. A third, from
  the stop-and-resume test: Stop ended a round before its next request, losing a reply sent
  ahead that resume then paid for again (73 calls for 72 answers); the launcher's Stop now takes
  effect at the round boundary. The worker
  writes the requests in flight to `live.json`; the page shows "thinking…" beside those people
  (flipped to the left near the map's edge) and for the World Agent and the developer, and
  people glide for 1.2 s between snapshots (not with reduced motion). `docs/try-configs/live.json`
  is the short live preset.
- R5–R9 (PR #81): `scripts/world-logs.ts` builds the log view of a run from its saved files
  only: rounds from the journal (start points from the round before or the initial world),
  decisions from the archived call records, calls from the provider ledger joined to the records
  by request digest plus the requests in flight from `live.json` (none once the worker has
  exited after it), and request cards from the review lines, the waiting barrier and the
  development folders. The server adds `/api/runs/<id>/logs`, `/calls/<n>`, `/rounds/<n>`,
  `/files/<path>` (only files the folder lists) and `/zip`; every answer is redacted. The page's
  **Logs** tab follows the watched run. The fixture run (`scripts/world-logs-fixture.ts`) is made
  by the launcher with fake models in about 10 s. Two findings on the verification run: a review
  reason is kept to 600 characters, so a long one lost the sentence that marks a registration and
  the page called the registered package "reused" (and a developer's rejected handoff "rejected");
  both now come from the handoff's result, and new review lines carry a `registered` flag. And a
  stopped run still showed a call in flight from its last snapshot.
- Real timing of `live.json` on 2026-12-08 (R10, two runs, ChatGPT sign-in, `gpt-6.1-sol`):
  `20261208T022811Z` first movement at 41.4 s, then rounds 2 and 3 after 0.2 s each;
  `20261208T022917Z` first movement at 38.9 s, then 0.8 s and 0.7 s. Each run made 12 decision
  calls, all valid, with up to 4 in flight at once. Each person sent two query batches (4–9 s
  each) and then a plan of 700–900 output tokens (18–23 s), so round 1 lasts as long as the
  slowest person's three calls (38 s) plus the worker's start (2–5 s). The same calls one at a
  time took 123 s in total. The target of about 20 s to the first movement is not met with this
  model and these requests; rounds after the first meet the target of 30 s or less.
- Verification run (R10) `20261208T023311Z` on 2026-12-08: 6 people (Lin, Moss, Sol, Kai, Wren,
  Ivo) on the ring, every role on ChatGPT sign-in (`gpt-6.1-sol`), the built-in developer with 12
  replies, 4 validations and 20 minutes, budgets 300, 40 and 60 calls. Stopped after round 16,
  five rounds after the first registration, with 73 calls (43 decision, 6 World Agent, 24
  developer), all valid. The chain, as the Logs tab shows it: in round 11 Wren requested
  "Cultivate meadow roots" (a renewable root crop); the World Agent asked for a general
  "Propagate and cultivate plants" operation; the developer (`development-1`) worked for about 5
  minutes, 12 replies, failed two validations and passed the third; `propagation-cultivation@1`
  was registered at the round-11 boundary; Wren studied it in rounds 11 and 12 and mastered it in
  round 13; in round 14 Wren tried to plant a root and failed ("Occupied plot or obstructed hand
  work": the meadow-root plant stood within reach). In round 15 Sol requested "Arrange found
  materials"; its handoff (`development-2`) failed all 4 validations and was rejected.
- Verdict on `propagation-cultivation@1`: real but reduced, not hollow. Planting is implemented
  with real checks and costs: the person must stand within 0.65 of a point on ordinary,
  non-waterlogged soil clear of other objects, own a whole plain root or tuber and have energy; two
  rounds of work at one energy each reserve the root, then move one unit out of the person's stock
  into a new persistent plot object that ages every round, with cancel and death releasing the
  reservation. Cultivation is not: tending always fails, nothing sprouts, grows or can be
  harvested, so the requested renewable crop does not exist; the package's REVIEW says so
  ("a reduced passive material trial, not a living crop", since the world has no viability or
  growth rules for harvested roots). Planting therefore only costs a root and two energy.
- Not met: the first movement of `live.json` comes after about 40 s, not 20 s. Meeting it would
  need fewer query batches or a shorter plan, which changes what the model is asked; that is left
  to the user. Rounds after the first meet the target.
- Pull requests: #79 (R1), #80 (R2–R4 and the round-boundary stop), #81 (R5–R9) and this record
  of R10.
