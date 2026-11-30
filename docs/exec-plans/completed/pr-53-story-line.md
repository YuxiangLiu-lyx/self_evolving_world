# PR-53: Lantern story line

## Requirement summary

Fifth visualization item of the culture presentation (module plan in [PR-49](../completed/pr-49-speech-bubbles.md)). A story line page strings the lantern story of ex18 and ex25 together by teller and round. It marks the part that the newcomer Bram continued and links every part to its original call. No experiment runs and no model is called.

## Requirements

- R1: The build publishes `presentation/culture/stories.json` with declared threads; the first is `lantern` over ex18 and ex25. A part is a verified `narrative` or `narrative-continuation` label item with an archived event: all categories when the verifier agreed, confirmed categories when partial. A part joins the thread when its archived words contain the motif, or when it verifiably continues a member.
- R2: A part continues another only where its continuation label was verified. The link comes from the label item (`continues`); a link across the import is matched by the source run's tick, call and person. Partial entries without a confirmed continuation show no edge.
- R3: Each part carries the exact archived words, round, run, teller, call, event, label item, verified categories and the people who heard it. Parts by people listed as newcomers in the run's manifest are marked.
- R4: `observatory-story.html?thread=lantern` lists the parts in round order, grouped by run and indented by continuation depth. Lines join each part to the part it continues, and the newcomer's part has its own color and badge. Each part links to its replay round in the observatory, to the original call file at the immutable `final-project-2026-11-28` tag, and shows the call file path and event id.
- R5: The observatory header links to the story line.
- R6: A browser test recomputes the parts and edges from the label files and checks Bram's part (newcomer, continuation of Lin's round-186 part, archived text, call link, replay link). A unit test covers the import link, partial entries, membership by continuation, and newcomers.
- R7: `pnpm validate` passes, and the request compatibility comparison of ex7–ex26 stays identical.

## Scope and exclusions

- Call files are not copied into the build; the call link opens the file in the repository at the tag, and the path is shown for a local checkout.
- One thread is declared; others can be added to `STORY_THREADS`.

## Acceptance criteria

- The page shows 13 parts by Kai, Lin, Moss and Bram. Moss's round-121 ending in ex25 continues Kai's round-79 tale in ex18. Bram's round-190 part is marked and continues Lin's round-186 part.
- All checks pass.

## Results

- R1–R3: `storyThread` builds the lantern thread from `ex18-1-120` and `ex25-121-220`. It has 13 parts: 4 in ex18 (rounds 79–109) and 9 in ex25 (rounds 121–190), with 9 verified continuation edges. Kai's round-184 part has no "lantern" in it but joins as a verified continuation of Moss's round-178 part. Lin's partial entries at rounds 124 and 186 keep their narrative label without an edge.
- R4–R5: `continuous-story.ts` renders the line; the observatory header links to "Story line". Bram's round-190 part carries the newcomer badge and continues Lin's round-186 part.
- R6: 1 new browser test and 1 unit test.
- R7: see the PR validation. The request compatibility comparison of ex7–ex26 is identical.
