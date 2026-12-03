# ADR-0040: Local providers and key handling

- Date: 2026-12-03
- Decision status: Accepted (implementation; first use is the local launcher)
- Builds on: [ADR-0007](0007-single-round-model-adapter.md), [ADR-0026](0026-bounded-long-development.md)

## Context

Every experiment so far called one model through the plan-funded ChatGPT transport. Someone who
clones the repository should be able to run the same world with their own AI: a ChatGPT sign-in,
an OpenAI-compatible server (OpenAI, OpenRouter, Ollama, vLLM) or the Anthropic API, chosen
separately for decision agents, the World Agent and the developer. Their keys must never leave
process memory.

## Decision

- **One neutral request.** Decision agents and the World Agent keep the experiments' request
  builder (`continuousRequest`). Its Responses-shaped request becomes a neutral one
  (instructions, messages, JSON schema, output limit). Each provider translates it:
  - `chatgpt-signin` restores the Responses body byte for byte and sends it through the existing
    sign-in, renewal and stream reader. None of them changes.
  - `openai-compatible` sends Chat Completions with a strict `json_schema` response format.
  - `anthropic` sends the Messages API with `output_config.format`. Constraints that structured
    outputs do not accept are removed from the sent schema and checked locally.
- **Strict validation, one repair.** Every reply must be exactly one JSON value that matches the
  schema. For the bounded decision envelope, `result_json` must also hold a JSON object. One
  invalid reply gets one repair request that contains the reply and the validation error. A
  reply that is still invalid goes to the pipeline, whose parsers reject it as before.
- **Ledger.** Every request is one ledger line with role, provider, model, kind (call, repair or
  test), outcome, usage, status and a redacted error. Usage comes from each provider's own
  fields. The run's attempt records the usage of the reply it parsed. A repair request appears
  only in the ledger, so the frozen per-attempt output limit still applies to one reply.
- **Keys.** A `KeyRing` holds keys per role in memory. It is filled from the local page or from
  environment variables (`SEW_<ROLE>_API_KEY`, then `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or
  `OPENROUTER_API_KEY`). It never serializes a key. Transports remove their key from evidence
  and errors; the role layer also removes credential-shaped strings. A configuration that
  contains a key-like field is refused.
- **Plain fetch.** The transports use `fetch`, not provider SDKs. The simulator's documented
  dependencies are its own source, the public core API, Node built-ins and `fetch`, and the
  same code serves all three providers and the local fake servers of the tests.

## Alternatives and reasons

- **Provider SDKs.** They would add runtime dependencies to the simulator, outside its allowed
  dependencies, and still need a separate path for OpenAI-compatible servers.
- **Native tool calling for structured output.** Each provider has its own tool format, and the
  plan-funded transport permits no tools. A JSON schema works for all three.
- **Adding repair usage to the attempt.** Two replies can exceed the frozen output limit of one
  attempt and would pause the run for a reason that is not the model's output.

## Costs and consequences

- Archives of launcher runs undercount tokens when a repair happens; the run's provider ledger
  has the full count.
- Generic OpenAI-compatible servers differ in their JSON schema support. A server that rejects
  the schema fails the call with its HTTP error.
