import type { AtmosphereState, RgbColor, WeatherMode } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(a: RgbColor, b: RgbColor, t: number): RgbColor {
  return {
    r: lerp(a.r, b.r, t),
    g: lerp(a.g, b.g, t),
    b: lerp(a.b, b.b, t),
  };
}

interface TimeKeyframe {
  hour: number;
  zenith: RgbColor;
  mid: RgbColor;
  horizon: RgbColor;
  sunColor: RgbColor;
  sunIntensity: number;
  hemiSky: RgbColor;
  hemiGround: RgbColor;
  hemiIntensity: number;
  cloudTop: RgbColor;
  cloudBottom: RgbColor;
  fogBase: RgbColor;
  exposure: number;
}

// Tuned directly against the attached reference art: vivid cerulean daylight sky,
// warm sunlit meadow glow, crisp cumulus clouds, golden-hour sunset, deep tranquil night.
const KEYFRAMES: TimeKeyframe[] = [
  {
    hour: 0, // Midnight
    zenith: { r: 0.03, g: 0.05, b: 0.13 },
    mid: { r: 0.06, g: 0.10, b: 0.21 },
    horizon: { r: 0.11, g: 0.16, b: 0.28 },
    sunColor: { r: 0.52, g: 0.65, b: 0.92 },
    sunIntensity: 0.18,
    hemiSky: { r: 0.16, g: 0.24, b: 0.44 },
    hemiGround: { r: 0.06, g: 0.09, b: 0.08 },
    hemiIntensity: 0.42,
    cloudTop: { r: 0.20, g: 0.26, b: 0.38 },
    cloudBottom: { r: 0.09, g: 0.12, b: 0.20 },
    fogBase: { r: 0.09, g: 0.14, b: 0.24 },
    exposure: 0.92,
  },
  {
    hour: 5.5, // Pre-dawn (warm soft orange morning glow)
    zenith: { r: 0.14, g: 0.22, b: 0.44 },
    mid: { r: 0.42, g: 0.44, b: 0.62 },
    horizon: { r: 0.97, g: 0.66, b: 0.40 },
    sunColor: { r: 1.0, g: 0.68, b: 0.36 },
    sunIntensity: 0.95,
    hemiSky: { r: 0.76, g: 0.62, b: 0.64 },
    hemiGround: { r: 0.26, g: 0.25, b: 0.16 },
    hemiIntensity: 0.68,
    cloudTop: { r: 1.0, g: 0.80, b: 0.62 },
    cloudBottom: { r: 0.56, g: 0.46, b: 0.54 },
    fogBase: { r: 0.90, g: 0.69, b: 0.52 },
    exposure: 1.03,
  },
  {
    hour: 7.5, // Fresh Morning (crisp morning sky with slight warm orange light cast)
    zenith: { r: 0.17, g: 0.55, b: 0.91 },
    mid: { r: 0.48, g: 0.76, b: 0.94 },
    horizon: { r: 0.96, g: 0.82, b: 0.66 },
    sunColor: { r: 1.0, g: 0.80, b: 0.54 },
    sunIntensity: 1.95,
    hemiSky: { r: 0.84, g: 0.79, b: 0.76 },
    hemiGround: { r: 0.38, g: 0.45, b: 0.20 },
    hemiIntensity: 0.90,
    cloudTop: { r: 1.0, g: 0.91, b: 0.80 },
    cloudBottom: { r: 0.78, g: 0.76, b: 0.82 },
    fogBase: { r: 0.92, g: 0.81, b: 0.70 },
    exposure: 1.08,
  },
  {
    hour: 10.0, // Late Morning transition into bright clear day
    zenith: { r: 0.13, g: 0.56, b: 0.94 },
    mid: { r: 0.39, g: 0.78, b: 0.98 },
    horizon: { r: 0.80, g: 0.91, b: 0.97 },
    sunColor: { r: 1.0, g: 0.93, b: 0.81 },
    sunIntensity: 2.5,
    hemiSky: { r: 0.60, g: 0.84, b: 0.99 },
    hemiGround: { r: 0.35, g: 0.48, b: 0.22 },
    hemiIntensity: 0.80,
    cloudTop: { r: 1.0, g: 0.98, b: 0.95 },
    cloudBottom: { r: 0.74, g: 0.82, b: 0.94 },
    fogBase: { r: 0.76, g: 0.89, b: 0.97 },
    exposure: 1.11,
  },
  {
    hour: 12.5, // Bright Stylized Midday (matches reference images!)
    zenith: { r: 0.12, g: 0.56, b: 0.95 },
    mid: { r: 0.36, g: 0.78, b: 0.99 },
    horizon: { r: 0.76, g: 0.92, b: 0.99 },
    sunColor: { r: 1.0, g: 0.96, b: 0.86 },
    sunIntensity: 2.75,
    hemiSky: { r: 0.56, g: 0.84, b: 1.0 },
    hemiGround: { r: 0.34, g: 0.48, b: 0.22 },
    hemiIntensity: 0.76,
    cloudTop: { r: 1.0, g: 0.99, b: 0.97 },
    cloudBottom: { r: 0.74, g: 0.82, b: 0.95 },
    fogBase: { r: 0.73, g: 0.89, b: 0.98 },
    exposure: 1.12,
  },
  {
    hour: 17.4, // Dusk / Evening Golden-Pink Light Cast
    zenith: { r: 0.20, g: 0.36, b: 0.74 },
    mid: { r: 0.62, g: 0.54, b: 0.76 },
    horizon: { r: 0.98, g: 0.68, b: 0.72 },
    sunColor: { r: 1.0, g: 0.71, b: 0.63 },
    sunIntensity: 1.9,
    hemiSky: { r: 0.90, g: 0.68, b: 0.77 },
    hemiGround: { r: 0.34, g: 0.28, b: 0.22 },
    hemiIntensity: 0.84,
    cloudTop: { r: 1.0, g: 0.78, b: 0.81 },
    cloudBottom: { r: 0.54, g: 0.40, b: 0.55 },
    fogBase: { r: 0.91, g: 0.68, b: 0.74 },
    exposure: 1.05,
  },
  {
    hour: 19.6, // Twilight Dusk (soft rose-pink twilight fade)
    zenith: { r: 0.09, g: 0.11, b: 0.29 },
    mid: { r: 0.28, g: 0.21, b: 0.41 },
    horizon: { r: 0.79, g: 0.44, b: 0.57 },
    sunColor: { r: 0.98, g: 0.54, b: 0.61 },
    sunIntensity: 0.5,
    hemiSky: { r: 0.46, g: 0.33, b: 0.52 },
    hemiGround: { r: 0.13, g: 0.12, b: 0.14 },
    hemiIntensity: 0.52,
    cloudTop: { r: 0.72, g: 0.48, b: 0.59 },
    cloudBottom: { r: 0.25, g: 0.19, b: 0.34 },
    fogBase: { r: 0.48, g: 0.34, b: 0.47 },
    exposure: 0.96,
  },
  {
    hour: 24, // Wrap to Midnight
    zenith: { r: 0.03, g: 0.05, b: 0.13 },
    mid: { r: 0.06, g: 0.10, b: 0.21 },
    horizon: { r: 0.11, g: 0.16, b: 0.28 },
    sunColor: { r: 0.52, g: 0.65, b: 0.92 },
    sunIntensity: 0.18,
    hemiSky: { r: 0.16, g: 0.24, b: 0.44 },
    hemiGround: { r: 0.06, g: 0.09, b: 0.08 },
    hemiIntensity: 0.42,
    cloudTop: { r: 0.20, g: 0.26, b: 0.38 },
    cloudBottom: { r: 0.09, g: 0.12, b: 0.20 },
    fogBase: { r: 0.09, g: 0.14, b: 0.24 },
    exposure: 0.92,
  },
];

export function formatTimeOfDay(hour: number): string {
  const wrapped = ((hour % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getTimeLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 8) return 'Dawn';
  if (h >= 8 && h < 16.5) return 'Day';
  if (h >= 16.5 && h < 20) return 'Dusk';
  return 'Night';
}

export function computeAtmosphere(
  rawTimeOfDay: number,
  weather: WeatherMode,
  lightningFlash = 0
): AtmosphereState {
  const hour = ((rawTimeOfDay % 24) + 24) % 24;

  // Find surrounding keyframes
  let k0 = KEYFRAMES[0];
  let k1 = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (hour >= KEYFRAMES[i].hour && hour <= KEYFRAMES[i + 1].hour) {
      k0 = KEYFRAMES[i];
      k1 = KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, k1.hour - k0.hour);
  const t = clamp((hour - k0.hour) / span, 0, 1);

  let skyZenith = lerpColor(k0.zenith, k1.zenith, t);
  let skyMid = lerpColor(k0.mid, k1.mid, t);
  let skyHorizon = lerpColor(k0.horizon, k1.horizon, t);
  let sunColor = lerpColor(k0.sunColor, k1.sunColor, t);
  let sunIntensity = lerp(k0.sunIntensity, k1.sunIntensity, t);
  let hemiSkyColor = lerpColor(k0.hemiSky, k1.hemiSky, t);
  let hemiGroundColor = lerpColor(k0.hemiGround, k1.hemiGround, t);
  let hemiIntensity = lerp(k0.hemiIntensity, k1.hemiIntensity, t);
  let cloudColorTop = lerpColor(k0.cloudTop, k1.cloudTop, t);
  let cloudColorBottom = lerpColor(k0.cloudBottom, k1.cloudBottom, t);
  let fogColor = lerpColor(k0.fogBase, k1.fogBase, t);
  let exposure = lerp(k0.exposure, k1.exposure, t);

  // Sun orbital angle: rises at 6:00, zenith at 12:00, sets at 18:00
  const sunAngle = ((hour - 6) / 24) * Math.PI * 2;
  const sunElev = Math.sin(sunAngle);
  const sunHoriz = Math.cos(sunAngle);
  // English latitude (~53°N) sun arc so even midday casts sculpted diagonal shadows across the valley lane
  const sunDirRaw = { x: sunHoriz * 0.92 + 0.34, y: sunElev * 0.78, z: -0.62 };
  const sLen = Math.hypot(sunDirRaw.x, sunDirRaw.y, sunDirRaw.z) || 1;
  const sunDirection = {
    x: sunDirRaw.x / sLen,
    y: sunDirRaw.y / sLen,
    z: sunDirRaw.z / sLen,
  };

  const moonDirection = {
    x: -sunDirection.x,
    y: Math.max(0.15, -sunDirection.y),
    z: -sunDirection.z,
  };

  const daylightFactor = clamp((sunElev + 0.12) / 0.65, 0, 1);
  const starOpacityBase = clamp((-sunElev - 0.04) / 0.32, 0, 1);

  // Weather modifiers
  let fogDensity = 0.00056; // Lighter distant haze on Clear so valley & hills stay crisp
  let cloudCoverage = 0.252; // 30% of Cloudy's 0.84 cloud coverage
  let rainIntensity = 0;
  let windStrength = 0.24;
  let roadWetness = 0;
  let overcastBlend = 0;
  let sunMultiplier = 1;

  if (weather === 'sunny') {
    fogDensity = 0.00050;
    cloudCoverage = 0; // Completely cloudless sky
    windStrength = 0.16;
    sunMultiplier = 1.18;
    exposure += 0.055 * daylightFactor;

    // Richer, deeper Mediterranean cobalt/azure blue sky + hot golden summer sunlight
    const sunnyBoost = 0.42 + daylightFactor * 0.58;
    skyZenith = lerpColor(skyZenith, { r: 0.012, g: 0.21, b: 0.90 }, 0.72 * sunnyBoost);
    skyMid = lerpColor(skyMid, { r: 0.06, g: 0.44, b: 0.99 }, 0.68 * sunnyBoost);
    skyHorizon = lerpColor(skyHorizon, { r: 0.42, g: 0.73, b: 1.0 }, 0.48 * daylightFactor);
    fogColor = lerpColor(fogColor, { r: 0.46, g: 0.74, b: 1.0 }, 0.44 * daylightFactor);
    hemiSkyColor = lerpColor(hemiSkyColor, { r: 0.34, g: 0.68, b: 1.0 }, 0.38 * daylightFactor);

    // Hot summer solar brilliance & sun-baked meadow bounce
    sunColor = lerpColor(sunColor, { r: 1.0, g: 0.94, b: 0.74 }, 0.48 * daylightFactor);
    hemiGroundColor = lerpColor(hemiGroundColor, { r: 0.48, g: 0.50, b: 0.22 }, 0.36 * daylightFactor);
  } else if (weather === 'cloudy') {
    fogDensity = 0.0016;
    cloudCoverage = 0.84;
    windStrength = 0.42;
    overcastBlend = 0.34;
    sunMultiplier = 0.72;
  } else if (weather === 'rain') {
    fogDensity = 0.0038;
    cloudCoverage = 0.94;
    rainIntensity = 0.72;
    windStrength = 0.66;
    roadWetness = 0.88;
    overcastBlend = 0.65;
    sunMultiplier = 0.42;
  } else if (weather === 'fog') {
    fogDensity = 0.0135;
    cloudCoverage = 0.68;
    windStrength = 0.16;
    roadWetness = 0.25;
    overcastBlend = 0.58;
    sunMultiplier = 0.48;
  } else if (weather === 'storm') {
    fogDensity = 0.0062;
    cloudCoverage = 1.0;
    rainIntensity = 1.0;
    windStrength = 1.0;
    roadWetness = 1.0;
    overcastBlend = 0.82;
    sunMultiplier = 0.28;
  }

  // Blend overcast / misty palette scaled by daylight so night storms stay moody dark
  const overcastGrey: RgbColor = {
    r: lerp(0.08, weather === 'fog' ? 0.78 : 0.44, daylightFactor),
    g: lerp(0.10, weather === 'fog' ? 0.82 : 0.49, daylightFactor),
    b: lerp(0.16, weather === 'fog' ? 0.86 : 0.56, daylightFactor),
  };

  if (overcastBlend > 0) {
    skyZenith = lerpColor(skyZenith, overcastGrey, overcastBlend);
    skyMid = lerpColor(skyMid, overcastGrey, overcastBlend * 0.95);
    skyHorizon = lerpColor(skyHorizon, overcastGrey, overcastBlend * 0.9);
    fogColor = lerpColor(fogColor, overcastGrey, overcastBlend);
    cloudColorTop = lerpColor(
      cloudColorTop,
      {
        r: overcastGrey.r * 1.06,
        g: overcastGrey.g * 1.06,
        b: overcastGrey.b * 1.08,
      },
      overcastBlend * 0.85
    );
    cloudColorBottom = lerpColor(
      cloudColorBottom,
      {
        r: overcastGrey.r * 0.66,
        g: overcastGrey.g * 0.7,
        b: overcastGrey.b * 0.76,
      },
      overcastBlend * 0.85
    );
    hemiSkyColor = lerpColor(hemiSkyColor, overcastGrey, overcastBlend * 0.75);
  }

  sunIntensity *= sunMultiplier;
  hemiIntensity *= lerp(1, 0.82, overcastBlend);

  // Lightning flash boost during storm
  const flash = clamp(lightningFlash, 0, 1);
  if (flash > 0.01) {
    const boltColor = { r: 0.86, g: 0.92, b: 1.0 };
    skyZenith = lerpColor(skyZenith, boltColor, flash * 0.55);
    skyHorizon = lerpColor(skyHorizon, boltColor, flash * 0.45);
    fogColor = lerpColor(fogColor, boltColor, flash * 0.35);
    sunIntensity += flash * 2.4;
    hemiIntensity += flash * 1.1;
  }

  const sunDiskOpacity =
    clamp((sunElev + 0.02) / 0.16, 0, 1) * (1 - overcastBlend * 0.92);
  const moonDiskOpacity =
    clamp((-sunElev + 0.02) / 0.2, 0, 1) * (1 - overcastBlend * 0.8);
  const starOpacity =
    weather === 'rain' || weather === 'storm' || weather === 'fog'
      ? 0
      : starOpacityBase * (1 - overcastBlend * 0.95);
  const moonIntensity = clamp((-sunElev + 0.05) / 0.35, 0, 1) * 0.48 * (1 - overcastBlend * 0.5);

  // Auto-light turns on at dusk/night, fog, or heavy rain/storm
  const autoLight =
    daylightFactor < 0.36 || weather === 'fog' || weather === 'storm' || weather === 'rain';

  return {
    skyZenith,
    skyMid,
    skyHorizon,
    fogColor,
    fogDensity,
    sunDirection,
    sunColor,
    sunIntensity,
    sunDiskOpacity,
    moonDirection,
    moonIntensity,
    moonDiskOpacity,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
    cloudColorTop,
    cloudColorBottom,
    cloudCoverage,
    starOpacity,
    rainIntensity,
    windStrength,
    roadWetness,
    autoLight,
    daylightFactor,
    exposure,
  };
}
