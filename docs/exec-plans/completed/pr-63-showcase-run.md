# PR-63: showcase run ex27, stage archives and presentation material

## Requirement summary

The user asked for one showcase run of 24–48 hours under the design of
[PR-62](../completed/pr-62-showcase-design.md), plus presentation material from it. The run
`ex27` started on 2026-12-03 at 19:06 America/New_York. It is pinned to its own worktree (branch
`exp/showcase-run`, start commit `16f8550`) and driven by the supervisor. This plan covers:

- the stage archives at rounds 80, 160 and 240;
- the final archive;
- the material built from them.

- Experiment reuse: ex27 — the user asked for this one showcase run with a stage-archive PR at rounds 80, 160 and 240 and at the end (R2); each later stage extends the ex27 archive, and the run preserves every earlier window's bytes under `windows/through-N/`.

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

### Stage 2: rounds 81–160 (sealed 2026-12-05 18:26 UTC)

- **Commits:** the stage commit is `b72df07` on `exp/showcase-run`. Before it come one code commit per accepted development, from `1dd4615` (development-5) to `f67db38` (development-27), the round-86 archive commit `f7b6ac9` and the two resume-fix commits `16182a3` and `58fba66` (see Deviations). The run continued past round 160 at 18:28 UTC with `continue`.
- **Development handoffs:** twenty-three attempts, development-5 to development-27. Development-9 failed the viewer build after the round-86 stop (see Deviations). The other twenty-two were accepted and installed 25 run-scoped packages:
  - round 80, Rook: `place-thermal-insulation@1`;
  - round 81, Rook: `tend-small-warming-fire@1`;
  - round 83, Rook: `passive-thermal-contact@1`;
  - round 84, Edda: `percussion-fire-start@1`;
  - round 87, Edda: `assess-friction-ignition@1`;
  - round 88, Tarn: `assess-cold-response@1`;
  - round 91, Edda: `reserve-thermoregulation@1`;
  - round 125, Rook: `scan-local-surroundings@1`;
  - round 128, Rook: `assess-food-acquisition@1`;
  - round 130, Rook: `examine-material-by-hand@1`;
  - round 135, Tarn: `examine-material-by-touch@1` (and a kernel `reuse` of `tend-small-warming-fire` for Ivo);
  - round 136, Tarn: `assess-fasting-metabolism@1` (and a kernel `reuse` of `scan-local-surroundings` for Edda);
  - round 137, Rook: `mobilize-physiological-reserves@1`;
  - round 138, Wren and Rook: `prepare-insulating-material@1`, `search-surfaces-by-touch@1`;
  - round 139, Rook: `apply-basal-fuel-support@1`;
  - round 140, Wren and Tarn: `bounded-measured-exertion@1`, `inspect-plant-tissue@1`;
  - round 143, Edda: `audible-vocal-signal@1`;
  - round 145, Ivo: `bounded-metabolic-rewarming@1`;
  - round 147, Wren and Ivo: `bounded-reserve-heat-control@1`, `bounded-stationary-exertion@1`;
  - round 149, Kai: `capacity-checked-stationary-exertion@1`;
  - round 150, Wren: `bounded-local-thermal-protection@1`;
  - round 152, Wren: `bounded-friction-ignition@1`.
  - Most packages assess or bound a cold or hunger response and refuse what the world does not represent, before any cost. Each declaration review states what was grounded, what stayed unresolved and what the person gets now.
- **Archive check:** before each submission, archives ex13, ex15, ex16, ex21, ex22, ex24, ex25 and ex26 were replayed with the new code; all were unchanged. `pnpm build` and the full `pnpm test` passed for every declaration.
- **Stops, restarts and pauses:**
  - Three rejection stops, at rounds 86, 115 and 137, each from three plan outputs in a row without the required `preferences` field. Each was reviewed and resumed from its checkpoint (below and Deviations).
  - No supervisor restarts. One transport failure without a response in this window (2026-12-05 06:36 UTC), recovered after the required wait.
  - Technical pauses, each recovered without a model call: rounds 83, 86 (two), 102, 115 (two), 129, 132, 134, 137 (three) and 140.
- **Analysis:** [stage 2 behavioral analysis](../../../experiment/analyses/ex27/pr-63-showcase-run-160.md).
- **Budget:** the run's ledger counts 1,095 calls and 9,054,254 tokens of the hard budget (1,375 calls, 12.6M tokens), including the reservations of three transport failures without a response. `execution.json` archives 1,092 calls and 8,949,648 tokens.
  - Rounds 140–160 used about 9.7 calls a round, with many development handoffs. At that rate the call cap binds near round 190, before the round-240 window and before the freeze deadline. The budget is frozen, so the run will stop there if the rate holds.
- **First contacts between groups:** one. Moss and Sol of the meadow saw Pell when Pell arrived at round 105; Lin first saw Pell at round 121 (`event-121-world-2459`). The four original settlements never came into sight of each other through round 160.
- **Deaths:** three, all from starvation, each followed by a return to the spawn point: Rook at round 141 (`event-141-world-3007`), Tarn at round 143 (`event-143-world-3057`) and Edda at round 148 (`event-148-world-3163`). All 11 people were alive at round 160.
- **Cinema card (R7):** through round 160 the closing card shows 11 people (Pell joined at round 105, Nia due at round 180), 11 alive after 3 deaths each followed by a return, 29 capabilities grown (15 used successfully) and 5,408 tokens per actor-round (the 8,949,648 tokens archived in `execution.json` over 1,655 actor-rounds), against 3,737 through round 80. With round-160 data the capability list no longer fitted the frame; [PR #68](https://github.com/YuxiangLiu-lyx/self_evolving_world/pull/68) folds the least-used rows into one summary row.
- **Rejection stop at round 86** (2026-12-04 09:22 UTC): three rejected outputs in a row from Edda. The run recovered without a model call after the second (`technical-pauses/round-86`) and stopped at the third.
  - `ordinary-493`: a `tell` text of 249 characters; the interface allows 240.
  - `ordinary-494` and `ordinary-495`: the plan omitted `preferences`, which the request lists as required, so validation answered "Expected the registered task plan shape."
  - The cause was the model's output. Validation behaved as specified: all 15 plan-shape rejections in ex27 through round 86 are the same omission of `preferences`.
- **Rejection stop at round 115** (2026-12-05 07:47 UTC): Tarn, `ordinary-687` to `ordinary-689`, each "Expected the registered task plan shape." with only `preferences` missing. Through round 115 ex27 had 30 rejected outputs: 26 plan-shape rejections, all the same omission, and 4 `tell` texts over 240 characters. No harness change. Resumed at 07:49 UTC; Tarn decided again and `ordinary-690` was accepted (`technical-pauses/round-115-2`).
- **Rejection stop at round 137** (2026-12-05 11:03 UTC): Rook, `ordinary-853` to `ordinary-855`, the same omission. Through round 137 ex27 had 45 rejected outputs: 41 plan-shape rejections, all the same omission, and 4 `tell` texts over 240 characters. No harness change. Resumed at 11:04 UTC; `ordinary-856` was rejected again for the same omission, then `ordinary-857` was accepted (`technical-pauses/round-137-2`, `-3`).
- **Development decisions recorded in the declarations:**
  - development-21: `inspect-plant-tissue@1` charges 2 energy for an extraction, not the proposed 1, because the committed transfer is the real `forest.gather` handler at 2 energy a unit; a 1-energy extraction would be a cheaper copy of gather.
  - development-22: the event the specification calls `vocal-attempt` is `speech-attempt`, because `long-ex25-vocal-music.test.ts` reserves the `vocal-` prefix for that package.
  - development-24: the two developers disagreed on whether the experience system can express the reviewed information award. Wren's package implements it as a package satisfaction rule (0.04, decaying 0.002 a round, once per distinct result), which shows that it can. The reviewer reworded Ivo's declaration review to its accurate reason: no verified new personal finding exists while that trial is unavailable.
  - development-27: `long-ex27-local-protection.test.ts` asserted exactly 170 packages, which any later registration breaks; it now asserts at least 170 and keeps its position and digest checks.
- **Deviations:**
  - **The round-86 resume fix.** The documented `resume` could not pass a rejection stop, because the rebuilt state met the stop rule again at once and stopped without a call. The fix ([PR #66](https://github.com/YuxiangLiu-lyx/self_evolving_world/pull/66)) lets `resume` record the review in `reviewed-rejections.json`. The next worker then recovers as from a rejection below the rule, with no model call: the actor decides again, and the stop rule counts rejected outputs from the review on. The recovery is kept in `technical-pauses/round-86-2`. The stop had also sealed the archive as final, and the first resume did not reopen it, so the first submission of `development-9` failed the viewer build ("Unexpected experiment artifacts: ex27") and counts as a failed development attempt. The fix now reopens such a sealed archive, as extending a window does, when a worker continues the run or recovers from a reviewed stop. The fix touches only `scripts/long-showcase*.ts`, which are outside the run's runtime identity; the prompts, configuration and budget are unchanged. The run resumes from its newest checkpoint (26, at round 86).
  - **Authorization of the resumes after rejection stops.** The user's request after the round-86 stop (2026-12-05) said: "Resume from the latest valid checkpoint with the documented resume command. Then confirm that rounds advance past 86 and that supervisor.json shows "stopped": null." For the rest of the run it said: "React immediately to any stop, any development handoff waiting more than 90 minutes, or any login or usage-limit error." The explicit resume instruction named only the stop at round 86.
    - The resume after the stop at round 115 rested on the second instruction and on the procedure in `docs/presentation/showcase-design.md` (Run procedure, item 4: "If the cause is the model's output, `resume` records the review and the actor decides again"), after the same review found the model's output as the cause. It was not separately authorized by the user.
    - After that resume the user was asked whether later stops caused only by model output should be resumed or should wait, with the stated default of reviewing and resuming. No answer had arrived when the stop at round 137 came, so it was resumed under that default after the same review. It was not separately authorized by the user either.
    - **Retroactive approval (2026-12-06).** After the run froze, the user retroactively approved the resumes after the model-output rejection stops at rounds 115 and 137. Both resumes are now authorized. The open question is closed: it was never answered during the run, no rejection stop followed the one at round 137, and the run is final, so no later stop remains to decide.

### Stage 3 and end: rounds 161–180 (final, frozen 2026-12-05 21:17 UTC)

- **End of the run:** the World Agent call budget (`budgets.world`, 115) was spent by `world-1220` at round 174. At round 180 Nia's first decision was a request, which needs a World Agent review, so the run froze there at 2026-12-05 21:17 UTC and the archive was sealed as final; Nia's request was never reviewed (`manifest.json` status `completed`, 180 steps). The round-240 window and the freeze deadline were not reached, so this final PR replaces the round-240 stage PR (R2). Stage 2 projected that the ordinary call cap would bind near round 190; the World Agent budget bound first. The run was not resumed and cannot be continued.
- **Commits:** the final archive commit is `7f6f381` on `exp/showcase-run`. Before it come one code commit per accepted development: `14155c0` (development-28), `4ca8642` (development-29) and `4d073e3` (development-30). The final archive was committed 7 minutes after the stop.
- **Development handoffs:** three, each accepted and installed at the round shown:
  - round 163, Kai: `stationary-cold-thermogenesis@1`;
  - round 164, Rook: `search-vegetation-by-touch@1`;
  - round 169, Ivo: `capacity-bounded-sustained-work@1`.
- **Archive check:** before each submission, archives ex13, ex15, ex16, ex21, ex22, ex24, ex25 and ex26 were replayed with the new code; all were unchanged. `pnpm build` and the full `pnpm test` passed for every declaration.
- **Stops, restarts and pauses:** no stop before the budget and no supervisor restart. One technical pause at round 168 after two rejected outputs, recovered without a model call (`technical-pauses/round-168`). Two transport failures without a response (2026-12-05 20:06 and 20:09 UTC), each recovered after the required wait.
- **Budget:** the run's ledger counts 1,261 calls (1,146 of 1,260 ordinary, 115 of 115 World Agent) and 10,891,688 tokens of the hard budget, including the reservations of five transport failures without a response over the whole run. `execution.json` archives 1,256 calls and 10,699,647 tokens.
- **Cost (question f):** 5,706 tokens per actor-round through round 180 (10,699,647 archived tokens over 1,875 actor-rounds, by the statistics card's measure), against ex15's 3,143, ex16's 2,062 and the design's expected 3,160.
- **Use of the new packages:**
  - `stationary-cold-thermogenesis@1` was learned by Kai, Sol, Moss, Lin and Ivo. It committed four rounds, each with net warming and still with cold damage: Kai +0.004 (`event-166-world-3644`), Moss +0.009 (`event-172-world-3882`), Sol +0.017 (`event-172-world-3887`) and Ivo +0.004 (`event-177-world-4114`). Lin's trial was refused (`event-173-lin-3922`).
  - `search-vegetation-by-touch@1` was mastered by Rook (`event-166-rook-3634`) and never used. Rook's body stayed far below its gate of 7.
  - `capacity-bounded-sustained-work@1`: all three of Ivo's tries were refused before any cost (`event-172-ivo-3874`, `event-173-ivo-3922`, `event-174-ivo-3963`); the first because Wren stood within its room check.
- **First contacts between groups:** one in this window. Edda of the basin and the arrival Nia saw each other at round 180, 3.97 apart, without words. Over the whole run there were two, both with arrivals: the meadow and Pell at round 105, and the basin and Nia at round 180. The four original settlements never came into sight of each other; the closest were Lin and Juno, 7.37 apart.
- **Statistics card at round 180:** 12 people, 12 alive, 3 deaths each followed by a return, 32 capabilities grown and 17 used successfully (16 if refusals before any cost are left out). Over the whole run there were 30 development handoffs; 29 were accepted and installed 32 packages. Through round 160 the final archive gives 5,451 tokens per actor-round rather than the sealed stage's 5,408, because seven calls at tick 160 (70,960 tokens) were made after the stage-160 seal.
- **Answers to the observation questions:** the [final behavioral analysis](../../../experiment/analyses/ex27/pr-63-showcase-run-180.md) answers questions a–f for rounds 1–180 with evidence ids. Only the meadow made names and invitations; no mark was made, and no name or tale passed between settlements. Words crossed only between the meadow and Pell. Juno made nothing durable and was never heard. The basin made 23 of the 46 requests (19 of the 32 packages, 8 ever used, none producing food or fire), lost all three people to starvation once and then scattered. Edda found river fish about 15 units west. The cost was 1.8 times the design's expectation, from call frequency rather than tokens per call.
- **Deaths:** none in this window. Over the whole run, three: Rook (round 141), Tarn (143) and Edda (148), each from starvation and each followed by a return. All 12 people were alive at round 180; Nia arrived at round 180.
- **Development decisions recorded in the declarations:**
  - development-28: in the applicable range (body 6.381 to below 7) cold damage occurs every round, so it is treated as the ongoing condition; a "new injury" that stops the run is any health loss beyond it or deeper cold damage than in the run's last round. The minimum temperature 6.381 is derived (32 °C at about 4.845 K per world degree), not copied from exertion's 7.
  - development-30: the model cannot support a stronger sustainable workload. The new steady-stepping mode allows at most 2.13 energy a round, and no sustainable unaided cycle is established until two qualifying cycles are recorded. It shares the run ledger of `capacity-checked-stationary-exertion@1`, whose unchanged `continue` does not check the run's movement, so a person who learned both could mix the two movements in one run under the earlier package's own checks.

### Materials: evidence, highlights and the settlement map (R5, R6, R8)

- **Labels (R5).** After the freeze, with nothing else using the transport, the blinded culture labels ran on rounds 1–180 (`docs/presentation/labels/ex27-1-180/`):
  - 172 items in 9 calls, all accepted;
  - 36,686 tokens in the shared label ledger, under a cap of 400,000 for the ledger as a whole.
- **Verification (R5).** A Claude agent checked every positive and the 20 sampled negatives against the archive. Agreement was 83.6% overall, 79.2% for positives and 95% for negatives. Every rejected positive was an `invitation`: an acceptance, an exchange of findings with no place or time, or logistics. Every private view, name and name adoption was confirmed. The verified timeline is [`timeline-verified.md`](../../presentation/labels/ex27-1-180/timeline-verified.md).
- **Label coverage.** The label reader lists only the ten founders, so the arrivals Pell and Nia have no items. Pell's three reports to the meadow carry no category, so no label is lost.
- **Highlights (R5, R8).** `highlights.md` has an ex27 section of five moments. They state the null results plainly:
  - the four settlements never met;
  - nothing crossed between them;
  - Juno never spoke;
  - there is no narrative and no norm.

  Each moment is in `human-check.md` (E1–E5, unchecked) and in the observatory's highlight drawer (`bookmarks.json`, now 25). The build resolves each quote against the archive.

- **Observatory and story pages (R6).**
  - The observatory shows ex27's verified timeline from this window and the settlement map panel of F-173, through round 180.
  - `docs/presentation/showcase-map.*` was regenerated through round 180. Its two first contacts both involve arrivals: Moss and Pell at round 105, and Edda and Nia at round 180.
  - The story page has no ex27 thread, because the run has no verified narrative.

### Materials: cinema shots and the demo script (R7, R8)

- **Shots (R7).** The cinema has five ex27 shots, all in the talk cut and all checked against the final archive through round 180:
  - "Four settlements" (rounds 0–65), from PR #67;
  - "The cold basin" (rounds 62–157): the heat capabilities grown for the basin and what each did or could not do, the hunger and the three starvation deaths;
  - "Juno alone" (rounds 12–173): no words in 180 rounds, a root tested without eating it, the first cold damage and the apples;
  - "The only meeting" (rounds 105–137): it opens on the null result that the four settlements never met; Pell, a newcomer, follows the meadow's reports to the birch;
  - "The showcase in numbers", the closing statistics card computed from the archive (PR #67, fitted to its window in PR #68).
- **Talk cut.** The talk cut now numbers, lists and opens only its own shots, so its eight shots read "Shot 1 of 8" to "Shot 8 of 8". With ten shots, the key `0` opens the tenth.
- **Demo script (R8).** `demo-script.md` has a "Showcase cinema" section for talk-cut shots 4–8, with what is on screen, the timing and the words to say. It states the null results plainly.
- **Recording.** The 1080p videos are recorded after this merges, with `pnpm cinema:record -- --cut talk`, into the git-ignored `dist/cinema/`.

### Closing: recordings and outcome

- **Recordings (R7).** After PR #72, every cinema shot was recorded at 1920 × 1080 with `pnpm cinema:record`, into the git-ignored `dist/cinema/`:
  - **Talk cut** (`--cut talk`, `dist/cinema/talk/`): eight shots and `all-in-one.webm`, 443 s in all. The five ex27 shots run about 60, 61, 65, 52 and 39 s.
  - **Complete cut** (`dist/cinema/`): all ten shots, the five ex27 shots running about 86, 222, 118, 119 and 26 s.
  - Each file's header gives 1920 × 1080. Frames of the new shots were checked by eye, including each Juno title.
- **Outcome by requirement.**
  - R1: the run froze at round 180, when its World Agent budget (115 calls) was spent. That came before round 300 and before the deadline. The configuration did not change.
  - R2: stage PRs at round 80 (#63), round 160 (#69) and the end (#70). No window reached round 240.
  - R3: one code fix, the round-86 resume fix (#66), recorded under Deviations.
  - R4: each stage PR has its companion analysis.
  - R5–R8: done in PRs #64, #67, #68, #71 and #72. The five highlights wait for a human check in `human-check.md` (E1–E5).
- **Final report.** The answers to questions a–f, with evidence ids, are in the [final analysis](../../../experiment/analyses/ex27/pr-63-showcase-run-180.md) and in the report to the user.
