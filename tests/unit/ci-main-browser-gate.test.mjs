// R067: main's browser gate keeps a margin over the longest chain it has measured. WebKit's
// `npm run test:browser` took 44-60 min on main's last twelve Main checks runs, and the
// 60-minute step bound cut it at d7b99722a (run 49098561526): main read red with every suite
// passing so far. The two suites left at the cut (journeys, iphone) take 5.2-6.5 min, so that
// chain is about 67 min. The step bound is the longest chain x 1.2, and the job's bound covers
// every step's bound plus 5 min for the unbounded ones (checkout, setup-node, npm ci, upload).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// The longest WebKit chain main has measured, in minutes: run 49098561526 was cut at 60 with
// journeys and iphone (5.2 min in run 49091918866, 6.5 in 48999351509) still to run.
export const LONGEST_MEASURED_MIN = 67;

// The browser job's text: from `  browser:` to the next job at two spaces.
export function browserJob(workflow) {
  const at = workflow.indexOf('\n  browser:\n');
  if (at < 0) return '';
  return workflow.slice(at + 1).split(/\n {2}[a-z][\w-]*:\n/)[0];
}

// Every reason the job's bounds leave no margin; empty when they do.
export function gateMarginProblems(job, longest = LONGEST_MEASURED_MIN) {
  const jobMin = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(job)?.[1]);
  if (!(jobMin > 0)) return ['the browser job has no timeout-minutes'];
  const steps = job.split(/\n {6}- /).slice(1);
  const stepMin = (s) => Number(/^ {8}timeout-minutes: (\d+)$/m.exec(s)?.[1] ?? 0);
  const chain = steps.find((s) => /npm run test:browser/.test(s));
  if (!chain) return ['no step runs npm run test:browser'];
  const problems = [];
  const want = Math.ceil(longest * 1.2);
  if (stepMin(chain) < want) {
    problems.push(`the test:browser step's ${stepMin(chain) || 'missing'} min bound is under`
      + ` ${want} (the longest measured ${longest} min x 1.2)`);
  }
  const sum = steps.reduce((n, s) => n + stepMin(s), 0);
  if (sum + 5 > jobMin) {
    problems.push(`the steps' bounds (${sum} min) and 5 min for the unbounded steps outlast`
      + ` the job's ${jobMin}`);
  }
  return problems;
}

test('R067: main\'s browser gate keeps a margin over its longest measured chain', () => {
  const main = readFileSync(path.join(ROOT, '.github/workflows/main-checks.yml'), 'utf8');
  const job = browserJob(main);
  assert.ok(job.includes('npm run test:browser'), 'the browser job is found');
  assert.deepEqual(gateMarginProblems(job), []);
  // Proven against the definition that lost run 49098561526: a 60-minute step in a 90-minute job.
  const before = job
    .replace(/^ {4}timeout-minutes: \d+$/m, '    timeout-minutes: 90')
    .replace(/(npm run test:browser[^\n]*\n {8}timeout-minutes: )\d+/, (_, head) => `${head}60`);
  assert.deepEqual(gateMarginProblems(before), [
    'the test:browser step\'s 60 min bound is under 81 (the longest measured 67 min x 1.2)',
    'the steps\' bounds (88 min) and 5 min for the unbounded steps outlast the job\'s 90',
  ]);
  const tight = job.replace(/^ {4}timeout-minutes: \d+$/m, '    timeout-minutes: 100');
  assert.match(gateMarginProblems(tight).join(), /outlast the job's 100/, 'no job margin');
  assert.deepEqual(gateMarginProblems(job.replace(/npm run test:browser/g, 'true')),
    ['no step runs npm run test:browser']);
  assert.deepEqual(gateMarginProblems(''), ['the browser job has no timeout-minutes']);
});
