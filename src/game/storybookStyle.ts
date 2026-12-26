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
    // Night technique: colours come closer together after dark, so the
    // grade desaturates at night instead of merely easing off.
    saturation: 0.88 + day * 0.32, // 0.88 night -> 1.20 day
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

/**
 * Background fells (mountains pass): Lake District-style layered green
 * ridges, not grey alpine domes. Near fells are saturated greens with
 * warm brown-grey rock only on steep crag faces; the far ridge layer is
 * pre-hazed blue-purple for aerial perspective. No fine noise texture:
 * colour comes from large flat-shaded vertex-colour facets.
 */
export interface FellPalette {
  /** Lower slopes. */
  low: string;
  /** Mid slopes. */
  mid: string;
  /** High fell tops (olive, never grey outside winter/downtown). */
  high: string;
  /** Sunlit patch colour mixed in by large-scale patch noise. */
  sunlit: string;
  /** Warm rock for steep crag faces only. */
  rock: string;
  rockLight: string;
  /** Far ridge layer, hazed toward blue-purple. */
  farLow: string;
  farHigh: string;
}

export const FELL_PALETTES: Record<string, FellPalette> = {
  dales: {
    low: '#5da843', mid: '#4c9438', high: '#6d8f3f', sunlit: '#93c94e',
    rock: '#7a6a58', rockLight: '#9a8a74', farLow: '#6f86b8', farHigh: '#8a7fb8',
  },
  highland: {
    low: '#57963e', mid: '#478a38', high: '#71823e', sunlit: '#8fbf4a',
    rock: '#776552', rockLight: '#99876c', farLow: '#677fb4', farHigh: '#8578b4',
  },
  coastal: {
    low: '#63a848', mid: '#52963e', high: '#7d9a52', sunlit: '#9ccb58',
    rock: '#8f8a76', rockLight: '#b0aa94', farLow: '#7190bc', farHigh: '#8b84b8',
  },
  autumn: {
    low: '#7d9440', mid: '#8a7a34', high: '#96683a', sunlit: '#c29a42',
    rock: '#77624e', rockLight: '#97826a', farLow: '#7d7fae', farHigh: '#9380aa',
  },
  procedural: {
    low: '#5da843', mid: '#4c9438', high: '#6d8f3f', sunlit: '#93c94e',
    rock: '#7a6a58', rockLight: '#9a8a74', farLow: '#6f86b8', farHigh: '#8a7fb8',
  },
  winter: {
    low: '#c3d9ec', mid: '#dceaf7', high: '#f1f7fe', sunlit: '#ffffff',
    rock: '#5a6672', rockLight: '#8492a0', farLow: '#8fa8cc', farHigh: '#a8b4d4',
  },
  downtown: {
    low: '#6a7a72', mid: '#5f6f6a', high: '#77827c', sunlit: '#8a968c',
    rock: '#6e6a62', rockLight: '#8c8880', farLow: '#707a9c', farHigh: '#8488a8',
  },
};

export function fellPaletteFor(routeId: string): FellPalette {
  const key = routeId === 'highland_night' ? 'highland' : routeId;
  return FELL_PALETTES[key] ?? FELL_PALETTES.dales;
}

export const FELL_TUNING = {
  /** Slope metric (1 - normal.y) where crag rock starts to appear. */
  rockSlopeStart: 0.16,
  /** Slope metric where a face is fully rock. */
  rockSlopeFull: 0.32,
  /** Maximum rock blend; even crags keep a hint of fell colour. */
  rockMax: 0.85,
  /** Mid ridge height relative to the near ring (overlap silhouettes). */
  midRidgeHeightScale: 1.14,
  /** Far ridge height relative to the near ring. */
  farRidgeHeightScale: 1.4,
  /** Angular phase shift so far peaks sit in near saddles. */
  farRidgePhase: 0.42,
} as const;

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/**
 * Rock weight for a fell vertex: driven by steepness, not altitude.
 * High gentle tops stay green; only craggy faces (plus rare high patch
 * outcrops) turn to warm rock.
 */
export function computeFellRockWeight(
  slope: number,
  heightFrac: number,
  patch: number
): number {
  const steep = smoothstep01(
    (slope - FELL_TUNING.rockSlopeStart) /
      (FELL_TUNING.rockSlopeFull - FELL_TUNING.rockSlopeStart)
  );
  const outcrop =
    smoothstep01((heightFrac - 0.72) / 0.28) *
    smoothstep01((patch - 0.78) / 0.22) *
    0.45;
  return Math.min(FELL_TUNING.rockMax, Math.max(steep, outcrop) * FELL_TUNING.rockMax);
}

/** Large-scale patch noise (0..1) for sunlit/olive colour patches. */
export function fellPatchNoise(ang: number, rt: number): number {
  const n =
    Math.sin(ang * 9.0 + rt * 4.0) * 0.4 +
    Math.sin(ang * 17.0 - rt * 7.0 + 1.7) * 0.35 +
    Math.sin(ang * 5.0 - rt * 2.0 + 4.1) * 0.25;
  return Math.max(0, Math.min(1, n * 0.5 + 0.5));
}

/**
 * Ridgeline factor (0..1) around the ring: several peak frequencies with
 * real saddles between them, instead of one smooth dome wave.
 */
export function fellRidgeFactor(ang: number): number {
  const peak = (freq: number, phase: number, power: number) =>
    Math.pow(Math.sin(ang * freq + phase) * 0.5 + 0.5, power);
  const ridged = 1 - Math.abs(Math.sin(ang * 8.0 + 0.9));
  const f =
    0.34 * peak(3, 0.7, 1.6) +
    0.28 * peak(5, 1.15, 2.4) +
    0.2 * peak(9, -1.3, 2.0) +
    0.18 * Math.pow(ridged, 1.5);
  return Math.max(0, Math.min(1, f));
}

/**
 * Painterly art techniques (Mike's reference cards, Dec 2026), mapped
 * one-to-one onto shader/grade strengths. Each knob names the technique
 * it implements so the look can be tuned against the cards directly.
 */
export const ART_TECHNIQUES = {
  /** "Sunlight: shift lit greens towards yellow" (six greens: sunlit). */
  sunlitYellowShift: 0.55,
  /** "Open shade: let blue sky colour the shadows" (six greens: open shade). */
  shadeBlueShift: 0.5,
  /** Six greens: deep shade is darker and a little greyer (desaturated). */
  deepShadeGrey: 0.45,
  /** Six greens: backlit leaves are yellower and more vivid. */
  backlitGlow: 0.6,
  /** "Distance: mix far hills towards the sky colour" (aerial perspective). */
  distanceSkyMix: 0.38,
  /** "Night: bring different colours closer together" (palette compression). */
  nightCompression: 0.1375,
  /** "Water: reflect the bank as well as the sky" (green shore reflection). */
  bankReflection: 0.7,
} as const;

export interface ArtRgb {
  r: number;
  g: number;
  b: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

/** How green-dominant a colour is (0 for orange/snow/rock, 1 for pure green). */
export function greenDominance(c: ArtRgb): number {
  return clamp01((c.g - Math.max(c.r, c.b)) * 3.2);
}

/**
 * Six-greens lighting for one colour: `lit` is 1 on the sun side, 0 in
 * shade. Sunlit greens move towards yellow and lighten; open shade moves
 * towards blue; deep shade greys off. Non-greens (autumn orange, snow,
 * rock) pass through almost untouched via greenDominance.
 */
export function applySixGreens(c: ArtRgb, lit: number, daylight = 1): ArtRgb {
  const w = greenDominance(c) * clamp01(daylight);
  if (w <= 0.001) return { ...c };
  const l = clamp01(lit);
  const sun = l * ART_TECHNIQUES.sunlitYellowShift * w;
  const shade = (1 - l) * ART_TECHNIQUES.shadeBlueShift * w;
  const deep = (1 - l) * (1 - l) * ART_TECHNIQUES.deepShadeGrey * w;
  let r = c.r * (1 + sun * 0.55) * (1 - shade * 0.28);
  let g = c.g * (1 + sun * 0.16) * (1 - shade * 0.06);
  let b = c.b * (1 - sun * 0.6) * (1 + shade * 0.55);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  r += (lum - r) * deep * 0.6;
  g += (lum - g) * deep * 0.6;
  b += (lum - b) * deep * 0.6;
  return { r, g, b };
}

/** Night palette-compression amount from daylight (0 day, 1 deep night). */
export function computeNightCompression(daylightFactor: number): number {
  const day = clamp01(Number.isFinite(daylightFactor) ? daylightFactor : 1);
  const t = clamp01((0.42 - day) / 0.42);
  return t * t * (3 - 2 * t);
}

/**
 * Night technique: pull a colour towards a common deep blue, keeping its
 * luminance so shapes stay readable. Warm bright colours (headlight pool,
 * lamps, lit windows) resist compression so they keep their contrast.
 */
export function compressNightColour(c: ArtRgb, amount: number): ArtRgb {
  const a = clamp01(amount) * ART_TECHNIQUES.nightCompression;
  if (a <= 0.001) return { ...c };
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const warmMask = clamp01((c.r - c.b) * 2.4) * clamp01(lum * 2.2);
  const k = a * (1 - warmMask * 0.8);
  const night: ArtRgb = {
    r: 0.05 + lum * 0.35,
    g: 0.09 + lum * 0.5,
    b: 0.2 + lum * 0.85,
  };
  return {
    r: c.r + (night.r - c.r) * k,
    g: c.g + (night.g - c.g) * k,
    b: c.b + (night.b - c.b) * k,
  };
}

/**
 * Water technique: fraction of the reflection that should be green bank
 * rather than sky. Strong near shore/tree lines and in ripple streaks,
 * weak in open water where the sky reflection takes over; grazing view
 * angles (fresnel) strengthen whichever reflection is present.
 */
export function computeBankReflectionMix(
  shoreProximity: number,
  fresnel: number,
  streak: number
): number {
  const shore = clamp01(shoreProximity);
  const s = clamp01(streak);
  const base = shore * (0.55 + 0.45 * s);
  return clamp01(base * ART_TECHNIQUES.bankReflection * (0.45 + 0.55 * clamp01(fresnel)));
}

/**
 * Coastal landmarks (Keiss Castle + Duncansby Stacks pass): weathered
 * Caithness flagstone — horizontal strata bands of dark brown, grey-brown,
 * olive and rust, green grass caps, and grey-brown castle stone with moss.
 * No brick/block texture anywhere: colour is flat-shaded vertex facets.
 */
export const COASTAL_LANDMARK_STYLE = {
  /** Strata band colours, cycled by height (dark -> rust -> olive -> grey). */
  strata: ['#4a3b2e', '#6e5138', '#7d6a4a', '#5c5a3e', '#8a5a3c', '#66584a'],
  /** Dark wet rock at/below the waterline. */
  wetBand: '#2e2a26',
  /** Grass cap on stack tops/shelves and the castle promontory. */
  grassCap: '#5f9c3e',
  grassCapLight: '#83b84e',
  /** Weathered castle stone variation (grey-brown, never brick red). */
  castleStone: ['#7b7264', '#8a8071', '#6d6455', '#948a78'],
  castleMoss: '#5d7a3c',
  castleInterior: '#23211e',
  /** Height of one sedimentary strata band, metres. */
  strataBandHeight: 2.4,
  /** Foam ring opacity (subtle, irregular — not a white disc). */
  foamOpacity: 0.42,
} as const;

export type SeaStackVariant = 'spire' | 'broad' | 'shard';

/**
 * Radius profile (fraction of base radius) up a sea stack. Deliberately
 * not a cone: broad base, a ledge/shoulder part-way up, then taper.
 * 'spire' = tall pointed Duncansby stack, 'broad' = blunt shouldered
 * stack, 'shard' = leaning splinter.
 */
const SEA_STACK_PROFILES: Record<SeaStackVariant, Array<[number, number]>> = {
  spire: [
    [0, 1], [0.16, 0.94], [0.36, 0.79], [0.5, 0.84], [0.66, 0.6],
    [0.82, 0.36], [0.94, 0.17], [1, 0.04],
  ],
  broad: [
    [0, 1], [0.2, 0.97], [0.4, 0.88], [0.56, 0.92], [0.72, 0.74],
    [0.88, 0.54], [1, 0.36],
  ],
  shard: [
    [0, 1], [0.24, 0.81], [0.44, 0.86], [0.63, 0.56], [0.81, 0.39],
    [1, 0.07],
  ],
};

export function seaStackProfile(t: number, variant: SeaStackVariant): number {
  const pts = SEA_STACK_PROFILES[variant];
  const x = clamp01(t);
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const f = smoothstep01((x - x0) / Math.max(1e-6, x1 - x0));
      return y0 + (y1 - y0) * f;
    }
  }
  return pts[pts.length - 1][1];
}

/**
 * Which strata band a height falls in. Deterministic in height + seed so
 * bands line up horizontally across a stack (and cliff) like real
 * sedimentary layers, with the seed shifting the sequence per landmark.
 */
export function coastalStrataBandIndex(heightM: number, seed: number): number {
  const band = Math.floor(heightM / COASTAL_LANDMARK_STYLE.strataBandHeight + seed);
  const n = COASTAL_LANDMARK_STYLE.strata.length;
  return ((band % n) + n) % n;
}

export function coastalStrataColour(heightM: number, seed: number): string {
  return COASTAL_LANDMARK_STYLE.strata[coastalStrataBandIndex(heightM, seed)];
}

/**
 * Cliff faces (cliff-face pass): Malham Cove-style limestone for the
 * Dales — pale grey blocky beds, vertical joints, benches with grass,
 * scree at the base — with red-brown strata on Coastal and warm crag
 * rock on Highland. Bedding is irregular: band thickness and contrast
 * vary per band (hash of band index), never metronome stripes.
 */
export interface CliffPalette {
  /** Main face tones, cycled by bedding band. */
  beds: string[];
  /** Dark vertical joint / crack colour. */
  joint: string;
  /** Weathering stain tint. */
  stain: string;
  /** Scree / talus at the cliff foot. */
  scree: string;
  /** Grass on ledges, benches and the top lip. */
  ledgeGrass: string;
  ledgeGrassLight: string;
  /** Wet band at coastal waterline (unused inland). */
  wet: string;
}

export const CLIFF_PALETTES: Record<string, CliffPalette> = {
  dales: {
    beds: ['#b8b4a8', '#a9a79c', '#c2beb2', '#9d9c92', '#b0aa9c', '#a3a094'],
    joint: '#5c5a52', stain: '#8a7f6a', scree: '#a49c8c',
    ledgeGrass: '#5d9c3e', ledgeGrassLight: '#84ba4e', wet: '#4c4a44',
  },
  coastal: {
    beds: ['#7a5a40', '#8a6547', '#6b4e38', '#94704e', '#75543c', '#83603f'],
    joint: '#453325', stain: '#5d4630', scree: '#8d7a63',
    ledgeGrass: '#5f9c3e', ledgeGrassLight: '#83b84e', wet: '#33291f',
  },
  highland: {
    beds: ['#8a7a64', '#7a6a56', '#96856c', '#6f6050', '#857257', '#7d6c58'],
    joint: '#4c4234', stain: '#6a5a44', scree: '#93836c',
    ledgeGrass: '#57963e', ledgeGrassLight: '#7fb84a', wet: '#40382c',
  },
  autumn: {
    beds: ['#8f7c62', '#7e6c54', '#9c8a6c', '#75634e', '#8a7558', '#7d6a52'],
    joint: '#4e4232', stain: '#6d5a40', scree: '#97856a',
    ledgeGrass: '#7d9440', ledgeGrassLight: '#a3b84e', wet: '#42382a',
  },
  procedural: {
    beds: ['#b0aa9c', '#a29e92', '#bab4a6', '#989488', '#a8a294', '#9c988c'],
    joint: '#58564e', stain: '#867c68', scree: '#a09888',
    ledgeGrass: '#5d9c3e', ledgeGrassLight: '#84ba4e', wet: '#4a4842',
  },
  winter: {
    beds: ['#9aa0a4', '#8b9296', '#a6abae', '#828a8e', '#949a9c', '#8a9092'],
    joint: '#4e5458', stain: '#6d7478', scree: '#a8adb0',
    ledgeGrass: '#dfe6ea', ledgeGrassLight: '#f2f6f8', wet: '#3c4246',
  },
  downtown: {
    beds: ['#a8a294', '#989488', '#b2ac9e', '#8f8b80', '#a29c8e', '#969184'],
    joint: '#55534c', stain: '#7d7462', scree: '#9c9484',
    ledgeGrass: '#5d9c3e', ledgeGrassLight: '#84ba4e', wet: '#48463f',
  },
};

export function cliffPaletteFor(routeId: string): CliffPalette {
  const key = routeId === 'highland_night' ? 'highland' : routeId;
  return CLIFF_PALETTES[key] ?? CLIFF_PALETTES.dales;
}

export const CLIFF_TUNING = {
  /** Mean bedding band thickness, metres (actual varies 0.55x–1.7x). */
  bedThicknessM: 3.1,
  /** How strongly vertical joints darken the face (0..1). */
  jointStrength: 0.55,
  /** Grass takeover on benches/ledges (0..1). */
  ledgeGrassStrength: 0.85,
  /** Scree blend strength at the cliff foot (0..1). */
  screeStrength: 0.8,
  /** Buttress dressing counts by quality (merged, one draw call). */
  buttressCount: { high: 240, medium: 150, low: 70 },
  /** Minimum distance from road centreline for dressing, metres. */
  roadClearanceM: 15,
} as const;

function cliffHash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Irregular bedding: cumulative band boundaries with per-band thickness
 * 0.55x–1.7x the mean, so beds are never evenly spaced stripes.
 * Returns band index and fraction through the band for a height.
 */
export function cliffBedAt(heightM: number): { band: number; frac: number; thickness: number } {
  const mean = CLIFF_TUNING.bedThicknessM;
  let band = Math.floor(heightM / mean);
  let start = 0;
  const boundary = (b: number): number => {
    let y = 0;
    if (b >= 0) {
      for (let i = 0; i < b; i++) y += mean * (0.55 + cliffHash(i) * 1.15);
    } else {
      for (let i = -1; i >= b; i--) y -= mean * (0.55 + cliffHash(i) * 1.15);
    }
    return y;
  };
  start = boundary(band);
  let thickness = mean * (0.55 + cliffHash(band) * 1.15);
  while (heightM < start) {
    band -= 1;
    thickness = mean * (0.55 + cliffHash(band) * 1.15);
    start -= thickness;
  }
  while (heightM >= start + thickness) {
    start += thickness;
    band += 1;
    thickness = mean * (0.55 + cliffHash(band) * 1.15);
  }
  return { band, frac: (heightM - start) / thickness, thickness };
}

export function cliffBedColour(routeId: string, heightM: number, seed = 0): string {
  const pal = cliffPaletteFor(routeId);
  const { band } = cliffBedAt(heightM + seed * 7.3);
  const n = pal.beds.length;
  return pal.beds[((band % n) + n) % n];
}

/**
 * How much of a face reads as grass-covered bench/ledge vs bare rock,
 * from surface normal Y (1 = flat) and patch noise 0..1. Flat benches
 * grass over; sheer faces stay rock; gully noise lets grass streak down.
 */
export function cliffLedgeGrassWeight(normalY: number, patchNoise: number): number {
  const bench = smoothstep01((normalY - 0.45) / 0.4);
  const gully = smoothstep01((patchNoise - 0.62) / 0.3) * smoothstep01((normalY - 0.15) / 0.35);
  return clamp01(Math.max(bench, gully * 0.8)) * CLIFF_TUNING.ledgeGrassStrength;
}


