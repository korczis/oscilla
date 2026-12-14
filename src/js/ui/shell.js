// The Flowbite Pro admin shell (issue F002, ADR 0061): the ONE workspace registry the whole
// navigation is derived from, and the shell's own Alpine part: the sidebar (collapsible to
// icons on desktop, expanding while hovered or focused), the phone drawer behind the hamburger
// with its backdrop, the collapsible groups and the workspace search. Composed into the ONE
// component by app.js (createOscillaUi), like ui/navigation.js. The markup is adapted from the
// Pro admin dashboard's navbar and sidebar (the flowbite-pro reference, sections 2 to 5); the
// dashboard's own sidebar.js is Pro source and stays out: everything here is OSCILLA's code.
//
// Hacking the navigation: a workspace is one row of WORKSPACE_REGISTRY (id, label, icon, group,
// words, lang) and, for its icon, one <symbol id="i-ws-<id>"> of the sprite in src/index.html. The
// order, the groups, the sidebar, the search, the URL route ids (ui/navigation.js), the
// shortcut dialog's names (ui/shortcuts.js), About's workspace list, the page header and the
// README's navigation paragraph all follow from it; there is no second list.
//
// The page fields of a row (lane A wave 3, the API agreed with lane D; all optional, data only):
//   summary  one sentence: what the workspace is for (the page header, About's list).
//   related  [{ id, why, hash? }], at most three: the workspaces it leads on to, in order. id is
//            a registry id, why one short reason, hash an optional route suffix of the target's
//            address (`&st=<template>`): the link is `#m=<id><hash>`, which routeOfHash
//            (ui/navigation.js) must send to <id>. The page header's Related strip renders
//            them; the counterpart and Studio template links written in the panels
//            (ui/counterparts.js PANEL_LINKS) are generated from them.
//   enter    { '<control data-osc>': '<value>' }: applied when the workspace is entered, by
//            the control itself (its own click, or its own change event; ui/app.js applyEnter),
//            never by writing state.
//   phone    { primary: '<panel data-osc-panel>' }: the own panel a phone shows first.
//   empty    { when, title, body, action: { label, to } }: the page's empty state, shown while
//            the predicate `when` (registered by its adapter, ui/empty-states.js) is true;
//            action.to is a registry id.
//   panels   [id | { id, bands }]: what the workspace shows, in its reading order below 1536 px
//            (one or two columns; from 1536 px the grid spans of the stylesheets place them).
//            An id is a row of PANEL_REGISTRY below: a grid panel (data-osc-panel), a view
//            (`<workspace>-view`) or a card of a view (data-osc-card: the Measure view's
//            `measure-flow`); a view brings all its cards, a card brings its view. bands limits
//            the entry to some of BANDS (a phone, 768-1535 px, from 1536 px); without it the
//            entry shows in all. This is the one declaration of membership: data-osc-modes in
//            src/index.html is held equal to it (tests/unit/panel-membership.test.mjs),
//            ui/app.js markWorkspacePanels applies it, and no stylesheet or binding hides a
//            panel by workspace.
//   view     true: the workspace stands in a view of its own, the <section> of index.html
//            whose id ends in the workspace id, which carries the one Pro page frame (PRO.page) itself; without it the
//            workspace's panels stand in <main>'s grid and <main> carries that frame
//            (mainFrame). Either way every page's content starts at the same inset under the
//            page header (owner decision Q110; tests/unit/pro-page-frame.test.mjs).
//
// The labels are Czech (U106, rule project.czech-prose, Q104; decided by oscilla-c3 under Q090,
// 2026-11-15); the page is lang="cs". Studio, Synth and Playground stay as names, so their rows
// carry lang: 'en', which the shell binds where the label stands alone (the nav item, the page
// header, the breadcrumb). A Czech sentence that declines one ("v Playgroundu") gets no lang.
// `words` keeps the English names, so a search for "measure" or "filter lab" still finds them.

import { roving } from './keys/roving.js';
import { PRO } from './pro-classes.js';

/**
 * The width bands a workspace's membership can differ in, as Tailwind's screens cut them: a
 * phone (below md, 768 px), the one- and two-column band (768-1535 px, below 2xl) and the
 * reference grid (from 2xl, 1536 px).
 */
export const BANDS = Object.freeze(['phone', 'tablet', 'wide']);
const TABLET_UP = Object.freeze(['tablet', 'wide']);

/** The workspaces, in navigation order. group: the sidebar group holding it, or none. */
export const WORKSPACE_REGISTRY = Object.freeze([
  { id: 'playground', label: 'Playground', lang: 'en',
    // From 1536 px the lab panels leave the first screen to their workspaces (Q004); 768 to
    // 1535 px shows them all; a phone keeps the instrument, the guided measurement and Studio.
    panels: ['source', 'analysis', { id: 'mic', bands: TABLET_UP },
      { id: 'device', bands: TABLET_UP }, { id: 'spectrogram', bands: ['tablet'] }, 'measure-flow',
      { id: 'sequencer', bands: TABLET_UP }, 'studio',
      ...['filter', 'envelope', 'additive', 'phase', 'bio']
        .map((id) => ({ id, bands: ['tablet'] }))],
    words: 'instrument tone oscillator play hold',
    summary: 'Nástroj na jedné obrazovce: generátor, analýza signálu, analyzátor mikrofonu, '
      + 'řízené měření, sekvencer vzorů a kompaktní Studio.',
    related: [
      { id: 'measure', why: 'Změřte reproduktor, místnost a mikrofon, kterými tón prochází' },
      { id: 'synth', why: 'Hlas s filtry, obálkami a klávesami' },
      { id: 'learn', why: 'Karty pojmů, jejichž ukázky hrají tady' },
    ] },
  { id: 'measure', label: 'Měření', view: true,
    panels: ['measure-view'],
    words: 'measure frequency response sweep impulse room test',
    summary: 'Řízené měření řetězce reproduktoru, místnosti a mikrofonu: frekvenční '
      + 'charakteristika, impulsní odezva a RTA, u každého běhu s hodnocením kvality.',
    related: [
      { id: 'experiments', why: 'Uložte běh jako experiment a porovnejte ho s ostatními' },
      { id: 'studio', why: 'Měřicí sweep jako dokument Studia',
        hash: '&st=measurement-sweep' },
      { id: 'learn', why: 'Vysvětlení logaritmických stupnic a limitů reproduktorů' },
    ] },
  { id: 'experiments', label: 'Experimenty', view: true,
    panels: ['experiments-view'],
    words: 'saved records findings compare history',
    summary: 'Uložená měření jako experimenty: jejich definice, porovnání s referenčním '
      + 'měřením a zjištění, která se na ně odvolávají.',
    related: [
      { id: 'measure', why: 'Spusťte měření, které experiment zaznamená' },
      { id: 'analyzer', why: 'Živé spektrum mikrofonu ještě před kalibrovaným měřením' },
    ] },
  { id: 'analyzer', label: 'Analyzátor', group: 'analyze',
    panels: ['mic', 'device', 'spectrogram', 'analysis'],
    words: 'analyzer spectrum microphone fft rta',
    summary: 'Spektrogram výstupu a analyzátor mikrofonu: živé pohledy, nikoli kalibrované '
      + 'měření.',
    related: [
      { id: 'measure', why: 'Kalibrované RTA a frekvenční charakteristika' },
      { id: 'experiments', why: 'Porovnejte uložené experimenty' },
      { id: 'learn', why: 'Vysvětlení harmonických, vzorkování a aliasingu' },
    ] },
  { id: 'filter', label: 'Filtry', group: 'analyze', words: 'filter lab lowpass highpass eq curve',
    panels: ['filter'],
    summary: 'Bikvadratický filtr a odezva, kterou pro něj spočítá prohlížeč; nastavuje se '
      + 'typem, mezní frekvencí a Q.',
    related: [
      { id: 'synth', why: 'Hlas Synthu filtruje, co hrajete na jeho klávesách' },
      { id: 'studio', why: 'Automatizace mezní frekvence v čase jako dokument Studia',
        hash: '&st=filter-automation' },
      { id: 'analyzer', why: 'Spektrum toho, co slyší mikrofon' },
    ] },
  { id: 'compare', label: 'Porovnání', group: 'analyze', words: 'compare phase hearing ranges bio',
    panels: ['mic', 'phase', 'bio'],
    summary: 'Analyzátor mikrofonu vedle bioakustických rozsahů slyšení a pohledů '
      + 'na fázi a stereo.',
    related: [
      { id: 'experiments', why: 'Porovnejte uložené experimenty' },
      { id: 'measure', why: 'Kalibrované měření celého řetězce' },
      { id: 'learn', why: 'Vysvětlení rozsahů slyšení a ultrazvuku' },
    ],
    // Compare's own job is the generator against the microphone: entering it selects the
    // microphone panel's Compare tab (page audit, Compare fix 1).
    enter: { 'mic.tab': 'compare' } },
  { id: 'synthesis', label: 'Syntéza', group: 'synthesis',
    panels: ['envelope', 'additive', 'phase', 'dual', 'source', 'analysis'],
    words: 'envelope adsr additive harmonics dual binaural',
    summary: 'Aditivní harmonické, obálka ADSR, pohledy na fázi a stereo a duální oscilátor, '
      + 'vedle generátoru a jeho analýzy.',
    related: [
      { id: 'synth', why: 'Obálky a oscilátory hlasu, na který hrajete z kláves' },
      { id: 'studio', why: 'Hlas s obálkou a filtrem jako dokument Studia',
        hash: '&st=subtractive-synth' },
      { id: 'studio', why: 'Zázněje dvou rozladěných tónů jako dokument Studia',
        hash: '&st=stereo-beat' },
    ] },
  { id: 'sequencer', label: 'Sekvencer', group: 'synthesis',
    panels: ['sequencer', // its own panel, then the compact Studio and the source
      'studio', 'source'],
    words: 'sequencer pattern steps blocks song',
    summary: 'Blokové sekvence tónů, přeletů, pulzů a modulace vedle kompaktního Studia; '
      + 'krokový sekvencer s pady je v Synthu na záložce Bicí.',
    related: [
      { id: 'synth', why: 'Hlas, kterým noty zahrajete z kláves' },
      { id: 'studio', why: 'Sekvence sweepů jako dokument Studia', hash: '&st=sweep-sequence' },
      { id: 'presets', why: 'Presety vzorů jako výchozí bod' },
    ] },
  { id: 'presets', label: 'Předvolby', group: 'synthesis', view: true,
    panels: ['presets-view'],
    words: 'presets library load sounds',
    summary: 'Vestavěná i uložená nastavení nástroje a historie toho, co se hrálo.',
    related: [
      { id: 'playground', why: 'Tady načtený preset zazní: tlačítkem Spustit nebo podržením' },
      { id: 'synth', why: 'Synth má vlastní patche' },
      { id: 'synthesis', why: 'Tady hrají presety duálního oscilátoru' },
    ],
    empty: { when: 'presets.noCustom', title: 'Zatím žádné vlastní presety',
      body: 'Nastavte zvuk v Playgroundu a uložte ho tady tlačítkem Uložit aktuální… nebo '
        + 'tlačítkem Uložit preset ve stavové liště.',
      action: { label: 'Otevřít Playground', to: 'playground' } } },
  { id: 'learn', label: 'Výuka', view: true, words: 'learn lessons guide acoustics',
    panels: ['learn-view'],
    summary: 'Karty pojmů od frekvence po signálovou cestu, většina s ukázkou k přehrání.',
    related: [
      { id: 'analyzer', why: 'Tvary vln, harmonické a aliasing v živém spektru' },
      { id: 'synth', why: 'Modulace, AM a FM na záložce Enginy v Synthu' },
      { id: 'measure', why: 'Logaritmické stupnice a reproduktory v reálném měření' },
    ] },
  { id: 'studio', label: 'Studio', lang: 'en', view: true,
    panels: ['studio-view'],
    words: 'graph nodes cables timeline patch',
    summary: 'Signálový graf, který propojujete kabely, s časovou osou, transportem '
      + 'a automatizací, běžící na Web Audio.',
    related: [
      { id: 'synth', why: 'Dokument Studia hraný z panelu a kláves' },
      { id: 'sequencer', why: 'Blokové sekvence, které se tu otevřou jako vzory' },
      { id: 'filter', why: 'Odezva filtru, kterou automatizují šablony' },
    ] },
  // Synth (K058) is top level after Studio by the owner's decision Q019.
  { id: 'synth', label: 'Synth', lang: 'en', view: true,
    panels: ['synth-view'],
    words: 'synthesizer engines voices keys midi patch',
    summary: 'Semimodulární monofonní hlas na modelu Studia s patch bayí a ukotvenými '
      + 'klávesami; záložka Enginy s hlasy aditivními, FM, AM / ring, wavetable, hard sync '
      + 'a perkusními, záložka XY a záložka Bicí s kroky bicích.',
    related: [
      { id: 'studio', why: 'Tentýž dokument jako graf a časová osa' },
      { id: 'sequencer', why: 'Blokové sekvence tónů a sweepů' },
      { id: 'learn', why: 'Vysvětlení modulace, AM a FM' },
    ] },
  { id: 'about', label: 'O aplikaci', view: true, words: 'about credits licence version',
    panels: ['about-view'],
    summary: 'Tato stránka: co je OSCILLA, jak vznikla a co přijde dál.',
    related: [
      { id: 'playground', why: 'Začněte u nástroje' },
      { id: 'learn', why: 'Pojmy, každý s ukázkou' },
      { id: 'measure', why: 'Řízené měření vašeho reproduktoru a místnosti' },
    ] },
].map((w) => Object.freeze({ ...w, icon: `i-ws-${w.id}`,
  ...(w.related ? { related: Object.freeze(w.related.map((r) => Object.freeze({ ...r }))) } : {}),
  panels: Object.freeze((w.panels || []).map((e) => Object.freeze(typeof e === 'string'
    ? { id: e, bands: BANDS } : { id: e.id, bands: Object.freeze([...e.bands]) }))),
})));

/** The sidebar groups, in the order their first workspace appears. */
export const GROUP_REGISTRY = Object.freeze({
  analyze: Object.freeze({ label: 'Analýza', icon: 'i-ws-analyze' }),
  synthesis: Object.freeze({ label: 'Syntéza', icon: 'i-ws-synthesis-group' }),
});

/** Workspace ids in navigation order (the URL `m` values). */
export const WORKSPACE_IDS = Object.freeze(WORKSPACE_REGISTRY.map((w) => w.id));

/**
 * The elements a workspace's `panels` name: the instrument grid's panels (data-osc-panel) and
 * the views of their own workspaces (data-osc `<workspace>-view`), each carrying data-osc-modes
 * in src/index.html, and the Measure view's cards (data-osc-card), the keys of ui/app.js
 * memberKey. Fields:
 *   home         the workspace whose own panel it is: first in its data-osc-modes, which
 *                ui/app.js workspaceHeading prefers over a panel the workspace shares.
 *   row          a grid panel's row, the element carrying data-osc-row: `top` (the first
 *                screen), `lab` (the third row), `solo` (the workspace-only row).
 *   view         a card's view.
 *   open         the panel folds under its header's button and opens by default (the default
 *                state of ui/app.js `collapsed`).
 *   hidesItself  the panel hides on its own wherever it is not shown, even inside a hidden row.
 */
export const PANEL_REGISTRY = Object.freeze([
  { id: 'source', home: 'playground', row: 'top' },
  { id: 'analysis', home: 'playground', row: 'top' },
  { id: 'spectrogram', home: 'analyzer', row: 'top' },
  { id: 'mic', home: 'analyzer', row: 'top' },
  { id: 'device', home: 'analyzer', row: 'top', open: true },
  { id: 'measure-view', home: 'measure' },
  ...['flow', 'stimulus', 'input', 'quality', 'result', 'setup', 'experiment']
    .map((c) => ({ id: `measure-${c}`, home: 'measure', view: 'measure-view' })),
  { id: 'sequencer', home: 'sequencer', row: 'lab' },
  { id: 'studio', home: 'playground', row: 'lab', hidesItself: true },
  { id: 'filter', home: 'filter', row: 'lab' },
  { id: 'envelope', home: 'synthesis', row: 'lab' },
  { id: 'additive', home: 'synthesis', row: 'lab' },
  { id: 'phase', home: 'compare', row: 'lab', open: true },
  { id: 'bio', home: 'compare', row: 'lab', open: true },
  { id: 'dual', home: 'synthesis', row: 'solo' },
  ...['experiments', 'presets', 'learn', 'studio', 'synth', 'about']
    .map((w) => ({ id: `${w}-view`, home: w })),
].map(Object.freeze));

/** The grid rows (data-osc-row), in document order. */
export const GRID_ROWS = Object.freeze(['top', 'lab', 'solo']);

const panelById = (id) => PANEL_REGISTRY.find((p) => p.id === id);

/**
 * The registry key of an element markWorkspacePanels applies membership to (PANEL_REGISTRY):
 * a grid panel's data-osc-panel, a view's data-osc (`<workspace>-view`), a card's
 * data-osc-card.
 */
export function memberKey(el) {
  const d = el.dataset || {};
  if (d.oscPanel) return d.oscPanel;
  if (d.oscCard) return d.oscCard;
  return d.osc && /-view$/.test(d.osc) ? d.osc : '';
}

/** A row of PANEL_REGISTRY, or null. */
export function panelOf(id) {
  return panelById(id) || null;
}

/**
 * The bands (of BANDS, in order) in which workspace `ws` shows element `id`, [] for none. A
 * view shows where the workspace lists it or one of its cards; a card where it lists the card
 * or its view.
 */
export function memberBands(ws, id) {
  const w = WORKSPACE_REGISTRY.find((r) => r.id === ws);
  if (!w) return [];
  const p = panelById(id);
  const on = new Set();
  for (const e of w.panels) {
    const q = panelById(e.id);
    if (e.id === id || (p && p.view === e.id) || (q && q.view === id)) {
      for (const b of e.bands) on.add(b);
    }
  }
  return BANDS.filter((b) => on.has(b));
}

/**
 * The workspaces that show element `id` in some band: its home first, then navigation order.
 * Exactly its data-osc-modes in src/index.html.
 */
export function modesOf(id) {
  const p = panelById(id);
  const shown = WORKSPACE_IDS.filter((ws) => memberBands(ws, id).length > 0);
  return p && shown.includes(p.home) ? [p.home, ...shown.filter((ws) => ws !== p.home)] : shown;
}

/** Does workspace `ws` show grid row `row`: does it list one of the row's panels in a band? */
export function rowShown(ws, row) {
  return PANEL_REGISTRY.some((p) => p.row === row && memberBands(ws, p.id).length > 0);
}

/**
 * The bands in which a hidden row is all that hides the panels it holds, per workspace; they
 * keep their own display there. This is the arrangement the stylesheets had before the
 * registry owned membership (U129), kept exactly because the U128 geometry census records
 * which element carries display: none, also for a panel that renders in neither case: the
 * workspaces with a view of their own but the Studio hid the grid's rows from 1536 px and the
 * panels themselves below it, and the Playground hid its workspace-only row from 768 px.
 */
const ROW_CARRIES = Object.freeze({
  playground: Object.freeze(['tablet', 'wide']),
  ...Object.fromEntries(['measure', 'experiments', 'presets', 'learn', 'synth', 'about']
    .map((ws) => [ws, Object.freeze(['wide'])])),
});

/**
 * The class that hides an element in a band, or in every band: Tailwind's display: none,
 * important, so no legacy rule of a higher specificity shows what the registry hides. The
 * literals stand here for Tailwind to compile them.
 */
export const HIDE_CLASS = Object.freeze({
  all: '!hidden', phone: 'max-md:!hidden', tablet: 'md:max-2xl:!hidden', wide: '2xl:!hidden',
});

/** Every class markWorkspacePanels sets or clears for membership. */
export const MEMBERSHIP_CLASSES = Object.freeze(Object.values(HIDE_CLASS));

const hideIn = (bands) => (bands.length === BANDS.length ? [HIDE_CLASS.all]
  : bands.map((b) => HIDE_CLASS[b]));

/**
 * The membership classes of grid panel or card `id` in workspace `ws`: hidden in every band
 * the workspace does not show it, unless its hidden row hides it there (ROW_CARRIES).
 */
export function membershipClassesOf(ws, id) {
  const p = panelById(id);
  const shown = memberBands(ws, id);
  const carried = p && p.row && !p.hidesItself && !rowShown(ws, p.row)
    ? (ROW_CARRIES[ws] || []) : [];
  return hideIn(BANDS.filter((b) => !shown.includes(b) && !carried.includes(b)));
}

/** The membership classes of grid row `row` in workspace `ws`: hidden where it holds none. */
export function rowClassesOf(ws, row) {
  return rowShown(ws, row) ? [] : [HIDE_CLASS.all];
}

/** Is element `id` a view (a workspace's own, shown or hidden as a whole: its hidden attribute)? */
export function isViewPanel(id) {
  const p = panelById(id);
  return !!p && !p.row && !p.view;
}

/** The default fold state of the panels that fold: { <id>: false } (open), for `collapsed`. */
export function collapsedDefaults() {
  return Object.fromEntries(PANEL_REGISTRY.filter((p) => p.open).map((p) => [p.id, false]));
}

/** group id -> its workspace ids, in order. */
export const NAV_GROUPS = Object.freeze(Object.fromEntries(Object.keys(GROUP_REGISTRY)
  .map((g) => [g, Object.freeze(WORKSPACE_IDS.filter((id) => byId(id).group === g))])));

/** id -> label, for every workspace. */
export const WORKSPACE_LABELS = Object.freeze(Object.fromEntries(WORKSPACE_REGISTRY
  .map((w) => [w.id, w.label])));

/** The language of a workspace's label: 'en' for the kept names, null for the Czech ones. */
export function workspaceLang(id) {
  const w = WORKSPACE_REGISTRY.find((r) => r.id === id);
  return (w && w.lang) || null;
}

/**
 * A workspace's label as the object of a Czech verb or preposition ("Otevřít Syntézu", "Zpět na
 * Výuku"): a feminine label in -a takes -u; every other label (Měření, Filtry, Sekvencer,
 * Playground, ...) reads the same in the accusative.
 */
export function workspaceAccusative(id) {
  const label = WORKSPACE_LABELS[id] || WORKSPACE_LABELS.playground;
  return /[^aeiouyáéíóúůý]a$/.test(label) && !workspaceLang(id) ? `${label.slice(0, -1)}u` : label;
}

function byId(id) {
  return WORKSPACE_REGISTRY.find((w) => w.id === id);
}

/** A workspace's registry row, or null. */
export function workspaceOf(id) {
  return byId(id) || null;
}

/** The related entries of a workspace, in order ([] for none). */
export function relatedOf(id) {
  const w = byId(id);
  return (w && w.related) || [];
}

/** A related entry's key: its target and route suffix (`studio&st=filter-automation`). */
export function relatedRef(r) {
  return `${r.id}${r.hash || ''}`;
}

/** A related entry's address: the target's route plus its suffix (`#m=studio&st=...`). */
export function relatedHref(r) {
  return `#m=${relatedRef(r)}`;
}

/** The own panel (data-osc-panel) a phone shows first in a workspace, or null. */
export function phonePrimaryOf(id) {
  const w = byId(id);
  return (w && w.phone && w.phone.primary) || null;
}

/** Does the workspace stand in a view of its own (the registry's `view`)? */
export function ownsViewOf(id) {
  const w = byId(id);
  return !!(w && w.view);
}

/** The workspaces whose <main> scroll padding is their own: the Synth keeps the height of its
 *  sticky section nav (src/index.html, synth/nav-room.js). */
const OWN_SCROLL_PADDING = Object.freeze(['synth']);

/** <main>'s scroll padding: the frame's top padding (PRO.page's pt-6, a literal Tailwind can
 *  see; tests/unit/page-frame.test.mjs holds the two equal), so a card scrolled into view keeps
 *  the gap it has unscrolled, in a view of its own as on <main>'s grid (#598). */
export const FRAME_SCROLL_PT = 'scroll-pt-6 max-md:scroll-pt-2';

/**
 * The classes <main> carries in a workspace: the Pro page frame (PRO.pageView) where the
 * workspace's panels stand in <main>'s grid, none where the workspace has a view of its own,
 * which carries the frame (Q110: one frame, never two nested); and in every workspace but the
 * Synth a scroll padding equal to the frame's top, so a card brought into view by
 * scrollIntoView (Show in Measure, a Related link) keeps the frame's gap under the header.
 */
export function mainFrameOf(id) {
  const frame = ownsViewOf(id) ? [] : [PRO.pageView];
  if (!OWN_SCROLL_PADDING.includes(id)) frame.push(FRAME_SCROLL_PT);
  return frame.join(' ');
}

/**
 * The sidebar's entries, in order: a workspace on its own, or a group (at the place of its first
 * workspace) holding its workspaces. What the sidebar's x-for renders.
 */
export function navTree(registry = WORKSPACE_REGISTRY, groups = GROUP_REGISTRY) {
  const tree = [];
  for (const w of registry) {
    if (!w.group) {
      tree.push({ kind: 'item', ...w });
      continue;
    }
    let g = tree.find((e) => e.kind === 'group' && e.id === w.group);
    if (!g) {
      g = { kind: 'group', id: w.group, ...groups[w.group], items: [] };
      tree.push(g);
    }
    g.items.push({ kind: 'item', ...w });
  }
  return tree;
}

export const NAV_TREE = Object.freeze(navTree());

/** The group holding a workspace, or null for a top-level one. */
export function navGroupOf(id) {
  const w = byId(id);
  return (w && w.group) || null;
}

/**
 * The page header's group crumb of a workspace: its group's label, or '' for a top-level one
 * and for one whose own label repeats the group's ("Syntéza > Syntéza" says nothing twice).
 */
export function groupCrumbOf(id) {
  const g = navGroupOf(id);
  const label = g ? GROUP_REGISTRY[g].label : '';
  return label && label !== WORKSPACE_LABELS[id] ? label : '';
}

/** Lower case without diacritics ("Měření" -> "mereni"): what the search compares. */
export const fold = (s) => String(s || '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').trim();

/** The words of a text as the search reads them: folded, split at anything but a-z and 0-9. */
export function searchWords(text) {
  return fold(text).split(/[^a-z0-9]+/).filter(Boolean);
}

/** Does every word of `query` start one of `words` (searchWords)? An empty query matches. */
export function queryMatches(words, query) {
  return searchWords(query).every((part) => words.some((word) => word.startsWith(part)));
}

/** Does workspace `id` match the search `query`? Every word must start a word of it. */
export function navMatches(id, query) {
  if (!searchWords(query).length) return true;
  const w = byId(id);
  if (!w) return false;
  const group = w.group ? GROUP_REGISTRY[w.group].label : '';
  // The group's id too: the English group name ("analyze") still finds its workspaces (U106).
  return queryMatches(searchWords(`${w.label} ${group} ${w.group || ''} ${w.id} ${w.words || ''}`),
    query);
}

/** The workspace ids a query finds, in navigation order. */
export function navSearch(query) {
  return WORKSPACE_IDS.filter((id) => navMatches(id, query));
}

export const SIDEBAR_KEY = 'oscilla.v2.sidebar';
export const NAV_GROUPS_KEY = 'oscilla.v2.navGroups';
/** The width from which the sidebar is a column beside the workspace (Tailwind's lg). */
export const DESKTOP_QUERY = '(min-width: 1024px)';

/** The stored sidebar choice: 'icons' (collapsed) or 'open' (the default). */
export function resolveSidebar(stored) {
  return stored === 'icons' ? 'icons' : 'open';
}

/** The stored group state: every group expanded unless the user collapsed it. */
export function resolveNavGroups(stored) {
  let parsed = null;
  try {
    parsed = JSON.parse(stored || 'null');
  } catch {
    parsed = null;
  }
  return Object.fromEntries(Object.keys(GROUP_REGISTRY)
    .map((g) => [g, !(parsed && typeof parsed === 'object' && parsed[g] === false)]));
}

function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Persistence is a convenience; ignore.
  }
}

/** The focusable entries of the sidebar's navigation, in order (shown ones only). */
function sidebarEntries(root) {
  const nav = root.querySelector('#osc-nav');
  if (!nav) return [];
  return [...nav.querySelectorAll('a[href], button')].filter((el) => el.getClientRects().length);
}

/**
 * What Escape does in the shell's widgets (a pure decision, applied by createShell):
 *   null        while Sonda's sheet is open (lensOpen), first of all: the key goes on to the key
 *               registry, whose lens.escape bindings close the sheet and consume it (ui/lens.js,
 *               U146), so a sidebar group never collapses under an open sheet;
 *   'clear'     a workspace search holding a query empties it (the drawer stays open);
 *   'close'     anywhere else in the open phone drawer, the drawer closes and focus returns to
 *               the menu button;
 *   'collapse'  in an expanded group's list on the desktop sidebar, the group collapses and
 *               focus returns to its button;
 *   null        not the shell's: the key goes on to the page.
 * search: the key came from a workspace search field; query: its text; inGroup: the focus is
 * inside a group's list.
 */
export function shellEscape({ search = false, query = '', drawerOpen = false, inGroup = false,
  lensOpen = false }) {
  if (lensOpen) return null;
  if (search && query) return 'clear';
  if (drawerOpen) return 'close';
  if (!search && inGroup) return 'collapse';
  return null;
}

let detachShellKeys = [];

/**
 * The shell part. Its state is UI-only (never audio) and every change it makes to what is shown
 * goes through Alpine bindings in src/index.html; the classes those bindings name are Tailwind
 * classes, written out here in full so the build's content scan compiles them.
 */
export function createShell({ get = storageGet, set = storageSet } = {}) {
  return {
    drawerOpen: false,
    sidebarCollapsed: resolveSidebar(get(SIDEBAR_KEY)) === 'icons',
    sidebarPeek: false,
    navExpanded: resolveNavGroups(get(NAV_GROUPS_KEY)),
    navQuery: '',
    navTree: NAV_TREE,

    /** The sidebar shows icons only (collapsed and not peeked at). */
    get sidebarIcons() {
      return this.sidebarCollapsed && !this.sidebarPeek;
    },

    shellInit() {
      const desktop = window.matchMedia(DESKTOP_QUERY);
      const leaveDrawer = () => { if (desktop.matches && this.drawerOpen) this.closeDrawer(); };
      if (desktop.addEventListener) desktop.addEventListener('change', leaveDrawer);
      this.shellKeys();
    },

    /**
     * The shell's keys, through the one widget key helper (ui/keys/roving.js, K153): in the
     * sidebar's list ArrowUp and ArrowDown walk the shown entries, wrapping, Home and End go to
     * the first and last; in either workspace search ArrowDown moves into the list; Escape is
     * shellEscape's everywhere in them (it closes the drawer from inside it, as the page-level
     * listener did). Attached once per page (a second call detaches the first).
     */
    shellKeys() {
      for (const d of detachShellKeys) d();
      detachShellKeys = [];
      const root = this.$root;
      const entries = () => sidebarEntries(root);
      const escape = (e) => {
        const t = e.target;
        const search = !!(t && t.matches && t.matches('input[type="search"]'));
        const list = t && t.closest ? t.closest('[data-osc-nav-panel]') : null;
        const what = shellEscape({ search, query: this.navQuery, drawerOpen: this.drawerOpen,
          inGroup: !!list, lensOpen: !!this.lensOpen });
        if (what === 'clear') this.navQuery = '';
        else if (what === 'close') this.closeDrawer(true);
        else if (what === 'collapse') {
          const group = list.dataset.oscNavPanel;
          this.toggleNavGroup(group, false);
          const btn = root.querySelector(`[data-osc="nav-group.${group}"]`);
          if (btn) btn.focus();
        }
        return what !== null;
      };
      // The entries: the arrows walk them, wrapping; Home and End.
      const list = root.querySelector('#osc-nav');
      if (list) {
        detachShellKeys.push(roving(list, { count: () => entries().length,
          index: () => entries().indexOf(document.activeElement),
          move: (i) => { const el = entries()[i]; if (el) el.focus(); },
          orientation: 'vertical', wrap: true, escape }));
      }
      // The navbar holds the drawer's own button: Escape there closes the open drawer too, as
      // the page-level listener did (no items: its arrows stay the controls').
      const bar = root.querySelector('[role="banner"]');
      if (bar) {
        detachShellKeys.push(roving(bar, { count: () => 0, index: () => -1, move() {},
          escape }));
      }
      // Each search is item 0 before the entries: ArrowDown enters the list, every other key
      // but Escape stays the field's (roving leaves a text field Home, End and letters).
      for (const input of root.querySelectorAll('#osc-nav-search, #osc-nav-search-drawer')) {
        detachShellKeys.push(roving(input.parentElement, {
          count: () => entries().length + 1,
          index: () => (document.activeElement === input ? 0 : -1),
          move: (i) => { const el = i > 0 ? entries()[i - 1] : null; if (el) el.focus(); },
          orientation: 'vertical', wrap: false, escape }));
      }
    },

    // ---- phone drawer ----
    openDrawer() {
      this.closeMenus();
      this.drawerOpen = true;
      this.$nextTick(() => {
        const current = this.$root.querySelector('#osc-nav [aria-current="page"]');
        const first = current && current.getClientRects().length ? current
          : sidebarEntries(this.$root)[0];
        if (first) first.focus({ preventScroll: true });
      });
    },
    closeDrawer(refocus = false) {
      if (!this.drawerOpen) return;
      this.drawerOpen = false;
      this.navQuery = '';
      if (refocus) {
        const btn = this.$root.querySelector('[data-osc="header.menu"]');
        if (btn) btn.focus();
      }
    },
    toggleDrawer() {
      if (this.drawerOpen) this.closeDrawer();
      else this.openDrawer();
    },

    // ---- desktop sidebar: open, or collapsed to icons (persisted) ----
    toggleSidebar() {
      this.sidebarCollapsed = !this.sidebarCollapsed;
      this.sidebarPeek = false;
      set(SIDEBAR_KEY, this.sidebarCollapsed ? 'icons' : 'open');
      this.emit('collapse', 'sidebar', this.sidebarCollapsed);
    },
    /** While collapsed, the sidebar expands over the workspace under the pointer or focus. */
    sidebarPeekOn() {
      if (this.sidebarCollapsed) this.sidebarPeek = true;
    },
    sidebarPeekOff(e) {
      const to = e && e.relatedTarget;
      if (to && e.currentTarget && e.currentTarget.contains(to)) return;
      if (e && e.type === 'mouseleave' && e.currentTarget
        && e.currentTarget.contains(document.activeElement)) return;
      this.sidebarPeek = false;
    },
    sidebar() {
      return {
        ':class'() {
          return {
            flex: this.drawerOpen,
            hidden: !this.drawerOpen,
            'lg:w-16': this.sidebarIcons,
            'lg:shadow-lg': this.sidebarCollapsed && this.sidebarPeek,
          };
        },
        '@mouseenter'() { this.sidebarPeekOn(); },
        '@mouseleave'(e) { this.sidebarPeekOff(e); },
        '@focusin'() { this.sidebarPeekOn(); },
        '@focusout'(e) { this.sidebarPeekOff(e); },
      };
    },
    /** A label of the sidebar: visually hidden (still named) while it shows icons only. */
    sidebarLabel() {
      return { ':class'() { return { 'lg:sr-only': this.sidebarIcons }; } };
    },
    /** <main>'s page frame in the workspace in view (mainFrameOf). */
    mainFrame() {
      return mainFrameOf(this.workspace);
    },
    /**
     * The workspace column keeps its margin while the sidebar peeks over it, and is inert while
     * the phone drawer is open: the backdrop covers it, so neither Tab nor a screen reader may
     * reach it (the navbar stays live; its menu button closes the drawer). The dialogs sit
     * outside the column, so one opened from the navbar is not caught by it.
     */
    shellContent() {
      return {
        ':class'() {
          // An open Sonda sheet (lg:w-[420px], src/index.html) reflows the column beside it
          // from lg up instead of covering it (U146): every child but the status bar, which
          // runs under the sheet's end and keeps its width.
          return { 'lg:ml-16': this.sidebarCollapsed, 'lg:ml-64': !this.sidebarCollapsed,
            'lg:[&>:not(footer)]:mr-[420px]': !!this.lensOpen };
        },
        ':inert'() { return this.drawerOpen; },
      };
    },

    // ---- groups (Pro collapse: a button with aria-expanded and its list) ----
    toggleNavGroup(group, open = !this.navExpanded[group]) {
      this.navExpanded = { ...this.navExpanded, [group]: open };
      set(NAV_GROUPS_KEY, JSON.stringify(this.navExpanded));
    },
    navGroupShown(group) {
      return !!this.navExpanded[group] || !!this.navQuery.trim();
    },

    // ---- workspace search ----
    navShown(id) {
      return navMatches(id, this.navQuery);
    },
    navGroupMatches(group) {
      return NAV_GROUPS[group].some((id) => navMatches(id, this.navQuery));
    },
    navSearchResults() {
      return navSearch(this.navQuery);
    },
    /**
     * Enter in the search opens the command palette (ui/palette.js, U130) with its text: the
     * workspaces it finds come first, then every template, preset, riff, action, Learn topic
     * and component that matches; Enter there opens the active one.
     */
    navSearchGo() {
      const query = this.navQuery;
      this.navQuery = '';
      if (this.drawerOpen) this.closeDrawer();
      this.paletteShow({ query });
    },
    /** The search's announcement: how many workspaces match, and what Enter does. */
    navSearchStatus() {
      return this.navQuery.trim() ? `Nalezené pracovní plochy: ${navSearch(this.navQuery).length}`
        + '; Enter otevře paletu se vším, co hledání najde' : '';
    },
  };
}
