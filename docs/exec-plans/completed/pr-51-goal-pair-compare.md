# PR-51: Side-by-side goal sentence pairs

## Requirement summary

Third visualization item of the culture presentation (module plan in [PR-49](../completed/pr-49-speech-bubbles.md)). A compare page shows, for one seed, the run with the original goal sentence and the run with the open goal side by side at the same round, at least for ex23 and ex24 and for ex19 and ex20. Each side shows its own words and events of that round. No experiment runs and no model is called.

## Requirements

- R1: The build publishes `presentation/culture/pairs.json`: for every seed with exactly one culture run whose goal is `original` and one whose goal is `open`, neither imported, the pair of runs. For the current archives these are ex19 and ex20, ex21 and ex22, and ex23 and ex24.
- R2: `observatory-compare.html?pair=ORIGINAL-OPEN&round=N` replays both archives, each in its own verifying worker, and shows both at round N. A shared slider, previous and next buttons and playback move both sides together, and the URL keeps the pair and round.
- R3: Each side shows its map at that round, its "Words this round" list (exact archived text, listeners, round, call and event, shared with the observatory list), and its events of the round. Heard, wellbeing and satisfaction records are not listed, and the page says how many were left out.
- R4: When one run is shorter (ex21 ends at round 44), that side holds its last round and says so.
- R5: The observatory header links to the compare page.
- R6: Browser tests check both sides' words and events against the archive at rounds 70 and 73 of ex23 and ex24, the held last round of ex21, and switching pairs. A unit test checks the pair selection.
- R7: `pnpm validate` passes, and the request compatibility comparison of ex7–ex26 stays identical.

## Scope and exclusions

- The page reuses `continuous-scene.ts`, the replay worker, `continuous-speech.ts` and the new shared list module `continuous-speech-list.ts`, which the observatory overlay now also uses.
- Bubbles and the culture timeline stay in the observatory; the compare page shows lists.

## Acceptance criteria

- `observatory-compare.html?pair=ex23-ex24&round=70` shows EX23 with nobody speaking and EX24 with Moss's lantern story and `ordinary-129`, both at round 70.
- All checks pass.

## Results

- R1: `presentation/culture/pairs.json` lists seeds 20261201 (ex19, ex20), 20261202 (ex21, ex22) and 20261203 (ex23, ex24). Seed 20261123 has no original-goal run, and ex25 is imported, so neither forms a pair.
- R2–R4: `continuous-compare.ts` opens two replay workers and seeks both to every requested round. The speech list moved to `continuous-speech-list.ts`, which the observatory overlay also uses. ex21 holds round 44 with the note "EX21 ended at round 44; its last round is shown."
- R5: the observatory header links to "Goal sentence pairs".
- R6: 2 new browser tests (both sides' words and events at ex23 and ex24 rounds 70 and 73, the held ex21 round, switching to ex19 and ex20) and 1 unit test.
- R7: see the PR validation. The request compatibility comparison of ex7–ex26 is identical.
