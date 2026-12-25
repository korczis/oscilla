// A reader of Standard MIDI Files for the browser suites (K118), written from the specification
// and apart from the app's own decoder, so a file is never judged by the code that wrote it.
//   readSmf(buffer) -> { format, tracks, ppq, tempo (us), meter, names, ons: [[beat, channel, note]] }
'use strict';

/** A second reader, from the specification: format, tempo (us), meter and [tick, channel, note]. */
function readSmf(b) {
  const out = { format: b.readUInt16BE(8), tracks: b.readUInt16BE(10), ppq: b.readUInt16BE(12),
    tempo: null, meter: null, names: [], ons: [] };
  let at = 14;
  for (let t = 0; t < out.tracks; t += 1) {
    if (b.toString('latin1', at, at + 4) !== 'MTrk') throw new Error(`no track ${t}`);
    const end = at + 8 + b.readUInt32BE(at + 4);
    at += 8;
    let tick = 0;
    const vlq = () => {
      let v = 0;
      let x = 128;
      while (x & 128) {
        x = b[at];
        at += 1;
        v = v * 128 + (x & 127);
      }
      return v;
    };
    while (at < end) {
      tick += vlq();
      const status = b[at];
      if (status < 128) throw new Error('running status in a written file');
      at += 1;
      if (status === 0xff) {
        const type = b[at];
        at += 1;
        const len = vlq();
        if (type === 0x51) out.tempo = b.readUIntBE(at, 3);
        if (type === 0x58) out.meter = [b[at], 2 ** b[at + 1]];
        if (type === 3) out.names.push(b.toString('utf8', at, at + len));
        at += len;
      } else {
        if (status >> 4 === 9) out.ons.push([tick / out.ppq, (status & 15) + 1, b[at]]);
        at += 2;
      }
    }
  }
  if (at !== b.length) throw new Error('bytes after the last track');
  return out;
}

module.exports = { readSmf };
