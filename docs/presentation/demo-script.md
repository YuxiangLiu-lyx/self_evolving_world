# Demo script: culture experiments in the replay viewer (8 minutes)

This is a presenter's walkthrough of the culture experiments ex16–ex26. It covers the speech bubbles, the verified culture timeline, highlight bookmarks, goal-sentence pairs, the lantern story line and world growth. Every text on screen is copied from the archives, and every item shows its round and its call. The figures below are the ones the pages show; the conclusions are those of [summary-a-d.md](summary-a-d.md).

## Before you start

1. Build the offline copy once: `pnpm demo:build` (or `pnpm demo:build -- --skip-build` after `pnpm build`). It writes `demo-build/` with the site, `serve.mjs`, `start-demo.command` and a README.
2. Start it: double-click `demo-build/start-demo.command`, or run `node demo-build/serve.mjs`. The server binds `http://127.0.0.1:4180` and needs no network.
3. Use a window at least 1440 pixels wide. Open the links of steps 1–7 in tabs in advance; each replay verifies its saved rounds when opened, which takes a few seconds for late rounds.
4. Labels and their verdicts were checked by agents, not yet by a person. [human-check.md](human-check.md) lists every cited moment for that check; say so if asked.

All links below are relative to `http://127.0.0.1:4180/`.

## 1. The world and its record (0:00–0:40)

- Open: [`observatory.html?experiment=ex24&round=1&actor=moss`](http://127.0.0.1:4180/observatory.html?experiment=ex24&round=1&actor=moss)
- Show: the map with six people, the round slider and the "Playback reads saved state" note. Each round is a verified, saved state; the viewer never advances the experiment and never calls a model.
- Show: the "Words this round" list under the map. Moss's first message to Sol carries "Round 1 · ordinary-6 · event-1-moss-4".

## 2. Words with their listeners (0:40–1:50)

- Open bookmark B1: [`observatory.html?experiment=ex24&round=70&actor=moss&bookmark=B1`](http://127.0.0.1:4180/observatory.html?experiment=ex24&round=70&actor=moss&bookmark=B1)
- Show: Moss's bubble, shortened, then "Full text": "Sol, I'd enjoy quiet company. A tiny invented story: a lantern tired of showing the way, so its friends sat beside it until dawn. …". Point at the dashed rings on Sol and Kai, the two listeners, and at `ordinary-129`.
- Show: the chapter card "A story three people told together." Click its cited rounds 73 and 75: Kai's sequel (`event-73-kai-808`) and Sol's ending (`event-75-sol-827`).
- Optional: the Speech button hides the bubbles; the list stays.

## 3. The verified culture timeline (1:50–2:40)

- Stay on ex24 and scroll to "Verified culture events".
- Show: one row per category: naming, narrative, continuation, norm, invitation and attendance, valued work. The note names the label files, ex24 rounds 1–80, verified by agents.
- Hover the narrative marks at rounds 70, 73 and 75, and click the continuation mark at 73. The replay moves to round 73 and to Kai.
- Open the "Highlights (20)" button in the header: the 20 highlights of experiments A–D, each a link to its run, round and person.

## 4. An invitation and who came (2:40–3:30)

- Open: [`observatory.html?experiment=ex20&round=12&actor=moss`](http://127.0.0.1:4180/observatory.html?experiment=ex20&round=12&actor=moss)
- Show: Moss's invitation bubble with "Meet at (14.99, 17.7) · round 18", the dashed meeting circle and the four listeners.
- Drag the slider to round 18 (or open bookmark B3: [`observatory.html?experiment=ex20&round=18&actor=kai&bookmark=B3`](http://127.0.0.1:4180/observatory.html?experiment=ex20&round=18&actor=kai&bookmark=B3)).
- Show: Lin, Moss and Sol highlighted as present, and Lin marked as having come from elsewhere. In the same round, Kai's words begin highlight B3: "I like the idea of making something together, with everyone free to contribute or simply watch."

## 5. One sentence apart: goal-sentence pairs (3:30–4:40)

- Open: [`observatory-compare.html?pair=ex23-ex24&round=70`](http://127.0.0.1:4180/observatory-compare.html?pair=ex23-ex24&round=70)
- Show: the same seed and world at round 70. EX23 (original goal sentence): nobody spoke this round. EX24 (open goal): Moss's lantern story. Step to 73 and 75 with ›.
- Say: in all three pairs the open-goal run was at least as high on every measure. Both arms received the same "Names, stories, views …" sentence, yet only the open-goal arm produced narratives, all of them in ex24.
- Optional: [`observatory-compare.html?pair=ex21-ex22&round=60`](http://127.0.0.1:4180/observatory-compare.html?pair=ex21-ex22&round=60) shows the unequal pair: EX21 ended at round 44 and holds its last round.

## 6. The lantern story line (4:40–5:50)

- Open: [`observatory-story.html?thread=lantern`](http://127.0.0.1:4180/observatory-story.html?thread=lantern)
- Show: 13 verified parts by Kai, Lin, Moss and Bram. Kai's round-79 tale in ex18 starts the line. Moss's round-121 ending in ex25 continues it across the import of ex18's round 120.
- Show: Bram's part at round 190, marked "Newcomer", continuing Lin's round-186 part: "An invented sequel: beside the lantern, the traveler found a bench. …"
- Click "Call ordinary-143" to show the original call file in the repository (needs network; offline, give the shown path in a local checkout). Click "Open in replay": the observatory opens ex25 at round 190 with Bram's bubble.

## 7. How the world grew (5:50–7:20)

- Open: [`observatory.html?experiment=ex16&round=222&actor=wren`](http://127.0.0.1:4180/observatory.html?experiment=ex16&round=222&actor=wren) and scroll to "World growth".
- Show the marked round-221 entry:
  - Wren asked for "hand-twist-cordage", and the World Agent decided `develop`.
  - `development-6` added `hand-twist-fiber-cord@1`.
  - Wren (round 224), Lin (261) and Kai (340) mastered it; Wren used it in 12 rounds and Lin in 2.
  - The request came from `ordinary-304` (`event-222-wren-2487`).
- Show the round-234 entry: the knot, `hand-tie-cord-knot@1`, mastered by Wren at 237 and used in 8 rounds.
- Open bookmark A4: [`observatory.html?experiment=ex16&round=356&actor=wren&bookmark=A4`](http://127.0.0.1:4180/observatory.html?experiment=ex16&round=356&actor=wren&bookmark=A4). The crossing slipped at 4.3 N; at round 400 the frapped lashing held 10 N.
- Open: [`observatory.html?experiment=ex26&round=155&actor=kai`](http://127.0.0.1:4180/observatory.html?experiment=ex26&round=155&actor=kai). The round-154 entry: Kai's "Emergency food search with empty-source rechecking" became `bounded-resource-search-low-health@1`, mastered by Kai at 155.
- Open bookmark D5: [`observatory.html?experiment=ex26&round=162&actor=kai&bookmark=D5`](http://127.0.0.1:4180/observatory.html?experiment=ex26&round=162&actor=kai&bookmark=D5). Kai's urgent message to Wren, who carried no food. Say: Kai's and Lin's satiety fell to 0, with lowest health 20 and 84; nobody died. The run stopped at round 162 after three rejected plans.

## 8. Close (7:20–8:00)

- Say what the viewer guarantees:
  - every word, name and quote on screen is the archived text, and each element names its round, event and call;
  - the timeline and story line use only verified labels, and bookmark quotes are resolved to their events or calls when the site is built;
  - nothing in the viewer changes an archive or a simulation result.
- Say what remains open: the label verdicts await the human check in [human-check.md](human-check.md).

## If something goes wrong

- A page stays on "Verifying saved state …": wait; late rounds of ex16 replay up to 100 rounds from their segment start.
- Port 4180 is busy: `node demo-build/serve.mjs --port 4190` and use that port in the links.
- The call links open GitHub and need network; every call file is also in the repository under the path shown beside the link.
