#!/usr/bin/env node
// suite-pace: shared (links and workspaces; no audio judged)
// OSCILLA cross-links and honest link labels (U010; UX link audit 2026-10-29, links.md) on the
// built dist/index.html in chromium, firefox and webkit, from file:// and from the Pages sub-path
// (http://127.0.0.1:<port>/oscilla/), every check on both.
//
//   node tests/browser/cross-links.cjs [--dist dist/index.html]
//        [--browsers chromium,firefox,webkit] [--origins file,http] [--only a,b]
//
// Every link is checked as a round trip: it is activated by pointer, by keyboard (Enter on the
// focused control) and by touch (a tap), it opens its workspace with the state it names, focus
// lands on that workspace's heading (never on <body>), Back returns to where it was followed
// from and Forward opens it again. Checks (asserted):
//   labels          (B6, B7, B8) the skip link says "Skip to main content: Playground" (H004
//                   names the workspace shown); the "?" button is
//                   named "Keyboard shortcuts" and opens that dialog; the logo keeps the
//                   product's name, its description says "Otevřít Playground" (H004, U120),
//                   and it goes to the Playground from another workspace, Back returns
//   filter-toggle   (B1) the Filter Lab ⤢ button is not shown on the lighter Playground (#278);
//                   in Filter Lab, opened through the navigation, it is named "Back to the
//                   Playground" and returns to the Playground; Back reopens Filter Lab
//   measure-to-experiments  (B2) Measure's "Open Experiments" opens Experiments with focus on
//                   the Experiments heading; Back returns to Measure
//   empty-states    (B12, P1) with nothing stored, Experiments' empty lists lead to Measure
//                   ("Open Measure", "Set up a measurement in Measure"), the empty Findings list
//                   moves focus to the Saved experiments list (no history entry), and the empty
//                   Presets history leads to the Playground
//   lab-studio      (P3) Filter Lab, Synthesis (two), the Sequencer and Measure each link to the
//                   shipped Studio template that does their job; the link is hidden on the
//                   Playground grid; Studio opens with that template and its Back button names
//                   and returns to the lab (P8)
//   seq-pattern     (P4) the Sequencer's "Otevřít tuto sekvenci ve Studiu" opens a Studio document
//                   made from the Sequencer's own pattern (one clip per block, title
//                   "Sequencer pattern"), focus on the Studio heading, Back returns to the
//                   Sequencer and Forward reopens Studio; with unsaved Studio changes nothing
//                   is replaced, the Sequencer stays and the notice says why
//   studio-back     (P8, one-way link 1) Expand in the Sequencer's compact Studio, then the
//                   Studio's Back, returns to the Sequencer, named so, focus not on <body>
//   expand-focus    (P8 on #417 webkit) Expand's deferred focus does not take focus back
//                   from a control the user moved to before the next frame: Expand, then Back
//                   focused in the same task; two frames later Back still has focus (on the
//                   code before the fix the graph viewport took it and Enter went there)
//   learn-tool      (P5, one-way link 2) a Learn topic's "Open <tool>" opens the tool; its
//                   notice carries "Zpět na lekci: <topic>", which returns to Learn with
//                   the topic current; a topic without a tool has no link; A1: the topics the
//                   page audit found unlinked (Nyquist, AM, Logarithmic perception, Ultrasound)
//                   link to theirs
//   synth-links     (A1) Filter Lab, Synthesis, the Sequencer and Presets each show their Synth
//                   link (ui/counterparts.js labels, read at start; the Sequencer's is Czech,
//                   G013), hidden on the Playground grid;
//                   it opens the Synth with focus on its heading, Back returns, Forward reopens
//   lab-menus       (G013) the Sequencer's and Filter Lab's "Otevřít v…" buttons open their
//                   menus by pointer, keyboard and touch (expanded, items shown, the first
//                   focused, ArrowDown moves on, Escape closes back onto the button); at 390 px
//                   the Sequencer row is one line, 44 px targets under a coarse pointer
//   about-workspaces (A1) every entry of About's workspace list but About's own is a link that
//                   opens its workspace (WORKSPACES, read at start) with focus on its heading;
//                   Back returns to About
//   preset-load     (A1) Load in Presets stays in Presets and its notice says Space (under a
//                   coarse pointer, "Open the Playground to play it"), never "Press TRIGGER"; the
//                   notice's "Open the Playground" opens the Playground
//                   with focus on its heading, Back returns to Presets
//   learn-demo-back (one-way link 2) a Learn demo's notice carries the way back to the lesson;
//                   left untouched it still closes on its own (the notices are in flow)
//   citations       (B10) every Bioacoustics citation link names its source, not the raw URL,
//                   says "(opens in a new tab)" in its accessible name, keeps rel=noopener and
//                   carries the URL as its title
//   no-console-errors
//
// Waits are condition polls through lib/wait.cjs with a named wall-clock deadline, ending on the
// predicate the next assertion judges (rule project.bounded-test-timing); the run goes through
// lib/suite.cjs (project.suite-harness).
'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const suite = require('./lib/suite.cjs');
const { serveDist } = require('./lib/serve.cjs');
const { until } = require('./lib/wait.cjs');
const { untilState, describeState } = require('./lib/last-state.cjs');
const { openWorkspace } = require('./lib/navigate.cjs');

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.resolve(arg('dist', path.join(ROOT, 'dist', 'index.html')));
const RUN = suite.open({ name: 'cross-links', browsers: arg('browsers'),
  origins: arg('origins'), defaultOrigins: ['file', 'http'] });
const playwright = RUN.playwright;
const ONLY = arg('only', '') ? new Set(arg('only', '').split(',')) : null;
const want = (name) => !ONLY || ONLY.has(name);

const READY_MS = 30000;
const NAV_MS = 10000;
// src/js/core/instrument.js ACTION_NOTICE_MS: a notice with a link closes on its own after it.
const ACTION_NOTICE_MS = 15000;
const INPUTS = ['pointer', 'keyboard', 'touch'];

// [data-osc, the workspace that shows it, Studio template id, template title, Back label, the
// link's text when it is not "Otevřít šablonu <title> ve Studiu" (U118: one fallback)]
const LAB_STUDIO = [
  ['filter.toStudio', 'filter', 'filter-automation', 'Filter Automation', 'Zpět na Filtry'],
  ['envelope.toStudio', 'synthesis', 'subtractive-synth', 'Subtractive Synth',
    'Zpět na Syntézu'],
  ['dual.toStudio', 'synthesis', 'stereo-beat', 'Stereo Beat', 'Zpět na Syntézu'],
  ['seq.toStudioTemplate', 'sequencer', 'sweep-sequence', 'Sweep Sequence',
    'Zpět na Sekvencer'],
  ['measure.toStudio', 'measure', 'measurement-sweep', 'Measurement Sweep', 'Zpět na Měření'],
];

// Read from their sources at start (loadModel), so a list written here cannot go stale:
// ui/app.js WORKSPACES, and the counterparts written in a workspace's own panel.
const WORKSPACES = [];
const PANEL_COUNTERPARTS = [];
async function loadModel() {
  const src = (...p) => pathToFileURL(path.join(ROOT, 'src', 'js', ...p)).href;
  WORKSPACES.push(...(await import(src('ui', 'app.js'))).WORKSPACES);
  const { COUNTERPARTS } = await import(src('ui', 'counterparts.js'));
  for (const c of COUNTERPARTS.filter((x) => x.osc)) {
    for (const from of c.from) {
      PANEL_COUNTERPARTS.push({ osc: c.osc[from], from, to: c.workspace,
        label: c.labels[from] });
    }
  }
}

let failures = 0;
let passes = 0;
function check(leg, name, ok, detail = '') {
  RUN.tally(leg);
  if (ok) passes += 1; else failures += 1;
  console.log(`  ${ok ? 'PASS' : 'FAIL'} [${leg}] ${name}${!ok && detail ? ` — ${detail}` : ''}`);
}

// ------------------------------------------------------------------------------ page helpers
// The last H.until of each page: the state that held, or the last one read at the deadline.
const LAST = new WeakMap();

const H = {
  async ready(page) {
    await page.waitForSelector('html[data-ready="true"]', { timeout: READY_MS });
    await until(() => page.evaluate(() => !!(window.OSCILLA.app && window.OSCILLA.app.studio
      && window.OSCILLA.app.studio.ready)), { ms: READY_MS, what: 'Studio ready' });
  },
  async open(context, base, hash = '') {
    const page = await context.newPage();
    await page.goto(hash ? `${base}#${hash}` : base, { waitUntil: 'load', timeout: READY_MS });
    await H.ready(page);
    return page;
  },
  /** Workspace, address, history length and where focus is (a heading of `w`, <body>, …). */
  state: (page, w = null) => page.evaluate((ws) => {
    const a = window.OSCILLA.app;
    const el = document.activeElement;
    const shown = (x) => !!x && x.getClientRects().length > 0;
    let headingOf = false;
    if (el && /^H[1-4]$/.test(el.tagName) && shown(el) && ws) {
      if (ws === 'playground') headingOf = el.matches('#osc-main > h1');
      else {
        const owner = el.closest('[data-osc-modes]');
        headingOf = !!owner && owner.dataset.oscModes.split(/\s+/).includes(ws);
      }
    }
    return { workspace: a.workspace, hash: location.hash, histLen: history.length,
      focusTag: el ? el.tagName : null, focusBody: !el || el === document.body,
      focusOsc: el && el.dataset ? el.dataset.osc || null : null, headingOf,
      studioTitle: a.studio ? a.studio.title : null, learnTopic: a.learnTopic };
  }, w),
  /**
   * Poll until `pred(state)` holds; the state, or null at the deadline. The last state read is
   * kept for H.seen(page), so a failure says what the page showed (C028).
   */
  async until(page, w, pred, what) {
    const r = await untilState(() => H.state(page, w), pred, { ms: NAV_MS, what });
    LAST.set(page, r);
    return r.state;
  },
  /** The last state the page's latest H.until read: workspace, hash and where focus is. */
  seen: (page) => describeState(LAST.get(page)),
  /** Arrive in `w` with focus on its heading (a link, Back / Forward). */
  arrived(page, w, what) {
    return H.until(page, w, (s) => s.workspace === w && s.headingOf, what);
  },
  async setWorkspace(page, w) {
    await page.evaluate((x) => window.OSCILLA.app.setWorkspace(x), w);
    return H.until(page, w, (s) => s.workspace === w, `setWorkspace(${w})`);
  },
  /** Press `selector` by pointer, keyboard (focus, then Enter) or touch (a tap). */
  async press(page, selector, input) {
    const el = page.locator(selector).first();
    await el.waitFor({ state: 'visible', timeout: NAV_MS });
    if (input === 'keyboard') {
      await el.focus({ timeout: NAV_MS });
      await page.keyboard.press('Enter');
    } else if (input === 'touch') {
      await el.tap({ timeout: NAV_MS });
    } else {
      await el.click({ timeout: NAV_MS });
    }
  },
  /**
   * A link inside its lab's closed "Otevřít v…" menu (G013): open the menu by the same input
   * first, until the link is shown and the menu has moved focus into itself. False when it is
   * in no closed menu. Opening a menu focuses its first item from Alpine's $nextTick, a task
   * after the items show (ui/app.js menuButton); a link focused inside that window loses
   * focus to the first item, and Enter activates the first item instead (E076, #656's P4).
   */
  async reveal(page, selector, input = 'pointer') {
    const el = page.locator(selector).first(); // Playwright selectors (:text-is) included
    if (!await el.count()) return false;
    const opener = await el.evaluate((x) => {
      const menu = x.closest('[role="menu"]');
      return menu && menu.hidden ? menu.getAttribute('aria-labelledby') : null;
    });
    if (!opener) return false;
    await H.press(page, `#${opener}`, input);
    await until(() => el.isVisible(), { ms: NAV_MS, what: `the menu holding ${selector} opens` });
    await until(() => el.evaluate((x) => x.closest('[role="menu"]')
      .contains(document.activeElement)), { ms: NAV_MS,
      what: `the menu holding ${selector} moved focus into itself` });
    return true;
  },
  /** Activate a control by pointer, keyboard (focus, then Enter) or touch (a tap). */
  async activate(page, selector, input) {
    await H.reveal(page, selector, input);
    const el = page.locator(selector).first();
    await el.waitFor({ state: 'visible', timeout: NAV_MS });
    if (input === 'keyboard') {
      await el.focus({ timeout: NAV_MS });
      await page.keyboard.press('Enter');
    } else if (input === 'touch') {
      await el.tap({ timeout: NAV_MS });
    } else {
      await el.click({ timeout: NAV_MS });
    }
  },
  /** Back or Forward, then the state once the workspace is `w` with focus on its heading. */
  async traverse(page, dir, w) {
    await page.evaluate((d) => (d === 'back' ? history.back() : history.forward()), dir);
    return H.arrived(page, w, `history.${dir}() opens ${w} and focuses its heading`);
  },
  name: (page, selector) => page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    return {
      label: el.getAttribute('aria-label'),
      title: el.getAttribute('title'),
      description: (document.getElementById(el.getAttribute('aria-describedby') || '')
        || { textContent: '' }).textContent.trim() || null,
      text: el.textContent.replace(/\s+/g, ' ').trim(),
      href: el.getAttribute('href'),
      shown: el.getClientRects().length > 0,
    };
  }, selector),
  /**
   * A link followed from `from` lands on `to` (state `ok(s)`), focus on its heading; Back
   * returns to `from`, Forward to `to` again. Problems are pushed to `wrong`.
   */
  async roundTrip(page, { label, from, to, selector, input, ok = () => true, backTo = from },
    wrong) {
    const at = await H.setWorkspace(page, from);
    if (!at) {
      wrong.push(`${label} (${input}): could not open ${from}; ${H.seen(page)}`);
      return null;
    }
    await H.activate(page, selector, input);
    const s = await H.until(page, to, (x) => x.workspace === to && x.headingOf && ok(x),
      `${label} (${input}) opens ${to}`);
    if (!s) {
      const now = await H.state(page, to);
      wrong.push(`${label} (${input}): ${JSON.stringify(now)}`);
      return null;
    }
    const back = await H.traverse(page, 'back', backTo);
    if (!back) {
      wrong.push(`${label} (${input}): Back did not return to ${backTo}; ${H.seen(page)}`);
    }
    const fwd = await H.traverse(page, 'forward', to);
    if (!fwd || !ok(fwd)) {
      wrong.push(`${label} (${input}): Forward did not reopen ${to}; ${H.seen(page)}`);
    }
    return s;
  },
};

// ------------------------------------------------------------------------------ one leg
async function runLeg(name, origin) {
  const leg = `${name}/${origin}`;
  const server = origin === 'http' ? await serveDist(DIST, { prefix: 'oscilla-xlinks-' }) : null;
  const base = server ? server.url : pathToFileURL(DIST).href;
  const browser = await playwright[name].launch();
  // hasTouch: the same page takes pointer clicks, keys and taps (a touch laptop).
  const context = await browser.newContext({ viewport: { width: 1536, height: 1024 },
    hasTouch: true });
  const errors = [];
  context.on('page', (p) => {
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  });
  console.log(`\n${leg} (${browser.version()})`);
  try {
    if (want('labels')) {
      const page = await H.open(context, base);
      const skip = await H.name(page, '.osc-skip');
      const help = await H.name(page, '[data-osc="header.help"]');
      const brand = await H.name(page, '[data-osc="header.brand"]');
      check(leg, 'the skip link, the "?" button and the logo say what they do',
        skip && skip.text === 'Přeskočit na hlavní obsah: Playground'
        && help && help.label === 'Klávesové zkratky' && help.title === 'Klávesové zkratky'
        && brand && brand.href === '#m=playground' && /OSCILLA/.test(brand.label)
        && brand.title === null && brand.description === 'Otevřít Playground',
        JSON.stringify({ skip, help, brand }));
      const wrong = [];
      for (const input of INPUTS) {
        await H.roundTrip(page, { label: 'logo', from: 'measure', to: 'playground',
          selector: '[data-osc="header.brand"]', input }, wrong);
      }
      check(leg, 'the logo goes home and Back returns (pointer, keyboard, touch)',
        !wrong.length, wrong.join(' | '));
      const opened = [];
      for (const input of INPUTS) {
        await H.activate(page, '[data-osc="header.help"]', input);
        const dlg = await until(() => page.evaluate(() => {
          const d = document.querySelector('dialog[open]');
          return d ? d.getAttribute('aria-labelledby') && document.getElementById(
            d.getAttribute('aria-labelledby')).textContent.trim() : null;
        }), { ms: NAV_MS, what: `"?" (${input}) opens a dialog` }).catch(() => null);
        opened.push(dlg);
        await page.keyboard.press('Escape');
        await until(() => page.evaluate(() => !document.querySelector('dialog[open]')),
          { ms: NAV_MS, what: 'the shortcuts dialog closes on Escape' });
      }
      check(leg, 'the "Klávesové zkratky" button opens the keyboard shortcuts dialog',
        opened.every((t) => t && /^Klávesové zkratky$/.test(t)), JSON.stringify(opened));
      await page.close();
    }

    if (want('filter-toggle')) {
      // The lighter Playground (#278) shows the Filter Lab panel in its own workspace only, so
      // the ⤢ button is followed from there, where it is named "Back to the Playground"; the
      // leg opens Filter Lab through the navigation, as a user does (lib/navigate.cjs).
      const page = await H.open(context, base);
      const wrong = [];
      const sel = '#osc-filter-fullscreen';
      const onGrid = await H.name(page, sel);
      if (!onGrid || onGrid.shown) wrong.push(`Playground shows ⤢: ${JSON.stringify(onGrid)}`);
      for (const input of INPUTS) {
        await openWorkspace(page, 'filter', 'cross-links');
        const there = await until(async () => {
          const n = await H.name(page, sel);
          return n && n.shown && n.label === 'Zpět na Playground' && n.title === n.label
            ? n : null;
        }, { ms: NAV_MS, what: 'the ⤢ button is named for the way back in Filter Lab' })
          .catch(() => null);
        if (!there) {
          wrong.push(`Filter Lab: ${JSON.stringify(await H.name(page, sel))}`);
          continue;
        }
        await H.activate(page, sel, input);
        const home = await H.until(page, 'playground', (s) => s.workspace === 'playground',
          `⤢ (${input}) in Filter Lab returns to the Playground`);
        if (!home) {
          wrong.push(`${input}: ⤢ in Filter Lab did not return to the Playground; `
            + H.seen(page));
          continue;
        }
        const back = await H.traverse(page, 'back', 'filter');
        if (!back) wrong.push(`${input}: Back did not return to Filter Lab; ${H.seen(page)}`);
        const fwd = await H.traverse(page, 'forward', 'playground');
        if (!fwd) wrong.push(`${input}: Forward did not reopen the Playground; ${H.seen(page)}`);
      }
      check(leg, 'the Filter Lab ⤢ button names where it goes and goes there (B1)',
        !wrong.length, wrong.join(' | '));
      await page.close();
    }

    if (want('measure-to-experiments')) {
      const page = await H.open(context, base);
      const wrong = [];
      const label = await H.name(page, '[data-osc="measure.toExperiments"]');
      if (!label || label.text !== 'Otevřít Experimenty') wrong.push(JSON.stringify(label));
      for (const input of INPUTS) {
        await H.roundTrip(page, { label: 'Otevřít Experimenty', from: 'measure', to: 'experiments',
          selector: '[data-osc="measure.toExperiments"]', input }, wrong);
      }
      check(leg, 'Measure\'s "Open Experiments" lands focus on the Experiments heading (B2)',
        !wrong.length, wrong.join(' | '));
      await page.close();
    }

    if (want('empty-states')) {
      // A fresh context: nothing stored, which is how every new user meets Experiments.
      const fresh = await browser.newContext({ viewport: { width: 1536, height: 1024 },
        hasTouch: true });
      fresh.on('page', (p) => {
        p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      });
      const page = await H.open(fresh, base, 'm=experiments');
      await until(() => page.evaluate(() => window.OSCILLA.app.exps.loaded),
        { ms: NAV_MS, what: 'the Experiments lists load' });
      const wrong = [];
      for (const [osc, input] of [['exp.toMeasure', 'pointer'], ['def.toMeasure', 'keyboard'],
        ['exp.toMeasure', 'touch']]) {
        await H.roundTrip(page, { label: osc, from: 'experiments', to: 'measure',
          selector: `[data-osc="${osc}"]`, input }, wrong);
      }
      // Findings, empty: the link moves focus to the Saved experiments list, in place.
      for (const input of INPUTS) {
        await H.setWorkspace(page, 'experiments');
        const before = await H.state(page, 'experiments');
        await H.activate(page, '[data-osc="fnd.toExperiments"]', input);
        const s = await until(() => page.evaluate(() => document.activeElement
          && document.activeElement.id), { ms: NAV_MS,
          what: `fnd.toExperiments (${input}) focuses the Saved experiments list` })
          .catch(() => null);
        const after = await H.state(page, 'experiments');
        if (s !== 'osc-exp-list') wrong.push(`fnd.toExperiments (${input}): focus on ${s}`);
        if (after.hash !== before.hash || after.histLen !== before.histLen
          || after.workspace !== 'experiments') {
          wrong.push(`fnd.toExperiments (${input}): ${JSON.stringify({ before, after })}`);
        }
      }
      // Presets ▸ History, nothing played in this page view (a fresh page).
      const presets = await H.open(fresh, base, 'm=presets');
      await presets.click('[data-osc="presets.tab"][data-value="history"]', { timeout: NAV_MS });
      for (const input of INPUTS) {
        await H.roundTrip(presets, { label: 'presets.toPlayground', from: 'presets',
          to: 'playground', selector: '[data-osc="presets.toPlayground"]', input }, wrong);
      }
      check(leg, 'the empty Experiments, Findings and Presets lists lead to the next step '
        + '(B12, P1)', !wrong.length, wrong.join(' | '));
      await presets.close();
      await page.close();
      await fresh.close();
    }

    if (want('lab-studio')) {
      const wrong = [];
      let i = 0;
      for (const [osc, from, template, title, backName, text] of LAB_STUDIO) {
        // One page per template: a later template link over an earlier one is the unsaved-work
        // case (links.md: the Templates dialog), which v31-studio-links.cjs owns.
        const page = await H.open(context, base);
        const input = INPUTS[i % INPUTS.length];
        i += 1;
        const sel = `[data-osc="${osc}"]`;
        if (from !== 'measure') {
          await H.setWorkspace(page, 'playground');
          const grid = await H.name(page, sel);
          if (grid && grid.shown) wrong.push(`${osc} is shown on the Playground grid`);
        }
        await H.setWorkspace(page, from);
        const link = await H.name(page, sel);
        if (!link || link.href !== `#m=studio&st=${template}`
          || link.text !== (text || `Otevřít šablonu ${title} ve Studiu`)) {
          wrong.push(`${osc}: ${JSON.stringify(link)}`);
        }
        const s = await H.roundTrip(page, { label: osc, from, to: 'studio', selector: sel, input,
          ok: (x) => x.studioTitle === title }, wrong);
        if (s) {
          const back = await until(async () => {
            const n = await H.name(page, '[data-osc="studio.back"]');
            return n && n.label === backName && n.title === backName ? n : null;
          }, { ms: NAV_MS, what: `Studio Back is named "${backName}"` }).catch(() => null);
          if (!back) {
            wrong.push(`${osc}: Studio Back ${JSON.stringify(await H.name(page,
              '[data-osc="studio.back"]'))}, not "${backName}"`);
          } else {
            await H.activate(page, '[data-osc="studio.back"]', input);
            const home = await H.until(page, from, (x) => x.workspace === from && !x.focusBody,
              `Studio Back (${input}) returns to ${from}`);
            if (!home) {
              wrong.push(`${osc}: Studio Back did not return to ${from}; ${H.seen(page)}`);
            }
          }
        }
        await page.close();
      }
      check(leg, `${LAB_STUDIO.length} labs open their Studio template, and Studio's Back `
        + 'returns to the lab (P3, P8)', !wrong.length, wrong.join(' | '));
    }

    if (want('seq-pattern')) {
      const wrong = [];
      const sel = '[data-osc="seq.toStudio"]';
      for (const input of INPUTS) {
        const page = await H.open(context, base);
        await H.setWorkspace(page, 'sequencer');
        const blocks = await page.evaluate(() => {
          const sq = window.OSCILLA.labs.sequencer;
          return sq ? sq.editor.model.blocks.length : null;
        });
        const link = await H.name(page, sel);
        if (!link || link.href !== '#m=studio' || link.text !== 'Otevřít tuto sekvenci ve Studiu') {
          wrong.push(`${input}: ${JSON.stringify(link)}`);
        }
        const s = await H.roundTrip(page, { label: 'seq.toStudio', from: 'sequencer',
          to: 'studio', selector: sel, input,
          ok: (x) => x.studioTitle === 'Vzor ze Sekvenceru' }, wrong);
        if (s) {
          const clips = await page.evaluate(() => window.OSCILLA.studio.model.timeline.clips
            .length);
          if (clips !== blocks) {
            wrong.push(`${input}: ${clips} clips for ${blocks} Sequencer blocks`);
          }
          if (clips < 1) wrong.push(`${input}: no pattern clip in the Studio document`);
        }
        // Unsaved Studio changes: the pattern does not replace them.
        await page.evaluate(() => {
          const st = window.OSCILLA.studio;
          const n = st.model.graph.nodes[0];
          st.store.dispatch({ type: 'NODE_MOVE', nodeId: n.id,
            position: { x: n.position.x + 48, y: n.position.y } });
          window.OSCILLA.app.alerts = [];
        });
        const dirty = await until(() => page.evaluate(() => window.OSCILLA.studio.dirty),
          { ms: NAV_MS, what: 'the Studio document is unsaved after a move' }).catch(() => false);
        await H.setWorkspace(page, 'sequencer');
        await H.activate(page, sel, input);
        const kept = await until(() => page.evaluate(() => {
          const a = window.OSCILLA.app;
          const told = a.alerts.find((x) => x.title === 'Pattern not opened'
            && /unsaved changes/.test(x.message));
          return told ? { workspace: a.workspace, dirty: window.OSCILLA.studio.dirty } : null;
        }), { ms: NAV_MS, what: `the pattern (${input}) waits for unsaved Studio changes` })
          .catch(() => null);
        if (!dirty || !kept || kept.workspace !== 'sequencer' || !kept.dirty) {
          wrong.push(`${input}: unsaved Studio changes ${JSON.stringify({ dirty, kept })}`);
        }
        await page.close();
      }
      check(leg, 'the Sequencer opens its own pattern in Studio, and never over unsaved '
        + 'changes (P4)', !wrong.length, wrong.join(' | '));
    }

    if (want('studio-back')) {
      const page = await H.open(context, base);
      const wrong = [];
      for (const input of INPUTS) {
        await H.setWorkspace(page, 'sequencer');
        await H.activate(page, '[data-osc="studio.compact.expand"]', input);
        const s = await H.until(page, 'studio', (x) => x.workspace === 'studio',
          `Expand (${input}) in the Sequencer opens Studio`);
        if (!s) { wrong.push(`${input}: Expand did not open Studio; ${H.seen(page)}`); continue; }
        const n = await until(async () => {
          const x = await H.name(page, '[data-osc="studio.back"]');
          return x && x.label === 'Zpět na Sekvencer' && x.text === 'Sekvencer' ? x : null;
        }, { ms: NAV_MS, what: 'Studio Back names the Sequencer' }).catch(() => null);
        if (!n) {
          wrong.push(`${input}: ${JSON.stringify(await H.name(page, '[data-osc="studio.back"]'))}`);
        }
        await H.activate(page, '[data-osc="studio.back"]', input);
        const home = await H.until(page, 'sequencer',
          (x) => x.workspace === 'sequencer' && !x.focusBody,
          `Studio Back (${input}) returns to the Sequencer with focus on a control`);
        if (!home) wrong.push(`${input}: Back did not return to the Sequencer; ${H.seen(page)}`);
        const back = await H.traverse(page, 'back', 'studio');
        if (!back) wrong.push(`${input}: history Back did not reopen Studio; ${H.seen(page)}`);
        const fwd = await H.traverse(page, 'forward', 'sequencer');
        if (!fwd) {
          wrong.push(`${input}: Forward did not return to the Sequencer; ${H.seen(page)}`);
        }
      }
      check(leg, 'Studio opened from the Sequencer goes back to the Sequencer (P8)',
        !wrong.length, wrong.join(' | '));
      await page.close();
    }

    if (want('expand-focus')) {
      const page = await H.open(context, base);
      await H.setWorkspace(page, 'sequencer');
      // Expand and a move to Back in one task, as a fast keyboard user or a screen reader can
      // between Expand's switch and its deferred focus (the frame after the switch).
      const r = await page.evaluate(async () => {
        const a = window.OSCILLA.app;
        a.studioExpand();
        // Alpine shows the Studio's Back in a microtask: poll microtask turns (bounded), which
        // all run before the next frame, so Expand's deferred focus has not run yet.
        const back = document.querySelector('[data-osc="studio.back"]');
        for (let i = 0; i < 200 && back && !back.getClientRects().length; i += 1) {
          await Promise.resolve();
        }
        if (back) back.focus();
        // timing-allow: Expand defers its focus by one frame (navigation.js studioExpand); the
        // check waits for that frame and one more, the contract under test, not the host's speed
        const frame = () => new Promise((res) => requestAnimationFrame(() => res()));
        await frame();
        await frame();
        const f = document.activeElement;
        return { workspace: a.workspace, backShown: !!(back && back.getClientRects().length),
          focusOsc: f ? f.getAttribute('data-osc') : null };
      });
      check(leg, "Expand's deferred focus keeps a control the user moved to (P8)",
        r.workspace === 'studio' && r.backShown && r.focusOsc === 'studio.back',
        JSON.stringify(r));
      await page.close();
    }

    if (want('learn-tool')) {
      const page = await H.open(context, base);
      const wrong = [];
      const tools = await page.evaluate(async () => {
        window.OSCILLA.app.setWorkspace('learn');
        return [...document.querySelectorAll('#osc-view-learn li[data-topic]')].map((li) => {
          const a = li.querySelector('[data-osc="learn.tool"]');
          return { title: li.querySelector('h3').textContent.trim(),
            href: a ? a.getAttribute('href') : null, text: a ? a.textContent.trim() : null };
        });
      });
      const withTool = tools.filter((t) => t.href);
      if (withTool.length < 5 || withTool.length === tools.length) {
        wrong.push(`tool links on ${withTool.length} of ${tools.length} topics`);
      }
      // The card titles as the page shows them, in Czech since U116 (data/learn-display.js).
      const cases = [['Harmonické', 'analyzer'], ['Zázněje', 'synthesis'],
        ['Omezení reproduktorů', 'measure'], ['Nyquistův limit', 'analyzer'], ['AM', 'synth'],
        ['Logaritmické vnímání', 'measure'], ['Ultrazvuk', 'compare']];
      for (let k = 0; k < cases.length; k += 1) {
        const [topic, ws] = cases[k];
        const input = INPUTS[k % INPUTS.length];
        const t = withTool.find((x) => x.title === topic);
        if (!t || t.href !== `#m=${ws}`) { wrong.push(`${topic}: ${JSON.stringify(t)}`); continue; }
        await H.setWorkspace(page, 'learn');
        const sel = `#osc-view-learn li[data-topic]:has(> h3:text-is("${topic}")) `
          + '[data-osc="learn.tool"]';
        await H.activate(page, sel, input);
        const s = await H.arrived(page, ws, `${topic} (${input}) opens ${ws}`);
        if (!s) {
          wrong.push(`${topic} (${input}): did not open ${ws}; ${H.seen(page)}`);
          continue;
        }
        const action = await until(() => page.evaluate(() => {
          const a = document.querySelector('[data-osc="alert.action"]');
          return a && a.getClientRects().length ? a.textContent.trim() : null;
        }), { ms: NAV_MS, what: `${topic}: the notice offers the way back` }).catch(() => null);
        if (action !== `Zpět na lekci: ${topic}`) {
          wrong.push(`${topic}: notice action ${JSON.stringify(action)}`);
          continue;
        }
        await H.activate(page, '[data-osc="alert.action"]', input);
        const back = await H.until(page, 'learn', (x) => x.workspace === 'learn' && x.headingOf,
          `${topic} (${input}): the notice returns to Learn`);
        if (!back) {
          wrong.push(`${topic} (${input}): the notice did not return to Learn; ${H.seen(page)}`);
          continue;
        }
        const topicId = await page.evaluate((tt) => {
          const li = [...document.querySelectorAll('#osc-view-learn li[data-topic]')]
            .find((x) => x.querySelector('h3').textContent.trim() === tt);
          return li && li.getAttribute('aria-current') === 'true';
        }, topic);
        if (!topicId) wrong.push(`${topic}: not the current lesson after the way back`);
        const gone = await until(() => page.evaluate(() =>
          !document.querySelector('[data-osc="alert.action"]')),
        { ms: NAV_MS, what: 'the followed notice is dismissed' }).catch(() => null);
        if (!gone) wrong.push(`${topic}: the followed notice stayed`);
        const hb = await H.traverse(page, 'back', ws);
        if (!hb) {
          wrong.push(`${topic}: Back from the lesson did not return to ${ws}; ${H.seen(page)}`);
        }
      }
      check(leg, 'Learn topics open their tool and the notice leads back to the lesson (P5)',
        !wrong.length, wrong.join(' | '));
      await page.close();
    }

    if (want('learn-demo-back')) {
      const page = await H.open(context, base);
      const wrong = [];
      for (const input of INPUTS) {
        await H.setWorkspace(page, 'learn');
        await H.activate(page, '#osc-view-learn li[data-topic]:has(> h3:text-is("Frekvence")) '
          + '[data-osc="learn.demo"]', input);
        const s = await H.until(page, 'playground', (x) => x.workspace === 'playground',
          `Demo (${input}) opens the Playground`);
        if (!s) {
          wrong.push(`${input}: the demo did not open the Playground; ${H.seen(page)}`);
          continue;
        }
        const action = await until(() => page.evaluate(() => {
          const a = document.querySelector('[data-osc="alert.action"]');
          return a && a.getClientRects().length ? a.textContent.trim() : null;
        }), { ms: NAV_MS, what: 'the demo notice offers the way back' }).catch(() => null);
        if (action !== 'Zpět na lekci: Frekvence') {
          wrong.push(`${input}: notice action ${JSON.stringify(action)}`);
          continue;
        }
        await H.activate(page, '[data-osc="alert.action"]', input);
        const back = await H.arrived(page, 'learn', `demo notice (${input}) returns to Learn`);
        if (!back) wrong.push(`${input}: the demo notice did not return to Learn; ${H.seen(page)}`);
        const hb = await H.traverse(page, 'back', 'playground');
        if (!hb) wrong.push(`${input}: Back did not return to the demo; ${H.seen(page)}`);
      }
      // The notices are in flow: one that never closed would push the page down until
      // dismissed. Untouched (focus on Hold to Play, the pointer away), it closes on its own.
      await H.setWorkspace(page, 'learn');
      await H.activate(page, '#osc-view-learn li[data-topic]:has(> h3:text-is("Frekvence")) '
        + '[data-osc="learn.demo"]', 'keyboard');
      const offered = await until(() => page.evaluate(() =>
        !!document.querySelector('[data-osc="alert.action"]')),
      { ms: NAV_MS, what: 'the demo notice offers the way back' }).catch(() => false);
      await page.mouse.move(2, 1020);
      const closed = offered && await until(() => page.evaluate(() =>
        !document.querySelector('[data-osc="alert.action"]')),
      { ms: ACTION_NOTICE_MS + NAV_MS, what: 'the untouched demo notice closes on its own' })
        .catch(() => false);
      if (!closed) wrong.push(`the untouched demo notice did not close (offered ${offered})`);
      check(leg, 'a Learn demo leads back to its lesson (one-way link 2)',
        !wrong.length, wrong.join(' | '));
      await page.close();
    }

    if (want('synth-links')) {
      const page = await H.open(context, base);
      const wrong = [];
      let i = 0;
      for (const { osc, from, to, label } of PANEL_COUNTERPARTS) {
        const input = INPUTS[i % INPUTS.length];
        i += 1;
        const sel = `[data-osc="${osc}"]`;
        await H.setWorkspace(page, 'playground');
        const grid = await H.name(page, sel);
        if (!grid || grid.shown) wrong.push(`${osc} is shown on the Playground grid`);
        await H.setWorkspace(page, from);
        await H.reveal(page, sel, input);
        const link = await H.name(page, sel);
        if (!link || !link.shown || link.href !== `#m=${to}` || link.text !== label) {
          wrong.push(`${osc}: ${JSON.stringify(link)}`);
          continue;
        }
        await H.roundTrip(page, { label: osc, from, to, selector: sel, input }, wrong);
      }
      check(leg, `${PANEL_COUNTERPARTS.length} workspaces open the Synth by their own link, and `
        + 'Back returns (A1)', PANEL_COUNTERPARTS.length >= 4 && !wrong.length,
      wrong.join(' | '));
      await page.close();
    }

    if (want('lab-menus')) {
      // G013: a lab's "Otevřít v…" button opens its menu by pointer, keyboard and touch: it says
      // it is expanded, the menu shows its items with the first focused, ArrowDown moves on, and
      // Escape closes it with focus back on the button.
      const wrong = [];
      const probe = async (page, btn, n, input) => {
        const s = await until(() => page.evaluate(([b, k]) => {
          const el = document.querySelector(b);
          const menu = document.getElementById(el.getAttribute('aria-controls'));
          const items = [...menu.querySelectorAll('[role="menuitem"]')]
            .filter((x) => x.getClientRects().length > 0);
          return el.getAttribute('aria-expanded') === 'true' && items.length === k
            && document.activeElement === items[0] ? { items: items.length } : null;
        }, [btn, n]), { ms: NAV_MS, what: `${btn} (${input}) opens its menu` }).catch(() => null);
        if (!s) {
          wrong.push(`${btn} (${input}): the menu stayed shut, or not ${n} items with the first `
            + 'focused');
          return;
        }
        await page.keyboard.press('ArrowDown');
        const second = await page.evaluate((b) => {
          const el = document.querySelector(b);
          const menu = document.getElementById(el.getAttribute('aria-controls'));
          return document.activeElement === menu.querySelectorAll('[role="menuitem"]')[1];
        }, btn);
        if (!second) wrong.push(`${btn} (${input}): ArrowDown did not move to the second item`);
        await page.keyboard.press('Escape');
        const closed = await until(() => page.evaluate((b) => {
          const el = document.querySelector(b);
          return document.getElementById(el.getAttribute('aria-controls')).hidden
            && document.activeElement === el && el.getAttribute('aria-expanded') === 'false';
        }, btn), { ms: NAV_MS, what: `${btn} (${input}): Escape closes the menu` })
          .catch(() => false);
        if (!closed) wrong.push(`${btn} (${input}): Escape left the menu open or focus elsewhere`);
      };
      for (const input of INPUTS) {
        const page = await H.open(context, base);
        await H.setWorkspace(page, 'sequencer');
        await H.press(page, '#osc-seq-open', input);
        await probe(page, '#osc-seq-open', 4, input);
        await H.setWorkspace(page, 'filter');
        await H.press(page, '#osc-filter-open', input);
        await probe(page, '#osc-filter-open', 2, input);
        await page.close();
      }
      // On a phone the Sequencer's row is one line, Bicí and the menu button side by side, each
      // 44 px tall under a coarse pointer.
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 },
        hasTouch: true, ...(name === 'firefox' ? {} : { isMobile: true }) });
      const pp = await H.open(phone, base);
      await H.setWorkspace(pp, 'sequencer');
      const row = await pp.evaluate(() => {
        const kids = [...document.querySelectorAll('#osc-seq-paths > *')]
          .map((k) => k.getBoundingClientRect());
        const coarse = matchMedia('(pointer: coarse)').matches;
        return { tops: kids.map((r) => Math.round(r.top)), heights: kids.map((r) => r.height),
          coarse, scroll: document.scrollingElement.scrollWidth - window.innerWidth };
      });
      const oneLine = row.tops.length === 2 && Math.abs(row.tops[0] - row.tops[1]) <= 2;
      const tall = row.heights.every((h) => h >= (row.coarse ? 44 : 36));
      if (!oneLine || !tall || row.scroll > 0) wrong.push(`phone row ${JSON.stringify(row)}`);
      await phone.close();
      check(leg, 'the Sequencer\'s and Filter Lab\'s "Otevřít v…" menus open by pointer, '
        + 'keyboard and touch, and the Sequencer row is one line on a phone (G013)',
      !wrong.length, wrong.join(' | '));
    }

    if (want('about-workspaces')) {
      const page = await H.open(context, base);
      const wrong = [];
      const targets = WORKSPACES.filter((w) => w !== 'about');
      await H.setWorkspace(page, 'about');
      const self = await page.evaluate(() => !!document.querySelector(
        '[data-osc="about.workspace.about"] a'));
      if (self) wrong.push('About\'s own entry is a link');
      for (let k = 0; k < targets.length; k += 1) {
        const w = targets[k];
        const sel = `[data-osc="about.open.${w}"]`;
        await H.setWorkspace(page, 'about');
        const link = await H.name(page, sel);
        if (!link || link.href !== `#m=${w}`) {
          wrong.push(`${w}: ${JSON.stringify(link)}`);
          continue;
        }
        await H.roundTrip(page, { label: `About → ${w}`, from: 'about', to: w, selector: sel,
          input: INPUTS[k % INPUTS.length] }, wrong);
      }
      check(leg, `About's workspace list opens each of ${targets.length} workspaces, and Back `
        + 'returns (A1)', targets.length >= 11 && !wrong.length, wrong.join(' | '));
      await page.close();
    }

    if (want('preset-load')) {
      const wrong = [];
      for (const input of INPUTS) {
        const page = await H.open(context, base);
        await H.setWorkspace(page, 'presets');
        await H.activate(page, '[data-osc="presets.load"]:not([disabled])', input);
        const said = await until(() => page.evaluate(() => {
          const a = window.OSCILLA.app;
          const n = a.alerts.find((x) => /^Načteno: /.test(x.title));
          return n ? { workspace: a.workspace, message: n.message,
            action: n.action && n.action.text,
            coarse: matchMedia('(pointer: coarse)').matches } : null;
        }), { ms: NAV_MS, what: `Load (${input}) announces the preset` }).catch(() => null);
        // A keyboard plays it with Space; a coarse pointer (no Space) is sent to the tap.
        const words = said && (said.coarse ? /^Otevřete Playground a zahrajte ho tlačítkem /
          : /^(Stiskněte|Podržte) mezerník a zazní tady/);
        if (!said || said.workspace !== 'presets' || !words.test(said.message)
          || /^(Press TRIGGER|Stiskněte Spustit \(nebo)/.test(said.message) || said.action !== 'Otevřít Playground') {
          wrong.push(`${input}: ${JSON.stringify(said)}`);
          await page.close();
          continue;
        }
        await H.roundTrip(page, { label: 'preset notice', from: 'presets', to: 'playground',
          selector: '[data-osc="alert.action"]', input }, wrong);
        await page.close();
      }
      check(leg, 'Load in Presets says what plays the preset there and its notice opens the '
        + 'Playground (A1)', !wrong.length, wrong.join(' | '));
    }

    if (want('citations')) {
      const page = await H.open(context, base);
      await H.setWorkspace(page, 'compare');
      const links = await until(() => page.evaluate(() => {
        const all = [...document.querySelectorAll('#osc-bio-source-list a')];
        return all.length ? all.map((a) => ({ href: a.getAttribute('href'),
          text: a.textContent.trim(), title: a.getAttribute('title'),
          target: a.getAttribute('target'), rel: a.getAttribute('rel') || '',
          named: a.getAttribute('aria-label') || a.textContent.trim() })) : null;
      }), { ms: NAV_MS, what: 'the Bioacoustics sources list renders' }).catch(() => []);
      const bad = (links || []).filter((l) => l.text.includes('://')
        || !/\(opens in a new tab\)$/.test(l.named) || l.title !== l.href
        || l.target !== '_blank' || !/noopener/.test(l.rel));
      check(leg, `${(links || []).length} citation links name their source and say they open `
        + 'a new tab (B10)', links && links.length >= 5 && !bad.length,
      JSON.stringify(bad.slice(0, 3)));
      await page.close();
    }

    check(leg, 'no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  } catch (err) {
    check(leg, 'run completed', false, err && err.stack);
  } finally {
    await browser.close();
    if (server) server.close();
  }
}

(async () => {
  await RUN.ready();
  await loadModel();
  for (const b of RUN.browsers) {
    for (const o of RUN.origins) await runLeg(b, o);
  }
  console.log(`\n${failures ? `${failures} FAILURE(S)` : 'ALL PASS'} (${passes} checks passed)`);
  process.exit(failures ? 1 : 0);
})();
