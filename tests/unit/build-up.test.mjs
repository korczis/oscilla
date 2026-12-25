// The build-up of a looped notes clip (plan issue W022): src/js/studio/build-up.js over the real
// store, and the scheduler's audition (src/js/studio/timeline-compiler.js).
//   - the parts are derived from the lanes that have hits until the user edits them; every edit is
//     one history entry that undo and redo reverse exactly, and none changes the execution state,
//     the studioHash or what is compiled
//   - an entry lives with its clip: gone with it in the same step (clip, track or node removed),
//     back by one undo, copied with a copied clip; a part names no lane without a row
//   - negative: an unknown clip, a note that is none, zero or too many passes, parts, lanes or
//     clips, a wrong shape: refused by the store and by an import, with the reason
//   - playing: the scheduler schedules the lanes of the part of each loop pass; a jump waits for
//     the next pass; an edit keeps the part that plays; the pass count survives a tempo edit
//   - the song: one entry, clips and markers after what is there and over nothing, each lane first
//     heard in its part, compiled as the audition played it
//   node --test tests/unit/build-up.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as actions from '../../src/js/studio/actions.js';
import * as schema from '../../src/js/studio/schema.js';
import * as validate from '../../src/js/studio/validate.js';
import { compileTimeline, createTimelineScheduler } from '../../src/js/studio/timeline-compiler.js';
import { BUILD_UP_TEXT, changeOf, compose, createRun, derivedParts, hears, markerOf, partEdit,
  partsOf, renameLane, songOf } from '../../src/js/studio/build-up.js';
import { BUILD_UP_LIMITS, buildUpOf } from '../../src/js/studio/metadata.js';
import { exportMidi } from '../../src/js/studio/midi-file.js';
import { STARTER, drumClipOf, newDrumClip } from '../../src/js/synth/drums.js';

const { readSmf } = createRequire(import.meta.url)('../browser/lib/smf.cjs');
const [KICK, SNARE, HAT, TOM] = [60, 62, 66, 65];
const LANES = [KICK, SNARE, HAT, TOM];
const ROWS = [KICK, SNARE, 61, HAT, 70, TOM];
const NAMES = { 60: 'Kopák', 62: 'Virbl', 66: 'Hi-hat', 65: 'Tom' };
const nameOf = (n) => NAMES[n];
const ok = (r) => {
  assert.ok(r.ok, r.reason || JSON.stringify(r.errors));
  return r;
};
function loop() {
  const empty = schema.normalizeStudio({ kind: schema.STUDIO_KIND, schemaVersion: 1,
    graph: { nodes: [], edges: [] } });
  const st = actions.createStudioStore(empty, { idGenerator: actions.createIdGenerator(empty) });
  const perc = ok(st.dispatch({ type: 'NODE_ADD', nodeType: 'perc-voice',
    position: { x: 0, y: 0 } })).created.nodes[0];
  ok(st.dispatch(newDrumClip(st.getModel(), perc, STARTER)));
  const clip = drumClipOf(st.getModel(), perc);
  const set = (parts) => st.dispatch({ type: 'METADATA_SET', buildUps: { [clip.id]: parts } });
  /** Dispatches `action`: one entry, undo and redo exact. */
  const once = (action) => {
    const before = JSON.stringify(st.getModel());
    const depth = st.debugInfo().undoDepth;
    ok(st.dispatch(action));
    assert.equal(st.debugInfo().undoDepth, depth + 1);
    const after = JSON.stringify(st.getModel());
    st.undo();
    assert.equal(JSON.stringify(st.getModel()), before, 'undo restores the exact document');
    st.redo();
    assert.equal(JSON.stringify(st.getModel()), after);
  };
  return { st, perc, clip, set, once, model: () => st.getModel(),
    ups: () => st.getModel().metadata.buildUps };
}
const PARTS = [{ lanes: [KICK], passes: 1 }, { lanes: [KICK, SNARE], passes: 2 },
  { lanes: null, passes: 1 }];

test('the parts are derived from the lanes until edited: one lane more in each, two bars each', () => {
  assert.deepEqual(derivedParts(LANES, 1), [{ lanes: [KICK], passes: 2 },
    { lanes: [KICK, SNARE], passes: 2 }, { lanes: [KICK, SNARE, HAT], passes: 2 },
    { lanes: null, passes: 2 }]);
  assert.deepEqual(derivedParts(LANES, 4).map((p) => p.passes), [1, 1, 1, 1]);
  assert.deepEqual(derivedParts([KICK], 2), [{ lanes: null, passes: 1 }]);
  const many = derivedParts(Array.from({ length: 20 }, (_, i) => 40 + i), 1);
  assert.equal(many.length, BUILD_UP_LIMITS.parts);
  assert.equal(many.at(-1).lanes, null, 'the last part has every lane, however many there are');
  const { model, clip, set } = loop();
  assert.equal(partsOf(model(), clip, LANES, ROWS, 1).own, false);
  ok(set(PARTS));
  assert.deepEqual(partsOf(model(), clip, LANES, ROWS, 1), { own: true, parts: PARTS });
});

test('an edit of the parts is one entry, saved with the document and outside what plays', () => {
  const { st, clip, once, set, model } = loop();
  const hash = schema.studioHash(model());
  const compiled = JSON.stringify(compileTimeline(model(), { sampleRate: 48000, passes: 4 }));
  once({ type: 'METADATA_SET', buildUps: { [clip.id]: PARTS } });
  assert.equal(schema.studioHash(model()), hash);
  assert.equal(JSON.stringify(compileTimeline(model(), { sampleRate: 48000, passes: 4 })), compiled,
    'a render has the whole loop');
  const text = schema.serializeStudio(model());
  const back = validate.validateStudioImport(text);
  assert.ok(back.ok, JSON.stringify(back.errors));
  assert.deepEqual(back.model.metadata.buildUps, { [clip.id]: PARTS });
  const depth = st.debugInfo().undoDepth;
  ok(set(PARTS.map((p) => ({ ...p }))));
  assert.equal(st.debugInfo().undoDepth, depth, 'the same parts are no edit');
  ok(set(null));
  assert.equal('buildUps' in model().metadata, false, 'null forgets, and leaves nothing');
});

test('the entry lives and dies with its clip', () => {
  const removals = { clip: (l) => ({ type: 'CLIP_REMOVE', clipId: l.clip.id }),
    track: (l) => ({ type: 'TRACK_REMOVE', trackId: l.clip.trackId }) };
  for (const [what, action] of Object.entries(removals)) {
    const l = loop();
    ok(l.set(PARTS));
    l.once(action(l));
    assert.equal(l.ups(), undefined, `${what} removed: the entry goes in the same step`);
    l.st.undo();
    assert.deepEqual(l.ups(), { [l.clip.id]: PARTS }, `${what}: undo brings both back`);
  }
  const l = loop();
  ok(l.set(PARTS));
  const copy = ok(l.st.dispatch({ type: 'DUPLICATE', clipIds: [l.clip.id] })).created.clips[0];
  assert.deepEqual(l.ups(), { [l.clip.id]: PARTS, [copy]: PARTS });
  ok(l.st.dispatch({ type: 'CLIP_REMOVE', clipId: l.clip.id }));
  assert.deepEqual(l.ups(), { [copy]: PARTS }, 'the copy keeps its own');
  // A node takes the clips that target it: withoutNodes is the one cascade.
  const m = l.model();
  const own = { ...m, timeline: { ...m.timeline,
    clips: m.timeline.clips.map((c) => ({ ...c, target: l.perc })) } };
  assert.equal(schema.withoutNodes(own, [l.perc]).metadata.buildUps, undefined);
});

test('no part names a lane that has no row: a replaced pattern, another voice in a row', () => {
  const { model, clip, set } = loop();
  ok(set([{ lanes: [KICK, 68], passes: 1 }, { lanes: null, passes: 1 }]));
  assert.deepEqual(partsOf(model(), clip, LANES, ROWS, 1).parts[0].lanes, [KICK]);
  assert.deepEqual(renameLane(PARTS, SNARE, 61).map((p) => p.lanes), [[KICK], [KICK, 61], null]);
  assert.deepEqual(renameLane([{ lanes: [KICK, SNARE], passes: 1 }], SNARE, KICK)[0].lanes, [KICK]);
});

test('what is no build-up is refused by the store and by an import, with its reason', () => {
  const { st, clip, model, set } = loop();
  const id = clip.id;
  const L = BUILD_UP_LIMITS;
  const one = (part) => ({ [id]: [part] });
  const bad = {
    'an unknown clip': [{ 'clip-none': PARTS }, /takový klip/],
    'no array': [{ [id]: { lanes: null, passes: 1 } }, /1 až 16 částí/],
    'no parts': [{ [id]: [] }, /1 až 16 částí/],
    'too many parts': [{ [id]: Array.from({ length: L.parts + 1 }, () => PARTS[0]) }, /1 až 16 č/],
    'zero passes': [one({ lanes: null, passes: 0 }), /1 až 16 opakování/],
    'huge passes': [one({ lanes: null, passes: 1e9 }), /1 až 16 opakování/],
    'half a pass': [one({ lanes: null, passes: 1.5 }), /1 až 16 opakování/],
    'a note that is none': [one({ lanes: [200], passes: 1 }), /noty MIDI/],
    'a lane twice': [one({ lanes: [60, 60], passes: 1 }), /různé noty/],
    'too many lanes': [one({ lanes: Array.from({ length: L.lanes + 1 }, (_, i) => i), passes: 1 }),
      /nejvýš 16/],
    'another field': [one({ lanes: null, passes: 1, gain: 2 }), /\{ lanes, passes \}/],
    'a part that is text': [{ [id]: ['x'] }, /\{ lanes, passes \}/],
  };
  const before = model();
  const depth = st.debugInfo().undoDepth;
  for (const [what, [ups, why]] of Object.entries(bad)) {
    const r = st.dispatch({ type: 'METADATA_SET', buildUps: ups });
    assert.equal(r.ok, false, what);
    assert.match(r.reason, why, what);
    const file = JSON.parse(schema.serializeStudio(before));
    file.metadata.buildUps = ups;
    const read = validate.validateStudioImport(JSON.stringify(file));
    assert.equal(read.ok, false, `${what}: an import`);
    assert.match(JSON.stringify(read.errors), why, `${what}: the import's reason`);
  }
  for (const ups of [[], 'x', 7]) {
    const file = JSON.parse(schema.serializeStudio(before));
    file.metadata.buildUps = ups;
    assert.equal(validate.validateStudioImport(JSON.stringify(file)).ok, false);
  }
  const many = JSON.parse(schema.serializeStudio(before));
  many.metadata.buildUps = Object.fromEntries(Array.from({ length: L.clips + 1 },
    (_, i) => [`clip-${i}`, PARTS]));
  assert.match(JSON.stringify(validate.validateStudioImport(JSON.stringify(many)).errors), /64 klip/);
  assert.equal(model(), before);
  assert.equal(st.debugInfo().undoDepth, depth);
  ok(set([{ lanes: [], passes: L.passes }]));
});

test('partEdit: add, copy, remove, move, passes and lanes, and where the part then is', () => {
  const at = (...a) => partEdit(PARTS, ...a, LANES);
  assert.deepEqual(at(0, 'add', null), { index: 1,
    parts: [PARTS[0], { lanes: [KICK, SNARE], passes: 1 }, PARTS[1], PARTS[2]] });
  assert.deepEqual(at(2, 'add', null).parts[3], { lanes: null, passes: 1 });
  assert.deepEqual(at(1, 'copy', null).parts.map((p) => p.passes), [1, 2, 2, 1]);
  assert.deepEqual(at(2, 'remove', null), { index: 1, parts: PARTS.slice(0, 2) });
  assert.deepEqual(at(0, 'move', 1), { index: 1, parts: [PARTS[1], PARTS[0], PARTS[2]] });
  assert.equal(at(0, 'passes', 16).parts[0].passes, 16);
  assert.deepEqual(at(0, 'lane', HAT).parts[0].lanes, [KICK, HAT]);
  assert.deepEqual(at(0, 'lane', KICK).parts[0].lanes, [], 'a silent part is a pause');
  assert.deepEqual(at(2, 'lane', SNARE).parts[2].lanes, [KICK, HAT, TOM]);
  assert.equal(partEdit([{ lanes: [KICK, SNARE, HAT], passes: 1 }], 0, 'lane', TOM, LANES)
    .parts[0].lanes, null, 'every lane is every lane, also one added later');
  for (const no of [at(0, 'move', -1), at(2, 'move', 1), at(0, 'passes', 0), at(0, 'passes', 17),
    at(0, 'passes', 1), at(9, 'copy', null), partEdit([PARTS[0]], 0, 'remove', null, LANES),
    partEdit(Array.from({ length: 16 }, () => PARTS[0]), 0, 'copy', null, LANES),
    partEdit(Array.from({ length: 16 }, () => PARTS[0]), 0, 'add', null, LANES)]) {
    assert.equal(no, null);
  }
});

test('changeOf says what joins and what leaves', () => {
  const say = (parts) => parts.map((_, i) => changeOf(parts, i, LANES, nameOf));
  assert.deepEqual(say([...PARTS, { lanes: [KICK], passes: 1 }, { lanes: [KICK], passes: 1 }]),
    ['+ Kopák', '+ Virbl', '+ Hi-hat, + Tom', '− Virbl, − Hi-hat, − Tom', BUILD_UP_TEXT.same]);
  assert.deepEqual(say([{ lanes: null, passes: 1 }]), [BUILD_UP_TEXT.all]);
});

test('the run: parts by the pass count, the last one held, a jump at the next pass', () => {
  const run = createRun();
  run.set(PARTS);
  run.begin();
  const seen = (n, from = 0) => Array.from({ length: n }, (_, i) => run.at(from + i).index);
  assert.deepEqual(seen(6), [0, 1, 1, 2, 2, 2]);
  assert.deepEqual(run.at(5), { index: 2, pass: 2 });
  run.jump(0, 2);
  assert.equal(run.at(2).index, 1, 'the part that plays ends its pass');
  assert.equal(run.queued(2), 0);
  assert.deepEqual(seen(3, 3), [0, 1, 1]);
  assert.equal(run.queued(3), null);
  run.jump(2, 3);
  run.jump(0, 3);
  assert.equal(run.queued(3), null, 'a tap on the part that plays takes the jump back');
  run.cue(1);
  run.begin();
  assert.deepEqual(seen(3), [1, 1, 2], 'a run starts at the cued part');
  run.cue(9);
  assert.equal(run.cued, 2);
  // An edit while part 1 is in its second pass: it goes on, wherever it is now.
  run.cue(0);
  run.begin();
  const moved = partEdit(PARTS, 1, 'move', -1, LANES);
  run.follow(moved.parts, 2, (i) => moved.parts.indexOf(PARTS[i]));
  assert.deepEqual(run.at(2), { index: 0, pass: 1 });
  assert.deepEqual(seen(3, 3), [1, 2, 2]);
});

/** Runs the scheduler for `seconds` and lists each pass's lanes: [[60], [60, 62], ...]. */
function heard(scheduler, from, to, { onStep = () => {} } = {}) {
  const passes = new Map();
  const put = (it) => {
    if (it.type !== 'note') return;
    const k = Math.floor((it.startTime - 1) / 2 + 1e-6); // one bar at 120 BPM from 1 s
    if (!passes.has(k)) passes.set(k, new Map());
    passes.get(k).set(it.key, it.note);
  };
  const drop = (key) => passes.forEach((p) => p.delete(key));
  for (let t = from; t < to; t += 0.05) {
    const plan = onStep(t);
    if (plan) {
      plan.cancel.forEach(drop);
      plan.schedule.forEach(put);
    }
    scheduler.advance(t).items.forEach(put);
  }
  // The bars that began before `to`: the look-ahead has scheduled a little of the next one.
  return [...passes.keys()].filter((k) => 1 + 2 * k < to).sort((a, b) => a - b)
    .map((k) => [...new Set(passes.get(k).values())].sort((a, b) => a - b));
}

test('the scheduler plays the lanes of each pass, a jump at the next, and every lane without it', () => {
  const { st, model, clip } = loop();
  const run = createRun();
  run.set(PARTS);
  run.begin();
  const audible = (id, note, turn) => id !== clip.id || hears(PARTS[run.at(turn).index], note);
  const make = (hearsFn) => createTimelineScheduler(model(), { sampleRate: 48000, baseTime: 1,
    hears: hearsFn });
  const ALL = [KICK, SNARE, TOM, HAT];
  assert.deepEqual(heard(make(null), 0.9, 4.9), [ALL, ALL]);
  assert.deepEqual(heard(make(audible), 0.9, 8.9), [[KICK], [KICK, SNARE], [KICK, SNARE], ALL]);
  // Jump to the last part in the first pass; then the whole loop from the third pass on.
  const s = make(audible);
  let jumped = false;
  let whole = false;
  const out = {};
  const got = heard(s, 0.9, 6.9, { onStep(t) {
    if (!jumped && t > 1.9) {
      jumped = true;
      run.jump(2, s.playheadInto(t, out).turn);
      return s.audition(audible, t);
    }
    if (!whole && t > 5.5) {
      whole = true;
      run.cue(0);
      return s.audition(null, t);
    }
    return null;
  } });
  assert.deepEqual(got, [[KICK], ALL, ALL]);
  // A tempo edit re-anchors the loop: `pass` starts again, `turn` goes on.
  const again = make(null);
  heard(again, 0.9, 5.5);
  assert.equal(again.playheadInto(5.5, out).turn, 2);
  ok(st.dispatch({ type: 'BATCH', steps: [{ type: 'TRANSPORT_SET', tempo: 60 },
    { type: 'LOOP_SET', start: 0, end: 4 }] }));
  again.edit(model(), 5.5);
  again.advance(5.7);
  again.playheadInto(5.7, out);
  assert.deepEqual([out.pass, out.turn], [0, 2]);
});

const song = (l, parts, opts = {}) => compose(l.model(), l.model().timeline.clips
  .find((c) => c.id === l.clip.id), parts, { target: l.perc, lanes: LANES, nameOf, ...opts });
/** The lanes that start in each bar of the song from `start`, from the compiled timeline. */
const bars = (model, start) => {
  const w = compileTimeline(model, { sampleRate: 48000, startPosition: start });
  const out = [];
  for (const it of w.items) {
    if (it.type !== 'note') continue;
    const bar = Math.floor((it.position - start) / 2 + 1e-6);
    (out[bar] ||= new Set()).add(it.note);
  }
  return Array.from(out, (s) => [...(s || [])].sort((a, b) => a - b));
};

test('the song: one entry, each lane joins in its part, exactly what the audition plays', () => {
  const l = loop();
  const r = song(l, PARTS);
  assert.equal(r.start, 0);
  assert.equal(r.clips, 4);
  l.once(r.action);
  const m = l.model();
  assert.deepEqual(bars(m, 0), [[KICK], [KICK, SNARE], [KICK, SNARE], [KICK, SNARE, TOM, HAT]]);
  assert.deepEqual(m.timeline.markers.map((x) => [x.time, x.label]), [[0, '1. + Kopák'],
    [2, '2. + Virbl'], [6, '3. + Hi-hat, + Tom']]);
  assert.deepEqual(m.timeline.loop, { enabled: true, start: 0, end: 8 });
  assert.equal(m.timeline.clips.length, 4);
  // The way back to it is read from the document, so a reload or an undo cannot make it stale.
  assert.deepEqual(songOf(m), { clipId: m.timeline.clips.find((c) => c.id !== l.clip.id).id,
    start: 0, looped: true, clipIds: m.timeline.clips.map((c) => c.id) });
  assert.equal(m.timeline.clips.find((c) => c.id === l.clip.id).start, 6,
    'the loop is the first pass that has every lane, so nothing plays twice');
  assert.ok(m.timeline.tracks.some((t) => t.name === BUILD_UP_TEXT.track && t.target === l.perc));
});

test('the song with no whole part, with a pause', () => {
  const l = loop();
  const parts = [{ lanes: [HAT], passes: 1 }, { lanes: [], passes: 1 }, { lanes: [KICK], passes: 1 }];
  const r = song(l, parts);
  assert.equal(r.clips, 2);
  ok(l.st.dispatch(r.action));
  assert.equal(l.model().timeline.clips.find((c) => c.id === l.clip.id).start, 6,
    'the loop follows the song');
  assert.equal(l.model().timeline.loop.end, 6);
  assert.deepEqual(bars(l.model(), 0).slice(0, 3), [[HAT], [], [KICK]]);
});

test('the song beside other clips goes after the last of them and moves nothing', () => {
  const l = loop();
  const track = ok(l.st.dispatch({ type: 'TRACK_ADD', kind: 'event', target: l.perc }))
    .created.tracks[0];
  ok(l.st.dispatch({ type: 'CLIP_ADD', trackId: track, kind: 'notes', startBeats: 2,
    durationBeats: 6, payload: { notes: [{ at: 0, note: 64, len: 1, vel: 0.8 }] } }));
  const before = l.model().timeline;
  const r = song(l, PARTS);
  assert.equal(r.start, 4);
  ok(l.st.dispatch(r.action));
  const after = l.model().timeline;
  for (const c of before.clips) {
    assert.deepEqual(after.clips.find((x) => x.id === c.id), c, 'every clip stays as it was');
  }
  assert.ok(after.clips.filter((c) => !before.clips.some((b) => b.id === c.id))
    .every((c) => c.start >= 4));
  assert.deepEqual(bars(l.model(), 4), [[KICK], [KICK, SNARE], [KICK, SNARE],
    [KICK, SNARE, TOM, HAT]]);
  ok(l.st.dispatch({ type: 'CLIP_ADD', trackId: track, kind: 'notes', startBeats: 24,
    durationBeats: 1, payload: { notes: [{ at: 0, note: 64, len: 1, vel: 0.8 }] } }));
  assert.equal(song(l, PARTS).start, 14, 'on the bar line after a clip that ends inside a bar');
  l.st.undo();
  const again = song(l, PARTS);
  assert.equal(again.start, 12, 'a second song goes after the first');
  assert.notEqual(again.action.steps[0].id, r.action.steps[0].id);
});

test('songOf: null without a song, the last of two, and not looped once the loop is elsewhere', () => {
  const l = loop();
  assert.equal(songOf(l.model()), null);
  ok(l.st.dispatch(song(l, PARTS).action));
  const second = song(l, PARTS);
  ok(l.st.dispatch(second.action));
  assert.deepEqual([songOf(l.model()).start, songOf(l.model()).looped], [second.start, true]);
  ok(l.st.dispatch({ type: 'LOOP_SET', start: 0, end: 2 }));
  assert.equal(songOf(l.model()).looped, false);
});

test('the song is refused for a silent loop and past the hour', () => {
  const l = loop();
  assert.equal(song({ ...l, model: () => ({ ...l.model(), timeline: { ...l.model().timeline,
    clips: [{ ...l.clip, payload: { notes: [] } }] } }) }, PARTS).refused, BUILD_UP_TEXT.empty);
  const late = { ...l.clip, id: 'clip-late', start: 3590 };
  assert.equal(song({ ...l, model: () => ({ ...l.model(), timeline: { ...l.model().timeline,
    clips: [...l.model().timeline.clips, late] } }) }, PARTS).refused, BUILD_UP_TEXT.tooLong);
});

test('B2 a part that drops many lanes: its marker holds what fits, and the song is made', () => {
  const l = loop();
  const long = (n) => ({ 60: 'Kopák s dlouhým jménem', 62: 'Virbl s dlouhým jménem',
    66: 'Hi-hat zavřený tlumený', 65: 'Tom střední hluboký' })[n];
  const parts = [{ lanes: null, passes: 1 }, { lanes: [], passes: 1 }, { lanes: null, passes: 1 }];
  ok(l.st.dispatch(song(l, parts, { nameOf: long }).action));
  const [, label] = l.model().timeline.markers.map((x) => x.label);
  assert.ok(label.length <= schema.NAME_MAX_CHARS && label.endsWith(', …'), label);
  assert.equal(label, '2. − Kopák s dlouhým jménem, − Virbl s dlouhým jménem, …');
  assert.equal(markerOf(PARTS, 1, LANES, nameOf), '2. + Virbl', 'a short one is whole');
  assert.ok(markerOf(PARTS, 1, LANES, () => 'x'.repeat(90)).length <= schema.NAME_MAX_CHARS);
});

test('B3 the song as a file: one track from its first bar, every pass, and nothing else', () => {
  const KICKS = 36; // General MIDI
  for (const beside of [false, true]) {
    const l = loop();
    ok(l.set(PARTS));
    if (beside) {
      ok(l.st.dispatch({ type: 'CLIP_ADD', trackId: l.clip.trackId, kind: 'notes', startBeats: 4,
        durationBeats: 4, payload: { notes: [{ at: 0, note: 64, len: 1, vel: 0.8 }] } }));
    }
    ok(l.st.dispatch(song(l, PARTS).action));
    for (const moved of [false, true]) { // the loop region left the song: the markers place it
      if (moved) ok(l.st.dispatch({ type: 'LOOP_SET', start: 0, end: 2 }));
      const s = songOf(l.model());
      assert.equal(s.clipIds.length, 4, `beside ${beside}, moved ${moved}`);
      const file = exportMidi(l.model(), { song: s });
      const smf = readSmf(Buffer.from(file.bytes));
      assert.deepEqual([smf.format, smf.tracks, file.name], [0, 1, 'gradace.mid']);
      const bar = (note) => Math.min(...smf.ons.filter((o) => o[2] === note).map((o) => o[0])) / 4;
      assert.equal(Math.floor(bar(KICKS)), 0, 'the kick from the first bar');
      assert.equal(Math.floor(bar(38)), 1, 'the snare from the second');
      assert.equal(Math.floor(bar(42)), 3, 'the hat from the fourth');
      assert.ok(Math.max(...smf.ons.map((o) => o[0])) < 16, 'and nothing after the song');
    }
  }
  // Begins with every lane, or ends without: the loop's own clip is a pass of it, or is not.
  const l = loop();
  ok(l.st.dispatch(song(l, [{ lanes: null, passes: 1 }, { lanes: [KICK], passes: 1 }]).action));
  ok(l.st.dispatch({ type: 'LOOP_SET', start: 0, end: 1 }));
  assert.deepEqual([songOf(l.model()).start, songOf(l.model()).clipIds.length], [0, 2]);
  const none = loop();
  ok(none.st.dispatch(song(none, [{ lanes: [KICK], passes: 2 }]).action));
  assert.equal(songOf(none.model()).clipIds.length, 2, 'the loop after it is no pass of it');
  ok(none.st.dispatch({ type: 'LOOP_SET', start: 0, end: 1 }));
  assert.equal(songOf(none.model()).clipIds.length, 2);
});

test('B4 a note with a probability is drawn in every bar of the song as in every loop', () => {
  for (const grid of [undefined, { stepBeats: 0.25, swing: 0.2, seed: 7 }]) {
    const l = loop();
    ok(l.st.dispatch({ type: 'CLIP_UPDATE', clipId: l.clip.id, payload: { ...(grid ? { grid } : {}),
      notes: [{ at: 0, note: KICK, len: 0.1, vel: 0.8, p: 0.5 },
        { at: 1, note: SNARE, len: 0.1, vel: 0.8 }] } }));
    const PASSES = 16;
    const count = (w) => w.items.filter((it) => it.type === 'note' && it.note === KICK)
      .map((it) => Math.round((it.startTime) / 2));
    const looped = count(compileTimeline(l.model(), { sampleRate: 48000, passes: PASSES + 1 }));
    ok(l.st.dispatch(song(l, [{ lanes: null, passes: PASSES }]).action));
    const own = l.model().timeline.clips.filter((c) => c.id !== l.clip.id);
    assert.equal(own.length, PASSES - 1);
    assert.ok(own.every((c) => c.payload.notes[0].p === 0.5), 'the probability stays a note\'s own');
    const got = count(compileTimeline(l.model(), { sampleRate: 48000, passes: 1 }));
    // The loop's clip is pass 0; bar k of the song draws as pass k + 1 of the loop.
    assert.deepEqual(got.filter((b) => b > 0), looped.filter((k) => k > 1).map((k) => k - 1));
    assert.ok(got.length > 3 && got.length < 13, `${got}`);
  }
});

test('B5 a clip whose id is a name of Object has no build-up but its own', () => {
  for (const id of ['constructor', 'toString', '__proto__']) {
    const l = loop();
    ok(l.set(PARTS)); // the document has a build-up, of another clip
    const model = JSON.parse(schema.serializeStudio(l.model()).replaceAll(`"${l.clip.id}"`,
      JSON.stringify(id)).replace(`${JSON.stringify(id)}:[`, '"clip-other":['));
    const clip = { ...l.clip, id };
    assert.equal(buildUpOf(model, id), null, id);
    assert.equal(buildUpOf(l.model(), id), null, id);
    assert.equal(partsOf(l.model(), clip, LANES, ROWS, 1).own, false, id);
    assert.equal(partsOf({ metadata: {} }, clip, LANES, ROWS, 1).own, false, id);
  }
  const l = loop();
  const file = JSON.parse(schema.serializeStudio(l.model()));
  file.timeline.clips[0].id = 'constructor';
  const read = validate.validateStudioImport(JSON.stringify(file));
  assert.ok(read.ok, JSON.stringify(read.errors));
  const st = actions.createStudioStore(read.model,
    { idGenerator: actions.createIdGenerator(read.model) });
  // The document takes no such key: an edit is refused with a way out, and nothing is written.
  const before = st.getModel();
  const no = st.dispatch({ type: 'METADATA_SET', buildUps: { constructor: PARTS } });
  assert.equal(no.ok, false);
  assert.match(no.reason || JSON.stringify(no.errors), /nejde uložit.*Duplikujte klip/);
  assert.equal(st.getModel(), before);
  ok(st.dispatch({ type: 'DUPLICATE', clipIds: ['constructor'] }));
  assert.equal(st.getModel().metadata.buildUps, undefined);
});

test('B7 a part tapped just before the loop ends begins whole: in the pass still to be changed',
  () => {
    for (const before of [0.2, 0.03, 0.02, 0.01, 0.001]) {
      const { model, clip } = loop();
      const run = createRun();
      run.set([{ lanes: [KICK], passes: 16 }, { lanes: [SNARE, TOM, HAT], passes: 16 }]);
      const parts = [[KICK], [SNARE, TOM, HAT]];
      run.begin();
      const audible = (id, note, turn) => id !== clip.id || parts[run.at(turn).index].includes(note);
      const s = createTimelineScheduler(model(), { sampleRate: 48000, baseTime: 1, hears: audible });
      for (let t = 0.9; t < 3 - before; t += 0.02) s.advance(t);
      const now = 3 - before;
      const due = s.turnDue(now);
      assert.equal(due, before > 0.1 ? 0 : due, 'well before the end it is the pass that plays');
      run.jump(1, due);
      s.audition(audible, now);
      const notes = new Map();
      for (const it of s.getState().active) notes.set(it.key, it);
      for (let t = now; t < 6.9; t += 0.02) s.advance(t).items.forEach((it) => notes.set(it.key, it));
      const passes = [0, 1, 2].map((k) => new Set([...notes.values()].filter((it) => it.type === 'note'
        && Math.floor((it.startTime - 1) / 2 + 1e-6) === k).map((it) => it.note)));
      assert.ok(!(passes[1].has(KICK) && passes[1].has(SNARE)), `${before}: one part in a pass`);
      assert.ok(passes[2].has(SNARE) && !passes[2].has(KICK), `${before}: then the tapped one`);
    }
  });
