#!/usr/bin/env node
// suite-pace: solo (output glitch detection on the realtime engine (an AudioWorklet tap))
// OSCILLA Studio runtime truth in the Inspector (ADR 0039): the built dist/index.html in
// chromium, firefox and webkit from file://. With nothing selected the Inspector's Runtime
// section says what runs, from runtime.js studioDivergence, runtime.applied() and the runtime
// and transport debugInfo diagnostics; node status lines carry the diagnostic code. The Trace
// section (ADR 0042) lists what each recent operation did, from core/trace.js steps.
//
//   node tests/browser/v31-studio-runtime.cjs [--browsers chromium,firefox,webkit]
//        [--only name1,name2] [--json out.json]   (or OSC_BROWSERS=...)
//
// Checks (asserted):
//   stopped-not-applied  a real h5 "Runtime" heading, the state in words ("Not applied ...
//                        press Play"), the details list: desired revision and short studio
//                        hash, nothing applied
//   play-running         PLAY: "Running", the applied revision is the store revision, a short
//                        plan hash and the applied time; the automation lane and its owned
//                        parameter are listed
//   edit-in-sync         an edit while playing: still Running, at the new revision
//   presentation-edit    ledger R9: the Basic Tone playing, a node dragged with the pointer and
//                        moved 12 more times through the store (the drag's commit): no compile
//                        and no runtime transaction (trace: every runtime step is an apply
//                        `presentation-only`), Running at the store revision with the plan hash
//                        it had, and no glitch on the output (engine.analyser, an AudioWorklet
//                        tap): the largest one-sample step within contiguous audio stays below
//                        CLICK_MAX times the 440 Hz sine's own largest step; then one parameter
//                        edit compiles exactly once
//   refused-edit         a live filter type change whose biquad cannot be created (one injected
//                        createBiquadFilter throw): refused, the node status line gives the why
//                        and the code (edit-refused); the Runtime diagnostics name Filter 1 and
//                        their button, reached and pressed with the keyboard alone, selects it
//                        and lands focus on the Inspector heading, never <body>
//   failed-play          a PLAY the runtime refuses: "Failed" with the reason, announced
//                        politely ("Runtime: Failed"); STOP state is "Not applied" again
//   phone                390 x 844 touch: the Inspector subview shows the Runtime section within
//                        the width (no horizontal overflow)
//   waveform-live        H001 (G1 dead-controls-9): the Subtractive Synth playing, Oscillator 1's
//                        Waveform changed to Square in its Inspector select inside the Tone
//                        clip (lengthened to TONE_S, edited from 0.25 s): the Tone keeps
//                        sounding on the output tap from 0.1 s to 0.6 s after the edit, its RMS
//                        above FLOOR_DB and SQUARE_OVER_SAW_DB above its level before the edit
//                        within LEVEL_DB (it fell to the floor, -107 dB, until the Sweep: the
//                        rebuilt oscillator dropped the sounding voice); the transport recorded
//                        the continuation, and across the seam (from before the edit to
//                        SEAM_AFTER_S after the continuation) every SEAM_WIN_S window (its RMS
//                        over the frames the tap holds, SEAM_MIN_COVER of them at least, the
//                        seam SEAM_SPAN_COVER) stays within SEAM_DB below and SEAM_PEAK_DB above
//                        the levels on either side (no gap, no dip, no double level); no click across the switch (the
//                        largest one-sample step around it within CLICK_MAX times the larger of
//                        the steady windows' own); the model holds square and the runtime has
//                        applied its revision
//   waveform-live-phone  the same at 390 x 844 touch, the select in the Inspector subview
//   trace-collapsed      the Trace list is a closed disclosure named "Operace (N)", and no
//                        operation's summary reads null (visual audit 2026-11-11, finding 6)
//   trace-edit           an edit while playing: the Trace section (a real h5 heading, an
//                        ordered list) shows it first as "<op> · Change ... Detune · committed,
//                        revision n"; opened from the keyboard (focus, Enter) its steps say in
//                        words that the runtime compiled, applied and scheduled Detune 7 cents
//                        at an audio time; with the oscillator selected its own Inspector lists
//                        the same op and not the PLAY that never named it
//   trace-stopped        an edit while stopped: its admit step says not-applied, playing false
//   trace-refused        the refused live filter type change: the filter's Trace lists the op
//                        as refused (prepare-failed) and its steps name edit-refused
//   trace-phone          390 x 844 touch: the Trace section with an open operation fits the
//                        width (no horizontal overflow)
//   trace-themes         step text keeps contrast >= 4.5:1 on its surface in dark and light
//   trace-one-fill       one live edit rebuilds the operation list once, after the operation
//                        has ended (never with a half-finished operation)
//   trace-focus          a focused operation pushed out of the list leaves focus on the
//                        Inspector heading, never on <body>
//   screenshots          tests/visual/out-studio/runtime-*.png (not committed)
//   no-console-errors
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const suite = require('./lib/suite.cjs');
const { until } = require('./lib/wait.cjs');

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const DIST = path.resolve(__dirname, '..', '..', 'dist', 'index.html');
const OUT = path.resolve(__dirname, '..', 'visual', 'out-studio');
const RUN = suite.open({ name: 'v31-studio-runtime', browsers: arg('browsers') });
const playwright = RUN.playwright;
const BROWSERS = RUN.browsers;
const ONLY = arg('only', '') ? new Set(arg('only', '').split(',')) : null;
const JSON_OUT = arg('json', '');
const LAUNCH = {
  chromium: { args: ['--autoplay-policy=no-user-gesture-required'] },
  firefox: { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0,
    'media.autoplay.block-webaudio': false } },
  webkit: {},
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RT = '[data-osc="studio.inspector.runtime"]';
// Click ratio bound: the largest one-sample step over the sine's own largest one (2π f A / sr);
// the engine and Studio audio tests' measure and bound (v31-studio-audio.cjs CLICK_MAX).
const CLICK_MAX = 3;
const TR = '[data-osc="studio.inspector.trace"]';
// waveform-live: the Tone's RMS after the edit stays above this floor (dBFS; it plays about
// -31 dB on the tap, and fell to -107 dB without the H001 fix) and within LEVEL_DB of its level
// before the edit raised by SQUARE_OVER_SAW_DB: a square wave of the same peak carries sqrt(3)
// times the RMS of a sawtooth (+4.8 dB; +5.3 measured after the synth's lowpass). A voice at
// half or double its level, or none, is outside it (review of #320, T2: +-12 dB around the old
// level passed both).
const FLOOR_DB = -60;
const TONE_S = 4;
const SQUARE_OVER_SAW_DB = 20 * Math.log10(Math.sqrt(3));
const LEVEL_DB = 3;
// The seam: RMS windows of SEAM_WIN_S (two periods of the 220 Hz Tone and more), every
// SEAM_HOP_S, from before the edit to SEAM_AFTER_S after the continuation starts. None falls more
// than SEAM_DB below the lower of the levels before and after (a gap of one window or more reads
// the floor) or rises SEAM_PEAK_DB above the higher (both voices at full level). Each window's
// RMS is over the tapped frames it holds: the tap sometimes labels one 128-frame quantum off by
// one under load, a hole in its record (never in the audio: the samples either side are
// contiguous), which leaves a 10 ms window 70-80 % covered. A window is measured when it holds
// SEAM_MIN_COVER of its frames (5 ms, more than a period of the Tone; one hole leaves more),
// and the seam as a whole SEAM_SPAN_COVER (a late resume or a gap is silence on the tap, which
// the tap records: it reads the floor in the windows over it, measured).
const SEAM_WIN_S = 0.01;
const SEAM_HOP_S = 0.0025;
const SEAM_AFTER_S = 0.06;
const SEAM_DB = 10;
const SEAM_PEAK_DB = 4;
const SEAM_MIN_COVER = 0.5;
const SEAM_SPAN_COVER = 0.9;
const dbOf = (x) => 20 * Math.log10(Math.max(x, 1e-12));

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
  /** A fresh Subtractive Synth in the Studio workspace, stopped, nothing selected. */
  fresh: async (page) => {
    await page.evaluate(async () => {
      const a = window.OSCILLA.app;
      const s = window.OSCILLA.studio;
      if (s.transport && s.transport.playing) await a.studioStop();
      a.alerts = [];
      if (a.workspace !== 'studio') a.setWorkspace('studio');
      a.studioLoadTemplate('subtractive-synth');
      s.store.dispatch({ type: 'SELECTION_CHANGE', selection: {} });
    });
    await page.waitForFunction(() => document.querySelector('#osc-app').dataset.mode === 'studio',
      null, { timeout: 10000 });
    await H.frames(page);
  },
  /** The Runtime section as a user and a developer read it. */
  runtime: (page) => page.evaluate((sel) => {
    const sec = document.querySelector(sel);
    if (!sec) return null;
    const st = sec.querySelector('[data-osc="studio.inspector.runtimeState"]');
    const rows = {};
    for (const d of sec.querySelectorAll('dl > div')) {
      rows[d.querySelector('dt').textContent] = d.querySelector('dd').textContent;
    }
    const list = sec.querySelector('[data-osc="studio.inspector.diagnostics"]');
    const r = sec.getBoundingClientRect();
    return {
      heading: (sec.querySelector('h5') || {}).textContent || null,
      state: st.dataset.state,
      text: st.textContent,
      error: st.classList.contains('is-error'),
      rows,
      diagnostics: list.hidden ? [] : [...list.querySelectorAll('li')].map((li) => li.textContent),
      buttons: list.hidden ? [] : [...list.querySelectorAll('button')].map((b) => b.textContent),
      visible: r.width > 0 && r.height > 0,
    };
  }, RT),
  /** The Trace section as a user reads it. */
  trace: (page) => page.evaluate((sel) => {
    const sec = document.querySelector(sel);
    if (!sec) return null;
    const r = sec.getBoundingClientRect();
    const list = sec.querySelector('ol');
    return {
      heading: (sec.querySelector('h5') || {}).textContent || null,
      note: sec.querySelector('p').textContent,
      list: list.tagName,
      ops: [...list.children].map((li) => ({ summary: li.querySelector('summary').textContent,
        open: li.querySelector('details').open,
        steps: [...li.querySelectorAll('details li')].map((x) => x.textContent) })),
      visible: r.width > 0 && r.height > 0,
    };
  }, TR),
  /** Open the first operation of the Trace section from the keyboard (focus, Enter). */
  openFirstOp: async (page) => {
    // The Trace list sits in a closed disclosure (audit 2026-11-11, finding 6): open it first.
    await page.evaluate((sel) => { document.querySelector(`${sel} details`).open = true; }, TR);
    await page.focus(`${TR} [data-osc="studio.inspector.traceOps"] summary`);
    await page.keyboard.press('Enter');
    await H.frames(page);
  },
  select: async (page, nodes) => {
    await page.evaluate((n) => window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
      selection: { nodes: n } }), nodes);
    await H.frames(page);
  },
  waitState: (page, state, ms = 3000) => H.until(() => H.runtime(page),
    (v) => v && v.state === state, ms),
  live: (page) => page.evaluate(() => (window.__rtLive || []).slice()),
  recordLive: (page) => page.evaluate(() => {
    if (window.__rtLive) { window.__rtLive.length = 0; return; }
    const log = [];
    window.__rtLive = log;
    for (const sel of ['[data-osc="studio.live"]', '[data-osc="studio.alert"]']) {
      const el = document.querySelector(sel);
      new MutationObserver(() => {
        const t = el.textContent.replace(/​/g, '');
        if (t) log.push(`${sel.includes('alert') ? 'alert' : 'live'}:${t}`);
      }).observe(el, { childList: true, characterData: true, subtree: true });
    }
  }),
  /**
   * An output tap on engine.analyser (the end of the master chain): a frame-indexed AudioWorklet
   * (data: URL, file://-safe, as the Studio audio fixture's), recording into window.__rtTap.
   */
  tap: (page) => page.evaluate(async () => {
    const ctx = window.OSCILLA.engine.ctx;
    window.__rtTap = [];
    if (window.__rtTapNode) return ctx.sampleRate;
    const W = `class Tap extends AudioWorkletProcessor {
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
      registerProcessor('osc-rt-tap', Tap);`;
    await ctx.audioWorklet.addModule(`data:application/javascript;charset=utf-8,${
      encodeURIComponent(W)}`);
    const node = new AudioWorkletNode(ctx, 'osc-rt-tap', { numberOfInputs: 1,
      numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const sink = ctx.createGain();
    sink.gain.value = 0;
    window.OSCILLA.engine.analyser.connect(node);
    node.connect(sink);
    sink.connect(ctx.destination);
    node.port.onmessage = (e) => window.__rtTap.push(e.data);
    window.__rtTapNode = node;
    return ctx.sampleRate;
  }),
  /**
   * The largest one-sample step and the peak in [t0, t1) (context seconds), within contiguous
   * runs of tapped audio only (a block the tap did not receive is a gap, counted, never a step).
   */
  steps: (page, t0, t1) => page.evaluate(([a, b]) => {
    const sr = window.OSCILLA.engine.ctx.sampleRate;
    const f0 = Math.round(a * sr);
    const f1 = Math.round(b * sr);
    let max = 0; let peak = 0; let n = 0; let gaps = 0; let prev = null; let prevEnd = null;
    for (const c of window.__rtTap) {
      const lo = Math.max(f0, c.f);
      const hi = Math.min(f1, c.f + c.L.length);
      if (hi <= lo) continue;
      if (prevEnd !== null && lo !== prevEnd) { gaps += 1; prev = null; }
      for (let k = lo; k < hi; k += 1) {
        const v = c.L[k - c.f];
        peak = Math.max(peak, Math.abs(v));
        if (prev !== null) max = Math.max(max, Math.abs(v - prev));
        prev = v;
        n += 1;
      }
      prevEnd = hi;
    }
    return { max, peak, n, gaps, sr };
  }, [t0, t1]),
  /** RMS of the tapped audio in [t0, t1) (context seconds) and the frames it covers. */
  rms: (page, t0, t1) => page.evaluate(([a, b]) => {
    const sr = window.OSCILLA.engine.ctx.sampleRate;
    const f0 = Math.round(a * sr);
    const f1 = Math.round(b * sr);
    let sum = 0; let n = 0;
    for (const c of window.__rtTap) {
      const lo = Math.max(f0, c.f);
      const hi = Math.min(f1, c.f + c.L.length);
      for (let k = lo; k < hi; k += 1) { const v = c.L[k - c.f]; sum += v * v; n += 1; }
    }
    return { rms: n ? Math.sqrt(sum / n) : 0, n, want: f1 - f0 };
  }, [t0, t1]),
  /**
   * RMS of the tapped audio in windows of `win` s every `hop` s from t0 to t1: [[t, rms, cover]],
   * the RMS over the frames the tap holds in the window (null below `min` of them) and the share
   * it holds.
   */
  windows: (page, t0, t1, win, hop, min) => page.evaluate(([a, b, w, h, m]) => {
    const sr = window.OSCILLA.engine.ctx.sampleRate;
    const out = [];
    for (let t = a; t + w <= b; t += h) {
      const f0 = Math.round(t * sr);
      const f1 = Math.round((t + w) * sr);
      let sum = 0; let n = 0;
      for (const c of window.__rtTap) {
        const lo = Math.max(f0, c.f);
        const hi = Math.min(f1, c.f + c.L.length);
        for (let k = lo; k < hi; k += 1) { const v = c.L[k - c.f]; sum += v * v; n += 1; }
      }
      const cover = n / (f1 - f0);
      out.push([t, n > 0 && cover >= m ? Math.sqrt(sum / n) : null, cover]);
    }
    return out;
  }, [t0, t1, win, hop, min]),
  /** The last context time the output tap has delivered. */
  tapped: (page) => page.evaluate(() => {
    const sr = window.OSCILLA.engine.ctx.sampleRate;
    return (window.__rtTap || []).reduce((m, c) => Math.max(m, (c.f + c.L.length) / sr), 0);
  }),
  /** The audio clock and the Studio playhead, read together. */
  clock: (page) => page.evaluate(() => ({ t: window.OSCILLA.engine.ctx.currentTime,
    p: window.OSCILLA.studio.transport.playhead().position })),
  /**
   * H001: play the Subtractive Synth, change Oscillator 1's Waveform in the Inspector inside
   * the Tone clip (0-1 s), and measure the Tone on the output tap before and after.
   */
  waveformLive: async (page, label) => {
    const sel = '#osc-si-osc-1-waveform';
    await H.fresh(page);
    // The Tone clip lasts TONE_S (the Sweep after it), so a slow host still edits inside it.
    await page.evaluate((d) => {
      const st = window.OSCILLA.studio.store;
      st.dispatch({ type: 'CLIP_MOVE', clipId: 'clip-2', start: d });
      st.dispatch({ type: 'CLIP_RESIZE', clipId: 'clip-1', duration: d });
    }, TONE_S);
    await H.select(page, ['osc-1']);
    if (await page.evaluate(() => window.matchMedia('(max-width: 767px)').matches)) {
      await page.evaluate(() => window.OSCILLA.app.studioSetSubview('inspector'));
      await H.frames(page);
    }
    await page.waitForSelector(sel, { state: 'visible', timeout: 5000 });
    const was = await page.$eval(sel, (el) => el.value);
    // The tap is on the engine's context before PLAY, so it holds the Tone from its start.
    await page.evaluate(() => window.OSCILLA.app.ensureAudio());
    await H.tap(page);
    await page.click('[data-osc="studio.play"]');
    await until(() => page.evaluate(() => window.OSCILLA.studio.transport.playing),
      { ms: 10000, what: `${label}: PLAY starts the Studio transport` });
    const ask = await until(async () => {
      const c = await H.clock(page);
      return c.p >= 0.25 && c;
    }, { ms: 10000, what: `${label}: the Tone clip plays to 0.25 s` });
    await page.selectOption(sel, 'square');
    const edit = await H.clock(page); // the edit landed between `ask` and here
    const base = edit.t - edit.p; // the context time of timeline position 0
    const pre = [ask.t - 0.15, ask.t - 0.03];
    const post = [edit.t + 0.1, edit.t + 0.6];
    await until(async () => (await H.tapped(page)) >= post[1],
      { ms: 10000, what: `${label}: the output tap reaches 0.6 s after the edit` });
    const before = await H.rms(page, pre[0], pre[1]);
    const after = await H.rms(page, post[0], post[1]);
    const around = await H.steps(page, ask.t, edit.t + 0.1);
    const steadyPre = await H.steps(page, pre[0], pre[1]);
    const steadyPost = await H.steps(page, post[0], post[1]);
    const model = await page.evaluate(() => window.OSCILLA.studio.model.graph.nodes
      .find((n) => n.id === 'osc-1').params.waveform);
    // The Inspector shows Oscillator 1, not the Runtime section: its verdict from the runtime.
    const sync = await page.evaluate(() => {
      const s = window.OSCILLA.studio;
      const a = s.runtime.applied();
      // The runtime's crossfade time for the edit (diagnostic: a continuation later than it by
      // more than the crossfade is a gap in the audio, not in the tap).
      const xf = s.trace.steps().filter((x) => x.owner === 'runtime' && x.kind === 'apply'
        && a && x.revision === a.revision).map((x) => x.detail && x.detail.at);
      return { applied: a && a.revision, revision: s.store.getRevision(), xfadeAt: xf.at(-1) };
    });
    // Where the Tone continued on the rebuilt oscillator (the transport's decision).
    const resume = await page.evaluate(() => window.OSCILLA.studio.transport.debugInfo().decisions
      .filter((x) => x.clipId === 'clip-1' && x.decision === 'continue').map((x) => x.at));
    const seamEnd = Math.max(edit.t, ...resume) + SEAM_AFTER_S;
    const seam = seamEnd <= post[1]
      ? await H.windows(page, ask.t, seamEnd, SEAM_WIN_S, SEAM_HOP_S, SEAM_MIN_COVER) : [];
    const span = await H.rms(page, ask.t, seamEnd);
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    const beforeDb = dbOf(before.rms);
    const afterDb = dbOf(after.rms);
    const seamDb = seam.filter(([, r]) => r !== null).map(([t, r]) => [t, dbOf(r)]);
    const low = seamDb.reduce((m, x) => (x[1] < m[1] ? x : m), [null, Infinity]);
    const high = seamDb.reduce((m, x) => (x[1] > m[1] ? x : m), [null, -Infinity]);
    const d = { was, editAt: [ask.p, edit.p], beforeDb, afterDb, resume,
      rise: afterDb - beforeDb, seam: { windows: seam.length, low, high,
        cover: [Math.min(...seam.map((x) => x[2])), span.n / span.want] },
      covered: [before.n / before.want, after.n / after.want], click: around.max,
      steady: Math.max(steadyPre.max, steadyPost.max), model, sync,
      clips: await page.evaluate(() => window.OSCILLA.studio.model.timeline.clips
        .map((c) => [c.id, c.start, c.duration])) };
    return { ...H.verdict({
      sawtooth: was === 'sawtooth',
      lengthened: d.clips.some(([id, at, len]) => id === 'clip-1' && at === 0 && len === TONE_S),
      editInTone: post[1] < base + TONE_S - 0.05,
      tapped: before.n >= 0.9 * before.want && after.n >= 0.9 * after.want,
      sounds: afterDb > FLOOR_DB,
      level: Math.abs(afterDb - beforeDb - SQUARE_OVER_SAW_DB) <= LEVEL_DB,
      continued: resume.length === 1 && resume[0] >= ask.t && resume[0] < post[0],
      seamCovered: seam.length > 0 && seamDb.length === seam.length
        && span.n >= SEAM_SPAN_COVER * span.want,
      noGap: low[1] >= Math.min(beforeDb, afterDb) - SEAM_DB,
      noDouble: high[1] <= Math.max(beforeDb, afterDb) + SEAM_PEAK_DB,
      noClick: around.n > 0 && around.max <= CLICK_MAX * d.steady,
      model: model === 'square',
      inSync: sync.applied === sync.revision,
    }), ...d };
  },
  /** The next createBiquadFilter on the engine's context throws (one shot). */
  failNextBiquad: (page) => page.evaluate(() => {
    const ctx = window.OSCILLA.engine.ctx;
    ctx.createBiquadFilter = function failing() {
      delete ctx.createBiquadFilter;
      throw new Error('injected biquad failure');
    };
  }),
};

function defineChecks() {
  const checks = [];
  const def = (name, fn) => checks.push({ name, fn });

  def('stopped-not-applied', async ({ page }) => {
    await H.fresh(page);
    const rv = await H.runtime(page);
    const rev = await page.evaluate(() => window.OSCILLA.studio.store.getRevision());
    return { ...H.verdict({
      section: !!rv && rv.visible && rv.heading === 'Runtime',
      state: rv.state === 'not-applied' && /^Not applied · Nothing runs\. Press Play/.test(rv.text),
      desired: new RegExp(`^rev ${rev} · studio [0-9a-f]{8}$`).test(rv.rows.Desired || ''),
      applied: rv.rows.Applied === 'Nothing',
      noDiagnostics: rv.diagnostics.length === 0,
    }), rv };
  });

  def('play-running', async ({ page }) => {
    await H.fresh(page);
    await page.click('[data-osc="studio.play"]');
    const rv = await H.waitState(page, 'in-sync');
    const rev = await page.evaluate(() => window.OSCILLA.studio.store.getRevision());
    return { ...H.verdict({
      running: rv.state === 'in-sync' && rv.text === `Running · Revision ${rev} plays as edited.`,
      applied: new RegExp(`^rev ${rev} · plan [0-9a-f]{8} · \\d`).test(rv.rows.Applied || ''),
      lanes: rv.rows.Lanes === 'Filter 1 Cutoff',
      owned: /Filter 1 Cutoff/.test(rv.rows.Owned || ''),
      counts: rv.rows.Nodes === '6 ready · 0 degraded · 0 offline',
    }), rv, rev };
  });

  def('edit-in-sync', async ({ page }) => {
    const playing = await page.evaluate(() => window.OSCILLA.studio.transport.playing);
    if (!playing) {
      await H.fresh(page);
      await page.click('[data-osc="studio.play"]');
      await H.waitState(page, 'in-sync');
    }
    const r = await page.evaluate(() => window.OSCILLA.studio.store.dispatch({
      type: 'NODE_PARAM_SET', nodeId: 'filter-1', key: 'Q', value: 3 }));
    await H.frames(page);
    const rv = await H.runtime(page);
    return { ...H.verdict({
      edited: r.ok,
      inSync: rv.state === 'in-sync' && rv.text.includes(`Revision ${r.revision} plays`),
      applied: (rv.rows.Applied || '').startsWith(`rev ${r.revision} · `),
    }), rv, revision: r.revision };
  });

  def('presentation-edit', async ({ page }) => {
    await H.fresh(page);
    // The Basic Tone has no clips: with the loop on it keeps playing (else PLAY ends at once).
    await page.evaluate(() => {
      window.OSCILLA.app.studioLoadTemplate('basic-tone');
      window.OSCILLA.studio.store.dispatch({ type: 'LOOP_SET', enabled: true, start: 0,
        end: 4 });
    });
    await H.frames(page);
    await H.tap(page);
    await page.click('[data-osc="studio.play"]');
    await H.waitState(page, 'in-sync');
    // The tone is on the tap before anything is moved.
    await until(() => page.evaluate(() => window.__rtTap.some((c) => c.L.some((v) =>
      Math.abs(v) > 0.01))), { ms: 10000, what: 'presentation-edit: the Basic Tone reaches the '
      + 'output tap' });
    const before = await page.evaluate(() => {
      const s = window.OSCILLA.studio;
      const st = s.trace.steps();
      return { seq: st.length ? st[st.length - 1].seq : 0, applied: s.runtime.applied(),
        t: window.OSCILLA.engine.ctx.currentTime,
        pos: s.model.graph.nodes.find((n) => n.id === 'osc-1').position };
    });
    // One real pointer drag of the oscillator's card (the graph editor commits one NODE_MOVE)…
    const card = await page.evaluate(() => document.querySelector(
      '.osc-sg-node[data-node-id="osc-1"] .osc-sg-title').getBoundingClientRect().toJSON());
    const x = card.left + card.width / 2;
    const y = card.top + card.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i += 1) await page.mouse.move(x + 6 * i, y + 3 * i);
    await page.mouse.up();
    await H.frames(page);
    // … then the same commit repeatedly, one per frame.
    for (let i = 1; i <= 12; i += 1) {
      await page.evaluate((k) => {
        const s = window.OSCILLA.studio;
        const p = s.model.graph.nodes.find((n) => n.id === 'osc-1').position;
        s.store.dispatch({ type: 'NODE_MOVE', nodeId: 'osc-1', position: { x: p.x + 8,
          y: p.y + (k % 2 ? 8 : -8) } });
      }, i);
      await H.frames(page, 1);
    }
    // The tap holds the audio of the whole edit window before it is judged.
    // The window judged: from before the drag to the last move, and half a second at least.
    const moved = Math.max(before.t + 0.5,
      await page.evaluate(() => window.OSCILLA.engine.ctx.currentTime));
    await until(() => page.evaluate((t) => {
      const c = window.__rtTap[window.__rtTap.length - 1];
      return !!c && (c.f + c.L.length) / window.OSCILLA.engine.ctx.sampleRate >= t;
    }, moved), { ms: 10000, what: 'presentation-edit: the output tap recorded past the last '
      + 'move' });
    const after = await page.evaluate((seq) => {
      const s = window.OSCILLA.studio;
      const steps = s.trace.steps().filter((x) => x.seq > seq);
      const runtime = steps.filter((x) => x.owner === 'runtime');
      return { applied: s.runtime.applied(), revision: s.store.getRevision(),
        pos: s.model.graph.nodes.find((n) => n.id === 'osc-1').position,
        compiles: runtime.filter((x) => x.kind === 'compile').length,
        presentation: runtime.filter((x) => x.kind === 'apply'
          && x.outcome === 'presentation-only').length,
        otherRuntime: runtime.filter((x) => !(x.kind === 'apply'
          && x.outcome === 'presentation-only')).map((x) => `${x.kind}:${x.outcome}`),
        playing: s.transport.playing };
    }, before.seq);
    await H.select(page, []); // the drag selected the node; the Runtime section needs none
    const rv = await H.runtime(page);
    const audio = await H.steps(page, before.t, moved);
    const slope = (2 * Math.PI * 440 * audio.peak) / audio.sr;
    const ratio = slope > 0 ? audio.max / slope : Infinity;
    // One audio edit: exactly one compile.
    const audioEdit = await page.evaluate(() => {
      const s = window.OSCILLA.studio;
      const st = s.trace.steps();
      const seq = st[st.length - 1].seq;
      const r = s.store.dispatch({ type: 'NODE_PARAM_SET', nodeId: 'osc-1', key: 'detune',
        value: 5 });
      return { ok: r.ok, compiles: s.trace.steps().filter((x) => x.seq > seq
        && x.owner === 'runtime' && x.kind === 'compile').length };
    });
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    return { ...H.verdict({
      dragged: after.pos.x !== before.pos.x,
      noCompile: after.compiles === 0,
      noTransaction: after.otherRuntime.length === 0 && after.presentation >= 13,
      samePlan: after.applied.planHash === before.applied.planHash,
      appliedRevision: after.applied.revision === after.revision,
      running: rv.state === 'in-sync' && after.playing,
      audio: audio.n >= 0.4 * audio.sr && audio.peak > 0.01,
      noGlitch: ratio < CLICK_MAX,
      audioEditCompilesOnce: audioEdit.ok && audioEdit.compiles === 1,
    }), compiles: after.compiles, presentation: after.presentation,
    otherRuntime: after.otherRuntime.slice(0, 6), ratio: +ratio.toFixed(2), gaps: audio.gaps,
    samples: audio.n, peak: +audio.peak.toFixed(4), audioEdit };
  });

  def('refused-edit', async ({ page, browserName }) => {
    await H.fresh(page);
    await page.click('[data-osc="studio.play"]');
    await H.waitState(page, 'in-sync');
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
      selection: { nodes: ['filter-1'] } }));
    await H.frames(page);
    await H.failNextBiquad(page);
    const rev0 = await page.evaluate(() => window.OSCILLA.studio.store.getRevision());
    await page.selectOption('[data-osc="studio.inspector.param"][data-key="type"]', 'highpass');
    await H.frames(page);
    const after = await page.evaluate(() => ({
      revision: window.OSCILLA.studio.store.getRevision(),
      type: window.OSCILLA.studio.model.graph.nodes.find((n) => n.id === 'filter-1').params.type,
      status: (document.querySelector('[data-osc="studio.inspector.status"]') || {})
        .textContent || '',
    }));
    // Nothing selected: the Runtime section lists the refusal and names the node.
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'SELECTION_CHANGE',
      selection: {} }));
    await H.frames(page);
    const rv = await H.runtime(page);
    // Keyboard only: from the Inspector heading, Tab reaches the entity button; Enter selects.
    await page.evaluate(() => document.querySelector('[data-osc="studio.inspector.title"]')
      .focus());
    let reached = null;
    for (let i = 0; i < 4 && !reached; i += 1) {
      // WebKit's Tab skips buttons unless the user opts in; Alt+Tab is that opt-in (app.cjs).
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
      reached = await page.evaluate((sel) => {
        const a = document.activeElement;
        return a && a.closest(`${sel} [data-osc="studio.inspector.diagnostics"]`)
          && a.tagName === 'BUTTON' ? a.textContent : null;
      }, RT);
    }
    await page.screenshot({ path: path.join(OUT, `runtime-refused-${page.context().browser()
      .browserType().name()}.png`) });
    if (reached) await page.keyboard.press('Enter');
    await H.frames(page);
    const selected = await page.evaluate(() => ({
      nodes: [...window.OSCILLA.studio.selection.nodes],
      focus: document.activeElement === document.body ? 'body'
        : document.activeElement.getAttribute('data-osc'),
      title: document.querySelector('[data-osc="studio.inspector.title"]').textContent,
    }));
    const d = rv.diagnostics.find((t) => t.includes('edit-refused')) || '';
    return { ...H.verdict({
      refused: after.revision === rev0 && after.type === 'lowpass',
      statusWhy: /Edit refused: .*injected biquad failure.*\(edit-refused\)/.test(after.status),
      stillRunning: rv.state === 'in-sync',
      listed: /injected biquad failure.*\(edit-refused, transport\)/.test(d),
      names: rv.buttons.includes('Select Filter 1'),
      keyboard: reached === 'Select Filter 1',
      selects: selected.nodes.length === 1 && selected.nodes[0] === 'filter-1'
        && selected.title === 'Filter 1',
      focus: selected.focus === 'studio.inspector.title',
    }), after, rv, reached, selected };
  });

  def('failed-play', async ({ page }) => {
    await H.fresh(page);
    await H.recordLive(page);
    await H.failNextBiquad(page);
    await page.click('[data-osc="studio.play"]');
    const rv = await H.waitState(page, 'failed');
    const live = await H.live(page);
    // A working PLAY and STOP afterwards: Running, then Not applied again.
    await page.click('[data-osc="studio.play"]');
    const run = await H.waitState(page, 'in-sync');
    await page.click('[data-osc="studio.stop"]');
    const stopped = await H.waitState(page, 'not-applied');
    return { ...H.verdict({
      failed: rv.state === 'failed' && /^Failed · Play failed: injected biquad failure \(prepare-failed\)$/
        .test(rv.text) && rv.error,
      named: rv.buttons.includes('Select Filter 1'),
      announced: live.includes('live:Runtime: Failed'),
      recovered: run.state === 'in-sync' && run.diagnostics.length === 0,
      stopped: stopped.state === 'not-applied' && stopped.rows.Applied === 'Nothing',
    }), rv, live };
  });

  def('phone', async ({ browser, baseUrl, browserName }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
      isMobile: browserName !== 'firefox' });
    const page = await ctx.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: 'load' });
      await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
      await page.evaluate(() => { const a = window.OSCILLA.app; a.alerts = [];
        if (!a.safetyCollapsed) a.collapseSafety(); });
      await H.fresh(page);
      await page.evaluate(() => window.OSCILLA.app.studioSetSubview('inspector'));
      await H.frames(page);
      await page.evaluate((sel) => document.querySelector(sel).scrollIntoView(), RT);
      await page.evaluate((sel) => { document.querySelector(`${sel} details`).open = true; }, RT);
      await H.frames(page);
      const rv = await H.runtime(page);
      const fit = await page.evaluate((sel) => {
        const sec = document.querySelector(sel);
        const r = sec.getBoundingClientRect();
        return { left: r.left, right: r.right, vw: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
          overflow: [...sec.querySelectorAll('*')].some((el) => el.scrollWidth
            > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible') };
      }, RT);
      await page.screenshot({ path: path.join(OUT, `runtime-phone-${browserName}.png`) });
      return { ...H.verdict({
        shown: !!rv && rv.visible && rv.state === 'not-applied',
        within: fit.left >= 0 && fit.right <= fit.vw + 0.5 && fit.scroll <= fit.vw,
        noOverflow: !fit.overflow,
      }), rv, fit };
    } finally {
      await ctx.close();
    }
  });

  def('waveform-live', ({ page }) => H.waveformLive(page, 'waveform-live'));

  def('waveform-live-phone', async ({ browser, baseUrl, browserName }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
      isMobile: browserName !== 'firefox' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    try {
      await page.goto(baseUrl, { waitUntil: 'load' });
      await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
      await page.evaluate(() => { const a = window.OSCILLA.app; a.alerts = [];
        if (!a.safetyCollapsed) a.collapseSafety(); });
      return await H.waveformLive(page, 'waveform-live-phone');
    } finally {
      await ctx.close();
    }
  });

  def('trace-edit', async ({ page }) => {
    await H.fresh(page);
    await page.click('[data-osc="studio.play"]');
    await H.waitState(page, 'in-sync');
    const r = await page.evaluate(() => window.OSCILLA.studio.store.dispatch({
      type: 'NODE_PARAM_SET', nodeId: 'osc-1', key: 'detune', value: 7 }));
    await H.frames(page);
    await H.openFirstOp(page);
    const tr = await H.trace(page);
    const first = tr.ops[0] || { steps: [] };
    const has = (re) => first.steps.some((x) => re.test(x));
    await H.select(page, ['osc-1']);
    const node = await H.trace(page);
    const seam = await page.evaluate(() => {
      const t = window.OSCILLA.studio.trace;
      return { size: t.stats().size, frozen: Object.isFrozen(t.steps()[0]) };
    });
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    return { ...H.verdict({
      section: !!tr && tr.visible && tr.heading === 'Trace' && tr.list === 'OL',
      newest: new RegExp(`^op-\\d+ · Change .+ Detune · committed, revision ${r.revision}$`)
        .test(first.summary || ''),
      keyboardOpen: first.open === true,
      compiled: has(new RegExp(`^runtime compile: compiled · rev ${r.revision} · `
        + 'plan [0-9a-f]{8}')),
      applied: has(new RegExp(`^runtime apply: applied · rev ${r.revision} · at [\\d.]+ s`)),
      scheduled: has(new RegExp(`^runtime param: scheduled · rev ${r.revision} · .+ Detune `
        + '7 cents, at [\\d.]+ s, via glide$')),
      admitted: has(/^transport admit: admitted/),
      filtered: !!node && node.ops.length >= 1 && node.ops[0].summary === first.summary
        && !node.ops.some((o) => /transport play/.test(o.summary)),
      unfilteredHasPlay: tr.ops.some((o) => /transport play · playing/.test(o.summary)),
      seam: seam.size > 0 && seam.frozen,
    }), first, nodeOps: node && node.ops.map((o) => o.summary), r: r.revision };
  });

  def('trace-stopped', async ({ page }) => {
    await H.fresh(page);
    const r = await page.evaluate(() => window.OSCILLA.studio.store.dispatch({
      type: 'NODE_PARAM_SET', nodeId: 'osc-1', key: 'detune', value: 3 }));
    await H.frames(page);
    await H.openFirstOp(page);
    const first = (await H.trace(page)).ops[0] || { steps: [] };
    return { ...H.verdict({
      committed: /committed, revision \d+$/.test(first.summary || ''),
      notApplied: first.steps.some((x) => new RegExp(`^transport admit: not-applied · rev `
        + `${r.revision} · playing false`).test(x)),
      noRuntime: !first.steps.some((x) => /^runtime /.test(x)),
    }), first };
  });

  def('trace-refused', async ({ page }) => {
    await H.fresh(page);
    await page.click('[data-osc="studio.play"]');
    await H.waitState(page, 'in-sync');
    await H.select(page, ['filter-1']);
    await H.failNextBiquad(page);
    await page.selectOption('[data-osc="studio.inspector.param"][data-key="type"]', 'highpass');
    await H.frames(page);
    await H.openFirstOp(page);
    const tr = await H.trace(page);
    const first = tr.ops[0] || { steps: [] };
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    return { ...H.verdict({
      listed: /^op-\d+ · Change .+ · refused \(prepare-failed\)$/.test(first.summary || ''),
      runtime: first.steps.some((x) => /^runtime apply: refused \(prepare-failed\)/.test(x)
        && /injected biquad failure/.test(x)),
      transport: first.steps.some((x) => /^transport admit: refused \(edit-refused\)/.test(x)),
      store: first.steps.some((x) => /^store commit: refused/.test(x)),
      nothingApplied: !first.steps.some((x) => /: applied|: scheduled/.test(x)),
    }), first };
  });

  def('trace-phone', async ({ browser, baseUrl, browserName }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
      isMobile: browserName !== 'firefox' });
    const page = await ctx.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: 'load' });
      await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
      await page.evaluate(() => { const a = window.OSCILLA.app; a.alerts = [];
        if (!a.safetyCollapsed) a.collapseSafety(); });
      await H.fresh(page);
      await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_PARAM_SET',
        nodeId: 'osc-1', key: 'detune', value: 5 }));
      await page.evaluate(() => window.OSCILLA.app.studioSetSubview('inspector'));
      await H.frames(page);
      await page.evaluate((sel) => document.querySelector(sel).scrollIntoView(), TR);
      // The list's own disclosure, then the first operation (the list is closed by default).
      await page.evaluate((sel) => { document.querySelector(`${sel} details`).open = true;
        const first = '[data-osc="studio.inspector.traceOps"] details';
        document.querySelector(first).open = true; }, TR);
      await H.frames(page);
      const tr = await H.trace(page);
      const fit = await page.evaluate((sel) => {
        const sec = document.querySelector(sel);
        const r = sec.getBoundingClientRect();
        return { left: r.left, right: r.right, vw: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
          overflow: [...sec.querySelectorAll('*')].some((el) => el.getBoundingClientRect().right
            > r.right + 0.5 || (el.scrollWidth > el.clientWidth + 1
              && getComputedStyle(el).overflowX !== 'visible')) };
      }, TR);
      await page.screenshot({ path: path.join(OUT, `trace-phone-${browserName}.png`) });
      return { ...H.verdict({
        shown: !!tr && tr.visible && tr.ops.length > 0 && tr.ops[0].open,
        within: fit.left >= 0 && fit.right <= fit.vw + 0.5 && fit.scroll <= fit.vw,
        noOverflow: !fit.overflow,
      }), fit, first: tr && tr.ops[0] };
    } finally {
      await ctx.close();
    }
  });

  def('trace-themes', async ({ page, browserName }) => {
    await H.fresh(page);
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_PARAM_SET',
      nodeId: 'osc-1', key: 'detune', value: 4 }));
    await H.frames(page);
    await page.evaluate((sel) => { document.querySelector(`${sel} details`).open = true; }, TR);
    const measure = () => page.evaluate((sel) => {
      const parse = (x) => (x.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
      const lum = ([r, g, b]) => {
        const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92
          : ((x + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05); };
      const bgOf = (el) => {
        for (let e = el; e; e = e.parentElement) {
          const c = parse(getComputedStyle(e).backgroundColor);
          if (c.length === 3 || (c.length === 4 && c[3] > 0.9)) return c.slice(0, 3);
        }
        return [255, 255, 255];
      };
      const sec = document.querySelector(sel);
      const els = [sec.querySelector('summary'), sec.querySelector('details li'),
        sec.querySelector('p')];
      return Math.min(...els.map((el) => ratio(parse(getComputedStyle(el).color).slice(0, 3),
        bgOf(el))));
    }, TR);
    const dark = await measure();
    const theme = (t) => page.evaluate((x) => {
      if (window.OSCILLA.app.theme !== x) window.OSCILLA.app.toggleTheme();
    }, t);
    await theme('light');
    // The controls' 0.12 s colour transitions: wait until the light theme is applied and no
    // finite animation (a transition; a looping animation never ends) is still running.
    await until(() => page.evaluate(() => window.OSCILLA.app.theme === 'light'
      && document.getAnimations().every((a) => a.playState !== 'running'
        || a.effect.getComputedTiming().endTime === Infinity)),
    { ms: 5000, what: 'the light theme applied and its colour transitions finished' });
    const light = await measure();
    await page.screenshot({ path: path.join(OUT, `trace-light-${browserName}.png`) });
    await theme('dark');
    return { ...H.verdict({ dark: dark >= 4.5, light: light >= 4.5 }), dark, light };
  });

  def('trace-one-fill', async ({ page }) => {
    await H.fresh(page);
    await page.click('[data-osc="studio.play"]');
    await H.waitState(page, 'in-sync');
    const r = await page.evaluate(() => new Promise((resolve) => {
      const list = document.querySelector('[data-osc="studio.inspector.traceOps"]');
      const seen = [];
      // One callback per batch of DOM changes: a fill is one batch, read once it is done.
      const obs = new MutationObserver(() => {
        seen.push(list.querySelector('summary').textContent);
      });
      obs.observe(list, { childList: true });
      window.OSCILLA.studio.store.dispatch({ type: 'NODE_PARAM_SET', nodeId: 'osc-1',
        key: 'detune', value: 11 });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        obs.disconnect();
        resolve(seen);
      }));
    }));
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    return { ...H.verdict({
      once: r.length === 1,
      complete: /Detune · committed, revision \d+$/.test(r[0] || ''),
    }), r };
  });

  // The live visual audit of 2026-11-11 (finding 6, oscilla-c3's amendment): the Trace list is a
  // closed disclosure whose summary names the count, and no operation reads "null".
  def('trace-collapsed', async ({ browser, baseUrl }) => {
    // A page of its own: the default state, not one an earlier check opened.
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await ctx.newPage();
    try {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
    await H.fresh(page);
    await page.click('[data-osc="studio.play"]');
    await H.waitState(page, 'in-sync');
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    await H.frames(page);
    const r = await page.evaluate((sel) => {
      const d = document.querySelector(`${sel} details`);
      return { open: d.open, summary: d.querySelector('summary').textContent,
        ops: [...document.querySelectorAll('[data-osc="studio.inspector.traceOps"] summary')]
          .map((x) => x.textContent) };
    }, TR);
    return { ...H.verdict({
      closed: r.open === false,
      counted: /^Operace \(\d+\)$/.test(r.summary) && Number(r.summary.match(/\d+/)[0]) >= 1,
      noNull: r.ops.length >= 1 && !r.ops.some((t) => /null|undefined/.test(t)),
    }), r };
    } finally {
      await ctx.close();
    }
  });

  def('trace-focus', async ({ page }) => {
    await H.fresh(page);
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'NODE_PARAM_SET',
      nodeId: 'osc-1', key: 'detune', value: 1 }));
    await H.frames(page);
    await page.evaluate((sel) => { document.querySelector(`${sel} details`).open = true; }, TR);
    await page.focus(`${TR} [data-osc="studio.inspector.traceOps"] summary`);
    const before = await page.evaluate(() => document.activeElement.getAttribute('data-key'));
    for (let i = 0; i < 13; i += 1) {
      await page.evaluate((v) => window.OSCILLA.studio.store.dispatch({ type: 'NODE_PARAM_SET',
        nodeId: 'osc-1', key: 'detune', value: v }), i + 2);
    }
    await H.frames(page);
    const after = await page.evaluate(() => ({
      body: document.activeElement === document.body,
      osc: document.activeElement.getAttribute('data-osc'),
      listed: [...document.querySelectorAll('[data-osc="studio.inspector.traceOps"] summary')]
        .length,
    }));
    return { ...H.verdict({
      focusedOp: /^trace:op-\d+$/.test(before || ''),
      notBody: !after.body,
      heading: after.osc === 'studio.inspector.title',
      capped: after.listed === 12,
    }), before, after };
  });

  def('screenshots', async ({ page, browserName }) => {
    await H.fresh(page);
    await page.click('[data-osc="studio.play"]');
    await H.waitState(page, 'in-sync');
    await page.evaluate((sel) => { document.querySelector(`${sel} details`).open = true; }, RT);
    await H.frames(page);
    await page.screenshot({ path: path.join(OUT, `runtime-desktop-${browserName}.png`) });
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    return { ok: true };
  });

  def('no-console-errors', async ({ errors }) => ({ ok: errors.length === 0,
    errors: errors.slice(0, 8) }));
  return checks;
}

async function runOne(browserName, baseUrl) {
  const browser = await playwright[browserName].launch(LAUNCH[browserName]);
  const context = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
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
    const t0 = Date.now();
    try {
      const v = await Promise.race([
        fn({ page, context, browser, errors, browserName, baseUrl }),
        sleep(60000).then(() => ({ ok: false, detail: 'timeout 60 s' })),
      ]);
      results[name] = { ...v, ms: Date.now() - t0 };
    } catch (e) {
      results[name] = { ok: false, detail: String(e.message || e).split('\n')[0],
        ms: Date.now() - t0 };
    }
  }
  try {
    await page.evaluate(() => window.OSCILLA.app.studioStop());
  } catch { /* page gone */ }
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
  const all = {};
  let failed = 0;
  for (const b of BROWSERS) {
    const key = `${b}/file`;
    const t0 = Date.now();
    const res = await runOne(b, pathToFileURL(DIST).href);
    all[key] = res;
    const names = Object.keys(res);
    RUN.reportLeg({ leg: key, checks: names.length });
    const bad = names.filter((n) => !res[n].ok);
    failed += bad.length;
    console.log(`${bad.length ? 'FAIL' : 'PASS'} ${key}/v31-studio-runtime: ${names.length
      - bad.length}/${names.length} checks (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    for (const n of bad) {
      const why = res[n].failed ? `failed [${res[n].failed.join(', ')}] ` : '';
      console.log(`   x ${n}: ${why}${JSON.stringify(res[n]).slice(0, 1200)}`);
    }
  }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, `${JSON.stringify(all, null, 2)}\n`);
  process.exit(failed ? 1 : 0);
})();
