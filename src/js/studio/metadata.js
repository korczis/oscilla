// The document's metadata that is more than text (plan issues K066, S10 and W022): pure, and
// without the model's schema, which reads it. Presentation state (schema.js): undoable and
// saved, never compiled and outside studioHash.
//
//   metadataSet(model, action, { nodeOf(id), plays(type), reject(text) }) -> { model, label }
//     METADATA_SET's reducer (actions.js). title, notes; noteTarget (null forgets); synthAmounts
//     merges; buildUps { clipId: parts | null } merges, null forgets
//   metadata.buildUps   the build-ups of looped notes clips (build-up.js): { clipId: parts },
//     part { lanes: [note] | null, passes }, lanes null being every lane. An entry lives and dies
//     with its clip: every reducer that removes clips drops it in the same step (clipsKept) and a
//     copied clip takes a copy (buildUpCopied), so an undo restores both together
//   BUILD_UP_LIMITS { parts, passes, lanes, clips }
//   buildUpsProblem(v, clipIds?) -> text | null   a file or an edit with an unknown clip, a note
//     that is none, no or too many passes, parts, lanes or clips is refused with this sentence
//   normalBuildUps(v) -> v | undefined   the canonical copy a model holds

export const BUILD_UP_LIMITS = Object.freeze({ parts: 16, passes: 16, lanes: 16, clips: 64 });

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const L = BUILD_UP_LIMITS;
// A clip of a file may carry a name the document refuses as a key (schema.js FORBIDDEN_KEYS).
const isKey = (id) => !['__proto__', 'constructor', 'prototype'].includes(id);

function partProblem(p) {
  if (!isObj(p) || Object.keys(p).some((k) => k !== 'lanes' && k !== 'passes')) {
    return 'část gradace je { lanes, passes }';
  }
  if (!isInt(p.passes, 1, L.passes)) return `část hraje 1 až ${L.passes} opakování`;
  if (p.lanes === null) return null;
  return Array.isArray(p.lanes) && p.lanes.length <= L.lanes
    && p.lanes.every((n) => isInt(n, 0, 127)) && new Set(p.lanes).size === p.lanes.length ? null
    : `řady části jsou různé noty MIDI 0 až 127, nejvýš ${L.lanes}, nebo null pro všechny`;
}

export function buildUpsProblem(v, clipIds = null) {
  if (!isObj(v)) return 'Gradace patří ke klipům: { klip: části }.';
  const entries = Object.entries(v);
  if (entries.length > L.clips) return `Gradaci může mít nejvýš ${L.clips} klipů.`;
  for (const [id, parts] of entries) {
    const of = `Gradace klipu „${id.slice(0, 40)}“`;
    if (clipIds && !clipIds.has(id)) return `${of}: takový klip v tomto Studiu není.`;
    if (!Array.isArray(parts) || !isInt(parts.length, 1, L.parts)) {
      return `${of} má mít 1 až ${L.parts} částí.`;
    }
    const why = parts.map(partProblem).find(Boolean);
    if (why) return `${of}: ${why}.`;
  }
  return null;
}

export const normalBuildUps = (v) => (isObj(v) && Object.keys(v).length ? v : undefined);

const withBuildUps = (model, entries) => {
  const { buildUps, ...rest } = model.metadata;
  return { ...model, metadata: entries.length
    ? { ...rest, buildUps: Object.fromEntries(entries) } : rest };
};

/** `model` after its clips changed: the build-ups of clips that are gone go with them. */
export function clipsKept(model) {
  const entries = Object.entries(model.metadata.buildUps || {});
  if (!entries.length) return model;
  const ids = new Set(model.timeline.clips.map((c) => c.id));
  const kept = entries.filter(([id]) => ids.has(id));
  return kept.length === entries.length ? model : withBuildUps(model, kept);
}

/** The build-up of clip `id`, or null: its own entry only (an id may be `constructor`). */
export function buildUpOf(model, id) {
  const ups = model.metadata.buildUps;
  return ups && Object.hasOwn(ups, id) ? ups[id] : null;
}

/** `model` with the build-up of clip `from`, when it has one, also on its copy `to`. */
export function buildUpCopied(model, from, to) {
  const own = buildUpOf(model, from);
  return own ? withBuildUps(model, [...Object.entries(model.metadata.buildUps), [to, own]]) : model;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function metadataSet(model, a, { nodeOf, plays, reject }) {
  const bad = Object.keys(a.buildUps || {}).find((id) => !isKey(id));
  if (bad) {
    reject(`Gradaci klipu „${bad}“ nejde uložit: takové jméno klipu dokument nepřijme jako klíč. `
      + 'Duplikujte klip a upravte gradaci kopie. Smyčka zůstává beze změny.');
  }
  const cur = model.metadata;
  const { noteTarget: was, buildUps, ...rest } = cur;
  const target = a.noteTarget === undefined ? was : a.noteTarget || undefined;
  // synthAmounts merges (the Synth's amount depths, schema.js; review S10 of src/js/synth)
  const amounts = a.synthAmounts ? { ...cur.synthAmounts, ...a.synthAmounts } : cur.synthAmounts;
  const ups = normalBuildUps(Object.fromEntries(Object.entries({ ...buildUps, ...a.buildUps })
    .filter(([, parts]) => parts !== null)));
  const metadata = { ...rest, title: a.title ?? cur.title, notes: a.notes ?? cur.notes,
    ...(target ? { noteTarget: target } : {}), ...(amounts ? { synthAmounts: amounts } : {}),
    ...(ups ? { buildUps: ups } : {}) };
  if (metadata.title === cur.title && metadata.notes === cur.notes && target === was
    && same(amounts, cur.synthAmounts) && same(ups, buildUps)) return { model, label: '' };
  const next = { ...model, metadata };
  if (target === was) {
    return { model: next, label: a.buildUps ? 'Upravit gradaci' : 'Změnit podrobnosti Studia' };
  }
  const n = target ? nodeOf(target) : null;
  if (n && !plays(n.type)) {
    reject(`${n.metadata.name} nehraje noty: klávesy hrají uzel se schopností notes nebo hits.`);
  }
  return { model: next,
    label: n ? `Hrát ${n.metadata.name} z kláves` : 'Hrát panel Synthu z kláves' };
}
