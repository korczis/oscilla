// The 'step-ring' kind (plan issue W021, ADR 0086): the ring's geometry, the edits that move
// notes, the controller the ring and the grid share, the one pointer gesture and the ring's own
// view. Negative cases, each asserted: a move onto a taken step, past the clip's end, past the
// edge and of a hit another edit removed; an even spread of more hits than steps; a second
// finger, Escape and pointercancel; a disabled ring.
//   node --test tests/unit/ui-kind-step-ring.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameSubscriberCount } from '../../src/js/charts/frame-loop.js';
import stepRing from '../../src/js/ui/catalog/kinds/step-ring.js';
import { arcAt, arcPath, arcStarts, lanePath, nearestStart, pointAt, stackRadii, turnOf, unwrap }
  from '../../src/js/ui/kinds/ring-geometry.js';
import { MOVE_TEXT, evenSpread, moveNote, rotateLane, spreadLane, spreadSteps }
  from '../../src/js/ui/kinds/step-edits.js';
import { TAP_PX, bindStroke } from '../../src/js/ui/kinds/step-gesture.js';
import { STEP_VEL, createStepGrid, stepAtPosition, stepLengths }
  from '../../src/js/ui/kinds/step-grid-model.js';
import { mountStepRing } from '../../src/js/ui/kinds/step-ring.js';
import { fakeEl } from './fixtures/fake-el.mjs';

const SB = 0.25;
const KICK = 60;
const SNARE = 62;
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const note = (step, n = KICK, extra = {}) => ({ at: step * SB, note: n, len: SB, vel: STEP_VEL,
  ...extra });
const RICH = { len: 0.5, vel: 0.93, p: 0.5, r: 3, slide: true };
const grid16 = { steps: 16, stepBeats: SB, hit: { len: SB, vel: STEP_VEL } };
const stepsOf = (notes, n = KICK) => notes.filter((x) => x.note === n).map((x) => x.at / SB);

// ------------------------------------------------------------------------------ the geometry
test('equal arcs: step i of n starts at i/n of a turn; the last arc closes the circle at 1', () => {
  for (const n of [1, 3, 7, 16, 32, 64]) {
    const starts = arcStarts(new Array(n).fill(0.1));
    assert.equal(starts.length, n + 1);
    assert.equal(starts[n], 1);
    for (let i = 0; i < n; i += 1) near(starts[i], i / n);
  }
  assert.deepEqual(arcStarts([]), [1]);
  assert.deepEqual(arcStarts([0, 0]), [0, 0, 1]);
});

test('arcs of different lengths: a boundary belongs to the later arc, every arc is found', () => {
  const starts = arcStarts([1, 2, 5]);
  assert.deepEqual(starts, [0, 0.125, 0.375, 1]);
  assert.equal(arcAt(starts, 0.125), 1);
  assert.equal(arcAt(starts, 0.125 - 1e-9), 0);
  assert.equal(arcAt(starts, 0.999), 2);
  assert.equal(arcAt(starts, 1), 0, 'a whole turn is the start again');
  assert.equal(arcAt(starts, -0.1), 2);
});

test('a point on the circle gives its own step back, for every step count', () => {
  for (const n of [4, 16, 32, 64]) {
    const starts = arcStarts(new Array(n).fill(1));
    for (let i = 0; i < n; i += 1) {
      const p = pointAt(starts[i], 122);
      near(Math.hypot(p.x, p.y), 122, 1e-9);
      assert.equal(nearestStart(starts, turnOf(p.x, p.y)), i);
      // Up to half a step either way is still that step.
      for (const off of [-0.49, 0.49]) {
        const q = pointAt((i + off) / n, 90);
        assert.equal(nearestStart(starts, turnOf(q.x, q.y)), i, `${n} ${i} ${off}`);
      }
    }
  }
  assert.equal(turnOf(0, -1), 0, 'the top is the start');
  near(turnOf(1, 0), 0.25);
});

test('unwrap: a drag over the top goes on, the nearest way round', () => {
  assert.equal(unwrap(15, 0, 16), 16);
  assert.equal(unwrap(0, 15, 16), -1);
  assert.equal(unwrap(17, 3, 16), 19);
  assert.equal(unwrap(4, 6, 16), 6);
});

test('a lane is a closed polygon, one hit a spoke, none nothing; a stack keeps every lane', () => {
  assert.equal(lanePath([], 10), '');
  assert.equal(lanePath([0.25], 10), 'M0 0L10 0');
  assert.equal(lanePath([0, 0.25, 0.5], 10), 'M0 -10L10 0L0 10Z');
  assert.match(arcPath(0, 0.25, 10), /^M 0 -10 A 10 10 0 0 1 10 0$/);
  assert.match(arcPath(0, 0.75, 10), / 0 1 1 /);
  assert.deepEqual(stackRadii(1, 12), [12]);
  assert.deepEqual(stackRadii(3, 12), [12, 9, 6]);
});

// ------------------------------------------------------------------------------ swing
test('swing: a late step starts later, the loop stays whole, the position maps back', () => {
  const grid = { stepBeats: SB, swing: 0.5, seed: 0 };
  const lengths = stepLengths(16, grid);
  near(lengths.reduce((s, l) => s + l, 0), 16);
  const starts = arcStarts(lengths);
  assert.ok(starts[1] > 1 / 16, 'the second sixteenth is late');
  near(starts[2], 2 / 16);
  assert.equal(stepAtPosition(1.01, grid), 0, 'the late step is not due yet');
  assert.equal(stepAtPosition(starts[1] * 16 + 1e-6, grid), 1);
  assert.equal(stepAtPosition(2, grid), 2);
  assert.deepEqual(stepLengths(4, { stepBeats: SB, swing: 0 }), [1, 1, 1, 1]);
});

// ------------------------------------------------------------------------------ the even spread
/** An independent Bjorklund (Toussaint's pairing form), written for this test only. */
function bjorklund(k, n) {
  let a = Array.from({ length: k }, () => [1]);
  let b = Array.from({ length: n - k }, () => [0]);
  while (b.length > 1) {
    const m = Math.min(a.length, b.length);
    const joined = a.slice(0, m).map((x, i) => [...x, ...b[i]]);
    const rest = a.length > m ? a.slice(m) : b.slice(m);
    a = joined;
    b = rest;
  }
  return [...a, ...b].flat();
}
const isRotation = (x, y) => `${x.join('')}${x.join('')}`.includes(y.join(''));

test('the even spread: k distinct steps, step 0 first, even gaps, a rotation of Bjorklund', () => {
  for (let n = 1; n <= 64; n += 1) {
    for (let k = 1; k <= n; k += 1) {
      const at = evenSpread(k, n);
      assert.equal(new Set(at).size, k, `${k} in ${n}`);
      assert.equal(at[0], 0);
      const gaps = at.map((s, i) => (i + 1 < k ? at[i + 1] : at[0] + n) - s);
      for (const g of gaps) assert.ok(g === Math.floor(n / k) || g === Math.ceil(n / k));
      const bits = Array.from({ length: n }, (_, i) => (at.includes(i) ? 1 : 0));
      assert.ok(isRotation(bits, bjorklund(k, n)), `${k} in ${n} is a rotation`);
    }
  }
});

test('the even spread: fixed cases, a rotation, none, and more hits than steps refused', () => {
  assert.deepEqual(evenSpread(3, 8), [0, 3, 6]);
  assert.deepEqual(evenSpread(5, 8), [0, 2, 4, 5, 7]);
  assert.deepEqual(evenSpread(4, 16), [0, 4, 8, 12]);
  assert.deepEqual(evenSpread(7, 12), [0, 2, 4, 6, 7, 9, 11]);
  assert.deepEqual(evenSpread(3, 8, 3), [1, 3, 6]);
  assert.deepEqual(evenSpread(0, 8), []);
  for (const bad of [9, -1, 1.5, NaN]) assert.equal(evenSpread(bad, 8), null);
  assert.deepEqual(spreadLane([], KICK, 17, grid16), { refused: MOVE_TEXT.spread(16) });
});

// ------------------------------------------------------------------------------ the edits
test('a move keeps length, velocity, probability, ratchet and slide, and the other notes', () => {
  const notes = [note(0, KICK, RICH), note(4, SNARE), { at: 0.1, note: KICK, len: SB, vel: 0.5 }];
  const { notes: out } = moveNote(notes, 0, 5, grid16);
  assert.deepEqual(out.find((n) => n.at === 5 * SB), { ...note(5), ...RICH });
  assert.equal(out.length, 3);
  assert.ok(out.includes(notes[1]) && out.includes(notes[2]), 'the others are the same objects');
  assert.deepEqual(notes[0], note(0, KICK, RICH), 'the input is not changed');
});

test('negative: a taken step and a note past the end refuse the move', () => {
  const notes = [note(0), note(3), note(3, SNARE), note(1, KICK, { len: 1 })];
  assert.deepEqual(moveNote(notes, 0, 3, grid16), { refused: MOVE_TEXT.taken(3) });
  assert.ok(moveNote(notes, 2, 0, grid16).notes, 'another lane takes no step of this one');
  assert.deepEqual(moveNote(notes, 3, 14, grid16), { refused: MOVE_TEXT.long(14) });
});

test('a rotation carries every note of the lane round the loop and back again', () => {
  const notes = [note(0), note(4, SNARE), { at: 0.6, note: KICK, len: 0.1, vel: 0.5 }, note(15)]
    .sort((a, b) => a.at - b.at);
  const once = rotateLane(notes, KICK, 1, grid16).notes;
  assert.deepEqual(stepsOf(once, SNARE), [4]);
  assert.deepEqual(stepsOf(once).map((x) => Math.round(x * 100) / 100), [0, 1, 3.4]);
  let back = notes;
  for (let i = 0; i < 16; i += 1) back = rotateLane(back, KICK, 1, grid16).notes;
  back.forEach((n, i) => near(n.at, notes[i].at, 1e-9));
  assert.equal(back.length, notes.length);
  assert.deepEqual(rotateLane([note(0, KICK, { len: 1 })], KICK, -1, grid16),
    { refused: MOVE_TEXT.long(15) });
});

test('a spread starts at the lane\'s first hit and keeps the hits\' fields in order', () => {
  const notes = [note(2, KICK, RICH), note(3), { at: 0.1, note: KICK, len: 0.1, vel: 0.5 },
    note(4, SNARE)].sort((a, b) => a.at - b.at);
  assert.deepEqual(spreadSteps(notes, KICK, 4, grid16), [2, 6, 10, 14]);
  const { notes: out } = spreadLane(notes, KICK, 4, grid16);
  assert.deepEqual(out.filter((n) => n.note === KICK && n.at !== 0.1).map((n) => n.at / SB),
    [2, 6, 10, 14]);
  assert.deepEqual(out.find((n) => n.at === 0.5), { ...note(2), ...RICH });
  assert.ok(out.some((n) => n.at === 0.1), 'an off-grid note stays');
  assert.equal(out.filter((n) => n.note === SNARE).length, 1);
});

// ------------------------------------------------------------------------------ the controller
/** The shared controller with an owner that commits into the payload, as the store does. */
function editor(notes = [], more = {}) {
  const log = { actions: [], said: [] };
  const model = createStepGrid({ mode: 'notes', lanes: [KICK, SNARE],
    laneNames: ['Kopák', 'Virbl'], clipId: 'c', payload: { notes }, steps: 16, stepBeats: SB,
    pageSteps: 8,
    commit: (a) => {
      log.actions.push(a);
      model.set({ payload: a.payload });
      return true;
    },
    onView: (v) => { log.view = v; model.set(v); }, say: (s) => log.said.push(s), ...more });
  const kicks = () => stepsOf(log.actions.length ? log.actions.at(-1).payload.notes : notes);
  return { model, log, kicks };
}

test('a drag from a hit moves it once, on release, and the focus goes with it', () => {
  const { model, log, kicks } = editor([note(2, KICK, RICH)]);
  model.down(0, 2);
  model.over(0, 3);
  model.over(0, 7);
  assert.deepEqual(model.previewSteps(), [7]);
  assert.equal(log.actions.length, 0, 'nothing is written while it is held');
  assert.equal(model.up(), true);
  assert.equal(log.actions.length, 1);
  assert.deepEqual(kicks(), [7]);
  assert.deepEqual(log.actions[0].payload.notes, [{ ...note(7), ...RICH }]);
  assert.deepEqual(model.focus, { lane: 0, step: 7 });
});

test('a drag over the top of the ring lands on the wrapped step; a tap still toggles', () => {
  const { model, log, kicks } = editor([note(15)]);
  model.down(0, 15);
  model.over(0, 17);
  model.up();
  assert.deepEqual(kicks(), [1]);
  model.down(0, 1);
  model.up();
  assert.deepEqual(kicks(), []);
  model.down(0, 14); // an empty step paints, over the top too
  model.over(0, 17);
  model.up();
  assert.deepEqual(kicks(), [0, 1, 14, 15]);
  assert.equal(log.actions.length, 3);
});

test('negative: a drag onto a taken step or back home writes nothing and says why', () => {
  const { model, log } = editor([note(0), note(3)]);
  model.down(0, 0);
  model.over(0, 3);
  model.up();
  assert.deepEqual([log.actions.length, log.said], [0, [MOVE_TEXT.taken(3)]]);
  model.down(0, 0);
  model.over(0, 5);
  model.over(0, 0);
  model.up();
  assert.equal(log.actions.length, 0, 'a hit put back is no edit, and no toggle');
});

test('a store change during a drag moves nothing held, and the release judges what is there', () => {
  const { model, log } = editor([note(0), note(4, SNARE)]);
  model.down(0, 0);
  model.over(0, 5);
  model.set({ payload: { notes: [note(0), note(4, SNARE), note(9)] } });
  assert.deepEqual([model.drag.from, model.drag.to], [0, 5]);
  model.up();
  assert.deepEqual(stepsOf(log.actions[0].payload.notes), [5, 9], 'the other edit is kept');
  // The held hit was removed meanwhile: refused with its sentence.
  model.down(0, 5);
  model.over(0, 6);
  model.set({ payload: { notes: [note(9)] } });
  model.up();
  assert.equal(log.actions.length, 1);
  assert.deepEqual(log.said, [MOVE_TEXT.gone]);
  // Its lane left the view: the gesture ends.
  model.down(0, 9);
  model.set({ lanes: [SNARE] });
  assert.equal(model.drag, null);
  assert.equal(model.up(), false);
});

test('a lane shown elsewhere keeps the held drag on its note', () => {
  const { model, log } = editor([note(0)]);
  model.down(0, 0);
  model.set({ lanes: [SNARE, KICK] });
  assert.equal(model.drag.lane, 1);
  assert.equal(model.over(1, 2), true);
  model.up();
  assert.deepEqual(stepsOf(log.actions[0].payload.notes), [2]);
});

test('keys: Alt+arrows move the hit, Alt+Shift+arrows rotate the lane, one action each', () => {
  const { model, log, kicks } = editor([note(0), note(4)]);
  model.key('Alt+ArrowRight');
  assert.deepEqual(kicks(), [1, 4]);
  assert.equal(model.focus.step, 1);
  model.key('Alt+Shift+ArrowRight');
  assert.deepEqual(kicks(), [2, 5]);
  model.key('Alt+Shift+ArrowLeft');
  model.key('Alt+ArrowLeft');
  assert.deepEqual(kicks(), [0, 4]);
  assert.equal(log.actions.length, 4);
  // Negative: past the edge, and on an empty step.
  model.key('Alt+ArrowLeft');
  model.key('ArrowRight');
  model.key('Alt+ArrowRight');
  assert.equal(log.actions.length, 4);
  assert.deepEqual(log.said, [MOVE_TEXT.edge, MOVE_TEXT.empty]);
});

test('a proposed spread is only shown until it is applied, and a lane change drops it', () => {
  const { model, log, kicks } = editor([note(1)]);
  model.propose(4);
  assert.deepEqual(model.previewSteps(), [1, 5, 9, 13]);
  assert.equal(log.actions.length, 0);
  model.focusTo(1, 0);
  assert.equal(model.state().proposal, null);
  model.focusTo(0, 1);
  model.propose(4);
  assert.equal(model.spread(4), true);
  assert.deepEqual(kicks(), [1, 5, 9, 13]);
  assert.equal(model.state().proposal, null);
  assert.equal(log.actions.length, 1);
  model.set({ disabled: true });
  assert.equal(model.spread(2), false);
  assert.equal(model.nudge(1), false);
  assert.equal(model.rotate(1), false);
});

// ------------------------------------------------------------------------------ the gesture
/** bindStroke on a fake surface whose x coordinate is the step, 10 px a step. */
function stroke(notes) {
  const { model, log, kicks } = editor(notes);
  const surface = fakeEl();
  let previews = 0;
  bindStroke(surface, { model, listen: (el, t, fn) => el.addEventListener(t, fn),
    at: (e) => ({ lane: 0, step: Math.floor(e.clientX / 10) }),
    preview: () => { previews += 1; } });
  const fire = (t, x, more = {}) => surface.fire(t, { clientX: x, clientY: 0, pointerId: 1,
    button: 0, ...more });
  return { model, log, kicks, fire, previews: () => previews };
}

test('the gesture: travel under TAP_PX is a tap; past it the hit under the finger moves', () => {
  const s = stroke([note(0)]);
  s.fire('pointerdown', 8);
  s.fire('pointermove', 8 + TAP_PX - 1); // over step 1 already, but a shaking finger
  s.fire('pointerup', 8 + TAP_PX - 1);
  assert.deepEqual(s.kicks(), [], 'a tap toggled it off');
  s.fire('pointerdown', 25);
  s.fire('pointerup', 25);
  s.fire('pointerdown', 25);
  s.fire('pointermove', 65);
  assert.ok(s.previews() >= 3, 'the drag is shown while it is held');
  s.fire('pointermove', 95, { pointerId: 7 }); // another pointer's move is not this drag's
  s.fire('pointerup', 65);
  assert.deepEqual(s.kicks(), [6]);
});

test('negative: a second finger, Escape and pointercancel restore and write nothing', () => {
  for (const end of [(s) => s.fire('pointerdown', 90, { pointerId: 2 }),
    (s) => s.fire('keydown', 0, { key: 'Escape' }), (s) => s.fire('pointercancel', 0)]) {
    const s = stroke([note(0)]);
    s.fire('pointerdown', 5);
    s.fire('pointermove', 55);
    assert.ok(s.model.drag);
    end(s);
    assert.equal(s.model.drag, null);
    s.fire('pointerup', 55);
    assert.equal(s.log.actions.length, 0);
  }
  // A right press is no drag, and the context menu opens the step's detail.
  const s = stroke([note(0)]);
  s.fire('pointerdown', 5, { button: 2 });
  assert.equal(s.model.drag, null);
  assert.equal(s.fire('contextmenu', 25), true);
  assert.deepEqual(s.log.view, { menu: { lane: 0, step: 2 } });
});

test('one gesture over the controller: a finger on the other view cancels it (review 745 R2)', () => {
  const { model, log } = editor([note(2), note(1, SNARE)]);
  const view = (lane) => {
    const el = fakeEl();
    bindStroke(el, { model, listen: (x, t, fn) => x.addEventListener(t, fn),
      at: (e) => ({ lane, step: Math.floor(e.clientX / 10) }), preview() {} });
    return (t, x, id) => el.fire(t, { clientX: x, clientY: 0, pointerId: id, button: 0 });
  };
  const [ring, grid] = [view(0), view(1)];
  ring('pointerdown', 25, 9);
  ring('pointermove', 35, 9);
  grid('pointerdown', 15, 10);
  assert.equal(model.drag, null);
  ring('pointermove', 85, 9);
  grid('pointermove', 45, 10);
  ring('pointerup', 85, 9);
  grid('pointerup', 45, 10);
  assert.deepEqual([log.actions.length, model.focus], [0, { lane: 0, step: 0 }]);
  grid('pointerdown', 15, 11); // and the next gesture is whole again
  grid('pointerup', 15, 11);
  assert.equal(log.actions.length, 1);
});

test('a pointer lost with neither up nor cancel lets go and the views draw again (R5)', () => {
  const doc = Object.assign(fakeEl(), { hidden: false, defaultView: fakeEl() });
  for (const lose of [(s) => s.fire('lostpointercapture', { target: s }),
    () => doc.defaultView.fire('blur', {}),
    () => { doc.hidden = true; doc.fire('visibilitychange', {}); }]) {
    const { model, log } = editor([note(2)]);
    const surface = Object.assign(fakeEl(), { ownerDocument: doc });
    let drawn = 0;
    model.subscribe(() => { if (!model.drag) drawn += 1; });
    bindStroke(surface, { model, listen: (el, t, fn) => el.addEventListener(t, fn),
      at: (e) => ({ lane: 0, step: Math.floor(e.clientX / 10) }), preview() {} });
    const fire = (t, x, more) => surface.fire(t, { clientX: x, clientY: 0, pointerId: 1,
      button: 0, ...more });
    fire('pointerdown', 25);
    fire('pointermove', 65);
    fire('lostpointercapture', 65, { target: {} }); // the finger's first element, not the surface
    doc.hidden = false;
    doc.fire('visibilitychange', {});
    assert.ok(model.drag, 'the capture moving to the surface is no loss');
    lose(surface);
    assert.equal(model.drag, null);
    assert.ok(drawn > 0);
    fire('pointerup', 65);
    assert.equal(log.actions.length, 0);
  }
});

test('the lane, the step and the page change on release, never by a page scroll (R6)', () => {
  const { model, log } = editor([note(2), note(4, SNARE)]);
  model.down(1, 4);
  model.over(1, 5);
  assert.deepEqual(model.focus, { lane: 0, step: 0 });
  model.cancel(); // the browser took the finger to scroll
  assert.deepEqual([model.focus, log.actions.length], [{ lane: 0, step: 0 }, 0]);
  model.down(1, 4);
  model.up();
  assert.deepEqual(model.focus, { lane: 1, step: 4 });
});

test('choosing a lane leaves the page where the playhead put it (R3)', () => {
  const { model } = editor([note(0)]);
  model.set({ pageSteps: 4, page: 2 });
  assert.equal(model.followPage(8), null);
  model.focusLane(1);
  assert.deepEqual([model.state().page, model.focus.lane], [2, 1]);
  assert.equal(model.followPage(12), 3, 'the page still follows');
  model.down(1, 9);
  assert.equal(model.followPage(12), null, 'not under a held drag');
  model.cancel();
});

test('clearing a lane: every hit of it, off the grid too, in one entry; the others stay (R4)', () => {
  const { model, log } = editor([note(0), note(3), { ...note(5), at: 1.3 }, note(4, SNARE)]);
  assert.equal(model.clearLane(), true);
  assert.equal(log.actions.length, 1);
  assert.deepEqual(log.actions[0].payload.notes.map((n) => n.note), [SNARE]);
  assert.match(log.said.at(-1), /Kopák: smazáno úderů: 3\./);
  model.set({ payload: log.actions[0].payload });
  assert.equal(model.clearLane(), false, 'an empty lane has nothing to clear');
  model.focusLane(1);
  model.set({ disabled: true });
  assert.equal(model.clearLane(), false);
  assert.equal(log.actions.length, 1);
});

// ------------------------------------------------------------------------------ the view
/** The frame loop's requestAnimationFrame, driven by hand. */
function clock() {
  let next = null;
  globalThis.requestAnimationFrame = (fn) => { next = fn; return 1; };
  globalThis.cancelAnimationFrame = () => { next = null; };
  return { tick() { const f = next; next = null; if (f) f(0); },
    done() {
      delete globalThis.requestAnimationFrame;
      delete globalThis.cancelAnimationFrame;
    } };
}

test('the ring: one frame subscriber, the hand set in place, nothing left after destroy', () => {
  assert.equal(stepRing.kind, 'step-ring');
  assert.equal(stepRing.live, true);
  const frames = clock();
  const before = frameSubscriberCount();
  const host = fakeEl();
  const { model } = editor([note(0), note(4, SNARE)]);
  const root = host.querySelector(':first-child');
  const hand = root.querySelector('[data-ring-hand]');
  const turns = [];
  const turn = { setRotate: (deg) => turns.push(deg) };
  hand.transform = { baseVal: { getItem: () => turn } };
  const writes = [];
  hand.setAttribute = (k, v) => writes.push(`${k}=${v}`);
  let q = 0;
  const ring = mountStepRing(host, { model, label: 'Kruh', playPosition: () => q });
  assert.equal(frameSubscriberCount(), before + 1);
  const named = () => /aria-label="(Kopák, krok 1, [a-z]+)"/
    .exec(root.querySelector('[data-ring-grid]').innerHTML)[1];
  assert.equal(named(), 'Kopák, krok 1, zapnuto');
  assert.match(root.querySelector('[data-ring-shapes]').innerHTML, /M0 0L/, 'one hit is a spoke');
  const drawn = root.querySelector('[data-ring-hits]').innerHTML;
  for (let i = 0; i < 1000; i += 1) {
    q = (i * 0.01) % 16;
    frames.tick();
  }
  assert.equal(turns.length, 1000);
  near(turns.at(-1), (q / 16) * 360);
  assert.deepEqual(writes, ['visibility=visible'], 'the hand is shown once, then only turned');
  assert.equal(root.querySelector('[data-ring-hits]').innerHTML, drawn);
  q = null;
  frames.tick();
  assert.equal(writes.at(-1), 'visibility=hidden');
  const surface = root.querySelector('[data-ring-surface]');
  assert.equal(surface.fire('keydown', { key: ' ' }), false, 'Space is the transport\'s');
  assert.equal(surface.fire('keydown', { key: 'Enter' }), true);
  assert.equal(named(), 'Kopák, krok 1, vypnuto');
  ring.setDisabled('Klip je jen ke čtení.');
  assert.equal(surface.fire('keydown', { key: 'Enter' }), false);
  ring.destroy();
  assert.equal(frameSubscriberCount(), before);
  assert.equal(surface.listeners(), 0);
  frames.done();
});

test('the ring: the edited lane is on top of a shared step; an accent has the ink\'s rim', () => {
  const host = fakeEl();
  const { model } = editor([note(0, KICK, { vel: 1 }), note(0, SNARE)]);
  const ring = mountStepRing(host, { model, label: 'Kruh' });
  const hits = () => host.querySelector(':first-child').querySelector('[data-ring-hits]').innerHTML;
  const order = () => [...hits().matchAll(/data-ring-hit="(\d):0"/g)].map((x) => x[1]).join('');
  assert.equal(order(), '10');
  const rim = (lane) => new RegExp(`<circle [^>]*class="([^"]*)"[^>]*data-ring-hit="${lane}:0"`)
    .exec(hits())[1];
  assert.match(rim(0), /stroke-gray-900/);
  assert.match(rim(1), /stroke-white/);
  model.focusTo(1, 0);
  model.refresh();
  assert.equal(order(), '01');
  ring.destroy();
});
