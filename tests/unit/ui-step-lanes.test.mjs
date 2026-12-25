// The lane tones of the step views (src/js/ui/kinds/step-lanes.js, plan issue W021): one
// constant for the ring, the grid and the lane names. In both themes a mark holds 3:1 against the
// card and the step cells, and a name 4.5:1 against the card (WCAG 2.2, 1.4.11 and 1.4.3),
// computed from Tailwind's palette; and what a step is called.
//   node --test tests/unit/ui-step-lanes.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { LANE_TONES, beatLabel, laneTone, stepsPerBeat } from '../../src/js/ui/kinds/step-lanes.js';

const colors = createRequire(import.meta.url)('tailwindcss/colors');

const hexOf = (cls) => {
  const [, name, shade] = /^(?:dark:)?(?:bg|fill|stroke|text)-([a-z]+)-(\d+)$/.exec(cls);
  return colors[name][shade];
};
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const themed = (cls, dark) => hexOf(cls.split(' ').find((c) => c.startsWith('dark:') === dark));

test('each tone is told from its ground in both themes', () => {
  assert.ok(Math.abs(contrast('#ffffff', '#000000') - 21) < 1e-9);
  const CARD = { false: '#ffffff', true: colors.gray[800] };
  const CELLS = { false: [colors.gray[50], colors.gray[100]], true: [colors.gray[700],
    colors.gray[800]] };
  for (const t of LANE_TONES) {
    for (const dark of [false, true]) {
      for (const part of ['cell', 'fill', 'stroke']) {
        for (const ground of [CARD[dark], ...CELLS[dark]]) {
          const c = contrast(themed(t[part], dark), ground);
          assert.ok(c >= 3, `${t.name} ${part} ${dark ? 'dark' : 'light'}: ${c.toFixed(2)}`);
        }
      }
      const c = contrast(themed(t.text, dark), CARD[dark]);
      assert.ok(c >= 4.5, `${t.name} text ${dark ? 'dark' : 'light'}: ${c.toFixed(2)}`);
    }
    assert.equal(themed(t.cell, false), themed(t.fill, false), 'one colour in every view');
    assert.equal(themed(t.cell, true), themed(t.stroke, true));
  }
  assert.equal(new Set(LANE_TONES.map((t) => t.cell)).size, LANE_TONES.length);
  assert.equal(laneTone(9), LANE_TONES[1]);
});

test('a step that starts a beat is called bar.beat', () => {
  const at = { stepBeats: 0.25, beatsPerBar: 4 };
  assert.deepEqual([0, 4, 15, 16, 28].map((s) => beatLabel(s, at)), ['1.1', '1.2', null, '2.1',
    '2.4']);
  assert.equal(beatLabel(6, { stepBeats: 0.5, beatsPerBar: 3 }), '2.1');
  assert.equal(stepsPerBeat(0.375), null);
  assert.equal(beatLabel(3, { stepBeats: 0.375, beatsPerBar: 4 }), null);
});
