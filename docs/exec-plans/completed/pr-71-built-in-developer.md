# PR-71: built-in developer with sandbox and validation gate

## Requirement summary

Second of three PRs for running the world locally with one's own AI (after
[PR-70](pr-70-provider-layer.md)). When the World Agent decides to develop a capability, a
developer implements it. In the experiments that developer is a coding session. This PR adds a
small, bounded coding loop that implements one capability package with the developer role's
provider and model, and an optional external coding CLI with the same gate.

## Requirements

- R1: A handoff gives the developer the World Agent's develop reviews and their requests,
  following the handoff format of the harness. The instructions are the harness's package rules,
  with the package contract and two existing packages (one with its test) readable as examples.
- R2: Four tools, and no others:
  - list and read files, read-only, limited to the contract, the examples, a world fixture and
    the handoff's own working copy;
  - write a file, only `work/<kebab-name>.ts` in the handoff's working directory;
  - run validation: one fixed command in a child process with a time limit and no keys in its
    environment. It checks imports and host access statically, type-checks, runs the package's
    tests, validates the package against the current world (scope, assignments, reviewed
    learning, excluded vocabulary, interface size, installation) and returns trimmed output.
- R3: Limits per handoff: at most N model replies (default 12), a wall-time cap and at most M
  validation runs (default 4). The loop stops as soon as validation passes.
- R4: A package is copied into the run's own registry (`runs/<run>/registry/`) only if
  validation passed and its files are unchanged since. Each entry records file hashes; a package
  is loaded only from the registry and only when its hashes match. Otherwise the handoff is
  rejected with its last validation output. The world core and the repository's packages are
  never modified.
- R5: Every handoff keeps its transcript, validation outputs and result under
  `runs/<run>/development/<attempt>/`, with keys redacted.
- R6: The external option runs Claude Code (`claude -p`) or Codex (`codex exec`) when found on
  PATH, with the same specification, working directory, validation gate and limits. A CLI that
  changes anything outside its working directory is rejected.
- R7: Tests without paid calls: a scripted fake developer model that writes a known-good package
  within a few turns and is registered, one that keeps failing and is rejected after its limits
  with nothing registered, sandbox refusals of writes outside the working directory and reads of
  other files, static refusal of host access, and a fake CLI in both outcomes.

## Scope and exclusions

- New scripts only (`scripts/world-developer*.ts`, `scripts/world-registry.ts`). No experiment,
  showcase or existing development path changes.
- The launcher that calls the developer and resolves the handoff in the run is PR-72.
- The static check and the child process limit what generated code can do during validation and
  in the world, but they are not a security sandbox; validated code runs on the user's machine.

## Acceptance criteria

- `pnpm validate` passes with the new tests.
- The fake good developer registers its package within two replies and one validation; the
  failing one is rejected at its limits with an empty registry.

## Results

- `scripts/world-developer.ts`, `world-developer-sandbox.ts`, `world-developer-check.ts`,
  `world-developer.vitest.config.ts` and `world-registry.ts`, with 6 tests in
  `scripts/world-developer.test.ts`.
- Fake tests: the scripted good developer registered `count-carried-items@1` in 2 replies and
  1 validation (2 of 2 runs of the test); the failing developer was rejected after 3 replies and
  1 validation with an empty registry; the fake CLI registered the same package in 1 validation;
  the CLI that wrote outside `work/` was rejected before validation. One validation takes about
  4 seconds on the development machine.

## Limitations

- No real model was used. How often a real model passes validation is unknown and depends on
  the model; weaker models may fail.
- The static check and the child process are not a security sandbox. Validated code runs on the
  user's machine. A coding CLI's own permissions decide what it can touch outside the handoff;
  only changes inside the handoff directory are detected.
