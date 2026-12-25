// The Standard MIDI File codec (plan K118): bytes in, plain data out, and back. Pure: no DOM, no
// store, no clock, no network. Studio's side (clips, drums, probability) is studio/midi-file.js.
//
//   PPQ = 960 ticks per quarter note, the one integer time base of a written file. 960 = 2^6 x 3
//     x 5: a sixteenth is 240 ticks, an eighth triplet 320, a sixteenth triplet 160, a swing of
//     1/2 or 1/3 of a sixteenth 120 or 80, and ratchets of 2, 3, 4, 5, 6 and 8 in a sixteenth
//     are whole ticks too. A ratchet of 7 or another swing is rounded to the nearest tick.
//     Every position is rounded from its own beat, never summed, so an error stays within half
//     a tick (0.26 ms at 120 BPM) and never drifts.
//   SMF_LIMITS   { bytes, tracks, events }, each checked before anything is stored; a note is an
//     event, so they bound the notes too (a clip's and a document's own limits are validate.js's)
//   encodeSmf({ format, tempoUs, meter: [n, d], tracks: [{ name, channel, endTick,
//     notes: [{ tick, len, note, velocity }] }] }) -> Uint8Array   format 0 (one track) or 1
//     (a tempo track first); every status byte is written, note-offs before note-ons
//   decodeSmf(bytes) -> { ok: true, division, tempos: [microseconds a quarter], meters: [[n, d]],
//     tracks: [{ name, channel, notes, endTick }], skipped: { kind: count } }
//     | { ok: false, reason }
//     types 0 and 1; one entry per track and channel that holds notes; controllers, programs,
//     pitch bend, aftertouch and SysEx are skipped and counted in `skipped` by their Czech name; a name is its first 64 bytes. A note-on of velocity 0 is a
//     note-off; equal notes close first in, first out; a note lasts at least one tick, and one
//     without a note-off (a fault of the file) just that, which may be past endTick. Running status is read as the specification
//     has it: a meta or SysEx event ends it. A chunk of another type is skipped.

export const PPQ = 960;
export const SMF_LIMITS = Object.freeze({ bytes: 2 ** 21, tracks: 64, events: 200000 });

const TOO_BIG = 'Soubor MIDI je příliš velký.';
const MTHD = 0x4d546864;
const MTRK = 0x4d54726b;

/** What a notes clip has no place for, by the event's kind from 10 (key aftertouch) on. */
const SKIPPED = ['aftertouch', 'ovladače', 'nástroje', 'aftertouch', 'ohyb', 'SysEx'];

/** `n` as `size` bytes, the highest first. */
const uint = (n, size) => (size ? [...uint(n >> 8, size - 1), n & 255] : []);
/** A variable-length quantity: seven bits a byte, the high bit on all but the last. */
export const vlq = (n, high = 0) => [...(n > 127 ? vlq(n >> 7, 128) : []), n & 127 | high];
const chunk = (id, data) => [...uint(id, 4), ...uint(data.length, 4), ...data];
/** A track chunk of [tick, ...bytes] events; events of one tick keep their order. */
function trackChunk(events) {
  let now = 0;
  return chunk(MTRK, events.sort((a, b) => a[0] - b[0]).flatMap(([tick, ...bytes]) => {
    const delta = vlq(tick - now);
    now = tick;
    return [...delta, ...bytes];
  }));
}

export function encodeSmf({ format, tempoUs, meter: [n, d], tracks }) {
  const conductor = [[0, 255, 81, 3, ...uint(tempoUs, 3)],
    [0, 255, 88, 4, n, Math.log2(d), 24, 8]];
  const chunks = tracks.map((t) => {
    const name = new TextEncoder().encode(t.name);
    return trackChunk([...(format ? [] : conductor), [0, 255, 3, ...vlq(name.length), ...name],
      ...t.notes.map((x) => [x.tick + x.len, 128 | t.channel, x.note, 0]),
      ...t.notes.map((x) => [x.tick, 144 | t.channel, x.note, x.velocity]),
      [t.endTick, 255, 47, 0]]);
  });
  if (format) chunks.unshift(trackChunk([...conductor, [0, 255, 47, 0]]));
  return Uint8Array.from([...chunk(MTHD, [0, format, ...uint(chunks.length, 2),
    ...uint(PPQ, 2)]), ...chunks.flat()]);
}

/** The file, or a thrown sentence. */
function read(bytes) {
  let pos = 0;
  let end = bytes.length;
  let events = 0;
  const check = (ok, text = 'Soubor MIDI je poškozený, neúplný nebo typu, který se nečte.') => {
    if (!ok) throw text;
  };
  /** The position after `len` more bytes, which must lie inside what is open. */
  const span = (len) => {
    check(pos + len <= end);
    return pos + len;
  };
  const num = (size) => {
    let v = 0;
    for (const to = span(size); pos < to;) v = v * 256 + bytes[pos++];
    return v;
  };
  const data = () => {
    const b = num(1);
    check(b < 128);
    return b;
  };
  const quantity = () => {
    let v = 0;
    let b = 128;
    for (let i = 0; b > 127; i += 1) {
      check(i < 4);
      b = num(1);
      v = (v << 7) + (b & 127);
    }
    return v;
  };

  check(end <= SMF_LIMITS.bytes, TOO_BIG);
  check(num(4) === MTHD);
  const body = span(num(4));
  const format = num(2);
  let left = num(2);
  const division = num(2);
  // Type 2 (independent patterns) and SMPTE time (a negative division) are not read.
  check(format < 2 && division < 32768 && division && left && pos <= body);
  check(left <= SMF_LIMITS.tracks, TOO_BIG);
  pos = body;
  const out = { ok: true, division, tempos: [], meters: [], tracks: [], skipped: {} };
  const skip = (kind) => {
    out.skipped[SKIPPED[kind - 10]] = (out.skipped[SKIPPED[kind - 10]] || 0) + 1;
  };
  while (left) {
    end = bytes.length;
    const id = num(4);
    const next = span(num(4));
    end = next;
    const parts = []; // channel -> its notes
    const open = []; // channel and note -> the notes sounding, oldest first
    let name = '';
    let tick = 0;
    let status = 0;
    for (let type = 0; id === MTRK && type !== 47;) {
      tick += quantity();
      events += 1;
      check(events <= SMF_LIMITS.events, TOO_BIG);
      if (bytes[pos] > 239) {
        status = num(1);
        check([240, 247, 255].includes(status));
        type = status > 247 ? num(1) : skip(15);
        status = 0;
        const to = span(quantity());
        if (type === 81) out.tempos.push(num(3) || check());
        else if (type === 88) out.meters.push([num(1), 2 ** num(1)]);
        else if (type === 3) name = new TextDecoder().decode(bytes.subarray(pos,
          Math.min(to, pos + 64)));
        check(pos <= to); // no tempo or meter longer than its event
        pos = to;
      } else {
        if (bytes[pos] > 127) status = num(1);
        check(status);
        const kind = status >> 4;
        const channel = status % 16;
        const note = data();
        const velocity = kind >> 1 === 6 ? 0 : data();
        const key = (channel << 7) + note;
        if (kind === 9 && velocity) {
          const x = { tick, len: 1, note, velocity };
          (parts[channel] ??= []).push(x);
          (open[key] ??= []).push(x);
        } else if (kind < 10) {
          const x = open[key]?.shift();
          if (x) x.len = tick - x.tick || 1;
        } else skip(kind);
      }
    }
    parts.forEach((list, channel) => out.tracks.push({ name, channel, notes: list,
      endTick: tick }));
    if (id === MTRK) left -= 1;
    pos = next;
  }
  return out;
}

export function decodeSmf(bytes) {
  try {
    return read(bytes);
  } catch (reason) {
    if (typeof reason !== 'string') throw reason;
    return { ok: false, reason };
  }
}
