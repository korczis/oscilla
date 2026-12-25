// The length and the tempo of a looped notes clip (plan issue W021): pure. A clip shown as a loop
// (the Synth's Drums tab and its ring) is one clip and the timeline's one loop region over it.
// Its length and the tempo change the clip's seconds, so the region changes with them, in one
// history entry; a region the user set elsewhere is theirs and is left alone.
//
//   LOOP_BARS                      the lengths offered, in bars
//   beatsPerBar(model) -> beats
//   barsOf(model, clip) -> bars    the clip's length (a fraction when it is not whole)
//   loopIsClip(model, clip) -> bool   the loop is on and spans exactly the clip
//   loopToClip(clip) -> LOOP_SET    the loop back on the clip
//   newLoopSteps(model, beats) -> [LOOP_SET] | []   the loop over a new clip at the start, when
//                                  no loop is on (the Synth's strip and drum clip)
//   loopLength(model, clip, bars) -> { action } | { refused }   action null: already so long;
//                                  refused when a note would lie past the new end
//   tempoAction(model, clip, tempo) -> { action } | { refused }

import { TEMPO_RANGE } from './schema.js';

export const LOOP_BARS = Object.freeze([1, 2, 4]);
const EPS = 1e-6;
const near = (a, b) => Math.abs(a - b) < EPS;

/** Czech plural of a count: one, two to four, five and more. */
const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

export const CLIP_LOOP_TEXT = Object.freeze({
  lost: (n, bars) => `Zkrácení na ${bars} ${plural(bars, 'takt', 'takty', 'taktů')} by ztratilo `
    + `${n} ${plural(n, 'notu', 'noty', 'not')}; nejdřív je smažte nebo posuňte dopředu.`,
  tempo: `Tempo je číslo od ${TEMPO_RANGE[0]} do ${TEMPO_RANGE[1]} BPM.`,
  lengthLabel: 'Délka smyčky',
  tempoLabel: 'Tempo smyčky',
});

const spb = (tempo) => 60 / tempo;
export const beatsPerBar = (model) => model.transport.timeSignature[0];
const beatsOf = (model, clip) => (clip.musical ? clip.musical.durationBeats
  : clip.duration / spb(model.transport.tempo));
export const barsOf = (model, clip) => beatsOf(model, clip) / beatsPerBar(model);

export function loopIsClip(model, clip) {
  const { enabled, start, end } = model.timeline.loop;
  return enabled && near(start, clip.start) && near(end, clip.start + clip.duration);
}

export const loopToClip = (clip) => ({ type: 'LOOP_SET', enabled: true, start: clip.start,
  end: clip.start + clip.duration });

export function newLoopSteps(model, beats) {
  return model.timeline.loop.enabled ? [] : [{ type: 'LOOP_SET', enabled: true, start: 0,
    end: beats * spb(model.transport.tempo) }];
}

export function loopLength(model, clip, bars) {
  const beats = bars * beatsPerBar(model);
  const lost = clip.payload.notes.filter((n) => n.at + n.len > beats + EPS).length;
  if (lost) return { refused: CLIP_LOOP_TEXT.lost(lost, bars) };
  const duration = beats * spb(model.transport.tempo);
  const resize = near(duration, clip.duration) ? []
    : [{ type: 'CLIP_RESIZE', clipId: clip.id, duration }];
  const loop = model.timeline.loop.enabled && (!loopIsClip(model, clip) || !resize.length) ? []
    : [{ type: 'LOOP_SET', enabled: true, start: clip.start, end: clip.start + duration }];
  const steps = [...resize, ...loop];
  return { action: steps.length ? { type: 'BATCH', label: CLIP_LOOP_TEXT.lengthLabel, steps }
    : null };
}

export function tempoAction(model, clip, tempo) {
  if (!Number.isFinite(tempo) || tempo < TEMPO_RANGE[0] || tempo > TEMPO_RANGE[1]) {
    return { refused: CLIP_LOOP_TEXT.tempo };
  }
  if (tempo === model.transport.tempo) return { action: null };
  const set = { type: 'TRANSPORT_SET', tempo };
  if (!clip.musical || !loopIsClip(model, clip)) return { action: set };
  const start = clip.musical.startBeats * spb(tempo);
  return { action: { type: 'BATCH', label: CLIP_LOOP_TEXT.tempoLabel, steps: [set,
    { type: 'LOOP_SET', start, end: start + clip.musical.durationBeats * spb(tempo) }] } };
}
