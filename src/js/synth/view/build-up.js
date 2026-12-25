// The build-up of the Drums tab's loop (plan issue W022, ADR 0086): the view over
// studio/build-up.js. A row of parts, each a set of lanes for a number of loops; the chosen part
// is edited under the row (its lanes, its loops, its place, copy, remove), each edit one history
// entry of the document. "Hrát postupně" plays the loop by the parts: the transport gets a filter
// over its loop passes, so the lanes that wait stay in the clip and are drawn faint. A part starts
// by a tap or Enter: at the next loop while it plays, at Play while it is stopped. The last part
// goes on until Stop. "Udělat z toho skladbu" writes the parts as clips on the Studio timeline.
//
// The parts that play are read from the transport's playhead: tick() is called by the tab's one
// frame-loop subscriber and does nothing until the loop pass changes.
//
//   buildUpHtml() -> markup
//   bindBuildUp(root, { model(), clip(), lanes() -> [{ note, name, tone }] every row,
//     state (buildUpState(), the page's part, kept over a redraw of the card),
//     dispatch(action), say(text, assertive), transport() (may set audio up: on a press only),
//     liveTransport() (never), playhead(), onQuiet(notes), openStudio(clipId) })
//     -> { sync(), tick(playhead), wholeLoop(),
//        destroy(keep) }   keep: the card is drawn again, so the build-up goes on
//     wholeLoop(): the page went elsewhere: nothing stops, and the whole loop sounds, as the app
//     shows it everywhere else
//     sync() after a store change. Whether it is on is the transport's answer (its `auditioned`
//     clip): a clip that is gone, another project or a redraw leaves no filter behind

import { chordOf } from '../../ui/kinds/step-grid-model.js';
import { BUILD_UP_LIMITS } from '../../studio/metadata.js';
import { changeOf, compose, createRun, hears, partEdit, partsOf, songOf }
  from '../../studio/build-up.js';
import { barsOf, beatsPerBar, loopIsClip, loopToClip } from '../../studio/clip-loop.js';
import { effectiveTarget } from '../../studio/timeline.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const BUTTON = 'inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-lg border '
  + 'border-solid border-gray-300 bg-white px-3 text-sm font-medium text-gray-900 '
  + 'hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 '
  + 'disabled:opacity-50 aria-pressed:border-gray-900 aria-pressed:bg-gray-100 '
  + 'dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700 '
  + 'dark:aria-pressed:border-white dark:aria-pressed:bg-gray-700';
const SWITCH = 'inline-flex h-11 items-center rounded-lg border border-solid border-gray-300 '
  + 'bg-white px-4 text-sm font-medium text-gray-900 hover:bg-gray-100 focus:outline-none '
  + 'focus-visible:ring-2 focus-visible:ring-primary-300 disabled:opacity-50 '
  + 'aria-checked:border-primary-600 aria-checked:bg-primary-600 aria-checked:text-white '
  + 'dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700 '
  + 'dark:aria-checked:bg-primary-600';
// The part that plays has the grid's yellow outline, the chosen one an ink border, the queued
// one a dashed border; each is also said (aria-current, aria-pressed, the word "další").
const PART = 'flex min-h-11 min-w-20 max-w-full flex-col items-start justify-center gap-1 '
  + 'rounded-lg border-2 border-solid border-gray-300 bg-white px-3 py-2 text-left text-xs '
  + 'font-medium text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 '
  + 'focus-visible:ring-primary-300 aria-pressed:border-gray-900 aria-[current=step]:outline '
  + 'aria-[current=step]:outline-4 aria-[current=step]:outline-yellow-400 '
  + 'data-[queued]:border-dashed data-[queued]:border-primary-600 dark:border-gray-600 '
  + 'dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700 dark:aria-pressed:border-white '
  + 'dark:data-[queued]:border-primary-400';
const TITLE = 'mt-3 text-xs font-bold tracking-widest text-gray-900 dark:text-white';
const ROW = 'mt-2 flex flex-wrap items-center gap-2';
const BAR = 'mb-1 flex flex-wrap items-center gap-2'; // one line under the ring
const COUNT = 'text-sm text-gray-700 dark:text-gray-300';
const PARTS = 'mb-2 mt-2 flex flex-wrap items-center gap-2 empty:hidden';
const NOTE = 'mt-2 text-sm text-gray-700 dark:text-gray-300';

export const BUILD_UP_VIEW_TEXT = Object.freeze({
  title: 'Gradace', on: 'Hrát postupně', restart: 'Od začátku', parts: 'Části gradace',
  edit: 'Upravit části',
  count: (n) => `${n} ${n === 1 ? 'část' : n < 5 ? 'části' : 'částí'}`,
  part: (n) => `Část ${n}`, lanes: (n) => `Řady, které hrají v části ${n}`,
  loops: (n) => `${n}×`, loopsLabel: 'Opakování smyčky', fewer: 'Méně opakování',
  more: 'Více opakování', earlier: 'Posunout dřív', later: 'Posunout později',
  copy: 'Kopírovat', remove: 'Smazat část', add: 'Přidat část', reset: 'Obnovit podle řad',
  playing: (pass, n) => `hraje ${pass}/${n}`, last: 'hraje', queued: 'další',
  queuedSay: (n) => `Část ${n} začne v dalším opakování smyčky.`,
  cued: (n) => `Přehrávání začne částí ${n}.`,
  empty: 'Gradace skládá řady, které mají aspoň jeden úder; smyčka zatím žádný nemá.',
  elsewhere: 'Smyčka Studia teď není na tomto klipu, gradace proto nehraje.',
  back: 'Vrátit smyčku na klip', song: 'Udělat z toho skladbu',
  exportNote: 'Export zvuku i MIDI obsahuje celou smyčku. Gradaci v něm uslyšíte, až z ní '
    + 'uděláte skladbu.',
  made: (bar, looped) => `Skladba je na časové ose Studia: stopa Gradace, od taktu ${bar}.`
    + (looped ? ' Smyčka Studia ji hraje.' : '')
    + (bar > 1 ? ' Co bylo na ose před ní, zůstalo a je i v exportu zvuku.' : ''),
  open: 'Otevřít skladbu ve Studiu',
});
const TEXT = BUILD_UP_VIEW_TEXT;

export function buildUpHtml() {
  return `<div data-build-up="" role="group" aria-label="${TEXT.title}"><div class="${BAR}">`
    + `<button type="button" role="switch" aria-checked="false" class="${SWITCH}" `
    + `data-build="on">${TEXT.on}</button><div class="contents" data-build-bar=""></div></div>`
    + '<div data-build-loop=""></div>'
    + `<div class="${PARTS}" role="toolbar" aria-label="${TEXT.parts}" data-build-parts=""></div>`
    + '<div data-build-edit=""></div><div data-build-song=""></div></div>';
}

const button = (act, text, more = '') => `<button type="button" class="${BUTTON}" `
  + `data-build="${act}"${more}>${esc(text)}</button>`;

/** The page's part of a build-up: what a redraw of the card (a theme, a knob let go) keeps. */
export const buildUpState = () => ({ clipId: null, run: createRun(), parts: [], chosen: 0,
  editing: false, // the editor of the parts is open
  live: null }); // { turn, index, pass } while the build-up plays

export function bindBuildUp(root, svc) {
  const { model, dispatch, say } = svc;
  const get = (name) => root.querySelector(`[data-build-${name}]`);
  const act = (name) => root.querySelector(`[data-build="${name}"]`);
  const partEl = (i) => root.querySelector(`[data-build-part="${i}"]`);
  const s = svc.state;
  if (s.clipId !== svc.clip().id) Object.assign(s, buildUpState(), { clipId: svc.clip().id });
  const { run } = s;
  let own = false;
  let map = (i) => i; // where an edit of this view puts each part
  const written = new Map();

  const loud = () => { // the rows with a hit, which are what the parts are made of
    const notes = new Set(svc.clip().payload.notes.map((n) => n.note));
    return svc.lanes().filter((l) => notes.has(l.note));
  };
  const nameOf = (note) => (svc.lanes().find((l) => l.note === note) || { name: note }).name;
  const usable = () => loopIsClip(model(), svc.clip()) && loud().length > 0;
  /** Whether the build-up is on: the transport's answer, never a copy (review 748, B1, B9). */
  const isOn = () => {
    const t = svc.liveTransport();
    const clip = svc.clip();
    return !!t && !!clip && t.auditioned === clip.id;
  };
  const active = () => isOn() && usable();

  function read() {
    const clip = svc.clip();
    const r = partsOf(model(), clip, loud().map((l) => l.note), svc.lanes().map((l) => l.note),
      barsOf(model(), clip));
    s.parts = r.parts;
    own = r.own;
    s.chosen = Math.min(s.chosen, s.parts.length - 1);
  }

  /** The loop of this clip by the parts as they are now; the whole of it while another clip is
   *  shown or the Studio loop is elsewhere, which the card says. */
  const byParts = (clipId) => ({ clipId, hears: (note, turn) => {
    const clip = svc.clip();
    return !clip || clip.id !== clipId || s.clipId !== clipId || !usable()
      || hears(s.parts[run.at(turn).index], note);
  } });
  /** The parts, or where they are, changed: the transport places what is still to come again. */
  function follow() {
    const t = svc.liveTransport();
    if (t && t.auditioned) t.audition(byParts(t.auditioned));
  }

  /** Markup is written only when it changed; the control in it that had focus keeps it. */
  function write(name, html) {
    if (written.get(name) === html) return;
    written.set(name, html);
    const box = get(name);
    const a = box.ownerDocument.activeElement;
    const key = a && box.contains(a) ? a.dataset.build || `lane:${a.dataset.buildLane}` : null;
    const part = a && box.contains(a) ? a.dataset.buildPart : null;
    box.innerHTML = html;
    const again = part != null ? partEl(s.chosen) : key && (act(key)
      || box.querySelector(`[data-build-lane="${key.slice(5)}"]`));
    if (again && !again.disabled) again.focus({ preventScroll: true });
    else if (key || part != null) (partEl(s.chosen) || act('on')).focus({ preventScroll: true });
  }

  function partsHtml(lanes) {
    const notes = lanes.map((l) => l.note);
    return s.parts.map((p, i) => {
      const change = changeOf(s.parts, i, notes, nameOf);
      return `<button type="button" class="${PART}" data-build-part="${i}">`
        + `<span>${i + 1}. ${esc(change)}</span><span class="flex items-center gap-1">`
        + lanes.map((l) => (hears(p, l.note) ? '<span aria-hidden="true" class="h-3 w-3 '
          + `rounded-full ${l.tone}"></span>` : '')).join('')
        + `<span data-build-state="">${TEXT.loops(p.passes)}</span></span></button>`;
    }).join('');
  }

  function editHtml(lanes) {
    const p = s.parts[s.chosen];
    const off = (no) => (no ? ' disabled=""' : '');
    return `<h4 class="${TITLE}">${TEXT.part(s.chosen + 1)}</h4>`
      + `<div class="${ROW}" role="group" aria-label="${TEXT.lanes(s.chosen + 1)}">`
      + lanes.map((l) => `<button type="button" class="${BUTTON}" data-build-lane="${l.note}" `
        + `aria-pressed="${hears(p, l.note)}"><span aria-hidden="true" class="h-3 w-3 `
        + `rounded-full ${l.tone}"></span>${esc(l.name)}</button>`).join('') + '</div>'
      + `<div class="${ROW}"><div class="flex items-center gap-1" role="group" `
      + `aria-label="${TEXT.loopsLabel}">`
      + button('fewer', '−', ` aria-label="${TEXT.fewer}"${off(p.passes <= 1)}`)
      + '<output class="min-w-10 text-center text-sm font-medium text-gray-900 '
      + `dark:text-white">${TEXT.loops(p.passes)}</output>`
      + button('more', '+', ` aria-label="${TEXT.more}"${off(p.passes >= BUILD_UP_LIMITS.passes)}`)
      + '</div>'
      + button('earlier', '←', ` aria-label="${TEXT.earlier}"${off(s.chosen === 0)}`)
      + button('later', '→', ` aria-label="${TEXT.later}"${off(s.chosen === s.parts.length - 1)}`)
      + button('add', `+ ${TEXT.add}`, off(s.parts.length >= BUILD_UP_LIMITS.parts))
      + button('copy', TEXT.copy, off(s.parts.length >= BUILD_UP_LIMITS.parts))
      + button('remove', TEXT.remove, off(s.parts.length < 2))
      + (own ? button('reset', TEXT.reset) : '') + '</div>';
  }

  /** Off, the build-up is one switch and the number of its parts; on, its parts show under it,
   *  and "Upravit části" opens their editor. */
  function render() {
    const song = songOf(model());
    const lanes = loud();
    const some = lanes.length > 0;
    const loops = loopIsClip(model(), svc.clip());
    const on = isOn();
    const shown = on && some;
    write('bar', !shown ? some ? `<span class="${COUNT}">${TEXT.count(s.parts.length)}`
      + '</span>' : ''
      : button('restart', TEXT.restart, loops ? '' : ' disabled=""')
        + button('edit', TEXT.edit, ` aria-expanded="${s.editing}"`));
    write('loop', on && !some ? `<p class="${NOTE}">${TEXT.empty}</p>` : loops || !(on || song)
      ? '' : `${song && song.looped ? '' : `<p class="${NOTE}">${TEXT.elsewhere}</p>`}`
        + `<div class="${ROW}">${button('back', TEXT.back)}</div>`);
    write('parts', shown ? partsHtml(lanes) : '');
    write('edit', shown && s.editing ? editHtml(lanes) + `<div class="${ROW}">`
      + `${button('song', TEXT.song, loops ? '' : ' disabled=""')}</div>`
      + (song ? '' : `<p class="${NOTE}">${TEXT.exportNote}</p>`) : '');
    write('song', song ? `<p class="${NOTE}">${madeOf(song)}</p><div class="${ROW}">`
      + `${button('open', TEXT.open)}</div>` : '');
    paint();
  }

  /** What changes as the parts play: marks and words on the parts, never their markup. */
  function paint() {
    const on = isOn();
    act('on').setAttribute('aria-checked', String(on));
    const queued = !on ? null : s.live ? run.queued(s.live.turn) : run.cued;
    s.parts.forEach((p, i) => {
      const el = partEl(i);
      if (!el) return;
      const plays = !!s.live && s.live.index === i;
      el.setAttribute('aria-pressed', String(i === s.chosen));
      el.tabIndex = i === s.chosen ? 0 : -1;
      if (plays) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
      el.toggleAttribute('data-queued', queued === i);
      const last = i === s.parts.length - 1;
      el.querySelector('[data-build-state]').textContent = plays
        ? last ? TEXT.last : TEXT.playing(s.live.pass + 1, p.passes)
        : queued === i ? `${TEXT.loops(p.passes)}, ${TEXT.queued}` : TEXT.loops(p.passes);
    });
    const at = s.live ? s.live.index : run.cued;
    svc.onQuiet(active() ? loud().map((l) => l.note).filter((n) => !hears(s.parts[at], n)) : []);
  }

  function place(turn) {
    const { index, pass } = run.at(turn);
    s.live = { turn, index, pass };
  }
  /** The timeline runs: also in the moment before its first frame, which a seek has too. */
  const going = () => {
    const t = svc.liveTransport();
    return !!t && t.playing && !t.armed;
  };
  function tick(ph) {
    if (going() && ph && !ph.playing && active()) return; // about to begin, or a seek's gap
    if (!ph || !ph.playing || !active()) {
      if (!s.live) return;
      s.live = null; // stopped: the next run begins at the cued part again
      run.begin();
      paint();
    } else if (!s.live || s.live.turn !== ph.turn) {
      place(ph.turn);
      paint();
    }
  }

  function sync() {
    if (!svc.clip()) return;
    const was = JSON.stringify(s.parts);
    read();
    if (JSON.stringify(s.parts) !== was) {
      if (s.live) {
        run.follow(s.parts, s.live.turn, map);
        place(s.live.turn);
      } else {
        const cue = map(run.cued);
        run.set(s.parts);
        run.cue(cue);
        run.begin();
      }
    }
    follow(); // the parts changed, the loop left the clip, or came back
    render();
  }

  function edit(kind, arg) {
    const r = partEdit(s.parts, s.chosen, kind, arg, loud().map((l) => l.note));
    if (!r) return;
    const before = s.parts;
    map = (i) => {
      const at = r.parts.indexOf(before[i]);
      return at < 0 ? Math.min(i, r.parts.length - 1) : at;
    };
    const d = dispatch({ type: 'METADATA_SET', buildUps: { [svc.clip().id]: r.parts } });
    if (d.ok) s.chosen = r.index;
    else if (d.reason) say(d.reason, true);
    sync();
    map = (i) => i;
  }

  function choose(i, start) {
    s.chosen = i;
    if (!start) return;
    if (s.live) {
      // The pass a tap still changes: just before the loop's end the next one has begun to be
      // scheduled, and a part that started there would lack its first hit.
      run.jump(i, Math.max(s.live.turn, svc.liveTransport().turnDue()));
      follow();
      if (run.queued(s.live.turn) !== null) say(TEXT.queuedSay(i + 1));
    } else {
      run.cue(i);
      run.begin();
      if (isOn()) say(TEXT.cued(i + 1));
    }
  }

  const madeOf = (s) => TEXT.made(Math.floor((s.start * model().transport.tempo) / 60
    / beatsPerBar(model()) + 1e-6) + 1, s.looped);
  function makeSong() {
    const m = model();
    const clip = svc.clip();
    const r = compose(m, clip, s.parts, { target: effectiveTarget(m, clip),
      lanes: loud().map((l) => l.note), nameOf });
    const d = r.refused ? { ok: false, reason: r.refused } : dispatch(r.action);
    if (!d.ok) {
      if (d.reason) say(d.reason, true);
      return;
    }
    turn(false);
    sync();
    say(madeOf(songOf(model())));
  }

  /** The build-up on or off; on, the run begins in the pass that can still be changed. */
  function turn(on) {
    const t = on ? svc.transport() : svc.liveTransport();
    if (!t) return;
    const ph = svc.playhead();
    run.begin(ph && ph.playing ? Math.max(ph.turn, t.turnDue()) : 0);
    s.live = null;
    t.audition(on ? byParts(svc.clip().id) : null);
    if (on && ph && ph.playing) place(ph.turn);
  }

  const ACTS = {
    on: () => turn(!isOn()),
    edit() { s.editing = !s.editing; },
    restart: () => choose(0, true),
    add: () => edit('add'),
    copy: () => edit('copy'),
    remove: () => edit('remove'),
    earlier: () => edit('move', -1),
    later: () => edit('move', 1),
    fewer: () => edit('passes', s.parts[s.chosen].passes - 1),
    more: () => edit('passes', s.parts[s.chosen].passes + 1),
    reset() {
      dispatch({ type: 'METADATA_SET', buildUps: { [svc.clip().id]: null } });
      sync();
    },
    back() {
      dispatch(loopToClip(svc.clip()));
      sync();
    },
    song: makeSong,
    open() {
      const song = songOf(model());
      if (song) svc.openStudio(song.clipId);
    },
  };
  const KEYS = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
  const EDITS = { 'Alt+ArrowLeft': ACTS.earlier, 'Alt+ArrowRight': ACTS.later,
    Delete: ACTS.remove, '+': ACTS.more, '-': ACTS.fewer };

  const onClick = (e) => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.buildPart != null) choose(Number(b.dataset.buildPart), true);
    else if (b.dataset.buildLane != null) edit('lane', Number(b.dataset.buildLane));
    else ACTS[b.dataset.build]();
    render();
  };
  const onKey = (e) => {
    if (!e.target.dataset || e.target.dataset.buildPart == null) return;
    const chord = chordOf(e);
    if (Object.hasOwn(KEYS, chord)) {
      choose(Math.max(0, Math.min(s.parts.length - 1, s.chosen + KEYS[chord])), false);
      render();
    } else if (Object.hasOwn(EDITS, chord)) EDITS[chord]();
    else return;
    e.preventDefault();
    e.stopPropagation();
    partEl(s.chosen).focus({ preventScroll: true });
  };
  const events = [['click', onClick], ['keydown', onKey]];
  for (const [type, fn] of events) root.addEventListener(type, fn);
  sync();
  return {
    sync,
    tick,
    wholeLoop() {
      if (!isOn()) return;
      turn(false);
      render();
    },
    destroy(keep = false) {
      for (const [type, fn] of events) root.removeEventListener(type, fn);
      const t = svc.liveTransport();
      if (!keep && t) t.audition(null);
    },
  };
}
