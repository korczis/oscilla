// The step-grid kind (plan issues W001 and W008, ADR 0086): lanes of steps over one notes clip.
// The grid is a projection of the clip's notes array: a lane is a note number (its name from the
// target's key map, else the note name), and a step that is on is a note at
// at = i x stepBeats of the clip's grid. Accent is vel >= ACCENT_VEL; ratchet is the note's r,
// probability its p, slide its slide. One gesture builds one CLIP_UPDATE of the notes array;
// a list-parameter lane builds one NODE_PARAM_SET per gesture. There is no steps clip.
// Its view and model are W008's (src/js/ui/kinds/), first mounted by the Studio Inspector's step
// grid of a selected notes clip (W008); K222's Drums view mounts it next.
//
// Version 2 (W008) declares the grid change, NOTES_GRID_SET of ADR 0086 decision 2 (keep, map
// or refuse), which the Studio exports since W008; version 1 (W001) had no grid event. Version 3
// (W021) shares its events and keys with the step ring (steps.js): a drag from a hit moves it,
// and a hit is nudged, a lane rotated and its hits spread evenly, one action each.

import { defineKind, prop } from '../kind.js';
import { ACCENT_VEL, STEP_KEYS, STEP_TOUCH, STEP_POINTER, stepEvents } from './steps.js';

const NOTE_OR_PARAM = ['CLIP_UPDATE', 'NODE_PARAM_SET'];

export default defineKind({
  kind: 'step-grid',
  version: 4,
  label: 'Kroková mřížka',
  docs: 'Upravuje klip not jako řady kroků: řada je číslo noty a zapnutý krok je nota na '
    + 'at = i × stepBeats; řada seznamového parametru upravuje jeden seznamový parametr uzlu.',
  props: [
    prop.enum('mode', 'Řady', [['notes', 'Řady klipu not'],
      ['param-list', 'Řada seznamového parametru']], 'notes'),
    prop.ref('clipId', 'Klip not'),
    prop.ref('nodeId', 'Uzel seznamového parametru'),
    prop.ref('paramKey', 'Seznamový parametr'),
    prop.list('lanes', 'Čísla not řad', { min: 0, max: 127, minLength: 1, maxLength: 16,
      default: [60] }),
    prop.integer('steps', 'Kroky', { min: 1, max: 64, default: 16 }),
    prop.number('stepBeats', 'Doby na krok', { min: 0.015625, max: 4, unit: 'dob',
      default: 0.25 }),
    prop.integer('page', 'Stránka', { min: 0, max: 63, default: 0 }),
    prop.list('selection', 'Vybrané kroky', { min: 0, max: 63, minLength: 0, maxLength: 2,
      default: [] }),
    prop.list('quiet', 'Řady, které teď nehrají', { min: 0, max: 15, minLength: 0, maxLength: 16,
      default: [] }),
    prop.bool('disabled', 'Vypnuto', false),
  ],
  io: ['value', 'commit', 'transport.playhead', 'frame-loop', 'live-region', 'key-map'],
  events: stepEvents(NOTE_OR_PARAM),
  keys: STEP_KEYS,
  pointer: {
    events: [...STEP_POINTER, 'value', 'grid'],
    rule: 'Klepnutí přepne krok, Shift s klepnutím rozšíří výběr, tah od úderu jej přesune, tah '
      + 'od prázdného kroku maluje, svislý tah na řadě hodnot ji nastaví a klepnutí pravým '
      + 'tlačítkem otevře nabídku.',
  },
  touch: {
    events: [...STEP_TOUCH, 'value', 'grid'],
    rule: 'Ťuknutí přepne krok, tah od úderu jej přesune, tah od prázdného kroku '
      + 'maluje, svislý tah na řadě hodnot ji nastaví a dlouhé podržení otevře nabídku kroku.',
  },
  state: ['studio.clip', 'notes'],
  links: { opens: ['route:studio'], openedBy: ['route:studio', 'route:synth'] },
  aria: {
    role: 'grid',
    parts: { lane: 'row', laneName: 'rowheader', step: 'gridcell' },
    name: 'Každá buňka gridcell nese název své řady, číslo kroku a stav, například '
      + '\'Kopák, krok 5, zapnuto\' nebo \'Krok 5, 0,50, zapnuto\'; aria-selected značí výběr '
      + 'a aria-current=step hraný krok.',
  },
  target: { min: 44 },
  layout: {
    '390x844': 'Osm kroků po 44 px na stránku, listuje se klávesami [ a ] nebo tlačítky '
      + 'stránek; název řady stojí nad ní, protože vedle osmi kroků se sloupec názvů nevejde.',
    '1536x1024': 'Šestnáct kroků na stránku, názvy řad vedle nich.',
  },
  live: true,
  reducedMotion: 'Při omezeném pohybu mění hraný krok jen obrys aria-current: žádný přechod, '
    + 'stopa ani pulz.',
  truth: { none: 'kreslí noty modelu a krok transportu, nikdy naměřenou hodnotu' },
  impl: { modules: ['src/js/ui/kinds/step-grid.js', 'src/js/ui/kinds/step-grid-model.js',
    'src/js/ui/kinds/step-edits.js', 'src/js/ui/kinds/step-gesture.js',
    'src/js/ui/kinds/step-lanes.js', 'src/js/ui/kinds/step-tools.js'],
    issue: 'W008' },
  // Mounted in the Studio Inspector (W008) and the Synth's Drums tab (K222).
  workspaces: ['studio', 'synth'],
  transient: ['focus', 'drag-preview', 'open-entry'],
  mount: { extras: [] },
  constants: { accentVel: ACCENT_VEL },
});
