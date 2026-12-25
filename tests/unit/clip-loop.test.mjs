// The length and the tempo of a looped notes clip (src/js/studio/clip-loop.js, plan issue W021)
// on the real store: the loop region follows the clip in one history entry, one undo restores
// the exact document; a loop the user set elsewhere is kept. Negative cases: a shortening that
// would lose a note, and a tempo outside its range, are refused with their sentences.
// While it plays (review 745 R1): the hits the scheduler has scheduled, against an oracle that
// only counts beats. Whatever the edit and its moment, the loop goes on at the same beat, wrapped
// into a shorter loop, and every hit is played once.
//   node --test tests/unit/clip-loop.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as actions from '../../src/js/studio/actions.js';
import * as schema from '../../src/js/studio/schema.js';
import { CLIP_LOOP_TEXT, LOOP_BARS, barsOf, loopIsClip, loopLength, newLoopSteps, tempoAction }
  from '../../src/js/studio/clip-loop.js';
import { createTimelineScheduler } from '../../src/js/studio/timeline-compiler.js';
import { SCHEDULE_LEAD_S } from '../../src/js/audio/scheduler.js';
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

// ---------------------------------------------------------------- while it plays

const SWING = 0.3;
const BASE = 1;
const LEAD = 0.02; // PLAY anchors this far ahead of the clock
const TICK = 0.025; // the transport's own wake-up is shorter; a late one is the harder case
/** A swung sixteenth in every step of the first bar, then the document at `tempo` and `bars`. */
function playingLoop({ tempo, bars, sr, startPosition = 0 }) {
  const l = loop();
  ok(l.st.dispatch({ type: 'CLIP_UPDATE', clipId: l.clip().id, payload: {
    grid: { stepBeats: 0.25, swing: SWING, seed: 0 },
    notes: Array.from({ length: 16 }, (_, i) => ({ at: i / 4, note: 60, len: 0.1, vel: 0.7 })) } }));
  if (bars !== 1) ok(l.st.dispatch(loopLength(l.model(), l.clip(), bars).action));
  if (tempo !== 120) ok(l.st.dispatch(tempoAction(l.model(), l.clip(), tempo).action));
  const sched = createTimelineScheduler(l.model(), { sampleRate: sr, baseTime: BASE,
    startPosition });
  const hits = new Map(); // key -> { t, beat }, what stays scheduled
  const put = (items) => items.forEach((it) => hits.set(it.key, { t: it.startTime,
    beat: it.beat }));
  return { ...l, hits, sched, put,
    run(from, to) { for (let t = from; t < to; t += TICK) put(sched.advance(t).items); },
    edit(now) {
      const plan = sched.edit(l.model(), now);
      plan.cancel.forEach((k) => hits.delete(k));
      put(plan.schedule);
      return plan;
    } };
}
/** The hits a run of beats has: `segments` [{ from, to, beat, tempo, beats }] on the audio clock. */
function counted(segments) {
  const swung = Array.from({ length: 16 }, (_, i) => i / 4 + (i % 2 ? SWING / 4 : 0));
  return segments.flatMap(({ from, to, beat, tempo, beats }) => {
    const out = [];
    for (let lap = 0; lap < 40; lap += 1) {
      for (const b of swung) {
        const t = from + ((lap * beats + b - beat) * 60) / tempo;
        if (t >= from && t < to) out.push(t);
      }
    }
    return out;
  }).sort((a, b) => a - b);
}

const EDITS = [
  ['tempo up', 120, 1, (l) => tempoAction(l.model(), l.clip(), 180)],
  ['tempo down', 120, 1, (l) => tempoAction(l.model(), l.clip(), 60)],
  ['tempo to a rate that divides nothing', 97, 2, (l) => tempoAction(l.model(), l.clip(), 141)],
  ['4 bars to 1', 120, 4, (l) => loopLength(l.model(), l.clip(), 1)],
  ['2 bars to 1', 120, 2, (l) => loopLength(l.model(), l.clip(), 1)],
  ['1 bar to 2', 120, 1, (l) => loopLength(l.model(), l.clip(), 2)],
];
for (const [name, tempo, bars, change] of EDITS) {
  test(`while playing, ${name}: the same beat goes on and every hit sounds once`, () => {
    for (const sr of [44100, 48000]) {
      // Every 91 ms of the loop's second pass and the end of its first: on, beside and between
      // the hits, the last look-ahead before the loop's end included.
      const span = (bars * 4 * 60) / tempo;
      for (let at = span - 0.3; at < 2 * span + 0.05; at += 0.091) {
        const l = playingLoop({ tempo, bars, sr });
        const now = BASE + at;
        l.run(BASE - LEAD, now);
        ok(l.st.dispatch(change(l).action));
        const h = l.edit(now).horizon;
        const end = now + 3;
        l.run(now, end);
        const after = l.model().transport.tempo;
        const beats = barsOf(l.model(), l.clip()) * 4;
        const beat = (((h - BASE) * tempo) / 60) % (bars * 4);
        const want = counted([{ from: BASE, to: h, beat: 0, tempo, beats: bars * 4 },
          { from: h, to: end, beat: beat % beats, tempo: after, beats }]);
        const got = [...l.hits.values()].map((x) => x.t).filter((t) => t < end)
          .sort((a, b) => a - b);
        const where = `${name} at ${at.toFixed(3)} s, ${sr} Hz`;
        // A hit on the frame of the edit or of the run's end may fall on either side of it.
        const near = (list) => list.filter((t) => Math.abs(t - end) > 2 / sr);
        assert.equal(near(got).length, near(want).length, `${where}: hits`);
        near(got).forEach((t, i) => assert.ok(Math.abs(t - near(want)[i]) <= 1.6 / sr,
          `${where}: hit ${i} at ${t}, wanted ${near(want)[i]}`));
        assert.ok(l.sched.getState().anchor.loop, `${where}: the loop is on`);
        const heads = [now, now + 0.005, h, h + 1e-4].map((t) => l.sched.playhead(t));
        assert.ok(heads.every((p) => p && p.playing), `${where}: the head never stops`);
        const b = (heads[2].position * after) / 60;
        const off = Math.abs(b - (beat % beats));
        assert.ok(Math.min(off, beats - off) < 1e-3, `${where}: the head is at beat ${b}`);
      }
    }
  });
}

test('while playing, an edit whose horizon is the very frame of a hit plays that hit once', () => {
  // At 97 BPM a hit lies between two frames and is played on the nearest one, so half of the
  // hits are due a fraction of a frame before the horizon and half after it.
  for (const to of [40, 141]) {
    for (let k = 2; k < 32; k += 1) {
      const [i, late] = [k >> 1, k % 2]; // the hit's own frame, then the frame after it
      const l = playingLoop({ tempo: 97, bars: 1, sr: 44100 });
      l.run(BASE - LEAD, BASE + 0.05);
      const t = (Math.round((BASE + ((i / 4 + (i % 2 ? SWING / 4 : 0)) * 60) / 97) * 44100)
        + late) / 44100;
      l.run(BASE + 0.05, t - SCHEDULE_LEAD_S);
      ok(l.st.dispatch(tempoAction(l.model(), l.clip(), to).action));
      assert.ok(Math.abs(l.edit(t - SCHEDULE_LEAD_S - 0.4 / 44100).horizon - t) < 1e-9);
      l.run(t, t + 0.1);
      const off = [...l.hits.values()].filter((x) => Math.floor(x.beat * 4 + 1e-6) === i)
        .map((x) => Math.round((x.t - t) * 44100));
      assert.ok(off.length === 1 && off[0] >= -late && off[0] <= 2 - 3 * late,
        `hit ${i}, ${to}, ${late}: ${off}`);
    }
  }
});

test('while playing, edit after edit: a drag of the tempo loses and doubles nothing', () => {
  const l = playingLoop({ tempo: 120, bars: 1, sr: 48000 });
  let t = BASE - LEAD;
  const beats = [];
  for (const tempo of [123, 127, 140, 171, 190, 160, 110, 80, 60, 61]) {
    l.run(t, t + 0.21);
    t += 0.21;
    ok(l.st.dispatch(tempoAction(l.model(), l.clip(), tempo).action));
    l.edit(t);
  }
  l.run(t, t + 2);
  [...l.hits.values()].sort((a, b) => a.t - b.t).forEach((x) => beats.push(x.beat));
  const step = (b) => Math.floor(b * 4 + 1e-6);
  assert.ok(beats.length > 24);
  beats.forEach((b, i) => assert.equal(step(b), i % 16, `hit ${i}`));
});

test('a tempo change leaves a document of seconds where it was', () => {
  const l = loop();
  const [clip] = l.model().timeline.clips;
  ok(l.st.dispatch({ type: 'CLIP_REMOVE', clipId: clip.id }));
  const sched = createTimelineScheduler(l.model(), { sampleRate: 48000, baseTime: BASE });
  sched.advance(BASE - LEAD);
  ok(l.st.dispatch({ type: 'TRANSPORT_SET', tempo: 60 }));
  assert.equal(sched.edit(l.model(), BASE + 0.5).reanchored, false);
  assert.ok(Math.abs(sched.playhead(BASE + 1).position - 1) < 1e-9);
});

test('a loop turned on behind the head is not jumped into: the run plays to its end', () => {
  const l = playingLoop({ tempo: 120, bars: 4, sr: 48000 });
  ok(l.st.dispatch({ type: 'LOOP_SET', enabled: false }));
  l.edit(BASE - LEAD);
  l.run(BASE - LEAD, BASE + 3);
  ok(l.st.dispatch({ type: 'LOOP_SET', enabled: true, start: 0, end: 2 }));
  const h = l.edit(BASE + 3).horizon;
  assert.ok(Math.abs(l.sched.playhead(h).position - (h - BASE)) < 1e-4);
  assert.equal(l.sched.getState().anchor.loop, null);
});
