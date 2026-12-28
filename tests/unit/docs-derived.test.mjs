// Numbers and lists in prose that copy the code, held to the code they copy.
//
// A count or a list a document repeats from the code either goes (the document points to the
// source) or is held here: each test reads the source of truth (package.json, a module's
// export, a fixture, a workflow) and the sentence that copies it, and fails when they part.
// A count a document no longer states is not required; one it states must be the code's.
//
//   - tests/README.md: the order of `release-gate`, `verify` and `test:release` is
//     package.json's; a freeze vector count is the golden's `meta.count`; the Playwright image
//     of the container command is the one ci.yml runs;
//   - README.md: the Testing table names every browser suite and visual script the release
//     scripts run; the privacy section's 0.3 s / 3 s / 1.5 s are PREFLIGHT_LEVEL_S,
//     REFERENCE_CAPTURE_S and DEFAULT_TIMING.postRollS; the navigation entries and groups are
//     src/index.html's; the generator patterns are PATTERNS and the sequencer blocks
//     BLOCK_TYPES; About is a workspace, never "the About dialog";
//   - docs/: a count stated beside `KNOWN_ALGORITHM_IDS` is its length (docs/v3/ included: its
//     catalogue describes the current build beside dated change notes, so it is held where it
//     names the code, not exempt as history); the node registry list of
//     docs/v31/studio-model.md is NODE_REGISTRY.list(); the template table of
//     docs/v31/patches-and-provenance.md is STUDIO_TEMPLATES, and so are the template lists of
//     docs/v31/user-guide.md and .ai/repo/features/studio-patches.md, in library order (E042);
//   - the release timing (E042): every '<n> hours' / '<n> minutes' the README, CLAUDE.md, the
//     rules deploy-often and release-flow-complete, the rules index and the cadence workflow
//     state for the cadence limit, the release-record window and a stuck Pages run is
//     MAX_AGE_HOURS, RECORD_WINDOW_HOURS or STUCK_AFTER_MIN;
//   - README.md: the Licences list names every package of the notice build.mjs writes into
//     dist/index.html with its licence, the replaceable one is VENDOR_SCRIPTS, and OSCILLA's
//     own licence is package.json's (E042);
//   - CLAUDE.md and AGENTS.md (H006): a status they state for the ADRs as a whole ("all
//     `proposed`") is every ADR's front-matter status; README.md's Studio "Not yet built" list
//     and the Studio user guide's "Not built yet" sentence name no feature whose unit test
//     exists and runs in `npm test` (minimap, timeline pinch);
//   - CLAUDE.md (E048): what `release:prepare` runs is CI_PREPARE_COMMANDS
//     (scripts/release-prepare.mjs): its command line names that plan's check step (the last
//     `npm run`, `verify`) and calls it no gate, and a sentence saying `release:prepare` needs
//     a quiet machine names `--local-gate`, since only GATE_COMMANDS reach the browser suites
//     whose load gate waits for one (package.json's `test:browser`).
//   node --test tests/unit/docs-derived.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PREFLIGHT_LEVEL_S } from '../../src/js/measurement/capture.js';
import { NAV_TREE } from '../../src/js/ui/shell.js';
import { REFERENCE_CAPTURE_S } from '../../src/js/calibration/reference.js';
import { DEFAULT_TIMING } from '../../src/js/measurement/engine.js';
import { KNOWN_ALGORITHM_IDS } from '../../src/js/measurement/algorithms.js';
import { PATTERNS } from '../../src/js/audio/patterns.js';
import { BLOCK_TYPES } from '../../src/js/sequencer/model.js';
import { NODE_REGISTRY } from '../../src/js/studio/registry.js';
import { STUDIO_TEMPLATES } from '../../src/js/studio/templates/index.js';
import { MAX_AGE_HOURS } from '../../scripts/release-cadence.mjs';
import { RECORD_WINDOW_HOURS } from '../../scripts/release-record.mjs';
import { STUCK_AFTER_MIN } from '../../scripts/release-publish.mjs';
import { VENDOR_SCRIPTS } from '../../scripts/build-config.mjs';
import { CI_PREPARE_COMMANDS } from '../../scripts/release-prepare.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const flat = (t) => t.replace(/\s+/g, ' ');
const PKG = JSON.parse(read('package.json'));
const README = read('README.md');
const TESTS_README = read('tests/README.md');

/** The text of a `## ` section of a Markdown document, up to the next `## `. */
function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `the section "## ${heading}" exists`);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end < 0 ? text.length : end);
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight',
  'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen'];
const numberOf = (word) => (/^\d+$/.test(word) ? Number(word)
  : NUMBER_WORDS.indexOf(word.toLowerCase()));

/** "a, b and c" → ['a', 'b', 'c']. */
const series = (text) => text.split(/,\s*|\s+and\s+/).map((s) => s.trim()).filter(Boolean);

// ---------------------------------------------------------------- tests/README.md

/** One step of an npm script, as tests/README.md names it. */
function stepName(cmd) {
  if (cmd === 'npm test') return '`npm test`';
  const run = cmd.match(/^npm run ([\w:-]+)$/);
  if (run) return `\`${run[1]}\``;
  const node = cmd.match(/^node ((?:scripts|tests)\/\S+)$/);
  return `\`${node ? node[1] : cmd}\``;
}

/** The sentence tests/README.md gives for an npm script: "<name> runs, in order: a, b, c." */
export function orderSentence(script, scripts = PKG.scripts, name = `\`${script}\``) {
  const steps = scripts[script].split('&&').map((s) => stepName(s.trim()));
  return `${name} runs, in order: ${steps.join(', ')}.`;
}

const GATE_SENTENCES = (scripts = PKG.scripts) => [
  orderSentence('release-gate', scripts, '`npm run release-gate`'),
  orderSentence('verify', scripts),
  orderSentence('test:release', scripts),
];

test('tests/README.md gives the order of release-gate, verify and test:release as package.json', () => {
  const text = flat(TESTS_README);
  for (const s of GATE_SENTENCES()) assert.ok(text.includes(s), `tests/README.md says: ${s}`);
});

test('mutation: a step added to verify is a sentence tests/README.md no longer has', () => {
  const scripts = { ...PKG.scripts, verify: `${PKG.scripts.verify} && npm run lint` };
  const text = flat(TESTS_README);
  assert.ok(!text.includes(GATE_SENTENCES(scripts)[1]));
  assert.equal(orderSentence('x', { x: 'npm test && npm run a:b && node scripts/c.mjs && d e' }),
    '`x` runs, in order: `npm test`, `a:b`, `scripts/c.mjs`, `d e`.');
});

test('a freeze vector count, where a document states one, is the golden\'s meta.count', () => {
  const golden = JSON.parse(read('tests/freeze/golden-a7b7a23.json'));
  assert.equal(golden.meta.count, golden.cases.length, 'the golden counts its own cases');
  for (const [rel, text] of [['README.md', README], ['tests/README.md', TESTS_README]]) {
    for (const [phrase, n] of flat(text).matchAll(/(?<![\w-])(\d[\d ]*) (?:golden )?vectors\b/g)) {
      assert.equal(Number(n.replace(/ /g, '')), golden.meta.count, `${rel}: "${phrase}"`);
    }
  }
});

test('the Playwright image tests/README.md names is the one ci.yml runs', () => {
  const ci = read('.github/workflows/ci.yml');
  const images = (t) => [...t.matchAll(/mcr\.microsoft\.com\/playwright:(v[\w.-]+)/g)]
    .map((m) => m[1]);
  const pinned = [...new Set(images(ci))];
  assert.equal(pinned.length, 1, `ci.yml runs one Playwright image (${pinned})`);
  for (const tag of images(TESTS_README)) assert.equal(tag, pinned[0]);
  assert.equal(pinned[0].match(/^v(\d+\.\d+\.\d+)/)[1], PKG.devDependencies.playwright,
    'the image is the Playwright package.json installs');
});

// ---------------------------------------------------------------- README.md

/** The repository files a script runs, through `npm run` too: [{ script, file }]. */
function filesRun(script, scripts = PKG.scripts, seen = new Set()) {
  if (seen.has(script) || !scripts[script]) return [];
  seen.add(script);
  const body = scripts[script];
  return [
    // `node <file>`, and every file after it: tests/browser/lib/run-suites.cjs runs the suites
    // it is given (review #330 F5).
    ...[...body.matchAll(/\bnode ((?:tests|scripts)\/\S+(?: (?:tests|scripts)\/\S+)*)/g)]
      .flatMap((m) => m[1].split(' ').map((file) => ({ script, file }))),
    ...[...body.matchAll(/\bnpm run ([\w:-]+)/g)].flatMap((m) => filesRun(m[1], scripts, seen)),
  ];
}

/** The browser suites and visual scripts `test:release` runs that the Testing table omits. */
export function testingTableOmits(readme = README, scripts = PKG.scripts) {
  const table = section(readme, 'Testing');
  return filesRun('test:release', scripts)
    .filter(({ file }) => !table.includes(`\`${file}\``))
    .map(({ script, file }) => `${script}: ${file}`);
}

test('the README Testing table names every suite and visual script test:release runs', () => {
  const run = filesRun('test:release');
  assert.ok(run.length > 20, `the release scripts are read (${run.length} files)`);
  assert.deepEqual(testingTableOmits(), []);
});

test('mutation: a suite added to test:studio and missing from the Testing table is named', () => {
  const scripts = { ...PKG.scripts,
    'test:studio': `${PKG.scripts['test:studio']} && node tests/browser/v31-studio-new.cjs` };
  const before = new Set(testingTableOmits());
  assert.deepEqual(testingTableOmits(README, scripts).filter((x) => !before.has(x)),
    ['test:studio: tests/browser/v31-studio-new.cjs']);
});

test('the README privacy section states the capture windows the code has', () => {
  const privacy = flat(section(README, 'Privacy'));
  assert.ok(privacy.includes(`input level from a ${PREFLIGHT_LEVEL_S} s window`),
    `the setup check window is PREFLIGHT_LEVEL_S (${PREFLIGHT_LEVEL_S} s)`);
  assert.ok(privacy.includes(`the reference capture (${REFERENCE_CAPTURE_S} s)`),
    `the reference capture is REFERENCE_CAPTURE_S (${REFERENCE_CAPTURE_S} s)`);
  assert.ok(privacy.includes(`(${DEFAULT_TIMING.postRollS} s by default)`),
    `the post-roll is DEFAULT_TIMING.postRollS (${DEFAULT_TIMING.postRollS} s)`);
});

test('the README never calls About a dialog: it is a workspace', () => {
  for (const [rel, text] of [['README.md', README], ['tests/README.md', TESTS_README],
    ['docs/GLOSSARY.md', read('docs/GLOSSARY.md')]]) {
    const said = flat(text).match(/.{0,40}\bAbout dialog\b.{0,20}/);
    assert.ok(!said, `${rel} names the About workspace: "${said && said[0]}"`);
  }
  assert.ok(!read('src/index.html').includes('osc-dlg-about'), 'there is no About dialog');
});

/** The sidebar navigation (shell.js NAV_TREE): top-level labels and each group's labels. */
function navigation() {
  return { top: NAV_TREE.map((e) => e.label),
    groups: NAV_TREE.filter((e) => e.kind === 'group')
      .map((g) => [g.label, g.items.map((w) => w.label)]) };
}

test('the README navigation names the sidebar entries and groups of the registry, in order', () => {
  const { top, groups } = navigation();
  assert.ok(top.length >= 5 && groups.length >= 1, 'the navigation is read');
  const text = flat(section(README, 'Navigation'));
  const entries = text.match(/The sidebar has (?:(\w+) )?entries: ([^.]*), in that order\./);
  assert.ok(entries, 'the README lists the sidebar entries');
  if (entries[1] && numberOf(entries[1]) >= 0) {
    assert.equal(numberOf(entries[1]), top.length, `"${entries[1]} entries"`);
  }
  assert.deepEqual(series(entries[2]).map((s) => s.replace(/\*\*/g, '')), top);
  for (const [group, items] of groups) {
    const m = text.match(new RegExp(`${group} opens ([^;.]*)[;.]`));
    assert.ok(m, `the README says what ${group} opens`);
    assert.deepEqual(series(m[1]), items, `${group} opens ${items.join(', ')}`);
  }
});

// The README's words for each generator pattern of audio/patterns.js. A new pattern needs its
// words here and in the README; a removed one fails until both drop it.
const PATTERN_WORDS = {
  tone: 'continuous', finite: 'finite tone', pulse: 'pulse', burst: 'burst',
  sweepUp: 'sweep up/down', sweepDown: 'sweep up/down', pingpong: 'ping-pong', chirp: 'chirp',
  siren: 'siren', alternating: 'alternating', wobble: 'wobble', am: 'AM', fm: 'FM',
  random: 'random', octave: 'octave-stepping', sequence: 'user-defined step sequences',
};

test('the README generator list names every pattern of PATTERNS, and the blocks BLOCK_TYPES', () => {
  const lab = flat(section(README, 'The V2 laboratory'));
  const generator = lab.match(/\*\*Generator:\*\*([^*]*)/)[1];
  assert.deepEqual(PATTERNS.map((p) => p.id).sort(), Object.keys(PATTERN_WORDS).sort(),
    'every pattern has its README words (PATTERN_WORDS) and no other');
  for (const [id, words] of Object.entries(PATTERN_WORDS)) {
    assert.ok(generator.includes(words), `the Generator bullet names ${id} as "${words}"`);
  }
  const blocks = lab.match(/\*\*Sequencer:\*\* a timeline of ([^.]*?) blocks,/);
  assert.ok(blocks, 'the Sequencer bullet lists its block types');
  assert.deepEqual(series(blocks[1]).map((b) => b.toLowerCase()), BLOCK_TYPES);
});

// ---------------------------------------------------------------- docs/

function markdownUnder(rel) {
  return readdirSync(path.join(ROOT, rel), { withFileTypes: true }).flatMap((d) => {
    const p = `${rel}/${d.name}`;
    if (d.isDirectory()) return markdownUnder(p);
    return p.endsWith('.md') ? [p] : [];
  });
}

test('a count stated beside KNOWN_ALGORITHM_IDS in docs/ is its length', () => {
  const seen = [];
  for (const rel of markdownUnder('docs')) {
    const text = flat(read(rel));
    for (const [phrase, n] of text.matchAll(/`KNOWN_ALGORITHM_IDS` \((\d+)\b/g)) {
      seen.push(rel);
      assert.equal(Number(n), KNOWN_ALGORITHM_IDS.length,
        `${rel}: "${phrase}" (KNOWN_ALGORITHM_IDS has ${KNOWN_ALGORITHM_IDS.length})`);
    }
    for (const [phrase] of text.matchAll(/fixtures\/v3\/<id>\.json` \([\d.]+ KB in all\)/g)) {
      assert.fail(`${rel}: "${phrase}": the fixtures' size is not held; drop it`);
    }
  }
  const fixtures = readdirSync(path.join(ROOT, 'tests/unit/fixtures/v3'))
    .filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  assert.deepEqual(fixtures, [...KNOWN_ALGORITHM_IDS].sort(), 'one golden fixture per known ID');
});

test('the node registry list of docs/v31/studio-model.md is NODE_REGISTRY.list()', () => {
  const doc = flat(section(read('docs/v31/studio-model.md'), 'Node registry'));
  const defs = NODE_REGISTRY.list();
  const count = doc.match(/`NODE_REGISTRY` holds (\w+) frozen definitions/);
  if (count) assert.equal(numberOf(count[1]), defs.length, `"${count[0]}"`);
  const listed = doc.slice(0, doc.indexOf('A definition has'));
  const groups = [...listed.matchAll(/([A-Z][a-z]+) \(([^)]*)\)/g)]
    .map(([, category, names]) => [category.toUpperCase(), series(names)]);
  const want = [];
  for (const d of defs) {
    const last = want.at(-1);
    if (last && last[0] === d.category) last[1].push(d.displayName);
    else want.push([d.category, [d.displayName]]);
  }
  assert.deepEqual(groups, want);
});

test('the template table of docs/v31/patches-and-provenance.md is STUDIO_TEMPLATES', () => {
  const doc = read('docs/v31/patches-and-provenance.md');
  const from = doc.indexOf('| Id | Graph |');
  const table = doc.slice(from, doc.indexOf('\n\n', from));
  const ids = [...table.matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(ids, STUDIO_TEMPLATES.map((t) => t.id));
  for (const [phrase, n] of flat(doc).matchAll(/\bthe (\w+) templates\b/g)) {
    if (numberOf(n) >= 0) assert.equal(numberOf(n), STUDIO_TEMPLATES.length, `"${phrase}"`);
  }
});

test('E042: the template lists of the user guide and the studio-patches feature are STUDIO_TEMPLATES', () => {
  const titles = STUDIO_TEMPLATES.map((t) => t.title);
  const guide = flat(read('docs/v31/user-guide.md'))
    .match(/\*\*Templates\*\* lists the shipped documents: ([^.]+)\./);
  assert.ok(guide, 'the user guide names the templates');
  assert.deepEqual(series(guide[1]), titles, 'docs/v31/user-guide.md, in library order');
  const feat = flat(read('.ai/repo/features/studio-patches.md')).match(/(\w+) templates \(([^)]*)\)/);
  assert.ok(feat, 'the feature record names the templates');
  assert.equal(numberOf(feat[1]), titles.length, `"${feat[0]}"`);
  assert.deepEqual(series(feat[2]), titles, '.ai/repo/features/studio-patches.md, in library order');
});

// ---------------------------------------------------------------- release timing (E042)

/** Each copied timing number: the constant, and per file the phrases that state it. */
const TIMING = [
  { name: 'MAX_AGE_HOURS', value: MAX_AGE_HOURS, sites: {
    'README.md': [/released within (\d+) hours of landing/g],
    'CLAUDE.md': [/whether a release is overdue \((\d+) h\)/g],
    '.ai/repo/rules/project/deploy-often.v1.md': [/(?:at most|within) (\d+) hours (?:old|ago|of landing)/g],
    '.ai/repo/rules/project/README.md': [/released within (\d+) hours/g],
    '.github/workflows/cadence.yml': [/(?:more than|older than|at most) (\d+) (?:hours|h)\b/g],
  } },
  { name: 'RECORD_WINDOW_HOURS', value: RECORD_WINDOW_HOURS, sites: {
    'README.md': [/more than (\d+) hours old and has no record/g],
    '.ai/repo/rules/project/release-flow-complete.v1.md': [/more than (\d+) hours old has its record/g,
      /`RECORD_WINDOW_HOURS` \((\d+)\)/g, /the (\d+)-hour window/g],
  } },
  { name: 'STUCK_AFTER_MIN', value: STUCK_AFTER_MIN, sites: {
    'README.md': [/no job has started for (\d+) minutes/g],
    '.ai/repo/rules/project/release-flow-complete.v1.md': [/no job start for (\d+) minutes/g,
      /`STUCK_AFTER_MIN` \((\d+)\)/g, /given a runner for (\d+) minutes/g],
  } },
];

/** The timing statements of a text that differ from the constant, and the phrases not found. */
export function timingProblems(text, value, patterns, where) {
  const problems = [];
  for (const re of patterns) {
    const hits = [...flat(text).matchAll(re)];
    if (!hits.length) problems.push(`${where}: no phrase matches ${re}`);
    for (const m of hits) {
      if (Number(m[1]) !== value) problems.push(`${where}: "${m[0]}" states ${m[1]}, the code ${value}`);
    }
  }
  return problems;
}

test('E042: the release timing the documents state is MAX_AGE_HOURS, RECORD_WINDOW_HOURS and STUCK_AFTER_MIN', () => {
  const problems = [];
  for (const { name, value, sites } of TIMING) {
    for (const [file, patterns] of Object.entries(sites)) {
      problems.push(...timingProblems(read(file), value, patterns, `${file} (${name})`));
    }
  }
  assert.deepEqual(problems, []);
});

test('E042 mutation: a document that drifts from a timing constant is named', () => {
  const readme = read('README.md');
  const drifted = readme.replace(`within ${MAX_AGE_HOURS} hours of landing`, 'within 48 hours of landing');
  assert.notEqual(drifted, readme, 'the fixture sentence exists');
  const p = timingProblems(drifted, MAX_AGE_HOURS, TIMING[0].sites['README.md'], 'README.md');
  assert.equal(p.length, 1);
  assert.match(p[0], /states 48, the code 24/);
  const gone = timingProblems('no such sentence', STUCK_AFTER_MIN, TIMING[2].sites['README.md'], 'x');
  assert.match(gone[0], /no phrase matches/);
});

// ---------------------------------------------------------------- licences (E042)

/** README display names of the bundled packages; a package missing here fails the test. */
const LICENCE_NAMES = {
  alpinejs: 'Alpine.js', uplot: 'uPlot', p5: 'p5.js', 'lucide-static': 'lucide-static',
  '@vue/reactivity': '@vue/reactivity', '@vue/shared': '@vue/shared',
  '@popperjs/core': '@popperjs/core', flowbite: 'Flowbite', tailwindcss: 'Tailwind CSS',
};

/** The '== <pkg>@<version> - <licence>' headers of the notice comment build.mjs writes. */
export function noticePackages(html) {
  const notice = html.slice(0, html.indexOf('-->', html.indexOf('<!--\n')));
  return [...notice.matchAll(/^== ((?:@[^/@\s]+\/)?[^@\s]+)@\S+ - (\S+)$/gm)]
    .map((m) => ({ pkg: m[1], licence: m[2] }));
}

/** What the README Licences section gets wrong against the notice's packages. */
export function licenceProblems(section, packages, names = LICENCE_NAMES) {
  const problems = [];
  const bullets = section.split('\n- ').slice(1).map((b) => b.replace(/\s+/g, ' '));
  for (const { pkg, licence } of packages) {
    const name = names[pkg];
    if (!name) { problems.push(`${pkg}: no README name in LICENCE_NAMES`); continue; }
    const bullet = bullets.find((b) => b.includes(name));
    if (!bullet) problems.push(`${pkg}: README's Licences list does not name ${name}`);
    else if (!bullet.includes(`${licence}.`)) problems.push(`${pkg}: README does not say ${licence}`);
  }
  for (const pkg of Object.keys(names)) {
    if (!packages.some((p) => p.pkg === pkg)) problems.push(`${pkg}: named but not bundled`);
  }
  return problems;
}

test('E042: README\'s Licences list is the notice of dist/index.html, and OSCILLA\'s own licence', () => {
  const html = read('dist/index.html');
  const packages = noticePackages(html);
  assert.ok(packages.length >= 1, 'the notice lists the bundled packages');
  const lic = section(README, 'Licences');
  assert.deepEqual(licenceProblems(lic, packages), []);
  for (const { pkg } of VENDOR_SCRIPTS) {
    const bullet = lic.split('\n- ').find((b) => b.includes(LICENCE_NAMES[pkg]));
    assert.match(flat(bullet), /shipped unmodified/, `${pkg} is a replaceable vendor script`);
  }
  assert.ok(html.includes(`OSCILLA - ${PKG.license}`), 'the notice opens with package.json\'s licence');
  assert.ok(flat(lic).includes(`released under the ${PKG.license} License`), 'README names it');
});

test('E042 mutation: a bundled package missing from README\'s Licences list is named', () => {
  const packages = [...noticePackages(read('dist/index.html')), { pkg: 'left-pad', licence: 'WTFPL' }];
  const p = licenceProblems(section(README, 'Licences'), packages);
  assert.deepEqual(p, ['left-pad: no README name in LICENCE_NAMES']);
  const named = licenceProblems(section(README, 'Licences'), packages,
    { ...LICENCE_NAMES, 'left-pad': 'left-pad' });
  assert.deepEqual(named, ['left-pad: README\'s Licences list does not name left-pad']);
});

// ---------------------------------------------------------------- what ships (H006)

/** The front-matter `status` of every ADR under .ai/repo/adrs/. */
export function adrStatuses(root = ROOT) {
  const dir = path.join(root, '.ai/repo/adrs');
  return readdirSync(dir).filter((f) => /^\d{4}-.+\.md$/.test(f)).map((f) => {
    const text = readFileSync(path.join(dir, f), 'utf8');
    const front = text.match(/^---\n([\s\S]*?)\n---/);
    const status = front && front[1].match(/^status:\s*(\S+)/m);
    return { adr: f.slice(0, 4), status: status ? status[1] : null };
  });
}

const ADR_STATUS = 'proposed|accepted|superseded|rejected|deprecated|extracted';

/**
 * Statements of one status for the ADRs as a whole ("all `proposed`", "every ADR is accepted",
 * "none is accepted") that the front matter contradicts.
 */
export function adrStatusProblems(text, statuses, where) {
  const problems = [];
  const t = flat(text);
  const subject = '(?:all(?: (?:the )?(?:ADRs|decisions)(?: here)?(?: are)?)?'
    + '|every (?:ADR|decision)(?: here)?(?: is| has)?)';
  const all = new RegExp(`\\b${subject}\\s+(?:status:?\\s*)?\`?(${ADR_STATUS})\`?`, 'gi');
  for (const m of t.matchAll(all)) {
    const want = m[1].toLowerCase();
    const other = statuses.filter((s) => s.status !== want);
    if (other.length) {
      problems.push(`${where}: "${m[0]}", but ${other.length} ADR(s) are not ${want} `
        + `(${other.slice(0, 3).map((s) => `${s.adr} ${s.status}`).join(', ')})`);
    }
  }
  const none = new RegExp(`\\bnone (?:is|are|has been|have been)\\s+\`?(${ADR_STATUS})\`?`, 'gi');
  for (const m of t.matchAll(none)) {
    const want = m[1].toLowerCase();
    const hit = statuses.filter((s) => s.status === want);
    if (hit.length) problems.push(`${where}: "${m[0]}", but ${hit[0].adr} is ${want}`);
  }
  return problems;
}

test('H006: CLAUDE.md and AGENTS.md state no ADR status the ADR front matter contradicts', () => {
  const statuses = adrStatuses();
  assert.ok(statuses.length >= 1, 'the ADRs are read');
  assert.deepEqual(statuses.filter((s) => !s.status), [], 'every ADR states a status');
  const problems = [];
  for (const file of ['CLAUDE.md', 'AGENTS.md']) {
    problems.push(...adrStatusProblems(read(file), statuses, file));
  }
  assert.deepEqual(problems, []);
});

test('H006 mutation: "all proposed" beside an accepted ADR is named, and a true one is not', () => {
  const mixed = [{ adr: '0002', status: 'accepted' }, { adr: '0051', status: 'proposed' }];
  const p = adrStatusProblems('the ADRs in `.ai/repo/adrs/` (0011 on; all `proposed`, see its\n'
    + 'README)', mixed, 'CLAUDE.md');
  assert.equal(p.length, 1);
  assert.match(p[0], /all `proposed`.*1 ADR\(s\) are not proposed \(0002 accepted\)/);
  assert.match(adrStatusProblems('none is accepted', mixed, 'x')[0], /0002 is accepted/);
  assert.equal(adrStatusProblems('All the ADRs here are `proposed`.', mixed, 'x').length, 1);
  const same = [{ adr: '0051', status: 'proposed' }];
  assert.deepEqual(adrStatusProblems('all `proposed`; none is accepted', same, 'x'), []);
});

/**
 * Features the README once listed as not yet built and that now ship, each with the unit test
 * that proves it. The test runs in `npm test` (tests/unit/**), so it passes wherever this does.
 */
const SHIPPED = [
  { feature: 'a minimap', match: /\bminimap\b/i, test: 'tests/unit/studio-minimap.test.mjs' },
  { feature: 'pinch zoom on the timeline', match: /\bpinch\b/i,
    test: 'tests/unit/studio-timeline-pinch.test.mjs' },
];

/** The bullets of the "Not yet built:" list of a README section. */
export function notYetBuilt(text) {
  const at = text.indexOf('\nNot yet built:\n');
  assert.ok(at >= 0, 'the "Not yet built:" list exists');
  const items = [];
  for (const line of text.slice(at + '\nNot yet built:\n'.length).split('\n')) {
    const m = line.match(/^- (.+)$/);
    if (!m) break;
    items.push(m[1].trim());
  }
  return items;
}

/** The "Not yet built" items that name a shipped feature whose unit test exists. */
export function shippedButListed(items, shipped = SHIPPED, root = ROOT) {
  const problems = [];
  for (const item of items) {
    for (const s of shipped) {
      if (s.match.test(item) && existsSync(path.join(root, s.test))) {
        problems.push(`"${item}" ships (${s.test})`);
      }
    }
  }
  return problems;
}

test('H006: README\'s Studio "Not yet built" list names no feature that ships', () => {
  const pkgTest = PKG.scripts.test;
  for (const s of SHIPPED) {
    assert.ok(existsSync(path.join(ROOT, s.test)), `${s.test} exists`);
    assert.match(pkgTest, /tests\/unit\/\*\*\/\*\.test\.mjs/, `npm test runs ${s.test}`);
  }
  const items = notYetBuilt(section(README, 'The V3.1 Studio'));
  assert.ok(items.length >= 1, 'the list has items');
  assert.deepEqual(shippedButListed(items), []);
});

test('H006 mutation: a shipped feature put back on the "Not yet built" list is named', () => {
  const doc = 'x\nNot yet built:\n- a minimap\n- node groups\n'
    + '- pinch zoom on the timeline\n\n## Next';
  const items = notYetBuilt(doc);
  assert.deepEqual(items, ['a minimap', 'node groups', 'pinch zoom on the timeline']);
  assert.deepEqual(shippedButListed(items), [
    '"a minimap" ships (tests/unit/studio-minimap.test.mjs)',
    '"pinch zoom on the timeline" ships (tests/unit/studio-timeline-pinch.test.mjs)',
  ]);
  const gone = [{ ...SHIPPED[0], test: 'tests/unit/no-such.test.mjs' }];
  assert.deepEqual(shippedButListed(items, gone), [], 'a feature with no unit test is not judged');
});

/** The items of the Studio user guide's "Not built yet:" sentence (its Limits section). */
export function guideNotBuilt(text) {
  const m = flat(text).match(/Not built yet: ([^.]*)\./);
  assert.ok(m, 'the user guide\'s "Not built yet:" sentence exists');
  return m[1].split(/,\s*|\s+and\s+/).map((s) => s.trim()).filter(Boolean);
}

test('H006: the Studio user guide\'s "Not built yet" sentence names no feature that ships', () => {
  const items = guideNotBuilt(read('docs/v31/user-guide.md'));
  assert.ok(items.length >= 1, 'the sentence has items');
  assert.deepEqual(shippedButListed(items), []);
});

test('H006 mutation: a shipped feature put back in the user guide\'s sentence is named', () => {
  const items = guideNotBuilt('- Not built yet: a minimap, node groups, pinch zoom on the\n'
    + '  timeline. A link opens a shipped template only.');
  assert.deepEqual(items, ['a minimap', 'node groups', 'pinch zoom on the timeline']);
  assert.equal(shippedButListed(items).length, 2);
});

// E048: CLAUDE.md's description of release:prepare is held to CI_PREPARE_COMMANDS.

/** Every package.json script `name` reaches through `npm run <x>`, itself included. */
export function npmReaches(name, scripts, seen = new Set()) {
  if (seen.has(name)) return seen;
  seen.add(name);
  for (const m of String(scripts[name] || '').matchAll(/npm run ([\w:.-]+)/g)) {
    npmReaches(m[1], scripts, seen);
  }
  return seen;
}

/** The `npm run` scripts of a release-prepare command plan, in order. */
const npmRunsOf = (commands) => commands
  .filter(([c, a]) => c === 'npm' && a[0] === 'run').map(([, a]) => a[1]);

/**
 * Where CLAUDE.md's text parts from a release:prepare plan: [] when it agrees. The command
 * line `npm run release:prepare  # ...` must name the plan's check step (its last
 * `npm run`) before any parenthesis, and say "gate" there only when that step is
 * `release-gate`; a sentence that says `release:prepare` needs a quiet machine must name
 * `--local-gate` unless the plan itself reaches the browser suites (`test:browser`).
 */
export function releasePrepareDocProblems(text, commands, scripts, file = 'CLAUDE.md') {
  const problems = [];
  const runs = npmRunsOf(commands);
  const check = runs[runs.length - 1];
  const reachesBrowser = runs.some((r) => npmReaches(r, scripts).has('test:browser'));
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const m = line.match(/^npm run release:prepare\s+#\s*(.*)$/);
    if (!m) return;
    const said = m[1].split('(')[0];
    if (!new RegExp(`\\b${check}\\b`).test(said)) {
      problems.push(`${file}:${i + 1}: release:prepare runs \`npm run ${check}\` `
        + `(CI_PREPARE_COMMANDS), the line does not say so: "${said.trim()}"`);
    }
    if (check !== 'release-gate' && /\bgate\b/.test(said)) {
      problems.push(`${file}:${i + 1}: release:prepare runs no gate without --local-gate, `
        + `the line says one: "${said.trim()}"`);
    }
  });
  if (!reachesBrowser) {
    for (const q of text.matchAll(/quiet\s+machine/g)) {
      const start = text.slice(0, q.index).search(/[^.]*$/);
      const endAt = text.slice(q.index).search(/\.\s/);
      const sentence = flat(text.slice(start, endAt < 0 ? undefined : q.index + endAt + 1));
      if (/release:prepare/.test(sentence) && !/--local-gate/.test(sentence)) {
        const line = text.slice(0, q.index).split('\n').length;
        problems.push(`${file}:${line}: release:prepare runs no browser suite without `
          + `--local-gate (CI_PREPARE_COMMANDS), so it needs no quiet machine: "${sentence.trim()}"`);
      }
    }
  }
  return problems;
}

test('E048: CLAUDE.md says what release:prepare runs: CI_PREPARE_COMMANDS, verify, no gate', () => {
  assert.equal(npmRunsOf(CI_PREPARE_COMMANDS).at(-1), 'verify', 'the plan\'s check step');
  assert.deepEqual(releasePrepareDocProblems(read('CLAUDE.md'), CI_PREPARE_COMMANDS,
    PKG.scripts), []);
});

test('E048 mutation: a gate claimed, a quiet machine without --local-gate, a changed plan', () => {
  const stale = 'so `release-gate` and `release:prepare` need a quiet machine or a stated\n'
    + 'limit (`OSC_LOAD_MAX`).\n'
    + 'npm run release:prepare            # clean tree -> bump once, rebuild, gate\n';
  const found = releasePrepareDocProblems(stale, CI_PREPARE_COMMANDS, PKG.scripts);
  assert.equal(found.length, 3, found.join('\n'));
  assert.match(found.join('\n'), /CLAUDE\.md:3: release:prepare runs `npm run verify`/);
  assert.match(found.join('\n'), /CLAUDE\.md:3: release:prepare runs no gate/);
  assert.match(found.join('\n'), /CLAUDE\.md:1: release:prepare runs no browser suite/);
  const fixed = 'so `release-gate` and `release:prepare -- --local-gate` need a quiet machine.\n'
    + 'npm run release:prepare            # clean tree -> bump once, rebuild, verify (--local-gate:\n';
  assert.deepEqual(releasePrepareDocProblems(fixed, CI_PREPARE_COMMANDS, PKG.scripts), []);
  // The plan changed without the docs: release:prepare running release-gate makes the
  // verify line wrong, and its quiet-machine claim then true without --local-gate.
  const gatePlan = CI_PREPARE_COMMANDS.map(([c, a]) => (c === 'npm' && a[1] === 'verify'
    ? ['npm', ['run', 'release-gate']] : [c, a]));
  const drift = releasePrepareDocProblems(fixed, gatePlan, PKG.scripts);
  assert.deepEqual(drift.length, 1, drift.join('\n'));
  assert.match(drift[0], /runs `npm run release-gate`/);
  assert.ok(npmReaches('release-gate', PKG.scripts).has('test:browser'));
  assert.ok(!npmReaches('verify', PKG.scripts).has('test:browser'));
});
