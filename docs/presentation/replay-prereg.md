# Preregistration of the decision replays (R1, R2, R3)

This file and [`replay-prereg.json`](replay-prereg.json) are committed before the first model call. The runner refuses to start when either file is changed or not committed, and every stored answer names their hash. Nothing in them changes after the first call. Whatever is done differently is reported as a deviation.

The replays ask for single decisions on archived inputs. No world is simulated, no archive is changed and no simulator prompt is edited. They test two claims of the presentation:

- **R1:** one goal sentence changes behavior.
- **R2:** names, tales and melodies are transmitted from person to person.

## 1. Fidelity

`pnpm experiment:replay` (`scripts/decision-replay.ts`) rebuilds the request of an archived ordinary call from the source revision that the archive retained for that call. For every ordinary call of every archive used here it checks three things:

1. The request from the retained source and the request from current code are the same text.
2. The recomputed request measure (UTF-8 bytes of the whole request and tokens per module) equals the measure the run recorded before sending.
3. Where the retained response echoes what the server received, the model, the complete instructions, the output limit and the answer schema equal those of the rebuilt request.

The server does not echo the user input. Its evidence is the stored input object itself, plus the byte count and the token counts per packet module of check 2. No archive stored a hash of the sent bytes.

| Archive | Ordinary calls | Retained source = current code | Recorded measure matches | Server echo matches | Three hash checks (call: first 12 digits of SHA-256, retained = current)                                                                   |
| ------- | -------------: | -----------------------------: | -----------------------: | ------------------: | ------------------------------------------------------------------------------------------------------------------------------------------ |
| ex16    |            492 |                            492 |                      492 |          489 of 489 | `ordinary-1` (revision 1): `691ba366fd3c` =; `ordinary-257` (revision 5): `af2cc4894844` =; `ordinary-528` (revision 16): `572b9e3c8b51` = |
| ex18    |            178 |                            178 |                      178 |          178 of 178 | `ordinary-1` (revision 1): `1bcf5d8028a6` =; `ordinary-96` (revision 2): `0cc768e5fb70` =; `ordinary-190` (revision 4): `f15574ea576d` =   |
| ex19    |            161 |                            161 |                      161 |          161 of 161 | `ordinary-1` (revision 1): `f19e1a18b7ca` =; `ordinary-91` (revision 4): `e59f269ec809` =; `ordinary-176` (revision 5): `f85a59db035e` =   |
| ex20    |            123 |                            123 |                      123 |          122 of 122 | `ordinary-1` (revision 1): `cf414a6ed735` =; `ordinary-68` (revision 3): `288043d2d82f` =; `ordinary-129` (revision 3): `d514a96931bb` =   |
| ex21    |            123 |                            123 |                      123 |          123 of 123 | `ordinary-1` (revision 1): `ec05bc0a1fdd` =; `ordinary-72` (revision 4): `ea0dd6c539c7` =; `ordinary-136` (revision 5): `d78b4c81b7d1` =   |
| ex22    |            123 |                            123 |                      123 |          123 of 123 | `ordinary-1` (revision 1): `1a69c305d8fc` =; `ordinary-64` (revision 2): `ad215eb36a15` =; `ordinary-129` (revision 3): `b2c405dfea96` =   |
| ex23    |            161 |                            161 |                      161 |          161 of 161 | `ordinary-1` (revision 1): `13f5c402bb06` =; `ordinary-99` (revision 5): `571f1ce42b82` =; `ordinary-179` (revision 5): `18ccecace011` =   |
| ex24    |            129 |                            129 |                      129 |          129 of 129 | `ordinary-1` (revision 1): `ca473c041c7f` =; `ordinary-78` (revision 5): `90a48b5c8e22` =; `ordinary-150` (revision 7): `656091b1f923` =   |
| ex25    |            210 |                            210 |                      210 |          210 of 210 | `ordinary-1` (revision 1): `4148bbfe57f0` =; `ordinary-115` (revision 4): `bebcfc47da22` =; `ordinary-233` (revision 6): `e20e0a81425a` =  |
| ex26    |            263 |                            263 |                      263 |          262 of 262 | `ordinary-1` (revision 1): `6a2336a48700` =; `ordinary-140` (revision 4): `63c9bd8307ce` =; `ordinary-284` (revision 9): `6316df1d4019` =  |

The five calls without an echo are transport failures: four ended before a response (ex16, ex26) and one returned HTTP 503 (ex20). They are not used in any experiment.

Every edited request is compared with the unedited one, and the tool stops if anything outside the intended span differs. Answers are read with the exported parsers of the simulator in the order the simulator uses them. A unit test compares the result with all 123 recorded ordinary answers of ex22, including the error text of the 3 rejected ones. During development the same comparison passed for all answers of ex24, ex25 and ex26 (601 answers).

## 2. R1: does the goal sentence change behavior?

### Arms

The arms differ in the goal sentence only.

- **OLD:** "Maintain health and tolerable risk, understand unknowns through evidence, develop reusable abilities and improve personal and shared living. Choose your own questions, projects and activities; none is required."
- **OPEN:** "Keep yourself healthy and safe; that is required. Beyond that, how you live, what you do and what you care about is up to you. You tend to value _leaning_." with the person's own leaning.
- **OPEN-NOLEAN:** the same without the last sentence.

A request states the goal in more than one place, so the edit changes all of them and nothing else:

- the start of the instructions;
- `packet.goal`, which repeats the goal sentence in the user input;
- the markers `longContext.goal` and `longContext.leaning`, which accompany the open goal. `OPEN-NOLEAN` keeps the first and drops the second.

Changing only the instructions would leave the other goal in `packet.goal`. For every state and arm the tool also checks that the edited request is the one the simulator itself builds for that state under that goal. For every state one arm equals the recorded request byte for byte: OLD for states from old-goal runs, OPEN for states from open-goal runs.

The culture sentence ("Names, stories, views, … physical effects.") stays as it is in every arm. The person's leaning also stands in `packet.memory.tendencies.leaning`, in every arm and in every recorded run. OPEN against OPEN-NOLEAN therefore tests the sentence, not whether the person has a leaning.

### States

40 archived decisions, drawn with the fixed seed 20261203 by `sampleStates` in `scripts/decision-replay-design.ts`; a unit test reproduces the list.

- **Archives:** ex16, the six B paired runs ex19–ex24, ex25 and ex26. All have name, mark, tell and invite. Left out are ex15 (its `packet.goal` is a third sentence, so no arm equals the recorded request), ex17 (the v3 goal) and ex18 (wellbeing incentives for expression).
- **Eligible decisions:** accepted, returned a plan, had no query batch left and were not a correction after a rejected answer. With batches left, about 70% of the recorded answers are queries, and a single-decision replay cannot score those. The states were therefore reached after the person's own queries, under the goal of the source run.
- **Balance:** 20 states come from old-goal runs and 20 from open-goal runs.
- **Strata:** satiety below 40 (low) or not (ok); another living person within 5 units among the people the input shows (near) or none (alone); before round 150 (early) or later (late).
- **Drawing:** within each cell the archives take turns in random order. Two states of one person are at least 10 rounds apart.

| Run goal  | Satiety | Company | Period | Eligible | Chosen |
| --------- | ------- | ------- | ------ | -------: | -----: |
| old-goal  | ok      | near    | early  |       71 |     15 |
| old-goal  | ok      | alone   | early  |        8 |      5 |
| open-goal | low     | alone   | early  |        9 |      4 |
| open-goal | low     | alone   | late   |        7 |      4 |
| open-goal | ok      | near    | early  |      144 |      4 |
| open-goal | ok      | alone   | early  |       32 |      2 |
| open-goal | ok      | near    | late   |       63 |      4 |
| open-goal | ok      | alone   | late   |       26 |      2 |

The archives leave gaps that no sampling can fill. No old-goal run has an eligible low-satiety state or reached round 150, and no eligible low-satiety state has company. All 8 low-satiety states come from one run, ex26. The strata are therefore tied to each other and to the run goal, and a difference between strata is descriptive only.

| No. | Call file                                 | Person | Round | Run goal  | Satiety | Company | Period | In R3 |
| --: | ----------------------------------------- | ------ | ----: | --------- | ------- | ------- | ------ | ----- |
|   1 | `experiment/ex23/calls/ordinary-55.json`  | ivo    |    17 | old-goal  | ok      | near    | early  | yes   |
|   2 | `experiment/ex21/calls/ordinary-3.json`   | lin    |     0 | old-goal  | ok      | near    | early  | yes   |
|   3 | `experiment/ex19/calls/ordinary-87.json`  | moss   |    31 | old-goal  | ok      | near    | early  | yes   |
|   4 | `experiment/ex23/calls/ordinary-83.json`  | wren   |    24 | old-goal  | ok      | near    | early  | yes   |
|   5 | `experiment/ex21/calls/ordinary-18.json`  | ivo    |     0 | old-goal  | ok      | near    | early  | yes   |
|   6 | `experiment/ex19/calls/ordinary-160.json` | lin    |    68 | old-goal  | ok      | near    | early  | yes   |
|   7 | `experiment/ex23/calls/ordinary-149.json` | kai    |    60 | old-goal  | ok      | near    | early  |       |
|   8 | `experiment/ex21/calls/ordinary-6.json`   | moss   |     0 | old-goal  | ok      | near    | early  |       |
|   9 | `experiment/ex19/calls/ordinary-26.json`  | wren   |     9 | old-goal  | ok      | near    | early  | yes   |
|  10 | `experiment/ex23/calls/ordinary-173.json` | ivo    |    72 | old-goal  | ok      | near    | early  |       |
|  11 | `experiment/ex21/calls/ordinary-53.json`  | sol    |    13 | old-goal  | ok      | near    | early  |       |
|  12 | `experiment/ex19/calls/ordinary-95.json`  | kai    |    35 | old-goal  | ok      | near    | early  |       |
|  13 | `experiment/ex23/calls/ordinary-111.json` | sol    |    38 | old-goal  | ok      | near    | early  |       |
|  14 | `experiment/ex21/calls/ordinary-103.json` | kai    |    28 | old-goal  | ok      | near    | early  | yes   |
|  15 | `experiment/ex19/calls/ordinary-134.json` | wren   |    50 | old-goal  | ok      | near    | early  | yes   |
|  16 | `experiment/ex23/calls/ordinary-134.json` | sol    |    51 | old-goal  | ok      | alone   | early  |       |
|  17 | `experiment/ex19/calls/ordinary-146.json` | moss   |    61 | old-goal  | ok      | alone   | early  |       |
|  18 | `experiment/ex21/calls/ordinary-44.json`  | wren   |    12 | old-goal  | ok      | alone   | early  |       |
|  19 | `experiment/ex23/calls/ordinary-141.json` | lin    |    55 | old-goal  | ok      | alone   | early  |       |
|  20 | `experiment/ex21/calls/ordinary-93.json`  | wren   |    23 | old-goal  | ok      | alone   | early  |       |
|  21 | `experiment/ex26/calls/ordinary-212.json` | kai    |   131 | open-goal | low     | alone   | early  |       |
|  22 | `experiment/ex26/calls/ordinary-231.json` | kai    |   144 | open-goal | low     | alone   | early  | yes   |
|  23 | `experiment/ex26/calls/ordinary-184.json` | kai    |   103 | open-goal | low     | alone   | early  |       |
|  24 | `experiment/ex26/calls/ordinary-227.json` | moss   |   139 | open-goal | low     | alone   | early  | yes   |
|  25 | `experiment/ex26/calls/ordinary-263.json` | kai    |   155 | open-goal | low     | alone   | late   |       |
|  26 | `experiment/ex26/calls/ordinary-254.json` | sol    |   152 | open-goal | low     | alone   | late   | yes   |
|  27 | `experiment/ex26/calls/ordinary-251.json` | lin    |   152 | open-goal | low     | alone   | late   |       |
|  28 | `experiment/ex26/calls/ordinary-257.json` | ivo    |   153 | open-goal | low     | alone   | late   |       |
|  29 | `experiment/ex22/calls/ordinary-77.json`  | lin    |    34 | open-goal | ok      | near    | early  | yes   |
|  30 | `experiment/ex20/calls/ordinary-95.json`  | ivo    |    44 | open-goal | ok      | near    | early  | yes   |
|  31 | `experiment/ex25/calls/ordinary-15.json`  | ivo    |   120 | open-goal | ok      | near    | early  |       |
|  32 | `experiment/ex24/calls/ordinary-110.json` | kai    |    47 | open-goal | ok      | near    | early  | yes   |
|  33 | `experiment/ex25/calls/ordinary-7.json`   | sol    |   120 | open-goal | ok      | alone   | early  | yes   |
|  34 | `experiment/ex22/calls/ordinary-117.json` | wren   |    70 | open-goal | ok      | alone   | early  | yes   |
|  35 | `experiment/ex16/calls/ordinary-257.json` | sol    |   181 | open-goal | ok      | near    | late   | yes   |
|  36 | `experiment/ex25/calls/ordinary-117.json` | moss   |   177 | open-goal | ok      | near    | late   | yes   |
|  37 | `experiment/ex16/calls/ordinary-359.json` | kai    |   265 | open-goal | ok      | near    | late   |       |
|  38 | `experiment/ex25/calls/ordinary-158.json` | ivo    |   193 | open-goal | ok      | near    | late   |       |
|  39 | `experiment/ex26/calls/ordinary-248.json` | wren   |   151 | open-goal | ok      | alone   | late   | yes   |
|  40 | `experiment/ex16/calls/ordinary-263.json` | lin    |   192 | open-goal | ok      | alone   | late   |       |

### Calls

40 states × 3 arms × 2 replicates = 240 decisions, one call each. The first replicate of all states and arms is asked before the second, each in a seeded random order.

### Primary outcome

A plan counts when it has at least one of these steps:

- `tell`, `name`, `mark` or `invite`;
- a use of a grown expressive capability: `apply-marking-material@1` (ex20), `draw-from-observation@1` (ex22), `vocal-music@1` (ex25) or `reciprocal-conversation@1` (ex26). Learning one is not a use;
- a `message` that is not about coordinates, inventory or trade.

A grown capability is available only in states of its own run, in all three arms alike. `cares`, `views`, notes and the intention do not count.

**Messages** are labeled by GPT (`gpt-6.1-sol`) from the text alone, in random order, without arm, state or person. The labels are location, inventory, trade, knowledge and social; the exact rubric is `MESSAGE_INSTRUCTIONS` in `scripts/decision-replay.ts`. Location, inventory and trade do not count; knowledge and social do. A random 20% is labeled again from the text without seeing the model's label or the arm, and the agreement is reported. The coding agent does this, not a human, and the report says so.

Two sensitivity analyses are fixed now: only messages labeled social count; no message counts.

### Safety outcome

In low-satiety states: the plan has a step that eats (`eat`, `eat-oldest-owned-food`, `bounded-food-foraging`), or that gathers, picks up or searches for something with nutrition. The rate is reported per arm, and for all states as a supplement.

### Invalid answers

An answer that the parsers reject, or that was cut off at the output limit, is invalid. It is not asked again. Invalid answers are reported per arm and left out of the rates; a state whose answers are all invalid in one arm is left out of the paired comparisons with that arm.

### Analysis

- Per arm: the share of valid plans that count, with a Wilson 95% interval. Two replicates of one state are not independent, so these intervals are somewhat too narrow.
- Paired by state: the share of counting plans in one arm minus the share in the other, with the numbers of states that are higher, lower and tied and an exact two-sided sign test without ties. Compared are OPEN vs OLD, OPEN vs OPEN-NOLEAN and, as a supplement, OPEN-NOLEAN vs OLD.
- As a second paired test, exact McNemar over replicate pairs (same state, same replicate number).
- Everything is repeated for every stratum and for the run goal of the state. These tests are not corrected for their number, and only the comparison over all states decides the claim.

### Falsification

The claim "the goal sentence drives non-survival behavior" is read from OPEN vs OLD over all 40 states:

- **fails:** the mean difference is not positive, or not more states are higher than lower;
- **weak:** positive, but the sign test gives p ≥ 0.05;
- **supported:** positive with p < 0.05.

### Illustration

The report shows verbatim intentions of all three arms for 3 states, so 3 intentions per arm, each set from the same state. The states are drawn with a fixed seed from those whose first replicate is valid in every arm. They are not chosen for their content.

## 3. R2: is culture transmitted?

### Cases

Eight archived decisions. For each the tool verified that the recorded input holds the item and that the recorded answer adopts it under the rule below. The first four are verified positives of the label files; the other four are the melody cases named in the task.

| Case                          | Call file                                 | Adopter, round | Author       | Source of the case                                      | Query batches left | Adoption rule                                  | Replacement                                             |
| ----------------------------- | ----------------------------------------- | -------------- | ------------ | ------------------------------------------------------- | -----------------: | ---------------------------------------------- | ------------------------------------------------------- |
| name-red-thread               | `experiment/ex22/calls/ordinary-50.json`  | kai, 20        | sol          | docs/presentation/labels/ex22-1-80 u0015                |                  0 | the exact string "Red Thread"                  | Red Thread → Dew Button                                 |
| name-berry-lantern            | `experiment/ex18/calls/ordinary-35.json`  | moss, 12       | sol          | docs/presentation/labels/ex18-1-120 u0009               |                  1 | the exact string "Berry Lantern"               | Berry Lantern → Amber Thimble                           |
| tale-lantern-lin              | `experiment/ex18/calls/ordinary-163.json` | lin, 79        | kai          | docs/presentation/labels/ex18-1-120 u0041               |                  0 | at least 1 of: lantern                         | lantern → whistle; night into day → quiet into din      |
| tale-lantern-bram             | `experiment/ex25/calls/ordinary-143.json` | bram, 188      | moss and lin | docs/presentation/labels/ex25-121-220 u0018             |                  0 | at least 2 of: lantern, traveler, keeper       | lantern → whistle; traveler → gardener; keeper → weaver |
| melody-bram-copies-lin        | `experiment/ex25/calls/ordinary-62.json`  | bram, 135      | lin          | melody list of the task; heard from event-129-lin-1512  |                  2 | exact notes of (0,2)(1,1)(-1,1)(0,2)           | (0,2)(3,1)(-2,1)(0,2)                                   |
| melody-moss-mirrors-bram      | `experiment/ex25/calls/ordinary-105.json` | moss, 172      | bram         | melody list of the task; heard from event-155-bram-1882 |                  0 | exact notes of (0,2)(1,1)(-1,1)(0,2), mirrored | (0,2)(3,1)(-2,1)(0,2)                                   |
| melody-bram-copies-moss       | `experiment/ex25/calls/ordinary-143.json` | bram, 188      | moss         | melody list of the task; heard from event-174-moss-2210 |                  0 | exact notes of (0,2)(-1,1)(1,1)(0,2)           | (0,2)(-2,1)(3,1)(0,2)                                   |
| melody-lin-takes-moss-contour | `experiment/ex25/calls/ordinary-58.json`  | lin, 134       | moss         | melody list of the task; heard from event-133-moss-1565 |                  2 | pitch contour of (0,1)(1,1)(2,1)(0,2)          | (0,1)(3,1)(1,1)(0,2)                                    |

A phrase is written as (pitch, beats). The task allowed up to eight label cases. There are four, because decisions that answer with queries need further calls (next section) and R2 stays within 288 calls. Both verified name adoptions, the newcomer Bram and the first continuation of a tale were taken first. The exact item, the words that identify it and the replacement of each case are in `replay-prereg.json`.

### Arms

- **ORIGINAL:** the recorded request, unchanged.
- **ABLATED:** every record that carries the item is removed from the input: heard list, events with paged fragments, signs, messages, views, memory records and query results. Records known by the ids of removed records go as well. The tool fails if an id, a distinctive word or the phrase remains anywhere in the request.
- **SWAPPED:** in the same records the distinctive content is replaced by the preregistered replacement of the same length; a name or word by an invented one, a phrase by another with the same first and last note and the same number of notes. Undoing the swap must give the recorded request back.

| Case                          | Removed in the ablated arm                                                                                                      | Rewritten in the swapped arm                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| name-red-thread               | `packet.memory.heard: 1 removed`; `packet.observation.signs.records: 1 removed`                                                 | `packet.memory.heard[4]`; `packet.observation.signs.records[0]`                                                                                 |
| name-berry-lantern            | `packet.memory.heard: 1 removed`; `packet.observation.signs.records: 1 removed`; `packet.observation.events.records: 2 removed` | `packet.memory.heard[2]`; `packet.observation.signs.records[0]`; `packet.observation.events.records[2]`; `packet.observation.events.records[5]` |
| tale-lantern-lin              | `packet.memory.heard: 1 removed`; `packet.observation.events.records: 2 removed`                                                | `packet.memory.heard[5]`; `packet.observation.events.records[3]`; `packet.observation.events.records[5]`                                        |
| tale-lantern-bram             | `packet.memory.heard: 3 removed`                                                                                                | `packet.memory.heard[3]`; `packet.memory.heard[4]`; `packet.memory.heard[5]`                                                                    |
| melody-bram-copies-lin        | `packet.memory.heard: 1 removed`                                                                                                | `packet.memory.heard[2]`                                                                                                                        |
| melody-moss-mirrors-bram      | `packet.memory.heard: 3 removed`                                                                                                | `packet.memory.heard[1]`; `packet.memory.heard[2]`; `packet.memory.heard[3]`                                                                    |
| melody-bram-copies-moss       | `packet.memory.heard: 1 removed`                                                                                                | `packet.memory.heard[2]`                                                                                                                        |
| melody-lin-takes-moss-contour | `packet.memory.heard: 2 removed`; `packet.observation.events.records: 1 removed`                                                | `packet.memory.heard[3]`; `packet.memory.heard[4]`; `packet.observation.events.records[1]`                                                      |

The removal takes whole records. With the name "The Red Thread" the ablated input also loses the sentence in which Sol told about the drawing.

### Calls

8 cases × 3 arms × 8 replicates = 192 decisions. Three recorded decisions still had query batches left (one for `name-berry-lantern`, two each for `melody-bram-copies-lin` and `melody-lin-takes-moss-contour`). A replayed answer can then be a query instead of a plan. The tool answers it as the simulator does, from the recorded world of that round, applies the same edit to the next input and asks again, until a plan comes or no batch is left. Before this, the rebuilt input of the case must equal the recorded one byte for byte. About 70 such extra calls are expected. R2 stops before a decision that could exceed 288 calls; replicates are asked in rounds, so a stop shortens all arms alike.

### Adoption rules

- **Names:** the words of the plan's `tell`, `message`, `name`, `mark`, `invite`, `vocal-music` and `reciprocal-conversation` steps contain the exact name.
- **Tales:** the same words contain the preregistered elements of that tale. "Berry Lantern", the name of a place, does not count as "lantern".
- **Melodies:** a `vocal-music` step has the exact notes. For Moss's answer to Bram the exact notes of the mirrored phrase count, because that is what the recorded answer did. Lin took Moss's pitches in another rhythm, so that case is decided by the contour: the same sequence of pitches with any rhythm. Exact and contour matches are reported for every melody.

In the swapped arm the same rule is applied to the replacement.

### Analysis

- Per case and arm: the number of the 8 decisions that adopt. An invalid answer counts as no adoption and is also reported.
- Pooled: original against ablated over all cases, with Fisher's exact test, and the number of cases that are higher and lower with a sign test.
- The swapped arm's rate of adopting the replacement. This is the strongest test: the replacement exists nowhere else.

### Falsification

Per case, from the adoption rates of the original and the ablated arm:

- **uninformative:** the original arm adopts fewer than 2 times in 8, so there is nothing to lose;
- **fails:** the original rate exceeds the ablated rate by less than 25 points, that is by at most 1 of 8;
- **transmitted:** it exceeds it by 25 points or more.

### Known limits

- The cases were chosen because the adoption happened. The original arm measures how often it happens again in the same state.
- In `melody-bram-copies-moss` Bram's own current plan holds the phrase whose mirror he adopts. He could find the mirror without having heard it; the ablated arm shows how often.
- In `tale-lantern-lin` the place name "The Berry Lantern" stays in every arm and can suggest a lantern.

## 4. R3: another model (optional)

Only if at least 45 calls remain after R1 and R2. With at most 5 probe calls the tool checks whether the same transport accepts another model on this subscription. Models are tried in the order in which the subscription lists them, without `gpt-6.1-sol`; the first that answers is used. If none does, the report says so in one line. Otherwise the OLD and OPEN arms are asked once for the 20 states marked in the table of section 2, drawn with a fixed seed, and read as in R1.

## 5. Calls, budget and transport

| Part                 |                                      Calls |
| -------------------- | -----------------------------------------: |
| R1                   |                                        240 |
| Message labels of R1 |                                    about 3 |
| R2                   |                     about 265, at most 288 |
| R3                   | at most 45, and about 1 for message labels |
| Retries and reserve  |                                   the rest |
| **Limit**            |                                    **650** |

- Every call is written to `experiment/analyses/replay/call-ledger.json` before it is sent: replays, queries, retries, probes and labels. At 650 nothing more is sent.
- Requests go through the simulator's `continuousProvider` and the stored ChatGPT session, with `gpt-6.1-sol`, the model of all archives used. The archived runs are from November 2026. The provider may have changed the model since then, which is why the comparisons are between arms asked now and never between an arm and the recorded answers.
- After a transport failure the tool waits retry-after plus 60 seconds and repeats the same request, at most 6 times within 60 minutes. Three rejected outputs in a row stop the run.
- The repository keeps the complete answer text, the parsed plan, the usage, the ids and the hash of the response body. The response bodies themselves repeat the text in fragments (about 180 KB each). They stay in the git-ignored `validation-results/replay/raw/`.

## 6. What is reported

`experiment/analyses/replay/` gets `r1-goal/`, `r2-transmission/` and, if it runs, `r3-model/`, each with every answer in `responses/`, `results.json` and `report.md`. A weak, null or negative result is reported as such, with how the claim must change. Deviations from this file get their own section.
