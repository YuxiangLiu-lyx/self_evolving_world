# PR-75: demo readiness: one browser engine, a safe start and a rehearsal check

## Requirement summary

The user asked for the demo pages to be made dependable for the talk, with no experiment or model call. The built offline demo (`pnpm demo:build`) was checked in four engines through every link of `docs/presentation/demo-script.md`, plus two ex27 rounds and every cinema shot:

- Playwright's Chromium and the installed Google Chrome 158 verify every page and every shot;
- WebKit (Safari's engine) stops with "Replay mismatch" on 6 of 16 pages, among them ex16 at round 222 and ex24 at round 70;
- Firefox stops on 8 of 16.

The replays recompute each saved round in the browser and compare its digest. ECMAScript does not fix the last bit of `Math.hypot`, `Math.sin`, `Math.exp` and the like. On 20,000 inputs, WebKit and Firefox differ from Node's `Math.hypot` in about 36% of results, while Chromium matches it exactly. The world core uses `Math.hypot` 59 times. A browser other than a Chromium one can therefore fail to verify a recorded round, even though the archive is intact.

The start script also opens the default browser after a fixed one-second wait, whether or not the server started; a port already in use ends the server with a stack trace.

## Requirements

- R1: Every replaying page warns when the browser's `Math.hypot` differs from the V8 results that the archives were verified with, and a replay mismatch in such a browser says that the page needs Google Chrome or another Chromium browser. Chromium browsers show no warning.
- R2: `start-demo.command` waits until the server answers and then opens Google Chrome when it is installed (else another Chromium browser, else the default browser with a printed warning). `serve.mjs` reports a port in use in one line, says whether a demo server already answers there, and survives a file read error.
- R3: `pnpm demo:check` rehearses the built demo in the installed Google Chrome (or a named browser): every link of the demo script and every cinema shot of both cuts, stepped through. It prints each page's or shot's time until verified, fails on any mismatch, page error, failed request or request to another host, and exits non-zero on failure.
- R4: The demo script, the demo folder's README and PRODUCT F-154 state the browser requirement and the rehearsal command.

## Scope and exclusions

- No change to the world core, its arithmetic or any archive. Making replays agree across engines would need portable math in `packages/world-core`; that is recorded as a recommendation for the user to decide, not done here.
- No experiment, model call or `README.md` edit.

## Acceptance criteria

- Unit tests of the engine check (a matching and a differing `Math.hypot`), the start script and the server's port and read-error handling.
- A browser test shows the warning in WebKit-like conditions without depending on a second engine in CI, and none in Chromium.
- `pnpm demo:check` passes locally in Google Chrome 158; its output is recorded below.
- `pnpm validate` passes.

## Progress

- Survey (2026-12-06, macOS 15.6.1, Node 25.2.1, Playwright Chromium, Chrome 158.0.8127.108, Playwright WebKit 27.2 and Firefox 159): results above. On 4,000 map-distance inputs Chrome matched Node's `Math.hypot` on all; WebKit differed on 1,536 and Firefox on 1,521.
- R1: `apps/viewer/src/engine-math.ts` checks twelve `Math.hypot` cases against V8's results. The observatory, compare, cinema and ex9 pages show a red note at the top when they differ, and `Replay mismatch at N.` carries the same advice.
- R2: `serve.mjs` reports "A demo server already answers at …" or "Port N is used by another program …" and exits 1; an unreadable file is a 500. `start-demo.command` waits up to 20 s for the page, then opens Google Chrome, Edge, Brave, Arc or Chromium, else the default browser with a warning.
- R3: `pnpm demo:check -- --cut talk` in Chrome 158: all 22 checks passed (14 walkthrough pages and 8 talk-cut shots). Times until verified: up to 8.6 s for ex16 at round 400; the ex27 shots show their first screen after 4.6–13.4 s, and the slowest later step took 3.2 s. In WebKit, `--only pages` failed 5 of 14 with the advice and exited 1.
- R4: the demo script's "Before you start", the demo README, PRODUCT F-154 and ARCHITECTURE.
- Launcher (`pnpm world`, not changed): with `HOME` set to an empty folder, so that no ChatGPT session file is read, it served its page in about 3 s, and the page loaded in Chrome in 0.8 s.
