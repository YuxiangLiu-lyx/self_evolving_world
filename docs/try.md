# Try it with your own AI

`pnpm world` starts a local page where you run the self-evolving world on your own machine with
your own models. It is the same pipeline as the experiments: the culture v2 world, its prompts,
interfaces, World Agent and development handoffs. You choose the goal text, the people, the
layout, the number of rounds, and a provider and model for each of three roles.

This is a local tool, not a hosted service. The page listens on 127.0.0.1 only.

## Requirements

- macOS or Linux with Node 24.22.2 and pnpm 10.34.9 (see the [quick start](../README.md)).
- `pnpm install` in a clone of this repository.
- At least one model provider:
  - a ChatGPT account that can use `pnpm experiment:login`;
  - an API key for OpenAI, OpenRouter or Anthropic;
  - or a local OpenAI-compatible server such as Ollama or vLLM.
- Optional: Claude Code (`claude`) or Codex (`codex`) on your PATH and logged in, if you want
  one of them as the developer.

## Start

```sh
pnpm world
```

Open the address it prints (`http://127.0.0.1:4280/` by default; `pnpm world -- --port 4300`
chooses another port; avoid ports that browsers block, such as 4190, the default before). The first start builds the page and, if it is missing, the observatory
(`pnpm build`), which takes a minute or two.

### Start from saved settings

`pnpm world -- --start <settings.json>` serves the page and starts a run with saved settings, as
**Start** does. Keys come from the environment variables below. If the run cannot start (for
example, no ChatGPT session or a missing key), the terminal prints the reason and the page shows
it too. The page also has a **Load preset** button for every file in
[`try-configs/`](try-configs/), which fills the form without starting. Four examples:

- [`try-configs/live.json`](try-configs/live.json): a short live run, 4 people close together on
  the ring for 3 rounds, ChatGPT sign-in for all three roles and the built-in developer on, so
  that every feature can happen. The first round lasts about as long as the slowest person's
  queries and plan; the next rounds pass quickly while everyone follows a plan.

  ```sh
  pnpm world -- --start docs/try-configs/live.json
  ```

- [`try-configs/demo.json`](try-configs/demo.json): the live-demo run, 3 people on the ring for
  30 rounds, ChatGPT sign-in for all three roles, and the built-in developer limited to 8 replies
  and 10 minutes per handoff.

  ```sh
  pnpm world -- --start docs/try-configs/demo.json
  ```

- [`try-configs/chatgpt-signin.json`](try-configs/chatgpt-signin.json): ChatGPT sign-in for all
  three roles, 3 people for 20 rounds.

  ```sh
  pnpm experiment:login
  pnpm world -- --start docs/try-configs/chatgpt-signin.json
  ```

- [`try-configs/api-keys.json`](try-configs/api-keys.json): one Anthropic key, 3 people for 20
  rounds, a different model per role (Claude Haiku 5.5 for decisions, Claude Sonnet 5.5 for the
  World Agent, Claude Opus 5.5 for the developer).

  ```sh
  read -rs ANTHROPIC_API_KEY && export ANTHROPIC_API_KEY
  pnpm world -- --start docs/try-configs/api-keys.json
  ```

  To use another provider for a role, change its `kind`, `model` and, for an OpenAI-compatible
  server, `baseUrl`, and set that role's key variable (for example `SEW_DECISION_API_KEY`).

## Sign-in and API keys

Each role has a provider:

| Provider          | What you enter                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ChatGPT sign-in   | Nothing. Press **Sign in with ChatGPT**: it runs `pnpm experiment:login` (a browser window opens). The page shows only whether a session exists.                   |
| OpenAI-compatible | A base URL, a model name and, for hosted services, a key. `https://api.openai.com/v1`, `https://openrouter.ai/api/v1`, `http://localhost:11434/v1` (Ollama), vLLM. |
| Anthropic         | A model name and a key. The Messages API with structured JSON output; optionally a gateway base URL.                                                               |

Type a key into the role's key field and press **Use key**, or set an environment variable
before `pnpm world`:

- `SEW_DECISION_API_KEY`, `SEW_WORLD_API_KEY`, `SEW_DEVELOPER_API_KEY` (one role each);
- otherwise `ANTHROPIC_API_KEY` for Anthropic, `OPENAI_API_KEY` for api.openai.com and
  `OPENROUTER_API_KEY` for openrouter.ai.

A local server on localhost needs no key. **Test connection** makes one tiny call for a role and
shows OK or the error.

## Choosing models per role

| Role            | What it does                                                                                              | Calls                                    |
| --------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Decision agents | Every person's plans: what to do next, what to say, what to request. Each reply is one JSON plan.         | Most of the calls                        |
| World Agent     | Reviews requested capabilities: reuse an existing one, develop a new one, or reject.                      | A few per hundred person-rounds          |
| Developer       | Implements a capability the World Agent decided to develop, as TypeScript code that must pass validation. | Up to 12 replies per development handoff |

Every reply must be valid JSON for its schema; one invalid reply gets one repair request. The
page counts invalid outputs per role, provider and model. Decision agents and the World Agent
have a 3,500-token output limit per reply (the experiments' limit), which includes any reasoning
the model does: for reasoning models, keep **Effort** at `low` for these two roles.

The developer is the most demanding role. **Built-in** works with any of the three providers.
**Claude Code CLI** (`claude -p`, edit tools only) or **Codex CLI** (`codex exec`, workspace-write
sandbox) use your logged-in CLI instead; the launcher removes its key variables from their
environment, so they use their own login.

## Settings

| Setting          | Effect                                                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| People (2–12)    | Names and leanings. A leaning is one or a few words the person values ("You tend to value …"); nothing else reads it.                                                 |
| Goal             | The goal sentence of every person's instructions, prefilled with the culture v2 open goal. Everything else in the instructions stays the experiments' text.           |
| Spawn layout     | **Ring**: around one clearing, as culture v2. **Four settlements**: the showcase run's starting places and food (not its local cold or arrivals). **Random**: seeded. |
| Rounds           | One round is one world step; the run ends after this many.                                                                                                            |
| Budget           | Calls per role, repairs and connection tests included. A role that reaches its budget stops the run.                                                                  |
| Developer limits | 12 replies, 4 validations and 30 minutes per handoff by default.                                                                                                      |

**Start** first shows one line with the provider and model of every role and the world's size, and
starts only after **Confirm start**. It creates `runs/<time>/` and starts the run. **Stop** stops at
the next round boundary, once the round's decisions are in, and checkpoints. **Resume** continues a stopped
run from its newest checkpoint, as the showcase run does; no answered call is requested again. Keys
are not stored, so after restarting the launcher enter them again before **Resume**.

The form always shows the settings of the run you watch (the running one, or one chosen under
**Choose a saved run**, or `?run=<id>` in the address), keys excluded, and is locked while a run
goes. While a run goes, the page shows the map (the observatory's scene), an event feed, capability
requests and their status (reused, developing, registered, rejected), the developer's success rate,
calls used per role and invalid outputs per model. **Open in observatory** opens the run's archive
in the existing observatory.

The map is drawn for an audience. Each person's latest words appear in a speech bubble over them for
about 8 seconds, verbatim, with who heard them; words longer than 140 characters are cut at a word
boundary and end in "…", and bubbles of people standing close together are moved apart. When the
developer's package is registered, a banner over the map names the capability, the person who asked
for it, their request and the round for about 10 seconds, and **Grown so far** beside the map lists
every registered capability. While a person's decision is being asked for, "thinking…" stands
beside them, and the World Agent and the developer get the same marker in the map's corner while
they work; people glide from one snapshot to the next instead of jumping. On windows at least 1440
pixels wide the status line, the bubbles, the list and the event feed use larger type.

### Logs

Every run is saved automatically under `runs/<time>/` as it goes. The **Logs** tab beside the
**Map** tab, above the map, shows the logs of the run you watch, the running one while it runs,
and updates after every round without a reload; choose any saved run to read its logs. Everything
in the tab is read from the run's saved files, so a reload shows the same logs.

- **Run**: people, layout, goal, each role's provider and model (never a key), when it started,
  the current round, and calls and tokens per role. **Download the run folder (.zip)** and
  **Files** (any single file) give the files themselves.
- **Rounds, newest first**: per person, the decision (intention, plan steps and words, verbatim),
  the step being followed, the action, the words said, the movement from → to, the events and
  failures. Filter by person and by event type. **Round N** shows that round's end on the map,
  until **Back to live**. Decisions of the round being decided appear before the round ends.
- **Model calls, newest first**: role, model, whom and which round it was for, latency, tokens
  and valid, invalid, repaired or failed, and the calls in flight. A row opens its request and
  reply.
- **Capability requests**: one card per request, updating as it goes: the request, the World
  Agent's review and specification, the developer's replies and each validation's output, the
  outcome, and who learned and who first used (or tried) the capability.

Keys the launcher holds, its key variables, bearer and JWT-shaped tokens and token fields are
replaced by `[REDACTED]` in the tab, in each call's request and reply, and in every download.

## What a run keeps

`runs/<time>/` (git-ignored) holds the configuration with the models (no key), the provider
ledger (`ledger.jsonl`: role, provider, model, outcome and token usage of every call), each
development handoff's transcript and validation output under `development/`, the packages that
passed under `registry/`, and the archive under `experiment/ex1/`.

## Cost and time

Measured in the experiments with one ChatGPT model (`gpt-6.1-sol`): per person and round about
0.24–0.29 decision calls and 0.02–0.03 World Agent calls, about 2,100–2,700 tokens, at about
11 seconds per call. Development handoffs came about once per 120–170 person-rounds. Other models
and providers differ, and you pay your provider's prices. The launcher sends the decision requests
of one round together, so a run takes less time than the call time below: a round lasts about as
long as its slowest person's queries and plan.

| Example               | Decision calls | World Agent calls | Tokens (without development) | Call time |
| --------------------- | -------------: | ----------------: | ---------------------------: | --------- |
| 3 people, 20 rounds   |          15–18 |               1–2 |                 130k to 160k | 3–4 min   |
| 6 people, 100 rounds  |        145–175 |             12–18 |                 1.3M to 1.6M | 30–35 min |
| 10 people, 300 rounds |        720–870 |             60–90 |                 6.3M to 8.1M | 2.5–3 h   |

Each development handoff adds up to 12 developer replies, which read the contract and examples
(often tens of thousands of tokens per reply), plus about 5 seconds per validation. With a
ChatGPT sign-in, calls count against your plan's usage limits instead of a bill.

## Live demo and rehearsal runs

For a live demo of a few rounds, start the short live preset and watch it in Google Chrome:

```sh
pnpm world -- --start docs/try-configs/live.json
```

Then open `http://127.0.0.1:4280/`. The command needs a ChatGPT session (`pnpm experiment:login`);
without one, the terminal and the page say so and nothing starts. The live map shows "thinking…"
beside each person while their decision is asked for; with `gpt-6.1-sol` the first movement came
after about 40 seconds in two runs, the later rounds within a second. To read the same run's logs
while it runs, click **Logs**, the tab beside **Map** above the map; it updates after every round.

For a longer run, `docs/try-configs/demo.json` (3 people, 30 rounds) starts the same way.

Two rehearsal runs are kept as fallbacks. `runs/` is git-ignored, so they exist only on the
machine where they ran, not in a clone:

- `20261207T232841Z`: [`demo.json`](try-configs/demo.json) on 2026-12-07, complete. 30 rounds in
  8.1 minutes; 38 decision and 3 World Agent calls on `gpt-6.1-sol`, every reply valid at the first
  try. One capability request (Lin at round 21, "Assess unfamiliar food safely"), which the World
  Agent answered with the existing `probe`; no development handoff, so nothing was grown.
- `20261208T023311Z`: a verification run on 2026-12-08 with 6 people on the ring and every role on
  ChatGPT sign-in, stopped after round 16. In round 11 Wren asked for a way to cultivate meadow
  roots; the developer registered `propagation-cultivation@1` after three validations, Wren
  mastered it in round 13 and tried it in round 14 (it failed: the plot was obstructed). A second
  request, Sol's, was rejected after four failed validations. The package plants a root as a
  trial but grows nothing: cultivation is not implemented, as its developer's note says.

To show one, run `pnpm world` and open `http://127.0.0.1:4280/?run=20261207T232841Z` (or
`?run=20261208T023311Z`). The form shows its settings and the map its last round; **Logs** shows
every round, call and capability request (for the verification run, each step from Wren's request
to the failed use); **Open in observatory** replays the rounds, verified, with the observatory's
speech bubbles.

With 3 people for 30 rounds a development handoff is unlikely: the experiments had about one per
120–170 person-rounds, and the demo run had none in 90. A live demo of that preset will probably
not show the capability banner.

## Limitations

- **Weaker developer models may fail to grow capabilities.** Packages must type-check, pass
  their own tests and install into the current world; a handoff that does not pass is rejected
  and the world goes on without the capability.
- **Generated code runs on your machine.** A package that passed validation is loaded into the
  run's worker process. Validation also runs the package's own tests. The checks refuse imports
  other than the world core and code that reaches the host (process, network, timers, eval and
  more), and run in a child process without keys and with a time limit, but they are not a
  security sandbox. Do not run models you do not trust as the developer.
- **Keys and privacy.** Keys stay in the launcher's memory. They are never written to disk, to
  runs, archives, ledgers or logs, and are removed from every error and printed request. Prompts
  and replies go to the providers you choose; local servers keep them on your machine.
- The observatory replays a run only as far as its own registry allows: a round in which a
  generated capability acts needs that capability's code, which the browser does not have. The
  launcher page's map shows the whole run.
- One run at a time.
