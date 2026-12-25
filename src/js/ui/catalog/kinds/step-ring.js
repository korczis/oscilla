// The step-ring kind (plan issue W021, ADR 0086): one notes clip as a circle of steps, a second
// view of the clip beside the step grid, over the same controller. Step i of n sits i/n of a turn
// clockwise from the top (a swung step where it sounds); a lane's hits join into a closed
// polygon, one hit is a spoke. It holds no notes, no second editor and no clock of its own: the
// events and keys are the step grid's (steps.js) and the hand is the transport's position.

import { defineKind, prop } from '../kind.js';
import { ACCENT_VEL, STEP_KEYS, STEP_POINTER, STEP_TOUCH, stepEvents } from './steps.js';

const RING_EVENTS = stepEvents(['CLIP_UPDATE']).filter((e) => e.name !== 'value');

export default defineKind({
  kind: 'step-ring',
  version: 2,
  label: 'Kruh kroků',
  docs: 'Ukazuje a upravuje klip not jako kruh: krok leží na kruhu tam, kde zní, a údery jedné '
    + 'řady spojuje mnohoúhelník v její barvě. Upravuje vždy jednu, pojmenovanou řadu.',
  props: [
    prop.ref('clipId', 'Notový klip'),
    prop.list('lanes', 'Čísla not řad', { min: 0, max: 127, minLength: 1, maxLength: 16,
      default: [60] }),
    prop.integer('steps', 'Kroky', { min: 1, max: 64, default: 16 }),
    prop.number('stepBeats', 'Doby na krok', { min: 0.015625, max: 4, unit: 'dob',
      default: 0.25 }),
    prop.integer('beatsPerBar', 'Doby v taktu', { min: 1, max: 32, default: 4 }),
    prop.list('selection', 'Vybrané kroky', { min: 0, max: 63, minLength: 0, maxLength: 2,
      default: [] }),
    prop.list('quiet', 'Řady, které teď nehrají', { min: 0, max: 15, minLength: 0, maxLength: 16,
      default: [] }),
    prop.bool('disabled', 'Vypnuto', false),
  ],
  io: ['value', 'commit', 'transport.playhead', 'frame-loop', 'live-region', 'key-map'],
  events: RING_EVENTS,
  keys: STEP_KEYS,
  pointer: {
    events: [...STEP_POINTER, 'grid'],
    rule: 'Pás kruhu bere krok nejbližší podle úhlu: klepnutí jej přepne, tah od úderu jej '
      + 'přesune po kruhu, tah od prázdného kroku maluje, klepnutí pravým tlačítkem otevře '
      + 'nabídku. Řadu volí tlačítko s jejím názvem.',
  },
  touch: {
    events: [...STEP_TOUCH, 'grid'],
    rule: 'Dotyk bere jen pás kruhu; přes střed a vedle kruhu prst posouvá stránku. Druhý prst '
      + 'na kruhu i na mřížce gesto zruší a klip zůstane, jak byl.',
  },
  state: ['studio.clip', 'notes'],
  links: { opens: ['route:studio'], openedBy: ['route:synth'] },
  aria: {
    role: 'grid',
    parts: { lane: 'row', step: 'gridcell' },
    name: 'Mřížka o jedné řadě, té upravované; každá buňka nese název řady, číslo kroku a stav '
      + 'jako v krokové mřížce, například \'Kopák, krok 5, zapnuto\'.',
  },
  target: { min: 12, exemption: 'Na telefonu má krok na obvodu kruhu o 32 krocích asi 24 px a o 64 '
    + 'krocích asi 12 px; stejný krok má v krokové mřížce pod kruhem 44 px a pás kruhu bere dotyk '
    + 'na šířku 60 px.' },
  layout: {
    '390x844': 'Kruh vyplní šířku karty bez vodorovného posunu, řady nad ním po třech, mřížka '
      + 'pod ním.',
    '1536x1024': 'Vlevo ovládání smyčky, uprostřed kruh, vpravo řady; mřížka pod nimi v téže '
      + 'kartě.',
  },
  live: true,
  reducedMotion: 'Při omezeném pohybu ručička přeskakuje po krocích a údery neblikají.',
  truth: { none: 'kreslí noty modelu a polohu transportu; záblesk říká, že krok je na řadě, '
    + 'nikdy že zazněl' },
  impl: { modules: ['src/js/ui/kinds/step-ring.js', 'src/js/ui/kinds/ring-geometry.js'],
    issue: 'W021' },
  workspaces: ['synth'],
  transient: ['focus', 'drag-preview'],
  mount: { extras: [] },
  constants: { accentVel: ACCENT_VEL },
});
