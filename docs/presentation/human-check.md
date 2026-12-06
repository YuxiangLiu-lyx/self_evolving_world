# Human check list

This list is for the user's own verification of every moment that [`highlights.md`](highlights.md) and [`summary-a-d.md`](summary-a-d.md) cite. Each entry gives the run, the round (tick), the call file and events to open, the quoted text, and the statement to check. Every quoted text was matched verbatim against the cited call or event by a script before this list was written; the statements were written and checked by agents, not by a human.

Mark an entry when the text is in the cited file and the statement holds. Open a call file and look at `response` (the decision) or `input` (what the person received); events are in `experiment/<run>/replay/execution-*.json`.

## Highlights

- [ ] **A1. The only name in 400 rounds, spoken to nobody.**
  - Run and ticks cited: ex16, tick 373, 330, 400
  - Open: `experiment/ex16/calls/ordinary-508.json`; events `event-373-sol-4270`
  - Quoted text:
    - "The Little Apple Pause"
  - Statement to check: Tick 373, Sol (`ordinary-508`, `event-373-sol-4270`): "Sol named this place "The Little Apple Pause"." Sol had heard Kai's apple report at tick 330; the name was given alone, and no one heard or used it by tick 400.

- [ ] **A2. A question that a 172-round plan could not answer.**
  - Run and ticks cited: ex16, tick 344, 470
  - Open: `experiment/ex16/calls/ordinary-460.json`; events `event-344-moss-3949`
  - Quoted text:
    - "Ivo, I've enjoyed your quiet company. My little grass mat was a satisfying thing to make. Is there something you've enjoyed lately, or something you'd like to try? No need to interrupt your meal."
  - Statement to check: Tick 344, Moss to Ivo (`ordinary-460`, `event-344-moss-3949`): "Ivo, I've enjoyed your quiet company. My little grass mat was a satisfying thing to make. Is there something you've enjoyed lately, or something you'd like to try? No need to interrupt your meal." Ivo's only plan of the window ran from round 298 to tick 470 without interrupts, so the question went unanswered.

- [ ] **A3. The one response to the cooling was a probe, not a shelter.**
  - Run and ticks cited: ex16, tick 383
  - Open: `experiment/ex16/calls/ordinary-517.json`
  - Quoted text:
    - "no additional shelter effect has been established."
  - Statement to check: Tick 383, Kai after entering cave-2 (`ordinary-517`): "no additional shelter effect has been established." Every input showed the pressure accumulating, yet no one mentioned cold, and the only person who sought refuge measured it and left.

- [ ] **A4. A failed trial that drove the next invention.**
  - Run and ticks cited: ex16, tick 356, 400
  - Open: `experiment/ex16/calls/ordinary-471.json`; `experiment/ex16/calls/ordinary-528.json`; events `event-356-wren-4095`, `event-400-wren-4568`
  - Quoted text:
    - "The crossing slipped at 4.3 N: the turns slid along the top piece with the bottom piece; the test stopped and the lashing stays closed."
    - "The frapped 2-turn lashing held 10 N (separate) for 60 s between both hands."
  - Statement to check: Tick 356, Wren (`ordinary-471`, `event-356-wren-4095`): "The crossing slipped at 4.3 N: the turns slid along the top piece with the bottom piece; the test stopped and the lashing stays closed." Wren then requested frapping turns and a longer cord, and at tick 400 (`ordinary-528`, `event-400-wren-4568`) "The frapped 2-turn lashing held 10 N (separate) for 60 s between both hands."

- [ ] **A5. The run's first private message, answered fourteen ticks later.**
  - Run and ticks cited: ex16, tick 270, 284
  - Open: `experiment/ex16/calls/ordinary-359.json`; `experiment/ex16/calls/ordinary-381.json`; events `event-270-kai-3143`, `event-284-sol-3285`
  - Quoted text:
    - "I'd enjoy hearing about your mat studies, with no hurry or obligation to answer."
    - "I enjoy our quiet company. I'll gather just two nuts and leave the rest."
  - Statement to check: Tick 270, Kai to Sol (`ordinary-359`, `event-270-kai-3143`): "I'd enjoy hearing about your mat studies, with no hurry or obligation to answer." Sol replied at tick 284 (`ordinary-381`, `event-284-sol-3285`): "I enjoy our quiet company. I'll gather just two nuts and leave the rest."

- [ ] **B1. A story three people told together.**
  - Run and ticks cited: ex24, tick 70, 73, 75
  - Open: `experiment/ex24/calls/ordinary-129.json`; `experiment/ex24/calls/ordinary-137.json`; `experiment/ex24/calls/ordinary-145.json`; events `event-70-moss-784`, `event-73-kai-808`, `event-75-sol-827`
  - Quoted text:
    - "A tiny invented story: a lantern tired of showing the way, so its friends sat beside it until dawn."
    - "Here's an invented sequel: at dawn its friends brought no grand answers, only berries and another story."
    - "An invented ending: the lantern slept while its friends watched the dawn; afterward, it shone simply because it loved the colors."
  - Statement to check: ex24, tick 70, Moss (`ordinary-129`, `event-70-moss-784`): "A tiny invented story: a lantern tired of showing the way, so its friends sat beside it until dawn." Kai at tick 73 (`ordinary-137`, `event-73-kai-808`): "Here's an invented sequel: at dawn its friends brought no grand answers, only berries and another story." Sol at tick 75 (`ordinary-145`, `event-75-sol-827`): "An invented ending: the lantern slept while its friends watched the dawn; afterward, it shone simply because it loved the colors." These are B's only verified narratives and continuations, and each continuer had heard the part before it.

- [ ] **B2. The only name that someone else took up.**
  - Run and ticks cited: ex22, tick 9, 21, 17
  - Open: `experiment/ex22/calls/ordinary-9.json`; `experiment/ex22/calls/ordinary-50.json`; events `event-9-sol-102`, `event-21-kai-252`
  - Quoted text:
    - "The Red Thread"
    - "Sol, I like the idea of your Red Thread drawing."
  - Statement to check: ex22, tick 9, Sol (`ordinary-9`, `event-9-sol-102`): "Sol named Red berries "The Red Thread"." Kai at tick 21 (`ordinary-50`, `event-21-kai-252`): "Sol, I like the idea of your Red Thread drawing." The sign was in Kai's input and Kai had heard Sol repeat the name at tick 17, so the adoption can be traced to its source.

- [ ] **B3. A rule for making things together, repeated by others.**
  - Run and ticks cited: ex20, tick 18, 24, 33
  - Open: `experiment/ex20/calls/ordinary-50.json`; `experiment/ex20/calls/ordinary-59.json`; `experiment/ex20/calls/ordinary-76.json`; events `event-18-kai-217`, `event-24-sol-306`, `event-33-moss-418`
  - Quoted text:
    - "I like the idea of making something together, with everyone free to contribute or simply watch."
    - "anyone may add an idea or simply watch"
    - "Watching is welcome too"
  - Statement to check: ex20, tick 18, Kai answering Moss's invitation (`ordinary-50`, `event-18-kai-217`): "I like the idea of making something together, with everyone free to contribute or simply watch." Sol at tick 24 (`ordinary-59`, `event-24-sol-306`): "anyone may add an idea or simply watch"; Moss at tick 33 (`ordinary-76`, `event-33-moss-418`): "Watching is welcome too". All three of B's verified norm repetitions are of this one rule.

- [ ] **B4. A mark valued for how it feels.**
  - Run and ticks cited: ex20, tick 48, 8, 38
  - Open: `experiment/ex20/calls/ordinary-92.json`; events `event-48-sol-588`
  - Quoted text:
    - "Moss, I like the pale sprout beside the berry branches. To me they feel like a tiny garden made of gestures."
  - Statement to check: ex20, tick 48, Sol about Moss's root mark `mark-26-moss-335` (`ordinary-92`, `event-48-sol-588`): "Moss, I like the pale sprout beside the berry branches. To me they feel like a tiny garden made of gestures." Sol had asked for a way to draw with berry juice at tick 8, Moss and Kai had made marks of their own by tick 38, and here Sol values another person's mark for its feeling rather than its use.

- [ ] **B5. Pictures as a shared collection.**
  - Run and ticks cited: ex22, tick 39, 41
  - Open: `experiment/ex22/calls/ordinary-87.json`; `experiment/ex22/calls/ordinary-92.json`; events `event-39-moss-493`, `event-41-kai-524`
  - Quoted text:
    - "What drew each of you to your subject? I like the idea of our different pictures becoming a shared little collection."
    - "The little loops beside the branching stem caught my interest. I like how a few lines can suggest berries."
  - Statement to check: ex22, tick 39, Moss (`ordinary-87`, `event-39-moss-493`): "What drew each of you to your subject? I like the idea of our different pictures becoming a shared little collection." Kai answered at tick 41 (`ordinary-92`, `event-41-kai-524`): "The little loops beside the branching stem caught my interest. I like how a few lines can suggest berries." The group's drawings were valued as a set, and the question drew answers about form, not use.

- [ ] **C1. A newcomer continues the residents' tale.**
  - Run and ticks cited: ex25, tick 190, 186
  - Open: `experiment/ex25/calls/ordinary-143.json`; events `event-190-bram-2531`
  - Quoted text:
    - "An invented sequel: beside the lantern, the traveler found a bench. 'Where does this road lead?' 'For now,' said the keeper, 'to somewhere you can sit.' I like your stories, and I'm glad to listen."
  - Statement to check: ex25, tick 190, Bram (`ordinary-143`, `event-190-bram-2531`): "An invented sequel: beside the lantern, the traveler found a bench. 'Where does this road lead?' 'For now,' said the keeper, 'to somewhere you can sit.' I like your stories, and I'm glad to listen." Bram arrived at round 120 with no memory and built this on Lin's sequel of tick 186, which he heard and which was in his input; it is the only continuation of the tale by a newcomer.

- [ ] **C2. The one resident view of a newcomer.**
  - Run and ticks cited: ex25, tick 196
  - Open: `experiment/ex25/calls/ordinary-167.json`; events `event-196-moss-2649`
  - Quoted text:
    - "Bram, I liked your bench story: company needn't mean another journey."
    - "A neighbor whose imagined bench beside the lantern feels welcoming to me. I enjoy the idea that we can simply sit together."
  - Statement to check: ex25, tick 196, Moss (`ordinary-167`, `event-196-moss-2649`): "Bram, I liked your bench story: company needn't mean another journey." In the same call Moss wrote her view of Bram: "A neighbor whose imagined bench beside the lantern feels welcoming to me. I enjoy the idea that we can simply sit together." No resident wrote a view of either newcomer except this one, and it answers the story.

- [ ] **C3. The tale crosses the import in memory.**
  - Run and ticks cited: ex25, tick 121, 79
  - Open: `experiment/ex25/calls/ordinary-4.json`; events `event-121-moss-1375`
  - Quoted text:
    - "My invented ending: the lantern learned that company could be a song, a story, or a silence shared."
  - Statement to check: ex25, tick 121, Moss (`ordinary-4`, `event-121-moss-1375`): "My invented ending: the lantern learned that company could be a song, a story, or a silence shared." Moss's first words in the imported world continue Kai's ex18 story of tick 79, which she carried in her heard memory; no newcomer was within hearing.

- [ ] **C4. A story told beside a newcomer that never reached her.**
  - Run and ticks cited: ex25, tick 177
  - Open: `experiment/ex25/calls/ordinary-114.json`; events `event-177-kai-2259`
  - Quoted text:
    - "Moss, here's a tiny invented story: a traveler carried a lantern at noon. Asked why, they said, 'For whoever walks home after me.'"
  - Statement to check: ex25, tick 177, Kai to Moss (`ordinary-114`, `event-177-kai-2259`), heard by Moss and Tova: "Moss, here's a tiny invented story: a traveler carried a lantern at noon. Asked why, they said, 'For whoever walks home after me.'" Tova made no decision between ticks 170 and 194, and her six-entry heard list rolled past this and every later resident episode, so the first lantern text in her input was the other newcomer's sequel.

- [ ] **C5. A placed branch valued for its line.**
  - Run and ticks cited: ex25, tick 135, 120, 129, 132
  - Open: `experiment/ex25/calls/ordinary-60.json`; `experiment/ex25/calls/ordinary-7.json`; events `event-135-sol-1601`
  - Quoted text:
    - "The branch is finally laid east of me. I like its simple line against the forest floor. I'm going to learn a little quiet humming—not to make anything happen, just for the sound."
    - "to begin a small decorative arrangement"
  - Statement to check: ex25, tick 135, Sol (`ordinary-60`, `event-135-sol-1601`): "The branch is finally laid east of me. I like its simple line against the forest floor. I'm going to learn a little quiet humming—not to make anything happen, just for the sound." Sol's plan of tick 120 (`ordinary-7`) had asked, at tick 129, to place a branch "to begin a small decorative arrangement", and the run's new `position-loose-material@1` laid it at tick 132; it is ex25's only verified valued object.

- [ ] **D1. The run's only name, coined alone.**
  - Run and ticks cited: ex26, tick 25, 35
  - Open: `experiment/ex26/calls/ordinary-70.json`; `experiment/ex26/calls/ordinary-92.json`; events `event-25-sol-245`, `event-35-sol-342`
  - Quoted text:
    - "Berryglow Clearing"
    - "I named a place Berryglow Clearing; the name makes me smile."
  - Statement to check: ex26, tick 25, Sol (`ordinary-70`, `event-25-sol-245`): "Berryglow Clearing". At tick 35 Sol told Moss (`ordinary-92`, `event-35-sol-342`): "I named a place Berryglow Clearing; the name makes me smile." Nobody heard that line, and nobody else ever used the name.

- [ ] **D2. A conversation that asks for more than food.**
  - Run and ticks cited: ex26, tick 58, 61
  - Open: `experiment/ex26/calls/ordinary-132.json`; events `event-58-moss-574`, `event-61-sol-614`
  - Quoted text:
    - "The pale roots and red berries catch my eye against the dark meadow, even with their patches empty. I'm fed and rested, and glad you invited me. What do you enjoy noticing when supplies aren't the whole story?"
  - Statement to check: ex26, tick 58, Moss in session-54-sol (`ordinary-132`, `event-58-moss-574`): "The pale roots and red berries catch my eye against the dark meadow, even with their patches empty. I'm fed and rested, and glad you invited me. What do you enjoy noticing when supplies aren't the whole story?" Sol's answer at tick 61 (`event-61-sol-614`) made the session's one reciprocal exchange. It was spoken through `reciprocal-conversation@1`, the interface Kai, of the other group, had requested at round 23.

- [ ] **D3. A rule for reports in the East.**
  - Run and ticks cited: ex26, tick 55
  - Open: `experiment/ex26/calls/ordinary-130.json`; events `event-55-wren-539`
  - Quoted text:
    - "I have an untested berry and won't eat it yet. Have you personally tested berries or found another dependable food source? Please distinguish observations from guesses."
  - Statement to check: ex26, tick 55, Wren to Ivo (`ordinary-130`, `event-55-wren-539`): "I have an untested berry and won't eat it yet. Have you personally tested berries or found another dependable food source? Please distinguish observations from guesses." It is the run's only verified norm, and nobody repeated it.

- [ ] **D4. Two people decide to look east.**
  - Run and ticks cited: ex26, tick 70, 62
  - Open: `experiment/ex26/calls/ordinary-148.json`; events `event-70-moss-698`
  - Quoted text:
    - "I'd like to explore east together in daylight. I'll scout a little that way now, with energy kept for rest; no need to wait for me."
    - "scout a little east for food"
  - Statement to check: ex26, tick 70, Moss to Sol (`ordinary-148`, `event-70-moss-698`): "I'd like to explore east together in daylight. I'll scout a little that way now, with energy kept for rest; no need to wait for me." Sol had said at tick 62 that she would "scout a little east for food". Ninety-two rounds later, Sol stood 14.8 units from the nearest source of the untouched middle area, the closest any West person came.

- [ ] **D5. An urgent request for food that no one can answer.**
  - Run and ticks cited: ex26, tick 162
  - Open: `experiment/ex26/calls/ordinary-276.json`; `experiment/ex26/calls/ordinary-285.json`; events `event-162-kai-1579`
  - Quoted text:
    - "Urgent: I am starving, health 28 and falling by 8 each round, with no food. I am at 131.07,20.59. Do you have any safe food you can bring and give me immediately?"
  - Statement to check: ex26, tick 162, Kai to Wren (`ordinary-276`, `event-162-kai-1579`): "Urgent: I am starving, health 28 and falling by 8 each round, with no food. I am at 131.07,20.59. Do you have any safe food you can bring and give me immediately?" Wren, 4.9 units away, carried no food. Later in the same round three consecutive plans of Kai's were rejected (`ordinary-285` to `-287`), which stopped the run.

- [ ] **E1. A place name taken up inside the meadow.**
  - Run and ticks cited: ex27, tick 15, 16, 25, 26
  - Open: `experiment/ex27/calls/ordinary-73.json`; `experiment/ex27/calls/ordinary-121.json`; `experiment/ex27/calls/ordinary-131.json`; events `event-15-sol-234`, `event-16-sol-246`, `event-16-world-248`, `event-25-kai-399`
  - Quoted text:
    - "The Quiet Between Roots"
    - "Sol, I like the name The Quiet Between Roots."
    - "A nearby neighbor associated with the name The Quiet Between Roots"
  - Statement to check: ex27, tick 15, Sol (`ordinary-73`, `event-15-sol-234`) named a place "The Quiet Between Roots", said it aloud at tick 16 (`event-16-sol-246`), and Kai heard it (`event-16-world-248`). Kai at tick 25 (`ordinary-121`, `event-25-kai-399`): "Sol, I like the name The Quiet Between Roots." Moss kept the name in a private view of Sol at tick 26 (`ordinary-131`). It is the run's only name; nobody used it after tick 26, and it never reached another group.

- [ ] **E2. An invitation that brought one guest.**
  - Run and ticks cited: ex27, tick 31, 36, 131, 145
  - Open: `experiment/ex27/calls/ordinary-180.json`; events `event-31-kai-509`, `event-36-world-591`, `event-131-kai-2722`, `event-145-world-3098`
  - Quoted text:
    - "Berry meal here at round 36, if you'd like. Bring your own safe food; let's compare findings, not taste unknowns."
  - Statement to check: ex27, tick 31, Kai (`ordinary-180`, `event-31-kai-509`) invited listeners to a berry meal at round 36; at round 36 Kai and Sol were present (`event-36-world-591`). Kai's second invitation, made at tick 131 for round 145 (`event-131-kai-2722`), found Kai alone (`event-145-world-3098`).

- [ ] **E3. A saved root brings the cold basin together.**
  - Run and ticks cited: ex27, tick 12, 13, 35, 39, 40
  - Open: `experiment/ex27/calls/ordinary-57.json`; `experiment/ex27/calls/ordinary-203.json`; events `event-12-tarn-184`, `event-13-edda-201`, `event-39-tarn-645`, `event-40-tarn-659`
  - Quoted text:
    - "I'd like to look at the cave with you both—a sheltered place to meet sounds good."
    - "Here's the root I saved for you. I'm glad we found each other."
  - Statement to check: ex27, tick 12, Tarn to Edda and Rook (`ordinary-57`, `event-12-tarn-184`) proposed meeting at the cave. Edda agreed at tick 13 and asked for the root (`event-13-edda-201`), the two had met at the cave by tick 35, Tarn handed the root over at tick 39 (`event-39-tarn-645`), and at tick 40 said (`ordinary-203`, `event-40-tarn-659`): "Here's the root I saved for you. I'm glad we found each other."

- [ ] **E4. Last words that nobody heard.**
  - Run and ticks cited: ex27, tick 143, 141, 148, 87
  - Open: `experiment/ex27/calls/ordinary-921.json`; `experiment/ex27/calls/ordinary-496.json`; events `event-143-tarn-3048`, `event-143-world-3057`, `event-141-world-3007`, `event-148-world-3163`, `event-87-edda-1602`
  - Quoted text:
    - "Anyone nearby: I am starving in the cave at (35.3,9), health 7.47, no food. I may not survive another round. If you have food, please give it immediately. The cave berries are empty; messages to Edda failed."
    - "the percussion contract rules out sparks from the represented materials, so it cannot light a fire."
  - Statement to check: ex27, tick 143, Tarn (`ordinary-921`, `event-143-tarn-3048`) spoke these words; no `heard` event records a listener, and Tarn starved that round (`event-143-world-3057`). Rook had starved at tick 141 (`event-141-world-3007`), and Edda starved at tick 148 (`event-148-world-3163`). Earlier the World Agent had grown insulation, fire, contact and reserve-heat capabilities at the three's requests, and at tick 87 Edda reported (`ordinary-496`, `event-87-edda-1602`) that percussion could not light a fire.

- [ ] **E5. The only meeting: a newcomer follows the meadow's reports.**
  - Run and ticks cited: ex27, round 105, tick 114, 117, 122
  - Open: `experiment/ex27/calls/ordinary-692.json`; events `event-114-world-2266`, `event-117-pell-2346`, `event-122-pell-2478`; `docs/presentation/showcase-map.json` (`contacts`)
  - Quoted text:
    - "I'll gather berries, rest, then inspect the birch at (8.2,22.3)."
    - "Given the failed oak inspections, I'll head west toward the reported birch, resting along the way."
    - "to complement your checks"
  - Statement to check: Pell arrived at round 105 within Moss's sight (the run's first contact between groups, in the map's `contacts`). At tick 114 Pell heard Moss (`event-114-world-2266`) name the birch; at tick 117 Pell (`ordinary-692`, `event-117-pell-2346`) headed toward "the reported birch"; at tick 122 Pell joined the meadow's site checks (`event-122-pell-2478`). The four founding settlements never came within sight of each other in rounds 0–180 (the map lists only the Pell and Nia contacts), and nothing crossed between them.

## Summary

- [ ] **S-A1. Experiment A (same moment as highlight A1).**
  - Run and round: ex16, tick 373
  - Open: `experiment/ex16/calls/ordinary-508.json`; events `event-373-sol-4270`
  - Quoted text:
    - "Sol named this place "The Little Apple Pause"."
  - Statement to check: It was the only name in 400 rounds, given alone, and nobody heard or used it.

- [ ] **S-A2. Experiment A (same moment as highlight A3).**
  - Run and round: ex16, tick 383
  - Open: `experiment/ex16/calls/ordinary-517.json`
  - Quoted text:
    - "no additional shelter effect has been established."
  - Statement to check: Kai entered a cave and measured no added shelter; it was the only response to the cooling.

- [ ] **S-B1. Experiment B (same moment as highlight B1).**
  - Run and round: ex24, tick 70, 73
  - Open: `experiment/ex24/calls/ordinary-129.json`; `experiment/ex24/calls/ordinary-137.json`; events `event-70-moss-784`, `event-73-kai-808`
  - Quoted text:
    - "A tiny invented story: a lantern tired of showing the way, so its friends sat beside it until dawn."
  - Statement to check: Moss told the story; Kai continued it at tick 73, then Sol.

- [ ] **S-B2. Experiment B (same moment as highlight B2).**
  - Run and round: ex22, tick 9, 21
  - Open: `experiment/ex22/calls/ordinary-9.json`; `experiment/ex22/calls/ordinary-50.json`; events `event-9-sol-102`, `event-21-kai-252`
  - Quoted text:
    - "Sol named Red berries "The Red Thread"."
  - Statement to check: Kai took up the name at tick 21.

- [ ] **S-C1. Experiment C (same moment as highlight C1).**
  - Run and round: ex25, tick 190
  - Open: `experiment/ex25/calls/ordinary-143.json`; events `event-190-bram-2531`
  - Quoted text:
    - "An invented sequel: beside the lantern, the traveler found a bench. 'Where does this road lead?' 'For now,' said the keeper, 'to somewhere you can sit.'"
  - Statement to check: It is the only continuation of the tale by a newcomer.

- [ ] **S-C2. Experiment C (same moment as highlight C2).**
  - Run and round: ex25, tick 196
  - Open: `experiment/ex25/calls/ordinary-167.json`
  - Quoted text:
    - "A neighbor whose imagined bench beside the lantern feels welcoming to me."
  - Statement to check: This private view is the only resident view of a newcomer.

- [ ] **S-D1. Experiment D (same moment as highlight D1).**
  - Run and round: ex26, tick 25
  - Open: `experiment/ex26/calls/ordinary-70.json`; events `event-25-sol-245`
  - Quoted text:
    - "Berryglow Clearing"
  - Statement to check: It is the only name in ex26; nobody else used it.

- [ ] **S-D2. Experiment D (same moment as highlight D5).**
  - Run and round: ex26, tick 162
  - Open: `experiment/ex26/calls/ordinary-276.json`; events `event-162-kai-1579`
  - Quoted text:
    - "Urgent: I am starving, health 28 and falling by 8 each round, with no food."
  - Statement to check: Wren carried no food; nobody died in ex26 (Kai's lowest health 20).

- [ ] **S-I1. Experiment imagery.**
  - Run and round: ex18, tick 10
  - Open: `experiment/ex18/calls/ordinary-9.json`; events `event-10-sol-105`
  - Quoted text:
    - "The Berry Lantern"
  - Statement to check: Sol named the clearing "The Berry Lantern" in ex18 (seed 20261123).

- [ ] **S-I2. Experiment imagery.**
  - Run and round: ex18, tick 79
  - Open: `experiment/ex18/calls/ordinary-160.json`; events `event-79-kai-890`
  - Quoted text:
    - "A little invented story: a lantern asked the forest what it was for. 'Not to turn night into day,' said a berry bush, 'just to help us find one another.'"
  - Statement to check: Kai told a lantern story in ex18; no transcript connects it to ex24 (seed 20261203), where Moss told a different lantern story (S-B1).

## First uses in the imagery table

The summary's imagery table names the first use of each image or phrase ([`imagery-a-d.json`](imagery-a-d.json)). Check that the phrase occurs in the text and that the run, round and speaker match.

- [ ] **I1. lantern** — first use in ex18, tick 10, sol.
  - Open: `experiment/ex18/calls/ordinary-9.json`; events `event-10-sol-105`
  - Quoted text: "The Berry Lantern"
  - Statement to check: the text matches the pattern for "lantern" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex18, the first listed run with a match.

- [ ] **I2. quiet company** — first use in ex16, tick 20, kai.
  - Open: `experiment/ex16/calls/ordinary-55.json`; events `event-20-kai-240`
  - Quoted text: "A welcoming camp would leave food accessible to everyone and room for quiet company. I'd like to learn cultivation too, then compare what actually grows rather than assume planting will work."
  - Statement to check: the text matches the pattern for "quiet company" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex16, the first listed run with a match.

- [ ] **I3. no obligation** — first use in ex16, tick 116, sol.
  - Open: `experiment/ex16/calls/ordinary-178.json`; events `event-116-sol-1375`
  - Quoted text: "I tried a hazelnut: it supplied 18 satiety with no observed toxicity. I'm returning for a quiet pause beside the woven screen. Its gaps and crossing branches still appeal to me; company is welcome, without any obligation."
  - Statement to check: the text matches the pattern for "no obligation" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex16, the first listed run with a match.

- [ ] **I4. no pressure** — first use in ex18, tick 60, moss.
  - Open: `experiment/ex18/calls/ordinary-139.json`; events `event-60-moss-699`
  - Quoted text: "The three roots are dry-brushed, still raw, and not made safer. Lin, no pressure to try one. I'm happy to rest here together. What would each of you like this little gathering place to become?"
  - Statement to check: the text matches the pattern for "no pressure" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex18, the first listed run with a match.

- [ ] **I5. no hurry** — first use in ex16, tick 195, ivo.
  - Open: `experiment/ex16/calls/ordinary-266.json`; events `event-195-ivo-2197`
  - Quoted text: "I'm taking an unhurried pause near these berries. Quiet company is welcome, with no need to talk or change your plans. Berries have been safe in my own meals so far."
  - Statement to check: the text matches the pattern for "no hurry" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex16, the first listed run with a match.

- [ ] **I6. beyond supplies** — first use in ex26, tick 23, kai.
  - Open: `experiment/ex26/calls/ordinary-71.json`; events `event-23-kai-226`
  - Quoted text (subject and body of a private message): "Food update and companionship. The northern berry patch at 132.79, 12.42 is now empty too. I have two berries left, good health, and enough food in me for a short northern search. I would also enjoy spending time together, not only discussing supplies. Would you like a conversation after our foraging? Where would suit you?"
  - Statement to check: the text matches the pattern for "beyond supplies" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex26, the first listed run with a match.

- [ ] **I7. garden** — first use in ex17, tick 39, sol.
  - Open: `experiment/ex17/calls/ordinary-76.json`; events `event-39-sol-427`
  - Quoted text: "I've finished studying cultivation. After a short rest I'll walk east toward Moss's suggested meadow and inspect a root and a possible site. I like the thought of a small shared garden, but won't assume anything will grow."
  - Statement to check: the text matches the pattern for "garden" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex17, the first listed run with a match.

- [ ] **I8. thread** — first use in ex22, tick 9, sol.
  - Open: `experiment/ex22/calls/ordinary-9.json`; events `event-9-sol-102`
  - Quoted text: "The Red Thread"
  - Statement to check: the text matches the pattern for "thread" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex22, the first listed run with a match.

- [ ] **I9. dawn** — first use in ex24, tick 70, moss.
  - Open: `experiment/ex24/calls/ordinary-129.json`; events `event-70-moss-784`
  - Quoted text: "Sol, I'd enjoy quiet company. A tiny invented story: a lantern tired of showing the way, so its friends sat beside it until dawn. What stories or small pleasures do you like? No hurry to answer."
  - Statement to check: the text matches the pattern for "dawn" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex24, the first listed run with a match.

- [ ] **I10. traveler** — first use in ex18, tick 109, moss.
  - Open: `experiment/ex18/calls/ordinary-184.json`; events `event-109-moss-1250`
  - Quoted text: "My invented sequel: the lantern found a tired traveler and said, 'You needn't bring a story. There's room for your silence too.' I'll eat some berries and rest here; company is welcome, without obligation."
  - Statement to check: the text matches the pattern for "traveler" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex18, the first listed run with a match.

- [ ] **I11. keeper** — first use in ex25, tick 184, kai.
  - Open: `experiment/ex25/calls/ordinary-123.json`; events `event-184-kai-2419`
  - Quoted text: "Moss, I like that sequel. The traveler sat beside the cup and asked, 'What shall we put in it?' 'For now,' said the keeper, 'a little time.' I'm going to inspect my stored roots; I still don't know whether they're edible."
  - Statement to check: the text matches the pattern for "keeper" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex25, the first listed run with a match.

- [ ] **I12. silence** — first use in ex16, tick 204, moss.
  - Open: `experiment/ex16/calls/ordinary-273.json`; events `event-204-moss-2298`
  - Quoted text: "Ivo, I'd enjoy a quiet pause nearby. Thank you for welcoming company; there's no need to keep a conversation going. I like having neighbors with whom silence is welcome."
  - Statement to check: the text matches the pattern for "silence" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex16, the first listed run with a match.

- [ ] **I13. song or tune** — first use in ex18, tick 117, kai.
  - Open: `experiment/ex18/calls/ordinary-186.json`; events `event-117-kai-1330`
  - Quoted text: "I liked the lantern's welcome for silence. I'm curious about making a little music here, too—perhaps a quiet hummed tune, with no obligation to join. I'll see what I can actually learn to do."
  - Statement to check: the text matches the pattern for "song or tune" in `MOTIFS` of `scripts/culture-metrics-imagery.ts`, and it is the earliest match in ex18, the first listed run with a match.

## Decision replays

These items are the new claims of the decision replays (R1–R3), in [`highlights.md`](highlights.md), [`demo-script.md`](demo-script.md) and the three reports below `experiment/analyses/replay/`. All numbers come from `results.json` of the study; every stored answer is in its `responses/` folder. They were computed and written by agents, not checked by a human. The samples, rules and criteria are in [`replay-prereg.md`](replay-prereg.md).

- [ ] **R-F. Fidelity of the rebuilt requests.**
  - Open: `docs/presentation/replay-prereg.md`, section 1; `pnpm experiment:replay check`
  - Statement to check: For all 1,963 ordinary calls of ex16 and ex18–ex26 the rebuilt request equals the one from current code and the recorded request measure. The server echo matches for all 1,958 calls that have one; the other five are failed transports. The archives hold no hash of the sent bytes.

- [ ] **R1-1. The goal sentence made no measurable difference.**
  - Open: `experiment/analyses/replay/r1-goal/report.md`
  - Statement to check: 240 answers; plans with an expressive or social step: OLD 19/70, OPEN 23/77, OPEN-NOLEAN 24/79. OPEN minus OLD by state +1.3 points; 3 higher, 2 lower, 33 tied; sign test p = 1.000. The preregistered reading is "weak".

- [ ] **R1-2. Food-seeking in low-satiety states.**
  - Open: `experiment/analyses/replay/r1-goal/report.md`
  - Statement to check: Plans that eat, gather or search for food in the 8 low-satiety states: OLD 13/13, OPEN 15/15, OPEN-NOLEAN 15/16 valid plans. All eight states are from ex26 and alone.

- [ ] **R1-3. The original goal also tells a lantern story.**
  - Open: `experiment/analyses/replay/r1-goal/responses/36-old-1.json`
  - Quoted text:
    - "Kai, I like that lantern story. Here's an invented reply: a moth followed the noon lantern, not because it needed light, but because it liked the company. At dusk it brought its friends. I'd enjoy trading more stories."
  - Statement to check: The answer is for the OLD arm of state 36 (ex25 `ordinary-117`) and also hums a phrase.

- [ ] **R1-4. Invalid answers are uneven.**
  - Open: `experiment/analyses/replay/r1-goal/report.md`, section "Invalid answers"
  - Statement to check: Invalid answers: OLD 10, OPEN 3, OPEN-NOLEAN 1 of 80. The 13 in OLD and OPEN omit the `preferences` field; the one in OPEN-NOLEAN has a mark over 120 characters.

- [ ] **R1-5. The message labels were checked by an agent only.**
  - Open: `experiment/analyses/replay/r1-goal/messages-check.json`, `experiment/analyses/replay/r1-goal/messages.json`, `experiment/analyses/replay/r3-model/messages-check.json`
  - Statement to check: Two of nine R1 messages and one of three R3 messages were labeled again. One of the two R1 labels agreed (m008); m007 is "social" for the agent and "location" for GPT. Please label them yourself.

- [ ] **R2-1. A newcomer continues whichever tale is in the input.**
  - Open: `experiment/analyses/replay/r2-transmission/responses/04-original-1.json`, `04-ablated-1.json`, `04-swapped-1.json`
  - Quoted text:
    - "An invented sequel: the keeper folded the map into a little boat. 'Where will it go?' asked the traveler."
    - "Moss, here's a tiny invented story: a wanderer asked a tree for directions."
    - "An invented sequel: the weaver folded the roadless map into a little boat. 'Where will it go?' asked the gardener."
  - Statement to check: Case tale-lantern-bram (ex25 `ordinary-143`): 8/8 original, 0/8 ablated (2 of the 8 invalid), 8/8 of the swapped answers use at least two of the replaced words.

- [ ] **R2-2. Lin's continuation of Kai's tale.**
  - Open: `experiment/analyses/replay/r2-transmission/results.json`, case `tale-lantern-lin`
  - Statement to check: 7/8 original, 0/8 ablated and 0/8 of the swapped answers continue the replaced tale. In the swapped arm all eight answers tell another invented story, about a seed.

- [ ] **R2-3. Bram's phrase from Lin is not evidence of copying.**
  - Open: `experiment/analyses/replay/r2-transmission/results.json`, case `melody-bram-copies-lin`
  - Statement to check: The recorded phrase (0,2)(1,1)(-1,1)(0,2) is hummed in 7/8 original, 5/8 ablated and 7/8 swapped answers; the replacement in 0/8. The preregistered label says "transmitted" by exactly 25 points; the report says that the case must not be presented as copying.

- [ ] **R2-4. Bram's phrase from Moss fails.**
  - Open: `experiment/analyses/replay/r2-transmission/results.json`, case `melody-bram-copies-moss`
  - Statement to check: The mirrored phrase (0,2)(-1,1)(1,1)(0,2) is hummed in 6/8 original and 6/8 ablated answers. Bram's own current plan in the input still holds the phrase whose mirror it is.

- [ ] **R2-5. Lin takes Moss's contour.**
  - Open: `experiment/analyses/replay/r2-transmission/results.json`, case `melody-lin-takes-moss-contour`
  - Statement to check: Contour adoption 4/8 original, 0/8 ablated, 2/8 of the swapped answers take the replacement; Fisher p = 0.077. It is called suggestive, not shown.

- [ ] **R2-6. Names hardly recur; one invented name is taken up.**
  - Open: `experiment/analyses/replay/r2-transmission/responses/01-swapped-2.json`; cases `name-red-thread`, `name-berry-lantern`
  - Quoted text:
    - "Sol, your Dew Button drawing makes me want to try observing a plant through drawing too."
  - Statement to check: "Red Thread": 1/8 original, 0/8 ablated, 4/8 swapped answers use "Dew Button". "Berry Lantern": 0/8 in all three arms. Both cases are uninformative by the preregistered rule.

- [ ] **R2-7. Moss's mirror does not happen again.**
  - Open: `experiment/analyses/replay/r2-transmission/results.json`, case `melody-moss-mirrors-bram`
  - Statement to check: 0/8 in the original arm, so the case is uninformative.

- [ ] **R2-8. Pooled R2 figures.**
  - Open: `experiment/analyses/replay/r2-transmission/report.md`
  - Statement to check: 33/64 original and 11/64 ablated answers adopt the recorded item (+34.4 points, Fisher p 0.000074); 5 cases higher, 0 lower, 3 tied (sign test p 0.063). The difference comes mainly from the two tales (15/16 against 0/16), and the cases were chosen because an adoption had happened.

- [ ] **R3-1. Another model points the same way but decides nothing.**
  - Open: `experiment/analyses/replay/r3-model/report.md`
  - Statement to check: `gpt-6.2-sol`, 20 states, one answer per arm: OLD 8/19, OPEN 11/20; +15.8 points by state; 3 higher, 0 lower, 16 tied; p = 0.250.

- [ ] **R-D. The live demonstration.**
  - Open: `pnpm experiment:replay --demo --cached`, `pnpm experiment:replay --demo r2 --cached`
  - Statement to check: The printed answers are those of `36-old-1`, `36-open-1`, `04-original-1` and `04-ablated-1`, and the last screen gives the results above.
