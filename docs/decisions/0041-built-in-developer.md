# ADR-0041: Built-in developer and run registry

- Date: 2026-12-03
- Decision status: Accepted (implementation; first use is the local launcher)
- Builds on: [ADR-0040](0040-local-providers.md), [ADR-0027](0027-lean-development-workflow.md)

## Context

In the experiments, a coding session implements each capability the World Agent decides to
develop, edits the repository's packages and runs the full test suite. Someone who runs the
world locally with their own AI has no such session, and their run must not change the
repository.

## Decision

- **A bounded loop.** The developer role's model gets the harness's package rules, the World
  Agent's develop reviews and their requests, and four tools: list and read files (the package
  contract, two existing packages with one test, a world fixture and its own working copy),
  write a file (only flat `work/<kebab-name>.ts` files of its handoff), and run validation. It
  answers in JSON with the same strict validation and repair as every role. Limits: 12 replies,
  a wall-time cap and 4 validations by default. It stops as soon as validation passes.
- **One validation command.** `tsx scripts/world-developer-check.ts <handoff>` runs in a child
  process with a time limit and an environment without keys. It refuses imports other than the
  world core's public entry (and `vitest` and the fixture in tests) and code that reaches the host
  (process, require, dynamic import, eval, network, timers, clocks, randomness, prototypes),
  including inside template expressions. It type-checks with the repository's flags, runs the
  package's tests and checks the package against the current world: scope, version, assignments
  with the reviewed learning, excluded vocabulary, interface size and a deterministic
  installation.
- **The run's own registry.** A package that passed is copied, with the hash of each file, to
  `runs/<run>/registry/`. It is loaded only from there and only when its hashes still match. A
  handoff that does not pass is recorded as rejected with its last validation output. Neither the
  world core nor the repository's packages change.
- **External coding CLIs.** `claude -p` (edits only, no shell or web tools) or `codex exec`
  (workspace-write sandbox) can take the loop's place with the same brief, directory, gate and
  limits. A CLI that changes anything outside `work/` is rejected.

## Alternatives and reasons

- **Editing the repository as the experiments do.** A local run would change tracked source and
  every later run of the repository.
- **Native tool calling.** The three providers differ, and the plan-funded transport permits no
  tools; JSON actions work for all of them.
- **A full process sandbox.** Containers or OS sandboxes are not portable to every machine that
  clones the repository. The static check and the child process are a boundary for honest
  mistakes, not for a hostile model.

## Costs and consequences

- Validated generated code runs on the user's machine, in the launcher's worker and in its tests.
- Weaker models may fail to pass validation; their handoffs are rejected and the world continues
  without the capability.
