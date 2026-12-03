# PR-57: Cinema talk cut and whole-number pixel scaling

## Requirement summary

The user accepted the cinema page and asked for a shorter cut for the talk, uniform pixel-art scaling, a second screenshot review, and new backup videos. The complete cut stays as it is. No model is called and no archive changes.

## Requirements

- R1: `cinema.html?shot=ID&cut=talk` plays a talk cut of shots 1–3. Without `cut` the complete cut plays with the same beats and texts as before.
- R2: Each talk cut has 5–7 screens (the unit in which the complete cut was reported) and keeps the turning points the user named: Moss's tale, Kai's and Sol's continuations and the goal card; Lin's part with Bram listening, Bram's sequel and Moss's private view; Wren's request, the new capability, the cord, the knot and the 10 N test.
- R3: The talk cut plays by itself. Each screen holds for a time set by its length, never faster than 20 characters per second. The targets are 45, 45 and 70 seconds; spare time is shared by text length, and a shot runs longer rather than hold a screen too briefly.
- R4: Words stay verbatim. Where the talk cut shows only some sentences of a speech, they are whole consecutive sentences and the subtitle says "Excerpt". In the split shot each side shows how many spoken lines its rounds hold and how many are shown, so an unshown line never reads as silence.
- R5: The presenter only switches shots: digits work as before, and → at the end of a talk cut opens the next one. The other talk shots are replayed in the background after the first opens.
- R6: Every pixel-art prop (tree, rock, plant, water) is resampled once to one grid of 81 art pixels per world unit (54 in the first attempt) and drawn without smoothing at one whole-number block size. The settled camera scale is a whole multiple of that grid; while the camera moves, props use the nearest multiple.
- R7: Before and after screenshots are kept, every screen of the after set is looked at, and a reviewer who has not seen the code reviews the screenshots again.
- R8: `pnpm cinema:record -- --cut talk` records shots 1–3 at 1920 × 1080 and one continuous video of the three.
- R9: Tests cover the talk beats against the archives, hold times, pixel snapping and playback; the demo script's 3-minute version uses the talk cut; `pnpm validate` passes.
- R10: Statements in the PR-56 record that claimed more inspection than was done are corrected.

## Scope and exclusions

- Painted people and the photographic ground texture are not pixel art and stay smooth.
- The branch `cleanup/audit` stays local and unpushed; nothing is done in `harness_experiment`.

## Acceptance criteria

- The measured talk cuts are near their targets and every screen holds at least its reading time.
- A browser test finds the settled scale at a whole number of device pixels per art pixel at both sizes.

## Results

- R1–R3: the talk cuts have 5, 6 and 7 screens and play for 50.7, 45.1 and 70.3 seconds (measured from the first beat to the end of the last hold, during recording). Shot 1 runs past its 45-second target because its goal card alone needs about 20 seconds of reading at 20 characters per second. Resolved beats and texts of the complete cut are identical to those on main before this work.
- R2: the knot beat is the recorded `cord-knot-tied` event of round 240 (`event-240-wren-2723`), which the complete cut does not have. The 10 N test is the round-400 lashing trial. The round-232 trial of the plain cord is only in the complete cut.
- R4: in rounds 68–76 both sides of shot 1 spoke four times. The talk cut quotes three lines of the open-goal side and none of the other, and says so on both sides and on the goal card.
- R5: → or PageDown at the end opens the next shot; the other talk shots are verified in the background. A jump in time shows its round on black. The loading progress, hidden by an earlier mistake, is now visible and tested.
- R6: trees, rocks, plants, water, signs, racks, mats, screens, plots and animals share one grid. At 1920 × 1080 the settled block is 1 px in wide shots, 2 px in the split screen and medium shots and 3 px in close-ups. Sway moves rows by whole blocks. Painted people, the ground photograph, shadows, rings, mushrooms and rain are not pixel art.
- R7: screenshots are in `dist/cinema/compare/` (git-ignored): `before/`, `first-fix/` (the set the reviewer saw first), `after/`, `talk/` and side-by-side `pairs/`. The author looked at every screen of all three sets (first, second and final) as contact-sheet thumbnails, and at about ten frames at full size. The final sets were captured before one later fix, which only makes the loading progress visible.
- Review: a subagent that had not seen the code reviewed the first set (59 files at full size, 139 as thumbnails) and then verified the second (49 at full size, 125 as thumbnails). It confirmed the pixel grid by measurement and found no remaining must-fix for the talk cut at 1920 × 1080. It did not see the last corrections (tighter canopy openings, brighter listeners, darker label areas, plots on the grid, no label cut by the top edge) or any motion.
- R8: `dist/cinema/talk/` has one 1920 × 1080 video per shot and `all-in-one.webm`. The videos keep about half a second of the loading screen; `all-in-one.webm` lasts 2 min 54 s.

- CI: the first run of PR #53 was cancelled at the 45-minute job limit without a reported test failure. On slow cores with two workers the cinema tests took 11.4 minutes. They now open the page 12 times instead of 19 and take 9.3 minutes, with the 1920 × 1080 layout checked for the first screen of every kind in every shot. The two arms of shot 1 are verified side by side, which shortened its loading from 6.1 to 3.4 seconds. The limit itself was not changed.

## Limitations

- The reviewer recommended adding Ivo's round-71 line to shot 1, so that the left side is heard. It was left out because the user named the beats to keep; it would add about six seconds.
- At 1280 × 720 the block grid leaves fewer camera scales, so some framings differ from 1920 × 1080; in shot 2 the group is small.
- Shot 1 is called "One sentence apart", but its goal card also shows a recorded leaning on one side only.
- While the camera moves, props sit on whole pixels and people do not, so a prop can shift by one pixel against its neighbours.
- The complete-cut videos in `dist/cinema/` were recorded before this change.
