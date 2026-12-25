// The build-up of a looped notes clip (plan issue W022, ADR 0086): pure. The loop plays as a row
// of parts, each a set of lanes for a number of loop passes, so the lanes join one after another.
//
// The parts are the document's (metadata.js `buildUps`): an edit is one history entry and a
// saved project keeps it. A clip without an entry has the parts derived from its lanes. Whether the
// build-up is on, the part it is in and a queued jump are the page's (createRun): the transport
// gets a filter over the loop passes (transport.js audition), so no note is muted by an edit and
// a render gives the whole loop. compose() writes the parts as clips, which play, render and
// export as any clip.
//
//   derivedParts(lanes, bars) -> parts    one lane more in each part, every lane in the last
//   partsOf(model, clip, lanes, rows, bars) -> { parts, own }   own: the user edited them.
//                                         lanes: the notes that have hits; rows: every row's note.
//                                         A lane that has no row any more is left out
//   hears(part, note) -> bool
//   partEdit(parts, index, kind, arg, lanes) -> { parts, index } | null   what an edit leaves and
//                                         where the part at `index` then is; null: no change
//     kinds: add (after it, with the next lane), copy, remove, move by, passes n, lane note
//   renameLane(parts, from, to) -> parts   a row took another voice
//   changeOf(parts, i, lanes, nameOf) -> text   '+ Virbl' against the part before it
//   markerOf(...the same) -> text   its number and as much of that as a marker's name holds
//   compose(model, clip, parts, { target, lanes, nameOf }) -> { action, start, clips }
//                                         | { refused }
//
//   createRun() -> run, the place in the parts, read by the loop pass (`turn`)
//     run.set(parts), run.cue(index)      stopped: where the next run begins; run.cued
//     run.begin(turn = 0)                 the cued part starts at `turn`
//     run.jump(index, turn)               the part from the pass after `turn` on; the part that
//                                         plays takes a queued jump back
//     run.follow(parts, turn, map)        an edit: part i is now part map(i), and plays on
//     run.at(turn) -> { index, pass }     pass counts from 0 inside the part; the last part goes
//                                         on until the run stops
//     run.queued(turn) -> index | null
//     `turn` of begin and jump is the pass that can still be changed (transport.js turnDue)

import { beatsPerBar } from './clip-loop.js';
import { BUILD_UP_LIMITS, buildUpOf } from './metadata.js';
import { DRAW_PASS_MUL } from './notes.js';
import { NEW_STEP_GRID } from './notes-grid.js';
import { NAME_MAX_CHARS, TIMELINE_MAX_S } from './schema.js';
import { effectiveTarget } from './timeline.js';

export const BUILD_UP_TEXT = Object.freeze({
  all: 'všechny řady',
  same: 'beze změny',
  track: 'Gradace',
  label: 'Skladba z gradace',
  tooLong: 'Skladba by byla delší než hodina, kterou časová osa pojme.',
  empty: 'Smyčka nemá žádný úder; skladba by byla prázdná.',
});
const PART_BARS = 2; // a derived part is at least this long

export function derivedParts(lanes, bars) {
  const passes = Math.min(BUILD_UP_LIMITS.passes, Math.max(1, Math.ceil(PART_BARS / bars - 1e-9)));
  const n = Math.min(Math.max(1, lanes.length), BUILD_UP_LIMITS.parts);
  return Array.from({ length: n }, (_, i) => ({
    lanes: i === n - 1 ? null : lanes.slice(0, i + 1), passes }));
}

export function partsOf(model, clip, lanes, rows, bars) {
  const own = buildUpOf(model, clip.id);
  if (!own) return { parts: derivedParts(lanes, bars), own: false };
  return { own: true, parts: own.map((p) => (p.lanes && p.lanes.some((n) => !rows.includes(n))
    ? { ...p, lanes: p.lanes.filter((n) => rows.includes(n)) } : p)) };
}

export const hears = (part, note) => part.lanes === null || part.lanes.includes(note);

export function partEdit(parts, index, kind, arg, lanes = []) {
  const part = parts[index];
  if (!part) return null;
  const full = parts.length >= BUILD_UP_LIMITS.parts;
  const after = (item) => ({ index: index + 1,
    parts: [...parts.slice(0, index + 1), item, ...parts.slice(index + 1)] });
  const swap = (next) => ({ index, parts: parts.map((p, i) => (i === index ? next : p)) });
  if (kind === 'copy') return full ? null : after({ ...part });
  // A set that holds every lane is 'every lane', also of one added later.
  const setOf = (list) => (lanes.every((n) => list.includes(n)) ? null : list);
  if (kind === 'add') {
    const next = lanes.find((n) => !hears(part, n));
    return full ? null : after({ passes: part.passes,
      lanes: next === undefined ? part.lanes : setOf([...part.lanes, next]) });
  }
  if (kind === 'remove') {
    return parts.length < 2 ? null : { parts: parts.filter((_, i) => i !== index),
      index: Math.min(index, parts.length - 2) };
  }
  if (kind === 'move') {
    const to = index + arg;
    if (to < 0 || to >= parts.length) return null;
    const next = parts.filter((_, i) => i !== index);
    next.splice(to, 0, part);
    return { parts: next, index: to };
  }
  if (kind === 'passes') {
    return arg >= 1 && arg <= BUILD_UP_LIMITS.passes && arg !== part.passes
      ? swap({ ...part, passes: arg }) : null;
  }
  const now = part.lanes === null ? lanes : part.lanes;
  return swap({ ...part,
    lanes: now.includes(arg) ? now.filter((n) => n !== arg) : setOf([...now, arg]) });
}

export const renameLane = (parts, from, to) => parts.map((p) => (p.lanes && p.lanes.includes(from)
  ? { ...p, lanes: [...new Set(p.lanes.map((n) => (n === from ? to : n)))] } : p));

export function changeOf(parts, i, lanes, nameOf) {
  const inPart = (p) => lanes.filter((n) => p && hears(p, n));
  const now = inPart(parts[i]);
  const was = inPart(parts[i - 1]);
  const more = now.filter((n) => !was.includes(n));
  const less = was.filter((n) => !now.includes(n));
  if (more.length > 2 && now.length === lanes.length) return BUILD_UP_TEXT.all;
  return [...more.map((n) => `+ ${nameOf(n)}`), ...less.map((n) => `− ${nameOf(n)}`)].join(', ')
    || BUILD_UP_TEXT.same;
}

/** The name of part `i` for its marker: the changes that fit a name, then "…". */
export function markerOf(parts, i, lanes, nameOf) {
  const whole = `${i + 1}. ${changeOf(parts, i, lanes, nameOf)}`;
  if (whole.length <= NAME_MAX_CHARS) return whole;
  const cut = whole.lastIndexOf(', ', NAME_MAX_CHARS - 3);
  return `${whole.slice(0, cut > 0 ? cut : NAME_MAX_CHARS - 3)}, …`;
}

const SONG = /^track-build-up-\d+$/;
const PART_MARK = /^\d+\. /;
const NEAR = 1e-6;
/**
 * The song on the timeline, read from the document (the last one, when there are more):
 * { clipId, start, looped, clipIds } | null. looped: the loop region is the song's. clipIds: every
 * clip of the song, with the loop's own clip where it is one of its passes.
 */
export function songOf(model) {
  const { tracks, clips, loop, markers } = model.timeline;
  const own = tracks.filter((t) => SONG.test(t.id))
    .map((t) => clips.filter((c) => c.trackId === t.id).sort((a, b) => a.start - b.start))
    .filter((list) => list.length).at(-1);
  if (!own) return null;
  const end = Math.max(...own.map((c) => c.start + c.duration));
  const looped = loop.enabled && own.length > 1 && loop.start <= own[0].start + NEAR
    && loop.end >= end - NEAR;
  const marks = markers.filter((m) => PART_MARK.test(m.label));
  const first = marks.filter((m) => m.label.startsWith('1. ') && m.time <= own[0].start + NEAR)
    .map((m) => m.time);
  const start = looped ? loop.start : first.length ? Math.max(...first) : own[0].start;
  const target = effectiveTarget(model, own[0]);
  // The loop's clip can be the last pass, with a part's marker on it, or follow the song.
  const inSong = (c) => c.start < (looped ? loop.end : end) - NEAR
    || (!looped && marks.some((m) => Math.abs(m.time - c.start) < NEAR));
  return { clipId: own[0].id, start, looped, clipIds: clips.filter((c) => c.kind === 'notes'
    && effectiveTarget(model, c) === target && c.start >= start - NEAR && inSong(c))
    .map((c) => c.id) };
}

/**
 * The parts as clips on a new track, one clip per loop pass with the notes its part hears, a
 * marker per part and the loop region over them. Nothing on the timeline is written over: with
 * other clips there the song starts after the last of them and the loop's clip stays where it
 * is. Alone, the loop's clip becomes the first pass that has every note, or follows the last
 * part when none has, so the timeline, played or exported from its start, is the song. A note with
 * a probability is drawn anew in every bar, as in every loop: each clip has its own seed, which
 * gives its first pass the draws of another pass of the loop.
 */
export function compose(model, clip, parts, { target, lanes, nameOf }) {
  const all = clip.payload.notes;
  if (!all.length) return { refused: BUILD_UP_TEXT.empty };
  const alone = model.timeline.clips.length === 1;
  // After the last clip, on the next bar line.
  const bar = (beatsPerBar(model) * 60) / model.transport.tempo;
  const start = alone ? clip.start : bar * Math.ceil(Math.max(...model.timeline.clips
    .map((c) => c.start + c.duration)) / bar - 1e-6);
  const ids = new Set(model.timeline.tracks.map((t) => t.id));
  let k = 1;
  while (ids.has(`track-build-up-${k}`)) k += 1;
  const trackId = `track-build-up-${k}`;
  const at = (turn) => start + turn * clip.duration;
  const grid = clip.payload.grid || { stepBeats: NEW_STEP_GRID.stepBeats, swing: 0, seed: 0 };
  // noteDraw(seed, 0, i) is then the loop's draw in pass turn + 1; the loop's clip keeps pass 0.
  const payloadOf = (turn, notes) => (notes.some((n) => n.p < 1) ? { ...clip.payload, notes,
    grid: { ...grid, seed: (grid.seed ^ Math.imul(turn + 2, DRAW_PASS_MUL) ^ DRAW_PASS_MUL) >>> 0 } }
    : { ...clip.payload, notes });
  const steps = [{ type: 'TRACK_ADD', id: trackId, kind: 'event', target,
    name: BUILD_UP_TEXT.track }];
  let turn = 0;
  let clips = 0;
  let placed = !alone;
  parts.forEach((part, i) => {
    steps.push({ type: 'MARKER_ADD', time: at(turn),
      label: markerOf(parts, i, lanes, nameOf) });
    const notes = all.filter((n) => hears(part, n.note));
    for (let pass = 0; pass < part.passes; pass += 1, turn += 1) {
      if (notes.length) clips += 1;
      if (!placed && notes.length === all.length) {
        placed = true;
        steps.push({ type: 'CLIP_MOVE', clipId: clip.id, start: at(turn) });
      } else if (notes.length) {
        steps.push({ type: 'CLIP_ADD', trackId, kind: 'notes', timeBase: 'tempo',
          start: at(turn), duration: clip.duration, payload: payloadOf(turn, notes) });
      }
    }
  });
  if (!placed) steps.push({ type: 'CLIP_MOVE', clipId: clip.id, start: at(turn) });
  if (at(turn + 1) > TIMELINE_MAX_S) return { refused: BUILD_UP_TEXT.tooLong };
  steps.push({ type: 'LOOP_SET', enabled: true, start, end: at(turn) });
  return { action: { type: 'BATCH', label: BUILD_UP_TEXT.label, steps }, start, clips };
}

export function createRun() {
  let parts = [];
  let base = { turn: 0, index: 0, done: 0 }; // `done`: passes of the part played before `turn`
  let next = null; // a queued jump { turn, index, done: 0 }
  let cued = 0;
  const held = (i) => Math.max(0, Math.min(i, parts.length - 1));
  function at(turn) {
    const from = next && turn >= next.turn ? next : base;
    let index = held(from.index);
    let pass = Math.max(0, from.done + turn - from.turn);
    while (index < parts.length - 1 && pass >= parts[index].passes) {
      pass -= parts[index].passes;
      index += 1;
    }
    return { index, pass };
  }
  return {
    at,
    set(list) { parts = list; },
    get cued() { return held(cued); },
    cue(index) { cued = held(index); },
    begin(turn = 0) {
      base = { turn, index: held(cued), done: 0 };
      next = null;
    },
    jump(index, turn) {
      const now = at(turn);
      base = { turn, index: now.index, done: now.pass };
      next = index === now.index ? null : { turn: turn + 1, index: held(index), done: 0 };
    },
    follow(list, turn, map) {
      const { index, pass } = at(turn);
      const jump = next && turn < next.turn ? next : null;
      const cue = map(held(cued));
      parts = list;
      cued = held(cue);
      base = { turn, index: held(map(index)), done: pass };
      next = jump && { ...jump, index: held(map(jump.index)) };
    },
    queued: (turn) => (next && turn < next.turn ? held(next.index) : null),
  };
}
