# PR-76: launcher live-demo polish

## Requirement summary

The user asked to make the local launcher (`pnpm world`, F-172) ready to run live in front of an
audience, now that the ChatGPT session is no longer used by ex27, in small PRs:

1. the form shows the configuration a run really uses, presets load saved settings, Start asks
   first, and a failed `--start` is reported on the page as well as in the terminal;
2. the live view is readable for an audience: speech bubbles, a banner when a capability is
   registered, a list of what was grown, larger type on wide windows;
3. two small real smoke tests (calls allowed), kept under `runs/` as a fallback.

The ex27 archive stays frozen; archives are immutable; the ChatGPT credential file is never read.

## Requirements

- R1: When a run is active or selected (also `?run=<id>`), every field and role card shows that
  run's saved configuration, keys excluded: people, goal, layout and seed, rounds, budgets, and
  per role the provider, model, base URL, effort, developer mode, CLI model and the developer's
  replies, validations and minutes per handoff. The form, its presets and Start are locked while
  a run is going; Stop stays available.
- R2: A **Load preset** button for every `docs/try-configs/*.json`, checked by the launcher (a
  file with a key-like field is refused); a new `docs/try-configs/demo.json`: 3 people, ring
  layout, 30 rounds, decision agents and World Agent on ChatGPT sign-in, the built-in developer on
  ChatGPT sign-in with 8 replies and 10 minutes per handoff.
- R3: Start first shows one line with the provider and model of every role (and the world's size)
  and starts only after a confirmation.
- R4: If `pnpm world -- --start <file>` fails, the terminal prints the reason and the page shows
  the same reason.
- R5: Speech bubbles on the live map, built with the observatory's bubble rendering: each
  person's latest words, verbatim, for a few seconds; long ones cut with an ellipsis.
- R6: When the developer registers a package, a prominent banner for about 10 s with the
  requester, the capability name and the round; a "Grown so far" list beside the map.
- R7: Larger type for the status line and the event feed when the window is at least 1440 px
  wide.
- R8: Real smoke tests, kept small: (a) the demo preset on ChatGPT sign-in for 30 rounds; (b)
  `docs/try-configs/api-keys.json` only if `ANTHROPIC_API_KEY` is set, otherwise skipped and
  said so. For each: invalid, repaired and failed outputs per model; wall time per round; every
  developer handoff's request, outcome and whether the package really implements its mechanism
  (code read; a package that passes validation without an effect counts as hollow); no key string
  under `runs/`. The finished runs stay under `runs/` as a fallback and their ids are written in
  `docs/try.md`.

## Scope and exclusions

- PR #76 covers R1–R4; the live view (R5–R7) and the smoke tests (R8) follow in their own PRs.
- No change to the world core, the run pipeline, prompts or any archive. Launcher runs are local
  (`runs/` is git-ignored); they are not numbered experiments.

## Acceptance criteria

- A browser test against the launcher's own server in a temporary root (real presets, a saved
  run made by the launcher's code, no model call): preset loading, the confirmation line and
  Cancel, the exact settings sent on Confirm, every field of a saved run, the lock while a run
  goes, and a failed `--start` on the page.
- Unit tests: presets (including a refused file with a key), the demo preset's values, a failed
  `--start` kept for the page without starting a run, the saved settings in the run status
  without a key, and the summary text.
- `pnpm validate` passes.

## Progress

- R1–R4 (PR #76): `GET /api/presets`, `Launcher.startFile` and `startError` in the session, the
  saved configuration in the run status; the page fills the form once per watched run, locks the
  settings fieldset, presets, Start and Resume while the run is going, adds the developer's limits
  (they were not on the page before, so every run started from the page used 12, 4 and 30), moves the run controls to
  the top, asks before Start and shows a failed `--start` in the notice.
- R5–R7 (PR #77): the observatory's bubble builder and placement are shared functions
  (`speechBubble`, `placeBubbles`) that the observatory and the launcher both use. The worker
  keeps the word events (`told`, `invited`, `message`, `heard`) of the last 12 rounds in
  `live.json`, since the page polls every 1.5 s and rounds without a call pass faster; the page
  shows each person's latest words for 8 s and never shows the same words twice. Before a run's
  first round the live view shows its initial world from the archive. The banner lies over the top
  of the map so that the map does not move. In the first real run the three people stood close
  together on the ring and their bubbles overlapped, so the launcher moves overlapping bubbles
  apart (up when there is room, else down) after the observatory's placement.
