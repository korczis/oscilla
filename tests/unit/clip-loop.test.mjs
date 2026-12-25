// The length and the tempo of a looped notes clip (src/js/studio/clip-loop.js, plan issue W021)
// on the real store: the loop region follows the clip in one history entry, one undo restores
// the exact document; a loop the user set elsewhere is kept. Negative cases: a shortening that
// would lose a note, and a tempo outside its range, are refused with their sentences.
//   node --test tests/unit/clip-loop.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as actions from '../../src/js/studio/actions.js';
import * as schema from '../../src/js/studio/schema.js';
import { CLIP_LOOP_TEXT, LOOP_BARS, barsOf, loopIsClip, loopLength, newLoopSteps, tempoAction }
  from '../../src/js/studio/clip-loop.js';
import { STARTER, drumClipOf, newDrumClip } from '../../src/js/synth/drums.js';

const ok = (r) => {
  assert.ok(r.ok, r.reason || JSON.stringify(r.errors));
  return r;
};
function loop(pattern) {
  const empty = schema.normalizeStudio({ kind: schema.STUDIO_KIND, schemaVersion: 1,
    graph: { nodes: [], edges: [] } });
  const st = actions.createStudioStore(empty, { idGenerator: actions.createIdGenerator(empty) });
  const perc = ok(st.dispatch({ type: 'NODE_ADD', nodeType: 'perc-voice',
    position: { x: 0, y: 0 } })).created.nodes[0];
  ok(st.dispatch(newDrumClip(st.getModel(), perc, pattern)));
  const clip = () => drumClipOf(st.getModel(), perc);
  /** Dispatches an action, checks it is one entry and that undo and redo are exact. */
  const once = (action) => {
    const before = JSON.stringify(st.getModel());
    const depth = st.debugInfo().undoDepth;
    ok(st.dispatch(action));
    assert.equal(st.debugInfo().undoDepth, depth + 1);
    const after = JSON.stringify(st.getModel());
    st.undo();
    assert.equal(JSON.stringify(st.getModel()), before);
    st.redo();
    assert.equal(JSON.stringify(st.getModel()), after);
  };
  return { st, clip, once, model: () => st.getModel(),
    region: () => st.getModel().timeline.loop };
}

test('a new drum clip is the loop, unless a loop is already on', () => {
  const { model, clip, region } = loop();
  assert.equal(loopIsClip(model(), clip()), true);
  assert.deepEqual([region().enabled, region().start, region().end], [true, 0, 2]);
  assert.deepEqual(newLoopSteps(model(), 4), []);
});

test('the starter pattern: one tap gives an original loop of four voices', () => {
  const { clip, model } = loop(STARTER);
  const { notes } = clip().payload;
  assert.equal(notes.length, Object.values(STARTER).reduce((n, v) => n + v.steps.length, 0));
  assert.equal(new Set(notes.map((n) => n.note)).size, 4);
  assert.ok(notes.every((n) => n.at + n.len <= 4) && notes.some((n) => n.vel === 1));
  assert.equal(barsOf(model(), clip()), 1);
});

test('1, 2 and 4 bars: the clip and its loop region change together, in one entry', () => {
  const { model, clip, once, region } = loop(STARTER);
  for (const bars of [2, 4, 1]) {
    assert.ok(LOOP_BARS.includes(bars));
    once(loopLength(model(), clip(), bars).action);
    assert.equal(barsOf(model(), clip()), bars);
    assert.equal(region().end, bars * 2);
    assert.equal(clip().payload.notes.length, 12, 'no note is lost');
  }
  assert.deepEqual(loopLength(model(), clip(), 1), { action: null });
});

test('negative: a shortening that would lose notes is refused and changes nothing', () => {
  const { st, model, clip, once } = loop();
  once(loopLength(model(), clip(), 2).action);
  ok(st.dispatch({ type: 'CLIP_UPDATE', clipId: clip().id, payload: { ...clip().payload,
    notes: [0, 4, 7.75].map((at) => ({ at, note: 60, len: 0.25, vel: 0.7 })) } }));
  const r = loopLength(model(), clip(), 1);
  assert.deepEqual(r, { refused: CLIP_LOOP_TEXT.lost(2, 1) });
  assert.equal(r.refused,
    'Zkrácení na 1 takt by ztratilo 2 noty; nejdřív je smažte nebo posuňte dopředu.');
});

test('a loop the user set elsewhere is theirs: length and tempo leave it', () => {
  const { st, model, clip, region } = loop();
  ok(st.dispatch({ type: 'LOOP_SET', enabled: true, start: 0, end: 1 }));
  ok(st.dispatch(loopLength(model(), clip(), 2).action));
  assert.equal(region().end, 1);
  assert.deepEqual(tempoAction(model(), clip(), 90).action, { type: 'TRANSPORT_SET', tempo: 90 });
});

test('the tempo: the loop stays the clip, in one entry; outside the range it is refused', () => {
  const { model, clip, once, region } = loop(STARTER);
  once(tempoAction(model(), clip(), 90).action);
  assert.equal(model().transport.tempo, 90);
  assert.equal(loopIsClip(model(), clip()), true);
  assert.ok(Math.abs(region().end - 4 * 60 / 90) < 1e-9);
  assert.deepEqual(tempoAction(model(), clip(), 90), { action: null });
  for (const bad of [NaN, 0, 1e6]) {
    assert.deepEqual(tempoAction(model(), clip(), bad), { refused: CLIP_LOOP_TEXT.tempo });
  }
});
