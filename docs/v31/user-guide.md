# OSCILLA Studio user guide (V3.1)

Studio is the patching and composition workspace of OSCILLA: a graph of nodes joined by typed
cables, a timeline of clips and automation lanes, and a transport, all playing on the one audio
engine of the Playground. This guide is the short "how do I"; how it works is in
[the model](studio-model.md), [the compiler](compiler.md), [the timeline](timeline.md),
[patches and provenance](patches-and-provenance.md) and [performance](performance.md); what was
built, with its evidence, is [the final report](studio-report.md).

Start quietly, especially on headphones: Studio plays through the same master chain, limiter
and ceiling as the Playground, and every level is relative to digital full scale, not a sound
pressure.

## Open Studio and start from a template

1. Choose **Studio** in the navigation (after Experiments). The Playground's compact Studio
   panel has **EXPAND STUDIO**, which opens the same document.
2. **Templates** lists the shipped documents: Basic Tone, Subtractive Synth, Sweep Sequence,
   Stereo Beat, Filter Automation, Measurement Sweep, First Patch, Filter Envelope Synth, FM
   Chime, Ring Mod, Drive Lead, Macro Pad, Step Bass and Demo song: Lantern in the Slag Yard.
   **Open** replaces the current Studio; if it has unsaved changes the dialog says so first.
3. **Play** (Space) plays the graph and the timeline; **Stop** (Esc) releases every node. The
   Playground voice, the Sequencer and Studio are exclusive: starting one stops the others. For a screen
   reader the button is always "Play the Studio", a toggle that reads as pressed while the
   Studio plays.

4. From a lab: Filter Lab, Synthesis (Subtractive Synth, Stereo Beat), the Sequencer and
   Measure each link to the shipped template that does their job ("Open Filter Automation in
   Studio"). The template is a separate document; the lab's own settings stay in the lab.
5. **Otevřít tuto sekvenci ve Studiu** (the Sequencer's row Další cesty) opens a copy of the Sequencer's current
   pattern as a new document (one Sequence node, one clip per block), the same pipeline as
   importing a sequence file. With unsaved Studio changes nothing is replaced and the notice
   says so.
6. The toolbar's **Back** button returns to the workspace Studio was opened from and names it
   ("Zpět na Sekvencer"); when Studio is the first workspace the page opens, it is the
   Playground.

Below 768 px the workspace shows one of **Graph**, **Timeline** and **Inspector** at a time
(tabs and their panels). On a touch screen, **Frame all** and **Frame selection** do not zoom
out so far that a port is smaller than 24 px: a large graph is centred, and you pan to the
rest.

On the graph, drag empty canvas, turn the wheel or scroll with two fingers to pan (Shift turns
a vertical wheel sideways). Ctrl/⌘ + wheel, a trackpad pinch and a two-finger touch pinch zoom
at the pointer, as do **+** and **−**. Chromium and Firefox report a trackpad pinch as a Ctrl
wheel and Safari as its own gesture events; both are handled, but the browser checks send
these events rather than a real trackpad pinch. **Minimap** in the graph controls shows the whole graph
and the part in view; press or drag on it to move there.

## First patch

**First Patch** (`#m=studio&st=first-patch`; Learn's **Signal path** card links to it, and the
empty graph names it) starts as a sawtooth Oscillator into the Master Output. Its timeline has
five markers whose labels are the steps: 1 Press Play; 2 Add a Filter between them (Add node,
then rewire); 3 Move the Filter cutoff; 4 Add a Spectrum from the Filter output (cable to
empty canvas); 5 Save it as a patch. **[** and **]** on the timeline move the playhead to
the previous or next step, and the Inspector's **Notes** (with nothing selected) say each step
in full. It is a template with notes, not a guided path: nothing checks or locks the steps.

## Links and fullscreen

- **Copy link** (the chain-link button after Frame all in the toolbar) puts a link to the current view in the
  address bar and on the clipboard (a dialog shows it when there is no clipboard, for example
  from some `file://` pages). It names the Studio workspace and the current view, plus the
  template while the document is that shipped template unmodified, for example
  `#m=studio&st=filter-automation&sv=timeline`. After any edit, or for a saved or imported
  project, the link carries the workspace and the view only and says so: share the document
  itself by exporting a project file. A link never carries a graph.
- **Opening a link** shows Studio, the view (`sv`: `graph`, `timeline` or `inspector`) and the
  template (`st`, one of the shipped template ids). Nothing plays until you press Play. An
  unknown template or view, an empty or repeated value, or `st` / `sv` without `m=studio` is
  refused whole with the reason, and nothing changes. If the current Studio has unsaved
  changes, the link does not replace it: the Templates dialog opens, names the linked template
  and repeats the unsaved-changes note, and **Open** is your choice.
- The Studio keys sit beside the Playground's own link and the Measure recipe link; each reads
  only its own keys. Copy link in Studio writes the Studio keys alone, and a recipe link copied
  in Measure leaves them out. When an address carries both, the Studio keys win: Studio opens
  and the recipe still fills the Measure setup (ADR 0045).
- **Unsaved changes.** While the document has unsaved changes ("unsaved changes" next to its
  title), a reload, a closed tab or leaving the page makes the browser ask first. Switching
  workspace, Back and Forward never ask: they stay in the page and keep the document.
- **Fullscreen** (the button with two diagonal arrows, next to Copy link) shows the
  Studio workspace alone on the screen through the browser's fullscreen; press it again, or
  Esc, to leave. Leaving the Studio workspace leaves fullscreen too. It is optional: the
  workspace already fills the window without it. Where the browser has no fullscreen for part
  of a page (Safari on iPhone, for example) or it is turned off, the button stays but is marked
  unavailable, and pressing it says why.
- While Studio is fullscreen, Esc belongs to the browser first. In the tests, Firefox and
  WebKit leave fullscreen and do not pass that key press to Studio, so a second Esc is the
  usual Studio Esc (cancel a drag, close a picker, else stop). **Stop** in the toolbar always
  stops.

## Create a node

- Click an item in the **Node library** to add it at the centre of the graph, or drag it onto
  the graph to place it.
- Press **N** (or double-click empty canvas) for the searchable **Add node** picker; Enter adds
  the first match, which the status line names as you type. The letters of a name in order are
  enough ("fltr" finds Filter), and so is a short alias ("lp", "hp", "bp", "eq" for Filter,
  "vco" for Oscillator, "vca" for Gain). Exact names come first, then names that start with
  what you typed, then aliases, then the looser matches. With nothing typed, the types you added
  most recently in this session are listed first (never saved). An empty graph says so on the
  canvas, with these ways to begin.
- A Studio has exactly one Master Output; the library says so instead of adding a second.

## Connect nodes

- Drag from an output port to an input port. Port glyphs show the signal type (audio, control,
  trigger, analysis); compatible inputs are emphasised while you drag.
- Without dragging: select a node and press **C** (or **Connect…** in the Inspector) for the
  list of inputs that can take its output; Enter connects. On a touch screen, tap an output,
  then tap a highlighted input.
- Drop a cable on empty canvas to add a node that accepts it, already connected.
- Drop a cable on a single input that already has one: the new cable replaces it (a parameter
  input takes several cables, so the new one is added beside them). Dropped on a node's body, a
  cable takes a free input first. Drag a cable off its input to move it to another input, or
  drop it on empty canvas to delete it; a muted cable stays muted, and its depth and mapping
  carry over only to the same parameter. On a parameter input with several cables, click the
  cable you want first. Each is one undo step, and a move the types or a feedback loop forbid
  is refused with the reason.
- **Shift+Delete** deletes the selected node and connects what fed its signal input (not a
  modulator of its own parameters) to what it fed, where the types allow, muted if either
  cable was (otherwise it deletes the node and says why; a source left out is named).
- **L** lays the graph out in signal order, left to right, with the fewest crossing cables it
  finds, each port row where its card draws it. When the graph would not fit the viewport at a
  touch-sized zoom (a phone), it wraps into rows, cut where the fewest cables cross between
  them, and says how many; it keeps one strip when rows would not fit larger or would cross
  more cables. It is one undo step, it moves boxes only when you press it, and it
  changes positions only, never the sound or the document's studioHash (ADR 0087).
- **M** mutes or unmutes the selected connections.
- With a screen reader, a node reads its name, kind, settings and how many input and output
  connections it has; the Inspector's Connections list and the Connect dialog name each port
  and what it is connected to.
- A connection that cannot work is refused with a sentence, for example an audio output on a
  trigger input, or a loop that would feed audio back into itself without a delay. Nothing is
  changed silently.

Cables keep one look per signal type, the same in the Studio graph and in the Playground's
compact Studio (one edge style table, `src/styles/studio.css`):

| Signal type | Cable |
| --- | --- |
| Audio | blue, solid |
| Control | purple, dashed (6 on, 4 off) |
| Trigger | orange, pulse: short dashes (2 on, 3 off) |
| Analysis | green, dash-dot (9 on, 3 off, 2 on, 3 off) |
| Muted (any type) | faint, dotted (1 on, 4 off) |

In the Studio graph a cable that carries nothing has a sparse dash and a cross at its middle.
In the compact Studio every cable ends at its port: inputs on a chip's left edge, outputs on
its right, in the node's port order, so a modulation cable reaches the parameter it moves
(the LFO's cable into the Filter's cutoff) below the audio cable into the same Filter.
Selecting a chip there tells a screen reader which cables come in and their types.

## Edit parameters

Select a node: the **Inspector** shows its parameters with their units and ranges. Type a value
("2.4k" for 2400 Hz) or use the slider; a value out of range is refused with the range, shown on
the field, and the field shows the stored value again once you leave it (Escape restores it at
once). Each edit is one undo step (Ctrl/⌘ Z). **Automate <parameter>** creates the parameter's
automation lane; once the lane exists the button reads **Show <parameter> lane** and the field
reads "Base …": the lane sets the parameter, and the value typed there is used only without
the lane.

A **Microphone** node starts with its input off. Select it and choose **Allow microphone** in the
Inspector: the browser asks for permission, and once it is given the node opens the input when
the Studio plays (at once if it is playing). If the browser refuses, or no microphone is found,
the Inspector says why and the input stays off; allow it in the browser's site settings and try
again. If the input fails or ends while the Studio plays (the device was unplugged, the
permission withdrawn), choose **Allow microphone again**: the Inspector says when it is open, or
why it is not. The input is used for analysis only: it is never recorded, stored or uploaded, and
it can only feed analysis nodes, never the speakers. Firefox and Safari may ask a second time
when the Studio first plays with the microphone.

## Find a node

Press **/** (or the search button in the Signal graph header) and type part of a name, a type
("filter"), a category ("modulation") or an alias ("vca"); the letters of a name in order are
enough ("fltr"), ranked as in the Add node picker, and a node's own name comes before nodes that
only share its type. The status line names the node Enter selects. Enter, or a click on a result,
selects the node, frames it in the graph and moves focus to it. Esc closes the search and
returns focus to where you were.

## Transport and document settings

With nothing selected (click empty canvas, or Esc), the Inspector shows the Studio itself:
title, the **Transport** (time in seconds or bars and beats, tempo in BPM, beats per bar and the
beat unit, the loop switch with its start and end, and the timeline's length) and notes. These
are document settings: each change is an undoable edit, and tempo changes move tempo-linked
clips. The timeline's transport strip shows the same tempo.

Below the notes, the **Graph summary** lists what the graph does, derived from its connections,
in groups you open and close (Enter or a click on a group's heading): **Signal paths** (one line
per path, from each source through every node to the Master Output, nothing elided), **Not
connected to the output** (each sounding node no path reaches, marked *not heard*, with
**Connect…**, which opens the list of inputs its audio output can take; nothing is patched until
you choose one), **Modulation**, **Triggers**, **Analysis** and **Measurement**. Each node name
is a button: it selects that node in the graph, frames it and moves focus to it, as **Find
node** does. A group longer than eight lines shows its first eight and **Show all (N)** lists
the rest in place. Signal paths and Not connected start open. Screen readers also get the
same summary as one bounded sentence on the graph canvas.

While the Studio plays, the status bar at the bottom of the page says **PLAYING**, names the
**Studio** and shows the level actually in effect: **Master** and the Master Output level in dB.
Clicking or typing anywhere on the page does not change that level. If you set the Playground
gain while the Studio plays, that newer level takes over the output, and the status bar shows it
as **Gain**. The status bar's own Play button still plays the instrument (the Playground); use
the Studio's Play and Stop for the Studio.

## Is what plays what you see? (Runtime)

The same Studio view of the Inspector (nothing selected) starts with **Runtime**: whether the
graph on screen is the one the audio engine runs.

- **Not applied**: nothing runs; press Play to apply this Studio.
- **Running**: the running graph is the current revision of the Studio.
- **Previous configuration still running**: an older revision plays; the current one is not
  applied yet.
- **Refused**: the engine refused the current revision and keeps playing the last one; the
  reason and its code follow.
- **Failed**: Play was refused on this revision; the reason and its code follow.

A change of state is announced to screen readers. Below it, the **diagnostics** of what runs
(or failed to): each gives its message, code and owner (runtime or transport), and **Select …**
selects the node, connection, clip or lane it names. A live edit the running graph cannot take
is refused, so the state stays Running and the refusal is listed until a later edit is applied;
the node's own status line in the Inspector gives the same reason with its code. **Runtime
details** shows the desired revision with a short Studio hash, the applied revision with a short
plan hash and the time it was applied, the nodes that are ready, degraded or offline-only, the
cables that are live, inactive or have no audible effect, the automation lanes playing and the
parameters they own. How these are computed is in [the compiler](compiler.md) "Runtime truth".

Below the state, **Trace** lists what the last operations did, newest first: your edit, Play,
Stop or an undo. Open one (Enter or Space on its line) to read its steps in words: the change
you made, the plan the runtime compiled (with a short plan hash), whether the running graph
applied it, refused it (with the code) or had nothing to apply because playback was stopped, and
each parameter value and connection gain the audio engine was given, with the audio time. A
setting that changes nothing audible right away says `stored`: a Spectrum's scale (a display
setting), or an Envelope stage (it applies at the next gate). When an automation lane drives a
parameter, the step says the parameter is owned: the lane writes it, not your edit. A long
slider drag records many steps and pushes older operations out of the list. With a node selected, its Inspector shows only the operations that touched that node. The
trace is kept in memory for the current session only, is never saved, and holds the most recent
steps.

## Sequence on the timeline

The **Timeline** holds tracks of clips: pattern clips (the sequencer's blocks) on a Sequence or
an Oscillator, gate events on an Envelope, and measurement clips. Add a clip with **+**, drag
it to move, drag its edges to resize; snapping is chosen in the strip (time grid, bars and
beats, markers or off). Every drag has a keyboard path; with a clip focused:

<!-- timeline-keys:begin -->
Space play or stop · Esc cancel or stop · Home return · ←/→ move (Shift fine) · ↑/↓ track or value · Enter edit · Delete remove · Ctrl/⌘ D duplicate · S split at playhead · M marker · L loop · [ ] previous / next marker
<!-- timeline-keys:end -->

The details panel and the Inspector also edit a clip's start, duration and track as numbers.
A clip that the measurement engine could not run (a pre-roll longer than 5 s, a stimulus clip
on a Microphone, ...) is refused with the reason, whether you drag it, type it or import it.
Selecting one clip announces it by name and track ("Sweep clip on Source selected" in the
Subtractive Synth).

A Sequence's trigger cable into a Random's or a Step Modulator's **Clock** steps it at each
of its clip starts, counted from PLAY, and its Rate then has no effect. From PLAY the node
holds its first value (the first step, or the seed's first value); the first trigger plays
that same first value and each further trigger the next one. A Sequence clip at 0 s therefore
starts on the first step. When the first clip starts later, the first value holds until then
and its trigger brings no audible change: the second trigger is the first change.

## Automate a parameter

An automation lane belongs to one parameter and is drawn in that parameter's own scale (a
frequency lane is logarithmic). Double-click the lane to add a point, drag it, or focus it and
use the arrow keys (Page Up / Page Down for large steps); Enter types an exact value. Modulation
cables add to the automated value.

## Save, export and patches

- **Save** keeps the project in this browser; **Open** lists saved projects and patches. From
  `file://` the browser's storage may be unavailable: the library then keeps them in memory for
  this page view and says so.
- **Export** writes a `.oscilla-studio.json` file; **Import** reads a project (it replaces the
  document) or a patch (it is inserted, one undo step). A malformed or hostile file is refused
  with the reason.
- Select nodes and choose **Save as patch…** in the Inspector to reuse them; inserting a patch
  never overwrites existing nodes.
- Deleting the project that is open from **Open** keeps the graph on screen, but it is no longer
  saved anywhere: it shows "unsaved changes", and a template or a link asks before replacing it.
  Save it again to keep it.

## MIDI files

Notes go out to other programs and back as Standard MIDI Files, offline.

- **Export menu, Exportovat Studio (MIDI)** writes every notes clip of the timeline (type 1, one
  file track per Studio track, the tempo and meter first). With a clip selected, **Exportovat klip
  (MIDI)** in the Inspector writes that clip alone (type 0, from its first tick); **Exportovat
  MIDI** of the Synth's Drums tab does the same with its loop.
- **Import** also reads `.mid` files of types 0 and 1, up to 2 MB. Each track with notes becomes a
  Studio track with one clip on the Synth panel's keys or, on channel 10, its percussion; the
  whole import is one undo step. The document takes the file's tempo and meter when none of its
  clips is linked to the tempo yet; changes later in the file are not taken, and the notice says
  so. Controllers, program changes, pitch bend,
  aftertouch and SysEx are skipped; the notice names and counts them. A damaged file is refused and changes nothing.
- **Swing, ratchets and the clip's cut** are written as the onsets the Studio plays, rounded to
  1/960 of a quarter note; the clip that comes back holds those onsets, not the grid's settings.
- **Chance:** a file has no chance, so the first pass of the clip is written, with the clip's own
  seed; the notice says so.
- **A slide** is written as legato: the note before is held one tick into the next.
- **Drums** use General MIDI numbers on channel 10 (kick 36, snare 38, clap 39, closed and open
  hi-hat 42 and 46, toms 45, 47 and 50). Noise and blip have no equivalent, so they are
  written as 69 and 71, and the octave tuning of a drum is not kept; the notice names each such note.

## Render WAV

**Render WAV** (the file icon with a wave in the toolbar) renders the Studio offline and
downloads a 16-bit WAV. The dialog offers the timeline's length (or 2 s for a graph without a
timeline), says the format (48 kHz stereo, or a Recorder node's format) and lists what will not
be rendered. The render runs the same compiler, runtime and transport as live playback on an
OfflineAudioContext, so the file is what PLAY plays, and the same Studio renders the same bytes.
Progress shows under the toolbar; **Abort** drops the render. A live input (Microphone) cannot be
rendered offline: Render is then disabled and the dialog says why. Measurement clips are not
rendered; they run live.

## Measure with the Measurement Sweep template

The **Measurement Sweep** template is a transfer measurement drawn as a graph: a logarithmic
Sweep plays to the Master Output, its exact digital reference goes to the Transfer Analyzer's
REFERENCE input, and the Microphone, through Calibration, goes to its OBSERVED input. The
measurement track holds the phases: noise check, pre-roll, stimulus, tail, analysis, with the
capture window on a second track.

1. Read the safety notes in **Measure** first: do not wear headphones during a loudspeaker
   sweep, and start with a low output level.
2. The browser asks for the microphone when the measurement's setup check opens the input; the
   capture stays in this page (nothing is uploaded).
3. Press **Play**. Just before the first measurement clip (a quarter of a second) the Studio
   releases the output and hands the measurement to the measurement engine of the **Measure**
   workspace, which starts capturing on the clip's own time: the stimulus and the
   timing come from the graph and the clips (sweep range, length and level from the Sweep;
   pre-roll, tail and noise-check lengths from their clips). The task strip under the toolbar
   shows the engine's state and progress; **Abort**, Stop or Esc abort it.
4. When it completes, the result is saved as an experiment that also records the Studio that ran
   (its schema version, its hash and its execution state: nodes, parameters, cables, clips,
   automation). Open it in **Experiments**; the result is also shown in **Measure**.

The result is a relative response of the whole chain (output, loudspeaker, room, microphone),
not an absolute level, unless you use a valid calibration in Measure. While a measurement owns
the output, Studio PLAY is refused.

## Keyboard shortcuts

They apply while the Studio has focus and no text field is being edited; Tab is never taken.
Tab onto a node selects it; to select several by keyboard, Tab to the next one and press **T**:
it joins the nodes selected before. Tab onto a node that is already part of the selection
keeps the selection, and **T** on a selected node takes it out.
The same table is the Studio part of the one **Keyboard shortcuts** dialog. The keyboard button
in the toolbar, the header's **?** (named Keyboard shortcuts) and the menu all open that
dialog, and it lists the keys of the workspace in view and the keys that work everywhere
(ADR 0050).

Space has one owner in each workspace, the same at every window width. In the workspaces that
play, load or analyse the instrument's signal it is the instrument's "Podržet a hrát" (Hold to
Play), whether or not that button or "Spustit" (Trigger) is on screen there. In Studio it is the Studio transport's. Elsewhere it
starts nothing. A focused text field, native button, link, slider or tab, or an open dialog,
keeps Space instead. A focused timeline item (clip, marker, point, loop handle) is not such a
control: Enter activates it, and Space plays or stops Studio there, as the timeline keys below
say.

The compact Studio panel of the Playground and the Sequencer has no Space of its own. Its Play
button starts the Studio transport; Space on that focused button presses it, and with focus
anywhere else Space is the workspace's own: the instrument's in the Playground, the sequence's in
the Sequencer.

<!-- space:begin -->
| Workspaces | Space |
| --- | --- |
| Playground, Analyzátor, Filtry, Porovnání, Syntéza, Předvolby | Hold to play: sounds while held, stops on release (a programmed pattern: trigger once) |
| Měření, Experimenty, Výuka, Synth, O aplikaci | Nothing: Space starts no sound in this workspace |
| Sekvencer | Přehrání / zastavení sekvence |
| Studio | Play / stop the Studio transport |
<!-- space:end -->

<!-- shortcuts:begin -->
| Keys | Action |
| --- | --- |
| Space | Play / stop the Studio transport |
| Esc | Cancel a drag or connection, close a picker, else stop |
| Delete / Backspace | Delete the selected nodes or connection |
| Shift Delete / Backspace | Delete the selected node and connect its input to its outputs where the types allow |
| Ctrl/⌘ C | Copy the selected nodes |
| Ctrl/⌘ X | Cut the selected nodes |
| Ctrl/⌘ V | Paste (new ids, small offset) |
| Ctrl/⌘ D | Duplicate the selected nodes |
| Ctrl/⌘ Z | Undo |
| Ctrl/⌘ Shift Z, Ctrl Y | Redo |
| Ctrl/⌘ A | Select every node |
| T | Add the focused node to the selection, or take it out |
| N | Add a node (searchable picker) |
| / | Find a node by name or type and frame it |
| C | Connect the selected node (list of compatible inputs) |
| F | Frame the selection |
| A | Frame the whole graph |
| L | Tidy the graph: signal order with the fewest crossings, in rows on a narrow screen |
| M | Mute or unmute the selected connections |
| + | Zoom in |
| − | Zoom out |
| Arrows (Shift: ×4) | Move the selected nodes by the grid |
| Tab | Move focus (never taken by Studio) |
<!-- shortcuts:end -->

## Limits

- Not built yet: node groups, dragging several clips at once. A link opens a shipped template
  only; a saved project is shared as a file.
- Studio is responsive at about 100 nodes and 200 connections ([performance](performance.md));
  it is not designed for much larger graphs.
