#!/usr/bin/env node
// suite-pace: shared (navigation, history and focus; audio read only as a held level, no clock)
// OSCILLA unsaved-work guard and workspace navigation history (ledger W2, W4; ADR 0045) on the
// built dist/index.html in chromium, firefox and webkit, from file:// and from a
// GitHub-Pages-like sub-path (http://127.0.0.1:<port>/oscilla/), every check on both.
//
//   node tests/browser/navigation.cjs [--dist dist/index.html] [--browsers chromium,firefox,webkit]
//        [--origins file,http] [--only name1,name2] [--json out.json]   (or OSC_BROWSERS=...)
//        [--viewport 1536x1024]   (the page size of the run; 390x844 is the phone)
//
// Checks (asserted):
//   guard-studio      a clean page registers no beforeunload listener and a reload asks
//                     nothing; unsaved Studio changes register exactly one and a reload asks
//                     (the browser's own beforeunload dialog; dismissed, the page and its work
//                     stay); after Save the listener is gone and a reload asks nothing
//   guard-measure     a completed TEST CONTEXT measurement that is not saved arms the guard and
//                     shows "unsaved result" in the Experiment panel; a reload asks; Save
//                     disarms it and hides the indicator; a level calibration (page memory
//                     only) arms it until it is cleared
//   history           every workspace switch through the nav is one history entry; Back and
//                     Forward move between the workspaces, focus lands on the workspace heading,
//                     no notification is raised, a changed instrument setting and unsaved Studio
//                     changes survive Back / Forward, and the guard asks nothing for them; a
//                     reload reopens the workspace the address names
//   open-every-workspace  a fresh page at `#m=<id>` opens each of the thirteen workspaces; the
//                     Experiments list loads, About sets its title
//   hashchange-mode   a hash set after load moves the workspace AND the V1 mode together
//                     (`m=learn` → Learn, `m=dual` → Synthesis/dual, `m=sweep` → Playground/sweep)
//   precedence        `#m=studio&st=…&sv=…&mr=…` opens STUDIO with the template and view and
//                     still loads the recipe into MEASURE; `#m=learn&mr=…` opens Learn
//   copy-link         Copy config URL keeps `mr` and the Studio keys and names the workspace; the
//                     copied URL reopens the same workspace, template, view and recipe; after a
//                     `m=learn` link and a switch to Playground it writes `m=playground`
//   lab-state-round-trip  (C018) a custom preset, a History recall and the copied config link
//                     opened in a fresh page each restore the Filter, Envelope, Additive and pan
//                     settings after they were changed, the Pan slider and the phase-offset
//                     field included (a slider touch after the link keeps the restored pan;
//                     the link also at 390x844);
//                     the link toast (or the copy dialog) names what it restores and that
//                     the sequence is not included
//   guard-saved-metadata  after a save, a name typed and not stored, a failed "Update name and
//                     notes" and a rename being typed in Experiments each arm the guard
//   guard-memory-store    with IndexedDB refused, a saved experiment and a saved Studio project
//                     (page memory only) arm the guard and a reload asks
//   seq-unsaved-guard  (C019, finding persist-7) a fresh page and a lab-only edit (Filter,
//                     Envelope, the instrument waveform the sequence follows) arm nothing; a
//                     block added through the Add menu arms the guard with "sequencer: Unsaved
//                     sequence", shows "neuložená sekvence" in the panel, and a reload asks and
//                     keeps the block; Export config disarms it, a reload asks nothing, and the
//                     exported file imported back restores the sequence with the guard quiet; a
//                     Tempo change through its select arms it again, and choosing the saved tempo
//                     again disarms it
//   refused-link-not-in-history  a refused Studio or recipe link (as a new hash or at load) is
//                     replaced in the address: Back never opens it
//   nav-links         each nav href is `#m=<id>` and opens that workspace on a fresh page; a
//                     modified click is left to the browser
//   anchor            the skip link moves focus to the main region with no history entry and the
//                     address unchanged
//   space-one-meaning  (ledger W5, ADR 0050) Space with nothing focused does what the workspace
//                     in view owns, and nothing else: the instrument's Hold to Play in the six
//                     workspaces that play, load or analyse its signal, the sequence in the
//                     Sequencer (U127), the Studio transport in Studio, nothing at all in
//                     Measure, Experiments, Learn, the Synth and About (the key is not claimed:
//                     read from the keydown, not from a window of time); a focused link in
//                     Studio keeps Space (nothing starts)
//   play-target       (U127, C032) read from core/play-target.js PLAY_TARGET in every place, at
//                     390x844: Space with nothing focused starts what the row gives Space, and a
//                     real click on the status Play starts the row's target (the instrument, the
//                     sequence with the tone silent, the Studio transport, the Synth's Arm,
//                     Měření's primary action in TEST CONTEXT), then reads Stop and a second
//                     click silences everything; where the row has no target it is hidden
//   space-after-preset-load  (review of #159) Load in Presets stays in Presets and says "Press
//                     TRIGGER (or Space)"; with focus off a control, Space plays the preset
//   space-compact-studio-panel  (review of #159) in the Playground and the Sequencer the compact
//                     Studio panel takes focus only on its buttons; after a click on its title,
//                     Space is the workspace's (the instrument's, the sequence's in the
//                     Sequencer), never the Studio transport's
//   one-shortcut-dialog  (W5) one dialog lists shortcuts: Help, the overflow menu and Studio's
//                     keyboard button open the same dialog, which names the Space meaning of the
//                     workspace in view and lists that workspace's keys (Studio: its table, the
//                     timeline keys and the note on keyboard paths) and the global ones; no key
//                     is listed twice in one view and a kbd holds keys only
//   control-names     (H004) each control reaches what its name says: the logo, described as
//                     "Otevřít Playground" (U120), opens it from Measure; the skip link names
//                     the workspace shown
//                     in the Playground, Measure and Studio and moves focus to the main region
//                     that holds it; the header "?", named "Keyboard shortcuts", opens the dialog
//                     of that title; the Export menu has no Import item, and More's "Import
//                     config…" opens the file picker
//   experiment-row-keyboard  (H004 B14) a saved experiment's row body is a focusable button:
//                     Enter opens the record in the detail, Space opens it too
//   keyboard-link     (K026, U134) the link key `kbd` sets the letter keys' one switch for the
//                     page and never stores it: `#m=playground&kbd=1` plays in the Playground
//                     (the status bar's switch checked, the keys shown) and the key leaves the
//                     address with the first workspace change; `#m=studio&kbd=1` plays in the
//                     Studio, and a link set in the page, `kbd=0`, switches them off; Measure,
//                     plain or with `kbd=1`, shows its docked keys (K247) but its letter keys
//                     play nothing (the owner's Q114, replacing Q105 'armed everywhere'); a
//                     plain Synth page after the links plays (nothing was stored)
//   leave-announces-once  (U144) the status bar's live region, observed through the switches:
//                     an armed Synth carried Synth -> Analyzátor -> Studio -> Analyzátor is
//                     named once; Escape says the stop once; the same sentence after a stop is
//                     shown again, re-armed (emptied, then filled) when the region still held
//                     it; at most one sentence per switch
//   escape-menu-keeps-sound  Escape with More open closes it and gives focus back to its
//                     button while a latched tone sounds on (the page's Escape, stopAll, never
//                     sees the press); a second Escape, no menu open, stops the tone
//   no-console-errors
'use strict';
const { serveDist } = require('./lib/serve.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const suite = require('./lib/suite.cjs');
const shell = require('./lib/shell.cjs');
const seam = require('./lib/measure-seam.cjs');
const { until, bounded } = require('./lib/wait.cjs');

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.resolve(arg('dist', path.join(ROOT, 'dist', 'index.html')));
const RUN = suite.open({ name: 'navigation', browsers: arg('browsers'),
  origins: arg('origins'), defaultOrigins: ['file', 'http'] });
const playwright = RUN.playwright;
const BROWSERS = RUN.browsers;
const ORIGINS = RUN.origins;
const ONLY = arg('only', '') ? new Set(arg('only', '').split(',')) : null;
const JSON_OUT = arg('json', '');
const [VIEW_W, VIEW_H] = arg('viewport', '1536x1024').split('x').map(Number);
if (!(VIEW_W > 0 && VIEW_H > 0)) {
  console.error('--viewport takes <width>x<height>, e.g. 390x844');
  process.exit(2);
}
const LAUNCH = {
  chromium: { args: ['--autoplay-policy=no-user-gesture-required'] },
  firefox: { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0,
    'media.autoplay.block-webaudio': false } },
  webkit: {},
};
// The MEASURE TEST CONTEXT recipe of tests/browser/v3-ui.cjs: short, deterministic.
const SHORT = { duration: 1, repeats: 1, noiseCheckS: 0.5, preRollS: 0.25, postRollS: 0.5,
  gapS: 0.2 };
const RUN_MS = 45000;
// U133 leave-policy: a TEST CONTEXT run long enough to be left while it runs (two repeats of 4 s).
const LONG_RUN = { ...SHORT, duration: 4, repeats: 2 };
// A held note reads above SOUNDING_DB (dBFS) at the output analyser's strongest bin; a stopped
// one below SILENT_DB.
const SOUNDING_DB = -70;
const SILENT_DB = -80;
// A held note's peak is steady when two consecutive reads differ by less than this (dB).
const STEADY_DB = 0.5;
// A valid recipe link (url-state-measure.js wire keys): 50 Hz-12 kHz.
const RECIPE = Buffer.from(JSON.stringify({ v: 1, f1: 50, f2: 12000 })).toString('base64url');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Init script: count the beforeunload listeners the page holds on window (the guard must hold
 * none while nothing would be lost), and the onbeforeunload property.
 */
function beforeUnloadProbe() {
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  const live = new Set();
  window.__oscBeforeUnload = () => live.size + (typeof window.onbeforeunload === 'function'
    ? 1 : 0);
  EventTarget.prototype.addEventListener = function addProbe(type, fn, opts) {
    if (this === window && type === 'beforeunload') live.add(fn);
    return add.call(this, type, fn, opts);
  };
  EventTarget.prototype.removeEventListener = function removeProbe(type, fn, opts) {
    if (this === window && type === 'beforeunload') live.delete(fn);
    return remove.call(this, type, fn, opts);
  };
}

// ------------------------------------------------------------------------------ page helpers
const H = {
  verdict: (conds) => {
    const failed = Object.keys(conds).filter((k) => !conds[k]);
    return { ok: failed.length === 0, failed };
  },
  until: async (fn, test, ms = 3000, step = 40) => {
    const t0 = Date.now();
    let v = await fn();
    while (!test(v) && Date.now() - t0 < ms) {
      await sleep(step);
      v = await fn();
    }
    return v;
  },
  frames: (page, n = 2) => page.evaluate((k) => new Promise((r) => {
    let i = 0;
    const f = () => (++i >= k ? r() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  }), n),
  ready: async (page) => {
    await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
    await H.until(() => page.evaluate(() => !!(window.OSCILLA.app
      && window.OSCILLA.app.studio.ready)), (v) => v);
    await H.frames(page);
  },
  /** A fresh page (a real load) at `url`, ready, with a user gesture (sticky activation). */
  open: async (ctx, url) => {
    const page = await ctx.context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (m) => { if (m.type() === 'error') ctx.errors.push(m.text()); });
    page.on('pageerror', (e) => ctx.errors.push(`pageerror: ${e.message}`));
    await page.goto(url, { waitUntil: 'load' });
    await H.ready(page);
    // A user gesture on the status line (no control): browsers ask beforeunload questions only
    // on a page the user has interacted with.
    await page.mouse.click(3, 1000);
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      a.alerts = [];
      if (!a.safetyCollapsed) a.collapseSafety();
    });
    return page;
  },
  state: (page) => page.evaluate(() => {
    const a = window.OSCILLA.app;
    const el = document.activeElement;
    return { workspace: a.workspace, mode: a.mode, dataMode: document.querySelector('#osc-app')
      .dataset.mode, hash: window.location.hash, length: window.history.length,
    focus: el ? (el.id || el.dataset.osc || el.tagName) : null,
    focusHeading: !!el && /^H[1-3]$/.test(el.tagName), alerts: a.alerts.map((x) => x.title),
    listeners: window.__oscBeforeUnload(), armed: !!(window.OSCILLA.unsaved
      && window.OSCILLA.unsaved.armed), lost: window.OSCILLA.unsaved
      ? window.OSCILLA.unsaved.whatWouldBeLost().map((x) => `${x.domain}: ${x.label}`) : [],
    frequency: a.frequency, studioDirty: window.OSCILLA.studio.dirty };
  }),
  /**
   * Reload and report whether the browser asked (a beforeunload dialog, dismissed: the page
   * and its work must stay) or reloaded.
   */
  reload: async (page) => {
    let dialog = null;
    const onDialog = (d) => {
      dialog = d.type();
      d.dismiss().catch(() => {});
    };
    page.on('dialog', onDialog);
    await page.evaluate(() => { window.__oscSamePage = true; });
    await page.reload({ waitUntil: 'load', timeout: 3000 }).catch(() => {});
    page.off('dialog', onDialog);
    // Settled when a document has loaded: the one that stayed (the flag is still set) or the
    // new one (no flag). While the new document is coming in, evaluate fails: poll again.
    const doc = await H.until(() => page.evaluate(() => (document.readyState === 'complete'
      ? { same: window.__oscSamePage === true } : null)).catch(() => null), (v) => !!v, 5000);
    const stayed = !!doc && doc.same;
    if (!stayed) await H.ready(page);
    return { dialog, stayed };
  },
  /** Reach a workspace through the sidebar (lib/shell.cjs: the drawer and a group as needed). */
  navTo: async (page, ws) => {
    await shell.navTo(page, ws);
    await page.waitForFunction((w) => window.OSCILLA.app.workspace === w, ws,
      { timeout: 15000 });
    await H.frames(page);
  },
  /** Back / Forward (same document), the dialogs met on the way, then the state. */
  traverse: async (page, dir) => {
    const dialogs = [];
    const onDialog = (d) => { dialogs.push(d.type()); d.dismiss().catch(() => {}); };
    page.on('dialog', onDialog);
    const before = await page.evaluate(() => window.location.href);
    try {
      await page.evaluate((d) => (d === 'back' ? window.history.back()
        : window.history.forward()), dir);
      await H.until(() => page.evaluate(() => window.location.href), (h) => h !== before);
      // Settled when the application shows the workspace the address names; the frames then
      // let the switch's $nextTick (enter, focus) run before the state is read.
      await H.until(() => H.state(page), (s) => s.workspace === s.dataMode
        && s.workspace === (H.params(s.hash).m || 'playground'));
      await H.frames(page, 4);
      return { ...(await H.state(page)), dialogs };
    } catch (e) {
      // Back left the application (no history entry of its own): say where it went.
      return { left: true, url: page.url(), dialogs };
    } finally {
      page.off('dialog', onDialog);
    }
  },
  dirtyStudio: (page) => page.evaluate(() => {
    const s = window.OSCILLA.studio;
    const n = s.model.graph.nodes[0];
    s.store.dispatch({ type: 'NODE_MOVE', nodeId: n.id,
      position: { x: n.position.x + 48, y: n.position.y } });
  }),
  /** A short TEST CONTEXT measurement in MEASURE, run to its end; resolves to its state. */
  complete: async (page) => {
    await H.navTo(page, 'measure');
    await seam.loopback(page, { values: SHORT,
      system: { type: 'biquad', filter: 'lowpass', frequency: 2000, Q: Math.SQRT1_2 } });
    await page.click('#osc-measure-primary'); // Check setup
    await page.waitForFunction(() => ['READY', 'INVALID', 'ERROR']
      .includes(window.OSCILLA.measure.state), null, { timeout: RUN_MS, polling: 50 });
    await page.click('#osc-measure-primary'); // Start measurement
    await page.waitForFunction(() => ['COMPLETE', 'INVALID', 'ERROR', 'ABORTED']
      .includes(window.OSCILLA.measure.state), null, { timeout: RUN_MS, polling: 50 });
    await H.frames(page);
    return page.evaluate(() => window.OSCILLA.measure.state);
  },
  save: async (page) => {
    await page.click('#osc-measure-save');
    await page.waitForFunction(() => window.OSCILLA.app.meas.saved
      && !window.OSCILLA.app.meas.saving, null, { timeout: 10000 });
    await H.frames(page);
  },
  shown: (page, sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    return !!el && el.getClientRects().length > 0;
  }, sel),
  params: (hash) => Object.fromEntries(new URLSearchParams(String(hash).replace(/^#/, ''))),
};

// ------------------------------------------------------------------------------ checks
function defineChecks() {
  const checks = [];
  const def = (name, fn) => checks.push({ name, fn });

  // C053, revised by U133 under the owner's Q114 of 2026-11-24 (answer 'Sound survives
  // (Recommended)': "Whatever plays keeps playing across places; the strip always shows it and
  // stops it. Measurement still stops when leaving Měření, to protect run integrity."): leaving a
  // workspace applies the playback bus's leave policy (core/output-bus.js LEAVE_POLICY). The
  // instrument and the sequence sound on, a held key sounds on, an armed Synth with a key held on
  // the real keyboard path sounds on in the Analyzer (the engine's analyser still reads the peak
  // it read in the Synth, at the key's pitch class), the Synth's leave sentence says it stays on,
  // the status bar names the held note and its Stop stops it; a running TEST CONTEXT
  // measurement still stops when Měření is left. The status bar's live region says each row's
  // sentence; every wait is a condition poll with a named deadline (lib/wait.cjs until()).
  def('leave-policy', async (ctx) => {
    const { LEAVE_POLICY } = await import(pathToFileURL(path.join(ROOT, 'src', 'js', 'core',
      'output-bus.js')).href);
    const { OUTPUT_OWNER_NAMES } = await import(pathToFileURL(path.join(ROOT, 'src', 'js',
      'visualization', 'output-owner.js')).href);
    const NOTES_NAME = OUTPUT_OWNER_NAMES.notes;
    const sentence = (owner) => LEAVE_POLICY.find((r) => r.owner === owner).sentence;
    const page = await H.open(ctx, ctx.baseUrl);
    const ev = (fn, arg) => page.evaluate(fn, arg);
    const read = () => ev(() => {
      const O = window.OSCILLA;
      const a = O.app;
      const e = O.engine;
      // The output analyser's strongest bin, interpolated (a parabola through it and its
      // neighbours): the frequency the engine reads now and its level in dBFS; `at` is the audio
      // clock of the read and `window` the analyser's window in seconds.
      let peak = { db: -Infinity, hz: 0, bin: 0, at: 0, window: Infinity };
      if (e.analyser && e.ctx) {
        const an = e.analyser;
        const d = new Float32Array(an.frequencyBinCount);
        an.getFloatFrequencyData(d);
        let k = 1;
        for (let i = 2; i < d.length - 1; i++) if (d[i] > d[k]) k = i;
        const [l, c, r] = [d[k - 1], d[k], d[k + 1]];
        const den = l - 2 * c + r;
        const p = Number.isFinite(den) && den !== 0 ? 0.5 * (l - r) / den : 0;
        const bin = e.ctx.sampleRate / an.fftSize;
        peak = { db: Number.isFinite(c) ? c : -Infinity, hz: (k + p) * bin, bin,
          at: e.ctx.currentTime, window: an.fftSize / e.ctx.sampleRate };
      }
      const t = O.studio && O.studio.transport;
      const sb = document.getElementById('osc-sb-play');
      return { ws: a.workspace, playing: !!a.playing, seq: !!O.labs.sequencer.editor.playing,
        armed: !!(a.synth && a.synth.armed), notes: e.noteCount,
        studioHeld: t ? t.heldNotes().length : 0, tArmed: !!(t && t.armed),
        said: (window.__said || []).join(' | '), nodes: e.activeNodeCount,
        kbd: !!a.notesSounding, status: a.status, peak, a4: a.a4 > 0 ? a.a4 : 440,
        base: a.kbdBase, measure: O.measure.state,
        pattern: document.querySelector('[data-osc="status.pattern"]').textContent.trim(),
        frequency: document.querySelector('[data-osc="status.frequency"]').textContent.trim(),
        label: document.querySelector('[data-osc="status.label"]').textContent.trim(),
        stopName: sb.getAttribute('aria-label'), stopShown: sb.getClientRects().length > 0 };
    });
    // A timed-out record says how long it waited, whether its condition holds on the read taken
    // after the deadline (a page too busy to answer in time reads as met there; a wrong state
    // does not), which of a named predicate's conditions did not hold, and every sentence the
    // live region said with its time and workspace.
    const settle = async (pred, what, ms = 6000) => {
      const t0 = Date.now();
      try {
        return await until(async () => { const s = await read(); return pred(s) ? s : null; },
          { ms, what: `leave-policy: ${what}` });
      } catch (e) {
        if (e.name !== 'WaitTimeout') throw e;
        const s = await read();
        const unmet = pred.conds ? Object.entries(pred.conds(s)).filter(([, v]) => !v)
          .map(([k]) => k) : undefined;
        return { timedOut: true, waitedMs: Date.now() - t0, metAtEnd: !!pred(s), unmet,
          heard: await ev(() => window.__heard.slice(-6)), ...s };
      }
    };
    // A predicate of named conditions: met when every one holds.
    const named = (conds) => Object.assign((s) => Object.values(conds(s)).every(Boolean),
      { conds });
    const go = async (ws) => {
      await ev((w) => window.OSCILLA.app.setWorkspace(w), ws);
      await until(() => ev((w) => window.OSCILLA.app.workspace === w, ws),
        { ms: 8000, what: `leave-policy: the ${ws} workspace opens` });
    };
    // Through the navigation, as the user moves (lib/shell.cjs: the sidebar, a drawer or group).
    const nav = async (ws) => {
      await shell.navTo(page, ws);
      await until(() => ev((w) => window.OSCILLA.app.workspace === w, ws),
        { ms: 8000, what: `leave-policy: the navigation opens ${ws}` });
    };
    // stopAll, then wait until the stop's fade has ended and its own announcement was made, so
    // it cannot land over the next leave's sentence
    const quiet = async (what) => {
      await ev(() => window.dispatchEvent(new Event('pagehide')));
      await settle((s) => !s.playing && !s.seq && !s.armed && s.notes === 0 && s.nodes === 0
        && s.studioHeld === 0 && s.status !== 'PLAYING' && s.status !== 'RELEASING',
      `quiet after ${what}`);
    };
    // Every sentence the status bar's live region says, in order: a later status announcement
    // (the stopped voice's "Playback STOPPED") may follow the leave sentence at once.
    await ev(() => {
      window.__said = [];
      window.__heard = []; // [ms since load, workspace, sentence], kept across forget()
      window.OSCILLA.app.$watch('announceText', (v) => {
        if (!v) return;
        window.__said.push(v);
        window.__heard.push([Math.round(performance.now()), window.OSCILLA.app.workspace, v]);
      });
    });
    // The live region is cleared too, so a leave that says the same sentence again is heard.
    const forget = () => ev(() => {
      window.__said.length = 0;
      window.OSCILLA.app.announceText = '';
    });
    const res = {};
    await go('playground');
    await ev(() => { window.OSCILLA.app.setContinuous(true); window.OSCILLA.app.toggleLatch(); });
    await settle((s) => s.playing, 'the tone plays');
    await forget();
    await go('studio');
    res.instrumentKeeps = await settle((s) => s.playing && s.said.includes(sentence('instrument')),
      'leaving the Playground, the tone sounds on and the status bar says so');
    await quiet('the tone');
    await go('sequencer');
    await page.click('#osc-seq-play');
    await settle((s) => s.seq, 'the sequence plays');
    await forget();
    await go('studio');
    res.sequenceKeeps = await settle((s) => s.seq && s.said.includes(sentence('sequencer')),
      'leaving the Sequencer for the Studio, the sequence sounds on and the status bar says so');
    await quiet('the sequence');
    await go('playground');
    await page.locator('[data-osc="keyboard.readout"]').click(); // a gesture, on no control
    await page.keyboard.down('KeyA');
    // U140: the fresh document holds no instrument and a key inserts none, so the key plays the
    // page's own voice (an engine note), lit on the keys; the Studio transport holds nothing.
    res.keyHeld = await settle((s) => s.kbd && s.notes > 0 && s.studioHeld === 0,
      'a held key sounds and is lit');
    await forget();
    await go('studio'); // the keys' dock folds there: the fold releases nothing (U133)
    res.keysKeep = await settle((s) => s.kbd && s.notes > 0
      && s.said.includes(sentence('notes')),
    'leaving the Playground with a key held, it sounds on and the status bar says so');
    await page.keyboard.up('KeyA');
    res.keyUpEnds = await settle((s) => !s.kbd && s.notes === 0 && s.studioHeld === 0,
      'the key\'s own keyup ends it in the Studio');
    await quiet('the keys');
    // The Synth, armed by its own Arm switch, a key held on the computer keyboard, then the
    // Analyzer through the navigation.
    await nav('synth');
    await page.click('[data-osc="synth.arm"]');
    await settle((s) => s.armed, 'the Synth is armed');
    await page.locator('[data-osc="page.header"]').click(); // a gesture, on no control
    await page.keyboard.down('KeyA');
    // The reference is the note's steady peak, not its onset: the fundamental and its octave
    // are within 1 dB, and the first read above SOUNDING_DB can land in the attack, where the
    // octave leads (CI webkit/file on #666: 261.6 Hz at -63.1 dB in the Synth, then 130.8 Hz
    // at -46.3 dB in the Analyzer for the whole wait). Steady: two consecutive reads at the
    // same peak (within one bin) and level (within STEADY_DB), one whole analyser window apart
    // on the audio clock, so the second read analyses audio the first did not.
    let prev = null;
    const inSynth = await settle((s) => {
      if (!(s.kbd && s.studioHeld > 0 && s.peak.db > SOUNDING_DB)) {
        prev = null;
        return false;
      }
      if (!prev) {
        prev = s.peak;
        return false;
      }
      if (s.peak.at - prev.at < s.peak.window) return false;
      const steady = Math.abs(s.peak.db - prev.db) < STEADY_DB
        && Math.abs(s.peak.hz - prev.hz) <= s.peak.bin;
      prev = s.peak;
      return steady;
    }, 'the key held on the armed Synth sounds through the output analyser, at a steady peak');
    res.synthSounds = inSynth;
    // The pitch class of the key the keyboard plays (its base note, kbdBase): the analyser's peak
    // is that note in some octave of the Synth's range, within one analyser bin.
    const noteHz = inSynth.a4 * 2 ** ((inSynth.base - 69) / 12);
    const octave = Math.round(Math.log2(inSynth.peak.hz / noteHz));
    res.synthPitch = { ok: Math.abs(inSynth.peak.hz - noteHz * 2 ** octave) <= inSynth.peak.bin,
      noteHz, peakHz: inSynth.peak.hz, bin: inSynth.peak.bin, octave };
    await forget();
    await nav('analyzer');
    // The same note in the Analyzer: its pitch class, as synthPitch reads it. Since U140 the panel
    // goes in at this visit to the Synth, just before the key, and the voice's filter envelope may
    // make the second harmonic the analyser's peak at the first reading and the fundamental later
    // (webkit, 262 then 131 Hz), so the octave of the peak is not the note's.
    const sameNote = (hz) => Math.abs(hz - noteHz * 2 ** Math.round(Math.log2(hz / noteHz)))
      <= inSynth.peak.bin;
    res.synthKeeps = await settle(named((s) => ({ analyzer: s.ws === 'analyzer',
      armed: s.armed, held: s.kbd && s.studioHeld > 0, sounds: s.peak.db > SOUNDING_DB,
      sameNote: sameNote(s.peak.hz),
      saysSynth: s.said.includes(sentence('synth')), saysNotes: s.said.includes(sentence('notes')),
    })), 'in the Analyzer the armed Synth\'s held note sounds on: the analyser reads its peak and '
      + 'the status bar says why');
    res.synthKeeps.inSynthPeak = inSynth.peak;
    // The status bar names what sounds as the scope's description does (C024: the notes, the
    // held note's name), says the Synth is still on (its leave sentence) and its key reads Stop.
    res.barNamesIt = await settle((s) => s.pattern.toLowerCase() === NOTES_NAME.toLowerCase()
      && s.frequency === 'C4' && s.label === 'HRAJE' && s.stopShown
      && s.stopName === 'Zastavit přehrávání',
    'the status bar names the held note and its key reads Stop');
    await page.click('#osc-sb-play');
    res.barStops = await settle((s) => !s.armed && !s.kbd && s.studioHeld === 0 && !s.tArmed
      && s.peak.db < SILENT_DB && !s.playing,
    'the status bar\'s Stop stops the Synth and its note, and starts nothing');
    await page.keyboard.up('KeyA');
    res.keyUpAfterStop = await settle((s) => !s.kbd && s.studioHeld === 0 && !s.playing
      && s.peak.db < SILENT_DB, 'the late keyup leaves nothing sounding');
    await quiet('the Synth');
    // A running measurement in MEASURE's TEST CONTEXT (the digital loopback, no microphone)
    // stops when Měření is left, as before U133 (run integrity, ADR 0063).
    await nav('measure');
    await seam.loopback(page, { values: LONG_RUN });
    await page.click('#osc-measure-primary'); // Check setup
    await settle((s) => ['READY', 'INVALID', 'ERROR'].includes(s.measure),
      'the TEST CONTEXT setup check ends', RUN_MS);
    await page.click('#osc-measure-primary'); // Start measurement
    res.measureRuns = await settle((s) => ['ARMED', 'MEASURING'].includes(s.measure),
      'the measurement runs', RUN_MS);
    await forget();
    await nav('filter');
    res.measureStops = await settle((s) => s.ws === 'filter' && s.measure === 'ABORTED'
      && s.said.includes(sentence('measurement')),
    'leaving Měření stops the running measurement and the status bar says so');
    await page.close();
    return { ...H.verdict(Object.fromEntries(Object.entries(res).map(([k, v]) => [k,
      k === 'synthPitch' ? v.ok : !v.timedOut]))), ...res };
  });

  // U144 (docs/reconstruction/05-accessibility-audit.md, problem 14): a place change announces
  // only a change, once. A MutationObserver on the status bar's polite live region
  // (status.announce), installed after the Synth's own Arm and before the switches, records
  // every text the region shows. Synth -> Analyzátor -> Studio -> Analyzátor with the same armed
  // Synth shows its leave sentence once, on the first switch; Escape stops it and the region
  // says the stop once. Armed again, the same leave sentence after the stop's is shown again;
  // after a silent stop (a page hide) the region still holds it, so the next leave empties the
  // region and fills it again (re-armed, so a screen reader speaks it). No switch shows more
  // than one sentence. Before each mark the page renders two frames, so a re-armed fill (made in
  // the next frame) lands in its own switch; every wait is a condition poll with a named
  // deadline (lib/wait.cjs until() and bounded()).
  def('leave-announces-once', async (ctx) => {
    const { LEAVE_POLICY, STOP_SENTENCE } = await import(pathToFileURL(path.join(ROOT, 'src',
      'js', 'core', 'output-bus.js')).href);
    const SYNTH = LEAVE_POLICY.find((r) => r.owner === 'synth').sentence;
    const page = await H.open(ctx, ctx.baseUrl);
    const ev = (fn, arg) => page.evaluate(fn, arg);
    const what = (w) => `leave-announces-once: ${w}`;
    const nav = async (ws) => {
      await shell.navTo(page, ws);
      await until(() => ev((w) => window.OSCILLA.app.workspace === w, ws),
        { ms: 8000, what: what(`the navigation opens ${ws}`) });
    };
    const arm = async () => {
      await page.click('[data-osc="synth.arm"]');
      await until(() => ev(() => !!window.OSCILLA.app.synth.armed),
        { ms: 6000, what: what('the Synth is armed') });
    };
    // Two rendered frames, then a mark between this step's texts and the next one's.
    const mark = async (label) => {
      await bounded(ev(() => new Promise((r) => requestAnimationFrame(() =>
        requestAnimationFrame(() => r())))), { ms: 5000, what: what(`frames before ${label}`) });
      await ev((l) => window.__u144.push({ mark: l }), label);
    };
    await nav('synth');
    await arm();
    await ev(() => {
      window.__u144 = [];
      const el = document.querySelector('[data-osc="status.announce"]');
      new MutationObserver(() => window.__u144.push({ text: el.textContent }))
        .observe(el, { childList: true, characterData: true, subtree: true });
    });
    await mark('start');
    for (const [i, ws] of ['analyzer', 'studio', 'analyzer'].entries()) {
      await nav(ws);
      await mark(`to ${ws} ${i + 1}`);
    }
    // The focus leaves the nav item the click left it on (a focused menu keeps its own Escape):
    // a gesture on no control, then the page's Escape.
    await page.locator('[data-osc="page.header"]').click();
    await page.keyboard.press('Escape');
    await until(() => ev((t) => !window.OSCILLA.app.synth.armed
      && window.__u144.some((e) => e.text === t), STOP_SENTENCE),
    { ms: 6000, what: what('Escape disarms the Synth and the region says the stop') });
    await mark('escape');
    await nav('synth');
    await mark('to synth');
    await arm();
    await mark('armed again');
    await nav('analyzer');
    await mark('to analyzer after the stop');
    await ev(() => window.dispatchEvent(new Event('pagehide'))); // a stop that says nothing
    await until(() => ev(() => !window.OSCILLA.app.synth.armed),
      { ms: 6000, what: what('the page hide disarms the Synth') });
    await mark('page hide');
    await nav('synth');
    await mark('to synth again');
    await arm();
    await mark('armed a third time');
    await nav('analyzer');
    await until(() => ev((t) => document.querySelector('[data-osc="status.announce"]')
      .textContent === t, SYNTH), { ms: 6000, what: what('the region holds the sentence') });
    await mark('to analyzer after the page hide');
    const log = await ev(() => window.__u144);
    await page.close();
    // The texts each step showed, empty ones included, under the mark that ends the step:
    // { mark: [text, ...] } ('start' collects what the region showed before the switches).
    const steps = {};
    let texts = [];
    for (const e of log) {
      if (e.mark) { steps[e.mark] = texts; texts = []; } else texts.push(e.text);
    }
    const shown = (k) => (steps[k] || []).filter(Boolean);
    const leaveTotal = log.filter((e) => e.text === SYNTH).length;
    const perSwitch = Object.keys(steps).filter((k) => k.startsWith('to '));
    return { ...H.verdict({
      quietBefore: shown('start').length === 0,
      firstSwitchSays: JSON.stringify(shown('to analyzer 1')) === JSON.stringify([SYNTH]),
      sameSynthQuiet: shown('to studio 2').length === 0 && shown('to analyzer 3').length === 0,
      oncePerSwitch: perSwitch.every((k) => shown(k).length <= 1),
      escapeSaysOnce: JSON.stringify(shown('escape')) === JSON.stringify([STOP_SENTENCE]),
      afterStopSaysAgain: JSON.stringify(shown('to analyzer after the stop'))
        === JSON.stringify([SYNTH]),
      repeatReArmed: JSON.stringify(steps['to analyzer after the page hide'])
        === JSON.stringify(['', SYNTH]),
      leaveTotal: leaveTotal === 3,
    }), steps, leaveTotal };
  });

  // Escape with a header menu open is the menu's: it closes More and gives focus back to its
  // button, and the latched tone sounds on (the page's Escape, the bus's stopAll, never sees the
  // press); a second Escape, with no menu open, stops the tone. Real clicks and real keys; every
  // wait is a condition poll with a named deadline (lib/wait.cjs until()).
  def('escape-menu-keeps-sound', async (ctx) => {
    const page = await H.open(ctx, `${ctx.baseUrl}#m=playground`);
    const read = () => page.evaluate(() => {
      const O = window.OSCILLA;
      const a = O.app;
      const panel = document.querySelector('[data-osc-menu-panel="overflow"]');
      const btn = document.querySelector('[data-osc-menu-button="overflow"]');
      return { playing: !!a.playing, sources: O.engine.activeSourceCount, status: a.status,
        open: !!a.menus.overflow, shown: !!panel && panel.getClientRects().length > 0,
        inMenu: !!panel && panel.contains(document.activeElement),
        onButton: document.activeElement === btn };
    });
    const settle = async (pred, what) => {
      try {
        return await until(async () => { const s = await read(); return pred(s) ? s : null; },
          { ms: 8000, what: `escape-menu-keeps-sound: ${what}` });
      } catch (e) {
        if (e.name !== 'WaitTimeout') throw e;
        return { timedOut: true, ...(await read()) };
      }
    };
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      a.setContinuous(true);
      if (!a.latched) a.toggleLatch();
    });
    const sounding = await settle((s) => s.playing && s.sources > 0, 'the latched tone plays');
    await page.click('[data-osc="header.overflow"]');
    // The click is also the gesture that resumes a context the browser held suspended: the
    // status reads PLAYING before the key is pressed.
    const opened = await settle((s) => s.open && s.shown && s.inMenu && s.status === 'PLAYING',
      'More opens with focus on its first item while the tone plays');
    await page.keyboard.press('Escape');
    // The key's handlers ran in its own dispatch: what the page reads now is their outcome. A
    // stop sets the status to RELEASING at once while the fade still sounds (and `playing` is
    // still true), so the status is what tells a kept tone from a stopped one.
    const closed = await settle((s) => !s.open && !s.shown && s.onButton,
      'Escape closes More and focuses its button');
    await page.keyboard.press('Escape');
    const stopped = await settle((s) => !s.playing && s.sources === 0,
      'a second Escape stops the tone');
    await page.close();
    return { ...H.verdict({
      sounding: !sounding.timedOut,
      opened: !opened.timedOut,
      closedToButton: !closed.timedOut,
      keepsSound: !closed.timedOut && closed.playing && closed.sources > 0
        && closed.status === 'PLAYING',
      secondStops: !stopped.timedOut,
    }), sounding, opened, closed, stopped };
  });

  // C030: a visible Play on every workspace that should sound. At the desktop width (the suite's
  // default viewport) Analyzer, Filter Lab, Compare and Presets lay out no Hold or Trigger, so
  // the status bar's Play is theirs: announced as "Přehrát…", named by the idle scope's drawn
  // caption (Analyzer) and its description, a real click on it sounds the instrument (the
  // engine's active source count rises above 0) and a second click stops it (back to 0). The
  // Playground keeps its own Hold and Trigger, no second Play above the phone width, and the V1
  // words. Every wait is a condition poll with a named deadline (lib/wait.cjs until()).
  def('c030-visible-play', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    const ev = (fn, arg) => page.evaluate(fn, arg);
    const read = () => ev(() => {
      const O = window.OSCILLA;
      const b = document.getElementById('osc-sb-play');
      const r = b.getBoundingClientRect();
      const scope = O.host && O.host.views ? O.host.views.scope : null;
      return { ws: O.app.workspace, sources: O.engine.activeSourceCount,
        nodes: O.engine.activeNodeCount, pressed: b.getAttribute('aria-pressed'),
        idleHint: O.viz.state.idleHint, name: b.getAttribute('aria-label'),
        // what the idle scope draws in full, and the scope canvas's description
        caption: scope ? scope.caption : null,
        desc: document.querySelector('[data-osc-chart="waveform"]').getAttribute('aria-label'),
        phone: window.innerWidth < 768,
        shown: getComputedStyle(b).display !== 'none' && r.width > 0 && r.height > 0
          && r.bottom <= window.innerHeight && r.right <= window.innerWidth };
    });
    const settle = async (pred, what) => {
      try {
        return await until(async () => { const s = await read(); return pred(s) ? s : null; },
          { ms: 6000, what: `c030-visible-play: ${what}` });
      } catch (e) {
        if (e.name !== 'WaitTimeout') throw e;
        return { timedOut: true, ...(await read()) };
      }
    };
    const go = async (ws) => {
      await ev((w) => window.OSCILLA.app.setWorkspace(w), ws);
      await until(() => ev((w) => window.OSCILLA.app.workspace === w, ws),
        { ms: 8000, what: `c030-visible-play: the ${ws} workspace opens` });
    };
    const res = {};
    const NAMED = /Přehrát ve stavovém řádku/;
    await ev(() => window.OSCILLA.app.setTab('analysis', 'waveform'));
    await go('playground');
    // The Playground lays out Hold and Trigger: above the phone width no second Play (on a
    // phone the status Play is the bar's transport key everywhere, by design), and its idle
    // scope keeps its own fallback (no workspace hint) and names Podržet a hrát (U114), drawn and
    // described
    const home = await settle((s) => s.ws === 'playground' && s.shown === s.phone
      && s.idleHint == null && /Podržet a hrát/.test(s.caption || '')
      && /ukáže tlačítko Podržet a hrát/.test(s.desc),
    'the Playground shows one Play and its scope names Podržet a hrát');
    res.playgroundOnePlay = home;
    for (const ws of ['analyzer', 'filter', 'compare', 'presets']) {
      await go(ws);
      // the status Play is on screen, announced by the word the prompts use, and the idle scope
      // (drawn in Analyzer, described in each) names it (core/play-hints.js)
      const seen = await settle((s) => s.shown && /^Přehrát/.test(s.name || '')
        && NAMED.test(s.desc) && (ws !== 'analyzer' || NAMED.test(s.caption || '')),
      `${ws}: the status Play is on screen and the idle scope names it`);
      if (seen.timedOut) { res[ws] = seen; continue; }
      await page.click('#osc-sb-play');
      const on = await settle((s) => s.sources > 0, `${ws}: its Play sounds the instrument`);
      // the second click is the Stop only while it still sounds (a trigger ends on its own)
      const stopped = on.pressed === 'true'
        ? (await page.click('#osc-sb-play'), true) : false;
      const off = await settle((s) => s.sources === 0 && s.nodes === 0,
        `${ws}: Stop returns the engine to silence`);
      res[ws] = { ...off, timedOut: !!(on.timedOut || off.timedOut), rose: on.sources, stopped };
    }
    await page.close();
    return { ...H.verdict(Object.fromEntries(Object.entries(res).map(([k, v]) => [k,
      !v.timedOut]))), ...res };
  });

  // C030 (oscilla-43's ruling): the status readout shows every field at 1536 px and on a phone.
  // A field the bar has no room for (the 1536 px bar with the status Play, a phone that drops
  // the secondary fields) is still in the readout's title, which carries the whole readout; a
  // field cut by the bar's edge and missing from the title fails. Workspaces with and without
  // the status Play, at both sizes, each read after a named-deadline poll for the workspace.
  // U114 (oscilla-43, 2026-11-15): no field is cut by the readout's own clip either. A field is
  // inside the readout whole or out of its visible box whole (wrapped away, in the title); v3.38.1
  // showed "Zesí" at 1536 px because the check above measured only the bar's edge.
  // The states walked (oscilla-c3's condition): ready, the instrument playing, the longest
  // instrument fields (two waveforms in stereo), a sweep, and the Studio playing at its Master.
  const READOUT_STATES = [
    ['ready', 'playground', null],
    ['playing', 'playground', 'playing'],
    ['dual-long', 'playground', 'dual'],
    ['sweep', 'playground', 'sweep'],
    ['studio-master', 'studio', 'studio'],
  ];
  def('status-readout-fields', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    const ev = (fn, arg) => page.evaluate(fn, arg);
    const res = {};
    // gain: the level in effect is visible whole at 1280 px and wider, in every state (c3, 1)
    const measure = (width) => ev((wide) => {
      const ro = document.querySelector('[data-osc="status.readout"]');
      const box = document.querySelector('.osc-sb-state').getBoundingClientRect();
      const title = ro.getAttribute('title') || '';
      const fields = ['frequency', 'waveform', 'pattern', 'duration', 'gain']
        .map((f) => ro.querySelector(`[data-osc="status.${f}"]`));
      const lost = fields.filter((e) => {
        const r = e.getBoundingClientRect();
        const whole = getComputedStyle(e).display !== 'none' && r.width > 0
          && r.left >= box.left - 0.5 && r.right <= box.right + 0.5;
        return !whole && !title.includes(e.textContent.trim());
      }).map((e) => e.dataset.osc);
      // cut: drawn partly inside the readout's clip box and partly outside it
      const rb = ro.getBoundingClientRect();
      const cut = fields.filter((e) => {
        const r = e.getBoundingClientRect();
        // display none, or visually hidden (sr-only, the phone's labelled level): not drawn
        if (getComputedStyle(e).display === 'none' || !(r.width > 1)) return false;
        const meets = r.right > rb.left + 0.5 && r.left < rb.right - 0.5
          && r.bottom > rb.top + 0.5 && r.top < rb.bottom - 0.5;
        const inside = r.left >= rb.left - 0.5 && r.right <= rb.right + 0.5
          && r.top >= rb.top - 0.5 && r.bottom <= rb.bottom + 0.5;
        return meets && !inside;
      }).map((e) => `${e.dataset.osc} "${e.textContent.trim()}"`);
      const g = fields[4].getBoundingClientRect();
      const gainShown = getComputedStyle(fields[4]).display !== 'none' && g.width > 0
        && g.left >= rb.left - 0.5 && g.right <= rb.right + 0.5 && g.bottom <= rb.bottom + 0.5;
      return { lost, cut, title, gainShown, fields: fields.length,
        timedOut: lost.length > 0 || cut.length > 0 || !title || (wide && !gainShown) };
    }, width >= 1280);
    const enter = (state) => ev((st) => {
      const a = window.OSCILLA.app;
      if (st === 'playing') { a.setContinuous(true); if (!a.latched) a.toggleLatch(); }
      if (st === 'dual') {
        a.setDualSource(true);
        a.setStereo(true);
        a.dual.a.wave = 'sawtooth';
        a.dual.b.wave = 'triangle';
      }
      if (st === 'sweep') a.source = 'sweep';
      if (st === 'studio') window.OSCILLA.studio.transport.start();
    }, state);
    const reached = (state) => ev((st) => {
      const a = window.OSCILLA.app;
      if (st === 'playing') return a.playing;
      if (st === 'dual') return a.source === 'dual' && a.dual.stereo;
      if (st === 'sweep') return a.source === 'sweep';
      if (st === 'studio') return a.studioPlaying;
      return true;
    }, state);
    const leave = () => ev(() => {
      const a = window.OSCILLA.app;
      if (a.studioPlaying) window.OSCILLA.studio.transport.stop();
      if (a.latched) a.toggleLatch();
      a.setDualSource(false);
      if (a.source === 'sweep') a.source = 'single';
    });
    for (const [w, h] of [[1280, 800], [1536, 1024], [1920, 1080], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const ws of ['playground', 'analyzer', 'presets', 'measure', 'studio']) {
        await ev((x) => window.OSCILLA.app.setWorkspace(x), ws);
        await until(() => ev(([x, width]) => window.OSCILLA.app.workspace === x
          && window.innerWidth === width, [ws, w]),
        { ms: 8000, what: `status-readout-fields: ${ws} at ${w}` });
        res[`${ws}@${w}`] = await measure(w);
      }
      for (const [name, ws, state] of READOUT_STATES) {
        if (!state) continue;
        await ev((x) => window.OSCILLA.app.setWorkspace(x), ws);
        await enter(state);
        await until(() => reached(state), { ms: 8000,
          what: `status-readout-fields: ${name} at ${w}` });
        res[`${name}@${w}`] = await measure(w);
        await leave();
      }
    }
    await page.close();
    return { ...H.verdict(Object.fromEntries(Object.entries(res).map(([k, v]) => [k,
      !v.timedOut]))), ...res };
  });

  def('guard-studio', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    const clean = await H.state(page);
    const cleanReload = await H.reload(page);
    await page.mouse.click(3, 1000);
    await H.navTo(page, 'studio');
    await H.dirtyStudio(page);
    await H.frames(page);
    const dirty = await H.state(page);
    const indicator = await H.shown(page, '[data-osc="studio.dirty"]');
    const dirtyReload = await H.reload(page);
    const after = await H.state(page);
    await page.evaluate(() => window.OSCILLA.app.studioSave());
    await H.until(() => H.state(page), (s) => !s.studioDirty);
    await H.frames(page);
    const saved = await H.state(page);
    const savedReload = await H.reload(page);
    await page.close();
    return { ...H.verdict({
      cleanNoListener: clean.listeners === 0 && !clean.armed && clean.lost.length === 0,
      cleanReloads: cleanReload.dialog === null && !cleanReload.stayed,
      dirtyArmed: dirty.studioDirty && dirty.listeners === 1 && dirty.armed
        && dirty.lost.length === 1 && /^studio: Unsaved changes to /.test(dirty.lost[0])
        && indicator,
      dirtyAsks: dirtyReload.dialog === 'beforeunload' && dirtyReload.stayed && after.studioDirty
        && after.workspace === 'studio',
      savedDisarmed: !saved.studioDirty && saved.listeners === 0 && !saved.armed,
      savedReloads: savedReload.dialog === null && !savedReload.stayed,
    }), clean, cleanReload, dirty, dirtyReload, saved, savedReload };
  });

  def('guard-measure', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    await H.navTo(page, 'measure');
    await seam.loopback(page, { values: SHORT,
      system: { type: 'biquad', filter: 'lowpass', frequency: 2000, Q: Math.SQRT1_2 } });
    const idle = await H.state(page);
    const idleIndicator = await H.shown(page, '[data-osc="measure.unsaved"]');
    await page.click('#osc-measure-primary'); // Check setup
    await page.waitForFunction(() => ['READY', 'INVALID', 'ERROR']
      .includes(window.OSCILLA.measure.state), null, { timeout: RUN_MS, polling: 50 });
    await page.click('#osc-measure-primary'); // Start measurement
    await page.waitForFunction(() => ['COMPLETE', 'INVALID', 'ERROR', 'ABORTED']
      .includes(window.OSCILLA.measure.state), null, { timeout: RUN_MS, polling: 50 });
    await H.frames(page);
    const done = await H.state(page);
    const runState = await page.evaluate(() => window.OSCILLA.measure.state);
    if (runState !== 'COMPLETE') {
      await page.close();
      return { ok: false, failed: ['run'], runState };
    }
    const indicator = await H.shown(page, '[data-osc="measure.unsaved"]');
    const hint = await page.evaluate(() => document.querySelector('[data-osc="measure.savedText"]')
      .textContent);
    const unsavedReload = await H.reload(page);
    if (!unsavedReload.stayed) {
      await page.close();
      return { ok: false, failed: ['completeArmed', 'unsavedAsks'], done, indicator, hint,
        unsavedReload };
    }
    await page.click('#osc-measure-save');
    await page.waitForFunction(() => window.OSCILLA.app.meas.saved, null, { timeout: 10000 });
    await H.frames(page);
    const saved = await H.state(page);
    const savedIndicator = await H.shown(page, '[data-osc="measure.unsaved"]');
    // A level calibration lives in page memory only: it counts until it is cleared.
    const calibrated = await page.evaluate(() => {
      const a = window.OSCILLA.app;
      Object.assign(a.meas.levelForm, { manual: true, referenceHz: '1000', referenceDb: '94',
        observedDb: '-20', conditions: 'navigation gate' });
      return a.measureSaveLevelCalibration();
    });
    await H.frames(page);
    const withCal = await H.state(page);
    await page.evaluate(() => window.OSCILLA.app.measureClearLevelCalibration());
    await H.frames(page);
    const cleared = await H.state(page);
    await page.close();
    return { ...H.verdict({
      idleClean: idle.listeners === 0 && !idle.armed && !idleIndicator,
      completeArmed: done.listeners === 1 && done.armed && done.lost.length === 1
        && /^measure: Dokončené měření, které není uložené$/.test(done.lost[0]),
      indicator: indicator && /Zatím neuloženo/.test(hint),
      unsavedAsks: unsavedReload.dialog === 'beforeunload' && unsavedReload.stayed,
      savedDisarmed: saved.listeners === 0 && !saved.armed && !savedIndicator,
      calibrationArmed: calibrated === true && withCal.listeners === 1
        && withCal.lost.some((x) => /^measure: Kalibrace úrovně/.test(x)),
      clearedDisarmed: cleared.listeners === 0 && !cleared.armed,
    }), idle, done, hint, unsavedReload, saved, withCal: withCal.lost, cleared: cleared.lost };
  });

  def('history', async (ctx) => {
    const page = await H.open(ctx, `${ctx.baseUrl}#v=1&f=440`);
    const start = await H.state(page);
    // A setting changed after the link: Back / Forward must not put the link's value back.
    await page.evaluate(() => window.OSCILLA.app.setFrequency(880));
    for (const ws of ['measure', 'analyzer', 'studio']) await H.navTo(page, ws);
    const switched = await H.state(page);
    await H.dirtyStudio(page);
    await page.evaluate(() => { window.OSCILLA.app.alerts = []; });
    const b1 = await H.traverse(page, 'back');
    if (b1.left) {
      // (the page is closed with the context's others: closing it here can stall)
      return { ok: false, failed: ['entries', 'back'], switched, b1 };
    }
    const b2 = await H.traverse(page, 'back');
    const b3 = await H.traverse(page, 'back');
    const f1 = await H.traverse(page, 'forward');
    const f2 = await H.traverse(page, 'forward');
    const f3 = await H.traverse(page, 'forward');
    // A reload reopens the workspace the address names (the Studio changes are saved first so
    // the reload does not ask).
    await page.evaluate(() => window.OSCILLA.app.studioSave());
    await H.until(() => H.state(page), (s) => !s.studioDirty);
    await H.traverse(page, 'back');
    const reload = await H.reload(page);
    const reloaded = await H.state(page);
    await page.close();
    const noAlert = (s) => s.alerts.length === 0;
    const at = (s, ws) => s.workspace === ws && s.dataMode === ws;
    return { ...H.verdict({
      entries: switched.length === start.length + 3 && at(switched, 'studio')
        && H.params(switched.hash).m === 'studio',
      back: at(b1, 'analyzer') && at(b2, 'measure') && at(b3, 'playground')
        && H.params(b1.hash).m === 'analyzer' && H.params(b2.hash).m === 'measure',
      forward: at(f1, 'measure') && at(f2, 'analyzer') && at(f3, 'studio'),
      lengthKept: [b1, b2, b3, f1, f2, f3].every((s) => s.length === switched.length),
      focusHeading: b1.focusHeading && b2.focus === 'osc-measure-title' && b3.focusHeading
        && f3.focus === 'osc-studio-title',
      quiet: [b1, b2, b3, f1, f2, f3].every(noAlert),
      stateKept: [b1, b2, b3, f1, f2, f3].every((s) => s.frequency === 880) && f3.studioDirty,
      guardSilent: [b1, b2, b3, f1, f2, f3].every((s) => s.dialogs.length === 0),
      reloadRestores: !reload.stayed && reload.dialog === null && at(reloaded, 'analyzer'),
    }), start: { hash: start.hash, length: start.length }, switched, b1, b2, b3, f1, f2, f3,
    reloaded };
  });

  def('open-every-workspace', async (ctx) => {
    // A reload or a shared address opens each workspace as a switch would: the heading shown,
    // the title, and what entering it loads (the Experiments list).
    const ids = require('../../src/js/ui/shell.js').WORKSPACE_IDS; // the registry's, Synth too
    const rows = [];
    for (const ws of ids) {
      const page = await H.open(ctx, `${ctx.baseUrl}#m=${ws}`);
      const st = await H.state(page);
      const extra = await H.until(() => page.evaluate(() => ({
        title: document.title, loaded: window.OSCILLA.app.exps.loaded })),
      (x) => ws !== 'experiments' || x.loaded, 5000);
      rows.push({ ws, workspace: st.workspace, dataMode: st.dataMode, ...extra });
      await page.close();
    }
    const bad = rows.filter((r) => r.workspace !== r.ws || r.dataMode !== r.ws
      || (r.ws === 'experiments' && !r.loaded) || (r.ws === 'about' && !/O aplikaci/.test(r.title)));
    return { ok: bad.length === 0, bad };
  });

  def('hashchange-mode', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    const set = async (hash, ws) => {
      await page.evaluate((h) => { window.location.hash = h; }, hash);
      return H.until(() => H.state(page), (s) => s.workspace === ws, 2000);
    };
    const learn = await set('v=1&m=learn&f=440', 'learn');
    const learnShown = await H.shown(page, '#osc-view-learn');
    const navCurrent = await page.evaluate(() => document.querySelector('[data-osc="nav.learn"]')
      .getAttribute('aria-current'));
    const dual = await set('v=1&m=dual&s=dual&f=440', 'synthesis');
    const sweep = await set('v=1&m=sweep&s=sweep&f=440', 'playground');
    const learnHidden = !(await H.shown(page, '#osc-view-learn'));
    await page.close();
    return { ...H.verdict({
      learn: learn.workspace === 'learn' && learn.mode === 'learn' && learnShown
        && navCurrent === 'page',
      dual: dual.workspace === 'synthesis' && dual.mode === 'dual',
      sweep: sweep.workspace === 'playground' && sweep.mode === 'sweep' && learnHidden,
    }), learn, dual, sweep };
  });

  def('precedence', async (ctx) => {
    const both = await H.open(ctx,
      `${ctx.baseUrl}#m=studio&st=basic-tone&sv=timeline&mr=${RECIPE}`);
    const s1 = await H.state(both);
    const r1 = await both.evaluate(() => ({ f1: window.OSCILLA.app.meas.values.f1,
      template: window.OSCILLA.studio.templateId, subview: window.OSCILLA.app.studio.subview }));
    await both.close();
    const learn = await H.open(ctx, `${ctx.baseUrl}#m=learn&mr=${RECIPE}`);
    const s2 = await H.state(learn);
    const r2 = await learn.evaluate(() => window.OSCILLA.app.meas.values.f1);
    await learn.close();
    return { ...H.verdict({
      studioWins: s1.workspace === 'studio' && r1.template === 'basic-tone'
        && r1.subview === 'timeline',
      recipeStillLoaded: r1.f1 === 50 && r2 === 50,
      mWinsOverRecipe: s2.workspace === 'learn' && s2.mode === 'learn',
    }), s1, r1, s2, r2 };
  });

  def('copy-link', async (ctx) => {
    const page = await H.open(ctx,
      `${ctx.baseUrl}#m=studio&st=basic-tone&sv=timeline&mr=${RECIPE}`);
    const copy = async () => {
      await page.evaluate(() => window.OSCILLA.app.copyConfigUrl());
      await H.frames(page);
      const url = await page.evaluate(() => window.location.href);
      await page.evaluate(() => {
        for (const d of document.querySelectorAll('dialog[open]')) d.close();
        window.OSCILLA.app.alerts = [];
      });
      return url;
    };
    const url = await copy();
    const p = H.params(new URL(url).hash);
    await page.close();
    const again = await H.open(ctx, url);
    const reopened = await H.state(again);
    const r = await again.evaluate(() => ({ f1: window.OSCILLA.app.meas.values.f1,
      template: window.OSCILLA.studio.templateId, subview: window.OSCILLA.app.studio.subview }));
    await again.close();
    // After a `m=learn` link, a switch to Playground: the copied link names the Playground.
    const p2 = await H.open(ctx, ctx.baseUrl);
    await p2.evaluate(() => { window.location.hash = 'v=1&m=learn&f=440'; });
    await H.until(() => H.state(p2), (s) => s.workspace === 'learn');
    await H.navTo(p2, 'playground');
    await p2.evaluate(() => window.OSCILLA.app.copyConfigUrl());
    await H.frames(p2);
    const pg = await H.state(p2);
    await p2.close();
    return { ...H.verdict({
      keepsRecipe: p.mr === RECIPE,
      keepsStudio: p.m === 'studio' && p.st === 'basic-tone' && p.sv === 'timeline',
      instrument: p.v === '1' && !!p.f,
      roundTrip: reopened.workspace === 'studio' && r.template === 'basic-tone'
        && r.subview === 'timeline' && r.f1 === 50,
      namesWorkspace: H.params(pg.hash).m === 'playground' && pg.workspace === 'playground'
        && pg.mode === 'playground',
    }), url, reopened, r, playground: pg.hash };
  });

  def('lab-state-round-trip', async (ctx) => {
    // C018 (finding persist-3): a custom preset, a History entry and the copied config link
    // each restore the Filter, Envelope, Additive and pan settings after they were changed.
    // On the merge base all three stored the V1 instrument only.
    const labsOf = (pg) => pg.evaluate(() => {
      const L = window.OSCILLA.labs;
      // R-3 of the #314 review: the restore reaches the controls as well as the lab state.
      const panEl = document.getElementById('osc-stereo-pan');
      const offEl = document.querySelector('[data-osc="phase.offset"]');
      return { filter: { enabled: L.filter.config.enabled,
        frequency: Math.round(L.filter.config.frequency), Q: +L.filter.config.Q.toFixed(2) },
      envelope: { enabled: L.envelope.enabled, a: L.envelope.adsr.a },
      additive: L.additive.enabled, pan: L.phase.config.pan, phaseDeg: L.phase.config.phaseDeg,
      controls: { pan: panEl.value, panFill: panEl.style.getPropertyValue('--osc-fill'),
        offset: offEl.value } };
    });
    const SAVED = { filter: { enabled: true, frequency: 300, Q: 4 },
      envelope: { enabled: true, a: 0.5 }, additive: true, pan: 0.5, phaseDeg: 90,
      controls: { pan: '0.5', panFill: '75.00%', offset: '90' } };
    const same = (v) => JSON.stringify(v) === JSON.stringify(SAVED);
    // Pan and the phase offset are set through their controls, as a user sets them, so a
    // restore that leaves a control stale shows as the value set before it.
    const setControls = (pg, pan, offset) => pg.evaluate(([p, o]) => {
      const panEl = document.getElementById('osc-stereo-pan');
      panEl.value = String(p);
      panEl.dispatchEvent(new Event('input', { bubbles: true }));
      const offEl = document.querySelector('[data-osc="phase.offset"]');
      offEl.value = String(o);
      offEl.dispatchEvent(new Event('change', { bubbles: true }));
    }, [pan, offset]);
    const change = async (pg) => {
      await pg.evaluate(() => {
        const L = window.OSCILLA.labs;
        L.filter.update({ enabled: false, frequency: 5000, Q: 0.707 });
        L.envelope.update({ enabled: false, adsr: { a: 0.01, d: 0.1, s: 0.7, r: 0.3 } });
        L.additive.update({ enabled: false });
      });
      await setControls(pg, 0, 45);
    };
    const page = await H.open(ctx, ctx.baseUrl);
    await setControls(page, 0.5, 90);
    await page.evaluate(() => {
      const L = window.OSCILLA.labs;
      const a = window.OSCILLA.app;
      L.filter.update({ enabled: true, frequency: 300, Q: 4 });
      L.envelope.update({ enabled: true, adsr: { a: 0.5, d: 0.1, s: 0.5, r: 0.3 } });
      L.additive.update({ enabled: true });
      a.saveName = 'lab state round trip';
      a.savePreset();
      // History entries are written when a plan plays (instrument.js addHistory).
      a.addHistory(a.currentPlan().plan);
    });
    const saved = await labsOf(page);
    await page.evaluate(() => window.OSCILLA.app.copyConfigUrl());
    // The toast when the clipboard took it, else the dialog with the link (file://).
    const note = await until(() => page.evaluate(() => {
      const a = window.OSCILLA.app;
      const toast = a.alerts.find((x) => x.title === 'Config link copied');
      if (toast) return toast.message;
      const el = document.querySelector('[data-osc="copy.note"]');
      return el && el.closest('dialog[open]') && el.textContent.trim() ? el.textContent.trim()
        : null;
    }), { ms: 5000, what: 'lab-state-round-trip: the copy toast or the copy dialog' })
      .catch(() => ''); // judged below, with the restores
    const url = await page.evaluate(() => window.location.href);
    await page.evaluate(() => {
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
    });
    await change(page);
    const changed = await labsOf(page);
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      a.loadPresetFromView(a.presetsFor('custom')[0]);
    });
    const afterPreset = await until(async () => {
      const v = await labsOf(page);
      return same(v) ? v : null;
    }, { ms: 5000, what: 'lab-state-round-trip: the custom preset restores the labs' })
      .catch(() => labsOf(page));
    const presetToast = await page.evaluate(() => {
      const t = window.OSCILLA.app.alerts.at(-1);
      return t ? t.message : null;
    });
    await change(page);
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      a.recallHistory(a.history[0]);
    });
    const afterHistory = await until(async () => {
      const v = await labsOf(page);
      return same(v) ? v : null;
    }, { ms: 5000, what: 'lab-state-round-trip: the History recall restores the labs' })
      .catch(() => labsOf(page));
    await page.close();
    const fresh = await H.open(ctx, url);
    const afterLink = await until(async () => {
      const v = await labsOf(fresh);
      return same(v) ? v : null;
    }, { ms: 8000, what: 'lab-state-round-trip: the copied link restores the labs' })
      .catch(() => labsOf(fresh));
    // The next touch of the Pan slider starts from the restored pan, not the stale control.
    const panAfterTouch = await fresh.evaluate(() => {
      const el = document.getElementById('osc-stereo-pan');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return window.OSCILLA.labs.phase.config.pan;
    });
    const linkHash = H.params(new URL(url).hash);
    await fresh.close();
    // The same link at phone width (390x844): the controls sit in the narrow layout there.
    const phoneCtx = await ctx.browser.newContext({ viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce' });
    let afterPhone = null;
    try {
      const phone = await phoneCtx.newPage();
      phone.setDefaultTimeout(15000);
      phone.on('pageerror', (e) => ctx.errors.push(`pageerror (390x844): ${e.message}`));
      await phone.goto(url, { waitUntil: 'load' });
      await H.ready(phone);
      afterPhone = await until(async () => {
        const v = await labsOf(phone);
        return same(v) ? v : null;
      }, { ms: 8000, what: 'lab-state-round-trip: the copied link restores the labs at 390x844' })
        .catch(() => labsOf(phone));
    } finally {
      await phoneCtx.close();
    }
    return { ...H.verdict({
      savedAsSet: same(saved),
      changedFirst: !same(changed),
      preset: same(afterPreset),
      presetToastNamesLabs: /Filter, Envelope, Additive and Phase & Stereo/.test(presetToast || ''),
      history: same(afterHistory),
      link: same(afterLink),
      touchKeepsPan: panAfterTouch === SAVED.pan,
      linkAtPhoneWidth: same(afterPhone),
      linkHasLabKey: typeof linkHash.lab === 'string' && linkHash.lab.length > 0
        && linkHash.v === '1',
      noteNamesLabs: /Filter, Envelope, Additive and Phase & Stereo/.test(note),
      noteSaysNoSequence: /sequence is not included/.test(note),
    }), saved, changed, afterPreset, afterHistory, afterLink, panAfterTouch, afterPhone, note,
    presetToast, linkLength: url.length };
  });

  def('guard-saved-metadata', async (ctx) => {
    // After a save: a name or notes typed and not stored yet, a failed "Update name and notes",
    // and a rename being typed in Experiments each arm the guard until stored or dropped.
    const page = await H.open(ctx, ctx.baseUrl);
    const runState = await H.complete(page);
    if (runState !== 'COMPLETE') return { ok: false, failed: ['run'], runState };
    await H.save(page);
    const saved = await H.state(page);
    await page.fill('#osc-m-name', 'Navigation gate renamed');
    await H.frames(page);
    const typed = await H.state(page);
    const badge = await page.evaluate(() => {
      const el = document.querySelector('[data-osc="measure.unsaved"]');
      return el.getClientRects().length > 0 ? el.textContent.trim() : null;
    });
    await page.click('#osc-measure-save'); // Update name and notes
    await H.until(() => H.state(page), (s) => !s.armed, 5000);
    const updated = await H.state(page);
    // A failed update: the run stays stored, the edit stays pending.
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      window.__oscAnnotate = a.experimentsAnnotate;
      a.experimentsAnnotate = () => Promise.reject(new Error('navigation gate: refused'));
    });
    await page.fill('#osc-m-notes', 'notes typed after the save');
    await page.click('#osc-measure-save');
    await page.waitForFunction(() => !window.OSCILLA.app.meas.saving, null,
      { timeout: 15000 });
    await H.frames(page);
    const failedUpdate = await H.state(page);
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      a.experimentsAnnotate = window.__oscAnnotate;
      a.meas.notes = '';
      a.alerts = [];
    });
    await H.frames(page);
    const dropped = await H.state(page);
    // A rename being typed in Experiments.
    await H.navTo(page, 'experiments');
    await H.until(() => page.evaluate(() => window.OSCILLA.app.exps.rows.length), (n) => n > 0,
      5000);
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      a.experimentsAskRename(a.exps.rows[0]);
    });
    await page.fill('#osc-exp-rename-name', 'A name being typed');
    await H.frames(page);
    const renaming = await H.state(page);
    await page.keyboard.press('Escape');
    await H.frames(page);
    const cancelled = await H.state(page);
    await page.close();
    const has = (s, re) => s.lost.some((x) => re.test(x));
    return { ...H.verdict({
      savedClean: !saved.armed && saved.listeners === 0,
      typedArmed: typed.armed && typed.listeners === 1 && has(typed, /^measure: Název nebo poznámky/)
        && badge === 'neuložený název nebo poznámky',
      updatedClean: !updated.armed && updated.listeners === 0,
      failedStaysArmed: failedUpdate.armed && has(failedUpdate, /^measure: Název nebo poznámky/)
        && failedUpdate.alerts.includes('Název a poznámky experimentu nebyly aktualizovány'),
      droppedClean: !dropped.armed,
      renameArmed: renaming.armed && has(renaming, /^experiments: A rename being typed$/),
      renameCancelled: !cancelled.armed && cancelled.listeners === 0,
    }), saved: saved.lost, typed: typed.lost, badge, failedUpdate: failedUpdate.lost,
    renaming: renaming.lost, cancelled: cancelled.lost };
  });

  def('guard-memory-store', async (ctx) => {
    // No IndexedDB (blocked site data, some file:// pages): a saved experiment and a saved
    // Studio project live in page memory only, so a reload would lose them.
    const context = await ctx.browser.newContext({ viewport: { width: 1536, height: 1024 },
      reducedMotion: 'reduce' });
    await context.addInitScript(beforeUnloadProbe);
    await context.addInitScript(() => {
      IDBFactory.prototype.open = function refusedOpen() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      };
    });
    const mctx = { ...ctx, context };
    try {
      const page = await H.open(mctx, ctx.baseUrl);
      const runState = await H.complete(page);
      if (runState !== 'COMPLETE') return { ok: false, failed: ['run'], runState };
      await H.save(page);
      const saved = await H.state(page);
      const persistent = await page.evaluate(() => window.OSCILLA.app.exps.persistent);
      const savedReload = await H.reload(page);
      await H.navTo(page, 'studio');
      await page.evaluate(() => window.OSCILLA.app.studioSave());
      await H.until(() => H.state(page), (s) => s.lost.some((x) => /^studio: /.test(x)));
      const studio = await H.state(page);
      const studioPersistent = await page.evaluate(() => window.OSCILLA.app.studio.persistent);
      return { ...H.verdict({
        memoryFallback: persistent === false && studioPersistent === false,
        experimentHeld: saved.armed && saved.listeners === 1
          && saved.lost.includes('experiments: 1 experiment kept in page memory only'),
        reloadAsks: savedReload.dialog === 'beforeunload' && savedReload.stayed,
        studioHeld: !studio.studioDirty && studio.lost.includes(
          'studio: 1 Studio project or patch kept in page memory only'),
      }), saved: saved.lost, studio: studio.lost, savedReload };
    } finally {
      await Promise.race([context.close().catch(() => {}), sleep(5000)]);
    }
  });

  def('seq-unsaved-guard', async (ctx) => {
    const MS = 10000;
    const seqState = (page) => page.evaluate(() => {
      // whatWouldBeLost() re-reads the sources first, so the listener count is current.
      const lost = window.OSCILLA.unsaved.whatWouldBeLost().map((x) => `${x.domain}: ${x.label}`);
      const m = window.OSCILLA.labs.sequencer.editor.model;
      const el = document.querySelector('[data-osc="seq.unsaved"]');
      return { lost, listeners: window.__oscBeforeUnload(), armed: window.OSCILLA.unsaved.armed,
        blocks: m.blocks.length, types: m.blocks.map((b) => b.type).join(','),
        tempoBpm: m.tempoBpm, indicator: !!el && el.getClientRects().length > 0,
        indicatorText: el ? el.textContent.trim() : null };
    });
    const SEQ = 'sequencer: Unsaved sequence';
    const armedSeq = (s) => s.lost.includes(SEQ) && s.listeners === 1 && s.armed && s.indicator;
    const quiet = (s) => s.lost.length === 0 && s.listeners === 0 && !s.armed && !s.indicator;
    // A reload: the browser's beforeunload dialog (dismissed: the page stays) or a new page.
    const reload = async (page, what) => {
      let dialog = null;
      const onDialog = (d) => { dialog = d.type(); d.dismiss().catch(() => {}); };
      page.on('dialog', onDialog);
      await page.evaluate(() => { window.__oscSamePage = true; });
      await page.reload({ waitUntil: 'load', timeout: 3000 }).catch(() => {});
      page.off('dialog', onDialog);
      const stayed = await bounded(page.evaluate(() => window.__oscSamePage === true),
        { ms: MS, what: `${what}: read the page after the reload` }).catch(() => false);
      if (!stayed) {
        await until(() => page.evaluate(() => document.documentElement.dataset.ready === 'true'
          && !!(window.OSCILLA.labs && window.OSCILLA.labs.sequencer)).catch(() => false),
        { ms: 15000, what: `${what}: the reloaded page is ready` });
      }
      return { dialog, stayed };
    };
    const page = await H.open(ctx, ctx.baseUrl);
    const clean = await seqState(page);
    // Lab and instrument settings are configuration, kept by an explicit save (ADR 0045).
    await page.evaluate(() => {
      const O = window.OSCILLA;
      O.labs.filter.update({ enabled: true, frequency: 300 });
      O.labs.envelope.update({ enabled: true });
      O.app.setWaveform('square');
    });
    const labOnly = await seqState(page);
    await H.navTo(page, 'sequencer');
    await page.click('[data-osc="seq.add"]');
    // An item below the menu's first row, which the scroll area clips until C005 lands.
    await page.click('[data-osc="seq.addType"][data-value="burst"]');
    const added = await until(async () => {
      const s = await seqState(page);
      return armedSeq(s) ? s : null;
    }, { ms: MS, what: 'seq-unsaved-guard: an added block arms the guard' }).catch(() => null);
    const addedNow = added || await seqState(page);
    const askReload = await reload(page, 'seq-unsaved-guard (unsaved)');
    const afterAsk = await seqState(page);
    // Export config is the save: the file holds the sequence.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscilla-nav-seq-'));
    const file = path.join(dir, 'config.json');
    await page.click('[data-osc="header.export"]');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: MS }),
      page.click('[data-osc="export.config"]'),
    ]);
    await bounded(download.saveAs(file), { ms: MS, what: 'seq-unsaved-guard: save the export' });
    const exported = await until(async () => {
      const s = await seqState(page);
      return quiet(s) ? s : null;
    }, { ms: MS, what: 'seq-unsaved-guard: Export config disarms the guard' })
      .catch(() => null);
    const exportedNow = exported || await seqState(page);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    await page.mouse.click(3, 1000);
    const quietReload = await reload(page, 'seq-unsaved-guard (exported)');
    await page.mouse.click(3, 1000);
    const fresh = await seqState(page);
    // The exported file restores the sequence; an imported sequence is saved work. The draft
    // is forgotten first (Začít znovu), so the import, not the reload, restores it.
    await page.click('[data-osc="draft.reset"]');
    await until(() => page.evaluate((n) => window.OSCILLA.labs.sequencer.editor.model.blocks
      .length === n, clean.blocks), { ms: MS,
    what: 'seq-unsaved-guard: Začít znovu resets the sequence' });
    await H.navTo(page, 'sequencer');
    await page.setInputFiles('#osc-import-file', file);
    const imported = await until(async () => {
      const s = await seqState(page);
      return s.blocks === addedNow.blocks && s.types === addedNow.types ? s : null;
    }, { ms: MS, what: 'seq-unsaved-guard: the exported file restores the sequence' })
      .catch(() => null);
    const importedNow = imported || await seqState(page);
    await page.selectOption('[data-osc="seq.tempo"]', '90');
    const tempo = await until(async () => {
      const s = await seqState(page);
      return armedSeq(s) ? s : null;
    }, { ms: MS, what: 'seq-unsaved-guard: a Tempo change arms the guard' }).catch(() => null);
    const tempoNow = tempo || await seqState(page);
    await page.selectOption('[data-osc="seq.tempo"]', String(importedNow.tempoBpm));
    const back = await until(async () => {
      const s = await seqState(page);
      return quiet(s) ? s : null;
    }, { ms: MS, what: 'seq-unsaved-guard: the saved tempo again disarms the guard' })
      .catch(() => null);
    const backNow = back || await seqState(page);
    await page.close();
    fs.rmSync(dir, { recursive: true, force: true });
    return { ...H.verdict({
      cleanQuiet: quiet(clean),
      labOnlyQuiet: quiet(labOnly),
      addArms: !!added && added.blocks === clean.blocks + 1
        && added.indicatorText === 'neuložená sekvence',
      reloadAsks: askReload.dialog === 'beforeunload' && askReload.stayed
        && afterAsk.blocks === addedNow.blocks && armedSeq(afterAsk),
      exportDisarms: !!exported && Array.isArray(doc.sequencer && doc.sequencer.blocks)
        && doc.sequencer.blocks.length === addedNow.blocks,
      // U138: the reload gives the exported sequence back from the session draft, still saved
      exportedReloads: quietReload.dialog === null && !quietReload.stayed && quiet(fresh)
        && fresh.blocks === addedNow.blocks && fresh.types === addedNow.types,
      importRestoresQuiet: !!imported && quiet(importedNow),
      tempoArms: !!tempo && tempo.tempoBpm === 90,
      savedTempoQuiet: !!back && back.tempoBpm === importedNow.tempoBpm,
    }), clean, labOnly, added: addedNow, askReload, afterAsk, exported: exportedNow, quietReload,
    fresh, imported: importedNow, tempo: tempoNow, back: backNow };
  });

  def('refused-link-not-in-history', async (ctx) => {
    // A refused link changes nothing, and nothing brings it back: not Back, not a reload.
    const bad = Buffer.from(JSON.stringify({ v: 1, f1: -1 })).toString('base64url');
    const page = await H.open(ctx, ctx.baseUrl);
    const out = {};
    for (const [key, hash] of [['studio', 'm=studio&st=no-such-template'], ['recipe',
      `mr=${bad}`]]) {
      await page.evaluate((h) => { window.location.hash = h; }, hash);
      await H.until(() => H.state(page), (s) => s.alerts.some((t) => /not applied/.test(t)));
      const refused = await H.state(page);
      await page.evaluate(() => { window.OSCILLA.app.alerts = []; });
      await H.navTo(page, 'measure');
      const back = await H.traverse(page, 'back');
      out[key] = { refused, back };
      if (back.left) break;
      await H.navTo(page, 'playground');
    }
    await page.close();
    // At load: the refused address is replaced too.
    const p2 = await H.open(ctx, `${ctx.baseUrl}#m=studio&st=no-such-template`);
    const loaded = await H.state(p2);
    await H.navTo(p2, 'measure');
    const loadBack = await H.traverse(p2, 'back');
    await p2.close();
    const clean = (s) => !!s && !s.left && s.workspace === 'playground'
      && !/st=|mr=/.test(s.hash) && H.params(s.hash).m === 'playground';
    return { ...H.verdict({
      studioRefused: !!out.studio && out.studio.refused.workspace === 'playground'
        && clean(out.studio.refused),
      studioNotBack: !!out.studio && clean(out.studio.back),
      recipeNotBack: !!out.recipe && clean(out.recipe.refused) && clean(out.recipe.back),
      loadReplaced: clean(loaded) && clean(loadBack),
    }), out, loaded: loaded.hash, loadBack };
  });

  def('nav-links', async (ctx) => {
    // Each nav item's href is its workspace's address: opened in a new tab it lands there, and
    // a modified click is left to the browser (a new tab), not taken by the in-page router.
    const page = await H.open(ctx, ctx.baseUrl);
    const links = await page.evaluate(() => [...document.querySelectorAll('[data-osc^="nav."]')]
      .filter((a) => a.tagName === 'A').map((a) => ({ id: a.dataset.osc.slice(4),
        href: a.getAttribute('href') })));
    const modified = await page.evaluate(() => {
      const a = document.querySelector('[data-osc="nav.measure"]');
      let prevented = null;
      const last = (e) => { prevented = e.defaultPrevented; e.preventDefault(); };
      window.addEventListener('click', last);
      a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true,
        ctrlKey: true }));
      window.removeEventListener('click', last);
      return { prevented, workspace: window.OSCILLA.app.workspace };
    });
    await page.close();
    const landed = [];
    for (const l of links) {
      const p = await H.open(ctx, `${ctx.baseUrl}${l.href}`);
      landed.push({ ...l, workspace: (await H.state(p)).workspace });
      await p.close();
    }
    // One link per workspace, read from the code (ui/app.js WORKSPACES) and not restated: a
    // hard-coded twelve broke when Synth became a workspace (#367).
    const { WORKSPACES } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'src', 'js',
      'ui', 'app.js')).href);
    return { ...H.verdict({
      everyWorkspace: links.map((l) => l.id).sort().join() === [...WORKSPACES].sort().join(),
      hrefs: links.every((l) => l.href === `#m=${l.id}`),
      landed: landed.every((l) => l.workspace === l.id),
      modifiedLeftToBrowser: modified.prevented === false && modified.workspace === 'playground',
    }), links: landed.filter((l) => l.workspace !== l.id), modified };
  });

  def('anchor', async (ctx) => {
    // The skip link moves focus without a fragment navigation: no history entry, and the address
    // keeps naming the workspace.
    const page = await H.open(ctx, ctx.baseUrl);
    await H.navTo(page, 'measure');
    const before = await H.state(page);
    await page.focus('.osc-skip');
    await page.keyboard.press('Enter');
    // The skip link's act is the focus move; a fragment navigation would come with it.
    const after = await H.until(() => H.state(page), (s) => s.focus === 'osc-main');
    await page.close();
    return { ...H.verdict({
      addressKept: after.hash === before.hash && after.workspace === 'measure',
      noEntry: after.length === before.length,
      focused: after.focus === 'osc-main',
    }), before: { hash: before.hash, length: before.length },
    after: { hash: after.hash, length: after.length, focus: after.focus } };
  });

  // W5 / ADR 0050: what Space (nothing focused) starts in each workspace. U127: in the Sequencer
  // it is the sequence (core/play-target.js PLAY_TARGET), no longer the instrument's tone.
  const SPACE_EXPECTED = { playground: 'instrument', measure: 'none', experiments: 'none',
    analyzer: 'instrument', filter: 'instrument', compare: 'instrument', synthesis: 'instrument',
    sequencer: 'sequencer', presets: 'instrument', learn: 'none', studio: 'studio',
    about: 'none' };
  const sounding = (page) => page.evaluate(() => ({ instrument: !!window.OSCILLA.app.playing,
    sequencer: !!window.OSCILLA.labs.sequencer.editor.playing,
    studio: !!window.OSCILLA.app.studio.playing }));
  // What sounds, by name ('instrument+studio' when two do), or 'none'.
  const heardOf = (v) => ['instrument', 'sequencer', 'studio'].filter((k) => v[k]).join('+')
    || 'none';
  /**
   * Press Space at `focus` ('body': nothing focused; null: wherever focus is; else a selector)
   * and report what started, then stop it. Both owners claim the key inside its keydown
   * (preventDefault), so "nothing started" is read from the event itself and never from a
   * window of time: an unclaimed key with nothing sounding is 'none' at once, and a claimed
   * key must be heard within the deadline ('claimed-silent' otherwise).
   */
  const pressSpace = async (page, focus) => {
    if (focus === 'body') {
      await page.evaluate(() => {
        const a = document.activeElement;
        if (a && a !== document.body && a.blur) a.blur();
      });
    } else if (focus) {
      await page.focus(focus);
    }
    await page.evaluate(() => {
      window.__oscSpace = null;
      window.addEventListener('keydown', (e) => { window.__oscSpace = e; },
        { capture: true, once: true });
    });
    await page.keyboard.down(' ');
    const key = await until(() => page.evaluate(() => (window.__oscSpace
      ? { claimed: window.__oscSpace.defaultPrevented } : null)),
    { ms: 5000, what: 'the page receives the Space keydown' });
    let heard;
    if (key.claimed) {
      heard = await until(async () => {
        const v = heardOf(await sounding(page));
        return v === 'none' ? null : v;
      }, { ms: 8000, what: 'a claimed Space is heard (instrument or Studio playing)' })
        .catch(() => 'claimed-silent');
    } else {
      heard = heardOf(await sounding(page));
    }
    const focusAt = await page.evaluate(() => {
      const a = document.activeElement;
      return a ? (a.dataset.osc || a.id || a.tagName) : null;
    });
    await page.keyboard.up(' ');
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      a.stopNow();
      if (a.studio.playing) a.studioStop();
      const seq = window.OSCILLA.labs.sequencer;
      if (seq.editor.playing) seq.editor.stop();
    });
    await until(async () => heardOf(await sounding(page)) === 'none',
      { ms: 8000, what: 'the instrument, the sequence and Studio are silent after Space' });
    return { heard, claimed: key.claimed, focus: focusAt };
  };

  def('space-one-meaning', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    // Releases are immediate; continuous playback only keeps a slow engine from hitting the
    // hard limit inside the wait.
    await page.evaluate(() => window.OSCILLA.app.setContinuous(true));
    const got = {};
    for (const ws of Object.keys(SPACE_EXPECTED)) {
      await H.navTo(page, ws);
      got[ws] = (await pressSpace(page, 'body')).heard;
    }
    await H.navTo(page, 'studio');
    const onLink = await pressSpace(page, '[data-osc="nav.studio"]');
    await page.evaluate(() => window.OSCILLA.app.setContinuous(false));
    await page.close();
    const wrong = Object.keys(SPACE_EXPECTED).filter((ws) => got[ws] !== SPACE_EXPECTED[ws]);
    return { ...H.verdict({ everyWorkspace: wrong.length === 0,
      focusedLinkKeepsSpace: onLink.heard === 'none' && !onLink.claimed }), wrong, got, onLink };
  });

  // U127 (C032, docs/reconstruction/07 §4.3): one per-place play-target table. Read from the
  // table itself (core/play-target.js), in every place: Space with nothing focused starts what
  // its row gives Space (nothing where it gives none), and a real click on the status bar's Play
  // (at 390x844, where it is every place's transport key) starts the row's target, the bar then
  // reads Stop and a second click silences everything; where the row has no target the Play is
  // hidden. In the Sequencer both start the sequence and the instrument's tone stays silent; in
  // the Studio both play its transport. Measure's Play runs its primary action (the TEST CONTEXT
  // setup check, no microphone). Every wait is a condition poll with a named deadline.
  def('play-target', async (ctx) => {
    const T = await import(pathToFileURL(path.join(ROOT, 'src', 'js', 'core',
      'play-target.js')).href);
    const page = await H.open(ctx, ctx.baseUrl);
    await page.setViewportSize({ width: 390, height: 844 });
    const ev = (fn, arg) => page.evaluate(fn, arg);
    const read = () => ev(() => {
      const O = window.OSCILLA;
      const a = O.app;
      const b = document.getElementById('osc-sb-play');
      return { ws: a.workspace, instrument: !!a.playing,
        sequencer: !!O.labs.sequencer.editor.playing, studio: !!a.studio.playing,
        synth: !!(a.synth && a.synth.armed), measure: O.measure.state,
        name: b.getAttribute('aria-label'), shown: b.getClientRects().length > 0
          && getComputedStyle(b).display !== 'none' };
    });
    const settle = async (pred, what, ms = 8000) => {
      try {
        return await until(async () => { const v = await read(); return pred(v) ? v : null; },
          { ms, what: `play-target: ${what}` });
      } catch (e) {
        if (e.name !== 'WaitTimeout') throw e;
        return { timedOut: true, ...(await read()) };
      }
    };
    const silent = (v) => !v.instrument && !v.sequencer && !v.studio && !v.synth;
    // What a target's start reads as: the target on, the instrument's tone off unless it is it.
    const started = {
      instrument: (v) => v.instrument,
      sequencer: (v) => v.sequencer && !v.instrument,
      studio: (v) => v.studio && !v.instrument,
      synth: (v) => v.synth && !v.instrument,
      measure: (v) => ['READY', 'INVALID', 'ERROR'].includes(v.measure) && !v.instrument,
    };
    await ev(() => window.OSCILLA.app.setContinuous(true)); // a latch, not a timed trigger
    const res = {};
    for (const ws of Object.keys(T.PLAY_TARGET)) {
      const row = T.PLAY_TARGET[ws];
      await ev((w) => window.OSCILLA.app.setWorkspace(w), ws);
      await until(() => ev((w) => window.OSCILLA.app.workspace === w, ws),
        { ms: 8000, what: `play-target: the ${ws} workspace opens` });
      if (row.target === T.MEASURE_TARGET) await seam.loopback(page, { values: SHORT });
      const space = (await pressSpace(page, 'body')).heard;
      const spaceWant = T.spaceTarget(ws) || 'none';
      const r = { space, spaceOk: space === spaceWant };
      if (!row.target) {
        // The bar hides its Play when the place's row has no target; the hide follows the
        // switch, so wait for it (a Play still shown at the deadline fails).
        const none = await settle((v) => v.ws === ws && silent(v) && !v.shown,
          `${ws}: silent, its Play hidden`);
        r.playOk = !none.timedOut;
        res[ws] = { ...r, hidden: !none.shown };
        continue;
      }
      await settle((v) => v.ws === ws && silent(v), `${ws}: silent before its Play`);
      await page.click('#osc-sb-play');
      const on = await settle(started[row.target], `${ws}: the status Play starts ${row.target}`,
        row.target === T.MEASURE_TARGET ? RUN_MS : 8000);
      let off = on;
      if (row.target !== T.MEASURE_TARGET) {
        const stop = await settle((v) => v.name === 'Zastavit přehrávání',
          `${ws}: the status Play reads Stop`);
        if (!stop.timedOut) await page.click('#osc-sb-play');
        off = await settle(silent, `${ws}: its Stop silences everything`);
      }
      r.playOk = !on.timedOut && !off.timedOut;
      res[ws] = { ...r, on, off };
    }
    await ev(() => window.OSCILLA.app.setContinuous(false));
    await page.close();
    const wrong = Object.keys(res).filter((ws) => !res[ws].spaceOk || !res[ws].playOk);
    return { ...H.verdict({
      everyPlace: wrong.length === 0,
      sequencerPlaysTheSequence: res.sequencer.space === 'sequencer' && res.sequencer.playOk,
      studioPlaysItsTransport: res.studio.space === 'studio' && res.studio.playOk,
    }), wrong, res };
  });

  // Review of #159: Presets says "Press Space to play it here" after Load (A1: and links to the
  // workspace whose TRIGGER plays it, never "Press TRIGGER" on a page without one) and stays in
  // Presets, where no Play control is shown at this width. Space must do what the notice says.
  def('space-after-preset-load', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    await H.navTo(page, 'presets');
    await page.click('[data-osc="presets.load"]:not([disabled])');
    const loaded = await until(() => page.evaluate(() => {
      const a = window.OSCILLA.app;
      const alert = a.alerts.find((x) => /^Načteno: /.test(x.title));
      const said = alert ? `${alert.title} ${alert.message}` : '';
      return said ? { workspace: a.workspace, said,
        coarse: matchMedia('(pointer: coarse)').matches } : null;
    }), { ms: 8000, what: 'Load in Presets announces the loaded preset' });
    const controls = await page.evaluate(() => ['source.hold', 'source.trigger', 'status.play']
      .filter((k) => {
        const el = document.querySelector(`[data-osc="${k}"]`);
        return !!el && el.getClientRects().length > 0;
      }));
    const space = await pressSpace(page, 'body');
    await page.close();
    return { ...H.verdict({
      staysInPresets: loaded.workspace === 'presets',
      // A coarse pointer has no Space: the notice sends the tap to the Playground (A1).
      noticeNamesSpace: loaded.coarse ? /Otevřete Playground a zahrajte ho/.test(loaded.said)
        : /mezerník/.test(loaded.said),
      spacePlaysIt: space.heard === 'instrument',
    }), loaded, controls, space };
  });

  // Review of #159: the compact Studio panel (Playground, Sequencer) has no Space of its own.
  // Every focus target in it is a button, which keeps the key; a click on its title or counts
  // focuses nothing in it, and Space is then the workspace's (the instrument in the Playground,
  // the sequence in the Sequencer since U127), never Studio's.
  def('space-compact-studio-panel', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    await page.evaluate(() => window.OSCILLA.app.setContinuous(true));
    const got = {};
    for (const ws of ['playground', 'sequencer']) {
      await H.navTo(page, ws);
      const panel = '[data-osc="studio.compact"]';
      await page.locator(`${panel} #osc-sc-title`).scrollIntoViewIfNeeded({ timeout: 5000 });
      const focusables = await page.evaluate((sel) => [...document.querySelector(sel)
        .querySelectorAll('[tabindex], a[href], button, input, select, textarea, summary')]
        .filter((el) => el.tabIndex >= 0 && el.tagName !== 'BUTTON')
        .map((el) => el.dataset.osc || el.tagName), panel);
      await page.click(`${panel} #osc-sc-title`);
      const onTitle = await pressSpace(page, null);
      got[ws] = { focusables, heard: onTitle.heard, focus: onTitle.focus };
    }
    await page.evaluate(() => window.OSCILLA.app.setContinuous(false));
    await page.close();
    const each = (f) => Object.values(got).every(f);
    return { ...H.verdict({
      onlyButtonsTakeFocus: each((g) => g.focusables.length === 0),
      spaceIsTheWorkspaces: got.playground.heard === 'instrument'
        && got.sequencer.heard === SPACE_EXPECTED.sequencer,
    }), got };
  });

  def('one-shortcut-dialog', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    const lists = await page.evaluate(() => [...document.querySelectorAll('dialog')]
      .filter((d) => d.querySelector('.osc-shortcuts')).map((d) => d.id));
    const read = () => page.evaluate(() => {
      const open = [...document.querySelectorAll('dialog[open]')];
      const d = open[0];
      const text = (sel) => {
        const el = d && d.querySelector(sel);
        return el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
      };
      return { open: open.map((x) => x.id), title: text('[data-osc="help.title"]'),
        space: text('[data-osc="help.space"] dd'),
        rows: d ? [...d.querySelectorAll('[data-osc="help.workspace"] [data-osc-shortcut]')]
          .map((x) => x.dataset.oscShortcut) : [],
        // What each row is keyed by, as shown (the kbd and what follows it in the dt).
        keys: d ? [...d.querySelectorAll('[data-osc-shortcut] dt')]
          .map((x) => x.textContent.replace(/\s+/g, ' ').trim()) : [],
        kbd: d ? [...d.querySelectorAll('[data-osc-shortcut] kbd')]
          .map((x) => x.textContent.replace(/\s+/g, ' ').trim()) : [],
        note: text('[data-osc="help.note"]'),
        global: d ? d.querySelectorAll('[data-osc="help.global"] [data-osc-shortcut]').length
          : 0,
        timeline: text('[data-osc="help.timeline"]') };
    });
    const openWith = async (sel, menu) => {
      if (menu) await page.click(menu);
      await page.click(sel);
      await H.until(() => page.evaluate(() => !!document.querySelector('dialog[open]')), (v) => v);
      await H.frames(page);
      const r = await read();
      await page.keyboard.press('Escape');
      await H.until(() => page.evaluate(() => !document.querySelector('dialog[open]')), (v) => v);
      return r;
    };
    const play = await openWith('[data-osc="header.help"]');
    await H.navTo(page, 'studio');
    const studio = await openWith('[data-osc="studio.keys"]');
    const studioHelp = await openWith('[data-osc="header.help"]');
    await H.navTo(page, 'measure');
    const measure = await openWith('[data-osc="header.shortcuts"]', '[data-osc="header.overflow"]');
    await page.close();
    const same = [play, studio, studioHelp, measure].every((r) => r.open.length === 1
      && r.open[0] === 'osc-dlg-help' && r.global > 0);
    const views = { play, studio, measure };
    const repeated = Object.keys(views).filter((k) => new Set(views[k].keys).size
      !== views[k].keys.length);
    // A kbd holds keys, never a sentence about where they apply.
    const prose = Object.keys(views).filter((k) => views[k].kbd.some((t) => / (on|in) /.test(t)
      || /timeline:/.test(t)));
    return { ...H.verdict({
      eachKeyOnce: repeated.length === 0,
      kbdHoldsKeysOnly: prose.length === 0,
      noCompactPanelSpace: !play.rows.includes('studio-panel-space'),
      studioKeyboardPaths: /Every drag has a keyboard path/.test(studio.note || '')
        && play.note === null,
      oneDialog: lists.length === 1 && lists[0] === 'osc-dlg-help',
      sameDialog: same,
      playground: play.title === 'Playground' && /^Hold to play/.test(play.space || '')
        && play.rows.includes('trigger') && !play.rows.includes('quick-add')
        && play.timeline === null,
      studio: studio.title === 'Studio' && studio.space === 'Play / stop the Studio transport'
        && ['quick-add', 'connect', 'find', 'undo'].every((k) => studio.rows.includes(k))
        && !studio.rows.includes('trigger') && /^Space play or stop/.test(studio.timeline || ''),
      studioViaHelp: JSON.stringify(studioHelp) === JSON.stringify(studio),
      measure: measure.title === 'Měření' && /^Nothing/.test(measure.space || '')
        && measure.rows.includes('measure-abort') && !measure.rows.includes('trigger')
        && !measure.rows.includes('quick-add'),
    }), repeated, prose, lists, play, studio, measure };
  });

  // H004: a control reaches the workspace, focus target or dialog its accessible name states.
  const reach = (pred, what, ms = 5000) => until(pred, { ms, what }).catch((e) => {
    if (e.name === 'WaitTimeout') return null;
    throw e;
  });
  def('control-names', async (ctx) => {
    const page = await H.open(ctx, `${ctx.baseUrl}#m=measure`);
    const nameOf = (sel) => page.evaluate((s) => {
      const el = document.querySelector(s);
      return el ? (el.getAttribute('aria-label') || el.textContent).replace(/\s+/g, ' ').trim()
        : null;
    }, sel);
    // B6: the logo goes home.
    const BRAND = '[data-osc="header.brand"]'; // the Pro navbar's logo (F002)
    // U120: the description is a hidden Czech span outside the lang="en" link (aria-describedby).
    const logo = { name: await nameOf(BRAND),
      title: await page.getAttribute(BRAND, 'title'),
      description: await page.evaluate((s) => {
      const el = document.querySelector(s);
      const d = el && document.getElementById(el.getAttribute('aria-describedby') || '');
      return d ? { text: d.textContent.trim(), hidden: d.hidden, inside: el.contains(d),
        lang: d.closest('[lang]')?.getAttribute('lang') ?? null } : null;
    }, BRAND) };
    await page.click(BRAND);
    logo.reached = await reach(() => page.evaluate(() => (window.OSCILLA.app.workspace
      === 'playground' ? new URLSearchParams(window.location.hash.slice(1)).get('m') : null)),
    'control-names: the logo opens the Playground');
    // B7: the skip link names the workspace shown and lands on the main region holding it.
    const skip = {};
    for (const ws of ['playground', 'measure', 'studio']) {
      if (ws !== 'playground') {
        await page.evaluate((w) => { window.location.hash = `#m=${w}`; }, ws);
        await reach(() => page.evaluate((w) => window.OSCILLA.app.workspace === w, ws),
          `control-names: #m=${ws} opens ${ws}`);
      }
      const name = await reach(async () => {
        const n = await nameOf('.osc-skip');
        return /instrument/.test(n || '') ? null : n;
      }, `control-names: the skip link is re-labelled for ${ws}`);
      await page.focus('.osc-skip');
      await page.keyboard.press('Enter');
      const landed = await reach(() => page.evaluate((w) => {
        const a = document.activeElement;
        if (!a || a.tagName !== 'MAIN') return null;
        const view = document.getElementById(`osc-view-${w}`);
        const shown = w === 'playground' ? a.querySelector(':scope > h1')
          : view && view.getClientRects().length > 0 && view;
        return shown && a.contains(shown) ? a.id : null;
      }, ws), `control-names: the skip link focuses the main region holding ${ws}`);
      skip[ws] = { name, landed };
    }
    // B8: the header "?" opens the dialog it is named for. A phone hides it; there More's
    // "Keyboard shortcuts" is the way to that dialog, and is judged the same way.
    const helpShown = await H.shown(page, '[data-osc="header.help"]');
    const opener = helpShown ? '[data-osc="header.help"]' : '[data-osc="header.shortcuts"]';
    const helpName = await nameOf(opener);
    if (!helpShown) await page.click('[data-osc="header.overflow"]');
    await page.click(opener);
    const help = await reach(() => page.evaluate(() => {
      const d = [...document.querySelectorAll('dialog[open]')];
      if (d.length !== 1) return null;
      const t = document.getElementById(d[0].getAttribute('aria-labelledby'));
      return { id: d[0].id, title: t ? t.textContent.trim() : null,
        focusInside: d[0].contains(document.activeElement) };
    }), 'control-names: the header "?" opens one dialog');
    await page.keyboard.press('Escape');
    await reach(() => page.evaluate(() => !document.querySelector('dialog[open]')),
      'control-names: Escape closes the shortcut dialog');
    // B13: Import is not in the Export menu; More's import opens the file picker.
    const exportItems = await page.evaluate(() => [...document
      .querySelectorAll('#osc-export-menu [role^="menuitem"]')].map((b) => b.textContent.trim()));
    await page.click('[data-osc="header.overflow"]');
    const importName = await nameOf('[data-osc="config.import"]');
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null),
      page.click('[data-osc="config.import"]'),
    ]);
    const picker = chooser ? await chooser.element().evaluate((x) => x.id) : null;
    await page.close();
    return { ...H.verdict({
      logoNamed: /^OSCILLA · /.test(logo.name || '') && logo.title === null
        && logo.description?.text === 'Otevřít Playground' && logo.description.hidden
        && !logo.description.inside && logo.description.lang === 'cs',
      logoOpensPlayground: logo.reached === 'playground',
      skipNamed: skip.playground.name === 'Přeskočit na hlavní obsah: Playground'
        && skip.measure.name === 'Přeskočit na hlavní obsah: Měření'
        && skip.studio.name === 'Přeskočit na hlavní obsah: Studio',
      skipLands: ['playground', 'measure', 'studio'].every((w) => skip[w].landed === 'osc-main'),
      helpNamed: helpName === 'Klávesové zkratky',
      helpOpensIt: !!help && help.id === 'osc-dlg-help' && help.title === helpName
        && help.focusInside,
      exportHasNoImport: exportItems.length > 0 && !exportItems.some((t) => /import/i.test(t)),
      importOpensPicker: /^Importovat nastavení/.test(importName || '') && picker === 'osc-import-file',
    }), logo, skip, helpShown, helpName, help, exportItems, importName, picker };
  });

  def('experiment-row-keyboard', async (ctx) => {
    const page = await H.open(ctx, ctx.baseUrl);
    const runState = await H.complete(page);
    if (runState !== 'COMPLETE') return { ok: false, failed: ['run'], runState };
    await H.save(page);
    await H.navTo(page, 'experiments');
    const id = await reach(() => page.evaluate(() => {
      const r = window.OSCILLA.app.exps.rows[0];
      return r ? r.id : null;
    }), 'experiment-row-keyboard: the saved run is listed', 10000);
    const sel = `[data-osc="exp.row"][data-id="${id}"] .osc-x-main`;
    const row = await page.evaluate((s) => {
      const el = document.querySelector(s);
      const a = window.OSCILLA.app;
      window.__oscOpened = [];
      const open = a.experimentsOpen;
      a.experimentsOpen = (...args) => {
        window.__oscOpened.push(args[0]);
        return open.apply(a, args);
      };
      return el ? { role: el.getAttribute('role'), tabIndex: el.tabIndex } : null;
    }, sel);
    await page.focus(sel);
    await page.keyboard.press('Enter');
    const enter = await reach(() => page.evaluate((x) => {
      const d = window.OSCILLA.app.exps.detail;
      return window.__oscOpened.length === 1 && d && d.id === x ? window.__oscOpened.slice()
        : null;
    }, id), 'experiment-row-keyboard: Enter opens the record');
    await page.focus(sel);
    await page.keyboard.press('Space');
    const space = await reach(() => page.evaluate(() => (window.__oscOpened.length === 2
      ? window.__oscOpened.slice() : null)), 'experiment-row-keyboard: Space opens the record');
    await page.close();
    return { ...H.verdict({
      focusableButton: !!row && row.role === 'button' && row.tabIndex === 0,
      enterOpens: !!enter && enter[0] === id,
      spaceOpens: !!space && space[1] === id,
    }), row, enter, space };
  });

  def('keyboard-link', async (ctx) => {
    const read = (page) => page.evaluate(() => {
      const a = window.OSCILLA.app;
      const el = document.querySelector('[data-osc="keyboard"]');
      const sw = document.querySelector('[data-osc="keyboard.arm"]');
      return { workspace: a.workspace, letters: a.kbdLetters, here: a.kbdArmedHere,
        shown: !!el && el.getClientRects().length > 0,
        checked: sw ? sw.getAttribute('aria-checked') : null, hash: window.location.hash };
    });
    // U134 (the owner's Q114, replacing Q105 'armed everywhere'): the letter keys play only in
    // the instrument places under one global switch; the link key sets that switch for the page
    // (kbd=1 on, kbd=0 off) and never stores it. Measure, no instrument place, never plays.
    const plain = await H.open(ctx, `${ctx.baseUrl}#m=measure`);
    const m0 = await read(plain);
    await plain.close();
    const play = await H.open(ctx, `${ctx.baseUrl}#m=playground&kbd=1`);
    const p1 = await read(play);
    await H.navTo(play, 'measure');
    const away = await H.until(() => read(play), (s) => s.workspace === 'measure');
    await play.close();
    const studio = await H.open(ctx, `${ctx.baseUrl}#m=studio&kbd=1`);
    const s1 = await read(studio);
    await studio.evaluate(() => { window.location.hash = 'm=playground&kbd=0'; });
    const s2 = await H.until(() => read(studio), (s) => s.workspace === 'playground');
    await studio.close();
    const none = await H.open(ctx, `${ctx.baseUrl}#m=measure&kbd=1`);
    const m1 = await read(none);
    await none.close();
    const after = await H.open(ctx, `${ctx.baseUrl}#m=synth`);
    const y1 = await read(after);
    await after.close();
    return { ...H.verdict({
      measureSilent: m0.workspace === 'measure' && !m0.here && m0.letters
        && m0.checked === 'true' && m0.shown,
      playgroundArmed: p1.workspace === 'playground' && p1.here && p1.shown
        && p1.checked === 'true',
      // The docked keys stay in Measure (K247), but its letter keys play nothing (U134).
      leavesTheAddress: away.workspace === 'measure' && !/kbd=/.test(away.hash) && away.shown
        && !away.here,
      studioArmed: s1.workspace === 'studio' && s1.here && s1.shown,
      linkOffInPage: s2.workspace === 'playground' && !s2.letters && !s2.here
        && s2.checked === 'false',
      measureNeverPlays: m1.workspace === 'measure' && m1.letters && !m1.here && m1.shown,
      linkNotStored: y1.workspace === 'synth' && y1.letters && y1.here && y1.checked === 'true',
    }), m0, p1, away, s1, s2, m1, y1 };
  });

  def('no-console-errors', async (ctx) => ({ ok: ctx.errors.length === 0,
    errors: ctx.errors.slice(0, 8) }));

  return checks;
}

async function runOne(browserName, origin, baseUrl) {
  const browser = await playwright[browserName].launch(LAUNCH[browserName]);
  const context = await browser.newContext({ viewport: { width: VIEW_W, height: VIEW_H },
    reducedMotion: 'reduce' });
  await context.addInitScript(beforeUnloadProbe);
  const ctx = { browser, browserName, origin, baseUrl, context, errors: [] };
  const results = {};
  for (const { name, fn } of defineChecks()) {
    if (ONLY && !ONLY.has(name) && name !== 'no-console-errors') continue;
    const t0 = Date.now();
    try {
      const v = await Promise.race([
        fn(ctx),
        sleep(120000).then(() => ({ ok: false, detail: 'timeout 120 s' })),
      ]);
      results[name] = { ...v, ms: Date.now() - t0 };
    } catch (e) {
      results[name] = { ok: false, detail: String(e.message || e).split('\n')[0],
        ms: Date.now() - t0 };
    }
    for (const p of context.pages()) {
      await Promise.race([p.close().catch(() => {}), sleep(3000)]);
    }
  }
  await Promise.race([browser.close().catch(() => {}), sleep(10000)]);
  return results;
}

(async () => {
  await RUN.ready();
  if (!fs.existsSync(DIST)) {
    console.error(`missing ${DIST}: run npm run build`);
    process.exit(2);
  }
  const server = ORIGINS.includes('http') ? await serveDist(DIST, { prefix: 'oscilla-navigation-' }) : null;
  const all = {};
  let failed = 0;
  try {
    for (const b of BROWSERS) {
      for (const o of ORIGINS) {
        const base = o === 'file' ? pathToFileURL(DIST).href : server.url;
        const key = `${b}/${o}`;
        const t0 = Date.now();
        const res = await runOne(b, o, base);
        all[key] = res;
        const names = Object.keys(res);
        RUN.reportLeg({ leg: key, checks: names.length });
        const bad = names.filter((n) => !res[n].ok);
        failed += bad.length;
        console.log(`${bad.length ? 'FAIL' : 'PASS'} ${key}/navigation: ${names.length - bad.length}/`
          + `${names.length} checks (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
        for (const n of bad) {
          const why = res[n].failed ? `failed [${res[n].failed.join(', ')}] ` : '';
          console.log(`   x ${n}: ${why}${JSON.stringify(res[n]).slice(0, 900)}`);
          // The line above is cut; each failed part follows in full, on its own line.
          for (const f of res[n].failed || []) {
            const part = res[n][f];
            if (part !== undefined) console.log(`     ${n}.${f}: ${JSON.stringify(part)}`);
          }
        }
      }
    }
  } finally {
    if (server) {
      server.close();
    }
  }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, `${JSON.stringify(all, null, 2)}\n`);
  process.exit(failed ? 1 : 0);
})();
