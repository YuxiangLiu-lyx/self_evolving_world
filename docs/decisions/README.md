# Architecture Decision Records

ADRs explain why a design was chosen rather than duplicating module descriptions or feature status. Use increasing four-digit identifiers and filenames such as `NNNN-short-title.md`. Link related architecture, features, or execution plans.

| ADR                                     | Decision                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| [0001](0001-typescript-workspace.md)    | Pin TypeScript / pnpm workspace and Node ESM tooling                         |
| [0002](0002-functional-core.md)         | Pure world core, outer CLI, and executable dependency boundaries             |
| [0003](0003-documentation-authority.md) | Separate documentation authorities and combine structural checks with review |
| [0004](0004-fixed-world-and-replay.md)  | One fixed world core, automatic vision, and verifiable replay                |
| [0005](0005-browser-validation-gate.md) | Real pages, individual screenshot reviews, and a task completion gate        |

- [0006](0006-requirement-traceability.md): numbered requirements, complete test execution, and current PR review gates.

- [0007](0007-single-round-model-adapter.md): local ChatGPT authorization, bounded external decisions, and unchanged core semantics.

- [0008](0008-numbered-experiments-and-task-routing.md): numbered offline experiments, validated artifacts and task-specific harness routing.

- [0009](0009-static-experiment-browser.md): static validated experiment data, dropdown navigation and read-only archived histories.

- [0010](0010-synchronous-rounds-and-pr-delivery.md): simultaneous collection rounds, preserved legacy archives and mandatory PR delivery for every task route.

- [0011](0011-default-merge-completion.md): default guarded PR merge, explicit task exceptions and independently verified completion.

- [0012](0012-survival-programs.md): bounded ChatGPT plan-funded behavior code, survival-v1, denied learning and version-3 archives.

- [0013](0013-programmatic-task-harness.md): programmatic task continuation, unchanged acceptance boundaries and retained experiment analysis.

## Writing requirements

Each ADR includes its date, decision status (Accepted / Superseded), context, decision, alternatives, reasons, costs, and future consequences. Decision status describes the decision lifecycle, not PRODUCT feature status.

For a material change to an accepted decision, create a new ADR and mark the old one as superseded where appropriate. Preserve historical reasoning. Routine implementation details do not require separate ADRs.

- [0014](0014-enforced-task-entry.md): coordinator-bound legacy commands and version-bound GitHub self-review provenance.

- [0015](0015-survival-driven-skills.md): versioned survival pressure, generated constrained implementations, individual learning and durable round barriers.

- [0016](0016-demand-driven-ecology.md): demand-driven resource definitions, persistent ecology, generic executable mechanics and private experience in version5.

- [0017](0017-development-coevolution.md): costed persistent objects, development goals, finite coexisting processes and budget-paused version-6 observations.

- [0018](0018-continuous-world-and-wellbeing.md): independent continuous physics, versioned executable/visual packages, bounded experienced wellbeing and segmented long-window evidence.

- [0019](0019-forest-lives-and-experience.md): opt-in forest ecology, finite lives, experience review, shared enclosure geometry and retained continuous provenance.

- [0020](0020-scoped-validation.md): dependency-scoped checks, authenticated reuse, batched archive preservation and nonduplicated CI.

- [0021](0021-forest-execution-and-experience.md): versioned shared reference/execution contracts, diet and slowly maintained mental state.

- [0022](0022-fresh-open-development.md): experiment-scoped capabilities, grounded projects and knowledge, causal ecology and conserved persistent processes.

- [0023](0023-collective-life.md): private member contexts, real local coordination, fair collective attention and isolated A/B checkpoint continuation.

- [0024](0024-responsive-replay.md): archive-owned replay workers, cancellable verified prefixes and bounded forest presentation.

- [0025](0025-ex9-presentation.md): isolated Ashen-inspired ex9 presentation using verified snapshots, grounded bookmarks and separate visual evidence.

- [0026](0026-bounded-long-development.md): permission-scoped control retrieval, constant output envelope, durable shared token accounting and opt-in long-run pressure.

- [0027](0027-lean-development-workflow.md): standalone branch/validate/PR workflow replacing the task coordinator; removal of retired run entry points.

- [0028](0028-culture-scenario.md): opt-in culture scenario with separately switchable voice, differentiation, symbols, slack, density and derived-evidence incentives, plus a frozen early token ceiling.

- [0029](0029-culture-v2.md): culture v2 run version with lossless context compaction, an open-goal prompt, uncounted rejection and empty handoffs, and a developed-interface size limit.
- [0030](0030-checkpoint-import.md): import a retained checkpoint as a new genesis, with inherited development scopes and newcomers.
- [0031](0031-villages.md): two villages on a wide map with a separation proof, herd groups, a first-window setting and a larger computation budget for this tag.
- [0032](0032-showcase-run.md): the showcase tag's local cold, arrivals and reactions, durable writes, call reuse on resume and a supervised resumable run.
- [0040](0040-local-providers.md): provider layer for local runs (ChatGPT sign-in, OpenAI-compatible, Anthropic), strict JSON validation with one repair, a provider ledger and in-memory keys.
- [0041](0041-built-in-developer.md): a bounded built-in developer with four tools, one validation command in a child process, a hashed run registry outside the repository and optional coding CLIs.
- [0042](0042-local-launcher.md): `pnpm world`, a page on 127.0.0.1 with the experiments' pipeline under the showcase worker, per-role budgets and keys passed only on a worker's standard input.
- [0043](0043-parallel-decision-calls.md): the independent decision calls of a launcher round sent in parallel by the worker, with the controller, archive and resume unchanged, and a request digest in the provider ledger.
