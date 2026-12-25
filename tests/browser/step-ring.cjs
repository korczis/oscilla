#!/usr/bin/env node
// suite-pace: solo (an edited step is judged by the engine's sounding voices on its next pass of the loop, with deadlines)
// W021: the step ring of the Synth's Drums tab (#m=synth&yt=drums) on the built dist/index.html
// in chromium, firefox and webkit at 1536 x 1024 (a mouse) and 390 x 844 (hasTouch). The ring and
// the step grid are two views of one notes clip: every edit made on the ring is read back from
// the grid and from the one store, is one undo entry, and one undo gives the exact serialized
// model back. Every wait is a condition poll with a named deadline (lib/wait.cjs).
//
//   node tests/browser/step-ring.cjs [--browsers chromium,firefox,webkit] [--origins file,http]
//        [--only rg-whole,rg-tap]
//
// Checks:
//   rg-starter  the empty tab offers an original pattern: one tap, one undo entry, a loop of four
//               voices drawn in the ring and the grid, the clip looped
//   rg-whole    opened, with nothing scrolled by hand, the whole ring, its labels, the lane
//               names and Play are in view above the folded keyboard; no horizontal scroll; at
//               1536 px four lanes of the grid with it; the arc of the grid's page is drawn
//   rg-fit      opened at 1280, 1536 and 1920 px, no control of the card is cut by the top edge
//               or by the card's side, and the whole ring shows
//   rg-tap      a tap on the band (the mouse, or a finger) toggles that step of the named lane:
//               the grid's cell says so, one entry, undo exact
//   rg-move     a drag from a hit moves it, its length, velocity, probability and ratchet
//               kept (percussion has no slide); a drag onto a taken step is refused with its sentence, nothing changed
//   rg-paint    a drag from an empty step switches on every step it passes, one entry
//   rg-keys     Enter, arrows, Alt+arrow (the hit) and Alt+Shift+arrow (the lane) on the ring's
//               named cells, one entry each, all undone to the exact model; the focus stays
//   rg-tools    single taps for every drag: the detail row moves the hit, accents it, rotates the
//               lane, spreads five hits after showing where they go and clears the lane; the row
//               says what a tap and a drag do
//   rg-cancel   a second finger and Escape give the clip back unchanged
//   rg-two      a finger on the ring and another on the grid edit nothing, in neither lane
//               (chromium's own two-point touch on the phone; the pointer events elsewhere)
//   rg-lost     a held pointer lost with neither up nor cancel (its capture, the window's focus)
//               lets go, and both views draw the next change
//   rg-held     another edit arriving during a drag moves nothing that is drawn, and is kept
//   rg-scroll   a finger through the centre scrolls the page, one on the band edits and does not
//               (a real touch drag in chromium; the touch-action of what is hit elsewhere)
//   rg-browse   a finger that scrolls the page from a step of the grid changes neither the edited
//               lane nor the sound shown (a real touch drag; chromium, phone)
//   rg-select   one selection: a lane chosen on the ring turns the sound editor, a struck pad and
//               a picked sound choose the lane, by pointer and by key; the strike arms the keys and
//               nothing looks as if the loop played
//   rg-header   tempo, swing and bars: the value in its owner, the loop still the clip, a
//               shortening that would lose notes refused with its sentence; on the phone the one
//               button that opens them says all three
//   rg-while    tempo up and down, four bars to one and one to two, each just before the loop's
//               end while it plays with swing: the transport plays on, the hand never hides, and
//               the hits that reached the audio clock follow each other, none twice, none left out
//   rg-follow   striking another row's pad leaves the grid on the page it followed the playhead to
//   rg-play     playing, the hand turns and only the hand and the marks of the due step change in
//               the ring; a step switched on in the silent loop sounds on its next pass; Stop
//               hides the hand
//   rg-calm     prefers-reduced-motion: the hand stands on whole steps and no hit flashes
//   rg-dock     the keyboard unfolded by the user is found unfolded on the way back to the tab,
//               and leaving the tab gives back the state from before
//   rg-midi     "Exportovat MIDI" downloads the clip as a type 0 file: the ring's hits at their
//               beats, on channel 10 with the General MIDI drum numbers, at the document's tempo;
//               the document and its history stay as they were (K118)
//   rg-axe      axe finds nothing in the Drums card in the dark and the light theme
//   no-console-errors
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const suite = require('./lib/suite.cjs');
const { serveDist } = require('./lib/serve.cjs');
const { until, bounded } = require('./lib/wait.cjs');
const { readSmf } = require('./lib/smf.cjs');

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist', 'index.html');
const RUN = suite.open({ name: 'step-ring', browsers: arg('browsers'), origins: arg('origins'),
  defaultOrigins: ['file'] });
const playwright = RUN.playwright;
const ONLY = arg('only', '') ? new Set(arg('only', '').split(',')) : null;
const LAUNCH = {
  chromium: { args: ['--autoplay-policy=no-user-gesture-required'] },
  firefox: { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0,
    'media.autoplay.block-webaudio': false } },
  webkit: {},
};
const SIZES = [
  { name: 'desktop', viewport: { width: 1536, height: 1024 }, touch: false, steps: 16 },
  { name: 'phone', viewport: { width: 390, height: 844 }, touch: true, steps: 8 },
];
const LOAD_MS = 60000;
const UI_MS = 8000; // a render after a store commit
const NOTE_MS = 2000; // 'step note in model'
const PLAYHEAD_MS = 3000; // 'step playhead moves'
const SOUND_MS = 3000; // the transport arming and the audio clock reaching the hit
const END_MS = 12000; // one bar at the tempo, the look-ahead and the stop on a loaded host
const STALL_MS = 90; // under the transport's look-ahead of 100 ms (LOOKAHEAD_S)
const CHECK_MS = 120000;
const GRID = '[data-drums-grid] [role="grid"]';
const CELL = `${GRID} [role="gridcell"]`;

// ------------------------------------------------------------------------------ page helpers
async function openDrums(context, base) {
  const page = await context.newPage();
  await page.goto(`${base}#m=synth&yt=drums`);
  await until(() => page.evaluate(() => {
    const a = window.OSCILLA && window.OSCILLA.app;
    return !!(a && a.workspace === 'synth' && document.querySelector('[data-drums-body]'));
  }), { ms: LOAD_MS, what: 'the Synth opens on its Drums tab' });
  await page.evaluate(() => {
    const a = window.OSCILLA.app;
    a.alerts = [];
    if (!a.safetyCollapsed && typeof a.collapseSafety === 'function') a.collapseSafety();
  });
  return page;
}
/** The Drums clip: made by its button when the document has none; its id. */
async function drumClip(page) {
  const make = page.locator('[data-drums-new]');
  if (await make.count()) await make.click();
  await until(() => page.evaluate((sel) => {
    const g = document.querySelector(sel);
    if (!g || !g.getClientRects().length) return false;
    const row = g.querySelectorAll('[role="row"]:first-child [role="gridcell"]').length;
    return row === (g.clientWidth >= 16 * 44 - 15 + 88 ? 16 : g.clientWidth >= 345 ? 8 : 4);
  }, GRID), { ms: UI_MS, what: 'the Drums grid is shown and fitted' });
  return page.evaluate(() => window.OSCILLA.studio.model.timeline.clips
    .find((c) => c.kind === 'notes').id);
}
const notesOf = (page, id) => page.evaluate((cid) => window.OSCILLA.studio.model.timeline.clips
  .find((c) => c.id === cid).payload.notes.map((n) => [n.at, n.note]), id);
const undoDepth = (page) => page.evaluate(() => window.OSCILLA.studio.store.debugInfo()
  .undoDepth);
/** The percussion engine's sounding voices (its runtime handle; the panel's oscillators run
 *  whenever the transport is armed or playing, so the engine-wide census says nothing here). */
const sources = (page) => page.evaluate(() => {
  const s = window.OSCILLA.studio;
  const perc = s.model.graph.nodes.find((n) => n.type === 'perc-voice');
  const h = perc && s.runtime && s.runtime.nodes && s.runtime.nodes.get(perc.id);
  return h && h.info && typeof h.info.voices === 'function' ? h.info.voices() : 0;
});
const clearClip = (page, id) => page.evaluate((cid) => window.OSCILLA.studio.store.dispatch({
  type: 'CLIP_UPDATE', clipId: cid, payload: { notes: [] } }), id);

/** `sel` (the grid, else the cell a stroke starts on) centred in view and still for two reads
 *  in a row: a settling layout moves it, and the Synth's sticky bar covers a row near the top. */
async function settle(page, sel = GRID) {
  await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel);
  let last = '';
  await until(async () => {
    const at = await page.evaluate((sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return `${Math.round(r.left)},${Math.round(r.top)}`;
    }, GRID);
    const still = at === last;
    last = at;
    return still;
  }, { ms: UI_MS, what: 'the Drums grid holds still' });
}
const centre = (page, sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, sel);

/** A pointer sequence on the page: the mouse, or a finger's pointer events on a phone. */
async function stroke(page, points, touch) {
  if (!touch) {
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps: 4 });
    await page.mouse.up();
    return;
  }
  // Playwright drives no held touch drag in every engine: the pointer events a finger sends.
  await page.evaluate((pts) => {
    const fire = (type, p) => {
      const t = document.elementFromPoint(p.x, p.y);
      if (t) t.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true,
        composed: true, pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: p.x,
        clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
    };
    fire('pointerdown', pts[0]);
    for (const p of pts.slice(1)) fire('pointermove', p);
    fire('pointerup', pts[pts.length - 1]);
  }, points);
}

// ------------------------------------------------------------------------------ checks
function defineChecks() {
  const checks = [];
  const def = (name, fn) => checks.push({ name, fn });

  /** The place of a step on the ring's band, in the viewport. */
  const on = (page, step) => page.evaluate((s) => {
    const r = document.querySelector('[data-ring-surface]').getBoundingClientRect();
    const n = document.querySelectorAll('[data-ring-grid] [role="gridcell"]').length;
    const a = (s / n) * 2 * Math.PI;
    const radius = (r.width / 340) * 112;
    return { x: r.left + r.width / 2 + Math.sin(a) * radius,
      y: r.top + r.height / 2 - Math.cos(a) * radius };
  }, step);
  const arc = async (page, from, to) => {
    const out = [];
    for (let s = from; s <= to; s += 0.5) out.push(await on(page, s));
    return out;
  };
  const model = (page) => page.evaluate(() => JSON.stringify(window.OSCILLA.studio.model));
  const undo = (page) => page.evaluate(() => window.OSCILLA.studio.store.undo());
  const put = (page, id, notes) => page.evaluate(({ cid, list }) => window.OSCILLA.studio.store
    .dispatch({ type: 'CLIP_UPDATE', clipId: cid, payload: { notes: list } }),
  { cid: id, list: notes });
  const kicks = async (page, id) => (await notesOf(page, id)).filter((n) => n[1] === 60)
    .map((n) => n[0] * 4).sort((a, b) => a - b);
  const hit = (step, note = 60, more = {}) => ({ at: step / 4, note, len: 0.25, vel: 0.7,
    ...more });
  /** What the grid and the ring say of a step of the first lane, when its page is shown. */
  const said = (page, step) => page.evaluate((s) => ['[data-drums-grid]', '[data-ring-grid]']
    .map((h) => {
      const c = document.querySelector(`${h} [role="gridcell"][data-lane="0"][data-step="${s}"]`);
      return c ? c.getAttribute('aria-label').split(', ')[2] : null;
    }), step);
  const live = (page) => page.evaluate(() => document.querySelector(
    '[data-drums-tools] [data-step-live]').textContent);
  /** A clip of one bar with `notes`, the first lane chosen, the ring still in view. */
  async function ready(page, notes = []) {
    const id = await drumClip(page);
    await put(page, id, notes);
    await page.evaluate(() => {
      const b = document.querySelector('[data-clip-bars="1"]');
      if (b.getAttribute('aria-pressed') !== 'true') b.click();
      document.querySelector('[data-ring-lane="0"]').click();
    });
    await settle(page, '[data-ring-surface]');
    return id;
  }
  /** Runs `edit`, waits until the first lane is `want`, then proves one entry and exact undo. */
  async function proves(page, id, want, what, edit) {
    const before = await model(page);
    const depth = await undoDepth(page);
    await edit();
    await until(async () => (JSON.stringify(await kicks(page, id)) === JSON.stringify(want)
      ? true : null), { ms: NOTE_MS, what });
    const entries = (await undoDepth(page)) - depth;
    const cells = await said(page, want[0] ?? 0);
    await undo(page);
    const exact = (await model(page)) === before;
    await page.evaluate(() => window.OSCILLA.studio.store.redo());
    const state = want.length ? 'zapnuto' : 'vypnuto';
    return { ok: entries === 1 && exact && cells[1] === state
      && (cells[0] === null || cells[0] === state), entries, exact, cells };
  }
  /** Leaves for another workspace and comes back: where the tab opens, nothing scrolled by hand. */
  async function reopen(page) {
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('playground'));
    await until(() => page.evaluate(() => window.OSCILLA.app.workspace === 'playground'),
      { ms: UI_MS, what: 'the tab is left' });
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('synth'));
  }
  /** What of the card shows in the room between its scroller's top and the keyboard. */
  const seen = (page) => page.evaluate(() => {
    const dock = document.querySelector('[data-osc="keyboard.handle"]');
    const ring = document.querySelector('[data-ring-surface]');
    if (!dock || !ring || !ring.getClientRects().length) return null;
    const floor = dock.getBoundingClientRect().top;
    const card = document.querySelector('[data-drums]').getBoundingClientRect();
    let sc = ring.parentElement;
    while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY)
      && sc.scrollHeight > sc.clientHeight + 1)) sc = sc.parentElement;
    // The room starts under whatever sticks to the scroller's top, read where the ring's column is.
    const box = ring.getBoundingClientRect();
    let ceil = sc ? sc.getBoundingClientRect().top : 0;
    const mid = box.left + box.width / 2;
    while (ceil < floor && !document.elementFromPoint(mid, ceil + 1).closest('[data-drums]')) {
      ceil += 1;
    }
    const names = (els) => els.map((e) => e.textContent.trim().slice(0, 24) || e.tagName);
    const drawn = (e) => e.getClientRects().length > 0;
    const rect = (e) => e.getBoundingClientRect();
    const controls = [...document.querySelectorAll('[data-drums] button, [data-drums] input, '
      + '[data-drums] select')].filter(drawn);
    const parts = [ring, document.querySelector('[data-drums-play]'),
      ...document.querySelectorAll('[data-ring-lane]')];
    return { width: Math.round(box.width), lanes: parts.length - 2,
      hidden: names(parts.filter((e) => rect(e).top < ceil - 1 || rect(e).bottom > floor + 1)),
      cut: names(controls.filter((e) => rect(e).top < ceil - 1 && rect(e).bottom > ceil + 1)),
      out: names(controls.filter((e) => rect(e).left < card.left - 0.5
        || rect(e).right > card.right + 0.5)),
      rows: [...document.querySelectorAll('[data-drums-grid] [role="row"]')]
        .filter((r) => rect(r).bottom <= floor).length,
      steps: document.querySelectorAll('[data-ring-grid] [role="gridcell"]').length,
      page: !!document.querySelector('[data-ring-page]'),
      scroll: document.scrollingElement.scrollWidth - window.innerWidth,
      open: dock.getAttribute('aria-expanded') };
  });
  const whole = (page, what) => {
    let last = null;
    return until(async () => {
      last = await seen(page);
      return last && !last.hidden.length && !last.cut.length && !last.out.length ? last : null;
    }, { ms: UI_MS, what }).catch((e) => { throw new Error(`${e.message} ${JSON.stringify(last)}`); });
  };

  def('rg-starter', async ({ page }) => {
    await page.locator('[data-drums-starter]').waitFor({ timeout: UI_MS });
    const depth = await undoDepth(page);
    await page.locator('[data-drums-starter]').click();
    await page.locator('[data-ring-surface]').waitFor({ timeout: UI_MS });
    const got = await page.evaluate(() => {
      const m = window.OSCILLA.studio.model;
      const c = m.timeline.clips.find((x) => x.kind === 'notes');
      return { voices: new Set(c.payload.notes.map((n) => n.note)).size,
        hits: document.querySelectorAll('[data-ring-hit]').length, notes: c.payload.notes.length,
        shapes: document.querySelectorAll('[data-ring-shape]').length, loop: m.timeline.loop };
    });
    return { ok: got.voices === 4 && got.hits === got.notes && got.shapes === 4
      && got.loop.enabled && (await undoDepth(page)) - depth === 1, ...got };
  });

  def('rg-whole', async ({ page, size }) => {
    await drumClip(page);
    await page.evaluate(() => document.querySelector('[data-clip-bars="2"]').click());
    await reopen(page);
    const s = await whole(page, 'rg-whole: the whole ring is in view as the tab opens');
    return { ok: s.lanes === 6 && s.width >= 320 && s.steps === 32 && s.page && s.scroll <= 0
      && s.open === 'false' && (size.touch || s.rows >= 4), ...s };
  });

  def('rg-fit', async ({ page, size }) => {
    if (size.touch) return { ok: true, only: 'desktop widths' };
    await drumClip(page);
    const at = {};
    for (const [width, height] of [[1280, 800], [1920, 1080], [1536, 1024]]) {
      await page.setViewportSize({ width, height });
      await reopen(page);
      const s = await whole(page, `rg-fit: nothing is cut at ${width} px`);
      at[width] = `${s.width} px, ${s.scroll}`;
      if (s.scroll > 0) return { ok: false, at };
    }
    return { ok: true, at };
  });

  def('rg-tap', async ({ page, size }) => {
    const id = await ready(page);
    const a = await proves(page, id, [6], 'rg-tap: the tapped step is on',
      async () => stroke(page, [await on(page, 6)], size.touch));
    const b = await proves(page, id, [], 'rg-tap: tapped again it is off',
      async () => stroke(page, [await on(page, 6)], size.touch));
    return { ok: a.ok && b.ok, a, b };
  });

  def('rg-move', async ({ page, size }) => {
    const rich = { len: 0.5, vel: 0.93, p: 0.5, r: 3 };
    const id = await ready(page, [hit(2, 60, rich), hit(9)]);
    const a = await proves(page, id, [5, 9], 'rg-move: the hit is on its new step',
      async () => stroke(page, await arc(page, 2, 5), size.touch));
    const kept = await page.evaluate((cid) => {
      const n = window.OSCILLA.studio.model.timeline.clips.find((c) => c.id === cid)
        .payload.notes[0];
      return [n.at, n.len, n.vel, n.p, n.r];
    }, id);
    const before = await model(page);
    await stroke(page, await arc(page, 5, 9), size.touch);
    const why = await until(async () => ((await live(page)).startsWith('Krok 10 už je obsazený')
      ? live(page) : null), { ms: UI_MS, what: 'rg-move: a taken step is refused aloud' });
    return { ok: a.ok && JSON.stringify(kept) === '[1.25,0.5,0.93,0.5,3]' && !!why
      && (await model(page)) === before, a, kept, why };
  });

  def('rg-paint', async ({ page, size }) => {
    const id = await ready(page);
    const a = await proves(page, id, [0, 1, 14, 15], 'rg-paint: every step passed is on',
      async () => stroke(page, await arc(page, 14, 17), size.touch));
    return { ok: a.ok, a };
  });

  def('rg-keys', async ({ page }) => {
    const id = await ready(page, [hit(0), hit(4)]);
    const first = await model(page);
    await page.locator('[data-ring-grid] [tabindex="0"]').focus();
    const step = async (keys, want) => {
      for (const k of keys) await page.keyboard.press(k);
      await until(async () => (JSON.stringify(await kicks(page, id)) === JSON.stringify(want)
        ? true : null), { ms: NOTE_MS, what: `rg-keys: ${keys.join(' ')}` });
    };
    const depth = await undoDepth(page);
    await page.keyboard.press('Home');
    await step(['Alt+ArrowRight'], [1, 4]);
    await step(['ArrowRight', 'Enter'], [1, 2, 4]);
    await step(['Alt+Shift+ArrowRight'], [2, 3, 5]);
    await step(['Delete'], [3, 5]);
    const focus = await page.evaluate(() => {
      const a = document.activeElement;
      return a && a.closest('[data-ring-grid]') ? a.getAttribute('aria-label') : null;
    });
    const entries = (await undoDepth(page)) - depth;
    for (let i = 0; i < 4; i += 1) await undo(page);
    return { ok: entries === 4 && focus === 'Kopák, krok 3, vypnuto'
      && (await model(page)) === first, entries, focus };
  });

  def('rg-tools', async ({ page, size }) => {
    const id = await ready(page, [hit(2), hit(7)]);
    const press = async (sel) => {
      const b = page.locator(`[data-drums-tools] ${sel}`);
      if (size.touch) await b.tap(); else await b.click();
    };
    // The hit of step 3 is chosen as a long press or a right click does; then each edit is a tap.
    const p = await on(page, 2);
    await page.evaluate((pt) => document.elementFromPoint(pt.x, pt.y).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: pt.x,
        clientY: pt.y })), p);
    const inRow = await until(() => page.evaluate(() => {
      const a = document.activeElement;
      return a && a.closest('[data-step-detail]') ? a.textContent : null;
    }), { ms: UI_MS, what: 'rg-tools: the detail row has the focus' });
    const nudged = await proves(page, id, [3, 7], 'rg-tools: the hit moved by a tap',
      () => press('[data-step-nudge="1"]'));
    await press('[data-step-menu="accent"]');
    const accent = await until(() => page.evaluate((cid) => window.OSCILLA.studio.model.timeline
      .clips.find((c) => c.id === cid).payload.notes[0].vel === 1 || null, id),
    { ms: NOTE_MS, what: 'rg-tools: the accent is in the model' });
    const rotated = await proves(page, id, [4, 8], 'rg-tools: the lane rotated by a tap',
      () => press('[data-step-rotate="1"]'));
    const before = await model(page);
    await page.locator('[data-drums-tools] [data-step-even]').selectOption('5');
    const shown = await until(() => previewed(page), { ms: UI_MS,
      what: 'rg-tools: the spread is shown first' });
    const untouched = (await model(page)) === before;
    const spread = await proves(page, id, [1, 4, 8, 11, 14], 'rg-tools: five even hits',
      () => press('[data-step-spread]'));
    await put(page, id, [hit(1), hit(4), hit(6, 62)]);
    const cleared = await proves(page, id, [], 'rg-tools: the lane cleared by a tap',
      () => press('[data-step-clear]'));
    const after = await page.evaluate(() => ({
      off: document.querySelector('[data-step-clear]').disabled,
      focus: !!document.activeElement.closest('[data-drums-tools]'),
      help: document.querySelector('[data-step-help]').textContent }));
    const others = JSON.stringify(await notesOf(page, id)) === '[[1.5,62]]';
    return { ok: !!inRow && nudged.ok && !!accent && rotated.ok && shown === 5 && untouched
      && spread.ok && cleared.ok && others && after.off && after.focus
      && /Tah od úderu jej přesune/.test(after.help),
    inRow, nudged, rotated, shown, untouched, spread, cleared, others, after };
  });

  /** Pointer events of a held finger; the ring keeps the drag until it is released. */
  const finger = (page, type, p, id = 9) => page.evaluate(({ ty, pt, pid }) => document
    .elementFromPoint(pt.x, pt.y).dispatchEvent(new PointerEvent(ty, { bubbles: true,
      cancelable: true, pointerId: pid, pointerType: 'touch', isPrimary: pid === 9,
      clientX: pt.x, clientY: pt.y, button: ty === 'pointermove' ? -1 : 0,
      buttons: ty === 'pointerup' ? 0 : 1 })), { ty: type, pt: p, pid: id });
  const previewed = (page) => page.evaluate(() => document.querySelectorAll(
    '[data-ring-preview] circle').length);

  def('rg-cancel', async ({ page }) => {
    const id = await ready(page, [hit(2)]);
    await page.locator('[data-ring-grid] [tabindex="0"]').focus();
    const before = await model(page);
    const depth = await undoDepth(page);
    const held = [];
    for (const end of ['finger', 'escape']) {
      await finger(page, 'pointerdown', await on(page, 2));
      await finger(page, 'pointermove', await on(page, 6));
      held.push(await previewed(page));
      if (end === 'finger') await finger(page, 'pointerdown', await on(page, 10), 10);
      else await page.keyboard.press('Escape');
      held.push(await previewed(page));
      await finger(page, 'pointerup', await on(page, 6));
    }
    return { ok: held[0] > 0 && held[1] === 0 && held[2] > 0 && held[3] === 0
      && (await model(page)) === before && (await undoDepth(page)) === depth
      && JSON.stringify(await kicks(page, id)) === '[2]', held };
  });

  /** What the lane buttons, the sound editor and the clip say. */
  const chosen = (page) => page.evaluate(() => [
    document.querySelector('[data-ring-lane][aria-pressed="true"]').textContent,
    document.querySelector('[data-drums-sound]').value,
    JSON.stringify(window.OSCILLA.studio.model)].join('|'));

  def('rg-two', async ({ page, size, browserName, context }) => {
    await ready(page, [hit(8), hit(1, 62)]);
    // The ring's lower half and the grid's upper rows, both in view.
    await page.evaluate(() => document.querySelector('[data-drums-grid] [data-lane="1"]')
      .scrollIntoView({ block: 'center' }));
    await settle(page, '[data-drums-grid] [data-lane="1"]');
    const a = await on(page, 8);
    const b = await centre(page, '[data-drums-grid] [data-lane="1"][data-step="1"]');
    const before = await chosen(page);
    const depth = await undoDepth(page);
    let held = null;
    if (size.touch && browserName === 'chromium') {
      const cdp = await context.newCDPSession(page);
      const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type,
        touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) });
      const by = (p, x, y) => ({ x: p.x + x, y: p.y + y });
      await send('touchStart', [a]);
      await send('touchMove', [by(a, -20, -10)]);
      held = await previewed(page);
      await send('touchStart', [by(a, -20, -10), b]);
      for (let i = 1; i <= 6; i += 1) {
        await send('touchMove', [by(a, -20 - 10 * i, -10 - 5 * i), by(b, 14 * i, 0)]);
      }
      await send('touchEnd', []);
    } else {
      await finger(page, 'pointerdown', a);
      await finger(page, 'pointermove', await on(page, 9));
      held = await previewed(page);
      await finger(page, 'pointerdown', b, 10);
      await finger(page, 'pointermove', await on(page, 7));
      await finger(page, 'pointermove', await on(page, 6));
      await finger(page, 'pointerup', await on(page, 6));
      await finger(page, 'pointerup', b, 10);
    }
    const free = await until(async () => ((await previewed(page)) === 0 ? true : null),
      { ms: UI_MS, what: 'rg-two: nothing is held' });
    return { ok: held > 0 && !!free && (await chosen(page)) === before
      && (await undoDepth(page)) === depth, held };
  });

  def('rg-lost', async ({ page }) => {
    const id = await ready(page, [hit(2)]);
    const lost = [];
    for (const how of ['capture', 'blur']) {
      await finger(page, 'pointerdown', await on(page, 2));
      await finger(page, 'pointermove', await on(page, 6));
      const held = await previewed(page);
      await page.evaluate((h) => {
        if (h === 'blur') window.dispatchEvent(new Event('blur'));
        else {
          document.querySelector('[data-ring-surface]').dispatchEvent(
            new PointerEvent('lostpointercapture', { pointerId: 9, bubbles: true }));
        }
      }, how);
      const step = how === 'blur' ? 11 : 12;
      await put(page, id, [hit(2), hit(step)]);
      const drawn = await until(() => page.evaluate((s) => (document.querySelector(
        `[data-ring-hit="0:${s}"]`) && !document.querySelector('[data-ring-preview] circle'))
        || null, step), { ms: UI_MS, what: `rg-lost: after ${how} the views draw again` });
      lost.push(held > 0 && !!drawn);
      await finger(page, 'pointerup', await on(page, 6));
    }
    return { ok: lost.every(Boolean) && JSON.stringify(await kicks(page, id)) === '[2,11]', lost };
  });

  def('rg-browse', async ({ page, size, browserName, context }) => {
    if (!size.touch || browserName !== 'chromium') {
      return { ok: true, skipped: 'a real touch scroll needs chromium on the phone' };
    }
    await ready(page, [hit(2)]);
    const cell = '[data-drums-grid] [data-lane="3"][data-step="4"]';
    await settle(page, cell);
    const before = await chosen(page);
    const p = await centre(page, cell);
    const top = () => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top,
      cell);
    const t0 = await top();
    const cdp = await context.newCDPSession(page);
    const send = (type, y) => cdp.send('Input.dispatchTouchEvent', { type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y }] });
    await send('touchStart', p.y);
    for (let i = 1; i <= 8; i += 1) await send('touchMove', p.y - 12 * i);
    await send('touchEnd', 0);
    const scrolled = await until(async () => (t0 - (await top()) > 30 ? true : null),
      { ms: UI_MS, what: 'rg-browse: the finger scrolls the page' });
    const same = (await chosen(page)) === before;
    await settle(page, cell);
    await page.locator(cell).tap(); // and a tap there chooses its lane
    const tapped = await until(async () => ((await chosen(page)).startsWith('Hi-hat zavřený|')
      ? true : null), { ms: UI_MS, what: 'rg-browse: a tap chooses the lane' });
    return { ok: !!scrolled && same && !!tapped, same };
  });

  def('rg-held', async ({ page }) => {
    const id = await ready(page, [hit(2)]);
    await finger(page, 'pointerdown', await on(page, 2));
    await finger(page, 'pointermove', await on(page, 6));
    const drawn = () => page.evaluate(() => ['preview', 'shapes', 'hits', 'grid']
      .map((n) => document.querySelector(`[data-ring-${n}]`).innerHTML).join('|'));
    const before = await drawn();
    await put(page, id, [hit(2), hit(8, 62)]);
    const still = (await drawn()) === before;
    await finger(page, 'pointerup', await on(page, 6));
    const notes = await until(async () => {
      const n = await notesOf(page, id);
      return JSON.stringify(n) === '[[1.5,60],[2,62]]' ? n : null;
    }, { ms: NOTE_MS, what: 'rg-held: the release moves the hit and keeps the other edit' });
    return { ok: still && !!notes, still, notes };
  });

  def('rg-scroll', async ({ page, size, browserName, context }) => {
    const id = await ready(page, [hit(4)]);
    // What a finger is told where it lands: the band keeps it, everything else is the page's.
    const actions = await page.evaluate(() => {
      const r = document.querySelector('[data-ring-surface]').getBoundingClientRect();
      const at = (x, y) => {
        for (let e = document.elementFromPoint(x, y); e; e = e.parentElement) {
          const t = getComputedStyle(e).touchAction;
          if (t !== 'auto') return t;
        }
        return 'auto';
      };
      const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      return { centre: at(c.x, c.y), corner: at(r.left + 4, r.bottom - 4),
        band: at(c.x + (r.width / 340) * 112, c.y) };
    });
    const told = !/none/.test(actions.centre) && !/none/.test(actions.corner)
      && actions.band === 'none';
    if (!size.touch || browserName !== 'chromium') return { ok: told, actions };
    const cdp = await context.newCDPSession(page);
    const top = () => page.evaluate(() => {
      let e = document.querySelector('[data-ring-surface]');
      while (e && !(/(auto|scroll)/.test(getComputedStyle(e).overflowY)
        && e.scrollHeight > e.clientHeight + 1)) e = e.parentElement;
      return (e || document.scrollingElement).scrollTop;
    });
    const swipe = async (from, dy) => {
      const send = (type, y) => cdp.send('Input.dispatchTouchEvent', { type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: from.x, y }] });
      await send('touchStart', from.y);
      for (let i = 1; i <= 8; i += 1) await send('touchMove', from.y + (dy * i) / 8);
      await send('touchEnd', 0);
    };
    const before = await model(page);
    const t0 = await top();
    await swipe(await centre(page, '[data-ring-surface]'), -90);
    const scrolled = await until(async () => ((await top()) - t0 > 30 ? true : null),
      { ms: UI_MS, what: 'rg-scroll: a finger through the centre scrolls the page' });
    const same = (await model(page)) === before;
    await settle(page, '[data-ring-surface]');
    const t1 = await top();
    await swipe(await on(page, 4), 60); // from three o'clock down the band: the hit follows
    const moved = await until(async () => {
      const k = await kicks(page, id);
      return k.length === 1 && k[0] > 4 ? k : null;
    }, { ms: NOTE_MS, what: 'rg-scroll: a finger on the band moves the hit' });
    return { ok: told && !!scrolled && same && !!moved && Math.abs((await top()) - t1) < 1,
      actions, scrolled, same, moved };
  });

  def('rg-select', async ({ page, size }) => {
    await ready(page);
    const now = () => page.evaluate(() => ({
      lane: Number(document.querySelector('[data-ring-lane][aria-pressed="true"]').dataset
        .ringLane),
      row: document.querySelector('[data-ring-grid] [role="row"]').getAttribute('aria-label'),
      sound: document.querySelector('[data-drums-sound]').selectedIndex,
      knob: document.querySelector('[data-drums-knobs] [data-knob]').dataset.knob }));
    const is = (i, name, knob, what) => until(async () => {
      const n = await now();
      return (n.lane === i && n.sound === i && n.row === name && n.knob.startsWith(knob)) || null;
    }, { ms: UI_MS, what: `rg-select: ${what}` });
    const act = async (sel) => {
      const el = page.locator(sel);
      await el.scrollIntoViewIfNeeded();
      if (size.touch) await el.tap();
      else {
        await el.focus();
        await page.keyboard.press('Enter');
      }
    };
    await act('[data-ring-lane="1"]');
    const a = await is(1, 'Virbl', 'perc.snare', 'the chosen lane turns the sound editor');
    await act('[data-drum-pad="3"]');
    const b = await is(3, 'Hi-hat zavřený', 'perc.hatClosed', 'the struck pad chooses its lane');
    // The strike armed the keys: nothing plays, so nothing may look as if it did.
    const armed = await until(() => page.evaluate(() => window.OSCILLA.studio.transport.armed
      || null), { ms: SOUND_MS, what: 'rg-select: the strike arms the keys' });
    const still = await page.evaluate(() => new Promise((done) => {
      let frames = 0;
      let moved = false;
      const look = () => {
        moved = moved || document.querySelector('[data-ring-hand]').getAttribute('visibility')
          === 'visible' || !!document.querySelector('[data-drums] [aria-current="step"]')
          || document.querySelector('[data-drums-play]').textContent !== 'Přehrát';
        frames += 1;
        if (frames < 12) requestAnimationFrame(look); else done(!moved);
      };
      requestAnimationFrame(look);
    }));
    await page.locator('[data-drums-sound]').selectOption({ index: 2 });
    const c = await is(2, 'Tlesk', 'perc.clap', 'the picked sound chooses its lane');
    return { ok: !!(a && b && c && armed) && still, still, last: await now() };
  });

  def('rg-header', async ({ page, size }) => {
    const id = await ready(page, [hit(0)]);
    const summary = () => page.evaluate(() => document.querySelector('[data-clip-summary]')
      .textContent);
    const plain = await summary();
    if (size.touch) await page.locator('[data-clip-summary]').tap();
    const doc = () => page.evaluate((cid) => {
      const m = window.OSCILLA.studio.model;
      const c = m.timeline.clips.find((x) => x.id === cid);
      return { tempo: m.transport.tempo, swing: (c.payload.grid || {}).swing || 0,
        beats: c.musical.durationBeats, loop: m.timeline.loop.enabled
          && Math.abs(m.timeline.loop.end - c.start - c.duration) < 1e-6 };
    }, id);
    const becomes = (want, what) => until(async () => {
      const d = await doc();
      return Object.entries(want).every(([k, v]) => d[k] === v) && d.loop ? d : null;
    }, { ms: UI_MS, what: `rg-header: ${what}` });
    const before = await model(page);
    const depth = await undoDepth(page);
    const type = async (sel, v) => {
      await page.locator(sel).fill(v);
      await page.locator(sel).blur();
    };
    await type('[data-clip-tempo]', '96');
    await becomes({ tempo: 96 }, 'the tempo, the loop still the clip');
    await type('[data-clip-swing]', '30');
    await becomes({ swing: 0.3 }, 'the swing');
    await page.locator('[data-clip-bars="2"]').click();
    await becomes({ beats: 8 }, 'two bars');
    const full = await summary();
    const entries = (await undoDepth(page)) - depth;
    for (let i = 0; i < 3; i += 1) await undo(page);
    const exact = (await model(page)) === before;
    await page.locator('[data-clip-bars="2"]').click();
    await becomes({ beats: 8 }, 'two bars again');
    await put(page, id, [hit(0), hit(20)]);
    const long = await model(page);
    await page.locator('[data-clip-bars="1"]').click();
    const why = await until(() => page.evaluate(() => {
      const t = window.OSCILLA.app.synth.status;
      return /by ztratilo 1 notu/.test(t) ? t : null;
    }), { ms: UI_MS, what: 'rg-header: a shortening that loses a note is refused aloud' });
    const kept = (await model(page)) === long;
    if (size.touch) await page.locator('[data-clip-summary]').tap();
    return { ok: entries === 3 && exact && !!why && kept && plain === '120 BPM · 1 takt'
      && full === '96 BPM · 2 taktySwing (%): 30', entries, exact, why, kept, plain, full };
  });

  def('rg-while', async ({ page }) => {
    const id = await ready(page);
    await page.evaluate((cid) => window.OSCILLA.studio.store.dispatch({ type: 'CLIP_UPDATE',
      clipId: cid, payload: { grid: { stepBeats: 0.25, swing: 0.3, seed: 0 },
        notes: Array.from({ length: 16 }, (_, i) => ({ at: i / 4, note: 60, len: 0.1,
          vel: 0.7 })) } }), id);
    const out = {};
    let ok = true;
    for (const [name, tempo, bars, sel, value, beats] of [
      ['tempo up', 120, 1, '[data-clip-tempo]', '180', 4],
      ['tempo down', 120, 1, '[data-clip-tempo]', '60', 4],
      ['4 bars to 1', 120, 4, '[data-clip-bars="1"]', null, 4],
      ['1 bar to 2', 120, 1, '[data-clip-bars="2"]', null, 8]]) {
      const run = () => page.evaluate((o) => new Promise((done) => {
        const s = window.OSCILLA.studio;
        const use = (q, v) => {
          const el = document.querySelector(q);
          if (v === null) {
            if (el.getAttribute('aria-pressed') !== 'true') el.click();
          } else {
            el.value = v;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        };
        const end = performance.now() + o.ms;
        const play = document.querySelector('[data-drums-play]');
        use(`[data-clip-bars="${o.bars}"]`, null);
        use('[data-clip-tempo]', String(o.tempo));
        play.click();
        const heard = new Map(); // startTime -> beat; what was cancelled before its time leaves
        let edited = 0;
        let editedAt = 0;
        let hidden = 0;
        let started = false;
        let seenAt = performance.now();
        let stall = 0;
        const look = () => {
          stall = Math.max(stall, performance.now() - seenAt);
          seenAt = performance.now();
          const t = s.transport;
          const d = t.debugInfo();
          const now = window.OSCILLA.engine.ctx.currentTime;
          for (const k of [...heard.keys()]) if (k > now) heard.delete(k);
          for (const x of d.onsets) heard.set(x.startTime, x.beat);
          const h = d.playhead;
          const beat = h && h.playing ? (h.position * s.model.transport.tempo) / 60 : null;
          const shown = document.querySelector('[data-ring-hand]').getAttribute('visibility')
            === 'visible';
          if (beat !== null && shown) started = true;
          if (started && (beat === null || !shown)) hidden += 1;
          if (!edited && beat !== null && beat > 4 * o.bars - 0.8) {
            use(o.sel, o.value);
            edited = performance.now();
            editedAt = now;
            // What the edit cancelled was never heard, however late the next frame comes.
            for (const k of [...heard.keys()]) if (k > now) heard.delete(k);
            for (const x of t.debugInfo().onsets) heard.set(x.startTime, x.beat);
          }
          if ((edited && performance.now() - edited > 2600) || performance.now() > end) {
            const tempoNow = s.model.transport.tempo;
            const clip = s.model.timeline.clips.find((c) => c.kind === 'notes');
            const plays = t.playhead().playing;
            play.click();
            done({ stall: Math.round(stall), late: d.skippedLate, edited: !!edited, hidden, plays, tempo: tempoNow,
              beats: clip.musical.durationBeats,
              // From four bars the head lands in the first one: its silence before is no gap.
              heard: [...heard].filter(([k]) => k <= now && (o.bars === 1 || k > editedAt)).sort((a, b) => a[0] - b[0]) });
          } else requestAnimationFrame(look);
        };
        look();
      }), { tempo, bars, sel, value, ms: END_MS });
      const stopped = () => until(() => page.evaluate(() => !window.OSCILLA.studio.transport
        .playing || null), { ms: SOUND_MS, what: `rg-while: ${name}: Stop` });
      // A page that stood still for longer than the look-ahead (a loaded host) schedules nothing
      // meanwhile and this reading misses what came and went: that run is made again, twice at
      // most, and a third such run is judged for order and doubles, not for what the stall lost.
      // The rule itself is proven without a clock in tests/unit/clip-loop.test.mjs.
      let r = await run();
      await stopped();
      for (let n = 0; n < 2 && r.stall > STALL_MS; n += 1) {
        r = await run();
        await stopped();
      }
      const step = (b) => Math.floor(b * 4 + 1e-6);
      // The hits are the first bar's sixteen: each is followed by the next one, the last by the
      // first of the next pass (or, in a longer loop, after its silent bars).
      const lost = r.stall > STALL_MS ? 8 : 1; // steps on, at most
      const order = r.heard.every(([, b], i) => {
        const on = i ? (step(b) - step(r.heard[i - 1][1]) + 16) % 16 : 1;
        return on >= 1 && on <= lost;
      });
      const late = r.heard.slice(1).map(([t], i) => t - r.heard[i][0]);
      const longest = Math.max(...late);
      const slowest = (60 / Math.min(tempo, r.tempo)) * 0.25 * 1.3 + 0.01;
      const gap = lost > 1 ? (8 * 0.25 * 60) / Math.min(tempo, r.tempo) : 0;
      const silent = beats === 8 ? (4.25 * 60) / r.tempo : 0; // the second bar has no hits
      out[name] = { n: r.heard.length, hidden: r.hidden, longest, plays: r.plays, order, stall: r.stall,
        late: r.late };
      ok = ok && r.edited && r.plays && !r.hidden && order && r.beats === beats
        && longest <= Math.max(slowest, silent, gap) && r.heard.length > 12;
    }
    return { ok, ...out };
  });

  def('rg-follow', async ({ page, size }) => {
    await ready(page, [hit(0)]);
    await page.locator('[data-clip-bars="4"]').evaluate((b) => b.click());
    await page.locator('[data-drums-pads]').scrollIntoViewIfNeeded();
    const label = () => page.evaluate(() => document.querySelector('[data-step-page-label]')
      .textContent);
    const shown = await label();
    await page.evaluate(() => document.querySelector('[data-drums-play]').click());
    await until(async () => ((await label()) !== shown ? true : null),
      { ms: END_MS, what: 'rg-follow: the grid follows the playhead to its next page' });
    const r = await page.evaluate(() => {
      const say = () => document.querySelector('[data-step-page-label]').textContent;
      const fire = (t) => document.querySelector('[data-drum-pad="1"]').dispatchEvent(
        new PointerEvent(t, { bubbles: true, pointerId: 5, pointerType: 'touch' }));
      const a = say();
      fire('pointerdown');
      fire('pointerup');
      return [a, say(), document.querySelector('[data-ring-lane][aria-pressed="true"]')
        .textContent];
    });
    await page.evaluate(() => document.querySelector('[data-drums-play]').click());
    return { ok: r[0] === r[1] && r[0] !== shown && r[2] === 'Virbl', shown, r, touch: size.touch };
  });

  def('rg-play', async ({ page, size }) => {
    const id = await ready(page);
    await page.locator('[data-drums-play]').click();
    const angle = () => page.evaluate(() => {
      const h = document.querySelector('[data-ring-hand]');
      return h.getAttribute('visibility') === 'visible'
        ? h.transform.baseVal.getItem(0).angle : null;
    });
    const a0 = await until(async () => {
      const a = await angle();
      return a > 22.5 ? { a } : null; // past the first step: the transport's start is over
    }, { ms: SOUND_MS, what: 'rg-play: the hand shows' });
    await page.evaluate(() => {
      window.ringWrites = {};
      window.ringObserver = new MutationObserver((list) => {
        for (const m of list) {
          const k = m.type === 'attributes' ? m.attributeName
            : m.target.hasAttribute('data-ring-scale') ? 'page-arc' : m.type;
          window.ringWrites[k] = (window.ringWrites[k] || 0) + 1;
        }
      });
      window.ringObserver.observe(document.querySelector('[data-step-ring]'), { subtree: true,
        childList: true, attributes: true, characterData: true });
    });
    const turned = await until(async () => {
      const a = await angle();
      return a !== null && Math.abs(a - a0.a) > 90 ? { a } : null;
    }, { ms: PLAYHEAD_MS, what: 'rg-play: the hand turns' });
    const writes = await page.evaluate(() => {
      window.ringObserver.disconnect();
      return window.ringWrites;
    });
    // The hand turns through its SVG transform object; an engine may report that as an attribute.
    // The arc of the grid's page is drawn again when the grid follows the playhead to a new page.
    const only = Object.keys(writes).every((k) => ['transform', 'aria-current', 'data-due',
      'page-arc'].includes(k)) && writes['aria-current'] > 0;
    // The hand is where the transport is: within a step of the position read beside it.
    const apart = await page.evaluate(() => {
      const s = window.OSCILLA.studio;
      const at = s.transport.playhead().position;
      const deg = document.querySelector('[data-ring-hand]').transform.baseVal.getItem(0).angle;
      const d = Math.abs(deg - ((at * s.model.transport.tempo) / 60 / 4) * 360) % 360;
      return Math.min(d, 360 - d);
    });
    const silent = (await sources(page)) === 0;
    await settle(page, '[data-ring-surface]'); // Play may have been scrolled to
    await stroke(page, [await on(page, 6)], size.touch);
    const heard = await until(async () => ((await sources(page)) > 0 ? true : null),
      { ms: END_MS, what: 'rg-play: the step switched on sounds on its next pass' });
    const flashed = await until(() => page.evaluate(() => !!document.querySelector(
      '[data-ring-due="6"][data-due]')), { ms: END_MS, what: 'rg-play: its hit is marked due' });
    await page.locator('[data-drums-play]').click();
    const hidden = await until(async () => ((await angle()) === null
      && (await page.evaluate(() => !document.querySelector('[data-step-ring] [data-due], '
        + '[data-step-ring] [aria-current]'))) ? true : null),
    { ms: SOUND_MS, what: 'rg-play: Stop hides the hand and the marks' });
    return { ok: !!turned && apart < 22.5 && silent && only && !!heard && !!flashed && !!hidden
      && JSON.stringify(await kicks(page, id)) === '[6]', apart, silent, writes };
  });

  def('rg-calm', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page, [hit(0), hit(4), hit(8), hit(12)]);
    await page.locator('[data-drums-play]').click();
    const seenAt = new Set();
    const due = await until(() => page.evaluate(() => {
      const h = document.querySelector('[data-ring-due][data-due]');
      return h ? { opacity: getComputedStyle(h).opacity } : null;
    }), { ms: SOUND_MS, what: 'rg-calm: a hit is due' });
    await until(async () => {
      seenAt.add(await page.evaluate(() => document.querySelector('[data-ring-hand]').transform
        .baseVal.getItem(0).angle));
      return seenAt.size >= 5 ? true : null;
    }, { ms: PLAYHEAD_MS, what: 'rg-calm: the hand steps' });
    await page.locator('[data-drums-play]').click();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const steps = [...seenAt].every((a) => Math.abs(a / 22.5 - Math.round(a / 22.5)) < 1e-3);
    return { ok: due.opacity === '0' && steps, due, seen: [...seenAt] };
  });

  def('rg-dock', async ({ page }) => {
    await ready(page);
    const handle = '[data-osc="keyboard.handle"]';
    const open = () => page.evaluate((h) => {
      const b = document.querySelector(h);
      return b && b.getClientRects().length ? b.getAttribute('aria-expanded') : 'docked';
    }, handle);
    const tab = async (id) => {
      await page.evaluate((t) => document.querySelector(`#osc-synth-tab-${t}`).click(), id);
      await until(() => page.evaluate((t) => document.querySelector(`#osc-synth-tab-${t}`)
        .getAttribute('aria-selected') === 'true', id), { ms: UI_MS, what: `rg-dock: tab ${id}` });
    };
    const is = (want, what) => until(async () => ((await open()) === want ? want : null),
      { ms: UI_MS, what: `rg-dock: ${what}` });
    await tab('panel');
    await is('docked', 'the Panel tab keeps its keys docked');
    await tab('drums');
    await is('false', 'the Drums tab folds them');
    await page.locator(handle).click();
    await is('true', 'the user unfolds them');
    await tab('panel');
    await is('docked', 'leaving gives back the state from before');
    await tab('drums');
    const back = await is('true', 'the choice is found again');
    await page.locator(handle).click();
    await is('false', 'and folds again');
    return { ok: back === 'true' };
  });

  def('rg-midi', async ({ page, size }) => {
    await ready(page, [hit(0), hit(4), hit(10), hit(2, 66), hit(14, 66)]);
    const before = await model(page);
    const depth = await undoDepth(page);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: UI_MS }),
      page.locator('[data-osc="synth.drums.midi"]')[size.touch ? 'tap' : 'click']()]);
    const smf = readSmf(fs.readFileSync(await dl.path()));
    const tempo = await page.evaluate(() => window.OSCILLA.studio.model.transport.tempo);
    // Channel 10, the General MIDI bass drum (36) and closed hi-hat (42), at the ring's steps.
    const ons = smf.ons.map((o) => o.join(':')).sort();
    const want = [[0, 36], [1, 36], [2.5, 36], [0.5, 42], [3.5, 42]].map(([at, n]) => `${at}:10:${n}`)
      .sort();
    return { ok: smf.format === 0 && ons.join() === want.join()
      && Math.abs(6e7 / smf.tempo - tempo) < 0.01 && /\.mid$/.test(dl.suggestedFilename())
      && (await model(page)) === before && (await undoDepth(page)) === depth,
    ons, tempo: 6e7 / smf.tempo, name: dl.suggestedFilename() };
  });

  def('rg-axe', async ({ page }) => {
    await ready(page, [hit(0, 60, { vel: 1 }), hit(0, 62), hit(4, 62), hit(6, 66), hit(10, 70)]);
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const found = {};
    for (const theme of ['dark', 'light']) {
      let last = null;
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      // Polled: the page's colours change over a transition.
      found[theme] = await until(async () => {
        last = await page.evaluate(async () => (await window.axe.run('[data-drums]', {
          runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations
          .map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join('; ')}`));
        return last.length ? null : 'clean';
      }, { ms: UI_MS, what: `rg-axe: the ${theme} theme is clean` }).catch(() => last);
    }
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    return { ok: found.dark === 'clean' && found.light === 'clean', ...found };
  });

  def('no-console-errors', async ({ errors }) => ({ ok: errors.length === 0,
    errors: errors.slice(0, 4) }));
  return checks;
}

// ------------------------------------------------------------------------------ runner
async function runLeg(browserName, base, size) {
  const browser = await playwright[browserName].launch(LAUNCH[browserName]);
  const results = {};
  try {
    const context = await browser.newContext({ viewport: size.viewport, hasTouch: size.touch });
    const errors = [];
    context.on('page', (pg) => {
      pg.on('pageerror', (e) => errors.push(String(e)));
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    });
    const page = await openDrums(context, base);
    for (const { name, fn } of defineChecks()) {
      if (ONLY && !ONLY.has(name)) continue;
      const t0 = Date.now();
      try {
        const v = await bounded(fn({ page, context, base, browserName, errors, size }),
          { ms: CHECK_MS, what: `${name} finishes` });
        results[name] = { ...v, ms: Date.now() - t0 };
      } catch (e) {
        results[name] = { ok: false, detail: String(e.message || e).split('\n')[0],
          ms: Date.now() - t0 };
      }
    }
    await context.close().catch(() => {});
  } finally {
    await browser.close();
  }
  return results;
}

(async () => {
  const known = defineChecks().map((c) => c.name);
  const unknown = ONLY ? [...ONLY].filter((n) => !known.includes(n)) : [];
  if (unknown.length) {
    console.error(`unknown --only check(s) ${unknown.join(', ')}; known: ${known.join(', ')}`);
    process.exit(2);
  }
  await RUN.ready();
  if (!fs.existsSync(DIST)) {
    console.error(`missing ${DIST}: run npm run build`);
    process.exit(2);
  }
  const server = RUN.origins.includes('http')
    ? await serveDist(DIST, { prefix: 'oscilla-step-ring-' }) : null;
  let failed = 0;
  try {
    for (const b of RUN.browsers) {
      for (const o of RUN.origins) {
        const base = o === 'file' ? pathToFileURL(DIST).href : server.url;
        for (const size of SIZES) {
          const key = `${b}/${o}/${size.name}`;
          const t0 = Date.now();
          const res = await runLeg(b, base, size);
          const names = Object.keys(res);
          RUN.reportLeg({ leg: key, checks: names.length });
          const bad = names.filter((n) => !res[n].ok);
          failed += bad.length;
          console.log(`${bad.length ? 'FAIL' : 'PASS'} ${key}/step-ring: ${names.length
            - bad.length}/${names.length} checks (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
          for (const n of names) {
            const line = JSON.stringify(res[n]).slice(0, 600);
            console.log(`   ${res[n].ok ? 'ok' : 'x '} ${n}: ${line}`);
          }
        }
      }
    }
  } finally {
    if (server) server.close();
  }
  process.exit(failed ? 1 : 0);
})();
