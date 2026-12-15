// U002 (intent ui-current, milestone M054; docs/ui-audit.md A14, A15, A16): About tells OSCILLA
// as it stands at the current release and what comes next, not the first night.
//
// - A14: the story's headline, the heading of the release-line section that follows the hero,
//   is not the first night. The night stays as one dated station of the timeline, the one that
//   carries the wall-clock qualifier (owner, 2026-10-28, overriding Q005's delegated decision).
// - A16: About lists every workspace of the navigation, by its navigation label and in its
//   navigation order, with what it is for, and nothing that is not a workspace.
// - A15: "What comes next" renders src/data/roadmap.json, the open milestones of the plan with
//   their progress, which scripts/roadmap.mjs writes from `majordomus plan roadmap --json` and
//   release:prepare refreshes before its build. The build reads src/, never .ai/, so a
//   plan-only commit leaves the roadmap and dist unchanged, and the page fetches nothing.
//   Whether the committed roadmap still matches the plan is judged when OSC_ROADMAP_CHECK=1,
//   which release:prepare sets for its gate: a pull request that completes a milestone does
//   not fail here, the next release refreshes the list.
// The story order and the headline are read from src/index.html. The workspace list is an
// x-for over the registry (lane A wave 3: ui/app.js aboutWorkspaces(), shell.js
// WORKSPACE_REGISTRY): renderAboutList() renders its one template from the registry's rows as
// Alpine would, and the checks judge the rendered entries.
//   node --test tests/unit/about-current.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { WORKSPACES } from '../../src/js/ui/app.js';
import { LEARN_CARDS } from '../../src/js/data/learn.js';
import SEMI_MONO from '../../src/js/synth/panels/semi-mono.js';
import { memberBands, WORKSPACE_REGISTRY } from '../../src/js/ui/shell.js';
import { expandStations } from '../../scripts/about-stations.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
// The About stations are data the build renders (R032): read what it renders.
const html = expandStations(read('src/index.html'));

/** The About view's markup, from its root to the end of <main>. */
export function aboutView(markup) {
  const at = markup.indexOf('id="osc-view-about"');
  return at < 0 ? '' : markup.slice(at, markup.indexOf('</main>', at));
}

/** Visible text: comments and tags dropped, entities and typographic dashes plain. */
function text(markup) {
  return markup
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&(?:ndash|mdash);|[–—]/g, '-')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The navigation's workspaces, in order: { id, label } of each sidebar entry. Since F002 the
 * sidebar renders its entries from shell.js WORKSPACE_REGISTRY (an x-for, held by
 * ui-flowbite-pro-shell.test.mjs), so the registry is what the navigation shows.
 */
export function navWorkspaces() {
  return WORKSPACE_REGISTRY.map(({ id, label }) => ({ id, label }));
}

/** The first night, in any of the words the old headline used. */
export const NIGHT = /\b(?:one|first) night\b|\b\d+ h \d+ min\b|\bwall-clock\b|\bthrowaway\b/i;
/** The qualifier the night keeps, in the station that dates it. */
export const QUALIFIER = /\b5 h 51 min of wall-clock time, with several AI workers in parallel\b/;

/**
 * The problems of About's opening, one string each: the headline (the first h3 after the hero)
 * is the first night, its section is not the release line up to the current station, the
 * night is not one dated station with its qualifier, or the workspaces and what comes next do
 * not come before the Origin.
 */
export function headlineProblems(view) {
  if (!view) return ['the About view is missing'];
  const problems = [];
  const hero = view.indexOf('</header>');
  const rest = hero < 0 ? '' : view.slice(hero);
  const head = rest.match(new RegExp('<section\\b[^>]*aria-labelledby="([^"]+)"[^>]*>[\\s\\S]*?'
    + '<h3\\b[^>]*\\bid="([^"]+)"[^>]*>([\\s\\S]*?)</h3>'));
  if (!head) return ['no headline section follows the hero'];
  const [whole, labelledBy, id, heading] = head;
  const headline = text(heading);
  if (labelledBy !== id) {
    problems.push(`the headline section is labelled by ${labelledBy}, not its h3 ${id}`);
  }
  if (NIGHT.test(headline)) problems.push(`About's headline is the first night: "${headline}"`);
  const section = rest.slice(rest.indexOf(whole), rest.indexOf('</section>', rest.indexOf(whole)));
  const list = section.slice(section.indexOf('osc-about-timeline'), section.indexOf('</ol>'));
  if (!list.includes('osc-about-timeline')) {
    problems.push('the headline section is not the release line (no timeline)');
  }
  const stations = [...list.matchAll(/<li data-state="([a-z]+)"[^>]*>([\s\S]*?)<\/li>/g)];
  if (!stations.length || stations.at(-1)[1] !== 'current') {
    problems.push('the release line does not end on the current station');
  }
  const outside = section.replace(list, '');
  if (NIGHT.test(text(outside))) {
    problems.push(`the night is stated outside a station: "${text(outside).match(NIGHT)[0]}"`);
  }
  const night = stations.filter(([, , body]) => QUALIFIER.test(text(body)));
  if (night.length !== 1) {
    problems.push(`${night.length} stations carry the night's wall-clock qualifier, not one`);
  } else if (!/<time\b[^>]*\bdatetime="\d{4}-\d{2}-\d{2}T/.test(night[0][2])) {
    problems.push('the station that carries the night is not dated');
  } else if (!/\bfirst night\b/.test(text(night[0][2]))) {
    problems.push('the station that carries the qualifier does not name the first night');
  }
  const at = (needle) => view.indexOf(needle);
  const origin = at('id="osc-about-origin"');
  for (const [what, needle] of [['the workspace list', 'data-osc="about.workspaces"'],
    ['What comes next', 'data-osc="about.next"']]) {
    if (at(needle) < 0) problems.push(`${what} is missing`);
    else if (origin >= 0 && at(needle) > origin) problems.push(`${what} comes after the Origin`);
    else if (hero >= 0 && at(needle) < hero + rest.indexOf('</ol>')) {
      problems.push(`${what} comes before the release line`);
    }
  }
  return problems;
}

/** An entry of the workspace list: its id, the link's attributes, the name, the purpose. */
const WORKSPACE_ITEM = new RegExp('<li\\b[^>]*\\bdata-osc="about\\.workspace\\.([a-z]+)"[^>]*>'
  + '\\s*(?:<a\\s([^>]*)>\\s*)?<b>([^<]*)<\\/b>\\s*(<\\/a>)?([\\s\\S]*?)<\\/li>', 'g');

/** The one templated entry of About's workspace list: its <template x-for> and its body. */
export function aboutListTemplate(markup) {
  const view = aboutView(markup);
  const at = view.indexOf('data-osc="about.workspaces"');
  if (at < 0) return null;
  const list = view.slice(at, view.indexOf('</ul>', at));
  const m = /<template x-for="w in aboutWorkspaces\(\)" :key="w\.id">([\s\S]*)<\/template>\s*$/
    .exec(list);
  return m ? { list, body: m[1] } : { list, body: null };
}

/**
 * The workspace list as the page renders it from `rows` (the registry's, or a mutated copy):
 * each row instantiates the template (the bound attributes `:x="'prefix' + w.field"`, the
 * x-text elements, the x-if alternatives on w.id). The markup returned is src/index.html with
 * the list rendered in place, or with the list untouched when it is no such template.
 */
export function renderAboutList(markup, rows = WORKSPACE_REGISTRY) {
  const t = aboutListTemplate(markup);
  if (!t || !t.body) return markup;
  const one = (w) => t.body
    .replace(/<template\s+x-if="w\.id (===|!==) '([a-z]+)'">([\s\S]*?)<\/template>/g,
      (_, op, id, inner) => (((w.id === id) === (op === '===')) ? inner : ''))
    .replace(/:([\w-]+)="'([^']*)' \+ w\.(\w+)"/g, (_, k, pre, f) => `${k}="${pre}${w[f]}"`)
    .replace(/<(\w+)([^>]*?) x-text="w\.(\w+)"([^>]*)><\/\1>/g,
      (_, tag, a, f, b) => `<${tag}${a}${b}>${w[f]}</${tag}>`);
  const rendered = rows.map(one).join('\n');
  return markup.replace(t.list, t.list.replace(/<template x-for[\s\S]*$/, rendered));
}

/**
 * The problems of About's workspace list against the navigation, one string each: a workspace
 * of the navigation missing or out of order, a name that is not its navigation label, a name
 * that is not a link to its workspace (A1 connect; About's own entry is this page and links
 * nowhere), an entry that says nothing of what it is for, or an entry that is no workspace.
 */
export function workspaceProblems(markup, rows = WORKSPACE_REGISTRY) {
  const t = aboutListTemplate(markup);
  if (t && !t.body) {
    return ['About\'s workspace list is not one <template x-for="w in aboutWorkspaces()"> '
      + 'over the registry'];
  }
  const view = aboutView(renderAboutList(markup, rows));
  const at = view.indexOf('data-osc="about.workspaces"');
  if (at < 0) return ['About has no workspace list (data-osc="about.workspaces")'];
  const list = view.slice(at, view.indexOf('</ul>', at));
  const items = [...list.matchAll(WORKSPACE_ITEM)].map(([, id, link, name, close, rest]) => ({
    id, name: name.trim(), purpose: text(rest),
    link: link && close ? Object.fromEntries([...link.matchAll(/([\w.:@-]+)="([^"]*)"/g)]
      .map(([, k, v]) => [k, v])) : null }));
  const nav = navWorkspaces(markup);
  const problems = [];
  if (list.split('<li').length - 1 !== items.length) {
    problems.push('an entry of the workspace list is not '
      + '<li data-osc="about.workspace.<id>"><a href="#m=<id>"><b>name</b></a> purpose');
  }
  for (const ws of nav) {
    const item = items.find((i) => i.id === ws.id);
    if (!item) {
      problems.push(`workspace ${ws.id} of the navigation is missing from About's workspace list`);
      continue;
    }
    if (item.name !== ws.label) {
      problems.push(`workspace ${ws.id} is named "${item.name}", `
        + `the navigation says "${ws.label}"`);
    }
    const self = ws.id === 'about';
    if (!self && (!item.link || item.link.href !== `#m=${ws.id}`
      || item.link['data-osc'] !== `about.open.${ws.id}`)) {
      problems.push(`workspace ${ws.id} is not a link to #m=${ws.id} `
        + `(data-osc="about.open.${ws.id}"): ${JSON.stringify(item.link)}`);
    }
    if (self && item.link) problems.push('About\'s own entry links to the page it is on');
    if (item.purpose.split(' ').length < 4) {
      problems.push(`workspace ${ws.id} does not say what it is for: "${item.purpose}"`);
    }
  }
  for (const item of items) {
    if (!nav.some((ws) => ws.id === item.id)) {
      problems.push(`About lists ${item.id}, which is not a workspace of the navigation`);
    }
  }
  const order = items.map((i) => i.id).filter((id) => nav.some((ws) => ws.id === id));
  const navOrder = nav.map((ws) => ws.id).filter((id) => order.includes(id));
  if (order.join() !== navOrder.join()) {
    problems.push(`the workspace list is not in navigation order: ${order.join(', ')}`);
  }
  return problems;
}

const view = aboutView(html);

test('A14: About opens on the release line to the current release, not on the first night', () => {
  assert.deepEqual(headlineProblems(view), []);
});

test('mutation: the first-night headline, a night outside its station and a late list fail', () => {
  const swap = (from, to) => {
    const v = view.replace(from, to);
    assert.notEqual(v, view, `${from} is in the view`);
    return headlineProblems(v);
  };
  const headline = view.match(/(<h3 class="osc-about-statement" id="[^"]+">)([\s\S]*?)(<\/h3>)/);
  assert.ok(headline, 'the headline is an osc-about-statement h3');
  const night = swap(headline[0], `${headline[1]}Built in one night.\n`
    + '  <span>Not built as a throwaway.</span>' + headline[3]);
  assert.ok(night.some((p) => p.startsWith('About\'s headline is the first night')),
    night.join('; '));
  assert.ok(night.some((p) => p.startsWith('the night is stated outside a station')),
    night.join('; '));
  const unqualified = swap(' of wall-clock time, with several AI workers in parallel', '');
  assert.ok(unqualified.includes('0 stations carry the night\'s wall-clock qualifier, not one'),
    unqualified.join('; '));
  assert.ok(view.indexOf('data-osc="about.workspaces"') > 0, 'the workspace list is in the view');
  const late = headlineProblems(`${view.replace('data-osc="about.workspaces"', 'data-osc="x"')}`
    + '<ul data-osc="about.workspaces"></ul>');
  assert.deepEqual(late, ['the workspace list comes after the Origin']);
  assert.deepEqual(headlineProblems(view.replace('data-osc="about.next"', 'data-osc="x"')),
    ['What comes next is missing']);
});

test('A16: About lists every workspace of the navigation with what it is for', () => {
  const nav = navWorkspaces(html);
  assert.deepEqual(nav.map((ws) => ws.id), WORKSPACES, 'the navigation lists every workspace');
  assert.deepEqual(workspaceProblems(html), []);
});

test('mutation: a missing, renamed, unexplained or foreign workspace entry is named', () => {
  const rows = (fn) => workspaceProblems(html, fn(WORKSPACE_REGISTRY.map((w) => ({ ...w }))));
  const at = (list, id) => list.findIndex((w) => w.id === id);
  assert.deepEqual(rows((l) => l.filter((w) => w.id !== 'filter')),
    ['workspace filter of the navigation is missing from About\'s workspace list']);
  assert.deepEqual(rows((l) => { l[at(l, 'filter')].label = 'Filters'; return l; }),
    ['workspace filter is named "Filters", the navigation says "Filtry"']);
  assert.deepEqual(rows((l) => { l[at(l, 'filter')].summary = 'Filters.'; return l; }),
    ['workspace filter does not say what it is for: "Filters."']);
  assert.deepEqual(rows((l) => [...l, { id: 'mixer', label: 'Mixer',
    summary: 'A mixer for every channel.' }]),
  ['About lists mixer, which is not a workspace of the navigation']);
  const moved = rows((l) => { const s = l.splice(at(l, 'studio'), 1); l.splice(0, 0, ...s);
    return l; });
  assert.ok(moved.some((p) => p.startsWith('the workspace list is not in')), moved.join('; '));
  // A hand-written list is no list of the registry.
  const t = aboutListTemplate(html);
  assert.deepEqual(workspaceProblems(html.replace(t.list,
    t.list.replace('x-for="w in aboutWorkspaces()"', 'x-for="w in mine"'))),
  ['About\'s workspace list is not one <template x-for="w in aboutWorkspaces()"> over the '
    + 'registry']);
});

test('A1: each workspace of About\'s list is a link to its workspace, About\'s own is not', () => {
  const t = aboutListTemplate(html);
  const swap = (from, to) => {
    const v = html.replace(t.list, t.list.replace(from, to));
    assert.notEqual(v, html, `${from} is in the template`);
    return workspaceProblems(v);
  };
  const unlinked = swap(':href="\'#m=\' + w.id"', ':href="\'#m=compare\' + w.id"');
  assert.ok(unlinked.length >= 12 && unlinked.every((p) => /is not a link to #m=/.test(p)),
    unlinked.join('; '));
  assert.deepEqual(swap('x-if="w.id === \'about\'"><b x-text="w.label"></b>',
    'x-if="w.id === \'about\'"><a href="#m=about" data-osc="about.open.about"><b '
    + 'x-text="w.label"></b></a>'),
  ['About\'s own entry links to the page it is on']);
});

/** The workspaces the compact Studio panel is shown in (its data-osc-modes). */
function compactStudioModes(markup) {
  const tag = /<section\b[^>]*\bdata-osc="studio\.compact"[^>]*>/.exec(markup);
  assert.ok(tag, 'the shell has the compact Studio panel');
  return /data-osc-modes="([^"]*)"/.exec(tag[0])[1].split(/\s+/);
}

/** About's workspace entries that say the compact Studio is beside them but is not shown. */
function compactStudioClaims(markup, rows = WORKSPACE_REGISTRY) {
  const modes = compactStudioModes(markup);
  const view = aboutView(renderAboutList(markup, rows));
  const at = view.indexOf('data-osc="about.workspaces"');
  const list = view.slice(at, view.indexOf('</ul>', at));
  return [...list.matchAll(WORKSPACE_ITEM)]
    .filter(([, id, , , , rest]) => (/compact Studio/.test(text(rest))
      || cz('kompaktní\\p{L}* Studi\\p{L}*').test(text(rest))) && !modes.includes(id))
    .map(([, id]) => id);
}

test('A1: About says a workspace has the compact Studio only where the panel is shown', () => {
  assert.deepEqual(compactStudioClaims(html), [],
    'an About entry names the compact Studio in a workspace that does not show it');
  const claimed = WORKSPACE_REGISTRY.map((w) => (w.id === 'synthesis'
    ? { ...w, summary: `${w.summary} With the compact Studio.` } : w));
  assert.deepEqual(compactStudioClaims(html, claimed), ['synthesis']);
});

// ------------------------------------------------------------------------- A15: what comes next
const ROADMAP_REL = 'src/data/roadmap.json';

/** A plan as `majordomus plan roadmap --json` gives it, with the fields roadmap.mjs reads. */
function planFixture() {
  const m = (id, status, title, done, required) => ({ id, status, title,
    issues: { total: required, required, by_status: { DONE: done } } });
  return { schema: 1, milestones: [m('M001', 'DONE', 'Instrument core', 26, 26),
    m('M011', 'ACTIVE', 'Release engineering', 17, 18), m('M036', 'DONE', 'V3.2 audit', 0, 0),
    m('M047', 'BLOCKED', 'Measurement extensions', 0, 9), m('M099', 'CANCELLED', 'Dropped', 0, 2),
    m('M060', 'PLANNED', 'Signal lab', 0, 3), m('M005', 'ACTIVE', 'Specification tail', 4, 13)] };
}

test('A15: What comes next renders the committed roadmap, built in and never fetched', async () => {
  assert.ok(existsSync(new URL(ROADMAP_REL, root)), `${ROADMAP_REL} exists`);
  const roadmap = JSON.parse(read(ROADMAP_REL));
  const { roadmapShapeProblems } = await import('../../scripts/roadmap.mjs');
  assert.deepEqual(roadmapShapeProblems(roadmap), []);
  assert.ok(roadmap.milestones.length > 0, 'the plan has open milestones');
  const at = view.indexOf('data-osc="about.next"');
  assert.ok(at > 0, 'About has a What comes next list');
  const section = view.slice(at, view.indexOf('</section>', at));
  for (const phase of ['now', 'next', 'later']) {
    const from = section.indexOf(`data-osc="about.next.${phase}"`);
    assert.ok(from > 0, `What comes next has the ${phase} list`);
    const list = section.slice(from, section.indexOf('</ul>', from));
    assert.match(list, new RegExp(`<template x-for="m in ROADMAP\\.phase\\.${phase}`
      + '\\.milestones" :key="m\\.id">'));
    assert.match(list, /x-text="m\.title"/);
    assert.match(list, /m\.done/);
    assert.match(list, /m\.required/);
  }
  // later is folded behind its count, by a button that names the list it opens
  const later = section.slice(section.indexOf('data-osc="about.next.later-toggle"'));
  assert.match(later, /aria-controls="osc-about-next-later-list"/);
  assert.match(later, /:aria-expanded="aboutLaterOpen/);
  assert.match(later, /id="osc-about-next-later-list" x-show="aboutLaterOpen"/);
  const about = read('src/js/ui/about.js');
  assert.match(about,
    /^import ROADMAP_DATA from '\.\.\/\.\.\/data\/roadmap\.json' with \{ type: 'json' \};$/m,
    'the roadmap is bundled at build time from src/data/roadmap.json');
  assert.doesNotMatch(about, /\bfetch\s*\(|XMLHttpRequest|import\s*\(/,
    'nothing is loaded at run time');
  const { ROADMAP, aboutPart } = await import('../../src/js/ui/about.js');
  assert.deepEqual(JSON.parse(JSON.stringify(ROADMAP.milestones)), roadmap.milestones);
  assert.deepEqual(ROADMAP.phases.map((p) => p.id), ['now', 'next', 'later']);
  assert.deepEqual(ROADMAP.phases.flatMap((p) => p.milestones.map((m) => m.id)).sort(),
    roadmap.milestones.map((m) => m.id).sort(), 'every milestone is in exactly one phase');
  for (const p of ROADMAP.phases) {
    assert.equal(ROADMAP.phase[p.id], p);
    assert.deepEqual(p.milestones.map((m) => m.id),
      roadmap.milestones.filter((m) => m.phase === p.id).map((m) => m.id),
      `${p.id} keeps the plan order`);
  }
  assert.equal(aboutPart().aboutLaterOpen, false, 'later opens folded');
  assert.match(read('src/js/main.js'), /\baboutPart\(\)/,
    'the About part is composed into the app');
});

test('A15: the roadmap lists the open milestones, in the plan order, with progress', async () => {
  const { roadmapFromPlan, roadmapProblems } = await import('../../scripts/roadmap.mjs');
  const plan = planFixture();
  const roadmap = roadmapFromPlan(plan);
  assert.deepEqual(roadmap.milestones, [
    { id: 'M011', title: 'Release engineering', done: 17, required: 18, phase: 'now' },
    { id: 'M047', title: 'Measurement extensions', done: 0, required: 9, phase: 'later' },
    { id: 'M060', title: 'Signal lab', done: 0, required: 3, phase: 'next' },
    { id: 'M005', title: 'Specification tail', done: 4, required: 13, phase: 'now' },
  ]);
  assert.deepEqual(roadmapProblems(roadmap, plan), []);
  const less = { ...roadmap, milestones: roadmap.milestones.filter((m) => m.id !== 'M047') };
  assert.deepEqual(roadmapProblems(less, plan), ['the roadmap omits open milestone M047']);
  const done = { ...roadmap, milestones: [{ id: 'M001', title: 'Instrument core', done: 26,
    required: 26, phase: 'now' }, ...roadmap.milestones] };
  assert.deepEqual(roadmapProblems(done, plan),
    ['the roadmap lists M001, which the plan has DONE']);
  const stale = { ...roadmap, milestones: roadmap.milestones.map((m) => (m.id === 'M011'
    ? { ...m, done: 16 } : m)) };
  assert.deepEqual(roadmapProblems(stale, plan),
    ['M011: the roadmap says 16/18 done, the plan 17/18']);
  const renamed = { ...roadmap, milestones: roadmap.milestones.map((m) => (m.id === 'M005'
    ? { ...m, title: 'Spec' } : m)) };
  assert.deepEqual(roadmapProblems(renamed, plan),
    ['M005: the roadmap says "Spec", the plan "Specification tail"']);
  const reordered = { ...roadmap, milestones: [...roadmap.milestones].reverse() };
  assert.deepEqual(roadmapProblems(reordered, plan),
    ['the roadmap is not in the plan order: M005, M060, M047, M011']);
  const moved = { ...roadmap, milestones: roadmap.milestones.map((m) => (m.id === 'M047'
    ? { ...m, phase: 'next' } : m)) };
  assert.deepEqual(roadmapProblems(moved, plan),
    ['M047: the roadmap says next, the plan later (BLOCKED)']);
  const { roadmapShapeProblems } = await import('../../scripts/roadmap.mjs');
  assert.deepEqual(roadmapShapeProblems({ ...roadmap, milestones: [{ ...roadmap.milestones[0],
    phase: 'someday' }] }), ['milestone 1: phase someday is not a phase']);
  const unknown = { ...roadmap, milestones: [...roadmap.milestones, { id: 'M777', title: 'x',
    done: 0, required: 1, phase: 'next' }] };
  assert.deepEqual(roadmapProblems(unknown, plan),
    ['the roadmap lists M777, which the plan has not']);
});

test('A15: a plan-only commit leaves the roadmap and dist unchanged', async () => {
  const { listSourceInputs } = await import('../../scripts/release-metadata.mjs');
  const inputs = listSourceInputs();
  assert.ok(inputs.includes(ROADMAP_REL), 'the roadmap is a build input');
  assert.deepEqual(inputs.filter((p) => p.startsWith('.ai/')), [], 'the build reads no plan file');
  const roadmap = read(ROADMAP_REL);
  assert.doesNotMatch(roadmap, /\d{4}-\d{2}-\d{2}T|\b[0-9a-f]{40}\b/,
    'the roadmap carries no time or commit that would change without a milestone change');
});

test('A15: release:prepare refreshes the roadmap before its build and judges it', async () => {
  const prep = await import('../../scripts/release-prepare.mjs');
  const { ROADMAP_REL: rel } = await import('../../scripts/roadmap.mjs');
  assert.equal(rel, ROADMAP_REL);
  const cmds = prep.GATE_COMMANDS.map(([cmd, args]) => `${cmd} ${args.join(' ')}`);
  const refresh = cmds.indexOf('node scripts/roadmap.mjs');
  assert.ok(refresh >= 0, `release:prepare refreshes the roadmap: ${cmds.join('; ')}`);
  assert.ok(refresh < cmds.indexOf('npm run build'), 'before the build that bundles it');
  assert.ok(prep.RESTORE_PATHS.includes(ROADMAP_REL), 'a failed gate restores the roadmap');
  assert.equal(prep.gateEnv({ PATH: '/bin' }).OSC_ROADMAP_CHECK, '1',
    'the gate judges the committed roadmap against the plan');
});

test('A15: the roadmap spawn bound fits plan roadmap under load, one source for facts.mjs',
  async () => {
  // Measured 2026-11-18: 36-86 s at load 50-110; a 60 s bound failed release:prepare 3 times.
  const { ROADMAP_SPAWN_TIMEOUT_MS } = await import('../../scripts/roadmap.mjs');
  assert.ok(Number.isFinite(ROADMAP_SPAWN_TIMEOUT_MS) && ROADMAP_SPAWN_TIMEOUT_MS >= 2 * 86_000,
    `the bound covers twice the measured worst case: ${ROADMAP_SPAWN_TIMEOUT_MS}`);
  const facts = read('scripts/facts.mjs');
  assert.match(facts, /import \{[^}]*\bROADMAP_SPAWN_TIMEOUT_MS\b[^}]*\}\s*from '\.\/roadmap\.mjs'/,
    'scripts/facts.mjs imports the bound: one source for one command');
  assert.doesNotMatch(facts, /timeout: [0-9_]+/, 'and keeps no literal copy of it');
  assert.match(facts, /timeout: ROADMAP_SPAWN_TIMEOUT_MS/,
    'and its spawn uses the imported bound, not a local constant beside it');
  assert.match(read('scripts/roadmap.mjs'), /timeout: ROADMAP_SPAWN_TIMEOUT_MS/,
    'planRoadmap spawns with the named bound, not a literal');
});

test('A15: under release:prepare, the roadmap is the plan\'s open milestones', async (t) => {
  if (process.env.OSC_ROADMAP_CHECK !== '1') {
    t.skip('judged by release:prepare (OSC_ROADMAP_CHECK=1), not by every pull request');
    return;
  }
  const { planRoadmap, roadmapProblems } = await import('../../scripts/roadmap.mjs');
  assert.deepEqual(roadmapProblems(JSON.parse(read(ROADMAP_REL)), planRoadmap()), [],
    'refresh it: node scripts/roadmap.mjs');
});

// ------------------------------------------------- U085: a workspace says only what it shows
// Each panel a workspace description names, by one of the phrases below, must be on that
// workspace's screen at 1536x1024: the shell registry's membership in its `wide` band
// (src/js/ui/shell.js WORKSPACE_REGISTRY `panels`, U129), which data-osc-modes is held equal to
// and ui/app.js markWorkspacePanels applies. The Playground is the integrated grid: from
// 1536 px it leaves the Spectrogram panel and every row-3 panel but the sequencer and the
// compact Studio to their workspaces, and the workspace-only panels too. "the labs" names
// those row-3 labs.
// Learn names its first and last card and Synth each of its tabs, from their data modules.
// The descriptions are the registry's summaries (lane A wave 3: shell.js WORKSPACE_REGISTRY,
// which the page header shows too), judged on the list rendered from them (renderAboutList).

/**
 * A phrase in English or in the registry's Czech (Q104): the Czech forms take any case ending
 * (\\p{L}*) and are bounded by letters, not by \\b, which treats á, é, í, ... as non-word.
 */
const cz = (src) => new RegExp(`(?<!\\p{L})(?:${src})(?!\\p{L})`, 'iu');
const either = (en, czech) => ({ en, czech: cz(czech),
  [Symbol.match]: (s) => s.match(en) ?? s.match(cz(czech)) });

/** [what the description says, the ids of the panels it names]. */
export const PANEL_PHRASES = [
  [either(/\bgenerator\b/i, 'generátor\\p{L}*'), ['osc-panel-source']],
  [either(/\bsignal analysis\b/i, 'analýz\\p{L}* signálu'), ['osc-panel-analysis']],
  [either(/\bspectrogram of the output\b|\bmicrophone's live spectrum and spectrogram\b/i,
    'spektrogram\\p{L}* výstupu'), ['osc-panel-spectrogram']],
  [either(/\bmicrophone analy[sz]er\b/i, 'analyzátor\\p{L}* mikrofonu'), ['osc-panel-mic']],
  [/\bDevice & Limits\b/, ['osc-panel-device']],
  [either(/\bguided measurement\b/i, 'řízen\\p{L}* měřen\\p{L}*'), ['osc-measure-flow']],
  [either(/\bpattern sequencer\b|\bblock sequences\b/i,
    'sekvencer\\p{L}* vzorů|blokov\\p{L}* sekvenc\\p{L}*'), ['osc-panel-sequencer']],
  [either(/\bcompact Studio\b/, 'kompaktní\\p{L}* Studi\\p{L}*'), ['osc-panel-studio']],
  [either(/\bbiquad filter\b/i, 'bikvadratick\\p{L}* filtr\\p{L}*'), ['osc-panel-filter']],
  [either(/\bADSR envelope\b/i, 'obálk\\p{L}* ADSR'), ['osc-panel-envelope']],
  [either(/\badditive harmonics\b/i, 'aditivní\\p{L}* harmonick\\p{L}*'),
    ['osc-panel-additive']],
  [either(/\bphase and stereo\b/i, 'fáz\\p{L}* a stereo'), ['osc-panel-phase']],
  [either(/\bbioacoustics\b/i, 'bioakustick\\p{L}*'), ['osc-panel-bio']],
  [either(/\bdual oscillator\b/i, 'duální\\p{L}* oscilátor\\p{L}*'), ['osc-panel-dual']],
  [/\bthe labs\b/i, ['osc-panel-filter', 'osc-panel-envelope', 'osc-panel-additive',
    'osc-panel-phase', 'osc-panel-bio']],
];

/** What a phrase claims about where a panel's signal comes from, checked in its source. */
export const SOURCE_CLAIMS = [
  [either(/\bspectrogram of the output\b/i, 'spektrogram\\p{L}* výstupu'),
    'src/js/charts/spectrogram-panel.js', /main output analyser/],
  [/\bmicrophone's live spectrum and spectrogram\b/i, 'src/js/charts/spectrogram-panel.js',
    /\bmicrophone\b/],
];

/** The opening tag of the element with `id`, and where it starts ('' and -1 when absent). */
function tagOf(markup, id) {
  const at = markup.indexOf(`id="${id}"`);
  if (at < 0) return { tag: '', at: -1 };
  const from = markup.lastIndexOf('<', at);
  return { tag: markup.slice(from, markup.indexOf('>', at) + 1), at: from };
}

/** The registry key of the element `id` (ui/shell.js PANEL_REGISTRY, ui/app.js memberKey). */
function keyOf(tag, id) {
  const panel = /\bdata-osc-panel="([^"]+)"/.exec(tag);
  return panel ? panel[1] : id.replace(/^osc-/, '');
}

/** Whether the panel `id` is on `workspace`'s screen at 1536x1024 (see the note above). */
export function shownAt1536(markup, id, workspace) {
  const { tag, at } = tagOf(markup, id);
  if (at < 0) return false;
  return memberBands(workspace, keyOf(tag, id)).includes('wide');
}

/** About's workspace descriptions as the page renders them from `rows`: { id: purpose text }. */
function descriptions(markup, rows = WORKSPACE_REGISTRY) {
  const view = aboutView(renderAboutList(markup, rows));
  const at = view.indexOf('data-osc="about.workspaces"');
  const list = at < 0 ? '' : view.slice(at, view.indexOf('</ul>', at));
  return Object.fromEntries([...list.matchAll(WORKSPACE_ITEM)]
    .map(([, id, , , , rest]) => [id, text(rest)]));
}

/**
 * How the registry's Czech summaries (Q104) name titles the data still holds in English: the
 * keys are pinned to the data (U085's map test), so a renamed card or tab fails, never drifts.
 */
export const CZECH_NAMES = {
  Frequency: 'frekvenc\\p{L}*',
  // The Signal path card's title is Czech itself since Czech pass 8 (U116); About declines it.
  'Signálová cesta': 'signálov\\p{L}* cest\\p{L}*',
};

/**
 * What About's workspace descriptions claim that the workspace does not show, one string each:
 * a named panel off that workspace's screen, a source claim its code does not make, Learn's
 * range not its first and last card, a Synth tab left out.
 */
export function workspaceTruthProblems(markup, rows = WORKSPACE_REGISTRY) {
  const problems = [];
  for (const [id, purpose] of Object.entries(descriptions(markup, rows))) {
    for (const [phrase, panels] of PANEL_PHRASES) {
      const said = purpose.match(phrase)?.[0];
      if (!said) continue;
      for (const panel of panels) {
        if (!shownAt1536(markup, panel, id)) {
          problems.push(`${id} names "${said}", but #${panel} is not on its screen at 1536 px`);
        }
      }
    }
    for (const [phrase, file, claim] of SOURCE_CLAIMS) {
      const said = purpose.match(phrase)?.[0];
      if (said && !claim.test(read(file).split('\n').slice(0, 4).join('\n'))) {
        problems.push(`${id} says "${said}", which ${file} does not`);
      }
    }
  }
  const all = descriptions(markup, rows);
  const [first, last] = [LEARN_CARDS[0].title, LEARN_CARDS.at(-1).title];
  const said = (title) => CZECH_NAMES[title] ?? title;
  if (!new RegExp(`\\bfrom ${first} to ${last}\\b`, 'i').test(all.learn ?? '')
    && !cz(`od ${said(first)} po ${said(last)}`).test(all.learn ?? '')) {
    problems.push(`learn does not run from its first card to its last: "${first}" to "${last}"`);
  }
  const [voice, ...tabs] = SEMI_MONO.tabs;
  if (!new RegExp(`\\b${voice.title}\\b`, 'i').test(all.synth ?? '')
    && !cz(said(voice.title)).test(all.synth ?? '')) {
    problems.push(`synth does not name its ${voice.label} tab's voice: "${voice.title}"`);
  }
  for (const tab of tabs) {
    if (!(all.synth ?? '').includes(`${tab.label} tab`)
      && !cz(`záložk\\p{L}* ${tab.label}`).test(all.synth ?? '')) {
      problems.push(`synth does not name its ${tab.label} tab`);
    }
  }
  return problems;
}

test('U085: each workspace description names only what that workspace shows at 1536 px', () => {
  // the Playground's model is the registry's: pin what it leaves to the workspaces from 1536 px
  assert.deepEqual(['spectrogram', 'filter', 'envelope', 'additive', 'phase', 'bio', 'dual']
    .filter((id) => memberBands('playground', id).includes('wide')), []);
  assert.deepEqual(['source', 'analysis', 'mic', 'measure-flow', 'sequencer', 'studio']
    .filter((id) => !memberBands('playground', id).includes('wide')), []);
  assert.deepEqual(workspaceTruthProblems(html), []);
});

test('mutation U085: a reverted summary is named', () => {
  const swap = (id, to) => {
    const rows = WORKSPACE_REGISTRY.map((w) => (w.id === id ? { ...w, summary: to } : w));
    assert.ok(rows.some((w) => w.summary === to), `${id} is in the registry`);
    return workspaceTruthProblems(html, rows);
  };
  assert.ok(swap('synthesis', 'Additive harmonics, with the compact Studio.')
    .includes('synthesis names "compact Studio", but #osc-panel-studio is not on its screen '
      + 'at 1536 px'));
  assert.ok(swap('playground', 'The instrument and the labs.').some((p) =>
    p.startsWith('playground names "the labs", but #osc-panel-filter')));
  assert.ok(swap('analyzer', 'The microphone\'s live spectrum and spectrogram.').includes(
    'analyzer says "microphone\'s live spectrum and spectrogram", which '
    + 'src/js/charts/spectrogram-panel.js does not'));
  assert.ok(swap('learn', 'Concept cards from frequency to speaker limitations.').some((p) =>
    p.startsWith('learn does not run from its first card to its last')));
  assert.ok(swap('synth', 'A semi-modular mono voice, and an Engines tab.')
    .includes('synth does not name its XY tab'));
});

test('U085 Czech: the map names exactly the titles the data holds', () => {
  // The Panel voice's title is Czech itself since Czech pass 2, so it needs no entry here.
  assert.deepEqual(Object.keys(CZECH_NAMES).sort(),
    [LEARN_CARDS[0].title, LEARN_CARDS.at(-1).title].sort(),
    'a Learn card was renamed: update CZECH_NAMES with it');
});

test('U085 Czech: the phrases still find what the Czech summaries say (not vacuous)', () => {
  const all = Object.values(descriptions(html)).join(' ');
  const named = PANEL_PHRASES.filter(([phrase]) => all.match(phrase)).flatMap(([, ids]) => ids);
  for (const id of ['osc-panel-source', 'osc-panel-analysis', 'osc-panel-spectrogram',
    'osc-panel-mic', 'osc-measure-flow', 'osc-panel-sequencer', 'osc-panel-studio',
    'osc-panel-filter', 'osc-panel-envelope', 'osc-panel-additive', 'osc-panel-phase',
    'osc-panel-bio', 'osc-panel-dual']) {
    assert.ok(named.includes(id), `no summary phrase names #${id}: the check would be vacuous`);
  }
});

test('mutation U085 Czech: a false claim in Czech is named as in English', () => {
  const swap = (id, to) => workspaceTruthProblems(html,
    WORKSPACE_REGISTRY.map((w) => (w.id === id ? { ...w, summary: to } : w)));
  assert.ok(swap('synthesis', 'Aditivní harmonické s kompaktním Studiem.').some((p) =>
    p.startsWith('synthesis names "kompaktním Studiem", but #osc-panel-studio')));
  assert.ok(swap('playground', 'Nástroj a duální oscilátor.').some((p) =>
    p.startsWith('playground names "duální oscilátor", but #osc-panel-dual')));
  assert.ok(swap('learn', 'Karty pojmů od frekvence po limity reproduktorů.').some((p) =>
    p.startsWith('learn does not run from its first card to its last')));
  assert.ok(swap('synth', 'Semimodulární monofonní hlas se záložkou Engines.')
    .includes('synth does not name its XY tab'));
  assert.ok(swap('synth', 'Hlas se záložkami Engines, XY a Bicí.').some((p) =>
    p.startsWith('synth does not name its Panel tab\'s voice')));
  const claimed = WORKSPACE_REGISTRY.map((w) => (w.id === 'synthesis'
    ? { ...w, summary: `${w.summary} S kompaktním Studiem.` } : w));
  assert.deepEqual(compactStudioClaims(html, claimed), ['synthesis']);
});

// ------------------------------------------------- U086: the roadmap names its release
// scripts/roadmap.mjs writes package.json's version into the roadmap as `release` when
// release:prepare refreshes it (after the bump), and What comes next's heading reads
// "as of v<release>" from it. version:check allows the copy in this generated file; this test
// is what holds it to package.json.
// Since roadmap v3 (2026-11-06, owner: "nothing typed twice") the file holds no copy of the
// version: release:prepare writes the roadmap with each bump, so the release it describes is the
// build's own, and About reads BUILD.version. The copy it held went stale in the first merge of
// main after a bump (the previous version against package.json's, 2026-11-06).
test('U086: the roadmap names the release it describes, and the heading renders it', async () => {
  const roadmap = JSON.parse(read(ROADMAP_REL));
  assert.equal('release' in roadmap, false, 'the roadmap holds no copy of the version');
  const { roadmapFromPlan, roadmapShapeProblems } = await import('../../scripts/roadmap.mjs');
  assert.equal('release' in roadmapFromPlan(planFixture()), false, 'roadmap.mjs writes none');
  assert.deepEqual(roadmapShapeProblems({ ...roadmap, release: '40.1.0' }),
    ['the roadmap holds release, a copy of package.json\'s version: the page reads BUILD.version']);
  const { ROADMAP } = await import('../../src/js/ui/about.js');
  const { BUILD } = await import('../../src/js/core/build-info.js');
  assert.equal(ROADMAP.release, BUILD.version, 'About names the build\'s own version');
  assert.match(read('src/js/ui/about.js'), /\brelease: BUILD\.version,/);
  const at = view.indexOf('id="osc-about-next"');
  const heading = view.slice(at, view.indexOf('</h3>', at));
  assert.match(heading, /x-text="` · as of v\$\{ROADMAP\.release\}`"/,
    'the heading says "as of vX.Y.Z" from the roadmap');
  assert.doesNotMatch(text(view.slice(at, view.indexOf('<h4', at))), /\bthis release\b/,
    'the section names the release, not "this release"');
});

// ------------------------------------------- U092: a roadmap item reads title, then its count
// Each item of the three lists names its milestone first and then "N of M issues done", the
// count's unit stated. From 768 px its grid gives the title the wide column and the count the
// rest (the About list rows are a 112 px label column otherwise, src/styles/about.css); below
// it the row is one column, the title above its count.
/** The problems of one phase list's item template, one string each. */
export function roadmapItemProblems(section, phase) {
  const from = section.indexOf(`data-osc="about.next.${phase}"`);
  if (from < 0) return [`What comes next has no ${phase} list`];
  const item = section.slice(from, section.indexOf('</ul>', from)).match(/<li\b[\s\S]*?<\/li>/);
  if (!item) return [`the ${phase} list has no item template`];
  const li = item[0];
  const problems = [];
  const title = li.search(/x-text="m\.title"/);
  const count = li.search(/x-text="`\$\{m\.done\} of \$\{m\.required\}[^`]*`"/);
  if (title < 0 || count < 0) return [`the ${phase} item has no title or no count`];
  if (count < title) problems.push(`the ${phase} item reads its count before its title`);
  if (!/x-text="`\$\{m\.done\} of \$\{m\.required\} issues done`"/.test(li)) {
    problems.push(`the ${phase} item's count does not say "N of M issues done"`);
  }
  const cols = li.match(/^<li\b[^>]*\bclass="[^"]*\bmd:!grid-cols-\[([^\]]+)\]/)?.[1];
  if (!cols || !/^(?:minmax\(0,1fr\)|1fr)_auto$/.test(cols)) {
    problems.push(`the ${phase} item does not give its title the wide column`);
  }
  return problems;
}

test('U092: each roadmap item reads its title first, then "N of M issues done"', () => {
  const at = view.indexOf('data-osc="about.next"');
  const section = view.slice(at, view.indexOf('</section>', at));
  for (const phase of ['now', 'next', 'later']) {
    assert.deepEqual(roadmapItemProblems(section, phase), [], phase);
  }
  // mutation: the count moved before the title, or without its unit, is named
  const old = '<ul data-osc="about.next.now"><li class="md:!grid-cols-[1fr_auto]"><b '
    + 'x-text="`${m.done} of ${m.required} done`"></b><span x-text="m.title"></span></li></ul>';
  assert.deepEqual(roadmapItemProblems(old, 'now'), ['the now item reads its count before its '
    + 'title', 'the now item\'s count does not say "N of M issues done"']);
});

// ------------------------------------------------- U090: the credits name every shipped library
// What ships is what the build says: its runtime dependencies (package.json), the vendor
// scripts it inlines (VENDOR_SCRIPTS) and the packages whose content reaches dist without an
// import (BUILD_TIME_ASSETS). Each is credited by its name, followed by its licence (the first
// parenthesis after the name), as its package.json states it.
/** The name About credits each shipped package by; a package without one fails. */
export const CREDIT_NAMES = Object.freeze({
  alpinejs: 'Alpine.js', uplot: 'uPlot', p5: 'p5.js', flowbite: 'Flowbite',
  tailwindcss: 'Tailwind CSS', 'lucide-static': 'Lucide',
});

/** The credits line: the text of the dd after "Built with". */
export function creditsText(markup) {
  const at = aboutView(markup).indexOf('<dt>Built with</dt>');
  if (at < 0) return '';
  const rest = aboutView(markup).slice(at);
  return text(rest.slice(rest.indexOf('<dd>'), rest.indexOf('</dd>')));
}

/** Each shipped package the credits leave out or credit with another licence, one string each. */
export function creditProblems(markup, shipped, licenceOf) {
  const credits = creditsText(markup);
  const problems = [];
  for (const pkg of shipped) {
    const name = CREDIT_NAMES[pkg];
    if (!name) {
      problems.push(`${pkg} ships but has no credit name (CREDIT_NAMES)`);
      continue;
    }
    const at = credits.search(new RegExp(`(?<![\\w.])${name.replace(/\./g, '\\.')}(?![\\w])`));
    if (at < 0) {
      problems.push(`${pkg} ships but the credits do not name ${name}`);
      continue;
    }
    const licence = credits.slice(at).match(/\(([^,)]+)/)?.[1].trim();
    if (licence !== licenceOf(pkg)) {
      problems.push(`${name} is credited ${licence}, its package says ${licenceOf(pkg)}`);
    }
  }
  return problems;
}

test('U090: the credits name every library the page ships, with its licence', async () => {
  const { VENDOR_SCRIPTS, BUILD_TIME_ASSETS } = await import('../../scripts/build-config.mjs');
  const pkg = JSON.parse(read('package.json'));
  const shipped = [...new Set([...Object.keys(pkg.dependencies),
    ...VENDOR_SCRIPTS.map((v) => v.pkg), ...BUILD_TIME_ASSETS])];
  const licenceOf = (p) => JSON.parse(read(`node_modules/${p}/package.json`)).license;
  assert.ok(shipped.includes('flowbite') && shipped.includes('p5'), shipped.join(', '));
  assert.deepEqual(creditProblems(html, shipped, licenceOf), []);
  // mutation: a library dropped from the line, or credited under another licence, is named
  const dropped = html.replace(/(<dt>Built with<\/dt><dd>[\s\S]*?)Lucide\s+\(ISC\),\s*/, '$1');
  assert.notEqual(dropped, html, 'Lucide (ISC) is in the credits');
  assert.deepEqual(creditProblems(dropped, ['lucide-static'], licenceOf),
    ['lucide-static ships but the credits do not name Lucide']);
  assert.deepEqual(creditProblems(html, ['left-pad'], licenceOf),
    ['left-pad ships but has no credit name (CREDIT_NAMES)']);
});

test('U086: a release candidate\'s roadmap passes its own shape check (ADR 0047, release:prepare --prerelease)',
  async () => {
    const { roadmapShapeProblems } = await import('../../scripts/roadmap.mjs');
    const base = { schema: ROADMAP_SCHEMA_FOR_RC(), note: 'n', milestones: [] };
    // v3: a candidate's roadmap is the same shape as any other, with no version in it, so the
    // version-ahead scan has nothing to find there (R048's case cannot arise).
    assert.deepEqual(roadmapShapeProblems({ ...base }), []);
    assert.equal(roadmapShapeProblems({ ...base, release: '40.0.0-rc.1' }).length, 1);
  });

function ROADMAP_SCHEMA_FOR_RC() {
  return JSON.parse(readFileSync(new URL('src/data/roadmap.json', root), 'utf8')).schema;
}

// R059: the pre-move timeline (the <ol> of dist/index.html at ef959f5b, committed as a fixture,
// never read from git history) is held equal to the first 25 rendered stations. Equality is
// after whitespace normalisation (\s+ to one space): the old wrap points were hand-placed.
// Exempt: the data-state and the <em> state word of the station that was current then.
const timelineItems = (markup) => {
  const at = markup.indexOf('<ol class="osc-about-timeline"');
  return markup.slice(at, markup.indexOf('</ol>', at)).split('<li ').slice(1)
    .map((li) => li.replace(/\s+/g, ' ').replace(/\s*<\/li>\s*$/, '').trim());
};
const FIXTURE_STATIONS = 25;
export function timelineProblems(rendered, fixture) {
  const old = timelineItems(fixture);
  const now = timelineItems(rendered);
  const problems = [];
  if (old.length !== FIXTURE_STATIONS) problems.push(`fixture holds ${old.length} stations`);
  old.forEach((was, i) => {
    let is = now[i] ?? '';
    if (was.startsWith('data-state="current"')) {
      const loose = (s) => s.replace(/^data-state="\w+"/, 'data-state=""')
        .replace(/<em>[^<]*<\/em>/, '<em></em>');
      is = loose(is);
      was = loose(was);
    }
    if (is !== was) problems.push(`station ${i + 1} differs:\n  was ${was}\n  is  ${is}`);
  });
  return problems;
}

test('R059: the first 25 stations equal the pre-move timeline fixture (whitespace-normalised)', () => {
  const fixture = read('tests/unit/fixtures/about-timeline-ef959f5b.html');
  assert.deepEqual(timelineProblems(html, fixture), []);
  const swap = (s, from, to) => {
    assert.ok(s.includes(from), `${from} is rendered`);
    return s.replace(from, to);
  };
  // mutations: a changed title, a dropped attribute, a changed word and a reordered pair fail
  assert.equal(timelineProblems(swap(html, '<strong>Plan</strong>', '<strong>Plan.</strong>'),
    fixture).length, 1);
  assert.equal(timelineProblems(swap(html, ' data-osc-release="1.0"', ''), fixture).length, 1);
  assert.equal(timelineProblems(swap(html, 'tagged v1.0.0', 'tagged v1.0.1'), fixture).length, 1);
  const ol = html.indexOf('<ol class="osc-about-timeline"');
  const items = html.slice(ol).split('<li ');
  const reordered = html.slice(0, ol)
    + [items[0], items[2], items[1], ...items.slice(3)].join('<li ');
  assert.ok(timelineProblems(reordered, fixture).length >= 1);
});
