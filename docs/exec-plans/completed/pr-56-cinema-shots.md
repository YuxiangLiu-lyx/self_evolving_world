# PR-56: Cinema shots for the presentation

## Requirement summary

For the live presentation the user asked for a set of short, good-looking "demo shots": a separate page that plays chosen archive moments as a forest camp scene with a camera, subtitles and title cards. Every word, event and round comes from the archives; art, camera and interpolation are presentation only. The observatory, highlights and evidence pages stay unchanged. No model is called and no archive changes.

## Requirements

- R1: A new standalone page `cinema.html?shot=<id>` (also `?shot=1`…`5`) plays five shots:
  1. `one-sentence-apart`: ex23 (original goal sentence, left) and ex24 (open goal, right) side by side, rounds 68–76. Moss's lantern tale at r70, Kai's sequel at r73 and Sol's ending at r75 on the right; the left side's own words of those rounds. At the end both goal sentences appear verbatim side by side at the top, with the recorded request-context difference.
  2. `the-tale-reaches-a-newcomer`: ex25 rounds 186–196. Lin's part at r186 with Bram among the listeners, Bram's bench sequel at r190, Moss's reply at r196 and Moss's private view of Bram at r196.
  3. `the-world-grows-a-rope`: ex16 rounds 221–237 and 400. Wren's request, the World Agent's decision, the new capability `hand-twist-fiber-cord@1`, learning, sampling, twisting, the 10 N trial, the knot request and capability, and the r400 lashing trial.
  4. `quiet-camp`: ex16 rounds 42–70. Moss finishes the grass mat, invites quiet company ("bring yourself, not supplies"), attendance at r60, replies at r60–61 and Sol's r70 line.
  5. `a-name-spreads`: ex22, Sol names "The Red Thread" at r9 and Kai uses the name at r21.
- R2: The shots are authored in `docs/presentation/cinema.json` by archive references only (runs, rounds, event ids, private-view subjects). The build resolves every text, speaker, listener and call from the archives and fails on an unknown event, a wrong speaker, a round mismatch or a missing call. The resolved file is published as `presentation/cinema/shots.json` beside the culture presentation data.
- R3: The page replays every needed round through the existing verifying replay worker before it plays; actor positions, objects, day and night, rain and wind come from those verified worlds (`forestClimate`). Movement between recorded rounds is interpolated; no object, action or line is invented.
- R4: The scene reuses the Ashen sprite sheets already in the repository (display-time crops, chroma key and a hue shift for the two newcomers, recorded in a provenance file). Each person has a color, a sprite and a name tag. Lighting follows the recorded daylight; rain streaks and sway follow the recorded rain and wind.
- R5: A 2D camera with push-in, pan, follow and close-ups on the speaker; hard cuts only where the shot jumps in time.
- R6: Spoken words are bottom subtitles with the speaker's name and color, split into numbered screens at sentence or clause boundaries and never truncated. Private views use a distinct translucent italic panel labelled "Private view". System events are short title cards with verbatim text. A corner label shows run, round, event and call; each shot ends with a source card; an "About these shots" note states what is presentation and what is archive.
- R7: Presenter controls: ← and → step one beat, space plays or pauses, 1–5 jump to a shot, `?autoplay=1` plays through. Text stays legible and unobstructed at 1920 × 1080 and 1280 × 720.
- R8: `pnpm cinema:record` writes one 1920 × 1080 video per shot (and optionally every beat's screenshot at both sizes) into the git-ignored `dist/cinema/`.
- R9: Unit tests cover spec resolution against the archives and subtitle splitting; browser tests cover every shot's beats, controls, verbatim text and layout at both sizes. The offline demo lists the page; the demo script gains a 3-minute version built on shots 1–3.
- R10: `pnpm validate` passes; PRODUCT and ARCHITECTURE describe the page.

## Scope and exclusions

- Existing pages, their modules and the Ashen code are not modified.
- No new image files; all extra drawing is procedural and documented.
- No fire, lantern or bench is drawn: the archives have none of these objects.

## Acceptance criteria

- Every beat of every shot shows its archived words exactly, checked in the browser against the replay segments, and the build fails on a wrong reference.
- At 1920 × 1080 and 1280 × 720 every subtitle, card and view lies inside the window, clear of the corner labels, unclipped, with words of at least 17 px.
- A reviewer who did not build the page reviewed the screenshots; its findings were addressed or recorded as limitations.
- One 1920 × 1080 video per shot exists in `dist/cinema/`.

## Results

- R1–R3: `cinema.html` plays the five shots. `presentation/cinema/shots.json` (about 24 KB) is resolved at build time in about 0.3 s. Each shot replays its rounds in the verifying worker before playing: ex23 and ex24 rounds 68–76, ex25 rounds 186–196, ex16 rounds 221–235 and 400, ex16 rounds 42–70, and ex22 rounds 8–21.
- Shot 1's end card shows both goal sentences verbatim. The goal sentence is not the only recorded difference: the open-goal request also carries `longContext.goal: open` and `longContext.leaning: belonging` (Moss), which the original-goal request does not. The card shows both fields.
- Shot 4 starts at round 42, the last recorded weaving round, because the mat was woven in rounds 31 and 37–43. The quiet camp has no fire: no fire object exists in the archive. Most shots are at night or in rain because the archive records them so. Daylight, rain, wind and season come from `forestClimate` for each verified round.
- R4: the six residents use the six Ashen characters. Bram and Tova reuse two of them with a display-time hue shift of their clothing, recorded in `apps/viewer/public/presentation/cinema/provenance.json`. Filters and edge light are baked into cached sprite copies, so the page runs at 51–57 frames per second in headless Chromium at 1920 × 1080.
- R5–R7: the camera keeps people at least 22% of the frame high in group and close shots, changes zoom by at most 1.6× between beats, and gives the two arms of shot 1 one fixed scale. Canopies are cut away softly where they would cover a person or the mat. During spoken words everyone but the speaker is dimmed. Subtitles break before connecting words and keep short and hyphenated words together.
- Review: a subagent that had not seen the code reviewed ten contact sheets and 28 full-size screenshots, as a demanding design reviewer. Changes were made for the findings below, some of them only in part; integer pixel-art scaling (item 15) was left for PR-57. The reviewer did not see the result. The findings:
  - night footage too dark: the scene now averages 55–75 of 255;
  - see-through canopies over people;
  - zoom jumps and over-wide key moments;
  - placeholder-looking cave and plots;
  - edges of the world and graph-paper water;
  - unequal arms in shot 1;
  - bad subtitle breaks and intrusions into the subtitle area;
  - unclear speakers and inconsistent listener badges;
  - static, untied event cards;
  - a weak private-view panel;
  - the autumn wash and bright plants;
  - the sources layout and its round labels;
  - small type and a busy title background.
- R8: `pnpm cinema:record -- --skip-build --screenshots` wrote `dist/cinema/1-one-sentence-apart.webm` (90.9 s), `2-the-tale-reaches-a-newcomer.webm` (70.5 s), `3-the-world-grows-a-rope.webm` (126.3 s), `4-quiet-camp.webm` (119.6 s) and `5-a-name-spreads.webm` (39.0 s). All are VP9 at 1920 × 1080 and 25 fps. It also wrote 69 beat screenshots at each size under `dist/cinema/screenshots/`.
- R9:
  - Unit tests: 5 in `scripts/presentation-cinema.test.ts`.
  - Browser tests: 9 in `apps/viewer/e2e/cinema.spec.ts`. They check every beat's words against the replay segments at 1280 × 720, plus listeners, call and corner label, the goal sentences against the call files, keys, autoplay and layout at 1920 × 1080.
  - Archive request compatibility of ex7–ex26 is identical.

## Limitations

- The art is a presentation layer. The motion between recorded rounds is a straight interpolation, facing follows the recorded angle, and props are drawn from each object's recorded kind, size, colours and state, not from new art.
- Pixel-art props are scaled to fit world sizes rather than to whole-number multiples, so close shots show large pixels next to painted people.
- Autoplay takes about 4 minutes 50 seconds for shots 1–3. The 3-minute version in the demo script steps by hand.

## Correction (PR-57)

The first version of this record and the description of PR #52 claimed more inspection than was done.

- The author looked at contact sheets and selected frames during the work, and at one video frame of the final set, not at every screen of the final screenshots.
- The reviewer opened 28 full-size frames; the other screens were seen as thumbnails.
- Of the existing pages' evidence screenshots, one was opened, and none was compared with an earlier image.
- The video durations above include a 2.5-second tail after playback ended.
