// The step-grid kind's view (plan issue W008, ADR 0086; declared in
// src/js/ui/catalog/kinds/step-grid.js): lanes of 44 px steps over one notes clip, or one lane
// of a list parameter, drawn from step-grid-model.js. role=grid; a row per lane with its name
// as the rowheader (above the steps at a phone's eight, beside them at sixteen); a gridcell per
// step named "Kopák, krok 5, zapnuto", aria-selected on the selected range and aria-current=step
// on the playing step; one roving tab stop. A lane has its colour (step-lanes.js), an accented
// step a dot in it, and each beat its bar.beat label. The keys are the declaration's (chordOf,
// the model's key map); Space is never taken. A pointer or touch drag from a hit moves it and
// from an empty step paints, in one action (step-gesture.js); a value lane's step takes its
// value from the vertical position. The focused step's detail row is step-tools.js, and the
// menu keys move the focus there.
//
// The playing step comes from opts.playStep() (the owner reads transport.playhead() through
// studio/note-player.js notesSteps) through one frame-loop subscriber that writes the DOM only
// when the step index changes. Selection and page belong to the owner (onView, then set); the
// view keeps focus, the drag preview and the open detail row only. No store, no audio, no timer.
//
//   mountStepGrid(host, { label, playStep, ...createStepGrid options })   alone, or
//   mountStepGrid(host, { label, playStep, model })   a view of a shared controller
//     -> { element, set(next), setDisabled(reason | null), destroy(), model }

import { onFrame } from '../../charts/frame-loop.js';
import { ACCENT_VEL, PAGE_STEPS, cellName, chordOf, createPlayhead, createStepGrid, listOffValue,
  pageStepsFor } from './step-grid-model.js';
import { bindStroke, onLost } from './step-gesture.js';
import { beatLabel, laneTone } from './step-lanes.js';
import { PAGE_BUTTON, mountStepTools } from './step-tools.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// Classes are literal strings (Tailwind's content scan reads them; rule 3 of W001).
// No card of its own: the consumer's panel (the Studio Inspector, a Pro card) frames it, and
// its whole width goes to the steps.
const CARD = 'flex flex-col';
const GRID_NARROW = 'flex flex-col gap-3 touch-pan-y select-none';
const GRID_WIDE = 'flex flex-col gap-2 touch-pan-y select-none';
const GRID_VALUE = 'flex flex-col gap-2 touch-none select-none';
const ROW_NARROW = 'flex flex-col gap-1';
const ROW_WIDE = 'flex items-center gap-2';
// Two lines beside the steps: a name is never cut, two of a kind (the hi-hats) stay apart.
const HEAD = 'line-clamp-2 w-20 shrink-0 text-xs font-medium leading-tight';
const HEAD_NARROW = 'truncate px-1 text-sm font-medium';
const HEAD_LIST = 'text-gray-900 dark:text-white';
const STEPS = 'flex';
const CELL = 'relative -ml-px h-11 w-11 shrink-0 border border-solid border-gray-300 first:ml-0 '
  + 'focus:z-10 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-500 '
  + 'aria-[current=step]:z-10 aria-[current=step]:outline aria-[current=step]:outline-2 '
  + 'aria-[current=step]:outline-yellow-400 aria-selected:ring-2 aria-selected:ring-inset '
  + 'aria-selected:ring-primary-300 dark:border-gray-600';
const CELL_OFF = 'bg-gray-50 dark:bg-gray-700';
// What a gesture or a proposed shape would do, before it is written.
const CELL_PREVIEW = 'ring-2 ring-inset ring-gray-900 dark:ring-white';
const CELL_QUIET = 'opacity-40'; // a lane that waits for its part of the build-up (W022)
const CELL_LIFTED = 'opacity-40';
const CELL_BEAT = 'bg-gray-100 dark:bg-gray-800';
const OFF_GRID = 'ml-2 rounded bg-yellow-50 px-1.5 py-0.5 text-xs font-medium text-yellow-800';
// K019: a list step is drawn as a bar, the value's share of the parameter's range; on a range
// that spans 0 (the bipolar Step Modulator) it grows up or down from the middle. Heights are
// literal classes in tenths (no inline style), so the Pro ratchet stays flat.
const BAR = 'pointer-events-none absolute inset-x-1 rounded-sm bg-primary-600 dark:bg-primary-400';
const BAR_FULL = ['h-0', 'h-[10%]', 'h-[20%]', 'h-[30%]', 'h-[40%]', 'h-[50%]', 'h-[60%]',
  'h-[70%]', 'h-[80%]', 'h-[90%]', 'h-full'];
const BAR_HALF = ['h-0', 'h-[5%]', 'h-[10%]', 'h-[15%]', 'h-[20%]', 'h-[25%]', 'h-[30%]',
  'h-[35%]', 'h-[40%]', 'h-[45%]', 'h-1/2'];

/** A list step's bar: { dir: 'up' | 'down' | 'bottom', tenths 0..10 } (K019). */
export function stepBar(param, v) {
  const tenths = (f) => Math.max(0, Math.min(10, Math.round(f * 10)));
  if (!param || !Number.isFinite(v)) return { dir: 'bottom', tenths: 0 };
  if (param.min < 0 && param.max > 0) {
    return v >= 0 ? { dir: 'up', tenths: tenths(v / param.max) }
      : { dir: 'down', tenths: tenths(v / param.min) };
  }
  const span = param.max - param.min;
  return { dir: 'bottom', tenths: tenths(span > 0 ? (v - param.min) / span : 0) };
}

function barHtml(param, v) {
  const { dir, tenths } = stepBar(param, v);
  const at = dir === 'up' ? 'bottom-1/2' : dir === 'down' ? 'top-1/2' : 'bottom-0';
  const h = (dir === 'bottom' ? BAR_FULL : BAR_HALF)[tenths];
  return `<span aria-hidden="true" data-step-bar="${dir}:${tenths}" class="${BAR} ${at} ${h}">`
    + '</span>';
}
const PAGER = 'mt-2 flex items-center gap-2 whitespace-nowrap text-sm text-gray-700 '
  + 'dark:text-gray-300';
const BEATS_NARROW = 'flex h-5 text-xs text-gray-600 dark:text-gray-400';
const BEATS_WIDE = 'flex h-5 pl-[5.5rem] text-xs text-gray-600 dark:text-gray-400';
const BEAT = '-ml-px w-11 shrink-0 whitespace-nowrap pl-1 first:ml-0';
// An accent is a rim inside the hit, as the ring draws it (step-ring.js).
const ACCENT_RIM = '<span aria-hidden="true" class="pointer-events-none absolute inset-1 rounded '
  + 'border-2 border-solid border-gray-900 dark:border-white"></span>';
const TEXT = Object.freeze({
  prev: 'Předchozí stránka', next: 'Další stránka', page: (p, n) => `Stránka ${p} z ${n}`,
  offGrid: (n) => `mimo mřížku: ${n}`,
});

export function mountStepGrid(host, opts) {
  const list = opts.mode === 'param-list';
  let gridHasFocus = false;
  // The owner keeps selection and page (rule 2). Without one, the mount applies them itself,
  // as an owner would, so a standalone grid still pages and selects.
  const owner = { onView: opts.onView || ((v) => {
    if (v.selection || v.page != null) model.set(v);
  }) };
  const live = { el: null };
  let tools = null;
  // Without a pageSteps of the consumer's, the grid fits its pages to the width it is given
  // (pageStepsFor), measured once it is laid out and again when that width changes.
  const autoFit = opts.pageSteps == null;
  // A controller given (step-editor.js) is shared with other views, which hold the detail row
  // and the live region; without one the grid is alone and holds both.
  const shared = opts.model || null;
  const model = shared || createStepGrid({ ...opts, pageSteps: autoFit ? PAGE_STEPS.panel
    : opts.pageSteps, onView: (v) => {
    owner.onView(v);
    if (v.menu && tools) tools.focus();
  }, say: (s) => { if (live.el) live.el.textContent = s; } });
  if (opts.selection || opts.page != null) {
    model.set({ selection: opts.selection || [], page: opts.page ?? 0 });
  }
  let cellEls = [];
  const lit = []; // the playing step's cells, one per lane; reused, never reallocated per frame

  host.innerHTML = `<div class="${CARD}" data-step-grid="${list ? 'param-list' : 'notes'}">`
    + '<div aria-hidden="true" data-step-beats=""></div>'
    + `<div role="grid" aria-label="${esc(opts.label || '')}" data-step-grid-surface="" `
    + `class="${list ? GRID_VALUE : GRID_WIDE}"></div>`
    + `<div class="${PAGER}"><button type="button" class="${PAGE_BUTTON}" data-step-page="-1" `
    + `aria-label="${esc(TEXT.prev)}"><span aria-hidden="true">‹</span></button>`
    + '<span data-step-page-label=""></span>'
    + `<button type="button" class="${PAGE_BUTTON}" data-step-page="1" `
    + `aria-label="${esc(TEXT.next)}"><span aria-hidden="true">›</span></button></div>`
    + (shared ? '' : `${list ? '' : '<div data-step-tools-host=""></div>'}`
      + '<p class="sr-only" aria-live="polite" data-step-live=""></p>')
    + '</div>';
  const element = host.firstElementChild;
  const surface = element.querySelector('[data-step-grid-surface]');
  const beats = element.querySelector('[data-step-beats]');
  const pageLabel = element.querySelector('[data-step-page-label]');
  if (!shared) live.el = element.querySelector('[data-step-live]');

  const nameOf = (lane) => model.nameOf(lane);
  const valueOf = (st, lane, step) => (list ? st.values[step] : st.cells[lane][step]);
  const isOn = (st, lane, step) => (list ? st.values[step] !== listOffValue(opts.param)
    : !!st.cells[lane][step]);

  /** The page size the laid-out width holds, or null when it is unknown or unchanged. */
  function fitted() {
    if (!autoFit || !surface.clientWidth) return null;
    const ps = pageStepsFor(surface.clientWidth);
    return ps === model.state().pageSteps ? null : ps;
  }

  function render() {
    // Read before the cells are replaced: their removal may already move the focus away.
    const doc = element.ownerDocument;
    const held = gridHasFocus || (doc && surface.contains(doc.activeElement));
    const ps = fitted();
    const repaged = ps === null ? null : Math.floor(model.focus.step / ps);
    if (ps !== null) model.set({ pageSteps: ps, page: repaged });
    const st = model.state();
    const { disabled } = st;
    const wide = st.pageSteps >= 16;
    surface.className = list ? GRID_VALUE : wide ? GRID_WIDE : GRID_NARROW;
    const from = st.page * st.pageSteps;
    const to = Math.min(st.steps, from + st.pageSteps);
    const [a, b] = st.selection.length === 2
      ? [Math.min(...st.selection), Math.max(...st.selection)] : [-1, -2];
    // One tab stop: the focused step, or the page's first one while the focus is on another page.
    const stop = st.focus.step >= from && st.focus.step < to ? st.focus.step : from;
    const shape = st.proposal === null ? [] : model.previewSteps();
    cellEls = st.lanes.map(() => []);
    if (!list) {
      beats.className = wide ? BEATS_WIDE : BEATS_NARROW;
      beats.innerHTML = Array.from({ length: to - from }, (_, i) => `<span class="${BEAT}">`
        + `${beatLabel(from + i, st) || ''}</span>`).join('');
    }
    surface.innerHTML = st.lanes.map((_, lane) => {
      const off = list ? 0 : st.offGrid.filter((o) => o.lane === lane).length;
      const look = laneTone(lane);
      const head = `<div role="rowheader" class="${wide ? HEAD : HEAD_NARROW} `
        + `${list ? HEAD_LIST : look.text}">`
        + `${esc(nameOf(lane))}${off ? `<span class="${OFF_GRID}" data-step-offgrid="${off}">`
          + `${esc(TEXT.offGrid(off))}</span>` : ''}</div>`;
      const cells = [];
      for (let step = from; step < to; step += 1) {
        const v = valueOf(st, lane, step);
        const on = isOn(st, lane, step);
        // A list step's value is its bar (K019), so its cell keeps the beat tone under it.
        const tone = !on || list ? (step % 4 === 0 ? CELL_BEAT : CELL_OFF)
          : look.cell;
        const focused = st.focus.lane === lane && stop === step;
        const proposed = lane === st.focus.lane && shape.includes(step);
        cells.push(`<div role="gridcell" class="${CELL} ${tone}${proposed ? ` ${CELL_PREVIEW}`
          : ''}${on && st.quiet.includes(lane) ? ` ${CELL_QUIET}` : ''}" data-lane="${lane}" `
          + `data-step="${step}" tabindex="${focused ? 0 : -1}" aria-selected="${lane
            === st.focus.lane && step >= a && step <= b}" aria-label="${esc(cellName(nameOf(lane),
            step, list ? v : on && v, list ? 'param-list' : 'notes', on))}">${list
            ? barHtml(opts.param, v) : on && v.vel >= ACCENT_VEL ? ACCENT_RIM : ''}</div>`);
      }
      return `<div role="row" class="${wide ? ROW_WIDE : ROW_NARROW}">${head}`
        + `<div class="${STEPS}">${cells.join('')}</div></div>`;
    }).join('');
    surface.querySelectorAll('[role="gridcell"]').forEach((el) => {
      cellEls[Number(el.dataset.lane)][Number(el.dataset.step)] = el;
    });
    pageLabel.textContent = TEXT.page(st.page + 1, st.pages);
    element.querySelector('[data-step-page="-1"]').disabled = !!disabled || st.page === 0;
    element.querySelector('[data-step-page="1"]').disabled = !!disabled
      || st.page >= st.pages - 1;
    surface.setAttribute('aria-disabled', disabled ? 'true' : 'false');
    lit.length = 0; // the cells were replaced: none of them is lit
    playhead.reset();
    if (held) {
      gridHasFocus = true;
      focusCell();
    }
    if (repaged !== null) owner.onView({ page: repaged }); // the owner keeps the page
  }

  function focusCell() {
    const f = model.focus;
    const el = cellEls[f.lane] && cellEls[f.lane][f.step];
    if (el && el.ownerDocument.activeElement !== el) el.focus();
  }

  /** The held drag over the cells that are there: nothing is rendered under the pointer. */
  function preview() {
    const d = model.drag;
    const at = model.previewSteps();
    (cellEls[d.lane] || []).forEach((el, step) => {
      if (!el) return;
      for (const c of CELL_PREVIEW.split(' ')) el.classList.toggle(c, at.includes(step));
      el.classList.toggle(CELL_LIFTED, d.move && d.moved && step === d.from);
    });
  }

  // The playing step: one frame-loop subscriber, a DOM write only when the index changes.
  const playhead = createPlayhead((step) => {
    for (const el of lit) el.removeAttribute('aria-current');
    lit.length = 0;
    if (step === null) return;
    // The playing step on another page: the owner shows that page (it keeps the page), unless
    // the user is on the grid (a drag held, or the keyboard focus in it: their paging wins);
    // the render lights the step on the next frame.
    const follow = model.drag || gridHasFocus ? null : model.followPage(step);
    if (follow !== null) {
      owner.onView({ page: follow });
      return;
    }
    for (const row of cellEls) {
      const el = row[step];
      if (el) {
        el.setAttribute('aria-current', 'step');
        lit.push(el);
      }
    }
  });
  const off = [];
  if (autoFit && typeof ResizeObserver === 'function') {
    // The re-fit runs on the next frame of the one frame loop, once, never inside the
    // observer's own delivery: a render there resizes what it observes (WebKit reports
    // "ResizeObserver loop completed with undelivered notifications" when the Synth's strip
    // first lays out, K221).
    let refit = null;
    const ro = new ResizeObserver(() => {
      if (refit) return;
      refit = onFrame(() => {
        refit();
        refit = null;
        // Never mid-drag (a held note drag or value drag): the release renders.
        if (fitted() !== null && !model.drag && !valueDrag) render();
      });
    });
    ro.observe(element);
    off.push(() => {
      ro.disconnect();
      if (refit) refit();
    });
  }
  if (typeof opts.playStep === 'function') {
    off.push(onFrame(() => playhead.tick(opts.playStep())));
  }

  const cellAt = (e) => {
    const doc = element.ownerDocument;
    const el = doc.elementFromPoint ? doc.elementFromPoint(e.clientX, e.clientY) : e.target;
    const c = el && el.closest ? el.closest('[role="gridcell"]') : null;
    return c && surface.contains(c) ? c : null;
  };
  // A value lane's vertical drag: { lane, step, rect, f }. rect is the cell's box at pointerdown,
  // kept so that a cell a render replaced mid-drag (a detached cell measures 0 high) never turns
  // the release into 0, the range's minimum (R2-K221-8: -1, full negative modulation).
  let valueDrag = null;
  const fractionAt = (r, e, keep) => (r && r.height > 0
    ? 1 - (e.clientY - r.top) / r.height : keep);
  /** The live box of the dragged cell, re-resolved by lane and step, else the one at the start. */
  const dragRect = (v) => {
    const el = (cellEls[v.lane] || [])[v.step];
    const r = el && el.isConnected !== false ? el.getBoundingClientRect() : null;
    return r && r.height > 0 ? r : v.rect;
  };
  const listen = (el, type, fn) => {
    el.addEventListener(type, fn);
    off.push(() => el.removeEventListener(type, fn));
  };

  listen(surface, 'keydown', (e) => {
    const chord = chordOf(e);
    if (!chord || !model.key(chord)) return;
    e.preventDefault();
    e.stopPropagation(); // a key the grid handled is not also the page's (Studio's Delete)
    if (chord === 'Shift+F10' || chord === 'ContextMenu') return; // the focus went to the tools
    model.refresh();
    focusCell();
  });
  const stepAt = (c) => (c ? { lane: Number(c.dataset.lane), step: Number(c.dataset.step) }
    : null);
  const cellOf = (e) => (e.target.closest ? e.target.closest('[role="gridcell"]') : null);
  listen(surface, 'focusin', (e) => {
    gridHasFocus = true;
    // The tab stop of a page the focus is not on: the focus comes to it, so a key never edits a
    // step that is not shown.
    const at = stepAt(cellOf(e));
    if (at && at.step !== model.focus.step) model.focusTo(at.lane, at.step);
  });
  listen(surface, 'focusout', (e) => {
    if (!surface.contains(e.relatedTarget)) gridHasFocus = false;
  });
  if (list) {
    listen(surface, 'pointerdown', (e) => {
      const c = cellOf(e);
      if (!c || model.state().disabled || e.button > 0) return;
      const { lane, step } = stepAt(c);
      gridHasFocus = true;
      if (e.shiftKey) {
        model.down(lane, step, { shift: true });
        model.refresh();
        return;
      }
      // A value lane drags vertically: the pointer is captured, the value follows it and is
      // committed once at pointerup, one action per gesture (W008; review of 7521fc69).
      const r = c.getBoundingClientRect();
      valueDrag = { lane, step, rect: { top: r.top, height: r.height },
        f: fractionAt(r, e, 0) };
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the browser no longer tracks: the value is taken where it was let go.
      }
      c.classList.add('ring-2');
    });
    listen(surface, 'pointermove', (e) => {
      if (valueDrag) valueDrag.f = fractionAt(dragRect(valueDrag), e, valueDrag.f);
    });
    listen(surface, 'pointerup', (e) => {
      if (!valueDrag) return;
      const v = valueDrag;
      valueDrag = null;
      if (e && Number.isFinite(e.clientY)) v.f = fractionAt(dragRect(v), e, v.f);
      model.valueAt(v.lane, v.step, v.f);
      model.refresh();
    });
    const drop = () => {
      if (!valueDrag) return;
      valueDrag = null;
      model.refresh();
    };
    listen(surface, 'pointercancel', drop);
    onLost(surface, listen, drop);
  } else {
    bindStroke(surface, { model, listen, preview, at: (e) => stepAt(cellOf(e)),
      over: (e) => stepAt(cellAt(e)), onUp: () => { gridHasFocus = true; } });
  }
  listen(element, 'click', (e) => {
    const pager = e.target.closest && e.target.closest('[data-step-page]');
    if (pager) {
      model.key(pager.dataset.stepPage === '1' ? ']' : '[');
      model.refresh();
    }
  });
  // Never mid-drag: replacing the cells under a held pointer loses the gesture in WebKit; the
  // release renders.
  off.push(model.subscribe(() => { if (!model.drag && !valueDrag) render(); }));

  render();
  if (!shared && !list) {
    tools = mountStepTools(element.querySelector('[data-step-tools-host]'), { model });
    off.push(tools.destroy);
  }
  return {
    element,
    model,
    set(next = {}) {
      if (next.onView) owner.onView = next.onView;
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
      host.innerHTML = '';
    },
  };
}

