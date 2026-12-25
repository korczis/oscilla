// The edits of a lane of steps that move notes (step-grid-model.js builds one action of each):
// pure, over a notes array (ADR 0086). A moved note keeps its length, velocity, probability,
// ratchet and slide. Nothing here drops a note: a target that is taken, or a note that would
// reach past the clip's end, is refused with its sentence.
//
// The even spread puts k hits over n steps at floor((i x n + k - 1) / k): always k distinct
// steps, step 0 among them, with gaps of only floor(n / k) or ceil(n / k). It is a rotation of
// Bjorklund's pattern (E. Bjorklund, "The theory of rep-rate pattern generation in the SNS
// timing system", 2003; G. Toussaint, "The Euclidean algorithm generates traditional musical
// rhythms", 2005), not always that pattern itself.
//
//   MOVE_TEXT                              the sentences (Czech)
//   evenSpread(k, n, rotation = 0) -> steps | null   sorted; null when k is not 0..n
//   moveNote(notes, index, toStep, grid) -> { notes } | { refused }
//   rotateLane(notes, note, by, grid) -> { notes } | { refused }   every note of the lane, the
//                                          off-grid ones too, round the loop by `by` steps
//   spreadSteps(notes, note, k, grid) -> steps | null   where spreadLane would put them
//   spreadLane(notes, note, k, grid) -> { notes } | { refused }   the lane's on-grid hits as k
//                                          even ones from its first hit on; the hits that stay
//                                          keep their fields in order, a new one is `hit`
//     grid: { steps, stepBeats, hit: { len, vel } }

const EPS = 1e-9;
const byAtNote = (a, b) => a.at - b.at || a.note - b.note;
const mod = (a, n) => ((a % n) + n) % n;
const near = (a, b) => Math.abs(a - b) < EPS * Math.max(1, Math.abs(a), Math.abs(b));

export const MOVE_TEXT = Object.freeze({
  taken: (step) => `Krok ${step + 1} už je obsazený; úder zůstává, kde je.`,
  long: (step) => `Nota by z kroku ${step + 1} přesáhla konec smyčky; nejdřív ji zkraťte.`,
  gone: 'Úder mezitím někdo změnil; nic se neposunulo.',
  empty: 'Zaměřený krok je vypnutý; posunout jde jen zapnutý krok.',
  edge: 'Dál už smyčka nemá krok.',
  spread: (n) => `Počet úderů je celé číslo od 0 do ${n}.`,
});

export function evenSpread(k, n, rotation = 0) {
  if (!Number.isInteger(k) || k < 0 || k > n) return null;
  return Array.from({ length: k }, (_, i) => mod(Math.floor((i * n + k - 1) / k) + rotation, n))
    .sort((a, b) => a - b);
}

const fits = (n, grid) => n.at + n.len <= grid.steps * grid.stepBeats * (1 + EPS);

export function moveNote(notes, index, toStep, grid) {
  const from = notes[index];
  const at = toStep * grid.stepBeats;
  if (notes.some((n, i) => i !== index && n.note === from.note && near(n.at, at))) {
    return { refused: MOVE_TEXT.taken(toStep) };
  }
  const moved = { ...from, at };
  if (!fits(moved, grid)) return { refused: MOVE_TEXT.long(toStep) };
  return { notes: notes.map((n, i) => (i === index ? moved : n)).sort(byAtNote) };
}

export function rotateLane(notes, note, by, grid) {
  const total = grid.steps * grid.stepBeats;
  const out = notes.map((n) => {
    if (n.note !== note || n.at >= total) return n;
    const at = mod(n.at + by * grid.stepBeats, total);
    return { ...n, at: near(at, total) ? 0 : at };
  });
  const bad = out.find((n, i) => n !== notes[i] && !fits(n, grid));
  if (bad) return { refused: MOVE_TEXT.long(Math.round(bad.at / grid.stepBeats)) };
  return { notes: out.sort(byAtNote) };
}

/** The on-grid hits of a lane in time order, as [{ step, n }]. */
function hitsOf(notes, note, grid) {
  return notes.map((n) => ({ step: Math.round(n.at / grid.stepBeats), n }))
    .filter((h) => h.n.note === note && h.step < grid.steps
      && near(h.n.at / grid.stepBeats, h.step)).sort((a, b) => a.step - b.step);
}

export function spreadSteps(notes, note, k, grid) {
  const mine = hitsOf(notes, note, grid);
  return evenSpread(k, grid.steps, mine.length ? mine[0].step : 0);
}

export function spreadLane(notes, note, k, grid) {
  const steps = spreadSteps(notes, note, k, grid);
  if (steps === null) return { refused: MOVE_TEXT.spread(grid.steps) };
  const mine = hitsOf(notes, note, grid).map((h) => h.n);
  const rest = notes.filter((n) => !mine.includes(n));
  const hits = steps.map((step, i) => ({ note, ...(mine[i] || grid.hit),
    at: step * grid.stepBeats }));
  const bad = hits.find((n) => !fits(n, grid));
  if (bad) return { refused: MOVE_TEXT.long(Math.round(bad.at / grid.stepBeats)) };
  return { notes: [...rest, ...hits].sort(byAtNote) };
}
