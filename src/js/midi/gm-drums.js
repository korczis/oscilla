// The drum numbers of a MIDI file (plan K118): the percussion engine's notes (perc-recipes.js
// PERC_KEYMAP, a voice per pitch class, untransposed in C4-B4) against the General MIDI
// percussion key map, one table read in both directions. The first pair of a voice is the one
// written; the others are read as it. `noise` (69) and `blip` (71) have no General MIDI
// instrument, and the kit lacks many of General MIDI's (cymbals, cowbell): those
// keep their own number and the caller reports them, so no hit is dropped. An octave of noise or
// blip could be another drum's number (45, 47, 35), so they are always written as 69 and 71.
//
//   GM_CHANNEL      9: channel 10 as MIDI counts from 1
//   GM_DRUMS        [[General MIDI number, engine note]]
//   toGm(note)   -> the number the engine's note is written as, by its voice (any octave: the
//                   engine's tuning by octave has no General MIDI form)
//   fromGm(note) -> the engine's note a file's number is read as, or undefined

import { PERC_KEYMAP } from '../synth/perc-recipes.js';

export const GM_CHANNEL = 9;
export const GM_DRUMS = [
  [36, 60], [38, 62], [39, 61], [42, 66], [46, 70], [45, 64], [47, 65], [50, 67],
  [35, 60], [40, 62], [37, 62], [44, 66], [43, 64], [41, 64], [48, 65],
];
/** The engine's note of the same voice in C4-B4. */
const own = (note) => 60 + PERC_KEYMAP.indexOf(PERC_KEYMAP[note % 12]);
export const toGm = (note) => GM_DRUMS.find((p) => p[1] === own(note))?.[0] ?? own(note);
export const fromGm = (note) => GM_DRUMS.find((p) => p[0] === note)?.[1];
