# ADR-0043: Parallel decision calls in launcher runs

- Date: 2026-12-08
- Decision status: Accepted (implementation)
- Builds on: [ADR-0042](0042-local-launcher.md)

## Context

The continuous controller asks for one person's decision at a time: in long-context worlds each
person may first send up to two query batches and then a plan, and the next person waits for all
of it. With four people a first round took about two minutes, too slow for a launcher run that
an audience watches. The people's requests of one round do not depend on each other: each is
built from the round-start world and that person's own task and query results.

## Decision

- **Send ahead in the launcher's worker, not in the controller.** When the controller asks for
  one person's decision, `parallelDecisions` (in `apps/simulator/src/parallel-decisions.ts`) also
  sends the requests of the other people that need a decision this round, built with the
  controller's own input builder from a copy of the round-start world, and, when such a reply is
  a query batch, the follow-up the controller will build from it. The controller still asks in
  its order and gets each reply from the request with the same digest; a request it builds
  differently is sent then. The controller, the archive, the call cache and resume do not change.
- **Same replies, same run.** A test runs one launcher world with deterministic replies with and
  without sending ahead and compares every call record and the final state (apart from when the
  controller asked and how long it waited).
- **Budgets first.** The controller's own request is sent before those sent ahead, and a request
  is sent ahead only while the role's budget, minus the calls in flight, has room. At most six
  requests are sent ahead at once.
- **A digest per request.** The provider ledger records the digest of the pipeline request each
  call answered (of its JSON form, as the archive keeps it), so that a ledger row can be joined
  to the archived call record. The worker writes the requests in flight to `live.json`, which the
  page shows as "thinking…" markers.

## Alternatives and reasons

- **Parallel calls in the controller.** The controller numbers attempts, keeps one pending call
  for resume and is shared by every archived experiment; changing it would risk their replay.
- **Fewer query batches or a faster setting.** Both change what the model is asked; the launcher
  keeps the experiments' requests.

## Costs and consequences

- An attempt's `elapsedMs` in the archive is how long the controller waited, which is shorter
  than the call for a reply sent ahead; the provider ledger keeps the call's own time.
- A request sent ahead that the controller then builds differently is a wasted call; the worker
  logs it. The test above sends none.
- **Stop at the round boundary.** The launcher's Stop no longer writes the showcase stop file,
  which the runner checks before every request and would end a round in its middle, after
  replies had been sent ahead. It writes a stop request that the worker turns into the stop file
  once a round is committed, when every reply of the round has been taken. A worker that dies in
  the middle of a round (a crash or a kill) still loses the replies sent ahead that the
  controller had not taken; resume asks for them again.
- A round still lasts as long as its slowest person's queries and plan.
