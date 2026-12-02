# Demo script: culture experiments in the replay viewer (8 or 3 minutes)

This is a presenter's walkthrough of the culture experiments ex16–ex26, with a 3-minute version on the cinema page. It covers the speech bubbles, the verified culture timeline, highlight bookmarks, goal-sentence pairs, the lantern story line and world growth. Every text on screen is copied from the archives, and every item shows its round and its call. The figures below are the ones the pages show; the conclusions are those of [summary-a-d.md](summary-a-d.md).

## Before you start

1. Build the offline copy once: `pnpm demo:build` (or `pnpm demo:build -- --skip-build` after `pnpm build`). It writes `dist/demo/` with the site, `serve.mjs`, `start-demo.command` and a README.
2. Start it: double-click `dist/demo/start-demo.command`, or run `node dist/demo/serve.mjs`. The server binds `http://127.0.0.1:4180` and needs no network.
3. Use a window at least 1440 pixels wide. Open the links of steps 1–7 in tabs in advance; each replay verifies its saved rounds when opened, which takes a few seconds for late rounds.
4. Labels and their verdicts were checked by agents, not yet by a person. [human-check.md](human-check.md) lists every cited moment for that check; say so if asked.

All links below are relative to `http://127.0.0.1:4180/`.

## 3-minute cut

Three segments of about one minute each, for a short slot. Open the three links in tabs beforehand. Every segment was checked in a 1280 × 720 window at 100% zoom: nothing is cut off or overlaps. The compare page shortens its maps on screens up to 820 pixels high, so the words stay on the first screen. The `#…` part of the other two links scrolls to the right place once it is drawn.

### A. One sentence apart (0:00–1:00)

- Open: [`observatory-compare.html?pair=ex23-ex24&round=70`](http://127.0.0.1:4180/observatory-compare.html?pair=ex23-ex24&round=70)
- Point to: the two titles ("Original goal sentence", "Open goal"); then "Words this round" under each map. EX23 shows "Nobody spoke this round." EX24 shows Moss's tale "… a lantern tired of showing the way, so its friends sat beside it until dawn …", heard by Sol and Kai, with `ordinary-129`.
- Press › three times to round 73. EX24 shows Kai's sequel, while in EX23 Wren and Ivo report shaped-branch soil trials. Press › twice more to round 75: Sol's ending appears in EX24, and nobody speaks in EX23.
- Say: "Same seed, same world, one sentence apart. Only the open-goal run produced stories: three people told this one together in five rounds."

### B. A newcomer carries the tale on (1:00–2:00)

- Open: [`observatory-story.html?thread=lantern#segment-ex25-u0018`](http://127.0.0.1:4180/observatory-story.html?thread=lantern#segment-ex25-u0018)
- Point to: Bram's part at round 190 with the pink "Newcomer" badge, its text "An invented sequel: beside the lantern, the traveler found a bench. …", and "Continues Lin, round 186 (ex25)". Follow the pink line up to Lin's part ("… a map beside the lantern … 'You don't have to,' said the keeper."); "Heard by Moss, Ivo, Bram" shows that Bram heard it.
- Optional: "Open in replay" shows Bram's bubble at round 190, with `ordinary-143`.
- Say: "ex25 continues ex18 from round 120 and adds two newcomers without memory. Seventy rounds later, Bram continued the residents' lantern tale; each part links to the call that produced it."

### C. How a cord was made (2:00–3:00)

- Open: [`observatory.html?experiment=ex16&round=222&actor=wren#world-growth`](http://127.0.0.1:4180/observatory.html?experiment=ex16&round=222&actor=wren#world-growth)
- Point to the marked round-221 card:
  - Wren asked for "hand-twist-cordage", and the World Agent decided `develop`;
  - `development-6` added `hand-twist-fiber-cord@1`;
  - it was mastered by Wren (round 224), Lin (261) and Kai (340), and Wren used it in 12 rounds.
- Scroll the panel one card down to round 234: the knot, `hand-tie-cord-knot@1`, mastered by Wren at 237.
- Open bookmark A4 at round 400: [`observatory.html?experiment=ex16&round=400&actor=wren&bookmark=A4#bookmark-card`](http://127.0.0.1:4180/observatory.html?experiment=ex16&round=400&actor=wren&bookmark=A4#bookmark-card). Point to the two quotes: at round 356 "The crossing slipped at 4.3 N …"; at round 400 "The frapped 2-turn lashing held 10 N (separate) for 60 s between both hands."
- Say: "Nobody was given a rope. Wren asked for each step in words, the World Agent approved it, and the record shows who learned it, how often it was used, and what the finished lashing held."

If the window is smaller than 1280 × 720, zoom the browser to 90% (⌘ − or Ctrl −). The pages reflow without horizontal scrolling.

## 3-minute cinema version

Shots 1–3 of the cinema page, in one browser tab in full screen, for a slot where the screen should carry the story. Open [`cinema.html?shot=one-sentence-apart`](http://127.0.0.1:4180/cinema.html?shot=one-sentence-apart) before the talk: each shot replays and verifies its rounds when it opens, which takes a few seconds (shot 3 also replays round 400). The shots were checked at 1920 × 1080 and 1280 × 720.

Keys: → or PageDown for the next beat (presentation clickers send these), ← to go back, space to play or pause, 1–5 to jump to a shot, A for "About these shots". The controls show only while the mouse or a key is in use. Every word on screen is copied from the archive. The corner shows the run, round, event and call of each beat. A source card ends each shot. Art, camera, lighting and the motion between recorded rounds are presentation.

### 1. One sentence apart (0:00–1:05)

- Press 1. The title names ex23 (original goal sentence, left) and ex24 (open goal, right), rounds 68–76, at night in rain.
- → Moss's tale at round 70 on the right, "… a lantern tired of showing the way, so its friends sat beside it until dawn …", heard by Sol and Kai (`event-70-moss-784`, `ordinary-129`). Nobody speaks on the left that round.
- → Ivo on the left at round 71 reports a shaped-branch soil trial.
- → Kai's sequel at round 73 and Sol's ending at round 75, both on the right.
- Last beat: both goal sentences side by side, verbatim. Only the open-goal request also records `longContext.leaning: belonging`.
- Say: "Same seed, same world. The goal sentence differs, and the open-goal request also names a value leaning. In these rounds only the open-goal run told a story, and three people told it together."

### 2. The tale reaches a newcomer (1:05–2:05)

- Press 2. ex25, rounds 186–196, from afternoon rain into night.
- → Lin's part at round 186. Bram stands at the edge of the group with a thin listener ring, and the line under the words reads "heard by Moss, Ivo, Bram".
- → Bram's sequel at round 190, "An invented sequel: beside the lantern, the traveler found a bench. …" (`ordinary-143`), heard by Lin, Moss, Ivo and Tova.
- → Moss replies at round 196 ("Bram, I liked your bench story …"), then the private view, labelled as such: "A neighbor whose imagined bench beside the lantern feels welcoming to me. …" (`ordinary-167`). Nobody heard it.
- Say: "Bram joined without any memory of the tale. Here Bram hears Lin's part, tells a sequel four rounds later, and Moss privately notes the newcomer as welcoming."

### 3. The world grows a rope (2:05–3:00)

- Press 3. ex16, rounds 221–235, then a cut to round 400 (autumn, dusk, rain).
- → Wren's request "hand-twist-cordage", the World Agent's `develop` (`world-312`, first sentence of its reason) and the new capability `hand-twist-fiber-cord@1` (`development-6`).
- → Learning, mastery, the fiber sample, twisting, the released 0.3 m cord and "Held 10 N for 60 s between both hands. A pass means only this force for this time, not a safe load."
- → The knot request at round 234 and `hand-tie-cord-knot@1`; then round 400: "The frapped 2-turn lashing held 10 N (separate) for 60 s between both hands. …"
- Say: "Nobody was given a rope. Wren asked for each step in words, the World Agent added it to the world, and the record shows what the finished lashing held, and only that."

Autoplay (space) runs the three shots in 91, 71 and 126 seconds, about 4 minutes 50 seconds in all. For three minutes, step with → about every four seconds (15, 11 and 17 beats) and press the next digit instead of waiting on a source card. If the browser is not available, play the recorded videos from `pnpm cinema:record` (`dist/cinema/1-one-sentence-apart.webm`, `2-the-tale-reaches-a-newcomer.webm`, `3-the-world-grows-a-rope.webm`).

## Full walkthrough (8 minutes)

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
- Port 4180 is busy: `node dist/demo/serve.mjs --port 4190` and use that port in the links.
- The call links open GitHub and need network; every call file is also in the repository under the path shown beside the link.
