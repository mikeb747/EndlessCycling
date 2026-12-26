import * as THREE from 'three';
import {
  AdaptiveCloudLodController,
  createVolumetricCloudTaaPipeline,
  type CloudLodTelemetry,
  type SharedCloudShaderUniforms,
  type VolumetricCloudTaaPipeline,
} from './cloudTaaLod';
import { resolvePackAssetUrl } from './assetPacks';
import { isHighlandRoute, type BiomeDefinition } from './biomes';
import type { AtmosphereState, GraphicsQuality, RouteId, WeatherMode } from './types';

/**
 * Pure equirectangular sky-dome UV projection from a 3D world direction vector.
 * Matches standard 2:1 spherical panoramas (Poly Haven / Qwantani night sky) where
 * zenith is v=1, horizon is v=0.5, and nadir is v=0.
 */
export function computeEquirectangularSkyUv(
  dirX: number,
  dirY: number,
  dirZ: number,
  yawOffsetRad = 0
): { u: number; v: number } {
  const len = Math.hypot(dirX, dirY, dirZ) || 1;
  const x = dirX / len;
  const y = Math.max(-1, Math.min(1, dirY / len));
  const z = dirZ / len;
  const rawU = (Math.atan2(z, x) + yawOffsetRad) / (Math.PI * 2) + 0.5;
  const u = ((rawU % 1) + 1) % 1;
  const v = Math.asin(y) / Math.PI + 0.5;
  return { u, v };
}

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

export interface WinterSnowfallParams {
  /** Active fraction of snowflake pool in [0, 1] */
  density: number;
  /** Vertical fall speed in m/s */
  fallSpeed: number;
  /** Gentle swirling turbulence frequency multiplier */
  swirlSpeed: number;
  /** Horizontal wind drift speed in m/s */
  windDrift: number;
  /** Overall flake opacity in [0, 1] */
  opacity: number;
}

/**
 * Pure weather-to-snowfall mapping for the Alpine Winter Valley route.
 * Keeps crisp Clear/Sunny daylight magical with gentle drifting snowflakes,
 * stepping smoothly up to brisk snow showers (Rain) and swirling blizzard flurries (Storm).
 */
export function computeWinterSnowfallParams(
  weather: WeatherMode | undefined,
  windStrength: number
): WinterSnowfallParams {
  const w = Math.max(0, Math.min(1, windStrength));
  switch (weather) {
    case 'storm':
      return {
        density: 1.0,
        fallSpeed: 4.1 + w * 1.1,
        swirlSpeed: 2.35,
        windDrift: 4.8 + w * 2.6,
        opacity: 0.96,
      };
    case 'rain':
      return {
        density: 0.86,
        fallSpeed: 3.05 + w * 0.75,
        swirlSpeed: 1.6,
        windDrift: 2.8 + w * 1.8,
        opacity: 0.92,
      };
    case 'cloudy':
      return {
        density: 0.66,
        fallSpeed: 2.1 + w * 0.5,
        swirlSpeed: 1.15,
        windDrift: 1.5 + w * 1.1,
        opacity: 0.88,
      };
    case 'fog':
      return {
        density: 0.56,
        fallSpeed: 1.5 + w * 0.35,
        swirlSpeed: 0.75,
        windDrift: 0.75 + w * 0.65,
        opacity: 0.78,
      };
    case 'sunny':
    case 'clear':
    default:
      return {
        density: 0.44,
        fallSpeed: 1.65 + w * 0.35,
        swirlSpeed: 0.88,
        windDrift: 0.85 + w * 0.85,
        opacity: 0.84,
      };
  }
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

export interface VolumetricCloudQualityConfig {
  marchSteps: number;
  lightSteps: number;
}

/**
 * Pure quality-preset mapping for volumetric cloud raymarching step counts.
 * Pairs with Interleaved Gradient Noise jitter and a pre-baked 3D FBM LUT so
 * 6-10 steps stay smooth and fluffy at a fraction of procedural hash cost.
 */
export function getVolumetricCloudQualityConfig(
  quality: GraphicsQuality
): VolumetricCloudQualityConfig {
  switch (quality) {
    case 'low':
      return { marchSteps: 6, lightSteps: 1 };
    case 'medium':
      return { marchSteps: 8, lightSteps: 2 };
    case 'high':
    default:
      return { marchSteps: 10, lightSteps: 2 };
  }
}

function hashLattice3D(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x, 374761393) ^
    Math.imul(y, 668265263) ^
    Math.imul(z, 2147483647) ^
    Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

interface PeriodicNoiseOctave {
  period: number;
  grid: Float32Array;
  i0: Uint8Array;
  i1: Uint8Array;
  u: Float32Array;
}

function buildPeriodicOctave(size: number, period: number, seed: number): PeriodicNoiseOctave {
  const grid = new Float32Array(period * period * period);
  let idx = 0;
  for (let z = 0; z < period; z++) {
    for (let y = 0; y < period; y++) {
      for (let x = 0; x < period; x++) {
        grid[idx++] = hashLattice3D(x, y, z, seed);
      }
    }
  }

  const i0 = new Uint8Array(size);
  const i1 = new Uint8Array(size);
  const u = new Float32Array(size);
  for (let k = 0; k < size; k++) {
    const p = (k / size) * period;
    const base = Math.floor(p) % period;
    const f = p - Math.floor(p);
    i0[k] = base;
    i1[k] = (base + 1) % period;
    // C2-continuous quintic fade eliminates cubic grid creases completely
    u[k] = f * f * f * (f * (f * 6 - 15) + 10);
  }

  return { period, grid, i0, i1, u };
}

function fillPeriodicOctaveRow(
  oct: PeriodicNoiseOctave,
  size: number,
  y: number,
  z: number,
  out: Float32Array
): void {
  const P = oct.period;
  const g = oct.grid;
  const i0 = oct.i0;
  const i1 = oct.i1;
  const u = oct.u;
  const y0 = i0[y] * P;
  const y1 = i1[y] * P;
  const z0 = i0[z] * P * P;
  const z1 = i1[z] * P * P;
  const uy = u[y];
  const uz = u[z];

  const base00 = z0 + y0;
  const base10 = z0 + y1;
  const base01 = z1 + y0;
  const base11 = z1 + y1;

  for (let x = 0; x < size; x++) {
    const x0 = i0[x];
    const x1 = i1[x];
    const ux = u[x];

    const c000 = g[base00 + x0];
    const nx00 = c000 + (g[base00 + x1] - c000) * ux;
    const c010 = g[base10 + x0];
    const nx10 = c010 + (g[base10 + x1] - c010) * ux;
    const c001 = g[base01 + x0];
    const nx01 = c001 + (g[base01 + x1] - c001) * ux;
    const c011 = g[base11 + x0];
    const nx11 = c011 + (g[base11 + x1] - c011) * ux;

    const nxy0 = nx00 + (nx10 - nx00) * uy;
    const nxy1 = nx01 + (nx11 - nx01) * uy;
    out[x] = nxy0 + (nxy1 - nxy0) * uz;
  }
}

/**
 * Generates a deterministic, 100% seamlessly tileable 3D RGBA cloud noise volume:
 * - R: 4-octave periodic 3D FBM cumulus base shape (periods 4, 8, 16, 32)
 * - G: High-frequency fluffy cauliflower billow edge-erosion detail (periods 8, 16, 32)
 * - B: Smooth low-frequency 3D domain-warp X offset (periods 2, 4)
 * - A: Smooth low-frequency 3D domain-warp Z offset (periods 2, 4)
 *
 * Pre-baking this volume lets the GPU sample 4-octave FBM + detail + warp via hardware
 * trilinear filtering instead of evaluating hundreds of procedural 3D hashes per pixel.
 */
export function generateCloudNoise3DData(size = 64): Uint8Array {
  const octBase0 = buildPeriodicOctave(size, 4, 11);
  const octBase1 = buildPeriodicOctave(size, 8, 23);
  const octBase2 = buildPeriodicOctave(size, 16, 37);
  const octBase3 = buildPeriodicOctave(size, 32, 53);

  const octDetail0 = buildPeriodicOctave(size, 8, 67);
  const octDetail1 = buildPeriodicOctave(size, 16, 79);
  const octDetail2 = buildPeriodicOctave(size, 32, 89);

  const octWarpX0 = buildPeriodicOctave(size, 2, 101);
  const octWarpX1 = buildPeriodicOctave(size, 4, 113);
  const octWarpZ0 = buildPeriodicOctave(size, 2, 131);
  const octWarpZ1 = buildPeriodicOctave(size, 4, 149);

  const r0 = new Float32Array(size);
  const r1 = new Float32Array(size);
  const r2 = new Float32Array(size);
  const r3 = new Float32Array(size);
  const d0Row = new Float32Array(size);
  const d1Row = new Float32Array(size);
  const d2Row = new Float32Array(size);
  const wx0 = new Float32Array(size);
  const wx1 = new Float32Array(size);
  const wz0 = new Float32Array(size);
  const wz1 = new Float32Array(size);

  const data = new Uint8Array(size * size * size * 4);
  let ptr = 0;

  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      fillPeriodicOctaveRow(octBase0, size, y, z, r0);
      fillPeriodicOctaveRow(octBase1, size, y, z, r1);
      fillPeriodicOctaveRow(octBase2, size, y, z, r2);
      fillPeriodicOctaveRow(octBase3, size, y, z, r3);

      fillPeriodicOctaveRow(octDetail0, size, y, z, d0Row);
      fillPeriodicOctaveRow(octDetail1, size, y, z, d1Row);
      fillPeriodicOctaveRow(octDetail2, size, y, z, d2Row);

      fillPeriodicOctaveRow(octWarpX0, size, y, z, wx0);
      fillPeriodicOctaveRow(octWarpX1, size, y, z, wx1);
      fillPeriodicOctaveRow(octWarpZ0, size, y, z, wz0);
      fillPeriodicOctaveRow(octWarpZ1, size, y, z, wz1);

      for (let x = 0; x < size; x++) {
        // R: 4-octave sculpted cumulus FBM calibrated to match original threshold response
        const fbmRaw = 0.52 * r0[x] + 0.26 * r1[x] + 0.13 * r2[x] + 0.09 * r3[x];
        const fbm = Math.max(0, Math.min(1, 0.475 + (fbmRaw - 0.5) * 1.24));

        // G: Fluffy rounded cauliflower billow detail for crisp volumetric cloud crowns
        const billow0 = 1.0 - Math.abs(d0Row[x] * 2.0 - 1.0);
        const detailRaw = 0.34 * billow0 + 0.40 * d1Row[x] + 0.26 * d2Row[x];
        const detail = Math.max(0, Math.min(1, 0.5 + (detailRaw - 0.52) * 1.35));

        // B & A: Smooth organic domain warp vectors (low-frequency macro churn)
        const wx = 0.68 * wx0[x] + 0.32 * wx1[x];
        const wz = 0.68 * wz0[x] + 0.32 * wz1[x];

        data[ptr++] = (fbm * 255 + 0.5) | 0;
        data[ptr++] = (detail * 255 + 0.5) | 0;
        data[ptr++] = (Math.max(0, Math.min(1, wx)) * 255 + 0.5) | 0;
        data[ptr++] = (Math.max(0, Math.min(1, wz)) * 255 + 0.5) | 0;
      }
    }
  }

  return data;
}

function createCloudNoise3DTexture(size = 64): THREE.Data3DTexture {
  const data = generateCloudNoise3DData(size);
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export interface SkyAndWeatherSystem {
  group: THREE.Group;
  setCloudsEnabled: (enabled: boolean) => void;
  setQuality: (quality: GraphicsQuality) => void;
  setBiome: (biome: BiomeDefinition) => void;
  setSize: (drawingBufferWidth: number, drawingBufferHeight: number) => void;
  invalidateCloudHistory: () => void;
  getCloudLodTelemetry: () => CloudLodTelemetry;
  renderClouds: (
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    frameDeltaMs: number,
    dtSec: number,
    freezeLod?: boolean
  ) => void;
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
    vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    // Project onto exact far plane (z/w = 1.0) so hardware Early-Z skips every pixel
    // occluded by terrain, mountains, trees, stone walls, road, and bicycle cockpit.
    gl_Position = clipPos.xyww;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform sampler2D uCloudTaaTex;
  uniform sampler2D uSkyMap;
  uniform float uUseSkyMap;
  uniform float uSkyMapYawOffset;
  uniform float uSkyMapIntensity;
  uniform vec2 uViewportInvSize;
  uniform float uCloudsActive;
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
  uniform float uHotSunFactor;

  varying vec3 vWorldDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 dir = normalize(vWorldDir);

    // Equirectangular panoramic sky dome mode (e.g. Highland Night using qwantani_night_4k.webp)
    if (uUseSkyMap > 0.5) {
      float phi = atan(dir.z, dir.x) + uSkyMapYawOffset;
      float eqU = fract(phi / 6.28318530718 + 0.5);
      float eqV = asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265359 + 0.5;
      // uSkyMap uses SRGBColorSpace so hardware sampling already returns linear RGB
      vec3 linearCol = texture2D(uSkyMap, vec2(eqU, eqV)).rgb * uSkyMapIntensity;

      if (uCloudsActive > 0.5 && dir.y > 0.004) {
        vec2 screenUv = clamp(gl_FragCoord.xy * uViewportInvSize, vec2(0.001), vec2(0.999));
        vec4 cloudSample = texture2D(uCloudTaaTex, screenUv);
        vec3 cloudLinear = pow(max(cloudSample.rgb, vec3(0.0)), vec3(2.2)) * 0.88;
        linearCol = linearCol * (1.0 - clamp(cloudSample.a, 0.0, 1.0)) + cloudLinear;
      }

      gl_FragColor = vec4(linearCol, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    float h = clamp(dir.y, 0.0, 1.0);

    // 1. Native full-resolution three-band stylized sky gradient
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
    col = mix(col, uZenith, smoothstep(0.24, 0.85, h));

    // 2. Native full-resolution sun halo + crisp solar disk + hot summer corona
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
      float hazeN = 0.5 + 0.5 * sin(dir.x * 19.0 - uTime * 1.4) * cos(dir.z * 17.0 + uTime * 1.1);
      float shimmerWave = sin(dir.x * 46.0 + dir.z * 38.0 + uTime * 5.2 + hazeN * 4.5);
      float shimmer = (0.62 + 0.38 * shimmerWave) * band * uHotSunFactor;
      vec3 heatGlow = mix(vec3(0.96, 0.94, 0.84), vec3(1.0, 0.93, 0.74), pow(sunDot, 2.0));
      col = mix(col, heatGlow, shimmer * 0.26);
    }

    // 3. Native full-resolution moon halo + crisp full disk
    vec3 moonN = normalize(uMoonDir);
    float moonDot = max(dot(dir, moonN), 0.0);
    float moonGlow = pow(moonDot, 16.0) * 0.22;
    float moonDisk = smoothstep(0.9985, 0.9994, moonDot);
    col += vec3(0.84, 0.90, 1.0) * (moonGlow + moonDisk * 1.15) * uMoonOpacity;

    // 4. Native full-resolution twinkling stars (rendered behind clouds so clouds occlude them cleanly)
    if (uStarOpacity > 0.01 && dir.y > 0.08) {
      vec3 grid = dir * 130.0;
      vec3 cell = floor(grid);
      vec3 f = fract(grid) - 0.5;
      float rnd = hash(cell);
      if (rnd > 0.985) {
        float dist = length(f);
        float starDot = 1.0 - smoothstep(0.04, 0.24, dist);
        float twinkle = 0.72 + 0.28 * sin(uTime * 2.4 + rnd * 120.0);
        float horizonFade = smoothstep(0.08, 0.28, dir.y);
        col += vec3(0.95, 0.97, 1.0) * starDot * twinkle * horizonFade * uStarOpacity;
      }
    }

    // 5. Composite temporally upsampled (TAA) premultiplied volumetric clouds in a single lookup
    if (uCloudsActive > 0.5 && dir.y > 0.004) {
      vec2 screenUv = clamp(gl_FragCoord.xy * uViewportInvSize, vec2(0.001), vec2(0.999));
      vec4 cloudSample = texture2D(uCloudTaaTex, screenUv);
      col = col * (1.0 - clamp(cloudSample.a, 0.0, 1.0)) + cloudSample.rgb;
    }

    // Convert sRGB-authored sky + cloud radiance to calibrated scene-linear HDR space so
    // direct rendering (stationary) and EffectComposer/Bloom/MotionBlur (moving) pass
    // through the exact same ACES tone mapping + sRGB encoding with zero washout or fogging.
    vec3 linearCol = pow(max(col, vec3(0.0)), vec3(2.2)) * 0.88;
    gl_FragColor = vec4(linearCol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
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
 * Samples the exact world position and height on the encircling distant mountain ring
 * for any biome/route. Shared by createMountainRing, distant pine tree placement, and
 * sun-ray terrain occlusion so trees never float and sun rays hide behind peaks accurately.
 */
export function sampleMountainRingPoint(
  ang: number,
  rt: number,
  routeId: RouteId = 'dales'
): MountainRingSample {
  const innerR = 430;
  const outerR = 720;
  const rad = innerR + (outerR - innerR) * rt;
  const ridgeProfile = Math.sin(rt * Math.PI);

  const wave1 = Math.sin(ang * 3.0 + 0.7) * 0.5 + 0.5;
  const wave2 = Math.sin(ang * 7.0 - 1.3) * 0.5 + 0.5;
  const wave3 = Math.sin(ang * 13.0 + 2.4) * 0.5 + 0.5;
  const sharpPeak = Math.pow(Math.sin(ang * 5.0 + 1.15) * 0.5 + 0.5, 2.2);
  const subRidge = Math.abs(Math.sin(ang * 11.0 - 0.6 + rt * 1.4));
  const crag = 0.42 * wave1 + 0.30 * wave2 + 0.16 * wave3 + 0.12 * sharpPeak;

  // Dramatic flanking fells on left & right of northern valley opening (-Z)
  const valleyDip = Math.exp(-Math.pow(Math.sin(ang - Math.PI) * 2.2, 2)) * 0.42;
  const northBoost = Math.max(0, -Math.cos(ang)) * 0.72;
  const basePeakH = (48 + crag * 134 + northBoost * 56) * (1 - valleyDip) * ridgeProfile;

  const isHighland = isHighlandRoute(routeId);
  const heightScale =
    isHighland
      ? 1.32
      : routeId === 'winter'
        ? 1.24
        : routeId === 'coastal'
          ? 0.72
          : routeId === 'downtown'
            ? 0.16
            : 1.0;
  // Add dramatic rugged rocky ridges and serrated peaks on Highlands, Alpine Winter & high fells
  const cragLift =
    isHighland
      ? (sharpPeak * 28 + subRidge * 14) * Math.pow(ridgeProfile, 1.35)
      : routeId === 'winter'
        ? (sharpPeak * 24 + subRidge * 11) * Math.pow(ridgeProfile, 1.35)
        : routeId === 'dales'
          ? sharpPeak * 12 * Math.pow(ridgeProfile, 1.4)
          : 0;

  let peakH = (basePeakH + cragLift) * heightScale;
  let y = (routeId === 'downtown' ? -10 : -8) + peakH;

  const x = 110 + Math.sin(ang) * rad;
  const z = -60 + Math.cos(ang) * rad;

  // Open up the western ocean horizon on Coastal Cliff Lane so sea meets sky cleanly
  if (routeId === 'coastal') {
    const oceanMask = Math.max(0, Math.min(1, (85 - x) / 210));
    const smoothMask = oceanMask * oceanMask * (3 - 2 * oceanMask);
    y = y * (1 - smoothMask) + -26 * smoothMask;
    peakH = Math.max(0, peakH * (1 - smoothMask));
  }

  return { x, y, z, peakH };
}

function createMountainRing(): {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  applyBiome: (biome: BiomeDefinition) => void;
} {
  // Encircling distant mountain silhouette with craggy rocky summits & scree gullies (radius 430–720m)
  const radialSegs = 128;
  const heightSegs = 16;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= heightSegs; r++) {
    const rt = r / heightSegs;
    for (let a = 0; a <= radialSegs; a++) {
      const ang = (a / radialSegs) * Math.PI * 2;
      const sample = sampleMountainRingPoint(ang, rt, 'dales');
      positions.push(sample.x, sample.y, sample.z);
      colors.push(0.2, 0.35, 0.2);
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

  const colorLow = new THREE.Color('#3a6930');
  const colorMid = new THREE.Color('#2c522d');
  const colorRockDark = new THREE.Color('#52585e');
  const colorRockLight = new THREE.Color('#80878d');
  const tempCol = new THREE.Color();
  const rockCol = new THREE.Color();

  const rockStyleUniform = { value: 0.0 }; // 0 = granite/slate, 1 = chalk/limestone
  const snowStyleUniform = { value: 0.0 }; // 1 = alpine snow-draped winter peaks

  function applyBiome(biome?: BiomeDefinition) {
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const colAttr = geo.attributes.color as THREE.BufferAttribute;
    const routeId = biome?.id ?? 'dales';
    const isHighland = isHighlandRoute(routeId);
    snowStyleUniform.value = routeId === 'winter' ? 1.0 : 0.0;

    if (routeId === 'coastal') {
      colorLow.set('#3d663e');
      colorMid.set('#35563c');
      colorRockDark.set('#5f635b');
      colorRockLight.set('#8f8d80'); // Weathered coastal chalk & limestone cliffs
      rockStyleUniform.value = 1.0;
    } else if (isHighland) {
      colorLow.set('#445930'); // Olive-green highland glen floor
      colorMid.set('#4d4347'); // Heather & russet moor slopes
      colorRockDark.set('#34393f'); // Dark Scottish granite crags (Buachaille Etive Mor)
      colorRockLight.set('#63696f'); // Exposed stony summit granite & scree
      rockStyleUniform.value = 0.0;
    } else if (routeId === 'winter') {
      colorLow.set('#bed4e8'); // Shaded snow-draped lower alpine slopes
      colorMid.set('#dceaf7'); // Sunlit powdery snow flanks
      colorRockDark.set('#414c5a'); // Dramatic dark alpine granite ridges
      colorRockLight.set('#f1f7fe'); // Gleaming snow-capped alpine peaks
      rockStyleUniform.value = 0.0;
    } else if (routeId === 'autumn') {
      colorLow.set('#6c4724');
      colorMid.set('#573720');
      colorRockDark.set('#4c453e');
      colorRockLight.set('#6e675e');
      rockStyleUniform.value = 0.0;
    } else if (routeId === 'downtown') {
      colorLow.set('#545d68');
      colorMid.set('#616b78');
      colorRockDark.set('#4b5460');
      colorRockLight.set('#737e8c');
      rockStyleUniform.value = 0.0;
    } else {
      colorLow.set('#35632c');
      colorMid.set('#284c29');
      colorRockDark.set('#444a47'); // Yorkshire gritstone & dark limestone crags
      colorRockLight.set('#686e68');
      rockStyleUniform.value = 0.15;
    }

    let idx = 0;
    for (let r = 0; r <= heightSegs; r++) {
      const rt = r / heightSegs;
      for (let a = 0; a <= radialSegs; a++) {
        const ang = (a / radialSegs) * Math.PI * 2;
        const sample = sampleMountainRingPoint(ang, rt, routeId);
        posAttr.setXYZ(idx, sample.x, sample.y, sample.z);

        // Rich multi-band mountain coloring: lush base -> mid heather/fell -> exposed rocky stony summit & scree
        const peakNorm = isHighland ? 165 : routeId === 'coastal' ? 98 : 138;
        const hFrac = Math.min(1, Math.max(0, sample.peakH / peakNorm));
        const screeStreak =
          Math.sin(ang * 23.0 + rt * 5.2) * 0.5 + 0.5;
        const cragPatch =
          Math.cos(ang * 17.0 - rt * 8.4) * 0.5 + 0.5;

        if (hFrac < 0.46) {
          tempCol.copy(colorLow).lerp(colorMid, hFrac / 0.46);
        } else {
          tempCol.copy(colorMid);
        }

        // Rocky exposed summit threshold (strongest on Highland stony mountain tops, subtle on high Dales crags)
        const rockStart = isHighland ? 0.34 : routeId === 'dales' ? 0.62 : 0.72;
        const rockWeight = Math.min(
          1,
          Math.max(0, (hFrac - rockStart) / (1.0 - rockStart))
        );
        const rockSmooth = rockWeight * rockWeight * (3 - 2 * rockWeight);
        // Add scree chutes extending partway down Highland valleys
        const screeFactor =
          isHighland
            ? Math.max(0, (hFrac - 0.24) * 1.1) * Math.pow(screeStreak, 3.2) * 0.65
            : 0;
        const totalRock = Math.min(1, rockSmooth * (isHighland ? 0.94 : 0.55) + screeFactor);

        rockCol.copy(colorRockDark).lerp(colorRockLight, 0.24 + cragPatch * 0.5 + screeStreak * 0.18);
        tempCol.lerp(rockCol, totalRock);

        colAttr.setXYZ(idx, tempCol.r, tempCol.g, tempCol.b);
        idx++;
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    geo.computeVertexNormals();
  }

  applyBiome();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    // Storybook low-poly pass: faceted mountain ring like the inspiration
    // landscapes; height/slope colour banding above does the painting.
    flatShading: true,
  });

  // Procedural world-space stony granite crags, horizontal rock strata, alpine snow peaks & scree ridges
  mat.customProgramCacheKey = () => 'mountain-ring-rock-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMountainRockStyle = rockStyleUniform;
    shader.uniforms.uMountainSnowStyle = snowStyleUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vMtnWorldPos;
         varying vec3 vMtnWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vec4 mtnWp = modelMatrix * vec4(transformed, 1.0);
         vMtnWorldPos = mtnWp.xyz;
         vMtnWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uMountainRockStyle;
         uniform float uMountainSnowStyle;
         varying vec3 vMtnWorldPos;
         varying vec3 vMtnWorldNormal;

         float mtnHash(vec2 p) {
           p = fract(p * vec2(127.1, 311.7));
           p += dot(p, p + 34.5);
           return fract(p.x * p.y);
         }
         float mtnNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(mtnHash(i), mtnHash(i + vec2(1.0, 0.0)), u.x),
             mix(mtnHash(i + vec2(0.0, 1.0)), mtnHash(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float mtnSlope = clamp(1.0 - vMtnWorldNormal.y, 0.0, 1.0);
         float mtnAlt = smoothstep(52.0, 132.0, vMtnWorldPos.y);
         float rockMask = clamp(smoothstep(0.14, 0.38, mtnSlope) * 0.72 + mtnAlt * 0.62, 0.0, 1.0);
         // Craggy granite facets + layered strata + alpine scree grain (true linear RGB so hills never turn white)
         float cragA = mtnNoise(vMtnWorldPos.xz * 0.032 + vec2(0.0, vMtnWorldPos.y * 0.065));
         float cragB = mtnNoise(vMtnWorldPos.xz * 0.095 - vec2(vMtnWorldPos.y * 0.11, 0.0));
         float strata = sin(vMtnWorldPos.y * 0.42 + cragA * 4.5) * 0.5 + 0.5;
         float rockyTex = cragA * 0.5 + cragB * 0.35 + strata * 0.15;
         vec3 graniteDark = vec3(0.038, 0.044, 0.052);
         vec3 graniteLight = vec3(0.165, 0.175, 0.182);
         vec3 chalkDark = vec3(0.13, 0.135, 0.118);
         vec3 chalkLight = vec3(0.32, 0.31, 0.265);
         vec3 rockBase = mix(
           mix(graniteDark, graniteLight, smoothstep(0.18, 0.85, rockyTex)),
           mix(chalkDark, chalkLight, smoothstep(0.22, 0.82, rockyTex)),
           uMountainRockStyle
         );
         // Crevice darkening inside gullies so peaks have crisp rocky relief
         float crevice = mix(0.74, 1.15, smoothstep(0.15, 0.85, cragB));
         if (uMountainSnowStyle > 0.5) {
           // Alpine Winter peaks: bright snow-blanketed faces with exposed dark granite cliffs on sheer slopes
           float cliffFace = smoothstep(0.26, 0.48, mtnSlope + (cragB - 0.5) * 0.14);
           vec3 alpineSnow = mix(vec3(0.56, 0.68, 0.80), vec3(0.84, 0.90, 0.97), smoothstep(0.2, 0.85, cragA + mtnAlt * 0.25));
           diffuseColor.rgb = mix(alpineSnow, rockBase * crevice * 1.12, cliffFace * 0.78);
         } else {
           diffuseColor.rgb = mix(diffuseColor.rgb * mix(0.84, 1.12, cragA), rockBase * crevice, rockMask * 0.72);
         }`
      );
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return { mesh, mat, applyBiome };
}

export function createSkyAndWeatherSystem(
  initialQuality: GraphicsQuality = 'high',
  renderer?: THREE.WebGLRenderer,
  initialDrawingWidth = 1280,
  initialDrawingHeight = 720,
  isSoftwareGl = false
): SkyAndWeatherSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Pre-baked Seamless 3D Cloud Noise LUT + Low-Res TAA Upsampling + Adaptive Frame-Time LOD
  const cloudNoise3DTex = createCloudNoise3DTexture(64);
  disposables.push(cloudNoise3DTex);

  let currentQuality: GraphicsQuality = initialQuality;
  const lodController = new AdaptiveCloudLodController(isSoftwareGl);
  const _drawSize = new THREE.Vector2(initialDrawingWidth, initialDrawingHeight);

  const sharedCloudUniforms: SharedCloudShaderUniforms = {
    uCloudNoise3D: { value: cloudNoise3DTex },
    uHorizon: { value: new THREE.Color(0xc2ebfc) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.75, -0.5) },
    uSunColor: { value: new THREE.Color(0xfff5d8) },
    uSunOpacity: { value: 1.0 },
    uMoonDir: { value: new THREE.Vector3(-0.4, 0.5, 0.5) },
    uMoonOpacity: { value: 0.0 },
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
    uCloudColorTop: { value: new THREE.Color(0xffffff) },
    uCloudColorBottom: { value: new THREE.Color(0xbcd0ea) },
  };

  let taaPipeline: VolumetricCloudTaaPipeline | null = null;
  if (renderer) {
    renderer.getDrawingBufferSize(_drawSize);
    taaPipeline = createVolumetricCloudTaaPipeline(
      renderer,
      sharedCloudUniforms,
      Math.max(2, _drawSize.x || initialDrawingWidth),
      Math.max(2, _drawSize.y || initialDrawingHeight),
      initialQuality
    );
    disposables.push(taaPipeline);
  }

  // 1×1 fallback texture keeps uSkyMap bound cleanly on procedural-sky routes with zero WebGL warnings
  const fallbackSkyTex = new THREE.DataTexture(new Uint8Array([12, 18, 34, 255]), 1, 1);
  fallbackSkyTex.colorSpace = THREE.SRGBColorSpace;
  fallbackSkyTex.needsUpdate = true;
  disposables.push(fallbackSkyTex);

  const skyTextureLoader = new THREE.TextureLoader();
  const loadedSkyTextures = new Map<string, THREE.Texture>();
  let activeSkyTexturePath: string | null = null;
  let skyDisposed = false;

  const skyUniforms = {
    uCloudTaaTex: { value: taaPipeline ? taaPipeline.getTexture() : null },
    uSkyMap: { value: fallbackSkyTex as THREE.Texture },
    uUseSkyMap: { value: 0.0 },
    uSkyMapYawOffset: { value: 0.0 },
    uSkyMapIntensity: { value: 1.12 },
    uViewportInvSize: {
      value: new THREE.Vector2(
        1 / Math.max(1, _drawSize.x || initialDrawingWidth),
        1 / Math.max(1, _drawSize.y || initialDrawingHeight)
      ),
    },
    uCloudsActive: { value: 0.0 },
    uZenith: { value: new THREE.Color(0x1f8ff2) },
    uMid: { value: new THREE.Color(0x5cc7fc) },
    uHorizon: sharedCloudUniforms.uHorizon,
    uSunDir: sharedCloudUniforms.uSunDir,
    uSunColor: sharedCloudUniforms.uSunColor,
    uSunOpacity: sharedCloudUniforms.uSunOpacity,
    uMoonDir: sharedCloudUniforms.uMoonDir,
    uMoonOpacity: sharedCloudUniforms.uMoonOpacity,
    uStarOpacity: { value: 0.0 },
    uTime: { value: 0 },
    uHotSunFactor: { value: 0.0 },
  };
  let cloudDriftPhase = 0;
  let cloudMorphPhase = 0;
  let cloudsEnabled = true;
  let lastWeather: WeatherMode | undefined;
  let lastTimeOfDay: number | undefined;
  let lastLightningFlash = 0;

  const skyGeo = new THREE.SphereGeometry(920, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    fog: false,
    toneMapped: true,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  // Render LAST in the opaque pass so terrain, mountains, trees, walls & bike write depth first,
  // enabling Hardware Early-Z to skip sky & cloud compositing on all occluded pixels.
  skyMesh.renderOrder = 1000;
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. Distant Fell Mountain Ring (static geometry: freeze world matrix for zero per-frame CPU overhead)
  const { mesh: mountainMesh, mat: mountainMat, applyBiome: applyMountainBiome } = createMountainRing();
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

  // 4. Camera-Anchored GPU Drifting Snowflakes (Alpine Winter route, zero per-frame CPU loop!)
  let activeRouteId: RouteId = 'dales';
  const MAX_SNOWFLAKES = 1300;
  const SNOW_BOX_X = 48;
  const SNOW_BOX_Y = 22;
  const SNOW_BOX_Z = 48;

  const snowBaseQuad = new THREE.PlaneGeometry(1, 1);
  const snowInstGeo = new THREE.InstancedBufferGeometry();
  snowInstGeo.index = snowBaseQuad.index;
  snowInstGeo.attributes.position = snowBaseQuad.attributes.position;
  snowInstGeo.attributes.uv = snowBaseQuad.attributes.uv;
  snowBaseQuad.dispose();

  const snowOffsets = new Float32Array(MAX_SNOWFLAKES * 3);
  const snowSeeds = new Float32Array(MAX_SNOWFLAKES * 4);
  for (let i = 0; i < MAX_SNOWFLAKES; i++) {
    const h0 = Math.abs(Math.sin(i * 12.9898 + 1.13) * 43758.5453) % 1;
    const h1 = Math.abs(Math.sin(i * 78.233 + 3.71) * 43758.5453) % 1;
    const h2 = Math.abs(Math.sin(i * 37.719 + 7.29) * 43758.5453) % 1;
    const h3 = Math.abs(Math.sin(i * 93.173 + 5.17) * 43758.5453) % 1;
    snowOffsets[i * 3] = (h0 - 0.5) * SNOW_BOX_X;
    snowOffsets[i * 3 + 1] = (h1 - 0.5) * SNOW_BOX_Y;
    snowOffsets[i * 3 + 2] = (h2 - 0.5) * SNOW_BOX_Z;
    // x: fall speed multiplier, y: flake size (m), z: swirl phase, w: spin rate
    snowSeeds[i * 4] = 0.72 + h3 * 0.62;
    snowSeeds[i * 4 + 1] = 0.055 + Math.pow(h1, 1.45) * 0.095;
    snowSeeds[i * 4 + 2] = h0 * Math.PI * 2;
    snowSeeds[i * 4 + 3] = (h2 - 0.5) * 3.2;
  }
  snowInstGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(snowOffsets, 3));
  snowInstGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(snowSeeds, 4));
  snowInstGeo.instanceCount = 0;

  const snowUniforms = {
    uAnchor: { value: new THREE.Vector3() },
    uSnowTravel: { value: new THREE.Vector3() },
    uBoxSize: { value: new THREE.Vector3(SNOW_BOX_X, SNOW_BOX_Y, SNOW_BOX_Z) },
    uTime: { value: 0 },
    uSwirl: { value: 1.0 },
    uOpacity: { value: 0.0 },
    uSnowColor: { value: new THREE.Color(0xf6fbff) },
  };

  const SNOW_VERT = /* glsl */ `
    attribute vec3 aOffset;
    attribute vec4 aSeed;

    uniform vec3 uAnchor;
    uniform vec3 uSnowTravel;
    uniform vec3 uBoxSize;
    uniform float uTime;
    uniform float uSwirl;

    varying vec2 vUv;
    varying float vFade;
    varying float vSpin;

    void main() {
      vUv = uv;
      vSpin = uTime * aSeed.w + aSeed.z;

      vec3 halfBox = uBoxSize * 0.5;
      vec3 drift = vec3(
        uSnowTravel.x * (0.78 + aSeed.x * 0.36),
        -uSnowTravel.y * aSeed.x,
        uSnowTravel.z * (0.78 + aSeed.x * 0.36)
      );
      vec3 rel = aOffset + drift - uAnchor;
      rel.x += sin(uTime * 1.15 * uSwirl + aSeed.z) * 0.92 + cos(uTime * 0.62 + aSeed.z * 2.1) * 0.42;
      rel.z += cos(uTime * 0.98 * uSwirl + aSeed.z * 1.41) * 0.92;
      vec3 wrapped = mod(rel + halfBox, uBoxSize) - halfBox;
      vec3 worldCenter = uAnchor + wrapped;

      // Smooth fade at outer box rim and right next to camera lens so flakes never pop
      float edgeDist = max(abs(wrapped.x) / halfBox.x, abs(wrapped.z) / halfBox.z);
      float yEdge = abs(wrapped.y) / halfBox.y;
      float boxFade = (1.0 - smoothstep(0.76, 1.0, edgeDist)) * (1.0 - smoothstep(0.78, 1.0, yEdge));
      float camDist = length(cameraPosition - worldCenter);
      float nearFade = smoothstep(1.15, 2.85, camDist);
      vFade = boxFade * nearFade;

      // View-aligned billboard quad
      vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      float sz = aSeed.y;
      vec3 worldPos = worldCenter + (camRight * position.x + camUp * position.y) * sz;

      gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
    }
  `;

  const SNOW_FRAG = /* glsl */ `
    uniform float uOpacity;
    uniform vec3 uSnowColor;

    varying vec2 vUv;
    varying float vFade;
    varying float vSpin;

    void main() {
      vec2 p = vUv - 0.5;
      float r = length(p);
      if (r > 0.5) discard;

      // Soft powder halo + delicate 6-fold crystalline snowflake star glint
      float c = cos(vSpin);
      float s = sin(vSpin);
      vec2 rp = mat2(c, -s, s, c) * p;
      float ang = atan(rp.y, rp.x);
      float hexStar = 0.5 + 0.5 * cos(ang * 6.0);
      float core = 1.0 - smoothstep(0.06, 0.34, r);
      float rays = (1.0 - smoothstep(0.14, 0.48, r)) * pow(hexStar, 2.2) * 0.65;
      float softBokeh = (1.0 - smoothstep(0.0, 0.5, r)) * 0.55;

      float alpha = clamp(core + rays + softBokeh, 0.0, 1.0) * vFade * uOpacity;
      if (alpha < 0.015) discard;

      gl_FragColor = vec4(uSnowColor, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;

  const snowMat = new THREE.ShaderMaterial({
    vertexShader: SNOW_VERT,
    fragmentShader: SNOW_FRAG,
    uniforms: snowUniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const snowMesh = new THREE.Mesh(snowInstGeo, snowMat);
  snowMesh.name = 'AlpineDriftingSnowflakes';
  snowMesh.visible = false;
  snowMesh.frustumCulled = false;
  snowMesh.renderOrder = 14;
  group.add(snowMesh);
  disposables.push(snowInstGeo, snowMat);

  let snowTravelX = 0;
  let snowTravelY = 0;
  let snowTravelZ = 0;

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
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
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

    // On the 24.5km straight Test Route, keep the encircling horizon hills centered on the rider
    if (activeRouteId === 'test') {
      mountainMesh.position.set(carPos.x - 110, carPos.y - 14, carPos.z + 40);
      mountainMesh.updateMatrix();
    } else if (
      mountainMesh.position.x !== 0 ||
      mountainMesh.position.y !== 0 ||
      mountainMesh.position.z !== 0
    ) {
      mountainMesh.position.set(0, 0, 0);
      mountainMesh.updateMatrix();
    }

    const skyCloudParams = computeSkyCloudLayerParams(
      weather,
      atmo.windStrength,
      atmo.cloudCoverage
    );
    const volCloud = computeVolumetricCloudUniforms(weather, timeOfDay, atmo, lightningFlash);
    cloudDriftPhase += dt * skyCloudParams.driftSpeed;
    cloudMorphPhase += dt * volCloud.morphSpeed;

    // Reset temporal cloud history cleanly when weather switches or time of day is scrubbed abruptly
    if (
      lastWeather !== weather ||
      (timeOfDay !== undefined &&
        lastTimeOfDay !== undefined &&
        Math.min(Math.abs(timeOfDay - lastTimeOfDay), 24 - Math.abs(timeOfDay - lastTimeOfDay)) > 0.25)
    ) {
      taaPipeline?.invalidateHistory();
    }
    lastWeather = weather;
    lastTimeOfDay = timeOfDay;
    lastLightningFlash = lightningFlash;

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
    skyUniforms.uHotSunFactor.value =
      weather === 'sunny' ? THREE.MathUtils.clamp((atmo.daylightFactor - 0.32) / 0.55, 0, 1) : 0;

    sharedCloudUniforms.uDaylightFactor.value = atmo.daylightFactor;
    sharedCloudUniforms.uCloudDrift.value = cloudDriftPhase;
    sharedCloudUniforms.uCloudMorph.value = cloudMorphPhase;
    sharedCloudUniforms.uCloudCoverage.value = cloudsEnabled ? volCloud.coverage : 0;
    sharedCloudUniforms.uCloudLayerOpacity.value = cloudsEnabled ? skyCloudParams.layerOpacity : 0;
    sharedCloudUniforms.uCloudDensity.value = volCloud.density;
    sharedCloudUniforms.uCloudBase.value = volCloud.altitudeBase;
    sharedCloudUniforms.uCloudTop.value = volCloud.altitudeTop;
    sharedCloudUniforms.uCloudBillowScale.value = volCloud.billowScale;
    sharedCloudUniforms.uCloudTurbulence.value = volCloud.turbulence;
    sharedCloudUniforms.uCloudSilverLining.value = volCloud.silverLining;
    sharedCloudUniforms.uCirrusOpacity.value = cloudsEnabled ? volCloud.cirrusOpacity : 0;
    sharedCloudUniforms.uTwilightWarmth.value = volCloud.twilightWarmth;
    sharedCloudUniforms.uTwilightTint.value.setRGB(
      volCloud.twilightTint.r,
      volCloud.twilightTint.g,
      volCloud.twilightTint.b
    );
    sharedCloudUniforms.uLightningFlash.value = volCloud.lightningGlow;
    sharedCloudUniforms.uStormFactor.value = skyCloudParams.stormIntensity;
    sharedCloudUniforms.uCloudColorTop.value.setRGB(
      atmo.cloudColorTop.r,
      atmo.cloudColorTop.g,
      atmo.cloudColorTop.b
    );
    sharedCloudUniforms.uCloudColorBottom.value.setRGB(
      atmo.cloudColorBottom.r,
      atmo.cloudColorBottom.g,
      atmo.cloudColorBottom.b
    );


    // Precipitation update: Alpine Winter uses camera-anchored drifting snowflakes instead of liquid rain
    if (activeRouteId === 'winter') {
      rainLines.visible = false;
      const snowParams = computeWinterSnowfallParams(weather, atmo.windStrength);
      const qualityCap =
        currentQuality === 'high' ? 1300 : currentQuality === 'medium' ? 820 : 420;
      const targetFlakes = Math.round(qualityCap * snowParams.density);
      snowInstGeo.instanceCount = targetFlakes;
      snowMesh.visible = targetFlakes > 0;

      if (targetFlakes > 0) {
        snowTravelX += snowParams.windDrift * 0.82 * dt;
        snowTravelY += snowParams.fallSpeed * dt;
        snowTravelZ += snowParams.windDrift * 0.52 * dt;
        // Keep floating-point travel bounded smoothly inside wrap periods
        if (Math.abs(snowTravelX) > SNOW_BOX_X * 16) snowTravelX %= SNOW_BOX_X;
        if (Math.abs(snowTravelY) > SNOW_BOX_Y * 32) snowTravelY %= SNOW_BOX_Y;
        if (Math.abs(snowTravelZ) > SNOW_BOX_Z * 16) snowTravelZ %= SNOW_BOX_Z;

        snowUniforms.uAnchor.value.set(carPos.x, carPos.y + 4.5, carPos.z);
        snowUniforms.uSnowTravel.value.set(snowTravelX, snowTravelY, snowTravelZ);
        snowUniforms.uTime.value = elapsed;
        snowUniforms.uSwirl.value = snowParams.swirlSpeed;
        snowUniforms.uOpacity.value = snowParams.opacity;
        // Tint snowflakes subtly cool-blue under moonlight/dusk vs crisp bright white in winter daylight
        const daySnow = THREE.MathUtils.clamp(atmo.daylightFactor, 0.28, 1.0);
        snowUniforms.uSnowColor.value.setRGB(
          THREE.MathUtils.lerp(0.62, 0.98, daySnow),
          THREE.MathUtils.lerp(0.74, 0.99, daySnow),
          THREE.MathUtils.lerp(0.92, 1.0, daySnow)
        );
      }
    } else {
      snowMesh.visible = false;
      // Rain particle update on non-winter routes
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
      const prev = cloudsEnabled;
      cloudsEnabled = enabled;
      if (!enabled) {
        sharedCloudUniforms.uCloudCoverage.value = 0;
        sharedCloudUniforms.uCloudLayerOpacity.value = 0;
        sharedCloudUniforms.uCirrusOpacity.value = 0;
        skyUniforms.uCloudsActive.value = 0;
        taaPipeline?.invalidateHistory();
      } else if (!prev) {
        taaPipeline?.invalidateHistory();
      }
    },
    setQuality: (quality: GraphicsQuality) => {
      if (currentQuality !== quality) {
        currentQuality = quality;
        taaPipeline?.invalidateHistory();
      }
    },
    setBiome: (biome: BiomeDefinition) => {
      activeRouteId = biome.id;
      applyMountainBiome(biome);

      const requestedSkyPath = biome.skyTexture ?? null;
      activeSkyTexturePath = requestedSkyPath;
      if (!requestedSkyPath) {
        skyUniforms.uUseSkyMap.value = 0.0;
        skyUniforms.uSkyMap.value = fallbackSkyTex;
        return;
      }

      const cached = loadedSkyTextures.get(requestedSkyPath);
      if (cached) {
        skyUniforms.uSkyMap.value = cached;
        skyUniforms.uUseSkyMap.value = 1.0;
        return;
      }

      // Show procedural night sky seamlessly until async 4K panorama finishes decoding
      skyUniforms.uUseSkyMap.value = 0.0;
      const baseUrl =
        typeof import.meta !== 'undefined' &&
        (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL
          ? (import.meta as unknown as { env?: { BASE_URL?: string } }).env!.BASE_URL!
          : '/';
      const resolvedUrl = resolvePackAssetUrl(baseUrl, '', requestedSkyPath);
      skyTextureLoader.load(
        resolvedUrl,
        (tex) => {
          if (skyDisposed) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          // Linear filtering without mipmaps avoids any equirectangular seam artifact at atan(z, x) wrap
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = false;
          tex.needsUpdate = true;
          loadedSkyTextures.set(requestedSkyPath, tex);
          if (activeSkyTexturePath === requestedSkyPath) {
            skyUniforms.uSkyMap.value = tex;
            skyUniforms.uUseSkyMap.value = 1.0;
          }
        },
        undefined,
        () => {
          // Keep procedural fallback if image fails to load
        }
      );
    },
    setSize: (drawingBufferWidth: number, drawingBufferHeight: number) => {
      const w = Math.max(2, Math.floor(drawingBufferWidth));
      const h = Math.max(2, Math.floor(drawingBufferHeight));
      skyUniforms.uViewportInvSize.value.set(1 / w, 1 / h);
      taaPipeline?.setSize(w, h);
    },
    invalidateCloudHistory: () => {
      taaPipeline?.invalidateHistory();
    },
    getCloudLodTelemetry: () => lodController.getTelemetry(currentQuality),
    renderClouds: (
      ren: THREE.WebGLRenderer,
      camera: THREE.PerspectiveCamera,
      frameDeltaMs: number,
      dtSec: number,
      freezeLod = false
    ) => {
      if (!taaPipeline) {
        skyUniforms.uCloudsActive.value = 0;
        return;
      }
      ren.getDrawingBufferSize(_drawSize);
      const drawW = Math.max(2, _drawSize.x);
      const drawH = Math.max(2, _drawSize.y);
      skyUniforms.uViewportInvSize.value.set(1 / drawW, 1 / drawH);
      taaPipeline.setSize(drawW, drawH);

      const lodSettings = lodController.update(
        frameDeltaMs,
        dtSec,
        currentQuality,
        freezeLod
      );
      // Keep panoramic night sky textures crystal clear on Clear/Sunny weather; only draw clouds in overcast/wet presets
      const hideCloudsForClearPanorama =
        skyUniforms.uUseSkyMap.value > 0.5 &&
        (lastWeather === 'clear' || lastWeather === 'sunny' || lastWeather === undefined);
      const cloudsActive =
        !hideCloudsForClearPanorama &&
        cloudsEnabled &&
        sharedCloudUniforms.uCloudLayerOpacity.value > 0.01 &&
        (sharedCloudUniforms.uCloudCoverage.value > 0.01 ||
          sharedCloudUniforms.uCirrusOpacity.value > 0.01);

      if (!cloudsActive) {
        skyUniforms.uCloudsActive.value = 0;
        taaPipeline.render(ren, camera, false, lodSettings, lastLightningFlash);
        return;
      }

      const resolvedTex = taaPipeline.render(
        ren,
        camera,
        true,
        lodSettings,
        lastLightningFlash
      );
      skyUniforms.uCloudTaaTex.value = resolvedTex;
      skyUniforms.uCloudsActive.value = 1.0;
    },
    update,
    dispose: () => {
      skyDisposed = true;
      loadedSkyTextures.forEach((tex) => tex.dispose());
      loadedSkyTextures.clear();
      disposables.forEach((d) => d.dispose());
    },
  };
}
