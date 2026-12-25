// The one detail row of the step views (step-grid.js, step-ring.js), over their controller
// (step-grid-model.js): the focused hit's accent, slide, ratchet and probability and its move by
// one step, then the focused lane's rotation, its even spread and its clearing. Every drag of the views has a
// single tap here (WCAG 2.2, 2.5.7). The spread is chosen first, its shape shown in the views
// (controller propose), and written only by its button. No bare letter key, no store.
//
//   mountStepTools(host, { model }) -> { element, focus(), destroy() }
//     focus()   moves the focus to the first control that is on (the step menu keys)

import { ACCENT_VEL, cellName } from './step-grid-model.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// The Pro secondary button of the Studio's preset menu (node-preset-menu.js), 44 px tall.
export const BUTTON = 'inline-flex h-11 items-center gap-1 rounded-lg border border-solid '
  + 'border-gray-300 bg-white px-3 text-sm font-medium text-gray-900 hover:bg-gray-100 '
  + 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 disabled:opacity-50 '
  + 'aria-pressed:border-primary-600 aria-pressed:text-primary-700 '
  + 'dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700 '
  + 'dark:aria-pressed:border-primary-400 dark:aria-pressed:text-primary-300';
// A 44 px square button: the same Pro secondary button, its name in aria-label.
export const PAGE_BUTTON = `${BUTTON} w-11 justify-center`;
const SELECT = 'h-11 w-20 rounded-lg border border-solid border-gray-300 bg-gray-50 px-2 text-sm '
  + 'text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 '
  + 'dark:border-gray-600 dark:bg-gray-700 dark:text-white';
const GROUP = 'mt-2 flex flex-wrap items-center gap-2';
const LABEL = 'flex items-center gap-1 text-sm text-gray-900 dark:text-white';
const HELP = 'mt-2 text-sm text-gray-700 dark:text-gray-300';
const TITLE = 'w-full text-sm text-gray-700 dark:text-gray-300';
const TEXT = Object.freeze({
  accent: 'Přízvuk', slide: 'Slide', ratchet: 'Ratchet', probability: 'Pravděpodobnost',
  detail: (name) => `Zaměřený krok: ${name}`, lane: (name) => `Řada: ${name}`,
  earlier: 'Posunout úder o krok dřív', later: 'Posunout úder o krok později',
  back: 'Otočit řadu o krok zpět', forth: 'Otočit řadu o krok vpřed',
  even: 'Rovnoměrně úderů', apply: 'Rozložit', clear: 'Vymazat řadu',
  help: 'Ťuknutí krok přepne. Tah od úderu jej přesune, tah od prázdného kroku maluje.',
});
const PROBABILITIES = [1, 0.75, 0.5, 0.25];

const icon = (hook, label, sign) => `<button type="button" class="${PAGE_BUTTON}" ${hook} `
  + `aria-label="${esc(label)}" title="${esc(label)}"><span aria-hidden="true">${sign}</span>`
  + '</button>';
const options = (list) => list.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');

let mounted = 0;

export function mountStepTools(host, { model }) {
  const uid = `step-tools-${(mounted += 1)}`;
  host.innerHTML = `<div data-step-tools=""><div class="${GROUP}" role="group" data-step-detail="" `
    + `aria-labelledby="${uid}-dl"><span id="${uid}-dl" class="${TITLE}"></span>`
    + `<button type="button" class="${BUTTON}" aria-pressed="false" data-step-menu="accent">`
    + `${esc(TEXT.accent)}</button>`
    + `<button type="button" class="${BUTTON}" aria-pressed="false" data-step-menu="slide">`
    + `${esc(TEXT.slide)}</button>`
    + `${icon('data-step-nudge="-1"', TEXT.earlier, '←')}`
    + `${icon('data-step-nudge="1"', TEXT.later, '→')}`
    + `<label class="${LABEL}">${esc(TEXT.ratchet)} <select class="${SELECT}" `
    + `data-step-menu="ratchet">${options([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, n]))}`
    + '</select></label>'
    + `<label class="${LABEL}">${esc(TEXT.probability)} <select class="${SELECT}" `
    + `data-step-menu="probability">${options(PROBABILITIES
      .map((p) => [p, `${Math.round(p * 100)} %`]))}</select></label></div>`
    + `<div class="${GROUP}" role="group" data-step-lane-tools="" aria-labelledby="${uid}-ll">`
    + `<span id="${uid}-ll" class="${TITLE}"></span>`
    + `${icon('data-step-rotate="-1"', TEXT.back, '↺')}`
    + `${icon('data-step-rotate="1"', TEXT.forth, '↻')}`
    + `<label class="${LABEL}">${esc(TEXT.even)} <select class="${SELECT}" data-step-even="">`
    + '</select></label>'
    + `<button type="button" class="${BUTTON}" data-step-spread="">${esc(TEXT.apply)}</button>`
    + `<button type="button" class="${BUTTON}" data-step-clear="">${esc(TEXT.clear)}</button>`
    + `</div><p class="${HELP}" data-step-help="">${esc(TEXT.help)}</p></div>`;
  const element = host.firstElementChild;
  const get = (sel) => element.querySelector(sel);
  const detail = get('[data-step-detail]');
  const even = get('[data-step-even]');
  let counts = -1; // the steps the spread's options were written for

  function render() {
    if (model.drag) return;
    const st = model.state();
    const { lane, step } = st.focus;
    const cell = st.cells[lane][step];
    const off = !cell || st.disabled;
    const name = model.nameOf(lane);
    get(`#${uid}-dl`).textContent = TEXT.detail(cellName(name, step, cell));
    get(`#${uid}-ll`).textContent = TEXT.lane(name);
    const set = (sel, fn) => {
      const el = get(sel);
      el.disabled = off;
      fn(el);
    };
    set('[data-step-menu="accent"]', (el) => el.setAttribute('aria-pressed',
      String(!!cell && cell.vel >= ACCENT_VEL)));
    set('[data-step-menu="slide"]', (el) => el.setAttribute('aria-pressed',
      String(!!cell && !!cell.slide)));
    set('[data-step-menu="ratchet"]', (el) => { el.value = String((cell && cell.r) || 1); });
    set('[data-step-menu="probability"]', (el) => { el.value = String((cell && cell.p) || 1); });
    set('[data-step-nudge="-1"]', (el) => { el.disabled = off || step === 0; });
    set('[data-step-nudge="1"]', (el) => { el.disabled = off || step === st.steps - 1; });
    if (counts !== st.steps) {
      counts = st.steps;
      even.innerHTML = options([['', '–'], ...Array.from({ length: counts },
        (_, i) => [i + 1, i + 1])]);
    }
    even.disabled = st.disabled;
    even.value = st.proposal === null ? '' : String(st.proposal);
    get('[data-step-spread]').disabled = st.disabled || st.proposal === null;
    get('[data-step-clear]').disabled = st.disabled || !(st.cells[lane].some(Boolean)
      || st.offGrid.some((n) => n.lane === lane));
    for (const by of ['-1', '1']) get(`[data-step-rotate="${by}"]`).disabled = st.disabled;
  }

  const onClick = (e) => {
    const b = e.target.closest && e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.stepMenu) model.menu(d.stepMenu);
    else if (d.stepNudge) model.nudge(Number(d.stepNudge));
    else if (d.stepRotate) model.rotate(Number(d.stepRotate));
    else if ('stepSpread' in d) {
      model.spread(model.state().proposal);
      even.focus(); // the button is off again: the focus stays in the row
    } else if ('stepClear' in d) {
      if (model.clearLane()) even.focus(); // this button is off now, as above
    } else return;
    model.refresh();
  };
  const onChange = (e) => {
    if (e.target === even) model.propose(even.value === '' ? null : Number(even.value));
    else if (e.target.dataset && e.target.dataset.stepMenu) {
      model.menu(e.target.dataset.stepMenu, Number(e.target.value));
    } else return;
    model.refresh();
  };
  element.addEventListener('click', onClick);
  element.addEventListener('change', onChange);
  const off = model.subscribe(render);
  render();
  return {
    element,
    focus() {
      const first = detail.querySelector('button:enabled, select:enabled');
      if (first) first.focus();
    },
    destroy() {
      off();
      element.removeEventListener('click', onClick);
      element.removeEventListener('change', onChange);
      host.innerHTML = '';
    },
  };
}
