# PR-58: Decision replay on archived inputs

## Requirement summary

The user asked for large-sample, single-decision counterfactuals on archived inputs, to test the two main claims: that one goal sentence changes behavior (R1), and that names, tales and melodies are transmitted between people (R2). No new world simulation runs and no archive changes. This plan covers the tool and the preregistration; the experiments follow in their own pull requests.

## Requirements

- R1: `pnpm experiment:replay` (`scripts/decision-replay.ts`) loads an archived ordinary call, rebuilds its request, applies an optional edit, sends it through the existing plan-funded transport with the archive's model, parses the answer with the existing parsers and stores the raw answer text and the parsed plan.
- R2: an unmodified input gives the request that run sent. The request is built from the archive's retained source revision. It is compared with current code, with the recorded request measure (bytes and tokens per module) and with the instructions that the server echoed.
- R3: `goal(arm)`, `ablate(item)` and `swap(item, replacement)` are pure functions with unit tests. Every edited request is checked against the unedited one and the tool fails if anything outside the intended span changed, or if a trace of an ablated item remains.
- R4: `docs/presentation/replay-prereg.md` and `replay-prereg.json` fix the samples, arms, replicates, outcome rules, analysis and falsification criteria. They are committed before the first model call, and the runner refuses to start when they are changed or uncommitted.
- R5: every model call is written to a ledger before it is sent. The ledger limit is 650 calls including retries, probes and annotation.
- R6: a transport failure waits for retry-after plus 60 seconds, with at most 6 recoveries in 60 minutes. Three rejected outputs in a row stop the run.
- R7: no model call in this pull request, no change to simulator prompts and no change under `experiment/exN`.

## Scope and exclusions

- Audio and music visuals are out of scope.
- The simulator, world-core and viewer are not changed.

## Acceptance criteria

- The fidelity check passes for every ordinary call of every sampled archive.
- The sample in the preregistration is reproduced from the archives by a unit test.
- `pnpm validate` passes.

## Results

- R1, R2: for all 1,963 ordinary calls of ex16, ex18–ex26 the request from the retained source equals the one from current code and the recorded request measure. The server echo (model, instructions, output limit, schema) equals it for all 1,958 calls that have one. The archives hold no hash of the sent bytes; the user input itself is not echoed.
- R3: the goal edit also covers `packet.goal` and the `longContext` goal markers, because the request repeats the goal there. Each arm equals the request the simulator builds under that goal.
- R4: 40 states and 8 transmission cases are fixed. The user allowed up to 12 cases; 4 label cases and 4 melodies were taken because three recorded decisions can answer with queries that need further calls.
- R5, R6: covered by tests with a fake transport. No model call was made.

## Limitations

- No old-goal run has an eligible low-satiety or late state, so strata and the goal of the source run are tied to each other.
- The response bodies of the replays will stay outside git; the repository keeps the complete answer texts and the hashes of the bodies.
