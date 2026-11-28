# PR-48: Final corrections, future work and a human check list

## Requirement summary

After reviewing PRs #37–#41, the user asked for a last closing PR with corrections, a future-work record and a check list for the user's own verification. Cleanup is done outside the repository after the merge: a final tag, removal of the program's worktrees, and deletion of fully merged remote experiment branches.

## Requirements

- R1: corrections.
  - a. Nobody died in ex26. Every "starved" wording for Kai and Lin becomes: satiety fell to 0, lowest health 20 and 84, all alive. This covers the summary, the D report, the D plan's results and the highlights. The published companion analysis keeps its wording, and the D report gives an erratum.
  - b. B's conclusion says three things:
    - both arms and ex15 received the culture sentence "Names, stories, views, … are your own", yet only the open-goal arm produced narratives;
    - measure 4 is not counted as evidence of culture, because the open-goal prompt states the leaning;
    - ex21 has only 44 rounds, so pair 2 is unequal.
  - c. D's conclusion says that the two whose satiety fell to 0 are exactly the two who knew only berries at genesis.
- R2: a "Future work" section, not implemented: plan guard semantics, soil state for tending, and a real winter (ex16 past round 600). These rules stay as they are:
  - empty, uncounted handoffs for `fetch failed` without evidence;
  - the "stories" sentence in the prompt;
  - D is not rerun until the user decides.
- R3: `docs/presentation/human-check.md` lists every moment cited in the highlights and the summary. Each entry has the call file, the round, the verbatim text, the statement to check and an empty check box. A script verifies every quote against the cited call or event before the list is written.
- R4: no archive or code change; `pnpm validate` passes.

## Results

- R1: summary, run reports B and D, the D plan's results and the D highlight title corrected. The summary's ex18 lantern quote now gives Kai's own words (`ordinary-160`) instead of the label gist. Two highlight citations gained their source calls: C5 now cites `ordinary-7`, and D1 cites `ordinary-92` and restores the original full stop.
- R2: "Future work" and "Rules kept unchanged" sections in the summary.
- R3: 43 entries (20 highlights, 10 summary moments, 13 imagery first uses). Every quoted text matched the cited call or event.
- R4: documentation only. `pnpm validate` had not run when this was written; its result belongs to the PR.
