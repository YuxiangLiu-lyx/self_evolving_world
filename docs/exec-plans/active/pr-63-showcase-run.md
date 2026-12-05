# PR-63: showcase run ex27, stage archives and presentation material

## Requirement summary

The user asked for one showcase run of 24–48 hours under the design of
[PR-62](../completed/pr-62-showcase-design.md), plus presentation material from it. The run
`ex27` started on 2026-12-03 at 19:06 America/New_York. It is pinned to its own worktree (branch
`exp/showcase-run`, start commit `16f8550`) and driven by the supervisor. This plan covers:

- the stage archives at rounds 80, 160 and 240;
- the final archive;
- the material built from them.

## Requirements

- R1: Run ex27 under the frozen design until round 300, the hard budget (1,375 calls, 12.6M tokens) or the freeze deadline of 2026-12-06 18:00 America/New_York, whichever comes first, without changing its configuration.
- R2: Open a stage-archive PR at each sealed window (80, 160, 240) and at the end. Each committed stage archive is never changed. Development packages of the run merge with their stage.
- R3: Fix a code bug that causes a restart in its own PR. Resume from the latest checkpoint and record the fix as a deviation in the next stage.
- R4: Each stage PR carries a companion behavioral analysis and lists restarts, handoffs, budget and first contacts.
- R5: Evidence: the existing blinded annotation on the archive. Every positive used in the presentation is verified against the archive and added to `human-check.md` as unchecked.
- R6: Observatory and story pages for the run, including a settlement map with movement trails over time and first-contact markers.
- R7: Three to five new cinema shots, added to the talk cut and recorded at 1080p:
  - the four settlements at the start;
  - the cold-basin group's struggle and what grew from it;
  - the solitary agent's work;
  - the first meeting and any cross-group transmission;
  - a closing stats card.
- R8: `highlights.md` and `demo-script.md` updated; null results are reported plainly.

## Scope and exclusions

- No change to the run's configuration or to any earlier archive.
- Material is built in the main checkout; the run's worktree only runs the run, its handoffs and its stage commits.

## Acceptance criteria

- Each stage PR passes `pnpm validate` and CI on a branch from main that contains the stage commit.
- The final report answers questions a–f of the design with evidence ids.

## Progress

### Stage 1: rounds 1–80 (sealed 2026-12-04 05:54 UTC)

- **Commits:** the stage commit is `a3fdf72` on `exp/showcase-run`. The run's worktree was pinned at `16f8550` when the run started.
- **Development handoffs:** four, each accepted and installed at the round shown:
  - round 21, Ivo: `prepare-food-portions@1`;
  - round 45, Ivo: `assemble-weather-shelter@1`;
  - round 46, Edda: `controlled-exertion@1`;
  - round 76, Lin: `separate-accessible-bark@1`.
- **Archive check:** before each submission, archives ex15, ex16, ex22, ex24, ex25 and ex26 were replayed with the new code; all were unchanged.
- **Restarts:** none. Two transport failures without a response, each recovered after the required wait. One technical pause at round 21, after two rejected outputs in a row from Ivo, recovered without a model call (`technical-pauses/round-21`).
- **Analysis:** [stage 1 behavioral analysis](../../../experiment/analyses/ex27/pr-63-showcase-run-80.md).
- **Budget:** 441 calls and 3,056,469 tokens of the hard budget (1,375 calls, 12.6M tokens).
  - Ordinary calls run at about 5.5 per round. At that rate the cap of 1,260 ordinary calls binds near round 230, before round 300. The budget is frozen, so the run will stop there if the rate holds.
- **First contacts between groups:** none through round 80.
- **Settlement map (R6):** the observatory's settlement map panel (`observatory.html?experiment=ex27#settlement-map`) draws trails and first contacts from the verified replay through the shown round, and the story page links to it. For slides, [showcase-map.png](../../presentation/showcase-map.png) shows rounds 0–80; `pnpm showcase:map` regenerates it after each stage.
- **Cinema shots (R7):** two of the planned shots are in the cinema and its talk cut. "Four settlements" (shot 6, rounds 0–65) opens on the meadow four and cuts to Sol's name, Kai's invitation, Tarn in the cold basin, Juno alone inside the cave and Ivo's and Wren's messages. "The showcase in numbers" (shot 7) is the closing card; the build computes it from the archive through the last recorded round. Through round 80 it shows 10 people (Pell due at round 105, Nia at 180), 10 alive, 4 capabilities grown and 3,737 tokens per actor-round, against ex15's 3,143 and ex16's 2,062 by the same measure. The card counts the 439 calls archived in `execution.json` (2,989,233 tokens); the budget line above is the run's ledger. The shots are not yet recorded at 1080p, and `demo-script.md` does not mention them yet (R8).
- **Deviations:** the open preflight became a report instead of a gate ([PR #61](https://github.com/YuxiangLiu-lyx/self_evolving_world/pull/61)). This was merged before the first model call, so the run's configuration is unchanged.

### Stage 2: rounds 81–160 (in progress)

- **Rejection stop at round 86** (2026-12-04 09:22 UTC): three rejected outputs in a row from Edda. The run recovered without a model call after the second (`technical-pauses/round-86`) and stopped at the third.
  - `ordinary-493`: a `tell` text of 249 characters; the interface allows 240.
  - `ordinary-494` and `ordinary-495`: the plan omitted `preferences`, which the request lists as required, so validation answered "Expected the registered task plan shape."
  - The cause was the model's output. Validation behaved as specified: all 15 plan-shape rejections in ex27 through round 86 are the same omission of `preferences`.
- **Deviations:** the documented `resume` could not pass a rejection stop, because the rebuilt state met the stop rule again at once and stopped without a call. The fix (branch `fix/showcase-rejection-review`) lets `resume` record the review in `reviewed-rejections.json`. The next worker then recovers as from a rejection below the rule, with no model call: the actor decides again, and the stop rule counts rejected outputs from the review on. The recovery is kept in `technical-pauses/round-86-2`. The stop had also sealed the archive as final, and the first resume did not reopen it, so the first submission of `development-9` failed the viewer build ("Unexpected experiment artifacts: ex27") and counts as a failed development attempt. The fix now reopens such a sealed archive, as extending a window does, when a worker continues the run or recovers from a reviewed stop. The fix touches only `scripts/long-showcase*.ts`, which are outside the run's runtime identity; the prompts, configuration and budget are unchanged. The run resumes from its newest checkpoint (26, at round 86).
