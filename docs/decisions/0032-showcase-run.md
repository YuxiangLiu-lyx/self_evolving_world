# ADR-0032: The showcase run and resumable runs

- Date: 2026-12-03
- Decision status: Accepted (implementation; first use is the showcase run)
- Builds on: [ADR-0029](0029-culture-v2.md), [ADR-0031](0031-villages.md)

## Context

The showcase run lasts 24–48 hours with twelve people. It must survive crashes, sleep and lost
connections, and continue from the latest saved state without repeating paid calls. Two earlier
runs left lessons:

- **D:** groups that start too far apart never meet.
- **Hearing:** words that reach a person do not prompt a decision, so speech goes unanswered.

## Decision

- **Tag and prompt.** `long-culture-v2-showcase` keeps the culture v2 prompt and rules. Every
  person's instructions are byte-identical to those of the culture v2 person with the same
  leaning.
- **World rules.** Three opt-in rules sit under `longDevelopment.showcase`; every earlier world
  lacks the field and replays unchanged:
  - **local cold:** a temperature offset by place;
  - **arrivals:** people added at their round at the nearest clear point;
  - **reactions:** words, a person back in sight after 20 rounds, or satiety at 25 end a plan at
    least 3 rounds old, with the existing decision reasons.
- **Durable writes.** Every write of the continuous store goes through a temporary file, a disk
  flush and an atomic rename, and round journal files carry a content hash. This changes the
  shared runtime identity once; earlier archives keep their recorded revisions.
- **Call reuse.** The controller reuses a recorded response for an attempt it rebuilds, instead
  of requesting it again. Earlier archives never reach this path: their attempt ids are always
  new.
- **Supervision.** A worker and a supervisor (`pnpm experiment:showcase`) rebuild the run from
  the newest checkpoint whose hash verifies, replay the journal after it and reuse the call
  cache. A worker that dies with a request in flight leaves a ledger line without an outcome;
  the next worker sends that request again, and the lost dispatch stays charged.
- **Pinning.** The run is pinned to its own worktree and start commit (`pinned.json` and
  `RESUME.md`). Every run command refuses to run in another checkout.
- **The earlier rule.** "An uncertain call is never resent" (`continue`) still holds for every
  other run.

## Alternatives and reasons

- **Pausing on an uncertain call, as `continue` does.** It needs a person to act, and an
  unattended run of 36 hours would stall. The ledger keeps the uncertain dispatch charged and
  visible instead.
- **Prompt text for reactions.** The design forbids new agent-visible text, so reactions reuse
  existing reasons and the observation shows what changed.
- **Checkpointing only execution.json.** A crash between two writes could leave files that
  disagree. Rebuilding from a hashed checkpoint and the journal gives one path for every
  interruption, and the SIGKILL tests exercise it.

## Costs and consequences

- **Disk.** Full checkpoints every 20 rounds use disk under the git-ignored
  `validation-results/showcase/`.
- **Development.** Still needs a coding session; the supervisor waits for each declaration.
  The brief is on disk, so any session can take over.
- **Repeat sends.** A request resent after a crash may have been received twice by the server.
  The ledger charges both.
