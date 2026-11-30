# PR-50: Verified culture timeline and highlight bookmarks

## Requirement summary

Second visualization item of the culture presentation (module plan in [PR-49](../completed/pr-49-speech-bubbles.md)). Below the observatory map, a timeline shows the verified culture labels of the open run by category; clicking a mark moves the replay to its round. Every moment of [`highlights.md`](../../presentation/highlights.md) gets a bookmark, reusing the Ashen replay's bookmark mechanism. No experiment runs and no model is called.

## Requirements

- R1: The build publishes, per culture run, the timeline marks of the run's widest verified label window (`docs/presentation/labels/exN-FROM-THROUGH[-suffix]`). An entry counts with all its categories when the verifier agreed, with its confirmed categories when partial, and not at all when the verifier disagreed. Only items with an archived event are marked; private views have none and are not shown.
- R2: Each mark carries the exact archived words of its event (a message's subject separately), the round, person, call, event and label item. The build fails if a label item's text differs from the archive.
- R3: Marks fall into six display rows in a fixed order: naming (`naming`, `name-adoption`), narrative, continuation (`narrative-continuation`), norm (`norm`, `norm-repetition`), invitation and attendance (`invitation` plus every `attendance` event), and valued work (`valued-object`). Each row has its own name, count and a color from the validated categorical palette.
- R4: Hovering or focusing a mark shows its round, person, labels, text preview, call and event. Clicking it moves the replay to that round and person. The round's verified entries are listed with full text below the strip, and a run without labels says so.
- R5: `docs/presentation/bookmarks.json` holds the 20 highlights in the Ashen bookmark record form (tick, actor, sourceActor, title, type), plus cited ticks, events, calls and quotes. At build time each quote is resolved to a cited event, a call's decision or the input that call's person received. A missing source fails the build.
- R6: A "Highlights" drawer lists every bookmark as a link (`observatory.html?experiment=…&round=…&actor=…&bookmark=…`). Opening one moves to its run, round and person. At its rounds a chapter card shows the title, every quote with its source, buttons for the cited rounds, and the source files, with the status of non-accepted calls. The open run's bookmarks also appear as stars on the timeline.
- R7: Browser tests compare the shown marks with the verification files for ex16, ex24 and ex25, check the no-label note (ex17), mark navigation, all 20 bookmark links and quotes, and the drawer across runs. Unit tests cover the window choice, partial and disagreed entries, and quote resolution.
- R8: `pnpm validate` passes, and the request compatibility comparison of ex7–ex26 stays identical.

## Scope and exclusions

- `observatory.ts` gains one navigation callback and passes the round range to the add-on.
- The validation planner treats `bookmarks.json` and the label `verification.json` and `positives.json` files as viewer inputs.
- Highlight titles come from `highlights.md`; quotes and texts come from the archive.

## Acceptance criteria

- `observatory.html?experiment=ex24&round=70&actor=moss&bookmark=B1` shows the B1 chapter card with three verbatim quotes and the ex24 timeline with Moss's round-70 narrative mark.
- Every mark matches the verification files; all checks pass.

## Results

- R1–R4: `observatory-timeline.ts` draws the marks of `ex15-1-70-b`, `ex16-1-400`, `ex18-1-120`, `ex19-1-80` … `ex24-1-80`, `ex25-121-220` and `ex26-1-162`. ex17 has no labels and says so. Every label item text matched its archived event; the build would fail otherwise. The palette (categorical slots 1–6 on #f7f8f1) passed the validator. Its contrast warning is answered by the row names and the full-text list of the current round.
- R5–R6: all 20 highlights resolve: 28 of 32 quotes to events, 3 to call decisions (A3, C2, C5), 1 to a call's input (D4). D5 cites the rejected `ordinary-285`, shown with its status. The drawer groups bookmarks by experiment A–D in the order of `highlights.md`.
- R7: 7 new browser tests in `culture-presentation.spec.ts` (every mark of ex16, ex24 and ex25, the ex17 note, mark navigation, all 20 bookmark links and quotes, the cross-run drawer) and 3 new unit tests.
- R8: see the PR validation. The request compatibility comparison of ex7–ex26 is identical.
