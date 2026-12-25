// The step-ring kind's view (plan issue W021, ADR 0086; declared in
// src/js/ui/catalog/kinds/step-ring.js): one notes clip as a circle, over the same controller as
// the step grid (step-grid-model.js), so an edit of one is an edit of the other. Step i sits
// where it sounds, swing included, clockwise from the top. A lane's hits are joined in order into
// a closed polygon in the lane's colour (step-lanes.js), so its spacing reads as a shape; one hit
// is a spoke; hits of several lanes on one step are concentric, the
// edited lane's on top. The whole clip shows, unpaged.
//
// One lane is edited at a time, the focused one, chosen by its name above the ring, so hits that
// overlap are never ambiguous. The pointer takes the step nearest by angle over the whole width
// of the band (step-gesture.js moves or paints); only the band takes touch, so a finger still
// scrolls the page through the centre and beside the ring. For the keyboard and a screen reader
// the lane is a role=grid of one row, its cells named as the grid's, with the grid's keys.
//
// Layers: the static ones are written only when their markup changed; a frame turns the hand
// through its SVG transform and, when the step changes, marks the hits that are due
// (aria-current on the lane's cell). A mark says the step is due, never that it was heard.
// Under prefers-reduced-motion the hand steps and nothing flashes.
//
//   mountStepRing(host, { label, playPosition, model } | { ..., createStepGrid options })
//     -> { element, set(next), setDisabled(reason | null), destroy(), model }
//     playPosition() -> steps from the clip's start, a fraction, or null   read once a frame

import { onFrame } from '../../charts/frame-loop.js';
import { ACCENT_VEL, cellName, chordOf, createPlayhead, createStepGrid, stepAtPosition,
  stepLengths } from './step-grid-model.js';
import { arcPath, arcStarts, lanePath, nearestStart, pointAt, stackRadii, tickPath, turnOf,
  unwrap }
  from './ring-geometry.js';
import { bindStroke } from './step-gesture.js';
import { beatLabel, laneTone } from './step-lanes.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const REDUCED = '(prefers-reduced-motion: reduce)';

// The drawing's own units, about one CSS px on a 390 px phone.
const HALF = 170;
const RADIUS = 122;
/** A beat's mark reaches inside the hits, so it shows under a hit too. */
const TICK_AT = [RADIUS - 24, RADIUS + 8];
const PAGE_RADIUS = 138;
const LABEL_RADIUS = 153;
/** The band that takes the pointer, from the polygons' outer half to the labels. */
const BAND = [84, 146];
const HIT_MAX = 11;
const STACK = 1.45; // a step with hits of several lanes is larger, so each one shows
const HIT_SHARE = 0.44; // of the distance between two steps, so neighbours never touch

const LANE = 'group inline-flex h-11 min-w-0 items-center gap-2 rounded-lg border border-solid '
  + 'border-gray-300 bg-white px-2 text-left text-xs font-medium leading-tight md:text-sm '
  + 'focus:outline-none '
  + 'focus-visible:ring-2 focus-visible:ring-primary-300 aria-pressed:border-gray-900 '
  + 'aria-pressed:bg-gray-100 dark:border-gray-600 dark:bg-gray-800 '
  + 'dark:aria-pressed:border-white dark:aria-pressed:bg-gray-700';
// A phone has the lanes above the ring; wider, they stand beside it as its legend.
const FRAME = 'flex flex-col gap-2 md:flex-row-reverse md:items-center md:justify-center md:gap-6';
const LANES = 'grid grid-cols-3 gap-2 md:w-40 md:grid-cols-1';
const SVG = 'group/ring mx-auto block w-full max-w-[21rem] select-none md:mx-0 md:w-[21rem] '
  + 'md:shrink-0 2xl:w-[28rem] 2xl:max-w-none';
const DOT = 'fill-gray-400 dark:fill-gray-500';
const TICK = 'stroke-gray-600 dark:stroke-gray-300';
const RIM = 'fill-none stroke-gray-300 dark:stroke-gray-600';
const TEXT_BEAT = 'fill-gray-700 text-xs font-medium dark:fill-gray-300';
const HALO = 'opacity-0 motion-safe:data-[due]:opacity-50';
const CELL = 'group outline-none';
const FOCUS = 'fill-none stroke-gray-900 opacity-0 group-focus-visible:opacity-100 '
  + 'dark:stroke-white';
const CHOSEN = 'fill-none stroke-gray-500 opacity-0 group-aria-selected:opacity-100';
const PAGE = 'fill-none stroke-gray-400 dark:stroke-gray-500';
const GHOST = 'stroke-gray-900 dark:stroke-white';
const HAND = 'stroke-gray-900 dark:stroke-white';
const TIP = 'fill-white stroke-gray-900 dark:fill-gray-900 dark:stroke-white';
const GLOW = 'fill-white opacity-0 motion-safe:data-[due]:opacity-80';
const HUB = 'fill-gray-900 dark:fill-white';
// Every hit has a rim: the card's colour, which parts the hits stacked on one step, or the ink of
// an accent (the grid draws the same rim).
const OTHER = ' group-focus-within/ring:opacity-75'; // quieter only while the ring is edited
const QUIET = 'opacity-25'; // a lane that waits for its part of the build-up (W022)
const PLAIN_RIM = 'stroke-white dark:stroke-gray-800';
const ACCENT_RIM = 'stroke-gray-900 dark:stroke-white';
const TEXT = Object.freeze({ lanes: 'Řada, kterou kruh upravuje', quiet: 'teď nehraje' });

const fix = (v) => Math.round(v * 100) / 100;
const circle = (p, r, cls, more = '') => `<circle cx="${fix(p.x)}" cy="${fix(p.y)}" r="${fix(r)}" `
  + `class="${cls}"${more}/>`;

export function mountStepRing(host, opts) {
  const own = !opts.model;
  const model = opts.model || createStepGrid(opts);
  let ringHasFocus = false;
  let starts = []; // the turn each step sounds at
  let cells = [];
  let due = []; // step -> the elements marked while it is due
  const lit = [];

  host.innerHTML = `<div class="${FRAME}" data-step-ring=""><div class="${LANES}" role="group" `
    + `aria-label="${esc(TEXT.lanes)}" data-ring-lanes=""></div>`
    + `<svg viewBox="${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}" class="${SVG}" `
    // instrument.css strokes every svg as an icon; the shapes here name their own stroke.
    + 'data-ring-surface=""><g stroke="none">'
    + `<g aria-hidden="true"><circle r="${RADIUS}" class="${RIM}"/><g data-ring-scale=""></g>`
    + '<g data-ring-shapes=""></g><g data-ring-hits=""></g></g>'
    + `<g role="grid" aria-label="${esc(opts.label || '')}" data-ring-grid=""></g>`
    + `<g aria-hidden="true" pointer-events="none"><g data-ring-preview=""></g>`
    + `<g data-ring-hand="" transform="rotate(0)" visibility="hidden"><line y2="${-RADIUS}" `
    + `stroke-width="4" stroke-linecap="round" class="${HAND}"/><circle cy="${-RADIUS}" r="5" `
    + `stroke-width="2" class="${TIP}"/></g><circle r="6" class="${HUB}"/></g>`
    + `<circle r="${(BAND[0] + BAND[1]) / 2}" stroke-width="${BAND[1] - BAND[0]}" `
    + 'pointer-events="stroke" class="cursor-pointer touch-none fill-none stroke-transparent" '
    + 'data-ring-band=""/></g></svg></div>';
  const element = host.firstElementChild;
  const get = (name) => element.querySelector(`[data-ring-${name}]`);
  const surface = get('surface');
  const band = get('band');
  const lanesEl = get('lanes');
  const hand = get('hand');
  const grid = get('grid');
  // Each static layer holds the markup it was last given: unchanged markup is not written, so
  // the polygons of an unchanged clip are never rebuilt and the focus stays on its cell.
  const written = new Map();
  function write(name, html) {
    if (written.get(name) === html) return false;
    written.set(name, html);
    get(name).innerHTML = html;
    return true;
  }

  const hitRadius = (st) => Math.min(HIT_MAX,
    (HIT_SHARE * 2 * Math.PI * RADIUS) / st.steps);

  /** The steps, the beats' labels and, beside a paged grid, the arc of the page it shows. */
  function scaleHtml(st) {
    const from = st.page * st.pageSteps;
    const to = Math.min(st.steps, from + st.pageSteps);
    const page = own || st.pages < 2 ? '' : `<path d="${arcPath(starts[from], starts[to],
      PAGE_RADIUS)}" stroke-width="4" stroke-linecap="round" class="${PAGE}" data-ring-page=""/>`;
    return page + Array.from({ length: st.steps }, (_, i) => {
      const beat = beatLabel(i, st);
      const at = pointAt(starts[i], LABEL_RADIUS);
      return (beat ? `<path d="${tickPath(starts[i], ...TICK_AT)}" stroke-width="4" `
        + `stroke-linecap="round" class="${TICK}"/>`
        : circle(pointAt(starts[i], RADIUS), 2, DOT))
        + (beat ? `<text x="${fix(at.x)}" y="${fix(at.y)}" text-anchor="middle" `
          + `dominant-baseline="central" class="${TEXT_BEAT}">${beat}</text>` : '');
    }).join('');
  }

  /** The polygons, the edited lane's last and strongest. */
  function shapesHtml(st) {
    const order = st.lanes.map((_, lane) => lane).filter((l) => l !== st.focus.lane);
    return [...order, st.focus.lane].map((lane) => {
      const on = starts.slice(0, -1).filter((_, i) => st.cells[lane][i]);
      const edited = lane === st.focus.lane;
      return on.length ? `<path d="${lanePath(on, RADIUS)}" stroke-linejoin="round" `
        + `fill-opacity="${edited ? 0.12 : 0.05}" stroke-width="${edited ? 4 : 2}" `
        + `stroke-opacity="${edited ? 1 : 0.65}" data-ring-shape="${lane}" `
        + `class="${laneTone(lane).fill} ${laneTone(lane).stroke}`
        + `${st.quiet.includes(lane) ? ` ${QUIET}` : ''}"/>` : '';
    }).join('');
  }

  /** The hits of each step, concentric, the edited lane's last and on top, with the halo of a due
   *  step under them. */
  function hitsHtml(st) {
    const outer = hitRadius(st);
    return Array.from({ length: st.steps }, (_, step) => {
      const on = [...st.lanes.keys()].filter((lane) => st.cells[lane][step])
        .sort((a, b) => (a === st.focus.lane) - (b === st.focus.lane));
      if (!on.length) return '';
      const at = pointAt(starts[step], RADIUS);
      const mark = ` data-ring-due="${step}"`;
      const loud = on.find((lane) => !st.quiet.includes(lane)); // only what sounds flashes
      return (loud === undefined ? '' : circle(at, outer * 2,
        `${HALO} ${laneTone(loud).fill}`, mark))
        + stackRadii(on.length, on.length > 1 ? outer * STACK : outer).map((r, i) => {
          const rim = st.cells[on[i]][step].vel >= ACCENT_VEL ? ACCENT_RIM : PLAIN_RIM;
          return circle(at, r, `${laneTone(on[i]).fill} ${rim}`
            + `${st.quiet.includes(on[i]) ? ` ${QUIET}` : on[i] === st.focus.lane ? '' : OTHER}`,
          ` stroke-width="1.5" data-ring-hit="${on[i]}:${step}"`);
        }).join('')
        + (loud === undefined ? '' : circle(at, outer * 0.6, GLOW, mark));
    }).join('');
  }

  /** The edited lane as one row of named cells (the pointer goes to the band). */
  function cellsHtml(st) {
    const { lane, step: at } = st.focus;
    const [a, b] = st.selection.length === 2
      ? [Math.min(...st.selection), Math.max(...st.selection)] : [-1, -2];
    const name = model.nameOf(lane);
    const outer = hitRadius(st) + 4;
    return `<g role="row" aria-label="${esc(name)}">${st.cells[lane].map((cell, step) => {
      const p = pointAt(starts[step], RADIUS);
      return `<g role="gridcell" class="${CELL}" data-lane="${lane}" data-step="${step}" `
        + `tabindex="${step === at ? 0 : -1}" aria-selected="${step >= a && step <= b}" `
        + `aria-label="${esc(cellName(name, step, cell))}">`
        + `${circle(p, outer, 'fill-transparent')}`
        + `${circle(p, outer, CHOSEN, ' stroke-width="1.5"')}`
        + `${circle(p, outer, FOCUS, ' stroke-width="2.5"')}</g>`;
    }).join('')}</g>`;
  }

  /** What the held drag or the proposed even shape would do, before it is written. */
  function preview() {
    const st = model.state();
    const d = model.drag;
    const at = model.previewSteps();
    const lane = d ? d.lane : st.focus.lane;
    const look = laneTone(lane);
    const r = hitRadius(st) + 2;
    const lifted = d && d.move && d.moved
      ? circle(pointAt(starts[d.from], RADIUS), r, 'fill-white dark:fill-gray-800') : '';
    write('preview', !at.length ? '' : lifted
      + (d ? '' : `<path d="${lanePath(at.map((s) => starts[s]), RADIUS)}" stroke-width="2" `
        + `stroke-dasharray="4 4" class="fill-none ${look.stroke}"/>`)
      + at.map((s) => circle(pointAt(starts[s], RADIUS), r, `${look.fill} ${GHOST}`,
        ' stroke-width="1.5"')).join(''));
  }

  let said = ''; // the edited lane, whether the ring is off and the quiet lanes, as last written
  function lanesRow(st) {
    const names = st.lanes.map((_, i) => model.nameOf(i));
    const now = `${st.focus.lane} ${!!st.disabled} ${st.quiet}`;
    const drawn = write('lanes', names.map((name, i) => `<button type="button" class="${LANE} `
      + `${laneTone(i).text}" data-ring-lane="${i}"><span aria-hidden="true" class="h-3 w-3 `
      + `shrink-0 rounded-full group-data-[quiet]:opacity-25 ${laneTone(i).cell}"></span>`
      + `<span>${esc(name)}</span></button>`).join(''));
    if (!drawn && now === said) return;
    said = now;
    lanesEl.querySelectorAll('[data-ring-lane]').forEach((el) => {
      el.setAttribute('aria-pressed', String(Number(el.dataset.ringLane) === st.focus.lane));
      el.disabled = st.disabled;
      const quiet = st.quiet.includes(Number(el.dataset.ringLane));
      el.toggleAttribute('data-quiet', quiet);
      if (quiet) el.setAttribute('aria-description', TEXT.quiet);
      else el.removeAttribute('aria-description');
    });
    grid.setAttribute('aria-disabled', String(!!st.disabled));
  }

  function focusCell() {
    const el = cells[model.focus.step];
    if (el && el.ownerDocument.activeElement !== el) el.focus({ preventScroll: true });
  }

  function render() {
    const st = model.state();
    starts = arcStarts(stepLengths(st.steps, st.grid));
    lanesRow(st);
    write('scale', scaleHtml(st));
    write('shapes', shapesHtml(st));
    const held = ringHasFocus; // rewriting the focused cell fires focusout in some engines
    const hits = write('hits', hitsHtml(st));
    const rows = write('grid', cellsHtml(st));
    preview();
    if (rows) cells = [...grid.querySelectorAll('[role="gridcell"]')];
    if (hits || rows) {
      due = Array.from({ length: st.steps }, (_, i) => [cells[i]].filter(Boolean));
      element.querySelectorAll('[data-ring-due]').forEach((el) => {
        due[Number(el.dataset.ringDue)].push(el);
      });
      lit.length = 0;
      playhead.reset();
    }
    if (rows && held) focusCell();
  }

  // The marks of the step that is due, written only when the step changes.
  const mark = (el, on) => {
    const name = el.dataset.ringDue === undefined ? 'aria-current' : 'data-due';
    if (on) el.setAttribute(name, 'step');
    else el.removeAttribute(name);
  };
  const playhead = createPlayhead((step) => {
    for (const el of lit) mark(el, false);
    lit.length = 0;
    if (step === null || !due[step]) return;
    for (const el of due[step]) {
      mark(el, true);
      lit.push(el);
    }
  });

  const off = [];
  const listen = (el, type, fn, how) => {
    el.addEventListener(type, fn, how);
    off.push(() => el.removeEventListener(type, fn, how));
  };
  if (typeof opts.playPosition === 'function') {
    const motion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(REDUCED) : null;
    // The one SVG transform of the hand, set in place: a frame builds no string and no object.
    const turn = hand.transform ? hand.transform.baseVal.getItem(0) : null;
    let shown = false;
    let span = null; // the clip grid the position is read against, taken at each render
    off.push(model.subscribe(() => { span = null; }));
    off.push(onFrame(() => {
      if (!span) span = model.state();
      const q = opts.playPosition();
      const on = q !== null && q >= 0 && q < span.steps;
      if (on !== shown) {
        shown = on;
        hand.setAttribute('visibility', on ? 'visible' : 'hidden');
      }
      const step = on ? stepAtPosition(q, span.grid) : null;
      if (on && turn) {
        turn.setRotate((motion && motion.matches ? starts[step] : q / span.steps) * 360, 0, 0);
      }
      playhead.tick(step);
    }));
  }

  // The step nearest by angle, from the pointer's place about the ring's centre.
  const stepOf = (e) => {
    const r = surface.getBoundingClientRect();
    return nearestStart(starts, turnOf(e.clientX - r.left - r.width / 2,
      e.clientY - r.top - r.height / 2));
  };
  bindStroke(surface, { model, listen, preview,
    at: (e) => (e.target === band ? { lane: model.focus.lane, step: stepOf(e) } : null),
    over: (e, d) => ({ lane: d.lane, step: unwrap(d.to, stepOf(e), starts.length - 1) }),
    onUp: () => { ringHasFocus = true; } });
  // touch-action does not reach a shape inside an SVG in every engine (Chromium scrolls and
  // cancels the pointer), so a finger that holds a drag also keeps the page still by its moves.
  listen(band, 'touchmove', (e) => { if (model.drag && e.cancelable) e.preventDefault(); },
    { passive: false });
  // The band is no focus target: the press gives the focus to the step's cell instead.
  listen(surface, 'mousedown', (e) => {
    if (e.target !== band) return;
    e.preventDefault();
    focusCell();
  });
  listen(surface, 'keydown', (e) => {
    const chord = chordOf(e);
    if (!chord || !model.key(chord)) return;
    e.preventDefault();
    e.stopPropagation(); // a key the ring handled is not also the page's (Studio's Delete)
    if (chord === 'Shift+F10' || chord === 'ContextMenu') return; // the focus went to the tools
    model.refresh();
    focusCell();
  });
  listen(surface, 'focusin', () => { ringHasFocus = true; });
  listen(surface, 'focusout', (e) => {
    if (!surface.contains(e.relatedTarget)) ringHasFocus = false;
  });
  listen(lanesEl, 'click', (e) => {
    const b = e.target.closest && e.target.closest('[data-ring-lane]');
    if (!b) return;
    model.focusLane(Number(b.dataset.ringLane));
    model.refresh();
  });
  // Never mid-drag: the release renders, so a change from elsewhere moves nothing that is held.
  off.push(model.subscribe(() => { if (!model.drag) render(); }));

  render();
  return {
    element,
    model,
    set(next = {}) {
      model.set(next);
      model.refresh();
    },
    setDisabled(reason) {
      model.set({ disabled: !!reason });
      model.refresh();
    },
    destroy() {
      for (const f of off) f();
      off.length = 0;
      if (own) model.cancel();
      host.innerHTML = '';
    },
  };
}
