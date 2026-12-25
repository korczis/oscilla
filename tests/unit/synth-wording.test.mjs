// K059 (wording): the Synth's shipped copy names no product, brand or model and makes no
// "analog", "vintage", "warm" or "fat" claim (project.no-fake-science; design §10); the honest
// limits are said where the controls are: a set pulse width, a filter peak that does not
// self-oscillate, a sample-and-hold of a seeded source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import SEMI_MONO from '../../src/js/synth/panels/semi-mono.js';
// K209: the negation rules of the no-fake-science scan, one implementation (rules 1-3 there).
import { negated } from './no-fake-science.test.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const walk = (dir) => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? walk(p) : [p];
});
const html = readFileSync(join(ROOT, 'src/index.html'), 'utf8');
const synthMarkup = html.slice(html.indexOf('id="osc-view-synth"'),
  html.indexOf('<!-- ================= STUDIO (V3.1)'));
const learn = readFileSync(join(ROOT, 'src/js/data/learn.js'), 'utf8');
const learnSynth = learn.slice(learn.indexOf("id: 'semi-modular-voice'"));
// The shared synth-theme layer (F013, project.visual-identity-lock v4), once it exists.
const LAYER = existsSync(join(ROOT, 'src/js/ui/synth')) ? walk('src/js/ui/synth') : [];
const SOURCES = [...walk('src/js/synth'), ...LAYER, 'src/js/studio/nodes/instrument.js',
  'src/js/studio/adapters/instrument.js', 'src/js/studio/live-notes.js',
  // PR B: the engines' definitions, adapters and voice host (K090-K092, K121-K123).
  'src/js/studio/nodes/engines.js', 'src/js/studio/adapters/engines.js',
  'src/js/studio/adapters/voices.js',
  // The notes clip on the audio clock (K068), its steps in the Inspector (W008) and Record (K223).
  'src/js/studio/notes.js', 'src/js/studio/notes-grid.js', 'src/js/studio/notes-record.js',
  'src/js/studio/note-player.js', 'src/js/studio/timeline-compiler.js',
  'src/js/studio/clip-targets.js', 'src/js/studio/transport.js',
  'src/js/ui/studio/transport-bar.js', 'src/js/ui/studio/transport-commands.js',
  'src/js/ui/studio/transport-view.js', 'src/js/ui/studio/timeline-view.js',
  'src/js/ui/studio/inspector-steps.js',
  // K118: the MIDI file's codec, drum table and sentences.
  'src/js/midi/smf.js', 'src/js/midi/gm-drums.js', 'src/js/studio/midi-file.js',
  ...walk('src/js/ui/kinds').filter((p) => /\/(step-|record-switch)/.test(p))]
  .map((p) => [p, readFileSync(join(ROOT, p), 'utf8')]);

const BANNED = /\b(ms-?20|korg|arturia|moog|roland|kaoss\w*|ableton|elektron|dx-?7|tb-?303|tr-?808|minimoog|prophet|behringer)\b/i;
const CLAIMS = /\b(analog(?:ue)?|vintage|warm|fat|classic circuit)\b/i;
// The filter peak never self-oscillates (the honest limit); saying it does is a claim.
const SELF_OSC = /\bself-?oscillat(?:e|es|ed|ing|ion|ions)\b/i;
const RULES = [['product name', BANNED], ['analog/vintage/warm/fat claim', CLAIMS],
  ['self-oscillation claim', SELF_OSC]];

/** Claims in a text: [{ kind, phrase, line }], a phrase a negation governs excepted. */
function wordingClaims(text) {
  const hits = [];
  for (const [kind, re] of RULES) {
    for (const m of text.matchAll(new RegExp(re.source, 'gi'))) {
      if (negated(text, m.index, m[0].length)) continue;
      hits.push({ kind, phrase: m[0], line: text.slice(0, m.index).split('\n').length });
    }
  }
  return hits;
}
const describe = (p, hits) => hits.map((h) => `${p}:${h.line} ${h.kind} "${h.phrase}"`).join('; ');

test('no product name and no analog / vintage / warm / fat claim in Synth copy', () => {
  assert.ok(learnSynth.length > 100, 'the Learn topic exists');
  for (const [p, text] of [...SOURCES, ['src/index.html#synth', synthMarkup],
    ['src/js/data/learn.js#semi-modular-voice', learnSynth.slice(0, 4000)]]) {
    const hits = wordingClaims(text);
    assert.deepEqual(hits, [], describe(p, hits));
  }
});

test('fixtures: the scan refuses a claim and passes its negated form (K209)', () => {
  const refused = [
    ['Sounds like a Moog ladder.', 'product name', 'Moog'],
    ['Rich analog warmth in every patch.', 'analog/vintage/warm/fat claim', 'analog'],
    ['A fat vintage bass voice.', 'analog/vintage/warm/fat claim', 'fat'],
    ['The biquad filter self-oscillates at high resonance.', 'self-oscillation claim',
      'self-oscillates'],
    // A negation in an earlier clause does not excuse it.
    ['No account needed and the filter self-oscillates.', 'self-oscillation claim',
      'self-oscillates'],
  ];
  for (const [text, kind, phrase] of refused) {
    const hits = wordingClaims(text);
    assert.ok(hits.some((h) => h.kind === kind && h.phrase === phrase), `refused: ${text}`);
  }
  const passed = [
    'No analog warmth is modelled.', 'This is not a Moog emulation.',
    'The biquad filter does not self-oscillate.', 'Not vintage, not warm: a digital voice.',
    'The filter peak never self-oscillates.',
  ];
  for (const text of passed) assert.deepEqual(wordingClaims(text), [], `passed: ${text}`);
});

test('a refusal names the file, the line and the matched words', () => {
  const hits = wordingClaims('first line\nsecond line has analog warmth');
  assert.deepEqual(hits.map((h) => [h.line, h.phrase]), [[2, 'analog']]);
  assert.equal(describe('src/x.js', hits), 'src/x.js:2 analog/vintage/warm/fat claim "analog"');
});

test('the honest limits are stated with the controls they limit', () => {
  const all = SOURCES.map(([, t]) => t).join('\n');
  assert.match(all, /Pulse width is set, not modulated/);
  // Czech since Czech pass 2 (Q104); the filter note is split over a string concatenation.
  assert.match(all, /nepřejde[\s'+]*do samooscilace/);
  assert.match(all, /nevzorkuje žádný vstup/);
  assert.match(all, /0\.95|SAFE_NYQUIST_FACTOR/);
  assert.ok(synthMarkup.includes(`>${SEMI_MONO.title}<`), 'the markup states the voice title');
});
