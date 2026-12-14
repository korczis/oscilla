# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

OSCILLA — Interactive Sound & Frequency Lab: a browser acoustic laboratory on its V3 line (V3
MEASURE, the V3.1 Studio and later 3.x minors; `package.json` holds the version). Modular `src/`
(ES modules, token-based CSS, Alpine.js, p5.js, uPlot, native Web Audio) builds with esbuild and
a custom packer into ONE static `dist/index.html`, committed and served by GitHub Pages (only
its build-metadata region is stamped at deploy); it must run from `file://` and the Pages
sub-path. V1 is tagged `v1.0.0`. `README.md` covers features, limits, testing, releases and
privacy; `docs/GLOSSARY.md` the terms; the reasons are the ADRs in `.ai/repo/adrs/` (0011 on
for V2 and later; each states its status in its front matter, and their README says which the
owner accepted and why the rest stay `proposed`).

The binding constraints are the project rules in `.ai/repo/rules/project/` (version in the file
name): `project.single-file-deliverable`, `project.audio-engine-discipline`,
`project.no-fake-science`, `project.about-names-current-release`,
`project.studio-model-is-canonical`, `project.typed-ports`, `project.no-silent-feedback`,
`project.visual-identity-lock`, `project.no-inert-surfaces`, `project.ui-uses-flowbite-pro`
(ADR 0061: the UI is Flowbite Pro on Tailwind, built and inlined at build time; no other kit,
no Pro source file committed; the legacy surfaces, osc-* class tokens, class names, CSS
and inline styles in `tests/unit/ui-flowbite-pro-baseline.json` only shrink),
`project.a-phone-sounds` (the instrument sounds on a phone; its proving suite stays in the
gate with the browser's gesture rule on), `project.czech-prose` (the app's visible prose,
release notes, PR and issue bodies and published pages are Czech; the English the app still
shows only falls, per file; code and commits stay English, Q104). Read them before changing
`src/`.
Releases are bound by `project.release-receipt-binds-gate`, `project.release-flow-complete`
(the flow, in order) and `project.deploy-often`. Four more bind how the repository is worked on:
`project.rules-name-their-enforcement`, `project.no-conflict-markers`,
`project.worktree-topology` (mechanism: `docs/WORKTREES.md`),
`project.majordomus-layer-current`; `project.midi-profiles-derived` binds the MIDI device
profiles (written by `scripts/midi/` tooling, no maker file committed);
`project.shared-machine-discipline` is the advisory session guidance
(no pattern kills, no stash, no chained merge-and-commit, owner-only actions). Read those before the first command.

Two more bind `tests/browser/`: `project.bounded-test-timing` (a wait is a condition poll with
a named wall-clock deadline through `tests/browser/lib/wait.cjs`; no new fixed sleep, frame count
or assumed sample rate, and the recorded debt in `tests/browser/timing-baseline.json` only shrinks) and `project.suite-harness` (every suite runs through
`tests/browser/lib/suite.cjs`). Read them before adding or changing a browser check. Outside CI
each suite waits for the 1-minute load to fall below `OSC_LOAD_MAX` and then
fails without running, so `release-gate` and `release:prepare -- --local-gate` need a quiet
machine or a stated limit (`OSC_LOAD_MAX`, `OSC_LOAD_WAIT_MS`; see `tests/README.md`).

How a change reaches `main` is ruled too: `project.ci-bounded` (every workflow job and
network step bounded, pinned, retried), `project.fail-first` (a `feat`/`fix` PR's unit tests
fail on the merge base, or the body says `fail-first: n/a <reason>`) and
`project.review-verdict` (a PR touching the audio, analysis, experiments, studio, synth,
measurement, calibration, storage or safety paths, the MEASURE, Experiments and Findings
adapters, the build, stamp, deploy-verification and release scripts and the release rules'
tests, anything under `.github/`, or the programs and tests of these three rules needs a
reviewer's `.ai/repo/reviews/<pr>.yaml` for the content it changes). The builder of a
change never writes its own verdict, and the base branch's copy of each program judges.

## Commands

```bash
npm ci
npm run verify                     # fast: unit, version/build checks, verify-dist, doctor
npm run build                      # src/ -> dist/index.html; commit dist/ with the change
npm run release-gate               # full gate (what it runs: package.json, tests/README.md)
npm run visual                     # compare against the visual reference at 1536x1024
npm run release:analyze            # SemVer level needed by the commits since the last v* tag
npm run release:prepare            # clean tree -> bump once, rebuild, verify (--local-gate:
                                   # the full gate); restores on failure
npm run release:publish            # dry run; `-- --yes` tags, waits for Pages, verifies, releases
npm run release:record -- --version X.Y.Z   # .ai/repo/releases/vX.Y.Z.yaml from the Release
npm run release:prepare -- --help  # also publish/analyze/record/stamp/verify-deploy, cadence;
                                   # bad flag: exit 2
majordomus plan status             # milestone progress
node scripts/pack-sources.mjs      # HEAD as an index + Markdown bundles + zip for an LLM project
```

Ship through small PRs with `gh pr merge --auto --merge` (merge commits only; squash merging
is disabled); branch protection is `strict: true`, so a PR merges only up to date with main,
and its required `gate` check aggregates the CI jobs, whose `npm test` includes
`tests/unit/knowledge-integrity.test.mjs` (the paths the claims, rules and bootstraps name
exist; claim and rule tests run in CI).
`majordomus doctor` runs in the pre-commit hook, `npm run verify` and CI; `majordomus finish
--check` before a push.

Releases: the version lives only in `package.json` (`version:check` rejects a hard-coded copy
of the current version elsewhere, this file included). On a clean tree `release:prepare`
bumps it, rebuilds and runs `verify` (the full local gate only with `--local-gate`); land
`chore(release): vX.Y.Z` by PR with `--merge` (its CI run is the gate verdict, ADR 0082; nothing
else merges until the publish: the verdict binds the whole tree); on main `release:publish`,
then `-- --yes`;
`verify-deploy` fails Pages on a mismatch; land the release record by a small PR
(`chore/release-record-vX.Y.Z`) before the next `release:prepare`, which refuses without it.
`node scripts/release-cadence.mjs` says whether a release is overdue (24 h).

## Plan

`.ai/repo/project/` holds the milestones, the issues (the prefix names the line; the list is
"Issue identifiers" in `.ai/repo/project/README.md`), the intents above them and their
critiques and gaps. Status is derived from evidence (`majordomus plan evidence <id> ...`,
`majordomus plan done <id>`). `majordomus plan status` lists every
milestone with its progress and `majordomus plan roadmap` their order; this paragraph
enumerates neither, because ranges written here go stale.

## Architecture of `src/js/`

- `core/` (constants, maths, safety, storage, URL state, `build-info.js`, the V1 `instrument.js`,
  the Studio `trace.js`); `audio/` (`audio-engine.js` and its graph builders, scheduler, `wav`);
  `analysis/`, `sequencer/`, `visualization/`, `charts/`, `labs/`, `data/`.
- `midi/` (Web MIDI input, note voices, the computer and on-screen keyboard), `synth/` (the
  Synth panel declaration, engines, XY pad, picker and its patch library).
- `measurement/` (V3 engine: state machine, capture, transfer, IR, RTA, quality, algorithm IDs,
  Worker, `views/`), `calibration/` (profiles, level), `experiments/` (schema, validate, store).
- `studio/` (StudioModel, actions, history, ports, compiler, runtime, transport, patches,
  provenance, templates); `ui/studio/` (workspace, graph and timeline editors, Inspector).
- `ui/` (Alpine shell, Measure and Experiments adapters, dialogs; `ui/keys/` is the key
  registry and dispatcher that the page Escape and the instrument Space bind through, while
  the Studio editors, the computer keyboard, the Synth, the nav and the Sequencer timeline
  still have their own key listeners; those bound with `addEventListener` are counted by
  `tests/unit/key-listener-baseline.json`, which only falls),
  `main.js` (composition).
- Build and release: `scripts/`. Tests: `tests/unit/`, `tests/browser/`, `tests/visual/`;
  `tests/README.md` says what each proves and which gate runs it.

<!-- majordomus:begin 5622ac57fb78 f2d9a1017395dba3 -->
# CLAUDE.md

Claude Code bootstrap. The repository's provider-neutral AI context lives under
[`.ai/`](.ai/); nothing specific to Claude is needed here.

Read `README.md`, then [`.ai/README.md`](.ai/README.md), and follow its
discovery protocol: the effective rules under `.ai/repo/rules/` with their
dependencies, the workflows and knowledge the task needs, and never `.ai/local/`.

Before working under a path, run `majordomus context resolve <path>` (or read the
`README.md` chain from `.ai/` down to that directory): each document adds to its
ancestors and the nearest one does not replace them. A provider's own nested-file
loading is an optimisation; the Majordomus resolution is what applies.

This repository is supervised by Majordomus. Run `majordomus context` before working;
the task lifecycle is `.ai/repo/workflows/task-lifecycle.md`; the default profile is
`implementation`. `AGENTS.md` carries the same bootstrap for every
other worker, and a rule that exists in one of these files and not in `.ai/` is a bug.

Linked git worktrees of this repository live at `<repository>-wt/<branch>` — the primary
checkout's sibling named with `-wt`, then the branch name with its hierarchy kept — derived
from git and never chosen or registered; the primary checkout hosts the trunk. Before
implementing, run `majordomus worktree` to see which branch and worktree you are in and
whether that is where the branch belongs; start new work with `majordomus worktree create
<branch>` and continue in the path it prints; bring a misplaced worktree home with
`majordomus worktree migrate` rather than continuing where you are. `majordomus worktree
guard` refuses a feature branch committed elsewhere wherever the pre-commit hook asks it;
the policy's `enforcement` says whether it does, and `majordomus doctor` proves the wiring.
<!-- majordomus:end -->
