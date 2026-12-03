# PR-60: R2, is culture transmitted? (and optional R3)

## Requirement summary

The user asked whether a person who adopted a name, tale or melody did so because the item was in the input. Eight archived decisions are asked again with the item, without it and with a replacement, as preregistered in [`replay-prereg.md`](../../presentation/replay-prereg.md). If calls remain, R3 checks whether another model gives the same picture for R1.

## Requirements

- R1: ask the 192 preregistered decisions (8 cases, ORIGINAL, ABLATED and SWAPPED, 8 replicates) with the model of the archives, at most 288 calls including follow-up queries and retries.
- R2: report the adoption rate per case and arm with raw counts, the pooled difference between original and ablated, and how often the swapped arm adopts the replacement.
- R3: read each case by the preregistered criteria (uninformative, transmitted, fails) and state plainly which cases do not support the claim.
- R4: if at least 45 calls remain, probe with at most 5 calls whether the transport accepts another model, and if so ask OLD and OPEN for the 20 preregistered states once. Otherwise write one line.
- R5: keep every answer, `results.json` and `report.md` below `experiment/analyses/replay/` and every call in the ledger.
- R6: list deviations from the preregistration.

## Scope and exclusions

- No new world simulation, no change under `experiment/exN`, no simulator prompt change.
- The live demonstration and the presentation texts follow in their own pull request.

## Acceptance criteria

- `pnpm experiment:replay verify r2` (and `r3` if run) rebuilds every stored request and parses every stored answer to the stored result.
- `pnpm validate` passes.

## Results

- R1: 192 of 192 decisions, 196 calls (3 follow-up query calls and 1 recovered transport failure), limit 288.
- R2, R3: per case the readings are 4 transmitted, 1 fails, 3 uninformative. Pooled, the recorded item is adopted in 33 of 64 original and 11 of 64 ablated answers (Fisher p 0.000074), mostly because of the two tales. The replacement is adopted in 14 of 64 swapped answers, 8 of them in one case.
- Two of the four melody cases do not show transmission. In `melody-bram-copies-lin` the phrase also appears without the source (5 of 8) and after the swap (7 of 8), although the case meets the preregistered margin; the report says that this reading goes against the claim and was made after the results.
- R4: one probe (`gpt-6.2-sol` answered), 40 decisions and 1 label call. Preregistered reading "weak": +15.8 points, 3 higher, 0 lower, 16 tied, p = 0.250.
- R5: `experiment/analyses/replay/r2-transmission/`, `r3-model/` and the ledger at 484 of 650 calls.
- R6: no deviation in cases, arms, number of answers, rules or tests. Readings added after the results are marked in the reports.

## Consequence for the claims

Names and melodies must not be presented as shown transmission. [`r2-transmission/report.md`](../../../experiment/analyses/replay/r2-transmission/report.md) states what may be said. The presentation texts are updated with the demonstration.
