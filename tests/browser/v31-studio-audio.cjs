#!/usr/bin/env node
// suite-pace: solo (the Studio runtime on the real AudioEngine, levels read from it)
// OSCILLA V3.1 Studio graph compiler and incremental runtime in real browsers (spec §209, §210,
// §213, §45; plan issues V414, V415): src/js/studio/{compiler,runtime}.js on the real
// AudioEngine in chromium, firefox and webkit, from file://.
//
//   node tests/browser/v31-studio-audio.cjs [--browsers chromium,firefox,webkit] [--json out]
//
// The fixture (tests/browser/fixtures/v31-studio-audio-entry.js) is bundled with esbuild into an
// IIFE inlined into ONE classic <script> of a single HTML file, the constraints of
// dist/index.html. window.T runs the routines; this runner asserts.
//
// Checks per browser (asserted):
//   §209 OSC (sawtooth 220 Hz) → GAIN → FILTER (low-pass 1 kHz, Q √½) → MASTER: the 20th
//        harmonic (4.4 kHz) relative to the fundamental equals the browser's own biquad
//        response within FILTER_TOL_DB; after removing the filter (and routing GAIN → MASTER)
//        it equals the sawtooth's own ratio (≈ −26 dB) and rises by > 15 dB; every node of the
//        removed filter is disconnected and untracked; the engine node count returns to
//        "with filter − filter stage − 2 edge gains + 1 edge gain"; after stop 0 nodes.
//   §210 LFO (sine, 1 Hz) → filter cutoff, depth 800 Hz bipolar, on a 1 kHz sine: the output
//        level envelope (20 ms RMS windows) spans the levels predicted by the browser's biquad
//        response at cutoff 200 Hz and 1800 Hz within MOD_TOL_DB; depth 400 Hz → 600/1400 Hz;
//        a muted edge → the level at 1 kHz, steady within 0.5 dB.
//   §213 20 graph edits during playback (node add/remove, reconnect, structural replace, param
//        and edge changes), stop: 0 engine nodes/sources, 0 runtime nodes, 0 live sources and
//        0 live connections (independent instrumentation), and the same peak counts in each of
//        3 cycles (no growth).
//   §45  click ratio (largest one-sample step / largest slope of the playing 110 Hz sine, the
//        engine tests' measure) < CLICK_MAX (median of 3) for reconnect, reconnect through a
//        filter, filter insertion, waveform replacement, mute and stop.
//   H010  the built dist/index.html (the Inspector is the app's): the default Basic Synth
//        document (Tone 0-1 s, Sweep 1-3 s) plays through the real transport, and its output
//        tap (engine.analyser, an AudioWorklet) is read at every WIN_HOP_S point from just after
//        the edit to EDIT_END_S of the timeline. Three legs: no edit, a Level edit (to 0.5) and
//        the Inspector's #osc-si-osc-1-waveform set to square at about EDIT_AT_S. Every window's
//        RMS reads above FLOOR_DB (the dead-controls-9 repro read -106.7 dB at 0.80 s once the
//        rebuilt oscillator dropped the voice); the model holds square; the Level edit lowers
//        the level and the no-edit leg stays at its own. Windows and deadlines come from the
//        context's own sample rate and wall time (project.bounded-test-timing).
//   no console error or page error.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const esbuild = require('esbuild');
const suite = require('./lib/suite.cjs');
const { until } = require('./lib/wait.cjs');

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const RUN = suite.open({ name: 'v31-studio-audio', browsers: arg('browsers') });
const playwright = RUN.playwright;
const BROWSERS = RUN.browsers;
const JSON_OUT = arg('json', '');
const ENTRY = path.join(__dirname, 'fixtures', 'v31-studio-audio-entry.js');

// Harmonic-ratio tolerance, dB: Goertzel with a Hann window over 0.4 s (88 periods of 220 Hz,
// 1760 of 4.4 kHz) leaks < 0.01 dB from the neighbouring harmonics 220 Hz away; the reference
// is the same browser's getFrequencyResponse() for the same biquad settings. 1 dB leaves room
// for the band-limited sawtooth tables, which differ between engines.
const FILTER_TOL_DB = 1;
// Envelope tolerance, dB: a 20 ms window at 1 Hz LFO sees the cutoff move by ≤ 0.2 % of the
// depth around an extreme (cos ≈ 1 − (2π·0.01)²/2), < 0.05 dB here; the setTargetAtTime glide
// of the base (τ 10-15 ms) is settled 0.1 s after the change. 1 dB covers the windowing of a
// level that changes within the window away from the extremes.
const MOD_TOL_DB = 1;
const CLICK_MAX = 3;

// H010: the Inspector waveform edit of the Basic Synth is heard to 3 s.
const DIST = path.resolve(__dirname, '..', '..', 'dist', 'index.html');
const FLOOR_DB = -60; // every window reads above this (the bug read -106.7 dB)
const EDIT_AT_S = 0.33; // the timeline position the edit is asked at, or just after
const EDIT_END_S = 2.9; // the last sample point (the Sweep, 1-3 s, fades out at its end)
const WIN_S = 0.02; // RMS window; two periods of 220 Hz and more
const WIN_HOP_S = 0.05; // one sample point every hop
const WIN_COVER = 0.5; // a window counts when the tap holds this share of its frames
const SPAN_COVER = 0.9; // and the sample points cover this share of the span
const LEVEL_EDIT = '0.5';
const dbOf = (x) => 20 * Math.log10(Math.max(x, 1e-12));
const TAP_WORKLET = `class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.N = 4096; this.L = new Float32Array(this.N); this.n = 0;
    this.f0 = 0; }
  flush() { if (this.n) this.port.postMessage({ f: this.f0, L: this.L.slice(0, this.n) });
    this.n = 0; }
  process(inputs) { const i = inputs[0];
    if (this.n && currentFrame !== this.f0 + this.n) this.flush();
    if (!this.n) this.f0 = currentFrame;
    const L = i && i.length ? i[0] : null; const len = L ? L.length : 128;
    if (L) this.L.set(L, this.n); else this.L.fill(0, this.n, this.n + len);
    this.n += len; if (this.n + 128 > this.N) this.flush(); return true; } }
  registerProcessor('osc-h010-tap', Tap);`;

const LAUNCH = {
  chromium: { args: ['--autoplay-policy=no-user-gesture-required'] },
  firefox: { firefoxUserPrefs: { 'media.autoplay.default': 0,
    'media.autoplay.block-webaudio': false } },
  webkit: {},
};

const HTML = (js) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>OSCILLA V3.1 Studio audio fixture</title>
</head><body><button id="start" type="button">start</button>
<script>${js.replace(/<\/script/gi, '<\\/script')}</script>
<script>document.getElementById('start').addEventListener('click', () => {
  window.T.started = window.T.start(); });</script>
</body></html>`;

let failures = 0;
let passes = 0;
const report = { meta: { date: new Date().toISOString(), node: process.version }, runs: {} };
function check(key, name, ok, detail = '') {
  RUN.tally(key);
  if (ok) passes += 1; else failures += 1;
  console.log(`  ${ok ? 'PASS' : 'FAIL'} [${key}] ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
}
const f = (x, d = 2) => (x == null || Number.isNaN(x) ? 'null' : Number(x).toFixed(d));
const zero = (c) => c.engineNodes === 0 && c.engineSources === 0 && c.runtimeNodes === 0
  && c.liveSources === 0 && c.connections === 0;

/**
 * H010, one leg ('none' | 'level' | 'waveform') on a fresh page of the built app: play the
 * default Basic Synth document, apply the leg's Inspector edit at about EDIT_AT_S and return the
 * RMS windows (dB) from the edit to EDIT_END_S, read from the output tap.
 */
async function inspectorLeg(browser, leg) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  try {
    await page.goto(pathToFileURL(DIST).href, { waitUntil: 'load' });
    await page.waitForSelector('html[data-ready="true"]', { timeout: 30000 });
    await page.mouse.click(5, 300); // a user gesture so the audio context may start
    await page.evaluate(() => {
      const a = window.OSCILLA.app;
      a.alerts = [];
      if (!a.safetyCollapsed) a.collapseSafety();
      if (a.workspace !== 'studio') a.setWorkspace('studio');
      a.studioLoadTemplate('subtractive-synth');
      window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
        selection: { nodes: ['osc-1'] } });
    });
    if (await page.evaluate(() => window.matchMedia('(max-width: 767px)').matches)) {
      await page.evaluate(() => window.OSCILLA.app.studioSetSubview('inspector'));
    }
    const sel = leg === 'waveform' ? '#osc-si-osc-1-waveform' : '#osc-si-osc-1-level';
    await page.waitForSelector(sel, { state: 'visible', timeout: 10000 });
    const was = await page.$eval(sel, (el) => el.value);
    await page.evaluate(() => window.OSCILLA.app.ensureAudio());
    await page.evaluate(async (src) => {
      const ctx = window.OSCILLA.engine.ctx;
      window.__tap = [];
      await ctx.audioWorklet.addModule(`data:application/javascript;charset=utf-8,${
        encodeURIComponent(src)}`);
      const node = new AudioWorkletNode(ctx, 'osc-h010-tap', { numberOfInputs: 1,
        numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
      const sink = ctx.createGain();
      sink.gain.value = 0;
      window.OSCILLA.engine.analyser.connect(node);
      node.connect(sink);
      sink.connect(ctx.destination);
      node.port.onmessage = (e) => window.__tap.push(e.data);
    }, TAP_WORKLET);
    const clock = () => page.evaluate(() => ({ t: window.OSCILLA.engine.ctx.currentTime,
      p: window.OSCILLA.studio.transport.playhead().position }));
    await page.click('[data-osc="studio.play"]');
    await until(() => page.evaluate(() => window.OSCILLA.studio.transport.playing),
      { ms: 15000, what: `H010 ${leg}: PLAY starts the Studio transport` });
    await until(async () => (await clock()).p >= EDIT_AT_S,
      { ms: 15000, what: `H010 ${leg}: the timeline reaches ${EDIT_AT_S} s` });
    if (leg === 'waveform') await page.selectOption(sel, 'square');
    if (leg === 'level') {
      await page.fill(sel, LEVEL_EDIT);
      await page.press(sel, 'Enter');
    }
    const edit = await clock(); // the edit landed between the two reads
    const base = edit.t - edit.p; // the context time of timeline position 0
    const from = edit.t + 0.05;
    const to = base + EDIT_END_S;
    await until(() => page.evaluate((t) => {
      const sr = window.OSCILLA.engine.ctx.sampleRate;
      return window.__tap.reduce((m, c) => Math.max(m, (c.f + c.L.length) / sr), 0) >= t;
    }, to), { ms: 20000, what: `H010 ${leg}: the output tap reaches ${EDIT_END_S} s` });
    const rows = await page.evaluate(([a, b, w, h, m]) => {
      const sr = window.OSCILLA.engine.ctx.sampleRate;
      const out = [];
      for (let t = a; t + w <= b; t += h) {
        const f0 = Math.round(t * sr);
        const f1 = Math.round((t + w) * sr);
        let sum = 0; let n = 0;
        for (const c of window.__tap) {
          const lo = Math.max(f0, c.f);
          const hi = Math.min(f1, c.f + c.L.length);
          for (let k = lo; k < hi; k += 1) { const v = c.L[k - c.f]; sum += v * v; n += 1; }
        }
        out.push([t - a, n >= m * (f1 - f0) ? Math.sqrt(sum / n) : null]);
      }
      return out;
    }, [from, to, WIN_S, WIN_HOP_S, WIN_COVER]);
    const model = await page.evaluate(() => window.OSCILLA.studio.model.graph.nodes
      .find((n) => n.id === 'osc-1').params);
    const timeline = await page.evaluate(() => window.OSCILLA.studio.model.timeline.clips
      .map((c) => [c.id, c.start, c.duration]));
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    const db = rows.map(([, r]) => (r === null ? null : dbOf(r)));
    const heard = db.filter((x) => x !== null);
    return { leg, was, editAt: edit.p, model, timeline, errors, points: db.length,
      heard: heard.length, min: Math.min(...heard), max: Math.max(...heard),
      mean: heard.reduce((s, x) => s + x, 0) / heard.length };
  } finally {
    await context.close();
  }
}

async function runOne(browserName, url) {
  const key = browserName;
  const rec = (report.runs[key] = {});
  const browser = await playwright[browserName].launch(LAUNCH[browserName]);
  rec.version = browser.version();
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  console.log(`\n${key} (${rec.version})`);
  try {
    await page.goto(url, { waitUntil: 'load' });
    await page.click('#start'); // a user gesture for the autoplay policy (WebKit)
    rec.start = await page.evaluate(() => window.T.started);
    check(key, 'AudioContext running', rec.start.state === 'running', JSON.stringify(rec.start));

    // §209
    const g = (rec.audioGraph = await page.evaluate(() => window.T.audioGraph()));
    check(key, '§209 tap recorded both windows completely', g.complete);
    check(key, '§209 filtered harmonic ratio = browser biquad response',
      Math.abs((g.withFilterDb - g.withoutFilterDb) - g.expectedFilterDb) < FILTER_TOL_DB,
      `with ${f(g.withFilterDb)} dB, without ${f(g.withoutFilterDb)} dB, filter change `
      + `${f(g.withFilterDb - g.withoutFilterDb)} dB, expected ${f(g.expectedFilterDb)} dB`);
    check(key, '§209 removing the filter changes the output (> 15 dB at 4.4 kHz)',
      g.withoutFilterDb - g.withFilterDb > 15, `${f(g.withoutFilterDb - g.withFilterDb)} dB`);
    check(key, '§209 unfiltered sawtooth ratio ≈ 1/20 (−26 dB)',
      Math.abs(g.withoutFilterDb + 26.02) < FILTER_TOL_DB, `${f(g.withoutFilterDb)} dB`);
    check(key, '§209 patch ops: node-remove, edge-add, 2 × edge-remove',
      JSON.stringify(g.ops.map((o) => o.op)) === JSON.stringify(['node-remove', 'edge-add',
        'edge-remove', 'edge-remove']), JSON.stringify(g.ops));
    check(key, '§209 removed filter nodes released (disconnected, untracked)',
      g.filterNodeCount === 8 && g.filterNodesConnected === 0 && g.filterNodesTracked === 0,
      JSON.stringify({ n: g.filterNodeCount, connected: g.filterNodesConnected,
        tracked: g.filterNodesTracked }));
    const expectNodes = g.counts.withFilter.engineNodes - g.filterNodeCount - 2 + 1;
    check(key, '§209 node count returns (− filter stage − 2 routes + 1 route)',
      g.counts.afterRemove.engineNodes === expectNodes
      && g.counts.afterRemove.runtimeNodes === expectNodes,
      `${g.counts.withFilter.engineNodes} → ${g.counts.afterRemove.engineNodes} (expected `
      + `${expectNodes})`);
    check(key, '§209 stop: 0 nodes, sources, connections', zero(g.counts.stopped),
      JSON.stringify(g.counts.stopped));

    // §210
    const m = (rec.modulation = await page.evaluate(() => window.T.modulation()));
    const near = (a, b, tol) => Math.abs(a - b) < tol;
    check(key, '§210 depth 800 Hz: level envelope spans |H| at 200 Hz and 1800 Hz',
      near(m.deep.max, m.expected.deep.max, MOD_TOL_DB)
      && near(m.deep.min, m.expected.deep.min, MOD_TOL_DB),
      `max ${f(m.deep.max)} / ${f(m.expected.deep.max)} dB, min ${f(m.deep.min)} / `
      + `${f(m.expected.deep.min)} dB`);
    check(key, '§210 depth 400 Hz: envelope spans |H| at 600 Hz and 1400 Hz',
      near(m.shallow.max, m.expected.shallow.max, MOD_TOL_DB)
      && near(m.shallow.min, m.expected.shallow.min, MOD_TOL_DB),
      `max ${f(m.shallow.max)} / ${f(m.expected.shallow.max)} dB, min ${f(m.shallow.min)} / `
      + `${f(m.expected.shallow.min)} dB`);
    check(key, '§210 muted edge: steady level at the base cutoff',
      m.muted.max - m.muted.min < 0.5 && near(m.muted.max, m.expected.muted, MOD_TOL_DB),
      `${f(m.muted.min)}..${f(m.muted.max)} dB, expected ${f(m.expected.muted)} dB`);
    check(key, '§210 edge changes are edge-props patches',
      m.ops.every((o) => o.length === 1 && o[0].op === 'edge-props'), JSON.stringify(m.ops));
    check(key, '§210 stop: 0 nodes, sources, connections', zero(m.stopped),
      JSON.stringify(m.stopped));

    // §213
    const l = (rec.leak = await page.evaluate(() => window.T.leak(3)));
    check(key, '§213 20 edits applied during playback in each cycle',
      l.applied.every((n) => n === 20), JSON.stringify(l.applied));
    l.cycles.forEach((c, i) => {
      check(key, `§213 cycle ${i + 1}: 0 engine/runtime nodes, 0 live sources, 0 connections`,
        zero(c.after), JSON.stringify(c.after));
    });
    const peaks = l.cycles.map((c) => [c.peak.engineNodes, c.peak.engineSources]);
    check(key, '§213 no growth over repeated cycles (same peak counts)',
      peaks.every((p) => p[0] === peaks[0][0] && p[1] === peaks[0][1]), JSON.stringify(peaks));

    // §45 clicks
    const k = (rec.clicks = await page.evaluate(() => window.T.clicks()));
    for (const name of ['reconnect', 'reconnectThroughFilter', 'insertFilter',
      'waveformReplace', 'mute', 'stop']) {
      const r = k[name];
      check(key, `§45 click ratio < ${CLICK_MAX} (median of 3): ${name}`,
        r.n > 5000 && r.ratio < CLICK_MAX, JSON.stringify(r));
    }
    check(key, 'clicks: 0 nodes, sources, connections afterwards', zero(k.final),
      JSON.stringify(k.final));

    // H010: the Inspector edit on the built app, three legs
    if (!fs.existsSync(DIST)) throw new Error(`missing ${DIST}: run npm run build`);
    const legs = (rec.inspector = {});
    for (const leg of ['none', 'level', 'waveform']) {
      legs[leg] = await inspectorLeg(browser, leg);
    }
    const detail = (r) => `${r.heard}/${r.points} points, min ${f(r.min)} max ${f(r.max)} dB, `
      + `edit at ${f(r.editAt)} s`;
    for (const leg of ['none', 'level', 'waveform']) {
      const r = legs[leg];
      check(key, `H010 ${leg}: the default Basic Synth document is the Subtractive Synth`,
        r.timeline.some(([id, at, len]) => id === 'clip-1' && at === 0
          && len === 1) && r.timeline.some(([id, at, len]) => id === 'clip-2' && at === 1
          && len === 2), JSON.stringify(r.timeline));
      check(key, `H010 ${leg}: every point to ${EDIT_END_S} s is above ${FLOOR_DB} dB`,
        r.points > 0 && r.heard >= SPAN_COVER * r.points && r.min > FLOOR_DB, detail(r));
      check(key, `H010 ${leg}: no console error`, r.errors.length === 0, r.errors.join(' | '));
    }
    check(key, 'H010 waveform: the model holds square, edited from sawtooth at about '
      + `${EDIT_AT_S} s`, legs.waveform.model.waveform === 'square'
      && legs.waveform.was === 'sawtooth' && legs.waveform.editAt >= EDIT_AT_S
      && legs.waveform.editAt < 1, `${legs.waveform.was} -> ${legs.waveform.model.waveform} `
      + `at ${f(legs.waveform.editAt)} s`);
    check(key, 'H010 none: the waveform stays sawtooth', legs.none.model.waveform === 'sawtooth');
    check(key, 'H010 level: the Level edit is in the model and lowers the level',
      legs.level.model.level === Number(LEVEL_EDIT)
      && legs.level.mean < legs.none.mean - 3 && legs.level.model.waveform === 'sawtooth',
      `level ${legs.level.model.level}, mean ${f(legs.level.mean)} dB vs ${f(legs.none.mean)} dB`);

    check(key, 'no console errors', errors.length === 0, errors.join(' | '));
  } catch (err) {
    check(key, 'run completed', false, err && err.stack);
  } finally {
    rec.errors = errors;
    await browser.close();
  }
}

(async () => {
  await RUN.ready();
  const r = await esbuild.build({ entryPoints: [ENTRY], bundle: true, format: 'iife',
    write: false, target: 'es2020', logLevel: 'silent' });
  const html = HTML(r.outputFiles[0].text);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscilla-v31-studio-'));
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, html);
  console.log(`fixture: ${pathToFileURL(file).href} (${(html.length / 1024).toFixed(1)} kB)`);
  try {
    for (const b of BROWSERS) await runOne(b, pathToFileURL(file).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${failures ? `${failures} FAILURE(S)` : 'ALL PASS'} (${passes} checks passed)`);
  process.exit(failures ? 1 : 0);
})();
