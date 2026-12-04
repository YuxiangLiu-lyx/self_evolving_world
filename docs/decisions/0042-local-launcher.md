# ADR-0042: The local launcher

- Date: 2026-12-03
- Decision status: Accepted (implementation)
- Builds on: [ADR-0040](0040-local-providers.md), [ADR-0041](0041-built-in-developer.md), [ADR-0032](0032-showcase-run.md)

## Context

The providers and the built-in developer let a run use anyone's models. A person who clones the
repository also needs one command, a page to choose the settings and the models, and a run that
survives a stop or a crash, without a hosted service.

## Decision

- **One command, one page.** `pnpm world` builds a small page (its own Vite entry,
  `apps/viewer/world.html`) and serves it, the run's live data and the existing observatory on
  127.0.0.1. The server answers only requests addressed to 127.0.0.1 or localhost by name, and
  changes need a custom header that another site's page cannot send.
- **The experiments' pipeline.** A run's world is the culture v2 genesis with the page's people,
  leanings and layout; with the six culture v2 people on the ring it is exactly the culture v2
  world. Its own checks replace the experiments' reader, which requires each tag's canonical
  configuration. The goal text replaces the open goal where the ordinary request states it.
- **The showcase run's worker.** Each run executes in a worker process under `runShowcase`: the
  newest hashed checkpoint, journal replay, the call cache and its exit codes. The launcher is a
  small supervisor: it runs the developer between workers, restarts a crashed worker at most three
  times in ten minutes, and checkpoints after a stop. A run's own registry supplies its generated
  packages. Its call budgets per role are enforced before each request; the world's attempt
  budgets stay as a far backstop.
- **Saved settings and gateways.** `pnpm world -- --start settings.json` starts a run from a saved
  configuration (keys from environment variables). The Anthropic provider also accepts an
  optional base URL, for a gateway (and the tests' fake server).
- **Keys.** The launcher keeps keys in memory. A worker receives them on its standard input,
  never in its environment, arguments or files; key variables are removed from every child's
  environment.

## Alternatives and reasons

- **Running the run inside the server process.** The showcase worker ends its process on a stop
  or a budget; a thrown error would be recorded as a failed model call instead.
- **A new viewer for runs.** The observatory already replays an archive; the launcher serves a
  run's archive under its own path with a one-entry catalogue.

## Costs and consequences

- The observatory verifies replays with the repository's registry. A round in which a generated
  capability acts cannot be replayed there; the launcher page's map shows the whole run.
- One run at a time per launcher.
