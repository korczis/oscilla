#!/usr/bin/env node
// suite-pace: shared (the graph editor; no audio judged)
// OSCILLA V3.1 Studio workspace and graph editor gate: the built dist/index.html in chromium,
// firefox and webkit, from file:// (every check) and from a GitHub-Pages-like sub-path
// (http://127.0.0.1:<port>/oscilla/, the smoke checks). Spec §50-§80, §118-§141, §185,
// §194-§197, §206, §214-§215; plan V409-V413, V421-V423 UI, V426 UI, V428-V429.
//
//   node tests/browser/v31-studio-graph.cjs [--browsers chromium,firefox,webkit]
//        [--origins file,http] [--only name1,name2] [--json out.json]   (or OSC_BROWSERS=...)
//
// Every check starts from a shipped template (§256: templates are the fixtures) through the real
// UI path (studioLoadTemplate) and drives the editor with real pointer and keyboard input
// (page.mouse, page.keyboard, page.touchscreen); the model is read back through
// window.OSCILLA.studio (the ONE store). Checks (asserted):
//   controls-labelled    every interactive Studio control (view and dialogs, in every state
//                        that shows one) is visible somewhere, named and keyboard-reachable
//   nav-and-render       Studio sits before About; the Subtractive Synth renders 6 nodes, 5
//                        cables, typed port glyphs, the graph summary; no horizontal overflow
//   library-add          click inserts at the viewport centre, drag drops at the pointer (logical
//                        coordinates); undo / redo; one Master Output (the item is disabled)
//   node-drag            a mouse drag moves the node (snapped to the 8-unit grid), the attached
//                        cables follow, ONE history entry; undo restores the position exactly
//   cable-connect        drag from an output to a compatible input → EDGE_ADD, announced
//   cable-reject         audio output onto a control input → no edge, the type reason announced;
//                        an instantaneous feedback loop → refused with the §39 sentence
//   cable-to-blank       a cable dropped on blank canvas opens the picker of compatible types;
//                        choosing one adds the node AND the connection as one undo entry
//   cable-reroute        K008: a cable dropped on an occupied input replaces its cable; a cable
//                        dragged off its input is re-routed to another input or deleted on
//                        empty canvas; each is one undo entry (undo restores it); a type
//                        mismatch and a feedback loop are refused with their sentence and
//                        leave the model and the history as they were, the picked-up cable
//                        drawn again where it was
//   graph-keys-k009      K009: Shift+Delete on the Envelope deletes it and bridges Oscillator ->
//                        Filter in one undo entry; M mutes the clicked cable and M again
//                        unmutes it (is-muted drawn); L tidies the graph in one undo entry and
//                        a second L changes nothing (it says the graph is already tidy)
//   tidy-layout          V637 (ADR 0087): with every box moved into one row, L on the demo
//                        song at 1536x1024 and 390x844 touch, and on the Subtractive Synth at
//                        390x844, moves the boxes as one undo entry to places where no two
//                        drawn boxes overlap; the synth wraps into rows on the phone, the demo
//                        song stays one strip (rows would cross cables); Undo restores
//   select-delete-cable  clicking a cable selects it (Inspector: Connection); Delete removes it
//   multi-select         Shift-click, Shift-drag rectangle; Ctrl/Cmd C, V (new ids, offset,
//                        internal edges kept), Ctrl/Cmd D; Delete removes nodes and their edges;
//                        focus lands on a node, never on <body>
//   pan-zoom-frame       blank-canvas drag pans; K007: a wheel (two-finger scroll) pans by its
//                        deltaX / deltaY without zooming, Ctrl + wheel (a trackpad pinch in
//                        Chromium and Firefox) zooms at the pointer (logical point kept), and
//                        so do Safari's gesturestart / gesturechange events (synthesized here:
//                        no real trackpad), their default (page zoom) prevented; buttons and
//                        F / A frame; view changes are not undoable and not dirty
//   minimap              V602 (§153): the Minimap toggle shows the graph and the viewport
//                        rectangle; a pointer press, a pointer drag and the keys (arrows,
//                        Shift+arrows, Home) move the viewport, and a key and the pointer at
//                        the point it stands for give the same view; the graph, history,
//                        revision and dirty state never change
//   inspector            typed cutoff "2.4k" → 2400 Hz; invalid text refused with the range;
//                        a slider drag is one history entry; AUTOMATE creates / reveals a lane;
//                        no AUTOMATE on a low-pass Q, with the reason (R7); rename; clip
//                        start/duration
//   v272-inspector       §272 C2, C3, C8: a refused clip Start, Position X or Name is marked
//                        on its field (aria-invalid, a visible message it describes) and shows
//                        the model's value after blur; units are in each field's description
//                        (Depth across Mapping); Automate reads "Automate <param>" / "Show
//                        <param> lane" with no aria-pressed and follows a lane added or
//                        removed; compact chips mark the selection with aria-current
//   keyboard-connect     keyboard only: focus a node, C opens the list of compatible inputs,
//                        Enter connects; arrows nudge (one entry per key sequence)
//   focus-never-body     V431 review: Tab after a press that moved no focus selects the
//                        focused node (Delete removes it, not the old selection); undo /
//                        redo, a disabled Undo button, the timeline, the compact chips and
//                        Back never leave focus on <body>
//   v272-c1-timeline-focus  V272 C1: Delete on a lane's only point, Remove lane, undo on the
//                        details panel's Close and details Delete point move focus to the next
//                        lane's add button, Automate, or the track's add button; never <body>
//   v272-c4-dialog-live  V272 C4: what is said while a Studio dialog stays open (patch Export,
//                        Library Delete) is said in a live region inside it, exposed (chromium
//                        reads the accessibility tree)
//   v272-c5-keyboard-multiselect  V272 C5: Tab, T, Shift+Tab select Oscillator 1 and Envelope 1
//                        by keyboard alone; Save as patch covers both; T removes; Ctrl/Cmd A
//                        then Tab keeps the selection
//   v272-c7-add-status   V272 C7: the Add node dialog's status region says "No node type
//                        matches" and counts the matches
//   fuzzy-add            V610: quick add by N, "fltr" (the letters in order) lists Filter
//                        first and the status names it; Enter adds it, selected and named in
//                        the Inspector; by pointer (Add node, "lp" the alias, click the first
//                        row); reopened empty, the recent Filter is listed first and named as
//                        the Enter target; by touch (tap Add node, "eq", tap the row) in a
//                        hasTouch page
//   inspector-focus      V431 U2: keyboard Enter on an Inspector connection link, "Select
//                        source" and "Duplicate" lands on the resulting view's heading or the
//                        same action of the copy, never <body>
//   inspector-phone-focus  V431 U7, U8 at 390 x 844 touch: Inspector Connect… and Delete keep
//                        focus in the visible Inspector (never the hidden graph, <body> or
//                        main); "Show Cutoff lane" opens the Timeline subview, shows the
//                        lane, focuses its add-point button and says so
//   graph-summary        K168 on a 26-node patch (the owner's shape): the Inspector's summary is
//                        an accordion (buttons with aria-expanded, Signal paths and Not
//                        connected open), one line per path with every node and no "more";
//                        Enter opens Modulation (8 of 11) and Show all lists all 11; a name with
//                        markup stays text; the unconnected node's Connect… opens the connection
//                        list of its audio output and Escape leaves the edges as they were;
//                        Enter on a node of a path selects it in the graph and focuses it there
//                        (the Inspector follows); at 390 x 844 the summary shows with no
//                        horizontal scroll
//   inactive-cables      V431 A5/X3: Osc → Recorder (no Web Audio route) and LFO → Q on a
//                        low-pass filter (no audible effect) are drawn is-inactive with a
//                        sparse dash and a midpoint cross, out of the running emphasis, with
//                        the reason in their label and the connection Inspector; a band-pass
//                        type makes the Q cable live again
//   escape-priority      Escape cancels a cable drag (no edge), then tap-connect mode, and
//                        only then stops audio (§185)
//   play-stop            PLAY starts the runtime on the engine, edits while playing re-apply,
//                        STOP / Escape release every node (0 engine nodes and sources);
//                        exclusivity: Playground play stops the Studio; the Playground still
//                        plays and stops afterwards
//   compact-sync         the Playground compact widget is the same store: a clip moved there
//                        (keyboard) is the clip the full Studio shows; a Filter added in the
//                        full Studio appears in the compact signal path; EXPAND opens Studio
//   compact-cables       G004 at 1536x1024 and 390x844: the compact cables end at their ports
//                        (the Filter's CONTROL and AUDIO ends differ) and wear the full graph's
//                        edge style (one style table)
//   templates            the gallery lists every template of the library (V617: First Patch
//                        among them) and opens each; Measurement Sweep shows the
//                        Microphone as unavailable/degraded with a reason (§171)
//   patches-files        save project locally, Open dialog lists it; export .oscilla-studio.json
//                        and re-import it (identical semantics); save a selection as a patch,
//                        insert it (undoable); malformed and hostile files are refused
//   mobile-tap-connect   375 x 812 touch: GRAPH / TIMELINE / INSPECTOR subviews; tap an output,
//                        tap a highlighted input → connected; 44 px toolbar targets
//   review-open-ui       V431 U10-U12: the empty graph shows a hint naming the First Patch
//                        template (V617; gone with the first node);
//                        Play is "Play the Studio" in the toolbar and the compact widget and
//                        only aria-pressed says it plays; each subview tab controls a tabpanel
//   phone-port-targets   V431 U9, U10 at 390 x 844 touch: after Frame all every port target is
//                        at least 24 px tall; the empty-graph hint shows on the phone
//   light-theme          node titles, port labels and cables keep contrast on the light theme
//   dark-theme           §272 C6: node category and control-input labels keep 4.5:1 on the
//                        node surface in the dark theme
//   view-zoom            K170 at 1536x1024 and 390x844 touch, on a fresh page: the model's
//                        graph zoom equals --osc-sg-z on the world element on every frame from
//                        load, keys docked (armed) and not; a fitted view fits again on Arm,
//                        Disarm and a window resize (Frame All then changes nothing), and after
//                        Zoom in neither Arm nor Disarm changes the zoom
//   screenshots          tests/visual/out-studio/ (not committed): desktop, phone, light
//   no-console-errors
'use strict';
const { serveDist } = require('./lib/serve.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const suite = require('./lib/suite.cjs');
const { until } = require('./lib/wait.cjs');

// The Studio subviews, from the workspace that defines them: a check reads a collection's size
// from its source and never restates it (tests/unit/browser-collection-counts.test.mjs).
const studioSubviews = async () => (await import(pathToFileURL(path.join(__dirname, '..', '..',
  'src', 'js', 'ui', 'studio', 'workspace.js')).href)).STUDIO_SUBVIEWS;

// A Studio clip-target reason, from the module that words it: a check never restates its text.
const clipTargetText = async (key) => (await import(pathToFileURL(path.join(__dirname, '..', '..',
  'src', 'js', 'studio', 'clip-targets.js')).href)).CLIP_TARGET_TEXT[key];

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const DIST = path.resolve(__dirname, '..', '..', 'dist', 'index.html');
const OUT = path.resolve(__dirname, '..', 'visual', 'out-studio');
const RUN = suite.open({ name: 'v31-studio-graph', browsers: arg('browsers'),
  origins: arg('origins'), defaultOrigins: ['file', 'http'] });
const playwright = RUN.playwright;
const BROWSERS = RUN.browsers;
const ORIGINS = RUN.origins;
const ONLY = arg('only', '') ? new Set(arg('only', '').split(',')) : null;
const JSON_OUT = arg('json', '');
const HTTP_CHECKS = new Set(['nav-and-render', 'node-drag', 'cable-connect', 'play-stop',
  'patches-files', 'no-console-errors']);
const LAUNCH = {
  chromium: { args: ['--autoplay-policy=no-user-gesture-required'] },
  firefox: { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0,
    'media.autoplay.block-webaudio': false } },
  webkit: {},
};
const FEEDBACK = 'Connection rejected: This would create an unsupported instantaneous audio '
  + 'feedback loop.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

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
  /** Open the Studio workspace on a fresh template document. */
  /** A fresh touch page of dist (hasTouch, no mobile emulation) after the app is ready, with the
   * safety notice collapsed; the caller closes `ctx`. */
  touchPage: async (browser, baseUrl, viewport) => {
    const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: false });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(baseUrl);
      await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
      await page.evaluate(() => { const a = window.OSCILLA.app; a.alerts = [];
        if (!a.safetyCollapsed) a.collapseSafety(); });
    } catch (e) {
      await ctx.close();
      throw e;
    }
    return { ctx, page, errors };
  },
  fresh: async (page, id = 'subtractive-synth') => {
    await page.evaluate(async (tid) => {
      const a = window.OSCILLA.app;
      const s = window.OSCILLA.studio;
      if (s.transport && s.transport.playing) await a.studioStop();
      a.alerts = [];
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
      if (a.workspace !== 'studio') a.setWorkspace('studio');
      a.studioLoadTemplate(tid);
    }, id);
    await page.waitForFunction(() => document.querySelector('#osc-app').dataset.mode === 'studio',
      null, { timeout: 10000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() =>
      requestAnimationFrame(r))));
    await page.evaluate(() => window.OSCILLA.studio.editor.frameAll());
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() =>
      requestAnimationFrame(r))));
  },
  model: (page) => page.evaluate(() => {
    const m = window.OSCILLA.studio.model;
    return { nodes: m.graph.nodes.map((n) => ({ id: n.id, type: n.type, x: n.position.x,
      y: n.position.y, name: n.metadata.name, params: n.params })),
    edges: m.graph.edges.map((e) => ({ id: e.id, from: e.from, to: e.to, props: e.props })),
    clips: m.timeline.clips.map((c) => ({ id: c.id, start: c.start, duration: c.duration })),
    view: m.view.graph };
  }),
  sel: (page) => page.evaluate(() => {
    const s = window.OSCILLA.studio.selection;
    return { nodes: [...s.nodes], edges: [...s.edges], clips: [...s.clips] };
  }),
  undoDepth: (page) => page.evaluate(() => window.OSCILLA.studio.store.debugInfo().undoDepth),
  /** Screen centre of an element selected in the page. */
  center: (page, sel) => page.evaluate((q) => {
    const el = document.querySelector(q);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }, sel),
  port: (node, dir, port) => `.osc-sg-node[data-node-id="${node}"] .osc-sg-port[data-dir="${dir}"]`
    + `[data-port="${port}"] .osc-sg-glyph`,
  nodeTitle: (node) => `.osc-sg-node[data-node-id="${node}"] .osc-sg-title`,
  /** Press at a, move to b and release; the caller polls the state the gesture commits. */
  drag: async (page, a, b, steps = 12) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + (b.x - a.x) / steps, a.y + (b.y - a.y) / steps);
    await page.mouse.move(b.x, b.y, { steps });
    await page.mouse.up();
  },
  /** Press at a and move to b without releasing (no settling sleep: the caller polls). */
  stroke: async (page, a, b, steps = 12) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + (b.x - a.x) / steps, a.y + (b.y - a.y) / steps);
    await page.mouse.move(b.x, b.y, { steps });
  },
  banner: (page) => page.evaluate(() => document.querySelector('[data-osc="studio.graph.banner"]')
    .textContent),
  /** Record every text the two Studio live regions receive. */
  recordLive: (page) => page.evaluate(() => {
    if (window.__studioLive) { window.__studioLive.length = 0; return; }
    const log = [];
    window.__studioLive = log;
    for (const sel of ['[data-osc="studio.live"]', '[data-osc="studio.alert"]']) {
      const el = document.querySelector(sel);
      new MutationObserver(() => {
        const t = el.textContent.replace(/\u200b/g, '');
        if (t) log.push(t);
      }).observe(el, { childList: true, characterData: true, subtree: true });
    }
  }),
  live: (page) => page.evaluate(() => (window.__studioLive || []).slice()),
  counts: (page) => page.evaluate(() => window.OSCILLA.studio.counts()),
  frames: (page, n = 2) => page.evaluate((k) => new Promise((r) => {
    let i = 0;
    const f = () => (++i >= k ? r() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  }), n),
  /** Where keyboard focus is: 'BODY', `node:<id>`, `key:<data-key>`, a data-osc or a tag. */
  where: (page) => page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return 'BODY';
    return a.dataset.nodeId ? `node:${a.dataset.nodeId}` : a.dataset.key ? `key:${a.dataset.key}`
      : a.dataset.osc || a.tagName.toLowerCase();
  }),
  /** Poll read() until test(value) holds, under a named deadline; the last value either way. */
  settle: async (read, test, what, ms = 5000) => {
    let last;
    try {
      return await until(async () => {
        last = await read();
        return test(last) ? last : null;
      }, { ms, what });
    } catch (e) {
      if (e.name !== 'WaitTimeout') throw e;
      return last;
    }
  },
};

/**
 * In-page: every interactive [data-osc] control of the Studio view and the Studio dialogs, with
 * its accessible name, visibility and keyboard reachability (the app.cjs audit, scoped).
 */
function auditStudio() {
  const INTERACTIVE = 'button, input, select, textarea, a[href], [role="switch"], [role="tab"],'
    + ' [role="radio"], [tabindex]:not([tabindex="-1"])';
  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const name = (el) => {
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/).map((id) => text(document.getElementById(id))).join(' ').trim();
      if (t) return t;
    }
    const al = el.getAttribute('aria-label');
    if (al && al.trim()) return al.trim();
    if (el.id) {
      const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lab && text(lab)) return text(lab);
    }
    const wrap = el.closest('label');
    if (wrap && text(wrap)) return text(wrap);
    if (['BUTTON', 'A'].includes(el.tagName) || el.getAttribute('role')) {
      if (text(el)) return text(el);
    }
    return el.title || '';
  };
  const visible = (el) => {
    if (el.closest('[hidden]') || el.closest('dialog:not([open])')) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const reachable = (el) => {
    if (el.tabIndex >= 0) return true;
    const role = el.getAttribute('role');
    return (role === 'radio' || role === 'tab') && [...el.parentElement.children]
      .some((x) => x.getAttribute('role') === role && x.tabIndex >= 0);
  };
  const out = [];
  document.querySelectorAll('#osc-view-studio [data-osc], [data-osc-studio-dialog] [data-osc]')
    .forEach((el) => {
      if (!el.matches(INTERACTIVE)) return;
      out.push({ osc: el.dataset.osc, name: name(el), visible: visible(el),
        reachable: reachable(el) });
    });
  return out;
}

// ------------------------------------------------------------------------------ checks
function defineChecks() {
  const checks = [];
  const def = (name, fn) => checks.push({ name, fn });

  def('controls-labelled', async ({ page }) => {
    await H.fresh(page);
    const seen = new Map();
    const collect = async () => {
      for (const c of await page.evaluate(auditStudio)) {
        const prev = seen.get(c.osc);
        seen.set(c.osc, { ...c, visible: c.visible || !!(prev && prev.visible),
          unnamed: (prev && prev.unnamed) || (c.visible && !c.name),
          unreachable: (prev && prev.unreachable) || (c.visible && !c.reachable) });
      }
    };
    const step = async (fn) => { await fn(); await H.frames(page); await collect(); };
    const close = () => page.evaluate(() => {
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
    });
    await collect();
    await step(() => page.click(H.nodeTitle('filter-1')));
    await step(() => page.evaluate(() => window.OSCILLA.studio.store.dispatch({
      type: 'SELECTION_CHANGE', selection: { edges: ['edge-4'] } })));
    await step(() => page.evaluate(() => window.OSCILLA.studio.store.dispatch({
      type: 'SELECTION_CHANGE', selection: { clips: ['clip-1'] } })));
    await step(() => page.evaluate(() => window.OSCILLA.studio.store.dispatch({
      type: 'SELECTION_CHANGE', selection: { points: ['pt-1'] } })));
    await step(() => page.evaluate(() => window.OSCILLA.studio.store.dispatch({
      type: 'SELECTION_CHANGE', selection: { nodes: ['osc-1', 'env-1'] } })));
    await step(() => page.click(H.port('lfo-1', 'out', 'control'))); // tap-connect banner
    await page.keyboard.press('Escape');
    await step(() => page.click('[data-osc="studio.graph.minimapToggle"]')); // the minimap (V602)
    await page.click('[data-osc="studio.graph.minimapToggle"]');
    for (const open of ['studio.templates', 'studio.keys', 'studio.add', 'studio.find',
      'studio.renderWav']) {
      await step(() => page.click(`[data-osc="${open}"]`));
      await close();
    }
    // The task strip of a running render (its Abort button): a render held running by
    // construction. The offline context's startRendering waits for the test, so the task is
    // abortable however fast the runner renders (CI WebKit finished a 60 s render before the
    // strip was read, #367); Abort is then taken by the test itself.
    await page.evaluate(() => {
      const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const real = C.prototype.startRendering;
      window.__auditHold = new Promise((r) => { window.__auditRelease = r; });
      C.prototype.startRendering = function heldForAudit(...args) {
        C.prototype.startRendering = real;
        return window.__auditHold.then(() => real.apply(this, args));
      };
      window.__auditRender = window.OSCILLA.app.studioRenderWav({ duration: 60 });
    });
    await until(() => page.evaluate(() => {
      const b = document.querySelector('[data-osc="studio.task.abort"]');
      return !!(window.OSCILLA.app.studio.task.abortable && b && !b.hidden
        && b.getClientRects().length);
    }), { ms: 10000, what: 'controls-labelled: the held render shows its Abort button' });
    await step(() => Promise.resolve());
    const aborted = await page.evaluate(async () => {
      window.OSCILLA.app.studioAbortTask();
      window.__auditRelease();
      const r = await window.__auditRender;
      return !!(r && r.aborted);
    });
    if (!aborted) throw new Error('controls-labelled: Abort did not abort the held render');
    await page.click(H.nodeTitle('filter-1'));
    await step(() => page.click('[data-osc="studio.inspector.connect"]'));
    await close();
    await page.click(H.nodeTitle('osc-1'));
    await step(() => page.click('[data-osc="studio.inspector.savePatch"]'));
    await page.fill('[data-osc="studio.patch.name"]', 'Audit');
    await page.click('[data-osc="studio.patch.save"]');
    await until(() => page.evaluate(() => !document.querySelector('#osc-dlg-studio-patch[open]')),
      { ms: 5000, what: 'controls-labelled: the first Audit patch is saved, its dialog closed' });
    // The same name again: the explicit replace confirmation (§155).
    await page.click('[data-osc="studio.inspector.savePatch"]');
    await page.fill('[data-osc="studio.patch.name"]', 'Audit');
    await step(() => page.click('[data-osc="studio.patch.save"]'));
    await close();
    // A node with two outputs: the output choice of the connection dialog.
    await page.evaluate(() => {
      const s = window.OSCILLA.studio.store;
      const r = s.dispatch({ type: 'NODE_ADD', nodeType: 'sweep', position: { x: 40, y: 520 } });
      s.dispatch({ type: 'SELECTION_CHANGE', selection: { nodes: r.created.nodes } });
    });
    await H.frames(page);
    await step(() => page.click('[data-osc="studio.inspector.connect"]'));
    await close();
    // Copy link without a clipboard: the link dialog (V422).
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined,
      configurable: true }));
    await step(() => page.click('[data-osc="studio.copyLink"]'));
    await close();
    await page.click('[data-osc="studio.save"]');
    await until(() => page.evaluate(() => /^Saved (?!patch )/.test(window.OSCILLA.app.studio.live)),
      { ms: 5000, what: 'controls-labelled: the project save is announced' });
    await step(() => page.click('[data-osc="studio.open"]'));
    // The library fills its list after an asynchronous read: its row buttons are audited too.
    await until(() => page.evaluate(() => !!document.querySelector('#osc-dlg-studio-library[open] '
      + '[data-osc="studio.saved.list"] .osc-sp-row[data-kind="project"]')),
    { ms: 5000, what: 'controls-labelled: the library lists the saved project' });
    await collect();
    await close();
    // Phone: the subview tabs, shown below the breakpoint and hidden above it.
    const tabsShown = (want, what) => until(() => page.evaluate((w) => [...document
      .querySelectorAll('[data-osc="studio.subview"]')].every((t) => (t.getClientRects().length
      > 0) === w), want), { ms: 5000, what });
    await page.setViewportSize({ width: 375, height: 812 });
    await tabsShown(true, 'controls-labelled: the subview tabs at 375 px');
    await collect();
    await page.setViewportSize({ width: 1536, height: 1024 });
    await tabsShown(false, 'controls-labelled: the subview tabs hidden again at 1536 px');
    const all = [...seen.values()];
    const never = all.filter((c) => !c.visible).map((c) => c.osc);
    const unnamed = all.filter((c) => c.unnamed).map((c) => c.osc);
    const unreachable = all.filter((c) => c.unreachable).map((c) => c.osc);
    return { ...H.verdict({ audited: all.length >= 40, everyVisible: never.length === 0,
      named: unnamed.length === 0, reachable: unreachable.length === 0 }),
    count: all.length, never, unnamed, unreachable };
  });

  def('nav-and-render', async ({ page }) => {
    const nav = await page.evaluate(() => [...document.querySelectorAll('#osc-nav > li > a')]
      .map((a) => a.dataset.osc));
    await page.click('[data-osc="nav.studio"]');
    await H.fresh(page);
    const v = await page.evaluate(() => ({
      nodes: document.querySelectorAll('.osc-sg-node').length,
      edges: document.querySelectorAll('.osc-sg-edge').length,
      paths: [...document.querySelectorAll('.osc-sg-edge-line')].filter((p) =>
        /^M [\d.-]+ [\d.-]+ C /.test(p.getAttribute('d') || '')).length,
      control: !!document.querySelector('.osc-sg-edge.is-control.is-dashed'),
      shapes: [...new Set([...document.querySelectorAll('.osc-sg-glyph')].map((g) =>
        g.className.baseVal || g.className))].length,
      summary: document.querySelector('[data-osc="studio.graph.summary"]').textContent,
      title: document.querySelector('[data-osc="studio.title"]').textContent,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      current: document.querySelector('#osc-nav [aria-current="page"]').dataset.osc,
      visible: [...document.querySelectorAll('.osc-sg-node')].every((n) => {
        const r = n.getBoundingClientRect();
        const vp = document.querySelector('.osc-sg-viewport').getBoundingClientRect();
        return r.left >= vp.left - 1 && r.right <= vp.right + 1 && r.top >= vp.top - 1
          && r.bottom <= vp.bottom + 1;
      }),
    }));
    return { ...H.verdict({
      // Studio, then Synth (K058, Q019: the instrument workspace right after Studio), then About.
      studioBeforeAbout: nav.at(-3) === 'nav.studio' && nav.at(-2) === 'nav.synth'
        && nav.at(-1) === 'nav.about',
      nodes: v.nodes === 6, edges: v.edges === 5 && v.paths === 5, controlDashed: v.control,
      glyphShapes: v.shapes >= 3, title: v.title === 'Subtractive Synth',
      summary: v.summary.startsWith('6 nodes, 5 connections. Signal path: Oscillator 1 to '
        + 'Envelope 1 to Filter 1 to Master.'),
      framed: v.visible, noOverflow: !v.overflow, current: v.current === 'nav.studio',
    }), v };
  });

  def('library-add', async ({ page }) => {
    await H.fresh(page);
    const n0 = (await H.model(page)).nodes.length;
    await page.click('[data-osc="studio.library.item"][data-type="gain"]');
    const m1 = await H.model(page);
    const added = m1.nodes.at(-1);
    const center = await page.evaluate(() => window.OSCILLA.studio.editor.centerPoint());
    const nearCenter = Math.abs(added.x + 84 - center.x) <= 8 && Math.abs(added.y + 18 - center.y)
      <= 8;
    const sel = await H.sel(page);
    // Drag the Pan item onto the graph: the node lands where it is dropped.
    const item = await H.center(page, '[data-osc="studio.library.item"][data-type="pan"]');
    const vp = await H.center(page, '.osc-sg-viewport');
    const drop = { x: vp.x - vp.w / 4, y: vp.y + vp.h / 4 };
    await H.drag(page, item, drop, 16);
    const m2 = await H.settle(() => H.model(page), (m) => m.nodes.length === n0 + 2,
      'library-add: the dropped Pan node');
    const pan = m2.nodes.at(-1);
    const dropLogical = await page.evaluate((p) => window.OSCILLA.studio.editor.clientToGraph(p.x,
      p.y), drop);
    const atDrop = pan.type === 'pan' && Math.abs(pan.x + 84 - dropLogical.x) <= 8
      && Math.abs(pan.y + 18 - dropLogical.y) <= 8;
    await page.click('[data-osc="studio.undo"]');
    const m3 = await H.model(page);
    await page.click('[data-osc="studio.redo"]');
    const m4 = await H.model(page);
    const masterDisabled = await page.evaluate(() => document.querySelector(
      '[data-osc="studio.library.item"][data-type="master"]').disabled);
    // Search filters the library; Enter adds the best match.
    await page.fill('[data-osc="studio.library.search"]', 'vcf');
    const results = await page.evaluate(() => [...document.querySelectorAll(
      '[data-osc="studio.library.item"]')].map((b) => b.dataset.type));
    await page.press('[data-osc="studio.library.search"]', 'Enter');
    const m5 = await H.model(page);
    await page.fill('[data-osc="studio.library.search"]', '');
    return { ...H.verdict({
      clickAdds: m1.nodes.length === n0 + 1 && added.type === 'gain', nearCenter,
      selected: sel.nodes.length === 1 && sel.nodes[0] === added.id,
      dropAdds: m2.nodes.length === n0 + 2, atDrop,
      undo: m3.nodes.length === n0 + 1, redo: m4.nodes.length === n0 + 2,
      oneMaster: masterDisabled, search: results[0] === 'filter',
      enterAdds: m5.nodes.at(-1).type === 'filter',
    }), added, center, pan, dropLogical };
  });

  def('node-drag', async ({ page }) => {
    await H.fresh(page);
    const before = (await H.model(page)).nodes.find((n) => n.id === 'lfo-1');
    const depth0 = await H.undoDepth(page);
    const d0 = await page.evaluate(() => document.querySelector(
      '.osc-sg-edge[data-edge-id="edge-4"] .osc-sg-edge-line').getAttribute('d'));
    const a = await H.center(page, H.nodeTitle('lfo-1'));
    const zoom = (await page.evaluate(() => window.OSCILLA.studio.editor.getView())).zoom;
    await H.drag(page, a, { x: a.x - 80, y: a.y + 40 }, 40);
    const moved = await H.settle(async () => ({
      after: (await H.model(page)).nodes.find((n) => n.id === 'lfo-1'),
      d1: await page.evaluate(() => document.querySelector(
        '.osc-sg-edge[data-edge-id="edge-4"] .osc-sg-edge-line').getAttribute('d')),
      depth1: await H.undoDepth(page),
    }), (v) => v.depth1 === depth0 + 1 && v.d1 !== d0, 'node-drag: the move commits');
    const { after, d1, depth1 } = moved;
    const expectX = Math.round((before.x - 80 / zoom) / 8) * 8;
    const expectY = Math.round((before.y + 40 / zoom) / 8) * 8;
    await page.keyboard.press(`${MOD}+z`);
    const undone = (await H.model(page)).nodes.find((n) => n.id === 'lfo-1');
    return { ...H.verdict({
      moved: after.x === expectX && after.y === expectY,
      snapped: after.x % 8 === 0 && after.y % 8 === 0,
      cableFollows: d0 !== d1, oneEntry: depth1 === depth0 + 1,
      undoExact: undone.x === before.x && undone.y === before.y,
    }), before, after, expectX, expectY, zoom };
  });

  def('cable-connect', async ({ page }) => {
    await H.fresh(page);
    await H.recordLive(page);
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_ADD',
      nodeType: 'scope', position: { x: 640, y: 520 } }));
    await page.evaluate(() => window.OSCILLA.studio.editor.frameAll());
    await H.frames(page);
    const id = (await H.model(page)).nodes.at(-1).id;
    const a = await H.center(page, H.port('env-1', 'out', 'audio'));
    const b = await H.center(page, H.port(id, 'in', 'audio'));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 20, a.y + 10, { steps: 3 });
    await page.mouse.move(b.x, b.y, { steps: 10 });
    const during = await page.evaluate((nid) => ({
      compatible: !!document.querySelector(`.osc-sg-node[data-node-id="${nid}"] `
        + '.osc-sg-port.is-compatible'),
      dimmed: document.querySelectorAll('.osc-sg-port.is-incompatible').length,
      preview: (document.querySelector('.osc-sg-preview').getAttribute('d') || '').length > 0,
      banner: document.querySelector('[data-osc="studio.graph.banner"]').textContent,
    }), id);
    await page.mouse.up();
    const m = await H.settle(() => H.model(page), (x) => x.edges.some((e) => e.to.node === id),
      'cable-connect: the released cable is an edge');
    const edge = m.edges.find((e) => e.to.node === id);
    const live = await H.settle(() => H.live(page),
      (l) => l.includes('Connected Envelope 1 to Scope 1'), 'cable-connect: it is announced');
    return { ...H.verdict({
      edge: !!edge && edge.from.node === 'env-1' && edge.from.port === 'audio',
      feedback: during.compatible && during.dimmed > 0 && during.preview,
      banner: /Release to connect to Scope 1/.test(during.banner),
      announced: live.some((t) => t === 'Connected Envelope 1 to Scope 1'),
      previewCleared: await page.evaluate(() => !document.querySelector('.osc-sg-preview')
        .getAttribute('d')),
    }), during, live: live.slice(-3) };
  });

  def('cable-reject', async ({ page }) => {
    await H.fresh(page);
    await H.recordLive(page);
    const e0 = (await H.model(page)).edges.length;
    const a = await H.center(page, H.port('osc-1', 'out', 'audio'));
    const b = await H.center(page, H.port('filter-1', 'in', 'Q'));
    await H.drag(page, a, b);
    await H.settle(() => H.live(page), (l) => l.some((t) => t.startsWith('Connection rejected:')),
      'cable-reject: the type refusal is announced');
    const m1 = await H.model(page);
    // Feedback: Mixer → Gain, then Gain → Mixer by drag.
    const ids = await page.evaluate(() => {
      const s = window.OSCILLA.studio.store;
      const mix = s.dispatch({ type: 'NODE_ADD', nodeType: 'mixer', position: { x: 40, y: 520 } })
        .created.nodes[0];
      const gain = s.dispatch({ type: 'NODE_ADD', nodeType: 'gain', position: { x: 300, y: 560 } })
        .created.nodes[0];
      s.dispatch({ type: 'EDGE_ADD', from: { node: mix, port: 'audio' },
        to: { node: gain, port: 'audio' } });
      window.OSCILLA.studio.editor.frameAll();
      return { mix, gain };
    });
    await H.frames(page);
    const e1 = (await H.model(page)).edges.length;
    await H.drag(page, await H.center(page, H.port(ids.gain, 'out', 'audio')),
      await H.center(page, H.port(ids.mix, 'in', 'in2')));
    const live = await H.settle(() => H.live(page), (l) => l.some((t) => t.startsWith(FEEDBACK)),
      'cable-reject: the feedback refusal is announced');
    const m2 = await H.model(page);
    return { ...H.verdict({
      typeRefused: m1.edges.length === e0,
      typeReason: live.some((t) => t.startsWith('Connection rejected: Audio output cannot connect '
        + 'to a control input.')),
      feedbackRefused: m2.edges.length === e1,
      feedbackReason: live.some((t) => t.startsWith(FEEDBACK)),
    }), live: live.slice(-4) };
  });

  def('cable-to-blank', async ({ page }) => {
    await H.fresh(page);
    const m0 = await H.model(page);
    const depth0 = await H.undoDepth(page);
    const a = await H.center(page, H.port('lfo-1', 'out', 'control'));
    const vp = await H.center(page, '.osc-sg-viewport');
    await H.drag(page, a, { x: vp.x - vp.w / 2 + 40, y: vp.y + vp.h / 2 - 40 });
    await page.waitForSelector('#osc-dlg-studio-add[open]', { timeout: 10000 });
    const types = await page.evaluate(() => [...document.querySelectorAll(
      '[data-osc="studio.add.item"]')].map((b) => b.dataset.type));
    await page.fill('[data-osc="studio.add.search"]', 'gain');
    await page.press('[data-osc="studio.add.search"]', 'Enter');
    const m1 = await H.settle(() => H.model(page), (m) => m.nodes.length === m0.nodes.length + 1,
      'cable-to-blank: Enter adds the Gain');
    const gain = m1.nodes.at(-1);
    const edge = m1.edges.find((e) => e.to.node === gain.id);
    const depth1 = await H.undoDepth(page);
    await page.evaluate(() => window.OSCILLA.app.studioUndo());
    const m2 = await H.model(page);
    return { ...H.verdict({
      onlyCompatible: types.includes('gain') && types.includes('oscillator')
        && !types.includes('spectrum') && !types.includes('master'),
      added: gain.type === 'gain' && m1.nodes.length === m0.nodes.length + 1,
      connected: !!edge && edge.from.node === 'lfo-1' && edge.to.port === 'gain',
      oneUndo: depth1 === depth0 + 1,
      undoBoth: m2.nodes.length === m0.nodes.length && m2.edges.length === m0.edges.length,
    }), types };
  });

  def('cable-reroute', async ({ page }) => {
    await H.fresh(page);
    await H.recordLive(page);
    const key = (e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`;
    const keys = async () => (await H.model(page)).edges.map(key).sort();
    const changed = (before) => H.settle(keys, (k) => k.join() !== before.join(),
      'the drop changed the graph');
    const k0 = await keys();
    const d0 = await H.undoDepth(page);
    // Refused: Filter -> the Envelope's occupied input would loop env -> filter -> env.
    await H.stroke(page, await H.center(page, H.port('filter-1', 'out', 'audio')),
      await H.center(page, H.port('env-1', 'in', 'audio')));
    await page.mouse.up();
    const loopLive = await H.settle(() => H.live(page),
      (l) => l.some((x) => x.startsWith(FEEDBACK)), 'feedback refusal announced');
    const kLoop = await keys();
    const dLoop = await H.undoDepth(page);
    // Replace: Oscillator -> the Filter's occupied audio input.
    await H.stroke(page, await H.center(page, H.port('osc-1', 'out', 'audio')),
      await H.center(page, H.port('filter-1', 'in', 'audio')));
    const replaceBanner = await H.banner(page);
    await page.mouse.up();
    const k1 = await changed(k0);
    const d1 = await H.undoDepth(page);
    await page.keyboard.press(`${MOD}+z`);
    const kUndo = await changed(k1);
    await page.keyboard.press(`${MOD}+Shift+z`);
    await changed(kUndo);
    // Re-route: pick the LFO cable up at the cutoff input and drop it on Q.
    await H.stroke(page, await H.center(page, H.port('filter-1', 'in', 'frequency')),
      await H.center(page, H.port('filter-1', 'in', 'Q')));
    await page.mouse.up();
    const k2 = await changed(k1);
    const d2 = await H.undoDepth(page);
    // Delete: pick it up at Q and drop it on empty canvas (no Add node picker).
    const vp = await H.center(page, '.osc-sg-viewport');
    await H.stroke(page, await H.center(page, H.port('filter-1', 'in', 'Q')),
      { x: vp.x - vp.w / 2 + 40, y: vp.y + vp.h / 2 - 40 });
    const deleteBanner = await H.banner(page);
    await page.mouse.up();
    const k3 = await changed(k2);
    const d3 = await H.undoDepth(page);
    const picker = await page.evaluate(() => !!document.querySelector('#osc-dlg-studio-add[open]'));
    // Refused: the Master's Filter cable picked up and dropped on the LFO rate (type).
    await H.stroke(page, await H.center(page, H.port('master-1', 'in', 'audio')),
      await H.center(page, H.port('lfo-1', 'in', 'rate')));
    await page.mouse.up();
    const typeLive = await H.settle(() => H.live(page), (l) => l.some((x) =>
      x.startsWith('Connection rejected: Audio output cannot connect to a control input.')),
    'type refusal announced');
    const k4 = await keys();
    const d4 = await H.undoDepth(page);
    // The refused drop leaves the picked-up Filter -> Master cable drawn where it was.
    const redrawn = await H.settle(() => page.evaluate(() => {
      const e = window.OSCILLA.studio.store.getModel().graph.edges.find((x) => x.to.node
        === 'master-1');
      const line = e && document.querySelector(
        `.osc-sg-edge[data-edge-id="${e.id}"] .osc-sg-edge-line`);
      return line ? line.getAttribute('d') || '' : '';
    }), (d) => d.length > 0, 'the refused cable is drawn again');
    const live = await H.live(page);
    return { ...H.verdict({
      replaceBanner: /^Release to connect to Filter 1 \/ Audio input, replacing its connection$/
        .test(replaceBanner),
      replaced: k1.includes('osc-1.audio>filter-1.audio')
        && !k1.includes('env-1.audio>filter-1.audio') && k1.length === k0.length,
      replaceOneEntry: d1 === d0 + 1,
      undoRestores: kUndo.join() === k0.join(),
      rerouted: k2.includes('lfo-1.control>filter-1.Q')
        && !k2.includes('lfo-1.control>filter-1.frequency') && k2.length === k1.length,
      rerouteOneEntry: d2 === d1 + 1,
      deleteBanner: deleteBanner === 'Release to delete this connection',
      deleted: !k3.some((x) => x.startsWith('lfo-1.')) && k3.length === k2.length - 1,
      deleteOneEntry: d3 === d2 + 1, noPicker: !picker,
      typeRefused: typeLive.some((x) => x.startsWith('Connection rejected: Audio output')),
      loopRefused: loopLive.some((x) => x.startsWith(FEEDBACK)),
      refusedUnchanged: kLoop.join() === k0.join() && dLoop === d0 && k4.join() === k3.join()
        && d4 === d3,
      refusedRedrawn: redrawn.length > 0,
      announced: live.some((x) => x.startsWith('Connected Oscillator 1 to Filter 1, replacing')),
    }), replaceBanner, deleteBanner, k0, k1, k2, k3, k4, live: live.slice(-6) };
  });

  def('graph-keys-k009', async ({ page }) => {
    await H.fresh(page);
    await H.recordLive(page);
    const d0 = await H.undoDepth(page);
    await page.click(H.nodeTitle('env-1'));
    await page.keyboard.press('Shift+Delete');
    const m1 = await H.settle(() => H.model(page), (m) => !m.nodes.some((n) => n.id === 'env-1'),
      'Shift+Delete removed the Envelope');
    const d1 = await H.undoDepth(page);
    // M on a clicked cable (edge-3, Filter -> Master), twice. R2-T5-8: the click point is
    // computed, never a fixed fraction of the path (its midpoint lay on edge-5 once K232 showed
    // the Filter's Q port): a point of edge-3 farther than CLEAR_PX from every other cable's
    // hit stroke, each measured as a distance to samples along that path, not by the topmost
    // element; the one with the most room. No such point fails by name, and the click must
    // select edge-3 alone before M is pressed.
    const pick = await page.evaluate(({ id, clear }) => {
      const screen = (p) => {
        const m = p.getScreenCTM();
        return (q) => ({ x: q.x * m.a + q.y * m.c + m.e, y: q.x * m.b + q.y * m.d + m.f });
      };
      const along = (p, from = 0, to = 1) => {
        const len = p.getTotalLength();
        const at = screen(p);
        const n = Math.max(2, Math.ceil(len * (to - from)));
        return Array.from({ length: n + 1 }, (_, i) => at(p.getPointAtLength(len
          * (from + ((to - from) * i) / n))));
      };
      const hitOf = (g) => g.querySelector('.osc-sg-edge-hit');
      const half = (p) => (parseFloat(getComputedStyle(p).strokeWidth) || 0) / 2
        * Math.hypot(p.getScreenCTM().a, p.getScreenCTM().b);
      const groups = [...document.querySelectorAll('.osc-sg-edge[data-edge-id]')];
      const own = groups.find((g) => g.dataset.edgeId === id);
      if (!own) return { none: `${id} is not drawn` };
      const others = groups.filter((g) => g !== own).map((g) => ({ id: g.dataset.edgeId,
        reach: half(hitOf(g)), pts: along(hitOf(g)) }));
      let best = null;
      for (const q of along(hitOf(own), 0.1, 0.9)) {
        const el = document.elementFromPoint(q.x, q.y);
        const g = el && el.closest('[data-edge-id]');
        if (!g || g !== own || el.closest('[data-node-id]')) continue;
        let room = Infinity;
        let near = null;
        for (const o of others) {
          for (const r of o.pts) {
            const d = Math.hypot(r.x - q.x, r.y - q.y) - o.reach;
            if (d < room) [room, near] = [d, o.id];
          }
        }
        if (room > clear && (!best || room > best.room)) best = { ...q, room, near };
      }
      return best || { none: `no point of ${id} lies ${clear} px clear of every other cable` };
    }, { id: 'edge-3', clear: 4 });
    if (pick.none) throw new Error(`no click point unique to edge-3: ${pick.none}`);
    await page.mouse.click(pick.x, pick.y);
    const picked = await H.settle(() => page.evaluate(() => window.OSCILLA.studio.selection.edges
      .slice()), (e) => e.length === 1 && e[0] === 'edge-3', 'the click selected edge-3');
    if (!(picked.length === 1 && picked[0] === 'edge-3')) {
      throw new Error(`the click at ${Math.round(pick.x)},${Math.round(pick.y)} (${
        pick.room.toFixed(1)} px clear of ${pick.near}) selected [${picked}], not edge-3`);
    }
    await page.keyboard.press('m');
    const mutedOf = async () => ({ model: (await H.model(page)).edges.find((e) => e.id === 'edge-3')
      .props.muted, drawn: await page.evaluate(() => document.querySelector(
      '.osc-sg-edge[data-edge-id="edge-3"]').getAttribute('class').includes('is-muted')) });
    const mu1 = await H.settle(mutedOf, (v) => v.model && v.drawn, 'M muted the cable');
    await page.keyboard.press('m');
    const mu2 = await H.settle(mutedOf, (v) => !v.model && !v.drawn, 'M unmuted the cable');
    const d2 = await H.undoDepth(page);
    // L tidies: positions change once, as one entry.
    const pos = async () => (await H.model(page)).nodes.map((n) => `${n.id}@${n.x},${n.y}`).join();
    const p0 = await pos();
    await page.keyboard.press('l');
    const p1 = await H.settle(pos, (p) => p !== p0, 'L tidied the graph');
    const d3 = await H.undoDepth(page);
    await page.keyboard.press('l');
    await H.settle(() => H.live(page), (l) => l.includes('The graph is already tidy'),
      'the second L was handled');
    const p2 = await pos();
    const d4 = await H.undoDepth(page);
    return { ...H.verdict({
      bridged: m1.edges.some((e) => e.from.node === 'osc-1' && e.to.node === 'filter-1'
        && e.to.port === 'audio'),
      bridgeOneEntry: d1 === d0 + 1,
      muted: mu1.model && mu1.drawn, unmuted: !mu2.model && !mu2.drawn, muteEntries: d2 === d1 + 2,
      tidied: p1 !== p0, tidyOneEntry: d3 === d2 + 1, tidyStable: p2 === p1 && d4 === d3,
    }), mu1, mu2, p0, p1, pick: { x: Math.round(pick.x), y: Math.round(pick.y),
      room: Math.round(pick.room * 10) / 10, near: pick.near } };
  });

  /**
   * V637: on `template`, every box moved into one row (a user's layout, not the template's),
   * then L, then Undo, on `page`; the conditions and what was read.
   */
  async function tidyDemoSong(page, size, template = 'demo-song') {
    await H.fresh(page, template);
    await H.recordLive(page);
    await page.evaluate(() => {
      const s = window.OSCILLA.studio.store;
      s.getModel().graph.nodes.forEach((n, i) => s.dispatch({ type: 'NODE_MOVE', nodeId: n.id,
        position: { x: i * 240, y: 0 } }));
    });
    const drawn = () => page.evaluate(() => [...document.querySelectorAll('.osc-sg-node')]
      .map((el) => {
        // Firefox writes translate(240px) for a y of 0.
        const m = /translate\(([-\d.]+)px(?:, ([-\d.]+)px)?\)/.exec(el.style.transform) || [];
        return { id: el.dataset.nodeId, x: Number(m[1]), y: Number(m[2] || 0), w: el.offsetWidth,
          h: el.offsetHeight };
      }));
    const key = (cards) => cards.map((c) => `${c.id}@${c.x},${c.y}`).join();
    const modelKey = async () => key((await H.model(page)).nodes);
    const k0 = await modelKey();
    const d0 = await H.undoDepth(page);
    await page.focus('[data-osc="studio.graph.viewport"]');
    await page.keyboard.press('l');
    const k1 = await until(async () => {
      const k = await modelKey();
      return k !== k0 ? k : null;
    }, { ms: 5000, what: `tidy-layout ${size}: L moved the boxes` });
    const cards = await until(async () => {
      const c = await drawn();
      return key(c) === k1 && c.every((x) => x.w > 0 && x.h > 0) ? c : null;
    }, { ms: 5000, what: `tidy-layout ${size}: the boxes are drawn where the model says` });
    const d1 = await H.undoDepth(page);
    const overlaps = [];
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        const a = cards[i];
        const b = cards[j];
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
          overlaps.push(`${a.id}/${b.id}`);
        }
      }
    }
    const said = await until(async () => (await H.live(page)).find((t) => t.startsWith(
      'Tidied the graph')) || null, { ms: 5000, what: `tidy-layout ${size}: L was announced` });
    await page.keyboard.press(`${MOD}+z`);
    const kUndo = await until(async () => {
      const k = await modelKey();
      return k === k0 ? k : null;
    }, { ms: 5000, what: `tidy-layout ${size}: Undo restored the positions` });
    const back = await until(async () => {
      const c = await drawn();
      return key(c) === k0 ? c : null;
    }, { ms: 5000, what: `tidy-layout ${size}: the boxes are drawn back` });
    const n = (await H.model(page)).nodes.length;
    return { conds: { [`${size} moved`]: k1 !== k0, [`${size} one entry`]: d1 === d0 + 1,
      [`${size} no overlap`]: overlaps.length === 0 && cards.length === n && n > 1,
      [`${size} undo restores`]: kUndo === k0 && back.length === cards.length }, said, overlaps };
  }

  def('tidy-layout', async ({ page, browser, baseUrl }) => {
    const desk = await tidyDemoSong(page, '1536x1024');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
      isMobile: false });
    const phonePage = await ctx.newPage();
    try {
      await phonePage.goto(baseUrl);
      await phonePage.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
      await phonePage.evaluate(() => { const a = window.OSCILLA.app; a.alerts = [];
        if (!a.safetyCollapsed) a.collapseSafety(); });
      const phone = await tidyDemoSong(phonePage, '390x844');
      const synth = await tidyDemoSong(phonePage, '390x844 synth', 'subtractive-synth');
      return { ...H.verdict({ ...desk.conds, ...phone.conds, ...synth.conds,
        '390x844 synth rows': / in \d+ rows$/.test(synth.said),
        'demo song one strip': !/rows/.test(desk.said) && !/rows/.test(phone.said) }),
      desk: desk.said, phone: phone.said, synth: synth.said,
      overlaps: [...desk.overlaps, ...phone.overlaps, ...synth.overlaps] };
    } finally {
      await ctx.close();
    }
  });

  def('select-delete-cable', async ({ page }) => {
    await H.fresh(page);
    const pt = await page.evaluate(() => {
      const p = document.querySelector('.osc-sg-edge[data-edge-id="edge-1"] .osc-sg-edge-line');
      const len = p.getTotalLength();
      const q = p.getPointAtLength(len / 2);
      const m = p.getScreenCTM();
      return { x: q.x * m.a + q.y * m.c + m.e, y: q.x * m.b + q.y * m.d + m.f };
    });
    await page.mouse.click(pt.x, pt.y);
    const sel = await H.sel(page);
    const insp = await page.evaluate(() => ({
      title: (document.querySelector('[data-osc="studio.inspector.title"]') || {}).textContent,
      edge: (document.querySelector('[data-osc="studio.inspector.edge"]') || {}).textContent }));
    await page.keyboard.press('Delete');
    const m = await H.model(page);
    const focus = await page.evaluate(() => document.activeElement !== document.body);
    return { ...H.verdict({
      selected: sel.edges.length === 1 && sel.edges[0] === 'edge-1',
      inspector: insp.title === 'Connection' && /Oscillator 1 \/ Audio/.test(insp.edge || ''),
      deleted: !m.edges.some((e) => e.id === 'edge-1') && m.edges.length === 4,
      focusKept: focus,
    }), pt, insp };
  });

  def('multi-select', async ({ page }) => {
    await H.fresh(page);
    await page.click(H.nodeTitle('osc-1'));
    await page.click(H.nodeTitle('env-1'), { modifiers: ['Shift'] });
    const s1 = await H.sel(page);
    // Shift-drag a rectangle around the LFO and the Spectrum from blank canvas.
    const lfo = await page.evaluate(() => document.querySelector(
      '.osc-sg-node[data-node-id="lfo-1"]').getBoundingClientRect().toJSON());
    const spec = await page.evaluate(() => document.querySelector(
      '.osc-sg-node[data-node-id="spectrum-1"]').getBoundingClientRect().toJSON());
    await page.keyboard.down('Shift');
    await H.drag(page, { x: lfo.left - 12, y: Math.max(lfo.bottom, spec.bottom) + 14 },
      { x: spec.left + 30, y: lfo.top + 20 });
    await page.keyboard.up('Shift');
    const s2 = await H.settle(() => H.sel(page), (s) => s.nodes.includes('lfo-1')
      && s.nodes.includes('spectrum-1'), 'multi-select: the rectangle selects');
    const m0 = await H.model(page);
    // Copy, paste, duplicate (osc-1 + env-1 with their internal edge).
    await page.click(H.nodeTitle('osc-1'));
    await page.click(H.nodeTitle('env-1'), { modifiers: ['Shift'] });
    await page.keyboard.press(`${MOD}+c`);
    await page.keyboard.press(`${MOD}+v`);
    const m1 = await H.model(page);
    const pasted = m1.nodes.slice(m0.nodes.length);
    const internal = m1.edges.filter((e) => pasted.some((n) => n.id === e.from.node)
      && pasted.some((n) => n.id === e.to.node));
    await page.keyboard.press(`${MOD}+d`);
    const m2 = await H.model(page);
    // Delete the duplicated pair: their edges go too, focus lands on a node.
    await page.keyboard.press('Delete');
    const m3 = await H.model(page);
    const focus = await page.evaluate(() => {
      const a = document.activeElement;
      return a ? (a.closest('.osc-sg-node') ? 'node' : a.tagName) : 'none';
    });
    const origOsc = m0.nodes.find((n) => n.id === 'osc-1');
    return { ...H.verdict({
      shiftClick: s1.nodes.length === 2 && s1.nodes.includes('osc-1') && s1.nodes.includes('env-1'),
      rectangle: s2.nodes.includes('lfo-1') && s2.nodes.includes('spectrum-1'),
      paste: pasted.length === 2 && internal.length === 1
        && pasted.every((n) => !m0.nodes.some((o) => o.id === n.id)),
      pasteOffset: pasted[0].x === origOsc.x + 24 && pasted[0].y === origOsc.y + 24,
      pasteNames: pasted.map((n) => n.name).join() === 'Oscillator 2,Envelope 2',
      duplicate: m2.nodes.length === m1.nodes.length + 2,
      deleteCascade: m3.nodes.length === m1.nodes.length && m3.edges.length === m1.edges.length,
      focusNode: focus === 'node',
    }), s1, s2, focus };
  });

  def('pan-zoom-frame', async ({ page }) => {
    await H.fresh(page);
    const v0 = await page.evaluate(() => window.OSCILLA.studio.editor.getView());
    const depth0 = await H.undoDepth(page);
    const vp = await page.evaluate(() => document.querySelector('.osc-sg-viewport')
      .getBoundingClientRect().toJSON());
    const blank = { x: vp.left + 20, y: vp.bottom - 20 };
    await H.drag(page, blank, { x: blank.x + 60, y: blank.y - 30 });
    const target = { x: vp.left + vp.width / 2, y: vp.top + vp.height / 2 };
    const getView = () => page.evaluate(() => window.OSCILLA.studio.editor.getView());
    const v1 = await H.settle(getView, (v) => v.panX !== v0.panX, 'blank drag pans');
    await page.mouse.move(target.x, target.y);
    // K007: a plain wheel pans by its deltas and keeps the zoom.
    await page.mouse.wheel(30, 40);
    const vw = await H.settle(getView, (v) => v.panY !== v1.panY, 'wheel pans');
    const before = await page.evaluate((p) => window.OSCILLA.studio.editor.clientToGraph(p.x, p.y),
      target);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -8);
    await page.keyboard.up('Control');
    const v2 = await H.settle(getView, (v) => v.zoom !== vw.zoom, 'ctrl wheel zooms');
    const after = await page.evaluate((p) => window.OSCILLA.studio.editor.clientToGraph(p.x, p.y),
      target);
    // Safari's pinch: gesturestart, gesturechange (scale cumulative), gestureend at the target.
    const pinch = await page.evaluate((p) => {
      const el = document.querySelector('.osc-sg-viewport');
      const fire = (type, scale) => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperties(ev, { scale: { value: scale }, clientX: { value: p.x },
          clientY: { value: p.y } });
        el.dispatchEvent(ev);
        return ev.defaultPrevented;
      };
      const ed = window.OSCILLA.studio.editor;
      const g0 = ed.clientToGraph(p.x, p.y);
      const z0 = ed.getView().zoom;
      const prevented = [fire('gesturestart', 1), fire('gesturechange', 1.25),
        fire('gestureend', 1.25)];
      const g1 = ed.clientToGraph(p.x, p.y);
      return { prevented, zoom: ed.getView().zoom, ratio: ed.getView().zoom / z0,
        dx: g1.x - g0.x, dy: g1.y - g0.y };
    }, target);
    await page.click('[data-osc="studio.graph.zoomIn"]');
    const v3 = await page.evaluate(() => window.OSCILLA.studio.editor.getView());
    await page.click('[data-osc="studio.graph.frameAll"]');
    const v4 = await page.evaluate(() => window.OSCILLA.studio.editor.getView());
    await page.click(H.nodeTitle('master-1'));
    await page.keyboard.press('f');
    const v5 = await page.evaluate(() => window.OSCILLA.studio.editor.getView());
    // The VIEW_SET commit is debounced (UI bookkeeping only): the model holds the framed view.
    await H.settle(() => H.model(page), (m) => m.view.zoom === v5.zoom && m.view.panX === v5.panX
      && m.view.panY === v5.panY, 'pan-zoom-frame: the framed view is committed');
    const dirty = await page.evaluate(() => window.OSCILLA.studio.dirty);
    const depth1 = await H.undoDepth(page);
    const zoomText = await page.evaluate(() => document.querySelector(
      '[data-osc="studio.graph.zoom"]').textContent);
    return { ...H.verdict({
      panned: Math.abs(v1.panX - v0.panX - 60) < 1 && Math.abs(v1.panY - v0.panY + 30) < 1,
      wheelPans: Math.abs(vw.panX - v1.panX + 30) < 1 && Math.abs(vw.panY - v1.panY + 40) < 1
        && vw.zoom === v1.zoom,
      wheelZoom: v2.zoom > vw.zoom,
      pointerAnchored: Math.abs(after.x - before.x) < 0.5 && Math.abs(after.y - before.y) < 0.5,
      gesturePinch: Math.abs(pinch.ratio - 1.25) < 1e-6 && pinch.prevented.every(Boolean)
        && Math.abs(pinch.dx) < 0.5 && Math.abs(pinch.dy) < 0.5,
      button: Math.abs(v3.zoom / pinch.zoom - 1.2) < 1e-6 || v3.zoom === 2.5,
      frameAll: v4.zoom !== v3.zoom, frameSelection: v5.zoom > v4.zoom,
      notUndoable: depth1 === depth0, notDirty: dirty === false,
      zoomShown: zoomText === `${Math.round(v5.zoom * 100)} %`,
    }), v0, v1, vw, v2, pinch, v3, v4, v5 };
  });

  def('minimap', async ({ page }) => {
    await H.fresh(page);
    const MM = '[data-osc="studio.graph.minimap"]';
    const TOGGLE = '[data-osc="studio.graph.minimapToggle"]';
    const hiddenAtStart = await page.evaluate((q) => document.querySelector(q).hidden, MM);
    const s0 = await page.evaluate(() => ({ info: window.OSCILLA.studio.store.debugInfo(),
      graph: JSON.stringify(window.OSCILLA.studio.model.graph) }));
    await page.click(TOGGLE);
    const shown = await H.settle(() => page.evaluate(({ mm, tg }) => {
      const el = document.querySelector(mm);
      const r = el.getBoundingClientRect();
      return { visible: !el.hidden && r.width > 0 && r.height > 0,
        pressed: document.querySelector(tg).getAttribute('aria-pressed'),
        rects: el.querySelectorAll('.osc-sg-mm-node').length,
        nodes: window.OSCILLA.studio.model.graph.nodes.length };
    }, { mm: MM, tg: TOGGLE }), (v) => v.visible && v.rects === v.nodes, 'minimap shown');
    const ed = () => page.evaluate(() => {
      const e = window.OSCILLA.studio.editor;
      return { view: e.getView(), layout: e.minimapLayout() };
    });
    const v0 = (await ed()).view;
    /** Back to v0, polled until the minimap draws it again. */
    const reset = async () => {
      await page.evaluate((v) => window.OSCILLA.studio.editor.setView(v), v0);
      return H.settle(ed, (s) => s.view.panX === v0.panX && s.view.panY === v0.panY
        && s.layout && s.layout.viewport, 'minimap reset to the start view');
    };
    /** Client point of minimap point (mx, my), and the minimap px one CSS px is worth. */
    const client = (L, mx, my) => page.evaluate(({ q, x, y, w, h }) => {
      const r = document.querySelector(q).querySelector('svg').getBoundingClientRect();
      return { x: r.left + x * r.width / w, y: r.top + y * r.height / h, px: w / r.width };
    }, { q: MM, x: mx, y: my, w: L.map.w, h: L.map.h });
    const centreOf = (L) => ({ x: L.viewport.x + L.viewport.w / 2,
      y: L.viewport.y + L.viewport.h / 2 });
    const viewTol = (L, px) => px * v0.zoom / L.scale; // one CSS px of pointer, in pan px
    const same = (a, b, tol) => Math.abs(a.panX - b.panX) <= tol
      && Math.abs(a.panY - b.panY) <= tol && a.zoom === b.zoom;
    const pairs = [];
    for (const [key, dx, dy] of [['ArrowRight', 8, 0], ['ArrowUp', 0, -8],
      ['Shift+ArrowDown', 0, 32], ['Shift+ArrowLeft', -32, 0]]) {
      const L = (await reset()).layout;
      await page.focus(MM);
      await page.keyboard.press(key);
      const byKey = (await ed()).view;
      await reset();
      const c = centreOf(L);
      const p = await client(L, c.x + dx, c.y + dy);
      await page.mouse.click(p.x, p.y);
      const byPointer = (await ed()).view;
      pairs.push({ key, moved: !same(byKey, v0, 1e-9), byKey, byPointer,
        same: same(byKey, byPointer, viewTol(L, p.px)) });
    }
    // Home and a pointer drag that ends on the graph centre (the drag keeps its press's layout).
    const L = (await reset()).layout;
    await page.focus(MM);
    await page.keyboard.press('Home');
    const home = (await ed()).view;
    await reset();
    const g = L.graph;
    const gc = { x: (g.x + g.w / 2) * L.scale + L.ox, y: (g.y + g.h / 2) * L.scale + L.oy };
    const a = await client(L, 8, 8);
    const b = await client(L, gc.x, gc.y);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    const mid = (await ed()).view;
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();
    const dragged = (await ed()).view;
    const drag = { moved: !same(mid, v0, 1e-9), same: same(home, dragged, viewTol(L, b.px)) };
    // A minimap key is the minimap's: the selection's nodes are not nudged by it.
    await page.click(H.nodeTitle('filter-1'));
    const before = (await H.model(page)).nodes.find((n) => n.id === 'filter-1');
    await page.focus(MM);
    await page.keyboard.press('ArrowRight');
    const after = (await H.model(page)).nodes.find((n) => n.id === 'filter-1');
    const s1 = await H.settle(() => page.evaluate(() => ({
      info: window.OSCILLA.studio.store.debugInfo(), dirty: window.OSCILLA.studio.dirty,
      graph: JSON.stringify(window.OSCILLA.studio.model.graph) })), (s) => s.dirty === false,
    'not dirty after minimap navigation');
    await page.click(TOGGLE);
    const off = await page.evaluate(({ mm, tg }) => ({ hidden: document.querySelector(mm).hidden,
      pressed: document.querySelector(tg).getAttribute('aria-pressed') }), { mm: MM, tg: TOGGLE });
    return { ...H.verdict({
      hiddenAtStart, shown: shown.visible && shown.pressed === 'true',
      nodeRects: shown.rects === shown.nodes,
      keysMove: pairs.every((x) => x.moved), keyEqualsPointer: pairs.every((x) => x.same),
      dragMoves: drag.moved, homeEqualsDrag: drag.same,
      noNudge: before.x === after.x && before.y === after.y,
      graphUnchanged: s1.graph === s0.graph, revisionKept: s1.info.revision === s0.info.revision,
      notUndoable: s1.info.undoDepth === s0.info.undoDepth, notDirty: s1.dirty === false,
      hiddenAgain: off.hidden && off.pressed === 'false',
    }), pairs, home, dragged, shown };
  });

  def('inspector', async ({ page }) => {
    await H.fresh(page);
    await H.recordLive(page);
    await page.click(H.nodeTitle('filter-1'));
    const field = '[data-osc="studio.inspector.param"][data-key="frequency"]';
    await page.fill(field, '2.4k');
    await page.press(field, 'Enter');
    const f1 = (await H.model(page)).nodes.find((n) => n.id === 'filter-1').params.frequency;
    await page.fill(field, '5');
    await page.press(field, 'Enter');
    const f2 = (await H.model(page)).nodes.find((n) => n.id === 'filter-1').params.frequency;
    const err = await page.evaluate(() => {
      const e = document.querySelector('.osc-si-field[data-field="frequency"] .osc-si-error');
      return e && !e.hidden ? e.textContent : '';
    });
    // A slider drag is one history entry. The Inspector is a scroll panel: with the keys docked
    // (the Studio opens armed, Q105) Q can sit below its fold, so it is scrolled into view as a
    // user would before the drag.
    const depth0 = await H.undoDepth(page);
    const slider = await page.evaluate(() => {
      const el = document.querySelector('.osc-si-field[data-field="Q"] .osc-si-slider');
      el.scrollIntoView({ block: 'nearest' });
      return el.getBoundingClientRect().toJSON();
    });
    await H.drag(page, { x: slider.left + slider.width * 0.2, y: slider.top + slider.height / 2 },
      { x: slider.left + slider.width * 0.7, y: slider.top + slider.height / 2 }, 20);
    const depth1 = await H.settle(() => H.undoDepth(page), (d) => d > depth0,
      'inspector: the slider drag commits');
    const q = (await H.model(page)).nodes.find((n) => n.id === 'filter-1').params.Q;
    // K232 (clip-targets.js laneMap): a low-pass Q lane plays, each point mapped to the
    // biquad's dB Q, so Filter 1 (low-pass) offers AUTOMATE on Q with no reason against it; as
    // a band-pass it does too.
    const qLaneLowpass = await page.evaluate(() => {
      const f = document.querySelector('.osc-si-field[data-field="Q"]');
      return !!f.querySelector('[data-osc="studio.inspector.automate"]')
        && !f.querySelector('[data-osc="studio.inspector.no-automate"]');
    });
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_PARAM_SET',
      nodeId: 'filter-1', key: 'type', value: 'bandpass' }));
    // The Inspector rebuilds on the type change (inspectorRebuildKey): the Q note goes and its
    // AUTOMATE appears, which the click below needs.
    await until(() => page.evaluate(() => {
      const f = document.querySelector('.osc-si-field[data-field="Q"]');
      return !!f && !!f.querySelector('[data-osc="studio.inspector.automate"]')
        && !f.querySelector('[data-osc="studio.inspector.no-automate"]');
    }), { ms: 5000, what: 'inspector: Q offers AUTOMATE once Filter 1 is band-pass' });
    // AUTOMATE (§102): creates the lane at the current value; on an automated parameter it
    // reveals the lane (selects its points).
    await page.click('.osc-si-field[data-field="Q"] [data-osc="studio.inspector.automate"]');
    const lane = await page.evaluate(() => window.OSCILLA.studio.model.timeline.automation
      .filter((l) => l.target.node === 'filter-1').map((l) => `${l.target.param}:${l.points.length}`));
    await page.click('.osc-si-field[data-field="frequency"] [data-osc="studio.inspector.automate"]');
    const revealed = (await H.sel(page)).nodes[0] === 'filter-1' && await page.evaluate(() =>
      window.OSCILLA.studio.selection.points.length === 2);
    await page.click(H.nodeTitle('filter-1'));
    // Rename.
    await page.fill('[data-osc="studio.inspector.name"]', 'HF Filter');
    await page.press('[data-osc="studio.inspector.name"]', 'Enter');
    const name = (await H.model(page)).nodes.find((n) => n.id === 'filter-1').name;
    const cardTitle = await page.evaluate(() => document.querySelector(
      '.osc-sg-node[data-node-id="filter-1"] .osc-sg-title').textContent);
    // Clip fallback (§141): start and duration as numbers.
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
      selection: { clips: ['clip-2'] } }));
    await H.frames(page);
    await page.fill('[data-osc="studio.inspector.duration"]', '1.5');
    await page.press('[data-osc="studio.inspector.duration"]', 'Enter');
    const clip = (await H.model(page)).clips.find((c) => c.id === 'clip-2');
    const live = await H.live(page);
    return { ...H.verdict({
      typed: f1 === 2400, refused: f2 === 2400 && /Cutoff must be between 10 and/.test(err),
      sliderOneEntry: depth1 === depth0 + 1 && q !== 0.7071,
      renamed: name === 'HF Filter' && cardTitle === 'HF FILTER',
      clipDuration: clip.duration === 1.5,
      announced: live.includes('Changed Filter 1 Cutoff'),
      automate: lane.join() === 'frequency:2,Q:1', revealed, qLaneLowpass,
    }), f1, f2, err, depth0, depth1, q, live: live.slice(-4) };
  });

  // V272 C2, C3, C8 (§272 review). C2: a refused or non-numeric entry in an Inspector field
  // (clip Start, Position X, Name) is marked on that field (aria-invalid, a visible message it
  // is described by) and the field shows the model's value again once it loses focus. C8: the
  // unit beside a field is part of its accessible description, also after Mapping changes it.
  // C3: Automate is a plain action that follows the model ("Automate <param>" / "Show <param>
  // lane", no aria-pressed): pressing it relabels the button and keeps focus on it, and a lane
  // removed in the timeline turns it back; the compact chips mark the selection with
  // aria-current, not with a toggle state that pressing never clears.
  def('v272-inspector', async ({ page }) => {
    await H.fresh(page);
    const select = (s) => page.evaluate((x) => window.OSCILLA.studio.store.dispatch({
      type: 'SELECTION_CHANGE', selection: x }), s);
    const probe = (sel) => page.$eval(sel, (i) => {
      const ids = (i.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      const desc = ids.map((id) => document.getElementById(id)).filter(Boolean);
      const err = desc.find((e) => e.classList.contains('osc-si-error') && !e.hidden);
      const unit = i.closest('.osc-si-field').querySelector('.osc-si-unit');
      return { shown: i.value, invalid: i.getAttribute('aria-invalid'),
        error: err && err.getClientRects().length ? err.textContent : '',
        description: desc.map((e) => e.textContent.trim()).filter(Boolean).join(' '),
        unit: unit ? unit.textContent.trim() : '' };
    });
    // A reading that meets `test`, or the last one read when the deadline passes (the verdict
    // then names the condition).
    const read = (fn, test, what) => until(async () => {
      const v = await fn();
      return test(v) ? v : null;
    }, { ms: 5000, what: `v272-inspector: ${what}` }).catch(() => fn());
    const start = '[data-osc="studio.inspector.start"]';
    const px = '[data-osc="studio.inspector.x"]';
    const nm = '[data-osc="studio.inspector.name"]';
    // C2: clip Start, non-numeric, then refused by the store (a negative start).
    await select({ clips: ['clip-1'] });
    await page.waitForSelector(start, { timeout: 5000 });
    await page.fill(start, 'abc');
    await page.press(start, 'Enter');
    const nonNumeric = await read(() => probe(start), (v) => !!v.error, 'Start "abc" refused');
    await page.fill(start, '-5');
    await page.press(start, 'Enter');
    const startRefused = await read(() => probe(start), (v) => /Clip start/.test(v.error),
      'Start "-5" refused on the field');
    await page.keyboard.press('Tab');
    const startModel = (await H.model(page)).clips.find((c) => c.id === 'clip-1').start;
    const startBlurred = await read(() => probe(start), (v) => v.shown === String(startModel),
      'Start shows the model value after blur');
    // C2: Position X out of range.
    await select({ nodes: ['osc-1'] });
    await page.waitForSelector(px, { timeout: 5000 });
    await page.fill(px, '1e9');
    await page.press(px, 'Enter');
    const xRefused = await read(() => probe(px), (v) => !!v.error, 'Position X "1e9" refused');
    await page.keyboard.press('Tab');
    const oscX = (await H.model(page)).nodes.find((n) => n.id === 'osc-1').x;
    const xBlurred = await read(() => probe(px), (v) => v.shown === String(oscX),
      'Position X shows the model value after blur');
    // C2: an empty name is refused on the Name field.
    await page.fill(nm, '');
    await page.press(nm, 'Enter');
    const nameRefused = await read(() => probe(nm), (v) => !!v.error, 'empty name refused');
    await page.keyboard.press('Tab');
    const nameBlurred = await read(() => probe(nm), (v) => v.shown === 'Oscillator 1',
      'Name shows the model value after blur');
    // C8: units in the description (a parameter, a clip time, an edge depth across Mapping).
    await select({ nodes: ['filter-1'] });
    const cutoffSel = '[data-osc="studio.inspector.param"][data-key="frequency"]';
    await page.waitForSelector(cutoffSel, { timeout: 5000 });
    const cutoff = await probe(cutoffSel);
    await select({ clips: ['clip-1'] });
    await page.waitForSelector(start, { timeout: 5000 });
    const clipStart = await probe(start);
    const lfoEdge = await page.evaluate(() => window.OSCILLA.studio.model.graph.edges
      .find((e) => e.from.node === 'lfo-1').id);
    await select({ edges: [lfoEdge] });
    const depth = '[data-osc="studio.inspector.depth"]';
    await page.waitForSelector(depth, { timeout: 5000 });
    const depth0 = await probe(depth);
    const mapping = await page.$eval('[data-osc="studio.inspector.mapping"]', (s) => s.value);
    await page.selectOption('[data-osc="studio.inspector.mapping"]',
      mapping === 'log' ? 'linear' : 'log');
    const depth1 = await read(() => probe(depth), (v) => v.unit && v.unit !== depth0.unit,
      'the Depth unit follows Mapping');
    const described = (v) => !!v.unit && v.description.split(' ').includes(v.unit);
    // C3: Automate on Oscillator 1 Frequency, then a lane removed in the timeline.
    const auto = (key) => `.osc-si-field[data-field="${key}"] `
      + '[data-osc="studio.inspector.automate"]';
    const btn = (key) => page.$eval(auto(key), (b) => ({ text: b.textContent.trim(),
      pressed: b.getAttribute('aria-pressed'), focused: document.activeElement === b }));
    const lanes = () => page.evaluate(() => window.OSCILLA.studio.model.timeline.automation
      .map((l) => `${l.target.node}.${l.target.param}`).sort());
    await select({ nodes: ['osc-1'] });
    await page.waitForSelector(auto('frequency'), { timeout: 5000 });
    const oscBefore = await btn('frequency');
    await page.focus(auto('frequency'));
    await page.keyboard.press('Enter');
    const oscAfter = await read(() => btn('frequency'), (v) => /^Show /.test(v.text),
      'Automate relabels to Show … lane');
    const lanesA = await lanes();
    await H.fresh(page);
    await select({ nodes: ['filter-1'] });
    await page.waitForSelector(auto('frequency'), { timeout: 5000 });
    const filterBefore = await btn('frequency');
    await page.click('button[aria-label="Remove the Filter 1 Cutoff automation lane"]');
    const filterAfter = await read(() => btn('frequency'), (v) => /^Automate /.test(v.text),
      'a removed lane turns the button back to Automate');
    // Compact chips: the selected one is aria-current, none carries aria-pressed.
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('playground'));
    await page.waitForSelector('[data-osc="studio.compact.node"]', { timeout: 5000 });
    const chips = await read(() => page.evaluate(() => [...document.querySelectorAll(
      '[data-osc="studio.compact.node"], [data-osc="studio.compact.clip"]')].map((b) => ({
      id: b.dataset.nodeId || b.dataset.clipId, pressed: b.getAttribute('aria-pressed'),
      current: b.getAttribute('aria-current') }))), (v) => v.some((c) => c.current === 'true'),
    'the selected compact chip is aria-current');
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('studio'));
    return { ...H.verdict({
      c2NonNumeric: nonNumeric.invalid === 'true' && /must be a number/.test(nonNumeric.error),
      c2Refused: startRefused.invalid === 'true' && /Clip start/.test(startRefused.error),
      c2RefusedBlur: startBlurred.shown === String(startModel) && startBlurred.invalid === null
        && startModel === 0,
      c2PositionX: xRefused.invalid === 'true' && !!xRefused.error,
      c2PositionXBlur: xBlurred.shown === String(oscX) && xBlurred.invalid === null,
      c2Name: nameRefused.invalid === 'true' && /name must be/.test(nameRefused.error),
      c2NameBlur: nameBlurred.shown === 'Oscillator 1' && nameBlurred.invalid === null,
      c8Cutoff: described(cutoff), c8ClipStart: described(clipStart),
      c8Depth: described(depth0) && described(depth1) && depth1.unit !== depth0.unit,
      c3Before: oscBefore.text === 'Automate Frequency' && oscBefore.pressed === null,
      c3After: oscAfter.text === 'Show Frequency lane' && oscAfter.pressed === null
        && oscAfter.focused && lanesA.includes('osc-1.frequency'),
      c3Removed: filterBefore.text === 'Show Cutoff lane' && filterAfter.text === 'Automate Cutoff'
        && filterAfter.pressed === null,
      c3Chips: chips.every((c) => c.pressed === null)
        && chips.filter((c) => c.current === 'true').map((c) => c.id).join() === 'filter-1',
    }), nonNumeric, startRefused, startBlurred, xRefused, xBlurred, nameRefused, nameBlurred,
    cutoff, clipStart, depth0, depth1, oscBefore, oscAfter, filterBefore, filterAfter, chips };
  });

  def('keyboard-connect', async ({ page }) => {
    await H.fresh(page);
    const id = await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_ADD',
      nodeType: 'meter', position: { x: 880, y: 160 } }).created.nodes[0]);
    await H.frames(page);
    // Keyboard only: Tab into the graph to Filter 1, C, Enter on the first compatible input.
    await page.focus('[data-osc="studio.graph.viewport"]');
    let focused = '';
    for (let i = 0; i < 10 && focused !== 'filter-1'; i++) {
      await page.keyboard.press('Tab');
      focused = await page.evaluate(() => {
        const n = document.activeElement.closest('.osc-sg-node');
        return n ? n.dataset.nodeId : '';
      });
    }
    const sel = await H.sel(page);
    await page.keyboard.press('c');
    await page.waitForSelector('#osc-dlg-studio-connect[open]', { timeout: 10000 });
    const list = await page.evaluate(() => [...document.querySelectorAll(
      '[data-osc="studio.connect.target"]')].map((b) => b.textContent));
    const firstFocused = await page.evaluate(() => document.activeElement.dataset.osc);
    const meterIndex = list.indexOf('Meter 1 / Audio input');
    for (let i = 0; i < meterIndex; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    const conn = await H.settle(async () => ({ m: await H.model(page),
      back: await page.evaluate(() => {
        const n = document.activeElement.closest && document.activeElement.closest('.osc-sg-node');
        return n ? n.dataset.nodeId : document.activeElement.tagName;
      }) }), (v) => v.back === 'filter-1' && v.m.edges.some((e) => e.from.node === 'filter-1'
      && e.to.node === id), 'keyboard-connect: the edge, focus back on Filter 1');
    const { m, back } = conn;
    const edge = m.edges.find((e) => e.from.node === 'filter-1' && e.to.node === id);
    // Arrows nudge the selection; Shift x4; one history entry per key sequence.
    const x0 = m.nodes.find((n) => n.id === 'filter-1').x;
    const depth0 = await H.undoDepth(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    const x1 = (await H.model(page)).nodes.find((n) => n.id === 'filter-1').x;
    const depth1 = await H.undoDepth(page);
    return { ...H.verdict({
      tabReachesNode: focused === 'filter-1', focusSelects: sel.nodes[0] === 'filter-1',
      dialogLists: meterIndex >= 0 && !list.some((t) => /Oscillator 1/.test(t)),
      focusInDialog: firstFocused === 'studio.connect.target',
      connected: !!edge, focusReturns: back === 'filter-1',
      nudged: x1 === x0 + 8 + 32, nudgeEntries: depth1 === depth0 + 2,
    }), list, focused, back, x0, x1 };
  });

  def('focus-never-body', async ({ page }) => {
    // V431 review U1, U3-U6 (docs/v31/review-v431.md): keyboard focus selects the focused node
    // even after a press that moved no focus; undo / redo, a disabled Undo button, the compact
    // chips and Back never leave focus on <body>.
    const where = () => page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return 'BODY';
      return a.dataset.nodeId ? `node:${a.dataset.nodeId}` : a.dataset.key ? `key:${a.dataset.key}`
        : a.dataset.osc || a.tagName.toLowerCase();
    });
    await H.fresh(page);
    // U1: canvas click, then a press on an input port (moves no focus), then Tab + Delete.
    const box = await page.$eval('.osc-sg-viewport', (v) => {
      const r = v.getBoundingClientRect();
      return { x: r.left + 20, y: r.bottom - 20 };
    });
    await page.mouse.click(box.x, box.y);
    const gain = await H.center(page, H.port('filter-1', 'in', 'gain'));
    await page.mouse.click(gain.x, gain.y);
    await H.frames(page);
    await page.keyboard.press('Tab');
    await H.frames(page);
    const tabbed = await where();
    const tabbedSel = (await H.sel(page)).nodes;
    await page.keyboard.press('Delete');
    await H.frames(page, 4);
    const ids = (await H.model(page)).nodes.map((n) => n.id);
    const tabbedId = tabbed.startsWith('node:') ? tabbed.slice(5) : null;
    // U3: undo that removes the focused (just added) node.
    await H.fresh(page);
    await page.focus('.osc-sg-viewport');
    await page.keyboard.press('n');
    await page.waitForSelector('#osc-dlg-studio-add[open] input', { timeout: 10000 });
    await page.keyboard.type('gain');
    await page.keyboard.press('Enter');
    await H.frames(page, 4);
    const added = await where();
    await page.keyboard.press(`${MOD}+z`);
    await H.frames(page, 4);
    const afterUndo = await where();
    // U4: the toolbar Undo button disables itself under focus.
    await H.fresh(page);
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_ADD',
      nodeType: 'gain', position: { x: 0, y: 600 } }));
    await H.frames(page);
    await page.focus('[data-osc="studio.undo"]');
    await page.keyboard.press('Enter');
    await H.frames(page, 4);
    const undoDisabled = await page.$eval('[data-osc="studio.undo"]', (b) => b.disabled);
    const afterUndoButton = await where();
    // U3 (timeline): undo a keyboard duplicate of the focused clip.
    await H.fresh(page);
    await page.focus('[data-key="clip:clip-1"]');
    await page.keyboard.press(`${MOD}+d`);
    await H.frames(page, 4);
    const dup = await where();
    await page.keyboard.press(`${MOD}+z`);
    await H.frames(page, 4);
    const afterClipUndo = await where();
    // U6: Back to the Playground; U5: compact node and clip chips keep focus when activated.
    await H.fresh(page);
    await page.focus('[data-osc="studio.back"]');
    await page.keyboard.press('Enter');
    await H.frames(page, 4);
    const afterBack = await where();
    await page.waitForSelector('[data-osc="studio.compact.node"]',
      { timeout: 10000, state: 'visible' });
    await page.focus('[data-osc="studio.compact.node"][data-node-id="filter-1"]');
    await page.keyboard.press('Enter');
    await H.frames(page, 3);
    const afterChip = await where();
    await page.focus('[data-osc="studio.compact.clip"]');
    await page.keyboard.press('Space');
    await H.frames(page, 3);
    const afterClipChip = await where();
    return { ...H.verdict({
      tabSelectsFocused: !!tabbedId && tabbedSel.length === 1 && tabbedSel[0] === tabbedId,
      deleteRemovesFocused: !!tabbedId && !ids.includes(tabbedId) && ids.includes('filter-1'),
      undoKeepsFocus: added.startsWith('node:') && afterUndo !== 'BODY',
      disabledUndoKeepsFocus: undoDisabled && afterUndoButton !== 'BODY',
      clipUndoKeepsFocus: dup.startsWith('key:clip:') && afterClipUndo !== 'BODY',
      backKeepsFocus: afterBack === 'studio.compact.expand',
      compactChipsKeepFocus: afterChip === 'node:filter-1'
        && afterClipChip === 'studio.compact.clip',
    }), tabbed, ids, afterUndo, afterUndoButton, afterClipUndo, afterBack, afterChip,
    afterClipChip };
  });

  def('v272-c1-timeline-focus', async ({ page }) => {
    // V272 C1 (spec §142, WCAG 2.4.3): a timeline action that removes the focused object with
    // its lane, or closes the details panel that held focus, moves focus to a neighbour, never
    // <body>. T1 Delete on a lane's only point; T2 Enter on "Remove … automation lane"; T3 undo
    // on the details panel's Close, undoing the clip it shows; T4 details "Delete point".
    const lanes = () => page.evaluate(() => window.OSCILLA.studio.model.timeline.automation
      .map((l) => l.id));
    const newLane = () => page.evaluate(() => {
      const s = window.OSCILLA.studio.store;
      s.dispatch({ type: 'AUTOMATION_POINT_ADD', target: { node: 'osc-1', param: 'frequency' },
        time: 0.5, value: 440, curve: 'linear' });
      const lane = s.getModel().timeline.automation.find((l) => l.target.node === 'osc-1');
      return { laneId: lane.id, key: `pt:${lane.id}:${lane.points[0].id}` };
    });
    const focusOn = async (sel, what) => {
      await until(() => page.$(sel), { ms: 5000, what });
      await page.focus(sel);
    };
    const state = async () => ({ lanes: await lanes(), at: await H.where(page) });
    // T1: the template's Filter 1 Cutoff lane stays; the new lane goes with its only point.
    await H.fresh(page);
    const [kept] = await lanes();
    let ln = await newLane();
    await focusOn(`.osc-stl [data-key="${ln.key}"]`, 'C1 T1: the new point is drawn');
    await page.keyboard.press('Delete');
    const t1 = await H.settle(state, (v) => v.lanes.length === 1 && v.at !== 'BODY',
      'C1 T1: Delete removes the lane and focus stays in the timeline');
    // T2: the only lane removed from its head.
    await H.fresh(page);
    await focusOn('.osc-stl button[aria-label="Remove the Filter 1 Cutoff automation lane"]',
      'C1 T2: the lane head is drawn');
    await page.keyboard.press('Enter');
    const t2 = await H.settle(state, (v) => v.lanes.length === 0 && v.at !== 'BODY',
      'C1 T2: the lane is removed and focus stays in the timeline');
    // T3: add a clip by keyboard, open its details, focus Close, undo the clip.
    await H.fresh(page);
    const add = await page.$eval('.osc-stl [data-key^="track-add:"]', (b) => b.dataset.key);
    const clips0 = (await H.model(page)).clips.length;
    await page.focus(`.osc-stl [data-key="${add}"]`);
    await page.keyboard.press('Enter');
    const clipAt = await H.settle(() => H.where(page), (a) => a.startsWith('key:clip:'),
      'C1 T3: focus is on the added clip');
    await page.keyboard.press('Enter');
    await focusOn('.osc-stl [data-osc="studio.tl.d-close"]', 'C1 T3: the clip details open');
    await page.keyboard.press(`${MOD}+z`);
    const t3 = await H.settle(async () => ({ clips: (await H.model(page)).clips.length,
      details: !!(await page.$('.osc-stl [data-osc="studio.tl.d-close"]')),
      at: await H.where(page) }), (v) => v.clips === clips0 && !v.details && v.at !== 'BODY',
    'C1 T3: undo removes the clip, closes its details and focus stays in the timeline');
    // T4: the details panel's Delete point on a lane's only point.
    await H.fresh(page);
    ln = await newLane();
    await focusOn(`.osc-stl [data-key="${ln.key}"]`, 'C1 T4: the new point is drawn');
    await page.keyboard.press('Enter');
    await focusOn('.osc-stl [data-osc="studio.tl.d-delete"]', 'C1 T4: the point details open');
    await page.keyboard.press('Enter');
    const t4 = await H.settle(state, (v) => v.lanes.length === 1 && v.at !== 'BODY',
      'C1 T4: Delete point removes the lane and focus stays in the timeline');
    return { ...H.verdict({
      t1NextLane: t1.lanes.join() === kept && t1.at === `key:lane-add:${kept}`,
      t2Automate: t2.lanes.length === 0 && t2.at === 'key:tool:automate',
      t3TrackAdd: clipAt.startsWith('key:clip:') && t3.clips === clips0 && !t3.details
        && t3.at === `key:${add}`,
      t4NextLane: t4.lanes.join() === kept && t4.at === `key:lane-add:${kept}`,
    }), kept, t1, t2, clipAt, t3, t4 };
  });

  def('v272-c4-dialog-live', async ({ page, browserName }) => {
    // V272 C4 (WCAG status messages): an open modal dialog makes the rest of the page inert,
    // the Studio live regions included, so what is said while one stays open is said inside
    // it: Export in Save as patch, Delete in the Library. Chromium also reads the region's
    // node in the accessibility tree (CDP): it must not be ignored.
    const said = (id, src) => page.evaluate(([dlgId, re]) => {
      const d = document.getElementById(dlgId);
      const rx = new RegExp(re, 'i');
      const r = [...d.querySelectorAll('[aria-live], [role="status"], [role="alert"]')]
        .find((x) => rx.test(x.textContent));
      return { open: d.open, region: r ? r.dataset.osc || '(unnamed)' : null };
    }, [id, src]);
    const axIgnored = async (sel) => {
      if (browserName !== 'chromium') return null; // the AX tree is read through CDP
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('DOM.enable');
        await cdp.send('Accessibility.enable');
        const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId,
          selector: sel });
        if (!nodeId) return 'missing';
        const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId,
          fetchRelatives: false });
        return nodes[0].ignored ? (nodes[0].ignoredReasons || []).map((r) => r.name).join()
          || 'ignored' : false;
      } finally {
        await cdp.detach();
      }
    };
    await H.fresh(page);
    await H.recordLive(page);
    await page.click('[data-osc="studio.save"]');
    await H.settle(() => H.live(page), (l) => l.some((t) => /^Saved /.test(t)),
      'C4: the project is saved');
    // Save as patch, then Export file: the dialog stays open.
    await page.click(H.nodeTitle('osc-1'));
    await page.click('[data-osc="studio.inspector.savePatch"]');
    await page.waitForSelector('#osc-dlg-studio-patch[open]', { timeout: 10000 });
    await page.fill('[data-osc="studio.patch.name"]', 'Probe');
    await Promise.all([page.waitForEvent('download', { timeout: 10000 }),
      page.click('[data-osc="studio.patch.export"]')]);
    const exp = await H.settle(() => said('osc-dlg-studio-patch', '^Exported patch Probe'),
      (v) => !!v.region, 'C4: Export is said inside Save as patch');
    const expAx = exp.region ? await axIgnored(`#osc-dlg-studio-patch [data-osc="${exp.region}"]`)
      : 'missing';
    await page.evaluate(() => document.getElementById('osc-dlg-studio-patch').close());
    // Library, Smazat, Potvrdit smazání: the dialog stays open.
    await page.click('[data-osc="studio.open"]');
    await page.waitForSelector('#osc-dlg-studio-library[open] [data-osc="studio.saved.delete"]',
      { timeout: 10000 });
    await page.click('#osc-dlg-studio-library [data-osc="studio.saved.delete"]');
    await page.waitForSelector('#osc-dlg-studio-library button[aria-label^="Potvrdit smazání"]',
      { timeout: 10000 });
    await page.click('#osc-dlg-studio-library button[aria-label^="Potvrdit smazání"]');
    const del = await H.settle(() => said('osc-dlg-studio-library', 'deleted|no longer|detached'),
      (v) => !!v.region, 'C4: Delete is said inside the Library');
    const delAx = del.region ? await axIgnored(`#osc-dlg-studio-library [data-osc="${del.region}"]`)
      : 'missing';
    const live = await H.live(page);
    return { ...H.verdict({
      exportInDialog: exp.open && !!exp.region && !expAx,
      deleteInDialog: del.open && !!del.region && !delAx,
      pageRegionsToo: live.includes('Exported patch Probe')
        && live.some((t) => /deleted|no longer|detached/i.test(t)),
    }), exp, expAx, del, delAx, live: live.slice(-4) };
  });

  def('v272-c5-keyboard-multiselect', async ({ page }) => {
    // V272 C5 (WCAG 2.1.1): a subset of nodes is selected by keyboard alone. T adds the focused
    // node to the selection that moving focus replaced (or removes a selected one), and focus
    // landing on a member of a multi-selection keeps it; Save as patch then covers both.
    const playing = () => page.evaluate(() => !!(window.OSCILLA.studio.transport
      && window.OSCILLA.studio.transport.playing));
    const nodes = async () => (await H.sel(page)).nodes.slice().sort().join();
    await H.fresh(page);
    await page.focus('.osc-sg-node[data-node-id="osc-1"]');
    const first = await H.settle(nodes, (s) => s === 'osc-1', 'C5: focus selects Oscillator 1');
    await page.keyboard.press('Tab');
    const second = await H.settle(() => H.where(page), (a) => a === 'node:env-1',
      'C5: Tab reaches Envelope 1');
    await page.keyboard.press('t');
    const both = await H.settle(nodes, (s) => s === 'env-1,osc-1', 'C5: T adds Envelope 1');
    const playedOnT = await playing();
    await page.keyboard.press('Shift+Tab');
    const back = await H.settle(() => H.where(page), (a) => a === 'node:osc-1',
      'C5: Shift+Tab returns to Oscillator 1');
    const kept = await H.settle(nodes, (s) => s === 'env-1,osc-1',
      'C5: focus on a member keeps the selection');
    await page.focus('[data-osc="studio.inspector.savePatch"]');
    await page.keyboard.press('Enter');
    await until(() => page.$('#osc-dlg-studio-patch[open]'), { ms: 5000,
      what: 'C5: Save as patch opens' });
    const info = await page.$eval('[data-osc="studio.patch.info"]', (p) => p.textContent);
    await page.keyboard.press('Escape');
    // T on a member removes it from the selection.
    await page.focus('.osc-sg-node[data-node-id="osc-1"]');
    await page.keyboard.press('t');
    const removed = await H.settle(nodes, (s) => s === 'env-1', 'C5: T removes Oscillator 1');
    // Ctrl/Cmd A, then Tab onto a member: every node stays selected.
    await H.fresh(page);
    await page.focus('.osc-sg-node[data-node-id="osc-1"]');
    await page.keyboard.press(`${MOD}+a`);
    const all = await H.settle(nodes, (s) => s.split(',').length > 2, 'C5: Ctrl/Cmd A');
    await page.keyboard.press('Tab');
    const allKept = await H.settle(nodes, (s) => s === all, 'C5: Tab keeps the whole selection');
    return { ...H.verdict({
      tAdds: first === 'osc-1' && second === 'node:env-1' && both === 'env-1,osc-1',
      tPlaysNothing: !playedOnT,
      memberFocusKeeps: back === 'node:osc-1' && kept === 'env-1,osc-1',
      patchCoversBoth: /^2 nodes \(Oscillator 1, Envelope 1\)/.test(info),
      tRemoves: removed === 'env-1',
      selectAllThenTab: all.split(',').length > 2 && allKept === all,
    }), first, second, both, back, kept, info, removed, all, allKept };
  });

  def('v272-c7-add-status', async ({ page }) => {
    // V272 C7 (WCAG status messages): the Add node dialog says what its search found, in a
    // status region inside the dialog that describes the search field.
    const status = () => page.evaluate(() => {
      const s = document.querySelector('#osc-dlg-studio-add [data-osc="studio.add.status"]');
      const q = document.querySelector('[data-osc="studio.add.search"]');
      return s ? { role: s.getAttribute('role'), text: s.textContent.trim(),
        describes: !!s.id && (q.getAttribute('aria-describedby') || '').split(' ')
          .includes(s.id) } : { role: null, text: '', describes: false };
    });
    await H.fresh(page);
    const n0 = (await H.model(page)).nodes.length;
    await page.focus('.osc-sg-viewport');
    await page.keyboard.press('n');
    await H.settle(() => H.where(page), (a) => a === 'studio.add.search',
      'C7: the Add node search has focus');
    await page.keyboard.type('zzz');
    const none = await H.settle(status, (s) => /No node type matches/.test(s.text),
      'C7: no match is said');
    await page.keyboard.press('Enter');
    const stillOpen = await page.evaluate(() => document.getElementById('osc-dlg-studio-add')
      .open);
    const n1 = (await H.model(page)).nodes.length;
    await page.fill('[data-osc="studio.add.search"]', 'filter');
    const some = await H.settle(status, (s) => /^\d+ node types? match/.test(s.text),
      'C7: matches are counted');
    await page.keyboard.press('Escape');
    return { ...H.verdict({
      noMatchSaid: none.role === 'status' && none.describes,
      enterAddsNothing: stillOpen && n1 === n0,
      matchesCounted: some.role === 'status' && /^\d+ node types? match/.test(some.text),
    }), none, some };
  });

  def('fuzzy-add', async ({ page, browser, baseUrl }) => {
    // V610: one meaning-first fuzzy ranking (registry.js rankSearch) behind the quick add.
    const ADD = '#osc-dlg-studio-add';
    const addState = (p) => p.evaluate((sel) => {
      const d = document.querySelector(sel);
      const s = d.querySelector('[data-osc="studio.add.status"]');
      const row = d.querySelector('[data-osc="studio.add.item"]');
      return { open: d.open, status: s ? s.textContent.trim() : '',
        first: row ? row.dataset.type : null };
    }, ADD);
    const added = (p, n0) => p.evaluate((count) => {
      const st = window.OSCILLA.studio;
      const filters = st.model.graph.nodes.filter((n) => n.type === 'filter');
      const id = [...st.selection.nodes][0];
      const node = st.model.graph.nodes.find((n) => n.id === id);
      const t = document.querySelector('[data-osc="studio.inspector.title"]');
      const title = t ? t.textContent.trim() : '';
      return filters.length === count + 1 && node && node.type === 'filter'
        && title.includes(node.metadata.name) ? { id, title } : null;
    }, n0);
    const filters = (p) => p.evaluate(() => window.OSCILLA.studio.model.graph.nodes
      .filter((n) => n.type === 'filter').length);
    const listed = (p, q) => until(async () => {
      const a = await addState(p);
      return a.open && a.first === 'filter' && /; Enter adds Filter\.$/.test(a.status) ? a : null;
    }, { ms: 3000, what: `quick add lists Filter for ${q}` });
    const addedOne = (p, n0, how) => until(() => added(p, n0), { ms: 3000,
      what: `fuzzy-add (${how}): one more Filter in the store, selected, named by the Inspector` });

    // Keyboard: N, "fltr", Enter.
    await H.fresh(page);
    let n0 = await filters(page);
    await page.focus('.osc-sg-viewport');
    await page.keyboard.press('n');
    await until(async () => (await H.where(page)) === 'studio.add.search',
      { ms: 3000, what: 'fuzzy-add: N focuses the quick add search' });
    await page.keyboard.type('fltr');
    const typed = await listed(page, 'fltr');
    await page.keyboard.press('Enter');
    const byKey = await addedOne(page, n0, 'keyboard');
    // Pointer: the Add node button, "lp", a click on the first row.
    n0 = await filters(page);
    await page.click('[data-osc="studio.add"]');
    await until(async () => (await addState(page)).open,
      { ms: 3000, what: 'fuzzy-add: Add node opens the quick add' });
    await page.fill('[data-osc="studio.add.search"]', 'lp');
    const lp = await listed(page, 'lp');
    await page.click(`${ADD} [data-osc="studio.add.item"]`);
    const byPointer = await addedOne(page, n0, 'pointer');
    // Empty again: the type added most recently (Filter, through the store) is listed first and
    // the status names it as the Enter target; Cancel adds nothing.
    await page.click('[data-osc="studio.add"]');
    const recent = await until(async () => {
      const a = await addState(page);
      return a.open && a.first === 'filter'
        && /most recently added first; Enter adds Filter\.$/.test(a.status) ? a : null;
    }, { ms: 3000, what: 'fuzzy-add: an empty quick add lists the recent Filter first' });
    n0 = await filters(page);
    await page.click('[data-osc="studio.add.cancel"]');
    await until(async () => !(await addState(page)).open,
      { ms: 3000, what: 'fuzzy-add: Cancel closes the quick add' });
    const cancelAddsNone = (await filters(page)) === n0;

    // Touch: tap Add node, "eq", tap the first row, in a hasTouch page.
    const { ctx, page: tp, errors } = await H.touchPage(browser, baseUrl,
      { width: 1280, height: 800 });
    let byTouch = null;
    let eq = null;
    try {
      await H.fresh(tp);
      n0 = await filters(tp);
      await tp.tap('[data-osc="studio.add"]');
      await until(async () => (await addState(tp)).open,
        { ms: 3000, what: 'fuzzy-add: a tap on Add node opens the quick add' });
      await tp.fill('[data-osc="studio.add.search"]', 'eq');
      eq = await listed(tp, 'eq');
      await tp.tap(`${ADD} [data-osc="studio.add.item"]`);
      byTouch = await addedOne(tp, n0, 'touch');
    } finally {
      await ctx.close();
    }
    return { ...H.verdict({
      fltrListsFilter: !!typed, enterAdds: !!byKey, lpListsFilter: !!lp, clickAdds: !!byPointer,
      recentFirst: !!recent, cancelAddsNone, eqListsFilter: !!eq, tapAdds: !!byTouch,
      noTouchErrors: errors.length === 0,
    }), typed, byKey, lp, byPointer, recent, eq, byTouch, errors };
  });

  /** In-page: where focus is (for the Inspector checks); `shown` when it can be seen. */
  const focusAt = (page) => page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return { at: 'BODY', shown: false, pane: null };
    const pane = a.closest('.osc-st-inspector') ? 'inspector' : a.closest('.osc-st-timeline')
      ? 'timeline' : a.closest('.osc-st-graph') ? 'graph' : a.closest('dialog') ? 'dialog' : null;
    const at = a.dataset.nodeId ? `node:${a.dataset.nodeId}` : a.dataset.key
      ? `key:${a.dataset.key}` : a.dataset.osc || a.id || a.tagName.toLowerCase();
    return { at, shown: a.getClientRects().length > 0, pane, text: a.textContent.trim()
      .slice(0, 40) };
  });

  def('inspector-focus', async ({ page }) => {
    // V431 U2 (docs/v31/review-v431.md #18): the Inspector rebuilds for the new selection; focus
    // goes to the same action when the new view has it, else the new view's heading.
    await H.fresh(page);
    await page.click(H.nodeTitle('filter-1'));
    await H.frames(page);
    const link = '[data-osc="studio.inspector.connections"] .osc-si-link[data-edge="edge-2"]';
    await page.focus(link);
    await page.keyboard.press('Enter');
    await H.frames(page);
    const afterLink = await focusAt(page);
    const linkSel = (await H.sel(page)).edges;
    await page.focus('[data-osc="studio.inspector.selectFrom"]');
    await page.keyboard.press('Enter');
    await H.frames(page);
    const afterSource = await focusAt(page);
    const sourceSel = (await H.sel(page)).nodes;
    const n0 = (await H.model(page)).nodes.length;
    await page.focus('[data-osc="studio.inspector.duplicate"]');
    await page.keyboard.press('Enter');
    await H.frames(page);
    const afterDup = await focusAt(page);
    const dupSel = (await H.sel(page)).nodes;
    const n1 = (await H.model(page)).nodes.length;
    const dupTitle = await page.$eval('[data-osc="studio.inspector.title"]', (t) => t.textContent);
    return { ...H.verdict({
      linkKeepsFocus: linkSel.join() === 'edge-2' && afterLink.at === 'studio.inspector.title'
        && afterLink.pane === 'inspector' && afterLink.text === 'Connection',
      selectSourceKeepsFocus: sourceSel.join() === 'env-1'
        && afterSource.at === 'studio.inspector.title' && afterSource.text === 'Envelope 1',
      duplicateKeepsFocus: n1 === n0 + 1 && dupSel.length === 1 && dupSel[0] !== 'env-1'
        && afterDup.at === 'key:studio.inspector.duplicate' && afterDup.pane === 'inspector'
        && dupTitle !== 'Envelope 1',
    }), afterLink, afterSource, afterDup, dupSel, dupTitle };
  });

  def('inspector-phone-focus', async ({ browser, baseUrl }) => {
    // V431 U7 (#19) and U8 (#20) at 390 x 844: the graph subview is display:none while the
    // Inspector is shown, so nothing may send focus there.
    const { ctx, page, errors } = await H.touchPage(browser, baseUrl,
      { width: 390, height: 844 });
    try {
      const inspectorOf = async (nodeId) => {
        await H.fresh(page);
        await page.evaluate((id) => {
          window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
            selection: { nodes: [id] } });
          window.OSCILLA.app.studioSetSubview('inspector');
        }, nodeId);
        await H.frames(page, 3);
      };
      // U7: Connect… → choose a target (the dialog closes onto the node, which is hidden).
      await inspectorOf('lfo-1');
      await page.focus('[data-osc="studio.inspector.connect"]');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#osc-dlg-studio-connect[open] [data-osc="studio.connect.target"]',
        { timeout: 30000 });
      const e0 = (await H.model(page)).edges.length;
      await page.keyboard.press('Enter');
      await page.waitForSelector('#osc-dlg-studio-connect:not([open])',
        { timeout: 30000, state: 'attached' });
      await H.settle(async () => ({ f: await focusAt(page),
        e: (await H.model(page)).edges.length }), (v) => v.e === e0 + 1 && v.f.shown
        && v.f.pane === 'inspector', 'inspector-phone-focus: Connect lands focus in the Inspector');
      // Judged a few frames later still, so a focus that moves on afterwards is caught.
      await H.frames(page, 3);
      const afterConnect = await focusAt(page);
      const e1 = (await H.model(page)).edges.length;
      // Connect… then Escape.
      await page.focus('[data-osc="studio.inspector.connect"]');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#osc-dlg-studio-connect[open]', { timeout: 30000 });
      await page.keyboard.press('Escape');
      await H.settle(() => focusAt(page), (f) => f.shown && f.pane === 'inspector',
        'inspector-phone-focus: Escape returns focus to the Inspector');
      await H.frames(page, 3);
      const afterCancel = await focusAt(page);
      // U7: Delete from the Inspector.
      await inspectorOf('filter-1');
      await page.focus('[data-osc="studio.inspector.delete"]');
      await page.keyboard.press('Enter');
      await H.frames(page, 4);
      const afterDelete = await focusAt(page);
      const deleted = !(await H.model(page)).nodes.some((n) => n.id === 'filter-1');
      const subviewAfterDelete = await page.evaluate(() => window.OSCILLA.app.studio.subview);
      // U8: "Show Cutoff lane" on Filter 1 cutoff (the template automates it).
      await inspectorOf('filter-1');
      await H.recordLive(page);
      const laneId = await page.evaluate(() => window.OSCILLA.studio.model.timeline.automation
        .find((l) => l.target.node === 'filter-1' && l.target.param === 'frequency').id);
      await page.focus('.osc-si-field[data-field="frequency"] '
        + '[data-osc="studio.inspector.automate"]');
      await page.keyboard.press('Enter');
      await H.frames(page, 4);
      const afterLane = await focusAt(page);
      const lane = await page.evaluate((id) => {
        const row = document.querySelector(`.osc-stl-row--lane[data-lane-id="${CSS.escape(id)}"]`);
        const r = row ? row.getBoundingClientRect() : null;
        return { subview: window.OSCILLA.app.studio.subview,
          timeline: document.querySelector('.osc-st-timeline').getBoundingClientRect().height,
          row: r ? { top: r.top, bottom: r.bottom, h: r.height } : null,
          vh: window.innerHeight };
      }, laneId);
      const live = await H.live(page);
      return { ...H.verdict({
        connectKeepsFocus: e1 === e0 + 1 && afterConnect.shown
          && afterConnect.pane === 'inspector',
        cancelKeepsFocus: afterCancel.shown && afterCancel.pane === 'inspector',
        deleteKeepsFocus: deleted && afterDelete.shown && afterDelete.pane === 'inspector'
          && subviewAfterDelete === 'inspector',
        laneSubview: lane.subview === 'timeline' && lane.timeline > 0,
        laneShown: !!lane.row && lane.row.h > 0 && lane.row.bottom > 0 && lane.row.top < lane.vh,
        laneFocused: afterLane.at === `key:lane-add:${laneId}` && afterLane.shown,
        laneAnnounced: live.some((t) => /automation lane shown in the Timeline view/.test(t)),
        noErrors: errors.length === 0,
      }), afterConnect, afterCancel, afterDelete, afterLane, lane, live: live.slice(-3),
      errors };
    } finally {
      await ctx.close();
    }
  });

  // K168: the Inspector's graph summary on a 26-node patch shaped like the owner's of
  // 2026-11-03 (tests/unit/studio-graph-summary.test.mjs ownerPatch: four sources into a mixer
  // chain of nine nodes to Master, an Oscillator into the ring modulator, an unconnected
  // Oscillator, 11 modulation edges, 3 triggers, 4 analysis taps).
  const K168_NODES = [['vco-1', 'vco'], ['vco-2', 'vco'], ['vco-3', 'vco'], ['noise-1', 'noise'],
    ['osc-1', 'oscillator'], ['mixer-1', 'mixer'], ['filter-1', 'filter'], ['ring-1', 'ring'],
    ['filter-2', 'filter'], ['env-1', 'envelope'], ['gain-1', 'gain'], ['pan-1', 'pan'],
    ['master-1', 'master'], ['osc-2', 'oscillator'], ['lfo-1', 'lfo'], ['lfo-2', 'lfo'],
    ['lfo-3', 'lfo'], ['lfo-4', 'lfo'], ['macro-1', 'macro'], ['seq-1', 'sequence'],
    ['step-1', 'step-modulator'], ['random-1', 'random'], ['spectrum-1', 'spectrum'],
    ['scope-1', 'scope'], ['meter-1', 'meter'], ['recorder-1', 'recorder']];
  const K168_EDGES = ['vco-1.audio>mixer-1.in1', 'vco-2.audio>mixer-1.in2',
    'vco-3.audio>mixer-1.in3', 'noise-1.audio>mixer-1.in4', 'mixer-1.audio>filter-1.audio',
    'filter-1.audio>ring-1.carrier', 'ring-1.audio>filter-2.audio', 'filter-2.audio>env-1.audio',
    'env-1.audio>gain-1.audio', 'gain-1.audio>pan-1.audio', 'pan-1.audio>master-1.audio',
    'osc-1.audio>ring-1.modulator', 'lfo-1.control>filter-1.frequency',
    'lfo-1.control>filter-2.frequency', 'lfo-2.control>vco-1.pitch', 'lfo-2.control>vco-2.pitch',
    'lfo-3.control>pan-1.pan', 'lfo-3.control>gain-1.gain', 'lfo-4.control>mixer-1.level1',
    'lfo-4.control>filter-1.Q', 'macro-1.control>osc-2.detune', 'seq-1.trigger>env-1.gate',
    'seq-1.trigger>step-1.clock', 'seq-1.trigger>random-1.trigger',
    'step-1.control>vco-3.tune', 'random-1.control>osc-1.frequency',
    'filter-1.audio>spectrum-1.audio', 'pan-1.audio>scope-1.audio', 'gain-1.audio>meter-1.audio',
    'pan-1.audio>recorder-1.audio'];
  /** Open the 26-node patch through the real import path (Import replaces the document). */
  const openOwnerPatch = async (page, what) => {
    await H.fresh(page, 'basic-tone');
    const r = await page.evaluate(({ nodes, edges }) => {
      const doc = JSON.parse(JSON.stringify(window.OSCILLA.studio.model));
      doc.metadata.title = 'K168 owner patch';
      doc.graph = {
        nodes: nodes.map(([id, type], i) => ({ id, type, params: {},
          position: { x: (i % 6) * 240, y: Math.floor(i / 6) * 200 } })),
        edges: edges.map((s, i) => {
          const [[fn, fp], [tn, tp]] = s.split('>').map((x) => x.split('.'));
          return { id: `edge-${i + 1}`, from: { node: fn, port: fp }, to: { node: tn, port: tp } };
        }),
      };
      doc.timeline = { ...doc.timeline, clips: [], automation: [] };
      const res = window.OSCILLA.app.studioImportText(JSON.stringify(doc));
      window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE', selection: {} });
      return res;
    }, { nodes: K168_NODES, edges: K168_EDGES });
    if (!r || !r.ok) throw new Error(`${what}: the patch was not imported: ${JSON.stringify(r)}`);
    await until(() => page.evaluate(() => {
      const m = window.OSCILLA.studio.model;
      return m.graph.nodes.length === 26 && m.graph.edges.length === 30
        && !!document.querySelector('[data-osc="studio.inspector.summaryGroups"]');
    }), { ms: 10000, what: `${what}: the 26-node patch is open with the summary shown` });
  };
  /** The summary as shown: its groups, the lines of each open group, focus and selection. */
  const readSummary = (page) => page.evaluate(() => {
    // With a node selected the Inspector shows the node, and the summary is gone (no groups).
    const root = document.querySelector('[data-osc="studio.inspector.summary"]')
      || document.createElement('section');
    const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
    const groups = [...root.querySelectorAll('[data-osc="studio.inspector.summaryGroup"]')]
      .map((b) => {
        const body = document.getElementById(b.getAttribute('aria-controls'));
        return { section: b.dataset.section, expanded: b.getAttribute('aria-expanded'),
          tag: b.tagName, bodyHidden: !body || body.hidden,
          lines: body ? [...body.querySelectorAll('li')].map(text) : [],
          all: body ? (body.querySelector('[data-osc="studio.inspector.summaryAll"]') || {})
            .textContent || '' : '' };
      });
    const a = document.activeElement;
    const s = window.OSCILLA.studio.selection;
    return { groups, markup: !!root.querySelector('b'), edges: window.OSCILLA.studio.model
      .graph.edges.length, sel: [...s.nodes],
    focus: a && a !== document.body ? a.dataset.nodeId ? `node:${a.dataset.nodeId}`
      : a.dataset.key || a.dataset.osc || a.tagName : 'BODY' };
  });
  const group = (v, id) => (v && v.groups.find((g) => g.section === id)) || { lines: [] };

  def('graph-summary', async ({ page, browser, baseUrl }) => {
    await openOwnerPatch(page, 'graph-summary');
    const chain = 'Mixer 1 to Filter 1 to Ring 1 to Filter 2 to Envelope 1 to Gain 1 to Pan 1 '
      + 'to Master Output 1';
    const first = await H.settle(() => readSummary(page),
      (v) => group(v, 'signal').lines.length === 5, 'graph-summary: five signal paths listed');
    // The modulation group, by keyboard: Enter opens it; it lists 8 of 11, Show all the rest.
    await page.focus('[data-osc="studio.inspector.summaryGroup"][data-section="modulation"]');
    await page.keyboard.press('Enter');
    const opened = await H.settle(() => readSummary(page),
      (v) => group(v, 'modulation').expanded === 'true',
      'graph-summary: Enter opens the Modulation group');
    await page.focus('[data-osc="studio.inspector.summaryAll"][data-section="modulation"]');
    await page.keyboard.press('Enter');
    const all = await H.settle(() => readSummary(page),
      (v) => group(v, 'modulation').lines.length === 11,
      'graph-summary: Show all lists every modulation');
    // The unconnected node's fix opens the connection list of its output and patches nothing.
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_RENAME',
      nodeId: 'osc-2', name: '<b>x</b>' }));
    const named = await H.settle(() => readSummary(page),
      (v) => group(v, 'unconnected').lines.some((t) => t.startsWith('<b>x</b>')),
      'graph-summary: the renamed node is listed by its name as text');
    await page.focus('[data-osc="studio.inspector.summaryFix"][data-node="osc-2"]');
    await page.keyboard.press('Enter');
    const dialog = await H.settle(() => page.evaluate(() => {
      const d = document.querySelector('#osc-dlg-studio-connect');
      const out = d && d.querySelector('[data-osc="studio.connect.output"][aria-checked="true"]');
      return { open: !!(d && d.open), title: d ? d.querySelector('h2').textContent : '',
        port: out ? out.dataset.port : 'audio',
        // Every input of this patch is taken, so the list says none can take it now.
        list: d ? (d.querySelector('[data-osc="studio.connect.targets"]') || {}).textContent
          || '' : '',
        targets: d ? d.querySelectorAll('[data-osc="studio.connect.target"]').length : 0,
        edges: window.OSCILLA.studio.model.graph.edges.length };
    }), (v) => v.open && !!v.list, 'graph-summary: Connect… opens the connection list');
    // Escape closes it onto its node in the graph (the dialog's own contract), unpatched.
    await page.keyboard.press('Escape');
    const closed = await H.settle(() => page.evaluate(() => ({
      open: document.querySelector('#osc-dlg-studio-connect').open,
      focus: document.activeElement.dataset.nodeId || '',
      edges: window.OSCILLA.studio.model.graph.edges.length })),
    (v) => !v.open && v.focus === 'osc-2', 'graph-summary: Escape closes the connection list');
    // Enter on a node of a path: the graph selects it, frames it and takes focus (Find node).
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
      selection: {} }));
    await H.settle(() => readSummary(page), (v) => group(v, 'signal').lines.length === 5,
      'graph-summary: the summary is back with nothing selected');
    await page.focus('#studio-graph-summary-signal-body [data-osc="studio.inspector.summaryNode"]'
      + '[data-node="filter-2"]');
    await page.keyboard.press('Enter');
    const revealed = await H.settle(() => readSummary(page).then(async (v) => ({ ...v,
      inspector: await page.evaluate(() => {
        const t = document.querySelector('[data-osc="studio.inspector.title"]');
        return t ? t.textContent : '';
      }) })), (v) => v.sel.join() === 'filter-2' && v.focus === 'node:filter-2',
    'graph-summary: Enter on a node selects and focuses it in the graph');
    // At 390 x 844 the groups stay readable with no horizontal scroll.
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
      isMobile: false });
    const phone = await ctx.newPage();
    let narrow;
    try {
      await phone.goto(baseUrl);
      await phone.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
      await phone.evaluate(() => { const a = window.OSCILLA.app; a.alerts = [];
        if (!a.safetyCollapsed) a.collapseSafety(); });
      await openOwnerPatch(phone, 'graph-summary (phone)');
      await phone.evaluate(() => window.OSCILLA.app.studioSetSubview('inspector'));
      narrow = await H.settle(() => phone.evaluate(() => {
        const root = document.querySelector('[data-osc="studio.inspector.summary"]');
        const r = root ? root.getBoundingClientRect() : null;
        const doc = document.documentElement;
        const lines = root ? [...root.querySelectorAll('li, button')] : [];
        return { shown: !!r && r.width > 0 && r.height > 0, width: r ? r.width : 0,
          lines: root ? root.querySelectorAll('#studio-graph-summary-signal-body li').length : 0,
          pageScroll: doc.scrollWidth - doc.clientWidth,
          rootScroll: root ? root.scrollWidth - root.clientWidth : 0,
          outside: lines.filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
            .length,
          font: root && root.querySelector('li')
            ? parseFloat(getComputedStyle(root.querySelector('li')).fontSize) : 0 };
      }), (v) => v.shown && v.lines === 5, 'graph-summary: the phone Inspector shows the summary');
    } finally {
      await ctx.close();
    }
    return { ...H.verdict({
      accordion: first.groups.map((g) => g.section).join() === 'signal,unconnected,modulation,'
        + 'triggers,analysis' && first.groups.every((g) => g.tag === 'BUTTON'
        && (g.expanded === 'true') === !g.bodyHidden),
      openByDefault: group(first, 'signal').expanded === 'true'
        && group(first, 'unconnected').expanded === 'true'
        && group(first, 'modulation').expanded === 'false',
      onePathPerLine: group(first, 'signal').lines.join('|') === [`VCO 1 to ${chain}`,
        `VCO 2 to ${chain}`, `VCO 3 to ${chain}`, `Noise 1 to ${chain}`,
        'Oscillator 1 to Ring 1 to Filter 2 to Envelope 1 to Gain 1 to Pan 1 to Master Output 1']
        .join('|'),
      noMore: first.groups.every((g) => g.lines.every((t) => !/\bmore\b/.test(t))),
      unconnectedFlagged: group(first, 'unconnected').lines.join('|')
        === 'Oscillator 2 not heard Connect…|Sequence 1 not heard Connect…',
      groupOpens: group(opened, 'modulation').lines.length === 8
        && group(opened, 'modulation').all === 'Show all (11)',
      showAll: group(all, 'modulation').lines.length === 11
        && /^summary:modulation:/.test(all.focus),
      markupIsText: !!named && !named.markup,
      fixOpensList: dialog.open && dialog.title === 'Connect <b>x</b>' && dialog.port === 'audio'
        && (dialog.targets > 0 || /No input in this graph can take this output/.test(dialog.list))
        && dialog.edges === 30,
      fixPatchesNothing: !closed.open && closed.edges === 30,
      revealSelects: revealed.sel.join() === 'filter-2' && revealed.focus === 'node:filter-2'
        && revealed.inspector === 'Filter 2',
      phoneShown: !!narrow && narrow.shown && narrow.lines === 5,
      phoneNoScroll: !!narrow && narrow.pageScroll <= 1 && narrow.rootScroll <= 1
        && narrow.outside === 0,
      phoneReadable: !!narrow && narrow.font >= 12,
    }), first: group(first, 'signal').lines.slice(0, 2), unconnected: group(first, 'unconnected')
      .lines, opened: group(opened, 'modulation').all, allFocus: all.focus, dialog, closed,
    revealed: { sel: revealed.sel, focus: revealed.focus, inspector: revealed.inspector },
    narrow };
  });

  def('inactive-cables', async ({ page }) => {
    // V431 A5/X3 (#14): cables that carry nothing are drawn and labelled as such (§237).
    // The reason a linear cable into a low-pass Q is not applied, from its source (K232 made it
    // Czech and names the log mapping that is applied).
    const filterQ = await clipTargetText('filterQ');
    await H.fresh(page);
    const ids = await page.evaluate(() => {
      const s = window.OSCILLA.studio.store;
      const rec = s.dispatch({ type: 'NODE_ADD', nodeType: 'recorder',
        position: { x: 900, y: 420 } }).created.nodes[0];
      const recEdge = s.dispatch({ type: 'EDGE_ADD', from: { node: 'osc-1', port: 'audio' },
        to: { node: rec, port: 'audio' } }).created.edges[0];
      const qEdge = s.dispatch({ type: 'EDGE_ADD', from: { node: 'lfo-1', port: 'control' },
        to: { node: 'filter-1', port: 'Q' } }).created.edges[0];
      return { rec, recEdge, qEdge };
    });
    await H.frames(page);
    const read = () => page.evaluate((e) => {
      const one = (id) => {
        const g = document.querySelector(`[data-osc="studio.graph.edge"][data-edge-id="${id}"]`);
        const line = g.querySelector('.osc-sg-edge-line');
        const x = g.querySelector('.osc-sg-edge-x');
        const cs = getComputedStyle(line);
        return { cls: g.getAttribute('class'), route: g.dataset.route || null,
          cross: (x && x.getAttribute('d')) || '',
          title: (g.querySelector('title') || {}).textContent || '',
          dash: cs.strokeDasharray, width: parseFloat(cs.strokeWidth) };
      };
      return { rec: one(e.recEdge), q: one(e.qEdge), live: one('edge-1'),
        liveControl: one('edge-4') };
    }, ids);
    const idle = await read();
    await page.evaluate(() => window.OSCILLA.studio.editor.setRunning(true));
    const running = await read();
    await page.evaluate(() => window.OSCILLA.studio.editor.setRunning(false));
    await page.evaluate((id) => window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
      selection: { edges: [id] } }), ids.qEdge);
    await H.frames(page);
    const note = await page.evaluate(() => {
      const n = document.querySelector('[data-osc="studio.inspector.edgeStatus"]');
      return n ? n.textContent : '';
    });
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_PARAM_SET',
      nodeId: 'filter-1', key: 'type', value: 'bandpass' }));
    await H.frames(page);
    const after = await read();
    const noteAfter = await page.evaluate(() => !document.querySelector(
      '[data-osc="studio.inspector.edgeStatus"]'));
    return { ...H.verdict({
      noRouteDrawn: /\bis-inactive\b/.test(idle.rec.cls) && idle.rec.route === 'no-route'
        && idle.rec.cross !== ''
        && /No Web Audio route: Recorder\/Export 1 is offline only/.test(idle.rec.title),
      noEffectDrawn: /\bis-inactive\b/.test(idle.q.cls) && idle.q.route === 'no-effect'
        && idle.q.cross !== ''
        && idle.q.title.includes(`No audible effect: ${filterQ}`),
      liveUnchanged: !/is-inactive/.test(idle.live.cls) && idle.live.cross === ''
        && idle.live.route === 'live' && !/is-inactive/.test(idle.liveControl.cls),
      distinctDash: idle.rec.dash !== idle.live.dash && idle.q.dash !== idle.liveControl.dash,
      noRunningEmphasis: running.live.width === 2 && running.rec.width < 2
        && running.q.width < 2,
      inspectorReason: note.trim().startsWith(`No audible effect: ${filterQ}`),
      bandpassLive: !/is-inactive/.test(after.q.cls) && after.q.cross === '' && noteAfter
        && /is-inactive/.test(after.rec.cls),
    }), idle, running: { live: running.live.width, rec: running.rec.width, q: running.q.width },
    note };
  });

  def('escape-priority', async ({ page }) => {
    await H.fresh(page);
    const e0 = (await H.model(page)).edges.length;
    const a = await H.center(page, H.port('lfo-1', 'out', 'control'));
    const b = await H.center(page, H.port('osc-1', 'in', 'frequency'));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 10 });
    await page.keyboard.press('Escape');
    const gestureGone = await page.evaluate(() => !window.OSCILLA.studio.editor.hasGesture());
    await page.mouse.up();
    const e1 = (await H.model(page)).edges.length;
    // Tap-connect mode (a press without movement on an output) and Escape.
    await page.mouse.click(a.x, a.y);
    const tapping = await page.evaluate(() => window.OSCILLA.studio.editor.inSelectionMode());
    await page.keyboard.press('Escape');
    const tapGone = await page.evaluate(() => !window.OSCILLA.studio.editor.inSelectionMode());
    // Only now does Escape stop audio.
    await page.evaluate(() => window.OSCILLA.app.studioPlay());
    const playing = await H.until(() => H.counts(page), (c) => c.engineNodes > 0, 3000);
    await page.click(H.nodeTitle('master-1'));
    await page.keyboard.press('Escape');
    const stopped = await H.until(() => H.counts(page), (c) => c.engineNodes === 0
      && c.engineSources === 0 && !c.playing, 3000);
    return { ...H.verdict({
      cableCancelled: gestureGone && e1 === e0, tapMode: tapping, tapCancelled: tapGone,
      played: playing.engineNodes > 0, escapeStops: stopped.engineNodes === 0
        && stopped.engineSources === 0 && !stopped.playing,
    }), playing, stopped };
  });

  def('play-stop', async ({ page }) => {
    await H.fresh(page);
    await page.click('[data-osc="studio.play"]');
    const on = await H.until(() => H.counts(page), (c) => c.playing && c.runtimeNodes > 0, 3000);
    const pressed = await page.evaluate(() => document.querySelector('[data-osc="studio.play"]')
      .getAttribute('aria-pressed'));
    // Edits while playing reach the runtime (transactional apply).
    await page.evaluate(() => {
      const s = window.OSCILLA.studio.store;
      s.dispatch({ type: 'NODE_PARAM_SET', nodeId: 'filter-1', key: 'frequency', value: 1800 });
      const g = s.dispatch({ type: 'NODE_ADD', nodeType: 'meter', position: { x: 880, y: 340 } });
      s.dispatch({ type: 'EDGE_ADD', from: { node: 'env-1', port: 'audio' },
        to: { node: g.created.nodes[0], port: 'audio' } });
    });
    const edited = await H.settle(async () => ({
      rt: await page.evaluate(() => window.OSCILLA.studio.runtime.debugInfo()),
      time: await page.evaluate(() => document.querySelector('[data-osc="studio.time"]')
        .textContent),
    }), (v) => v.rt.modelNodeCount === 7 && v.rt.compiledRevision !== null
      && v.time !== '00:00.000', 'play-stop: the edits reach the runtime, the clock runs');
    const { rt, time } = edited;
    await page.click('[data-osc="studio.stop"]');
    const off = await H.until(() => H.counts(page), (c) => !c.playing && c.engineNodes === 0
      && c.engineSources === 0 && c.runtimeNodes === 0, 3000);
    // Exclusivity: the Playground voice stops the Studio; the Playground still works after.
    await page.evaluate(() => window.OSCILLA.app.studioPlay());
    await H.until(() => H.counts(page), (c) => c.playing, 3000);
    await page.evaluate(() => { window.OSCILLA.app.setWorkspace('playground'); });
    await until(() => page.evaluate(() => document.querySelector('#osc-app').dataset.mode
      === 'playground'), { ms: 5000, what: 'play-stop: the Playground is the workspace' });
    // The instrument's own Play (Podržet a hrát / Spustit). The status bar's Play is not it any
    // more: it stops whatever sounds, the Studio transport included (U127, Q114).
    await page.evaluate(() => window.OSCILLA.app.statusPlayInstrument());
    const excl = await H.until(() => H.counts(page), (c) => !c.playing, 2000);
    const instrument = await page.evaluate(() => !!window.OSCILLA.app.isSounding);
    await page.evaluate(() => window.OSCILLA.app.stopNow());
    const quiet = await H.until(() => page.evaluate(() => window.OSCILLA.engine.activeNodeCount),
      (n) => n === 0, 3000);
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('studio'));
    return { ...H.verdict({
      started: on.playing && on.runtimeNodes > 0 && on.engineNodes > 0, pressed: pressed === 'true',
      applied: rt.compiledRevision !== null && rt.lastError === null && rt.modelNodeCount === 7,
      clock: /^\d\d:\d\d\.\d{3}$/.test(time) && time !== '00:00.000',
      released: off.engineNodes === 0 && off.engineSources === 0 && off.runtimeNodes === 0,
      exclusive: !excl.playing, playgroundPlays: instrument, playgroundStops: quiet === 0,
    }), on, off, rt: { state: rt.state, lastError: rt.lastError, warnings: rt.warnings },
    time };
  });

  def('compact-sync', async ({ page }) => {
    await H.fresh(page);
    const storeBefore = await page.evaluate(() => {
      window.__studioStore = window.OSCILLA.studio.store.current();
      return true;
    });
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('playground'));
    const compact = await H.settle(() => page.evaluate(() => ({
      chips: [...document.querySelectorAll('[data-osc="studio.compact.node"]')].map((b) =>
        b.textContent),
      clips: [...document.querySelectorAll('[data-osc="studio.compact.clip"]')].map((b) =>
        b.textContent),
      visible: document.querySelector('[data-osc="studio.compact"]').getBoundingClientRect()
        .height > 0,
    })), (c) => c.visible && c.chips.length > 0, 'compact-sync: the compact Studio is drawn');
    // Move a clip in Compact (keyboard), see it in the model the full Studio projects.
    await page.focus('[data-osc="studio.compact.clip"][data-clip-id="clip-2"]');
    await page.keyboard.press('ArrowRight');
    const clip = (await H.model(page)).clips.find((c) => c.id === 'clip-2');
    // Add a Filter in Full, see it in the compact signal path.
    await page.click('[data-osc="studio.compact.expand"]');
    await page.waitForFunction(() => document.querySelector('#osc-app').dataset.mode === 'studio',
      null, { timeout: 10000 });
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
      selection: { clips: ['clip-2'] } }));
    await H.frames(page);
    const inspStart = await page.evaluate(() => document.querySelector(
      '[data-osc="studio.inspector.start"]').value);
    await page.click('[data-osc="studio.library.item"][data-type="filter"]');
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('playground'));
    const chips2 = await H.settle(() => page.evaluate(() => [...document.querySelectorAll(
      '[data-osc="studio.compact.node"]')].map((b) => b.textContent)),
    (c) => c.length > compact.chips.length, 'compact-sync: the added Filter reaches Compact');
    // Selecting a chip in Compact selects it in the shared store.
    await page.click('[data-osc="studio.compact.node"][data-node-id="lfo-1"]');
    const sel = await H.sel(page);
    const same = await page.evaluate(() => window.OSCILLA.studio.store.current()
      === window.__studioStore);
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('studio'));
    return { ...H.verdict({
      storeBefore, compactShown: compact.visible,
      compactPath: compact.chips.join() === 'OSCILLATOR 1,ENVELOPE 1,FILTER 1,MASTER,LFO 1,SPECTRUM 1'
        || compact.chips.length === 6,
      compactClips: compact.clips.join() === 'Tone,Sweep',
      clipMoved: clip.start === 1.1, fullShowsIt: inspStart === '1.1',
      filterInCompact: chips2.length === 7 && chips2.includes('FILTER 2'),
      sharedSelection: sel.nodes.length === 1 && sel.nodes[0] === 'lfo-1',
      oneStore: same,
    }), compact, clip, inspStart, chips2 };
  });

  def('compact-cables', async ({ page }) => {
    // G004: the compact Studio's cables end at their ports and wear the full graph's edge
    // style. In Subtractive Synth the Envelope's AUDIO cable (edge-2) and the LFO's CONTROL
    // cable into the cutoff (edge-4) both enter the Filter chip, at different points.
    const read = () => page.evaluate(() => {
      const host = document.querySelector('[data-osc="studio.compact"]');
      const end = (id) => {
        const p = host && host.querySelector(`path.osc-sc-link[data-edge-id="${id}"]`);
        const n = p ? (p.getAttribute('d') || '').match(/-?\d+(?:\.\d+)?/g) : null;
        if (!n || n.length < 2) return null;
        const cs = getComputedStyle(p);
        return { x: Number(n[n.length - 2]), y: Number(n[n.length - 1]),
          cls: p.getAttribute('class'), dash: cs.strokeDasharray, width: cs.strokeWidth };
      };
      const chip = host && host.querySelector('[data-node-id="filter-1"]');
      return { audio: end('edge-2'), control: end('edge-4'), filter: chip ? { x: chip.offsetLeft,
        y: chip.offsetTop, h: chip.offsetHeight } : null };
    });
    const sizes = {};
    try {
      for (const [w, hh] of [[1536, 1024], [390, 844]]) {
        await page.setViewportSize({ width: w, height: hh });
        await H.fresh(page);
        const full = await page.evaluate(() => {
          const st = (id) => {
            const l = document.querySelector(
              `.osc-sg-edge[data-edge-id="${id}"] .osc-sg-edge-line`);
            return l ? getComputedStyle(l).strokeDasharray : null;
          };
          return { audio: st('edge-2'), control: st('edge-4') };
        });
        await page.evaluate(() => window.OSCILLA.app.setWorkspace('playground'));
        const ends = await until(async () => {
          const v = await read();
          return v.audio && v.control && v.filter
            && (v.audio.x !== v.control.x || v.audio.y !== v.control.y)
            ? v : null;
        }, { ms: 2000, what: 'compact cables drawn' });
        sizes[`${w}x${hh}`] = { ends, full };
      }
    } finally {
      await page.setViewportSize({ width: 1536, height: 1024 });
      await page.evaluate(() => window.OSCILLA.app.setWorkspace('studio'));
    }
    const ok = (k) => {
      const { ends: { audio, control, filter: f }, full } = sizes[k];
      const inside = (y) => y > f.y && y < f.y + f.h;
      return { [`${k} ends differ`]: audio.y !== control.y,
        [`${k} on the Filter's left edge`]: audio.x === f.x && control.x === f.x,
        [`${k} inside the Filter chip, cutoff below audio`]: inside(audio.y) && inside(control.y)
          && control.y > audio.y,
        [`${k} typed`]: /\bis-audio\b/.test(audio.cls) && /\bis-control\b/.test(control.cls),
        [`${k} one style`]: control.dash === full.control && audio.dash === full.audio
          && control.dash !== audio.dash && audio.width === '1.5px' };
    };
    return { ...H.verdict({ ...ok('1536x1024'), ...ok('390x844') }), sizes };
  });

  def('templates', async ({ page }) => {
    await H.fresh(page);
    await page.click('[data-osc="studio.templates"]');
    await page.waitForSelector('#osc-dlg-studio-templates[open]', { timeout: 10000 });
    const ids = await page.evaluate(() => [...document.querySelectorAll(
      '[data-osc="studio.template.open"]')].map((b) => b.dataset.template));
    const opened = {};
    for (const id of ids) {
      await page.evaluate((t) => window.OSCILLA.app.studioLoadTemplate(t), id);
      await H.frames(page);
      opened[id] = await page.evaluate(() => ({
        nodes: document.querySelectorAll('.osc-sg-node').length,
        model: window.OSCILLA.studio.model.graph.nodes.length,
        dirty: window.OSCILLA.studio.dirty, undo: window.OSCILLA.studio.store.canUndo() }));
    }
    await page.click('[data-osc="studio.templates"]');
    await page.click('[data-osc="studio.template.open"][data-template="measurement-sweep"]');
    await H.frames(page);
    const mic = await page.evaluate(() => {
      const n = document.querySelector('.osc-sg-node[data-node-id="mic-1"]');
      return { error: n.classList.contains('is-error'), flag: (n.querySelector(
        '[data-osc="studio.graph.flag"]') || {}).textContent, title: n.getAttribute('title') };
    });
    const closed = await page.evaluate(() => !document.querySelector(
      '#osc-dlg-studio-templates[open]'));
    // The library's templates in library order, read from the registry (#287 adds the Demo song, V617 First Patch).
    const { STUDIO_TEMPLATES } = await import(pathToFileURL(path.join(__dirname, '..', '..',
      'src', 'js', 'studio', 'templates', 'index.js')).href);
    const library = STUDIO_TEMPLATES.map((t) => t.id);
    return { ...H.verdict({
      library: ids.join() === library.join() && ids.includes('first-patch'),
      allRender: ids.every((id) => opened[id].nodes === opened[id].model && opened[id].nodes > 0
        && !opened[id].dirty && !opened[id].undo),
      micDegraded: mic.error && mic.flag === 'Unavailable' && !!mic.title, closed,
    }), ids, library, mic };
  });

  def('patches-files', async ({ page }) => {
    await H.fresh(page);
    await H.recordLive(page);
    // Save locally, list it in Open.
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_MOVE',
      nodeId: 'osc-1', position: { x: 48, y: 160 } }));
    const dirty0 = await page.evaluate(() => window.OSCILLA.studio.dirty);
    await page.click('[data-osc="studio.save"]');
    await H.until(() => page.evaluate(() => window.OSCILLA.studio.dirty), (d) => d === false, 3000);
    await page.click('[data-osc="studio.open"]');
    await page.waitForSelector('#osc-dlg-studio-library[open] [data-osc="studio.saved.open"]',
      { timeout: 10000 });
    const saved = await page.evaluate(() => [...document.querySelectorAll('.osc-sp-row')]
      .map((r) => `${r.dataset.kind}:${r.dataset.id}`));
    await page.click('[data-osc="studio.saved.close"]');
    // Export then import the file: same semantics.
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.click('[data-osc="studio.export"]')]);
    const fileName = download.suggestedFilename();
    const file = await download.path();
    const text = fs.readFileSync(file, 'utf8');
    const before = await page.evaluate(() => JSON.stringify(window.OSCILLA.studio.model.graph));
    await H.fresh(page, 'basic-tone');
    const imp = await page.evaluate((t) => window.OSCILLA.app.studioImportText(t), text);
    const after = await page.evaluate(() => JSON.stringify(window.OSCILLA.studio.model.graph));
    // Save a selection as a patch, insert it (undoable).
    await H.fresh(page);
    await page.click(H.nodeTitle('osc-1'));
    await page.click(H.nodeTitle('env-1'), { modifiers: ['Shift'] });
    await page.click('[data-osc="studio.inspector.savePatch"]');
    await page.waitForSelector('#osc-dlg-studio-patch[open]', { timeout: 10000 });
    await page.fill('[data-osc="studio.patch.name"]', 'Voice');
    await page.click('[data-osc="studio.patch.save"]');
    await H.until(() => page.evaluate(() => !document.querySelector('#osc-dlg-studio-patch[open]')),
      (x) => x, 3000);
    const n0 = (await H.model(page)).nodes.length;
    await page.click('[data-osc="studio.open"]');
    await page.waitForSelector('#osc-dlg-studio-library[open] [data-osc="studio.saved.insert"]',
      { timeout: 10000 });
    await page.click('[data-osc="studio.saved.insert"]');
    const n1 = (await H.settle(() => H.model(page), (m) => m.nodes.length > n0,
      'patches-files: Insert adds the patch')).nodes.length;
    await page.evaluate(() => window.OSCILLA.app.studioUndo());
    const n2 = (await H.model(page)).nodes.length;
    // Untrusted files are refused before anything changes. The document is compared without
    // its view: the refusal's alert shortens the graph viewport, and a view still in fit mode
    // fits it again (K170; presentation only, outside studioHash and history).
    // The view itself is asserted by v31-studio-graph view-zoom (K170).
    const doc = () => page.evaluate(() => JSON.stringify({ ...window.OSCILLA.studio.model,
      view: null }));
    const m0 = await doc();
    const hostile = JSON.parse(text);
    hostile.graph.nodes[0].metadata.name = '<img src=x onerror=alert(1)>';
    hostile.graph.edges.push({ id: 'edge-99', from: { node: 'env-1', port: 'audio' },
      to: { node: 'osc-1', port: 'frequency' }, props: { muted: false } });
    const typed = JSON.parse(text);
    typed.graph.nodes[0].type = 'eval';
    const bad = [];
    for (const t of ['{ not json', '{"kind":"oscilla-studio","schemaVersion":1,"__proto__":{"x":1}}',
      JSON.stringify(hostile), JSON.stringify(typed)]) {
      bad.push(await page.evaluate((x) => window.OSCILLA.app.studioImportText(x).ok, t));
      await H.frames(page);
    }
    const m1 = await doc();
    const live = await H.live(page);
    return { ...H.verdict({
      dirtyAfterEdit: dirty0 === true,
      savedListed: saved.some((x) => x.startsWith('project:project-subtractive-synth')),
      fileName: fileName === 'subtractive-synth.oscilla-studio.json',
      roundTrip: imp && imp.ok && after === before,
      patchInserted: n1 === n0 + 2, patchUndo: n2 === n0,
      refused: bad.every((ok) => ok === false) && m0 === m1,
      refusedAnnounced: live.filter((t) => t.startsWith('Not imported')).length === 4,
      noInjection: await page.evaluate(() => !document.querySelector('.osc-studio img')),
    }), saved, fileName, live: live.slice(-4) };
  });

  def('mobile-tap-connect', async ({ browser, baseUrl }) => {
    const { ctx, page, errors } = await H.touchPage(browser, baseUrl,
      { width: 375, height: 812 });
    try {
      await H.fresh(page);
      const id = await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_ADD',
        nodeType: 'scope', position: { x: 240, y: 340 } }).created.nodes[0]);
      // On a coarse pointer a fit keeps ports >= 24 px (V431 U9), so the whole graph no longer
      // fits a 375 px canvas: frame the two nodes this gesture joins, as a user would (F), with
      // the canvas scrolled into the window.
      await page.evaluate((nid) => {
        const s = window.OSCILLA.studio;
        s.store.dispatch({ type: 'SELECTION_CHANGE', selection: { nodes: ['env-1', nid] } });
        s.editor.frameSelection();
        s.store.dispatch({ type: 'SELECTION_CHANGE', selection: {} });
        document.querySelector('.osc-sg-viewport').scrollIntoView({ block: 'center' });
      }, id);
      await H.frames(page);
      const tabs = await page.evaluate(() => [...document.querySelectorAll(
        '[data-osc="studio.subview"]')].map((t) => t.getBoundingClientRect().height));
      const a = await H.center(page, H.port('env-1', 'out', 'audio'));
      await page.touchscreen.tap(a.x, a.y);
      const mode = await H.settle(() => page.evaluate(() => ({
        on: window.OSCILLA.studio.editor.inSelectionMode(),
        banner: document.querySelector('[data-osc="studio.graph.banner"]').textContent,
        compat: document.querySelectorAll('.osc-sg-port.is-compatible').length })),
      (v) => v.on && v.compat > 0, 'mobile-tap-connect: the tap starts a connection');
      const b = await H.center(page, H.port(id, 'in', 'audio'));
      await page.touchscreen.tap(b.x, b.y);
      const m = await H.settle(() => H.model(page), (x) => x.edges.some((e) => e.to.node === id),
        'mobile-tap-connect: the second tap connects');
      const edge = m.edges.find((e) => e.to.node === id);
      // Subviews: Inspector replaces the graph.
      await page.tap('[data-osc="studio.subview"][data-value="inspector"]');
      const vis = await H.settle(() => page.evaluate(() => ({
        graph: document.querySelector('.osc-st-graph').getBoundingClientRect().height,
        insp: document.querySelector('.osc-st-inspector').getBoundingClientRect().height,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        small: [...document.querySelectorAll('.osc-st-bar button')].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.width < 43.5 || r.height < 43.5);
        }).map((el) => el.dataset.osc),
      })), (v) => v.graph === 0 && v.insp > 0, 'mobile-tap-connect: the Inspector subview');
      await page.screenshot({ path: path.join(OUT, `${baseUrl.startsWith('http') ? 'http-' : ''}`
        + `${page.context().browser().browserType().name()}-phone-inspector.png`) });
      await page.tap('[data-osc="studio.subview"][data-value="graph"]');
      const subviews = await studioSubviews();
      return { ...H.verdict({
        tabs: tabs.length === subviews.length && tabs.every((hgt) => hgt >= 43.5),
        tapMode: mode.on && /^Connecting from Envelope 1 \/ Audio/.test(mode.banner)
          && mode.compat > 0,
        connected: !!edge && edge.from.node === 'env-1',
        subview: vis.graph === 0 && vis.insp > 0, noOverflow: !vis.overflow,
        touchTargets: vis.small.length === 0, noErrors: errors.length === 0,
      }), mode, vis, errors };
    } finally {
      await ctx.close();
    }
  });

  def('light-theme', async ({ page }) => {
    await H.fresh(page);
    await page.evaluate(() => { if (window.OSCILLA.app.theme !== 'light') window.OSCILLA.app.toggleTheme(); });
    // The controls' 0.12 s colour transitions: wait until the light theme is applied and no
    // finite animation (a transition; a looping animation never ends) is still running.
    await until(() => page.evaluate(() => window.OSCILLA.app.theme === 'light'
      && document.getAnimations().every((a) => a.playState !== 'running'
        || a.effect.getComputedTiming().endTime === Infinity)),
    { ms: 5000, what: 'light-theme: the theme applied and its colour transitions finished' });
    const c = await page.evaluate(() => {
      const parse = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => {
        const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const node = document.querySelector('.osc-sg-node');
      const bg = parse(getComputedStyle(node).backgroundColor);
      const title = parse(getComputedStyle(node.querySelector('.osc-sg-title')).color);
      const port = parse(getComputedStyle(node.querySelector('.osc-sg-plabel')).color);
      const vpBg = parse(getComputedStyle(document.querySelector('.osc-sg-viewport')).backgroundColor);
      const line = parse(getComputedStyle(document.querySelector('.osc-sg-edge-line')).stroke);
      return { title: ratio(title, bg), port: ratio(port, bg), cable: ratio(line, vpBg) };
    });
    await page.screenshot({ path: path.join(OUT, `${page.context().browser().browserType().name()}`
      + '-desktop-light.png') });
    await page.evaluate(() => { if (window.OSCILLA.app.theme !== 'dark') window.OSCILLA.app.toggleTheme(); });
    return { ...H.verdict({ title: c.title >= 7, port: c.port >= 4.5, cable: c.cable >= 3 }), c };
  });

  // V272 C6 (§272 review, WCAG 1.4.3): the node's small labels (the category, 9 px, and the
  // label of a control input, 9.5 px) keep 4.5:1 on the node surface in the dark theme too, as
  // light-theme already holds for the light one. Read once two readings agree (the controls'
  // colour transitions have ended).
  def('dark-theme', async ({ page }) => {
    await H.fresh(page);
    await page.evaluate(() => {
      if (window.OSCILLA.app.theme !== 'dark') window.OSCILLA.app.toggleTheme();
    });
    const measure = () => page.evaluate(() => {
      const parse = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => {
        const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92
          : ((x + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (el) => {
        const node = el.closest('.osc-sg-node');
        const [x, y] = [lum(parse(getComputedStyle(el).color)),
          lum(parse(getComputedStyle(node).backgroundColor))].sort((p, q) => q - p);
        return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
      };
      const min = (sel) => Math.min(...[...document.querySelectorAll(sel)].map(ratio));
      return { theme: window.OSCILLA.app.theme, cat: min('.osc-sg-cat'),
        param: min('.osc-sg-port.is-param .osc-sg-plabel'), port: min('.osc-sg-plabel') };
    });
    let last = null;
    const c = await until(async () => {
      const next = await measure();
      const same = last && JSON.stringify(next) === JSON.stringify(last);
      last = next;
      return same ? next : null;
    }, { ms: 5000, what: 'dark-theme: two equal contrast readings' }).catch(() => last);
    return { ...H.verdict({ dark: c.theme === 'dark', cat: c.cat >= 4.5, param: c.param >= 4.5,
      port: c.port >= 4.5 }), c };
  });

  def('screenshots', async ({ page, browserName }) => {
    await H.fresh(page);
    await page.click(H.nodeTitle('filter-1'));
    await page.mouse.move(2, 2);
    await page.screenshot({ path: path.join(OUT, `${browserName}-desktop.png`) });
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('playground'));
    await H.settle(() => page.evaluate(() => document.querySelector('[data-osc="studio.compact"]')
      .getBoundingClientRect().height > 0), (x) => x, 'screenshots: the compact Studio is drawn');
    await page.evaluate(() => document.querySelector('[data-osc="studio.compact"]')
      .scrollIntoView({ block: 'end' }));
    await page.screenshot({ path: path.join(OUT, `${browserName}-compact.png`) });
    await page.evaluate(() => window.OSCILLA.app.setWorkspace('studio'));
    return { ok: true };
  });

  def('review-open-ui', async ({ page }) => {
    // V431 review #26-#28 (U10-U12): the empty graph says how to begin; Play keeps its name and
    // carries its state in aria-pressed alone (toolbar and compact widget); the subview tabs
    // control tab panels.
    await H.fresh(page);
    const hint = () => page.evaluate(() => {
      const el = document.querySelector('[data-osc="studio.graph.empty"]');
      if (!el) return { shown: false, text: null };
      const r = el.getBoundingClientRect();
      return { shown: r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none',
        text: el.textContent };
    });
    const withNodes = await hint();
    await page.evaluate(() => {
      const s = window.OSCILLA.studio.store;
      s.dispatch({ type: 'NODE_REMOVE', nodeIds: s.getModel().graph.nodes.map((n) => n.id) });
    });
    await H.frames(page, 2);
    const empty = await hint();
    await page.evaluate(() => window.OSCILLA.studio.store.undo());
    await H.frames(page, 2);
    const restored = await hint();
    await H.fresh(page);
    const play = () => page.evaluate(() => ['studio.play', 'studio.compact.play'].map((k) => {
      const b = document.querySelector(`[data-osc="${k}"]`);
      return b ? { label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed') }
        : null;
    }));
    const idle = await play();
    await page.click('[data-osc="studio.play"]');
    await H.until(() => H.counts(page), (c) => c.playing, 3000);
    await H.frames(page, 2);
    const playing = await play();
    await page.click('[data-osc="studio.stop"]');
    await H.until(() => H.counts(page), (c) => !c.playing && c.engineNodes === 0, 3000);
    const tabs = await page.evaluate(() => [...document.querySelectorAll(
      '[data-osc="studio.subview"]')].map((t) => {
      const panel = document.getElementById(t.getAttribute('aria-controls'));
      return { id: t.id, role: panel ? panel.getAttribute('role') : null };
    }));
    const named = (list, pressed) => list.every((b) => b && b.label === 'Play the Studio'
      && b.pressed === pressed);
    const subviews = await studioSubviews();
    return { ...H.verdict({
      emptyHint: !withNodes.shown && empty.shown && /Empty graph/.test(empty.text || '')
        && /First Patch/.test(empty.text || '')
        && !restored.shown,
      playName: named(idle, 'false') && named(playing, 'true'),
      tabPanels: tabs.length === subviews.length
        && tabs.every((t) => t.id && t.role === 'tabpanel'),
    }), withNodes, empty, restored, idle, playing, tabs };
  });

  def('phone-port-targets', async ({ browser, baseUrl }) => {
    // V431 U9 (#21) and U10 (#26) at 390 x 844 touch: Frame all keeps every port target at
    // least 24 px tall on a coarse pointer; the empty-graph hint shows on the phone too.
    const { ctx, page, errors } = await H.touchPage(browser, baseUrl,
      { width: 390, height: 844 });
    try {
      await H.fresh(page);
      const ports = await page.evaluate(() => ({
        coarse: window.matchMedia('(pointer: coarse)').matches,
        zoom: window.OSCILLA.studio.model.view.graph.zoom,
        heights: [...document.querySelectorAll('.osc-sg-port')]
          .map((p) => p.getBoundingClientRect().height),
      }));
      await page.evaluate(() => {
        const s = window.OSCILLA.studio.store;
        s.dispatch({ type: 'NODE_REMOVE', nodeIds: s.getModel().graph.nodes.map((n) => n.id) });
      });
      await H.frames(page, 2);
      const hint = await page.evaluate(() => {
        const el = document.querySelector('[data-osc="studio.graph.empty"]');
        const r = el ? el.getBoundingClientRect() : null;
        return r ? { w: r.width, h: r.height, right: r.right, vw: window.innerWidth } : null;
      });
      const minH = Math.min(...ports.heights);
      return { ...H.verdict({
        coarse: ports.coarse,
        portTargets: ports.heights.length > 0 && minH >= 23.5,
        emptyHint: !!hint && hint.w > 0 && hint.h > 0 && hint.right <= hint.vw,
        noErrors: errors.length === 0,
      }), zoom: ports.zoom, minH, ports: ports.heights.length, hint, errors };
    } finally {
      await ctx.close();
    }
  });

  def('view-zoom', async ({ browser, baseUrl }) => {
    // K170 at 1536 x 1024 and 390 x 844 (touch), on a fresh page: the model's graph zoom is the
    // zoom the editor applies (--osc-sg-z on its world element) on every frame from the Studio's
    // first, with the keys not docked and docked (armed: the Studio shows the keys only then,
    // M086; it opens armed, the owner's answer Q105 "armed everywhere", so the check toggles
    // away from the state it finds and back); a template opened while the keys are docked stays
    // fitted; while the view is fitted, Arm, Disarm and a window resize fit it again (Frame All
    // then changes nothing), and after a Zoom in neither changes it.
    const WHAT = 'view-zoom';
    const results = {};
    for (const [w, hh, touch] of [[1536, 1024, false], [390, 844, true]]) {
      const key = `${w}x${hh}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: hh }, hasTouch: touch,
        isMobile: false });
      try {
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(baseUrl);
        await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
        // In the page: every animation frame compares the applied zoom with the model's, and
        // an observer created after the editor's (so called after it) records the viewport's
        // sizes as the editor saw them.
        await page.evaluate(() => {
          const a = window.OSCILLA.app;
          a.alerts = [];
          if (!a.safetyCollapsed) a.collapseSafety();
          const rec = { frames: 0, bad: [], on: true, sizes: [] };
          window.__k170 = rec;
          const tick = () => {
            const s = window.OSCILLA.studio;
            const el = document.querySelector('[data-osc="studio.graph.viewport"] .osc-sg-world');
            const z = el ? el.style.getPropertyValue('--osc-sg-z') : '';
            if (rec.on && z !== '' && s && s.model) {
              rec.frames++;
              if (Number(z) !== s.model.view.graph.zoom && rec.bad.length < 5) {
                rec.bad.push({ z: Number(z), model: s.model.view.graph.zoom });
              }
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          a.setWorkspace('studio');
        });
        const read = () => page.evaluate(() => {
          const vp = document.querySelector('[data-osc="studio.graph.viewport"]');
          const el = vp && vp.querySelector('.osc-sg-world');
          const s = window.OSCILLA.studio;
          const rec = window.__k170;
          if (vp && !rec.ro) {
            rec.ro = new ResizeObserver((es) => { for (const e of es) rec.sizes.push(e.target
              .clientHeight); });
            rec.ro.observe(vp);
          }
          return { z: el ? Number(el.style.getPropertyValue('--osc-sg-z')) : null,
            model: s && s.model ? s.model.view.graph.zoom : null,
            fitted: !!(s && s.editor && s.editor.fitted && s.editor.fitted()),
            h: vp ? vp.clientHeight : 0, seen: rec.sizes[rec.sizes.length - 1],
            dock: getComputedStyle(document.documentElement).getPropertyValue('--osc-dock-h')
              .trim(),
            // U134: the status bar's one switch of the letter keys (aria-checked).
            armed: document.querySelector('[data-osc="keyboard.arm"]')
              .getAttribute('aria-checked') === 'true',
            frames: rec.frames, bad: rec.bad.slice() };
        });
        const agree = (v) => v.z !== null && v.z === v.model;
        // Settled: the editor has seen the viewport's current size and the two zooms agree.
        const settled = async (label, extra = () => true) => until(async () => {
          const v = await read();
          return agree(v) && v.seen === v.h && extra(v) ? v : null;
        }, { ms: 5000, what: `${WHAT} ${key}: ${label}` });
        const frameAllKeeps = async (label) => {
          const before = await read();
          await page.evaluate(() => window.OSCILLA.studio.editor.frameAll());
          const after = await settled(`${label}: after Frame All`);
          return after.z === before.z;
        };
        const toggleArm = async (label) => {
          const v0 = await read();
          // U134: the switch stands in the status bar; on a phone it waits in its Akce menu,
          // opened for the press and closed again if the press left it open.
          const sw = page.locator('[data-osc="keyboard.arm"]');
          const menu = '[data-osc="status.actionsMenu"]';
          const inMenu = !(await sw.isVisible());
          if (inMenu) await page.click(menu);
          await sw.click();
          if (inMenu && await sw.isVisible()) await page.click(menu);
          return settled(label, (v) => v.armed !== v0.armed && v.dock !== v0.dock);
        };
        const r = {};
        const load = await settled('model zoom == applied zoom after load', (v) => v.z !== 1);
        r.load = load;
        // The state the Studio opens in decides which toggle docks the keys (Q114: on there).
        const startDocked = load.armed;
        // A template opened while the keys are docked: fitted, the two zooms agree throughout.
        const dockedLoad = async () => {
          await page.evaluate(() => window.OSCILLA.app.studioLoadTemplate('subtractive-synth'));
          return settled('model zoom == applied zoom after a load with keys docked');
        };
        // Opened docked, the template loads before the first toggle (the keys are docked then);
        // the first toggle is judged against the state right before it, on the same template.
        if (startDocked) r.armedLoad = await dockedLoad();
        const before = startDocked ? r.armedLoad : load;
        const armed = await toggleArm(startDocked ? 'disarmed (keys gone), fitted'
          : 'armed (keys docked), fitted');
        r.armed = armed;
        r.armedRefit = await frameAllKeeps('first toggle');
        if (!startDocked) r.armedLoad = await dockedLoad();
        const disarmed = await toggleArm(startDocked ? 'armed again (keys docked), fitted'
          : 'disarmed, fitted');
        r.disarmed = disarmed;
        r.disarmedRefit = await frameAllKeeps('second toggle');
        if (!touch) {
          await page.setViewportSize({ width: 1280, height: 900 });
          r.resized = await settled('resized, fitted', (v) => v.h !== disarmed.h);
          r.resizedRefit = await frameAllKeeps('resized');
          await page.setViewportSize({ width: w, height: hh });
          await settled('resized back', (v) => v.h === disarmed.h);
        }
        const fit = await read();
        r.recorder = { frames: fit.frames, bad: fit.bad };
        await page.evaluate(() => { window.__k170.on = false; });
        // A user's zoom: Zoom in, committed (VIEW_COMMIT_MS after the press).
        await page.click('[data-osc="studio.graph.zoomIn"]');
        const zoomed = await settled('Zoom in committed', (v) => v.z > fit.z && !v.fitted);
        const armed2 = await toggleArm('armed after Zoom in');
        const disarmed2 = await toggleArm('disarmed after Zoom in');
        r.user = { zoomed: zoomed.z, armed: armed2.z, disarmed: disarmed2.z };
        const vpChanged = armed.h !== before.h;
        // Docked keys take height at 1536 x 1024, so the docked state fits the graph smaller.
        const smaller = (docked, open) => docked.z < open.z;
        results[key] = { ...r, startDocked, vpChanged, errors, ok: {
          load: load.frames > 0 && load.fitted,
          everyFrame: fit.bad.length === 0 && fit.frames > 0,
          // The reference template's fit is limited by the viewport's height at 1536 x 1024,
          // so docked keys fit it smaller; on the phone the graph keeps its height.
          armedRefit: r.armedRefit && (touch || (vpChanged
            && (startDocked ? smaller(before, armed) : smaller(armed, before)))),
          armedLoad: r.armedLoad.fitted,
          disarmedRefit: r.disarmedRefit && (touch
            || (startDocked ? smaller(disarmed, armed) : smaller(armed, disarmed))),
          resizedRefit: touch || (r.resizedRefit && r.resized.z !== disarmed.z),
          userKept: armed2.z === zoomed.z && disarmed2.z === zoomed.z && armed2.model === zoomed.z
            && (touch || armed2.h !== zoomed.h),
          noErrors: errors.length === 0,
        } };
      } finally {
        await ctx.close();
      }
    }
    const conds = {};
    for (const [k, v] of Object.entries(results)) {
      for (const [c, ok] of Object.entries(v.ok)) conds[`${k} ${c}`] = ok;
    }
    return { ...H.verdict(conds), results };
  });

  def('no-console-errors', async ({ errors }) => ({ ok: errors.length === 0,
    errors: errors.slice(0, 8) }));
  return checks;
}

// ------------------------------------------------------------------------------ runner
async function runOne(browserName, origin, baseUrl) {
  const browser = await playwright[browserName].launch(LAUNCH[browserName]);
  const context = await browser.newContext({ viewport: { width: 1536, height: 1024 },
    acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const results = {};
  await page.goto(baseUrl, { waitUntil: 'load' });
  await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
  await page.mouse.click(5, 300); // a user gesture so the audio context may start
  await page.evaluate(() => { const a = window.OSCILLA.app; a.alerts = [];
    if (!a.safetyCollapsed) a.collapseSafety(); });
  for (const { name, fn } of defineChecks()) {
    if (ONLY && !ONLY.has(name) && name !== 'no-console-errors') continue;
    if (origin === 'http' && !HTTP_CHECKS.has(name)) continue;
    const t0 = Date.now();
    try {
      const v = await Promise.race([
        fn({ page, context, browser, errors, browserName, origin, baseUrl }),
        sleep(60000).then(() => ({ ok: false, detail: 'timeout 60 s' })),
      ]);
      results[name] = { ...v, ms: Date.now() - t0 };
    } catch (e) {
      results[name] = { ok: false, detail: String(e.message || e).split('\n')[0],
        ms: Date.now() - t0 };
    }
    try {
      await page.mouse.up();
      await page.evaluate(() => {
        for (const d of document.querySelectorAll('dialog[open]')) d.close();
        window.OSCILLA.app.alerts = [];
      });
    } catch { /* page gone */ }
  }
  await browser.close();
  return results;
}

(async () => {
  await RUN.ready();
  if (!fs.existsSync(DIST)) {
    console.error(`missing ${DIST}: run npm run build`);
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const server = ORIGINS.includes('http') ? await serveDist(DIST, { prefix: 'oscilla-studio-' }) : null;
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
        console.log(`${bad.length ? 'FAIL' : 'PASS'} ${key}/v31-studio-graph: ${names.length
          - bad.length}/${names.length} checks (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
        for (const n of bad) {
          const why = res[n].failed ? `failed [${res[n].failed.join(', ')}] ` : '';
          console.log(`   x ${n}: ${why}${JSON.stringify(res[n]).slice(0, 900)}`);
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
