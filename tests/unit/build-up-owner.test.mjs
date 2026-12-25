// What the build-up's switch says is what sounds (plan issue W022; review of #748, B1 and B9).
// Whether a build-up is on has one owner, the transport (src/js/studio/transport.js audition and
// auditioned); the card (src/js/synth/view/build-up.js) only reads it. As a property: after any
// sequence of a deleted clip, a new clip, an opened project, undo, redo, another tab, a redraw of
// the card (a theme, a knob let go), a seek, an edited or tapped part and the switch itself,
// while the loop plays, the next loop pass sounds exactly the lanes the card does not draw as
// waiting, and all of them when the switch reads off.
// The real store handle, runtime, transport and card run over the fake AudioContext; the page is
// a root whose elements only keep what is written to them. The same property runs in the real
// page in tests/browser/step-ring.cjs (bu-truth).
//   node --test tests/unit/build-up-owner.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine } from '../../src/js/audio/audio-engine.js';
import * as actions from '../../src/js/studio/actions.js';
import { createStudioRuntime } from '../../src/js/studio/runtime.js';
import * as schema from '../../src/js/studio/schema.js';
import { createStudioTransport } from '../../src/js/studio/transport.js';
import { STARTER, drumClipOf, newDrumClip } from '../../src/js/synth/drums.js';
import { bindBuildUp, buildUpState } from '../../src/js/synth/view/build-up.js';
import { createStoreHandle } from '../../src/js/ui/studio/workspace.js';
import { createWorkspaceDocument } from '../../src/js/ui/studio/workspace/document.js';
import { createFakeAudioEnv } from './sequencer-fake-audio.mjs';

const BAR_S = 1; // one bar at 240 BPM
const ok = (r) => {
  assert.ok(r && r.ok, r && (r.reason || JSON.stringify(r.errors)));
  return r;
};

/** A project with the starter loop at 240 BPM; every project numbers its clips from 1. */
function project() {
  const empty = schema.normalizeStudio({ kind: schema.STUDIO_KIND, schemaVersion: 1,
    graph: { nodes: [], edges: [] } });
  const st = actions.createStudioStore(empty, { idGenerator: actions.createIdGenerator(empty) });
  const perc = ok(st.dispatch({ type: 'NODE_ADD', nodeType: 'perc-voice',
    position: { x: 0, y: 0 } })).created.nodes[0];
  const out = ok(st.dispatch({ type: 'NODE_ADD', nodeType: 'master',
    position: { x: 9, y: 0 } })).created.nodes[0];
  ok(st.dispatch({ type: 'EDGE_ADD', from: { node: perc, port: 'audio' },
    to: { node: out, port: 'audio' } }));
  ok(st.dispatch({ type: 'TRANSPORT_SET', tempo: 240 }));
  ok(st.dispatch(newDrumClip(st.getModel(), perc, STARTER)));
  return st.getModel();
}

/** A root of elements that only remember their attributes and markup. */
function fakeRoot() {
  const els = new Map();
  const on = new Map();
  const el = () => {
    const attrs = new Map();
    return { attrs, dataset: {}, innerHTML: '', ownerDocument: { activeElement: null },
      setAttribute: (k, v) => attrs.set(k, v), getAttribute: (k) => attrs.get(k) ?? null,
      querySelector: () => null, contains: () => false, focus() {} };
  };
  return { addEventListener: (t, fn) => on.set(t, fn),
    removeEventListener: (t, fn) => { if (on.get(t) === fn) on.delete(t); },
    contains: () => true,
    querySelector(sel) {
      if (sel.startsWith('[data-build-part=')) return null;
      if (!els.has(sel)) els.set(sel, el());
      return els.get(sel);
    },
    press(dataset) { on.get('click')({ target: { closest: () => ({ dataset }) } }); } };
}

/** The Drums tab around the card, as drums-tab.js mounts, updates and leaves it. */
function page() {
  const handle = createStoreHandle(project());
  const fx = createFakeAudioEnv({ sampleRate: 48000 });
  const engine = new AudioEngine({ env: fx.env });
  assert.ok(engine.init());
  const transport = createStudioTransport({ engine, store: handle,
    runtime: createStudioRuntime({ engine }) });
  const doc = createWorkspaceDocument({ handle, transport }, {},
    { stopStudio: (o) => transport.stop(o) });
  const perc = () => handle.getModel().graph.nodes.find((n) => n.type === 'perc-voice');
  const clip = () => (perc() ? drumClipOf(handle.getModel(), perc().id) : null);
  const loud = () => [...new Set(clip().payload.notes.map((n) => n.note))].sort((a, b) => a - b);
  let state = buildUpState();
  let card = null;
  let shown = true;
  const leave = (keep) => {
    if (card) {
      card.view.destroy(keep);
      if (!keep) state = buildUpState();
    }
    card = null;
  };
  const mount = () => {
    leave(shown);
    if (!shown || !clip()) return;
    const root = fakeRoot();
    card = { root, clipId: clip().id, quiet: [] };
    const mine = card;
    card.view = bindBuildUp(root, { model: handle.getModel, clip, state,
      lanes: () => loud().map((note) => ({ note, name: `n${note}`, tone: '' })),
      dispatch: (a) => handle.dispatch(a), say() {}, transport: () => transport,
      liveTransport: () => transport, playhead: () => transport.playhead(),
      onQuiet: (notes) => { mine.quiet = notes; }, openStudio() {} });
  };
  handle.subscribe((e) => {
    if (e.type !== 'model') return;
    transport.sync();
    if (card && clip() && clip().id === card.clipId) card.view.sync();
    else mount();
  });
  mount();
  return { handle, fx, transport, clip, loud, mount,
    get card() { return card; },
    isOn: () => !!card && card.root.querySelector('[data-build="on"]')
      .getAttribute('aria-checked') === 'true',
    show(v) { shown = v; mount(); },
    /** Another project, as the workspace opens it. */
    open: () => doc.ops.openDocument(project(), { reason: 'import' }),
    tick: () => { if (card) card.view.tick(transport.playhead()); } };
}

/** What the next whole pass sounds, and what the card said in its middle. */
function nextPass(p) {
  if (!p.transport.playing) ok(p.transport.start({ position: p.clip().start }));
  const heard = new Map();
  const run = (s) => {
    for (let t = 0; t < s; t += 0.05) {
      p.fx.advance(0.05);
      p.tick();
      const d = p.transport.debugInfo();
      for (const o of d.onsets) heard.set(`${o.note}@${o.startTime.toFixed(4)}`, o);
    }
  };
  run(0.1);
  const ph = p.transport.playhead();
  const into = (((ph.position - p.clip().start) % BAR_S) + BAR_S) % BAR_S;
  const from = p.fx.ctx.currentTime + BAR_S - into;
  run(1.5 * BAR_S - into);
  const said = { on: p.isOn(), quiet: p.card ? [...p.card.quiet] : [] };
  run(0.45 * BAR_S);
  const notes = [...heard.values()].filter((o) => o.startTime > from - 0.01
    && o.startTime < from + BAR_S - 0.03).map((o) => o.note);
  return { said, notes: [...new Set(notes)].sort((a, b) => a - b) };
}

function check(p, what) {
  if (!p.clip()) return;
  const loud = p.loud();
  const { said, notes } = nextPass(p);
  assert.deepEqual(notes, said.on ? loud.filter((n) => !said.quiet.includes(n)) : loud,
    `${what}: the switch says ${said.on ? 'on' : 'off'}`);
}

const rnd = (seed) => { // mulberry32
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const OPS = {
  switch: (p) => p.card && p.card.root.press({ build: 'on' }),
  part: (p) => p.card && p.isOn() && p.card.root.press({ buildPart: '1' }),
  more: (p) => p.card && p.isOn() && p.card.root.press({ build: 'more' }),
  delete: (p) => p.clip() && p.handle.dispatch({ type: 'CLIP_REMOVE', clipId: p.clip().id }),
  fresh: (p) => { // the tab offers a new loop only while it has none
    if (p.clip()) return;
    const perc = p.handle.getModel().graph.nodes.find((n) => n.type === 'perc-voice');
    p.handle.dispatch(newDrumClip(p.handle.getModel(), perc.id, STARTER));
  },
  open: (p) => p.open(),
  undo: (p) => p.handle.undo(),
  redo: (p) => p.handle.redo(),
  redraw: (p) => p.mount(),
  away: (p) => p.show(false),
  back: (p) => p.show(true),
  seek: (p) => p.transport.playing && p.transport.locate(p.clip() ? p.clip().start + 0.3 : 0),
  stop: (p) => p.transport.stop({ fast: true }),
};

test('the scenario of B9: the clip deleted and a new one made, another project opened', () => {
  for (const leave of [['delete', 'fresh'], ['open']]) {
    const p = page();
    check(p, 'at first');
    OPS.switch(p);
    assert.equal(p.isOn(), true);
    check(p, 'on');
    for (const op of leave) OPS[op](p);
    assert.equal(p.isOn(), false, `${leave} turns it off`);
    check(p, leave.join());
    p.transport.stop({ fast: true });
  }
});

test('the scenario of B1: a redraw of the card keeps the build-up on and playing', () => {
  const p = page();
  OPS.switch(p);
  const { notes } = nextPass(p);
  assert.equal(notes.length, 1, 'the first part has one lane');
  OPS.redraw(p);
  assert.equal(p.isOn(), true);
  check(p, 'redraw');
});

test('after any sequence of changes while it plays, what the switch says is what sounds', () => {
  const names = Object.keys(OPS);
  let on = 0;
  for (let seed = 1; seed <= 24; seed += 1) {
    const next = rnd(seed);
    const p = page();
    OPS.switch(p);
    const done = [];
    for (let i = 0; i < 8; i += 1) {
      const name = names[Math.floor(next() * names.length)];
      done.push(name);
      OPS[name](p);
      if (next() < 0.5) check(p, `seed ${seed}: ${done.join(', ')}`);
      if (p.isOn()) on += 1;
    }
    check(p, `seed ${seed}: ${done.join(', ')}`);
    p.transport.stop({ fast: true });
  }
  assert.ok(on > 24, `the switch was on after ${on} of 192 changes`);
});
