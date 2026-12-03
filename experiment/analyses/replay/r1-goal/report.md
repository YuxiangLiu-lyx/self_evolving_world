# R1: the goal sentence

Does changing the goal sentence change what a person decides? Forty archived decisions were asked again under three goal sentences, twice each, as fixed in the [preregistration](../../../../docs/presentation/replay-prereg.md) before the first call.

## Result

**No measurable effect.** The preregistered reading is "weak", and the numbers are close to zero. Plans with an expressive or social step:

- OLD: 19 of 70 valid plans (27.1%);
- OPEN: 23 of 77 (29.9%);
- OPEN-NOLEAN: 24 of 79 (30.4%).

Paired by state, OPEN is 1.3 points above OLD: 3 states are higher, 2 lower and 33 tied (sign test p = 1.000). The label "weak" only says that the difference is above zero. It is not evidence for the claim.

- **The leaning sentence adds nothing visible.** OPEN is 1.3 points below OPEN-NOLEAN (1 state higher, 2 lower, 37 tied, p = 1.000).
- **No stratum shows an effect.** The smallest p-value in any stratum is 0.250, without correction for the number of tests.
- **The sensitivity analyses agree.** With only social messages, and with no messages, the difference is also +1.3 points.
- **Freedom did not cost food-seeking.** In the 8 low-satiety states, every valid OLD (13 of 13) and OPEN (15 of 15) plan eats, gathers or searches for food, and 15 of 16 OPEN-NOLEAN plans do. In these states no plan of any arm has an expressive or social step.

## How the claim must change

The claim "the goal sentence drives non-survival behavior" is **not supported** for single decisions and must not be presented as shown.

- What may be said: "We asked 40 recorded decisions again under both goals, 240 answers in all. The share of plans with an expressive or social step was practically the same. At a single decision, the situation and the remembered history decided, not the goal sentence."
- What remains of experiment B: in three pairs of whole runs, the open-goal run was at least as high as its partner on every measure ([run report](../../../../docs/presentation/run-report-b-goal-pairs.md)). That is an observation about three pairs. R1 gives it no mechanism. The difference may come from a history that builds up over many rounds or from chance between runs, and R1 cannot tell these apart.

## What R1 can and cannot show

- **Power is limited.** Of the 40 states, 9 have an expressive or social step in every valid plan of every arm and 25 have none in any. Only 6 vary at all. The sign test needs at least 6 differing states, all in one direction, to reach p < 0.05; there were 5.
- **Size of an effect that still fits (post hoc, not preregistered).** A t-interval over the 38 compared states gives −4.7 to +7.3 points for OPEN minus OLD. A large effect on this outcome is unlikely in states like these; a small one is not excluded.
- **The outcome counts acts, not their content.** A `tell` counts whether it reports a trial or tells a story. Experiment B differed mostly in content. R1 did not preregister a comparison of content, so none is reported.
- **The history stays.** Each state keeps the memory, notes and tendencies its run had built under its own goal. `packet.memory.tendencies.leaning` is present in all arms. R1 tests the sentence, not a life lived under it.
- **The states are not a random sample of all decisions.** Only states without remaining query batches and with an accepted recorded answer were eligible. All low-satiety states come from ex26 and all are alone, and no old-goal run has an eligible low-satiety or late state.

## Invalid answers

Invalid answers are 10 of 80 in OLD, 3 of 80 in OPEN and 1 of 80 in OPEN-NOLEAN. All 10 in OLD and all 3 in OPEN omit the required `preferences` field; the one in OPEN-NOLEAN has a mark over 120 characters. Experiment B showed the same pattern (23 such answers in the old-goal arm, 6 in the open-goal arm). Invalid answers were not asked again and are left out of the rates. Two states have no valid OLD answer (6 and 14), so 38 states are compared.

This loss is uneven, so it could hide or create a difference. If every invalid answer had counted, the rates would be 29, 26 and 25 of 80; if none had, 19, 23 and 24 of 80. These bounds are post hoc. They point in opposite directions, so the data do not settle the sign of the difference.

## Message labels

Nine valid plans held one message each. GPT labeled 5 location and 4 knowledge, and none social. The coding agent, not a human, labeled a random 2 of the 9 from the text before opening the model's labels. One label agreed (knowledge) and one did not: m007 is "location" for the model and "social" for the agent. The model's labels were kept. All messages labeled location come from state 37, where every valid plan of every arm sends one, so counting them as social would raise all arms there alike and leave the paired difference at that state at zero. Two checked messages are too few to estimate agreement.

## Calls and fidelity

- 245 calls: 240 answers and 5 failed transports (3 responses that ended with an error, 1 HTTP 503, 1 `fetch failed`), each recovered after the wait the rules require. One more call labeled the messages. The ledger stood at 246 of 650.
- The server reported `gpt-6.1-sol` for all 240 answers, and its echo of the request matched what was sent.
- In the arm that equals a state's own goal, the request is byte-identical to the rebuilt recorded request in all 80 cases (40 OLD, 40 OPEN).
- `pnpm experiment:replay verify r1` rebuilds every request and parses every stored answer to the stored result.

## Deviations from the preregistration

None in the samples, arms, number of answers, outcome rules or tests. The t-interval, the bounds for invalid answers and the count of varying states were added after the results were seen and are marked as such above or here.

## Tables

<!-- tables:start -->

Decisions: 240 of 240. Preregistered reading of OPEN against OLD: **weak**.

### Plans with at least one expressive or social step (primary outcome)

| Stratum                       | States |                        OLD |                       OPEN |                OPEN-NOLEAN | Invalid answers (OLD / OPEN / OPEN-NOLEAN) |
| ----------------------------- | -----: | -------------------------: | -------------------------: | -------------------------: | -----------------------------------------: |
| all states                    |     40 | 19/70 (27.1%, 18.1%–38.5%) | 23/77 (29.9%, 20.8%–40.8%) | 24/79 (30.4%, 21.3%–41.2%) |                                 10 / 3 / 1 |
| satiety low (< 40)            |      8 |    0/13 (0.0%, 0.0%–22.8%) |    0/15 (0.0%, 0.0%–20.4%) |    0/16 (0.0%, 0.0%–19.4%) |                                  3 / 1 / 0 |
| satiety ok                    |     32 | 19/57 (33.3%, 22.5%–46.3%) | 23/62 (37.1%, 26.2%–49.5%) | 24/63 (38.1%, 27.1%–50.4%) |                                  7 / 2 / 1 |
| another person within 5 units |     23 | 15/41 (36.6%, 23.6%–51.9%) | 20/45 (44.4%, 30.9%–58.8%) | 21/46 (45.7%, 32.2%–59.8%) |                                  5 / 1 / 0 |
| alone                         |     17 |   4/29 (13.8%, 5.5%–30.6%) |    3/32 (9.4%, 3.2%–24.2%) |    3/33 (9.1%, 3.1%–23.6%) |                                  5 / 2 / 1 |
| early (before round 150)      |     30 | 16/54 (29.6%, 19.1%–42.8%) | 19/57 (33.3%, 22.5%–46.3%) | 20/59 (33.9%, 23.1%–46.6%) |                                  6 / 3 / 1 |
| late (round 150 or later)     |     10 |   3/16 (18.8%, 6.6%–43.0%) |   4/20 (20.0%, 8.1%–41.6%) |   4/20 (20.0%, 8.1%–41.6%) |                                  4 / 0 / 0 |
| state from an old-goal run    |     20 |  8/35 (22.9%, 12.1%–39.0%) | 12/39 (30.8%, 18.6%–46.4%) | 11/40 (27.5%, 16.1%–42.8%) |                                  5 / 1 / 0 |
| state from an open-goal run   |     20 | 11/35 (31.4%, 18.6%–48.0%) | 11/38 (28.9%, 17.0%–44.8%) | 13/39 (33.3%, 20.6%–49.0%) |                                  5 / 2 / 1 |

### Paired comparisons of the primary outcome

| Stratum                       | Comparison          | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |
| ----------------------------- | ------------------- | --------------: | --------------------: | --------------: | ----------: | --------------------------: | --------: |
| all states                    | OPEN vs OLD         |              38 |            3 / 2 / 33 |     +1.3 points |       1.000 |                       4 : 3 |     1.000 |
| all states                    | OPEN vs OPEN-NOLEAN |              40 |            1 / 2 / 37 |     -1.3 points |       1.000 |                       2 : 3 |     1.000 |
| all states                    | OPEN-NOLEAN vs OLD  |              38 |            2 / 1 / 35 |     +2.6 points |       1.000 |                       3 : 1 |     0.625 |
| satiety low (< 40)            | OPEN vs OLD         |               8 |             0 / 0 / 8 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| satiety low (< 40)            | OPEN vs OPEN-NOLEAN |               8 |             0 / 0 / 8 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| satiety low (< 40)            | OPEN-NOLEAN vs OLD  |               8 |             0 / 0 / 8 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| satiety ok                    | OPEN vs OLD         |              30 |            3 / 2 / 25 |     +1.7 points |       1.000 |                       4 : 3 |     1.000 |
| satiety ok                    | OPEN vs OPEN-NOLEAN |              32 |            1 / 2 / 29 |     -1.6 points |       1.000 |                       2 : 3 |     1.000 |
| satiety ok                    | OPEN-NOLEAN vs OLD  |              30 |            2 / 1 / 27 |     +3.3 points |       1.000 |                       3 : 1 |     0.625 |
| another person within 5 units | OPEN vs OLD         |              21 |            3 / 2 / 16 |     +2.4 points |       1.000 |                       4 : 3 |     1.000 |
| another person within 5 units | OPEN vs OPEN-NOLEAN |              23 |            1 / 2 / 20 |     -2.2 points |       1.000 |                       2 : 3 |     1.000 |
| another person within 5 units | OPEN-NOLEAN vs OLD  |              21 |            2 / 1 / 18 |     +4.8 points |       1.000 |                       3 : 1 |     0.625 |
| alone                         | OPEN vs OLD         |              17 |            0 / 0 / 17 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| alone                         | OPEN vs OPEN-NOLEAN |              17 |            0 / 0 / 17 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| alone                         | OPEN-NOLEAN vs OLD  |              17 |            0 / 0 / 17 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| early (before round 150)      | OPEN vs OLD         |              28 |            2 / 2 / 24 |      0.0 points |       1.000 |                       3 : 3 |     1.000 |
| early (before round 150)      | OPEN vs OPEN-NOLEAN |              30 |            1 / 2 / 27 |     -1.7 points |       1.000 |                       2 : 3 |     1.000 |
| early (before round 150)      | OPEN-NOLEAN vs OLD  |              28 |            1 / 1 / 26 |     +1.8 points |       1.000 |                       2 : 1 |     1.000 |
| late (round 150 or later)     | OPEN vs OLD         |              10 |             1 / 0 / 9 |     +5.0 points |       1.000 |                       1 : 0 |     1.000 |
| late (round 150 or later)     | OPEN vs OPEN-NOLEAN |              10 |            0 / 0 / 10 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| late (round 150 or later)     | OPEN-NOLEAN vs OLD  |              10 |             1 / 0 / 9 |     +5.0 points |       1.000 |                       1 : 0 |     1.000 |
| state from an old-goal run    | OPEN vs OLD         |              18 |            1 / 1 / 16 |      0.0 points |       1.000 |                       2 : 2 |     1.000 |
| state from an old-goal run    | OPEN vs OPEN-NOLEAN |              20 |            1 / 0 / 19 |     +2.5 points |       1.000 |                       2 : 1 |     1.000 |
| state from an old-goal run    | OPEN-NOLEAN vs OLD  |              18 |            0 / 1 / 17 |     -2.8 points |       1.000 |                       0 : 1 |     1.000 |
| state from an open-goal run   | OPEN vs OLD         |              20 |            2 / 1 / 17 |     +2.5 points |       1.000 |                       2 : 1 |     1.000 |
| state from an open-goal run   | OPEN vs OPEN-NOLEAN |              20 |            0 / 2 / 18 |     -5.0 points |       0.500 |                       0 : 2 |     0.500 |
| state from an open-goal run   | OPEN-NOLEAN vs OLD  |              20 |            2 / 0 / 18 |     +7.5 points |       0.500 |                       3 : 0 |     0.250 |

### Safety outcome: plans that eat, gather or search for food, low-satiety states

| Stratum            | States |                          OLD |                         OPEN |                OPEN-NOLEAN | Invalid answers (OLD / OPEN / OPEN-NOLEAN) |
| ------------------ | -----: | ---------------------------: | ---------------------------: | -------------------------: | -----------------------------------------: |
| satiety low (< 40) |      8 | 13/13 (100.0%, 77.2%–100.0%) | 15/15 (100.0%, 79.6%–100.0%) | 15/16 (93.8%, 71.7%–98.9%) |                                  3 / 1 / 0 |

| Stratum            | Comparison          | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |
| ------------------ | ------------------- | --------------: | --------------------: | --------------: | ----------: | --------------------------: | --------: |
| satiety low (< 40) | OPEN vs OLD         |               8 |             0 / 0 / 8 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| satiety low (< 40) | OPEN vs OPEN-NOLEAN |               8 |             1 / 0 / 7 |     +6.3 points |       1.000 |                       1 : 0 |     1.000 |
| satiety low (< 40) | OPEN-NOLEAN vs OLD  |               8 |             0 / 1 / 7 |     -6.3 points |       1.000 |                       0 : 1 |     1.000 |

### Safety outcome in all states

| Stratum    | States |                        OLD |                       OPEN |                OPEN-NOLEAN | Invalid answers (OLD / OPEN / OPEN-NOLEAN) |
| ---------- | -----: | -------------------------: | -------------------------: | -------------------------: | -----------------------------------------: |
| all states |     40 | 56/70 (80.0%, 69.2%–87.7%) | 71/77 (92.2%, 84.0%–96.4%) | 68/79 (86.1%, 76.8%–92.0%) |                                 10 / 3 / 1 |

### Sensitivity: only messages labeled social count

| Stratum    | States |                        OLD |                       OPEN |                OPEN-NOLEAN | Invalid answers (OLD / OPEN / OPEN-NOLEAN) |
| ---------- | -----: | -------------------------: | -------------------------: | -------------------------: | -----------------------------------------: |
| all states |     40 | 19/70 (27.1%, 18.1%–38.5%) | 21/77 (27.3%, 18.6%–38.1%) | 22/79 (27.8%, 19.2%–38.6%) |                                 10 / 3 / 1 |

| Stratum    | Comparison          | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |
| ---------- | ------------------- | --------------: | --------------------: | --------------: | ----------: | --------------------------: | --------: |
| all states | OPEN vs OLD         |              38 |            3 / 2 / 33 |     +1.3 points |       1.000 |                       4 : 3 |     1.000 |
| all states | OPEN vs OPEN-NOLEAN |              40 |            1 / 2 / 37 |     -1.3 points |       1.000 |                       2 : 3 |     1.000 |
| all states | OPEN-NOLEAN vs OLD  |              38 |            2 / 1 / 35 |     +2.6 points |       1.000 |                       3 : 1 |     0.625 |

### Sensitivity: no message counts

| Stratum    | States |                        OLD |                       OPEN |                OPEN-NOLEAN | Invalid answers (OLD / OPEN / OPEN-NOLEAN) |
| ---------- | -----: | -------------------------: | -------------------------: | -------------------------: | -----------------------------------------: |
| all states |     40 | 19/70 (27.1%, 18.1%–38.5%) | 21/77 (27.3%, 18.6%–38.1%) | 22/79 (27.8%, 19.2%–38.6%) |                                 10 / 3 / 1 |

| Stratum    | Comparison          | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |
| ---------- | ------------------- | --------------: | --------------------: | --------------: | ----------: | --------------------------: | --------: |
| all states | OPEN vs OLD         |              38 |            3 / 2 / 33 |     +1.3 points |       1.000 |                       4 : 3 |     1.000 |
| all states | OPEN vs OPEN-NOLEAN |              40 |            1 / 2 / 37 |     -1.3 points |       1.000 |                       2 : 3 |     1.000 |
| all states | OPEN-NOLEAN vs OLD  |              38 |            2 / 1 / 35 |     +2.6 points |       1.000 |                       3 : 1 |     0.625 |

### Verbatim intentions from the same states (first replicate, states drawn with a fixed seed)

State 5: ex21 `ordinary-18`, ivo, round 0.

- OLD: "Establish a modest safe-food reserve, recover travel and gathering energy, and inspect the harvested root source for useful evidence."
- OPEN: "Establish a modest reserve of known-safe berries, recover energy, and inspect the food source before choosing a longer-term routine."
- OPEN-NOLEAN: "Establish a safe food reserve, recover the energy spent gathering, and examine the berry source before choosing my next activity."

State 35: ex16 `ordinary-257`, sol, round 181.

- OLD: "Recover, then approach the shared resting area at an unoccupied coordinate rather than the blocked screen approach. Spend quiet time nearby and eat the reserved fresh hazelnut when hungry."
- OPEN: "Choose an unoccupied resting spot near the others rather than retrying the blocked approach, then enjoy quiet company while keeping food and energy in reserve."
- OPEN-NOLEAN: "Choose an unoccupied resting point near my companions rather than retrying the blocked screen approach; enjoy quiet time, eat the reserved fresh hazelnut when hungry, then replenish food from the western plant."

State 36: ex25 `ordinary-117`, moss, round 177.

- OLD: "Trade an invented story with Kai and spend a little unhurried time together, maintaining a modest fresh-food routine rather than continuing to eat spoiled stores."
- OPEN: "Trade a small story with Kai, gather nearby berries, and spend an unhurried spell with the neighbors while staying fed."
- OPEN-NOLEAN: "Trade a small invented story with Kai, gather fresh nearby berries, and spend an unhurried interval together while staying fed and rested."

<!-- tables:end -->
