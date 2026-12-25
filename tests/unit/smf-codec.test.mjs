// K118: the Standard MIDI File codec (src/js/midi/smf.js), the General MIDI drum table
// (src/js/midi/gm-drums.js) and notes clips to a file and back (src/js/studio/midi-file.js).
// The product's decoder never vouches for its own encoder: written files are read by `parse`
// below, a second reader made from the specification alone, and the decoder reads the
// specification's own example files, byte for byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PPQ, SMF_LIMITS, decodeSmf, encodeSmf, vlq } from '../../src/js/midi/smf.js';
import { GM_DRUMS, fromGm, toGm } from '../../src/js/midi/gm-drums.js';
import { exportMidi, importMidi, importRefusal } from '../../src/js/studio/midi-file.js';
import { createIdGenerator, createStudioStore } from '../../src/js/studio/actions.js';
import { notePlan } from '../../src/js/studio/notes.js';
import { serializeStudio } from '../../src/js/studio/schema.js';
import { REFERENCE_TEMPLATE_ID, templateModel } from '../../src/js/studio/templates/index.js';
import { PERC_KEYMAP } from '../../src/js/synth/perc-recipes.js';
import { insertAction } from '../../src/js/synth/insert.js';

const hex = (s) => Uint8Array.from(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));
const HEAD = (format, tracks, division = '00 60') => `4D 54 68 64 00 00 00 06 00 0${format} 00 `
  + `0${tracks} ${division} `;
const TRK = (body) => `4D 54 72 6B 00 00 00 ${body.trim().split(/\s+/).length.toString(16)
  .padStart(2, '0')} ${body} `;
// The specification's appendix, "Example of a format 0 file" and the same music as format 1.
const SPEC_0 = `${HEAD(0, 1)}4D 54 72 6B 00 00 00 3B
  00 FF 58 04 04 02 18 08  00 FF 51 03 07 A1 20  00 C0 05  00 C1 2E  00 C2 46
  00 92 30 60  00 3C 60  60 91 43 40  60 90 4C 20
  81 40 82 30 40  00 3C 40  00 81 43 40  00 80 4C 40  00 FF 2F 00`;
const SPEC_1 = `${HEAD(1, 4)}
  4D 54 72 6B 00 00 00 14  00 FF 58 04 04 02 18 08  00 FF 51 03 07 A1 20  83 00 FF 2F 00
  4D 54 72 6B 00 00 00 10  00 C0 05  81 40 90 4C 20  81 40 4C 00  00 FF 2F 00
  4D 54 72 6B 00 00 00 0F  00 C1 2E  60 91 43 40  82 20 43 00  00 FF 2F 00
  4D 54 72 6B 00 00 00 15  00 C2 46  00 92 30 60  00 3C 60  83 00 30 00  00 3C 00  00 FF 2F 00`;
const BROKEN = 'Soubor MIDI je poškozený, neúplný nebo typu, který se nečte.';
const TOO_BIG = 'Soubor MIDI je příliš velký.';
const EMPTY = 'Nejsou tu žádné noty.';
const CHANCE = 'Pravděpodobnost: platí první průchod.';
const MERGED = 'Souběžné údery téže noty splynuly.';
const inexact = (note) => `Bicí ${note} nemají přesnou obdobu.`;
const n = (tick, len, note, velocity) => ({ tick, len, note, velocity });

/** A second reader, from the specification only (every status byte must be there). */
function parse(bytes) {
  const b = Buffer.from(bytes);
  const ascii = (at) => b.toString('latin1', at, at + 4);
  assert.equal(ascii(0), 'MThd');
  assert.equal(b.readUInt32BE(4), 6);
  const file = { format: b.readUInt16BE(8), ppq: b.readUInt16BE(12), tracks: [] };
  let at = 14;
  for (let t = 0; t < b.readUInt16BE(10); t += 1) {
    assert.equal(ascii(at), 'MTrk');
    const end = at + 8 + b.readUInt32BE(at + 4);
    at += 8;
    const events = [];
    let tick = 0;
    while (at < end) {
      let delta = 0;
      do delta = (delta << 7) | (b[at] & 0x7f); while (b[at++] & 0x80);
      tick += delta;
      const status = b[at];
      if (status === 0xff) {
        const len = b[at + 2];
        events.push([tick, 'meta', b[at + 1], b.subarray(at + 3, at + 3 + len)]);
        at += 3 + len;
      } else {
        assert.ok(status >= 0x80 && status < 0xa0, `a note status, not ${status}`);
        events.push([tick, status >= 0x90 ? 'on' : 'off', (status & 15) + 1, b[at + 1],
          b[at + 2]]);
        at += 3;
      }
    }
    assert.equal(at, end, 'the track ends where its length says');
    assert.equal(events.at(-1)[2], 0x2f, 'and with End of Track');
    file.tracks.push(events);
  }
  assert.equal(at, b.length);
  return file;
}
const ons = (events) => events.filter((e) => e[1] === 'on').map(([t, , c, note]) => [t, c, note]);

const fresh = () => createStudioStore(templateModel(REFERENCE_TEMPLATE_ID),
  { idGenerator: createIdGenerator() });
/** A Studio document with the given notes clips: [{ target type, clips: [{ at, beats, payload }] }]. */
function project(tracks, transport = {}) {
  const store = fresh();
  const ok = (a) => {
    const r = store.dispatch(a);
    assert.equal(r.ok, true, r.reason);
  };
  ok(insertAction(store.getModel(), undefined, { explicit: true }).action);
  ok({ type: 'TRANSPORT_SET', tempo: 120, timeSignature: [4, 4], ...transport });
  for (const t of store.getModel().timeline.tracks) ok({ type: 'TRACK_REMOVE', trackId: t.id });
  tracks.forEach(({ type, name, clips }, i) => {
    const target = store.getModel().graph.nodes.find((x) => x.type === type).id;
    ok({ type: 'TRACK_ADD', id: `t${i + 1}`, kind: 'event', name, target });
    for (const c of clips) {
      ok({ type: 'CLIP_ADD', trackId: `t${i + 1}`, kind: 'notes', startBeats: c.at,
        durationBeats: c.beats, payload: c.payload });
    }
  });
  return store;
}
const note = (at, pitch, len, vel = 0.8, more = {}) => ({ at, note: pitch, len, vel, ...more });
const clipsOf = (model) => model.timeline.clips.filter((c) => c.kind === 'notes').map((c) => {
  const track = model.timeline.tracks.find((t) => t.id === c.trackId);
  return { name: track.name, type: model.graph.nodes.find((x) => x.id === track.target)?.type,
    musical: c.musical, notes: c.payload.notes };
});
const load = (store, bytes) => {
  const r = importMidi(store.getModel(), bytes, { insert: insertAction });
  if (r.ok) {
    const d = store.dispatch(r.action);
    assert.equal(d.ok, true, d.reason);
  }
  return r;
};

test('variable-length quantities are the specification\'s table', () => {
  for (const [v, bytes] of [[0, '00'], [0x40, '40'], [0x7f, '7F'], [0x80, '81 00'],
    [0x2000, 'C0 00'], [0x3fff, 'FF 7F'], [0x4000, '81 80 00'], [0x100000, 'C0 80 00'],
    [0x1fffff, 'FF FF 7F'], [0x200000, '81 80 80 00'], [0x8000000, 'C0 80 80 00'],
    [0xfffffff, 'FF FF FF 7F']]) {
    assert.deepEqual(Uint8Array.from(vlq(v)), hex(bytes), `write ${v}`);
    const r = decodeSmf(hex(HEAD(0, 1) + TRK(`${bytes} 90 3C 40 01 3C 00 00 FF 2F 00`)));
    assert.deepEqual(r.tracks[0].notes, [n(v, 1, 60, 64)], `read ${v}`);
  }
  assert.match(decodeSmf(hex(HEAD(0, 1) + TRK('81 80 80 80 00 90 3C 40 00 FF 2F 00'))).reason,
    /^Soubor MIDI je poškozený/, 'five bytes are no quantity');
});

test('the specification\'s example files decode exactly, running status included', () => {
  const music = { division: 96, tempos: [500000], meters: [[4, 4]],
    skipped: { nástroje: 3 } };
  const parts = { 0: [n(192, 192, 76, 32)], 1: [n(96, 288, 67, 64)],
    2: [n(0, 384, 48, 96), n(0, 384, 60, 96)] };
  for (const bytes of [SPEC_0, SPEC_1]) {
    const { ok, tracks, ...rest } = decodeSmf(hex(bytes));
    assert.equal(ok, true);
    assert.deepEqual(rest, music);
    assert.deepEqual(Object.fromEntries(tracks.map((t) => [t.channel, t.notes])), parts);
  }
});

test('what a reader must tolerate: other chunks, SysEx, a stacked and a hanging note', () => {
  const r = decodeSmf(hex(`4D 54 68 64 00 00 00 08 00 00 00 01 00 60 00 00
    58 58 58 58 00 00 00 02 AA BB ${TRK(`00 F0 03 01 02 F7  00 FF 03 02 41 42
    00 90 3C 40  0A 3C 50  0A 3C 00  0A 3C 00  00 3E 40  0A FF 2F 00`)}`));
  assert.deepEqual(r.tracks, [{ name: 'AB', channel: 0, endTick: 40,
    notes: [n(0, 20, 60, 64), n(10, 20, 60, 80), n(30, 1, 62, 64)] }], 'the hanging note lasts one tick');
  const zero = decodeSmf(hex(HEAD(0, 1) + TRK('00 90 3C 40 00 3C 00 00 FF 2F 00')));
  assert.equal(zero.tracks[0].notes[0].len, 1, 'a note of no length lasts one tick');
});

test('a truncated, oversized or malformed file is refused with a sentence, store unchanged', () => {
  const store = project([{ type: 'keys', name: 'A', clips: [{ at: 0, beats: 4,
    payload: { notes: [note(0, 60, 1)] } }] }]);
  const before = serializeStudio(store.getModel());
  const rev = store.getRevision();
  const spec = hex(SPEC_1);
  const refused = (bytes, reason, what) => {
    const r = load(store, bytes);
    assert.deepEqual([r.ok, r.reason], [false, reason], what);
  };
  for (let cut = 0; cut < spec.length; cut += 1) {
    refused(spec.subarray(0, cut), BROKEN, `cut at ${cut}`);
  }
  const big = new Uint8Array(SMF_LIMITS.bytes + 1);
  big.set(spec);
  refused(big, TOO_BIG, 'over the byte limit');
  const one = (body) => hex(HEAD(0, 1) + TRK(body));
  for (const [what, bytes] of [
    ['not a MIDI file', new TextEncoder().encode('{"kind":"oscilla-studio"}')],
    ['type 2', hex(HEAD(2, 1) + TRK('00 90 3C 40 01 3C 00 00 FF 2F 00'))],
    ['SMPTE time', hex(HEAD(0, 1, 'E7 28') + TRK('00 90 3C 40 01 3C 00 00 FF 2F 00'))],
    ['no ticks', hex(HEAD(0, 1, '00 00') + TRK('00 90 3C 40 01 3C 00 00 FF 2F 00'))],
    ['no tracks', hex(HEAD(0, 0))],
    ['a header of two bytes', hex('4D 54 68 64 00 00 00 02 00 00 00 01 00 60')],
    ['data with no status', one('00 3C 40 00 FF 2F 00')],
    ['running status over a meta event', one('00 90 3C 40 00 FF 01 00 00 3C 00 00 FF 2F 00')],
    ['a status where data belongs', one('00 90 90 40 00 FF 2F 00')],
    ['a status as the second data byte', one('00 90 3C 80 00 FF 2F 00')],
    ['a system message', one('00 F4 00 FF 2F 00')],
    ['a tempo of 0', one('00 FF 51 03 00 00 00 00 FF 2F 00')],
    ['a tempo of two bytes', one('00 FF 51 02 07 A1 00 FF 2F 00')],
    ['a meter of one byte', one('00 FF 58 01 04 00 FF 2F 00')],
    ['a meta event longer than its track', one('00 FF 01 7F 00 FF 2F 00')],
    ['a track with no end', one('00 90 3C 40')],
  ]) refused(bytes, BROKEN, what);
  refused(one('00 FF 2F 00'), EMPTY, 'no notes');
  refused(hex('4D 54 68 64 00 00 00 06 00 01 FF FF 00 60'), TOO_BIG, '65535 tracks');
  // Counts: a file inside the byte limit with too many notes, events, or notes in one clip.
  const many = (count, event) => {
    const body = new Uint8Array(count * event.length + 4);
    for (let i = 0; i < count; i += 1) body.set(event, i * event.length);
    body.set([0, 255, 47, 0], count * event.length);
    const head = hex(`${HEAD(0, 1)} 4D 54 72 6B`);
    const len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, body.length);
    return Uint8Array.from([...head, ...len, ...body]);
  };
  refused(many(SMF_LIMITS.events + 1, [1, 0x90, 60, 64]), TOO_BIG, 'too many notes');
  refused(many(SMF_LIMITS.events + 1, [1, 0xc0, 1]), TOO_BIG, 'too many events');
  // Inside the codec's bounds, over the document's own: the one validator refuses the batch.
  const long = importMidi(store.getModel(), many(4097, [1, 0x90, 60, 64]));
  const d = store.dispatch(long.action);
  assert.equal(d.ok, false, 'too many notes for one clip');
  // The document's limits answer in Czech, by number; the running graph's refusal as it is.
  const limits = 'Do dokumentu se nevejde: nejvýš 4096 not v klipu, 65536 celkem, 64 stop, '
    + '3600 s a 4 MB.';
  assert.deepEqual(importRefusal(d), { ok: false, reason: limits });
  const slow = importMidi(store.getModel(), encodeSmf({ format: 0, tempoUs: 500000,
    meter: [4, 4], tracks: [{ name: 'A', channel: 0, endTick: 7300 * PPQ,
      notes: [n(0, PPQ, 60, 64), n(7250 * PPQ, PPQ, 60, 64)] }] }));
  const late = store.dispatch(slow.action);
  assert.equal(late.ok, false, 'past 3600 s');
  assert.equal(importRefusal(late).reason, limits);
  const gate = { ok: false, refused: true, phase: 'edit', reason: 'x' };
  assert.equal(importRefusal(gate), gate);
  assert.equal(serializeStudio(store.getModel()), before);
  assert.equal(store.getRevision(), rev);
});

test('export then import gives the notes, the tempo and the meter back', () => {
  for (const [tempo, timeSignature] of [[120, [4, 4]], [123.4, [3, 4]], [97.53, [7, 8]],
    [20, [5, 16]], [300, [2, 2]]]) {
    const bar = timeSignature[0];
    const src = project([
      { type: 'keys', name: 'Basa č. 1', clips: [{ at: 0, beats: 2 * bar, payload: { notes: [
        note(0, 36, 0.25, 0.01), note(0.25, 48, 1 / 3, 1), note(1 + 1 / 3, 50, 1 / 6, 0.55),
        note(bar + 0.75, 127, 0.5), note(bar + 0.75, 0, 0.5)] } }] },
      { type: 'perc-voice', name: 'Bicí', clips: [{ at: bar, beats: bar, payload: { notes:
        PERC_KEYMAP.map((v, i) => [v, i]).filter(([v, i]) => PERC_KEYMAP.indexOf(v) === i)
          .map(([, i]) => note(i / 12, 60 + i, 1 / 12, 0.79)) } }] },
    ], { tempo, timeSignature });
    const x = exportMidi(src.getModel());
    assert.equal(x.ok, true, x.reason);
    const dst = fresh();
    assert.equal(load(dst, x.bytes).ok, true);
    assert.deepEqual(clipsOf(dst.getModel()), clipsOf(src.getModel()), `${tempo} BPM`);
    assert.deepEqual(dst.getModel().transport, src.getModel().transport);
  }
});

test('the written file, read by a second reader: tempo, meter, names, channels, note order', () => {
  const src = project([
    { type: 'keys', name: 'Hlas', clips: [{ at: 7, beats: 7, payload: { notes: [
      note(0, 60, 1), note(1, 62, 1)] } }] },
    { type: 'perc-voice', name: 'Bicí', clips: [{ at: 0, beats: 7, payload: { notes: [
      note(0, 60, 0.25), note(1, 62, 0.25)] } }] },
  ], { tempo: 240, timeSignature: [7, 8] });
  const f = parse(exportMidi(src.getModel()).bytes);
  assert.equal(f.format, 1);
  assert.equal(f.ppq, PPQ);
  // 240 eighths a minute are 120 quarters: 500 000 us; 7/8 is 7 over 2^3.
  assert.deepEqual(f.tracks[0].map((e) => [e[2], [...e[3]]]),
    [[0x51, [7, 0xa1, 0x20]], [0x58, [7, 3, 24, 8]], [0x2f, []]]);
  assert.deepEqual(f.tracks[1].map((e) => e.slice(0, 4).map((v) => (Buffer.isBuffer(v)
    ? v.toString() : v))), [[0, 'meta', 3, 'Hlas'], [3360, 'on', 1, 60], [3840, 'off', 1, 60],
    [3840, 'on', 1, 62], [4320, 'off', 1, 62], [6720, 'meta', 0x2f, '']]);
  assert.deepEqual(ons(f.tracks[2]), [[0, 10, 36], [480, 10, 38]], 'drums: channel 10, GM');
  const clip = src.getModel().timeline.clips[0];
  const one = exportMidi(src.getModel(), { clipId: clip.id });
  const g = parse(one.bytes);
  assert.equal(g.format, 0);
  assert.equal(g.tracks.length, 1);
  assert.deepEqual(ons(g.tracks[0]), [[0, 1, 60], [480, 1, 62]], 'one clip starts at 0');
  assert.equal(g.tracks[0].at(-1)[0], 3360, 'and keeps its length');
  assert.equal(one.name, 'hlas.mid', 'named after its track');
  // The conductor's events lie in the one track of a type 0 file.
  assert.deepEqual(g.tracks[0].filter((e) => e[1] === 'meta').map((e) => e[2]),
    [0x51, 0x58, 3, 0x2f]);
});

test('melodies take channels 1 to 9 in turn, never the drum channel', () => {
  const src = project(Array.from({ length: 11 }, (_, i) => ({ type: 'keys', name: `T${i}`,
    clips: [{ at: 0, beats: 4, payload: { notes: [note(0, 60, 1)] } }] })));
  const used = parse(exportMidi(src.getModel()).bytes).tracks.slice(1).map((t) => ons(t)[0][1]);
  assert.deepEqual(used, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2]);
});

test('a track that holds a melody and a drum clip is two file tracks', () => {
  const src = project([{ type: 'keys', name: 'M', clips: [{ at: 0, beats: 4,
    payload: { notes: [note(0, 60, 1)] } }] }]);
  const perc = src.getModel().graph.nodes.find((x) => x.type === 'perc-voice').id;
  assert.equal(src.dispatch({ type: 'CLIP_ADD', trackId: 't1', kind: 'notes', target: perc,
    startBeats: 4, durationBeats: 4, payload: { notes: [note(0, 60, 1)] } }).ok, true);
  assert.deepEqual(parse(exportMidi(src.getModel()).bytes).tracks.slice(1).map(ons),
    [[[0, 1, 60]], [[3840, 10, 36]]]);
});

test('one tick base: sixteenths, triplets and swing are whole ticks and never drift', () => {
  for (const beats of [1 / 4, 1 / 3, 1 / 6, 1 / 12, 1 / 8, 1 / 20, 1 / 24, 1 / 32]) {
    assert.equal(Number.isInteger(Number((beats * PPQ).toFixed(9))), true, `${beats} beats`);
  }
  // 512 triplet notes to beat 170.67 and as many sevenths: each is the rounding of its own beat.
  for (const [step, worst] of [[1 / 3, 0], [1 / 7, 0.5]]) {
    const payload = { notes: Array.from({ length: 512 }, (_, i) => note(i * step, 60, step)) };
    const src = project([{ type: 'keys', name: 'A', clips: [{ at: 0, beats: 180, payload }] }]);
    ons(parse(exportMidi(src.getModel()).bytes).tracks[1]).forEach(([tick], i) => {
      assert.ok(Math.abs(tick - i * step * PPQ) <= worst + 1e-6, `note ${i} at ${tick}`);
    });
  }
});

test('swing, ratchet and the clip\'s cut are the player\'s own onsets', () => {
  const payload = { grid: { stepBeats: 0.25, swing: 0.5, seed: 7 }, notes: [
    note(0, 60, 0.25), note(0.25, 62, 0.25, 0.8, { r: 3 }), note(0.5, 64, 0.25),
    note(3.75, 65, 0.25)] };
  const src = project([{ type: 'keys', name: 'A', clips: [{ at: 4, beats: 4, payload }] }]);
  const f = parse(exportMidi(src.getModel()).bytes);
  const plan = notePlan(payload, { pass: 0, cutBeats: 4 });
  assert.deepEqual(ons(f.tracks[1]).map(([t]) => t), plan.map((o) => Math.round((4 + o.start)
    * PPQ)));
  assert.deepEqual(ons(f.tracks[1]).map(([t]) => t - 3840), [0, 360, 440, 480, 520, 3720],
    'the off-beat is half a sixteenth late (120 ticks), its ratchet 80 ticks apart');
  assert.deepEqual(f.tracks[1].filter((e) => e[1] === 'off').at(-1).slice(0, 4),
    [7680, 'off', 1, 65], 'a swung last note ends with its clip');
});

test('probability: the first pass with the clip\'s seed is written, and the export says so', () => {
  const make = (seed) => ({ grid: { stepBeats: 0.25, swing: 0, seed },
    notes: Array.from({ length: 16 }, (_, i) => note(i / 4, 60 + i, 0.25, 0.8, { p: 0.5 })) });
  const written = [1, 2].map((seed) => {
    const src = project([{ type: 'keys', name: 'A', clips: [{ at: 0, beats: 4,
      payload: make(seed) }] }]);
    const x = exportMidi(src.getModel());
    assert.deepEqual(x.notes, [CHANCE]);
    const got = ons(parse(x.bytes).tracks[1]).map((e) => e[2]);
    assert.deepEqual(got, notePlan(make(seed), { pass: 0 }).map((o) => o.note));
    assert.ok(got.length > 0 && got.length < 16);
    assert.deepEqual(exportMidi(src.getModel()).bytes, x.bytes, 'and again the same bytes');
    return got;
  });
  assert.notDeepEqual(written[0], written[1], 'the seed decides');
});

test('a slide is legato, a slide to the same pitch one note, a struck pitch ends the one before', () => {
  const src = project([{ type: 'keys', name: 'A', clips: [{ at: 0, beats: 8, payload: { notes: [
    note(0, 60, 1), note(1, 62, 1, 0.8, { slide: true }), note(2, 62, 1, 0.8, { slide: true }),
    note(4, 70, 3), note(5, 70, 1)] } }] }]);
  const x = exportMidi(src.getModel());
  assert.deepEqual(x.notes, ['Klouzání je zapsáno jako legato.']);
  assert.deepEqual(decodeSmf(x.bytes).tracks[0].notes.map((e) => [e.tick / PPQ, e.len, e.note]),
    [[0, 961, 60], [1, 1920, 62], [4, 960, 70], [5, 960, 70]]);
});

test('the drum table: both directions, and what has no equivalent keeps its number and is named', () => {
  const voiceOf = (note) => PERC_KEYMAP[note % 12];
  const written = new Map(GM_DRUMS.slice().reverse().map(([gm, own]) => [voiceOf(own), gm]));
  assert.deepEqual([...written.keys()].sort(), [...new Set(PERC_KEYMAP)]
    .filter((v) => !['noise', 'blip'].includes(v)).sort(), 'every voice with an equivalent');
  assert.deepEqual(Object.fromEntries(written), { kick: 36, snare: 38, clap: 39, hatClosed: 42,
    hatOpen: 46, tomLow: 45, tomMid: 47, tomHigh: 50 });
  assert.equal(new Set(GM_DRUMS.map((p) => p[0])).size, GM_DRUMS.length, 'a number, one voice');
  for (const [gm, own] of GM_DRUMS) {
    assert.equal(own, 60 + PERC_KEYMAP.indexOf(voiceOf(own)), 'the voice\'s own note');
    assert.equal(fromGm(gm), own);
    for (const octave of [-24, 0, 12]) assert.equal(toGm(own + octave), written.get(voiceOf(own)));
  }
  assert.equal(toGm(63), 39, 'the second clap key');
  for (const own of [69, 71]) { // noise and blip: 45, 47 and 35 are General MIDI's toms and kick
    assert.equal(fromGm(own), undefined);
    for (const octave of [-36, -24, -12, 0, 12]) assert.equal(toGm(own + octave), own);
  }
  assert.equal(fromGm(49), undefined, 'a crash cymbal');
  const src = project([{ type: 'perc-voice', name: 'B', clips: [{ at: 0, beats: 4,
    payload: { notes: [note(0, 69, 0.25), note(1, 48, 0.25), note(2, 60, 0.25)] } }] }]);
  const x = exportMidi(src.getModel());
  assert.deepEqual(ons(parse(x.bytes).tracks[1]), [[0, 10, 69], [960, 10, 36], [1920, 10, 36]]);
  assert.deepEqual(x.notes, [inexact(69), inexact(48)]);
  // A crash and two kicks on one tick: the crash is kept and named, the kicks are one hit.
  const dst = fresh();
  const r = load(dst, hex(HEAD(0, 1) + TRK(`00 99 31 40 00 24 40 00 23 40 18 31 00 00 24 00
    00 23 00 00 FF 2F 00`)));
  assert.deepEqual(clipsOf(dst.getModel())[0].notes, [note(0, 49, 0.25, 0.5),
    note(0, 60, 0.25, 0.5)]);
  assert.deepEqual(r.notes.slice(1), [inexact(49), MERGED]);
  // Noise and blip below C4 come back as themselves, not as a tom and a kick.
  const low = project([{ type: 'perc-voice', name: 'B', clips: [{ at: 0, beats: 4,
    payload: { notes: [note(0, 45, 1), note(1, 47, 1), note(2, 35, 1)] } }] }]);
  const back = fresh();
  load(back, exportMidi(low.getModel()).bytes);
  assert.deepEqual(clipsOf(back.getModel())[0].notes.map((x) => voiceOf(x.note)),
    ['noise', 'blip', 'blip']);
  // Two keys of one voice on one tick are one file note, and the export says so.
  const claps = project([{ type: 'perc-voice', name: 'B', clips: [{ at: 0, beats: 4,
    payload: { notes: [note(0, 61, 1), note(0, 63, 1)] } }] }]);
  assert.deepEqual(exportMidi(claps.getModel()).notes, [MERGED]);
});

test('a note at the end of a clip or a track: the file stays valid and reads back', () => {
  // Beat 3.9999 of a clip of 4 rounds to its end: it is the last tick, inside the track.
  const src = project([{ type: 'keys', name: 'A', clips: [{ at: 0, beats: 4,
    payload: { notes: [note(0, 60, 1), note(3.9999, 62, 0.0001)] } }] }]);
  for (const opts of [{}, { clipId: src.getModel().timeline.clips.at(-1).id }]) {
    const x = exportMidi(src.getModel(), opts);
    const last = parse(x.bytes).tracks.at(-1);
    assert.deepEqual(ons(last), [[0, 1, 60], [3839, 1, 62]]);
    assert.equal(last.at(-1)[0], 3840, 'the end of the track');
    assert.equal(decodeSmf(x.bytes).ok, true);
    const dst = fresh();
    load(dst, x.bytes);
    assert.equal(clipsOf(dst.getModel())[0].musical.durationBeats, 4);
  }
  // The shortest clip at the slowest tempo a file holds, in 32nds: still one tick.
  const tiny = project([{ type: 'keys', name: 'A', clips: [{ at: 0, beats: 0.0048,
    payload: { notes: [note(0, 60, 0.004)] } }] }], { tempo: 28.7, timeSignature: [4, 32] });
  assert.deepEqual(decodeSmf(exportMidi(tiny.getModel()).bytes).tracks[0].notes,
    [n(0, 1, 60, 102)]);
  // On a bar line at the track's end: a note without a note-off, and one of no length.
  for (const body of ['83 00 90 3C 40 00 FF 2F 00', '83 00 90 3C 40 00 3C 00 00 FF 2F 00',
    '00 90 40 40 60 40 00 82 20 3C 40 00 FF 2F 00']) {
    const dst = fresh();
    const r = load(dst, hex(HEAD(0, 1) + TRK(body)));
    assert.equal(r.ok, true);
    const { notes, musical } = clipsOf(dst.getModel())[0];
    assert.equal(notes.at(-1).note, 60);
    assert.ok(Math.abs(notes.at(-1).len - 1 / 96) < 1e-9, 'one tick');
    assert.ok(notes.at(-1).at < musical.durationBeats);
  }
});

test('what an import skips is named and counted', () => {
  const r = decodeSmf(hex(HEAD(0, 1) + TRK(`00 C0 05 00 B0 01 40 00 01 41 00 E0 00 40 00 A0 3C 10
    00 D0 10 00 F0 01 F7 00 90 3C 40 60 3C 00 00 FF 2F 00`)));
  assert.deepEqual(r.skipped, { nástroje: 1, ovladače: 2, ohyb: 1, aftertouch: 2, SysEx: 1 });
  const told = load(fresh(), hex(SPEC_1)).notes;
  assert.deepEqual(told.slice(1), ['Vynecháno: nástroje 3×.']);
});

test('import is one undoable action onto an instrument, and tells what it did not take', () => {
  const store = fresh();
  const before = serializeStudio(store.getModel());
  const r = load(store, hex(SPEC_1));
  assert.equal(store.debugInfo().undoDepth, 1);
  const got = clipsOf(store.getModel());
  assert.deepEqual(got.map((c) => c.type), ['keys', 'keys', 'keys'], 'the panel came with it');
  assert.deepEqual(got[0].notes, [note(2, 76, 2, 0.25)]);
  assert.deepEqual(got[0].musical, { startBeats: 0, durationBeats: 4 });
  assert.equal(store.getModel().transport.tempo, 120);
  assert.match(r.notes[0], /^Noty načteny, tempo 120, takt 4\/4\. Panel .* je vložen/,
    'and says what the panel took');
  const after = serializeStudio(store.getModel());
  store.undo();
  assert.equal(serializeStudio(store.getModel()), before);
  store.redo();
  assert.equal(serializeStudio(store.getModel()), after);

  // A document with a tempo-linked clip keeps its tempo and meter; a file's tempo map is its first tempo.
  const own = project([{ type: 'keys', name: 'A', clips: [{ at: 0, beats: 4,
    payload: { notes: [note(0, 60, 1)] } }] }], { tempo: 90, timeSignature: [6, 8] });
  const file = hex(HEAD(0, 1) + TRK(`00 FF 51 03 07 A1 20  00 90 3C 40  30 3C 00
    30 FF 51 03 09 27 C0 00 FF 2F 00`));
  const kept = load(own, file);
  assert.deepEqual(own.getModel().transport, { timeMode: 'seconds', tempo: 90,
    timeSignature: [6, 8] });
  assert.deepEqual(own.getModel().timeline.clips.at(-1).payload.notes, [note(0, 60, 1, 0.5)],
    'half a quarter is one beat of 6/8');
  const changes = 'Změny tempa a taktu chybí.';
  assert.deepEqual(kept.notes, ['Noty načteny, tempo 90, takt 6/8.', changes]);
  const adopted = fresh();
  assert.ok(load(adopted, file).notes.includes(changes));
  assert.equal(adopted.getModel().transport.tempo, 120);

  // Without an instrument to insert the notes still arrive, on a track with no target.
  const bare = importMidi(fresh().getModel(), file, { insert: () => ({ reason: 'x' }) });
  assert.ok(bare.notes.includes('x'));
  assert.equal(bare.action.steps.find((s) => s.type === 'TRACK_ADD').target, undefined);
});

test('export refuses what holds no notes, and a tempo a file cannot hold', () => {
  assert.deepEqual(exportMidi(fresh().getModel()), { ok: false, reason: EMPTY });
  const slow = project([{ type: 'keys', name: 'A', clips: [{ at: 0, beats: 4,
    payload: { notes: [note(0, 60, 1)] } }] }], { tempo: 20, timeSignature: [4, 32] });
  assert.deepEqual(exportMidi(slow.getModel()), { ok: false,
    reason: 'Tempo je příliš pomalé.' });
});

test('encodeSmf writes the specification\'s bytes', () => {
  assert.deepEqual(encodeSmf({ format: 0, tempoUs: 500000, meter: [4, 4], tracks: [{ name: 'A',
    channel: 0, endTick: 960, notes: [n(0, 960, 60, 64)] }] }), hex(`${HEAD(0, 1, '03 C0')}${
    TRK(`00 FF 51 03 07 A1 20  00 FF 58 04 04 02 18 08  00 FF 03 01 41  00 90 3C 40
    87 40 80 3C 00  00 FF 2F 00`)}`));
});
