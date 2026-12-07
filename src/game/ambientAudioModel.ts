import type { RouteId, WeatherMode } from './types';

export interface AmbientTreeAnchor {
  x: number;
  y: number;
  z: number;
  scale: number;
  isWoodland: boolean;
}

export interface SpatialListenerPose {
  x: number;
  y: number;
  z: number;
  forwardX: number;
  forwardY: number;
  forwardZ: number;
  upX: number;
  upY: number;
  upZ: number;
}

export type BirdSpecies = 'robin' | 'blackbird' | 'skylark' | 'wren' | 'owl';

export interface AmbientProfileInput {
  /** Hour of day in [0, 24) */
  timeOfDay: number;
  weather: WeatherMode;
  /** Atmosphere wind strength in [0, 1] */
  windStrength: number;
  /** Atmosphere rain intensity in [0, 1] */
  rainIntensity: number;
  /** Atmosphere daylight factor in [0, 1] */
  daylightFactor: number;
  /** Nearby foliage density around listener in [0, 1] */
  foliageDensity: number;
  /** Optional player forward speed in m/s (defaults to 0) */
  speedMs?: number;
  /** Optional active route/biome id for seasonal soundscape adaptation */
  routeId?: RouteId;
}

export interface AmbientSoundscapeProfile {
  /** Overall bird vocalization activity in [0, 1] */
  birdActivity: number;
  /** Expected bird phrase trigger rate in phrases per second */
  birdChirpRateHz: number;
  /** Gain scalar for spatial bird calls in [0, 1] */
  birdGain: number;
  /** Relative selection weights for each countryside bird archetype */
  birdSpeciesWeights: Record<BirdSpecies, number>;
  /** Overall insect ambience activity (cicadas/bees by day, crickets at dusk/night) in [0, 1] */
  insectActivity: number;
  /** Master gain scalar for insect layer in [0, 1] */
  insectGain: number;
  /** Warm daytime cicada/meadow insect bed mix in [0, 1] */
  dayInsectMix: number;
  /** Evening & nocturnal cricket chirp mix in [0, 1] */
  nightInsectMix: number;
  /** Expected trigger rate for spatialized insect bursts (crickets / passing bees) in Hz */
  insectChirpRateHz: number;
  /** Overall wind leaf-rustling intensity in [0, 1] */
  windRustleIntensity: number;
  /** Gain scalar for spatial canopy wind-rustle emitters */
  windRustleGain: number;
  /** Bandpass filter center frequency (Hz) for leaf rustle timbre */
  windRustleFilterHz: number;
  /** Bandpass filter resonance Q */
  windRustleQ: number;
  /** Low-mid valley wind swell bed gain */
  windValleySwellGain: number;
  /** Organic gust oscillation rate (Hz) */
  windGustRateHz: number;
  /** Organic gust modulation depth in [0, 1] */
  windGustDepth: number;
  /** Player-speed aerodynamic ear-wind rush gain */
  speedWindGain: number;
  /** Player-speed ear-wind filter cutoff frequency (Hz) */
  speedWindFilterHz: number;
  /** Speed-driven ambient ducking factor for delicate birds & insects (1.0 at rest -> ~0.42 at sprint) */
  speedAmbientDuck: number;
  /** Subtle looping woodland birdsong ambient bed gain (adjusts dynamically with player speed) */
  ambientLoopBirdGain: number;
  /** Subtle looping tree-leaf wind-rustling ambient bed gain (adjusts dynamically with player speed) */
  ambientLoopTreeWindGain: number;
  /** Local tree canopy density factor in [0, 1] */
  localFoliageDensity: number;
}

export interface SpatialCanopySelection {
  /** Three spatially distributed canopy anchors (left, right, ahead/ambient) */
  canopies: [AmbientTreeAnchor, AmbientTreeAnchor, AmbientTreeAnchor];
  /** Normalized proximity-weighted foliage density around the listener in [0, 1] */
  foliageDensity: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth circular Gaussian bump on a 24-hour clock */
function circularHourPeak(hour: number, centerHour: number, sigmaHours: number): number {
  let diff = Math.abs(hour - centerHour);
  if (diff > 12) diff = 24 - diff;
  return Math.exp(-0.5 * (diff / sigmaHours) * (diff / sigmaHours));
}

/**
 * Computes biological time-of-day bird vocalization factor in [0, 1]:
 * - Dawn chorus (05:15–08:15): strongest vibrant singing peak (~0.95–1.0)
 * - Daytime (08:30–16:00): steady pleasant pastoral birdsong (~0.52–0.65)
 * - Golden-hour dusk chorus (16:30–19:30): warm secondary peak (~0.72–0.84)
 * - Night (20:30–04:30): very quiet nocturnal ambience (~0.04–0.08)
 */
export function computeTimeOfDayBirdFactor(rawTimeOfDay: number): number {
  const hour = ((rawTimeOfDay % 24) + 24) % 24;

  const dawnChorus = circularHourPeak(hour, 6.25, 1.45) * 0.98;
  const middaySong = circularHourPeak(hour, 12.2, 3.6) * 0.56;
  const duskChorus = circularHourPeak(hour, 17.85, 1.35) * 0.78;
  const nocturnalBaseline = 0.055;

  const combined = Math.max(dawnChorus, middaySong, duskChorus);
  // Subtle blend so shoulder transitions between dawn -> day -> dusk stay silky smooth
  const blended = clamp(
    combined + dawnChorus * middaySong * 0.14 + duskChorus * middaySong * 0.12,
    nocturnalBaseline,
    1.0
  );
  return blended;
}

/**
 * Computes diurnal valley thermal wind multiplier:
 * Calmer in deep night & pre-dawn (~0.80–0.86), gently stronger during warm
 * afternoon thermals (~1.08–1.15), softening at twilight.
 */
export function computeTimeOfDayWindFactor(rawTimeOfDay: number): number {
  const hour = ((rawTimeOfDay % 24) + 24) % 24;
  const afternoonThermal = circularHourPeak(hour, 14.8, 4.2);
  const preDawnCalm = circularHourPeak(hour, 4.5, 3.2);
  return clamp(0.92 + afternoonThermal * 0.22 - preDawnCalm * 0.16, 0.74, 1.16);
}

/**
 * Computes biological time-of-day insect activity splits:
 * - Warm daytime cicadas & meadow pollinators peak between 11:00 and 16:30.
 * - Dusk & nocturnal crickets rise around 18:30 and sing steadily through calm nights.
 */
export function computeTimeOfDayInsectFactor(rawTimeOfDay: number): {
  dayFactor: number;
  nightFactor: number;
} {
  const hour = ((rawTimeOfDay % 24) + 24) % 24;
  const dayFactor = clamp(circularHourPeak(hour, 13.8, 2.75), 0, 1);
  const nightPeakA = circularHourPeak(hour, 22.8, 3.6);
  const nightPeakB = circularHourPeak(hour, 1.8, 2.8) * 0.88;
  const duskWarmth = circularHourPeak(hour, 19.2, 1.7) * 0.72;
  const nightFactor = clamp(Math.max(nightPeakA, nightPeakB, duskWarmth), 0, 1);
  return { dayFactor, nightFactor };
}

const WEATHER_BIRD_MULTIPLIER: Record<WeatherMode, number> = {
  sunny: 1.05,
  clear: 1.0,
  cloudy: 0.76,
  fog: 0.42,
  rain: 0.18,
  storm: 0.015,
};

const WEATHER_INSECT_DAY_MULTIPLIER: Record<WeatherMode, number> = {
  sunny: 1.38,
  clear: 0.95,
  cloudy: 0.46,
  fog: 0.14,
  rain: 0.02,
  storm: 0.0,
};

const WEATHER_INSECT_NIGHT_MULTIPLIER: Record<WeatherMode, number> = {
  sunny: 1.08,
  clear: 1.0,
  cloudy: 0.72,
  fog: 0.34,
  rain: 0.06,
  storm: 0.0,
};

const WEATHER_WIND_BASE: Record<WeatherMode, number> = {
  fog: 0.14,
  sunny: 0.22,
  clear: 0.30,
  cloudy: 0.52,
  rain: 0.74,
  storm: 0.98,
};

export function computeAmbientSoundscapeProfile(
  input: AmbientProfileInput
): AmbientSoundscapeProfile {
  const hour = ((input.timeOfDay % 24) + 24) % 24;
  const foliageDensity = clamp(input.foliageDensity, 0, 1);
  const windStrength = clamp(input.windStrength, 0, 1);
  const rainIntensity = clamp(input.rainIntensity, 0, 1);
  const daylight = clamp(input.daylightFactor, 0, 1);

  // 1. Bird Activity & Species Mix
  const todBird = computeTimeOfDayBirdFactor(hour);
  const weatherBird = WEATHER_BIRD_MULTIPLIER[input.weather];
  // Dense groves & hedgerows support richer bird activity than bare fells
  const habitatBoost = lerp(0.76, 1.18, foliageDensity);
  const birdActivity = clamp(todBird * weatherBird * habitatBoost, 0, 1);

  // Expected chirp phrases per second (up to ~0.78 phrases/sec at peak clear dawn in woodland)
  const birdChirpRateHz =
    birdActivity < 0.025 ? 0 : 0.045 + Math.pow(birdActivity, 1.15) * 0.74;

  // Gain gently attenuated in fog/rain/night so distant or sheltered calls sit naturally in mix
  const weatherBirdClarity =
    input.weather === 'sunny' || input.weather === 'clear'
      ? 1.0
      : input.weather === 'cloudy'
        ? 0.9
        : input.weather === 'fog'
          ? 0.68
          : input.weather === 'rain'
            ? 0.52
            : 0.25;
  const birdGain = clamp((0.18 + birdActivity * 0.82) * weatherBirdClarity, 0, 1);

  const isNocturnal = daylight < 0.18;
  const dawnWeight = circularHourPeak(hour, 6.2, 1.9);
  const duskWeight = circularHourPeak(hour, 18.0, 1.8);
  const middayWeight = circularHourPeak(hour, 12.5, 3.8);

  const owlWeight =
    isNocturnal && input.weather !== 'storm' && input.weather !== 'rain'
      ? lerp(0.92, 0.15, daylight / 0.18)
      : 0;
  const songbirdScale = isNocturnal ? lerp(0.06, 0.75, daylight / 0.18) : 1.0;

  const birdSpeciesWeights: Record<BirdSpecies, number> = {
    robin: songbirdScale * (0.32 + dawnWeight * 0.35 + duskWeight * 0.2),
    blackbird: songbirdScale * (0.26 + dawnWeight * 0.3 + duskWeight * 0.42),
    skylark:
      songbirdScale *
      (0.14 + middayWeight * 0.42) *
      (input.weather === 'sunny' || input.weather === 'clear' || input.weather === 'cloudy' ? 1.0 : 0.25),
    wren: songbirdScale * (0.2 + foliageDensity * 0.28 + dawnWeight * 0.18),
    owl: owlWeight,
  };

  // 2. Wind Rustling Intensity & Spectral Character
  const todWindFactor = computeTimeOfDayWindFactor(hour);
  const weatherWindBase = WEATHER_WIND_BASE[input.weather];
  // Blend explicit weather base with atmosphere windStrength so every weather preset is distinct
  const rawWind = clamp(
    (weatherWindBase * 0.65 + windStrength * 0.35) * todWindFactor,
    0.08,
    1.0
  );
  // Trees rustle more prominently when cycling near dense oak canopies & woodlands
  const canopyPresence = lerp(0.58, 1.12, foliageDensity);
  const windRustleIntensity = clamp(rawWind * canopyPresence, 0.06, 1.0);

  // Leaf shimmer bandpass shifts brighter and wider in brisk/stormy wind, hushed & velvety in fog/calm
  const windRustleFilterHz = lerp(740, 2150, Math.pow(rawWind, 0.85)) + rainIntensity * 180;
  const windRustleQ = lerp(1.55, 0.75, rawWind);

  // Canopy gain & valley swell gain
  const windRustleGain = clamp(0.035 + Math.pow(windRustleIntensity, 1.18) * 0.27, 0.02, 0.34);
  const windValleySwellGain = clamp(
    0.015 + Math.pow(rawWind, 1.45) * 0.18 * lerp(1.08, 0.85, foliageDensity),
    0.01,
    0.22
  );

  const windGustRateHz = lerp(0.11, 0.42, rawWind);
  const windGustDepth = lerp(0.24, 0.62, rawWind);

  // 3. Dynamic Insect Chorus (hot-day cicadas/bees + warm evening/night crickets)
  const { dayFactor: todDayInsects, nightFactor: todNightInsects } =
    computeTimeOfDayInsectFactor(hour);
  const meadowWarmth = lerp(0.84, 1.14, foliageDensity);
  const dayInsectMix = clamp(
    todDayInsects * WEATHER_INSECT_DAY_MULTIPLIER[input.weather] * meadowWarmth,
    0,
    1
  );
  const nightInsectMix = clamp(
    todNightInsects * WEATHER_INSECT_NIGHT_MULTIPLIER[input.weather] * meadowWarmth,
    0,
    1
  );
  const insectActivity = clamp(Math.max(dayInsectMix, nightInsectMix), 0, 1);
  const insectGain = clamp(
    (dayInsectMix * 0.78 + nightInsectMix * 0.88) * (1 - rainIntensity * 0.9),
    0,
    1
  );
  const insectChirpRateHz =
    insectActivity < 0.04
      ? 0
      : 0.08 + nightInsectMix * 0.62 + dayInsectMix * 0.32;

  // 4. Player-Speed Modulation (aerodynamic ear-wind rush + natural background ducking)
  const absSpeedMs = Math.max(0, Math.abs(input.speedMs ?? 0));
  const speedFrac = clamp(absSpeedMs / 19.5, 0, 1.15);
  const speedCurve = Math.pow(Math.min(1, speedFrac), 1.35);

  const speedWindGain = clamp(
    speedCurve * (0.24 + rawWind * 0.09),
    0,
    0.38
  );
  const speedWindFilterHz = lerp(420, 1950, Math.min(1, speedCurve * 0.88 + rawWind * 0.22));
  // As cycling speed builds, wind rushes past the rider's ears and gently masks distant birds/insects
  const speedAmbientDuck = clamp(1.0 - speedCurve * 0.56, 0.42, 1.0);

  // Subtle looping ambient beds whose volume dynamically adjusts with player speed:
  // - Looping woodland birdsong is gently present at low/cruising speeds and softens as speed climbs
  // - Looping wind-rustling-through-trees bed swells smoothly as the rider moves faster past foliage
  const ambientLoopBirdGain = clamp(
    birdActivity * weatherBirdClarity * (0.042 + 0.036 * foliageDensity) * speedAmbientDuck,
    0,
    0.09
  );
  const speedRustleBoost = 1.0 + speedCurve * 0.95;
  const ambientLoopTreeWindGain = clamp(
    (0.022 + Math.pow(windRustleIntensity, 1.05) * 0.068) * speedRustleBoost * lerp(0.72, 1.18, foliageDensity),
    0.012,
    0.16
  );

  if (input.routeId === 'winter') {
    // Snow-blanketed alpine valley: silent summer insects, hushed winter canopy, crisp alpine breeze
    return {
      birdActivity: 0,
      birdChirpRateHz: 0,
      birdGain: 0,
      birdSpeciesWeights,
      insectActivity: 0,
      insectGain: 0,
      dayInsectMix: 0,
      nightInsectMix: 0,
      insectChirpRateHz: 0,
      windRustleIntensity,
      windRustleGain: clamp(windRustleGain * 0.85, 0.02, 0.3),
      windRustleFilterHz: clamp(windRustleFilterHz * 0.88, 520, 1950),
      windRustleQ: clamp(windRustleQ * 1.08, 0.72, 1.85),
      windValleySwellGain: clamp(windValleySwellGain * 1.18, 0.02, 0.26),
      windGustRateHz,
      windGustDepth: clamp(windGustDepth * 1.08, 0.24, 0.7),
      speedWindGain,
      speedWindFilterHz,
      speedAmbientDuck,
      ambientLoopBirdGain: 0,
      ambientLoopTreeWindGain: clamp(ambientLoopTreeWindGain * 0.88, 0.012, 0.14),
      localFoliageDensity: foliageDensity,
    };
  }

  return {
    birdActivity,
    birdChirpRateHz,
    birdGain,
    birdSpeciesWeights,
    insectActivity,
    insectGain,
    dayInsectMix,
    nightInsectMix,
    insectChirpRateHz,
    windRustleIntensity,
    windRustleGain,
    windRustleFilterHz,
    windRustleQ,
    windValleySwellGain,
    windGustRateHz,
    windGustDepth,
    speedWindGain,
    speedWindFilterHz,
    speedAmbientDuck,
    ambientLoopBirdGain,
    ambientLoopTreeWindGain,
    localFoliageDensity: foliageDensity,
  };
}

/**
 * Smooth multi-harmonic organic gust envelope centered around 1.0.
 * Passing distinct `phaseOffset` per spatial canopy sweeps wind gusts across the lane!
 */
export function computeGustEnvelope(
  elapsedSeconds: number,
  gustRateHz: number,
  gustDepth: number,
  phaseOffset: number
): number {
  const w = elapsedSeconds * gustRateHz * Math.PI * 2 + phaseOffset;
  const primary = Math.sin(w);
  const secondary = Math.sin(w * 1.63 + 1.17) * 0.52;
  const ripple = Math.sin(w * 2.89 - 0.64) * 0.24;
  const normalized = (primary + secondary + ripple) / 1.76; // roughly [-1, 1]
  return clamp(1.0 + normalized * gustDepth, 0.28, 1.65);
}

/**
 * Selects 3 spatially distributed tree canopy anchors around the listener
 * (left flank, right flank, and forward/nearby canopy) so wind rustling
 * genuinely wraps around the rider in 3D space as they pass trees.
 */
export function selectSpatialWindCanopies(
  listener: SpatialListenerPose,
  anchors: readonly AmbientTreeAnchor[]
): SpatialCanopySelection {
  // Compute horizontal right vector from listener forward & up: right = forward x up
  const rxRaw = listener.forwardY * listener.upZ - listener.forwardZ * listener.upY;
  const rzRaw = listener.forwardX * listener.upY - listener.forwardY * listener.upX;
  const rLen = Math.hypot(rxRaw, rzRaw) || 1;
  const rightX = rxRaw / rLen;
  const rightZ = rzRaw / rLen;

  const fxLen = Math.hypot(listener.forwardX, listener.forwardZ) || 1;
  const fwdX = listener.forwardX / fxLen;
  const fwdZ = listener.forwardZ / fxLen;

  const fallbackLeft: AmbientTreeAnchor = {
    x: listener.x - rightX * 18,
    y: listener.y + 4.5,
    z: listener.z - rightZ * 18,
    scale: 1,
    isWoodland: false,
  };
  const fallbackRight: AmbientTreeAnchor = {
    x: listener.x + rightX * 18,
    y: listener.y + 4.5,
    z: listener.z + rightZ * 18,
    scale: 1,
    isWoodland: false,
  };
  const fallbackAhead: AmbientTreeAnchor = {
    x: listener.x + fwdX * 22,
    y: listener.y + 5.0,
    z: listener.z + fwdZ * 22,
    scale: 1,
    isWoodland: false,
  };

  if (anchors.length === 0) {
    return {
      canopies: [fallbackLeft, fallbackRight, fallbackAhead],
      foliageDensity: 0.35,
    };
  }

  let bestLeft: AmbientTreeAnchor | null = null;
  let bestLeftDistSq = Infinity;
  let bestRight: AmbientTreeAnchor | null = null;
  let bestRightDistSq = Infinity;
  let bestAhead: AmbientTreeAnchor | null = null;
  let bestAheadScore = Infinity;

  let densityAccum = 0;

  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const dx = a.x - listener.x;
    const dy = a.y - listener.y;
    const dz = a.z - listener.z;
    const distSq = dx * dx + dy * dy + dz * dz;

    // Accumulate nearby canopy density within 58m
    if (distSq < 58 * 58) {
      const dist = Math.sqrt(distSq);
      const proximity = 1 - dist / 58;
      densityAccum += proximity * proximity * (a.isWoodland ? 1.45 : 1.0) * (0.7 + a.scale * 0.3);
    }

    if (distSq > 110 * 110) continue;

    const lateralDot = dx * rightX + dz * rightZ;
    const forwardDot = dx * fwdX + dz * fwdZ;

    if (lateralDot < 0) {
      if (distSq < bestLeftDistSq) {
        bestLeftDistSq = distSq;
        bestLeft = a;
      }
    } else if (distSq < bestRightDistSq) {
      bestRightDistSq = distSq;
      bestRight = a;
    }

    // Prefer a distinct tree slightly ahead of the rider for forward spatial continuity
    const aheadPenalty = forwardDot > 4 ? 0.72 : 1.35;
    const aheadScore = distSq * aheadPenalty;
    if (aheadScore < bestAheadScore && a !== bestLeft && a !== bestRight) {
      bestAheadScore = aheadScore;
      bestAhead = a;
    }
  }

  const foliageDensity = clamp(densityAccum / 5.5, 0, 1);

  return {
    canopies: [
      bestLeft ?? fallbackLeft,
      bestRight ?? fallbackRight,
      bestAhead ?? bestLeft ?? bestRight ?? fallbackAhead,
    ],
    foliageDensity,
  };
}

/**
 * Picks a real 3D tree canopy anchor for an individual spatial bird phrase,
 * favoring canopies within 9m–75m of the listener (especially ahead/flanking).
 */
export function pickSpatialBirdAnchor(
  listener: SpatialListenerPose,
  anchors: readonly AmbientTreeAnchor[],
  random01A: number,
  random01B: number
): AmbientTreeAnchor {
  const candidates: Array<{ anchor: AmbientTreeAnchor; weight: number }> = [];
  let totalWeight = 0;

  const fxLen = Math.hypot(listener.forwardX, listener.forwardZ) || 1;
  const fwdX = listener.forwardX / fxLen;
  const fwdZ = listener.forwardZ / fxLen;

  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const dx = a.x - listener.x;
    const dy = a.y - listener.y;
    const dz = a.z - listener.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 7 || dist > 78) continue;

    const forwardAlignment = (dx * fwdX + dz * fwdZ) / (dist || 1);
    const distWeight = 1 - Math.abs(dist - 24) / 62;
    const dirWeight = forwardAlignment > -0.25 ? 1.35 : 0.7;
    const woodlandWeight = a.isWoodland ? 1.35 : 1.0;
    const weight = Math.max(0.08, distWeight * dirWeight * woodlandWeight);

    candidates.push({ anchor: a, weight });
    totalWeight += weight;
  }

  if (candidates.length > 0 && totalWeight > 0) {
    let pick = clamp(random01A, 0, 0.9999) * totalWeight;
    for (let i = 0; i < candidates.length; i++) {
      pick -= candidates[i].weight;
      if (pick <= 0) {
        return candidates[i].anchor;
      }
    }
    return candidates[candidates.length - 1].anchor;
  }

  // Fallback virtual treetop around listener if far from mapped trees
  const angle = clamp(random01A, 0, 1) * Math.PI * 2;
  const radius = 14 + clamp(random01B, 0, 1) * 28;
  return {
    x: listener.x + Math.cos(angle) * radius,
    y: listener.y + 5.5 + clamp(random01B, 0, 1) * 4.5,
    z: listener.z + Math.sin(angle) * radius,
    scale: 1,
    isWoodland: false,
  };
}

export function pickWeightedBirdSpecies(
  weights: Record<BirdSpecies, number>,
  random01: number
): BirdSpecies {
  const speciesList: BirdSpecies[] = ['robin', 'blackbird', 'skylark', 'wren', 'owl'];
  let total = 0;
  for (let i = 0; i < speciesList.length; i++) {
    total += Math.max(0, weights[speciesList[i]]);
  }
  if (total <= 0) return 'robin';

  let cursor = clamp(random01, 0, 0.9999) * total;
  for (let i = 0; i < speciesList.length; i++) {
    const sp = speciesList[i];
    cursor -= Math.max(0, weights[sp]);
    if (cursor <= 0) return sp;
  }
  return 'robin';
}
