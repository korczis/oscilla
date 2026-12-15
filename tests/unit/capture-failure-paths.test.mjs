// T034 (hardening S7): the microphone capture io decides device loss and track release in unit
// tests, not only in the browser. Before: removing the `opened.onEnded = ...` wiring or the
// track.onended handler, or stopStreamTracks(stream) from the input's close(), failed no unit
// test (the browser check runs on loopback, where openTrackCount is always 0).
// - A track that ends by itself (unplugged, permission revoked) reports MIC_DISCONNECTED, which
//   interrupts and releases: no node, no live tap, no live track, the pending capture rejected.
// - cancel() and an abort while a capture is pending leave every track `ended`.
import test from 'node:test';
import assert from 'node:assert/strict';

import { rig, settle, until } from './fixtures/capture-rig.mjs';

/** The rig's context has no analyser; the live tap needs one (analysis only, never routed). */
function withAnalyser(r) {
  r.ctx.createAnalyser = () => ({ connect() {}, disconnect() {}, fftSize: 0,
    smoothingTimeConstant: 0, minDecibels: 0, maxDecibels: 0 });
  return r;
}

test('T034: a track that ends under the open live tap reports MIC_DISCONNECTED and releases all',
  async () => {
    const r = withAnalyser(rig());
    let closedWith = null;
    await r.io.openLiveTap({ onClosed: (reason) => { closedWith = reason; } });
    assert.equal(r.io.liveTapOpen, true, 'the tap is open');
    assert.equal(r.io.openTrackCount, 1, 'one live track');
    assert.ok(r.io.activeNodeCount > 0, 'the io owns nodes');
    assert.equal(typeof r.track.onended, 'function', 'the track has an end handler');
    r.track.readyState = 'ended';
    r.track.onended();
    assert.equal(r.io.activeNodeCount, 0, 'no node is left');
    assert.equal(r.io.openTrackCount, 0, 'no track is left live');
    assert.equal(r.io.liveTapOpen, false, 'the tap is closed');
    assert.equal(closedWith, 'track-ended', 'the tap owner is told why');
    assert.equal(r.engine.nodes.size, 0, 'the engine has none of its nodes');
    assert.equal(r.track.onended, null, 'the handler is detached by close()');
    r.io.dispose();
  });

test('T034: a track that ends during a pending capture rejects it with MIC_DISCONNECTED',
  async () => {
    const r = rig();
    const interrupts = [];
    r.io.onInterrupt = (info) => interrupts.push(info);
    const p = settle(r.io.captureNoise(1));
    let lost = false;
    const res = await r.drive(p.then((x) => x), { at: () => r.io.activeCaptureCount === 1,
      poke: () => { lost = true; r.track.readyState = 'ended'; r.track.onended(); } });
    assert.ok(lost, 'the track ended while the capture was pending');
    assert.equal(res.ok, false, 'the capture does not resolve');
    assert.equal(res.e && res.e.code, 'MIC_DISCONNECTED');
    assert.deepEqual(interrupts.map((i) => [i.code, i.reason]),
      [['MIC_DISCONNECTED', 'track-ended']], 'the engine is told once');
    assert.equal(r.io.activeCaptureCount, 0);
    assert.equal(r.io.activeNodeCount, 0);
    assert.equal(r.io.openTrackCount, 0);
    assert.equal(r.io.liveTapOpen, false);
    r.io.dispose();
  });

test('T034: a closed input reports no interrupt and has detached its end handler', async () => {
  const r = rig();
  const interrupts = [];
  r.io.onInterrupt = (info) => interrupts.push(info);
  await r.drive(r.io.captureNoise(0.1));
  assert.equal(r.io.openTrackCount, 1, 'the input stays open between captures');
  r.io.cancel();
  assert.equal(r.track.onended, null, 'close() detached the handler');
  assert.deepEqual(interrupts, [], 'no interrupt was reported');
  r.io.dispose();
});

test('T034: cancel() closes the input: every fake track is ended and nothing stays open',
  async () => {
    const r = withAnalyser(rig());
    await r.io.openLiveTap();
    assert.equal(r.track.readyState, 'live');
    r.io.cancel();
    assert.equal(r.track.readyState, 'ended', 'cancel() stopped the track');
    for (const t of r.stream.getTracks()) assert.equal(t.readyState, 'ended');
    assert.equal(r.io.openTrackCount, 0);
    assert.equal(r.io.activeNodeCount, 0);
    assert.equal(r.io.liveTapOpen, false);
    r.io.dispose();
  });

test('T034: an abort while a capture is pending leaves every track ended', async () => {
  const r = rig();
  const p = settle(r.io.captureNoise(1));
  const res = await r.drive(p, { at: () => r.io.activeCaptureCount === 1,
    poke: () => r.io.cancel() });
  assert.equal(res.ok, false);
  assert.equal(res.e && res.e.code, 'ABORTED');
  await until(() => r.track.readyState === 'ended', 'the track ended after the abort');
  for (const t of r.stream.getTracks()) assert.equal(t.readyState, 'ended');
  assert.equal(r.io.openTrackCount, 0);
  assert.equal(r.io.activeCaptureCount, 0);
  assert.equal(r.io.activeNodeCount, 0);
  r.io.dispose();
});
