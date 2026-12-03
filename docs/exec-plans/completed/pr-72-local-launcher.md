# PR-72: local launcher, roles and docs/try.md

## Requirement summary

Third of three PRs (after [PR-70](pr-70-provider-layer.md) and
[PR-71](pr-71-built-in-developer.md)): `pnpm world` serves a page on 127.0.0.1 where anyone who
clones the repository runs the full self-evolving world with their own AI, choosing provider and
model separately for decision agents, the World Agent and the developer.

## Requirements

- R1: World settings on the page: 2–12 people with names and leanings, the goal text (prefilled
  with the culture v2 open goal), the spawn layout (ring, the showcase run's four settlements,
  or random with a seed), rounds and a call budget per role.
- R2: Per role: provider and model (and base URL or effort where they apply); keys typed into
  the page or set as environment variables, kept in the launcher's memory only; **Sign in with
  ChatGPT** runs `pnpm experiment:login` and the page shows only whether a session exists;
  **Test connection** makes one tiny call and shows OK or the redacted error. The developer is
  built-in (any provider) or an external CLI (`claude -p` or `codex exec`) when found on PATH.
- R3: Same pipeline as the experiments: the culture v2 genesis (exactly the culture v2 world
  with its six people on the ring), its prompts, request builder, parsers, controller, archive
  sink and round journal. Only the goal text, people, layout, rounds, budgets and the providers
  and models per role come from the page.
- R4: Start, Stop and Resume. The run executes in a worker process under the showcase run's
  `runShowcase` (newest hashed checkpoint, journal replay, call cache). Stop ends at the next
  round boundary or before the next request and checkpoints; Resume continues from there without
  repeating an answered call. Keys reach the worker only on its standard input and must be entered
  again after a launcher restart.
- R5: Live view: the map drawn with the observatory's scene, an event feed, capability requests
  and their status (reused, developing, registered, rejected), the developer's success rate,
  calls used per role and invalid outputs per model.
- R6: Each run is saved under the git-ignored `runs/<time>/`: configuration with models and
  without keys, provider ledger, development transcripts, registry and the archive, which the
  existing observatory opens.
- R7: Tests without paid calls: an end-to-end run with a different provider for each role
  (OpenAI-compatible, Anthropic, ChatGPT sign-in) that develops and registers a capability; stop
  then resume; a budget stop; unreviewed requests; key absence in every file; the server's host
  and header checks.
- R8: `docs/try.md`: requirements, the command, sign-in and keys, models per role, settings,
  cost and time, weaker developer models, key privacy and generated code on the user's machine.

## Scope and exclusions

- New code paths only. The showcase run, its configuration and the experiments' commands do not
  change; the launcher imports `runShowcase` and the showcase layout without modifying them.
- The README is the user's and is not edited.
- No model call and no experiment.

## Acceptance criteria

- `pnpm validate` passes with the new tests.
- The genesis with the six culture v2 people on the ring equals `long-culture-v2`'s.
