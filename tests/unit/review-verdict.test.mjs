// project.review-verdict: scripts/review-verdict.mjs on fixture PRs. Each fixture is a `main`
// commit and a PR branch; the script is run as CI runs it and judged by its exit status and
// what it prints.
//   node --test tests/unit/review-verdict.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitRepo } from './fixtures/git-repo.mjs';
import { GUARDED, guardedOf, isGuarded, judgingList, memberGuardedPaths, runsAsOf,
  verdictProblems }
  from '../../scripts/review-verdict.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'review-verdict.mjs');
const PR = 42;
const VERDICT_FILE = `.ai/repo/reviews/${PR}.yaml`;

const ENV = { ...process.env };
// (REVIEW_VERDICT_RUNS_AS too: base-rule.sh sets it, a test sets it where it means to)
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'REVIEW_VERDICT_RUNS_AS',
  'REVIEW_VERDICT_BASE_COPY']) {
  delete ENV[k];
}

function script(repo, ...args) {
  return run(SCRIPT, repo, ...args);
}
/** A copy of the program (`program`) run on the fixture; stdout alone is `stdout`. */
function run(program, repo, ...args) {
  const r = spawnSync(process.execPath, [program, '--repo', repo.dir, ...args],
    { encoding: 'utf8', env: ENV });
  return { status: r.status, out: `${r.stdout}${r.stderr}`, stdout: r.stdout, stderr: r.stderr };
}
const check = (repo) => script(repo, '--pr', String(PR), '--base-branch', 'main');
const content = (repo) => script(repo, '--content', '--base-branch', 'main').stdout.trim();

function verdict({ content: t, verdict: v = 'merge', reviewer = 'oscilla-25', pr = PR,
  findings = [] }) {
  const row = (f) => `  - { id: ${f.id}, severity: ${f.severity}, status: ${f.status}, title: t }`;
  return ['schema: review-verdict/v1', `pr: ${pr}`, `verdict: ${v}`, `reviewer: ${reviewer}`,
    `content: ${t}`,
    findings.length ? `findings:\n${findings.map(row).join('\n')}` : 'findings: []',
    ''].join('\n');
}

/** main with an engine file, and a PR branch that changes it. */
function fixture(change = { 'src/js/audio/audio-engine.js': 'export const gain = 0.5;\n' }) {
  const repo = gitRepo('oscilla-review-verdict-');
  repo.commit('base', {
    'src/js/audio/audio-engine.js': 'export const gain = 1;\n',
    'README.md': 'fixture\n',
  });
  repo.branch('pr');
  repo.commit('change', change);
  return repo;
}

test('a PR changing the audio engine with no verdict file is refused', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  const r = check(repo);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /src\/js\/audio\/audio-engine\.js/);
  assert.match(r.out, /REFUSED: \.ai\/repo\/reviews\/42\.yaml is not in the head commit/);
  assert.match(content(repo), /^[0-9a-f]{64}$/);
  assert.ok(r.out.includes(`content: ${content(repo)}`), 'the refusal names the digest to record');
});

// project.review-verdict v2 (K060): the Synth's code is guarded like the Studio it drives.
test('a PR changing the Synth with no verdict file is refused', (t) => {
  const repo = fixture({ 'src/js/synth/ui.js': 'export const panel = 1;\n' });
  t.after(() => repo.dispose());
  const r = check(repo);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /src\/js\/synth\/ui\.js/);
  assert.match(r.out, /REFUSED: \.ai\/repo\/reviews\/42\.yaml is not in the head commit/);
});

test('a verdict for the head\'s content with every finding closed is accepted', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  const reviewed = content(repo);
  repo.commit('verdict', { [VERDICT_FILE]: verdict({ content: reviewed,
    findings: [{ id: 'R1', severity: 'P1', status: 'closed' },
      { id: 'R2', severity: 'P3', status: 'open' }] }) });
  assert.equal(content(repo), reviewed, 'committing the verdict does not change the digest');
  const r = check(repo);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /accepted: verdict merge by oscilla-25 for content [0-9a-f]{64} /);
  assert.match(r.out, /\(1 guarded path\(s\)\); 2 finding/);
});

test('a verdict, then one more commit to a guarded path, is refused', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('verdict', { [VERDICT_FILE]: verdict({ content: content(repo) }) });
  assert.equal(check(repo).status, 0, 'accepted before the extra commit');
  repo.commit('one more', { 'src/js/audio/audio-engine.js': 'export const gain = 0.25;\n' });
  const r = check(repo);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /the change moved after the review/);
});

test('a verdict for the head\'s content listing an open P0 or P1 is refused', (t) => {
  for (const severity of ['P0', 'P1']) {
    const repo = fixture();
    t.after(() => repo.dispose());
    repo.commit('verdict', { [VERDICT_FILE]: verdict({ content: content(repo),
      findings: [{ id: 'R1', severity, status: 'open' }] }) });
    const r = check(repo);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, new RegExp(`finding R1 \\(${severity}\\) is open`));
  }
});

test('a docs-only PR passes without a verdict', (t) => {
  const repo = fixture({ 'docs/notes.md': 'notes\n', 'src/js/ui/shell.js': '// ui\n' });
  t.after(() => repo.dispose());
  const r = check(repo);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /none of the 2 changed path\(s\) is guarded; no verdict needed/);
});

test('changes-requested, another PR number, no reviewer, no findings list: refused', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  const reviewed = content(repo);
  const cases = [
    [verdict({ content: reviewed, verdict: 'changes-requested' }),
      /verdict is "changes-requested", not merge/],
    [verdict({ content: reviewed, pr: 41 }), /pr is 41, not 42/],
    [verdict({ content: reviewed, reviewer: '""' }),
      /reviewer \(the reviewing session\) is missing/],
    [verdict({ content: reviewed }).replace('findings: []\n', ''), /findings must be a list/],
    [verdict({ content: reviewed }).replace('review-verdict/v1', 'other/v9'),
      /schema is "other\/v9"/],
    [verdict({ content: reviewed, findings: [{ id: 'R1', severity: 'high', status: 'closed' }] }),
      /severity "high" is not one of P0, P1, P2, P3/],
    [verdict({ content: reviewed, findings: [{ id: 'R1', severity: 'P0', status: 'wontfix' }] }),
      /status "wontfix" is not open or closed/],
    ['verdict: [merge\n', /is not valid YAML/],
  ];
  for (const [text, expected] of cases) {
    repo.commit('verdict', { [VERDICT_FILE]: text });
    const r = check(repo);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, expected);
  }
  repo.commit('verdict', { [VERDICT_FILE]: verdict({ content: reviewed }) });
  assert.equal(check(repo).status, 0, 'and the plain verdict is accepted on the same content');
});

test('a deleted guarded file needs a verdict too', (t) => {
  const repo = gitRepo('oscilla-review-verdict-');
  t.after(() => repo.dispose());
  repo.commit('base', { 'scripts/release-old.mjs': '// old\n', 'README.md': 'fixture\n' });
  repo.branch('pr');
  repo.git('rm', '-q', 'scripts/release-old.mjs');
  repo.commit('remove', {});
  const r = check(repo);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /scripts\/release-old\.mjs/);
});

test('the guarded paths are the rule\'s list', () => {
  assert.deepEqual(GUARDED, ['src/js/audio/*', 'src/js/analysis/*', 'src/js/experiments/*',
    'src/js/studio/*', 'src/js/synth/*', 'src/js/measurement/*', 'src/js/calibration/*',
    'src/js/core/storage*',
    'src/js/core/safety*', 'src/js/ui/measure.js', 'src/js/ui/measure/*',
    'src/js/ui/experiments.js', 'src/js/ui/findings.js',
    'scripts/release-*', 'scripts/build*', 'scripts/pack-single-file.mjs',
    'scripts/stamp-build.mjs', 'scripts/verify-deploy.mjs', 'scripts/verify-dist.mjs',
    'tests/unit/release-*', 'tests/unit/version-authority.test.mjs',
    'tests/browser/live-smoke.cjs',
    '.github/*', 'scripts/review-verdict.mjs', 'scripts/fail-first.mjs',
    'scripts/ci-workflow-rules.mjs', 'scripts/yaml-subset.mjs',
    'tests/unit/review-verdict.test.mjs', 'tests/unit/fail-first.test.mjs',
    'tests/unit/ci-workflows.test.mjs', 'tests/unit/ci-knowledge-job.test.mjs',
    'tests/unit/ci-main-browser-gate.test.mjs',
    'tests/unit/ci-install.test.mjs',
    'tests/unit/yaml-subset.test.mjs', 'tests/unit/base-rule.test.mjs',
    'tests/unit/fixtures/git-repo.mjs']);
  for (const f of ['src/js/audio/voice.js', 'src/js/analysis/peak.js',
    'src/js/experiments/store.js', 'src/js/studio/runtime/x.js', 'src/js/core/storage.js',
    'src/js/ui/measure/session.js', 'src/js/ui/measure/test-seam.js',
    'src/js/core/storage-inventory.js', 'scripts/release-publish.mjs',
    '.github/workflows/ci.yml', '.github/scripts/ci-install.sh', '.github/scripts/base-rule.sh',
    '.github/actions/setup/action.yml', '.github/doctor-verdict.jq',
    ...GUARDED.filter((g) => !g.endsWith('*'))]) {
    assert.equal(isGuarded(f), true, f);
  }
  for (const f of ['src/js/main.js', 'src/index.html', 'src/js/ui/shell.js',
    'scripts/review-verdict.mjs.bak', 'tests/unit/v3-engine.test.mjs', 'docs/src/js/audio/x.md',
    'docs/.github/workflows/ci.yml', '.ai/repo/reviews/1.yaml']) {
    assert.equal(isGuarded(f), false, f);
  }
  // every guarded file that is not a pattern exists: a renamed program would otherwise leave
  // the list guarding a name nothing has
  for (const f of GUARDED.filter((g) => !g.endsWith('*'))) {
    assert.ok(existsSync(path.join(ROOT, f)), `${f} exists`);
  }
});

// project.review-verdict v3 (R069): the test that holds the browser gate's bounds above the
// longest measured chain is guarded like the knowledge job's, so lowering LONGEST_MEASURED_MIN
// or the margin together with the workflow's bounds needs a reviewer's verdict.
test('R069: a PR weakening the browser gate\'s margin test needs a verdict', (t) => {
  const repo = fixture({ 'tests/unit/ci-main-browser-gate.test.mjs':
    'export const LONGEST_MEASURED_MIN = 40;\n' });
  t.after(() => repo.dispose());
  const r = check(repo);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /tests\/unit\/ci-main-browser-gate\.test\.mjs/);
  assert.match(r.out, /REFUSED: \.ai\/repo\/reviews\/42\.yaml is not in the head commit/);
});

// project.review-verdict v4 (R073): the test that holds ci-install.sh's rule that every apt
// source outside the Ubuntu archive is disabled is guarded like the script, so weakening the
// test first needs a reviewer's verdict too.
test('R073: a PR weakening the ci-install test needs a verdict', (t) => {
  const repo = fixture({ 'tests/unit/ci-install.test.mjs': 'export {};\n' });
  t.after(() => repo.dispose());
  const r = check(repo);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /tests\/unit\/ci-install\.test\.mjs/);
  assert.match(r.out, /REFUSED: \.ai\/repo\/reviews\/42\.yaml is not in the head commit/);
});

// The incidents the rule's rationale cites, by the src/js files their pull requests changed
// (gh pr view <n> --json files), and the programs and tests that prove a deployment and a
// release. src/js/main.js (#149, the composition root), src/index.html and src/styles/ are
// markup, wiring and style, and stay unguarded on purpose: see the rule's Required behaviour.
const INCIDENT_FILES = {
  139: ['src/js/calibration/level.js', 'src/js/experiments/evidence.js',
    'src/js/experiments/hash.js', 'src/js/experiments/migrate.js',
    'src/js/experiments/schema.js', 'src/js/experiments/semantic-diff.js',
    'src/js/experiments/validate.js', 'src/js/measurement/engine.js',
    'src/js/measurement/quality.js', 'src/js/measurement/views/compare-view.js',
    'src/js/studio/provenance.js', 'src/js/ui/experiments.js', 'src/js/ui/measure.js'],
  140: ['src/js/studio/compiler.js', 'src/js/studio/runtime.js', 'src/js/studio/transport.js'],
  149: ['src/js/experiments/evidence.js', 'src/js/experiments/findings.js',
    'src/js/experiments/store.js', 'src/js/ui/experiments.js', 'src/js/ui/findings.js'],
};
const PROOF_FILES = ['scripts/verify-deploy.mjs', 'scripts/stamp-build.mjs',
  'scripts/verify-dist.mjs', 'scripts/build.mjs', 'scripts/build-config.mjs',
  'scripts/build-analysis-worker.mjs', 'scripts/pack-single-file.mjs',
  'src/js/core/safety.js', 'src/js/measurement/capture.js',
  'tests/unit/release-publish.test.mjs', 'tests/unit/release-analyze.test.mjs',
  'tests/unit/release-record.test.mjs', 'tests/unit/release-cadence.test.mjs',
  'tests/unit/release-provenance.test.mjs', 'tests/unit/version-authority.test.mjs',
  'tests/browser/live-smoke.cjs'];

test('V272 D5: the files of the cited incidents and the deploy and release proof are guarded',
  () => {
    for (const [pr, files] of Object.entries(INCIDENT_FILES)) {
      for (const f of files) assert.equal(isGuarded(f), true, `#${pr}: ${f}`);
    }
    for (const f of PROOF_FILES) {
      assert.equal(isGuarded(f), true, f);
      assert.ok(existsSync(path.join(ROOT, f)), `${f} exists`);
    }
  });

// E002: the MEASURE adapter src/js/ui/measure.js is composed of the modules under
// src/js/ui/measure/; the code that decides what MEASURE runs and saves stays guarded whichever
// of them it lives in.
test('E002: every module of the MEASURE adapter is guarded', () => {
  const dir = path.join(ROOT, 'src', 'js', 'ui', 'measure');
  const modules = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js'));
  assert.ok(modules.length > 0, 'src/js/ui/measure/ holds the split modules');
  for (const f of ['src/js/ui/measure.js', ...modules.map((m) => `src/js/ui/measure/${m}`)]) {
    assert.equal(isGuarded(f), true, f);
  }
});

test('a PR changing what enforces the process rules needs a verdict', (t) => {
  for (const file of ['scripts/review-verdict.mjs', 'scripts/fail-first.mjs',
    'scripts/ci-workflow-rules.mjs', 'scripts/yaml-subset.mjs', '.github/scripts/ci-install.sh',
    '.github/actions/setup/action.yml', '.github/doctor-verdict.jq',
    'tests/unit/review-verdict.test.mjs', 'tests/unit/fixtures/git-repo.mjs']) {
    const repo = gitRepo('oscilla-review-verdict-');
    t.after(() => repo.dispose());
    repo.commit('base', { [file]: '# base\n', 'README.md': 'fixture\n' });
    repo.branch('pr');
    repo.commit('change', { [file]: '# changed\n' });
    const r = check(repo);
    assert.equal(r.status, 1, `${file}: ${r.out}`);
    assert.ok(r.out.includes(`  ${file}\n`), r.out);
    assert.match(r.out, /REFUSED: \.ai\/repo\/reviews\/42\.yaml is not in the head commit/);
  }
});

test('verdictProblems is empty only for a complete verdict', () => {
  const digest = 'a'.repeat(64);
  const ok = { schema: 'review-verdict/v1', pr: 7, verdict: 'merge', reviewer: 'r',
    content: digest, findings: [] };
  const at = { pr: 7, content: digest };
  assert.deepEqual(verdictProblems(ok, at), []);
  assert.equal(verdictProblems(null, at).length, 1);
  assert.equal(verdictProblems([], at).length, 1);
  assert.equal(verdictProblems({ ...ok, content: undefined }, at).length, 1);
  // a git tree hash (the field's first form) is not a content digest
  assert.equal(verdictProblems({ ...ok, content: 'a'.repeat(40) }, at).length, 1);
  assert.equal(verdictProblems({ ...ok, content: undefined, tree: digest }, at).length, 1);
  assert.equal(verdictProblems({ ...ok, findings: ['R1'] }, at).length, 1);
});

// What a merge of main, and a commit outside the guarded paths, do to a recorded verdict.

/** A reviewed PR: main has two engine files and a README; the PR changes one engine file. */
function reviewed(t) {
  const repo = gitRepo('oscilla-review-verdict-');
  t.after(() => repo.dispose());
  repo.commit('base', {
    'src/js/audio/audio-engine.js': 'export const gain = 1;\n\n\n\n\nexport const pan = 0;\n',
    'src/js/audio/voice.js': 'export const voices = 1;\n',
    'src/js/ui/shell.js': '// ui\n',
    'dist/index.html': '<!-- built from base -->\n',
    'README.md': 'fixture\n',
  });
  repo.branch('pr');
  repo.commit('change', {
    'src/js/audio/audio-engine.js': 'export const gain = 0.5;\n\n\n\n\nexport const pan = 0;\n',
    'dist/index.html': '<!-- built from the change -->\n',
  });
  const digest = content(repo);
  repo.commit('verdict', { [VERDICT_FILE]: verdict({ content: digest }) });
  assert.equal(check(repo).status, 0, 'accepted as reviewed');
  return { repo, digest };
}
function mainMoves(repo, files) {
  repo.git('checkout', '-q', 'main');
  repo.commit('main moves', files);
  repo.git('checkout', '-q', 'pr');
}

test('a merge of main that leaves the PR\'s guarded paths alone keeps the verdict', (t) => {
  const { repo, digest } = reviewed(t);
  // main changes another guarded file, an unguarded one, and the artifact (a conflict the
  // PR resolves by rebuilding, as every src PR does when main moved)
  mainMoves(repo, { 'src/js/audio/voice.js': 'export const voices = 8;\n',
    'README.md': 'fixture, edited on main\n', 'dist/index.html': '<!-- built from main -->\n' });
  assert.throws(() => repo.git('merge', '-q', '--no-edit', 'main'), 'dist conflicts');
  repo.commit('merge main, rebuild dist', { 'dist/index.html': '<!-- rebuilt on the merge -->\n' });
  assert.equal(repo.git('rev-list', '--count', '--merges', 'main..HEAD'), '1', 'a merge commit');
  assert.equal(content(repo), digest, 'the digest is the PR\'s content, not the tree');
  const r = check(repo);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /1 guarded path\(s\) changed:\n {2}src\/js\/audio\/audio-engine\.js\n/);
});

test('a merge of main that changes a guarded file of the PR makes the verdict stale', (t) => {
  const { repo, digest } = reviewed(t);
  // another region of the same file: git merges it without a conflict, and nobody reviewed
  // the combination
  mainMoves(repo, { 'src/js/audio/audio-engine.js':
    'export const gain = 1;\n\n\n\n\nexport const pan = 1;\n' });
  repo.git('merge', '-q', '--no-edit', 'main');
  assert.notEqual(content(repo), digest);
  const r = check(repo);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /the change moved after the review/);
});

test('a merge commit that slips in a guarded change is stale too', (t) => {
  const { repo } = reviewed(t);
  mainMoves(repo, { 'README.md': 'fixture, edited on main\n' });
  repo.git('merge', '-q', '--no-edit', '--no-commit', 'main');
  repo.commit('merge main', { 'src/js/audio/voice.js': 'export const voices = 99;\n' });
  const r = check(repo);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /2 guarded path\(s\) changed/);
  assert.match(r.out, /the change moved after the review/);
});

test('a later commit outside the guarded paths keeps the verdict; a new guarded path does not',
  (t) => {
    const { repo, digest } = reviewed(t);
    repo.commit('ui and artifact', { 'src/js/ui/shell.js': '// ui, edited\n',
      'dist/index.html': '<!-- rebuilt -->\n', 'docs/notes.md': 'notes\n' });
    assert.equal(content(repo), digest);
    assert.equal(check(repo).status, 0);
    repo.commit('one more guarded file', { 'src/js/analysis/peak.js': '// new\n' });
    const r = check(repo);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /the change moved after the review/);
  });

test('a guarded change reverted to the base needs no verdict any more', (t) => {
  const { repo } = reviewed(t);
  repo.commit('revert', {
    'src/js/audio/audio-engine.js': 'export const gain = 1;\n\n\n\n\nexport const pan = 0;\n' });
  const r = check(repo);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /no verdict needed/);
});

test('a guarded file with a non-ASCII or quoted name is seen', (t) => {
  for (const name of ['src/js/audio/v\u00fdstup.js', 'src/js/audio/a "b".js']) {
    const repo = fixture({ [name]: '// new\n' });
    t.after(() => repo.dispose());
    const r = check(repo);
    assert.equal(r.status, 1, r.out);
    assert.ok(r.out.includes(`  ${name}\n`), r.out);
  }
});

test('the digest covers mode and deletion, and nothing but the guarded paths', (t) => {
  const { repo, digest } = reviewed(t);
  assert.deepEqual(script(repo, '--content', '--list', '--base-branch', 'main').stdout
    .split('\n').filter(Boolean), [digest, '  src/js/audio/audio-engine.js']);
  chmodSync(path.join(repo.dir, 'src/js/audio/audio-engine.js'), 0o755);
  repo.commit('mode', {});
  const executable = content(repo);
  assert.notEqual(executable, digest, 'a mode change is a change');
  repo.git('rm', '-q', 'src/js/audio/audio-engine.js');
  repo.commit('delete', {});
  assert.notEqual(content(repo), executable, 'a deletion is not the file');
  assert.notEqual(content(repo), digest);
});

// R074 (review R7 of #696): CI judges a pull request with the base branch's copy of this
// program (.github/scripts/base-rule.sh), so a head that adds to GUARDED is judged by the
// base's shorter list until it lands. `--content` computes with that list and says so; the head
// copy's own list gave a digest CI refused as stale (#685, #696).
/** This program's source with another GUARDED list. */
const programWith = (list) => readFileSync(SCRIPT, 'utf8').replace(
  /^export const GUARDED = \[[\s\S]*?^\];/m,
  `export const GUARDED = [\n${list.map((g) => `  '${g}',`).join('\n')}\n];`);
/** The program and the two modules it imports, with the given GUARDED list. */
const programFiles = (list) => ({
  'scripts/review-verdict.mjs': programWith(list),
  'scripts/fail-first.mjs': readFileSync(path.join(ROOT, 'scripts', 'fail-first.mjs'), 'utf8'),
  'scripts/yaml-subset.mjs': readFileSync(path.join(ROOT, 'scripts', 'yaml-subset.mjs'), 'utf8'),
});

test('guardedOf reads a copy\'s GUARDED list from its source', () => {
  assert.deepEqual(guardedOf(readFileSync(SCRIPT, 'utf8')), GUARDED);
  assert.deepEqual(guardedOf(programWith(['a/*', 'b.js'])), ['a/*', 'b.js']);
  assert.deepEqual(guardedOf("export const GUARDED = [\n  // the 'old' list\n  'a/*',\n];\n"),
    ['a/*']);
  assert.equal(guardedOf('export const OTHER = [];\n'), null);
  // #696 R10: an empty list is no list to judge with; the running copy's own list is used
  assert.equal(guardedOf('export const GUARDED = [\n];\n'), null);
  assert.equal(guardedOf('export const GUARDED = [\n  // none yet\n];\n'), null);
});

/** main guards src/js/audio/*; the PR changes the engine and docs/limits.md and guards both. */
function guardingHead(t) {
  const repo = gitRepo('oscilla-review-verdict-');
  t.after(() => repo.dispose());
  repo.commit('base', { [ENGINE]: 'export const gain = 1;\n', 'docs/limits.md': 'one\n',
    ...programFiles(['src/js/audio/*']) });
  repo.branch('pr');
  repo.commit('guard the limits', { [ENGINE]: 'export const gain = 0.5;\n',
    'docs/limits.md': 'two\n', ...programFiles(['src/js/audio/*', 'docs/limits.md']) });
  return { repo, head: path.join(repo.dir, 'scripts', 'review-verdict.mjs') };
}
const ENGINE = 'src/js/audio/audio-engine.js';

test('R074: --content prints the digest the base copy CI runs accepts when the head adds a'
  + ' guarded entry', (t) => {
  const { repo, head } = guardingHead(t);
  const engine = ENGINE;
  // the reviewer runs the head's copy, as .ai/repo/reviews/README.md says
  const printed = run(head, repo, '--content', '--list', '--base-branch', 'main');
  assert.equal(printed.status, 0, printed.out);
  const [digest, ...paths] = printed.stdout.split('\n').filter(Boolean);
  assert.deepEqual(paths, [`  ${engine}`], 'the base\'s list does not guard docs/limits.md yet');
  assert.match(printed.stderr,
    /guarded list of main:scripts\/review-verdict\.mjs, the copy CI runs/);
  assert.match(printed.stderr, /it differs from this copy's; --own-list uses this copy's/);
  const own = run(head, repo, '--content', '--list', '--own-list', '--base-branch', 'main');
  const [ownDigest, ...ownPaths] = own.stdout.split('\n').filter(Boolean);
  assert.deepEqual(ownPaths, ['  docs/limits.md', `  ${engine}`]);
  assert.notEqual(ownDigest, digest);
  assert.match(own.stderr, /guarded list of this copy of the program \(--own-list\)/);
  // CI: the base branch's copy, extracted as base-rule.sh does, judges the verdict
  const ci = mkdtempSync(path.join(os.tmpdir(), 'oscilla-review-verdict-base-'));
  t.after(() => rmSync(ci, { recursive: true, force: true }));
  for (const file of Object.keys(programFiles([]))) {
    mkdirSync(path.join(ci, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(ci, file), `${repo.git('show', `main:${file}`)}\n`);
  }
  const base = path.join(ci, 'scripts', 'review-verdict.mjs');
  repo.commit('verdict, the head copy\'s own digest', { [VERDICT_FILE]: verdict({ content:
    ownDigest }) });
  const stale = run(base, repo, '--pr', String(PR), '--base-branch', 'main');
  assert.equal(stale.status, 1, stale.out);
  repo.commit('verdict, the printed digest', { [VERDICT_FILE]: verdict({ content: digest }) });
  const accepted = run(base, repo, '--pr', String(PR), '--base-branch', 'main');
  assert.equal(accepted.status, 0, accepted.out);
  assert.match(accepted.out,
    new RegExp(`accepted: verdict merge by oscilla-25 for content ${digest}`));
});

test('#696 R9: the head copy\'s --pr accepts the digest --content prints, as CI does', (t) => {
  const { repo, head } = guardingHead(t);
  const digest = run(head, repo, '--content', '--base-branch', 'main').stdout.trim();
  const own = run(head, repo, '--content', '--own-list', '--base-branch', 'main').stdout.trim();
  assert.notEqual(own, digest);
  const judge = (...extra) => run(head, repo, '--pr', String(PR), '--base-branch', 'main',
    ...extra);
  repo.commit('verdict, the base list\'s digest', { [VERDICT_FILE]: verdict({ content: digest }) });
  const accepted = judge();
  assert.equal(accepted.status, 0, accepted.out);
  assert.match(accepted.out, /guarded list of main:scripts\/review-verdict\.mjs, the copy CI runs/);
  assert.match(accepted.out,
    new RegExp(`accepted: verdict merge by oscilla-25 for content ${digest} \\(1 guarded`));
  assert.equal(judge('--own-list').status, 1, 'the own list judges more paths');
  repo.commit('verdict, the own list\'s digest', { [VERDICT_FILE]: verdict({ content: own }) });
  const stale = judge();
  assert.equal(stale.status, 1, stale.out);
  assert.match(stale.out, new RegExp(digest));
  const escape = judge('--own-list');
  assert.equal(escape.status, 0, escape.out);
  assert.match(escape.out, /guarded list of this copy of the program \(--own-list\)/);
});

test('#696 R9: a head guarding only a path the base does not yet guard needs no verdict',
  (t) => {
    const repo = gitRepo('oscilla-review-verdict-');
    t.after(() => repo.dispose());
    repo.commit('base', { 'docs/limits.md': 'one\n', ...programFiles(['src/js/audio/*']) });
    repo.branch('pr');
    repo.commit('guard the limits', { 'docs/limits.md': 'two\n',
      ...programFiles(['src/js/audio/*', 'docs/limits.md']) });
    const head = path.join(repo.dir, 'scripts', 'review-verdict.mjs');
    const r = run(head, repo, '--pr', String(PR), '--base-branch', 'main');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /no verdict needed/);
    assert.equal(run(head, repo, '--pr', String(PR), '--base-branch', 'main', '--own-list')
      .status, 1, 'its own list guards docs/limits.md');
  });

test('#696 R10: --base names the copy whose list judges before --base-branch does', (t) => {
  const { repo, head } = guardingHead(t);
  repo.git('checkout', '-q', 'main');
  repo.branch('wide');
  repo.commit('a wider list', programFiles(['src/js/audio/*', 'docs/limits.md']));
  repo.git('checkout', '-q', 'pr');
  const r = run(head, repo, '--content', '--list', '--base', 'main', '--base-branch', 'wide');
  assert.equal(r.status, 0, r.out);
  assert.match(r.stderr, /guarded list of main:scripts\/review-verdict\.mjs/);
  assert.deepEqual(r.stdout.split('\n').filter(Boolean).slice(1), [`  ${ENGINE}`]);
  const wide = run(head, repo, '--content', '--list', '--base-branch', 'wide');
  assert.match(wide.stderr, /guarded list of wide:scripts\/review-verdict\.mjs/);
  assert.deepEqual(wide.stdout.split('\n').filter(Boolean).slice(1),
    ['  docs/limits.md', `  ${ENGINE}`]);
});

test('R074: a base with no copy of the program leaves --content on this copy\'s list', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  const r = script(repo, '--content', '--base-branch', 'main');
  assert.equal(r.status, 0, r.out);
  assert.match(r.stderr, /guarded list of this copy of the program \(main has no readable copy\)/);
  assert.equal(r.stdout.trim(), script(repo, '--content', '--own-list', '--base-branch', 'main')
    .stdout.trim());
});

// A train's members (#367: member #303 rode with its own verdict at `changes` and open P1/P2,
// and nothing refused it). The train is known as scripts/fail-first.mjs knows it, by its head
// branch or title, and, for a feature train titled as one feat, by the `| member | what |`
// table of its body; the members are that table's rows. Each member's own verdict at the train
// head must be merge, or the train's verdict names the member under `members:` and judges it.

const TRAIN_BODY = (members) => ['## Members', '', '| member | what |', '|---|---|',
  ...members.map((n) => `| #${n} | chore(x): member ${n} |`), ''].join('\n');

/** The PR JSON the CI step writes (`gh pr view --json title,body,headRefName`), as a file. */
function prJson(t, { title = 'Merge train 2026-11-01: #303, #304', headRefName = 'train/2026-11-01',
  members = [303, 304], body = TRAIN_BODY(members), headRefOid } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oscilla-review-verdict-pr-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'pr.json');
  writeFileSync(file, JSON.stringify({ title, body, headRefName, headRefOid }));
  return file;
}
const trainCheck = (repo, file) => script(repo, '--pr', String(PR), '--base-branch', 'main',
  '--pr-json', file);

/** A member's own verdict: `changes` with an open P1, or `merge`. */
const memberVerdict = (n, v) => verdict({ content: 'b'.repeat(64), pr: n, verdict: v,
  findings: v === 'merge' ? [] : [{ id: 'R-1', severity: 'P1', status: 'open' }] });

/** The train's own verdict for its content, with an optional `members:` block. */
function trainVerdict(digest, members) {
  const text = verdict({ content: digest });
  if (!members) return text;
  return `${text}members:\n${members.map((m) => `  - { ${Object.entries(m)
    .map(([k, v]) => `${k}: ${v}`).join(', ')} }`).join('\n')}\n`;
}

/** main with an engine file; a train branch that changes it and carries member verdicts. */
function train(t, memberFiles) {
  const repo = fixture();
  t.after(() => repo.dispose());
  const files = {};
  for (const [n, v] of Object.entries(memberFiles)) {
    files[`.ai/repo/reviews/${n}.yaml`] = memberVerdict(Number(n), v);
  }
  if (Object.keys(files).length) repo.commit('members\' verdicts', files);
  const digest = content(repo);
  return { repo, digest };
}

test('#367: a train whose member\'s own verdict is changes is refused', (t) => {
  const { repo, digest } = train(t, { 303: 'changes' });
  repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(digest) });
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /member #303: its own verdict is "changes", not merge/);
  assert.match(r.out, /REFUSED: train member #303/);
  assert.match(r.out, /members:/, 'the refusal says how the train\'s verdict judges it');
  // the same through the environment, which is how the CI step hands the PR over
  const env = spawnSync(process.execPath, [SCRIPT, '--repo', repo.dir, '--pr', String(PR),
    '--base-branch', 'main'], { encoding: 'utf8', env: { ...ENV, PR_JSON: prJson(t) } });
  assert.equal(env.status, 1, `${env.stdout}${env.stderr}`);
  assert.match(env.stdout, /REFUSED: train member #303/);
});

test('252 R1: a member after a row without a leading pipe is still judged', (t) => {
  const { repo, digest } = train(t, { 303: 'changes' });
  repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(digest) });
  const body = ['## Members', '', '| member | what |', '|---|---|',
    '#304 | chore(x): member 304', '| #303 | chore(x): member 303 |', ''].join('\n');
  const r = trainCheck(repo, prJson(t, { body }));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /REFUSED: train member #303/);
});

test('#367: the same train passes when its own verdict names and judges that member', (t) => {
  const { repo, digest } = train(t, { 303: 'changes' });
  repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(digest,
    [{ pr: 303, verdict: 'merge', reason: '"R-1 and R-2 fixed in the train at 3a840b66"' }]) });
  assert.equal(content(repo), digest, 'the members block is not guarded content');
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /member #303: its own verdict is "changes"; judged merge by this train's/);
  assert.match(r.out, /accepted: verdict merge by oscilla-25/);
});

test('a train\'s judgement of a member needs verdict merge and a reason, for that member', (t) => {
  const { repo, digest } = train(t, { 303: 'changes' });
  for (const [members, expected] of [
    [[{ pr: 303, verdict: 'changes', reason: 'x' }], /REFUSED: train member #303/],
    [[{ pr: 303, verdict: 'merge' }], /members entry 1: reason .* is missing/],
    [[{ pr: 330, verdict: 'merge', reason: 'x' }], /REFUSED: train member #303/],
  ]) {
    repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(digest, members) });
    const r = trainCheck(repo, prJson(t));
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, expected);
  }
  repo.commit('train verdict', { [VERDICT_FILE]: verdict({ content: digest })
    .concat('members: judged\n') });
  assert.match(trainCheck(repo, prJson(t)).out, /members must be a list/);
});

// R068: the reason given for a member without a verdict of its own is true. In a train that
// changes a guarded path the train's verdict judges it (#682 changed a workflow and was told
// it "changed no guarded path"); in one that changes none, none is needed.
test('R068: a train member with no verdict of its own is judged by the train\'s verdict', (t) => {
  const { repo, digest } = train(t, {});
  repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(digest) });
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  for (const n of [303, 304]) {
    assert.match(r.out, new RegExp(`member #${n}: no verdict of its own; judged by the train's`
      + ' verdict, which covers the 1 guarded path\\(s\\) the train changes'));
  }
  assert.doesNotMatch(r.out, /changed no guarded path/);
});

test('R068: in a train that changes no guarded path a member needs no verdict', (t) => {
  const repo = fixture({ 'README.md': 'changed\n' });
  t.after(() => repo.dispose());
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  for (const n of [303, 304]) {
    assert.match(r.out, new RegExp(`member #${n}: no verdict of its own, and none needed: the`
      + ' train changes no guarded path'));
  }
  assert.match(r.out, /none of the 1 changed path\(s\) is guarded; no verdict needed/);
});

// R068 (review R1 of #690): the reason is the member's own. The train's merge commit names the
// member (`Merge #<n> (<branch>) into train/<date>`, merge-train skill step 6), and what that
// merge changes against its first parent is the member's share of the train's guarded paths.
/** A train of two members merged by name: #303 changes the engine, #304 only the README. */
function namedTrain(t, subject = (n, b) => `Merge #${n} (${b}) into train/2026-11-01`) {
  const repo = gitRepo('oscilla-review-verdict-');
  t.after(() => repo.dispose());
  repo.commit('base', {
    'src/js/audio/audio-engine.js': 'export const gain = 1;\n',
    'README.md': 'fixture\n',
  });
  repo.branch('m303');
  repo.commit('engine', { 'src/js/audio/audio-engine.js': 'export const gain = 0.5;\n' });
  repo.git('checkout', '-q', 'main');
  repo.branch('m304');
  repo.commit('readme', { 'README.md': 'changed\n' });
  repo.git('checkout', '-q', 'main');
  repo.branch('train');
  for (const [n, b] of [[303, 'm303'], [304, 'm304']]) {
    repo.git('merge', '-q', '--no-ff', '-m', subject(n, b), b);
  }
  repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(content(repo)) });
  return repo;
}
const JUDGED_303 = new RegExp('member #303: no verdict of its own; judged by the train\'s'
  + ' verdict: its merge into the train changes 1 guarded path\\(s\\):'
  + ' src/js/audio/audio-engine\\.js');
const NONE_304 = new RegExp('member #304: no verdict of its own, and none needed: its merge'
  + ' into the train changes no guarded path');

test('R068: each member\'s reason is what its own merge into the train changes', (t) => {
  const r = trainCheck(namedTrain(t), prJson(t));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, JUDGED_303);
  assert.match(r.out, NONE_304);
  assert.doesNotMatch(r.out, /member #304: [^\n]*judged by the train's verdict/);
});

test('R068: GitHub\'s "Merge pull request #<n>" subject names the member too', (t) => {
  const repo = namedTrain(t, (n, b) => `Merge pull request #${n} from korczis/${b}`);
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, JUDGED_303);
  assert.match(r.out, NONE_304);
});

test('R068: a member no merge commit names is judged by the train, its share unknown', (t) => {
  const repo = namedTrain(t, (n, b) => `Merge branch '${b}' into train`);
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  for (const n of [303, 304]) {
    assert.match(r.out, new RegExp(`member #${n}: no verdict of its own; judged by the train's`
      + ` verdict, which covers the 1 guarded path\\(s\\) the train changes \\(no merge commit`
      + ` of the train names #${n}, so its own share is not known\\)`));
  }
});

// R068, review R1 of #696: in CI, HEAD is GitHub's merge of the train onto its base (the
// pull_request merge ref, the merge queue's merge); its first parent is the base side, and the
// train's own merges are under its second parent.
/** The named train merged onto main after main moved, as GitHub's merge ref is; detached. */
function mergeRef(t, { subject, queued = false } = {}) {
  const repo = namedTrain(t);
  const tip = repo.git('rev-parse', 'train');
  repo.git('checkout', '-q', 'main');
  const base = repo.commit('main moves', { 'docs/moved.md': 'moved\n' });
  repo.git('checkout', '-q', '--detach');
  if (queued) repo.commit('a pull request queued ahead', { 'docs/queued.md': 'queued\n' });
  repo.git('merge', '-q', '--no-ff', '-m', subject || `Merge ${tip} into ${base}`, tip);
  return { repo, tip };
}

test('R068: on GitHub\'s merge ref each member keeps its own reason (#696 R1)', (t) => {
  const { repo } = mergeRef(t);
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, JUDGED_303);
  assert.match(r.out, NONE_304);
  assert.doesNotMatch(r.out, /its own share is not known/);
});

test('R068: in the merge queue the PR head (headRefOid) or the subject finds the train', (t) => {
  const byOid = mergeRef(t, { subject: 'Merge the queue', queued: true });
  const r = trainCheck(byOid.repo, prJson(t, { headRefOid: byOid.tip }));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, JUDGED_303);
  assert.match(r.out, NONE_304);
  const bySubject = mergeRef(t, { subject: `Merge pull request #${PR} from korczis/train`,
    queued: true });
  const s = trainCheck(bySubject.repo, prJson(t));
  assert.equal(s.status, 0, s.out);
  assert.match(s.out, JUDGED_303);
  assert.match(s.out, NONE_304);
});

// R074 (review R8 of #696): the head is walked as it is when its own merge is the train's, not
// GitHub's: an unnamed merge whose first parent is not in the base (main merged into the train)
// and a merge naming another number (the train's merge of its last member).
test('R074: a train whose head merges main keeps each member\'s own reason', (t) => {
  const repo = namedTrain(t);
  repo.git('checkout', '-q', 'main');
  repo.commit('main moves', { 'docs/moved.md': 'moved\n' });
  repo.git('checkout', '-q', 'train');
  repo.git('merge', '-q', '--no-ff', '-m', "Merge remote-tracking branch 'origin/main' into"
    + ' train/2026-11-01', 'main');
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, JUDGED_303);
  assert.match(r.out, NONE_304);
  assert.doesNotMatch(r.out, /its own share is not known/);
});

test('R074: a train whose head is its merge of a member keeps each member\'s own reason',
  (t) => {
    const repo = gitRepo('oscilla-review-verdict-');
    t.after(() => repo.dispose());
    repo.commit('base', { 'src/js/audio/audio-engine.js': 'export const gain = 1;\n',
      'README.md': 'fixture\n' });
    repo.branch('m303');
    repo.commit('engine', { 'src/js/audio/audio-engine.js': 'export const gain = 0.5;\n' });
    repo.git('checkout', '-q', 'main');
    repo.branch('m304');
    repo.commit('readme', { 'README.md': 'changed\n' });
    repo.git('checkout', '-q', 'main');
    repo.branch('train');
    // the verdict first: the train's guarded content is #303's change, merged after it
    const digest = script(repo, '--content', '--head', 'm303', '--base-branch', 'main')
      .stdout.trim();
    repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(digest) });
    for (const [n, b] of [[303, 'm303'], [304, 'm304']]) {
      repo.git('merge', '-q', '--no-ff', '-m', `Merge #${n} (${b}) into train/2026-11-01`, b);
    }
    const r = trainCheck(repo, prJson(t));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, JUDGED_303);
    assert.match(r.out, NONE_304);
    assert.doesNotMatch(r.out, /its own share is not known/);
  });

// Review R2 of #696: the walk follows the train's first parents, adds up a member merged more
// than once, and keeps only members.
test('R068: a merge inside a member\'s branch is not the member\'s merge into the train',
  (t) => {
    const repo = gitRepo('oscilla-review-verdict-');
    t.after(() => repo.dispose());
    repo.commit('base', { 'src/js/audio/audio-engine.js': 'export const gain = 1;\n',
      'README.md': 'fixture\n' });
    repo.branch('m303');
    repo.commit('engine', { 'src/js/audio/audio-engine.js': 'export const gain = 0.5;\n' });
    repo.git('checkout', '-q', 'main');
    repo.branch('m304');
    repo.commit('readme', { 'README.md': 'changed\n' });
    // #304 took #303's branch in; its own merge into the train, after #303's, brings none of it
    repo.git('merge', '-q', '--no-ff', '-m', 'Merge #304 (m303) into m304', 'm303');
    repo.git('checkout', '-q', 'main');
    repo.branch('train');
    for (const [n, b] of [[303, 'm303'], [304, 'm304']]) {
      repo.git('merge', '-q', '--no-ff', '-m', `Merge #${n} (${b}) into train/2026-11-01`, b);
    }
    repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(content(repo)) });
    const r = trainCheck(repo, prJson(t));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, JUDGED_303);
    assert.match(r.out, NONE_304);
  });

/** A train that merges #303 twice and a non-member #999; the base and head commits. */
function twiceAndStranger(t) {
  const repo = gitRepo('oscilla-review-verdict-');
  t.after(() => repo.dispose());
  const base = repo.commit('base', { 'src/js/audio/audio-engine.js': 'export const gain = 1;\n',
    'README.md': 'fixture\n' });
  repo.branch('m999');
  repo.commit('stranger', { 'src/js/audio/wav.js': 'export const bits = 16;\n' });
  repo.git('checkout', '-q', 'main');
  repo.branch('m303');
  repo.commit('engine', { 'src/js/audio/audio-engine.js': 'export const gain = 0.5;\n' });
  repo.git('checkout', '-q', 'main');
  repo.branch('train');
  const merge = (n, b) => repo.git('merge', '-q', '--no-ff', '-m',
    `Merge #${n} (${b}) into train/2026-11-01`, b);
  merge(303, 'm303');
  merge(999, 'm999');
  repo.git('checkout', '-q', 'm303');
  repo.commit('scheduler', { 'src/js/audio/scheduler.js': 'export const ahead = 0.1;\n' });
  repo.git('checkout', '-q', 'train');
  merge(303, 'm303');
  return { repo, base, head: repo.git('rev-parse', 'HEAD') };
}

test('R068: a member merged twice keeps what both of its merges brought', (t) => {
  const { repo } = twiceAndStranger(t);
  repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(content(repo)) });
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, new RegExp('member #303: no verdict of its own; judged by the train\'s'
    + ' verdict: its merge into the train changes 2 guarded path\\(s\\):'
    + ' src/js/audio/audio-engine\\.js, src/js/audio/scheduler\\.js'));
});

test('R068: a merge naming a number that is no member is not counted', (t) => {
  const { repo, base, head } = twiceAndStranger(t);
  const guarded = ['src/js/audio/audio-engine.js', 'src/js/audio/scheduler.js',
    'src/js/audio/wav.js'];
  const map = memberGuardedPaths(repo.dir, base, head, [303, 304], guarded);
  assert.deepEqual([...map.keys()], [303]);
  assert.deepEqual(map.get(303), ['src/js/audio/audio-engine.js', 'src/js/audio/scheduler.js']);
});

test('a train whose members\' own verdicts are all merge passes', (t) => {
  const { repo, digest } = train(t, { 303: 'merge', 304: 'merge' });
  repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(digest) });
  const r = trainCheck(repo, prJson(t));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /member #303: its own verdict is merge/);
  assert.match(r.out, /member #304: its own verdict is merge/);
});

test('a feature train titled as one feat is judged by its member table too', (t) => {
  const { repo, digest } = train(t, { 303: 'changes' });
  repo.commit('train verdict', { [VERDICT_FILE]: trainVerdict(digest) });
  const feature = prJson(t, { title: 'feat(instrument): feature train 2026-10-31',
    headRefName: 'feat/train-2026-10-31-features' });
  const r = trainCheck(repo, feature);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /REFUSED: train member #303/);
  // a pull request with no member table is no train: other PRs' verdicts are not its concern
  const plain = prJson(t, { title: 'fix(audio): x', headRefName: 'fix/x', body: 'see #303' });
  assert.equal(trainCheck(repo, plain).status, 0);
});

test('R075: a copy base-rule.sh runs judges with its own list, whatever --base-branch says',
  (t) => {
    const { repo, head } = guardingHead(t);
    // run directly, the copy at the head reads main's list (R074) ...
    assert.deepEqual(judgingList(repo.dir, { baseBranch: 'main' }).guarded,
      guardedOf(repo.git('show', 'main:scripts/review-verdict.mjs')));
    // ... and told it runs as a ref's copy, it is that copy: its own list, named on stderr
    const as = judgingList(repo.dir, { baseBranch: 'main', runsAs: 'origin/main (0123456789ab)' });
    assert.deepEqual(as.guarded, GUARDED);
    assert.equal(as.ref, null);
    assert.match(as.note, /guarded list of origin\/main \(0123456789ab\)'s scripts\/review-/);
    assert.match(as.note, /the copy that runs \(\.github\/scripts\/base-rule\.sh\)/);
    // --own-list still says so when both are given
    assert.match(judgingList(repo.dir, { baseBranch: 'main', runsAs: 'x', ownList: true }).note,
      /this copy of the program \(--own-list\)/);
    // the CLI reads the variable: the head copy, said to run as main's from the directory
    // base-rule.sh extracted (here the fixture's, R077), judges with its own list
    // (docs/limits.md guarded too), not main's
    const r = spawnSync(process.execPath, [head, '--repo', repo.dir, '--content', '--list',
      '--base-branch', 'main'], { encoding: 'utf8',
      env: { ...ENV, REVIEW_VERDICT_RUNS_AS: 'main (fixture)',
        REVIEW_VERDICT_BASE_COPY: repo.dir } });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.split('\n').filter((l) => l.startsWith('  ')),
      ['  docs/limits.md', `  ${ENGINE}`]);
    assert.match(r.stderr, /guarded list of main \(fixture\)'s scripts\/review-verdict\.mjs/);
  });

test('R077: REVIEW_VERDICT_RUNS_AS counts only for a copy base-rule.sh extracted (#705 F5)',
  (t) => {
    const { repo, head } = guardingHead(t);
    const self = head;
    // the pure rule: no name, the name with its extraction directory, without it, outside it
    assert.deepEqual(runsAsOf({}, self), { runsAs: '', note: null });
    assert.deepEqual(runsAsOf({ REVIEW_VERDICT_RUNS_AS: 'main (x)',
      REVIEW_VERDICT_BASE_COPY: repo.dir }, self), { runsAs: 'main (x)', note: null });
    const bare = runsAsOf({ REVIEW_VERDICT_RUNS_AS: 'main (x)' }, self);
    assert.equal(bare.runsAs, '');
    assert.match(bare.note, /REVIEW_VERDICT_RUNS_AS \(main \(x\)\) ignored: this copy/);
    const elsewhere = runsAsOf({ REVIEW_VERDICT_RUNS_AS: 'main (x)',
      REVIEW_VERDICT_BASE_COPY: path.join(repo.dir, 'docs') }, self);
    assert.equal(elsewhere.runsAs, '');
    assert.match(elsewhere.note, /is not one \.github\/scripts\/base-rule\.sh extracted/);
    // a directory whose name only starts like the copy's path is not its parent
    assert.equal(runsAsOf({ REVIEW_VERDICT_RUNS_AS: 'x',
      REVIEW_VERDICT_BASE_COPY: path.join(repo.dir, 'scr') }, self).runsAs, '');
    // the CLI: the name exported in a plain shell leaves the digest --content prints as it is
    // without it (main's list judges), and stderr says the name was ignored
    const content = (env) => spawnSync(process.execPath, [head, '--repo', repo.dir, '--content',
      '--list', '--base-branch', 'main'], { encoding: 'utf8', env: { ...ENV, ...env } });
    const plain = content({});
    const shell = content({ REVIEW_VERDICT_RUNS_AS: 'main (exported in a shell)' });
    assert.equal(shell.status, 0, shell.stderr);
    assert.equal(shell.stdout, plain.stdout);
    assert.deepEqual(shell.stdout.split('\n').filter((l) => l.startsWith('  ')), [`  ${ENGINE}`]);
    assert.match(shell.stderr,
      /REVIEW_VERDICT_RUNS_AS \(main \(exported in a shell\)\) ignored/);
    assert.match(shell.stderr,
      /guarded list of main:scripts\/review-verdict\.mjs, the copy CI runs/);
  });
