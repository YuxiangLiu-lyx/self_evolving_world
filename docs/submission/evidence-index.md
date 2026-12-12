# Submission evidence index

This is a packaging and verification index, not the optional student-written README
or a new report. The root README is deliberately absent from the ZIP. The course
[submission requirements](https://bu-agenticai-class-fall26.vercel.app/#/materials/final-project)
require source, presentation evidence, and every member's name and UID. Check the
generated MANIFEST.md and TEAM.txt for the package's member-information status.

## Evidence available in the ZIP

Paths below are relative to the project root unless linked. All existing analyses,
ADRs, results, top-level archive screenshots and development declarations are kept.
Complete top-level calls and replay folders are also kept for ex13, ex14, ex15, ex16,
ex17, ex18, ex23, ex24, ex25 and ex27. The original files are copied unchanged.

| Presentation content                              | Included evidence                                                                                                                                                                                                                                                                                                                                                                                                                                        | Reading limits                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Early bounded behavior and first learned skills   | `experiment/ex3/model-calls.json`, `experiment/ex3/results.json`, `experiment/ex4/model-calls.json`, `experiment/ex4/results.json`, their `replay.json`, initial/final screenshots and `experiment/analyses/ex3/`, `experiment/analyses/ex4/`; [survival ADR](../decisions/0012-survival-programs.md), [skill ADR](../decisions/0015-survival-driven-skills.md)                                                                                          | ex3 had 167 waits in 180 actions. ex4 registered and used two skills. These are different protocols, not a controlled estimate of general intelligence.                                                                                                                                                                                                  |
| Rest becomes wait in the first culture comparison | [comparison](../presentation/run-report-culture-v2.md), [fix log 7a](../presentation/fix-log.md#7-culture-v2-runs-newly-exposed-problems), `experiment/analyses/ex16/pr-39-culture-v2-run.md`, `experiment/analyses/ex17/pr-39-culture-v3-rerun.md`, complete ex16/ex17 calls and replay segments; [culture v2 ADR](../decisions/0029-culture-v2.md)                                                                                                     | Through tick 80, rest/wait changes from 186/57 to 85/159. Combined idle time is 243/480 versus 244/480: no reduction in idle time. The metric was subsequently revised after the fact.                                                                                                                                                                   |
| New skills and reuse                              | [walkthrough](../presentation/demo-script.md), `experiment/ex16/development/development-6-declaration.json`, `experiment/ex16/calls/ordinary-304.json`, `experiment/ex16/calls/world-312.json`, ex16 replay through 400 and its analyses                                                                                                                                                                                                                 | Wren's cord request was followed by a registered capability, individual learning and use. The 10 N trial at round 400 concerns a frapped lashing, not the knotted cord from round 240.                                                                                                                                                                   |
| Shared stories and newcomers                      | `experiment/ex24/calls/ordinary-129.json`, `ordinary-137.json` in the same folder; `experiment/ex25/calls/ordinary-143.json`; complete ex18/ex23/ex24/ex25 calls/replays; [B report](../presentation/run-report-b-goal-pairs.md), [C report](../presentation/run-report-c-newcomers.md), `docs/presentation/labels/`, `experiment/analyses/replay/`, [import ADR](../decisions/0030-checkpoint-import.md)                                                | The three goal pairs are case comparisons. Label verification was by agents, with human checks still pending. The retained single-decision counterfactual results are separate evidence, not new runs performed for this ZIP.                                                                                                                            |
| Cost optimization                                 | Complete ex13/ex14 calls, execution and replay; [fix log sections 1–5](../presentation/fix-log.md), [bounded development ADR](../decisions/0026-bounded-long-development.md), `experiment/analyses/ex14/`                                                                                                                                                                                                                                                | 6,320 versus 3,641 tokens per agent-round, about 42% lower. ex14's latter number includes three boundary calls at tick 64; excluding them gives 3,553. Unknown usage: 3 versus 1 calls. Multiple fixes changed together, so this is not an isolated causal estimate.                                                                                     |
| Final ex27 demonstration                          | [talk video](evidence/talk.webm), [recording provenance](evidence/talk-provenance.json), `experiment/ex27/results.json`, `execution.json`, `replay.json` and all top-level calls/replay segments/development records; `experiment/ex27/initial.png`, `midpoint.png`, `final.png`; [final analysis](../../experiment/analyses/ex27/pr-63-showcase-run-180.md), [map](../presentation/showcase-map.png), [showcase ADR](../decisions/0032-showcase-run.md) | Frozen at 180, not the planned horizon. 12 alive at the end follows 3 deaths and returns. 32 grown packages, 17 with successful interface events; some such events are explicit refusals before cost (16 packages if those are excluded). No established inter-settlement cultural transmission. 10,699,647 tokens / 1,875 actor-rounds = 5,706 rounded. |

## Viewing the retained demonstration

Open `docs/submission/evidence/talk.webm` in Chromium or a WebM player. It is a
silent 1920 × 1080 viewing copy, about 7 minutes 41 seconds, with the eight talk
shots: goal comparison, newcomer, rope, four settlements, cold basin, Juno,
meeting, and final statistics. The final five shots show ex27. Source labels and
subtitles remain readable; the frames at 20, 78, 128, 207, 267, 334, 397 and 444
seconds were inspected against the corresponding archived calls and statistics.

The existing local `dist/cinema/talk/all-in-one.webm` was transcoded, not rerun or
regenerated from a model. Its SHA-256 and the viewing copy's SHA-256, settings and
measured duration are in the provenance JSON. The original recording has no
recorded source commit; its creation commit is unknown. The provenance's
`checkedAgainstCommit` identifies the unchanged evidence used for this check,
while MANIFEST.md identifies the actual packaged source commit. The recorder's
443.2 seconds is planned shot time, not the actual video's 461.12 seconds.

Other retained visual evidence includes `docs/presentation/ex9/evidence/`,
`docs/presentation/ex9/motion/` and `docs/presentation/ex13/evidence/`, with their
original screenshots, playback recordings and provenance.

## Commands supported by the extracted ZIP

Run from `self-evolving-world/`, using Node 24.22.2 and pnpm 10.34.9. Installing
dependencies requires access to the package registry; subsequent metrics read
local records only and never call a model. No experiment is started.

```sh
shasum -a 256 -c FILES.sha256
pnpm install --frozen-lockfile
pnpm --filter @self-evolving-world/world-core build
pnpm --filter @self-evolving-world/simulator build
pnpm metrics:long -- experiment/ex13 64
pnpm metrics:long -- experiment/ex14
pnpm metrics:long -- experiment/ex14 64
pnpm metrics:culture -- experiment/ex16 80
pnpm metrics:culture -- experiment/ex17 80
```

These reproduce the cost and rest/wait figures above. `metrics:culture` verifies
the used replay segment hashes and reconstructs the selected rounds. The video
can be watched without any dependency installation.

## What still needs the complete repository

This ZIP is not a complete offline viewer distribution. Most experiments' raw
calls/replays, all nested observation windows, technical pauses, checkpoints and
retained runtime source snapshots are omitted. In particular, the ex27 stage
analyses remain included while their full snapshots at
`experiment/ex27/windows/through-80/` and `through-160/` remain in the repository.

The complete viewer, `pnpm build`, `pnpm dev`, `pnpm demo:build`, archive-wide
checks and full validation require those omitted files. Historical guides in the
ZIP describe a full checkout; use MANIFEST.md's clone/checkout instructions,
which pin the exact packaged commit. Its per-run links locate each omitted
folder. No inference is required to reconstruct or view the recorded worlds.

Do not run experiment creation, live decision demonstrations, labeling, login or
launcher-start commands merely to inspect this submission. Those are separate
workflows described by the full repository, not reproduction steps for this ZIP.
