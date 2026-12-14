// One meaning for Space and one shortcut list (ledger W5, ADR 0050):
//   - src/js/ui/shortcuts.js says, for every workspace, who owns Space (the instrument's Hold to
//     Play, the Studio transport, or nobody) and what the one Keyboard shortcuts dialog lists
//   - the Studio part of that list is graph-keys.js STUDIO_SHORTCUTS, in its order
//   - src/index.html has one shortcut dialog, opened from Help, the overflow menu and Studio
//   node --test tests/unit/v4-shortcuts.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { WORKSPACES } from '../../src/js/ui/app.js';
import { STUDIO_SHORTCUTS } from '../../src/js/ui/studio/graph-keys.js';
import { KEY_HELP } from '../../src/js/ui/studio/transport-view.js';
import {
  GLOBAL_SHORTCUTS, SOURCE_PANEL_WORKSPACES, SPACE_MEANING, SPACE_OWNER, WORKSPACE_LABELS,
  instrumentTakesSpace, isSpace, sequenceTakesSpace, shortcutHelp, spaceOwner,
} from '../../src/js/ui/shortcuts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

// Presets is the instrument's: Load readies it and says "Press Space to play it here" (review of
// #159), and the workspace does not change. U127: in the Sequencer Space plays the sequence
// (core/play-target.js PLAY_TARGET), no longer the instrument's tone.
const INSTRUMENT = ['playground', 'analyzer', 'filter', 'compare', 'synthesis', 'presets'];
const NONE = ['measure', 'experiments', 'learn', 'synth', 'about'];
const shown = (r) => (r.where ? `${r.keys} ${r.where}` : r.keys);

test('every workspace has exactly one Space owner, and every owner is known', () => {
  assert.deepEqual(Object.keys(SPACE_OWNER).sort(), [...WORKSPACES].sort());
  assert.deepEqual(Object.keys(WORKSPACE_LABELS).sort(), [...WORKSPACES].sort());
  for (const ws of INSTRUMENT) assert.equal(spaceOwner(ws), 'instrument', ws);
  assert.equal(spaceOwner('studio'), 'studio');
  assert.equal(spaceOwner('sequencer'), 'sequencer');
  for (const ws of NONE) assert.equal(spaceOwner(ws), null, ws);
  assert.equal(spaceOwner('bogus'), null);
  assert.equal(spaceOwner('__proto__'), null);
});

test('the instrument hears Space only in its own workspaces', () => {
  for (const ws of WORKSPACES) {
    assert.equal(instrumentTakesSpace(ws), INSTRUMENT.includes(ws), ws);
    assert.equal(sequenceTakesSpace(ws), ws === 'sequencer', ws);
  }
});

test('isSpace recognises the key by character or by code, nothing else', () => {
  assert.equal(isSpace({ key: ' ', code: 'Space' }), true);
  assert.equal(isSpace({ key: 'Unidentified', code: 'Space' }), true);
  assert.equal(isSpace({ key: ' ', code: '' }), true);
  assert.equal(isSpace({ key: 'Enter', code: 'Enter' }), false);
  assert.equal(isSpace(null), false);
});

test('the dialog names the Space meaning of the workspace in view', () => {
  for (const ws of WORKSPACES) {
    const h = shortcutHelp(ws);
    const owner = spaceOwner(ws);
    assert.equal(h.workspace, ws);
    assert.equal(h.title, WORKSPACE_LABELS[ws]);
    assert.deepEqual(h.space, SPACE_MEANING[owner || 'none'], ws);
  }
  // Studio's own table says the same as the model: one text for one meaning.
  const play = STUDIO_SHORTCUTS.find((s) => s.id === 'play-toggle');
  assert.equal(play.keys, SPACE_MEANING.studio.keys);
  assert.equal(play.text, SPACE_MEANING.studio.text);
});

test('Studio lists STUDIO_SHORTCUTS in order (Space first) and the timeline keys', () => {
  const h = shortcutHelp('studio');
  // The keyboard's rows (K026) follow Studio's own; tests/unit/midi/keyboard.test.mjs pins them.
  // The step grid's rows (W008, the Inspector's notes clip) too; ui-kind-step-grid pins them.
  const listed = [h.space, ...h.rows.filter((r) => !r.id.startsWith('keyboard-')
    && !r.id.startsWith('step-grid-'))]
    .map((r) => `${r.keys}|${r.text}`);
  assert.deepEqual(listed, STUDIO_SHORTCUTS.map((s) => `${s.keys}|${s.text}`));
  assert.equal(h.timeline, KEY_HELP);
});

test('a workspace lists only its own shortcuts, plus the global ones', () => {
  const studioIds = new Set(STUDIO_SHORTCUTS.map((s) => s.id));
  studioIds.delete('escape');
  studioIds.delete('focus-next');
  for (const ws of WORKSPACES) {
    const h = shortcutHelp(ws);
    // The global keys, less any the workspace's own rows already state (each key once).
    const own = new Set(h.rows.map(shown));
    assert.deepEqual(h.global, GLOBAL_SHORTCUTS.filter((g) => !own.has(shown(g))), ws);
    assert.ok(h.global.length > 0, ws);
    const ids = h.rows.map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length, `${ws}: duplicate rows`);
    if (ws !== 'studio') {
      assert.ok(!ids.some((id) => studioIds.has(id)), `${ws} lists Studio editing keys`);
      assert.equal(h.timeline, null, ws);
    }
    // The instrument's keys where Space is its Hold to Play or its Hold and Trigger are laid
    // out (the Sequencer's Source & Pattern panel, U127), nowhere else.
    const instrumentKeys = spaceOwner(ws) === 'instrument' || SOURCE_PANEL_WORKSPACES.includes(ws);
    assert.equal(ids.includes('trigger') && ids.includes('octave'), instrumentKeys, ws);
  }
  assert.ok(shortcutHelp('sequencer').rows.some((r) => r.id === 'sequencer-timeline'));
  // K003: the focused Sequencer timeline undoes and redoes, copies and pastes blocks. U127: Space
  // plays and stops the sequence there with the timeline focused (K003) or not, so it is the
  // Sequencer's Space meaning and no timeline row repeats it.
  const seq = Object.fromEntries(shortcutHelp('sequencer').rows.map((r) => [r.id, r]));
  assert.equal(seq['sequencer-space'], undefined);
  assert.equal(seq['sequencer-history'].keys, 'Ctrl/⌘ Z, Shift + Ctrl/⌘ Z');
  assert.equal(seq['sequencer-clipboard'].keys, 'Ctrl/⌘ C, Ctrl/⌘ V');
  assert.deepEqual(shortcutHelp('sequencer').space, { id: 'space', keys: 'Space',
    text: 'Přehrání / zastavení sekvence' }, 'with nothing focused Space plays the sequence');
  assert.equal(shortcutHelp('sequencer').space, SPACE_MEANING.sequencer);
  for (const ws of WORKSPACES.filter((w) => w !== 'sequencer')) {
    assert.ok(!shortcutHelp(ws).rows.some((r) => r.id.startsWith('sequencer-')), ws);
  }
  assert.ok(!shortcutHelp('playground').rows.some((r) => r.id === 'sequencer-timeline'));
  assert.ok(shortcutHelp('measure').rows.some((r) => r.id === 'measure-abort'));
});

test('review of #159: no row claims a Space for the compact Studio panel', () => {
  // Every focus target in that panel is a button, which keeps Space; nothing there reaches the
  // Studio transport by Space (tests/browser/navigation.cjs space-compact-studio-panel).
  for (const ws of WORKSPACES) {
    const h = shortcutHelp(ws);
    assert.ok(!h.rows.some((r) => r.id === 'studio-panel-space'), ws);
    if (ws !== 'studio') {
      assert.ok(![...h.rows, ...h.global].some((r) => /Studio/.test(`${shown(r)} ${r.text}`)), ws);
    }
  }
});

test('review of #159: no key is listed twice in one view', () => {
  for (const ws of WORKSPACES) {
    const h = shortcutHelp(ws);
    const keys = [h.space, ...h.rows, ...h.global].map(shown);
    assert.equal(new Set(keys).size, keys.length, `${ws}: ${keys.join(' | ')}`);
  }
  // Studio's table already has Esc and Tab; Measure's Esc row is the global one plus the abort.
  const ids = (ws) => shortcutHelp(ws).global.map((g) => g.id);
  assert.deepEqual(ids('studio'), ['palette', 'roving']);
  assert.deepEqual(ids('measure'), ['palette', 'roving', 'tab']);
  assert.match(shortcutHelp('measure').rows.find((r) => r.id === 'measure-abort').text,
    /^Stop immediately and abort a running measurement/);
  assert.deepEqual(ids('playground'), ['escape', 'palette', 'roving', 'tab']);
});

test('review of #159: keys are keys; where they apply is stated beside them', () => {
  for (const ws of WORKSPACES) {
    const h = shortcutHelp(ws);
    for (const r of [h.space, ...h.rows, ...h.global]) {
      assert.ok(!/ (on|in) |timeline:/.test(r.keys), `${ws} ${r.id}: prose in keys "${r.keys}"`);
      assert.ok(r.where === undefined || (typeof r.where === 'string' && r.where), r.id);
    }
  }
  assert.equal(SPACE_MEANING.instrument.keys, 'Space');
  assert.equal(SPACE_MEANING.instrument.where, '(hold)');
  // Podržet a hrát, Spustit and the frequency slider are not on screen in every instrument
  // workspace at every width: their rows say so ("kde jsou", "kde je"; U114) instead of
  // implying the control is there.
  const play = shortcutHelp('analyzer').rows;
  for (const id of ['trigger', 'octave']) {
    assert.match(play.find((r) => r.id === id).where, /kde (jsou|je)$/, id);
  }
});

test('review of #159: Studio keeps the note on keyboard paths; other workspaces have none', () => {
  assert.match(shortcutHelp('studio').note, /Every drag has a keyboard path: arrows move nodes, /);
  assert.match(shortcutHelp('studio').note, /focused timeline item/);
  for (const ws of WORKSPACES) if (ws !== 'studio') assert.equal(shortcutHelp(ws).note, null, ws);
});

test('review of #159: the stated rule is the one implemented', () => {
  // "The Play control of the workspace in view" was false where no Play control is shown
  // (Analyzer, Filter Lab, Compare and Presets at desktop width). No copy may say it.
  const adr = readdirSync(path.join(ROOT, '.ai/repo/adrs')).find((f) => f.startsWith('0050-'));
  // The ADR quotes the first wording once, as a rejected alternative: that section is not read.
  const whole = read(path.join('.ai/repo/adrs', adr));
  const from = whole.indexOf('## Alternatives rejected');
  const to = whole.indexOf('## Consequences');
  assert.ok(from > 0 && to > from, 'the ADR has both sections');
  const texts = { dialog: read('src/index.html'), guide: read('docs/v31/user-guide.md'),
    adr: whole.slice(0, from) + whole.slice(to), ledger: read('docs/v4/completion-ledger.md'),
    code: read('src/js/ui/shortcuts.js') };
  for (const [name, text] of Object.entries(texts)) {
    const flat = text.replace(/\s+/g, ' ');
    assert.ok(!/keyboard for (the|that workspace's) Play control/.test(flat), name);
    assert.ok(!/Play control you can see/.test(flat), name);
    assert.ok(!/Play control of the workspace in view/.test(flat), name);
  }
  const flatAdr = whole.replace(/\s+/g, ' ');
  assert.ok(!/status bar's Play is visible everywhere/.test(flatAdr), 'the status bar claim');
  assert.match(flatAdr, /narrow layout/);
  // Czech since pass 3 (U109, Q104): the dialog still says Space plays with no Play shown.
  assert.match(texts.dialog.replace(/\s+/g, ' '),
    /ať je ovládání přehrávání na obrazovce, nebo ne/);
});

test('index.html: one shortcut dialog, opened by Help, the overflow menu and Studio', () => {
  const html = read('src/index.html');
  const dialogs = html.split('<dialog').slice(1).filter((d) => d.split('</dialog>')[0]
    .includes('osc-shortcuts'));
  assert.equal(dialogs.length, 1, 'one dialog lists shortcuts');
  assert.ok(dialogs[0].startsWith(' class="osc-dialog') && dialogs[0].includes('id="osc-dlg-help"'));
  assert.ok(!html.includes('osc-dlg-studio-keys'), 'the Studio-only dialog is gone');
  for (const osc of ['header.help', 'header.shortcuts', 'studio.keys']) {
    const m = html.match(new RegExp(`data-osc="${osc.replace('.', '\\.')}"[\\s\\S]*?@click="([^"]+)"`));
    assert.ok(m, osc);
    assert.equal(m[1], "openDialog('help')", osc);
  }
});
