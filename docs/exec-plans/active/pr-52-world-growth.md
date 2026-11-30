# PR-52: World growth panel

## Requirement summary

Fourth visualization item of the culture presentation (module plan in [PR-49](../completed/pr-49-speech-bubbles.md)). Below the culture timeline, a panel shows every development handoff of the run in time order: the requester, the request text, the World Agent's decision, the generated packages, and who later mastered each ability and how often it was used. It covers at least ex16 (Wren's cord twisting and knotting) and ex26 (Kai's emergency food search). No experiment runs and no model is called.

## Requirements

- R1: The build publishes, per culture run, one growth entry for every tick with an accepted World Agent review or a development handoff. The World Agent call is the last accepted one of that tick whose response carries a result.
- R2: Each request entry has the requester, every request argument verbatim in recorded order, and the World Agent's decision, ability, reason and specification verbatim. It also has the round and `requested` event of the request action (the round after the review) and the accepted ordinary call that produced it, attributed through that round's cursor.
- R3: Each handoff entry has its id, status (accepted or failed), declared packages and the declared developer review, or the recorded reason when no declaration exists. A technical pause shows a handoff without a request, and a request answered by reuse shows a review without a handoff.
- R4: For each ability installed by an accepted handoff (ability `revision` equals a declared package), the entry lists who mastered it (`mastered` events, with rounds). It also lists, per person, the number of rounds in which an action with that interface succeeded, over the whole recorded run.
- R5: The panel shows the request name and function, with the full request, specification and developer review behind disclosure toggles. Entries after the current round are dimmed; the latest entry at or before the current round is marked and scrolled into view. "Go to round" moves the replay to the request round and requester.
- R6: Browser tests recompute the Wren cord (ex16 tick 221), knot (tick 234) and Kai emergency (ex26 tick 154) entries from the archive, as well as the list of every ex16 entry and the navigation. A unit test covers attribution, pauses and reuse.
- R7: `pnpm validate` passes, and the request compatibility comparison of ex7–ex26 stays identical.

## Scope and exclusions

- Published texts now include the request arguments and the World Agent's review fields, besides the developer reviews already in the archive's declarations. Model inputs, other response fields and reasoning are still not published.
- No change to `observatory.ts`.

## Acceptance criteria

- `observatory.html?experiment=ex16&round=222&actor=wren` marks the round-221 entry: "hand-twist-cordage", World Agent decision `develop`, `development-6` with `hand-twist-fiber-cord@1`, mastered by Wren (224), Lin (261) and Kai (340), used by Wren in 12 rounds and Lin in 2, with `ordinary-304` and `event-222-wren-2487`.
- All checks pass.
