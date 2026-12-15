// The patch contract coverage matrix (plan K164; the owner's program B of 2026-11-03): derived
// from the registry, every port and parameter field declared, defaulted or missing; the table is
// current; and the missing counts only fall (tests/unit/patch-contract-baseline.json): against
// the tree, and (R043) against every committed version of the baseline on the base branch's
// first-parent chain from the fork, never a commit of the branch itself; a rise needs a raises
// entry { field, count, pr, reason } new in the change that raises it. A tree with no usable
// history skips that check outside CI and fails it in CI (fetch-depth: 0), as the Flowbite Pro
// ratchet does; the fail-first case is a fixture repository (tests/unit/fixtures/git-repo.mjs).
//
//   node --test tests/unit/patch-contract.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitRepo } from './fixtures/git-repo.mjs';

const pc = await import('../../scripts/patch-contract.mjs').catch(() => ({}));
const { NODE_REGISTRY } = await import('../../src/js/studio/registry.js');
const ports = await import('../../src/js/studio/ports.js');
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const port = (o) => ({ id: 'audio', direction: 'in', type: 'AUDIO', role: 'SIGNAL',
  multiple: false, required: false, ...o });
const param = (o) => ({ key: 'gain', type: 'number', unit: 'dB', default: 0, min: -60, max: 0,
  scale: 'linear', automatable: true, modulatable: false, ...o });
const fixture = (defs) => ({ list: () => defs });

test('the matrix counts every node type, port and parameter of the registry', () => {
  assert.equal(typeof pc.contractMatrix, 'function');
  const m = pc.contractMatrix(NODE_REGISTRY);
  const defs = NODE_REGISTRY.list();
  assert.equal(m.types, defs.length);
  assert.equal(m.ports, defs.reduce((n, d) => n + d.inputs.length + d.outputs.length, 0));
  assert.equal(m.params, defs.reduce((n, d) => n + d.params.length, 0));
  for (const [f, c] of Object.entries(m.port)) {
    const applies = f === 'unconnected' ? defs.reduce((n, d) => n + d.inputs.length, 0) : m.ports;
    assert.equal(c.declared + c.defaulted + c.missing, applies, `port.${f} covers every port`);
  }
  assert.equal(m.param.live.declared + m.param.live.defaulted + m.param.live.missing, m.params);
});

test('declared, defaulted and missing apart; a field that does not apply is not counted', () => {
  const m = pc.contractMatrix(fixture([
    { type: 'a', inputs: [port({ channels: 1, rate: 'audio', unconnected: 'silent', monitor: true,
      compact: true, version: 1 })], outputs: [port({ direction: 'out', channels: 2 })],
    params: [param({ live: 'immediate' }), param({ key: 'mode', type: 'enum',
      options: [['x', 'X']], unit: '', scale: undefined, live: 'note', defaulted: ['live'] }),
    param({ key: 'on', type: 'boolean', default: undefined, min: undefined, max: undefined })] },
    { type: 'b', inputs: [port({ role: 'PARAMETER', param: { key: 'cut' }, rate: 'control',
      defaulted: ['rate'] })], outputs: [], params: [param({ key: 'cut', modulatable: true,
      unit: undefined })] },
  ]));
  assert.deepEqual(m.port.channels, { declared: 2, defaulted: 0, missing: 1 });
  assert.deepEqual(m.port.rate, { declared: 1, defaulted: 1, missing: 1 }, 'a parameter port is '
    + 'derived, and a named default is defaulted');
  assert.deepEqual(m.port.unconnected, { declared: 1, defaulted: 0, missing: 1 }, 'outputs: n/a');
  assert.deepEqual(m.param.live, { declared: 1, defaulted: 1, missing: 2 });
  assert.deepEqual(m.param.range, { declared: 3, defaulted: 0, missing: 0 }, 'a switch has none');
  assert.deepEqual(m.param.mapping.missing, 0, 'a choice has no mapping');
  assert.deepEqual(m.param.unit, { declared: 3, defaulted: 0, missing: 1 });
  assert.deepEqual(m.param.default, { declared: 3, defaulted: 0, missing: 1 });
  assert.deepEqual(m.missing['param.unit'], ['b']);
  const counts = pc.missingCounts(m);
  assert.equal(counts['port.version'], 2);
  assert.equal(counts['param.live'], 2);
});

test('compatibility is a type x type table from canConnect, with fan-in and fan-out', () => {
  const c = pc.compatibilityMatrix(ports, NODE_REGISTRY);
  const pairs = ports.PORT_TYPE_LIST.reduce((n, t) => n + ports.ROLES_BY_TYPE[t].length, 0);
  assert.equal(c.rows.length, pairs * pairs, 'every role pair');
  const row = (f, fr, t, tr) => c.rows.find((r) => r.from === f && r.fromRole === fr
    && r.to === t && r.toRole === tr);
  assert.equal(row('AUDIO', 'SIGNAL', 'AUDIO', 'TAP').allowed, true);
  assert.equal(row('CONTROL', 'SIGNAL', 'AUDIO', 'SIGNAL').code, 'type-mismatch');
  assert.equal(row('ANALYSIS', 'REFERENCE', 'ANALYSIS', 'OBSERVED').code, 'role-mismatch');
  assert.ok(c.rows.filter((r) => !r.allowed).every((r) => r.reason), 'every refusal says why');
  const inputs = NODE_REGISTRY.list().reduce((n, d) => n + d.inputs.length, 0);
  assert.equal(c.fanIn.many + c.fanIn.one, inputs);
  assert.equal(c.fanOut, true);
});

test('the table is derived and current', () => {
  const table = readFileSync(`${ROOT}${pc.TABLE}`, 'utf8');
  assert.equal(table, pc.contractTable(pc.contractMatrix(NODE_REGISTRY),
    pc.compatibilityMatrix(ports, NODE_REGISTRY)),
    'stale: run node scripts/patch-contract.mjs --write');
  const run = (...a) => spawnSync(process.execPath, ['scripts/patch-contract.mjs', ...a],
    { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run('--check').status, 0);
  assert.equal(run('--bogus').status, 2);
});

const BASELINE_REL = 'tests/unit/patch-contract-baseline.json';
const REASON_MIN = 31;
const readBaseline = (root = ROOT) => JSON.parse(readFileSync(path.join(root, BASELINE_REL),
  'utf8'));
const clone = (v) => JSON.parse(JSON.stringify(v));

/** The tree's own check: the same fields, none above its baseline, none below it. */
export function treeProblems(now, base) {
  const problems = [];
  if (JSON.stringify(Object.keys(now).sort()) !== JSON.stringify(Object.keys(base).sort())) {
    problems.push('the fields differ from the baseline');
  }
  for (const [f, n] of Object.entries(now)) {
    if (n > base[f]) problems.push(`${f}: ${n} > ${base[f]}`);
    if (n < base[f]) problems.push(`${f}: ${n} < ${base[f]} (lower the baseline)`);
  }
  return problems;
}

/**
 * Every committed version of the baseline on the base branch's first-parent chain, newest
 * first, from the fork backwards (the newest commit of the base's chain that HEAD contains),
 * never a commit of the branch itself. { versions, base, fork } or { error }; a shallow clone,
 * no base ref and a tree that is not its own repository root are errors.
 */
export function baselineHistory({ root = ROOT,
  base = process.env.GITHUB_BASE_REF || 'main' } = {}) {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  const top = git('rev-parse', '--show-toplevel');
  if (top.status !== 0 || realpathSync(top.stdout.trim()) !== realpathSync(root)) {
    return { error: 'this tree is not a git repository of its own' };
  }
  if (git('rev-parse', '--verify', '-q', 'HEAD^{commit}').status !== 0) {
    return { error: 'no commit at HEAD' };
  }
  if (git('rev-parse', '--is-shallow-repository').stdout.trim() === 'true') {
    return { error: 'a shallow clone: the base branch history is cut' };
  }
  const ref = [`origin/${base}`, base].find((r) => git('rev-parse', '--verify', '-q',
    `${r}^{commit}`).status === 0);
  if (!ref) return { error: `no base branch: neither origin/${base} nor ${base} resolves` };
  const ahead = git('rev-list', '--first-parent', ref, '^HEAD');
  if (ahead.status !== 0) return { error: `git rev-list: ${ahead.stderr}` };
  const oldest = ahead.stdout.split('\n').filter(Boolean).pop();
  const at = oldest ? git('rev-parse', '--verify', '-q', `${oldest}^1`) : git('rev-parse', ref);
  if (at.status !== 0) return { error: `the fork of ${ref} is not found` };
  const fork = at.stdout.trim();
  const log = git('log', '--first-parent', '--format=%H', fork, '--', BASELINE_REL);
  if (log.status !== 0) return { error: `git log: ${log.stderr}` };
  const versions = [];
  for (const sha of log.stdout.split('\n').filter(Boolean)) {
    const shown = git('show', `${sha}:${BASELINE_REL}`);
    if (shown.status === 0) {
      versions.push({ sha: sha.slice(0, 12), baseline: JSON.parse(shown.stdout) });
    }
  }
  return { versions, base: ref, fork: fork.slice(0, 12) };
}

/** What the check does with a history and whether it runs in CI: judge, skip or fail. */
export function historyGate(history, ci) {
  const reason = history.error || (history.versions.length ? ''
    : `no commit of the base holds ${BASELINE_REL}`);
  if (!reason) return { verdict: 'judge', reason };
  return ci ? { verdict: 'fail', reason: `${reason}: the CI unit job checks out with `
    + 'fetch-depth: 0' } : { verdict: 'skip', reason: `no usable git history here (${reason})` };
}

const entryKey = (e) => JSON.stringify(e, ['field', 'count', 'pr', 'reason']);
const validRaise = (e) => Boolean(e) && typeof e === 'object' && typeof e.field === 'string'
  && Number.isInteger(e.count) && Number.isInteger(e.pr) && e.pr > 0
  && typeof e.reason === 'string' && e.reason.trim().length >= REASON_MIN;

/** What `newer` raises over `older` (labelled `sha`) without a raises entry new in `newer`. */
export function stepProblems(newer, older, sha) {
  const before = new Set((older.raises || []).map(entryKey));
  const declared = (newer.raises || []).filter((e) => validRaise(e) && !before.has(entryKey(e)));
  const problems = [];
  for (const [field, count] of Object.entries(newer.counts)) {
    if (!Object.hasOwn(older.counts, field) || count <= older.counts[field]) continue;
    if (declared.some((e) => e.field === field && e.count === count)) continue;
    problems.push(`${field}: ${count} is above ${older.counts[field]} at ${sha} with no raises `
      + 'entry naming the field, the count, the pull request and the reason');
  }
  return problems;
}

/**
 * The working tree's baseline judged against every version on the base chain (`versions`,
 * newest first): the tree against the newest, each version against the one before it, so a
 * rise on any first-parent step is found even when the tree equals the merge base.
 */
export function chainProblems(current, versions) {
  const canon = (b) => JSON.stringify(b);
  const committed = versions.length && canon(versions[0].baseline) === canon(current);
  const chain = (committed ? versions : [{ sha: 'the working tree', baseline: current },
    ...versions])
    .filter((v, i, all) => i === 0 || canon(v.baseline) !== canon(all[i - 1].baseline));
  return chain.slice(0, -1).flatMap((newer, i) => stepProblems(newer.baseline,
    chain[i + 1].baseline, chain[i + 1].sha).map((p) => `${p} (in ${newer.sha})`));
}

test('missing contract fields only fall (the ratchet)', () => {
  const base = readBaseline().counts;
  const now = pc.missingCounts(pc.contractMatrix(NODE_REGISTRY));
  assert.deepEqual(Object.keys(now).sort(), Object.keys(base).sort(), 'the same fields');
  const grown = Object.entries(now).filter(([f, n]) => n > base[f]).map(([f, n]) =>
    `${f}: ${n} > ${base[f]}`);
  assert.deepEqual(grown, [], 'a port or parameter without its contract: declare the field');
  const stale = Object.entries(now).filter(([f, n]) => n < base[f]).map(([f, n]) =>
    `${f}: ${n} < ${base[f]} (lower the baseline)`);
  assert.deepEqual(stale, [], 'a count fell: lower its baseline entry in the same change');
  assert.ok(Array.isArray(readBaseline().raises), 'the baseline carries its raises ledger');
});

test('R043: no first-parent step of the baseline on the base branch raised a count', (t) => {
  const history = baselineHistory();
  const gate = historyGate(history, process.env.GITHUB_ACTIONS === 'true');
  if (gate.verdict === 'fail') assert.fail(gate.reason);
  if (gate.verdict === 'skip') { t.skip(gate.reason); return; }
  const problems = chainProblems(readBaseline(), history.versions);
  t.diagnostic(`${history.versions.length} version(s) on ${history.base} from the fork `
    + `${history.fork} judged`);
  assert.deepEqual(problems, [], `a count rose; it may only fall:\n  ${problems.join('\n  ')}`);
});

// ----------------------------------------------------------- fixture repositories (R043)
// Ports that declare everything but `channels`: only port.channels is missing, once per port.
const CHANNELLESS = (n) => fixture([{ type: 't', outputs: [],
  inputs: Array.from({ length: n }, (_, i) => port({ id: `p${i}`, rate: 'audio',
    unconnected: 'silent', monitor: true, compact: true, version: 1 })), params: [] }]);
const baselineOf = (n, raises = []) => ({ note: 'fixture',
  counts: pc.missingCounts(pc.contractMatrix(CHANNELLESS(n))), raises });
const text = (b) => `${JSON.stringify(b, null, 2)}\n`;
const REASON = 'the new node ports have no channel count yet, filled in the next change';

/** The check as the test above runs it, on the repository `r`. */
const judge = (r, now) => {
  const history = baselineHistory({ root: r.dir, base: 'main' });
  const gate = historyGate(history, true);
  if (gate.verdict !== 'judge') return [gate.reason];
  const tree = readBaseline(r.dir);
  return [...treeProblems(pc.missingCounts(pc.contractMatrix(now)), tree.counts),
    ...chainProblems(tree, history.versions)];
};
/** The previous check: the tree's baseline against the merge base's alone. */
const oldCheck = (r) => {
  const history = baselineHistory({ root: r.dir, base: 'main' });
  const tree = readBaseline(r.dir);
  const mb = history.versions[0].baseline;
  return Object.entries(tree.counts).filter(([f, n]) => n > mb.counts[f]);
};

test('R043 fixture: a branch that raises port.channels in registry and baseline is refused', () => {
  const r = gitRepo();
  try {
    const base = r.commit('base', { [BASELINE_REL]: text(baselineOf(1)) });
    assert.deepEqual(judge(r, CHANNELLESS(1)), [], 'on the merge base the fixture passes');
    r.branch('feature');
    r.commit('raise', { [BASELINE_REL]: text(baselineOf(2)) });
    const problems = judge(r, CHANNELLESS(2));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0], new RegExp(`^port\\.channels: 2 is above 1 at ${base.slice(0, 12)}`));
  } finally { r.dispose(); }
});

test('R043 fixture: a later branch commit judged against an earlier raise is still refused', () => {
  const r = gitRepo();
  try {
    const base = r.commit('base', { [BASELINE_REL]: text(baselineOf(1)) });
    r.branch('feature');
    r.commit('raise', { [BASELINE_REL]: text(baselineOf(2)) });
    r.commit('other work', { 'x.txt': 'x' });
    const problems = judge(r, CHANNELLESS(2));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0], new RegExp(`at ${base.slice(0, 12)}`));
  } finally { r.dispose(); }
});

test('R043 fixture: a raise with a raises entry naming the pull request passes', () => {
  const r = gitRepo();
  try {
    r.commit('base', { [BASELINE_REL]: text(baselineOf(1)) });
    r.branch('feature');
    const entry = { field: 'port.channels', count: 2, pr: 4242, reason: REASON };
    r.commit('raise', { [BASELINE_REL]: text(baselineOf(2, [entry])) });
    assert.deepEqual(judge(r, CHANNELLESS(2)), []);
    for (const bad of [{ ...entry, reason: 'short' }, { ...entry, count: 3 },
      { ...entry, field: 'port.rate' }, { field: entry.field, count: 2, reason: REASON }]) {
      r.commit('edit', { [BASELINE_REL]: text(baselineOf(2, [bad])) });
      assert.equal(judge(r, CHANNELLESS(2)).length, 1, JSON.stringify(bad));
    }
  } finally { r.dispose(); }
});

test('R043 fixture: a rise on an intermediate base step is found though the tree equals the '
  + 'merge base; the previous check accepted it', () => {
  const r = gitRepo();
  try {
    r.commit('A', { [BASELINE_REL]: text(baselineOf(1)) });
    const b = r.commit('B undeclared raise', { [BASELINE_REL]: text(baselineOf(2)) });
    r.commit('C merge base', { 'x.txt': 'x' });
    r.branch('feature');
    r.commit('branch work', { 'y.txt': 'y' });
    assert.deepEqual(oldCheck(r), [], 'the previous check accepts: the tree equals the merge base');
    const problems = judge(r, CHANNELLESS(2));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0], new RegExp(`in ${b.slice(0, 12)}`));
  } finally { r.dispose(); }
});

test('R043 fixture: a normal falling baseline passes, with and without a branch', () => {
  const r = gitRepo();
  try {
    r.commit('A', { [BASELINE_REL]: text(baselineOf(3)) });
    r.commit('B falls', { [BASELINE_REL]: text(baselineOf(2)) });
    r.branch('feature');
    r.commit('falls again', { [BASELINE_REL]: text(baselineOf(1)) });
    assert.deepEqual(judge(r, CHANNELLESS(1)), []);
  } finally { r.dispose(); }
});

test('R043: a shallow clone, no repository or no history fails in CI and skips outside it', () => {
  const r = gitRepo();
  const shallow = mkdtempSync(path.join(os.tmpdir(), 'oscilla-shallow-'));
  const bare = mkdtempSync(path.join(os.tmpdir(), 'oscilla-nogit-'));
  try {
    r.commit('A', { [BASELINE_REL]: text(baselineOf(1)) });
    r.commit('B', { [BASELINE_REL]: text(baselineOf(1)) + ' ' });
    const clone = spawnSync('git', ['clone', '-q', '--depth', '1', `file://${r.dir}`,
      path.join(shallow, 'c')], { encoding: 'utf8' });
    assert.equal(clone.status, 0, clone.stderr);
    writeFileSync(path.join(bare, 'f'), 'x');
    for (const root of [path.join(shallow, 'c'), bare]) {
      const history = baselineHistory({ root, base: 'main' });
      assert.ok(history.error, `${root}: ${JSON.stringify(history)}`);
      assert.match(historyGate(history, true).reason, /fetch-depth: 0/);
      assert.equal(historyGate(history, true).verdict, 'fail');
      assert.equal(historyGate(history, false).verdict, 'skip');
    }
    assert.equal(historyGate({ versions: [], base: 'main', fork: 'x' }, true).verdict, 'fail');
    assert.equal(historyGate({ versions: [{}], base: 'main', fork: 'x' }, true).verdict, 'judge');
  } finally {
    r.dispose();
    rmSync(shallow, { recursive: true, force: true });
    rmSync(bare, { recursive: true, force: true });
  }
});

test('R043: the ledger is derived from fields: the repository baseline has an empty one', () => {
  assert.deepEqual(clone(readBaseline()).raises, []);
});
