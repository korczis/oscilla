// The step-grid model (plan issue W008, ADR 0086): pure. A notes clip seen as lanes of steps,
// or one list parameter seen as one lane of values, and every gesture of the step-grid and
// step-ring kinds (src/js/ui/catalog/kinds/) turned into one plain Studio action the owner
// commits. No DOM, no store, no audio, no timer; the views (step-grid.js, step-ring.js,
// step-tools.js) draw it, several of them over one controller when a surface shows several, and
// the owner dispatches what it builds.
//
// Notes mode: a lane is a note number and a step that is on is the note of that number at
// at = i x stepBeats (ADR 0086 decisions 2 and 5). A note of a lane that sits between steps or
// past the last one is off-grid: it is reported, drawn as such by the view, and never moved or
// dropped by an edit. Accent is vel >= ACCENT_VEL (decision 3); a step switched on gets
// STEP_VEL and the length of one step. One gesture builds one CLIP_UPDATE of the whole notes
// array, or nothing when it changes nothing. What is under the pointer when a drag starts
// decides what it does (W021): on a hit it moves that hit, on an empty step it paints. A store
// change while the drag lasts is taken in without moving what is held; the release then judges
// the notes as they are now, and a held hit that is gone is refused.
// List mode: the one lane is a node's list parameter (section 79's list descriptor); one
// gesture builds one NODE_PARAM_SET, and a value outside the parameter's range is refused with
// the parameter's own sentence (studio/registry.js validateParamValue) before any action.
//
//   ACCENT_VEL, STEP_VEL, NEW_GRID, PAGE_STEPS, WIDE_MIN_PX, STEP_GRID_TEXT
//   pageStepsFor(widthPx) -> 4 | 8 | 16       the steps a page shows in that width (44 px each)
//   stepOf(at, stepBeats) -> step | null      the step a note's onset sits on, else null
//   projectNotes(notes, { lanes, steps, stepBeats }) -> { cells, offGrid }
//     cells[lane][step]: null or { index, vel, len, p, r, slide } (index in `notes`)
//   applyEdits(notes, edits, { lanes, stepBeats }) -> notes   edits [{ lane, step, set }]:
//     set null switches the step off, an object { vel, p?, r?, slide? } switches it on or
//     changes it (its len kept, one step when new); the result is sorted by (at, note)
//   chordOf(event) -> 'Mod+Shift+C' style chord of a keyboard event (Mod: Ctrl or Cmd)
//   cellName(laneName, step, cell, mode) -> the gridcell's accessible name (Czech)
//   stepAtPosition(q, grid) -> step           the step sounding at q steps from the clip start: a
//     swung odd step starts late (notes.js swingDelay, the player's own function)
//   stepLengths(steps, grid) -> [length]      each step's share of the loop, swing included
//   createPlayhead(write) -> { tick(step), reset() }  write(step | null) only on a change
//   createStepGrid(opts) -> grid      the controller; opts:
//     mode 'notes' | 'param-list'; lanes [note numbers] (notes) ; laneNames [text]; beatsPerBar
//     clipId, payload (notes)  |  nodeId, param (descriptor), values (param-list)
//     steps, stepBeats, pageSteps
//     commit(action) -> true | { refused: sentence }   the owner dispatches
//     onView({ selection } | { page } | { menu })      the owner keeps selection and page
//     say(sentence)                                    the polite live region
//   grid.set({ payload | values, selection, page, steps, pageSteps, laneNames, disabled, quiet })
//     quiet: the lanes that do not sound now (a build-up, W022), which every view draws faint
//   grid.subscribe(fn) -> off, grid.refresh()   every view of this controller draws again
//   grid.key(chord) -> handled (Space is never handled: it is the transport's)
//   grid.down(lane, step, { shift }), grid.over(lane, step), grid.up() -> a moved hit or a
//     painted range, one action; grid.cancel() restores. over() takes any integer step, so a
//     drag over the ring's top goes on (ring-geometry.js unwrap)
//   grid.previewSteps() -> the steps of the held drag, else of the proposed shape, else []
//   grid.focusTo(lane, step), grid.nudge(+-1) the focused hit, grid.rotate(+-1) the focused
//     lane, grid.propose(k | null) the shape of k even hits on it, shown before grid.spread(k)
//     writes it (step-edits.js); grid.nameOf(lane)
//   grid.valueAt(lane, step, fraction) -> the vertical drag of a value lane, one action
//   grid.menu(item, arg)  accent | ratchet n | probability p | slide, on the focused step
//   grid.setGrid({ stepBeats?, swing?, seed? }, mode) -> one NOTES_GRID_SET (notes mode)
//   grid.followPage(step) -> the page of a playing step off the page shown, else null; a page
//     the user turned holds until the playhead enters it or playing stops
//   grid.focus, grid.state() -> { cells, offGrid, values, focus, selection, page, pages, ... }

import { clamp } from '../../core/math.js';
import { NEW_STEP_GRID } from '../../studio/notes-grid.js';
import { swingDelay } from '../../studio/notes.js';
import { validateParamValue } from '../../studio/registry.js';
import { MOVE_TEXT, moveNote, rotateLane, spreadLane, spreadSteps } from './step-edits.js';

/** The velocity at or above which a step is accented (ADR 0086 decision 3). */
export const ACCENT_VEL = 0.8;
/** The velocity of a step switched on, and of an accent removed. */
export const STEP_VEL = 0.7;
/** A new step clip's grid (ADR 0086 decision 2): the Studio's one constant. */
export const NEW_GRID = NEW_STEP_GRID;
/** Steps per page: sixteen 44 px steps beside the names, eight under them, four in a side panel
 *  (the Studio Inspector, 268 px at 1536 px), so no step is ever cut off. */
export const PAGE_STEPS = Object.freeze({ panel: 4, narrow: 8, wide: 16 });
/** A step's width: the 44 px minimum target. Neighbours share their 1 px border, as a Pro
 *  button group's do, so a row of n steps is n x 44 - (n - 1) px wide. */
export const STEP_PX = 44;
/** The width a row of `n` steps takes. */
export const rowPx = (n) => n * STEP_PX - (n - 1);
/** Sixteen 44 px steps and a name column need this width. */
export const WIDE_MIN_PX = 16 * 44 - 15 + 80 + 8; // the w-20 name column and its gap-2

const EPS = 1e-9;
const RATCHET = [1, 8];
const NOTE = [0, 127];

/** The sentences the grid says (the polite live region) or refuses with. Czech (Q104). */
export const STEP_GRID_TEXT = Object.freeze({
  on: 'zapnuto',
  off: 'vypnuto',
  accent: 'přízvuk',
  step: (n) => `krok ${n}`,
  Step: (n) => `Krok ${n}`,
  noteRange: (note) => `Nota ${note} by vyšla mimo rozsah MIDI ${NOTE[0]} až ${NOTE[1]}; `
    + 'krok zůstává, kde je.',
  noteTaken: (note, step) => `Krok ${step + 1} už má notu ${note}; posun by ji zdvojil.`,
  ratchet: `Ratchet je celé číslo od ${RATCHET[0]} do ${RATCHET[1]}.`,
  probability: 'Pravděpodobnost je číslo větší než 0 a nejvýš 1.',
  empty: 'Zaměřený krok je vypnutý; jeho nabídka upravuje jen zapnutý krok.',
  param: (label, why) => `${label}: hodnota ${why}.`,
  clipboard: 'Schránka mřížky je prázdná.',
  cleared: (name, n) => `${name}: smazáno úderů: ${n}. Příkaz Zpět je vrátí.`,
  copied: (n) => `Zkopírováno kroků: ${n}.`,
});

const fmt = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');

export function pageStepsFor(widthPx) {
  if (widthPx >= WIDE_MIN_PX) return PAGE_STEPS.wide;
  return widthPx >= rowPx(PAGE_STEPS.narrow) ? PAGE_STEPS.narrow : PAGE_STEPS.panel;
}

export function stepOf(at, stepBeats) {
  const q = at / stepBeats;
  const i = Math.round(q);
  return Math.abs(q - i) < EPS * Math.max(1, Math.abs(q)) ? i : null;
}

export function projectNotes(notes, { lanes, steps, stepBeats }) {
  const cells = lanes.map(() => new Array(steps).fill(null));
  const offGrid = [];
  notes.forEach((n, index) => {
    const lane = lanes.indexOf(n.note);
    if (lane < 0) return;
    const step = stepOf(n.at, stepBeats);
    if (step === null || step < 0 || step >= steps) {
      offGrid.push({ index, lane, at: n.at, note: n.note });
      return;
    }
    cells[lane][step] = { index, vel: n.vel, len: n.len, p: n.p, r: n.r, slide: n.slide };
  });
  return { cells, offGrid };
}

/** A note with only the optional fields that differ from their defaults (ADR 0086). */
function noteOf(base, set) {
  const n = { at: base.at, note: base.note, len: base.len, vel: set.vel ?? base.vel };
  const p = 'p' in set ? set.p : base.p;
  const r = 'r' in set ? set.r : base.r;
  const slide = 'slide' in set ? set.slide : base.slide;
  if (p != null && p < 1) n.p = p;
  if (r != null && r > 1) n.r = r;
  if (slide) n.slide = true;
  return n;
}

const byAtNote = (a, b) => a.at - b.at || a.note - b.note;

export function applyEdits(notes, edits, { lanes, stepBeats }) {
  const at = (step) => step * stepBeats;
  const key = (note, step) => `${note}@${step}`;
  const want = new Map(edits.map((e) => [key(lanes[e.lane], e.step), e.set]));
  const out = [];
  const seen = new Set();
  for (const n of notes) {
    const step = stepOf(n.at, stepBeats);
    const k = step === null ? null : key(n.note, step);
    if (k === null || !want.has(k)) {
      out.push(n);
      continue;
    }
    seen.add(k);
    const set = want.get(k);
    if (set) out.push(noteOf(n, set));
  }
  for (const e of edits) {
    const note = lanes[e.lane];
    const k = key(note, e.step);
    if (seen.has(k) || !e.set) continue;
    seen.add(k);
    out.push(noteOf({ at: at(e.step), note, len: stepBeats, vel: STEP_VEL }, e.set));
  }
  return out.sort(byAtNote);
}

export function chordOf(e) {
  const k = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (k === 'Shift' || k === 'Control' || k === 'Meta' || k === 'Alt') return '';
  const mod = e.ctrlKey || e.metaKey;
  // A bracket typed with Shift is another key on most layouts: only Mod and Shift prefix keys.
  return `${mod ? 'Mod+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey && k.length > 1 ? 'Shift+'
    : ''}${k}`;
}

/**
 * The value a list step is off at (K221, review of 7521fc69): 0 on a range that spans it (the
 * Step Modulator's bipolar -1..1, where 0 is no modulation), else the range's minimum.
 */
export function listOffValue(param) {
  return param.min < 0 && param.max > 0 ? 0 : param.min;
}

/** A list value rounded to the parameter's step, else to 0.01, and held in its range. */
export function listValue(param, v) {
  const unit = param.step || 0.01;
  return clamp(Math.round(v / unit) * unit, param.min, param.max);
}

export function cellName(laneName, step, cell, mode = 'notes', on = !!cell) {
  const state = on ? STEP_GRID_TEXT.on : STEP_GRID_TEXT.off;
  if (mode === 'param-list') return `${STEP_GRID_TEXT.Step(step + 1)}, ${fmt(cell)}, ${state}`;
  const accent = cell && cell.vel >= ACCENT_VEL ? `, ${STEP_GRID_TEXT.accent}` : '';
  return `${laneName}, ${STEP_GRID_TEXT.step(step + 1)}, ${state}${accent}`;
}

export function stepAtPosition(q, grid) {
  const step = Math.floor(q + EPS);
  const { stepBeats } = grid;
  return step > 0 && q - step + EPS < swingDelay(step * stepBeats, grid) / stepBeats
    ? step - 1 : step;
}

export function stepLengths(steps, grid) {
  const start = (i) => (i >= steps ? steps
    : i + swingDelay(i * grid.stepBeats, grid) / grid.stepBeats);
  return Array.from({ length: steps }, (_, i) => start(i + 1) - start(i));
}

export function createPlayhead(write) {
  let last = -2;
  return {
    tick(step) {
      const s = Number.isInteger(step) ? step : -1;
      if (s === last) return false;
      last = s;
      write(s < 0 ? null : s);
      return true;
    },
    reset() { last = -2; },
  };
}

export function createStepGrid(opts) {
  const { mode = 'notes', commit, onView = () => {}, say = () => {} } = opts;
  const list = mode === 'param-list';
  const param = opts.param || null;
  let lanes = list ? [0] : [...opts.lanes];
  let laneNames = [...(opts.laneNames || [])];
  let beatsPerBar = opts.beatsPerBar ?? 4;
  const views = new Set();
  let proposal = null; // how many even hits the user is looking at, before writing them
  let steps = opts.steps ?? (list ? (opts.values || []).length : NEW_GRID.steps);
  let stepBeats = opts.stepBeats ?? NEW_GRID.stepBeats;
  let pageSteps = opts.pageSteps ?? PAGE_STEPS.wide;
  let payload = opts.payload || { notes: [] };
  let values = list ? [...(opts.values || [])] : null;
  let selection = [];
  let page = 0;
  let disabled = false;
  let quiet = [];
  let clipboard = null;
  let drag = null;
  // A page turned by the user (pager, [ and ], arrows across a page, a tap or a drag) holds the
  // page against following until the playhead enters it or playing stops (review R2-K222-1).
  let held = false;
  const focus = { lane: 0, step: 0 };

  const project = () => (list ? null : projectNotes(payload.notes, { lanes, steps, stepBeats }));
  let grid = project();
  const pages = () => Math.max(1, Math.ceil(steps / pageSteps));
  const offValue = list ? listOffValue(param) : null;
  const on = (lane, step) => (list ? values[step] !== offValue : !!grid.cells[lane][step]);

  /** The steps a gesture acts on: the selected range of the focused lane, else the focus. */
  function targets() {
    if (selection.length === 2) {
      const [a, b] = [Math.min(...selection), Math.max(...selection)];
      return Array.from({ length: b - a + 1 }, (_, i) => ({ lane: focus.lane, step: a + i }));
    }
    return [{ lane: focus.lane, step: focus.step }];
  }

  /** Commits `action` (null: nothing to do) and says the store's sentence on a refusal. */
  function send(action) {
    if (!action || disabled) return false;
    const r = commit(action);
    if (r && r !== true && r.refused) {
      say(r.refused);
      return false;
    }
    return true;
  }
  function notesAction(edits) {
    if (!edits.length) return null;
    const notes = applyEdits(payload.notes, edits, { lanes, stepBeats });
    if (JSON.stringify(notes) === JSON.stringify(payload.notes)) return null;
    return { type: 'CLIP_UPDATE', clipId: opts.clipId, payload: { ...payload, notes } };
  }
  function listAction(proposed) {
    // Held in the range and on the parameter's step: a key at the end of the range changes
    // nothing and says nothing (review of 7521fc69), as a slider at its stop.
    const next = proposed.map((v, i) => (v === values[i] ? v : listValue(param, v)));
    if (next.every((v, i) => v === values[i])) return null;
    const why = validateParamValue(param, next);
    if (why) {
      say(STEP_GRID_TEXT.param(param.label, why));
      return null;
    }
    return { type: 'NODE_PARAM_SET', nodeId: opts.nodeId, key: param.key, value: next };
  }
  /** One action setting every target to `state` (true on, false off). */
  function setAll(ts, state) {
    if (list) {
      const next = [...values];
      for (const t of ts) next[t.step] = state ? (values[t.step] !== offValue
        ? values[t.step] : param.max) : offValue;
      return listAction(next);
    }
    return notesAction(ts.filter((t) => on(t.lane, t.step) !== state)
      .map((t) => ({ ...t, set: state ? { vel: STEP_VEL } : null })));
  }
  /** One action changing every target that is on through `fn(cell) -> set | null`. */
  function editOn(ts, fn) {
    const edits = ts.filter((t) => on(t.lane, t.step))
      .map((t) => ({ ...t, set: fn(grid.cells[t.lane][t.step]) })).filter((e) => e.set);
    return notesAction(edits);
  }

  /** The steps the drag acts on: where a held hit would land, or the painted range. */
  function dragSteps() {
    const at = (s) => ((s % steps) + steps) % steps;
    if (drag.move) return [at(drag.to)];
    const [a, b] = [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)];
    return Array.from({ length: Math.min(steps, b - a + 1) }, (_, i) => at(a + i));
  }
  function focusTo(lane, step) {
    if (lane !== focus.lane) proposal = null; // a proposed shape is of one lane
    focus.lane = clamp(lane, 0, lanes.length - 1);
    focus.step = clamp(step, 0, steps - 1);
    const p = Math.floor(focus.step / pageSteps);
    if (p !== page) {
      held = true; // a page the user moved to: following waits (review R2-K222-1)
      onView({ page: p });
    }
    return true;
  }
  /** The lane alone: the page shown and whether it follows the playhead stay as they are. */
  function focusLane(lane) {
    if (lane !== focus.lane) proposal = null;
    focus.lane = clamp(lane, 0, lanes.length - 1);
  }
  const move = (dl, ds) => focusTo(focus.lane + dl, focus.step + ds);
  const gridNow = () => ({ steps, stepBeats, hit: { len: stepBeats, vel: STEP_VEL } });
  /** Commits a step-edits.js result, or says why it was refused. */
  function sendNotes(r) {
    if (r.refused) {
      say(r.refused);
      return false;
    }
    if (JSON.stringify(r.notes) === JSON.stringify(payload.notes)) return false;
    return send({ type: 'CLIP_UPDATE', clipId: opts.clipId,
      payload: { ...payload, notes: r.notes } });
  }
  /** Moves the hit of `lane` at step `from` to `to`; the focus goes with it. */
  function moveHit(lane, from, to, missing) {
    const cell = from < steps && to < steps ? grid.cells[lane][from] : null;
    if (!cell) {
      say(missing);
      return false;
    }
    const done = sendNotes(moveNote(payload.notes, cell.index, to, gridNow()));
    if (done) focusTo(lane, to);
    return done;
  }
  function nudge(ds) {
    const to = focus.step + ds;
    if (disabled) return false;
    if (to < 0 || to >= steps) {
      say(MOVE_TEXT.edge);
      return true;
    }
    if (list) {
      const next = [...values];
      [next[focus.step], next[to]] = [next[to], next[focus.step]];
      if (send(listAction(next))) focusTo(0, to);
      return true;
    }
    moveHit(focus.lane, focus.step, to, MOVE_TEXT.empty);
    return true;
  }
  function rotate(by) {
    if (disabled) return false;
    if (list) send(listAction(values.map((_, i) => values[(((i - by) % steps) + steps) % steps])));
    else sendNotes(rotateLane(payload.notes, lanes[focus.lane], by, gridNow()));
    return true;
  }
  function select(ds) {
    const anchor = selection.length === 2 ? selection[0] : focus.step;
    move(0, ds);
    onView({ selection: [anchor, focus.step] });
    return true;
  }
  function copy() {
    const ts = targets();
    clipboard = ts.map((t) => (list ? values[t.step]
      : grid.cells[t.lane][t.step] && { ...grid.cells[t.lane][t.step] }));
    say(STEP_GRID_TEXT.copied(ts.length));
    return true;
  }
  function paste() {
    if (!clipboard) {
      say(STEP_GRID_TEXT.clipboard);
      return true;
    }
    // From the focused step, cut at the lane's end: the lane keeps its length.
    const room = clipboard.slice(0, steps - focus.step);
    if (list) {
      const next = [...values];
      room.forEach((v, i) => { next[focus.step + i] = v; });
      send(listAction(next));
      return true;
    }
    send(notesAction(room.map((c, i) => ({ lane: focus.lane, step: focus.step + i,
      set: c ? { vel: c.vel, p: c.p ?? 1, r: c.r ?? 1, slide: !!c.slide } : null }))));
    return true;
  }
  function transpose(semis) {
    const ts = targets();
    if (list) {
      const unit = param.step || (param.max - param.min) / 100;
      const next = [...values];
      for (const t of ts) next[t.step] = values[t.step] + Math.sign(semis) * unit
        * (Math.abs(semis) > 1 ? 10 : 1);
      send(listAction(next));
      return true;
    }
    const live = ts.filter((t) => on(t.lane, t.step));
    if (!live.length) return true;
    const notes = payload.notes.map((n) => ({ ...n }));
    const moving = new Set(live.map((t) => grid.cells[t.lane][t.step].index));
    for (const i of moving) {
      const to = notes[i].note + semis;
      if (to < NOTE[0] || to > NOTE[1]) {
        say(STEP_GRID_TEXT.noteRange(to));
        return true;
      }
      const clash = notes.some((n, j) => !moving.has(j) && n.note === to
        && Math.abs(n.at - notes[i].at) < EPS);
      if (clash) {
        say(STEP_GRID_TEXT.noteTaken(to, stepOf(notes[i].at, stepBeats)));
        return true;
      }
      notes[i].note = to;
    }
    send({ type: 'CLIP_UPDATE', clipId: opts.clipId,
      payload: { ...payload, notes: notes.sort(byAtNote) } });
    return true;
  }

  function toPage(p) {
    if (p < 0 || p >= pages()) return true;
    focus.step = clamp(p * pageSteps + (focus.step % pageSteps), 0, steps - 1);
    held = true; // a page the user turned to: following waits (review R2-K222-1)
    onView({ page: p });
    return true;
  }

  const KEYS = {
    ArrowLeft: () => move(0, -1), ArrowRight: () => move(0, 1),
    Home: () => move(0, -steps), End: () => move(0, steps),
    ArrowUp: () => move(-1, 0), ArrowDown: () => move(1, 0),
    'Alt+ArrowLeft': () => nudge(-1), 'Alt+ArrowRight': () => nudge(1),
    'Alt+Shift+ArrowLeft': () => rotate(-1), 'Alt+Shift+ArrowRight': () => rotate(1),
    'Shift+ArrowLeft': () => select(-1), 'Shift+ArrowRight': () => select(1),
    'Shift+ArrowUp': () => select(0), 'Shift+ArrowDown': () => select(0),
    Enter: () => {
      const ts = targets();
      send(setAll(ts, !on(ts[0].lane, ts[0].step)));
      return true;
    },
    'Mod+C': copy,
    'Mod+X': () => {
      copy();
      send(setAll(targets(), false));
      return true;
    },
    'Mod+V': paste,
    Delete: () => {
      send(setAll(targets(), false));
      return true;
    },
    PageUp: () => transpose(1), PageDown: () => transpose(-1),
    'Shift+PageUp': () => transpose(12), 'Shift+PageDown': () => transpose(-12),
    // A page key keeps the focused column: the focus moves a page with it (never left behind).
    '[': () => toPage(page - 1),
    ']': () => toPage(page + 1),
    'Shift+F10': () => {
      onView({ menu: { ...focus } });
      return true;
    },
    ContextMenu: () => {
      onView({ menu: { ...focus } });
      return true;
    },
  };

  return {
    get focus() { return { ...focus }; },
    set(next = {}) {
      if (next.payload) payload = next.payload;
      if (next.values) values = [...next.values];
      if (next.lanes && !list) lanes = [...next.lanes];
      if (next.laneNames) laneNames = [...next.laneNames];
      if (next.beatsPerBar) beatsPerBar = next.beatsPerBar;
      if (next.steps != null) steps = next.steps;
      if (next.stepBeats) stepBeats = next.stepBeats;
      if (list && next.values) steps = values.length;
      if (next.pageSteps) pageSteps = next.pageSteps;
      if (next.selection) selection = [...next.selection];
      if (next.page != null) page = clamp(next.page, 0, pages() - 1);
      if (next.quiet) quiet = [...next.quiet];
      if (next.disabled != null) disabled = !!next.disabled;
      grid = project();
      focus.lane = clamp(focus.lane, 0, lanes.length - 1);
      focus.step = clamp(focus.step, 0, steps - 1);
      if (drag && !list) { // the held lane is the one of its note, wherever it is shown now
        drag.lane = lanes.indexOf(drag.note);
        if (drag.lane < 0) drag = null;
      }
    },
    subscribe(fn) {
      views.add(fn);
      return () => views.delete(fn);
    },
    refresh() { for (const fn of views) fn(); },
    nameOf: (lane) => (list ? '' : laneNames[lane] || `${lanes[lane]}`),
    focusTo,
    focusLane,
    nudge,
    rotate,
    propose(k) { proposal = Number.isInteger(k) ? k : null; },
    spread(k) {
      if (disabled || list) return false;
      proposal = null;
      return sendNotes(spreadLane(payload.notes, lanes[focus.lane], k, gridNow()));
    },
    /** Every hit of the focused lane, those off the grid too, in one entry. */
    clearLane() {
      if (disabled || list) return false;
      const notes = payload.notes.filter((n) => n.note !== lanes[focus.lane]);
      const n = payload.notes.length - notes.length;
      const done = sendNotes({ notes });
      if (done) say(STEP_GRID_TEXT.cleared(laneNames[focus.lane] || `${lanes[focus.lane]}`, n));
      return done;
    },
    key(chord) {
      if (disabled || !Object.hasOwn(KEYS, chord)) return false;
      return KEYS[chord]();
    },
    down(lane, step, { shift = false } = {}) {
      if (disabled) return false;
      if (shift) {
        held = true; // the page shown stays
        onView({ selection: [selection.length === 2 ? selection[0] : focus.step, step] });
        focus.lane = lane;
        focus.step = step;
        return true;
      }
      const isOn = on(lane, step); // the lane is chosen on release, never by a page scroll
      drag = { lane, note: lanes[lane], from: step, to: step, state: !isOn, move: !list && isOn,
        moved: false };
      return true;
    },
    over(lane, step) {
      if (!drag || lane !== drag.lane) return false;
      if (step !== drag.to) drag.moved = true;
      drag.to = step;
      return true;
    },
    /** The drag, for the views' preview (transient state). */
    get drag() { return drag && { ...drag }; },
    previewSteps() {
      if (drag) return dragSteps();
      return proposal === null ? []
        : spreadSteps(payload.notes, lanes[focus.lane], proposal, gridNow()) || [];
    },
    up() {
      if (!drag) return false;
      const { lane, from, move: moves, moved, state } = drag;
      const at = dragSteps();
      drag = null;
      focusTo(lane, from);
      held = true; // a tap or a drag on the page shown keeps it shown
      if (moves && moved) return at[0] !== from && moveHit(lane, from, at[0], MOVE_TEXT.gone);
      return send(setAll(at.map((step) => ({ lane, step })), state));
    },
    cancel() { drag = null; },
    valueAt(lane, step, fraction) {
      if (disabled) return false;
      const f = clamp(fraction, 0, 1);
      if (list) {
        const next = [...values];
        next[step] = param.min + f * (param.max - param.min); // rounded by listAction
        return send(listAction(next));
      }
      const vel = Math.max(0.01, Math.round(f * 100) / 100);
      return send(editOn([{ lane, step }], () => ({ vel })));
    },
    menu(item, arg) {
      if (disabled || list) return false;
      const t = { ...focus };
      if (!on(t.lane, t.step)) {
        say(STEP_GRID_TEXT.empty);
        return false;
      }
      const cell = grid.cells[t.lane][t.step];
      if (item === 'accent') {
        return send(editOn([t], () => ({ vel: cell.vel >= ACCENT_VEL ? STEP_VEL : 1 })));
      }
      if (item === 'ratchet') {
        if (!Number.isInteger(arg) || arg < RATCHET[0] || arg > RATCHET[1]) {
          say(STEP_GRID_TEXT.ratchet);
          return false;
        }
        return send(editOn([t], () => ({ r: arg })));
      }
      if (item === 'probability') {
        if (!(typeof arg === 'number' && arg > 0 && arg <= 1)) {
          say(STEP_GRID_TEXT.probability);
          return false;
        }
        return send(editOn([t], () => ({ p: arg })));
      }
      if (item === 'slide') return send(editOn([t], () => ({ slide: !cell.slide })));
      return false;
    },
    /** The page the playing step is on, when it is not the page shown (null otherwise): a grid
     *  narrower than its clip follows the playhead (review R2-W8-7). */
    followPage(step) {
      if (!Number.isInteger(step) || step < 0 || step >= steps) {
        held = false; // stopped, or past the clip: the next run follows again
        return null;
      }
      const p = Math.floor(step / pageSteps);
      if (p === page) {
        held = false; // the playhead entered the page shown: following resumes
        return null;
      }
      return held || drag ? null : p;
    },
    /** The clip's grid change (ADR 0086 decision 2): one NOTES_GRID_SET, keep by default. */
    setGrid(next, mode = 'keep') {
      if (disabled || list) return false;
      return send({ type: 'NOTES_GRID_SET', clipId: opts.clipId, grid: { ...next }, mode });
    },
    state() {
      return { cells: grid && grid.cells, offGrid: grid ? grid.offGrid : [], values,
        focus: { ...focus }, selection: [...selection], page, pages: pages(), steps, pageSteps,
        lanes: [...lanes], stepBeats, beatsPerBar, disabled, proposal, quiet,
        grid: list ? null : { swing: 0, ...payload.grid, stepBeats } };
    },
  };
}
