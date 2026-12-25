// E057: every capture script launches Chromium from the one exported list of launch arguments
// (scripts/visual-launch.mjs). The scan reads every scripts/**/*.mjs: a file that calls
// `chromium.launch` must import LAUNCH_ARGS from visual-launch.mjs and pass it (spread) as the
// call's `args`; any other literal list, flag string or variable is refused. A fixture with its
// own list proves the refusal, and the scan must find the known captures.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { LAUNCH_ARGS } from '../../scripts/visual-launch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPTS = path.join(ROOT, 'scripts');
const KNOWN_CAPTURES = ['social-assets.mjs', 'visual-compare.mjs', 'visual-measure.mjs',
  'visual-studio.mjs', 'visual-synth.mjs'];

/** Every .mjs under dir, recursively. */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : (name.endsWith('.mjs') ? [full] : []);
  });
}

/** The text of each `chromium.launch(...)` call (balanced parentheses) in a source. */
function launchCalls(src) {
  const calls = [];
  const re = /chromium\s*\.\s*launch\s*\(/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < src.length && depth > 0; i += 1) {
      if (src[i] === '(') depth += 1;
      else if (src[i] === ')') depth -= 1;
    }
    calls.push(src.slice(re.lastIndex, i - 1));
  }
  return calls;
}

/** The refusals for one capture script's source (empty when it uses the exported list). */
export function launchViolations(src) {
  const calls = launchCalls(src);
  if (calls.length === 0) return [];
  const out = [];
  if (!/import\s*\{[^}]*\bLAUNCH_ARGS\b[^}]*\}\s*from\s*'\.\/visual-launch\.mjs'/.test(src)) {
    out.push('does not import LAUNCH_ARGS from ./visual-launch.mjs');
  }
  for (const call of calls) {
    const withoutSpread = call.replace(/\[\s*\.\.\.LAUNCH_ARGS\s*\]/g, '');
    if (!/args\s*:\s*\[\s*\.\.\.LAUNCH_ARGS\s*\]/.test(call) || /['"`]--/.test(withoutSpread)
      || /args\s*:\s*\[/.test(withoutSpread)) {
      out.push(`chromium.launch(${call.trim()}) does not pass exactly LAUNCH_ARGS as its args`);
    }
  }
  return out;
}

test('the exported list is frozen and keeps the autoplay policy', () => {
  assert.ok(Object.isFrozen(LAUNCH_ARGS));
  assert.ok(LAUNCH_ARGS.includes('--autoplay-policy=no-user-gesture-required'));
});

// E079: with partial raster on, a page has two stable pictures (SYN desktop-bay-light: 34 px and
// 800 to 807 faint ones off on CI, the knobs' markup unchanged). The flag removes the second one;
// this test refuses the list without it, so nobody drops it as unexplained.
test('partial raster is off in every capture (E079)', () => {
  assert.ok(LAUNCH_ARGS.includes('--disable-partial-raster'));
});

test('every script that launches Chromium passes the exported list', () => {
  const launching = walk(SCRIPTS).filter((f) => launchCalls(readFileSync(f, 'utf8')).length > 0);
  const names = launching.map((f) => path.relative(SCRIPTS, f));
  for (const known of KNOWN_CAPTURES) assert.ok(names.includes(known), `scan misses ${known}`);
  for (const f of launching) {
    assert.deepEqual(launchViolations(readFileSync(f, 'utf8')), [], path.relative(ROOT, f));
  }
});

test('a capture with its own literal list is refused', () => {
  const own = `import { LAUNCH_ARGS } from './visual-launch.mjs';
    const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });`;
  assert.ok(launchViolations(own).length > 0);
  const noImport = `const b = await chromium.launch({ args: [...LAUNCH_ARGS] });`;
  assert.ok(launchViolations(noImport).length > 0);
  const extra = `import { LAUNCH_ARGS } from './visual-launch.mjs';
    await chromium.launch({ args: [...LAUNCH_ARGS, '--disable-gpu'] });`;
  assert.ok(launchViolations(extra).length > 0);
  const bare = `import { LAUNCH_ARGS } from './visual-launch.mjs';
    await chromium.launch({});`;
  assert.ok(launchViolations(bare).length > 0);
  const good = `import { LAUNCH_ARGS } from './visual-launch.mjs';
    await chromium.launch(PLAY ? { args: [...LAUNCH_ARGS] } : {});`;
  assert.deepEqual(launchViolations(good), []);
});
