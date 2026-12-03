# PR-61: live demonstration of the decision replays

## Requirement summary

The user asked for a live demonstration of R1 and R2 with an offline fallback, and for the presentation texts to state the results of R1–R3 plainly.

## Requirements

- R1: `pnpm experiment:replay --demo` asks one R1 state twice, OLD then OPEN, and prints each intention and plan in large plain text.
- R2: `--demo r2` does the same for the best R2 case, as recorded and then ablated.
- R3: `--cached` prints the stored answers with no model call. A failed live call also falls back to the stored answer, and every answer is labeled live or stored.
- R4: live calls are written to the call ledger and count toward its limit.
- R5: [`highlights.md`](../../presentation/highlights.md) and [`demo-script.md`](../../presentation/demo-script.md) are updated, and every new claim is an unchecked item in [`human-check.md`](../../presentation/human-check.md).

## Scope and exclusions

- No change to the viewer, the simulator, the archives or the preregistration.
- The run reports of the culture program stay as written.

## Results

- R1–R3: `scripts/decision-replay-demo.ts`, with tests in `scripts/decision-replay-demo.test.ts`. Each mode was run once live; R2 took 54 seconds. The state is number 36, one of the three that the seeded draw of the R1 report shows, and the only one of them whose plans speak to somebody. The R2 case is the one with the largest difference between the original and the ablated arm. Each demonstration ends with the result of the whole experiment, because a single answer pair cannot show it.
- R4: four demonstration calls, ledger at 488 of 650.
- R5: done. Quotes of the new items were matched against the stored answers by a script.

## Limitations

- A live demonstration changes the tracked call ledger. The live answers are stored in the git-ignored `validation-results/replay/demo/`.
- The live answers differ from run to run. The numbers on the last screen are the stored results.
