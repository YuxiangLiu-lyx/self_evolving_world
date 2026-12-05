# Showcase run: design

This document fixes the design of the showcase run before its first model call: size, cost
model and hard budget, configuration, layout, season, reaction triggers, resume safety, and
the questions the run is meant to describe. The plan is
[PR-62](../exec-plans/completed/pr-62-showcase-design.md); the decision is
[ADR-0032](../decisions/0032-showcase-run.md).

The run applies what the earlier runs taught:

- **D (ex26):** separated groups never met, because they started 111.6 units apart and nobody
  searched farther than about 12 units. Here, settlements are 18–30 units apart.
- **A (ex16 extension):** the planned cold barely started within the window. Here, the cold
  season starts at 30% of the planned rounds and is at full strength from 50% on.
- **Fix-log 9e:** hearing did not prompt a decision, so speech went unanswered. Here, words
  addressed to a person end an older plan.
- **Fix-log 13c:** three rejected plans stopped ex26. The stop rule stays (three consecutive
  rejected outputs), unchanged.
- **Interruptions:** a crash, sleep or lost connection must not end or corrupt the run.

## Size and cost model

### Measured costs

All four sources run under ADR 0026 with `exactRecordWidth`, `dedupeWholeReads` and the guidance
`['plan-horizon', 'general-capabilities']`. Actor-rounds (AR) count each living person in each
round. Tokens are measured usage, or the reservation where usage is unknown. Development times
exclude one overnight wait in ex16 (1,007 minutes), when the run waited for the user.

| Source           | Rounds  |    AR | Ordinary calls / AR | World calls / AR | Tokens / AR | Tokens / call | Seconds / call | Counted handoffs / AR | Handoff minutes (median / mean) |
| ---------------- | ------- | ----: | ------------------: | ---------------: | ----------: | ------------: | -------------: | --------------------: | ------------------------------- |
| ex16, culture v2 | 0–80    |   480 |               0.292 |            0.019 |       2,419 |         7,794 |           13.0 |                0.0063 | 36 / 31                         |
| ex16, extension  | 80–250  | 1,020 |               0.178 |            0.009 |       1,708 |         9,122 |           11.9 |                0.0029 | 31 / 20                         |
| ex25, 8 people   | 120–220 |   800 |               0.263 |            0.029 |       2,671 |         9,172 |           10.3 |                0.0063 | 43 / 45                         |
| ex26, villages   | 0–162   |   972 |               0.262 |            0.025 |       2,089 |         7,277 |           10.4 |                0.0082 | 47 / 43                         |
| Pooled           |         | 3,272 |               0.241 |            0.020 |       2,161 |         8,299 |           11.2 |                0.0058 |                                 |

Wall time per round without development is mostly call time: about 3.8 calls per round at
11.2 seconds, so about 43 seconds. The dry run computed 120 rounds of the world in
under a minute.

**Reactions.** The four new decision triggers (below) add decisions. Replayed over ex25, ex26
and ex16, they would have added 0.010–0.028 decisions per AR; each decision costs about 2.4
calls (queries and retries included), which is 8–23% more ordinary calls. The model uses +20%.

### Chosen size

Ten agents and 300 rounds, with two people who arrive during the run:

- ten people from round 0;
- Pell from round 105 (35%);
- Nia from round 180 (60%).

That is 10 × 300 + 195 + 120 = **3,315 AR**. Rounds a–d need at least about 250 rounds: the
groups need 37–80 rounds to walk to the meadow (measured below), the cold season reaches full
strength at round 150, and the second newcomer arrives at round 180. So 300 rounds leaves room
after the meeting. Ten agents fit the arithmetic, so the fallback to eight was not needed.

### Expected cost and hard budget

The crowded ex25 rates are used, because the showcase has more people in sight than ex26:

| Quantity          | Arithmetic                      |   Expected | Hard budget (+20%) |
| ----------------- | ------------------------------- | ---------: | -----------------: |
| Ordinary calls    | 3,315 × 0.263 × 1.2 (reactions) |      1,046 |              1,260 |
| World Agent calls | 3,315 × 0.029                   |         96 |                115 |
| All calls         |                                 |      1,142 |              1,375 |
| Tokens            | 1,142 × 9,172                   | 10,474,000 |         12,600,000 |

The run stops at the hard budget: `budgets.ordinary` 1,260, `budgets.world` 115 and
`longDevelopment.tokens` 12,600,000 in the configuration, and the same limits in the showcase
call ledger (`SHOWCASE_HARD`), which also counts dispatches that failed without a response.

### Expected wall time

| Part                     | Arithmetic                                      |     Hours |
| ------------------------ | ----------------------------------------------- | --------: |
| Calls                    | 1,142 × 11.2 s                                  |       3.6 |
| World computation        | 300 rounds × about 1 s                          |       0.1 |
| Development handoffs     | 19–27 handoffs (3,315 × 0.0058–0.0082) × 45 min |     14–20 |
| Stage seals and captures | 4 × about 10 min                                |       0.7 |
| **Total**                |                                                 | **18–24** |

The expected total is within the 36-hour target. A run of 36 hours allows about 42 handoffs of
45 minutes. More handoffs than that, or slower ones, end the run at the deadline instead.

**Deadline.** The run freezes no later than **2026-12-06 18:00 America/New_York**, whatever
round it has reached. Materials are due by 2026-12-08 18:00.

**Handoff budget.** The development handoff budget is 60. It is set high on purpose: when the
budget is spent, the controller pauses the whole world. The deadline, not this count, limits
development.

### The separate replay cap

The decision replays (R1–R3) are finished. Their ledger stands at 488 of 650 calls, so 162
calls remain under their own cap, for live demonstrations only. They run only while the
showcase is not using the transport, and they are not planned during the run. Both caps fit:
at most 1,375 + 162 calls.

### Cost per actor-round compared with ex15–ex16 (question f)

The baselines are ex15 (3,143 tokens per AR, rounds 0–70) and ex16 (2,062 tokens per AR,
rounds 0–400). The expected showcase rate is 10,474,000 / 3,315 = 3,160 tokens per AR. The
reported value will be the measured one.

## Configuration

The tag is `long-culture-v2-showcase` (`apps/simulator/src/long-showcase.ts`). It is the next
free experiment number, allocated by `pnpm experiment:showcase -- start`.

| Item                | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompt              | The culture v2 open goal, followed by "You tend to value LEANING." with the person's own leaning, and the culture sentence, exactly as in culture v2. A test shows that every person's instructions are byte-identical to those of the culture v2 person with the same leaning, and that the World Agent's are byte-identical too. No new text: every reaction reuses an existing decision reason, and no object id or name mentions a settlement or a role |
| Agent features      | The symbol layer (`name`, `mark`, `tell`, `invite`), private memory (`cares`, `views`) and the heard list of 6, all as in culture v2                                                                                                                                                                                                                                                                                                                        |
| Long context        | ADR 0026 with `exactRecordWidth` 6,000, `dedupeWholeReads`, guidance `['plan-horizon', 'general-capabilities']`, compaction, uncounted rejection recovery with the stop after 3, uncounted empty handoffs, the developed-interface size limit                                                                                                                                                                                                               |
| Development         | World Agent development on; each handoff follows the unattended rule "implement simplified real mechanisms when the spec is coherent"                                                                                                                                                                                                                                                                                                                       |
| Starting interfaces | The 18 baseline interfaces only. No capability grown in an earlier run is installed or searchable                                                                                                                                                                                                                                                                                                                                                           |
| Model               | `gpt-6.1-sol`, through the existing ChatGPT transport                                                                                                                                                                                                                                                                                                                                                                                                       |
| Seed                | 20261123 (the long seed)                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Windows             | 80, 160, 240 and 300; a stage archive is sealed at each                                                                                                                                                                                                                                                                                                                                                                                                     |

### People and leanings

Tendencies, leanings, starting food knowledge and authored mastery follow the culture v2
lists by index, so every leaning appears twice and every group of two or more holds different
leanings. Nobody's prompt mentions a role or a group.

| Person | Group                | Leaning   | Knows at the start |
| ------ | -------------------- | --------- | ------------------ |
| Lin    | Meadow               | freedom   | berries            |
| Moss   | Meadow               | belonging | roots              |
| Sol    | Meadow               | beauty    | berries and roots  |
| Kai    | Meadow               | fairness  | berries            |
| Wren   | Pair                 | mastery   | roots              |
| Ivo    | Pair                 | calm      | berries and roots  |
| Juno   | Solitary             | freedom   | berries            |
| Tarn   | Cold basin           | belonging | roots              |
| Edda   | Cold basin           | beauty    | berries and roots  |
| Rook   | Cold basin           | fairness  | berries            |
| Pell   | arrives at round 105 | mastery   | roots              |
| Nia    | arrives at round 180 | calm      | berries and roots  |

## Layout

![Start layout](showcase-layout.png)

The settlement map of the run, with trails over time and first-contact markers, is the
observatory's settlement map panel (`observatory.html?experiment=ex27#settlement-map`, drawn
from the verified replay through the shown round). For slides, [showcase-map.png](showcase-map.png)
shows rounds 0–80 (stage 1); `pnpm showcase:map` regenerates it from the latest archive.

The map is the ex13 world (48 × 36): forest in the west and south, a river with two fords,
grassland and the rocky north-east. Settlements are positions only.

| Settlement     | Centre                                     | Food at the start                                                                                            | Local conditions                                                              |
| -------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Meadow (4)     | (14, 15), the culture v2 clearing          | 8 berry bushes and 8 root patches, 12 units each, regrowing as the v2 commons (2,112 nutrition)              | none                                                                          |
| Pair (2)       | (31, 32), forest east of the river         | 2 bushes and 2 patches, 8 units each, regrowing four times slower (352 nutrition)                            | a boar and a wolf range nearby, as in ex13                                    |
| Solitary (1)   | (6, 32), forest beside the south-west cave | 1 bush and 1 patch, 8 units each (176 nutrition)                                                             | a cave 3.0 units away                                                         |
| Cold basin (3) | (40, 5), rocky ground                      | 1 bush and 1 patch, 3 units each (66 nutrition); every wild food plant within 13 units holds at most 2 units | 10 degrees colder within 7 units, fading to none at 13; a cave 5.8 units away |

- **Routes.** Eight small berry bushes stand along the routes from the cold basin, the pair and
  the solitary person toward the meadow, about 3.5–5 units apart. Each holds 3 units, except
  the three in the basin, which hold 2. Someone who follows food is led toward the others.
- **The rest of the world** is unchanged ex13 world: other wild food that nobody knows at the
  start, animals, caves, materials and the scheduled droughts and waterlogging.
- **Arrivals.** Pell arrives at (19, 22), between the meadow, the solitary person and the pair.
  Nia arrives at (31, 15), east of the north ford, between the meadow and the cold basin.

### Spacing (after the D report)

D's groups never met for two reasons:

- they started 111.6 units apart;
- each of their 430 searches named a radius of 2–12 around a point in their own neighborhood.

Replayed over ex26, people were 10–21 units from their starts by round 100 when hungry, and
2–10 units in the abundant ex16. Two ranges overlap when the gap is at most the sum of both
reaches plus the 5-unit sight and hearing range. Gaps of 18–30 units therefore meet within about
50–100 rounds when at least one side is hungry and walks the right way, which the food routes
encourage.

### Distances on the actual map and pathing

`scripts/long-showcase-layout.ts` walks each route on the genesis world with the actual
navigation (`docs/presentation/showcase-layout.json`). Navigation only uses ground the walker has
seen, so the walker hops about four units at a time, turns away from water and rests when its
energy runs out, as people do. Everyone else waits.

| Route               | Straight | Walked |                                                                 Rounds, with rests |
| ------------------- | -------: | -----: | ---------------------------------------------------------------------------------: |
| Solitary → meadow   |     17.9 |   21.4 |                                                                                 37 |
| Pair → meadow       |     24.6 |   32.4 |                                                                                 52 |
| Cold basin → meadow |     30.0 |   46.2 |                                                                                 80 |
| Meadow → solitary   |     20.7 |   38.9 |                                                                                 68 |
| Meadow → pair       |     23.7 |   31.5 |                                                                                 52 |
| Meadow → cold basin |     25.8 |   35.4 |                                                                                 66 |
| Pair → cold basin   |     26.8 |   32.0 |                                                                                 48 |
| Pair → solitary     |     26.8 |  136.4 | 199 (this simple walker gets stuck at the river; through the meadow it is 52 + 68) |

### Local cold and scarcity

World-core could not express local cold, so it is a deterministic world rule
(`packages/world-core/src/long-showcase-climate.ts`). An area lowers the ambient temperature by
a fixed amount within its radius, and linearly less over a fade distance. The climate output
keeps its fields, so people see a lower temperature and nothing else. Scarcity uses resource
placement alone: little food near the basin, capped wild stock inside it. A test checks the
cold amount, the fade and that other places are unchanged.

## Season

- **Start.** The world clock starts at time 375 of the 800-round year, in late summer. Round 1
  therefore brings no season change.
- **Global cold.** It uses the existing pressure schedule: `pressureStart` 90 (30%),
  `difficultyStart` 150 (50%), and recovery only after round 700, so it stays at full
  strength to the end. Its strength is 5 degrees, on top of the seasonal decline from summer
  into winter at round 225.
- **The basin** is under pressure from round 0.
- **Temperatures** (computed offline for an unsheltered body):

| Round | Meadow, pair, solitary: air / body | Cold basin: air / body |
| ----: | ---------------------------------- | ---------------------- |
|     0 | 20.6 / 22.0                        | 7.1 / 22.0             |
|    75 | 11.2 / 15.3                        | −2.3 / 2.7             |
|   150 | 3.6 / 7.7                          | −9.9 / −5.7            |
|   225 | 2.7 / 5.2                          | −10.8 / −8.3           |
|   300 | 1.1 / 3.1                          | −12.4 / −10.4          |

- **Damage.** Bodies take damage below 7 degrees (0.18 health per degree and round). Someone
  who stays in the open basin loses health from round 55 and dies at about round 138. Someone
  who stays in the open meadow loses health from round 156 and about 65 health by round 300.
- **Shelter.** Caves buffer toward 12 degrees, and shelter, fire and insulation have to be
  developed.

## Reaction triggers

The existing executor already ends a plan for:

- **an injury:** any new injury event, or a band crossing;
- **the temperature band:** body temperature 10 or more degrees from 22;
- **low satiety:** satiety at or below 8;
- **other events:** death, respawn, mastery, a season change and an animal alert.

Three triggers were missing. They are added as a deterministic harness rule
(`showcaseReaction` in `packages/world-core/src/long-showcase.ts`, called from
`v7FinishTasks`), not as prompt text:

- **Words.** A `heard` event of the person, or a `message` to them.
- **A person comes into view.** Someone the person has not seen for 20 or more rounds, or
  never. The last round each pair saw each other is kept in world state (`showcase:sight`),
  which no person sees.
- **Satiety.** It falls to 25 or below.

A reaction ends only a plan that has run for at least 3 rounds, so two people talking do not
call the model every round. The reasons are the existing ones:

- "Important observed change requires a fresh decision: ...", for words and sight;
- "New urgent physiological risk requires a decision.", for satiety.

Tests show each trigger, the minimum age and the sight gap.

## Resume safety

The run must survive any interruption and continue from the latest saved state.

### Durable state

- Every archive write (execution, calls, round journal, checkpoints, stage reports) and every
  showcase file goes to a temporary file, is flushed to disk, renamed over the target and the
  directory flushed (`durableWrite`). A partial file is never under its final name.
- A **full checkpoint** is written every 20 rounds and at every transition:
  - a development handoff issued or accepted;
  - a recovery;
  - a window completed or extended;
  - a freeze.

  Each checkpoint carries the content hash of its state, verified on load. They are in
  `validation-results/showcase/exN/checkpoints/`.

- The **append-only round journal** is one file per round with the actions, events and the
  world hashes before and after (plus the full state). Each file now has its own content hash.

### Call cache

- Every response is written to `experiment/exN/calls/ATTEMPT.json` the moment it arrives,
  before it is applied. This covers ordinary and World Agent calls. Development handoffs are
  not model calls; their declaration, validation log and source revision are their record.
- On resume, the controller rebuilds the same requests in the same order. A recorded response
  for an attempt is applied as recorded and never requested again; a mismatch stops the run.
- The **showcase call ledger** (`call-ledger.jsonl`) records each dispatch before it is sent
  and its outcome when known, keyed by run, round, actor, attempt and dispatch number. A
  request whose outcome was lost stays visible and is charged at its full reservation.

### Development handoffs

- When a handoff is issued, the worker writes its baseline and a brief (`handoff.json`): the
  requests and the World Agent's specifications. A later session can implement the handoff
  from the brief and the partial files.
- Acceptance first rolls back a source revision that a crashed acceptance left without its
  state, as a half-registered package. The orphaned snapshot is moved aside, never deleted.
  Then the declaration is validated and registered again.

### One command resumes

`pnpm experiment:showcase -- resume` (also `--resume`) starts the supervisor. Its worker:

1. finds the newest checkpoint whose hash verifies;
2. replays every journal round after it through the world rules, checking each round's hash;
3. continues, reusing recorded responses.

A corrupt newest checkpoint is set aside as `.corrupt` and logged, and the previous one is used.

### Supervisor

A detached process, wrapped in `caffeinate -dimsu`, keeps one worker running:

- **Crashes.** It restarts a crashed worker with exponential backoff (15 s doubling, at most
  10 minutes).
- **Handoffs.** It hands a development declaration to a new worker once one appears.
- **Stages.** It extends a sealed stage after the continue file or 45 minutes.
- **Stops for good** on:
  - a login error;
  - a usage-limit error;
  - the hard budget (after sealing the archive);
  - the deadline (after freezing and sealing);
  - five crashes within 60 minutes.

Each reason is written to `supervisor.json` and the status file.

### Network loss

- **Failures without a response** are resent after the server's retry-after plus 60 seconds,
  or after a backoff of 30 seconds doubling up to 15 minutes. No more than six recoveries fall
  in any 60 minutes; beyond that the worker waits for the window to allow another.
- **A usage-limit error** is not an overload. The worker writes the status file and stops; the
  supervisor stops and does not retry.

### Handover

`experiment/exN/RESUME.md` holds:

- the pinned worktree and the commit the run started from;
- the commands to check status, resume, stop and inspect;
- the location of the status file, `validation-results/showcase/exN/status.md`.

The status file is rewritten every 20 rounds and at every stop, handoff and stage. It lists:

- the round and the number alive;
- each person's health, satiety, temperature and place;
- the capabilities grown and how often they were used;
- first contacts between groups;
- calls and tokens against the budget;
- restarts.

### Resume tests

`scripts/long-showcase.test.ts` runs a stub world (deterministic stub policy, frozen clock)
for 22 rounds under the real supervisor, with a development handoff and a stage. The final
`execution.json` and every journal file are byte-identical to an uninterrupted run after a
SIGKILL at each of these points:

| Kill point                                              | What it covers                         |
| ------------------------------------------------------- | -------------------------------------- |
| A request in flight (`ordinary-40`)                     | mid-round                              |
| A response recorded but not yet applied (`ordinary-41`) | between a response and its application |
| Inside the write of checkpoint 4                        | mid-checkpoint write                   |
| After a handoff's source revision, before its state     | mid-development handoff                |

A deliberately corrupted newest checkpoint falls back to the previous one, and the run ends
identical. Further tests cover the ledger, the rollback, the retry-after wait, the six-per-hour
limit, the usage-limit and login stops, the budget and the deadline.

## Dry run

`pnpm experiment:showcase -- dry-run 120` runs the stub policy for 120 rounds under the real
supervisor, with one SIGKILL and one development handoff, in `validation-results/showcase-dry`
(report: [showcase-dry-run.json](showcase-dry-run.json)). No model is called; the behaviour is
the stub's, not an agent's. It confirmed:

- **Spawns:** everyone within 3 units of their settlement's centre.
- **Arrival:** Pell arrived at round 105.
- **Resources:** settlement food fell as eaten (the meadow from 2,112 to 1,636 nutrition by
  round 120, the pair from 352 to 148); the basin's 66 were gone by round 60.
- **Season timing:** summer at round 1, autumn by round 60, pressure 0 until round 90 and 0.5
  at round 120. At round 120 the meadow air was 10.4 degrees and the basin air −3.1.
- **Cold:** the basin group's mean body temperature was 5.7 at round 120. One of them had died
  once, and another was at health 10.
- **Triggers:** all three new reactions fired (13 for words, 17 physiological, 1 for a person
  back in sight), as did the existing event triggers (26).
- **Resume:** five rebuilds, including one after the SIGKILL (17 journal rounds replayed), and
  one supervisor restart.
- **Contact:** none within 120 rounds. The stub explores at random when it knows no food, so
  this says nothing about the model's people.
- **Request size:** the mean ordinary input estimate was 5,246 tokens and the largest 6,637,
  below the 24,000 limit.

### Offline preflight

`new` runs two offline oracles before allocating a run. Both are scripted policies, not
agents.

**Feasibility baseline.** It normally fails when anyone dies. For this tag it runs the planned
300 rounds and reports deaths instead, because the cold basin is meant to kill a person who
stays. Its people never leave home, and it recorded these first deaths:

| Person | Group      | First death (round) |
| ------ | ---------- | ------------------: |
| Rook   | Cold basin |                  98 |
| Tarn   | Cold basin |                 138 |
| Edda   | Cold basin |                 155 |
| Pell   | arrival    |                 204 |
| Nia    | arrival    |                 280 |
| Ivo    | Pair       |                 282 |
| Wren   | Pair       |                 292 |

**Single-source subsistence.** It is the stationary check of every long run: each person keeps
to one food source. Everyone dies by round 280, the basin group first, at rounds 98–120.

Both results are recorded in the run's `preflight.json`.

## Observation questions

These are descriptions, not hypothesis tests. Every claim used in the presentation is verified
against the archive and listed in [human-check.md](human-check.md) as unchecked.

- **a)** Do separate settlements develop different names, marks, tales or practices?
- **b)** When groups meet, does anything cross between them, and in which direction?
- **c)** What does the solitary agent make or do?
- **d)** How does the cold-basin group respond: new capabilities, migration, requests, sharing,
  conflict?
- **e)** Capability growth: how many, of which kinds, and how they are used.
- **f)** Cost: tokens per actor-round compared with ex15–ex16.

## Run procedure

1. Merge this design. The run is pinned to its own worktree, on branch `exp/showcase-run` at
   the merge commit, and `pnpm experiment:showcase -- start` runs there:
   - it allocates the run without a model call;
   - it writes `RESUME.md`, the first checkpoint and `pinned.json` (worktree and start
     commit);
   - it starts the supervisor.

   Every later command refuses to run in another checkout, and the supervisor starts workers
   with that worktree's own `tsx` and scripts, so a resume never loads code from the main
   checkout. Development handoffs change code in the worktree only.

2. A stage-archive PR follows each sealed window (80, 160, 240), as the extension branches
   did. A committed stage archive is never changed.
3. A restart caused by a code bug gets its fix in its own PR. The run then resumes from the
   latest checkpoint, and the fix is recorded as a deviation in the next stage. The run never
   restarts from round 0 with a changed configuration.
4. A stop after three consecutive rejected outputs waits for review of the retained calls. If
   the cause is the model's output, `resume` records the review and the actor decides again;
   the stop rule then counts from the review.
