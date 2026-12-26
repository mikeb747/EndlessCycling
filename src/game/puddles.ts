import * as THREE from 'three';
import { sharedLodFreezeUniforms } from './textureLod';
import { hash2D, ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET, type TrackData } from './track';
import type { AtmosphereState, WeatherMode } from './types';

export interface PuddleSimulationState {
  /** Normalized dynamic puddle accumulation on the road surface (0 = dry, 0.88 = rain puddles, 1.0 = storm pools) */
  puddleLevel: number;
  /** Smoothed road surface wetness (0..1) */
  wetness: number;
  /** Subtle wet-asphalt grazing reflection intensity (0..1) */
  wetReflectionStrength: number;
  /** Standing-puddle mirror reflection intensity (0..1) */
  puddleReflectionStrength: number;
  /** Active concentric raindrop ripple intensity on puddle surfaces (0..1) */
  rippleActivity: number;
  /** Effective PBR roughness of wet asphalt outside standing puddles */
  asphaltRoughness: number;
  /** Effective PBR roughness inside standing water puddles */
  puddleRoughness: number;
}

export interface RoadPuddlePlacement {
  index: number;
  sampleIndex: number;
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  /** Signed lateral offset from road centerline (meters) */
  lateralOffset: number;
  /** Lateral width of puddle decal (meters) */
  width: number;
  /** Longitudinal length of puddle decal along lane (meters) */
  length: number;
  /** Local rotation around road normal (radians) */
  yaw: number;
  /** Per-puddle basin depth bias (0.78..1.0) so deeper pools appear first */
  depthBias: number;
}

export interface RoadPuddleShaderUniforms {
  uPuddleTime: { value: number };
  uRoadWetness: { value: number };
  uPuddleLevel: { value: number };
  uRainIntensity: { value: number };
  uWetReflection: { value: number };
  uPuddleReflection: { value: number };
  uNightGlow: { value: number };
  uHotHeatShimmer: { value: number };
  uHeadlightActive: { value: number };
  uWearIntensity: { value: number };
  uRoadWearMap: { value: THREE.Texture | null };
  uAgingIntensity: { value: number };
  uRoadAgingMap: { value: THREE.Texture | null };
  uSkyHorizonColor: { value: THREE.Color };
  uSkyZenithColor: { value: THREE.Color };
  uSunColor: { value: THREE.Color };
  uSunDirection: { value: THREE.Vector3 };
}

export function createInitialPuddleSimulationState(): PuddleSimulationState {
  return {
    puddleLevel: 0,
    wetness: 0,
    wetReflectionStrength: 0,
    puddleReflectionStrength: 0,
    rippleActivity: 0,
    asphaltRoughness: 0.84,
    puddleRoughness: 0.84,
  };
}

/**
 * Returns the target standing-water puddle coverage level for a given weather mode.
 * Dynamic puddles form when weather is set to 'rain' (and deepen in 'storm'),
 * while remaining absent in 'clear', 'cloudy', and 'fog'.
 */
export function computeTargetPuddleLevel(weather: WeatherMode): number {
  if (weather === 'rain') return 0.88;
  if (weather === 'storm') return 1.0;
  return 0;
}

/**
 * Advances the dynamic puddle simulation state for the road surface.
 * When weather switches to 'rain', puddles rapidly begin pooling in road depressions
 * and expand smoothly across the asphalt, while drying out smoothly when returning to dry weather.
 */
export function stepPuddleState(
  prev: PuddleSimulationState,
  weather: WeatherMode,
  targetRoadWetness: number,
  rainIntensity: number,
  dt: number
): PuddleSimulationState {
  const targetPuddle = computeTargetPuddleLevel(weather);
  const clampedWetnessTarget = THREE.MathUtils.clamp(targetRoadWetness, 0, 1);
  const clampedRain = THREE.MathUtils.clamp(rainIntensity, 0, 1);

  let nextPuddleLevel: number;
  let nextWetness: number;

  if (dt <= 0) {
    // Immediate response if weather is switched while paused
    nextPuddleLevel = targetPuddle;
    nextWetness = clampedWetnessTarget;
  } else {
    // When switching from dry into rain, seed an immediate initial film so puddles appear right away
    // and then organically swell to full size over ~0.6s.
    let basePuddle = prev.puddleLevel;
    if (targetPuddle > 0.5 && basePuddle < 0.36) {
      basePuddle = 0.36;
    }
    const puddleRate = targetPuddle > basePuddle ? 2.6 : 1.35;
    const wetRate = clampedWetnessTarget > prev.wetness ? 3.4 : 1.6;
    nextPuddleLevel = THREE.MathUtils.lerp(
      basePuddle,
      targetPuddle,
      1 - Math.exp(-puddleRate * dt)
    );
    nextWetness = THREE.MathUtils.lerp(
      prev.wetness,
      clampedWetnessTarget,
      1 - Math.exp(-wetRate * dt)
    );

    if (nextPuddleLevel < 0.002 && targetPuddle === 0) nextPuddleLevel = 0;
    if (nextWetness < 0.002 && clampedWetnessTarget === 0) nextWetness = 0;
  }

  // Subtle wet-asphalt specular/environment reflection scales with road wetness & puddle coverage
  const wetReflectionStrength = THREE.MathUtils.clamp(
    nextWetness * 0.62 + nextPuddleLevel * 0.26,
    0,
    0.88
  );
  const puddleReflectionStrength = THREE.MathUtils.clamp(
    nextPuddleLevel * (0.76 + clampedRain * 0.18),
    0,
    0.94
  );
  const rippleActivity =
    nextPuddleLevel > 0.02 ? THREE.MathUtils.clamp(clampedRain * (0.65 + 0.35 * nextPuddleLevel), 0, 1) : 0;

  const asphaltRoughness = THREE.MathUtils.lerp(0.84, 0.27, nextWetness);
  const waterFilm = THREE.MathUtils.smoothstep(nextPuddleLevel, 0, 0.55);
  const puddleRoughness = THREE.MathUtils.lerp(0.84, 0.06, waterFilm);

  return {
    puddleLevel: nextPuddleLevel,
    wetness: nextWetness,
    wetReflectionStrength,
    puddleReflectionStrength,
    rippleActivity,
    asphaltRoughness,
    puddleRoughness,
  };
}

/**
 * Generates deterministic puddle placements along the closed-loop country road,
 * naturally aligned with left/right wheel tracks, gentle dips, and inner corner basins,
 * while staying strictly within the paved tarmac boundaries.
 */
export function generateRoadPuddlePlacements(track: TrackData): RoadPuddlePlacement[] {
  const placements: RoadPuddlePlacement[] = [];
  const totalPts = track.points.length;

  for (let i = 3; i < totalPts - 2; i += 4) {
    const p = track.points[i];
    // Lower elevation or gentle slope sections collect more puddles
    const isValleyDip = p.y < 3.4 || Math.abs(p.ty) < 0.038;
    const spawnChance = isValleyDip ? 0.72 : 0.46;
    if (hash2D(i, 1201) > spawnChance) continue;

    // Place primary puddle in either left wheel track, right wheel track, or inner corner depression
    const pick = hash2D(i, 1213);
    const side = pick < 0.46 ? -1 : pick < 0.92 ? 1 : p.curvature >= 0 ? 1 : -1;
    const isBroadPool = pick >= 0.86;

    const width = isBroadPool
      ? 1.95 + hash2D(i, 1223) * 0.85
      : 1.25 + hash2D(i, 1223) * 0.95;
    const length = isBroadPool
      ? 4.2 + hash2D(i, 1229) * 2.8
      : 2.9 + hash2D(i, 1229) * 2.6;

    // Keep puddle strictly within the paved road surface (stay clear of outer dirt verge)
    const maxAllowedLat = Math.max(0.4, ROAD_HALF_WIDTH - width * 0.5 - 0.62);
    const rawLat = isBroadPool
      ? (hash2D(i, 1237) - 0.5) * 1.15
      : side * (0.95 + hash2D(i, 1237) * 1.35);
    const lateralOffset = THREE.MathUtils.clamp(rawLat, -maxAllowedLat, maxAllowedLat);

    const x = p.x + p.rx * lateralOffset;
    const z = p.z + p.rz * lateralOffset;
    const y = p.y;
    const yaw = (hash2D(i, 1249) - 0.5) * 0.28;
    const depthBias = 0.78 + hash2D(i, 1259) * 0.22;

    placements.push({
      index: placements.length,
      sampleIndex: i,
      s: p.s,
      x,
      y,
      z,
      tx: p.tx,
      ty: p.ty,
      tz: p.tz,
      rx: p.rx,
      rz: p.rz,
      lateralOffset,
      width,
      length,
      yaw,
      depthBias,
    });
  }

  return placements;
}

export function createRoadPuddleShaderUniforms(
  roadWearMap: THREE.Texture | null = null,
  wearIntensity = 0,
  roadAgingMap: THREE.Texture | null = null,
  agingIntensity = roadAgingMap ? 1.0 : 0
): RoadPuddleShaderUniforms {
  return {
    uPuddleTime: { value: 0 },
    uRoadWetness: { value: 0 },
    uPuddleLevel: { value: 0 },
    uRainIntensity: { value: 0 },
    uWetReflection: { value: 0 },
    uPuddleReflection: { value: 0 },
    uNightGlow: { value: 0 },
    uHotHeatShimmer: { value: 0 },
    uHeadlightActive: { value: 0 },
    uWearIntensity: { value: roadWearMap ? wearIntensity : 0 },
    uRoadWearMap: { value: roadWearMap },
    uAgingIntensity: { value: roadAgingMap ? agingIntensity : 0 },
    uRoadAgingMap: { value: roadAgingMap },
    uSkyHorizonColor: { value: new THREE.Color(0x88a2b8) },
    uSkyZenithColor: { value: new THREE.Color(0x4b657d) },
    uSunColor: { value: new THREE.Color(0xfff4dc) },
    uSunDirection: { value: new THREE.Vector3(0.35, 0.75, -0.55) },
  };
}

export function syncRoadPuddleUniforms(
  uniforms: RoadPuddleShaderUniforms,
  state: PuddleSimulationState,
  elapsed: number,
  rainIntensity: number,
  nightGlow: number,
  atmo?: AtmosphereState,
  weather?: WeatherMode,
  lightActive = false
): void {
  uniforms.uPuddleTime.value = elapsed;
  uniforms.uRoadWetness.value = state.wetness;
  uniforms.uPuddleLevel.value = state.puddleLevel;
  uniforms.uRainIntensity.value = rainIntensity;
  uniforms.uWetReflection.value = state.wetReflectionStrength;
  uniforms.uPuddleReflection.value = state.puddleReflectionStrength;
  uniforms.uNightGlow.value = nightGlow;
  uniforms.uHeadlightActive.value = lightActive ? 1.0 : 0.0;
  const daylight = atmo ? atmo.daylightFactor : 1 - nightGlow;
  uniforms.uHotHeatShimmer.value =
    weather === 'sunny' && state.wetness < 0.05
      ? THREE.MathUtils.clamp((daylight - 0.42) / 0.45, 0, 1)
      : 0;

  if (atmo) {
    uniforms.uSkyHorizonColor.value.setRGB(
      atmo.skyHorizon.r,
      atmo.skyHorizon.g,
      atmo.skyHorizon.b
    );
    uniforms.uSkyZenithColor.value.setRGB(atmo.skyZenith.r, atmo.skyZenith.g, atmo.skyZenith.b);
    uniforms.uSunColor.value.setRGB(atmo.sunColor.r, atmo.sunColor.g, atmo.sunColor.b);
    uniforms.uSunDirection.value
      .set(atmo.sunDirection.x, Math.max(0.08, atmo.sunDirection.y), atmo.sunDirection.z)
      .normalize();
  }
}

/**
 * Enhances the continuous road MeshStandardMaterial with:
 * - Dynamic procedural puddles pooling along wheel ruts & asphalt depressions when weather is 'rain'
 * - Porous wet-asphalt darkening and wet-shore absorption rings around puddles
 * - Bump-normal flattening inside standing water + animated concentric raindrop splash ripples
 * - Subtle Fresnel sky, cloud, roadside tree-canopy, and specular reflections across wet asphalt & puddles
 */
export function attachRoadWetnessAndPuddleShader(
  material: THREE.MeshStandardMaterial,
  uniforms: RoadPuddleShaderUniforms,
  isWinter = false
): void {
  material.customProgramCacheKey = () =>
    isWinter ? 'road-wetness-puddles-aging-v3-winter' : 'road-wetness-puddles-aging-v3';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPuddleTime = uniforms.uPuddleTime;
    shader.uniforms.uRoadWetness = uniforms.uRoadWetness;
    shader.uniforms.uPuddleLevel = uniforms.uPuddleLevel;
    shader.uniforms.uRainIntensity = uniforms.uRainIntensity;
    shader.uniforms.uWetReflection = uniforms.uWetReflection;
    shader.uniforms.uPuddleReflection = uniforms.uPuddleReflection;
    shader.uniforms.uNightGlow = uniforms.uNightGlow;
    shader.uniforms.uHotHeatShimmer = uniforms.uHotHeatShimmer;
    shader.uniforms.uHeadlightActive = uniforms.uHeadlightActive;
    shader.uniforms.uWearIntensity = uniforms.uWearIntensity;
    shader.uniforms.uRoadWearMap = uniforms.uRoadWearMap;
    shader.uniforms.uAgingIntensity = uniforms.uAgingIntensity;
    shader.uniforms.uRoadAgingMap = uniforms.uRoadAgingMap;
    shader.uniforms.uSkyHorizonColor = uniforms.uSkyHorizonColor;
    shader.uniforms.uSkyZenithColor = uniforms.uSkyZenithColor;
    shader.uniforms.uSunColor = uniforms.uSunColor;
    shader.uniforms.uSunDirection = uniforms.uSunDirection;
    shader.uniforms.uLodFreezeActive = sharedLodFreezeUniforms.uLodFreezeActive;
    shader.uniforms.uLodFrozenWorldPos = sharedLodFreezeUniforms.uLodFrozenWorldPos;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 aRoadAging;
         varying vec3 vRoadWorldPos;
         varying vec3 vRoadWorldNormal;
         varying vec3 vRoadViewNormal;
         varying vec2 vRoadRibbonUv;
         varying vec4 vRoadAging;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vRoadRibbonUv = uv;
         vRoadAging = aRoadAging;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vec4 roadWp = modelMatrix * vec4(transformed, 1.0);
         vRoadWorldPos = roadWp.xyz;
         vRoadWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
         vRoadViewNormal = normalize(transformedNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uPuddleTime;
         uniform float uRoadWetness;
         uniform float uPuddleLevel;
         uniform float uRainIntensity;
         uniform float uWetReflection;
         uniform float uPuddleReflection;
         uniform float uNightGlow;
         uniform float uHotHeatShimmer;
         uniform float uHeadlightActive;
         uniform float uWearIntensity;
         uniform sampler2D uRoadWearMap;
         uniform float uAgingIntensity;
         uniform sampler2D uRoadAgingMap;
         uniform vec3 uSkyHorizonColor;
         uniform vec3 uSkyZenithColor;
         uniform vec3 uSunColor;
         uniform vec3 uSunDirection;
         uniform float uLodFreezeActive;
         uniform vec3 uLodFrozenWorldPos;

         varying vec3 vRoadWorldPos;
         varying vec3 vRoadWorldNormal;
         varying vec3 vRoadViewNormal;
         varying vec2 vRoadRibbonUv;
         varying vec4 vRoadAging;

         float roadHash21(vec2 p) {
           p = fract(p * vec2(127.1, 311.7));
           p += dot(p, p + 34.19);
           return fract(p.x * p.y);
         }

         float roadNoise2D(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           float a = roadHash21(i);
           float b = roadHash21(i + vec2(1.0, 0.0));
           float c = roadHash21(i + vec2(0.0, 1.0));
           float d = roadHash21(i + vec2(1.0, 1.0));
           return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
         }

         float roadFbm(vec2 p) {
           float v = 0.0;
           v += 0.54 * roadNoise2D(p);
           v += 0.30 * roadNoise2D(p * 2.13 + vec2(4.7, -2.3));
           v += 0.16 * roadNoise2D(p * 4.45 + vec2(-9.1, 6.4));
           return v;
         }

         // Animated concentric raindrop splash ripples in world space (strictly bounded inside each cell so zero seam lines ever appear)
         vec2 computeRainRipples(vec2 worldXZ, float time, float intensity) {
           if (intensity <= 0.01) return vec2(0.0);
           vec2 rippleSum = vec2(0.0);
           for (int layer = 0; layer < 2; layer++) {
             float scale = layer == 0 ? 1.55 : 2.35;
             vec2 uv = worldXZ * scale + vec2(float(layer) * 13.7, float(layer) * 7.3);
             vec2 cell = floor(uv);
             vec2 local = fract(uv) - 0.5;
             float seed = roadHash21(cell + float(layer) * 19.0);
             vec2 dropOffset = (vec2(roadHash21(cell + 3.1), roadHash21(cell + 8.7)) - 0.5) * 0.28;
             vec2 d = local - dropOffset;
             float dist = length(d);
             float cycle = fract(time * (1.25 + seed * 0.65) + seed);
             float radius = cycle * 0.33;
             float ring = sin((dist - radius) * 58.0) * exp(-abs(dist - radius) * 22.0);
             float fade = (1.0 - cycle) * smoothstep(0.0, 0.07, cycle) * smoothstep(0.35, 0.08, dist);
             vec2 dir = dist > 0.001 ? d / dist : vec2(0.0);
             rippleSum += dir * (ring * fade);
           }
           return rippleSum * intensity;
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Evaluate organic puddle basins along wheel ruts & low spots of the asphalt
         float latU = clamp(vRoadRibbonUv.x, 0.0, 1.0);
         // Keep outer brown dirt edges free of mirror tarmac puddles; favor left/right wheel tracks & hollows
         float tarmacCore = smoothstep(0.11, 0.21, latU) * (1.0 - smoothstep(0.79, 0.89, latU));
         float tarmacInner = smoothstep(0.155, 0.20, latU) * (1.0 - smoothstep(0.80, 0.845, latU));

         // Analytic mask for painted white center dashes & solid verge lines (zero extra texture fetch)
         float vDashFrac = fract(vRoadRibbonUv.y);
         float centerDashMask = (1.0 - smoothstep(0.0075, 0.0115, abs(latU - 0.50)))
           * smoothstep(0.285, 0.305, vDashFrac) * (1.0 - smoothstep(0.695, 0.715, vDashFrac));
         float edgeLineMask = max(
           1.0 - smoothstep(0.0065, 0.0105, abs(latU - 0.1484)),
           1.0 - smoothstep(0.0065, 0.0105, abs(latU - 0.8516))
         );
         float lanePaintMask = clamp(max(centerDashMask, edgeLineMask), 0.0, 1.0);

         // Sparse, mutually-exclusive asphalt patches OR cracks (50% of road completely clean; never both at once)
         float wearRoughDelta = 0.0;
         vec3 roadLodCamPos = uLodFreezeActive > 0.5 ? uLodFrozenWorldPos : cameraPosition;
         float wearCamDist = length(roadLodCamPos - vRoadWorldPos);
         if (uWearIntensity > 0.01 && wearCamDist < 98.0 && tarmacCore > 0.01) {
           // Partition road into ~42m stretches: 50% clean (hMode < 0.5), 25% patched-only, 25% cracked-only
           float bandCoord = vRoadRibbonUv.y * 0.25;
           float bandId = floor(bandCoord);
           float hMode = roadHash21(vec2(bandId, 17.83));

           if (hMode >= 0.50) {
             float wearDistFade = (1.0 - smoothstep(58.0, 96.0, wearCamDist)) * uWearIntensity;
             float bandFrac = fract(bandCoord);
             float bandEnv = smoothstep(0.0, 0.10, bandFrac) * (1.0 - smoothstep(0.90, 1.0, bandFrac));

             float hFlip = roadHash21(vec2(bandId, 1.37));
             float hShift = roadHash21(vec2(bandId, 5.91));
             float hPhase = roadHash21(vec2(bandId, 11.43));

             float wearU = mix(latU, 1.0 - latU, step(0.5, hFlip));
             wearU = fract(wearU * (0.94 + hShift * 0.18) + (hShift - 0.5) * 0.26);
             float wearV = fract(vRoadRibbonUv.y * (0.42 + hPhase * 0.18) + hPhase * 3.17);

             vec3 wearSample = texture2D(uRoadWearMap, vec2(wearU, wearV)).rgb;

             if (hMode < 0.75) {
               // Patched-only road section (R channel only; zero cracks)
               float patchStrength = bandEnv * tarmacInner * wearDistFade;
               float patchDelta = (wearSample.r - 0.5) * 2.0;
               float paintShield = 1.0 - lanePaintMask * 0.78;
               float patchShade = 1.0 + patchDelta * 0.26 * patchStrength * paintShield;
               diffuseColor.rgb *= clamp(patchShade, 0.70, 1.14);
               wearRoughDelta = (wearSample.b - 0.5) * 0.28 * patchStrength * smoothstep(0.04, 0.22, abs(patchDelta));
             } else {
               // Cracked-only road section (G channel only; zero patches)
               float crackMask = smoothstep(0.18, 0.88, wearSample.g) * bandEnv * tarmacCore * wearDistFade * (1.0 - lanePaintMask * 0.60);
               diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.38, 0.39, 0.41), crackMask * 0.70);
               wearRoughDelta = (wearSample.b - 0.5) * 0.30 * crackMask;
             }
           }
         }

          // Procedural track-driven road aging variants (surface patina, branching/alligator cracks,
          // faded/chipped lane markings, and creeping moss growth along road edges)
          float agingCrackLvl = clamp(vRoadAging.x * uAgingIntensity, 0.0, 1.0);
          float agingMossLvl = clamp(vRoadAging.y * uAgingIntensity, 0.0, 1.0);
          float agingFadeLvl = clamp(vRoadAging.z * uAgingIntensity, 0.0, 1.0);
          float agingSurfaceLvl = clamp(vRoadAging.w * uAgingIntensity, 0.0, 1.0);
          float agingDistFade = 1.0 - smoothstep(68.0, 126.0, wearCamDist);
          float agingMacroNoise = roadFbm(vRoadWorldPos.xz * 0.045 + vec2(7.3, -4.1));
          float agingMidNoise = roadNoise2D(vRoadWorldPos.xz * 0.24 + vec2(-3.9, 6.2));

          float patinaMul = 1.0;
          if (uAgingIntensity > 0.01) {
            float freshFactor = 1.0 - smoothstep(0.08, 0.45, agingSurfaceLvl);
            float bleachedFactor = smoothstep(0.45, 0.92, agingSurfaceLvl);
            float asphaltNonPaint = tarmacCore * (1.0 - lanePaintMask * 0.92);
            float macroMottle = (agingMacroNoise - 0.5) * 0.16 + (agingMidNoise - 0.5) * 0.08;
            patinaMul = 1.0 - freshFactor * 0.14 + bleachedFactor * 0.10 + macroMottle * (0.45 + 0.55 * agingSurfaceLvl);
            diffuseColor.rgb *= mix(1.0, clamp(patinaMul, 0.76, 1.18), asphaltNonPaint);
            vec3 agedOxideTint = diffuseColor.rgb * vec3(1.04, 1.02, 0.97);
            diffuseColor.rgb = mix(diffuseColor.rgb, agedOxideTint, bleachedFactor * asphaltNonPaint * 0.36);
            wearRoughDelta += (bleachedFactor * 0.08 - freshFactor * 0.06) * asphaltNonPaint;
          }

          float agingCrackMask = 0.0;
          float markingRetention = 1.0;
          float roadEdgeMossMask = 0.0;
          vec3 agingSampleA = vec3(0.0, 0.0, 1.0);
          vec3 agingSampleB = vec3(0.0, 0.0, 1.0);

          if (uAgingIntensity > 0.01 && agingDistFade > 0.005) {
            vec2 agingWarp = vec2(agingMidNoise - 0.5, agingMacroNoise - 0.5) * 0.14;
            vec2 agingUvA = vRoadWorldPos.xz * 0.115 + agingWarp;
            vec2 agingUvB = vRoadWorldPos.xz * 0.215 * mat2(0.8, -0.6, 0.6, 0.8) + vec2(4.1, -2.7) - agingWarp * 0.6;
            agingSampleA = texture2D(uRoadAgingMap, agingUvA).rgb;
            agingSampleB = texture2D(uRoadAgingMap, agingUvB).rgb;

            // 1) Branching & alligator asphalt cracks modulated by track-generated crackIntensity
            if (agingCrackLvl > 0.04 && tarmacCore > 0.01) {
              float crackCluster = smoothstep(0.16, 0.72, agingMacroNoise * 0.64 + agingMidNoise * 0.36 + agingCrackLvl * 0.42);
              float rawCrack = max(agingSampleA.r, agingSampleB.r * 0.78);
              float fissureThresh = mix(0.62, 0.16, agingCrackLvl);
              agingCrackMask = smoothstep(fissureThresh, fissureThresh + 0.36, rawCrack)
                * crackCluster * agingCrackLvl * tarmacCore * agingDistFade;
              float agingCrackEdge = smoothstep(fissureThresh - 0.14, fissureThresh + 0.08, rawCrack)
                * (1.0 - agingCrackMask) * crackCluster * agingCrackLvl * tarmacCore * agingDistFade;

              diffuseColor.rgb *= mix(1.0, 1.06, agingCrackEdge * 0.46 * (1.0 - lanePaintMask * 0.7));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.24, 0.25, 0.27), agingCrackMask * 0.84);
              wearRoughDelta += agingCrackMask * 0.16;
            }

            // 2) Faded, scuffed & chipped center and edge lane markings
            if (lanePaintMask > 0.01 && agingFadeLvl > 0.03) {
              float paintIntegrity = clamp(agingSampleA.b * 0.62 + agingSampleB.b * 0.38, 0.0, 1.0);
              float wearWave = roadFbm(vRoadWorldPos.xz * 0.18 + vec2(-5.2, 8.4));
              float erosionCutoff = agingFadeLvl * (0.62 + 0.56 * wearWave);
              float chipErosion = 1.0 - smoothstep(erosionCutoff - 0.18, erosionCutoff + 0.22, paintIntegrity);
              float effectiveFade = clamp(agingFadeLvl * 0.32 + chipErosion * 0.82, 0.0, 0.95) * agingDistFade;
              markingRetention = 1.0 - effectiveFade;

              float crownLum = mix(0.155, 0.195, exp(-pow((latU - 0.5) / 0.25, 2.0)));
              vec3 underAsphalt = vec3(crownLum * 0.98, crownLum * 1.00, crownLum * 1.03) * clamp(patinaMul, 0.78, 1.15);
              underAsphalt = mix(underAsphalt, underAsphalt * vec3(0.28, 0.29, 0.31), agingCrackMask * 0.85);
              diffuseColor.rgb = mix(diffuseColor.rgb, underAsphalt, lanePaintMask * effectiveFade * 0.92);
              wearRoughDelta += lanePaintMask * effectiveFade * 0.12;
            }
          }

          // Compute screen-space crack relief gradient unconditionally outside branches for quad-safe derivatives
          vec2 agingCrackGrad = vec2(dFdx(agingCrackMask), dFdy(agingCrackMask));

          // 3) Organic creeping moss & lichen colonies encroaching from both road edges (plus damp crack wisps)
          if (agingMossLvl > 0.04) {
            float edgeDist = min(latU, 1.0 - latU);
            float edgeMossWarp = (agingMacroNoise - 0.5) * 0.11 + (agingMidNoise - 0.5) * 0.065;
            float maxReach = mix(0.085, 0.275, agingMossLvl);
            float edgeReachMask = 1.0 - smoothstep(maxReach * 0.22, maxReach, edgeDist + edgeMossWarp);
            float mossColonyTex = clamp(agingSampleA.g * 0.65 + agingSampleB.g * 0.55, 0.0, 1.0);
            float mossNoise = roadFbm(vRoadWorldPos.xz * 0.48 + vec2(3.1, -7.4));
            float colonyField = mix(mossNoise, mossColonyTex * 0.72 + mossNoise * 0.42, agingDistFade);
            float edgeMossGrowth = smoothstep(0.24, 0.72, colonyField + agingMossLvl * 0.26)
              * edgeReachMask * smoothstep(0.04, 0.26, agingMossLvl);
            float crackMossGrowth = agingCrackMask * smoothstep(0.32, 0.85, agingMossLvl)
              * smoothstep(0.28, 0.76, colonyField) * 0.72;
            roadEdgeMossMask = clamp(max(edgeMossGrowth * 0.86, crackMossGrowth), 0.0, 0.90);

            if (roadEdgeMossMask > 0.005) {
              ${
                isWinter
                  ? `vec3 mossDeep = vec3(0.54, 0.64, 0.76);
              vec3 mossVelvet = vec3(0.76, 0.85, 0.94);
              vec3 mossTip = vec3(0.92, 0.96, 1.0);`
                  : `vec3 mossDeep = vec3(0.055, 0.115, 0.028);
              vec3 mossVelvet = vec3(0.125, 0.235, 0.046);
              vec3 mossTip = vec3(0.185, 0.275, 0.062);`
              }
              vec3 mossCol = mix(mossDeep, mossVelvet, smoothstep(0.25, 0.75, colonyField));
              mossCol = mix(mossCol, mossTip, smoothstep(0.62, 0.92, agingSampleB.g) * 0.45);
              diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, roadEdgeMossMask);
              markingRetention *= (1.0 - roadEdgeMossMask * 0.85);
            }
          }

         float leftRut = exp(-pow((latU - 0.31) / 0.125, 2.0));
         float rightRut = exp(-pow((latU - 0.69) / 0.125, 2.0));
         float centerBasin = exp(-pow((latU - 0.50) / 0.24, 2.0)) * 0.55;
         float rutProfile = clamp(max(leftRut, rightRut) + centerBasin * 0.4, 0.0, 1.0);

         // Organic multi-scale puddle basins along wheel tracks & hollows with feathered shorelines (zero straight lines)
         float basinMacro = roadFbm(vRoadWorldPos.xz * vec2(0.16, 0.13));
         float basinDetail = roadNoise2D(vRoadWorldPos.xz * 0.52 + vec2(2.4, -5.1));
         float edgeWarp = (basinDetail - 0.5) * 0.08;
         float organicTarmacCore = smoothstep(0.10, 0.24, latU + edgeWarp) * (1.0 - smoothstep(0.76, 0.90, latU + edgeWarp));
         float puddlePotential = (basinMacro * 0.76 + basinDetail * 0.24) * (0.58 + 0.42 * rutProfile) * organicTarmacCore;

         // Puddles appear dynamically as uPuddleLevel rises above 0 with wide feathered shorelines
         float puddleThreshold = mix(0.86, 0.36, clamp(uPuddleLevel, 0.0, 1.0));
         float roadPuddleMask = uPuddleLevel > 0.005
           ? smoothstep(puddleThreshold - 0.03, puddleThreshold + 0.22, puddlePotential) * clamp(uPuddleLevel * 1.12, 0.0, 1.0)
           : 0.0;
         float roadWetRim = uPuddleLevel > 0.005
           ? smoothstep(puddleThreshold - 0.16, puddleThreshold + 0.08, puddlePotential) * clamp(uPuddleLevel, 0.0, 1.0)
           : 0.0;

         // Subtle lateral road-crown & gutter-trough ambient occlusion toward the stone wall base
         float latFromCenter = abs(latU - 0.5) * 2.0;
         float roadCrownAO = mix(1.0, 0.82, smoothstep(0.54, 0.98, latFromCenter));
         diffuseColor.rgb *= roadCrownAO;

         // Deep soaked-charcoal asphalt darkening when wet + darker damp shore ring around puddles
         float porousDarken = mix(${isWinter ? '0.84' : '1.0'}, 0.56, uRoadWetness) * mix(1.0, 0.76, roadWetRim);
         diffuseColor.rgb *= porousDarken;
         // Subtle non-repeating mossy/grassy (or snowy frost on Winter) breakup along the outermost road edges
         float outerDirtEdge = 1.0 - smoothstep(0.0, ${isWinter ? '0.165' : '0.075'}, min(latU, 1.0 - latU));
         if (outerDirtEdge > 0.005) {
           float edgeMossNoise = roadFbm(vRoadWorldPos.xz * 0.42 + vec2(3.1, -7.4));
           ${
             isWinter
               ? `float edgePatch = smoothstep(0.22, 0.74, edgeMossNoise + outerDirtEdge * 0.38) * outerDirtEdge;
           float frostGlint = smoothstep(0.76, 0.97, roadNoise2D(vRoadWorldPos.xz * 6.5));
           vec3 vergeMossTint = mix(vec3(0.70, 0.79, 0.89), vec3(0.93, 0.97, 1.0), edgeMossNoise) + vec3(0.10, 0.12, 0.16) * frostGlint;
           diffuseColor.rgb = mix(diffuseColor.rgb, vergeMossTint, edgePatch * 0.92);`
               : `float edgePatch = smoothstep(0.36, 0.78, edgeMossNoise) * outerDirtEdge;
           vec3 vergeMossTint = vec3(0.11, 0.21, 0.048) * mix(1.0, 0.68, uRoadWetness);
           diffuseColor.rgb = mix(diffuseColor.rgb, vergeMossTint, edgePatch * 0.58);`
           }
         }
         // Subtle cool dark-slate water tint in standing puddle basins
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.82, 0.90), roadPuddleMask * 0.45);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Wet asphalt develops a controlled dark sheen; standing puddles are smoother water film
         // Dampen asphalt wear roughness delta when wet/submerged so patches never cut straight lines across puddles
         float wetPatchVar = roadNoise2D(vRoadWorldPos.xz * 0.28);
         float wetWearDamp = (1.0 - roadPuddleMask) * (1.0 - uRoadWetness * 0.78);
         float wetRough = clamp(mix(0.84, mix(0.28, 0.42, wetPatchVar), uRoadWetness) + wearRoughDelta * wetWearDamp, 0.16, 0.96);
         float baseRoadRough = mix(wetRough, 0.06, roadPuddleMask);
         // Velvety matte roughness for encroaching road-edge moss & lichen colonies
         float mossRoughTarget = mix(0.95, 0.70, uRoadWetness);
         baseRoadRough = mix(baseRoadRough, mossRoughTarget, roadEdgeMossMask * (1.0 - roadPuddleMask * 0.65));
         // Screen-space derivative (Toksvig) specular anti-aliasing widens roughness at grazing distances to prevent shimmer
         vec2 roadPosDx = dFdx(vRoadWorldPos.xz);
         vec2 roadPosDy = dFdy(vRoadWorldPos.xz);
         float footprintVar = clamp((dot(roadPosDx, roadPosDx) + dot(roadPosDy, roadPosDy)) * 0.042, 0.0, 0.14);
         roughnessFactor = clamp(sqrt(baseRoadRough * baseRoadRough + footprintVar), 0.05, 0.98);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         // Subtle recessed fissure normal perturbation along cracked tarmac before puddle flattening
         normal = normalize(normal + vec3(agingCrackGrad.x * 1.4, agingCrackGrad.y * 1.4, 0.0) * (1.0 - roadPuddleMask * 0.85));
         // Flatten asphalt aggregate bump normal inside standing water & add raindrop ripple perturbation
         vec2 roadRipple = computeRainRipples(vRoadWorldPos.xz, uPuddleTime, uRainIntensity * (0.25 + 0.75 * roadPuddleMask));
         vec3 flatViewN = normalize(vRoadViewNormal);
         vec3 rippleViewN = normalize(flatViewN + vec3(roadRipple.x * 0.08, roadRipple.y * 0.08, 0.0));
         normal = normalize(mix(normal, rippleViewN, roadPuddleMask * 0.93 + uRoadWetness * 0.28));`
      )
      .replace(
        '#include <opaque_fragment>',
        `// Subtle glass-bead retro-reflection on white lane markings at dusk, night, or fog (diminished where markings have faded)
         if (lanePaintMask > 0.02 && (uNightGlow > 0.04 || uHeadlightActive > 0.5)) {
           float paintDist = length(roadLodCamPos - vRoadWorldPos);
           float paintBeam = smoothstep(2.0, 7.0, paintDist) * (1.0 - smoothstep(42.0, 88.0, paintDist));
           float paintRetro = (uNightGlow * 0.22 + uHeadlightActive * (0.18 + uNightGlow * 0.34)) * paintBeam * lanePaintMask * markingRetention;
           outgoingLight += vec3(0.95, 0.96, 0.92) * paintRetro;
         }
         // Controlled wet-asphalt & puddle reflection (50% softer reflectivity; zero flat-decal seams + Toksvig Specular AA)
         if (uWetReflection > 0.005 || roadPuddleMask > 0.005) {
           float roadCamDist = length(roadLodCamPos - vRoadWorldPos);
           float reflDistFade = 1.0 - smoothstep(45.0, 195.0, roadCamDist);
           vec3 viewDirW = normalize(cameraPosition - vRoadWorldPos);
           vec3 worldN = normalize(vRoadWorldNormal + vec3(roadRipple.x * 0.09, 0.0, roadRipple.y * 0.09));
           vec3 dndu = dFdx(worldN);
           vec3 dndv = dFdy(worldN);
           float normalVar = clamp(dot(dndu, dndu) + dot(dndv, dndv), 0.0, 0.35);
           float specAaScale = 1.0 / (1.0 + normalVar * 18.0 + footprintVar * 14.0);
           float ndotv = clamp(dot(worldN, viewDirW), 0.0, 1.0);
           // Schlick Fresnel for water/wet asphalt (F0 = 0.02..0.04)
           float fresnel = 0.03 + 0.97 * pow(1.0 - ndotv, 4.2);

           vec3 reflDir = reflect(-viewDirW, worldN);
           float skyElev = clamp(reflDir.y, 0.0, 1.0);
           vec3 envSky = mix(uSkyHorizonColor, uSkyZenithColor, pow(skyElev, 0.65));

           // Reflected overcast cloud streaks & roadside tree-canopy silhouettes (scaled to sky luminance so night stays dark)
           float cloudRefl = roadFbm(reflDir.xz / max(0.22, reflDir.y + 0.35) * 1.4 + vec2(uPuddleTime * 0.025, 0.0));
           envSky = mix(envSky, envSky * 1.14, smoothstep(0.38, 0.78, cloudRefl) * 0.45);

           float edgeCanopy = smoothstep(0.18, 0.44, abs(latU - 0.5)) * (1.0 - smoothstep(0.05, 0.48, skyElev));
           vec3 treeReflCol = mix(vec3(0.05, 0.10, 0.06), uSkyHorizonColor * 0.35, 0.35);
           envSky = mix(envSky, treeReflCol, edgeCanopy * 0.52);

           // Reflected sun/moon/headlight glints with screen-space normal variance Specular AA
           float specExp = max(12.0, mix(36.0, 160.0, roadPuddleMask) * specAaScale);
           float sunSpec = pow(max(0.0, dot(reflDir, normalize(uSunDirection))), specExp) * sqrt(specAaScale);
           vec3 specGlint = uSunColor * sunSpec * (0.14 + 0.48 * roadPuddleMask);

           // Warm lantern / bike headlight reflection streak on wet road at dusk, night, or fog
           float forwardGlint = pow(max(0.0, 1.0 - abs(latU - 0.5) * 2.4), 2.5) * pow(1.0 - ndotv, 2.5);
           vec3 nightGlint = vec3(1.0, 0.82, 0.48) * forwardGlint * uNightGlow * (0.09 + 0.19 * roadPuddleMask);

           float mossReflDamp = 1.0 - roadEdgeMossMask * 0.78;
           float reflWeight = clamp(
             (uWetReflection * 0.14 * fresnel + roadPuddleMask * uPuddleReflection * (0.17 + 0.31 * fresnel)) * reflDistFade * mossReflDamp,
             0.0,
             0.38
           );
           outgoingLight = mix(outgoingLight, envSky + specGlint + nightGlint, reflWeight) + (specGlint + nightGlint) * reflDistFade * mossReflDamp * 0.12;
         } else if (uHotHeatShimmer > 0.01) {
           // Subtle summer asphalt heat-mirage shimmer in the far lane at shallow grazing angles
           float mirageDist = length(roadLodCamPos - vRoadWorldPos);
           float mirageBand = smoothstep(34.0, 82.0, mirageDist) * (1.0 - smoothstep(130.0, 215.0, mirageDist));
           if (mirageBand > 0.005) {
             vec3 mView = normalize(cameraPosition - vRoadWorldPos);
             float grazing = pow(1.0 - clamp(dot(normalize(vRoadWorldNormal), mView), 0.0, 1.0), 4.0);
             float shimmerRipple = sin(vRoadWorldPos.x * 2.4 + vRoadWorldPos.z * 1.9 - uPuddleTime * 6.8 + roadNoise2D(vRoadWorldPos.xz * 0.45 + vec2(0.0, -uPuddleTime * 1.6)) * 5.2);
             float mirageMask = mirageBand * grazing * tarmacCore * smoothstep(-0.15, 0.85, shimmerRipple) * uHotHeatShimmer;
             vec3 mirageCol = mix(uSkyHorizonColor, uSunColor, 0.28) * 1.08;
             outgoingLight = mix(outgoingLight, mirageCol, clamp(mirageMask * 0.46, 0.0, 0.44));
           }
         }
         #include <opaque_fragment>`
      );
  };
}

/**
 * Builds an InstancedMesh of physical puddle water-film decals positioned along the road's
 * wheel tracks and dips. Each puddle organically expands outward from its basin center
 * as uPuddleLevel rises (when weather is 'rain' or 'storm') and reflects the sky, clouds,
 * roadside trees, and concentric raindrop ripples.
 */
export function buildRoadPuddlesMesh(
  track: TrackData,
  puddleMap: THREE.CanvasTexture,
  uniforms: RoadPuddleShaderUniforms
): {
  mesh: THREE.InstancedMesh;
  material: THREE.MeshStandardMaterial;
  geometry: THREE.BufferGeometry;
  placements: RoadPuddlePlacement[];
} {
  const placements = generateRoadPuddlePlacements(track);
  const geometry = new THREE.PlaneGeometry(1, 1, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: puddleMap,
    transparent: true,
    depthWrite: false,
    roughness: 0.05,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  material.customProgramCacheKey = () => 'road-puddle-decal-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPuddleTime = uniforms.uPuddleTime;
    shader.uniforms.uPuddleLevel = uniforms.uPuddleLevel;
    shader.uniforms.uRainIntensity = uniforms.uRainIntensity;
    shader.uniforms.uPuddleReflection = uniforms.uPuddleReflection;
    shader.uniforms.uNightGlow = uniforms.uNightGlow;
    shader.uniforms.uSkyHorizonColor = uniforms.uSkyHorizonColor;
    shader.uniforms.uSkyZenithColor = uniforms.uSkyZenithColor;
    shader.uniforms.uSunColor = uniforms.uSunColor;
    shader.uniforms.uSunDirection = uniforms.uSunDirection;
    shader.uniforms.uLodFrozenViewAnchor = sharedLodFreezeUniforms.uLodFrozenViewAnchor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vPuddleWorldPos;
         varying vec3 vPuddleWorldNormal;
         varying vec2 vPuddleUv;
         varying float vPuddleSeed;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vPuddleUv = uv;
         vec4 pInst = vec4(0.0, 0.0, 0.0, 1.0);
         #ifdef USE_INSTANCING
           pInst = instanceMatrix * pInst;
         #endif
         vPuddleSeed = fract(sin(dot(pInst.xz, vec2(12.9898, 78.233))) * 43758.5453);`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vec4 puddleWp = modelMatrix * vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           puddleWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
         #endif
         vPuddleWorldPos = puddleWp.xyz;
         vec3 puddleWn = objectNormal;
         #ifdef USE_INSTANCING
           puddleWn = mat3(instanceMatrix) * puddleWn;
         #endif
         vPuddleWorldNormal = normalize(mat3(modelMatrix) * puddleWn);`
      );

    const needsPuddleAnchorDecl = !shader.fragmentShader.includes('uLodFrozenViewAnchor');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uPuddleTime;
         uniform float uPuddleLevel;
         uniform float uRainIntensity;
         uniform float uPuddleReflection;
         uniform float uNightGlow;
         uniform vec3 uSkyHorizonColor;
         uniform vec3 uSkyZenithColor;
         uniform vec3 uSunColor;
         uniform vec3 uSunDirection;${
           needsPuddleAnchorDecl ? '\n         uniform vec3 uLodFrozenViewAnchor;' : ''
         }

         varying vec3 vPuddleWorldPos;
         varying vec3 vPuddleWorldNormal;
         varying vec2 vPuddleUv;
         varying float vPuddleSeed;

         float puddleDecalHash(vec2 p) {
           p = fract(p * vec2(127.1, 311.7));
           p += dot(p, p + 34.19);
           return fract(p.x * p.y);
         }

         vec2 puddleDecalRipples(vec2 worldXZ, float time, float intensity) {
           if (intensity <= 0.01) return vec2(0.0);
           vec2 sum = vec2(0.0);
           for (int k = 0; k < 2; k++) {
             float sc = k == 0 ? 1.8 : 2.7;
             vec2 uv = worldXZ * sc + vec2(float(k) * 11.3, float(k) * 5.9);
             vec2 cell = floor(uv);
             vec2 loc = fract(uv) - 0.5;
             float s = puddleDecalHash(cell + float(k) * 23.0);
             vec2 off = (vec2(puddleDecalHash(cell + 2.3), puddleDecalHash(cell + 7.1)) - 0.5) * 0.4;
             vec2 d = loc - off;
             float dist = length(d);
             float cyc = fract(time * (1.35 + s * 0.6) + s);
             float rad = cyc * 0.44;
             float wave = sin((dist - rad) * 62.0) * exp(-abs(dist - rad) * 19.0);
             float env = (1.0 - cyc) * smoothstep(0.0, 0.06, cyc) * smoothstep(0.46, 0.08, dist);
             vec2 dir = dist > 0.001 ? d / dist : vec2(0.0);
             sum += dir * (wave * env);
           }
           return sum * intensity;
         }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         // Alpha channel of puddleMap encodes normalized basin depth (1 at center, 0 at outer edge).
         // Strict radial UV border fade guarantees zero straight quad edges at any puddle level.
         vec2 uvCentered = vPuddleUv * 2.0 - 1.0;
         float borderFade = 1.0 - smoothstep(0.62, 0.94, length(uvCentered));
         float basinDepth = sampledDiffuseColor.a * borderFade;
         float localLevel = clamp(uPuddleLevel * (1.08 - vPuddleSeed * 0.16), 0.0, 1.0);
         float edgeCutoff = 1.0 - localLevel * 0.92;
         float waterCore = smoothstep(edgeCutoff, edgeCutoff + 0.26, basinDepth);
         float dampRing = smoothstep(max(0.02, edgeCutoff - 0.14), edgeCutoff + 0.10, basinDepth);
         if (dampRing < 0.01 || uPuddleLevel < 0.005) discard;`
      )
      .replace(
        '#include <opaque_fragment>',
        `vec2 decalRipple = puddleDecalRipples(vPuddleWorldPos.xz, uPuddleTime, uRainIntensity);
         vec3 pViewDir = normalize(cameraPosition - vPuddleWorldPos);
         vec3 pNormal = normalize(vPuddleWorldNormal + vec3(decalRipple.x * 0.11, 0.0, decalRipple.y * 0.11));
         vec3 pDndu = dFdx(pNormal);
         vec3 pDndv = dFdy(pNormal);
         float pNormVar = clamp(dot(pDndu, pDndu) + dot(pDndv, pDndv), 0.0, 0.35);
         float pSpecAa = 1.0 / (1.0 + pNormVar * 18.0);
         float pNdotV = clamp(dot(pNormal, pViewDir), 0.0, 1.0);
         float pFresnel = 0.04 + 0.96 * pow(1.0 - pNdotV, 3.8);

         vec3 pReflDir = reflect(-pViewDir, pNormal);
         float pSkyElev = clamp(pReflDir.y, 0.0, 1.0);
         vec3 pSkyCol = mix(uSkyHorizonColor, uSkyZenithColor, pow(pSkyElev, 0.6));

         // Subtle reflected cloud variation & roadside tree canopy silhouettes inside the puddle mirror
         float cloudWave = sin(pReflDir.x * 5.5 + uPuddleTime * 0.14) * cos(pReflDir.z * 4.5 - uPuddleTime * 0.1);
         pSkyCol = mix(pSkyCol, pSkyCol * 1.22 + vec3(0.05), smoothstep(-0.2, 0.7, cloudWave) * 0.45);
         float treeBand = 1.0 - smoothstep(0.06, 0.42, pSkyElev);
         pSkyCol = mix(pSkyCol, vec3(0.09, 0.16, 0.10), treeBand * 0.38);

         // Expanding concentric raindrop ring highlights on the water film
         float rippleCrest = clamp(length(decalRipple) * 1.45, 0.0, 1.0);
         vec3 rippleHighlight = mix(uSkyHorizonColor, vec3(0.92, 0.96, 1.0), 0.5) * rippleCrest * 0.32;

         // Direct sun / moon / bike light specular reflection on puddle water with Toksvig Specular AA
         float pSunSpec = pow(max(0.0, dot(pReflDir, normalize(uSunDirection))), max(16.0, 140.0 * pSpecAa)) * sqrt(pSpecAa);
         vec3 pSpecCol = uSunColor * pSunSpec * 1.15 + vec3(1.0, 0.84, 0.52) * uNightGlow * pow(1.0 - pNdotV, 3.0) * 0.35;

         // Darkened wet asphalt rim around the puddle transitioning into reflective water core
         vec3 wetRimCol = vec3(0.11, 0.12, 0.13);
         vec3 waterCol = mix(wetRimCol, pSkyCol + rippleHighlight + pSpecCol, clamp(0.42 + pFresnel * 0.58, 0.0, 1.0));
         outgoingLight = mix(wetRimCol, waterCol, waterCore);

         float distFade = 1.0 - smoothstep(50.0, 185.0, length(vViewPosition + uLodFrozenViewAnchor));
         float puddleAlpha = mix(dampRing * 0.32, clamp(0.46 + pFresnel * 0.46 + rippleCrest * 0.18, 0.0, 0.92), waterCore)
           * clamp(uPuddleReflection * 1.1, 0.0, 1.0)
           * distFade;
         gl_FragColor = vec4(outgoingLight, puddleAlpha);`
      );
  };

  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.visible = false; // Enabled dynamically when uPuddleLevel > 0.005 (rain/storm)

  const roadUp = new THREE.Vector3(0, 1, 0);
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const rotY = new THREE.Matrix4();
  const scale = new THREE.Matrix4();
  const mat = new THREE.Matrix4();

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    fwd.set(p.tx, p.ty, p.tz).normalize();
    right.set(p.rx, 0, p.rz).normalize();
    normal.crossVectors(fwd, right).normalize();
    if (normal.y < 0) normal.negate();
    if (normal.lengthSq() < 0.01) normal.copy(roadUp);
    right.crossVectors(normal, fwd).normalize();

    basis.makeBasis(right, normal, fwd);
    rotY.makeRotationY(p.yaw);
    scale.makeScale(p.width, 1, p.length);

    mat.multiplyMatrices(basis, rotY).multiply(scale);
    // Offset slightly above road surface (y + ROAD_SURFACE_OFFSET + 0.008) so decals never clip tarmac
    mat.setPosition(p.x, p.y + ROAD_SURFACE_OFFSET + 0.008, p.z);
    mesh.setMatrixAt(i, mat);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();

  return { mesh, material, geometry, placements };
}
