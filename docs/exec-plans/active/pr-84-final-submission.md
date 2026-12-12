# PR-84: Final submission evidence

## Requirement summary

Prepare the course submission through the existing ZIP builder, preserving historical
experiments and the root README. A package without confirmed member names and UIDs
must be labeled as a candidate, never as ready to submit.

## Requirements

- R1: Preserve a supplied, tracked TEAM.txt; validate member entries and distinguish a
  candidate with missing member information from a submission with complete entries.
- R2: Include the retained calls and replay segments needed for the rest-to-wait
  comparison, capability growth, shared behavior, cost comparison and ex27 showcase.
- R3: Include a compressed viewing copy of the existing talk recording, its provenance
  and an evidence index with exact archive paths and accurate qualifications.
- R4: Separate commands that work inside the ZIP from full-repository reconstruction;
  pin omitted evidence to the exact source commit and require a clean, pushed build.
- R5: Test the packager, run pnpm validate, publish and merge through the existing gates,
  then build from the clean merged commit and inspect an actual extraction, including
  source equality, hashes, secrets, member status and documented local commands.

## Scope and exclusions

Packaging and delivery documentation only. No root README edits or inclusion; no new
experiment, model call, archive rewrite, Slack message or course submission. Existing
recordings may be transcoded without changing their content. Missing personal details
remain an explicit blocker pending the user's confirmation.

Existing provider/launcher test credentials are constructed at runtime with identical
values, so the submission scanner does not mistake their literal source for secrets.
No test assertion or credential-detection rule is removed or exempted.

## Acceptance criteria

The inspected ZIP contains source and evidence, accurate MANIFEST and TEAM status,
and no detected credentials. Its final commit is pushed and the required PR checks
pass before merge. Report the ZIP path, bytes, SHA-256, commit and unresolved blockers.

## Validation and delivery record

Local `pnpm validate` passed with Node 24.22.2 and pnpm 10.34.9: 288 unit-test
files / 2,156 tests, all 27 historical archive reconstructions, companion analyses,
150 browser tests, build, typecheck, lint, formatting, architecture and documentation
checks. Archive preservation passed; `git diff` confirms no changes to the root
README or historical experiments. The new ex16, ex24, ex25 and ex27 final screenshots
were inspected: recorded rounds, growth records and culture timelines are legible.

The retained recording's viewing copy passed full decoding and Chromium playback,
including eight seeks. Sampled words and the closing statistics match the archive
references in its provenance JSON. Cost and rest/wait metrics were recomputed from
the retained files with the boundary qualifications in the evidence index.

PR #84 passed the remote `quality` and `pr-policy` gates and merged as
`252c1504a68ed46d5f6699d30c8ce95b7f64e790`. The candidate ZIP built from that clean,
pushed commit was extracted outside the checkout. All 7,046 checksum entries,
source equality, 373 presentation decision references, selected replay segment
hashes, secret scanning and the root README exclusion passed. The documented
installation, package builds and five metric commands succeeded in that extraction;
the metric JSON matched the repository results. The extracted video passed Chromium
playback and eight seeks. Its only submission blocker was the missing roster.

The student subsequently supplied the complete two-member roster. The tracked root
TEAM.txt now records those confirmed names and UIDs. After this roster update passes
the normal PR gates and merges, regenerate the final ZIP from the clean, pushed
commit and repeat the extraction and command checks in R5. The generated MANIFEST
identifies that final commit; the separate delivery audit records its ZIP hash and
actual verification results. A previous candidate's checks do not establish that a
newly generated final ZIP passed.
