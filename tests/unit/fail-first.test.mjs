// project.fail-first: scripts/fail-first.mjs on fixture repositories. Each fixture is a `main`
// commit and a PR branch; the script is run as CI runs it (a process, a title, a body) and
// judged by its exit status and what it prints.
//   node --test tests/unit/fail-first.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitRepo } from './fixtures/git-repo.mjs';
import { trainMembers, waiver } from '../../scripts/fail-first.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'fail-first.mjs');

const ENV = { ...process.env };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete ENV[k];

const VALUE_TEST = (expected) => `import test from 'node:test';
import assert from 'node:assert/strict';
import { value } from '../../src/value.mjs';
test('value is ${expected}', () => assert.equal(value(), ${expected}));
`;

/** main: src/value.mjs returns 1 and its test says so. Returns the repository on a PR branch. */
function fixture() {
  const repo = gitRepo('oscilla-fail-first-');
  repo.commit('base', {
    'src/value.mjs': 'export const value = () => 1;\n',
    'tests/unit/value.test.mjs': VALUE_TEST(1),
    'README.md': 'fixture\n',
  });
  repo.branch('pr');
  return repo;
}

function run(repo, title, body, headRefName) {
  const pr = path.join(repo.dir, '..', `${path.basename(repo.dir)}.pr.json`);
  writeFileSync(pr, JSON.stringify({ title, body: body ?? '', headRefName }));
  const r = spawnSync(process.execPath, [SCRIPT, '--repo', repo.dir, '--pr-json', pr,
    '--base-branch', 'main'], { encoding: 'utf8', env: ENV });
  spawnSync('rm', ['-f', pr]);
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

test('a fix whose new test also passes on the merge base is refused', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('fix', {
    'src/value.mjs': 'export const value = () => 1; // tidied\n',
    'tests/unit/tidy.test.mjs': VALUE_TEST(1),
  });
  const r = run(repo, 'fix(x): tidy the value');
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /tests\/unit\/tidy\.test\.mjs: passes without the change - not evidence/);
  assert.match(r.out, /none of the 1 added or changed unit test file\(s\) fails on the/);
});

test('a fix whose changed test fails on the merge base passes, and the kind is printed', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('fix', {
    'src/value.mjs': 'export const value = () => 2;\n',
    'tests/unit/value.test.mjs': VALUE_TEST(2),
  });
  const r = run(repo, 'fix(x): the value is 2');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /value\.test\.mjs: fails without the change \(assertion\), passes with it/);
  assert.match(r.out, /not ok: value is 2/);
  assert.match(r.out, /proven by 1 of 1 file\(s\)/);
});

test('one proving file is enough, and the others are listed as not evidence', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('feat', {
    'src/value.mjs': 'export const value = () => 2;\n',
    'tests/unit/value.test.mjs': VALUE_TEST(2),
    'tests/unit/always.test.mjs': "import test from 'node:test';\ntest('always', () => {});\n",
  });
  const r = run(repo, 'feat(x)!: the value is 2');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /always\.test\.mjs: passes without the change - not evidence/);
  assert.match(r.out, /proven by 1 of 2 file\(s\)/);
});

test('the waiver passes a PR that proves nothing, and its reason is printed', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('fix', { 'tests/unit/tidy.test.mjs': VALUE_TEST(1) });
  const title = 'fix(x): tidy the value';
  assert.equal(run(repo, title).status, 1, 'refused without the waiver');
  const r = run(repo, title, 'Summary.\n\nfail-first: n/a docs-only\n\nMore text.');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^fail-first: n\/a docs-only$/m);
  const bare = run(repo, title, 'fail-first: n/a\n');
  assert.equal(bare.status, 1, 'a waiver without a reason is not one');
  assert.match(bare.out, /a waiver needs one/);
});

test('a test that fails once with the change and passes on the retry is still evidence', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  const marker = path.join(repo.dir, '..', `${path.basename(repo.dir)}.flaked`);
  t.after(() => spawnSync('rm', ['-f', marker]));
  // fails the first time it runs against the changed source, then passes: a load-sensitive test
  repo.commit('fix', {
    'src/value.mjs': 'export const value = () => 2;\n',
    'tests/unit/value.test.mjs': `import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { value } from '../../src/value.mjs';
test('value is 2', () => {
  assert.equal(value(), 2);
  const marker = ${JSON.stringify(marker)};
  if (!existsSync(marker)) { writeFileSync(marker, ''); assert.fail('flaked'); }
});
`,
  });
  const r = run(repo, 'fix(x): the value is 2');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /failed with the change \(assertion\); running it once more/);
  assert.match(r.out, /value\.test\.mjs: fails without the change \(assertion\), passes with it/);
});

test('a title that is not feat or fix has nothing to prove', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  for (const title of ['docs(x): say more', 'chore(release): v1.2.3', 'refactor: move',
    'feature: not a conventional type', 'fixes the thing']) {
    const r = run(repo, title);
    assert.equal(r.status, 0, `${title}: ${r.out}`);
    assert.match(r.out, /not a feat or fix PR; nothing to prove/);
  }
});

test('a feat or fix that adds or changes no unit test is refused', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('fix', { 'src/value.mjs': 'export const value = () => 2;\n' });
  const r = run(repo, 'fix: the value is 2');
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /adds or changes no tests\/unit\/\*\*\/\*\.test\.mjs file/);
});

test('a test of a module the merge base does not have counts, named as module-not-found', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('feat', {
    'src/extra.mjs': 'export const extra = () => 3;\n',
    'tests/unit/extra.test.mjs': `import test from 'node:test';
import assert from 'node:assert/strict';
import { extra } from '../../src/extra.mjs';
test('extra is 3', () => assert.equal(extra(), 3));
`,
  });
  const r = run(repo, 'feat(x): extra');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /extra\.test\.mjs: fails without the change \(module-not-found\)/);
  assert.match(r.out, /failure kind\(s\)\s+without the change: module-not-found/);
});

test('a test that fails with the change too is not evidence', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('fix', {
    'src/value.mjs': 'export const value = () => 2;\n',
    'tests/unit/value.test.mjs': VALUE_TEST(3),
  });
  const r = run(repo, 'fix(x): the value is 2');
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /value\.test\.mjs: FAILS WITH THE CHANGE TOO \(assertion\) - not evidence/);
  assert.match(r.out, /failed with the change \(assertion\); running it once more/);
});

test('the change is everything outside tests/: a script test fails on the base script', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('base script', { 'scripts/tool.mjs': 'export const tool = () => "old";\n' });
  repo.git('checkout', '-q', 'main');
  repo.git('merge', '-q', '--ff-only', 'pr');
  repo.git('checkout', '-q', 'pr');
  repo.commit('fix', {
    'scripts/tool.mjs': 'export const tool = () => "new";\n',
    'tests/unit/tool.test.mjs': `import test from 'node:test';
import assert from 'node:assert/strict';
import { tool } from '../../scripts/tool.mjs';
test('tool is new', () => assert.equal(tool(), 'new'));
`,
  });
  const r = run(repo, 'fix(scripts): the tool is new');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /tool\.test\.mjs: fails without the change \(assertion\), passes with it/);
});

test('a title that reads as feat or fix is one, in any case and spacing', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('fix', {
    'src/value.mjs': 'export const value = () => 1; // tidied\n',
    'tests/unit/tidy.test.mjs': VALUE_TEST(1),
  });
  for (const title of ['Fix(x): add', 'fix (x): add', '[WIP] fix(x): add', 'FEAT!: add',
    ' feat(x) : add', '[draft][wip] Feat: add', 'fix(x)!: add']) {
    const r = run(repo, title);
    assert.equal(r.status, 1, `${title}: ${r.out}`);
    assert.match(r.out, /passes without the change - not evidence/);
  }
});

test('a waiver is a line of the body\'s own prose, its reason not the placeholder', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('fix', { 'tests/unit/tidy.test.mjs': VALUE_TEST(1) });
  const title = 'fix(x): tidy the value';
  const refused = {
    'the placeholder of the advice': '- fail-first: n/a <reason>\n',
    'punctuation for a reason': 'fail-first: n/a ...\n',
    'a fenced code block': 'Output:\n\n```\nfail-first: n/a docs-only\n```\n',
    'an indented, tagged fence': 'Output:\n\n  ```text\n  fail-first: n/a docs-only\n  ```\n\nEnd.',
    'a tilde fence left open': '~~~\nfail-first: n/a docs-only\n',
    'a blockquote': '> fail-first: n/a docs-only\n',
    'an HTML comment': '<!--\nfail-first: n/a docs-only\n-->\n',
    'the middle of a sentence': 'We could say fail-first: n/a docs-only here.\n',
  };
  for (const [what, body] of Object.entries(refused)) {
    const r = run(repo, title, body);
    assert.equal(r.status, 1, `${what}: ${r.out}`);
    assert.doesNotMatch(r.out, /waived by the PR body/, what);
  }
  assert.match(run(repo, title, '- fail-first: n/a <reason>\n').out, /a waiver needs one/);
  const accepted = [
    '- fail-first: n/a only a browser suite can observe it\n',
    '```\nnpm test\n```\n\nFail-First: N/A docs-only\n',
    '* fail-first: n/a <css only> no unit test reaches the stylesheet\r\n',
  ];
  for (const body of accepted) {
    const r = run(repo, title, body);
    assert.equal(r.status, 0, `${JSON.stringify(body)}: ${r.out}`);
    assert.match(r.out, /waived by the PR body/);
  }
  assert.equal(waiver('fail-first: n/a <reason>').reason, '');
  assert.equal(waiver('fail-first: n/a x').reason, 'x');
  assert.equal(waiver('```\nfail-first: n/a x\n```'), null);
});

test('a test that asks git for the tracked files can be evidence', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('feat', {
    'src/extra.mjs': 'export const extra = () => 3;\n',
    'tests/unit/tracked.test.mjs': `import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
test('extra is tracked', () => {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\\n');
  assert.ok(files.includes('README.md'));
  assert.ok(files.includes('src/extra.mjs'), 'src/extra.mjs is tracked');
  const others = execFileSync('git', ['ls-files', '--others', '--exclude-standard'],
    { encoding: 'utf8' });
  assert.equal(others, '', 'nothing untracked, the linked node_modules included');
});
`,
  });
  // the fixture has dependencies, as the repository does: both trees get them linked in
  mkdirSync(path.join(repo.dir, 'node_modules'));
  const r = run(repo, 'feat(x): extra');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /tracked\.test\.mjs: fails without the change \(assertion\), passes with it/);
});

test('a unit test file with a non-ASCII name is seen', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('fix', {
    'src/value.mjs': 'export const value = () => 2;\n',
    'tests/unit/value.test.mjs': VALUE_TEST(1),
    'tests/unit/výstup.test.mjs': VALUE_TEST(2),
  });
  repo.git('rm', '-q', 'tests/unit/value.test.mjs');
  repo.commit('drop the old test', {});
  const r = run(repo, 'fix(x): the value is 2');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /výstup\.test\.mjs: fails without the change \(assertion\)/);
});

// A train (.ai/repo/skills/merge-train/SKILL.md) lands several member pull requests in one merge
// commit. Its own title is `Merge train <date>: ...` or `train(...)`, and its branch `train/...`,
// which no type check matches, so without this a feat or fix member would land with nothing
// proven. The body's `| member | what |` table names each
// member with its pull request title; a feat or fix member is refused, and so is a train that
// does not say what its members are. A waiver line in the train's body does not count.
const TRAIN_BODY = (rows) => ['A train.', '', '| member | what |', '|---|---|', ...rows, '',
  'fail-first: n/a (train of chore/docs members)', ''].join('\n');

test('a train with only chore and docs members passes, and names its members', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  const r = run(repo, 'train(2026-10-28): #243, #244 in one CI run', TRAIN_BODY([
    '| #243 | chore(release): record v1.2.3 |',
    '| #244 | docs(pack): usage comments name the checkout |',
  ]));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /fail-first: train member #243: chore\(release\): record v1\.2\.3/);
  assert.match(r.out, /fail-first: train of 2 member\(s\), none feat or fix; nothing to prove/);
});

test('a train with a feat or fix member is refused, whatever the train body waives', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('feat', {
    'src/value.mjs': 'export const value = () => 1; // tidied\n',
    'tests/unit/tidy.test.mjs': VALUE_TEST(1),
  });
  for (const title of ['train(2026-10-28): #1, #2', 'Train: two members', '[WIP] train (x) : y']) {
    const r = run(repo, title, TRAIN_BODY([
      '| #1 | docs(x): say more |',
      '| #2 | feat(y): a new control |',
    ]));
    assert.equal(r.status, 1, `${title}: ${r.out}`);
    assert.match(r.out, /train member #2 is feat\(y\): a new control/);
    assert.match(r.out, /a feat or fix lands as its own pull request/);
  }
});

test('a train without a member table, or with a row that names no type, is refused', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  const none = run(repo, 'train(2026-10-28): #1', 'Two members.\n\nfail-first: n/a train\n');
  assert.equal(none.status, 1, none.out);
  assert.match(none.out, /no `\| member \| what \|` table/);
  const quoted = run(repo, 'train(x): #1', '```\n| member | what |\n|---|---|\n'
    + '| #1 | docs(x): y |\n```\n');
  assert.equal(quoted.status, 1, quoted.out);
  assert.match(quoted.out, /no `\| member \| what \|` table/);
  const empty = run(repo, 'train(x): #1', TRAIN_BODY([]));
  assert.equal(empty.status, 1, empty.out);
  assert.match(empty.out, /the member table lists no member/);
  const untyped = run(repo, 'train(x): #1', TRAIN_BODY(['| #1 | a new control |']));
  assert.equal(untyped.status, 1, untyped.out);
  assert.match(untyped.out, /train member #1 does not start with its pull request title/);
  const unnumbered = run(repo, 'train(x): #1', TRAIN_BODY(['| one | docs(x): y |']));
  assert.equal(unnumbered.status, 1, unnumbered.out);
  assert.match(unnumbered.out, /train member "one" is not a pull request number/);
});

test('a train is known by the skill\'s own title and by its train/ branch', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  const feat = TRAIN_BODY(['| #1 | docs(x): say more |', '| #2 | feat(y): a new control |']);
  const skill = run(repo, 'Merge train 2026-10-17: #1, #2', feat);
  assert.equal(skill.status, 1, skill.out);
  assert.match(skill.out, /a train \(title\), judged by its members/);
  assert.match(skill.out, /train member #2 is feat\(y\): a new control/);
  const branch = run(repo, 'chore(train): land #1 and #2', feat, 'train/x');
  assert.equal(branch.status, 1, branch.out);
  assert.match(branch.out, /a train \(branch train\/x\), judged by its members/);
  assert.match(branch.out, /train member #2 is feat\(y\): a new control/);
  const bare = run(repo, 'chore: land #1', 'One member.\n', 'train/x');
  assert.equal(bare.status, 1, bare.out);
  assert.match(bare.out, /no `\| member \| what \|` table/);
  const clean = run(repo, 'chore(train): land #1', TRAIN_BODY(['| #1 | docs(x): say more |']),
    'train/x');
  assert.equal(clean.status, 0, clean.out);
  // The same chore title on another branch is not a train and has nothing to prove.
  const plain = run(repo, 'chore(train): land #1', 'Nothing.\n', 'chore/x');
  assert.equal(plain.status, 0, plain.out);
  assert.match(plain.out, /not a feat or fix PR; nothing to prove/);
});

test('a feat or fix title is judged as one on a train/ branch, not by its member table', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  const docsOnly = ['| member | what |', '|---|---|', '| #1 | docs(x): a |', ''].join('\n');
  for (const title of ['feat(midi): V501 MIDI input', 'fix: the value']) {
    const r = run(repo, title, docsOnly, 'train/x');
    assert.equal(r.status, 1, `${title}: ${r.out}`);
    assert.match(r.out, /a feat or fix title on the train branch train\/x is judged as a feat/);
    assert.doesNotMatch(r.out, /judged by its members|train of 1 member/);
    assert.match(r.out, /adds or changes no tests\/unit\/\*\*\/\*\.test\.mjs file/);
  }
});

test('a train title is known with a suffix, a hyphen, a plural or no colon', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  const feat = TRAIN_BODY(['| #1 | docs(x): say more |', '| #2 | feat(y): a new control |']);
  for (const title of ['Merge train 2026-10-17 (night): #1, #2', 'Merge train #1, #2: two',
    'Merge-train 2026-10-17: #1, #2', 'Merge trains 2026-10-17 and 2026-10-18',
    'merge train 2026-10-17 \u2014 #1']) {
    const r = run(repo, title, feat, 'chore/x');
    assert.equal(r.status, 1, `${title}: ${r.out}`);
    assert.match(r.out, /a train \(title\), judged by its members/, title);
    assert.match(r.out, /train member #2 is feat\(y\): a new control/, title);
  }
  // A word that only starts with "train" is not a train.
  const plain = run(repo, 'Training notes: more', 'Nothing.\n', 'chore/x');
  assert.equal(plain.status, 0, plain.out);
  assert.match(plain.out, /not a feat or fix PR; nothing to prove/);
});

test('a train member needs a conventional type, and every member table is read', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  for (const what of ['feature(y): a control', 'fixes: the value', 'wip: later']) {
    const r = run(repo, 'train(x): #1', TRAIN_BODY([`| #1 | ${what} |`]));
    assert.equal(r.status, 1, `${what}: ${r.out}`);
    assert.match(r.out, /train member #1 does not start with its pull request title/, what);
  }
  const two = ['| member | what |', '|---|---|', '| #1 | docs(x): a \\| b |', '',
    'Folded in later:', '', '| member | what |', '|---|---|', '| #2 | fix(y): the value |', '']
    .join('\n');
  const r = run(repo, 'train(x): #1, #2', two);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /train member #1: docs\(x\): a \| b/);
  assert.match(r.out, /train member #2 is fix\(y\): the value/);
});

// 252 R1 (reproduced by oscilla-c3): the member table ended at the first line without a leading
// pipe, which GFM renders as a row of the same table, so that row and every later one went
// unjudged here and in review-verdict's per-member check. The table is now read as GFM renders
// it: to a blank line or the start of another block, every line before that a row.
test('252 R1: a row without a leading pipe, and every row after it, is judged', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  const r = run(repo, 'train(x): #1, #2, #3', TRAIN_BODY([
    '| #1 | docs(x): say more |',
    '#2 | feat(y): a new control',
    '| #3 | fix(z): the value |',
  ]));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /train member #2 is feat\(y\): a new control/);
  assert.match(r.out, /train member #3 is fix\(z\): the value/);
  // a line with no pipe at all is a row of one cell, refused as no pull request number
  const bare = run(repo, 'train(x): #1, #2', TRAIN_BODY(['| #1 | docs(x): y |',
    '#2 feat(y): a new control']));
  assert.equal(bare.status, 1, bare.out);
  assert.match(bare.out, /train member "#2 feat\(y\): a new control" is not a pull request number/);
});

test('252 R1: the member table is read as GFM renders it, and ends where GFM ends it', () => {
  const rows = (lines) => (trainMembers(lines.join('\n')) || []).map((r) => r.member);
  // the header and the delimiter without their outer pipes, aligned delimiters
  assert.deepEqual(rows(['member | what', ':--- | ---:', '#1 | docs: a', '| #2 | chore: b |']),
    ['#1', '#2']);
  // a blank line, a heading, a list item, a rule or HTML ends it; what follows is not a row
  for (const end of ['', '## Next', '- a note', '1. a note', '***', '<details>']) {
    assert.deepEqual(rows(['| member | what |', '|---|---|', '| #1 | docs: a |', end,
      '| #9 | chore: later |']), ['#1'], JSON.stringify(end));
  }
  // prose straight after the rows is a row of the table, as GFM renders it
  assert.deepEqual(rows(['| member | what |', '|---|---|', '| #1 | docs: a |',
    'Folded in later.']), ['#1', 'Folded in later.']);
  // a pipe escaped in a cell stays in the cell; a header of other cells is no member table
  assert.deepEqual(trainMembers('| member | what |\n|---|---|\n#1 | docs: a \\| b\n'),
    [{ member: '#1', what: 'docs: a | b' }]);
  assert.equal(trainMembers('| member | what | when |\n|---|---|---|\n| #1 | docs: a | x |\n'),
    null);
});

// E063 (252 R4 to R7): four mutants of scripts/fail-first.mjs survived this file on main
// b8bfd3b6. Each case below fails when its mutant alone is applied.

test('252 R4: only a branch that starts with train/ makes a train', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  // A branch that merely contains train/ is not a train: a chore on it has nothing to prove,
  // where the unanchored /train\// would judge it by a member table it does not have.
  for (const branch of ['chore/train/x', 'docs/merge-train/notes', 'x-train/y']) {
    const r = run(repo, 'chore: land #1', 'One member.\n', branch);
    assert.equal(r.status, 0, `${branch}: ${r.out}`);
    assert.match(r.out, /not a feat or fix PR; nothing to prove/, branch);
    assert.doesNotMatch(r.out, /judged by its members/, branch);
  }
});

test('252 R5: --head-branch names the head branch as --pr-json\'s headRefName does', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  const cli = (body, branch) => {
    const file = path.join(repo.dir, '..', `${path.basename(repo.dir)}.body.md`);
    writeFileSync(file, body);
    const r = spawnSync(process.execPath, [SCRIPT, '--repo', repo.dir, '--title',
      'chore(train): land #1', '--body-file', file, '--head-branch', branch,
      '--base-branch', 'main'], { encoding: 'utf8', env: ENV });
    spawnSync('rm', ['-f', file]);
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const clean = cli(TRAIN_BODY(['| #1 | docs(x): say more |']), 'train/x');
  assert.equal(clean.status, 0, clean.out);
  assert.match(clean.out, /PR head branch: train\/x/);
  assert.match(clean.out, /a train \(branch train\/x\), judged by its members/);
  const feat = cli(TRAIN_BODY(['| #1 | feat(y): a new control |']), 'train/x');
  assert.equal(feat.status, 1, feat.out);
  assert.match(feat.out, /train member #1 is feat\(y\): a new control/);
});

test('252 R6: a member cell is a pull request number and nothing else', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  for (const member of ['see #1', '#1a', '#1 #2', 'PR #12']) {
    const r = run(repo, 'train(x): #1', TRAIN_BODY([`| ${member} | docs(x): say more |`]));
    assert.equal(r.status, 1, `${member}: ${r.out}`);
    assert.match(r.out, new RegExp(`train member ${JSON.stringify(member)} is not a pull request`
      + ' number'), member);
  }
});

test('252 R7: a member title behind bracketed tags still reads as its conventional type', (t) => {
  const repo = fixture();
  t.after(() => repo.dispose());
  repo.commit('docs', { 'README.md': 'fixture, documented\n' });
  for (const what of ['[WIP] docs(x): say more', '[skip ci] [x] chore: tidy']) {
    const r = run(repo, 'train(x): #1', TRAIN_BODY([`| #1 | ${what} |`]));
    assert.equal(r.status, 0, `${what}: ${r.out}`);
    assert.match(r.out, /train of 1 member\(s\), none feat or fix; nothing to prove/, what);
  }
  // behind the same tags a feat member is still refused as one
  const feat = run(repo, 'train(x): #1', TRAIN_BODY(['| #1 | [WIP] feat(y): a control |']));
  assert.equal(feat.status, 1, feat.out);
  assert.match(feat.out, /train member #1 is \[WIP\] feat\(y\): a control/);
});
