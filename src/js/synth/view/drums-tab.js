// The Synth workspace's Drums tab (plan K222, W021, ADR 0086, Q019): a Flowbite Pro card over
// the panel's percussion engine (panels/engines.js `perc`) and one notes clip on its track, drawn
// as a ring and as a grid by one step editor (ui/kinds/step-editor.js) and its pure half
// synth/drums.js. Composed by synth/ui.js, which renders the card with the panel view and mounts
// the editor after it. Its header holds the loop's tempo, swing and length (clip-header.js).
//
// The rows are note numbers of the engine's key map with Czech names; a row's voice picker
// rewrites that lane in one CLIP_UPDATE (refused, with its sentence, for a voice another row
// holds). Below the grid one pad per row plays its note live through the Synth's one note path
// (notes-sink.js: the Drums tab routes the keys to the percussion engine), by pointer, touch and
// Enter or Space on a focused pad (its click; no key listener of its own: the key dispatcher
// leaves Space on a focused native control to that control, so Space there strikes the pad and
// never starts the timeline). A strike's note arms the Studio transport (K104), which is why
// transport.playing reads true after it while playhead().playing stays false (review R2-K222-3,
// measured in chromium, firefox and webkit). Play and Stop are the Studio transport's; the
// playing step follows its playhead through the step grid's one frame-loop subscriber; Record
// beside Play writes the live hits of a take into the clip (K223, ui/kinds/record-switch.js).
// Open in Studio selects the clip in the timeline.
// Every edit is one dispatch through the one store; the row order is view state of this page.
//
// Below the pads, the row's sound editor (K071): the voice of one row (the last pad struck, or
// the one picked, which is the editor's focused lane, so ring, grid, pads and sound show one
// selection) with its own decay, tune, level and choke group as the Synth's knobs (`knob`,
// view/face.js knobHtml through ui.js), driven by the panel's one knob gesture path, so a drag is
// one history entry. It is drawn again on every store update; a drag redraws only its knob.
//
//   createDrumsTab({ nodes, model, dispatch, say, transport, liveTransport, playhead, sink,
//                    openStudio, exportMidi({ clipId } | { song }), tab,
//     knob(cid) -> html }) -> { html(), mount(), update() -> updated in place, destroy(),
//     wholeLoop() when the workspace is left: nothing stops, every lane sounds }

import { claimWhileShown } from '../../midi/dock-yield.js';
import { DRUM_ROWS, DRUM_VOICES, STARTER, drumClipOf, lanesOf, namesOf, newDrumClip, rowsOf,
  voiceChange } from '../drums.js';
import { PERC_VOICE_PARAMS, percParamKey } from '../perc-recipes.js';
import { mountStepEditor } from '../../ui/kinds/step-editor.js';
import { bindRecordSwitch, recordSwitchHtml } from '../../ui/kinds/record-switch.js';
import { renameLane, songOf } from '../../studio/build-up.js';
import { buildUpOf } from '../../studio/metadata.js';
import { laneTone } from '../../ui/kinds/step-lanes.js';
import { bindBuildUp, buildUpHtml, buildUpState } from './build-up.js';
import { bindClipHeader, clipHeaderHtml } from './clip-header.js';
import {
  PLAY_BUTTON, RECORD_BUTTON, bindTimelinePlay, timelinePlayHtml,
} from './timeline-play.js';
import { clipStepsView, playingPosition, playingStep } from '../../ui/studio/inspector-steps.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const BUTTON = 'inline-flex h-11 items-center gap-1 rounded-lg border border-solid border-gray-300 '
  + 'bg-white px-3 text-sm font-medium text-gray-900 hover:bg-gray-100 focus:outline-none '
  + 'focus-visible:ring-2 focus-visible:ring-primary-300 disabled:opacity-50 '
  + 'dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700';
const PRIMARY = PLAY_BUTTON;
const PAD = 'h-11 w-full rounded-lg border border-solid border-gray-300 bg-gray-50 px-3 '
  + 'text-sm font-medium text-gray-900 active:bg-primary-600 active:text-white '
  + 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 touch-none '
  + 'select-none dark:border-gray-600 dark:bg-gray-700 dark:text-white';
const SELECT = 'h-11 w-full rounded-lg border border-solid border-gray-300 bg-gray-50 px-2 '
  + 'text-sm text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 '
  + 'dark:border-gray-600 dark:bg-gray-700 dark:text-white';
// The loop's controls and its ring: over each other, side by side on a desktop's width.
const BAR = 'flex flex-wrap items-center gap-2 md:items-end 2xl:flex-col 2xl:items-start 2xl:gap-3';
const LOOP = 'flex flex-col gap-2 px-2 sm:px-0 2xl:flex-row 2xl:flex-wrap 2xl:items-center '
  + '2xl:justify-center 2xl:gap-x-6';
const NARROW = '(max-width: 767.98px)';
const TEXT = Object.freeze({
  title: 'BICÍ', grid: 'Bicí kroky', ring: 'Bicí kroky v kruhu', open: 'Otevřít ve Studiu',
  midi: 'Exportovat MIDI smyčky', midiSong: 'Exportovat MIDI skladby',
  pads: 'Pady', voice: (name) => `Zvuk řady ${name}`, sound: 'ZVUK ŘADY',
  soundPick: 'Upravit zvuk řady', voiceSet: 'Změnit zvuk řady',
  noKit: 'Tento dokument Studia nemá '
    + 'perkusní engine panelu.', empty: 'Bicí ještě nemají klip: vytvořte smyčku kroků na '
    + 'stopě perkusního enginu.', make: 'Vytvořit bicí klip', starter: 'Začít s ukázkou',
});
const PAD_VELOCITY = 100;

export function createDrumsTab({ nodes, model, dispatch, say, transport, liveTransport, playhead,
  sink, openStudio, exportMidi, tab, knob = () => '' }) {
  let m = null; // { root, editor, clipId, view } while the editor is mounted
  let rows = null; // the row order of this page (view state)
  let sound = null; // the row voice the sound editor shows: the focused lane's
  const owner = { selection: [], page: 0 };
  const held = new Map(); // pad index -> note sounding
  let building = buildUpState(); // the build-up of the shown clip: a redraw of the card keeps it

  const perc = () => nodes().get('perc') || null;
  const clipNow = () => (perc() ? drumClipOf(model(), perc().id) : null);
  const viewOf = (clip) => {
    const v = clipStepsView(model(), clip, true);
    return { ...v, lanes: lanesOf(rows), laneNames: namesOf(rows) };
  };

  function html() {
    if (tab() !== 'drums') return '';
    // At a phone's width the card spans the 16 px gutters with no side padding of its own, so
    // its eight 44 px steps fit (345 px); wider it is padded as every Synth card.
    return '<section class="bg-white rounded-lg shadow dark:bg-gray-800 mb-3 -mx-2 py-2 '
      + 'sm:mx-0 sm:p-3" data-drums="" aria-labelledby="synth-drums-title"><div class="flex '
      + 'items-center justify-between px-2 sm:px-0"><h3 id="synth-drums-title" class="text-sm '
      + `font-bold tracking-widest text-gray-900 dark:text-white">${TEXT.title}</h3>`
      + '<div data-drums-head="" class="flex flex-wrap justify-end gap-2"></div>'
      + '</div><div data-drums-body="" class="mt-2"></div></section>';
  }

  const isPlaying = () => {
    const ph = playhead();
    return !!(ph && ph.playing);
  };

  function toolbar() {
    const playing = isPlaying();
    return `${timelinePlayHtml({ hook: 'data-drums-play', playing })}`
      + `${recordSwitchHtml(RECORD_BUTTON)}`;
  }
  const openHtml = () => `<button type="button" class="${BUTTON}" data-drums-open="" `
    + `data-osc="synth.drums.studio" data-osc-link="open-in">${TEXT.open}</button>`
    + `<button type="button" class="${BUTTON}" data-drums-midi="" `
    + `data-osc="synth.drums.midi">${midiText()}</button>`;
  // The file holds the song once there is one, and the button says which.
  const midiText = () => (songOf(model()) ? TEXT.midiSong : TEXT.midi);

  function padsHtml() {
    return `<h4 class="mt-3 text-xs font-bold tracking-widest text-gray-900 dark:text-white">`
      + `${TEXT.pads}</h4><ul class="mt-1 grid grid-cols-2 gap-2 lg:grid-cols-3">`
      + rows.map((r, i) => {
        const name = namesOf([r])[0];
        return `<li class="flex flex-col gap-1"><button type="button" class="${PAD}" `
          + `data-drum-pad="${i}">${esc(name)}</button><select class="${SELECT}" `
          + `data-drum-voice="${i}" aria-label="${esc(TEXT.voice(name))}">`
          + DRUM_VOICES.map((v) => `<option value="${v.voice}"${v.voice === r ? ' selected'
            : ''}>${esc(v.label)}</option>`).join('') + '</select></li>';
      }).join('') + '</ul>';
  }

  /** The sound editor of one row's voice: its four knobs (the panel's `perc` module keys). */
  function soundHtml() {
    if (!rows.includes(sound)) sound = rows[0];
    const names = namesOf(rows);
    return `<h4 class="mt-3 text-xs font-bold tracking-widest text-gray-900 dark:text-white">`
      + `${TEXT.sound}</h4><select class="${SELECT} mt-1 sm:w-64" data-drums-sound="" `
      + `aria-label="${TEXT.soundPick}">`
      + rows.map((r, i) => `<option value="${r}"${r === sound ? ' selected' : ''}>`
        + `${esc(names[i])}</option>`).join('') + '</select>'
      + '<div class="mt-2 flex flex-wrap gap-3" data-drums-knobs="">'
      + PERC_VOICE_PARAMS.map((name) => knob(`perc.${percParamKey(sound, name)}`)).join('')
      + '</div>';
  }

  /**
   * Replace a container's markup; the control inside it that had focus keeps it (a knob after an
   * arrow key's edit, the row select or a pad's voice select after a pick: R2-T5-2, the redraw
   * used to destroy the select that fired the change and drop focus to the body).
   */
  function redrawKeepingFocus(box, html) {
    const a = typeof document !== 'undefined' ? document.activeElement : null;
    const d = a && box.contains(a) && a.dataset ? a.dataset : null;
    let selector = null;
    if (d && d.knob) selector = `[data-knob="${d.knob}"]`;
    else if (d && 'drumsSound' in d) selector = '[data-drums-sound]';
    else if (d && d.drumVoice != null) selector = `[data-drum-voice="${d.drumVoice}"]`;
    box.innerHTML = html;
    const k = selector && box.querySelector(selector);
    if (k) k.focus({ preventScroll: true });
  }

  /** Redraw the sound editor; the control that had focus keeps it. */
  function syncSound() {
    const box = m && m.root.querySelector('[data-drums-sound-box]');
    if (!box) return;
    redrawKeepingFocus(box, soundHtml());
  }

  function build(body, head) {
    if (!perc()) {
      body.innerHTML = '<p class="px-2 text-sm text-gray-700 sm:px-0 dark:text-gray-300">'
        + `${TEXT.noKit}</p>`;
      return;
    }
    const clip = clipNow();
    if (!clip) {
      body.innerHTML = '<div class="px-2 sm:px-0"><p class="text-sm text-gray-700 '
        + `dark:text-gray-300">${TEXT.empty}</p><div class="mt-2 flex flex-wrap `
        + `gap-2"><button type="button" class="${PRIMARY}" data-drums-starter="">${TEXT.starter}`
        + `</button><button type="button" class="${BUTTON}" data-drums-new="">${TEXT.make}`
        + '</button></div></div>';
      return;
    }
    rows = rowsOf(clip, rows || DRUM_ROWS);
    const view = viewOf(clip);
    head.innerHTML = openHtml();
    body.innerHTML = `<div class="pt-2" data-drums-loop=""><div class="${LOOP}">`
      + `<div class="${BAR}" data-drums-bar="">${toolbar()}${clipHeaderHtml()}</div>`
      + '<div class="2xl:basis-[40rem]" data-drums-ring=""></div></div>'
      + `<div class="px-2 sm:px-0" data-drums-build="">${buildUpHtml()}</div>`
      + '<div data-drums-grid=""></div></div><div class="px-2 sm:px-0" data-drums-tools=""></div>'
      + `<div class="px-2 sm:px-0" data-drums-pads="">${padsHtml()}</div>`
      + `<div class="px-2 sm:px-0" data-drums-sound-box="">${soundHtml()}</div>`;
    let editor = null; // the first fit calls onView while the editor is still being built
    editor = mountStepEditor({ ring: body.querySelector('[data-drums-ring]'),
      grid: body.querySelector('[data-drums-grid]'),
      tools: body.querySelector('[data-drums-tools]') }, {
      mode: 'notes', gridLabel: TEXT.grid, ringLabel: TEXT.ring, clipId: clip.id,
      payload: clip.payload, lanes: view.lanes, laneNames: view.laneNames, steps: view.steps,
      stepBeats: view.stepBeats, beatsPerBar: view.beatsPerBar,
      commit: (action) => {
        const r = dispatch(action);
        return r.ok ? true : { refused: r.reason || '' };
      },
      onView: (v) => {
        if (v.selection) owner.selection = v.selection;
        if (v.page != null) owner.page = v.page;
        if (editor) editor.set({ selection: owner.selection, page: owner.page });
      },
      // Every frame: the playhead only (transport() also sets audio up and follows the flag);
      // the Play button follows a stop the transport made by itself (review R2-K222-2).
      playStep: () => {
        if (!m) return null;
        const ph = playhead();
        if (!!(ph && ph.playing) !== m.playing) syncBar();
        m.build.tick(ph);
        return playingStep(model(), m.view, ph);
      },
      playPosition: () => (m ? playingPosition(model(), m.view, playhead()) : null),
    });
    m = { root: body, editor, clipId: clip.id, view, playing: isPlaying() };
    // W022: the loop played part by part, its lanes joining one after another.
    m.build = bindBuildUp(body.querySelector('[data-drums-build]'), { model, clip: clipNow,
      state: building,
      lanes: () => lanesOf(rows).map((note, i) => ({ note, name: namesOf(rows)[i],
        tone: laneTone(i).cell })),
      dispatch, say, transport, liveTransport, playhead, openStudio,
      onQuiet: (notes) => {
        const quiet = notes.map((n) => lanesOf(rows).indexOf(n));
        if (String(quiet) === String(editor.model.state().quiet)) return;
        editor.set({ quiet });
      } });
    // K223: Record beside Play, the transport's one recorder armed for this clip.
    m.record = bindRecordSwitch(body.querySelector('[data-notes-record]'), { transport,
      store: { getModel: model, dispatch }, clipId: () => (m ? m.clipId : null), say });
    // Play and Stop: the one timeline Play beside a Record switch (timeline-play.js, K231).
    m.play = bindTimelinePlay(body.querySelector('[data-drums-play]'), { say,
      transport: () => {
        const t = transport();
        m.build.arm(t || undefined);
        return t;
      },
      playhead, onChange: () => { if (m) m.playing = isPlaying(); } });
    m.header = bindClipHeader(body.querySelector('[data-clip-header]'), { model, clip: clipNow,
      dispatch, say });
    if (rows.includes(sound)) editor.model.focusTo(rows.indexOf(sound), 0); // a tab shown again
    editor.model.refresh();
    // The tab's ring and pads play its notes: the docked keyboard folds to its handle, so the
    // whole loop shows above it (midi/dock-yield.js, K171). The user unfolds it at will, and
    // finds it as he left it when he comes back to the tab.
    const win = body.ownerDocument && body.ownerDocument.defaultView;
    // What the tab opens on: the whole card, or on a phone the loop alone, which fills it.
    const narrow = win && typeof win.matchMedia === 'function' && win.matchMedia(NARROW).matches;
    m.claim = claimWhileShown(win, { id: 'synth-drums', owner: 'drums', home: 'synth',
      keepsChoice: true,
      el: narrow ? body.querySelector('[data-drums-loop]') : body.closest('[data-drums]') });
    // The sound editor shows the voice of the lane that is focused in the ring or the grid.
    m.offLane = editor.model.subscribe(() => {
      const voice = rows[editor.model.focus.lane];
      if (voice === sound) return;
      sound = voice;
      syncSound();
    });
    listen(body, head);
  }

  /** Row `i` becomes the lane the ring edits and the voice the sound editor shows. */
  function showRow(i) {
    if (!m || rows[i] === sound) return;
    m.editor.model.focusLane(i); // never turns the page the playhead is on
    m.editor.model.refresh();
  }

  function listen(body, head) {
    // Play and Stop are timeline-play.js's (bound in mount).
    head.addEventListener('click', (e) => {
      if (e.target.closest('[data-drums-open]') && m) openStudio(m.clipId);
      if (!e.target.closest('[data-drums-midi]') || !m) return;
      const song = songOf(model());
      exportMidi(song ? { song } : { clipId: m.clipId });
    });
    body.addEventListener('change', (e) => {
      const pick = e.target.closest('[data-drums-sound]');
      if (pick) {
        showRow(rows.indexOf(pick.value));
        return;
      }
      const sel = e.target.closest('[data-drum-voice]');
      const clip = clipNow();
      if (!sel || !clip) return;
      showRow(Number(sel.dataset.drumVoice));
      const r = voiceChange(clip, rows, Number(sel.dataset.drumVoice), sel.value);
      if (r.refused) {
        say(r.refused, true);
        sel.value = rows[Number(sel.dataset.drumVoice)];
        return;
      }
      const i = Number(sel.dataset.drumVoice);
      const from = lanesOf(rows)[i];
      rows = r.rows;
      const ups = buildUpOf(model(), clip.id);
      if (r.action) {
        const to = lanesOf(rows)[i];
        dispatch(!ups ? r.action : { type: 'BATCH', label: TEXT.voiceSet, steps: [r.action,
          { type: 'METADATA_SET', buildUps: { [clip.id]: renameLane(ups, from, to) } }] });
      }
      update();
      const pads = body.querySelector('[data-drums-pads]');
      if (pads) redrawKeepingFocus(pads, padsHtml());
      syncSound();
    });
    const press = (i) => {
      const note = lanesOf(rows)[i];
      if (note == null || held.has(i)) return;
      held.set(i, note);
      sink().noteOn(note, PAD_VELOCITY);
      showRow(i); // the editors follow the pad struck
    };
    const lift = (i) => {
      if (!held.has(i)) return;
      sink().noteOff(held.get(i));
      held.delete(i);
    };
    const padOf = (e) => e.target.closest && e.target.closest('[data-drum-pad]');
    body.addEventListener('pointerdown', (e) => {
      const p = padOf(e);
      if (p) press(Number(p.dataset.drumPad));
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      body.addEventListener(type, (e) => {
        const p = padOf(e);
        if (p) lift(Number(p.dataset.drumPad));
      }, true);
    }
    // Keys: Enter (or Space) on a focused pad clicks it, which strikes the row's hit; a hit
    // decays by itself (a release does not shorten it), so the click's note-off follows at once.
    body.addEventListener('click', (e) => {
      const p = padOf(e);
      if (!p || e.detail !== 0) return; // a pointer's click: its pointerdown already struck
      const i = Number(p.dataset.drumPad);
      press(i);
      lift(i);
    });
  }

  /** The Play button says what a press does now, written only when that changes. */
  function syncBar() {
    if (!m) return;
    m.playing = isPlaying();
    m.play.sync();
  }

  function mount() {
    destroy(tab() === 'drums'); // drawn again: a theme, a knob let go, another plate
    if (tab() !== 'drums') return;
    const body = typeof document !== 'undefined' && document.querySelector('[data-drums-body]');
    if (!body) return;
    body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-drums-new], [data-drums-starter]');
      if (!b || !perc()) return;
      // The store change re-renders the tab.
      dispatch(newDrumClip(model(), perc().id, 'drumsStarter' in b.dataset ? STARTER : {}));
    });
    build(body, document.querySelector('[data-drums-head]'));
  }

  /** The store changed: the mounted grid takes the clip in place (focus and drags survive). */
  function update() {
    if (!m || !m.root.isConnected || tab() !== 'drums') return false;
    const clip = clipNow();
    if (!clip || clip.id !== m.clipId) return false;
    rows = rowsOf(clip, rows);
    m.view = viewOf(clip);
    m.editor.set({ payload: clip.payload, lanes: m.view.lanes, laneNames: m.view.laneNames,
      steps: m.view.steps, stepBeats: m.view.stepBeats, beatsPerBar: m.view.beatsPerBar,
      selection: owner.selection, page: owner.page });
    m.build.sync();
    const midi = document.querySelector('[data-drums-midi]');
    if (midi && midi.textContent !== midiText()) midi.textContent = midiText();
    m.header.sync();
    syncBar();
    syncSound(); // undo, redo and the Studio's edits of the row's parameters
    return true;
  }

  function destroy(keep = false) {
    for (const i of [...held.keys()]) {
      sink().noteOff(held.get(i));
      held.delete(i);
    }
    if (m) {
      m.offLane();
      m.claim.destroy();
      m.build.destroy(keep);
      if (!keep) building = buildUpState();
      m.header.destroy();
      m.editor.destroy();
      m.record.destroy();
      m.play.destroy();
    }
    m = null;
  }

  return { html, mount, update, destroy, wholeLoop: () => { if (m) m.build.wholeLoop(); } };
}
