// One pointer gesture over a view of steps, for every view of the step controller
// (step-grid.js, step-ring.js): the mouse, a finger or a pen, by Pointer Events with capture.
// What it does is fixed at pointerdown by what is under the pointer (step-grid-model.js down):
// a hit is moved, an empty step paints. Travel below TAP_PX is a tap, so a shaking finger still
// toggles. The release commits once; a second finger, Escape and pointercancel restore the
// clip as it was. The context menu (a long press on a phone) opens the focused step's detail.
// Escape is heard wherever the focus is (a finger gives none to the surface), counts only while a
// drag is held and is never consumed: it still stops everything.
//
//   TAP_PX
//   bindStroke(surface, { model, listen, at, over = at, preview, onDown })
//     listen(el, type, fn)          the view's own, which removes the listener at destroy
//     at(e), over(e, drag) -> { lane, step } | null   the step under the pointer at the start,
//                                   and while it moves
//     preview()                     the view shows the drag over the elements that are there
//     onDown(e)                     a gesture starts (the view takes the focus)

/** Pointer travel (CSS px) under which a press is a tap. */
export const TAP_PX = 6;

export function bindStroke(surface, { model, listen, at, over = at, preview,
  onDown = () => {} }) {
  let from = null; // the pointer of the held drag and where it went down
  const drop = () => {
    from = null;
    model.cancel();
    model.refresh();
  };

  listen(surface, 'pointerdown', (e) => {
    if (from && e.pointerId !== from.id) {
      drop(); // a second finger: the gesture was never meant
      return;
    }
    const t = at(e);
    if (!t || model.state().disabled || e.button > 0) return;
    onDown(e);
    model.down(t.lane, t.step, { shift: e.shiftKey });
    if (!model.drag) { // Shift extended the selection
      model.refresh();
      return;
    }
    from = { id: e.pointerId, x: e.clientX, y: e.clientY, travelled: false };
    try {
      surface.setPointerCapture(e.pointerId);
    } catch {
      // A pointer the browser no longer tracks: the drag still follows its coordinates.
    }
    preview();
  });
  listen(surface, 'pointermove', (e) => {
    const d = model.drag;
    if (!from || !d || e.pointerId !== from.id) return;
    if (!from.travelled && Math.hypot(e.clientX - from.x, e.clientY - from.y) < TAP_PX) return;
    from.travelled = true;
    const t = over(e, d);
    if (t && model.over(t.lane, t.step)) preview();
  });
  listen(surface, 'pointerup', (e) => {
    if (!from || e.pointerId !== from.id) return;
    from = null;
    model.up();
    model.refresh();
  });
  listen(surface, 'pointercancel', () => { if (from) drop(); });
  listen(surface.ownerDocument || surface, 'keydown',
    (e) => { if (from && e.key === 'Escape') drop(); });
  listen(surface, 'contextmenu', (e) => {
    const t = at(e);
    if (!t) return;
    e.preventDefault();
    from = null;
    model.cancel();
    model.focusTo(t.lane, t.step);
    model.refresh();
    model.key('ContextMenu');
  });
}
