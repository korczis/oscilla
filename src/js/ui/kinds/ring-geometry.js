// The geometry of a loop drawn as a ring: pure. A loop is a list of arc lengths; an arc starts
// at the turn (0..1, clockwise from the top) its predecessors' share of the total ends at, so
// equal steps are the special case of equal lengths and nothing here assumes one step count.
// A boundary belongs to the later arc, and the last arc closes the circle at exactly 1.
//
//   arcStarts(lengths) -> [n + 1 turns], the last exactly 1
//   arcAt(starts, turn) -> index            the arc a turn falls in (turn is wrapped)
//   nearestStart(starts, turn) -> index     the arc whose start is nearest, round the circle
//   turnOf(x, y) -> turn                    of a point about the centre (y grows downwards)
//   pointAt(turn, radius) -> { x, y }       its inverse
//   unwrap(from, to, n) -> integer          `to` as the nearest equivalent of `from` modulo n,
//                                           so a drag over the top goes on instead of back
//   lanePath(turns, radius) -> SVG path     the hits joined in order into a closed polygon; one
//                                           hit is a spoke from the centre; none is ''
//   arcPath(from, to, radius) -> SVG path   the part of the circle between two turns
//   tickPath(turn, inner, outer) -> SVG path   a mark across the circle
//   stackRadii(count, outer) -> radii       hits of several lanes on one step, concentric,
//                                           the outermost first

const INNER = 0.5; // the innermost hit of a stack, as a share of the outermost
const TURN = 2 * Math.PI;
const wrap = (t) => t - Math.floor(t);
const mod = (a, n) => ((a % n) + n) % n;
const fix = (v) => Math.round(v * 100) / 100;

export function arcStarts(lengths) {
  const total = lengths.reduce((s, l) => s + l, 0);
  const starts = [];
  let sum = 0;
  for (const l of lengths) {
    starts.push(total > 0 ? sum / total : 0);
    sum += l;
  }
  starts.push(1);
  return starts;
}

export function arcAt(starts, turn) {
  const t = wrap(turn);
  let lo = 0;
  let hi = starts.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function nearestStart(starts, turn) {
  const n = starts.length - 1;
  const t = wrap(turn);
  const i = arcAt(starts, t);
  return t - starts[i] >= starts[i + 1] - t ? (i + 1) % n : i;
}

export function turnOf(x, y) {
  return wrap(Math.atan2(x, -y) / TURN);
}

export function pointAt(turn, radius) {
  return { x: Math.sin(turn * TURN) * radius, y: -Math.cos(turn * TURN) * radius };
}

export function unwrap(from, to, n) {
  const d = mod(to - from, n);
  return from + (d > n / 2 ? d - n : d);
}

export function lanePath(turns, radius) {
  if (!turns.length) return '';
  const pts = turns.map((t) => {
    const p = pointAt(t, radius);
    return `${fix(p.x)} ${fix(p.y)}`;
  });
  return pts.length === 1 ? `M0 0L${pts[0]}` : `M${pts.join('L')}Z`;
}

export function arcPath(from, to, radius) {
  const a = pointAt(from, radius);
  const b = pointAt(to, radius);
  return ['M', fix(a.x), fix(a.y), 'A', radius, radius, 0, to - from > 0.5 ? 1 : 0, 1, fix(b.x),
    fix(b.y)].join(' ');
}

export function tickPath(turn, inner, outer) {
  const a = pointAt(turn, inner);
  const b = pointAt(turn, outer);
  return `M${fix(a.x)} ${fix(a.y)}L${fix(b.x)} ${fix(b.y)}`;
}

export function stackRadii(count, outer) {
  return Array.from({ length: count },
    (_, i) => fix(count > 1 ? outer * (1 - (i * (1 - INNER)) / (count - 1)) : outer));
}
