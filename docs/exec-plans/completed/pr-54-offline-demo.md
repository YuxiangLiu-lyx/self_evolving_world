# PR-54: Offline demo build and demo script

## Requirement summary

Seventh visualization item of the culture presentation (module plan in [PR-49](../completed/pr-49-speech-bubbles.md)). It adds a static build that can be opened offline and `docs/presentation/demo-script.md`, which lists, in the order of an 8-minute talk, each page to open, its link (with bookmarks) and what to show. No experiment runs and no model is called.

## Requirements

- R1: `pnpm demo:build` runs `pnpm build` (skipped with `--skip-build`) and writes `dist/demo/` (ignored like every `dist/` folder, or `--out DIR`) with:
  - `site/`, a copy of the production viewer with every published archive and presentation file;
  - `serve.mjs`, a dependency-free Node server bound to 127.0.0.1:4180 (`--port`, `--root`) that serves files below its root only;
  - `start-demo.command`, which starts the server and opens the observatory;
  - `README.txt`.
- R2: The demo needs no network. A browser test serves the production build through the same server source and opens every walkthrough page with every other host blocked; no request to another host may occur.
- R3: A unit test writes a demo from a fixture build and checks the files, content types, 404 for paths outside the site (including the server itself) and the refusal without a build.
- R4: `docs/presentation/demo-script.md` gives an 8-minute order:
  - the world and its record;
  - speech with listeners (B1);
  - the verified timeline and the highlight drawer;
  - an invitation and attendance (ex20, B3);
  - goal sentence pairs (ex23–ex24, ex21–ex22);
  - the lantern story line with Bram's part;
  - world growth (ex16 rounds 221 and 234, A4, ex26 round 154, D5);
  - a close.

  Each step has its link and the figures the page shows; conclusions are only those of `summary-a-d.md`.

- R5: `pnpm validate` passes, and the request compatibility comparison of ex7–ex26 stays identical.

## Scope and exclusions

- Opening pages from `file://` is not supported: browsers block module scripts and workers there, so the demo serves them from 127.0.0.1.
- Call links in the story line open the repository on GitHub and need network; the path is shown for a local checkout.

## Acceptance criteria

- `pnpm demo:build` produces a folder whose `start-demo.command` opens a working observatory with no network.
- Every link in the demo script opens the described state.

## Results

- R1: `scripts/demo-build.ts` (`pnpm demo:build`) wrote a 119 MB `dist/demo/`; `node dist/demo/serve.mjs` served it on 127.0.0.1:4180. Git, ESLint, Prettier and markdownlint already ignore `dist/`, so no tool configuration changes. The validation planner treats the packaging script as delivery tooling: it changes no archive, reconstruction or scene.
- R2: `apps/viewer/e2e/demo-offline.spec.ts` serves the production build through `SERVER_SOURCE` with every other host blocked. It opens bookmark B1, the ex23–ex24 pair, the story line and ex16 round 222; no other host was requested.
- R3: `scripts/demo-build.test.ts` (2 tests).
- R4: `docs/presentation/demo-script.md`. All 11 links in it were opened through the offline server. Each showed its described round, bookmark card, bubbles (with their calls) and current growth entry, with no console error.
- R5: see the PR validation. The request compatibility comparison of ex7–ex26 is identical.
