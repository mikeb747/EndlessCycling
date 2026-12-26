import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTUMN_ACCENT_COLOURS,
  AUTUMN_ACCENT_TREE_FRACTION,
  computeStorybookGrade,
  foliageVertexJitter,
  storybookCanvasFilter,
} from './storybookStyle';

test('storybook grade is strongest in daylight and eases off at night', () => {
  const day = computeStorybookGrade(1);
  const night = computeStorybookGrade(0);
  assert.ok(day.saturation > night.saturation);
  assert.ok(day.saturation <= 1.25, 'day saturation stays tasteful');
  assert.equal(night.warmth, 0, 'no warm sepia at night');
  assert.ok(day.warmth > 0);
});

test('storybook grade clamps out-of-range daylight', () => {
  assert.deepEqual(computeStorybookGrade(5), computeStorybookGrade(1));
  assert.deepEqual(computeStorybookGrade(-2), computeStorybookGrade(0));
  assert.deepEqual(computeStorybookGrade(Number.NaN), computeStorybookGrade(1));
});

test('canvas filter string is valid CSS with all four functions', () => {
  const f = storybookCanvasFilter(1);
  for (const fn of ['saturate(', 'contrast(', 'brightness(', 'sepia(']) {
    assert.ok(f.includes(fn), `missing ${fn}`);
  }
});

test('foliage jitter is deterministic and bounded', () => {
  const a = foliageVertexJitter(1.2, 3.4, -0.7, 2.7);
  assert.equal(a, foliageVertexJitter(1.2, 3.4, -0.7, 2.7));
  for (let i = 0; i < 200; i++) {
    const j = foliageVertexJitter(i * 0.37, i * -0.11, i * 0.53, 1.1);
    assert.ok(j >= 0.9 && j <= 1.1, `jitter out of range: ${j}`);
  }
});

test('autumn accents are a minority palette', () => {
  assert.ok(AUTUMN_ACCENT_TREE_FRACTION > 0 && AUTUMN_ACCENT_TREE_FRACTION < 0.25);
  assert.ok(AUTUMN_ACCENT_COLOURS.length >= 3);
});
