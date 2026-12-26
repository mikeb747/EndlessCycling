import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTUMN_ACCENT_COLOURS,
  AUTUMN_ACCENT_TREE_FRACTION,
  computeFellRockWeight,
  computeStorybookGrade,
  fellPaletteFor,
  fellPatchNoise,
  fellRidgeFactor,
  foliageVertexJitter,
  storybookCanvasFilter,
  applySixGreens,
  greenDominance,
  computeNightCompression,
  compressNightColour,
  computeBankReflectionMix,
  COASTAL_LANDMARK_STYLE,
  coastalStrataBandIndex,
  coastalStrataColour,
  seaStackProfile,
  cliffBedAt,
  cliffBedColour,
  cliffLedgeGrassWeight,
  cliffPaletteFor,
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

test('fell rock appears on steep crags, not on high gentle tops', () => {
  assert.equal(computeFellRockWeight(0.02, 1, 0.5), 0, 'gentle summit stays green');
  assert.ok(computeFellRockWeight(0.4, 0.3, 0.5) > 0.7, 'steep face is mostly rock');
  assert.ok(computeFellRockWeight(0.4, 1, 1) <= 0.85, 'rock blend is capped');
});

test('fell palettes are green near, blue-purple far (except winter snow)', () => {
  for (const route of ['dales', 'highland', 'highland_night', 'coastal', 'procedural']) {
    const p = fellPaletteFor(route);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(p.mid.slice(i, i + 2), 16));
    assert.ok(g > r && g > b, `${route} mid slopes should be green-dominant`);
    const [fr, , fb] = [1, 3, 5].map((i) => parseInt(p.farHigh.slice(i, i + 2), 16));
    assert.ok(fb >= fr, `${route} far ridge should haze blue-purple`);
  }
  assert.equal(fellPaletteFor('highland_night'), fellPaletteFor('highland'));
  assert.equal(fellPaletteFor('unknown-route'), fellPaletteFor('dales'));
});

test('fell ridgeline has peaks and saddles, patch noise is bounded', () => {
  let min = 1;
  let max = 0;
  for (let i = 0; i < 720; i++) {
    const ang = (i / 720) * Math.PI * 2;
    const f = fellRidgeFactor(ang);
    min = Math.min(min, f);
    max = Math.max(max, f);
    const patch = fellPatchNoise(ang, 0.5);
    assert.ok(patch >= 0 && patch <= 1);
  }
  assert.ok(max > 0.7, 'ridge has real peaks');
  assert.ok(min < 0.15, 'ridge has real saddles, not a uniform dome');
});

test('six greens: sunlit shifts yellow, shade shifts blue, non-greens untouched', () => {
  const leaf = { r: 0.2, g: 0.55, b: 0.15 };
  const sunlit = applySixGreens(leaf, 1);
  assert.ok(sunlit.r > leaf.r, 'sunlit green moves towards yellow (more red)');
  assert.ok(sunlit.b < leaf.b, 'sunlit green loses blue');
  const shade = applySixGreens(leaf, 0);
  assert.ok(shade.b > leaf.b, 'open shade moves towards blue sky');
  assert.ok(shade.b / shade.r > leaf.b / leaf.r, 'shade hue moves blue relative to red');
  const autumn = { r: 0.85, g: 0.45, b: 0.15 };
  assert.equal(greenDominance(autumn), 0);
  assert.deepEqual(applySixGreens(autumn, 1), autumn, 'autumn orange untouched');
  const snow = { r: 0.9, g: 0.94, b: 0.98 };
  assert.deepEqual(applySixGreens(snow, 0), snow, 'snow untouched');
  assert.deepEqual(applySixGreens(leaf, 1, 0), leaf, 'no shift at night');
});

test('night compression brings colours together, warm light resists', () => {
  assert.equal(computeNightCompression(1), 0);
  assert.equal(computeNightCompression(0), 1);
  assert.ok(computeNightCompression(0.2) > 0.3 && computeNightCompression(0.2) < 0.9);
  const green = compressNightColour({ r: 0.2, g: 0.6, b: 0.15 }, 1);
  const red = compressNightColour({ r: 0.7, g: 0.15, b: 0.12 }, 1);
  const dist = Math.hypot(green.r - red.r, green.g - red.g, green.b - red.b);
  const rawDist = Math.hypot(0.2 - 0.7, 0.6 - 0.15, 0.15 - 0.12);
  assert.ok(dist < rawDist * 0.94, 'different colours move closer together');
  assert.ok(green.b > 0.15, 'compressed towards blue');
  const lamp = compressNightColour({ r: 1.0, g: 0.75, b: 0.4 }, 1);
  assert.ok(lamp.r > 0.9, 'warm bright headlight/lamp pool resists compression');
  assert.deepEqual(
    compressNightColour({ r: 0.2, g: 0.6, b: 0.15 }, 0),
    { r: 0.2, g: 0.6, b: 0.15 },
    'daytime colours unchanged'
  );
});

test('water reflects the bank near shore, sky in open water', () => {
  const shore = computeBankReflectionMix(1, 0.8, 0.8);
  const open = computeBankReflectionMix(0, 0.8, 0.8);
  assert.ok(shore > 0.4, 'bank reflection strong at the shore');
  assert.equal(open, 0, 'open water reflects sky only');
  assert.ok(
    computeBankReflectionMix(1, 1, 0.5) > computeBankReflectionMix(1, 0, 0.5),
    'grazing angles strengthen the reflection'
  );
  assert.ok(computeBankReflectionMix(5, 5, 5) <= 1, 'clamped');
});

test('sea stack profiles are ledged towers, not cones', () => {
  for (const variant of ['spire', 'broad', 'shard'] as const) {
    assert.equal(seaStackProfile(0, variant), 1, 'full base radius');
    assert.ok(seaStackProfile(0.4, variant) > 0.7, `${variant} stays broad low down`);
    assert.ok(seaStackProfile(1, variant) < seaStackProfile(0.4, variant));
    let hasLedge = false;
    for (let t = 0.3; t < 0.75; t += 0.02) {
      if (seaStackProfile(t + 0.04, variant) > seaStackProfile(t, variant) + 0.01) {
        hasLedge = true;
      }
    }
    assert.ok(hasLedge, `${variant} has a shoulder ledge`);
  }
  assert.ok(seaStackProfile(1, 'spire') < 0.1, 'spire comes to a point');
  assert.ok(seaStackProfile(1, 'broad') > 0.25, 'broad stack keeps a blunt grassy top');
});

test('coastal strata bands are horizontal, deterministic and cycle the palette', () => {
  const bandH = COASTAL_LANDMARK_STYLE.strataBandHeight;
  assert.equal(
    coastalStrataColour(3, 1.3),
    coastalStrataColour(3 + bandH * 0.4, 1.3),
    'same band across a layer'
  );
  assert.notEqual(
    coastalStrataBandIndex(3, 1.3),
    coastalStrataBandIndex(3 + bandH, 1.3),
    'next layer up is a different band'
  );
  assert.equal(
    coastalStrataBandIndex(5, 2),
    coastalStrataBandIndex(5 + bandH * COASTAL_LANDMARK_STYLE.strata.length, 2),
    'palette cycles'
  );
  assert.ok(COASTAL_LANDMARK_STYLE.strata.length >= 5);
});

test('cliff bedding is irregular, not metronome stripes', () => {
  const thicknesses = new Set<string>();
  for (let y = -20; y < 90; y += 1.3) {
    const { frac, thickness } = cliffBedAt(y);
    assert.ok(frac >= 0 && frac < 1, `frac in range at y=${y}`);
    assert.ok(thickness > 1.2 && thickness < 6, `thickness sane: ${thickness}`);
    thicknesses.add(thickness.toFixed(2));
  }
  assert.ok(thicknesses.size > 8, `varied bed thicknesses, got ${thicknesses.size}`);
});

test('cliff palettes differ per biome: limestone dales, strata coastal', () => {
  assert.notEqual(cliffBedColour('dales', 20), cliffBedColour('coastal', 20));
  assert.equal(cliffPaletteFor('nowhere').beds, cliffPaletteFor('dales').beds);
  assert.equal(cliffPaletteFor('highland_night'), cliffPaletteFor('highland'));
  for (const route of ['dales', 'coastal', 'highland', 'winter']) {
    assert.equal(cliffPaletteFor(route).beds.length, 6);
  }
});

test('ledge grass covers benches, not sheer faces', () => {
  assert.ok(cliffLedgeGrassWeight(0.95, 0.2) > 0.6, 'flat bench grasses over');
  assert.equal(cliffLedgeGrassWeight(0.05, 0.2), 0, 'sheer face stays rock');
  assert.ok(cliffLedgeGrassWeight(0.4, 0.95) > 0.2, 'gully streaks grass down');
});
