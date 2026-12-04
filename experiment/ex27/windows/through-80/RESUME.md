# Showcase run ex27: how to resume

This run is driven by a detached supervisor (`caffeinate -dimsu` keeps macOS awake). It does
not depend on any Claude Code session.

## Pinned code

- **Worktree:** `/Users/liuyuxiang/developer/sew-showcase`
- **Start commit:** `16f85507a1ed91b147837c73183ff27cdfc307f0` (2026-12-04T00:06:34.781Z)

Run every command below in that worktree. Each one refuses to run in any other checkout, and
the supervisor starts workers with that worktree's `node_modules/.bin/tsx` and scripts, so a
resume never loads code from another checkout. Development handoffs change code in this
worktree only.

## Commands

| Task | Command |
| --- | --- |
| Status | `pnpm experiment:showcase -- status ex27` (writes nothing; reads `validation-results/showcase/ex27/status.md`) |
| Resume after a crash, reboot or stop | `pnpm experiment:showcase -- resume ex27` |
| Stop at the next round boundary | `pnpm experiment:showcase -- stop ex27` |
| Hand over a development declaration | `pnpm experiment:showcase -- develop ex27 file.json` |
| Extend a sealed stage now | `pnpm experiment:showcase -- continue ex27` |
| Inspect | `validation-results/showcase/ex27/`: `status.md`, `status.json`, `supervisor.log`, `call-ledger.jsonl`, `handoff.json`, `checkpoints/`, `rounds/` |

- **Status file:** `validation-results/showcase/ex27/status.md` (and `status.json`). It is
  rewritten every 20 rounds and at every stop, handoff and stage.
- **Resume:** the worker rebuilds the run from the newest valid checkpoint, replays the round
  journal after it and reuses every recorded response, so no paid call is repeated.
- **Development handoff:** `handoff.json` holds the World Agent's specification. Implement it
  under the run's scope, run `pnpm test`, write the declaration and pass it with `develop`.
- **Stops for good:** login failure (run `pnpm experiment:login`, then `resume`), a usage
  limit (wait for the reset, then `resume`), the hard budget, the deadline
  (2026-12-06T18:00:00-05:00) or five crashes within 60 minutes. The reason is in
  `supervisor.json` and the status file.
- **Design:** `docs/presentation/showcase-design.md`.
