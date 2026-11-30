import * as THREE from 'three';
import type { AtmosphereState, WeatherMode } from './types';

export interface SkyCloudLayerParams {
  /** Continuous UV drift speed across the sky dome (units/sec) */
  driftSpeed: number;
  /** Subtle-to-rich shader cloud veil opacity in [0, 1] */
  layerOpacity: number;
  /** Storm turbulence / underside contrast factor in [0, 1] */
  stormIntensity: number;
}

/**
 * Pure weather-driven parameters for the procedural sky-dome cloud layers.
 * Keeps clear/fog drift subtle and slow while accelerating noticeably during storms.
 */
export function computeSkyCloudLayerParams(
  weather: WeatherMode | undefined,
  windStrength: number,
  cloudCoverage: number
): SkyCloudLayerParams {
  const clampedWind = Math.max(0, Math.min(1, windStrength));
  const clampedCov = Math.max(0, Math.min(1, cloudCoverage));

  if (weather === 'storm') {
    return {
      driftSpeed: 0.068 + clampedWind * 0.012,
      layerOpacity: 0.86,
      stormIntensity: 1.0,
    };
  }
  if (weather === 'rain') {
    return {
      driftSpeed: 0.025 + clampedWind * 0.008,
      layerOpacity: 0.68,
      stormIntensity: 0.35,
    };
  }
  if (weather === 'cloudy') {
    return {
      driftSpeed: 0.0145 + clampedWind * 0.005,
      layerOpacity: 0.56,
      stormIntensity: 0.12,
    };
  }
  if (weather === 'fog') {
    return {
      driftSpeed: 0.0045 + clampedWind * 0.003,
      layerOpacity: 0.34,
      stormIntensity: 0.0,
    };
  }
  if (weather === 'sunny' || clampedCov <= 0.005) {
    return {
      driftSpeed: 0.006,
      layerOpacity: 0.0,
      stormIntensity: 0.0,
    };
  }
  if (weather === 'clear') {
    return {
      driftSpeed: 0.0075 + clampedWind * 0.003,
      layerOpacity: 0.168, // 30% of Cloudy's 0.56 sky cloud veil opacity
      stormIntensity: 0.0,
    };
  }

  // Fallback inference when explicit weather preset is omitted
  const stormInfer = clampedWind >= 0.9 ? 1.0 : Math.max(0, (clampedWind - 0.55) * 1.4);
  return {
    driftSpeed: 0.006 + Math.pow(clampedWind, 1.85) * 0.068,
    layerOpacity: 0.28 + clampedCov * 0.52,
    stormIntensity: Math.min(1, stormInfer),
  };
}

/**
 * Returns true between 20:00 and 03:00 (inclusive, wrapping cleanly across midnight)
 * when shooting stars appear in the night sky.
 */
export function isShootingStarWindow(rawTimeOfDay: number): boolean {
  const hour = ((rawTimeOfDay % 24) + 24) % 24;
  return hour >= 20.0 || hour <= 3.0;
}

/**
 * Returns a unique 30-minute slot index for each half-hour mark between 20:00 and 03:00
 * (40 = 20:00, 41 = 20:30, ..., 47 = 23:30, 0 = 00:00, ..., 6 = 03:00), or null outside the window.
 */
export function getShootingStarHalfHourSlot(rawTimeOfDay: number): number | null {
  if (!isShootingStarWindow(rawTimeOfDay)) return null;
  const hour = ((rawTimeOfDay % 24) + 24) % 24;
  return Math.floor(hour * 2 + 1e-6);
}

export interface VolumetricCloudUniforms {
  /** Volumetric cloud coverage in [0, 1] (0 on sunny) */
  coverage: number;
  /** Optical density / extinction multiplier */
  density: number;
  /** Lower altitude of curved atmospheric cloud slab (normalized units) */
  altitudeBase: number;
  /** Upper altitude of curved atmospheric cloud slab (normalized units) */
  altitudeTop: number;
  /** Horizontal noise frequency controlling cumulus puff size */
  billowScale: number;
  /** Domain-warp turbulence / storm churn in [0, 1] */
  turbulence: number;
  /** Forward-scattering silver-lining intensity */
  silverLining: number;
  /** Dawn/dusk golden-rose horizon lighting warmth in [0, 1] */
  twilightWarmth: number;
  /** RGB tint for dawn amber / dusk rose-pink volumetric underbellies */
  twilightTint: { r: number; g: number; b: number };
  /** Internal storm lightning illumination in [0, 1] */
  lightningGlow: number;
  /** Slow internal cloud billowing evolution speed (units/sec) */
  morphSpeed: number;
  /** Subtle high-altitude cirrus accent opacity in [0, 1] */
  cirrusOpacity: number;
}

/**
 * Computes weather- and time-of-day-driven parameters for the procedural volumetric cloud shader.
 * Shifts coverage, altitude slab, vertical thickness, billow scale, turbulence, twilight warm
 * underlighting (dawn amber vs dusk rose), night moonlit shading, and storm lightning glow.
 */
export function computeVolumetricCloudUniforms(
  weather: WeatherMode | undefined,
  timeOfDay: number | undefined,
  atmo: AtmosphereState,
  lightningFlash = 0
): VolumetricCloudUniforms {
  const hour = timeOfDay !== undefined ? ((timeOfDay % 24) + 24) % 24 : 12.5;
  const clampedFlash = Math.max(0, Math.min(1, lightningFlash));
  const clampedCov = Math.max(0, Math.min(1, atmo.cloudCoverage));

  // Smooth Gaussian bells for dawn (~6:30) and dusk (~17:45) warm volumetric under-lighting
  const dawnBell = Math.exp(-Math.pow((hour - 6.6) / 1.45, 2));
  const duskBell = Math.exp(-Math.pow((hour - 17.75) / 1.5, 2));
  const weatherTintDamp =
    weather === 'storm' ? 0.35 : weather === 'rain' ? 0.48 : weather === 'fog' ? 0.52 : 1.0;
  const twilightWarmth = Math.min(1, (dawnBell + duskBell) * weatherTintDamp);

  // Dawn glows warm golden-apricot; dusk glows warm coral-rose; midday/night neutral
  const dawnWeight = dawnBell / Math.max(0.0001, dawnBell + duskBell);
  const twilightTint = {
    r: 0.98 * dawnWeight + 0.99 * (1 - dawnWeight),
    g: 0.66 * dawnWeight + 0.56 * (1 - dawnWeight),
    b: 0.34 * dawnWeight + 0.62 * (1 - dawnWeight),
  };

  if (weather === 'sunny' || clampedCov <= 0.005) {
    return {
      coverage: 0,
      density: 0,
      altitudeBase: 1.45,
      altitudeTop: 2.35,
      billowScale: 0.42,
      turbulence: 0.0,
      silverLining: 0.0,
      twilightWarmth,
      twilightTint,
      lightningGlow: 0,
      morphSpeed: 0.015,
      cirrusOpacity: 0,
    };
  }

  if (weather === 'storm') {
    return {
      coverage: 0.9,
      density: 2.45,
      altitudeBase: 0.92,
      altitudeTop: 2.85,
      billowScale: 0.34,
      turbulence: 0.95,
      silverLining: 0.42,
      twilightWarmth,
      twilightTint,
      lightningGlow: clampedFlash,
      morphSpeed: 0.095,
      cirrusOpacity: 0.05,
    };
  }

  if (weather === 'rain') {
    return {
      coverage: 0.78,
      density: 1.95,
      altitudeBase: 1.02,
      altitudeTop: 2.45,
      billowScale: 0.38,
      turbulence: 0.56,
      silverLining: 0.5,
      twilightWarmth,
      twilightTint,
      lightningGlow: clampedFlash * 0.4,
      morphSpeed: 0.055,
      cirrusOpacity: 0.08,
    };
  }

  if (weather === 'fog') {
    return {
      coverage: 0.54,
      density: 1.05,
      altitudeBase: 0.72,
      altitudeTop: 1.62,
      billowScale: 0.32,
      turbulence: 0.14,
      silverLining: 0.45,
      twilightWarmth,
      twilightTint,
      lightningGlow: 0,
      morphSpeed: 0.018,
      cirrusOpacity: 0.12,
    };
  }

  if (weather === 'cloudy') {
    return {
      coverage: 0.62,
      density: 1.55,
      altitudeBase: 1.24,
      altitudeTop: 2.42,
      billowScale: 0.41,
      turbulence: 0.36,
      silverLining: 0.85,
      twilightWarmth,
      twilightTint,
      lightningGlow: 0,
      morphSpeed: 0.036,
      cirrusOpacity: 0.22,
    };
  }

  // 'clear' (fair-weather sculpted cumulus islands with generous cerulean sky between them)
  return {
    coverage: 0.32,
    density: 1.25,
    altitudeBase: 1.48,
    altitudeTop: 2.38,
    billowScale: 0.48,
    turbulence: 0.2,
    silverLining: 1.0,
    twilightWarmth,
    twilightTint,
    lightningGlow: 0,
    morphSpeed: 0.024,
    cirrusOpacity: 0.24,
  };
}

export interface SkyAndWeatherSystem {
  group: THREE.Group;
  setCloudsEnabled: (enabled: boolean) => void;
  update: (
    dt: number,
    elapsed: number,
    atmo: AtmosphereState,
    carPos: THREE.Vector3,
    carSpeed: number,
    weather?: WeatherMode,
    timeOfDay?: number,
    cameraForward?: THREE.Vector3,
    lightningFlash?: number
  ) => void;
  dispose: () => void;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunOpacity;
  uniform vec3 uMoonDir;
  uniform float uMoonOpacity;
  uniform float uStarOpacity;
  uniform float uTime;
  uniform float uDaylightFactor;
  uniform float uCloudDrift;
  uniform float uCloudMorph;
  uniform float uCloudCoverage;
  uniform float uCloudLayerOpacity;
  uniform float uCloudDensity;
  uniform float uCloudBase;
  uniform float uCloudTop;
  uniform float uCloudBillowScale;
  uniform float uCloudTurbulence;
  uniform float uCloudSilverLining;
  uniform float uCirrusOpacity;
  uniform float uTwilightWarmth;
  uniform vec3 uTwilightTint;
  uniform float uLightningFlash;
  uniform float uStormFactor;
  uniform float uHotSunFactor;
  uniform vec3 uCloudColorTop;
  uniform vec3 uCloudColorBottom;

  varying vec3 vWorldDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float noise3D(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);

    float n000 = hash(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, u.x);
    float nx10 = mix(n010, n110, u.x);
    float nx01 = mix(n001, n101, u.x);
    float nx11 = mix(n011, n111, u.x);

    float nxy0 = mix(nx00, nx10, u.y);
    float nxy1 = mix(nx01, nx11, u.y);
    return mix(nxy0, nxy1, u.z);
  }

  float fbm3D(vec3 p) {
    float v = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 4; i++) {
      v += amp * noise3D(p);
      // Mild rotation/offset per octave to avoid axial alignment artifacts
      p = vec3(
        p.x * 1.62 - p.z * 1.22 + 7.3,
        p.y * 2.02 + 3.1,
        p.x * 1.22 + p.z * 1.62 - 5.9
      );
      amp *= 0.48;
    }
    return v;
  }

  float cloudFbm2D(vec2 p) {
    float v = 0.0;
    float amp = 0.54;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += amp * noise2D(p);
      p = rot * p * 2.08 + vec2(11.4, -6.7);
      amp *= 0.47;
    }
    return v;
  }

  // Curved atmospheric shell distance along ray dir (origin at top of sphere radius R_EARTH)
  float intersectSkyShell(float dirY, float shellHeight) {
    const float R_EARTH = 56.0;
    float b = R_EARTH * dirY;
    float c = 2.0 * R_EARTH * shellHeight + shellHeight * shellHeight;
    return -b + sqrt(max(0.0, b * b + c));
  }

  // Dual-lobe Henyey-Greenstein phase function for crisp silver linings & soft back-scatter
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(0.08, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
  }

  // Volumetric 3D cumulus/stratocumulus density sampler
  float sampleVolumetricCloud(vec3 p, float heightFrac) {
    // Slow wind drift + gentle vertical/swirl morph evolution
    vec3 advected = vec3(
      p.x * uCloudBillowScale - uCloudDrift * 3.4,
      p.y * 0.92 - uCloudMorph * 0.42,
      p.z * uCloudBillowScale - uCloudDrift * 1.25
    );

    // Low-frequency macro billow field + domain warp for turbulent storm anvils
    float warp = noise3D(advected * 0.48 + vec3(uCloudMorph * 0.35, 0.0, -uCloudMorph * 0.25));
    vec3 warpedPos = advected + vec3(warp - 0.5, (warp - 0.5) * 0.4, 0.5 - warp) * (0.45 + uCloudTurbulence * 0.95);

    float baseShape = fbm3D(warpedPos);

    // Sculpted vertical cumulus height profile: flat cloud base, round cauliflower crowns
    float bottomRamp = smoothstep(0.0, 0.20, heightFrac);
    float topRamp = 1.0 - smoothstep(0.46 + uStormFactor * 0.22, 1.0, heightFrac);
    float heightProfile = bottomRamp * topRamp;

    // Coverage threshold shifts smoothly from sparse clear cumulus to dense overcast storm deck
    float thresh = mix(0.69, 0.26, clamp(uCloudCoverage, 0.0, 1.0));
    float density = smoothstep(thresh, thresh + 0.30, baseShape) * heightProfile;

    // High-frequency billow edge erosion (stronger near cloud tops for fluffy 3D cauliflower silhouettes)
    if (density > 0.002) {
      float detail = noise3D(warpedPos * 2.65 + vec3(0.0, -uCloudMorph * 0.7, 0.0));
      float erosion = mix(0.16, 0.36, heightFrac) * (1.0 - uStormFactor * 0.22);
      density = max(0.0, density - (1.0 - detail) * erosion);
    }

    return density;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);

    // 1. Three-band stylized sky gradient matching the bright cerulean references
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
    col = mix(col, uZenith, smoothstep(0.24, 0.85, h));

    // 2. Sun halo + disk (with scorching summer solar corona on hot sunny days)
    vec3 sunN = normalize(uSunDir);
    float sunDot = max(dot(dir, sunN), 0.0);
    float sunGlow = pow(sunDot, 8.0) * (0.38 + uHotSunFactor * 0.24) + pow(sunDot, 64.0) * (0.65 + uHotSunFactor * 0.55);
    float sunDisk = smoothstep(0.9978 - uHotSunFactor * 0.0005, 0.9991, sunDot);
    float hotCorona = 0.0;
    if (uHotSunFactor > 0.01 && sunDot > 0.72) {
      vec3 sunRight = normalize(cross(abs(sunN.y) < 0.98 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), sunN));
      vec3 sunUp = cross(sunN, sunRight);
      vec3 toDir = dir - sunN * sunDot;
      float rayAngle = atan(dot(toDir, sunUp), dot(toDir, sunRight));
      float rays = 0.5 + 0.5 * sin(rayAngle * 8.0 + uTime * 0.12) * cos(rayAngle * 4.0 - uTime * 0.07);
      hotCorona = (pow(sunDot, 22.0) * (0.34 + 0.24 * rays) + pow(sunDot, 160.0) * 0.85) * uHotSunFactor;
    }
    col += uSunColor * (sunGlow + sunDisk * (1.4 + uHotSunFactor * 0.55) + hotCorona) * uSunOpacity;

    // Subtle warm shimmering heat-haze band right above the horizon on hot sunny afternoons
    if (uHotSunFactor > 0.01 && dir.y > -0.02 && dir.y < 0.14) {
      float band = (1.0 - smoothstep(0.0, 0.12, abs(dir.y - 0.012))) * smoothstep(-0.02, 0.015, dir.y);
      float shimmerWave = sin(dir.x * 46.0 + dir.z * 38.0 + uTime * 5.2 + noise2D(dir.xz * 18.0 + vec2(0.0, -uTime * 1.4)) * 4.5);
      float shimmer = (0.62 + 0.38 * shimmerWave) * band * uHotSunFactor;
      vec3 heatGlow = mix(vec3(0.96, 0.94, 0.84), vec3(1.0, 0.93, 0.74), pow(sunDot, 2.0));
      col = mix(col, heatGlow, shimmer * 0.26);
    }

    // 3. Moon halo + crisp full disk
    vec3 moonN = normalize(uMoonDir);
    float moonDot = max(dot(dir, moonN), 0.0);
    float moonGlow = pow(moonDot, 16.0) * 0.22;
    float moonDisk = smoothstep(0.9985, 0.9994, moonDot);
    col += vec3(0.84, 0.90, 1.0) * (moonGlow + moonDisk * 1.15) * uMoonOpacity;

    // 4. Procedural twinkling stars in upper night sky (rendered behind volumetric clouds so clouds naturally occlude them)
    if (uStarOpacity > 0.01 && dir.y > 0.08) {
      vec3 grid = dir * 130.0;
      vec3 cell = floor(grid);
      vec3 f = fract(grid) - 0.5;
      float rnd = hash(cell);
      if (rnd > 0.985) {
        float dist = length(f);
        float starDot = smoothstep(0.24, 0.04, dist);
        float twinkle = 0.72 + 0.28 * sin(uTime * 2.4 + rnd * 120.0);
        float horizonFade = smoothstep(0.08, 0.28, dir.y);
        col += vec3(0.95, 0.97, 1.0) * starDot * twinkle * horizonFade * uStarOpacity;
      }
    }

    // 5. High-altitude wispy cirrus veil (subtle depth layer above main volumetric cumulus deck)
    if (dir.y > 0.02 && uCirrusOpacity > 0.01 && uCloudLayerOpacity > 0.01) {
      float cirrusDist = intersectSkyShell(dir.y, uCloudTop + 1.15);
      vec2 cirrusUv = (dir.xz * cirrusDist) * 0.14 - vec2(uCloudDrift * 1.15, uCloudDrift * 0.42);
      float cWarp = noise2D(cirrusUv * 1.4 + vec2(2.3, -1.7)) * 0.45;
      float cRaw = cloudFbm2D(cirrusUv + vec2(cWarp, -cWarp * 0.6));
      float cirrusMask = smoothstep(0.58, 0.86, cRaw) * smoothstep(0.02, 0.18, dir.y);
      vec3 cirrusCol = mix(uCloudColorTop, uTwilightTint, uTwilightWarmth * 0.42);
      cirrusCol += uSunColor * pow(sunDot, 6.0) * 0.28 * uSunOpacity;
      col = mix(col, cirrusCol, clamp(cirrusMask * uCirrusOpacity * (0.45 + uCloudLayerOpacity * 0.55), 0.0, 0.45));
    }

    // 6. Procedural Volumetric Raymarched Clouds (curved spherical shell, Beer-Lambert + Powder + HG scattering)
    if (dir.y > 0.004 && uCloudCoverage > 0.01 && uCloudLayerOpacity > 0.01) {
      float tStart = intersectSkyShell(dir.y, uCloudBase);
      float tEnd = intersectSkyShell(dir.y, uCloudTop);
      // Cap horizon grazing march span so distant clouds remain crisp & fast
      float marchSpan = min(tEnd - tStart, 18.0);
      const int STEPS = 12;
      float stepSize = marchSpan / float(STEPS);

      // Per-pixel jitter removes slice banding cleanly
      float jitter = hash21(gl_FragCoord.xy + fract(uTime * 0.07) * 37.0);
      float t = tStart + stepSize * jitter;

      // Primary volumetric light source transitions seamlessly between sun (day/dawn/dusk) and moon (night)
      float useSun = clamp(uDaylightFactor * 1.45 + uTwilightWarmth * 0.65, 0.0, 1.0);
      vec3 lightDir = normalize(mix(moonN, sunN, useSun));
      if (lightDir.y < 0.04) {
        lightDir = normalize(vec3(lightDir.x, 0.08, lightDir.z));
      }
      float cosTheta = dot(dir, lightDir);
      float phase = mix(hgPhase(cosTheta, 0.62), hgPhase(cosTheta, -0.22), 0.34);
      float phaseBoost = 0.72 + phase * (1.15 * uCloudSilverLining);

      // Direct light color adapts across day, amber dawn, coral-pink dusk, and silver-blue moonlit night
      vec3 moonLightCol = vec3(0.62, 0.74, 0.95) * (0.38 + uMoonOpacity * 0.48);
      vec3 sunLightCol = mix(uSunColor, uTwilightTint * 1.25, uTwilightWarmth * 0.55);
      vec3 directCol = mix(moonLightCol, sunLightCol, useSun);

      // Ambient top/bottom cloud palette with warm dawn/dusk underbelly glow
      vec3 ambBottom = mix(uCloudColorBottom, uTwilightTint * 0.78, uTwilightWarmth * 0.48);
      vec3 ambTop = mix(uCloudColorTop, mix(uCloudColorTop, uTwilightTint * 1.15, 0.45), uTwilightWarmth * 0.5);

      vec3 accumLight = vec3(0.0);
      float transmittance = 1.0;
      float slabThickness = max(0.25, uCloudTop - uCloudBase);

      for (int i = 0; i < STEPS; i++) {
        vec3 samplePos = dir * t;
        // Curved shell altitude above ground
        const float R_EARTH = 56.0;
        vec3 fromCenter = samplePos + vec3(0.0, R_EARTH, 0.0);
        float alt = length(fromCenter) - R_EARTH;
        float hFrac = clamp((alt - uCloudBase) / slabThickness, 0.0, 1.0);

        float dens = sampleVolumetricCloud(samplePos, hFrac);
        if (dens > 0.002) {
          // 3-step directional light march for genuine volumetric self-shadowing & bright silver edges
          float lightOpticalDepth = 0.0;
          float lStep = slabThickness * 0.24;
          for (int j = 1; j <= 3; j++) {
            vec3 lPos = samplePos + lightDir * (lStep * float(j));
            float lAlt = length(lPos + vec3(0.0, R_EARTH, 0.0)) - R_EARTH;
            float lHFrac = clamp((lAlt - uCloudBase) / slabThickness, 0.0, 1.0);
            if (lHFrac >= 0.0 && lHFrac <= 1.0) {
              lightOpticalDepth += sampleVolumetricCloud(lPos, lHFrac) * lStep;
            }
          }

          float extinction = lightOpticalDepth * uCloudDensity * 1.45;
          float beer = exp(-extinction);
          // Powder sugar effect deepens shadowed creases & lifts sunlit billows
          float powder = 1.0 - exp(-extinction * 2.15);
          float directEnergy = mix(beer, beer * (0.48 + 0.92 * powder), 0.55) * phaseBoost;

          // Multi-scattering floor keeps clouds airy & stylized rather than pitch-black charcoal
          float heightAmbient = smoothstep(0.05, 0.88, hFrac);
          vec3 ambientSample = mix(ambBottom, ambTop, heightAmbient);

          // Direct sunlit / moonlit crown + warm twilight under-illumination
          vec3 litSample = ambientSample * (0.64 + 0.36 * heightAmbient)
            + directCol * directEnergy * (0.58 + 0.48 * useSun) * (1.0 - uStormFactor * 0.36);

          // Dramatic internal storm lightning glow inside dense thunderhead cores
          if (uLightningFlash > 0.01) {
            float coreGlow = smoothstep(0.15, 0.65, dens) * (1.0 - hFrac * 0.45);
            litSample += vec3(0.76, 0.87, 1.0) * coreGlow * uLightningFlash * 2.4;
          }

          // Beer-Lambert step integration
          float sigma = dens * uCloudDensity * stepSize * 0.72;
          float stepAlpha = 1.0 - exp(-sigma);
          accumLight += transmittance * litSample * stepAlpha;
          transmittance *= (1.0 - stepAlpha);

          if (transmittance < 0.025) {
            transmittance = 0.025;
            break;
          }
        }
        t += stepSize;
      }

      float cloudAlpha = (1.0 - transmittance);
      if (cloudAlpha > 0.002) {
        // Soft aerial perspective horizon dissolve so distant volumetric clouds blend into horizon mist
        float horizonFade = smoothstep(0.006, 0.135, dir.y);
        float distMist = smoothstep(14.0, 34.0, tStart);
        vec3 cloudFinal = accumLight / max(cloudAlpha, 0.001);
        cloudFinal = mix(cloudFinal, uHorizon, distMist * 0.62);

        float finalBlend = clamp(cloudAlpha * horizonFade * clamp(uCloudLayerOpacity * 1.35 + 0.25, 0.0, 1.0), 0.0, 0.98);
        col = mix(col, cloudFinal, finalBlend);
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const TOTAL_3D_CLOUDS = 28;
export const CLOUD_ORBIT_MIN_RADIUS = 540;
export const CLOUD_ORBIT_MAX_RADIUS = 740;
export const CLOUD_MIN_ALTITUDE = 128;
export const CLOUD_MAX_ALTITUDE = 198;

/**
 * Pure deterministic mapping from atmosphere cloudCoverage (0..1) to visible 3D cumulus cloud count.
 * Guarantees Sunny shows 0 clouds and Clear (0.252) displays ~30% as many clouds as Cloudy (0.84).
 */
export function computeVisibleCloudCount(
  cloudCoverage: number,
  totalClouds = TOTAL_3D_CLOUDS
): number {
  const cov = Math.max(0, Math.min(1, cloudCoverage));
  if (cov <= 0.005 || totalClouds <= 0) return 0;
  return Math.max(1, Math.min(totalClouds, Math.round(cov * totalClouds)));
}


export interface MountainRingSample {
  x: number;
  y: number;
  z: number;
  peakH: number;
}

/**
 * Samples the exact world position and height on the encircling distant Lake District fell ring.
 * Shared by createMountainRing and distant low-detail hill tree placement so trees sit flush.
 */
export function sampleMountainRingPoint(ang: number, rt: number): MountainRingSample {
  const innerR = 430;
  const outerR = 720;
  const rad = innerR + (outerR - innerR) * rt;
  const ridgeProfile = Math.sin(rt * Math.PI);

  const wave1 = Math.sin(ang * 3.0 + 0.7) * 0.5 + 0.5;
  const wave2 = Math.sin(ang * 7.0 - 1.3) * 0.5 + 0.5;
  const wave3 = Math.sin(ang * 13.0 + 2.4) * 0.5 + 0.5;
  const crag = 0.45 * wave1 + 0.35 * wave2 + 0.2 * wave3;

  // Dramatic flanking fells on left & right of northern valley opening (-Z)
  const valleyDip = Math.exp(-Math.pow(Math.sin(ang - Math.PI) * 2.2, 2)) * 0.42;
  const northBoost = Math.max(0, -Math.cos(ang)) * 0.72;
  const peakH = (48 + crag * 132 + northBoost * 56) * (1 - valleyDip) * ridgeProfile;
  const y = -8 + peakH;

  const x = 110 + Math.sin(ang) * rad;
  const z = -60 + Math.cos(ang) * rad;
  return { x, y, z, peakH };
}

function createMountainRing(): { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } {
  // Distant Lake District fell mountain silhouette encircling the outer valley (radius 440–720m)
  const radialSegs = 96;
  const heightSegs = 12;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const colorLow = new THREE.Color('#3b6e32'); // Deep sunlit pasture foothills
  const colorMid = new THREE.Color('#29522d'); // Rich dark woodland-green hillside flanks
  const colorPeak = new THREE.Color('#315736'); // Slightly dark green distant fell ridges (never washed-out grey)
  const tempCol = new THREE.Color();

  for (let r = 0; r <= heightSegs; r++) {
    const rt = r / heightSegs;

    for (let a = 0; a <= radialSegs; a++) {
      const ang = (a / radialSegs) * Math.PI * 2;
      const sample = sampleMountainRingPoint(ang, rt);
      positions.push(sample.x, sample.y, sample.z);

      const hFrac = Math.min(1, Math.max(0, sample.peakH / 138));
      if (hFrac < 0.44) {
        tempCol.copy(colorLow).lerp(colorMid, hFrac / 0.44);
      } else {
        tempCol.copy(colorMid).lerp(colorPeak, (hFrac - 0.44) / 0.56);
      }
      colors.push(tempCol.r, tempCol.g, tempCol.b);
    }
  }

  for (let r = 0; r < heightSegs; r++) {
    for (let a = 0; a < radialSegs; a++) {
      const i0 = r * (radialSegs + 1) + a;
      const i1 = i0 + 1;
      const i2 = i0 + (radialSegs + 1);
      const i3 = i2 + 1;
      indices.push(i0, i2, i1, i1, i2, i3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    flatShading: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return { mesh, mat };
}

export function createSkyAndWeatherSystem(): SkyAndWeatherSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Custom GLSL Procedural Volumetric Cloud Sky Dome
  const skyUniforms = {
    uZenith: { value: new THREE.Color(0x1f8ff2) },
    uMid: { value: new THREE.Color(0x5cc7fc) },
    uHorizon: { value: new THREE.Color(0xc2ebfc) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.75, -0.5) },
    uSunColor: { value: new THREE.Color(0xfff5d8) },
    uSunOpacity: { value: 1.0 },
    uMoonDir: { value: new THREE.Vector3(-0.4, 0.5, 0.5) },
    uMoonOpacity: { value: 0.0 },
    uStarOpacity: { value: 0.0 },
    uTime: { value: 0 },
    uDaylightFactor: { value: 1.0 },
    uCloudDrift: { value: 0 },
    uCloudMorph: { value: 0 },
    uCloudCoverage: { value: 0.32 },
    uCloudLayerOpacity: { value: 0.168 },
    uCloudDensity: { value: 1.25 },
    uCloudBase: { value: 1.48 },
    uCloudTop: { value: 2.38 },
    uCloudBillowScale: { value: 0.48 },
    uCloudTurbulence: { value: 0.2 },
    uCloudSilverLining: { value: 1.0 },
    uCirrusOpacity: { value: 0.24 },
    uTwilightWarmth: { value: 0.0 },
    uTwilightTint: { value: new THREE.Color(0xffa65c) },
    uLightningFlash: { value: 0.0 },
    uStormFactor: { value: 0.0 },
    uHotSunFactor: { value: 0.0 },
    uCloudColorTop: { value: new THREE.Color(0xffffff) },
    uCloudColorBottom: { value: new THREE.Color(0xbcd0ea) },
  };
  let cloudDriftPhase = 0;
  let cloudMorphPhase = 0;
  let cloudsEnabled = true;

  const skyGeo = new THREE.SphereGeometry(920, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. Distant Fell Mountain Ring (static geometry: freeze world matrix for zero per-frame CPU overhead)
  const { mesh: mountainMesh, mat: mountainMat } = createMountainRing();
  mountainMesh.matrixAutoUpdate = false;
  mountainMesh.updateMatrix();
  group.add(mountainMesh);
  disposables.push(mountainMesh.geometry, mountainMat);

  // 3. Pooled 3D Rain Streaks (follows rider seamlessly, zero GC per frame)
  const rainCount = 640;
  const rainPositions = new Float32Array(rainCount * 2 * 3);
  const rainSeeds = new Float32Array(rainCount * 4); // ox, oy, oz, speed
  for (let i = 0; i < rainCount; i++) {
    rainSeeds[i * 4] = (Math.random() - 0.5) * 44;
    rainSeeds[i * 4 + 1] = Math.random() * 26;
    rainSeeds[i * 4 + 2] = (Math.random() - 0.5) * 44;
    rainSeeds[i * 4 + 3] = 22 + Math.random() * 14;
  }
  const rainGeo = new THREE.BufferGeometry();
  const rainPosAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainPosAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainPosAttr);

  const rainMat = new THREE.LineBasicMaterial({
    color: 0xd4e6f8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  group.add(rainLines);
  disposables.push(rainGeo, rainMat);

  // 5. Night-Sky Shooting Star Pool (spawns every 30 in-game minutes between 20:00 and 03:00)
  // Uses a custom additive GLSL tapered light-trail ribbon with an incandescent star head.
  const SHOOTING_STAR_VERT = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;
  const SHOOTING_STAR_FRAG = /* glsl */ `
    uniform float uAlpha;
    uniform vec3 uHeadColor;
    uniform vec3 uTailColor;
    varying vec2 vUv;

    void main() {
      // vUv.x: 0 = tail tip, 1 = leading glowing star head
      // vUv.y: 0..1 across ribbon thickness
      float crossDist = abs(vUv.y - 0.5) * 2.0;
      // Taper ribbon smoothly from pointed tail to bright meteor head
      float halfWidth = mix(0.06, 0.85, pow(vUv.x, 1.6));
      float coreLine = exp(-pow(crossDist / max(0.04, halfWidth * 0.42), 2.0));
      float softGlow = exp(-pow(crossDist / max(0.08, halfWidth), 2.0)) * 0.55;

      // Lengthwise luminance falloff: bright incandescent head + fading ion trail
      float tailFade = smoothstep(0.0, 0.92, vUv.x) * pow(vUv.x, 1.75);
      float headSpark = exp(-pow((1.0 - vUv.x) * 16.0, 2.0)) * exp(-pow(crossDist * 2.1, 2.0));

      vec3 col = mix(uTailColor, uHeadColor, smoothstep(0.55, 0.98, vUv.x));
      float intensity = (coreLine * tailFade + softGlow * tailFade * 0.65 + headSpark * 2.2) * uAlpha;
      if (intensity < 0.004) discard;
      gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 1.0));
    }
  `;

  interface ShootingStarActor {
    mesh: THREE.Mesh;
    uniforms: {
      uAlpha: { value: number };
      uHeadColor: { value: THREE.Color };
      uTailColor: { value: THREE.Color };
    };
    active: boolean;
    age: number;
    duration: number;
    startDir: THREE.Vector3;
    endDir: THREE.Vector3;
    trailLength: number;
    ribbonWidth: number;
  }

  const shootingStarGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  disposables.push(shootingStarGeo);

  const shootingStars: ShootingStarActor[] = [];
  for (let i = 0; i < 3; i++) {
    const uniforms = {
      uAlpha: { value: 0 },
      uHeadColor: { value: new THREE.Color(0xf4fbff) },
      uTailColor: { value: new THREE.Color(0x8ec8ff) },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: SHOOTING_STAR_VERT,
      fragmentShader: SHOOTING_STAR_FRAG,
      uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(shootingStarGeo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    disposables.push(mat);

    shootingStars.push({
      mesh,
      uniforms,
      active: false,
      age: 0,
      duration: 1.15,
      startDir: new THREE.Vector3(),
      endDir: new THREE.Vector3(),
      trailLength: 110,
      ribbonWidth: 5.5,
    });
  }

  let lastShootingStarSlot: number | null = null;
  let nextShootingStarPoolIdx = 0;
  const _ssHeadDir = new THREE.Vector3();
  const _ssTailDir = new THREE.Vector3();
  const _ssHeadPos = new THREE.Vector3();
  const _ssTailPos = new THREE.Vector3();
  const _ssMidPos = new THREE.Vector3();
  const _ssAxisX = new THREE.Vector3();
  const _ssAxisY = new THREE.Vector3();
  const _ssAxisZ = new THREE.Vector3();
  const _ssToCam = new THREE.Vector3();
  const _ssBasis = new THREE.Matrix4();
  const _ssScale = new THREE.Vector3();

  function spawnShootingStar(slot: number, cameraForward?: THREE.Vector3) {
    const actor = shootingStars[nextShootingStarPoolIdx % shootingStars.length];
    nextShootingStarPoolIdx++;

    // Deterministic per-slot pseudo-randomness so every 30-min meteor has a fresh diagonal arc
    const h1 = Math.abs(Math.sin(slot * 12.9898 + 1.23) * 43758.5453) % 1;
    const h2 = Math.abs(Math.sin(slot * 78.233 + 4.56) * 43758.5453) % 1;
    const h3 = Math.abs(Math.sin(slot * 37.719 + 9.11) * 43758.5453) % 1;

    // Place arc in the forward sky hemisphere so the rider can enjoy watching it streak across the stars
    const baseAzimuth =
      cameraForward && Math.hypot(cameraForward.x, cameraForward.z) > 0.01
        ? Math.atan2(cameraForward.z, cameraForward.x)
        : -Math.PI * 0.5;
    const startAz = baseAzimuth + (h1 - 0.5) * 1.45;
    const startElev = 0.42 + h2 * 0.44; // ~24°..49° above horizon
    const sweepSign = h3 < 0.5 ? 1 : -1;
    const endAz = startAz + sweepSign * (0.28 + h2 * 0.24);
    const endElev = Math.max(0.16, startElev - (0.16 + h1 * 0.16));

    actor.startDir
      .set(
        Math.cos(startElev) * Math.cos(startAz),
        Math.sin(startElev),
        Math.cos(startElev) * Math.sin(startAz)
      )
      .normalize();
    actor.endDir
      .set(
        Math.cos(endElev) * Math.cos(endAz),
        Math.sin(endElev),
        Math.cos(endElev) * Math.sin(endAz)
      )
      .normalize();

    actor.active = true;
    actor.age = 0;
    actor.duration = 0.95 + h3 * 0.45;
    actor.trailLength = 95 + h2 * 55;
    actor.ribbonWidth = 4.6 + h1 * 2.4;
    // Slight subtle tint variety (ice-white or warm pale-gold meteor)
    actor.uniforms.uTailColor.value.setHex(h3 < 0.65 ? 0x8ccaff : 0xffd79c);
    actor.mesh.visible = true;
  }

  function update(
    dt: number,
    elapsed: number,
    atmo: AtmosphereState,
    carPos: THREE.Vector3,
    carSpeed: number,
    weather?: WeatherMode,
    timeOfDay?: number,
    cameraForward?: THREE.Vector3,
    lightningFlash = 0
  ) {
    // Keep sky dome centered on car so horizon never shifts
    skyMesh.position.set(carPos.x, carPos.y * 0.1, carPos.z);

    const skyCloudParams = computeSkyCloudLayerParams(
      weather,
      atmo.windStrength,
      atmo.cloudCoverage
    );
    const volCloud = computeVolumetricCloudUniforms(weather, timeOfDay, atmo, lightningFlash);
    cloudDriftPhase += dt * skyCloudParams.driftSpeed;
    cloudMorphPhase += dt * volCloud.morphSpeed;

    skyUniforms.uZenith.value.setRGB(atmo.skyZenith.r, atmo.skyZenith.g, atmo.skyZenith.b);
    skyUniforms.uMid.value.setRGB(atmo.skyMid.r, atmo.skyMid.g, atmo.skyMid.b);
    skyUniforms.uHorizon.value.setRGB(atmo.skyHorizon.r, atmo.skyHorizon.g, atmo.skyHorizon.b);
    skyUniforms.uSunDir.value.set(atmo.sunDirection.x, atmo.sunDirection.y, atmo.sunDirection.z);
    skyUniforms.uSunColor.value.setRGB(atmo.sunColor.r, atmo.sunColor.g, atmo.sunColor.b);
    skyUniforms.uSunOpacity.value = atmo.sunDiskOpacity;
    skyUniforms.uMoonDir.value.set(atmo.moonDirection.x, atmo.moonDirection.y, atmo.moonDirection.z);
    skyUniforms.uMoonOpacity.value = atmo.moonDiskOpacity;
    skyUniforms.uStarOpacity.value = atmo.starOpacity;
    skyUniforms.uTime.value = elapsed;
    skyUniforms.uDaylightFactor.value = atmo.daylightFactor;
    skyUniforms.uCloudDrift.value = cloudDriftPhase;
    skyUniforms.uCloudMorph.value = cloudMorphPhase;
    skyUniforms.uCloudCoverage.value = cloudsEnabled ? volCloud.coverage : 0;
    skyUniforms.uCloudLayerOpacity.value = cloudsEnabled ? skyCloudParams.layerOpacity : 0;
    skyUniforms.uCloudDensity.value = volCloud.density;
    skyUniforms.uCloudBase.value = volCloud.altitudeBase;
    skyUniforms.uCloudTop.value = volCloud.altitudeTop;
    skyUniforms.uCloudBillowScale.value = volCloud.billowScale;
    skyUniforms.uCloudTurbulence.value = volCloud.turbulence;
    skyUniforms.uCloudSilverLining.value = volCloud.silverLining;
    skyUniforms.uCirrusOpacity.value = cloudsEnabled ? volCloud.cirrusOpacity : 0;
    skyUniforms.uTwilightWarmth.value = volCloud.twilightWarmth;
    skyUniforms.uTwilightTint.value.setRGB(
      volCloud.twilightTint.r,
      volCloud.twilightTint.g,
      volCloud.twilightTint.b
    );
    skyUniforms.uLightningFlash.value = volCloud.lightningGlow;
    skyUniforms.uStormFactor.value = skyCloudParams.stormIntensity;
    skyUniforms.uHotSunFactor.value =
      weather === 'sunny' ? THREE.MathUtils.clamp((atmo.daylightFactor - 0.32) / 0.55, 0, 1) : 0;
    skyUniforms.uCloudColorTop.value.setRGB(
      atmo.cloudColorTop.r,
      atmo.cloudColorTop.g,
      atmo.cloudColorTop.b
    );
    skyUniforms.uCloudColorBottom.value.setRGB(
      atmo.cloudColorBottom.r,
      atmo.cloudColorBottom.g,
      atmo.cloudColorBottom.b
    );


    // Rain particle update
    if (atmo.rainIntensity > 0.02) {
      rainLines.visible = true;
      rainMat.opacity = Math.min(0.62, atmo.rainIntensity * 0.56);
      const streakLen = 0.65 + atmo.rainIntensity * 0.55 + Math.abs(carSpeed) * 0.015;
      const slantX = atmo.windStrength * 0.45;
      const slantZ = atmo.windStrength * 0.25;

      const arr = rainPosAttr.array as Float32Array;
      for (let i = 0; i < rainCount; i++) {
        let oy = rainSeeds[i * 4 + 1];
        const spd = rainSeeds[i * 4 + 3] * (0.8 + atmo.rainIntensity * 0.5);
        oy -= spd * dt;
        if (oy < -1.5) {
          oy += 26;
        }
        rainSeeds[i * 4 + 1] = oy;

        const wx = carPos.x + rainSeeds[i * 4];
        const wy = carPos.y + oy;
        const wz = carPos.z + rainSeeds[i * 4 + 2];

        const base = i * 6;
        arr[base] = wx;
        arr[base + 1] = wy;
        arr[base + 2] = wz;
        arr[base + 3] = wx + slantX * streakLen;
        arr[base + 4] = wy - streakLen;
        arr[base + 5] = wz + slantZ * streakLen;
      }
      rainPosAttr.needsUpdate = true;
    } else {
      rainLines.visible = false;
    }

    // Shooting star spawning (every 30 in-game minutes between 20:00 and 03:00) & trail animation
    if (timeOfDay !== undefined) {
      const slot = getShootingStarHalfHourSlot(timeOfDay);
      if (slot !== null && slot !== lastShootingStarSlot) {
        // Trigger on each new 30-min slot when stars are at least partially visible
        if (atmo.starOpacity > 0.05 || weather === 'clear' || weather === 'sunny' || weather === 'cloudy') {
          spawnShootingStar(slot, cameraForward);
        }
      }
      lastShootingStarSlot = slot;
    }

    const skyVisibility = Math.max(
      atmo.starOpacity,
      weather === 'storm' || weather === 'rain' || weather === 'fog' ? 0.12 : 0.65
    );
    const skyRadius = 820;

    for (let i = 0; i < shootingStars.length; i++) {
      const s = shootingStars[i];
      if (!s.active) continue;

      s.age += dt;
      const progress = s.age / s.duration;
      if (progress >= 1.0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }

      // Smooth eased flight across the sky sphere with trailing light tail
      const headT = 1.0 - Math.pow(1.0 - progress, 1.45);
      const tailT = Math.max(0.0, headT - 0.32 * (1.0 - progress * 0.45));

      _ssHeadDir.lerpVectors(s.startDir, s.endDir, headT).normalize();
      _ssTailDir.lerpVectors(s.startDir, s.endDir, tailT).normalize();

      _ssHeadPos.copy(_ssHeadDir).multiplyScalar(skyRadius).add(carPos);
      _ssTailPos.copy(_ssTailDir).multiplyScalar(skyRadius).add(carPos);

      // Ensure ribbon has non-zero length during very first frame
      _ssAxisX.subVectors(_ssHeadPos, _ssTailPos);
      const segLen = Math.max(12, Math.min(s.trailLength, _ssAxisX.length()));
      if (_ssAxisX.lengthSq() < 1e-4) {
        _ssAxisX.subVectors(s.endDir, s.startDir).normalize();
      } else {
        _ssAxisX.normalize();
      }

      _ssMidPos.copy(_ssHeadPos).addScaledVector(_ssAxisX, -segLen * 0.5);
      _ssToCam.subVectors(carPos, _ssMidPos).normalize();
      _ssAxisY.crossVectors(_ssToCam, _ssAxisX).normalize();
      _ssAxisZ.crossVectors(_ssAxisX, _ssAxisY).normalize();

      _ssBasis.makeBasis(_ssAxisX, _ssAxisY, _ssAxisZ);
      _ssScale.set(segLen, s.ribbonWidth, 1);
      _ssBasis.scale(_ssScale);
      _ssBasis.setPosition(_ssMidPos);

      s.mesh.matrixAutoUpdate = false;
      s.mesh.matrix.copy(_ssBasis);
      s.mesh.matrixWorldNeedsUpdate = true;

      // Crisp flash-in then graceful glowing trail fade-out
      const envFade =
        THREE.MathUtils.smoothstep(progress, 0.0, 0.14) *
        (1.0 - THREE.MathUtils.smoothstep(progress, 0.52, 1.0));
      s.uniforms.uAlpha.value = envFade * skyVisibility * 1.15;
    }
  }

  return {
    group,
    setCloudsEnabled: (enabled: boolean) => {
      cloudsEnabled = enabled;
      if (!enabled) {
        skyUniforms.uCloudCoverage.value = 0;
        skyUniforms.uCloudLayerOpacity.value = 0;
        skyUniforms.uCirrusOpacity.value = 0;
      }
    },
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
