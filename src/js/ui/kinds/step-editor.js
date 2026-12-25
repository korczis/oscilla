// A notes clip's step editor: the ring (step-ring.js), the grid (step-grid.js) and their one
// detail row (step-tools.js) over one controller (step-grid-model.js), so the clip, the focused
// lane and step, the selection and the page are the same in each. The surface gives the three
// places and keeps the layout, the selection and the page.
//
//   mountStepEditor({ ring, grid, tools }, { ringLabel, gridLabel, playStep, playPosition,
//     ...createStepGrid options }) -> { model, set(next), destroy() }

import { PAGE_STEPS, createStepGrid } from './step-grid-model.js';
import { mountStepGrid } from './step-grid.js';
import { mountStepRing } from './step-ring.js';
import { mountStepTools } from './step-tools.js';

export function mountStepEditor(hosts, opts) {
  hosts.tools.innerHTML = '<div></div><p class="sr-only" aria-live="polite" data-step-live="">'
    + '</p>';
  const live = hosts.tools.querySelector('[data-step-live]');
  let tools = null;
  const onView = (v) => {
    opts.onView(v);
    if (v.menu && tools) tools.focus();
  };
  const model = createStepGrid({ ...opts, pageSteps: PAGE_STEPS.panel, onView,
    say: (text) => { live.textContent = text; } });
  const ring = mountStepRing(hosts.ring, { model, label: opts.ringLabel,
    playPosition: opts.playPosition });
  const grid = mountStepGrid(hosts.grid, { model, label: opts.gridLabel, onView,
    playStep: opts.playStep });
  tools = mountStepTools(hosts.tools.firstElementChild, { model });
  return {
    model,
    set(next) {
      model.set(next);
      model.refresh();
    },
    destroy() {
      tools.destroy();
      grid.destroy();
      ring.destroy();
      hosts.tools.innerHTML = '';
    },
  };
}
