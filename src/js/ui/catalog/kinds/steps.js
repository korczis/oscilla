// What every view of the step controller declares alike (plan issues W008 and W021): its events
// and keys (src/js/ui/kinds/step-grid-model.js). The step-grid and step-ring declarations take
// them from here, so a gesture of one is a gesture of the other. Declarations only: no runtime
// module imports this file (rule 5 of W001).
//
//   ACCENT_VEL                 the velocity at or above which a step is accented (ADR 0086)
//   stepEvents(edit)           the events; `edit` lists the actions an edit of a step emits
//   STEP_KEYS                  the keys, each with its row of the Keyboard shortcuts dialog
//   STEP_POINTER, STEP_TOUCH   the events a pointer and a finger reach

export const ACCENT_VEL = 0.8;
const STEP_MENU = ['Shift+F10'];
const key = (chord, event, row) => ({ chord, event, row });

export const STEP_TOUCH = ['toggle', 'paint', 'move-hit', 'rotate', 'spread', 'clear-lane', 'menu',
  'accent',
  'ratchet', 'probability', 'slide'];
export const STEP_POINTER = ['select', ...STEP_TOUCH];

export const stepEvents = (edit) => [
  { name: 'move', emits: ['view'],
    does: 'Posune zaměřený krok po jeho řadě nebo na další řadu.' },
  { name: 'select', emits: ['view'],
    does: 'Rozšíří rozsah vybraných kroků; výběr drží vlastník.' },
  { name: 'toggle', emits: edit,
    does: 'Zapne nebo vypne zaměřený krok či každý vybraný krok jednou akcí.' },
  { name: 'paint', emits: edit, keyPath: ['Shift+ArrowRight', 'Enter'],
    does: 'Zapne každý krok, přes který přejde tah začatý na prázdném kroku.' },
  { name: 'move-hit', emits: edit,
    does: 'Přesune úder na jiný krok téže řady; délka, síla, ratchet, pravděpodobnost i slide '
      + 'zůstanou a obsazený krok tah odmítne větou.' },
  { name: 'rotate', emits: edit,
    does: 'Otočí celou řadu dokola o jeden krok.' },
  { name: 'spread', emits: ['CLIP_UPDATE'], keyPath: STEP_MENU,
    does: 'Rozloží zvolený počet úderů řady rovnoměrně po smyčce; tvar ukáže předem.' },
  { name: 'clear-lane', emits: ['CLIP_UPDATE'], keyPath: STEP_MENU,
    does: 'Smaže všechny údery jedné řady, i ty mimo mřížku, jednou akcí.' },
  { name: 'value', emits: edit, keyPath: ['PageUp', 'PageDown'],
    does: 'Svislým tahem mění hodnotu kroku: sílu úhozu nebo hodnotu seznamového parametru.' },
  { name: 'transpose', emits: edit,
    does: 'Posune krok o půltón, se Shiftem o oktávu; řadu hodnot o její krok.' },
  { name: 'copy', emits: ['view'],
    does: 'Zkopíruje vybrané kroky do schránky pohledu, aniž by cokoli upravil.' },
  { name: 'cut', emits: edit,
    does: 'Zkopíruje vybrané kroky a jednou akcí je vypne.' },
  { name: 'paste', emits: edit,
    does: 'Vloží od zaměřeného kroku, oříznuto na konci řady, takže její délka zůstane.' },
  { name: 'clear', emits: edit,
    does: 'Vypne vybrané kroky; na prázdném kroku nevytvoří žádnou akci.' },
  { name: 'page', emits: ['view'],
    does: 'Ukáže předchozí nebo další stránku kroků; stránku drží vlastník.' },
  { name: 'menu', emits: ['view'],
    does: 'Otevře nabídku zaměřeného kroku: přízvuk, ratchet, pravděpodobnost a slide.' },
  { name: 'accent', emits: ['CLIP_UPDATE'], keyPath: STEP_MENU,
    does: `Přízvuk kroku zapíše jeho sílu úhozu na ${ACCENT_VEL} či výš, nebo pod ni.` },
  { name: 'ratchet', emits: ['CLIP_UPDATE'], keyPath: STEP_MENU,
    does: 'Nastaví ratchet noty r, jeden až osm stejných nástupů v její délce.' },
  { name: 'probability', emits: ['CLIP_UPDATE'], keyPath: STEP_MENU,
    does: 'Nastaví pravděpodobnost noty p, větší než nula a nejvýš jedna.' },
  { name: 'slide', emits: ['CLIP_UPDATE'], keyPath: STEP_MENU,
    does: 'Zapne nebo vypne slide noty, klouzání z předchozí noty.' },
  { name: 'grid', emits: ['NOTES_GRID_SET'], keyPath: STEP_MENU,
    does: 'Změní mřížku klipu (doby na krok, swing, seed) jednou akcí v režimu keep, map '
      + 'nebo refuse; noty se samy nikdy nepřesunou.' },
];

export const STEP_KEYS = [
  key('Home', 'move', 'step-grid-move'), key('End', 'move', 'step-grid-move'),
  key('ArrowLeft', 'move', 'step-grid-move'), key('ArrowRight', 'move', 'step-grid-move'),
  key('ArrowUp', 'move', 'step-grid-move'), key('ArrowDown', 'move', 'step-grid-move'),
  key('Alt+ArrowLeft', 'move-hit', 'step-grid-hit'),
  key('Alt+ArrowRight', 'move-hit', 'step-grid-hit'),
  key('Alt+Shift+ArrowLeft', 'rotate', 'step-grid-rotate'),
  key('Alt+Shift+ArrowRight', 'rotate', 'step-grid-rotate'),
  key('Shift+ArrowLeft', 'select', 'step-grid-select'),
  key('Shift+ArrowRight', 'select', 'step-grid-select'),
  key('Shift+ArrowUp', 'select', 'step-grid-select'),
  key('Shift+ArrowDown', 'select', 'step-grid-select'),
  key('Enter', 'toggle', 'step-grid-toggle'),
  key('Mod+C', 'copy', 'step-grid-clipboard'), key('Mod+X', 'cut', 'step-grid-clipboard'),
  key('Mod+V', 'paste', 'step-grid-clipboard'),
  key('Delete', 'clear', 'step-grid-clear'),
  key('PageUp', 'transpose', 'step-grid-transpose'),
  key('PageDown', 'transpose', 'step-grid-transpose'),
  key('Shift+PageUp', 'transpose', 'step-grid-transpose'),
  key('Shift+PageDown', 'transpose', 'step-grid-transpose'),
  key('[', 'page', 'step-grid-page'), key(']', 'page', 'step-grid-page'),
  key('Shift+F10', 'menu', 'step-grid-menu'), key('ContextMenu', 'menu', 'step-grid-menu'),
];
