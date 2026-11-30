# PR-49: Speech bubbles in the continuous replay

## Requirement summary

The user asked for a presentation layer that shows the most important moments of the culture experiments (ex16–ex26) live in the replay viewer. Every displayed text and event comes directly from the archive, unchanged, and every element can be traced to its round and call. This plan covers the first of seven items: speech bubbles in the continuous-world observatory. It also fixes the module layout that the later items build on, so that `observatory.ts` only wires features in.

No experiment runs and no model is called. Archives, simulation results and the request compatibility digests of ex7–ex26 stay unchanged.

## Module plan for the whole visualization work

Every new feature lives in its own module. `observatory.ts` gains one add-on object and calls it at three points: when an archive opens, after each render and after each camera change.

| Item                    | New module                                                   | Built on                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared data (build)     | `scripts/presentation-assets.ts`                             | `experiment-assets.ts` (same publication path); reads `execution.json`, declarations, labels and docs; writes `presentation/culture/*.json`  |
| Shared data (browser)   | `apps/viewer/src/observatory-presentation.ts`                | `fetch` of the published files; format types and checks shared with the build script                                                         |
| 1 Speech                | `continuous-speech.ts` (pure), `observatory-speech.ts` (DOM) | the verified frame events (`told`, `message`, `invited`, `heard`, `attendance`), round cursors (`tasks`) and the published call index        |
| Add-on entry            | `observatory-culture.ts`                                     | the modules above; mounts into existing observatory elements                                                                                 |
| 2 Timeline, bookmarks   | `observatory-timeline.ts`, `observatory-bookmarks.ts`        | verified labels (`docs/presentation/labels/*/verification.json`), `attendance` events, and a bookmark file in the Ashen bookmark record form |
| 3 Split compare         | `observatory-compare.html`, `continuous-compare.ts`          | two `ReplayClient` workers, `continuous-scene.ts`, `continuous-speech.ts`                                                                    |
| 4 World growth          | `observatory-growth.ts`                                      | development declarations, World Agent responses, learning and use events, all published by the build script                                  |
| 5 Story line            | `observatory-story.html`, `continuous-story.ts`              | verified narrative labels and their verified `continues` links                                                                               |
| 7 Offline build, script | `scripts/demo-build.ts`, `docs/presentation/demo-script.md`  | `pnpm build` output and a dependency-free local server                                                                                       |

Item 6 (end-to-end tests and unchanged archives) applies to every PR: each adds tests to `apps/viewer/e2e/culture-presentation.spec.ts` and runs the ex7–ex26 request compatibility comparison.

## Requirements

- R1: For each verified round of a culture archive, the observatory draws a bubble over the speaker for every successful `tell`, `message` and `invite` of that round, with the exact archived text. A text longer than 140 characters is shortened with an ellipsis, and a button opens the full text.
- R2: Each bubble names its listeners: for `tell` and `invite`, every person with a `heard` event whose `source` is the speech event; for `message`, its recipient. Listeners are ringed on the map, and lines join speaker and listeners.
- R3: An invitation shows its meeting place and round. The meeting place is drawn while the invitation sign exists. At the meeting round, the people the `attendance` event lists as present are highlighted, and those who came from elsewhere are marked.
- R4: Each bubble and list entry shows its round, event id and call id. The call is the accepted ordinary call of the decision that produced the round's action (the actor's round cursor `startedAt`), the same attribution that the culture labels use. A round whose plan came from a fallback without an accepted call shows "no call".
- R5: A "Words this round" list repeats the bubbles as text, and a toolbar button hides or shows the bubbles. Personal view shows only the speech in that person's observation.
- R6: Call attribution comes from a published index built from `execution.json` attempts (id, actor, tick, status). No model input or response is published.
- R7: Browser tests check bubble texts, listeners, call ids, collapse and expand, invitation place and attendance against the archive for ex16, ex20 and ex24. The existing observatory tests keep passing for every archive.
- R8: `pnpm validate` passes, and the request compatibility comparison of ex7–ex26 is identical.

## Scope and exclusions

- No change to `packages/world-core`, `apps/simulator`, archives or analyses.
- The validation planner learns the new spec file and the new build input, so these are selected and cached correctly.
- Later items are separate PRs with their own plans.

## Acceptance criteria

- Opening `observatory.html?experiment=ex24&round=70&actor=moss` shows Moss's lantern story in a bubble, its listeners and `ordinary-129`.
- Opening ex20 at its invitation round and at its meeting round shows the place and the present people.
- All checks pass and screenshots show readable bubbles that do not hide the controls.

## Results

- R1–R5: implemented in `continuous-speech.ts`, `observatory-speech.ts` and `observatory-culture.ts`. `observatory.ts` gained one import, one constructor call and two calls (archive opened, frame rendered). A bubble stays inside the stage and its tail points at the speaker; near the top it opens below the speaker.
- R6: `scripts/presentation-assets.ts` publishes `presentation/culture/index.json` and one file per culture run (ex15–ex26) with `[actor, tick, call]` triples. An archive without culture runs publishes nothing.
- R7: `apps/viewer/e2e/culture-presentation.spec.ts` (7 tests) compares every bubble of ex24 round 70, ex20 round 12, ex16 round 270, ex25 round 201 and ex26 round 55 with the archive (event, speaker, listeners, call, exact text), and checks collapse and expand, the toggle, the ex20 invitation place and its round-18 attendance. Unit tests cover the speech records and the call index; the index gives the labels' call for every verified label item with an event in ex20, ex24 and ex26.
- R8: `pnpm validate` passed with every browser group, including the observatory test of all 20 continuous archives. The request compatibility comparison of ex7–ex26 is identical for all 20 archives (ex16 against its 400-round digest).

Limitations: in personal view, listeners are those in the person's own observation. Bubbles of people standing close together can overlap; clicking one brings it to the front.
