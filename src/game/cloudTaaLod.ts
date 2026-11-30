import * as THREE from 'three';
import type { GraphicsQuality } from './types';

export type CloudLodTier = 0 | 1 | 2;

export interface CloudLodSettings {
  /** Active LOD tier: 0 = Full, 1 = Reduced (<40 FPS), 2 = Ultra-Fast (<29 FPS) */
  tier: CloudLodTier;
  /** Offscreen raw volumetric raymarch resolution scale relative to drawing buffer */
  rawResolutionScale: number;
  /** Offscreen TAA temporal upsampling history buffer scale relative to drawing buffer */
  taaResolutionScale: number;
  /** Dynamic volumetric raymarch step count */
  marchSteps: number;
  /** Dynamic directional light-march step count (1 or 2) */
  lightSteps: number;
  /** Raw cloud pass update cadence (1 = every frame, 2 = every 2nd frame while TAA reprojects every frame) */
  updateInterval: 1 | 2;
}

export interface CloudLodTelemetry {
  tier: CloudLodTier;
  rawResolutionScale: number;
  taaResolutionScale: number;
  marchSteps: number;
  lightSteps: number;
  updateInterval: 1 | 2;
  smoothedFps: number;
}

/**
 * 8-sample Halton(2, 3) sub-pixel jitter sequence in [-0.5, +0.5] texels.
 * Combined with golden-ratio ray-depth phase cycling, temporal upsampling
 * reconstructs crisp high-resolution volumetric cloud silhouettes from a
 * fraction of the native screen pixels.
 */
export const HALTON_2_3_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0.0, 0.0],
  [0.5 - 0.5, 1 / 3 - 0.5],
  [0.25 - 0.5, 2 / 3 - 0.5],
  [0.75 - 0.5, 1 / 9 - 0.5],
  [0.125 - 0.5, 4 / 9 - 0.5],
  [0.625 - 0.5, 7 / 9 - 0.5],
  [0.375 - 0.5, 2 / 9 - 0.5],
  [0.875 - 0.5, 5 / 9 - 0.5],
];

export const CLOUD_LOD_FPS_DROP_THRESHOLD = 40; // < 40 FPS (frame time > 25.0 ms) triggers Tier 1 LOD
export const CLOUD_LOD_FPS_CRITICAL_THRESHOLD = 29; // < 29 FPS (frame time > 34.48 ms) triggers Tier 2 LOD
export const CLOUD_LOD_FPS_RECOVER_TIER0 = 45; // Hysteresis recovery back to Tier 0 (> 45 FPS)
export const CLOUD_LOD_FPS_RECOVER_TIER1 = 33; // Hysteresis recovery from Tier 2 back to Tier 1 (> 33 FPS)

export const CLOUD_MAX_RAW_SCALE = 0.5;
export const CLOUD_MAX_TAA_SCALE = 0.75;

/**
 * Computes deterministic sub-pixel jitter offsets in UV and NDC spaces for the given
 * temporal frame index and active raw cloud buffer dimensions.
 */
export function getCloudTaaJitter(
  frameIndex: number,
  rawWidth: number,
  rawHeight: number
): { uvX: number; uvY: number; ndcX: number; ndcY: number; temporalPhase: number } {
  const safeW = Math.max(1, rawWidth);
  const safeH = Math.max(1, rawHeight);
  const [hx, hy] = HALTON_2_3_OFFSETS[Math.abs(frameIndex) % HALTON_2_3_OFFSETS.length];
  const uvX = hx / safeW;
  const uvY = hy / safeH;
  return {
    uvX,
    uvY,
    ndcX: uvX * 2.0,
    ndcY: uvY * 2.0,
    temporalPhase: (Math.abs(frameIndex) * 0.61803398875) % 1,
  };
}

/**
 * Pure deterministic mapping from Graphics Quality preset and dynamic Frame-Time LOD tier
 * to volumetric cloud resolution scales, raymarch step counts, and temporal update cadence.
 */
export function computeCloudLodSettings(
  quality: GraphicsQuality,
  tier: CloudLodTier
): CloudLodSettings {
  const taaScale = quality === 'high' ? 0.75 : quality === 'medium' ? 0.65 : 0.55;

  if (tier === 2) {
    return {
      tier: 2,
      rawResolutionScale: 0.26,
      taaResolutionScale: Math.min(taaScale, 0.55),
      marchSteps: 5,
      lightSteps: 1,
      updateInterval: 2,
    };
  }

  if (tier === 1) {
    if (quality === 'low') {
      return {
        tier: 1,
        rawResolutionScale: 0.3,
        taaResolutionScale: taaScale,
        marchSteps: 5,
        lightSteps: 1,
        updateInterval: 1,
      };
    }
    if (quality === 'medium') {
      return {
        tier: 1,
        rawResolutionScale: 0.34,
        taaResolutionScale: taaScale,
        marchSteps: 6,
        lightSteps: 1,
        updateInterval: 1,
      };
    }
    return {
      tier: 1,
      rawResolutionScale: 0.36,
      taaResolutionScale: taaScale,
      marchSteps: 7,
      lightSteps: 1,
      updateInterval: 1,
    };
  }

  // Tier 0: Full target quality (FPS >= 40)
  if (quality === 'low') {
    return {
      tier: 0,
      rawResolutionScale: 0.4,
      taaResolutionScale: taaScale,
      marchSteps: 6,
      lightSteps: 1,
      updateInterval: 1,
    };
  }
  if (quality === 'medium') {
    return {
      tier: 0,
      rawResolutionScale: 0.45,
      taaResolutionScale: taaScale,
      marchSteps: 8,
      lightSteps: 2,
      updateInterval: 1,
    };
  }
  return {
    tier: 0,
    rawResolutionScale: 0.5,
    taaResolutionScale: taaScale,
    marchSteps: 10,
    lightSteps: 2,
    updateInterval: 1,
  };
}

/**
 * Hysteresis-stabilized frame-time LOD controller for volumetric clouds.
 * Automatically lowers cloud resolution & sampling frequency when FPS falls below 40,
 * escalates to half-rate temporal updates below 29 FPS, and smoothly restores quality
 * once frame rate recovers above hysteresis thresholds (45 FPS / 33 FPS).
 */
export class AdaptiveCloudLodController {
  private tier: CloudLodTier = 0;
  private emaFrameMs = 16.67;
  private warmupFrames = 0;
  private degradeAccumSec = 0;
  private recoverAccumSec = 0;
  private readonly disabled: boolean;

  constructor(disabled = false) {
    this.disabled = disabled;
  }

  reset(): void {
    this.tier = 0;
    this.emaFrameMs = 16.67;
    this.warmupFrames = 0;
    this.degradeAccumSec = 0;
    this.recoverAccumSec = 0;
  }

  getTier(): CloudLodTier {
    return this.tier;
  }

  getSmoothedFps(): number {
    return Math.round(1000 / Math.max(1, this.emaFrameMs));
  }

  update(
    frameDeltaMs: number,
    dtSec: number,
    quality: GraphicsQuality,
    frozen = false
  ): CloudLodSettings {
    if (this.disabled || frozen || dtSec <= 0) {
      return computeCloudLodSettings(quality, this.tier);
    }

    const clampedMs = Math.max(4, Math.min(120, frameDeltaMs));
    if (this.warmupFrames < 8) {
      this.warmupFrames++;
      this.emaFrameMs = this.warmupFrames === 1 ? clampedMs : this.emaFrameMs * 0.7 + clampedMs * 0.3;
      return computeCloudLodSettings(quality, this.tier);
    }

    // Smooth ~0.4s exponential moving average ignores single-frame GC/tab-switch hiccups
    const alpha = 1 - Math.exp(-dtSec * 2.5);
    this.emaFrameMs += (clampedMs - this.emaFrameMs) * alpha;

    const dropMs = 1000 / CLOUD_LOD_FPS_DROP_THRESHOLD; // 25.0 ms (40 FPS)
    const criticalMs = 1000 / CLOUD_LOD_FPS_CRITICAL_THRESHOLD; // 34.48 ms (29 FPS)
    const recover0Ms = 1000 / CLOUD_LOD_FPS_RECOVER_TIER0; // 22.22 ms (45 FPS)
    const recover1Ms = 1000 / CLOUD_LOD_FPS_RECOVER_TIER1; // 30.30 ms (33 FPS)

    if (this.tier === 0) {
      if (this.emaFrameMs > dropMs) {
        this.degradeAccumSec += dtSec;
        if (this.degradeAccumSec >= 0.45) {
          this.tier = 1;
          this.degradeAccumSec = 0;
          this.recoverAccumSec = 0;
        }
      } else {
        this.degradeAccumSec = Math.max(0, this.degradeAccumSec - dtSec * 1.5);
      }
    } else if (this.tier === 1) {
      if (this.emaFrameMs > criticalMs) {
        this.degradeAccumSec += dtSec;
        this.recoverAccumSec = 0;
        if (this.degradeAccumSec >= 0.55) {
          this.tier = 2;
          this.degradeAccumSec = 0;
        }
      } else if (this.emaFrameMs < recover0Ms) {
        this.recoverAccumSec += dtSec;
        this.degradeAccumSec = 0;
        if (this.recoverAccumSec >= 1.2) {
          this.tier = 0;
          this.recoverAccumSec = 0;
        }
      } else {
        this.degradeAccumSec = Math.max(0, this.degradeAccumSec - dtSec);
        this.recoverAccumSec = Math.max(0, this.recoverAccumSec - dtSec);
      }
    } else {
      // tier === 2
      if (this.emaFrameMs < recover1Ms) {
        this.recoverAccumSec += dtSec;
        if (this.recoverAccumSec >= 1.2) {
          this.tier = 1;
          this.recoverAccumSec = 0;
          this.degradeAccumSec = 0;
        }
      } else {
        this.recoverAccumSec = Math.max(0, this.recoverAccumSec - dtSec);
      }
    }

    return computeCloudLodSettings(quality, this.tier);
  }

  getTelemetry(quality: GraphicsQuality): CloudLodTelemetry {
    const s = computeCloudLodSettings(quality, this.tier);
    return {
      tier: s.tier,
      rawResolutionScale: s.rawResolutionScale,
      taaResolutionScale: s.taaResolutionScale,
      marchSteps: s.marchSteps,
      lightSteps: s.lightSteps,
      updateInterval: s.updateInterval,
      smoothedFps: this.getSmoothedFps(),
    };
  }
}

export interface SharedCloudShaderUniforms {
  uCloudNoise3D: { value: THREE.Data3DTexture };
  uHorizon: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSunOpacity: { value: number };
  uMoonDir: { value: THREE.Vector3 };
  uMoonOpacity: { value: number };
  uDaylightFactor: { value: number };
  uCloudDrift: { value: number };
  uCloudMorph: { value: number };
  uCloudCoverage: { value: number };
  uCloudLayerOpacity: { value: number };
  uCloudDensity: { value: number };
  uCloudBase: { value: number };
  uCloudTop: { value: number };
  uCloudBillowScale: { value: number };
  uCloudTurbulence: { value: number };
  uCloudSilverLining: { value: number };
  uCirrusOpacity: { value: number };
  uTwilightWarmth: { value: number };
  uTwilightTint: { value: THREE.Color };
  uLightningFlash: { value: number };
  uStormFactor: { value: number };
  uCloudColorTop: { value: THREE.Color };
  uCloudColorBottom: { value: THREE.Color };
}

const CLOUD_QUAD_VERT = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const CLOUD_RAW_FRAG = /* glsl */ `
  precision highp float;
  precision highp sampler3D;

  uniform sampler3D uCloudNoise3D;
  uniform mat4 uInvViewProjRot;
  uniform vec2 uJitterNdc;
  uniform float uTemporalPhase;
  uniform int uCloudSteps;
  uniform int uLightSteps;

  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunOpacity;
  uniform vec3 uMoonDir;
  uniform float uMoonOpacity;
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
  uniform vec3 uCloudColorTop;
  uniform vec3 uCloudColorBottom;

  in vec2 vUv;
  out vec4 fragColor;

  const int MAX_CLOUD_STEPS = 10;

  float ignJitter(vec2 fragCoord) {
    vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
    return fract(magic.z * fract(dot(fragCoord, magic.xy)));
  }

  float intersectSkyShell(float dirY, float shellHeight) {
    const float R_EARTH = 56.0;
    float b = R_EARTH * dirY;
    float c = 2.0 * R_EARTH * shellHeight + shellHeight * shellHeight;
    return -b + sqrt(max(0.0, b * b + c));
  }

  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(0.08, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
  }

  void main() {
    vec2 ndc = vUv * 2.0 - 1.0 + uJitterNdc;
    vec4 worldH = uInvViewProjRot * vec4(ndc, 1.0, 1.0);
    vec3 dir = normalize(worldH.xyz);

    // Skip all below-horizon pixels immediately (saves ~50-60% of low-res cloud fragments)
    if (dir.y <= 0.008 || uCloudLayerOpacity <= 0.01) {
      fragColor = vec4(0.0);
      return;
    }

    vec3 sunN = normalize(uSunDir);
    vec3 moonN = normalize(uMoonDir);
    float sunDot = max(dot(dir, sunN), 0.0);

    vec3 premulRgb = vec3(0.0);
    float totalAlpha = 0.0;

    // 1. High-altitude wispy cirrus veil (hardware 3D LUT lookup)
    if (dir.y > 0.02 && uCirrusOpacity > 0.01) {
      float cirrusDist = intersectSkyShell(dir.y, uCloudTop + 1.15);
      vec2 cirrusUv = (dir.xz * cirrusDist) * 0.036 - vec2(uCloudDrift * 0.29, uCloudDrift * 0.105);
      vec3 cUvw = vec3(cirrusUv.x, 0.35 + uCloudMorph * 0.03, cirrusUv.y);
      vec4 cWarp = texture(uCloudNoise3D, cUvw * 0.75);
      float cRaw = texture(uCloudNoise3D, cUvw + vec3(cWarp.b - 0.5, 0.0, cWarp.a - 0.5) * 0.14).r;
      float cirrusMask = smoothstep(0.56, 0.84, cRaw) * smoothstep(0.02, 0.18, dir.y);
      float cirrusAlpha = clamp(cirrusMask * uCirrusOpacity * (0.45 + uCloudLayerOpacity * 0.55), 0.0, 0.45);
      if (cirrusAlpha > 0.002) {
        vec3 cirrusCol = mix(uCloudColorTop, uTwilightTint, uTwilightWarmth * 0.42);
        cirrusCol += uSunColor * pow(sunDot, 6.0) * 0.28 * uSunOpacity;
        premulRgb = cirrusCol * cirrusAlpha;
        totalAlpha = cirrusAlpha;
      }
    }

    // 2. Hardware-3D-LUT Volumetric Raymarched Cumulus Deck
    if (uCloudCoverage > 0.01) {
      float tStart = intersectSkyShell(dir.y, uCloudBase);
      float tEnd = intersectSkyShell(dir.y, uCloudTop);
      float fullSpan = max(0.001, tEnd - tStart);
      float marchSpan = min(fullSpan, 18.0);
      float fSteps = float(max(1, uCloudSteps));
      float stepSize = marchSpan / fSteps;

      // Golden-ratio temporal phase shift paired with IGN lets TAA integrate 40+ effective slices
      float jitter = fract(ignJitter(gl_FragCoord.xy) + uTemporalPhase);
      float t0 = tStart + stepSize * jitter;

      float useSun = clamp(uDaylightFactor * 1.45 + uTwilightWarmth * 0.65, 0.0, 1.0);
      vec3 lightDir = normalize(mix(moonN, sunN, useSun));
      if (lightDir.y < 0.04) {
        lightDir = normalize(vec3(lightDir.x, 0.08, lightDir.z));
      }
      float cosTheta = dot(dir, lightDir);
      float phase = mix(hgPhase(cosTheta, 0.62), hgPhase(cosTheta, -0.22), 0.34);
      float phaseBoost = 0.72 + phase * (1.15 * uCloudSilverLining);

      vec3 moonLightCol = vec3(0.62, 0.74, 0.95) * (0.38 + uMoonOpacity * 0.48);
      vec3 sunLightCol = mix(uSunColor, uTwilightTint * 1.25, uTwilightWarmth * 0.55);
      vec3 directCol = mix(moonLightCol, sunLightCol, useSun);
      vec3 directWeighted = directCol * (0.58 + 0.48 * useSun) * (1.0 - uStormFactor * 0.36);

      vec3 ambBottom = mix(uCloudColorBottom, uTwilightTint * 0.78, uTwilightWarmth * 0.48);
      vec3 ambTop = mix(uCloudColorTop, mix(uCloudColorTop, uTwilightTint * 1.15, 0.45), uTwilightWarmth * 0.5);

      float slabThickness = max(0.25, uCloudTop - uCloudBase);
      float invSlabThickness = 1.0 / slabThickness;
      float topStart = 0.46 + uStormFactor * 0.22;
      float thresh = mix(0.69, 0.26, clamp(uCloudCoverage, 0.0, 1.0));
      float erosionStormScale = 1.0 - uStormFactor * 0.22;
      float warpAmp = (0.45 + uCloudTurbulence * 0.95) * 0.25;
      float densityStepScale = uCloudDensity * stepSize * 0.72;

      vec3 dirScaled = vec3(dir.x * uCloudBillowScale, dir.y * 0.92, dir.z * uCloudBillowScale) * 0.25;
      vec3 driftShift = vec3(uCloudDrift * 0.85, uCloudMorph * 0.105, uCloudDrift * 0.3125);
      vec3 morphShift = vec3(uCloudMorph * 0.0875, 0.0, -uCloudMorph * 0.0625);
      vec3 uvwPos = dirScaled * t0 - driftShift;
      vec3 uvwStep = dirScaled * stepSize;

      float hFrac = (t0 - tStart) / fullSpan;
      float hStep = stepSize / fullSpan;

      vec3 lightDirScaled = vec3(lightDir.x * uCloudBillowScale, lightDir.y * 0.92, lightDir.z * uCloudBillowScale) * 0.25;
      float lDist1 = slabThickness * 0.24;
      float lDist2 = slabThickness * 0.62;
      vec3 lightUvw1 = lightDirScaled * lDist1;
      vec3 lightUvw2 = lightDirScaled * lDist2;
      float lightH1 = lDist1 * lightDir.y * invSlabThickness;
      float lightH2 = lDist2 * lightDir.y * invSlabThickness;

      vec3 accumLight = vec3(0.0);
      float transmittance = 1.0;

      for (int i = 0; i < MAX_CLOUD_STEPS; i++) {
        if (i >= uCloudSteps) break;

        float clampedH = clamp(hFrac, 0.0, 1.0);
        float heightProfile = smoothstep(0.0, 0.20, clampedH) * (1.0 - smoothstep(topStart, 1.0, clampedH));

        if (heightProfile > 0.002) {
          vec4 warpTex = texture(uCloudNoise3D, uvwPos + morphShift);
          vec3 warpedUvw = uvwPos + vec3(warpTex.b - 0.5, (warpTex.b - warpTex.a) * 0.35, warpTex.a - 0.5) * warpAmp;

          vec4 cloudTex = texture(uCloudNoise3D, warpedUvw);
          float dens = smoothstep(thresh, thresh + 0.30, cloudTex.r) * heightProfile;

          if (dens > 0.003) {
            float erosion = mix(0.16, 0.35, clampedH) * erosionStormScale;
            dens = max(0.0, dens - (1.0 - cloudTex.g) * erosion);

            if (dens > 0.003) {
              float lH1 = clamp(clampedH + lightH1, 0.0, 1.0);
              float lProf1 = smoothstep(0.0, 0.20, lH1) * (1.0 - smoothstep(topStart, 1.0, lH1));
              float lDens1 = smoothstep(thresh, thresh + 0.30, texture(uCloudNoise3D, warpedUvw + lightUvw1).r) * lProf1;

              float lightOpticalDepth;
              if (uLightSteps >= 2) {
                float lH2 = clamp(clampedH + lightH2, 0.0, 1.0);
                float lProf2 = smoothstep(0.0, 0.20, lH2) * (1.0 - smoothstep(topStart, 1.0, lH2));
                float lDens2 = smoothstep(thresh, thresh + 0.30, texture(uCloudNoise3D, warpedUvw + lightUvw2).r) * lProf2;
                lightOpticalDepth = (lDens1 * 0.36 + lDens2 * 0.64) * slabThickness;
              } else {
                lightOpticalDepth = lDens1 * slabThickness * 0.85;
              }

              float extinction = lightOpticalDepth * uCloudDensity * 1.45;
              float beer = exp(-extinction);
              float powder = 1.0 - exp(-extinction * 2.15);
              float directEnergy = mix(beer, beer * (0.48 + 0.92 * powder), 0.55) * phaseBoost;

              float heightAmbient = smoothstep(0.05, 0.88, clampedH);
              vec3 ambientSample = mix(ambBottom, ambTop, heightAmbient);

              vec3 litSample = ambientSample * (0.64 + 0.36 * heightAmbient) + directWeighted * directEnergy;

              if (uLightningFlash > 0.01) {
                float coreGlow = smoothstep(0.15, 0.65, dens) * (1.0 - clampedH * 0.45);
                litSample += vec3(0.76, 0.87, 1.0) * coreGlow * uLightningFlash * 2.4;
              }

              float stepAlpha = 1.0 - exp(-dens * densityStepScale);
              accumLight += transmittance * litSample * stepAlpha;
              transmittance *= (1.0 - stepAlpha);

              if (transmittance < 0.035) {
                transmittance = 0.035;
                break;
              }
            }
          }
        }

        uvwPos += uvwStep;
        hFrac += hStep;
      }

      float cloudAlpha = (1.0 - transmittance);
      if (cloudAlpha > 0.002) {
        float horizonFade = smoothstep(0.008, 0.135, dir.y);
        float distMist = smoothstep(14.0, 34.0, tStart);
        vec3 cloudFinal = accumLight / max(cloudAlpha, 0.001);
        cloudFinal = mix(cloudFinal, uHorizon, distMist * 0.62);

        float finalBlend = clamp(cloudAlpha * horizonFade * clamp(uCloudLayerOpacity * 1.35 + 0.25, 0.0, 1.0), 0.0, 0.98);
        // Porter-Duff OVER in premultiplied RGBA space
        premulRgb = cloudFinal * finalBlend + premulRgb * (1.0 - finalBlend);
        totalAlpha = finalBlend + totalAlpha * (1.0 - finalBlend);
      }
    }

    fragColor = vec4(premulRgb, totalAlpha);
  }
`;

const CLOUD_TAA_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uRawCloudTex;
  uniform sampler2D uHistoryTex;
  uniform mat4 uInvViewProjRot;
  uniform mat4 uPrevViewProjRot;
  uniform vec2 uJitterUv;
  uniform vec2 uRawUvScale;
  uniform vec2 uRawTexelSize;
  uniform float uHistoryValid;
  uniform float uRawUpdated;
  uniform float uBaseBlend;

  in vec2 vUv;
  out vec4 fragColor;

  void main() {
    // Reconstruct exact unjittered world sky ray for this TAA upsample texel
    vec4 worldH = uInvViewProjRot * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec3 dir = normalize(worldH.xyz);

    vec2 minRawUv = uRawTexelSize * 0.5;
    vec2 maxRawUv = max(minRawUv, uRawUvScale - uRawTexelSize * 0.5);

    // Reproject world sky ray into previous frame's screen UV (rotation-only = exact infinite sky match)
    vec4 prevClip = uPrevViewProjRot * vec4(dir, 1.0);
    vec2 prevUv = (prevClip.xy / max(prevClip.w, 1e-4)) * 0.5 + 0.5;
    bool validHist = (uHistoryValid > 0.5) && (prevClip.w > 0.0) &&
      prevUv.x >= 0.001 && prevUv.x <= 0.999 &&
      prevUv.y >= 0.001 && prevUv.y <= 0.999;

    // On half-rate LOD skip frames (Tier 2), reproject history cleanly without stale raw misalignment
    if (uRawUpdated < 0.5) {
      if (validHist) {
        fragColor = texture(uHistoryTex, prevUv);
      } else {
        vec2 fallbackUv = clamp(clamp(prevUv, vec2(0.0), vec2(1.0)) * uRawUvScale, minRawUv, maxRawUv);
        fragColor = texture(uRawCloudTex, fallbackUv);
      }
      return;
    }

    // Un-jitter current UV into the active dynamic-LOD sub-viewport of rawCloudRT
    vec2 curUv = clamp((vUv - uJitterUv) * uRawUvScale, minRawUv, maxRawUv);
    vec4 c0 = texture(uRawCloudTex, curUv);

    // 5-tap cross neighborhood gather for smooth spatial upsampling + variance AABB anti-ghosting
    vec4 cL = texture(uRawCloudTex, clamp(curUv - vec2(uRawTexelSize.x, 0.0), minRawUv, maxRawUv));
    vec4 cR = texture(uRawCloudTex, clamp(curUv + vec2(uRawTexelSize.x, 0.0), minRawUv, maxRawUv));
    vec4 cD = texture(uRawCloudTex, clamp(curUv - vec2(0.0, uRawTexelSize.y), minRawUv, maxRawUv));
    vec4 cU = texture(uRawCloudTex, clamp(curUv + vec2(0.0, uRawTexelSize.y), minRawUv, maxRawUv));

    // Gently filtered current sample removes low-res stair-stepping on disoccluded borders
    vec4 curFiltered = c0 * 0.52 + (cL + cR + cD + cU) * 0.12;

    if (!validHist) {
      fragColor = curFiltered;
      return;
    }

    vec4 histCol = texture(uHistoryTex, prevUv);

    // Variance-guided neighborhood clamp prevents ghosting during fast cloud drift, weather jumps & lightning
    vec4 mean = (c0 + cL + cR + cD + cU) * 0.2;
    vec4 m2 = (c0 * c0 + cL * cL + cR * cR + cD * cD + cU * cU) * 0.2;
    vec4 stdDev = sqrt(max(vec4(0.0), m2 - mean * mean));
    vec4 pad = stdDev * 1.35 + vec4(0.018);
    vec4 minBound = min(min(c0, min(cL, cR)), min(cD, cU)) - pad * 0.35;
    vec4 maxBound = max(max(c0, max(cL, cR)), max(cD, cU)) + pad * 0.35;
    vec4 clampedHist = clamp(histCol, minBound, maxBound);

    // Increase responsiveness slightly during fast camera turns to keep sky crisp
    float motion = length(vUv - prevUv);
    float blend = clamp(uBaseBlend + clamp(motion * 5.0, 0.0, 0.26), uBaseBlend, 0.88);

    fragColor = mix(clampedHist, curFiltered, blend);
  }
`;

export interface VolumetricCloudTaaPipeline {
  /** Renders low-res clouds (with dynamic LOD) and temporally upsamples them into the history texture */
  render: (
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    cloudsActive: boolean,
    lodSettings: CloudLodSettings,
    lightningFlash: number
  ) => THREE.Texture;
  /** Returns current temporally resolved cloud texture */
  getTexture: () => THREE.Texture;
  /** Resizes offscreen render targets when viewport or DPR changes */
  setSize: (drawingBufferWidth: number, drawingBufferHeight: number) => void;
  /** Invalidates temporal history on sudden weather/time/camera/toggle discontinuities */
  invalidateHistory: () => void;
  /** Disposes GPU render targets, geometry, and shader materials */
  dispose: () => void;
}

export function createVolumetricCloudTaaPipeline(
  renderer: THREE.WebGLRenderer,
  sharedUniforms: SharedCloudShaderUniforms,
  initialDrawingWidth: number,
  initialDrawingHeight: number,
  initialQuality: GraphicsQuality
): VolumetricCloudTaaPipeline {
  const supportsHalfFloatRT =
    renderer.extensions.has('EXT_color_buffer_half_float') ||
    renderer.extensions.has('EXT_color_buffer_float');
  const rtType = supportsHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType;

  let drawW = Math.max(2, Math.floor(initialDrawingWidth));
  let drawH = Math.max(2, Math.floor(initialDrawingHeight));
  let rawBufW = Math.max(32, Math.ceil(drawW * CLOUD_MAX_RAW_SCALE));
  let rawBufH = Math.max(32, Math.ceil(drawH * CLOUD_MAX_RAW_SCALE));
  const initialTaaScale = computeCloudLodSettings(initialQuality, 0).taaResolutionScale;
  let taaBufW = Math.max(48, Math.ceil(drawW * initialTaaScale));
  let taaBufH = Math.max(48, Math.ceil(drawH * initialTaaScale));

  const rtOptions: THREE.RenderTargetOptions = {
    type: rtType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  };

  const rawCloudRT = new THREE.WebGLRenderTarget(rawBufW, rawBufH, rtOptions);
  const taaHistoryRTs: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [
    new THREE.WebGLRenderTarget(taaBufW, taaBufH, rtOptions),
    new THREE.WebGLRenderTarget(taaBufW, taaBufH, rtOptions),
  ];

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const rawInvViewProjRot = new THREE.Matrix4();
  const prevViewProjRot = new THREE.Matrix4();
  const curViewProjRot = new THREE.Matrix4();
  const scratchRotView = new THREE.Matrix4();

  const rawUniforms = {
    ...sharedUniforms,
    uInvViewProjRot: { value: rawInvViewProjRot },
    uJitterNdc: { value: new THREE.Vector2(0, 0) },
    uTemporalPhase: { value: 0 },
    uCloudSteps: { value: 10 },
    uLightSteps: { value: 2 },
  };

  const rawMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: CLOUD_QUAD_VERT,
    fragmentShader: CLOUD_RAW_FRAG,
    uniforms: rawUniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  const rawScene = new THREE.Scene();
  const rawMesh = new THREE.Mesh(quadGeo, rawMat);
  rawMesh.frustumCulled = false;
  rawScene.add(rawMesh);

  const taaUniforms = {
    uRawCloudTex: { value: rawCloudRT.texture },
    uHistoryTex: { value: taaHistoryRTs[0].texture },
    uInvViewProjRot: { value: rawInvViewProjRot },
    uPrevViewProjRot: { value: prevViewProjRot },
    uJitterUv: { value: new THREE.Vector2(0, 0) },
    uRawUvScale: { value: new THREE.Vector2(1, 1) },
    uRawTexelSize: { value: new THREE.Vector2(1 / rawBufW, 1 / rawBufH) },
    uHistoryValid: { value: 0 },
    uRawUpdated: { value: 1 },
    uBaseBlend: { value: 0.16 },
  };

  const taaMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: CLOUD_QUAD_VERT,
    fragmentShader: CLOUD_TAA_FRAG,
    uniforms: taaUniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  const taaScene = new THREE.Scene();
  const taaMesh = new THREE.Mesh(quadGeo, taaMat);
  taaMesh.frustumCulled = false;
  taaScene.add(taaMesh);

  let taaReadIdx = 0;
  let frameIndex = 0;
  let historyValid = false;
  let prevLightningFlash = 0;
  let lastTaaScale = initialTaaScale;

  function resizeTargets(nextDrawW: number, nextDrawH: number, taaScale: number) {
    drawW = Math.max(2, Math.floor(nextDrawW));
    drawH = Math.max(2, Math.floor(nextDrawH));
    rawBufW = Math.max(32, Math.ceil(drawW * CLOUD_MAX_RAW_SCALE));
    rawBufH = Math.max(32, Math.ceil(drawH * CLOUD_MAX_RAW_SCALE));
    taaBufW = Math.max(48, Math.ceil(drawW * taaScale));
    taaBufH = Math.max(48, Math.ceil(drawH * taaScale));

    rawCloudRT.setSize(rawBufW, rawBufH);
    taaHistoryRTs[0].setSize(taaBufW, taaBufH);
    taaHistoryRTs[1].setSize(taaBufW, taaBufH);
    taaUniforms.uRawTexelSize.value.set(1 / rawBufW, 1 / rawBufH);
    lastTaaScale = taaScale;
    historyValid = false;
  }

  return {
    render: (
      ren: THREE.WebGLRenderer,
      camera: THREE.PerspectiveCamera,
      cloudsActive: boolean,
      lodSettings: CloudLodSettings,
      lightningFlash: number
    ): THREE.Texture => {
      if (!cloudsActive) {
        historyValid = false;
        prevLightningFlash = lightningFlash;
        return taaHistoryRTs[taaReadIdx].texture;
      }

      // Sync TAA target size if quality tier changed the upsampling scale
      if (Math.abs(lodSettings.taaResolutionScale - lastTaaScale) > 0.01) {
        resizeTargets(drawW, drawH, lodSettings.taaResolutionScale);
      }

      // Refresh camera world/view matrices before main render so TAA clouds have zero 1-frame lag
      camera.updateMatrixWorld();
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

      // Build rotation-only view-projection matrix so infinite sky reprojects cleanly without translation parallax
      scratchRotView.copy(camera.matrixWorldInverse);
      scratchRotView.elements[12] = 0;
      scratchRotView.elements[13] = 0;
      scratchRotView.elements[14] = 0;
      curViewProjRot.multiplyMatrices(camera.projectionMatrix, scratchRotView);
      rawInvViewProjRot.copy(curViewProjRot).invert();

      // Dynamic sub-viewport inside pre-allocated rawCloudRT (zero texture reallocation on LOD shifts!)
      const activeRawW = Math.max(
        24,
        Math.min(rawBufW, Math.round(drawW * lodSettings.rawResolutionScale))
      );
      const activeRawH = Math.max(
        24,
        Math.min(rawBufH, Math.round(drawH * lodSettings.rawResolutionScale))
      );

      const lightningDelta = Math.abs(lightningFlash - prevLightningFlash);
      prevLightningFlash = lightningFlash;

      const shouldUpdateRaw =
        !historyValid ||
        frameIndex % lodSettings.updateInterval === 0 ||
        lightningDelta > 0.14;

      const jitter = getCloudTaaJitter(frameIndex, activeRawW, activeRawH);
      frameIndex++;

      const prevTarget = ren.getRenderTarget();
      const prevAutoClear = ren.autoClear;
      ren.autoClear = false;

      if (shouldUpdateRaw) {
        rawUniforms.uJitterNdc.value.set(jitter.ndcX, jitter.ndcY);
        rawUniforms.uTemporalPhase.value = jitter.temporalPhase;
        rawUniforms.uCloudSteps.value = lodSettings.marchSteps;
        rawUniforms.uLightSteps.value = lodSettings.lightSteps;

        rawCloudRT.viewport.set(0, 0, activeRawW, activeRawH);
        rawCloudRT.scissor.set(0, 0, activeRawW, activeRawH);
        rawCloudRT.scissorTest = true;

        ren.setRenderTarget(rawCloudRT);
        ren.render(rawScene, quadCamera);
      }

      // Temporal Upsampling & Reprojection Resolve Pass into ping-pong TAA history target
      const writeIdx = 1 - taaReadIdx;
      const readRT = taaHistoryRTs[taaReadIdx];
      const writeRT = taaHistoryRTs[writeIdx];

      taaUniforms.uHistoryTex.value = readRT.texture;
      taaUniforms.uJitterUv.value.set(jitter.uvX, jitter.uvY);
      taaUniforms.uRawUvScale.value.set(activeRawW / rawBufW, activeRawH / rawBufH);
      taaUniforms.uRawTexelSize.value.set(1 / rawBufW, 1 / rawBufH);
      taaUniforms.uHistoryValid.value = historyValid ? 1.0 : 0.0;
      taaUniforms.uRawUpdated.value = shouldUpdateRaw ? 1.0 : 0.0;
      // Boost temporal responsiveness during sudden lightning flashes so flashes never lag
      taaUniforms.uBaseBlend.value =
        lightningDelta > 0.14 ? 0.65 : lodSettings.tier === 2 ? 0.22 : 0.16;

      writeRT.viewport.set(0, 0, taaBufW, taaBufH);
      writeRT.scissorTest = false;
      ren.setRenderTarget(writeRT);
      ren.render(taaScene, quadCamera);

      ren.setRenderTarget(prevTarget);
      ren.autoClear = prevAutoClear;

      taaReadIdx = writeIdx;
      prevViewProjRot.copy(curViewProjRot);
      historyValid = true;

      return writeRT.texture;
    },

    getTexture: () => taaHistoryRTs[taaReadIdx].texture,

    setSize: (nextDrawW: number, nextDrawH: number) => {
      if (
        Math.floor(nextDrawW) === drawW &&
        Math.floor(nextDrawH) === drawH
      ) {
        return;
      }
      resizeTargets(nextDrawW, nextDrawH, lastTaaScale);
    },

    invalidateHistory: () => {
      historyValid = false;
    },

    dispose: () => {
      rawCloudRT.dispose();
      taaHistoryRTs[0].dispose();
      taaHistoryRTs[1].dispose();
      quadGeo.dispose();
      rawMat.dispose();
      taaMat.dispose();
    },
  };
}
