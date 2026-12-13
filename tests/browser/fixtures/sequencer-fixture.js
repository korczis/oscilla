// Fixture for tests/browser/sequencer.cjs. Bundled with esbuild (IIFE) and injected into a blank
// page; it exposes window.seqFixture so the test drives the real modules in a real browser.

import { referenceSequence, createSequence, addBlock } from '../../../src/js/sequencer/model.js';
import {
  renderSequenceOffline,
  buildTimeline,
  compileSequence,
  automationValueAt,
  STOP_RAMP_S,
  STOP_PAD_S,
  EDGE_S,
} from '../../../src/js/sequencer/compiler.js';
import { createSequencerEditor } from '../../../src/js/sequencer/editor.js';
import { mount as mountSequencerPanel } from '../../../src/js/labs/sequencer-panel.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Deadline poll: wait until cond() holds or ms pass; returns the wall time waited (ms). */
async function until(cond, ms) {
  const t0 = performance.now();
  while (!cond() && performance.now() - t0 < ms) await sleep(5);
  return Math.round(performance.now() - t0);
}
// Named deadlines of the realtime checks: generous on purpose, since each poll returns as soon
// as its condition holds. A starved audio thread (load 25 on the shared Mac) delivered the
// first 900 ms of playback and the `ended` events of a stop several hundred ms late.
const PLAY_DEADLINE_MS = 10000;
const TEARDOWN_DEADLINE_MS = 5000;

// ---------------------------------------------------------------- source instrumentation
// Wrap OscillatorNode start/stop and count `ended`: a source is live from start() until ended.
const probe = { started: 0, ended: 0, stopCalls: 0, live: new Set(), maxLive: 0, recent: [] };
const stopTimes = new WeakMap(); // the last time each source was told to stop (C011 seq-loop-cap)
const origStart = OscillatorNode.prototype.start;
const origStop = OscillatorNode.prototype.stop;
OscillatorNode.prototype.start = function start(...args) {
  probe.started += 1;
  probe.live.add(this);
  probe.maxLive = Math.max(probe.maxLive, probe.live.size);
  probe.recent.push(this);
  this.addEventListener('ended', () => {
    probe.ended += 1;
    probe.live.delete(this);
  });
  return origStart.apply(this, args);
};
OscillatorNode.prototype.stop = function stop(...args) {
  probe.stopCalls += 1;
  stopTimes.set(this, args.length ? args[0] : this.context.currentTime);
  return origStop.apply(this, args);
};

function probeSnapshot() {
  return {
    started: probe.started,
    ended: probe.ended,
    live: probe.live.size,
    maxLive: probe.maxLive,
    stopCalls: probe.stopCalls,
  };
}

function resetProbe() {
  probe.started = 0;
  probe.ended = 0;
  probe.stopCalls = 0;
  probe.maxLive = probe.live.size;
  probe.recent = [];
}

function timelineSummary(tl) {
  return {
    duration: tl.duration,
    sampleRate: tl.sampleRate,
    blocks: tl.blocks.map((b) => ({
      id: b.id,
      type: b.type,
      kind: b.kind,
      start: b.start,
      end: b.end,
      freq: b.freq ?? null,
      f0: b.f0 ?? null,
      f1: b.f1 ?? null,
      curve: b.curve ?? null,
      steps: b.steps ? b.steps.map((s) => ({ start: s.start, end: s.end, f: s.f })) : null,
      windows: b.windows,
    })),
  };
}

function modulatedSequence(sampleRate) {
  let m = referenceSequence({ sampleRate });
  m = addBlock(m, 'siren', { durationMs: 300, sampleRate });
  m = addBlock(m, 'am', { durationMs: 300, sampleRate });
  m = addBlock(m, 'fm', { durationMs: 300, sampleRate });
  m = addBlock(m, 'random', { durationMs: 300, sampleRate });
  m = addBlock(m, 'burst', { durationMs: 300, sampleRate });
  return m;
}

// ---------------------------------------------------------------- offline rendering

async function renderReference(sampleRate) {
  const model = referenceSequence({ sampleRate });
  const { buffer } = await renderSequenceOffline(model, OfflineAudioContext, { sampleRate });
  return {
    samples: Array.from(buffer.getChannelData(0)),
    timeline: timelineSummary(buildTimeline(model, { sampleRate })),
    edgeS: EDGE_S,
  };
}

async function renderModulated(sampleRate) {
  const model = modulatedSequence(sampleRate);
  const { buffer } = await renderSequenceOffline(model, OfflineAudioContext, { sampleRate });
  return {
    samples: Array.from(buffer.getChannelData(0)),
    timeline: timelineSummary(buildTimeline(model, { sampleRate })),
    edgeS: EDGE_S,
  };
}

/**
 * Render offline and stop the voice at `stopAt`, optionally with the cancelAndHoldAtTime path
 * disabled (the Firefox path). Where OfflineAudioContext.suspend exists (Chromium) the context
 * is suspended at the render quantum containing stopAt and stop() runs mid-render, exactly like
 * a realtime stop in the middle of a ramp. Elsewhere (Firefox) stop() is scheduled before
 * rendering ("pre-scheduled"); the realtime capture test covers the mid-render case there.
 */
async function renderStopped(sampleRate, stopAt, { forceFallback = false } = {}) {
  const model = modulatedSequence(sampleRate);
  const tl = buildTimeline(model, { sampleRate });
  const length = Math.ceil((tl.duration + 0.2) * sampleRate);
  const ctx = new OfflineAudioContext({ numberOfChannels: 1, length, sampleRate });
  const saved = AudioParam.prototype.cancelAndHoldAtTime;
  const native = typeof saved === 'function';
  const doStop = (voice, t) => {
    if (forceFallback && native) AudioParam.prototype.cancelAndHoldAtTime = undefined;
    try {
      voice.stop(t);
    } finally {
      if (forceFallback && native) AudioParam.prototype.cancelAndHoldAtTime = saved;
    }
  };
  const voice = compileSequence(model, ctx, ctx.destination, 0, { timers: null });
  const midRender = typeof ctx.suspend === 'function';
  let actual = stopAt;
  // The mid-render stop's chain (suspend, stop, resume) is awaited after the render, and then
  // the voice's end: its sources fire `ended` in tasks after the render resolves.
  let midStop = Promise.resolve();
  if (midRender) {
    const tq = (Math.floor((stopAt * sampleRate) / 128) * 128) / sampleRate;
    midStop = ctx.suspend(tq).then(() => {
      actual = ctx.currentTime;
      doStop(voice, actual);
      return ctx.resume();
    });
  } else {
    doStop(voice, stopAt);
  }
  const buffer = await ctx.startRendering();
  await midStop;
  await until(() => voice.ended, PLAY_DEADLINE_MS);
  const env = voice.events.filter((e) => e.kind === 'gain');
  return {
    samples: Array.from(buffer.getChannelData(0)),
    timeline: timelineSummary(tl),
    stopAt: actual,
    midRender,
    envAtStop: automationValueAt(env, actual, 1),
    nativeHold: native,
    usedFallback: forceFallback || !native,
    stopRampS: STOP_RAMP_S,
    stopPadS: STOP_PAD_S,
    voiceEnded: voice.ended,
    nodes: voice.activeNodeCount,
  };
}

// ---------------------------------------------------------------- realtime

let rt = null;

async function realtimeSetup() {
  if (rt) return true;
  const ctx = new AudioContext();
  await ctx.resume();
  const master = ctx.createGain();
  master.gain.value = 0.05;
  master.connect(ctx.destination);
  const editor = createSequencerEditor({
    model: modulatedSequence(ctx.sampleRate),
    engine: { ctx, destination: master, resume: () => ctx.resume() },
  });
  rt = { ctx, master, editor };
  return { state: ctx.state, sampleRate: ctx.sampleRate };
}

/** Everything the editor started is gone: no live source, no voice, no node, not playing. */
function torn(editor) {
  const st = editor.stats();
  return probe.live.size === 0 && st.voices === 0 && st.activeNodeCount === 0 && !editor.playing;
}

async function stopMidPlay(playMs) {
  const { editor, ctx } = rt;
  resetProbe();
  editor.setLoop(false);
  const t0 = ctx.currentTime;
  editor.play();
  // Condition, not wall time: under load the audio clock can lag the page clock, so wait until
  // the context itself has played playMs (deadline PLAY_DEADLINE_MS) before reading `during`.
  await until(() => ctx.currentTime - t0 >= playMs / 1000 && probe.live.size > 0,
    PLAY_DEADLINE_MS);
  const during = { ...probeSnapshot(), stats: editor.stats(), ctxAdvanced: ctx.currentTime - t0 };
  editor.stop();
  const waitedMs = await until(() => torn(editor), TEARDOWN_DEADLINE_MS);
  return { during, after: { ...probeSnapshot(), stats: editor.stats(), playing: editor.playing, waitedMs } };
}

/**
 * Restart n times, gapMs apart. Growth means a source or voice of an earlier pass outlives the
 * restarts after it, so each restart is judged by what remains of the earlier passes once their
 * stop has had time to complete: after the gap, wait (deadline settleMs) until every source that
 * was live before this restart has fired `ended`, then count the live sources this restart did
 * not start (`foreign`, 0 without growth) and the editor's voices (1 without growth). The stop
 * fades for STOP_RAMP_S + STOP_PAD_S, but under load the browser can deliver `ended` much later;
 * a count taken before that delivery measures event latency, not growth. The unsettled counts
 * (`rawLive`, `rawVoices`) are kept for the failure detail. A source that is never stopped never
 * fires `ended`: its settle times out and it stays foreign in every later restart.
 */
async function restartMany(n, gapMs, settleMs = 1000) {
  const { editor } = rt;
  resetProbe();
  const perRestart = [];
  for (let i = 0; i < n; i++) {
    const earlier = new Set(probe.live);
    editor.restart();
    const mine = new Set([...probe.live].filter((s) => !earlier.has(s)));
    // The next restart comes gapMs later on the sequencer's own (audio) clock: the restart pace
    // is the stimulus, and a starved runner's wall clock would squeeze it in audio time.
    const due = rt.ctx.currentTime + gapMs / 1000;
    await until(() => rt.ctx.currentTime >= due, PLAY_DEADLINE_MS);
    const rawLive = probe.live.size;
    const rawVoices = editor.stats().voices;
    const settledMs = await until(() => [...earlier].every((s) => !probe.live.has(s)), settleMs);
    perRestart.push({
      started: mine.size,
      live: probe.live.size,
      foreign: [...probe.live].filter((s) => !mine.has(s)).length,
      voices: editor.stats().voices,
      rawLive,
      rawVoices,
      settledMs,
    });
  }
  const beforeStop = probeSnapshot();
  editor.stop();
  const waitedMs = await until(() => torn(editor), settleMs);
  return { perRestart, beforeStop, after: { ...probeSnapshot(), stats: editor.stats(), waitedMs } };
}

async function loopThenStop(waitMs) {
  const { editor, ctx } = rt;
  resetProbe();
  const saved = editor.serialize();
  editor.load(
    createSequence(
      {
        loop: true,
        blocks: [
          { type: 'tone', durationMs: 100, params: { freq: 500 } },
          { type: 'am', durationMs: 100, params: { freq: 700, modFreq: 20 } },
          { type: 'sweep', durationMs: 100, params: { start: 300, end: 900 } },
        ],
      },
      { sampleRate: ctx.sampleRate },
    ),
  );
  const t0 = ctx.currentTime;
  editor.play();
  // The loop has played waitMs of audio-clock time (it wraps every 300 ms), not of page time.
  await until(() => ctx.currentTime - t0 >= waitMs / 1000, PLAY_DEADLINE_MS);
  const during = { ...probeSnapshot(), stats: editor.stats(), playing: editor.playing };
  editor.stop();
  const waitedMs = await until(() => torn(editor), TEARDOWN_DEADLINE_MS);
  const after = { ...probeSnapshot(), stats: editor.stats(), playing: editor.playing, waitedMs };
  editor.load(saved);
  return { during, after };
}

const RECORDER = `
class SeqRecorder extends AudioWorkletProcessor {
  // Under load Chromium can report a stale currentFrame (F, F, F+256 over three calls, each
  // with fresh input); count quanta independently so no chunk overwrites another.
  constructor() { super(); this.next = -1; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    const frame = this.next < 0 ? currentFrame : Math.max(currentFrame, this.next);
    this.next = frame + (ch ? ch.length : 128);
    if (ch) this.port.postMessage({ frame, data: ch.slice(0) });
    return true;
  }
}
registerProcessor('seq-recorder', SeqRecorder);
`;

/**
 * Realtime stop capture: a dense 200 Hz pulse train (8 ms pulses, no pause, so the envelope is
 * ramping about half of the time) is stopped `runs` times at varying moments; an AudioWorklet
 * records every rendered quantum. Returns, per run, the largest one-sample step over the whole
 * contiguous capture (pulse edges + the stop fade) and the envelope value at the stop time.
 */
async function realtimeStopCapture(runs, { forceFallback = false } = {}) {
  const ctx = rt.ctx;
  if (!rt.recorder) {
    const url = URL.createObjectURL(new Blob([RECORDER], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    const rec = new AudioWorkletNode(ctx, 'seq-recorder', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    const mute = ctx.createGain();
    mute.gain.value = 0;
    rec.connect(mute);
    mute.connect(ctx.destination);
    rt.recorder = { rec, mute, chunks: [] };
    rec.port.onmessage = (e) => rt.recorder.chunks.push(e.data);
  }
  const { rec } = rt.recorder;
  const model = createSequence(
    {
      blocks: [{ type: 'pulse', durationMs: 3000, params: { freq: 200, pulseMs: 8, pauseMs: 0 } }],
    },
    { sampleRate: ctx.sampleRate },
  );
  const saved = AudioParam.prototype.cancelAndHoldAtTime;
  const native = typeof saved === 'function';
  const out = [];
  for (let i = 0; i < runs; i++) {
    rt.recorder.chunks = [];
    const t0 = ctx.currentTime + 0.05;
    const voice = compileSequence(model, ctx, rec, t0, {});
    // Stop at a run-dependent point of the voice on its own (audio) clock: 110 ms in, 13 ms
    // later each run, wherever the wall clock of a starved runner has got to.
    await until(() => ctx.currentTime >= t0 + 0.11 + i * 0.013, PLAY_DEADLINE_MS);
    if (forceFallback && native) AudioParam.prototype.cancelAndHoldAtTime = undefined;
    try {
      voice.stop();
    } finally {
      if (forceFallback && native) AudioParam.prototype.cancelAndHoldAtTime = saved;
    }
    const env = voice.events.filter((e) => e.kind === 'gain');
    const envAtStop = automationValueAt(env, voice.stopTime - voice.t0, 1);
    // Deadline poll instead of a fixed sleep: wait until the voice has ended, its nodes are
    // gone and the capture covers 100 ms past the stop (1 s deadline). endedAfter is the audio
    // time from the stop to the moment the end was observed.
    let endedAudio = null;
    await until(() => {
      if (voice.ended && endedAudio === null) endedAudio = ctx.currentTime;
      const last = rt.recorder.chunks[rt.recorder.chunks.length - 1];
      // Also wait for at least 100 ms of captured audio: on a busy runner worklet chunks can
      // arrive late, and the check needs a meaningful capture, not just the last chunk.
      const total = rt.recorder.chunks.reduce((n, c) => n + c.data.length, 0);
      return voice.ended && voice.activeNodeCount === 0 && last
        && (last.frame + last.data.length) / ctx.sampleRate >= voice.stopTime + 0.1
        && total > 0.1 * ctx.sampleRate;
    }, 2000);
    const chunks = rt.recorder.chunks;
    let maxStep = 0;
    let gaps = 0;
    let frames = 0;
    let prev = null;
    let prevFrame = null;
    for (const c of chunks) {
      const contiguous = prevFrame !== null && c.frame === prevFrame;
      if (prevFrame !== null && !contiguous) gaps += 1;
      for (let k = 0; k < c.data.length; k++) {
        const x = c.data[k];
        if (prev !== null && (k > 0 || contiguous)) maxStep = Math.max(maxStep, Math.abs(x - prev));
        prev = x;
      }
      frames += c.data.length;
      prevFrame = c.frame + c.data.length;
    }
    out.push({
      maxStep,
      gaps,
      frames,
      envAtStop,
      ended: voice.ended,
      endedAfter: endedAudio === null ? null : endedAudio - voice.stopTime,
      nodes: voice.activeNodeCount,
      usedFallback: forceFallback || !native,
    });
  }
  return { sampleRate: ctx.sampleRate, runs: out };
}

// ---------------------------------------------------------------- C011 seq-loop-cap
// The real sequencer panel on a minimal shell (its transport controls and message line), with
// the adapter's read-only continuousAllowed(). Without the permission a loop may sound up to
// LOOP_CAP_S (30 s) since play(). A first pass longer than that is cut at play(), so the stop
// times the scheduler gave its oscillators (nodeStopMax, from the wrapped stop()) show it at
// once; for shorter passes the editor's forecast (loopSchedule) says where the loop ends, which
// is what the check reads instead of waiting 30 s (the unit test runs the whole loop on a fake
// clock).

let capLab = null;

function loopCapStart(blocksMs) {
  const { ctx, master } = rt;
  resetProbe();
  const root = document.createElement('div');
  root.innerHTML = '<button type="button" id="osc-seq-play" aria-pressed="false">Play</button>'
    + '<button type="button" id="osc-seq-record" aria-label="Loop sequence" '
    + 'aria-pressed="false"></button><p data-osc="seq.message" role="status"></p>';
  document.body.appendChild(root);
  const perm = { allowed: false };
  const lab = mountSequencerPanel(root, {
    getContext: () => ctx,
    getDestination: () => master,
    getSampleRate: () => ctx.sampleRate,
    continuousAllowed: () => perm.allowed,
  });
  capLab = { lab, root, perm };
  const ed = lab.editor;
  ed.load(createSequence({
    loop: true,
    blocks: blocksMs.map((ms, i) => ({ type: 'tone', durationMs: ms, params: { freq: 440 + 110 * i } })),
  }, { sampleRate: ctx.sampleRate }));
  const loopBtn = root.querySelector('#osc-seq-record');
  loopBtn.click(); // the Loop control: off, then on again (the flag is the model's)
  const offAfterClick = ed.model.loop;
  loopBtn.click();
  const played = ed.play();
  lab.render();
  const stops = probe.recent.map((s) => (stopTimes.has(s) ? stopTimes.get(s) : Infinity));
  return {
    played,
    nodeStopMax: stops.length ? Math.max(...stops) : null,
    notice: ed.loopNotice,
    message: root.querySelector('[data-osc="seq.message"]').textContent,
    offAfterClick,
    loop: ed.model.loop,
    passS: ed.totalDurationS,
    schedule: ed.loopSchedule(),
    title: loopBtn.getAttribute('title'),
    pressed: loopBtn.getAttribute('aria-pressed'),
    live: probe.live.size,
    stats: ed.stats(),
  };
}

/** Withdraw-then-allow round: the title follows the permission; then stop. */
function loopCapStop() {
  const { lab, root, perm } = capLab;
  const ed = lab.editor;
  const loopBtn = root.querySelector('#osc-seq-record');
  perm.allowed = true;
  lab.render();
  const allowed = { schedule: ed.loopSchedule(), title: loopBtn.getAttribute('title') };
  perm.allowed = false;
  ed.followPermission();
  lab.render();
  const withdrawn = { playing: ed.playing, schedule: ed.loopSchedule(),
    title: loopBtn.getAttribute('title') };
  ed.stop();
  return { allowed, withdrawn };
}

function loopCapTorn() {
  return capLab ? { torn: torn(capLab.lab.editor), live: probe.live.size,
    stats: capLab.lab.editor.stats() } : null;
}

function loopCapDispose() {
  if (!capLab) return null;
  capLab.lab.dispose();
  capLab.root.remove();
  capLab = null;
  return probeSnapshot();
}

async function realtimeTeardown() {
  if (!rt) return null;
  rt.editor.dispose();
  rt.master.disconnect();
  if (rt.recorder) {
    rt.recorder.rec.port.onmessage = null;
    rt.recorder.rec.disconnect();
    rt.recorder.mute.disconnect();
  }
  await rt.ctx.close();
  rt = null;
  return probeSnapshot();
}

window.seqFixture = {
  renderReference,
  renderModulated,
  renderStopped,
  realtimeSetup,
  stopMidPlay,
  restartMany,
  loopThenStop,
  realtimeStopCapture,
  realtimeTeardown,
  loopCapStart,
  loopCapStop,
  loopCapTorn,
  loopCapDispose,
  probeSnapshot,
  hasCancelAndHold: () => typeof AudioParam.prototype.cancelAndHoldAtTime === 'function',
};
window.seqFixtureReady = true;
