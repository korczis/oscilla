#!/usr/bin/env node
// suite-pace: shared (that an imported clip's notes reach the Keys node; no level or timing judged)
// K118: Standard MIDI Files in and out, offline, on the built dist/index.html in chromium,
// firefox and webkit at 1536 x 1024 (a mouse and the keyboard) and 390 x 844 (hasTouch). Linked,
// real-time and interactive: the file goes in through the Studio's own Import button and its
// file chooser, and out through the Export menu and the clip's Inspector; what a download holds
// is read by a reader written here from the specification, never by the app's own decoder. Every
// wait is a condition poll with a named deadline (lib/wait.cjs); no sample rate is assumed.
//
//   node tests/browser/session.cjs [--browsers chromium,firefox,webkit] [--origins file,http]
//        [--only se-import,se-play]
//
// Checks:
//   se-import   linked: a type 1 file (a melody on channel 1, drums on channel 10, 90 BPM, 3/4)
//               chosen by the pointer (by touch on the phone) lands in one undo entry as two
//               named tracks with their clips in the Studio timeline, on the panel's Keys and
//               percussion engine, with the file's tempo and meter and the General MIDI drums
//               on their own voices; the notice says so in Czech; Undo and Redo restore the
//               exact serialized document
//   se-play     real-time: the Studio plays a loop; a file imported meanwhile sounds on the next
//               pass without a stop: the Keys node, silent before, reports onsets on the audio clock
//   se-export   interactive: the Export menu writes the timeline (type 1) and the Inspector's
//               button the selected clip (type 0), by pointer or touch, and on the desktop by
//               the keyboard alone; both files hold the clip's notes, tempo and meter, and the
//               written timeline imports back to the same notes
//   se-refuse   a truncated file, one over 2 MB and one that is not MIDI are refused with a
//               sentence while the Studio plays; the document, its history and the running
//               graph (the runtime, its nodes, the transport) stay as they were
//   se-notice   a notice that tells a loss (skipped program changes) is still there when a later
//               notice without one has closed on its own, and its button closes it
//   se-targets  the three controls are at least 44 px high on the phone and inside the page
//   no-console-errors
// On c2c9a57b (chromium) se-import, se-play, se-export, se-refuse, se-notice and se-targets fail: a .mid
// file is refused as JSON and neither export control exists.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const suite = require('./lib/suite.cjs');
const { serveDist } = require('./lib/serve.cjs');
const { until, bounded } = require('./lib/wait.cjs');

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist', 'index.html');
const RUN = suite.open({ name: 'session', browsers: arg('browsers'), origins: arg('origins'),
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
  { name: '1536x1024', viewport: { width: 1536, height: 1024 }, touch: false },
  { name: '390x844', viewport: { width: 390, height: 844 }, touch: true },
];
const LOAD_MS = 60000;
const UI_MS = 8000; // a file read, a store commit, its render
const SOUND_MS = 15000; // the transport starting, the audio clock reaching the next pass
const CHECK_MS = 120000;
const IMPORT = '[data-osc="studio.import"]';
const MENU = '#osc-export';
const EXPORT = '[data-osc="export.midi"]';
const CLIP = '[data-osc="studio.inspector.midi"]';

// ------------------------------------------------------------------------------ the files
const ascii = (s) => [...Buffer.from(s, 'utf8')];
const chunk = (type, body) => [...ascii(type), 0, 0, body.length >> 8, body.length & 255, ...body];
const name = (s) => [0, 0xff, 3, Buffer.byteLength(s), ...ascii(s)];
const END = [0, 0xff, 0x2f, 0];
/** Four crotchets (C4 E4 G4 C5) and kick, snare, kick at 96 ticks to the crotchet. */
const MELODY = [60, 64, 67, 72];
const SONG = Buffer.from([
  ...chunk('MThd', [0, 1, 0, 3, 0, 96]),
  ...chunk('MTrk', [0, 0xff, 0x51, 3, 0x0a, 0x2c, 0x2b, 0, 0xff, 0x58, 4, 3, 2, 24, 8, ...END]),
  ...chunk('MTrk', [...name('Melodie'), 0, 0x90, 60, 100, 48, 60, 0,
    ...MELODY.slice(1).flatMap((n) => [48, n, 100, 48, n, 0]), ...END]),
  ...chunk('MTrk', [...name('Bicí'), 0, 0x99, 36, 127, 24, 36, 0, 72, 38, 90, 24, 38, 0,
    72, 36, 110, 24, 36, 0, ...END]),
]);

/** A second reader, from the specification: format, tempo (us), meter and [tick, channel, note]. */
function readSmf(b) {
  const out = { format: b.readUInt16BE(8), tracks: b.readUInt16BE(10), ppq: b.readUInt16BE(12),
    tempo: null, meter: null, names: [], ons: [] };
  let at = 14;
  for (let t = 0; t < out.tracks; t += 1) {
    if (b.toString('latin1', at, at + 4) !== 'MTrk') throw new Error(`no track ${t}`);
    const end = at + 8 + b.readUInt32BE(at + 4);
    at += 8;
    let tick = 0;
    const vlq = () => {
      let v = 0;
      let x = 128;
      while (x & 128) {
        x = b[at];
        at += 1;
        v = v * 128 + (x & 127);
      }
      return v;
    };
    while (at < end) {
      tick += vlq();
      const status = b[at];
      if (status < 128) throw new Error('running status in a written file');
      at += 1;
      if (status === 0xff) {
        const type = b[at];
        at += 1;
        const len = vlq();
        if (type === 0x51) out.tempo = b.readUIntBE(at, 3);
        if (type === 0x58) out.meter = [b[at], 2 ** b[at + 1]];
        if (type === 3) out.names.push(b.toString('utf8', at, at + len));
        at += len;
      } else {
        if (status >> 4 === 9) out.ons.push([tick / out.ppq, (status & 15) + 1, b[at]]);
        at += 2;
      }
    }
  }
  if (at !== b.length) throw new Error('bytes after the last track');
  return out;
}

// ------------------------------------------------------------------------------ page helpers
async function openStudio(context, base) {
  const page = await context.newPage();
  // The Synth workspace first: it puts its panel (Keys and percussion) into the document.
  await page.goto(`${base}#m=synth`);
  await until(() => page.evaluate(() => {
    const a = window.OSCILLA && window.OSCILLA.app;
    return !!(a && a.synthDebug && a.synthDebug().present && a.synthDebug().nodes.keys
      && window.OSCILLA.studio && window.OSCILLA.studio.store);
  }), { ms: LOAD_MS, what: 'the Synth panel is in the Studio document' });
  await page.evaluate(() => window.OSCILLA.app.setWorkspace('studio'));
  await until(() => page.evaluate((sel) => {
    const s = window.OSCILLA.studio;
    return !!(s && s.editor && s.transport && window.OSCILLA.app.workspace === 'studio'
      && document.querySelector(sel));
  }, IMPORT), { ms: LOAD_MS, what: 'the Studio workspace is ready' });
  await page.evaluate(() => {
    const a = window.OSCILLA.app;
    a.alerts = [];
    if (!a.safetyCollapsed && typeof a.collapseSafety === 'function') a.collapseSafety();
  });
  return page;
}
/** The document without its view and selection (presentation), its history and the last notice. */
const state = (page) => page.evaluate(() => {
  const s = window.OSCILLA.studio;
  const { view, selection, ...doc } = s.model;
  const a = window.OSCILLA.app.alerts.at(-1);
  return { doc: JSON.stringify(doc), undo: s.store.debugInfo().undoDepth,
    redo: s.store.debugInfo().redoDepth, alert: a ? JSON.stringify(a) : '' };
});
const press = (page, sel, how) => {
  if (how === 'touch') return page.tap(sel);
  if (how === 'pointer') return page.click(sel);
  return page.focus(sel).then(() => page.keyboard.press('Enter'));
};
async function clearAlerts(page) {
  await page.evaluate(() => { window.OSCILLA.app.alerts = []; });
}
/** The Import button by `how`, the file through its chooser, and the notice that answers it. */
async function importFile(page, how, buffer, file = 'pisen.mid') {
  await clearAlerts(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: UI_MS }),
    press(page, IMPORT, how)]);
  await chooser.setFiles({ name: file, mimeType: 'audio/midi', buffer });
  return until(async () => {
    const s = await state(page);
    return s.alert ? s : null;
  }, { ms: UI_MS, what: `the notice after ${file}` });
}
async function download(page, act) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: UI_MS }), act()]);
  return { name: dl.suggestedFilename(), smf: readSmf(fs.readFileSync(await dl.path())) };
}
/** The Export menu: opened and its MIDI item taken the same way. */
async function exportMenu(page, how) {
  await press(page, MENU, how);
  await page.locator(EXPORT).waitFor({ state: 'visible', timeout: UI_MS });
  if (how === 'touch') return download(page, () => page.tap('[data-osc="export.midi"]'));
  if (how === 'pointer') return download(page, () => page.click('[data-osc="export.midi"]'));
  return download(page, () => page.locator('[data-osc="export.midi"]').press('Enter'));
}
/** On the phone the Studio shows one part at a time: its tab; the desktop shows them all. */
async function subview(page, how, part) {
  const tab = `#osc-st-tab-${part}`;
  if (await page.locator(tab).isVisible()) await press(page, tab, how);
}
/** The imported tracks as the document and the timeline's own elements hold them. */
const imported = (page) => page.evaluate(() => {
  const m = window.OSCILLA.studio.model;
  const type = (id) => (m.graph.nodes.find((n) => n.id === id) || {}).type;
  return m.timeline.tracks.filter((t) => /^midi-/.test(t.id)).map((t) => {
    const clip = m.timeline.clips.find((c) => c.trackId === t.id);
    const row = document.querySelector(`[data-row="${t.id}"]`);
    return { id: t.id, name: t.name, target: type(t.target), clip: clip.id,
      notes: clip.payload.notes.map((n) => [n.at, n.note]),
      beats: [clip.musical.startBeats, clip.musical.durationBeats],
      row: !!row && row.getClientRects().length > 0 && row.textContent.includes(t.name),
      drawn: document.querySelector(`[data-clip="${clip.id}"]`)?.getClientRects().length > 0 };
  });
});
/** Later than audio time `after`: the Keys node's onsets the runtime reports. */
const onsets = (page, after) => page.evaluate((t0) => {
  const { runtime, model } = window.OSCILLA.studio;
  const keys = model.graph.nodes.find((n) => n.type === 'keys').id;
  const st = runtime && (runtime.debugInfo().notes || []).find((x) => x.id === keys);
  return st ? st.onsets.filter((t) => t > t0).length : 0;
}, after);
const undoAll = (page, depth) => page.evaluate((d) => {
  const { store } = window.OSCILLA.studio;
  while (store.debugInfo().undoDepth > d) store.undo();
}, depth);

// ------------------------------------------------------------------------------ checks
function defineChecks() {
  const checks = [];
  const def = (id, fn) => checks.push({ name: id, fn });

  def('se-import', async ({ page, how }) => {
    const before = await state(page);
    const after = await importFile(page, how, SONG);
    await subview(page, how, 'timeline');
    const tracks = await until(async () => {
      const t = await imported(page);
      return t.length === 2 && t.every((x) => x.row && x.drawn) ? t : null;
    }, { ms: UI_MS, what: 'se-import: both tracks and their clips are in the timeline' });
    const [tempo, meter] = await page.evaluate(() => {
      const t = window.OSCILLA.studio.model.transport;
      return [t.tempo, t.timeSignature.join('/')];
    });
    const back = await page.evaluate(() => {
      const { store } = window.OSCILLA.studio;
      return store.undo() && true;
    }).then(() => state(page));
    const again = await page.evaluate(() => window.OSCILLA.studio.store.redo() && true)
      .then(() => state(page));
    await undoAll(page, before.undo);
    const [a, b] = tracks;
    return { ok: after.undo === before.undo + 1 && back.doc === before.doc
      && again.doc === after.doc && Math.abs(tempo - 90) < 1e-3 && meter === '3/4'
      && a.name === 'Melodie' && a.target === 'keys' && b.name === 'Bicí'
      && b.target === 'perc-voice' && a.beats.join() === '0,6' && b.beats.join() === '0,3'
      && JSON.stringify(a.notes) === JSON.stringify(MELODY.map((n, i) => [i, n]))
      && JSON.stringify(b.notes) === '[[0,60],[1,62],[2,60]]'
      && /Noty načteny, tempo 90, takt 3\/4\./.test(after.alert),
    tempo, meter, tracks, alert: after.alert,
    undo: [before.undo, after.undo, back.undo] };
  });

  def('se-play', async ({ page, how }) => {
    const d0 = (await state(page)).undo;
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'LOOP_SET',
      enabled: true, start: 0, end: 2 }));
    await press(page, '[data-osc="studio.play"]', how);
    const first = await until(() => page.evaluate(() => {
      const p = window.OSCILLA.studio.transport.playhead();
      return p.playing ? { ...p, at: window.OSCILLA.engine.ctx.currentTime } : null;
    }), { ms: SOUND_MS, what: 'se-play: the loop plays' });
    const silent = await onsets(page, 0);
    await importFile(page, how, SONG);
    const next = await until(() => page.evaluate((p0) => {
      const p = window.OSCILLA.studio.transport.playhead();
      return p.playing && p.pass > p0 ? { ...p, at: window.OSCILLA.engine.ctx.currentTime } : null;
    }, first.pass), { ms: SOUND_MS, what: 'se-play: the loop reaches its next pass' });
    const heard = await until(async () => {
      const n = await onsets(page, next.at);
      return n >= 2 ? n : 0;
    }, { ms: SOUND_MS, what: 'se-play: the imported melody plays on that pass' });
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    await until(() => page.evaluate(() => {
      const c = window.OSCILLA.studio.counts();
      return !c.playing && c.runtimeNodes === 0 && c.engineNodes === 0;
    }), { ms: SOUND_MS, what: 'se-play: after stop the census is 0' });
    await undoAll(page, d0);
    return { ok: silent === 0 && heard >= 2, silent, heard, passes: [first.pass, next.pass] };
  });

  def('se-export', async ({ page, how }) => {
    const d0 = (await state(page)).undo;
    const ways = how === 'touch' ? ['touch'] : ['pointer', 'keyboard'];
    const seen = [];
    for (const way of ways) {
      await importFile(page, way, SONG);
      const [melody, drums] = await imported(page);
      const all = await exportMenu(page, way);
      // Import selects the last clip, the drums: the Inspector shows its button.
      await subview(page, way, 'inspector');
      await page.locator(CLIP).waitFor({ state: 'visible', timeout: UI_MS });
      const one = await download(page, () => press(page, CLIP, way));
      const drumOns = [[0, 10, 36], [1, 10, 38], [2, 10, 36]];
      const ok = all.smf.format === 1 && all.smf.tracks === 3 && all.smf.tempo === 666667
        && all.smf.meter.join() === '3,4' && all.smf.names.includes('Melodie')
        && all.smf.names.includes('Bicí')
        && JSON.stringify(all.smf.ons) === JSON.stringify([...MELODY.map((n, i) => [i, 1, n]),
          ...drumOns])
        && one.smf.format === 0 && one.smf.tracks === 1 && one.name.endsWith('.mid')
        && JSON.stringify(one.smf.ons) === JSON.stringify(drumOns);
      seen.push({ way, ok, names: [all.name, one.name], notes: melody.notes.length
        + drums.notes.length });
      await undoAll(page, d0);
    }
    return { ok: seen.every((s) => s.ok), seen };
  });

  def('se-refuse', async ({ page, how }) => {
    const files = [['uriznuty.mid', SONG.subarray(0, SONG.length - 6), /poškozený/],
      ['velky.midi', Buffer.concat([SONG, Buffer.alloc(2 ** 21)]), /příliš velký/],
      ['neni.mid', Buffer.from('{"kind":"oscilla-studio"}'), /poškozený/]];
    const wrong = [];
    const depth = (await state(page)).undo;
    await page.evaluate(() => window.OSCILLA.studio.store.dispatch({ type: 'LOOP_SET',
      enabled: true, start: 0, end: 2 }));
    await press(page, '[data-osc="studio.play"]', how);
    await until(() => page.evaluate(() => window.OSCILLA.studio.transport.playhead().playing),
      { ms: SOUND_MS, what: 'se-refuse: the loop plays' });
    await page.evaluate(() => { window.seRuntime = window.OSCILLA.studio.runtime; });
    const live = () => page.evaluate(() => {
      const { runtime, transport } = window.OSCILLA.studio;
      return JSON.stringify({ same: !!runtime && runtime === window.seRuntime,
        playing: transport.playing, nodes: runtime ? [...runtime.nodes.keys()] : [] });
    });
    const running = await live();
    for (const [file, bytes, why] of files) {
      const before = await state(page);
      const r = await importFile(page, how, bytes, file);
      if (!why.test(r.alert)) wrong.push(`${file}: ${r.alert}`);
      if (r.doc !== before.doc || r.undo !== before.undo || r.redo !== before.redo) {
        wrong.push(`${file}: the document or its history changed`);
      }
      const now = await live();
      if (now !== running) wrong.push(`${file}: the runtime changed, ${running} -> ${now}`);
    }
    const { same, playing, nodes } = JSON.parse(running);
    await page.evaluate(() => window.OSCILLA.app.studioStop());
    await undoAll(page, depth);
    return { ok: wrong.length === 0 && same && playing && nodes.length > 0, wrong,
      nodes: nodes.length };
  });

  def('se-notice', async ({ page, how }) => {
    const depth = (await state(page)).undo;
    const at = SONG.indexOf(Buffer.from([0, 0x90, 60, 100]));
    const lossy = Buffer.concat([SONG.subarray(0, at), Buffer.from([0, 0xc0, 5]),
      SONG.subarray(at)]);
    // The melody's chunk is three bytes longer now.
    lossy[SONG.lastIndexOf('MTrk', at) + 7] += 3;
    const r = await importFile(page, how, lossy);
    const texts = () => page.evaluate(() => window.OSCILLA.app.alerts.map((a) => a.message));
    await page.evaluate(() => window.OSCILLA.app.notify('success', 'se-notice', 'plain'));
    const left = await until(async () => {
      const t = await texts();
      return t.includes('plain') ? null : t;
    }, { ms: SOUND_MS, what: 'se-notice: a plain notice closes on its own' });
    const close = page.locator('[data-osc="alerts"] button').first();
    if (how === 'touch') await close.tap();
    else await close.click();
    const closed = await until(async () => (await texts()).length === 0,
      { ms: UI_MS, what: 'se-notice: its button closes the notice' });
    await undoAll(page, depth);
    return { ok: /Vynecháno: nástroje 1×\./.test(r.alert) && left.length === 1
      && /Vynecháno/.test(left[0]) && closed, left };
  });

  def('se-targets', async ({ page, how, size }) => {
    const d0 = (await state(page)).undo;
    await importFile(page, how, SONG);
    await subview(page, how, 'inspector');
    const box = async (sel) => {
      const el = page.locator(sel);
      await el.waitFor({ state: 'visible', timeout: UI_MS });
      await el.scrollIntoViewIfNeeded();
      const b = await el.boundingBox();
      return { w: Math.round(b.width), h: Math.round(b.height),
        inside: b.x >= 0 && b.x + b.width <= size.viewport.width + 0.5 };
    };
    const boxes = { clip: await box(CLIP), import: await box(IMPORT) };
    await press(page, MENU, how);
    boxes.menu = await box(EXPORT);
    await page.keyboard.press('Escape');
    await undoAll(page, d0);
    const min = size.touch ? 44 : 24;
    return { ok: Object.values(boxes).every((b) => b.w >= min && b.h >= min && b.inside), boxes };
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
    const context = await browser.newContext({ viewport: size.viewport, hasTouch: size.touch,
      acceptDownloads: true });
    const errors = [];
    context.on('page', (pg) => {
      pg.on('pageerror', (e) => errors.push(String(e)));
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    });
    const page = await openStudio(context, base);
    const how = size.touch ? 'touch' : 'pointer';
    for (const { name: id, fn } of defineChecks()) {
      if (ONLY && !ONLY.has(id)) continue;
      const t0 = Date.now();
      const depth = (await state(page)).undo;
      try {
        const v = await bounded(fn({ page, how, size, errors }),
          { ms: CHECK_MS, what: `${id} finishes` });
        results[id] = { ...v, ms: Date.now() - t0 };
      } catch (e) {
        results[id] = { ok: false, detail: String(e.message || e).split('\n')[0],
          ms: Date.now() - t0 };
        await undoAll(page, depth).catch(() => {}); // the next check starts on the same document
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
    ? await serveDist(DIST, { prefix: 'oscilla-session-' }) : null;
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
          console.log(`${bad.length ? 'FAIL' : 'PASS'} ${key}/session: ${names.length
            - bad.length}/${names.length} checks (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
          for (const n of names) {
            const line = JSON.stringify(res[n]).slice(0, 900);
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
