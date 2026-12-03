# PR-59: R1, does one sentence change behavior?

## Requirement summary

The user asked for 40 archived decision states to be decided again under three goal sentences, as preregistered in [`replay-prereg.md`](../../presentation/replay-prereg.md), and for a report that states a weak or null result plainly.

## Requirements

- R1: ask the 240 preregistered decisions (40 states, OLD, OPEN and OPEN-NOLEAN, 2 replicates) with the model of the archives. The preregistration does not change after the first call.
- R2: label the planned messages blind to the arm, label a random 20% again from the text, and report the agreement.
- R3: report the primary outcome per arm with Wilson intervals, the paired comparisons, every stratum, invalid answers per arm and the safety outcome in low-satiety states.
- R4: keep every answer, `results.json` and `report.md` in `experiment/analyses/replay/r1-goal/` and every call in the ledger.
- R5: show verbatim intentions of all arms from the same states.
- R6: list deviations from the preregistration.

## Scope and exclusions

- No new world simulation, no change under `experiment/exN`, no simulator prompt change.
- R2 (transmission), R3 (another model) and the live demonstration follow separately.

## Acceptance criteria

- `pnpm experiment:replay verify r1` rebuilds every stored request and parses every stored answer to the stored result.
- `pnpm validate` passes.

## Results

- R1: 240 of 240 decisions, 245 calls with 5 recovered transport failures. The preregistration file is unchanged.
- R2: nine messages labeled (5 location, 4 knowledge). The coding agent labeled 2 of them again from the text; 1 label agreed. Two items are too few to estimate agreement.
- R3: the preregistered reading is "weak", and the effect is close to zero: OLD 19/70, OPEN 23/77, OPEN-NOLEAN 24/79; OPEN minus OLD +1.3 points, 3 states higher, 2 lower, 33 tied, p = 1.000. In low-satiety states every valid OLD and OPEN plan seeks food. Invalid answers: 10, 3 and 1 of 80.
- R4: `experiment/analyses/replay/r1-goal/` and `experiment/analyses/replay/call-ledger.json` (246 of 650 calls, one of them for the message labels).
- R5: three states drawn with the fixed seed, in the report.
- R6: no deviation in samples, arms, number of answers, rules or tests. Analyses added after the results are marked post hoc in the report.

## Consequence for the claim

The claim "the goal sentence drives non-survival behavior" is not supported for single decisions. [`report.md`](../../../experiment/analyses/replay/r1-goal/report.md) states what may still be said. The presentation texts are updated with the demonstration, after R2.
