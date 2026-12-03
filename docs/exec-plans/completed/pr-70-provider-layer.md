# PR-70: provider layer and key handling

## Requirement summary

The user wants anyone who clones the repository to run the full self-evolving world with their
own AI, through a local sign-in or an API key, with the provider and model chosen separately for
three roles: decision agents, World Agent and developer. This first PR adds the provider layer
and key handling beside the existing ChatGPT transport. The built-in developer (PR-71) and the
launcher page (PR-72) follow.

## Requirements

- R1: A provider configuration per role (`decision`, `world`, `developer`) with three kinds:
  - `chatgpt-signin`: the existing login, token renewal, Responses endpoint and stream reader,
    none of them modified;
  - `openai-compatible`: base URL, API key and model (OpenAI, OpenRouter, Ollama, vLLM), through
    Chat Completions with a JSON schema response format;
  - `anthropic`: API key and model, through the Messages API with `output_config.format`.

  A configuration never holds a key; a key-like field is refused.

- R2: Decision agents and the World Agent use the experiments' request builder
  (`continuousRequest`) and their parsers. For the same input, the body sent for
  `chatgpt-signin` is byte-identical to the body the existing `continuousProvider` sends.
- R3: Every response gets strict JSON validation against the request's schema (and, for the
  bounded decision envelope, a JSON object in `result_json`), with one repair retry. Outcomes
  are counted per role, provider and model.
- R4: Token usage is read from each provider's usage fields. Ledger entries record role,
  provider, model, kind, outcome, usage and a redacted error, and never a key.
- R5: Keys are typed into the local page or set as environment variables. They are kept in
  process memory only (`KeyRing`), never serialized, and redacted from errors, evidence,
  ledgers and printed requests.
- R6: A connection test makes one tiny call for a role and returns OK or a redacted error.
- R7: Tests without paid calls: fake OpenAI-compatible and Anthropic servers returning valid,
  invalid and repairable responses, an injected fetch for the ChatGPT transport, and a check
  that a fake key never appears in any file or error the layer produces.

## Scope and exclusions

- New modules only (`apps/simulator/src/provider-*.ts`). No existing transport, controller,
  scenario or showcase code path changes; the showcase run keeps its own provider.
- No launcher, developer loop or run store; those are PR-71 and PR-72.
- No model call, no experiment, no archive change.

## Acceptance criteria

- `pnpm validate` passes with the new tests.
- The ChatGPT body identity test, the fake-server tests and the key-absence test pass.

## Results

- `apps/simulator/src/provider-config.ts`, `provider-keys.ts`, `provider-schema.ts`,
  `provider-transports.ts` and `provider-role.ts`, with 17 tests in
  `apps/simulator/test/provider.test.ts` (fake servers in `provider-servers.ts`).
- The ChatGPT body built from an archived ex16 input equals the body of `continuousProvider`
  byte for byte, and the neutral form restores the experiments' request for an ordinary and a
  World Agent call.
- `pnpm validate` passed locally (Node 24.22.2, pnpm 10.34.9): typecheck, lint, format,
  architecture, the full unit suite, deep reconstruction of all 26 archives (the new simulator
  files are shared runtime inputs), build, browser checks and docs.

## Limitations

- No real provider was called. The connection test and the transports were exercised only
  against local fake servers and an injected fetch.
- A repair request's usage is in the provider ledger only; the run's attempt keeps the usage of
  the reply it parsed (see [ADR-0040](../../decisions/0040-local-providers.md)).
