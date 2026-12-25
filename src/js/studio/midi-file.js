// Notes clips as a Standard MIDI File and back (plan K118). Pure: plain data in, plain data out;
// the bytes are midi/smf.js, the drum numbers midi/gm-drums.js, the downloads and the dispatch
// ui/studio/workspace/files.js. Nothing leaves the machine but the file the user saves.
//
//   exportMidi(model, { clipId = null, song = null }) -> { ok: true, name, bytes, notes: [sentence] }
//     | { ok: false, reason }
//     clipId: that notes clip alone, from tick 0, type 0. song { clipIds, clipId, start }: the clips of a
//     built-up loop (build-up.js songOf) as one track from its start. Without them every notes clip of the
//     timeline at its place, one file track per Studio track, type 1.
//   importMidi(model, bytes, { insert }) -> { ok: true, action, notes } |
//     { ok: false, reason }   notes[0] says what was read, the rest what was not;   one BATCH: new tracks with one notes clip each. `insert(model)` ->
//     { action, text } | { reason } adds an instrument where the document has none (the Synth
//     panel, synth/insert.js); its text says what it took, its refusal why the tracks have none.
//
// What the file holds is what the player plays: every onset is notes.js notePlan's (swing,
// ratchet, slide, the cut at the clip end), never computed here a second time.
//   probability  a file cannot hold one: the first pass (pass 0) with the clip's own seed is
//                written, and the export says so
//   slide        the note before is held one tick into the slide (legato), so an instrument set
//                to glide does; a slide to the same pitch is one longer note
//   same pitch   both ways, a note struck again while it sounds ends where the next begins; two
//                on one tick (or two numbers of one drum) are one, and the notice says so
//   clip's end   an onset that would round to it is the tick before, so it stays in the clip
//                (never before 0: the shortest clip, 10 ms, is a tick at any tempo a file holds)
//   channels     drums on 10, melodies on 1-9 in turn: each has a file track of its own
//   beats        a Studio beat is the meter's unit (timeline.js secondsPerBar), a file's quarter
//                is not: a 7/8 bar has seven beats of half a quarter, and the tempo is converted
//   tempo        the file keeps whole microseconds and velocities 1-127; import takes the
//                shortest decimal that gives the same number, so 123.4 BPM and 0.8 come back
//   tempo map    the Studio has one tempo and one meter (K112 is not built): a document
//                with no tempo-linked clip takes the file's first ones, another keeps its own (its
//                clips would move); import states what holds, and counts what it skipped
//   clip         whole bars: from the bar of its first note to the bar the track ends in

import { PPQ, decodeSmf, encodeSmf } from '../midi/smf.js';
import { GM_CHANNEL, fromGm, toGm } from '../midi/gm-drums.js';
import { TEMPO_RANGE, TIMELINE_MAX_S, TIME_SIGNATURE_DENOMINATORS } from './schema.js';
import { STUDIO_IMPORT_LIMITS as LIMITS } from './validate.js';
import { notePlan, noteVelocity } from './notes.js';
import { fileSlug } from './library.js';

/** The shortest decimal of `v` that `same` accepts. */
const shortest = (v, same, d = 0) => {
  const x = +v.toFixed(d);
  return same(x) || d > 8 ? x : shortest(v, same, d + 1);
};
/** Microseconds of a quarter note at `tempo` beats of 1/unit a minute; its own inverse. */
const quarter = (tempo, unit) => 15e6 * unit / tempo;

/** File notes in order, one sounding note per pitch (the header's "same pitch"). */
function strikes(list, said) {
  const last = [];
  return list.sort((a, b) => a.tick - b.tick || a.note - b.note).filter((x) => {
    const was = last[x.note];
    if (was?.tick === x.tick) {
      said.add('Souběžné údery téže noty splynuly.');
      return false;
    }
    if (was) was.len = Math.min(was.len, x.tick - was.tick);
    last[x.note] = x;
    return true;
  });
}

const refused = (reason) => ({ ok: false, reason });
const EMPTY = 'Nejsou tu žádné noty.';
/** A drum with no equivalent (it keeps its number) or whose octave tuning is lost (gm-drums.js). */
const inexact = (note) => `Bicí ${note} nemají přesnou obdobu.`;

/**
 * The store's answer to an import, its refusal in Czech: a batch of plain notes breaks only the
 * document's limits. The audio's own refusal (`phase`, the running graph's) keeps its words.
 */
export const importRefusal = (r) => (r.phase === undefined ? refused(`Do dokumentu se nevejde: nejvýš ${LIMITS.notesPerClip} not v klipu, ${LIMITS.notesPerDocument} celkem, ${LIMITS.tracks} stop, ${TIMELINE_MAX_S} s a ${LIMITS.maxBytes / 2 ** 20} MB.`) : r);

export function exportMidi(model, { clipId, song } = {}) {
  const { tempo, timeSignature: meter } = model.transport;
  const tempoUs = Math.round(quarter(tempo, meter[1]));
  if (tempoUs >= 2 ** 24) return refused('Tempo je příliš pomalé.');
  const ticks = PPQ * 4 / meter[1];
  const said = new Set();
  // A clip may name its own target: a track with a drum clip and a melody is two file tracks.
  const parts = {};
  const origin = song ? song.start * tempo / 60 : 0;
  for (const c of model.timeline.clips) {
    if (c.kind !== 'notes' || (clipId && c.id !== clipId)
      || (song && !song.clipIds.includes(c.id))) continue;
    const t = model.timeline.tracks.find((x) => x.id === c.trackId);
    const drums = model.graph.nodes.some((x) => x.id === (c.target ?? t.target)
      && x.type === 'perc-voice');
    const part = parts[song ? 'song' : t.id + drums] ??= { name: t.name, channel: drums ? GM_CHANNEL
      : Object.keys(parts).length % GM_CHANNEL, notes: [], endTick: 0 };
    if (song && c.id === song.clipId) part.name = t.name; // the song's own track
    const { durationBeats: cutBeats, startBeats } = c.musical;
    const tickOf = (beats) => Math.round((beats + (clipId ? 0 : startBeats - origin)) * ticks);
    const cut = tickOf(cutBeats);
    part.endTick = Math.max(part.endTick, cut);
    if (c.payload.notes.some((x) => x.p < 1)) {
      said.add('Pravděpodobnost: platí první průchod.');
    }
    let last;
    for (const o of notePlan(c.payload, { cutBeats })) {
      const x = { tick: Math.min(tickOf(o.start), cut - 1), note: o.note, velocity: o.velocity };
      x.len = tickOf(o.end) - x.tick || 1;
      if (drums) {
        x.note = toGm(o.note);
        if (!fromGm(x.note) || o.note < 60 || o.note > 71) said.add(inexact(o.note));
      }
      if (o.slide) {
        said.add('Klouzání je zapsáno jako legato.');
        const tie = last.note === x.note;
        last.len = Math.max(last.len, x.tick - last.tick + (tie ? x.len : 1));
        if (tie) continue;
      }
      last = x;
      part.notes.push(x);
    }
  }
  const files = Object.values(parts).filter((x) => x.notes.length);
  if (!files.length) return refused(EMPTY);
  for (const x of files) x.notes = strikes(x.notes, said);
  return { ok: true, name: `${fileSlug(clipId || song ? files[0].name : model.metadata.title)}.mid`,
    bytes: encodeSmf({ format: clipId || song ? 0 : 1, tempoUs, meter, tracks: files }),
    notes: [...said] };
}

export function importMidi(model, bytes, { insert } = {}) {
  const file = decodeSmf(bytes);
  if (!file.ok) return file;
  if (!file.tracks.length) return refused(EMPTY);
  const { tempos: [us = 5e5], meters: [meter = [4, 4]] } = file;
  const [n, d] = meter;
  let { tempo, timeSignature } = model.transport;
  const bpm = shortest(quarter(us, d), (x) => Math.round(quarter(x, d)) === us);
  if (!model.timeline.clips.some((c) => c.musical) && n > 0 && n <= 32
    && TIME_SIGNATURE_DENOMINATORS.includes(d) && bpm >= TEMPO_RANGE[0] && bpm <= TEMPO_RANGE[1]) {
    tempo = bpm;
    timeSignature = meter;
  }
  let head = `Noty načteny, tempo ${tempo}, takt ${timeSignature.join('/')}.`;
  const said = new Set();
  if ([file.tempos, file.meters].some((list) => new Set(list.map(String)).size > 1)) {
    said.add('Změny tempa a taktu chybí.');
  }
  const skipped = Object.entries(file.skipped);
  if (skipped.length) {
    said.add(`Vynecháno: ${skipped.map(([kind, count]) => `${kind} ${count}×`).join(', ')}.`);
  }

  const steps = [{ type: 'TRANSPORT_SET', tempo, timeSignature }];
  const target = (t) => {
    const type = t.channel === GM_CHANNEL ? 'perc-voice' : 'keys';
    return (model.graph.nodes.find((x) => x.type === type)
      || steps.find((x) => x.nodeType === type))?.id;
  };
  if (!file.tracks.every(target)) {
    const { action, text, reason } = insert(model);
    if (action) {
      steps.push(...action.steps);
      head += ` ${text}`;
    } else said.add(reason);
  }
  const ticks = file.division * 4 / timeSignature[1];
  const bar = ticks * timeSignature[0];
  let k = 0;
  for (const t of file.tracks) {
    const start = Math.floor(t.notes[0].tick / bar) * bar;
    for (const x of t.channel === GM_CHANNEL ? t.notes : []) {
      const gm = fromGm(x.note);
      if (gm) x.note = gm;
      else said.add(inexact(x.note));
    }
    do k += 1; while (model.timeline.tracks.some((x) => x.id === `midi-${k}`));
    steps.push({ type: 'TRACK_ADD', id: `midi-${k}`, target: target(t),
      name: t.name.replace(/[\u0000-\u001f\u007f\ufffd]/g, ' ').trim() || `MIDI ${k}` },
    { type: 'CLIP_ADD', trackId: `midi-${k}`, kind: 'notes', startBeats: start / ticks,
      durationBeats: (Math.ceil(Math.max(t.endTick, t.notes.at(-1).tick + 1) / bar) * bar - start) / ticks,
      payload: { notes: strikes(t.notes, said).map((x) => ({ at: (x.tick - start) / ticks, note: x.note,
        len: x.len / ticks, vel: shortest(x.velocity / 127, (v) => v > 0
          && noteVelocity(v) === x.velocity) })) } });
  }
  return { ok: true, action: { type: 'BATCH', label: 'Načíst MIDI', steps },
    notes: [head, ...said] };
}
