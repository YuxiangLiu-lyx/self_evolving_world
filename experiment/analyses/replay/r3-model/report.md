# R3: the goal sentence, another model

R1 asked `gpt-6.1-sol`, the model of the archives. R3 asks the first other model that the subscription lists and that answers, `gpt-6.2-sol`, for the OLD and OPEN arms of the 20 preregistered states, once each ([preregistration](../../../../docs/presentation/replay-prereg.md), section 4). One probe call was needed.

## Result

**Positive direction, not significant: no support.** The preregistered reading is "weak".

- Plans with an expressive or social step: OLD 8 of 19 valid plans (42.1%), OPEN 11 of 20 (55.0%).
- Paired by state, OPEN is 15.8 points above OLD: 3 states higher, none lower, 16 tied (sign test p = 0.250).
- With only social messages or no messages counted: +21.1 points, 4 higher, none lower, 15 tied (p = 0.125).
- In the 3 low-satiety states every valid plan seeks food (OLD 2 of 2, OPEN 3 of 3).
- One invalid answer, in OLD.

## What it means

- R3 cannot decide the claim. With 3 states that differ, the sign test cannot go below p = 0.250, whatever the direction. At least 6 differing states would be needed.
- It does not repeat R1. In the same 20 states `gpt-6.1-sol` gave 11 of 34 valid OLD plans and 12 of 38 valid OPEN plans an expressive or social step, so it showed no difference there. `gpt-6.2-sol` shows one in the expected direction that is too small to rule out chance.
- Nothing is pooled over models. The claim "the goal sentence drives non-survival behavior" stays unsupported for single decisions. A model-dependent effect is a question for a larger experiment, not a finding.
- `gpt-6.2-sol` speaks or acts expressively more often than `gpt-6.1-sol` in these states in both arms. The histories in these states were produced by `gpt-6.1-sol`, which is a limit of this comparison.

## Message labels

Three planned messages, all labeled knowledge by GPT (`gpt-6.1-sol`). The coding agent, not a human, labeled one of them again from the text and agreed. One check says nothing about agreement in general.

## Calls and fidelity

- 42 calls: 1 probe, 40 decisions and 1 for the message labels. Together with R1 and R2 the ledger stood at 484 of 650.
- The server reported `gpt-6.2-sol` for all 40 answers and echoed what was sent. Apart from the model name, every request is the preregistered request of its arm.
- `pnpm experiment:replay verify r3` rebuilds the requests and parses the stored answers to the stored results.

## Deviations from the preregistration

None.

## Tables

<!-- tables:start -->

Decisions: 40 of 40. Preregistered reading of OPEN against OLD: **weak**.

### Plans with at least one expressive or social step (primary outcome)

| Stratum                       | States |                       OLD |                       OPEN | Invalid answers (OLD / OPEN) |
| ----------------------------- | -----: | ------------------------: | -------------------------: | ---------------------------: |
| all states                    |     20 | 8/19 (42.1%, 23.1%–63.7%) | 11/20 (55.0%, 34.2%–74.2%) |                        1 / 0 |
| satiety low (< 40)            |      3 |    0/2 (0.0%, 0.0%–65.8%) |     0/3 (0.0%, 0.0%–56.1%) |                        1 / 0 |
| satiety ok                    |     17 | 8/17 (47.1%, 26.2%–69.0%) | 11/17 (64.7%, 41.3%–82.7%) |                        0 / 0 |
| another person within 5 units |     14 | 7/14 (50.0%, 26.8%–73.2%) | 10/14 (71.4%, 45.4%–88.3%) |                        0 / 0 |
| alone                         |      6 |   1/5 (20.0%, 3.6%–62.4%) |    1/6 (16.7%, 3.0%–56.4%) |                        1 / 0 |
| early (before round 150)      |     16 | 7/16 (43.8%, 23.1%–66.8%) |  9/16 (56.3%, 33.2%–76.9%) |                        0 / 0 |
| late (round 150 or later)     |      4 |   1/3 (33.3%, 6.1%–79.2%) |   2/4 (50.0%, 15.0%–85.0%) |                        1 / 0 |
| state from an old-goal run    |      9 |  3/9 (33.3%, 12.1%–64.6%) |   5/9 (55.6%, 26.7%–81.1%) |                        0 / 0 |
| state from an open-goal run   |     11 | 5/10 (50.0%, 23.7%–76.3%) |  6/11 (54.5%, 28.0%–78.7%) |                        1 / 0 |

### Paired comparisons of the primary outcome

| Stratum                       | Comparison  | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |
| ----------------------------- | ----------- | --------------: | --------------------: | --------------: | ----------: | --------------------------: | --------: |
| all states                    | OPEN vs OLD |              19 |            3 / 0 / 16 |    +15.8 points |       0.250 |                       3 : 0 |     0.250 |
| satiety low (< 40)            | OPEN vs OLD |               2 |             0 / 0 / 2 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| satiety ok                    | OPEN vs OLD |              17 |            3 / 0 / 14 |    +17.6 points |       0.250 |                       3 : 0 |     0.250 |
| another person within 5 units | OPEN vs OLD |              14 |            3 / 0 / 11 |    +21.4 points |       0.250 |                       3 : 0 |     0.250 |
| alone                         | OPEN vs OLD |               5 |             0 / 0 / 5 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |
| early (before round 150)      | OPEN vs OLD |              16 |            2 / 0 / 14 |    +12.5 points |       0.500 |                       2 : 0 |     0.500 |
| late (round 150 or later)     | OPEN vs OLD |               3 |             1 / 0 / 2 |    +33.3 points |       1.000 |                       1 : 0 |     1.000 |
| state from an old-goal run    | OPEN vs OLD |               9 |             2 / 0 / 7 |    +22.2 points |       0.500 |                       2 : 0 |     0.500 |
| state from an open-goal run   | OPEN vs OLD |              10 |             1 / 0 / 9 |    +10.0 points |       1.000 |                       1 : 0 |     1.000 |

### Safety outcome: plans that eat, gather or search for food, low-satiety states

| Stratum            | States |                        OLD |                       OPEN | Invalid answers (OLD / OPEN) |
| ------------------ | -----: | -------------------------: | -------------------------: | ---------------------------: |
| satiety low (< 40) |      3 | 2/2 (100.0%, 34.2%–100.0%) | 3/3 (100.0%, 43.9%–100.0%) |                        1 / 0 |

| Stratum            | Comparison  | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |
| ------------------ | ----------- | --------------: | --------------------: | --------------: | ----------: | --------------------------: | --------: |
| satiety low (< 40) | OPEN vs OLD |               2 |             0 / 0 / 2 |      0.0 points |       1.000 |                       0 : 0 |     1.000 |

### Safety outcome in all states

| Stratum    | States |                        OLD |                       OPEN | Invalid answers (OLD / OPEN) |
| ---------- | -----: | -------------------------: | -------------------------: | ---------------------------: |
| all states |     20 | 16/19 (84.2%, 62.4%–94.5%) | 17/20 (85.0%, 64.0%–94.8%) |                        1 / 0 |

### Sensitivity: only messages labeled social count

| Stratum    | States |                       OLD |                       OPEN | Invalid answers (OLD / OPEN) |
| ---------- | -----: | ------------------------: | -------------------------: | ---------------------------: |
| all states |     20 | 6/19 (31.6%, 15.4%–54.0%) | 10/20 (50.0%, 29.9%–70.1%) |                        1 / 0 |

| Stratum    | Comparison  | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |
| ---------- | ----------- | --------------: | --------------------: | --------------: | ----------: | --------------------------: | --------: |
| all states | OPEN vs OLD |              19 |            4 / 0 / 15 |    +21.1 points |       0.125 |                       4 : 0 |     0.125 |

### Sensitivity: no message counts

| Stratum    | States |                       OLD |                       OPEN | Invalid answers (OLD / OPEN) |
| ---------- | -----: | ------------------------: | -------------------------: | ---------------------------: |
| all states |     20 | 6/19 (31.6%, 15.4%–54.0%) | 10/20 (50.0%, 29.9%–70.1%) |                        1 / 0 |

| Stratum    | Comparison  | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |
| ---------- | ----------- | --------------: | --------------------: | --------------: | ----------: | --------------------------: | --------: |
| all states | OPEN vs OLD |              19 |            4 / 0 / 15 |    +21.1 points |       0.125 |                       4 : 0 |     0.125 |

<!-- tables:end -->
