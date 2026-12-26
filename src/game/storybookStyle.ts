/**
 * Storybook / low-poly art direction (graphics pass, Dec 2026).
 *
 * Inspiration: soft rounded stylised 3D countryside (saturated greens, warm
 * key light, puffy clouds, dry-stone walls and gates) blended with low-poly
 * landscape art (flat-shaded faceted terrain and mountains, vertex-colour
 * variation, blob/conifer trees, aerial-perspective fog, golden warmth).
 *
 * Everything tunable for that look lives here so the palette can be nudged
 * in one place instead of hunting through engine/flora/sky code.
 */

export interface StorybookGrade {
  /** CSS saturate() multiplier applied to the WebGL canvas. */
  saturation: number;
  /** CSS contrast() multiplier; kept gentle so shadows stay soft. */
  contrast: number;
  /** CSS brightness() multiplier. */
  brightness: number;
  /** CSS sepia() amount (0..1) used as a cheap warm split-tone. */
  warmth: number;
}

/**
 * Grade strength by daylight. Full storybook saturation in daylight,
 * easing off at night so moonlit scenes do not turn neon, and slightly
 * reduced in heavy weather is handled by the caller via daylightFactor.
 */
export function computeStorybookGrade(daylightFactor: number): StorybookGrade {
  const day = Math.max(0, Math.min(1, Number.isFinite(daylightFactor) ? daylightFactor : 1));
  return {
    saturation: 1.04 + day * 0.16, // 1.04 night -> 1.20 day
    contrast: 1.01 + day * 0.03, // 1.01 -> 1.04
    brightness: 1.0 + day * 0.02,
    warmth: day * 0.06, // warm key light feel in daylight only
  };
}

export function storybookCanvasFilter(daylightFactor: number): string {
  const g = computeStorybookGrade(daylightFactor);
  return (
    `saturate(${g.saturation.toFixed(3)}) ` +
    `contrast(${g.contrast.toFixed(3)}) ` +
    `brightness(${g.brightness.toFixed(3)}) ` +
    `sepia(${g.warmth.toFixed(3)})`
  );
}

/** Canopy geometry resolution: lower = chunkier facets, fewer triangles. */
export const STORYBOOK_CANOPY_SEGMENTS = {
  high: { width: 9, height: 7 },
  medium: { width: 8, height: 6 },
} as const;

/** Fraction of broadleaf trees that get a warm autumn accent tint. */
export const AUTUMN_ACCENT_TREE_FRACTION = 0.12;

/** Warm accent colours mixed into a minority of canopies (inspiration palette). */
export const AUTUMN_ACCENT_COLOURS = ['#d97b2f', '#e39a35', '#c85a2e', '#e8b13c'] as const;

/**
 * Deterministic per-vertex colour jitter for faceted foliage: breaks the
 * smooth gradient into storybook patches without textures. Returns a
 * multiplier around 1.0.
 */
export function foliageVertexJitter(x: number, y: number, z: number, seed: number): number {
  const n =
    Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 17.17) * 43758.5453;
  const frac = n - Math.floor(n);
  return 0.9 + frac * 0.2; // 0.90 .. 1.10
}
