// The element a view test mounts into without a browser (ui-kind-step-grid.test.mjs,
// ui-kind-step-ring.test.mjs).

/** A minimal element: attributes, classes, listeners; querySelector answers stubs by selector. */
export function fakeEl() {
  const on = new Map();
  const kids = new Map();
  const cls = new Set();
  const e = {
    dataset: {}, textContent: '', disabled: false, className: '', value: '', clientWidth: 0,
    // The document hears what bubbles to it, as in a browser.
    ownerDocument: { activeElement: null,
      addEventListener: (t, fn) => e.addEventListener(t, fn),
      removeEventListener: (t, fn) => e.removeEventListener(t, fn) },
    classList: {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle(c, f) { if (f ?? !cls.has(c)) cls.add(c); else cls.delete(c); },
    },
    attrs: new Map(),
    setAttribute(k, v) { e.attrs.set(k, String(v)); },
    removeAttribute(k) { e.attrs.delete(k); },
    addEventListener(t, fn) { if (!on.has(t)) on.set(t, new Set()); on.get(t).add(fn); },
    removeEventListener(t, fn) { if (on.has(t)) on.get(t).delete(fn); },
    fire(t, ev = {}) {
      let prevented = false;
      for (const fn of [...(on.get(t) || [])]) {
        fn({ target: e, preventDefault() { prevented = true; }, stopPropagation() {}, ...ev });
      }
      return prevented;
    },
    listeners: () => [...on.values()].reduce((n, s) => n + s.size, 0),
    querySelector(sel) { if (!kids.has(sel)) kids.set(sel, fakeEl()); return kids.get(sel); },
    get firstElementChild() { return e.querySelector(':first-child'); },
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 340, height: 340 }),
    setPointerCapture() {},
    contains: () => true,
    focus() {},
  };
  return e;
}
