// How a lane of steps looks and what a step is called, one constant for every view of a notes
// clip (step-grid.js, step-ring.js, step-tools.js): a lane keeps its colour in the ring, the grid
// and its name. Colour is never the only signal: every view writes the lane's name. The classes
// are literal strings (Tailwind's content scan reads them; rule 3 of W001). Each tone holds
// 3:1 against its card and cells in both themes, and its text 4.5:1 (ui-step-lanes.test.mjs).
//
//   LANE_TONES            [{ name, cell, fill, stroke, text }]  eight tones, lane i takes i mod 8
//   laneTone(lane)        the tone of lane `lane`
//   stepsPerBeat(stepBeats) -> n | null    whole steps in a beat, null when they do not fit
//   beatLabel(step, { stepBeats, beatsPerBar }) -> '2.3' | null   bar.beat of a step that
//                         starts a beat, else null

const tone = (name, cell, fill, stroke, text) => Object.freeze({ name, cell, fill, stroke, text });

export const LANE_TONES = Object.freeze([
  tone('blue', 'bg-blue-600 dark:bg-blue-400', 'fill-blue-600 dark:fill-blue-400',
    'stroke-blue-600 dark:stroke-blue-400', 'text-blue-700 dark:text-blue-300'),
  tone('purple', 'bg-purple-600 dark:bg-purple-400', 'fill-purple-600 dark:fill-purple-400',
    'stroke-purple-600 dark:stroke-purple-400', 'text-purple-700 dark:text-purple-300'),
  tone('teal', 'bg-teal-600 dark:bg-teal-400', 'fill-teal-600 dark:fill-teal-400',
    'stroke-teal-600 dark:stroke-teal-400', 'text-teal-700 dark:text-teal-300'),
  tone('orange', 'bg-orange-600 dark:bg-amber-400', 'fill-orange-600 dark:fill-amber-400',
    'stroke-orange-600 dark:stroke-amber-400', 'text-orange-700 dark:text-amber-300'),
  tone('pink', 'bg-pink-600 dark:bg-pink-400', 'fill-pink-600 dark:fill-pink-400',
    'stroke-pink-600 dark:stroke-pink-400', 'text-pink-700 dark:text-pink-300'),
  tone('lime', 'bg-lime-700 dark:bg-lime-400', 'fill-lime-700 dark:fill-lime-400',
    'stroke-lime-700 dark:stroke-lime-400', 'text-lime-800 dark:text-lime-300'),
  tone('red', 'bg-red-600 dark:bg-red-400', 'fill-red-600 dark:fill-red-400',
    'stroke-red-600 dark:stroke-red-400', 'text-red-700 dark:text-red-300'),
  tone('cyan', 'bg-cyan-700 dark:bg-cyan-300', 'fill-cyan-700 dark:fill-cyan-300',
    'stroke-cyan-700 dark:stroke-cyan-300', 'text-cyan-800 dark:text-cyan-200'),
]);

export const laneTone = (lane) => LANE_TONES[lane % LANE_TONES.length];

export function stepsPerBeat(stepBeats) {
  const n = 1 / stepBeats;
  return n >= 1 && Math.abs(n - Math.round(n)) < 1e-9 ? Math.round(n) : null;
}

export function beatLabel(step, { stepBeats, beatsPerBar = 4 }) {
  const n = stepsPerBeat(stepBeats);
  if (n === null || step % n !== 0) return null;
  const beat = step / n;
  return `${Math.floor(beat / beatsPerBar) + 1}.${(beat % beatsPerBar) + 1}`;
}
