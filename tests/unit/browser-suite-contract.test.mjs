// Rule project.suite-harness: every browser suite runs through tests/browser/lib/suite.cjs and
// never passes vacuously.
//
// Static half: each entry suite under tests/browser opens its run through the harness, takes
// playwright from it, tallies or reports its legs, and parses no selection of its own.
// Behavioural half: the harness refuses an empty or unknown selection with exit 2, fails a leg
// or a browser that ran 0 checks, refuses an engine outside the selection or before the load
// gate, fails a selected browser whose own engine never started, fails an undeclared skip
// under CI, and holds a start on a loaded machine (bounded, and never under CI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const suite = require('../browser/lib/suite.cjs');
const { mask } = require('../browser/lib/timing-scan.cjs');
const SUITE_LIB = path.join(ROOT, 'tests', 'browser', 'lib', 'suite.cjs');
const README = readFileSync(path.join(ROOT, 'tests', 'README.md'), 'utf8');

const ENTRIES = readdirSync(path.join(ROOT, 'tests', 'browser'))
  .filter((f) => f.endsWith('.cjs')).sort();
const read = (f) => readFileSync(path.join(ROOT, 'tests', 'browser', f), 'utf8');

// A suite that does not go through the harness yet, with the reason. The entry must be removed
// with the migration: a pending suite that conforms fails the test below.
const PENDING = {};

/** What keeps `source` (one entry suite, named `file`) out of the contract; [] when it is in. */
function contractProblems(file, source) {
  const { code } = mask(source);
  const name = file.replace(/\.cjs$/, '');
  const problems = [];
  const literal = (re) => [...code.matchAll(re)].map((m) => source.slice(m.index,
    m.index + m[0].length));
  if (!literal(/\brequire\s*\(\s*(['"])\s*\1\s*\)/g).some((r) => /\.\/lib\/suite\.cjs/.test(r))) {
    problems.push("does not require './lib/suite.cjs'");
  }
  const opened = literal(/\bsuite\s*\.\s*open\s*\(\s*\{\s*name\s*:\s*(['"])\s*\1/g);
  if (!opened.some((o) => new RegExp(`['"]${name}['"]$`).test(o))) {
    problems.push(`does not open its run with suite.open({ name: '${name}', ... })`);
  }
  if (!/\bawait\s+[\w$.]+\s*\.\s*ready\s*\(/.test(code)) {
    problems.push('never awaits the load gate (await RUN.ready())');
  }
  if (!/\.\s*(?:tally|reportLeg)\s*\(/.test(code)) {
    problems.push('never tallies a check or reports a leg (RUN.tally / RUN.reportLeg)');
  }
  // The variable by any spelling: process.env.X, process.env['X'], a destructured X.
  if (/\bOSC_(?:BROWSERS|ORIGINS)\b/.test(code)
    || literal(/(['"`])\s*\1/g).some((t) => /^.OSC_(?:BROWSERS|ORIGINS).$/.test(t))) {
    problems.push('reads OSC_BROWSERS / OSC_ORIGINS itself instead of through the harness');
  }
  if (literal(/\brequire\s*\(\s*(['"])\s*\1\s*\)/g).some((r) => /['"]playwright/.test(r))) {
    problems.push("requires 'playwright' directly instead of RUN.playwright");
  }
  // An engine picked by a comparison with a default branch, named outright, destructured, or
  // indexed by anything but a name, runs under another browser's label when the selection is
  // something else. The harness refuses such a launch at run time whatever its spelling; this
  // is the same refusal before a browser job has to find it.
  const modules = ['playwright', 'pw'];
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*[\w$.]*\.\s*playwright\b/g)) {
    modules.push(m[1]);
  }
  const mod = `(?:${[...new Set(modules)].join('|')})`;
  const ENGINE = String.raw`(?:chromium|firefox|webkit)`;
  const indexes = [...code.matchAll(new RegExp(String.raw`\b${mod}\s*\[([^\]]*)\]`, 'g'))];
  if (new RegExp(String.raw`===\s*(['"])\s*\1\s*\?[^;:]*:\s*[\w.]*\b${ENGINE}\b`).test(code)
    || new RegExp(String.raw`\b${mod}\s*\.\s*${ENGINE}\b`).test(code)
    || new RegExp(String.raw`\{[^{}]*\b${ENGINE}\b[^{}]*\}\s*=\s*[\w$.]*\b${mod}\b`).test(code)
    || indexes.some((m) => !/^\s*[\w$.]+\s*$/.test(m[1]))) {
    problems.push('names a browser engine outright (a default engine); index RUN.playwright '
      + 'by the selected name');
  }
  return problems;
}

// ------------------------------------------------------------------------------- static
test('every entry suite under tests/browser runs through the harness', () => {
  assert.ok(ENTRIES.length >= 20, `the entry suites are read (${ENTRIES.length})`);
  for (const file of ENTRIES) {
    const problems = contractProblems(file, read(file));
    if (PENDING[file]) {
      assert.ok(PENDING[file].length > 40, `${file}: the pending entry says why`);
      assert.notDeepEqual(problems, [],
        `${file} conforms now; remove it from PENDING in this test`);
    } else {
      assert.deepEqual(problems, [],
        `${suite.RULE}: tests/browser/${file}:\n  ${problems.join('\n  ')}`);
    }
  }
  for (const file of Object.keys(PENDING)) {
    assert.ok(ENTRIES.includes(file), `${file} is pending but does not exist`);
  }
  assert.deepEqual(Object.keys(PENDING), [], 'the pending list only shrinks');
});

// Entry suites that test:release does not run, with the reason. Only shrinks: a suite that
// test:release runs now, or one that no longer exists, fails the test below.
const NOT_IN_RELEASE = {
  'live-smoke.cjs': 'post-deploy smoke of the public site, run by pages.yml (npm run test:live)',
  'perf-budgets.cjs': 'diagnostic with its own budgets, run by npm run test:perf only',
};

/** The files a script runs, through `npm run` too (as docs-derived.test.mjs resolves them). */
function filesRun(script, scripts, seen = new Set()) {
  if (seen.has(script) || !scripts[script]) return [];
  seen.add(script);
  const body = scripts[script];
  return [
    ...[...body.matchAll(/\bnode ((?:tests|scripts)\/\S+(?: (?:tests|scripts)\/\S+)*)/g)]
      .flatMap((m) => m[1].split(' ')),
    ...[...body.matchAll(/\bnpm run ([\w:-]+)/g)].flatMap((m) => filesRun(m[1], scripts, seen)),
  ];
}

/** The entry suites that test:release does not run and the allowlist does not name. */
function unwired(scripts, entries = ENTRIES, allow = NOT_IN_RELEASE) {
  const run = new Set(filesRun('test:release', scripts));
  return entries.filter((f) => !run.has(`tests/browser/${f}`) && !allow[f]);
}

const PKG_SCRIPTS = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;

test('every entry suite is run by test:release or named in the allowlist with a reason', () => {
  assert.deepEqual(unwired(PKG_SCRIPTS), [], 'entry suites that test:release does not run');
  const run = new Set(filesRun('test:release', PKG_SCRIPTS));
  for (const [file, reason] of Object.entries(NOT_IN_RELEASE)) {
    assert.ok(ENTRIES.includes(file), `${file} is allowlisted but does not exist`);
    assert.ok(reason.length > 20, `${file}: the allowlist entry says why`);
    assert.ok(!run.has(`tests/browser/${file}`), `${file} is run by test:release now; remove it`);
  }
});

test('mutation: journeys.cjs moved out of test:release into its own script is named', () => {
  const scripts = { ...PKG_SCRIPTS };
  let moved = false;
  for (const [name, body] of Object.entries(scripts)) {
    if (name === 'test:release' || !body.includes('tests/browser/journeys.cjs')) continue;
    scripts[name] = body.replace(/ ?tests\/browser\/journeys\.cjs/, '');
    moved = true;
  }
  assert.ok(moved, 'journeys.cjs is run by a script that test:release reaches');
  scripts['test:journeys'] = 'node tests/browser/journeys.cjs';
  assert.deepEqual(unwired(scripts), ['journeys.cjs']);
});

// A conforming suite, as text: the mutations below are made on it, not on a line of a real
// suite that a legitimate edit could reword.
const CONFORMING = [
  "const suite = require('./lib/suite.cjs');",
  "const RUN = suite.open({ name: 'x' });",
  'const playwright = RUN.playwright;',
  'function check(leg, ok) {',
  '  RUN.tally(leg);',
  '  return ok;',
  '}',
  '(async () => {',
  '  await RUN.ready();',
  '  for (const b of RUN.browsers) {',
  '    const browser = await playwright[b].launch();',
  "    check(b, Boolean(browser));",
  '  }',
  '})();',
].join('\n');
const mutated = (from, to) => {
  const out = CONFORMING.replace(from, to);
  assert.notEqual(out, CONFORMING, `the text to mutate exists: ${from}`);
  return contractProblems('x.cjs', out);
};

test('mutation: a suite that parses OSC_BROWSERS itself is out of the contract', () => {
  assert.deepEqual(contractProblems('x.cjs', CONFORMING), []);
  const reads = ['reads OSC_BROWSERS / OSC_ORIGINS itself instead of through the harness'];
  for (const names of [
    "(process.env.OSC_BROWSERS || '').split(',')",
    "(process.env['OSC_BROWSERS'] || '').split(',')",
    '(process.env["OSC_ORIGINS"] || "").split(",")',
    "(({ OSC_BROWSERS = '' }) => OSC_BROWSERS.split(','))(process.env)",
    "(process.env[`OSC_BROWSERS`] || '').split(',')",
  ]) {
    assert.deepEqual(mutated('of RUN.browsers', `of ${names}`), reads, names);
  }
});

test('mutation: a default engine, raw playwright or a missing tally is out of the contract', () => {
  const outright = /names a browser engine outright/;
  for (const engine of [
    // the #147 defect in each spelling: any name but firefox runs Chromium under its label
    "(b === 'firefox' ? playwright.firefox : playwright.chromium)",
    "(b === 'firefox' ? firefox : chromium)",
    'playwright[b === "firefox" ? "firefox" : "chromium"]',
    "(b === 'firefox' ? playwright[b] : playwright['chromium'])",
    'playwright.chromium',
    "playwright['webkit']",
    'RUN.playwright.chromium',
  ]) {
    const problems = mutated('playwright[b]', engine);
    assert.equal(problems.length, 1, engine);
    assert.match(problems[0], outright, engine);
  }
  assert.match(mutated('const playwright = RUN.playwright;',
    'const { chromium } = RUN.playwright; const playwright = { webkit: chromium };')[0], outright);
  assert.match(mutated('const playwright = RUN.playwright;',
    'const types = RUN.playwright; const playwright = { webkit: types.chromium };')[0], outright);
  assert.match(mutated('RUN.playwright', "require('playwright')")[0],
    /requires 'playwright' directly/);
  assert.match(mutated('  RUN.tally(leg);\n', '')[0], /never tallies a check/);
  assert.match(mutated('  await RUN.ready();\n', '')[0], /never awaits the load gate/);
  // Called and not awaited: the suite would launch while the gate is still waiting.
  assert.match(mutated('  await RUN.ready();\n', '  RUN.ready();\n')[0],
    /never awaits the load gate/);
  assert.match(contractProblems('y.cjs', CONFORMING)[0], /does not open its run with suite\.open/);
  // Words in comments and strings are not code, and a browser name in a condition is not an
  // engine: a check may differ per browser.
  assert.deepEqual(contractProblems('x.cjs',
    `${CONFORMING}\n// process.env.OSC_BROWSERS, require('playwright')\n`
    + "const s = 'playwright.chromium'; const usage = 'set OSC_BROWSERS=webkit to run one';\n"
    + "const key = (b) => (b === 'webkit' ? 'Alt+Tab' : 'Tab');"),
  []);
});

// ------------------------------------------------------------------------ the selection
test('parse refuses an empty, blank, repeated or unknown selection with exit code 2', () => {
  for (const raw of ['bogus', '', '   ', 'chromium,', 'chromium,,firefox', 'chromium,bogus',
    'chromium,chromium', 'Chromium', undefined, null]) {
    assert.throws(() => suite.parse(raw), (e) => e instanceof suite.UsageError
      && e.exitCode === 2, `parse(${JSON.stringify(raw)}) is refused`);
  }
  assert.deepEqual(suite.parse('chromium'), ['chromium']);
  assert.deepEqual(suite.parse('webkit, firefox'), ['webkit', 'firefox']);
  assert.throws(() => suite.parse('ftp', { known: suite.KNOWN_ORIGINS, what: 'origin' }),
    /unknown origin\(s\): ftp; expected file, http/);
});

test('select: the flag wins, a set-but-empty variable is empty, unset is the default', () => {
  const sel = (flag, env) => suite.select({ flag, env, envName: 'OSC_BROWSERS',
    known: suite.KNOWN_BROWSERS, what: 'browser' });
  assert.deepEqual(sel(undefined, {}), ['chromium', 'firefox', 'webkit']);
  assert.deepEqual(sel(undefined, { OSC_BROWSERS: 'webkit' }), ['webkit']);
  assert.deepEqual(sel('firefox', { OSC_BROWSERS: 'webkit' }), ['firefox']);
  assert.throws(() => sel(undefined, { OSC_BROWSERS: '' }), suite.UsageError);
  assert.throws(() => sel('bogus', {}), suite.UsageError);
});

// The parent's own OSC_BROWSERS must not leak into a probe that does not set one.
function withoutSelection(merged, given) {
  const out = { ...merged };
  if (!('OSC_BROWSERS' in given)) delete out.OSC_BROWSERS;
  delete out.OSC_ORIGINS;
  if (!('OSC_STRICT_SKIPS' in given)) delete out.OSC_STRICT_SKIPS; // set by release:prepare
  return out;
}
const child = (script, env = {}, args = []) => spawnSync(process.execPath,
  ['-e', script, ...(args.length ? ['--', ...args] : [])], {
  cwd: ROOT,
  encoding: 'utf8',
  timeout: 60000,
  env: withoutSelection({ ...process.env, CI: '', GITHUB_ACTIONS: '', ...env }, env),
});
const OPEN = `const run = require(${JSON.stringify(SUITE_LIB)}).open({ name: 'probe' });`;

test('open exits 2 on a refused selection and names it', () => {
  for (const value of ['bogus', '', 'chromium,nope']) {
    const r = child(`${OPEN} console.log('ran');`, { OSC_BROWSERS: value });
    assert.equal(r.status, 2, `OSC_BROWSERS=${JSON.stringify(value)}: ${r.stderr}`);
    assert.match(r.stderr,
      /^\[probe\] project\.suite-harness: (unknown browser\(s\)|empty browser list)/);
    assert.doesNotMatch(r.stdout, /ran/);
  }
  const origin = child(`require(${JSON.stringify(SUITE_LIB)}).open({ name: 'probe', `
    + "origins: 'ftp', defaultOrigins: ['file', 'http'] });");
  assert.equal(origin.status, 2);
  assert.match(origin.stderr, /unknown origin\(s\): ftp/);
});

test('every migrated suite exits 2 on an unknown and on an empty OSC_BROWSERS', () => {
  // Were a suite to get past its selection, the load gate (max below any load, 1 ms of
  // patience) ends it before it can launch a browser from a unit test.
  const guard = { CI: '', GITHUB_ACTIONS: '', OSC_LOAD_MAX: '0.000001', OSC_LOAD_WAIT_MS: '1' };
  for (const file of ENTRIES.filter((f) => !PENDING[f])) {
    for (const value of ['bogus', '']) {
      const r = spawnSync(process.execPath, [path.join('tests', 'browser', file)], {
        cwd: ROOT, encoding: 'utf8', timeout: 60000,
        env: { ...process.env, ...guard, OSC_BROWSERS: value },
      });
      assert.equal(r.status, 2,
        `${file} with OSC_BROWSERS=${JSON.stringify(value)} exited ${r.status}: ${r.stderr}`);
      assert.doesNotMatch(r.stdout, /ALL PASS|checks passed|\bPASS\b/, `${file} printed a pass`);
    }
  }
});

// ------------------------------------------------------------------------- 0 checks
const quiet = { log: () => {} };

// Stands in for the playwright module: engines that start browsers whose pages answer, or
// never do. Self-contained, so a child process can run its source.
function fakePlaywright() {
  const answer = (fn) => (fn === 'hang' ? new Promise(() => {}) : Promise.resolve(`ran ${fn}`));
  const page = () => ({
    evaluate: answer,
    evaluateHandle: answer,
    $eval: (selector, fn) => answer(fn),
    $$eval: (selector, fn) => answer(fn),
    context() { return this.ctx; },
  });
  const context = () => {
    const ctx = { listeners: [], pages: () => [], on(ev, fn) { ctx.listeners.push([ev, fn]); } };
    ctx.newPage = async () => Object.assign(page(), { ctx });
    return ctx;
  };
  const browser = () => {
    const b = { contexts: () => [], newContext: async () => context() };
    b.newPage = async () => (await context().newPage());
    return b;
  };
  const type = (name) => ({ name: () => name, launch: async () => browser(),
    connect: async () => browser(), launchServer: async () => ({ wsEndpoint: () => 'ws://x' }) });
  return { chromium: type('chromium'), firefox: type('firefox'), webkit: type('webkit'),
    devices: {} };
}

const FAKE_PLAYWRIGHT = `(${fakePlaywright})()`;
const IDLE = { loadavg: () => [0, 0, 0] };

// A run past its load gate whose selected engines have all started, as a suite's is by the
// time it counts a check.
async function started(options) {
  const run = suite.createRun({ name: 's', playwright: fakePlaywright, ...quiet, ...options });
  await run.ready(IDLE);
  for (const browser of run.browsers) await run.playwright[browser].launch();
  return run;
}

test('reportLeg throws on a leg that ran 0 checks, and the run cannot pass afterwards', () => {
  const run = suite.createRun({ name: 's', browsers: ['chromium'], ...quiet });
  assert.throws(() => run.reportLeg({ leg: 'chromium/file', checks: 0 }),
    (e) => e instanceof suite.SuiteError && /leg chromium\/file ran 0 checks/.test(e.message));
  assert.throws(() => run.reportLeg({ leg: 'chromium/file' }), suite.SuiteError);
  assert.throws(() => run.reportLeg({ leg: 'chromium/file', checks: -1 }), suite.SuiteError);
  run.reportLeg({ leg: 'chromium/http', checks: 4 });
  assert.equal(run.verdict(0).code, 1, 'a later leg does not redeem the empty one');
});

test('the verdict fails a selected browser that ran 0 checks', async () => {
  const run = await started({ browsers: ['chromium', 'webkit'] });
  run.tally('chromium 141.0');
  run.tally('chromium/file', 2);
  assert.deepEqual(run.counts(), { chromium: 3, webkit: 0 });
  const verdict = run.verdict(0);
  assert.equal(verdict.code, 1);
  assert.match(verdict.problems[0], /^project\.suite-harness: \[s\] webkit ran 0 checks/);
  run.reportLeg({ leg: 'webkit/http', checks: 1 });
  assert.deepEqual(run.verdict(0), { code: 0, problems: [] });
  assert.equal(run.verdict(1).code, 1, 'a failing exit code is kept');
});

test('a check that belongs to no selected browser is refused', () => {
  const run = suite.createRun({ name: 's', browsers: ['chromium'], ...quiet });
  assert.throws(() => run.tally('firefox'),
    /^SuiteError: project\.suite-harness: \[s\] leg "firefox" names none of the selected browsers/);
  assert.throws(() => run.tally('chromiumx'), /names none of the selected browsers/);
  assert.throws(() => run.tally(''), /names none of the selected browsers/);
});

// A suite process on the fake engines: `body` runs past the load gate with `run` in scope.
const PROBE = (body) => `const run = require(${JSON.stringify(SUITE_LIB)}).open({ name: 'probe', `
  + `playwright: ${FAKE_PLAYWRIGHT} });`
  + `run.ready({ loadavg: () => [0, 0, 0] }).then(async () => { ${body} })`
  + '.catch((e) => { console.error(String(e)); process.exit(3); });';

test('a suite process that ran 0 checks exits 1 whatever it asked to exit with', () => {
  const none = child(`${OPEN} process.exit(0);`, { OSC_BROWSERS: 'webkit' });
  assert.equal(none.status, 1, none.stderr);
  assert.match(none.stderr, /FAIL project\.suite-harness: \[probe\] webkit ran 0 checks/);
  const one = child(PROBE("await run.playwright.webkit.launch(); run.tally('webkit'); "
    + "console.log('ALL PASS'); process.exit(0);"), { OSC_BROWSERS: 'webkit' });
  assert.equal(one.status, 0, one.stderr);
  const half = child(PROBE("await run.playwright.chromium.launch(); run.tally('chromium');"),
    { OSC_BROWSERS: 'chromium,firefox' });
  assert.equal(half.status, 1);
  assert.match(half.stderr, /FAIL project\.suite-harness: \[probe\] firefox ran 0 checks/);
  for (const r of [none, one, half]) assert.match(r.stdout, /\[probe\] load [\d.]+ at end/);
});

// ------------------------------------------------------- the engine a leg really ran on
test('an engine outside the selection cannot be launched, and the run cannot pass', async () => {
  const run = suite.createRun({ name: 's', browsers: ['webkit'], playwright: fakePlaywright,
    ...quiet });
  await run.ready(IDLE);
  const { chromium } = run.playwright;
  for (const how of ['launch', 'connect', 'launchServer']) {
    await assert.rejects(chromium[how](), (e) => e instanceof suite.SuiteError
      && e.message === `project.suite-harness: [s] ${how} of the chromium engine, which is not `
        + 'in the selection (webkit); a leg runs on the engine it is named after');
  }
  assert.deepEqual(run.launched(), []);
  // Caught by the suite and tallied under the selected label all the same: still a failure.
  run.tally('webkit');
  assert.equal(run.verdict(0).code, 1);
});

test('a selected browser whose own engine never started fails, whatever it tallied', async () => {
  const run = suite.createRun({ name: 's', browsers: ['chromium', 'webkit'],
    playwright: fakePlaywright, ...quiet });
  await run.ready(IDLE);
  // Both legs on Chromium: the #147 defect, with every check counted.
  await run.playwright.chromium.launch();
  run.tally('chromium');
  await run.playwright.chromium.launch();
  run.tally('webkit', 12);
  const verdict = run.verdict(0);
  assert.equal(verdict.code, 1);
  assert.deepEqual(verdict.problems, ['project.suite-harness: [s] webkit counted 12 check(s) but '
    + 'its engine was never launched through RUN.playwright; they ran on another engine or on '
    + 'none']);
  await run.playwright.webkit.launch();
  assert.deepEqual(run.verdict(0), { code: 0, problems: [] });
  assert.deepEqual(run.launched(), ['chromium', 'webkit']);
});

test('an engine cannot be launched before the load gate has let the suite start', async () => {
  const run = suite.createRun({ name: 's', browsers: ['webkit'], playwright: fakePlaywright,
    ...quiet });
  await assert.rejects(run.playwright.webkit.launch(),
    /^SuiteError: project\.suite-harness: \[s\] launch of the webkit engine before RUN\.ready\(\)/);
  await run.ready(IDLE);
  await run.playwright.webkit.launch();
  run.tally('webkit');
  assert.equal(run.verdict(0).code, 1, 'the early launch stays a failure of the run');
});

test('a suite process that runs a selected leg on another engine exits 1', () => {
  // Selected webkit, launched chromium, tallied as webkit: what `const { chromium } =
  // playwright` did under every label, in any spelling the static test does not read.
  const swapped = child(PROBE('const { chromium } = run.playwright; '
    + "try { await chromium.launch(); } catch (e) { console.log('refused'); } "
    + "run.tally('webkit'); console.log('ALL PASS'); process.exit(0);"),
  { OSC_BROWSERS: 'webkit' });
  assert.equal(swapped.status, 1, swapped.stderr);
  assert.match(swapped.stdout, /refused/);
  assert.match(swapped.stderr, new RegExp('FAIL project\\.suite-harness: \\[probe\\] launch of '
    + 'the chromium engine, which is not in the selection \\(webkit\\)'));
  // Selected webkit and no engine at all, with a tally.
  const none = child(PROBE("run.tally('webkit'); process.exit(0);"), { OSC_BROWSERS: 'webkit' });
  assert.equal(none.status, 1, none.stderr);
  assert.match(none.stderr, new RegExp('FAIL project\\.suite-harness: \\[probe\\] webkit counted '
    + '1 check\\(s\\) but its engine was never launched'));
});

// ------------------------------------------------------------------------------- skips
const SKIPS_README = [
  '# Tests', '', '## Declared skips', '',
  '| Skip | Reason |', '| --- | --- |',
  '| `s:listed` | the browser has no such device |',
  '| `s:no-reason` |  |',
  '', '## Next section', '', '| `s:outside` | not in the table |', '',
].join('\n');

function withReadme(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'osc-suite-'));
  const readme = path.join(dir, 'README.md');
  writeFileSync(readme, SKIPS_README);
  try { return fn(readme); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('declaredSkips reads the table of its section only, and only rows with a reason', () => {
  assert.deepEqual([...suite.declaredSkips(SKIPS_README)],
    [['s:listed', 'the browser has no such device']]);
  assert.deepEqual([...suite.declaredSkips('# Tests\n\nno section\n')], []);
});

test('under CI a skip that the README does not list fails; a listed one is recorded', () => {
  withReadme((readme) => {
    for (const env of [{ GITHUB_ACTIONS: 'true' }, { CI: '1' }, { CI: 'true' }]) {
      const run = suite.createRun({ name: 's', browsers: ['webkit'], env, readme, ...quiet });
      run.skip('webkit', 'listed', 'no fake capture device');
      assert.deepEqual(run.skips(), [{ leg: 'webkit', id: 'listed',
        reason: 'no fake capture device' }]);
      for (const id of ['unlisted', 'no-reason', 'outside']) {
        assert.throws(() => run.skip('webkit', id, 'because'),
          (e) => e instanceof suite.SuiteError
            && e.message.includes(`skip \`s:${id}\``) && /tests\/README\.md/.test(e.message));
      }
      run.tally('webkit');
      assert.equal(run.verdict(0).code, 1, 'an undeclared skip fails the run even if caught');
    }
  });
});

test('E081: a run narrowed by --only passes a browser that skipped every named check', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'osc-suite-'));
  const readme = path.join(dir, 'README.md');
  writeFileSync(readme, SKIPS_README);
  try {
    const browsers = ['chromium', 'firefox'];
    for (const env of [{}, { GITHUB_ACTIONS: 'true' }]) {
      const run = await started({ browsers, env, readme, narrowed: true });
      run.tally('chromium/file/phone');
      run.skip('firefox/file/phone', 'listed', 'the browser has no such device');
      assert.deepEqual(run.verdict(0), { code: 0, problems: [] }, JSON.stringify(env));
      assert.equal(run.verdict(1).code, 1, 'a failing exit code is kept');
    }
    // Narrowed, a browser that ran nothing and skipped nothing still fails.
    const empty = await started({ browsers, env: {}, readme, narrowed: true });
    empty.tally('chromium');
    assert.equal(empty.verdict(0).code, 1);
    assert.match(empty.verdict(0).problems[0], /firefox ran 0 checks/);
    // Another browser's skip does not excuse it.
    empty.skip('chromium/file', 'listed', 'the browser has no such device');
    assert.match(empty.verdict(0).problems[0], /firefox ran 0 checks/);
    // A full run (not narrowed) whose browser only skipped still fails, as before.
    const full = await started({ browsers, env: {}, readme });
    full.tally('chromium');
    full.skip('firefox/file/phone', 'listed', 'the browser has no such device');
    assert.match(full.verdict(0).problems[0], /firefox ran 0 checks/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('E081: open() narrows the run when the suite was asked for --only', () => {
  const narrowed = child(PROBE("await run.playwright.chromium.launch(); run.tally('chromium'); "
    + "run.skip('firefox/file/phone', 'x-touch', 'no held touch'); process.exit(0);"),
  { OSC_BROWSERS: 'chromium,firefox' }, ['--only', 'x-touch']);
  assert.equal(narrowed.status, 0, narrowed.stderr);
  assert.match(narrowed.stdout, /SKIP \[firefox\/file\/phone\] probe:x-touch: no held touch/);
  const nothing = child(PROBE("await run.playwright.chromium.launch(); run.tally('chromium');"),
    { OSC_BROWSERS: 'chromium,firefox' }, ['--only', 'x-touch']);
  assert.equal(nothing.status, 1);
  assert.match(nothing.stderr, /FAIL project\.suite-harness: \[probe\] firefox ran 0 checks/);
  const whole = child(PROBE("await run.playwright.chromium.launch(); run.tally('chromium'); "
    + "run.skip('firefox/file/phone', 'x-touch', 'no held touch'); process.exit(0);"),
  { OSC_BROWSERS: 'chromium,firefox' });
  assert.equal(whole.status, 1, 'without --only a browser that only skipped still fails');
});

test('outside CI a skip is printed and allowed, and it never counts as a check', () => {
  withReadme((readme) => {
    const lines = [];
    const run = suite.createRun({ name: 's', browsers: ['webkit'], env: {}, readme,
      log: (l) => lines.push(l) });
    run.skip('webkit', 'unlisted', 'axe-core is not installed');
    assert.deepEqual(lines, ['SKIP [webkit] s:unlisted: axe-core is not installed']);
    assert.equal(run.verdict(0).code, 1, 'only skips: the browser ran 0 checks');
    assert.throws(() => run.skip('webkit', 'x', ' '), TypeError);
    assert.throws(() => run.skip('webkit', '', 'reason'), TypeError);
  });
  assert.equal(suite.isCi({}), false);
  assert.equal(suite.isCi({ CI: '' }), false);
  assert.equal(suite.isCi({ CI: 'false', GITHUB_ACTIONS: '0' }), false);
  assert.equal(suite.isCi({ GITHUB_ACTIONS: 'true' }), true);
});

test('every skip a suite can take is declared in tests/README.md, and nothing else is', () => {
  const declared = suite.declaredSkips(README);
  const used = new Set();
  for (const file of ENTRIES) {
    const source = read(file);
    const name = file.replace(/\.cjs$/, '');
    const { code } = mask(source);
    for (const m of code.matchAll(/\.\s*skip\s*\(\s*[^,]+,\s*((['"])\s*\2|[\w.]+)/g)) {
      const start = m.index + m[0].length - m[1].length;
      const id = source.slice(start, start + m[1].length);
      // A literal id is checked as written; a computed one (a check's own name) by its suite.
      used.add(/^['"]/.test(id) ? `${name}:${id.slice(1, -1)}` : `${name}:*`);
    }
  }
  assert.ok(used.size >= 3, `the suites' skips are read (${[...used].join(', ')})`);
  const computed = [...used].filter((u) => u.endsWith(':*')).map((u) => u.slice(0, -1));
  for (const key of used) {
    if (key.endsWith(':*')) {
      assert.ok([...declared.keys()].some((d) => d.startsWith(key.slice(0, -1))),
        `${key}: no skip of that suite is declared in tests/README.md`);
    } else {
      assert.ok(declared.has(key), `skip \`${key}\` is not declared in tests/README.md`);
    }
  }
  for (const [key, reason] of declared) {
    assert.ok(reason.length >= 20, `declared skip \`${key}\` gives a reason`);
    assert.ok(used.has(key) || computed.some((prefix) => key.startsWith(prefix)),
      `declared skip \`${key}\` is taken by no suite; remove the row`);
  }
});

// ---------------------------------------------------------------------------- load gate
function fakeClock() {
  const clock = { t: 0, sleeps: [] };
  clock.now = () => clock.t;
  clock.sleep = async (ms) => { clock.sleeps.push(ms); clock.t += ms; };
  return clock;
}

test('the load gate is a no-op under CI, whatever the load', async () => {
  for (const env of [{ CI: '1' }, { GITHUB_ACTIONS: 'true' }]) {
    const clock = fakeClock();
    const lines = [];
    const r = await suite.loadGate({ env: { ...env, OSC_LOAD_MAX: '36' },
      loadavg: () => [100, 0, 0], cores: 18, now: clock.now, sleep: clock.sleep,
      log: (l) => lines.push(l), label: 's' });
    assert.deepEqual(clock.sleeps, [], 'it returns at once');
    assert.equal(r.ci, true);
    assert.deepEqual(lines, ['[s] load 100.00 at start (CI: no load gate)']);
  }
});

test('outside CI the gate passes at once below the maximum and prints the load', async () => {
  const clock = fakeClock();
  const lines = [];
  const r = await suite.loadGate({ env: {}, loadavg: () => [4.2, 0, 0], cores: 18,
    now: clock.now, sleep: clock.sleep, log: (l) => lines.push(l), label: 's' });
  assert.deepEqual(clock.sleeps, []);
  assert.equal(r.max, 36, 'the default maximum is 2 x cores');
  assert.deepEqual(lines, ['[s] load 4.20 at start (max 36, 18 cores)']);
});

test('the gate waits while the load is high and starts once it falls', async () => {
  const clock = fakeClock();
  const loads = [100, 80, 40, 12];
  const lines = [];
  const r = await suite.loadGate({ env: { OSC_LOAD_MAX: '36' }, loadavg: () => [loads.shift()],
    cores: 4, now: clock.now, sleep: clock.sleep, log: (l) => lines.push(l), label: 's' });
  assert.deepEqual(clock.sleeps, [5000, 5000, 5000]);
  assert.equal(r.waitedMs, 15000);
  assert.equal(r.load, 12);
  assert.match(lines[0], /load 100\.00 is not below OSC_LOAD_MAX 36; waiting up to 600 s/);
  assert.match(lines[1], /load 12\.00 at start \(max 36, 4 cores, waited 15 s\)/);
});

test('the gate is bounded: a load that stays high ends in a named failure', async () => {
  const clock = fakeClock();
  await assert.rejects(
    suite.loadGate({ env: { OSC_LOAD_MAX: '36', OSC_LOAD_WAIT_MS: '1000' },
      loadavg: () => [100, 0, 0], cores: 18, now: clock.now, sleep: clock.sleep, log: () => {},
      label: 's' }),
    (e) => e instanceof suite.SuiteError
      && /\[s\] load gate: the 1-minute load average 100\.00 stayed at or above OSC_LOAD_MAX 36 /
        .test(e.message) && /for 1 s; nothing ran/.test(e.message));
  assert.deepEqual(clock.sleeps, [1000], 'it sleeps no longer than its bound');
  assert.equal(clock.t, 1000);
});

test('the gate of a real process: bounded on a loaded machine, immediate under CI', () => {
  // The clock, the timer and the exit are real; only the load is given, so the test does not
  // depend on what the host reports (0 on a platform without a load average).
  const script = `const run = require(${JSON.stringify(SUITE_LIB)}).open({ name: 'probe', `
    + `playwright: ${FAKE_PLAYWRIGHT} });`
    + 'run.ready({ loadavg: () => [100, 0, 0] }).then(async () => { '
    + "await run.playwright.chromium.launch(); run.tally('chromium'); console.log('started'); },"
    + '(e) => { console.error(e.message); process.exit(3); });';
  const env = { OSC_BROWSERS: 'chromium', OSC_LOAD_MAX: '36', OSC_LOAD_WAIT_MS: '1000' };
  const t0 = Date.now();
  const held = child(script, env);
  assert.equal(held.status, 3, held.stderr);
  assert.match(held.stderr, new RegExp('^project\\.suite-harness: \\[probe\\] load gate: the '
    + '1-minute load average 100\\.00 stayed at or above'));
  assert.doesNotMatch(held.stdout, /started/);
  assert.ok(Date.now() - t0 < 30000, 'the bound is honoured');
  const ci = child(script, { ...env, CI: '1' });
  assert.equal(ci.status, 0, ci.stderr);
  assert.match(ci.stdout, /\(CI: no load gate\)\nstarted/);
});

// ------------------------------------------------------------------- engines and evaluate
test('an engine is reachable by a known name only; nothing maps to a default', () => {
  const pw = suite.boundPlaywright(fakePlaywright(), { ms: 50 });
  assert.equal(pw.webkit.name(), 'webkit');
  assert.deepEqual(pw.devices, {});
  for (const name of ['bogus', '', 'Chromium', 'safari']) {
    assert.throws(() => pw[name], (e) => e instanceof suite.UsageError
      && /unknown browser engine/.test(e.message), `playwright[${JSON.stringify(name)}]`);
  }
});

test('page.evaluate of every harness page is bounded and names its function', async () => {
  const pw = suite.boundPlaywright(fakePlaywright(), { ms: 40 });
  for (const open of [
    async (b) => b.newPage(),
    async (b) => (await b.newContext()).newPage(),
  ]) {
    for (const how of ['launch', 'connect']) {
      const page = await open(await pw.chromium[how]());
      assert.equal(await page.evaluate('quick'), 'ran quick');
      const t0 = Date.now();
      await assert.rejects(page.evaluate('hang'),
        /^WaitTimeout: page\.evaluate\(hang\): no answer within 40 ms of wall time$/);
      assert.ok(Date.now() - t0 < 2000);
    }
  }
  // The page's other evaluating calls carry the same bound; the function is the 2nd argument
  // of $eval and $$eval.
  const page = await (await pw.webkit.launch()).newPage();
  assert.equal(await page.evaluateHandle('quick'), 'ran quick');
  await assert.rejects(page.evaluateHandle('hang'), /^WaitTimeout: page\.evaluateHandle\(hang\): /);
  assert.equal(await page.$eval('#a', 'quick'), 'ran quick');
  await assert.rejects(page.$eval('#a', 'hang'), /^WaitTimeout: page\.\$eval\(hang\): /);
  await assert.rejects(page.$$eval('.b', 'hang'), /^WaitTimeout: page\.\$\$eval\(hang\): /);
  // A popup the page opens arrives through the context's page event.
  const ctx = await (await pw.firefox.launch()).newContext();
  const popup = { evaluate: () => new Promise(() => {}) };
  ctx.listeners.find(([ev]) => ev === 'page')[1](popup);
  await assert.rejects(popup.evaluate(() => window.x), /page\.evaluate\(\(\) => window\.x\)/);
  assert.ok(suite.DEFAULT_EVALUATE_MS >= 60000, 'the default bound ends a stall, not a slow page');
});

test('E042: tests/README.md states the load gate\'s defaults as suite.cjs has them', () => {
  const text = README.replace(/\s+/g, ' ');
  assert.equal(suite.LOAD_MAX_PER_CORE, 2, 'the per-core factor the 18-core case above pins');
  assert.ok(text.includes(`\`OSC_LOAD_MAX\` (default ${suite.LOAD_MAX_PER_CORE} x cores)`),
    'tests/README.md names OSC_LOAD_MAX\'s default as LOAD_MAX_PER_CORE x cores');
  assert.ok(text.includes(`\`OSC_LOAD_WAIT_MS\` (default ${suite.DEFAULT_LOAD_WAIT_MS})`),
    'tests/README.md names OSC_LOAD_WAIT_MS\'s default as DEFAULT_LOAD_WAIT_MS');
  const mutated = text.replace(`(default ${suite.LOAD_MAX_PER_CORE} x cores)`, '(default 3 x cores)');
  assert.ok(!mutated.includes(`\`OSC_LOAD_MAX\` (default ${suite.LOAD_MAX_PER_CORE} x cores)`),
    'mutation: a README that drifts is refused');
});
