# OSCILLA Studio timeline, transport and automation (V3.1)

Specification: `docs/specs/oscilla-v3.1-studio.md` §81-§105, §180-§185, §211-§212. Plan issues
V416-V420. This document says **how** the pure timeline layer works; the canonical model it
extends is `docs/v31/studio-model.md`, the sequencer concept map is
`docs/v31/sequencer-migration.md`. Tests: `tests/unit/v31-studio-timeline.test.mjs`.

| Module | Role |
| --- | --- |
| `src/js/studio/timeline.js` | Track and clip semantics, clip validation, time modes and tempo conversion, snap, drag / resize / duplicate / nudge results, loop and marker helpers |
| `src/js/studio/timeline-compiler.js` | Transport anchor and loop passes, per-clip compilation through the sequencer compiler, look-ahead scheduler, edit-during-playback rebuild, STOP plan, Escape priority |
| `src/js/studio/automation.js` | Lane value, AudioParam event compilation, the thin `applyAutomation` applier, holds, parameter scales, automation + modulation rule, editor actions |
| `src/js/studio/sequence-import.js` | V2 sequence import and export |
| `src/js/studio/transport.js` | Live playback: applies the scheduler's output to the Studio runtime (see "Transport integration") |

The first four are pure: no DOM, no Web Audio objects, no clock, no timers. The transport and
the runtime own the AudioContext side and apply what they return; `AudioContext.currentTime` is
the only time authority (§94, §181, project rule `audio-engine-discipline`). Tests:
`tests/unit/v31-studio-transport.test.mjs` (fake AudioContext under the real AudioEngine, one
virtual clock), `tests/unit/v31-studio-parity.test.mjs` (offline/live parity, owned parameters,
modulation into a pattern level) and `tests/browser/v31-studio-transport.cjs` (real Web Audio).

## Tracks and clips (§81-§84)

Track kinds exist only where semantics differ (§82):

| Row | Model | Holds |
| --- | --- | --- |
| event track | `timeline.tracks` kind `event` | pattern clips (sequencer blocks), event clips (gate / trigger) and notes clips (K099; played on a Keys node, K068, and on the percussion engine, K222) |
| measurement track | `timeline.tracks` kind `measurement` | measurement clips (noise-check, pre-roll, stimulus, capture, tail, analysis) |
| automation lane | `timeline.automation` | one lane per node parameter (points, not clips) |
| markers | `timeline.markers` | annotations and anchors; never executed (§96) |

A clip is `{ id, trackId, kind, start, duration, target, payload, musical? }` (§83) and plays on
its own target or, when that is null, on its track's target. Event clip payload:
`{ action: 'gate' | 'trigger' }` (default gate). Pattern clips on one track may overlap in the
model (an earlier V404 decision the tests depend on); they then play as separate voices and the
editor warns (`clip-overlap`). `patternRuns` groups contiguous pattern clips, which is what a V2
sequence is.

Notes clip payload (K099 part 1, ADR 0084; the execution fields of ADR 0086, K068;
`src/js/studio/notes.js`): `{ notes: [{ at, note, len, vel, p?, r?, slide? }], grid? }`, `at`
and `len` in beats from the clip start, `note` an integer MIDI number 0-127 and `vel` a number in
(0, 1], the form the riff library's `toNotes()` emits; accent is velocity (ADR 0086 decision 3).
A notes clip is always tempo-linked (`notes-absolute` otherwise; `CLIP_ADD` links it by
default), every note ends within the clip's `musical.durationBeats`, the notes are kept sorted by
(at, note) and a clip holds one note per (at, note). The optional fields, each refused outside
its range with a sentence of its own:

| Field | Range | Absent |
| --- | --- | --- |
| `p` | the note's chance in (0, 1] | 1 |
| `r` | the ratchet, an integer 1-8 | 1 |
| `slide` | `true` (never `false`, so a note sounds the same one way only) | no slide |
| `grid` | `{ stepBeats, swing, seed }`, all three: `stepBeats > 0`, `swing` 0-0.75 of `stepBeats`, `seed` a uint32 | seed 0, no swing |

A slide on a target whose type has no glide parameter (the voice engines) is refused with that
reason (`clipRules`, `slideRule`); Keys and the XY pad have one. The grid's `steps` (ADR 0086
decision 2, presentation for the step editor) is not part of this slice and is refused as an
unknown grid field until the step editor adds it outside the hash. Absent fields are never
written, so a document without them serializes and hashes as before (every pinned template and
a K099 document keep their `studioHash`); each field present is execution state and changes it.
The import limits `notesPerClip` (4096) and `notesPerDocument` (65536) bound the notes
(`limit-exceeded`). A notes clip plays on a Keys node and on the percussion engine (K222: a
drum lane is a note number of its key map, each note a note-on and note-off of its voice pool,
`engine-notes`), live and offline (see "Notes clips on the audio clock" below); on the XY pad or
another voice engine the transport and the offline render list it unplayed with code
`notes-unplayed` and the policy's sentence.

### Clip validation (§87)

`clipRules(model, clip)` is the one clip rule table: the store applies it to every clip
(`validate.js validateStudioModel`, so every action and every import), and the editor's
`validateClip(model, clip)` returns `{ ok, errors: clipRules, warnings }`, so the editor and the
store refuse the same clips with the same sentence (review V431 #24). `clipDurationBounds(clip)`
gives the duration range the resize gesture clamps to.

| Clip | Duration bounds (s) | Other requirements |
| --- | --- | --- |
| any | `MIN_CLIP_S` (0.01) .. timeline end (3600) | track kind accepts the kind; target node accepts the kind |
| pattern | the block type's `BLOCK_SCHEMA` bounds (e.g. sweep 0.02-30, chirp 0.01-5) | payload under the sequencer's block rules (validate.js) |
| event | — | action gate or trigger |
| measurement noise-check | 0.25-10 (`TIMING_LIMITS.noiseCheckS`, `CONTRACT_LIMITS.maxNoiseS`) | target Microphone or Capture |
| measurement pre-roll | 0.05-5 (`TIMING_LIMITS.preRollS`) | — |
| measurement stimulus | 1-30 (log sweep `DURATION_LIMITS`, `maxSweepS`) | target a logarithmic Sweep; shorter than the sweep → warning `stimulus-truncated` |
| measurement capture | 0.05-40 (`maxCaptureS`) | target Microphone or Capture |
| measurement tail | 0.1-10 (`TIMING_LIMITS.postRollS`) | — |
| measurement analysis | any | target Transfer Analyzer |
| measurement, any | — | never tempo-linked (`musical-measurement`) |
| notes | — | tempo-linked; payload `{ notes }` under the notes rules (`invalid-notes`, `invalid-note`); target a node that plays notes (Keys, the XY pad, a voice engine) |

The measurement bounds come from the measurement engine's own constants, and the store refuses a
clip outside them (and a measurement clip on the wrong target type) with the editor's sentence.
Only `stimulus-truncated` is a warning: the store accepts a stimulus clip shorter than its sweep
(the V404 measurement fixtures have one), and `recipeFromStudio` refuses to run it. A model
built in code outside the store cannot run out of bounds either: `recipeFromStudio` refuses
such a timeline instead of substituting defaults (review V431).

### Clip-target policy (R7)

Which node, or node parameter, a clip or an automation lane may target, and how it plays there,
is one pure function: `src/js/studio/clip-targets.js` `clipTarget(node, use)`, with `use`
`{ kind, action }` for a clip and `{ kind: 'automation', param }` for a lane. It answers on two
levels:

| Level | Who reads it | What it is |
| --- | --- | --- |
| `holds` | the store (`clipRules`, the current track in `clipTrackReason`, lane validation, `AUTOMATION_POINT_ADD`) | what the registry declares: a node type's `clipKinds` (for a notes clip, a type that plays notes: `registry.js playsNotes`), `MEASUREMENT_TARGETS` per action, a parameter's `automatable`. A model with it validates, so a file saved by an earlier build keeps loading |
| `plays`, `how` | the transport (`clipPlayReason`, pattern-played oscillators, gated envelopes, lane parameters), the offline render plan (`planOfflineRender`, clips and lanes) and the timeline UI (track and clip target options, "add clip", the tracks a clip may move or be nudged to, the clip form's Action options, the Automate form and button) | the subset the transport plays: a pattern clip on a Sequence (`sequence`) or an Oscillator (`pattern-played`), an event clip as a gate or a trigger (one pulse: attack and decay, then the release) on an Envelope (`gate`), as a gate on a Keys node (`keys-gate`, K060: the same gate on every Envelope its unmuted Gate edges reach) and as a trigger on Random or a Step Modulator (`clock`: one clock tick, K023), a measurement clip always (`measurement`, as data), a notes clip on a Keys node (`keys-notes`, K068; held on the XY pad and the voice engines: `notes-unplayed`), a lane on a parameter with a linear AudioParam that Web Audio uses (`automation`) |

A lane does not play on a Stereo Split pan or level (a pan law over several gains: no single
AudioParam carries it), on a low-/high-pass Q (its AudioParam is in dB, so a linear lane would be
mis-scaled) or on a filter gain for any type but peaking (Web Audio ignores the gain there). The
adapters refuse modulation of the same parameters with the same sentence.

The UI offers only what plays. A clip moves (pointer or keyboard) only onto a track where it
plays; its own track stays in the list even where it does not. The Action select offers the
event actions that play on the clip's target, and its own action even where it does not (K023),
and the clip form recomputes its track, target and action choices after every change. What is held and not played is reported with the policy's reason
in these places, and only there:

- a clip: the clip's problems in the timeline and the clip form, `debugInfo().unplayed` (same
  code and sentence), and the Render WAV plan's limitations;
- a lane: the Inspector's "No automation:" note on the parameter, `debugInfo().unplayed`, and
  the Render WAV plan's limitations. The lane editor and the import report do not show it yet
  (a held lane from an earlier file is drawn like any other).

"Add clip" on a track whose target plays neither a pattern nor an event (a gate, or a trigger on Random or a Step Modulator) says so instead of adding
a clip that never sounds. `tests/unit/v4-clip-target-policy.test.mjs` proves that the store,
the UI, the offline plan and the transport (its unplayed list, owned parameters, pattern claims
and gated envelopes after PLAY) give this verdict for every node type, clip kind, action and
parameter in the registry, and that the adapters expose an AudioParam exactly for the lanes it
says play.

## Time (§89-§91)

- Model times are absolute seconds; the scale (pixels per second, scroll) is view state.
- **Seconds** is the default time mode (`transport.timeMode`); **musical** is a display mode.
- A clip is **absolute** (no `musical` field) or **tempo-linked** (`musical: { startBeats,
  durationBeats }`). Its seconds stay authoritative for playback; validate.js requires them to
  equal the beats at the transport tempo within `MUSICAL_TOLERANCE_S` (1 µs).
- Conversion: `seconds = beats × 60 / tempo`; one beat is one tempo beat; a bar is
  `timeSignature[0]` beats; positions read `bar.beat.thousandths` with bar 1 beat 1 at 0 s.
- A tempo change (`TRANSPORT_SET`) rescales tempo-linked clips from their beats; absolute clips
  stay. Moving or resizing a tempo-linked clip in seconds re-derives its beats (rounded to 1e-9
  beats).
- Musical time never enters a measurement: a measurement clip cannot be tempo-linked (action,
  helper and validator refuse it) and a musical snap falls back to the time grid for it.
- Automation points and markers are always absolute.

## Snap (§92)

`snapTime(t, snap, { transport, markers, loop, clipKind })`, `snap = { mode, gridS,
beatsPerStep, thresholdS }`, default `off`:

| Mode | Result |
| --- | --- |
| off | unchanged |
| time | nearest multiple of `gridS`, cleaned to a nanosecond (0.1 × 3 = 0.3) |
| musical | nearest multiple of `beatsPerStep` beats at the tempo (measurement clips: time grid) |
| markers | nearest marker or active loop bound within `thresholdS` (editor: threshold px / px per second) |

A dragged clip snaps its start; in markers mode whichever edge lands closer to an anchor.
Results are never negative. `snapGridLines` lists the grid for drawing.

## Gestures (§86-§88, §141)

The helpers compute the action to dispatch at gesture end; inside `store.beginGesture()` /
`endGesture()` a drag is one undo entry and `cancelGesture()` (Escape) restores the start.

| Helper | Action | Rules |
| --- | --- | --- |
| `moveClipResult(model, id, { start \| deltaS, trackId?, snap })` | `CLIP_MOVE` | horizontal = time, vertical = a compatible track; clamped to the timeline; overlap is a warning |
| `resizeClipResult(model, id, { edge, time, snap })` | `CLIP_RESIZE` | the moving edge snaps, the duration clamps to `clipDurationBounds` (`clamped`, `reason`), the other edge never moves |
| `duplicateClipPlacement(model, id)` | `DUPLICATE` with `placements` | right after the clip; a pattern clip skips past overlapping pattern clips; new id, same payload |
| `nudgeClipResult(model, id, { direction, trackDelta, snap })` | `CLIP_MOVE` | keyboard: one grid step (musical step at the tempo), next compatible track |

## Loop region and markers (§95-§96)

`normalizeLoopBounds` orders and clamps bounds (an active loop is at least `MIN_LOOP_S` =
0.01 s; validate.js enforces it), `loopEdgeResult` drags a bound or the whole region,
`loopAroundClips` fits the selection. Markers (start, sweep, capture, analysis, end, custom) are
annotations: `addMarkerAction`, `moveMarkerAction` (grid snap only), `adjacentMarker` for
keyboard navigation.

## Compilation and scheduling (§93-§95, §180-§181)

### Reuse

A pattern clip compiles as a one-block V2 sequence through `sequencer/model.js normalizeModel`
and `sequencer/compiler.js buildTimeline` + `planFromTimeline`; the runtime plays it with
`compileSequence(item.sequence, ctx, destination, item.startTime)`. No scheduling maths is
rewritten. One clip is one voice: block boundaries sit at the envelope floor either way, so
contiguous clips sound as the V2 chain did.

### Anchor and passes

Playback starts at audio time `baseTime` (rounded up to a frame) from timeline position
`startPosition`. Pass 0 covers `[startPosition, loopEnd)` when an active loop lies ahead, else
`[startPosition, timelineEnd)`; pass k ≥ 1 covers `[loopStart, loopEnd)`. Pass starts are
`baseFrame + firstPassFrames + (k − 1) × loopFrames`, integers, so no pass drifts; a position
plays at `(passStartFrame + round((position − passStart) × sampleRate)) / sampleRate`.
`positionAt(anchor, ctxTime)` is the playhead (§94).

Loop boundary rules:

- In each pass, clips whose start lies in the pass range play; a clip that begins before the loop
  start is not retriggered in loop passes; clips entirely after the loop end never play while
  looping (playback started after the loop end plays to the end without looping).
- A clip crossing the pass end is truncated there. A sweep or chirp keeps its curve and ends at
  the frequency it reaches at the cut; other blocks lay their steps from the block start already.
  A remnant shorter than its type's minimum is dropped with a warning.
- Automation is anchored at every pass start with the lane value there and ramps to its exact
  value at every cut, so each pass reproduces the authored curve.
- Measurement clips inside the loop region repeat on every pass (warning).

### Items

`compilePass(model, anchor, k)` and `compileTimeline(model, { sampleRate, baseTime,
startPosition, passes })` return items sorted by start: `pattern` items (`sequence`, `events` =
the sequencer plan with absolute `time`, `level`), `event` items (`action` gate / trigger),
`measurement` items (`action`) and `note` items (one onset of a notes clip on a Keys node, K068:
`note`, `velocity` 1-127, `gate`, `slide`, `index`, `onset`, `beat`; key `<clip key>:index.onset`;
`endTime` the end of the gate it opens), each with `key`, `clipId`, `target`, `pass`,
`startTime`, `endTime`, `truncated`, and a snapshot of the clip used by the edit policy; plus
automation entries `{ laneId, target, events }`. A notes clip on a target that does not play it
stays one `notes` item, which the transport lists unplayed.

### Notes clips on the audio clock (K068, ADR 0086)

The ONE compile path expands a notes clip: `compilePass` calls `notes.js noteItems`, which
places every onset of `notePlan(payload, { pass, cutBeats })` at the clip's position + beats x 60
/ `transport.tempo` and converts it with the pass's frame arithmetic (`audioTimeOf`), so each
onset is a whole frame of its pass, at baseTime + beats x 60 / tempo in pass 0. The live
transport and the offline render (`offline.js` runs the same transport with the render length
as its look-ahead) schedule the same items; there is no second scheduler, and the one timer
stays the bookkeeping wake-up: every onset time comes from the compiler. Per pass:

| Field | What plays |
| --- | --- |
| `p` | the note plays iff `noteDraw(grid.seed, pass, index) < p`, that is `mulberry32(grid.seed ^ imul(pass + 1, 0x9e3779b1) ^ imul(index + 1, 0x85ebca77))` with `imul` = `Math.imul`, so pass and index never swap or cancel (`core/math.js`; `index` in the sorted notes, `pass` the loop pass, seed 0 without a grid): a render repeats exactly, live and offline play the same hits, and each loop pass draws anew. `Math.random` is never used |
| `grid.swing` | a note whose `at` is exactly an odd grid position, (2k + 1) x `stepBeats`, starts `swing x stepBeats` later, its ratchet onsets with it; a note off the grid is unmoved |
| `r` | `r` equal onsets inside the note, onset j at `at + j x len / r`, each `len / r` long, each opening its own gate |
| `slide` | when a gate sounds at the slide's start (an earlier onset's gate reaches it, touching included), the slide opens no gate, that gate lasts to the slide's end, and the Keys pitch glides to the note linearly over the node's Glide, arriving at exactly onset + Glide (K060). With no sounding note before it the slide plays as an ordinary note; its later ratchet onsets, if any, gate as ordinary onsets |
| cut | an onset at or after the clip's end (or the loop end cutting the clip) is dropped, one crossing it ends there |

Each `note` item plays through the Keys node's note path (`note-player.js`): `handle.play(t,
note, velocity, { legato: slide, onset: gate })`, the velocity delivered as `round(vel x 127)`,
at least 1, and a gate onset opens a gate record on each Envelope the Keys Gate reaches and a
trigger on each clocked node it reaches, as a key does (`live-notes.js gateTargets`). Gates that
overlap are one gate (a note that starts inside another's gate neither retriggers nor closes
it); one that only touches the previous gate's end retriggers. A note outside the Keys node's
key range is not played and warned once per clip (`key-range`), as the live keys refuse it. The
pitch records are re-played in time order from any earlier one (`handle.holdPitch(t)` holds the
pitch and the velocity there), so an edit, an onset scheduled before a later one, or STOP leaves
exactly the notes still due. Because each onset is an item of its own, an edit while playing,
a tempo change included (the same beat goes on), re-plans the onsets after the edit's horizon (`EDIT_POLICY`
`futureItem`); a sounding onset plays as scheduled (`keep-until-end`). STOP cancels every onset
not started (a ratchet's later onsets with it), releases the sounding gate at the stop time and
holds the Keys pitch there; the census is 0 once the stop resolves. Tempo is
`transport.tempo`; Tap tempo (the timeline strip's Tap button, pointer, Enter or touch) is
`transport-view.js tapTempo(taps, now)`, the transport kind's pure model W006 adopts: the mean
interval of the last four taps, each within 2 s of the previous one, clamped to the tempo range,
to 0.1 BPM; the series' fourth tap sets it with ONE `TRANSPORT_SET` (one undo entry) and ends
the series (`transport-commands.js tap`). `transport.debugInfo().steps` gives the step under the
playhead of each playing notes clip with a grid, and the Keys node's `runtime.debugInfo().notes`
entry its last onsets as scheduled and the interval between the last two.

§212 (Tone 0.0-1.0, Sweep 1.0-3.0, Silence 3.0-3.5, Pulse 3.5-4.5, base 10 s, 48 kHz) compiles
to pattern items starting at exactly 10, 11, 13 and 13.5 s and ending at 11, 13, 13.5 and
14.5 s; played through the fake scheduler, the carriers start and stop at those times
(+ `STOP_PAD_S`).

### Clip start

A clip's start is the **envelope start**, not the first audible sample, as for a V2 block: the
frame `baseTime + position` (whole frames, pass grid above) at which its voice's envelope leaves
`GAIN_FLOOR` and its carrier starts. The voice ramps to full level over `EDGE_S` (3 ms) from
there, and its release edge ends on the clip's end frame, so contiguous clips meet at the floor
exactly on the boundary frame ("Tone 0.0-1.0" is the frames [b, b + 1 s), the Sweep's attack
starting on b + 1 s). V2 does the same: `START_OFFSET_S` (20 ms) is the scheduling lead the
sequencer editor adds before it chooses the voice's `t0`, and the block starts at `t0`; the
Studio's lead is in `baseTime` (`hooks.soon()`), never added after it.

The first audible sample depends on what follows the voice, not on the clip:

- PLAY from a stopped runtime starts the graph at `baseTime` too: every route ramps 0 → 1 over
  `STUDIO_XFADE_S` and an ungated Envelope starts its attack. In the Basic Synth (three routes
  plus the Master Output fade, a 10 ms attack) the level rises like t^6: the first non-zero sample
  is 2.75 ms after `baseTime` and −40 dB of the Tone is reached at 6.5 ms (measured identically in
  chromium, firefox and webkit; `tests/browser/v31-studio-transport.cjs` derives that window from
  the constants).
- The engine's limiter (a DynamicsCompressorNode) delays what reaches the destination by its
  look-ahead, 6 ms in all three engines: the analyser sees the boundary at b + 1.006 s.

### Look-ahead

`createTimelineScheduler(model, { sampleRate, baseTime, startPosition })`:

- `advance(now)` returns the items starting in `[scheduledUntil, now + LOOKAHEAD_S)` (the
  sequencer editor's 1 s) and the automation events due in that window. A ramp is due when its
  segment begins (`scheduleAt` = the previous event's time): an AudioParam ramp interpolates from
  the previous event, so it must be scheduled before the audio thread renders that segment; a set
  is due at its own time.
- `nextWakeMs(now)` suggests the next call: half a look-ahead before the scheduled horizon,
  between 50 ms and the engine's `TOP_UP_EVERY_MS`. Timers decide only when to compile; they
  never time audio.
- After a stall, items that would start less than `SCHEDULE_LEAD_S` from now are skipped (the
  grid is kept, as `audio/scheduler.js scheduleCycles` does) and automation is re-anchored at the
  safe horizon with its authored value there.
- The first window of an anchor caps that horizon at `baseTime` while `baseTime` is still ahead
  of the clock. `baseTime` is `hooks.soon()` — already `SCHEDULE_LEAD_S` after the clock reading
  it came from, and the time the runtime starts the graph — but the first `advance(now)` reads
  the clock again; a fresh browser context had moved two render quanta by then (chromium:
  `baseTime` 0.021333 s, first advance at 0.005333 s) and PLAY skipped its first clip as late.
- When the clock has already reached `baseTime` at the first window (a starved runner: the main
  thread stalled inside PLAY, or the context rendered in bursts — webkit CI skipped the Tone
  clip of the Basic Synth this way), nothing was scheduled under that anchor yet, so lateness is
  measured against the anchor rather than the clock: the playback is re-anchored at
  `startLeadTime(now)` (`now + SCHEDULE_LEAD_S`, at least two render quanta, on a render-quantum
  boundary, as `hooks.soon()`) and every clip keeps its offset from the start. `advance()`
  reports `reanchored: { from, to }`, the transport records a `reanchor` decision and
  `start()` / `debugInfo()` return the new `baseTime`. The graph the runtime started at the old
  `baseTime` is already sounding (its start ramps were themselves late); the clips, gates and
  lanes follow the new anchor. A pattern-played Oscillator in it was built with its carrier at
  `ROUTE_FLOOR` (the transport's owned `level` with `initial`, docs/v31/compiler.md), so until
  the first clip only that floor sounds (−74 dB re the Basic Synth's Tone, measured). A stall in any later window is handled as above: late items are
  skipped.
- A pattern voice compiled after the clock passed its start (the window's lateness check read
  the clock, then the main thread was late before the voice was built: seen in webkit on CI and
  in a loaded linux container, 3 to 50 ms) keeps its grid instead of moving late as a whole:
  `compileSequence(..., { keepGrid: true })` schedules every event at `startTime + t` as on
  time and holds the voice's out gain at the floor until `joinAt`, the first render-quantum
  boundary `STOP_LEAD_S` (at least two quanta) after the audio rendered so far, as a stop, read
  once the voice is scheduled, then ramps it to 1 over `EDGE_S`. The voice loses its first
  frames, never its boundaries: the Tone's release still
  meets the Sweep's attack on the boundary frame (a clamped voice overlapped the next clip by
  its lateness). The transport records a `joined-late` decision `{ from: startTime, to: joinAt }`.
  A STOP before `joinAt` cancels the join (the out gain is a constant floor up to it, so the
  edit is exact) and the voice never rises; a STOP inside the join edge starts where the edge
  ends, at most `EDGE_S` later, so no ramping segment is edited (review #276 R-1).

## Edit during playback (§182-§183)

`scheduler.edit(nextModel, now)` rebuilds from the **safe horizon** `h = frameCeil(now +
SCHEDULE_LEAD_S)`: nothing closer to now than the engine's scheduling lead is changed. Policy
(`EDIT_POLICY`):

| Situation | Decision | Runtime action |
| --- | --- | --- |
| Parameter change (`NODE_PARAM_SET`) | live | applied now through the click-free parameter path (§80) |
| Item starting at or after `h`, compiled identically by the new model | `keep` | nothing: an edit elsewhere (a parameter, another clip) leaves it scheduled, so a pending measurement hand-off and the envelope contour stay as they are |
| Item starting at or after `h`, anything else | `cancel` + `schedule` | dispose the old voice, play the rebuilt item |
| Item sounding across `h`, unchanged | `keep` | nothing; a pattern voice whose node or pattern bus the runtime replaced continues on the new node (`continue`, reason `node-replaced`, below) |
| …clip removed or retargeted | `release` at `h` | `voice.stop(h)` / gate off (faded, `STOP_RAMP_S`) |
| …only shortened, new end after `h` | `retime-end` | `voice.stop(newEnd)` / gate off moved (compatible live edit); decided again on every later edit, and a pattern voice on a replaced node continues to `newEnd` |
| …event / measurement clip lengthened | `retime-end` | gate off moved later |
| …anything else (payload, start, a longer pattern clip) | `keep-until-end` | the current event stays; the edited clip plays from its next trigger (next loop pass or next play) |
| Clip now covering `h` that never started | `next-trigger` | waits for its next trigger |
| Automation lane changed | hold and continue | `cancelFrom: h`, a ramp in progress re-ended at `h` with its exact value, value pinned, then the new lane's events after `h` (a ramp that began before `h` now starts from the held value); where the new lane is elsewhere at `h` (a point removed, moved or re-valued, the lane's last event already behind `h`) a linear glide over `LANE_GLIDE_S` (the runtime crossfade, 20 ms) to the new lane's value, then its events after the glide. A removed lane leaves no scheduler record, and a lane added or restored (undo) while playing starts from the value its parameter has at `h` |
| Loop region changed | re-anchor | a new pass grid from `h`; the position at `h` is continuous, and one past the end of a loop that was playing is wrapped into the new region (`timeline.js resumeAt`), so the run never falls out of its loop. A notes clip under `h` plays its later onsets: exactly those whose nearest frame is at or after `h` |
| Tempo changed | re-anchor | the beat at `h` is kept, so no hit is played twice or left out; a document with nothing placed in beats (no tempo-linked clip, no Clock) stays where it is in seconds |

Every decision is recorded (`plan.decisions`, `getState().decisions`) so the behaviour is
inspectable and testable. Otherwise a tempo change is an ordinary clip change (tempo-linked
clips move).

## STOP (§184) and Escape (§185)

`scheduler.stop(now)` (`STOP_POLICY`): `at = stopTime(now)`, `now + STOP_LEAD_S` (at least two
render quanta) rounded up to a render-quantum boundary: the realtime default of the sequencer's
`voice.stop()` and the same lead and boundary as the engine's releases (`hooks.soon()`), so the
voices and the runtime's output fade start on the same quantum, on frames not rendered yet, and
no ramp starts mid-quantum. Sounding items are released (`voice.stop(at)`: the voice's output
gain, a constant 1, is held at `at` and faded to the floor over `STOP_RAMP_S`; its envelope,
frequency and AM schedules are not edited while they sound; its sources stop after a further
`STOP_PAD_S`, and once every source has ended the voice cancels its remaining automation and
disconnects its nodes); scheduled items that have not started are cancelled (disposed, never
heard); every automation lane is held at its exact value at `at`;
future scheduling is cancelled (`advance` returns nothing, `nextWakeMs` returns null); the model
is never touched; the playhead returns to the position playback started from (RETURN goes to 0).
There is no pause (§93): stop and play again.

`resolveEscape({ gesture, popup, selectionMode, audioActive })` returns the first applicable of
`cancel-gesture`, `close-popup`, `cancel-selection-mode`, `stop-audio`.

## Automation (§97-§104)

### Curves (§98)

A point's curve says how the value arrives at it from the previous point (Web Audio's convention):

| Curve | AudioParam call | Legal |
| --- | --- | --- |
| step | `setValueAtTime(v, t)` | always |
| linear | `linearRampToValueAtTime(v, t)` | always |
| exponential | `exponentialRampToValueAtTime(v, t)` | parameter domain strictly positive (definition `min > 0`: frequency, Q, LFO rate) and both values > 0 |

The first point compiles to `setValueAtTime`. Exponential to or from zero, and exponential on a
parameter that can reach zero (gain, level, pan, detune, filter gain in dB), is rejected by
validate.js (so by the store), by `pointProblem` and by the compiler; `applyAutomation` refuses a
non-positive exponential target.

§211 (filter cutoff 0 s 500 Hz, 1 s 2 kHz, 2 s 8 kHz, base 5 s) compiles to exactly:

| Curve | Events |
| --- | --- |
| linear | set(500, 5), linearRamp(2000, 6), linearRamp(8000, 7) |
| step | set(500, 5), set(2000, 6), set(8000, 7) |
| exponential | set(500, 5), expRamp(2000, 6), expRamp(8000, 7) |

### Compiler and applier (§99)

`compileLaneEvents(points, { paramDef, sampleRate, posStart, posEnd, toAudio | baseTime })`
returns `[{ method, value, time, position, pointId, boundary? }]`: an anchor set at `posStart`,
the points inside the segment, and a boundary ramp at a loop cut. Values are clamped to the
parameter range and frequencies to 0.95 × Nyquist of the running context. Before the first point
the lane holds the first value, after the last the last. `applyAutomation(paramLike, events,
{ cancelFrom })` is the one applier; `holdAutomation` / `holdEvents` hold a param exactly (native
`cancelAndHoldAtTime` where present, otherwise the value computed from the schedule with the
in-progress ramp re-ended, as `compileSequence` does).

### Scales (§101)

`automationScale(paramDef, { sampleRate })` gives `{ kind, unit, min, max, toNormalized,
fromNormalized, format, ticks }` per parameter — no shared 0-1 chart:

| Kind | Parameters | Mapping |
| --- | --- | --- |
| log | frequency (display 20 Hz-20 kHz, capped at the running safe maximum), Q (0.1-30), LFO rate | logarithmic |
| db | linear amplitude (Gain gain, levels) | 20·log10, −60 dB at the bottom, 0 = −∞ |
| linear | dB-valued parameters (filter gain), detune, others | linear in the parameter's unit |
| bipolar | pan −1..1 | linear, centre in the middle, "L 50 %" / "C" / "R 50 %" |

### Editor actions (§100, §102)

`pointAtLaneCoordinates` maps a double-click or tap to `{ time, value }`; `editPointAction`
(drag, curve change; value clamped, illegal exponential refused) and `nudgePointAction`
(keyboard: 1 % of the scale per step, ×10 with large, 10 ms time steps) produce
`AUTOMATION_POINT_MOVE`; `automateParameter` (Inspector AUTOMATE) reveals the lane or creates it
with one point at the parameter's current value, only where the lane would play (the clip-target
policy above); `curveOptions` lists the legal curves.

### Automation and modulation (§103-§104)

Automation authors the **base** value over time; modulation is continuous control from another
node, owned by the modulation edge (`depth`, `polarity`, `mapping`, `offset`) and never simulated
by rewriting automation. The rule (`combineAutomationAndModulation`):

```
actual = clamp((base + Σ linear contributions) × 2^(Σ log contributions))
contribution = offset + depth × m'      m' = m (bipolar) | (m + 1) / 2 (unipolar), m ∈ [−1, 1]
```

Linear-mapped edges add in the parameter's unit, log-mapped edges add octaves; muted edges add
nothing; the clamp is the parameter range (frequencies also 0.95 × Nyquist). Example: base
1000 Hz, LFO depth 1200 Hz bipolar at m = 0.5 → 1600 Hz. `modulationRange` gives the band the
editor can draw around the automation curve. The graph runtime realises the rule with AudioParam
summing: the base value is automated on the parameter and the modulator reaches the same
parameter through its depth gain.

## Transport integration (§93-§95, §180-§185)

`createStudioTransport({ runtime, engine, store, onClaimOutput, onMeasurement })` plays the
store's model, graph and timeline, on the ONE AudioEngine. It is the only module here that
touches Web Audio objects, and it does so only through the runtime's handles.

| Call | Effect |
| --- | --- |
| `start({ position })` | `onClaimOutput({ owner: 'studio', position })` (false refuses), `runtime.setOwnedParams`, `runtime.apply`, `runtime.start()`; the start's crossfade time is the anchor's `baseTime`, so a clip at position p sounds at `baseTime + p` on whole frames; then the first scheduler window |
| `stop({ fast })` | `scheduler.stop(now)` applied (sounding voices `voice.stop(at)`, pending ones disposed unheard, every lane held at its exact value, gate-owned envelopes released), owned parameters released, `runtime.stop({ fast })`; resolves with the counts once released (0 nodes, 0 sources); the model is never touched; the playhead returns to the play start |
| `returnToStart()` / `locate(p)` | the return point becomes p; while playing, the current schedule is stopped as above (without stopping the graph) and a new anchor starts at `hooks.soon()` from p |
| `setLoop({ enabled, start, end })` | `LOOP_SET` through the store, then `sync()` (the scheduler re-anchors, `EDIT_POLICY.loopChange`) |
| `sync()` | the store's model now: owned parameters, `runtime.apply`, ownership and node rebinds, `scheduler.edit(model, now)` applied. The UI's store `onChange` calls it; every wake-up also compares the store revision |
| `admit(next, { revision })` | the store's commit gate (ADR 0035, V431 review #15). While playing, it does what `sync()` does for `next`, before the store commits it. If the runtime refuses (validate or prepare), the owned parameters go back to the current model and `{ ok: false, phase, reason }` refuses the edit. While stopped it admits everything. The workspace passes it to `createStoreHandle({ gate })` |
| `escape({ gesture, popup, selectionMode })` | `resolveEscape` with `audioActive` = playing or the runtime running; `stop-audio` stops fast (8 ms, `STUDIO_FAST_STOP_S`) |
| `playhead()` | `positionAt(anchor, ctx.currentTime)` while playing, else the return point |
| `debugInfo()` | playing, anchor, voices, gates, lanes, claims, gated envelopes, owned parameters, `unplayed` (id, code, reason), late skips, decisions, `diagnostics` (owner `transport`, coded) and `warnings` (their text) (`docs/v31/compiler.md` "Diagnostics") |

Timing. There is one timer, the bookkeeping wake-up: it is armed with `scheduler.nextWakeMs`
(half a look-ahead before the scheduled horizon, at most `TOP_UP_EVERY_MS`), calls
`advance(ctx.currentTime)` and applies what it returns. It decides when to compile, never when a
sound happens; every time comes from the scheduler. After the last window of a non-looping
timeline the wake-up waits until the end (+ `STOP_PAD_S`) and stops the transport ('ended').

What plays where:

| Timeline content | Played as |
| --- | --- |
| pattern clip on a Sequence | `compileSequence(item.sequence, ctx, handle.info.destination, item.startTime, { track, source, timers })` with the node's accounting; a finished voice untracks its nodes at once (`onEnded`), so a long loop never accumulates. The Sequence's TRIGGER edges into an Envelope `gate` gate that envelope for the clip; those into a Random `trigger` or Step Modulator `clock` clock it at the clip start (`handle.clock(t, k)`: the k-th trigger since PLAY, k from 0, sets value / step k, and value / step 0 holds from PLAY, so a first trigger after PLAY changes nothing audible (review V272 R-5, decided); an edit that removes a trigger re-renders the later steps from the horizon). A muted TRIGGER edge gates and clocks nothing, and muting or unmuting one during playback reschedules the future clips |
| pattern clip on an Oscillator | the oscillator is **pattern-played**: its free-running carrier is held at `ROUTE_FLOOR` (its `level` AudioParam is owned by the transport; built in this transaction → set at once, already sounding → 20 ms ramp) and the voices (the oscillator's waveform, `clipSequence`) play into a pattern bus (gain = the oscillator's level + `runtime.baseOffset(id, 'level')`, the base the runtime would give the carrier) connected to every AUDIO route leaving the oscillator. They pass its routes, crossfades included, and everything downstream (OSC → ADSR → FILTER → MASTER in the Basic Synth). A level change glides the bus; a lane on the oscillator's level drives the bus (offsets added). **Modulation into its `level`** reaches the voices: every active CONTROL edge into `level` is re-routed from the carrier's level AudioParam onto the pattern bus gain — the edge's depth gain feeds a path gain into the bus (1) and one into the carrier's level (0). Claiming an oscillator that already sounds ramps the carrier path 1 → 0 together with the carrier's own 20 ms fade, releasing it ramps it 0 → 1 with the carrier's fade-in (click-free both ways); edges built during playback are silent when they are re-routed. Depth, polarity and offset edits keep acting on the edge (its gain, the bus base) |
| gate event clip on an Envelope | `handle.gate(startTime, duration)`; an envelope the timeline gates is closed at PLAY (`release`) and opened again when no gate clip targets it any more. Gates that overlap on one envelope (gate clips, or the clips of a Sequence whose TRIGGER edge gates it) are one gate, their union: opened by the earliest, released at the latest end; a gate starting inside another neither retriggers nor closes it (one that only touches the previous gate's end retriggers) |
| automation lane | `applyAutomation(handle.modTarget(param, 'linear').param, events)`; the parameter is owned (`runtime.setOwnedParams`), so the runtime's base glide and live updates skip it (the adapters' explicit `owned` argument, `docs/v31/compiler.md` "Owned parameters"). The modulation edges' constant offset (`runtime.baseOffset`, none in the templates) is part of the base (§103): on a strictly positive parameter, where exponential ramps are legal (frequency, Q, LFO rate), the lane schedules its authored values and an offset source (a `ConstantSourceNode` on the node's accounting, summed into the same AudioParam, disposed with the node) carries the offset, because a geometric ramp between shifted ends is not the shifted ramp; on any other parameter (step and linear segments only, which an added constant keeps exact) the offset is added to the scheduled values. Lane plus offset stays inside the parameter's bounds. Values, offsets and bounds are in the parameter's unit and reach the AudioParam at the adapter's `modTarget` scale, the one the static value and the edges use: a Random or Step Modulator `rate` lane in Hz drives the `AudioBufferSourceNode`'s `playbackRate` at Hz × 480 / sampleRate (one control value lasts 480 samples at playbackRate 1), every other lane's scale is 1. A changed offset reaches the lane from the edit's horizon: the offset source glides (τ `PARAM_TAU_S`), an added offset glides onto the lane over `LANE_GLIDE_S` |
| measurement clip | data: `onMeasurement({ type: 'schedule', model, key, clipId, action, target, trackId, pass, position, startTime, endTime, duration, truncated })`, then `cancel` / `release` / `retime` / `edit` (`{ type: 'edit', model }` after every applied edit while one is scheduled) / `stop` events. The Studio workspace supplies the hook (`studio/measurement-run.js`, see "Measurement clips" below) |
| notes clip on a Keys node | each onset (a `note` item) through the Keys note path and its gate as gate records on the Envelopes the Keys Gate reaches (`note-player.js`; "Notes clips on the audio clock" above) |
| anything else | not played; listed in `debugInfo().unplayed` with its code and reason (`TRANSPORT_TEXT`): an event clip on a source (`event-target`), a `trigger` event clip (`event-target`), a notes clip on the XY pad or a voice engine (`notes-unplayed`), a target that is not ready (`target-unavailable`) |

Edits during playback apply `scheduler.edit`'s plan as `EDIT_POLICY` says: `cancel` disposes the
not-yet-started voice, `schedule` plays the rebuilt item, `release` / `retime-end` call
`voice.stop(at)`, lanes are held at the horizon and continue (`applyAutomation` with
`cancelFrom`); a removed lane is held, then glides back to the parameter's base (its offset
source glides to 0 with it). Graph edits go
through `runtime.apply` first; then:

- a node rebuilt by the runtime (`node-replace`): its lane continues on the new AudioParam from
  the horizon with the exact value there (`rebind`); a pattern-played oscillator is claimed
  again (built silent, so at once); voices sounding into the old node fade with the runtime's
  crossfade (recorded as `release`, reason `node-replaced`) and continue on the new node from a
  render quantum at or after the horizon (H001; `continue`, reason `node-replaced`): the same
  compiled sequence from the offset it has reached (`compileSequence` `offset`; each siren, AM
  or FM modulator on the phase it has reached there, a phased PeriodicWave), with the node's
  waveform now, to the clip's end or the end a retime gave it, through a gain on the new node's
  accounting. The voice rises linearly from 0 over `STUDIO_XFADE_S` through that gain times the
  new routes: when it starts at the runtime's crossfade time the routes' own 0 -> 1 ramp fades
  it in (the gain holds 1, complementary to the old routes), and a later start, after a
  main-thread delay, divides the routes' ramp out (`fadeCurve`). So an Inspector waveform edit
  is heard at once instead of silencing the clip until its next trigger. A voice that has ended
  or is released is not continued, nor one whose clip ends within `STUDIO_XFADE_S` of the
  continuation. The old voice's routes fade from the runtime's crossfade time, so a main-thread
  stall of more than `STUDIO_XFADE_S` between `runtime.apply` and the continuation leaves a gap
  of that stall less the crossfade; the future ones are rebuilt on
  the new node: a waveform change compiles a new sequence (`cancel` + `schedule`), and a kept
  future voice whose node or pattern bus was replaced is discarded unheard and played again
  (`cancel`, reason `node-replaced`);
- an envelope whose gates changed is re-rendered from the horizon: held (or released when no
  gate is sounding), the sounding gate's release, every later gate again. A gate interrupted in
  its attack by such an edit is held at its value at the horizon (a flattened attack, no step);
- a filter bypass (`enabled`) change while one of its parameters is owned rebuilds the filter
  (`rebuildWhenOwned`: `createFilterStage.update` would re-glide the owned cutoff); the bypass
  is then the runtime's 20 ms route crossfade instead of the stage's internal one, and the lane
  continues on the new biquad from the horizon (`rebind`).

**Offline rendering is this transport.** `renderStudioOffline` (`offline.js`) builds the
runtime on the offline engine, creates the transport with a fixed store and `lookAheadS` = the
render duration, and calls `start()`: the one start schedules every item and automation event
that begins inside the render, with the same anchor (the runtime's start time) and the same
routing as live playback — pattern-played oscillators, gates, owned lanes, constant modulation
offsets, modulation into a pattern level. `planOfflineRender` classifies clips with the
transport's `clipPlayReason`, so the plan lists exactly what the transport would not play (the
Basic Synth / Subtractive Synth lists nothing). `tests/unit/v31-studio-parity.test.mjs` compares
the complete scheduled Web Audio trace of the Subtractive Synth, live and offline, at exact
times.

### Measurement clips (§106-§110; plan V424, V425)

`src/js/studio/measurement-run.js` `createStudioMeasurementRun` is the transport's
`onMeasurement` in the Studio workspace. It orchestrates the V3 measurement layer and never
duplicates it:

- **One pass is one measurement.** The first `schedule` of a pass derives the recipe from the
  model (`provenance.js recipeFromStudio` at the running context's sample rate: the stimulus
  from the Sweep wired to a Transfer Analyzer REFERENCE, pre-roll / tail / noise-check from
  their clips) and arms the hand-off `HANDOFF_LEAD_S` (0.25 s) before that clip's `startTime`
  on the audio clock. The rest of
  the pass joins it; nothing is measured twice. A topology that cannot be measured (no
  Transfer Analyzer, no logarithmic Sweep reference) is reported with its reason and the pass
  plays on.
- **Hand-off.** A hand-off due within `HANDOFF_NOW_S` (50 ms, i.e. a clip at the start) runs in a
  microtask, before the Studio's first scheduled sound (one scheduling lead ahead) is heard;
  a later one is a bookkeeping timer, never audio timing. The Studio releases the output first
  (`transport.stop({ fast: true })`, 0 nodes), so Studio sound in the last 0.25 s before the
  first measurement clip is cut. Then the MEASURE workspace's engine runs the recipe
  (`measure.js measureRunRecipe`) **anchored on the clip**: `startAt` = the clip's `startTime`,
  and the engine schedules its first capture (the noise check, else the first run) there on
  the audio clock (`notBefore`), never before; when preflight ends after it, at once. So the
  timer only decides when preflight starts: a late timer (background throttling) can delay a
  start only past its anchor, not move it (review V431 R1). The engine is the same
  MeasurementEngine state machine (PREFLIGHT,
  NOISE_CHECK, READY, ARMED, MEASURING, ANALYZING, COMPLETE), capture io (microphone, or the
  TEST CONTEXT loopback), calibration, abort paths and output exclusivity as a measurement
  started in MEASURE. Its own stimulus is the very samples the Sweep node renders
  (`renderStimulus` of the same spec).
- **Result.** A COMPLETE result is saved as MEASURE saves one (`experimentFromResult`), named
  after the Studio unless a name was typed in MEASURE, with `withStudioProvenance(experiment,
  model)`: the block records the model that ran (schema version, `studioHash`, execution
  state), beside the recipe, which stays authoritative (ADR 0019, `configHash` unchanged). The
  result is shown in MEASURE as well.
- **Edits while armed.** An edit that moves the pass's clips cancels them and the `schedule`
  that follows arms the hand-off again (review V272 B2). Any other edit admitted while armed
  (`edit`, with the model the transport now plays) is not left out (review V272 R-2): it
  becomes the model the hand-off measures, and at the hand-off the recipe is derived again
  from it. A changed recipe (a Sweep end set to 10 kHz) is the one that runs and the
  provenance block records the edited model; a recipe now refused (a Master Output level that
  is not the one MEASURE plays at, review V272 A5) fails the run with that reason, the Studio
  keeps the output and the pass plays on; an edit the recipe does not read runs as armed. The
  hand-off decides rather than each edit, because a move of several clips one by one passes
  through layouts the recipe refuses.
- **Stop and abort.** A `stop` or the `cancel` of the pass's clips before the hand-off disarms
  it; the hand-off's own STOP is ignored. During the measurement, STOP, Escape, page hide and
  leaving the workspace abort it like any measurement; Studio PLAY is refused while it owns the
  output. The workspace's task strip shows MEASURE's state and progress with Abort.

Tests: `tests/unit/v31-studio-gaps.test.mjs` (hand-off on the audio clock, the `startAt`
anchor reaching the engine's first capture, refusals, a real MeasurementEngine on a synthetic
io, the saved block verifying) and
`tests/browser/v31-studio-workflows.cjs` (`measure-from-studio`, on the loopback in three
browsers).

A lane on an Oscillator's `detune` owns the oscillator's `detune` AudioParam, which also carries
the log-mapped frequency modulation's constant cents: `baseOffset(id, 'detune')` includes those
cents, so the lane schedules them with its values and a removed lane glides back to base plus
them (review V431 X2/X8); a changed edge reaches the playing lane from the edit's horizon. The
lane plus those cents is bounded by `detuneCeiling` (automation.js): the cents that keep the
frequency's base, or its lane's peak, at 0.95 × Nyquist of the running context, and re-bounded
when the frequency changes; a lane the bound clamps is listed in `debugInfo().limitedLanes`
(V272 review A7).

Known limitations: an offline render of a
looping timeline compiles at most `MAX_PASSES_PER_WINDOW` (4096) loop passes.

## Model and action additions

Additive to V404 (`schema.js`, `validate.js`, `actions.js`); a model without tempo-linked clips
serializes and hashes exactly as before.

| Addition | Where |
| --- | --- |
| optional clip field `musical: { startBeats, durationBeats }`, `CLIP_TIME_BASES`, `MUSICAL_TOLERANCE_S` | schema.js, import structure check |
| `musical-measurement`, `invalid-musical`; exponential only on strictly positive domains; active loop ≥ `MIN_CLIP_S` | validate.js |
| `CLIP_ADD` with `timeBase: 'tempo'` or `startBeats` / `durationBeats` | actions.js |
| `CLIP_MOVE`, `CLIP_RESIZE` keep tempo-linked clips linked | actions.js |
| `TRANSPORT_SET` tempo change rescales tempo-linked clips ("Change tempo") | actions.js |
| `DUPLICATE` `placements: { [clipId]: { start, trackId? } }`; copies keep their link | actions.js |
| `CLIP_UPDATE { clipId, payload?, target? }`, `CLIP_SET_TIME_BASE { clipId, timeBase }`, `MARKER_MOVE { markerId, time?, kind?, label? }` | actions.js |

All are undoable through the existing snapshot history (§208 semantics: undo restores the exact
earlier model).

## Decision candidates

`SAFE_HORIZON_S` (= `SCHEDULE_LEAD_S`, 20 ms), `TIMELINE_LOOKAHEAD_S` (= `LOOKAHEAD_S`, 1 s),
one voice per pattern clip, the loop boundary rules above, `EDIT_POLICY`, `STOP_POLICY` (playhead
returns to the play start), `CONTIGUITY_TOLERANCE_S` (1 µs), `MUSICAL_TOLERANCE_S` (1 µs),
`MIN_LOOP_S` (10 ms), `DB_SCALE_FLOOR` (−60 dB), the measurement clip bounds, and that pattern
clips may overlap (separate voices).

### Clock and trigger chains (K023)

A **Clock** node ticks on the grid m × T of timeline position from 0, T =
`divisionSeconds(division, transport.tempo)` (`studio/nodes/common.js`; 1/1 to 1/32 of a 4/4
bar). The timeline compiler plans its ticks per pass (`studio/clock.js clockTicks`), so a loop
pass replays the ticks of its range, a tempo change re-plans the later ones (EDIT_POLICY), STOP
cancels the pending ones, and the offline render plays the same ticks. The transport fans each
tick out along the Clock's unmuted TRIGGER edges (`transport.js fanOut`): a gate of half a period
on an Envelope, a clock tick on Random and the Step Modulator. A Clock runs while the transport
plays the timeline; a timeline with no clip or lane has no length, so a Clock alone ticks nothing.

The Step Modulator's **Trigger** output relays each step it takes on its clock (none after the
last step of a `once` run), so a chain Clock → Step Modulator → Envelope gates on the steps. A
trigger event clip on Random or a Step Modulator clocks it as a trigger edge does, and makes it
`clocked` (`compiler.js`) even without a clock edge.

### One TRIGGER fan-out and one ownership rule (K103)

The transport and the live note router (`studio/live-notes.js`, the Synth panel and the Studio
keys) share one fan-out, `studio/trigger-fanout.js`: from any TRIGGER output (a Keys or XY pad
Gate, a Clock, a Sequence or Step Modulator Trigger, read from the registry) along its unmuted
edges to every TRIGGER input it reaches (an Envelope's Gate, a Random's or Step Modulator's
clock), through each Step Modulator's relay. Scheduled, a notes clip's and a gate clip's Keys Gate
take the same path as a pattern clip or a Clock; live, a key's Gate walks the same hop with the
same relay rule, and a relayed gate closes with the key's.

One ownership rule decides who gates an input. While the transport plays the timeline, the
TRIGGER inputs it drives (`timelineGateInputs`: the targets of gate and trigger clips, and every
input a Sequence, a Keys node with clips, a clocked Step Modulator or a Clock reaches) are the
timeline's: a live gate on one is refused, gates nothing there, and the note's result names it
(`owned: { code: 'timeline-owned', reason }`), which the Synth and Studio keys say in the polite
live region. While the transport is stopped (armed), live gates own every input.
