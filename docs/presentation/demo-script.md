# Demo script: culture experiments in the replay viewer (8 or 3 minutes)

This is a presenter's walkthrough of the culture experiments ex16–ex26, with a 3-minute version on the cinema page and a cinema version of the showcase run ex27. It covers the speech bubbles, the verified culture timeline, highlight bookmarks, goal-sentence pairs, the lantern story line and world growth. Every text on screen is copied from the archives, and every item shows its round and its call. The figures below are the ones the pages show; the conclusions are those of [summary-a-d.md](summary-a-d.md).

## Before you start

1. Build the offline copy once: `pnpm demo:build` (or `pnpm demo:build -- --skip-build` after `pnpm build`). It writes `dist/demo/` with the site, `serve.mjs`, `start-demo.command` and a README.
2. Rehearse it: `pnpm demo:check` opens every page linked below and steps through every cinema shot in the installed Google Chrome, in both cuts. It prints how long each takes to verify and fails on any replay mismatch, page error or request to another host. `-- --cut talk` checks only the talk cut, and `-- --browser webkit` or `firefox` checks another engine.
3. Use Google Chrome, or another Chromium browser (Microsoft Edge, Brave, Arc). Each page recomputes the saved rounds and compares them with the archive. Safari and Firefox round some math results (`Math.hypot`, `Math.sin`) differently from V8, so several pages stop with "Replay mismatch" there, and a red note at the top says so.
4. Start it: double-click `dist/demo/start-demo.command`, which waits for the server and opens the observatory in Chrome, or run `node dist/demo/serve.mjs`. The server binds `http://127.0.0.1:4180` and needs no network. If the port is in use, it says whether an older demo server is already running there.
5. Use a window at least 1440 pixels wide. Open the links of steps 1–7 in tabs in advance; each replay verifies its saved rounds when opened. In Chrome this takes up to 8 s for ex16 at round 400 and 11 s for ex27 at round 180. A cinema shot of ex27 shows its first screen 5–15 s after it is opened, and the talk cut verifies the other shots in the background.
6. Labels and their verdicts were checked by agents, not yet by a person. [human-check.md](human-check.md) lists every cited moment for that check; say so if asked.

All links below are relative to `http://127.0.0.1:4180/`.

## 3-minute cut

Three segments of about one minute each, for a short slot. Open the three links in tabs beforehand. Every segment was checked in a 1280 × 720 window at 100% zoom: nothing is cut off or overlaps. The compare page shortens its maps on screens up to 820 pixels high, so the words stay on the first screen. The `#…` part of the other two links scrolls to the right place once it is drawn.

### A. One sentence apart (0:00–1:00)

- Open: [`observatory-compare.html?pair=ex23-ex24&round=70`](http://127.0.0.1:4180/observatory-compare.html?pair=ex23-ex24&round=70)
- Point to: the two titles ("Original goal sentence", "Open goal"); then "Words this round" under each map. EX23 shows "Nobody spoke this round." EX24 shows Moss's tale "… a lantern tired of showing the way, so its friends sat beside it until dawn …", heard by Sol and Kai, with `ordinary-129`.
- Press › three times to round 73. EX24 shows Kai's sequel, while in EX23 Wren and Ivo report shaped-branch soil trials. Press › twice more to round 75: Sol's ending appears in EX24, and nobody speaks in EX23.
- Say: "Same seed, same world, one sentence apart. In this pair only the open-goal run produced stories: three people told this one together in five rounds. Three pairs cannot prove that the sentence caused it. We then asked 40 recorded decisions again under both goals, and found no measurable difference for a single decision."

### B. A newcomer carries the tale on (1:00–2:00)

- Open: [`observatory-story.html?thread=lantern#segment-ex25-u0018`](http://127.0.0.1:4180/observatory-story.html?thread=lantern#segment-ex25-u0018)
- Point to: Bram's part at round 190 with the pink "Newcomer" badge, its text "An invented sequel: beside the lantern, the traveler found a bench. …", and "Continues Lin, round 186 (ex25)". Follow the pink line up to Lin's part ("… a map beside the lantern … 'You don't have to,' said the keeper."); "Heard by Moss, Ivo, Bram" shows that Bram heard it.
- Optional: "Open in replay" shows Bram's bubble at round 190, with `ordinary-143`.
- Say: "ex25 continues ex18 from round 120 and adds two newcomers without memory. Seventy rounds later, Bram continued the residents' lantern tale; each part links to the call that produced it. We asked that decision again: with the tale in the input, Bram continued it in 8 of 8 answers, without it in none."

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

The first three shots of the cinema's talk cut, in one browser tab in full screen. It plays by itself; you only switch shots. Open [`cinema.html?shot=one-sentence-apart&cut=talk`](http://127.0.0.1:4180/cinema.html?shot=one-sentence-apart&cut=talk) just before you start, because it begins as soon as its rounds are verified (a few seconds). To start on your own cue, add `&autoplay=0` and press space. The other two shots are verified in the background, so switching does not wait.

| Shot                           | Plays for  | Then                |
| ------------------------------ | ---------- | ------------------- |
| 1. One sentence apart          | about 51 s | press → (or 2)      |
| 2. The tale reaches a newcomer | about 45 s | press → (or 3)      |
| 3. The world grows a rope      | about 70 s | the last card stays |

Keys: → or PageDown at the end of a shot opens the next one; before the end it steps by hand and stops the playback. Space pauses and resumes. 1–8 jump to a shot of the talk cut by its place. A shows "About these shots". The last screen of each shot stays until you switch.

Every screen holds for a time set by its length, at most 20 characters per second. Words are verbatim. "Excerpt" marks a subtitle that shows only some whole sentences of a speech. The corner shows run, round, event and call. Source cards are only in the complete cut.

### 1. One sentence apart (about 51 s)

- On screen: ex23 (original goal sentence, left) and ex24 (open goal, right), rounds 68–76. Moss begins the lantern story at round 70, Kai continues it at 73 and Sol ends it at 75. Then both goal sentences appear side by side.
- The corner of each side says how many lines were spoken in these rounds. Both sides spoke four times in these rounds; the left side's lines are about shaped-branch soil trials and are shown in the complete cut.
- Say: "Same seed, same world. Both groups spoke four times here. The group with the original goal compared tool trials; the open-goal group told one story between three people. The goal sentence differs, and the open-goal request also names a value leaning. This is what the two runs did, not proof of a cause: single decisions asked again under both goals showed no measurable difference."

### 2. The tale reaches a newcomer (about 45 s)

- On screen: ex25, rounds 186–196. Lin tells a part with Bram listening at the edge of the group, Bram tells the bench sequel at round 190, and the private view shows what Moss recorded about Bram.
- Say: "Bram joined without any memory of the tale. Bram hears Lin's part, tells a sequel four rounds later, and Moss privately notes Bram as welcoming. Nobody heard that last text. Take the tale out of Bram's input, and none of 8 repeats continues it."

### 3. The world grows a rope (about 70 s)

- On screen: ex16. Wren's request at round 221, the new capability `hand-twist-fiber-cord@1`, the released cord at 229, the tied knot at 240, then "Round 400" on black and the 10 N trial in autumn.
- The round-400 trial is of a frapped lashing, not of the knotted cord from round 240.
- Say: "Nobody was given a rope. Wren asked in words, the World Agent added the skill to the world, and Wren twisted a cord and tied a knot. By round 400 a lashing held 10 newtons for a minute. The record claims only that."

The complete cut (the same links without `cut=talk`) has 15, 11 and 17 screens, with the sources at the end of each shot. Backup videos come from `pnpm cinema:record -- --cut talk`: one file per shot of the talk cut and `all-in-one.webm` in `dist/cinema/talk/`.

## Showcase cinema (about 4.5 minutes)

The showcase run ex27 ([design](showcase-design.md)) is told in the last five shots of the talk cut. They follow straight on from the 3-minute version: after shot 3, → opens shot 4. To play only the showcase, open [`cinema.html?shot=four-settlements&cut=talk`](http://127.0.0.1:4180/cinema.html?shot=four-settlements&cut=talk). The closing card is computed from the archive when the page is built, so the figures below are those of the final archive (round 180).

| Shot                       | Plays for  | Then                |
| -------------------------- | ---------- | ------------------- |
| 4. Four settlements        | about 60 s | press → (or 5)      |
| 5. The cold basin          | about 61 s | press → (or 6)      |
| 6. Juno alone              | about 64 s | press → (or 7)      |
| 7. The only meeting        | about 52 s | press → (or 8)      |
| 8. The showcase in numbers | about 39 s | the last card stays |

### 4. Four settlements (about 60 s)

- **On screen:** rounds 0–65:
  - the meadow of Lin, Moss, Sol and Kai, with Sol's name "The Quiet Between Roots" and Kai's invitation to a berry meal;
  - Tarn in the cold basin's cave;
  - Juno alone inside a cave;
  - Ivo's message to Wren.
- **Say:** "Ten people in four places on one map. The meadow has food; the basin is ten degrees colder; Juno is alone; the pair is far to the south-east. No prompt mentions these roles: the settlements are only places."

### 5. The cold basin (about 61 s)

- **On screen:** rounds 62–144:
  - `percussion-fire-start@1`, then Edda: "the percussion contract rules out sparks from the represented materials, so it cannot light a fire";
  - `reserve-thermoregulation@1`, then Tarn: "resting raised my temperature to 6.36, but satiety is now 29.6";
  - Rook starved at round 141;
  - Tarn back at the start at round 144.
- **Say:** "The three asked for warmth again and again, and the World Agent built only what this world supports. No stone here makes sparks, so the fire capability says honestly that it cannot light a fire. Reserve heat warms them by hundredths of a degree a round. Then the food ran out: all three starved between rounds 141 and 148 and returned to where they began. People in every other settlement later learned that warming capability from the world's registry, not from any person."

### 6. Juno alone (about 64 s)

- **On screen:** rounds 12–165:
  - Juno's request to test a root without eating it;
  - the World Agent pointing to the existing probe;
  - the press trial;
  - the first cold damage at round 160;
  - the apple learned by eating at round 165.
- **Say:** "Juno never said a word in 180 rounds. Juno's work was careful: test before eating, and look without tasting. The only thing Juno made was one raw food portion."

### 7. The only meeting (about 52 s)

- **On screen:** rounds 105–137:
  - Pell arrives in sight of Moss and Sol;
  - Moss reports the failed oak sites and names the birch;
  - Pell heads "toward the reported birch";
  - Pell first sees Lin;
  - Pell inspects the birch and reports back.
- **Say:** "This is a null result. The four settlements never saw or heard each other. Both contacts between groups involved a newcomer, and only Pell's became a meeting. Information went from the meadow to the newcomer, nothing went between the settlements, and nobody in the meadow said Pell's name."

### 8. The showcase in numbers (about 39 s)

- **On screen:** the closing card, computed from the archive:
  - 12 people: 10 from the start, with Pell joining at round 105 and Nia at round 180;
  - all 12 alive at round 180, after 3 deaths, each followed by a return;
  - 180 rounds;
  - 32 capabilities grown, 17 of them used;
  - 5,706 tokens per actor-round, against 3,143 for ex15 and 2,062 for ex16.
- **Say:** "Per person and round, the run cost 1.8 times what we planned. The model was asked more often, not with longer requests. The World Agent's call budget was spent by round 174, so the run froze at round 180."

Backup videos for these shots come from the same `pnpm cinema:record -- --cut talk` run as the 3-minute version.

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
- Say also: the pairs do not show that the sentence alone causes it. In 240 single decisions asked again (R1), plans with an expressive or social step were 27.1% under the original goal and 29.9% under the open goal (paired difference +1.3 points, p = 1.000). Do not say that the goal sentence drives non-survival behavior.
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

## Live replay in the terminal (optional, about 1 minute each)

Asks one recorded decision again in front of the audience. It needs a ChatGPT login (`pnpm experiment:login`) and network; the stored answers work without both. Set the terminal font to at least 24 points; every line is at most 64 characters.

| Command                                     | What it shows                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `pnpm experiment:replay --demo`             | One R1 decision (Moss, round 177 of ex25) under the original goal, then under the open goal        |
| `pnpm experiment:replay --demo r2`          | The clearest R2 case (Bram, round 188 of ex25) with the lantern tale in the input, then without it |
| `pnpm experiment:replay --demo --cached`    | The same R1 pair from the stored answers, no model call                                            |
| `pnpm experiment:replay --demo r2 --cached` | The same R2 pair from the stored answers, no model call                                            |

- Every answer is marked `[LIVE ANSWER]` or `[STORED ANSWER …]`. If a live call fails, the stored answer appears by itself and says why.
- A live run takes about 20 to 30 seconds per answer and adds two calls to the ledger, which stops at 650; after that only `--cached` works. A live R2 answer may ask a query first and then needs one more call.
- `--state N` (1–40) shows another R1 state.
- Say before R1: "Same person, same memory, same world. Only the goal text changes." In the stored answers both tell a lantern story; a live answer can differ, so read what is on screen. Finish with the last screen: no measurable effect over 40 states. This state was chosen because it speaks to somebody; it is not evidence for the claim.
- Say before R2: "Now we take the tale out of Bram's input." In the stored answers Bram tells another story without it; a live answer can differ. The last screen gives 8 of 8, 0 of 8 and, for the replaced tale, 8 of 8.

## 8. Close (7:20–8:00)

- Say what the viewer guarantees:
  - every word, name and quote on screen is the archived text, and each element names its round, event and call;
  - the timeline and story line use only verified labels, and bookmark quotes are resolved to their events or calls when the site is built;
  - nothing in the viewer changes an archive or a simulation result.
- Say what remains open: the label verdicts and the replay results await the human check in [human-check.md](human-check.md).
- Say what the replays did not show: the goal sentence has no measurable effect on a single decision; Bram's hummed phrases do not show copying, because the same phrases also appear when the source is removed; the two name adoptions hardly happened again in eight answers each.

## If something goes wrong

- A page stays on "Verifying saved state …": wait; late rounds of ex16 replay up to 100 rounds from their segment start.
- Port 4180 is busy: `node dist/demo/serve.mjs --port 4190` and use that port in the links.
- The call links open GitHub and need network; every call file is also in the repository under the path shown beside the link.
