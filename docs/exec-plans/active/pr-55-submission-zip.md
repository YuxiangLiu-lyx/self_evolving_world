# PR-55: Submission ZIP

## Requirement summary

The repository with its archives is about 6.25 GB, too large to share through Slack. The user asked for a packaging command whose ZIP keeps everything needed to read and check the work, together with the experiment files the reports and highlights cite. A manifest must say what was left out and where the complete archive is. No model is called, and no archive changes.

## Requirements

- R1: `pnpm submission:build` writes `dist/submission/self-evolving-world-submission.zip` (or `--out DIR`) and reports its size. The ZIP has one top-level folder, `self-evolving-world/`.
- R2: The ZIP holds every file tracked by git, except the root `README.md` (the team writes it) and any credential or local configuration file. Untracked files (dependencies, builds, validation output, local settings, credentials) can never enter it, because only tracked files are read.
- R3: For each archive `experiment/exN/`, the ZIP holds every file outside six large raw folders: `calls/`, `replay/`, `checkpoints/`, `windows/`, `sources/` and `technical-pauses/`. From `calls/` it keeps every call file the presentation documents cite:
  - explicit `experiment/exN/calls/…` paths in `docs/presentation/`;
  - the call of every label entry and positive item;
  - every bookmark call;
  - bare `ordinary-N` or `world-N` ids in a paragraph that names their run, or in a document that names only one run.
- R4: `MANIFEST.md` gives:
  - the source commit, the latest tag, and whether every archive file is identical at the tag and at the commit;
  - links to the complete repository and archive on GitHub, and a warning if the commit is not yet pushed;
  - reproduction commands (no model calls);
  - the included areas, a per-run table of included and omitted files with sizes, and every cited call id;
  - what was omitted and why.
- R5: `TEAM.txt` is a placeholder for member names and UIDs.
- R6: The build stops when tracked files have uncommitted changes (unless `--allow-dirty`) or when an included text file looks like it holds a credential.
- R7: Unit tests cover citation collection, file selection, the credential check, and a real ZIP built from a fixture repository. The validation planner treats the packager as delivery tooling.
- R8: `pnpm validate` passes.

## Scope and exclusions

- No new dependency: the system `zip` command writes the archive.
- No tag is created; the manifest names the newest existing tag.

## Acceptance criteria

- The ZIP of the current main is well below Slack's 1 GB limit, has no root `README.md`, no untracked or credential file, and has a manifest that lists every included cited call.
