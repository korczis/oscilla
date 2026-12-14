// K097: the XY performance pad. The xy-pad node type (registry, ports, the scale-quantised
// pitch of nodes/instrument.js xyDegree over core/music.js SCALE_MODES), its runtime adapter
// (three ConstantSources, census 0 after stop), its live events (studio/live-notes.js: the gate
// opens on touch and closes on release), the XY pad kind (ui/kinds/xy-pad.js createXyModel: the
// gate closes on release, blur, hide and Escape, and a pad its place hid keeps it, U142; a second
// touch sets Y only; keys), the XY tab
// as a module of the Synth panel, Y into its target through a CONTROL edge, and the XY presets
// as ordinary patches (studio/patches.js, category 'xy' and a scale), each one undoable BATCH.
// A document holding the type is refused by name by a registry without it (rollback).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_NAMES, SCALE_MODES, scaleNote } from '../../src/js/core/music.js';
import { xyFromPoint } from '../../src/js/charts/drag-math.js';
import {
  NODE_DEFINITIONS, NODE_REGISTRY as R, createNodeRegistry,
} from '../../src/js/studio/registry.js';
import { KEYS_PITCH_RANGE, xyDegree } from '../../src/js/studio/nodes/instrument.js';
import { NODE_ADAPTERS } from '../../src/js/studio/adapters/nodes.js';
import { createLiveNotes, keysGatedEnvelopes, liveModel } from '../../src/js/studio/live-notes.js';
import { importPatch, serializePatch } from '../../src/js/studio/patches.js';
import { importStudio } from '../../src/js/studio/migrate.js';
import { serializeStudio } from '../../src/js/studio/schema.js';
import { createStudioRuntime } from '../../src/js/studio/runtime.js';
import { AudioEngine } from '../../src/js/audio/audio-engine.js';
import PANEL from '../../src/js/synth/panels/semi-mono.js';
import { SOURCE_RANGES } from '../../src/js/synth/panel.js';
import { panelCables } from '../../src/js/synth/normals.js';
import { decodeSynthLink } from '../../src/js/core/url-state-synth.js';
import { PRESETS } from '../../src/js/synth/presets.js';
import {
  XY_CATEGORY, XY_RECIPES, xyCablesAction, xyPatchAction, xyPatchOf, xyPatched,
  xyPresetPatch, xyTarget, xyTargetAction, xyTargets,
} from '../../src/js/synth/xy.js';
import { panelEdges } from '../../src/js/synth/normals.js';
import { createXyModel } from '../../src/js/ui/kinds/xy-pad.js';
import { createFakeAudioEnv } from './sequencer-fake-audio.mjs';
import { panelStore } from './synth-fixture.mjs';

const PAD = { mode: 'major', key: 'C', octave: 4, span: 1, glide: 0 };
// A user's own Pitch and Gate cables from the pad into the voice (no built-in preset makes them
// since K183's review F3: they replace the keyboard's normals).
const XY_VOICE = [['xy.pitch', 'vco1.pitch'], ['xy.pitch', 'vco2.pitch'], ['xy.gate', 'eg1.gate'],
  ['xy.gate', 'eg2.gate']];

// ---------------------------------------------------------------- the node type

test('the xy-pad type: X, Y and Pitch CONTROL outputs, a Gate TRIGGER, its scale parameters', () => {
  const d = R.get('xy-pad');
  assert.ok(d, 'registered in the one registry');
  assert.deepEqual(d.outputs.map((p) => [p.id, p.type]), [['x', 'CONTROL'], ['y', 'CONTROL'],
    ['pitch', 'CONTROL'], ['gate', 'TRIGGER']]);
  assert.deepEqual(d.inputs, []);
  assert.deepEqual(R.param('xy-pad', 'mode').options.map((o) => o[0]), Object.keys(SCALE_MODES));
  assert.deepEqual(R.param('xy-pad', 'key').options.map((o) => o[0]), NOTE_NAMES);
  assert.equal(d.category, 'MODULATION');
  assert.equal(d.capabilities.notes, true);
  assert.equal(NODE_ADAPTERS['xy-pad'].compiler, d.compiler);
  assert.equal(typeof d.summary(R.defaults('xy-pad')), 'string');
});

test('x maps to the scale degrees of each mode exactly, in equal cells, the top key closing', () => {
  for (const [mode, steps] of Object.entries(SCALE_MODES)) {
    for (const span of [1, 2, 3]) {
      for (const key of ['C', 'F#', 'A']) {
        const p = { ...PAD, mode, key, span, octave: 3 };
        const n = span * steps.length + 1;
        assert.equal(xyDegree(0.5, p).steps, n);
        const root = 12 * 4 + NOTE_NAMES.indexOf(key);
        for (let i = 0; i < n; i++) {
          const want = root + 12 * Math.floor(i / steps.length) + steps[i % steps.length];
          for (const x of [i / n + 1e-9, (i + 0.5) / n, (i + 1) / n - 1e-9]) {
            const d = xyDegree(x, p);
            assert.equal(d.index, i, `${mode} ${key} span ${span} x ${x}`);
            assert.equal(d.note, want, `${mode} ${key} step ${i}`);
            assert.equal(d.degree, (i % steps.length) + 1);
            assert.equal(d.pitch, (want - 69) / 12, '1.00 oct per octave from A4');
          }
        }
        assert.equal(xyDegree(0, p).note, root, 'x 0: the key');
        assert.equal(xyDegree(1, p).note, root + 12 * span, 'x 1: the key at the top');
      }
    }
  }
  assert.equal(xyDegree(-3, PAD).index, 0, 'clamped below');
  assert.equal(xyDegree(7, PAD).index, 7, 'clamped above');
  assert.equal(xyDegree(0.5, { ...PAD, mode: 'minor-pentatonic', key: 'A' }).name, 'E5');
  assert.deepEqual(scaleNote(9, { mode: 'dorian', key: 'D', octave: 3 }),
    { note: 50 + 12 + 3, degree: 3, up: 1 });
  const top = xyDegree(1, { ...PAD, octave: 5, span: 4, key: 'B' });
  assert.ok(top.pitch <= KEYS_PITCH_RANGE[1], 'the widest span stays inside the pitch range');
});

// ---------------------------------------------------------------- the adapter

function setup(sampleRate) {
  const fx = createFakeAudioEnv({ sampleRate });
  const engine = new AudioEngine({ env: fx.env });
  assert.ok(engine.init(), 'engine.init');
  if (engine.limiterFeed) engine.limiterFeed.infrastructure = true;
  return { ...fx, engine, runtime: createStudioRuntime({ engine }) };
}
const last = (p) => p.events[p.events.length - 1];

for (const sr of [44100, 48000]) {
  test(`the adapter at ${sr} Hz: X, Y glide, the pitch steps; the census is 0 after stop`,
    async () => {
      const st = panelStore();
      const m = st.getModel();
      const pad = PANEL.resolve(m).get('xy');
      assert.equal(st.dispatch(xyCablesAction(m, PANEL, [...XY_VOICE,
        ['xy.y', 'lpf.frequency']]).action).ok, true);
      const s = setup(sr);
      assert.equal(s.runtime.apply(liveModel(st.getModel())).ok, true);
      assert.equal(s.runtime.start().ok, true);
      const h = s.runtime.nodes.get(pad.id);
      assert.equal(h.status, 'ready');
      assert.deepEqual(h.outputRange, { x: SOURCE_RANGES['xy-pad'].x.range,
        y: SOURCE_RANGES['xy-pad'].y.range, pitch: SOURCE_RANGES['xy-pad'].pitch.range },
      'the panel sizes cables from the ranges the adapter declares');
      const r = h.move(1, 0.5, 0.25);
      assert.equal(r.note, xyDegree(0.5, pad.params).note);
      assert.equal(last(h.outputs.pitch.offset).value, r.pitch);
      assert.equal(last(h.outputs.pitch.offset).ramp, 'set', 'no glide by default');
      assert.deepEqual([last(h.outputs.x.offset).ramp, last(h.outputs.y.offset).value],
        ['target', 0.25], 'X and Y glide: no step, no click');
      h.update({ glide: 0.3 }, null, {});
      h.move(1.1, 0.9, 0.3, { legato: true });
      assert.equal(last(h.outputs.pitch.offset).ramp, 'target', 'legato steps glide');
      assert.ok(Math.abs(last(h.outputs.pitch.offset).tau - 0.1) < 1e-12, 'Glide / 3');
      s.advance(0.2);
      const done = s.runtime.stop();
      s.advance(0.3);
      assert.deepEqual(await done, { nodes: 0, sources: 0, engineNodes: 0, engineSources: 0 });
    });
}

// ---------------------------------------------------------------- live events

function fakeRun(model) {
  const log = [];
  const handles = new Map();
  for (const n of model.graph.nodes) {
    if (n.type === 'xy-pad') {
      handles.set(n.id, { move: (t, x, y, o) => {
        log.push(['move', t, x, y, o.legato]);
        return { ...xyDegree(x, n.params), x, y };
      } });
    } else if (n.type === 'envelope') {
      handles.set(n.id, { gate: (t) => log.push(['gate', n.id, t]),
        release: (t) => log.push(['release', n.id, t]) });
    }
  }
  return { live: createLiveNotes({ getModel: () => model, handleOf: (id) => handles.get(id) }),
    log };
}

test('the gate opens at a touch, moves are legato, release closes it; all-off releases', () => {
  const st = panelStore();
  st.dispatch(xyCablesAction(st.getModel(), PANEL, XY_VOICE).action);
  const m = st.getModel();
  const pad = PANEL.resolve(m).get('xy').id;
  const { live, log } = fakeRun(m);
  const egs = keysGatedEnvelopes(m);
  assert.equal(egs.size, 2, 'the pad-gated envelopes are closed at arm, as the keys ones');
  assert.equal(live.event(pad, { kind: 'move', x: 0.1, y: 0.2, at: 1 }).held, 0,
    'a cursor move with no touch opens no gate');
  const on = live.event(pad, { kind: 'on', x: 0.5, y: 0.5, at: 2 });
  assert.equal(on.held, 1);
  live.event(pad, { kind: 'move', x: 0.9, y: 0.5, at: 3 });
  assert.equal(log.filter((x) => x[0] === 'gate').length, 2, 'one gate per envelope');
  assert.deepEqual(log.filter((x) => x[0] === 'move').map((x) => x[4]), [false, false, true]);
  assert.deepEqual(live.held(), [xyDegree(0.9, m.graph.nodes.find((n) => n.id === pad).params)
    .note]);
  live.event(pad, { kind: 'off', at: 4 });
  assert.equal(log.filter((x) => x[0] === 'release' && x[2] === 4).length, 2);
  assert.deepEqual(live.held(), []);
  live.event(pad, { kind: 'on', x: 0.5, y: 0.5, at: 5 });
  assert.equal(live.allOff(6), 1);
  assert.equal(log.filter((x) => x[0] === 'release' && x[2] === 6).length, 2);
  assert.equal(live.event(pad, { kind: 'off', at: 7 }).released, 0, 'nothing held twice');
  assert.ok(liveModel(m).graph.nodes.some((n) => n.id === pad), 'the armed model plays it');
});

// ---------------------------------------------------------------- the kind

const X = { key: 'x', label: 'Pitch', type: 'integer', min: 0, max: 7, step: 1, default: 3 };
const Y = { key: 'y', label: 'Y', type: 'number', min: 0, max: 1, default: 0.5 };

function kind() {
  const log = [];
  const model = createXyModel({ x: X, y: Y,
    onPreview: (v) => log.push(['preview', v.x, v.y]),
    onCommit: (v, why) => log.push(['commit', v.x, v.y, why]),
    onGate: (open, v, why) => log.push(['gate', open, why]) });
  return { model, log, gates: () => log.filter((x) => x[0] === 'gate').map((x) => x.slice(1)) };
}

test('the kind: a touch opens the gate, a drag previews, the release commits once', () => {
  const { model, log, gates } = kind();
  model.down(1, 0.3, 0.8);
  assert.deepEqual(model.value, { x: 2, y: 0.8 }, 'an integer axis: equal cells');
  model.move(1, 0.99, 0.1);
  model.move(1, 0.5, 0.4);
  assert.equal(log.filter((x) => x[0] === 'commit').length, 0, 'no commit during the drag');
  model.up(1);
  assert.deepEqual(gates(), [[true, 'touch'], [false, 'release']]);
  assert.deepEqual(log.filter((x) => x[0] === 'commit'), [['commit', 4, 0.4, 'release']]);
  assert.deepEqual(model.fraction(), { x: 4.5 / 8, y: 0.4 }, 'the cursor at the cell centre');
  assert.deepEqual(xyFromPoint(150, 20, { x: 100, y: 0, w: 200, h: 100 }), { x: 0.25, y: 0.8 });
  assert.deepEqual(xyFromPoint(-5, 500, { x: 0, y: 0, w: 10, h: 10 }), { x: 0, y: 0 });
});

for (const reason of ['blur', 'hide', 'escape']) {
  test(`the kind: ${reason} releases a held touch, once`, () => {
    const { model, gates } = kind();
    model.down(1, 0.5, 0.5);
    model.down(2, 0.1, 0.9);
    assert.equal(model.end(reason), true);
    assert.equal(model.gated, false);
    assert.equal(model.end(reason), false, 'nothing to release twice');
    model.up(1);
    assert.deepEqual(gates(), [[true, 'touch'], [false, reason]]);
  });
}

test('the kind: a second touch sets Y only; the gate stays open until the last lifts', () => {
  const { model, gates } = kind();
  model.down(1, 0.1, 0.1);
  model.down(2, 0.9, 0.7);
  assert.deepEqual(model.value, { x: 0, y: 0.7 });
  model.move(2, 0.9, 0.2);
  assert.deepEqual(model.value, { x: 0, y: 0.2 });
  model.up(1);
  assert.equal(model.gated, true);
  model.up(2);
  assert.deepEqual(gates(), [[true, 'touch'], [false, 'release']]);
});

test('the kind: keys move the cursor (arrows, Shift fine, PageUp/PageDown, Home/End), Enter '
  + 'gates, a reset returns to the defaults', () => {
  const { model, gates } = kind();
  model.key('ArrowRight');
  model.key('ArrowUp');
  assert.deepEqual(model.value, { x: 4, y: 0.51 });
  model.key('ArrowUp', true);
  assert.equal(model.value.y, 0.511, 'Shift: a tenth of a step');
  model.key('PageDown');
  assert.equal(Math.round(model.value.y * 1000), 411);
  model.key('End');
  model.key('ArrowLeft');
  assert.equal(model.value.x, 6);
  model.key('Home');
  assert.equal(model.value.x, 0);
  assert.equal(model.key('ArrowDown', false, 'x'), true, 'a slider steps its own axis');
  assert.equal(model.value.x, 0, 'clamped at the low end');
  assert.equal(model.key('q'), false);
  model.gate(true);
  model.gate(true);
  model.gate(false);
  assert.deepEqual(gates(), [[true, 'touch'], [false, 'release']]);
  model.reset();
  assert.deepEqual(model.value, { x: 3, y: 0.5 });
});

// ---------------------------------------------------------------- the XY tab on the panel

test('the XY tab: the pad is a module of the Synth panel, unpatched until the voice is', () => {
  assert.ok(PANEL.tabs.some((t) => t.id === 'xy' && t.label === 'XY'));
  assert.deepEqual(PANEL.modulesOf('xy').map((m) => [m.id, m.node]), [['xy', 'xy-pad']]);
  assert.ok(!PANEL.normals.some((n) => n.from.startsWith('xy.')), 'no normals: cables only');
  const st = panelStore();
  const m = st.getModel();
  assert.ok(PANEL.resolve(m).get('xy'), 'inserted with the panel');
  assert.equal(xyPatched(m, PANEL), false);
  const r = st.dispatch(xyCablesAction(m, PANEL, XY_VOICE).action);
  assert.equal(r.ok, true);
  assert.equal(xyPatched(st.getModel(), PANEL), true);
  const props = st.getModel().graph.edges.find((e) => e.to.node === PANEL.resolve(m)
    .get('vco1').id && e.to.port === 'pitch').props;
  assert.deepEqual([props.depth, props.polarity, props.mapping], [6, 'bipolar', 'linear'],
    'the pad pitch tracks 1.00 oct per octave, as the keyboard normal it replaces');
  assert.ok(!st.getModel().graph.edges.some((e) => e.id === `${PANEL.instance}-n1`),
    'the cable broke the keyboard pitch normal');
  st.undo();
  assert.equal(serializeStudio(st.getModel()), serializeStudio(m), 'one undo restores it all');
  const link = decodeSynthLink('#m=synth&yt=xy&yc=xy.pitch>vco1.pitch', PANEL, PRESETS);
  assert.equal(link.ok, true, link.reason);
  assert.equal(link.link.tab, 'xy');
});

test('Y maps onto the target range through its CONTROL edge; moving Y is one BATCH', () => {
  const st = panelStore();
  const m0 = st.getModel();
  const targets = xyTargets(PANEL).map((t) => t.id);
  assert.ok(targets.includes('lpf.frequency') && targets.includes('hpf.frequency'));
  assert.ok(!targets.some((t) => /\.(pitch|fm)$/.test(t)), 'no pitch input is a timbre target');
  assert.equal(st.dispatch(xyTargetAction(m0, PANEL, 'lpf.frequency').action).ok, true);
  const m1 = st.getModel();
  assert.equal(xyTarget(m1, PANEL), 'lpf.frequency');
  const e = m1.graph.edges.find((x) => x.from.node === PANEL.resolve(m1).get('xy').id
    && x.from.port === 'y');
  assert.deepEqual([e.props.polarity, e.props.mapping], ['unipolar', 'log']);
  // The compiler's edge law (compiler.js computeBases): range [lo, hi] onto [0, depth] octaves.
  const [lo, hi] = SOURCE_RANGES['xy-pad'].y.range;
  const oct = (y) => ((e.props.depth - 0) / (hi - lo)) * (y - lo) + e.props.offset;
  assert.deepEqual([oct(0), oct(1)], [0, e.props.depth], 'Y 0 is the knob, Y 1 depth octaves up');
  assert.ok(e.props.depth > 0);
  const r = st.dispatch(xyTargetAction(m1, PANEL, 'hpf.frequency').action);
  assert.equal(r.ok, true);
  const m2 = st.getModel();
  assert.equal(xyTarget(m2, PANEL), 'hpf.frequency');
  assert.ok(m2.graph.edges.some((x) => x.id === `${PANEL.instance}-n22`),
    'the low-pass normal the old cable broke is back');
  st.undo();
  assert.equal(serializeStudio(st.getModel()), serializeStudio(m1), 'one entry');
  assert.equal(xyTargetAction(m1, PANEL, 'lpf.frequency').action.steps.length, 0, 'same jack');
});

// ---------------------------------------------------------------- presets are patches

test('each XY preset is an ordinary patch: category xy, its scale, the panel and its cables', () => {
  for (const recipe of XY_RECIPES) {
    const st = panelStore();
    const m0 = st.getModel();
    const patch = xyPresetPatch(m0, PANEL, recipe);
    assert.equal(patch.kind, 'oscilla-patch');
    assert.equal(patch.category, XY_CATEGORY);
    assert.deepEqual(patch.scale, recipe.scale);
    const again = importPatch(JSON.parse(serializePatch(patch)));
    assert.equal(again.ok, true, again.errors && again.errors[0].message);
    assert.deepEqual([again.patch.category, again.patch.scale], [XY_CATEGORY, recipe.scale],
      'the fields survive the library round trip');
    assert.deepEqual(serializeStudio(st.getModel()), serializeStudio(m0), 'making it edits nothing');
    const a = xyPatchAction(m0, PANEL, patch);
    assert.equal(a.action.type, 'BATCH');
    assert.equal(st.dispatch(a.action).ok, true, recipe.id);
    const m1 = st.getModel();
    const pad = PANEL.resolve(m1).get('xy');
    assert.deepEqual([pad.params.mode, pad.params.key], [recipe.scale.mode, recipe.scale.key]);
    for (const [k, v] of recipe.values) assert.equal(pad.params[k.split('.')[1]], v, k);
    assert.equal(xyTarget(m1, PANEL), recipe.y);
    // K183 review F3: no Pitch or Gate cable, the keys' normals live, the amounts kept.
    assert.equal(xyPatched(m1, PANEL), false, `${recipe.id}: no Pitch or Gate cable`);
    const cables = panelCables(m1, PANEL).map((c) => `${c.from}>${c.to}`);
    assert.deepEqual(cables, [`xy.y>${recipe.y}`], `${recipe.id}: Y's cable alone`);
    const { normals } = panelEdges(m1, PANEL);
    assert.deepEqual(['n1', 'n2', 'n3', 'n4'].filter((n) => normals.has(n)),
      ['n1', 'n2', 'n3', 'n4'], `${recipe.id}: the keys' Pitch and Gate normals are live`);
    const base = PRESETS.find((x) => x.id === recipe.base);
    for (const am of PANEL.amounts.filter((x) => x.to.includes(recipe.y))) {
      const want = base.amounts[am.id];
      if (want === undefined) continue;
      const e = m1.graph.edges.find((x) => x.from.node === PANEL.resolve(m1)
        .get(am.source.split('.')[0]).id && am.to.some((t) => {
        const [mod, port] = t.split('.');
        return x.to.node === PANEL.resolve(m1).get(mod).id && x.to.port === port;
      }));
      assert.ok(e, `${recipe.id}: ${am.id}'s normal is there`);
      assert.equal(e.props.depth, want, `${recipe.id}: ${am.id} keeps the base preset's depth`);
    }
    st.undo();
    assert.equal(serializeStudio(st.getModel()), serializeStudio(m0), `${recipe.id}: one undo`);
  }
  assert.ok(XY_RECIPES.every((r) => !/korg|kaoss|roland|ableton/i.test(r.name)), 'generic names');
});

test('a saved XY patch loads back to the same panel state; one without a pad is refused', () => {
  const st = panelStore();
  st.dispatch(xyPatchAction(st.getModel(), PANEL, xyPresetPatch(st.getModel(), PANEL,
    XY_RECIPES[1])).action);
  const saved = st.getModel();
  const patch = xyPatchOf(saved, PANEL, { name: 'Mine' });
  const other = panelStore();
  assert.equal(other.dispatch(xyPatchAction(other.getModel(), PANEL, patch).action).ok, true);
  const res = PANEL.resolve(other.getModel());
  for (const [mid, n] of PANEL.resolve(saved)) {
    if (n) assert.deepEqual(res.get(mid).params, n.params, mid);
  }
  assert.deepEqual(panelCables(other.getModel(), PANEL).map((c) => [c.from, c.to]).sort(),
    panelCables(saved, PANEL).map((c) => [c.from, c.to]).sort());
  const bare = { ...patch, graph: { ...patch.graph,
    nodes: patch.graph.nodes.filter((n) => n.type !== 'xy-pad') } };
  assert.match(xyPatchAction(saved, PANEL, bare).reason, /neobsahuje XY pad/);
});

test('a patch envelope with a bad category or scale is refused with its sentence', () => {
  const st = panelStore();
  const patch = xyPresetPatch(st.getModel(), PANEL, XY_RECIPES[0]);
  for (const [bad, path] of [[{ category: 'XY!' }, 'category'],
    [{ scale: { mode: 'gypsy', key: 'C' } }, 'scale.mode'],
    [{ scale: { mode: 'major', key: 'H' } }, 'scale.key'],
    [{ scale: { mode: 'major', key: 'C', extra: 1 } }, 'scale.extra']]) {
    const r = importPatch({ ...patch, ...bad });
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.equal(r.errors[0].path, path);
  }
});

// ---------------------------------------------------------------- rollback

test('a document with an xy-pad is refused by name by a registry without the type', () => {
  const st = panelStore();
  const doc = JSON.parse(serializeStudio(st.getModel()));
  const without = createNodeRegistry(NODE_DEFINITIONS.filter((d) => d.type !== 'xy-pad'));
  const r = importStudio(doc, { registry: without });
  assert.equal(r.ok, false, 'never dropped silently');
  assert.ok(r.errors.some((e) => /xy-pad/.test(e.message)), r.errors.map((e) => e.message)
    .join(' | '));
  assert.equal(importStudio(doc).ok, true);
});

// ---------------------------------------------------------------- the pad kind's lost capture

/** mountXyPad on a DOM just big enough: each selector one fake element, events recorded. */
async function mountedPad(extra = {}) {
  const { mountXyPad } = await import('../../src/js/ui/kinds/xy-pad.js');
  const el = () => {
    const on = new Map();
    const attrs = new Map();
    // children: the view's trail segments (S3), none here.
    return { on, dataset: {}, textContent: '', children: [],
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k), addEventListener: (t, f) => on.set(t, f),
      removeEventListener: (t) => on.delete(t), setPointerCapture() {}, focus() {},
      contains: () => true, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100,
        height: 100 }), fire(t, e = {}) {
        const f = on.get(t);
        if (f) f({ preventDefault() {}, stopPropagation() {}, target: this, ...e });
      } };
  };
  const kids = new Map();
  const group = el();
  const host = { innerHTML: '', firstElementChild: group,
    querySelector: (sel) => kids.get(sel) || kids.set(sel, el()).get(sel) };
  const saved = { window: globalThis.window, document: globalThis.document };
  globalThis.window = el();
  globalThis.document = { ...el(), activeElement: null, hidden: false };
  const gates = [];
  const view = mountXyPad(host, { label: 'pad', description: 'd', cells: [{ label: '1' }],
    x: { key: 'x', label: 'X', type: 'integer', min: 0, max: 3, step: 1, default: 1 },
    y: { key: 'y', label: 'Y', type: 'number', min: 0, max: 1, default: 0 },
    value: { x: 1, y: 0 }, onGate: (open, v, why) => gates.push([open, why]), ...extra });
  const surface = host.querySelector('[data-xy-surface]');
  const restore = () => {
    view.destroy();
    globalThis.window = saved.window;
    globalThis.document = saved.document;
  };
  return { view, surface, group, gates, restore };
}

test('a lost pointer capture of a holding pointer cancels; after its pointerup it changes '
  + 'nothing; another pointer\'s loss leaves the touch alone (review F8)', async () => {
  const at = { clientX: 50, clientY: 50 };
  const a = await mountedPad();
  try {
    a.surface.fire('pointerdown', { pointerId: 1, ...at });
    assert.equal(a.view.model.gated, true, 'the touch opens the gate');
    a.surface.fire('lostpointercapture', { pointerId: 1 });
    assert.equal(a.view.model.gated, false, 'its capture lost while it holds: cancelled');
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'cancel']]);
    // After a pointerup the browser always fires lostpointercapture: nothing more happens.
    a.gates.length = 0;
    a.surface.fire('pointerdown', { pointerId: 2, ...at });
    a.surface.fire('pointerup', { pointerId: 2 });
    a.surface.fire('lostpointercapture', { pointerId: 2 });
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']], 'one release, no cancel');
    // A pointer that does not hold the pad (a stray capture) loses it: the touch goes on.
    a.gates.length = 0;
    a.surface.fire('pointerdown', { pointerId: 3, ...at });
    a.surface.fire('lostpointercapture', { pointerId: 9 });
    assert.equal(a.view.model.gated, true, 'a capture another pointer lost cancels nothing');
    assert.deepEqual(a.gates, [[true, 'touch']]);
  } finally {
    a.restore();
  }
});

// U142, the owner's Q114 "Sound survives": a place change hides the pad with its note held; the
// focus the browser then takes from it (the focus fixup: relatedTarget null, the surface without
// a box) is no user's move, so the gate stays open until the pad's own release, as a held key
// sounds on (U133). Any other focus move out of the pad still ends it ('blur').
/**
 * Whether an element whose data-osc is `osc` (undefined: none) matches `sel`, a list of
 * attribute selectors on data-osc ([data-osc], [data-osc="x"], [data-osc^="x"]); any other
 * selector throws, so a stand-in never answers a selector it does not read (U155).
 */
function oscMatches(osc, sel) {
  return sel.split(',').some((part) => {
    const m = /^\[data-osc(?:([\^]?=)"([^"]*)")?\]$/.exec(part.trim());
    if (!m) throw new Error(`the stand-in reads no selector ${part.trim()}`);
    if (osc === undefined) return false;
    if (!m[1]) return true;
    return m[1] === '=' ? osc === m[2] : osc.startsWith(m[2]);
  });
}

/**
 * A focus target outside the pad with its own data-osc (or none): closest() matches the
 * selector against the element itself, as the element is its own nearest candidate (U155: a
 * stand-in that read the selector's text passed a widened exemption, #672 review R5, M7).
 */
const marked = (osc) => ({ inPad: false, dataset: osc === undefined ? {} : { osc },
  closest(sel) { return oscMatches(osc, sel) ? this : null; } });

test('focusLeaveEnds: only a focus move out of a shown pad ends its gate (U142, Q114)',
  async () => {
  const { focusLeaveEnds } = await import('../../src/js/ui/kinds/xy-pad.js');
  assert.equal(typeof focusLeaveEnds, 'function');
  assert.equal(focusLeaveEnds({ inside: false, shown: true }), true, 'a blur ends it');
  assert.equal(focusLeaveEnds({ inside: false, shown: false }), false, 'its place hid it');
  assert.equal(focusLeaveEnds({ inside: true, shown: true }), false, 'a move to a slider');
  assert.equal(focusLeaveEnds({ inside: true, shown: false }), false);
  // U149: a gate held by Enter survives a focus the user's place change takes while the pad is
  // still shown (the navigation's link, or nothing); the key's own keyup ends it. A move to
  // another control still ends it (K167).
  assert.equal(focusLeaveEnds({ inside: false, shown: true, keyed: true, toPlace: true }), false,
    'a held Enter survives a click on the navigation');
  assert.equal(focusLeaveEnds({ inside: false, shown: true, keyed: true, toPlace: false }), true,
    'a held Enter still ends when the focus goes to another control (K167)');
  assert.equal(focusLeaveEnds({ inside: false, shown: false, keyed: true }), false);
  assert.equal(focusLeaveEnds({ inside: false, shown: true, keyed: false, toPlace: true }), true,
    'a pointer gate or none still ends on a blur');
});

test('the kind: a pad hidden by a place change keeps a held Enter or pointer until its own '
  + 'release; a held Enter survives the navigation\'s focus, any other blur ends it (U142, U149, K167)', async () => {
  const a = await mountedPad();
  let box = { left: 0, top: 0, width: 100, height: 100 };
  a.surface.getBoundingClientRect = () => box;
  a.group.contains = (t) => !!t && t.inPad === true;
  const doc = globalThis.document;
  const enter = (type, target = a.surface) => a.group.fire(type, { key: 'Enter', target });
  try {
    // Enter held, the place left: the surface has no box, the focus goes to nobody.
    enter('keydown');
    assert.equal(a.view.model.gated, true, 'Enter opens the gate');
    box = { left: 0, top: 0, width: 0, height: 0 };
    a.group.fire('focusout', { relatedTarget: null });
    assert.equal(a.view.model.gated, true, 'the hidden pad sounds on');
    assert.ok(doc.on.has('keyup'), 'the key\'s release is heard wherever the focus is now');
    doc.fire('keyup', { key: 'a' });
    assert.equal(a.view.model.gated, true, 'another key\'s release changes nothing');
    doc.fire('keyup', { key: 'Enter' });
    assert.equal(a.view.model.gated, false, 'the Enter keyup ends it');
    assert.equal(doc.on.has('keyup'), false, 'and its listener goes with the gate');
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']]);
    // A pointer held, the place left: the captured pointerup ends it.
    a.gates.length = 0;
    box = { left: 0, top: 0, width: 100, height: 100 };
    a.surface.fire('pointerdown', { pointerId: 4, clientX: 50, clientY: 50 });
    box = { left: 0, top: 0, width: 0, height: 0 };
    a.group.fire('focusout', { relatedTarget: null });
    assert.equal(a.view.model.gated, true, 'the hidden pad keeps the pointer\'s note');
    assert.equal(doc.on.has('keyup'), false, 'a pointer\'s gate waits for no key');
    a.surface.fire('pointerup', { pointerId: 4 });
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']], 'its pointerup ends it');
    // U149: Enter held and the focus taken while the pad is still shown by a click on the
    // navigation (its link takes it on mousedown): the note sounds on until the Enter keyup.
    a.gates.length = 0;
    box = { left: 0, top: 0, width: 100, height: 100 };
    const navLink = marked('nav.studio');
    enter('keydown');
    a.group.fire('focusout', { relatedTarget: navLink });
    assert.equal(a.view.model.gated, true, 'a held Enter survives the navigation\'s click');
    assert.ok(doc.on.has('keyup'), 'its release is heard on the document');
    doc.fire('keyup', { key: 'Enter' });
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']], 'the Enter keyup ends it');
    assert.equal(doc.on.has('keyup'), false);
    // WebKit gives the link's mousedown the body: a focus to nothing keeps it too.
    a.gates.length = 0;
    enter('keydown');
    a.group.fire('focusout', { relatedTarget: null });
    assert.equal(a.view.model.gated, true, 'a held Enter survives a focus to nothing');
    doc.fire('keyup', { key: 'Enter' });
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']]);
    // Enter held and the focus moved to another control on the shown page, a marked one (a
    // knob, a select of the panel) or one with no data-osc: it ends at once (K167, U155).
    for (const other of [marked('synth.vcf.cutoff'), marked('studio.add'), marked(undefined)]) {
      a.gates.length = 0;
      enter('keydown');
      a.group.fire('focusout', { relatedTarget: other });
      assert.deepEqual(a.gates, [[true, 'touch'], [false, 'blur']],
        `a focus to ${other.dataset.osc || 'an unmarked control'} ends it`);
      assert.equal(doc.on.has('keyup'), false);
    }
    // A pointer's gate on the shown pad still ends on a blur (the focus moved elsewhere).
    a.gates.length = 0;
    a.surface.fire('pointerdown', { pointerId: 5, clientX: 50, clientY: 50 });
    a.group.fire('focusout', { relatedTarget: { inPad: false } });
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'blur']]);
    // A move inside the pad's group (to a slider) ends nothing and waits for no document key.
    a.gates.length = 0;
    enter('keydown');
    a.group.fire('focusout', { relatedTarget: { inPad: true } });
    assert.equal(a.view.model.gated, true);
    assert.equal(doc.on.has('keyup'), false);
    enter('keyup');
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']]);
  } finally {
    a.restore();
  }
});

// U154 (review R1 and R6 of #672): a held Enter whose focus a click took to the navigation or to
// nothing outlives that click only when the click changed the place; a click on empty panel
// space, a WebKit button click (focus to nothing) or the link of the place already shown ends it.
test('placeKeepsKeyed: only a click that changes the place keeps a held Enter (U154)',
  async () => {
    const { placeKeepsKeyed } = await import('../../src/js/ui/kinds/xy-pad.js');
    assert.equal(typeof placeKeepsKeyed, 'function');
    assert.equal(placeKeepsKeyed({ from: 'synth', to: 'studio', shown: true }), true,
      'the navigation changed the place; the pad may still be shown (a wide window)');
    assert.equal(placeKeepsKeyed({ from: 'synth', to: 'synth', shown: true }), false,
      'a click on empty space or on the link of the place shown');
    assert.equal(placeKeepsKeyed({ from: 'synth', to: 'synth', shown: false }), false,
      'the place reader decides, not the box');
    assert.equal(placeKeepsKeyed({ shown: false }), true, 'no reader: the click hid the pad');
    assert.equal(placeKeepsKeyed({ shown: true }), false, 'no reader: the pad still shown');
  });

test('the kind: a held Enter taken by a click sounds on only when the click changes the place '
  + '(U154)', async () => {
  let where = 'synth';
  const a = await mountedPad({ place: () => where });
  a.group.contains = (t) => !!t && t.inPad === true;
  const win = globalThis.window;
  const doc = globalThis.document;
  const enter = () => a.group.fire('keydown', { key: 'Enter', target: a.surface });
  /** Enter held, the focus taken by `to`, then the click (its handler sets `then`). */
  const taken = (to, then) => {
    a.gates.length = 0;
    enter();
    a.group.fire('focusout', { relatedTarget: to });
    assert.equal(a.view.model.gated, true, 'the click decides, not the focus');
    assert.ok(win.on.has('click'), 'the click is heard on the window');
    where = then;
    win.fire('click');
    assert.equal(win.on.has('click'), false, 'heard once');
  };
  try {
    // A click on empty panel space (and a WebKit button click): focus to nothing, no change.
    taken(null, 'synth');
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'blur']], 'empty space ends it');
    assert.equal(doc.on.has('keyup'), false, 'and its key listener goes with it');
    // The navigation's link of the place already shown: no change, it ends.
    taken(marked('nav.synth'), 'synth');
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'blur']], 'the link of this place');
    // The navigation's link to another place (chromium, firefox: the link has the focus).
    taken(marked('nav.studio'), 'studio');
    assert.equal(a.view.model.gated, true, 'a place change keeps it (U149)');
    doc.fire('keyup', { key: 'Enter' });
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']], 'its keyup ends it');
    // The same link in WebKit, whose mousedown gives the focus to nothing.
    where = 'synth';
    taken(null, 'studio');
    assert.equal(a.view.model.gated, true, 'a place change keeps it, focus to nothing too');
    doc.fire('keyup', { key: 'Enter' });
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']]);
    // Released before any click: the pending judgement goes with the gate.
    where = 'synth';
    a.gates.length = 0;
    enter();
    a.group.fire('focusout', { relatedTarget: null });
    doc.fire('keyup', { key: 'Enter' });
    assert.equal(win.on.has('click'), false, 'nothing waits for a click once released');
  } finally {
    a.restore();
  }
});

test('the kind without a place reader: the click keeps a held Enter only when it hid the pad '
  + '(U154)', async () => {
  const a = await mountedPad();
  let box = { left: 0, top: 0, width: 100, height: 100 };
  a.surface.getBoundingClientRect = () => box;
  a.group.contains = (t) => !!t && t.inPad === true;
  const win = globalThis.window;
  const enter = () => a.group.fire('keydown', { key: 'Enter', target: a.surface });
  try {
    enter();
    a.group.fire('focusout', { relatedTarget: marked('nav.studio') });
    box = { left: 0, top: 0, width: 0, height: 0 };
    win.fire('click');
    assert.equal(a.view.model.gated, true, 'the click hid the pad: it sounds on');
    globalThis.document.fire('keyup', { key: 'Enter' });
    box = { left: 0, top: 0, width: 100, height: 100 };
    a.gates.length = 0;
    enter();
    a.group.fire('focusout', { relatedTarget: marked('nav.studio') });
    win.fire('click');
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'blur']], 'still shown: it ends');
  } finally {
    a.restore();
  }
});

test('a repeat no click read is cleared by the Enter keyup, the link\'s blur and a modified '
  + 'click, so a later keyless activation acts (U156, R6 of #697)', async () => {
  const { createOscillaUi } = await import('../../src/js/ui/app.js');
  const ui = createOscillaUi({ storedAnalysisTab: null });
  const calls = [];
  const cmp = { workspace: 'synth', drawerOpen: false, navQuery: '', closeDrawer() {},
    setWorkspace: (m) => calls.push(m) };
  const item = ui.navItem('synth');
  const on = (type, e = {}) => item[type].call(cmp, { button: 0, preventDefault() {}, ...e });
  /** A held Enter as Chromium sends it: the press and its repeats, none activating the link. */
  const held = () => {
    on('@keydown', { key: 'Enter', repeat: false });
    on('@click', { detail: 0, pointerType: '' }); // the press activates it once
    for (let i = 0; i < 3; i += 1) on('@keydown', { key: 'Enter', repeat: true });
  };
  const keyless = () => on('@click', { detail: 0, pointerType: '' }); // click(), AT
  held();
  on('@keyup', { key: 'a' });
  on('@keyup', { key: 'Enter' });
  keyless();
  assert.deepEqual(calls, ['synth', 'synth'], 'after the Enter keyup a keyless click acts');
  calls.length = 0;
  held();
  on('@blur');
  keyless();
  assert.deepEqual(calls, ['synth', 'synth'], 'after the link\'s blur too');
  calls.length = 0;
  held();
  on('@click', { detail: 1, pointerType: 'mouse', ctrlKey: true }); // the browser's new tab
  keyless();
  assert.deepEqual(calls, ['synth', 'synth'], 'a modified click reads the flag too');
});

test('the kind: a pad hidden when the focus left arms no place-change click check (U156, '
  + 'M14 of #697)', async () => {
  let where = 'synth';
  const a = await mountedPad({ place: () => where });
  let box = { left: 0, top: 0, width: 100, height: 100 };
  a.surface.getBoundingClientRect = () => box;
  a.group.contains = (t) => !!t && t.inPad === true;
  const win = globalThis.window;
  const doc = globalThis.document;
  try {
    // U142: the place was left and hid the pad; the browser's focus fixup takes the focus to
    // nothing. The held note sounds on until its own release; no click may end it.
    a.group.fire('keydown', { key: 'Enter', target: a.surface });
    box = { left: 0, top: 0, width: 0, height: 0 };
    a.group.fire('focusout', { relatedTarget: null });
    assert.equal(win.on.has('click'), false, 'a hidden pad waits for no click');
    win.fire('click'); // a click anywhere that changes no place
    assert.equal(a.view.model.gated, true, 'the hidden pad\'s held Enter sounds on');
    doc.fire('keyup', { key: 'Enter' });
    assert.deepEqual(a.gates, [[true, 'touch'], [false, 'release']], 'its keyup ends it');
  } finally {
    a.restore();
  }
});

test('a key\'s autorepeat on the navigation link of the place shown changes nothing; one Enter '
  + 'acts as its click (U154, U156)', async () => {
  const { createOscillaUi } = await import('../../src/js/ui/app.js');
  const ui = createOscillaUi({ storedAnalysisTab: null });
  const calls = [];
  const cmp = { workspace: 'studio', drawerOpen: false, navQuery: 'q', closeDrawer() {},
    setWorkspace: (m, o) => calls.push([m, o]) };
  const key = (mode, repeat, k = 'Enter') => ui.navItem(mode)['@keydown'].call(cmp,
    { key: k, repeat });
  const click = (mode, detail, pointerType = 'mouse') => {
    let prevented = false;
    ui.navItem(mode)['@click'].call(cmp, { button: 0, detail, pointerType,
      preventDefault() { prevented = true; } });
    return prevented;
  };
  // A key's click, as each engine sends it (probed): WebKit and Chromium detail 0, Firefox
  // detail 1 with no pointer type; its keydown says whether it repeats.
  key('studio', true);
  assert.equal(click('studio', 0, ''), true, 'the link\'s own navigation is still prevented');
  key('studio', true);
  click('studio', 1, '');
  assert.deepEqual(calls, [], 'the autorepeat on the link of the place shown');
  assert.equal(cmp.navQuery, 'q');
  key('studio', false);
  click('studio', 0, '');
  assert.deepEqual(calls, [['studio', { focusHeading: false }]], 'one Enter acts as a click');
  assert.equal(cmp.navQuery, '', 'and clears the nav filter');
  calls.length = 0;
  key('studio', true);
  click('studio', 1);
  assert.deepEqual(calls, [['studio', { focusHeading: false }]], 'a pointer\'s click still goes');
  calls.length = 0;
  click('studio', 0, '');
  assert.deepEqual(calls, [['studio', { focusHeading: false }]],
    'a repeat is read once: a later key click is not that keydown\'s');
  calls.length = 0;
  key('studio', false);
  key('studio', true, 'a');
  click('studio', 0, '');
  assert.equal(calls.length, 1, 'only Enter\'s repeat counts');
  calls.length = 0;
  key('synth', true);
  click('synth', 0, '');
  assert.deepEqual(calls, [['synth', { focusHeading: false }]],
    'a repeat on another place\'s link');
  calls.length = 0;
  cmp.drawerOpen = true;
  key('studio', true);
  click('studio', 0, '');
  assert.deepEqual(calls, [['studio', { focusHeading: true }]],
    'the phone\'s drawer closes over it');
});
