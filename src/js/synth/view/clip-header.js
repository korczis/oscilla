// The header of a looped notes clip in the Synth (plan issue W021): its tempo, swing and length,
// each bound to the one owner of the value (the document's transport, the clip's grid, the clip
// and the loop region over it, studio/clip-loop.js). A change is one history entry; a refusal
// is said and the control shows the value that holds. No state of its own.
//
// On a phone the fields are behind one button that says what holds ("120 BPM · 2 takty", and
// the swing when there is one), so
// the ring shows whole; from the md width on they are always there and the button is not.
//
//   clipHeaderHtml() -> markup
//   bindClipHeader(root, { model(), clip(), dispatch(action), say(text, assertive) })
//     -> { sync(), destroy() }     sync() after a store change

import { LOOP_BARS, barsOf, loopLength, tempoAction } from '../../studio/clip-loop.js';
import { SWING_MAX } from '../../studio/notes.js';
import { TEMPO_RANGE } from '../../studio/schema.js';

const INPUT = 'h-11 w-16 rounded-lg border border-solid border-gray-300 bg-gray-50 px-2 text-sm '
  + 'text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 '
  + 'dark:border-gray-600 dark:bg-gray-700 dark:text-white';
const LABEL = 'flex flex-col gap-1 text-xs text-gray-700 dark:text-gray-300';
const GROUP = 'inline-flex items-center rounded-lg';
const PART = 'h-11 min-w-11 border border-solid border-gray-300 bg-white px-3 text-sm '
  + 'font-medium text-gray-900 -ml-px first:ml-0 '
  + 'first:rounded-l-lg last:rounded-r-lg hover:bg-gray-100 focus:z-10 focus:outline-none focus-visible:ring-2 '
  + 'focus-visible:ring-primary-300 aria-pressed:bg-primary-700 aria-pressed:text-white '
  + 'dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700 '
  + 'dark:aria-pressed:bg-primary-600';
const SUMMARY = 'inline-flex h-11 flex-col items-start justify-center leading-tight rounded-lg border border-solid border-gray-300 '
  + 'bg-white px-3 text-sm font-medium text-gray-900 focus:outline-none focus-visible:ring-2 '
  + 'focus-visible:ring-primary-300 aria-expanded:border-primary-600 dark:border-gray-600 '
  + 'dark:bg-gray-800 dark:text-white dark:aria-expanded:border-primary-400 md:hidden';
const TEXT = Object.freeze({ tempo: 'Tempo (BPM)', swing: 'Swing (%)', bars: 'Takty',
  barsLabel: 'Délka smyčky v taktech',
  barsOf: (n) => `${String(Math.round(n * 100) / 100).replace('.', ',')} `
    + `${n === 1 ? 'takt' : n > 1 && n < 5 && Number.isInteger(n) ? 'takty' : 'taktu'}`,
  swingRange: `Swing je číslo od 0 do ${SWING_MAX * 100} %.` });

export function clipHeaderHtml() {
  return '<div class="contents" data-clip-header=""><button type="button" '
    + `class="${SUMMARY}" aria-expanded="false" aria-controls="clip-fields" `
    + 'data-clip-summary=""></button><div id="clip-fields" class="hidden w-full items-end gap-4 '
    + 'md:flex md:w-auto 2xl:flex-col 2xl:items-start" data-clip-fields="">'
    + `<label class="${LABEL}">${TEXT.tempo}<input type="number" inputmode="decimal" `
    + `class="${INPUT}" min="${TEMPO_RANGE[0]}" max="${TEMPO_RANGE[1]}" step="1" `
    + `data-clip-tempo=""/></label>`
    + `<label class="${LABEL}">${TEXT.swing}<input type="number" inputmode="numeric" `
    + `class="${INPUT}" min="0" max="${SWING_MAX * 100}" step="5" data-clip-swing=""/>`
    + '</label>'
    + `<div class="${LABEL}"><span aria-hidden="true">${TEXT.bars}</span><div class="${GROUP}" `
    + `role="group" aria-label="${TEXT.barsLabel}">${LOOP_BARS.map((n) => '<button type="button" '
      + `class="${PART}" data-clip-bars="${n}">${n}</button>`).join('')}</div></div></div></div>`;
}

export function bindClipHeader(root, { model, clip, dispatch, say }) {
  const tempo = root.querySelector('[data-clip-tempo]');
  const swing = root.querySelector('[data-clip-swing]');
  const summary = root.querySelector('[data-clip-summary]');
  const fields = root.querySelector('[data-clip-fields]');
  const bars = [...root.querySelectorAll('[data-clip-bars]')];

  function sync() {
    const c = clip();
    if (!c) return;
    const grid = c.payload.grid;
    tempo.value = String(model().transport.tempo);
    swing.value = String(Math.round(((grid && grid.swing) || 0) * 100));
    const now = barsOf(model(), c);
    summary.innerHTML = `<span>${tempo.value} BPM · ${TEXT.barsOf(now)}</span>`
      + (Number(swing.value) ? `<span class="text-xs">${TEXT.swing}: ${swing.value}</span>` : '');
    for (const b of bars) {
      b.setAttribute('aria-pressed', String(Math.abs(Number(b.dataset.clipBars) - now) < 1e-6));
    }
  }
  /** Commits a result of clip-loop.js, or says why not; the controls then show what holds. */
  function commit(r) {
    const done = r.refused ? { ok: false, reason: r.refused } : r.action ? dispatch(r.action)
      : { ok: true };
    if (!done.ok && done.reason) say(done.reason, true);
    sync();
  }
  const onChange = (e) => {
    const c = clip();
    if (!c) return;
    const v = e.target.value === '' ? NaN : Number(e.target.value);
    if (e.target === tempo) commit(tempoAction(model(), c, v));
    else if (e.target === swing) {
      commit(v >= 0 && v <= SWING_MAX * 100 ? { action: { type: 'NOTES_GRID_SET', clipId: c.id,
        grid: { swing: v / 100 }, mode: 'keep' } } : { refused: TEXT.swingRange });
    }
  };
  const onClick = (e) => {
    if (e.target.closest('[data-clip-summary]')) {
      const open = summary.getAttribute('aria-expanded') !== 'true';
      summary.setAttribute('aria-expanded', String(open));
      fields.classList.toggle('hidden', !open);
      fields.classList.toggle('flex', open);
      return;
    }
    const b = e.target.closest('[data-clip-bars]');
    const c = clip();
    if (b && c) commit(loopLength(model(), c, Number(b.dataset.clipBars)));
  };
  root.addEventListener('change', onChange);
  root.addEventListener('click', onClick);
  sync();
  return {
    sync,
    destroy() {
      root.removeEventListener('change', onChange);
      root.removeEventListener('click', onClick);
    },
  };
}
