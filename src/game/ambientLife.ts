import * as THREE from 'three';
import {
  hash2D,
  isPointInRiderForwardFov,
  PROCEDURAL_FORWARD_FOV_DEG,
  ROAD_HALF_WIDTH,
  ROAD_SURFACE_OFFSET,
  WALL_OFFSET,
  type TrackData,
} from './track';
import type { AtmosphereState, GraphicsConfig, GraphicsQuality, WeatherMode } from './types';
import type { ProceduralTextureSet } from './textures';
import {
  computeBirdFlockWeatherProfile,
  createDistantBirdFlockSystem,
} from './birdFlocks';
import { createDalesPlaneSystem } from './dalesPlane';
import { ART_TECHNIQUES } from './storybookStyle';

export interface AmbientLifeSystem {
  group: THREE.Group;
  update: (
    elapsed: number,
    dt: number,
    atmo: AtmosphereState,
    weather?: WeatherMode,
    focusPos?: { x: number; z: number },
    riderHeading?: number
  ) => void;
  dispose: () => void;
}

export interface SheepPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  isBrown: boolean;
  toneVariant: number;
  phase: number;
  grazeSpeed: number;
  basePitch: number;
}

interface BirdInstance {
  root: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  centerX: number;
  centerZ: number;
  orbitRadiusX: number;
  orbitRadiusZ: number;
  altitude: number;
  angularSpeed: number;
  phase: number;
  flapSpeed: number;
  glideOffset: number;
}

interface WaterUniformSet {
  uWaterTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uShallowCol: { value: THREE.Color };
  uDeepCol: { value: THREE.Color };
  uSkyCol: { value: THREE.Color };
  /** Green bank/tree-line colour reflected near shores (water technique). */
  uBankCol: { value: THREE.Color };
  uDaylight: { value: number };
  uLighthousePos: { value: THREE.Vector2 };
}

/**
 * Computes deterministic grazing sheep placements for the active route/biome.
 * - Roadside pasture flocks outside stone walls for every biome with sheep.
 * - On Yorkshire Dales, adds dense central-valley pasture flocks (~10x more sheep).
 * - Guarantees ~25% warm brown wool sheep and ~75% cream wool sheep.
 */
export function generateSheepPlacements(
  track: TrackData,
  quality: GraphicsQuality,
  sampleTerrainMeshHeight?: (x: number, z: number) => number
): SheepPlacement[] {
  const biome = track.biome;
  if (biome.sheepFlockCount <= 0) return [];

  const waterBody = biome.waterBody;
  const minLandY = waterBody ? waterBody.waterLevelY + 1.15 : -100;
  const bs = track.bridgeSite;
  const placements: SheepPlacement[] = [];

  const isInBrookCorridor = (x: number, z: number): boolean => {
    const bdx = x - bs.x;
    const bdz = z - bs.z;
    const signedAlong = bdx * bs.tx + bdz * bs.tz;
    const signedAcross = bdx * bs.rx + bdz * bs.rz;
    const acrossAbs = Math.abs(signedAcross);
    if (acrossAbs > 74) return false;
    const meander = Math.sin(signedAcross * 0.065) * 3.0 * Math.min(1, acrossAbs / 14);
    return Math.abs(signedAlong - meander) < 14.5;
  };

  const sampleGround = (x: number, z: number): number => {
    const hAna = track.groundHeightAt(x, z);
    if (!sampleTerrainMeshHeight) return hAna;
    return Math.min(hAna, sampleTerrainMeshHeight(x, z));
  };

  const canPlaceAt = (x: number, z: number, minRoadDist: number): number | null => {
    if (track.queryRoad(x, z).distance < minRoadDist) return null;
    if (isInBrookCorridor(x, z)) return null;
    const y = sampleGround(x, z);
    if (y < minLandY || y > 36) return null;
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz < 1.8) return null;
    }
    return y;
  };

  const pushSheep = (x: number, y: number, z: number, seedA: number, seedB: number): void => {
    const idx = placements.length;
    const block = Math.floor(idx / 4);
    const brownSlot = Math.floor(hash2D(block * 13.7 + 5.1, 211) * 4) % 4;
    const isBrown = idx % 4 === brownSlot;

    placements.push({
      x,
      y,
      z,
      yaw: hash2D(seedA, seedB + 53) * Math.PI * 2,
      scale: 0.88 + hash2D(seedA, seedB + 47) * 0.26,
      isBrown,
      toneVariant: Math.floor(hash2D(seedA + 3, seedB + 71) * 3) % 3,
      phase: hash2D(seedA + 7, seedB + 59) * Math.PI * 2,
      grazeSpeed: 0.45 + hash2D(seedA + 11, seedB + 61) * 0.4,
      basePitch: 0.35 + hash2D(seedA + 13, seedB + 67) * 0.3,
    });
  };

  // 1. Roadside flocks along the loop
  const flockCount = biome.sheepFlockCount;
  const totalPts = track.points.length;

  for (let f = 0; f < flockCount; f++) {
    const sampleFrac = f === 0 ? 0.055 : (0.14 + (f / flockCount) * 0.78) % 1;
    const pt = track.points[Math.floor(sampleFrac * totalPts) % totalPts];
    const side = f === 0 ? 1 : hash2D(f, 31) < 0.5 ? -1 : 1;
    const flockDist = WALL_OFFSET + 8.5 + hash2D(f, 37) * 11.5;
    const centerX = pt.x + pt.rx * side * flockDist;
    const centerZ = pt.z + pt.rz * side * flockDist;

    const flockSize = quality === 'low' ? 3 : 5;
    for (let s = 0; s < flockSize; s++) {
      const ang = (s / flockSize) * Math.PI * 2 + hash2D(f * 13 + s, 41) * 0.9;
      const rad = 1.6 + hash2D(f * 13 + s, 43) * 4.8;
      const sx = centerX + Math.cos(ang) * rad;
      const sz = centerZ + Math.sin(ang) * rad;
      const sy = canPlaceAt(sx, sz, WALL_OFFSET + 4.2);
      if (sy === null) continue;
      pushSheep(sx, sy, sz, f * 17 + s, 10);
    }
  }

  // 2. Yorkshire Dales central valley meadows — 10x more grazing flocks filling the middle of the map
  if (track.routeId === 'dales') {
    const centralFlocks = quality === 'low' ? 28 : 38;
    const sheepPerFlock = quality === 'low' ? 5 : 6;
    const minX = 18;
    const maxX = 248;
    const minZ = -218;
    const maxZ = 152;
    const cols = 6;
    const rows = Math.ceil(centralFlocks / cols);

    for (let f = 0; f < centralFlocks; f++) {
      const col = f % cols;
      const row = Math.floor(f / cols);
      const cellW = (maxX - minX) / cols;
      const cellH = (maxZ - minZ) / rows;
      const cx = minX + (col + 0.16 + hash2D(f * 7 + 1, 307) * 0.68) * cellW;
      const cz = minZ + (row + 0.16 + hash2D(f * 7 + 2, 311) * 0.68) * cellH;

      // Keep flock anchored inside the open central valley meadows
      if (track.queryRoad(cx, cz).distance < WALL_OFFSET + 6.5) continue;

      const count = sheepPerFlock + (hash2D(f, 313) > 0.55 ? 2 : 0);
      for (let s = 0; s < count; s++) {
        const ang = (s / count) * Math.PI * 2 + hash2D(f * 29 + s, 317) * 1.1;
        const rad = 1.8 + hash2D(f * 29 + s, 331) * 11.5;
        const sx = cx + Math.cos(ang) * rad;
        const sz = cz + Math.sin(ang) * rad;
        const sy = canPlaceAt(sx, sz, WALL_OFFSET + 5.5);
        if (sy === null) continue;
        pushSheep(sx, sy, sz, f * 37 + s + 500, 120);
      }
    }
  }

  return placements;
}

export interface CoastalLighthousePlacement {
  x: number;
  y: number;
  z: number;
  foundationY: number;
  lanternY: number;
  towerHeight: number;
}

/**
 * Deterministic headland skerry coordinates for the Coastal Cliff Lane lighthouse.
 * Positioned ~135m ahead-left of the Coastal start point (~18 deg left of forward)
 * on a rocky outcrop overlooking the western bay, clear of the road and cliff edge.
 */
export const COASTAL_LIGHTHOUSE_SITE = {
  x: -58,
  z: -78,
} as const;

export function getCoastalLighthousePlacement(
  track: TrackData
): CoastalLighthousePlacement | null {
  if (track.routeId !== 'coastal') return null;
  const x = COASTAL_LIGHTHOUSE_SITE.x;
  const z = COASTAL_LIGHTHOUSE_SITE.z;
  const waterLevelY = track.biome.waterBody?.waterLevelY ?? -2.2;
  const terrainY = track.groundHeightAt(x, z);
  const plateauY = Math.max(terrainY + 3.0, waterLevelY + 7.2);
  const foundationY = waterLevelY - 4.8;
  const towerHeight = 32.0;
  // Plinth rises 3.6m above plateau, tower 32m, gallery 1.55m, murette 1.6m, lantern half-height 1.725m
  const lanternY = plateauY + 3.6 + towerHeight + 1.55 + 1.6 + 1.725;
  return {
    x,
    y: plateauY,
    z,
    foundationY,
    lanternY,
    towerHeight,
  };
}

function createLighthouseTowerTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Classic coastal British daymark: bold high-contrast crimson-red and bright white horizontal bands
  const bands = [
    { start: 0.0, end: 0.16, color: '#c8201b' },
    { start: 0.16, end: 0.34, color: '#faf7f0' },
    { start: 0.34, end: 0.52, color: '#c8201b' },
    { start: 0.52, end: 0.70, color: '#faf7f0' },
    { start: 0.70, end: 0.86, color: '#c8201b' },
    { start: 0.86, end: 1.0, color: '#f6f2e8' },
  ];

  for (const band of bands) {
    const y0 = Math.floor(band.start * canvas.height);
    const y1 = Math.ceil(band.end * canvas.height);
    ctx.fillStyle = band.color;
    ctx.fillRect(0, y0, canvas.width, y1 - y0);
  }

  // Subtle horizontal stone-course lines & limewash plaster grain
  ctx.fillStyle = 'rgba(28, 26, 24, 0.08)';
  for (let y = 0; y < canvas.height; y += 22) {
    ctx.fillRect(0, y, canvas.width, 2);
  }
  for (let i = 0; i < 420; i++) {
    const px = hash2D(i, 901) * canvas.width;
    const py = hash2D(i, 907) * canvas.height;
    const w = 14 + hash2D(i, 911) * 44;
    const h = 4 + hash2D(i, 919) * 14;
    const light = hash2D(i, 929) > 0.5;
    ctx.fillStyle = light ? 'rgba(255, 252, 244, 0.06)' : 'rgba(30, 26, 22, 0.06)';
    ctx.fillRect(px, py, w, h);
  }

  // Subtle salt-spray weathering gradient near the bottom base of the tower
  const baseGrad = ctx.createLinearGradient(0, canvas.height * 0.82, 0, canvas.height);
  baseGrad.addColorStop(0, 'rgba(36, 42, 38, 0)');
  baseGrad.addColorStop(1, 'rgba(36, 42, 38, 0.28)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, canvas.height * 0.82, canvas.width, canvas.height * 0.18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createBeaconGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 248, 214, 1.0)');
  grad.addColorStop(0.28, 'rgba(255, 224, 146, 0.65)');
  grad.addColorStop(0.62, 'rgba(255, 196, 102, 0.18)');
  grad.addColorStop(1.0, 'rgba(255, 180, 80, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Injects animated non-repeating multi-scale domain-warped FBM surface ripples,
 * organic shoreline turquoise depth transitions, sun specular glints, and Fresnel
 * sky reflection into a PBR MeshStandardMaterial for coastal ocean, lochs & brooks.
 */
function attachFlowingWaterShader(
  material: THREE.MeshStandardMaterial,
  uniforms: WaterUniformSet,
  flowSpeed: number,
  waveScale: number,
  isOcean = false
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = uniforms.uWaterTime;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uSunCol = uniforms.uSunCol;
    shader.uniforms.uShallowCol = uniforms.uShallowCol;
    shader.uniforms.uDeepCol = uniforms.uDeepCol;
    shader.uniforms.uSkyCol = uniforms.uSkyCol;
    shader.uniforms.uBankCol = uniforms.uBankCol;
    shader.uniforms.uDaylight = uniforms.uDaylight;
    shader.uniforms.uLighthousePos = uniforms.uLighthousePos;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        varying vec3 vWaterWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wPosTmp = modelMatrix * vec4(transformed, 1.0);
        float swell = sin(wPosTmp.x * ${(waveScale * 0.21).toFixed(4)} + wPosTmp.z * ${(waveScale * 0.08).toFixed(4)} + uWaterTime * ${(flowSpeed * 0.95).toFixed(3)}) * ${isOcean ? '0.095' : '0.042'}
                    + cos(wPosTmp.z * ${(waveScale * 0.27).toFixed(4)} - wPosTmp.x * ${(waveScale * 0.13).toFixed(4)} - uWaterTime * ${(flowSpeed * 0.78).toFixed(3)}) * ${isOcean ? '0.075' : '0.032'}
                    + sin((wPosTmp.x * 0.62 - wPosTmp.z * 0.78) * ${(waveScale * 0.14).toFixed(4)} + uWaterTime * ${(flowSpeed * 0.61).toFixed(3)}) * ${isOcean ? '0.06' : '0.018'};
        transformed.y += swell;
        vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunCol;
        uniform vec3 uShallowCol;
        uniform vec3 uDeepCol;
        uniform vec3 uSkyCol;
        uniform vec3 uBankCol;
        uniform float uDaylight;
        uniform vec2 uLighthousePos;
        varying vec3 vWaterWorldPos;

        float waterHash21(vec2 p) {
          p = fract(p * vec2(127.31, 311.73));
          p += dot(p, p + 34.47);
          return fract(p.x * p.y);
        }

        float waterNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = waterHash21(i);
          float b = waterHash21(i + vec2(1.0, 0.0));
          float c = waterHash21(i + vec2(0.0, 1.0));
          float d = waterHash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        // Non-axis-aligned rotated multi-octave FBM to eliminate visible tiling or grid repetition
        float waterFbm3(vec2 p) {
          mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
          float v = 0.0;
          float amp = 0.54;
          v += amp * waterNoise(p);
          p = rot * p * 2.07 + vec2(13.1, 7.7);
          amp *= 0.5;
          v += amp * waterNoise(p);
          p = rot * p * 2.13 + vec2(-9.4, 19.3);
          amp *= 0.5;
          v += amp * waterNoise(p);
          return v;
        }

        float waterWaveHeight(vec2 xz, float t, float detailFade) {
          // Broad non-periodic domain warp curves swells naturally across hundreds of meters
          vec2 macroUv = xz * 0.0115 + vec2(t * 0.038, -t * 0.029);
          float wA = waterNoise(macroUv);
          float wB = waterNoise(macroUv * 1.43 + vec2(17.2, -11.8) - vec2(t * 0.025, t * 0.031));
          vec2 warp = vec2(wA - 0.5, wB - 0.5) * 2.35;

          // Primary & cross-running ocean swells on irrational rotated axes
          mat2 crossRot = mat2(0.68, -0.73, 0.73, 0.68);
          float swellA = waterFbm3(xz * 0.044 + warp + vec2(t * 0.19, t * 0.11));
          float swellB = waterFbm3(crossRot * (xz * 0.064) - warp * 0.65 + vec2(-t * 0.14, t * 0.21));
          float h = swellA * 0.58 + swellB * 0.42;

          // Distance-attenuated wind chop for crisp near/mid water without horizon moire
          if (detailFade > 0.01) {
            float chopA = waterNoise(xz * 0.26 + warp * 1.4 + vec2(t * 0.68, -t * 0.44));
            float chopB = waterNoise(crossRot * (xz * 0.41) - warp * 0.9 + vec2(-t * 0.55, t * 0.73));
            h = mix(h, h * 0.72 + (chopA * 0.55 + chopB * 0.45) * 0.28, detailFade);
          }
          return h;
        }`
      )
      .replace(
        '#include <color_fragment>',
        isOcean
          ? `#include <color_fragment>
        vec3 toCam = cameraPosition - vWaterWorldPos;
        float camDist = length(toCam);
        vec3 viewDirW = toCam / max(camDist, 0.001);
        float detailFade = 1.0 - smoothstep(95.0, 440.0, camDist);
        float tOcean = uWaterTime * ${flowSpeed.toFixed(3)};

        // Organic macro currents & cloud-shadow-like ocean color variation (zero periodic grid)
        float macroPatch = waterFbm3(vWaterWorldPos.xz * 0.0052 + vec2(tOcean * 0.014, -tOcean * 0.011));
        float midPatch = waterFbm3(vWaterWorldPos.xz * 0.0185 + vec2(-tOcean * 0.045, tOcean * 0.032));

        // Finite-difference wave height & surface normal from domain-warped multi-scale FBM
        float eps = mix(1.35, 0.48, detailFade);
        float hC = waterWaveHeight(vWaterWorldPos.xz, tOcean, detailFade);
        float hX = waterWaveHeight(vWaterWorldPos.xz + vec2(eps, 0.0), tOcean, detailFade);
        float hZ = waterWaveHeight(vWaterWorldPos.xz + vec2(0.0, eps), tOcean, detailFade);
        float normalStrength = mix(0.28, 0.56, detailFade);
        vec3 waveNormal = normalize(vec3((hC - hX) * normalStrength / eps * 2.2, 1.0, (hC - hZ) * normalStrength / eps * 2.2));

        // Coastal shallow turquoise near eastern cliffs & lighthouse skerry, deep Atlantic blue offshore
        float coastJitter = (macroPatch - 0.5) * 34.0 + (midPatch - 0.5) * 14.0;
        float coastFactor = smoothstep(-165.0, -24.0, vWaterWorldPos.x + coastJitter);
        float skerryDist = length(vWaterWorldPos.xz - uLighthousePos);
        float skerryShoal = 1.0 - smoothstep(10.0, 34.0, skerryDist + (midPatch - 0.5) * 9.0);
        float shallowMix = clamp(max(coastFactor, skerryShoal * 0.85) * 0.78 + hC * 0.24 + (macroPatch - 0.5) * 0.18, 0.0, 1.0);

        vec3 baseWater = mix(uDeepCol, uShallowCol, shallowMix);
        // Subtle open-ocean dark-indigo depth pockets for natural satellite-like water richness
        baseWater *= mix(0.84, 1.12, clamp(macroPatch * 0.65 + midPatch * 0.35, 0.0, 1.0));

        // Water technique: reflect the bank as well as the sky. Near the
        // coast the reflection is dark green bank/tree-line in elongated
        // ripple streaks; offshore it becomes pure sky reflection.
        float fresnel = pow(1.0 - max(dot(viewDirW, waveNormal), 0.0), 3.6);
        float bankStreak = waterNoise(vec2(vWaterWorldPos.x * 0.32, vWaterWorldPos.z * 0.035) + vec2(tOcean * 0.05, 0.0));
        float bankMix = clamp(coastFactor * (0.55 + 0.45 * bankStreak) * ${ART_TECHNIQUES.bankReflection.toFixed(3)} * (0.45 + 0.55 * fresnel), 0.0, 0.75);
        vec3 bankRefl = uBankCol * (0.32 + 0.5 * uDaylight) * (0.75 + 0.5 * bankStreak);
        vec3 reflectionCol = mix(uSkyCol, bankRefl, bankMix);
        baseWater = mix(baseWater, reflectionCol, clamp(fresnel * 0.42 + bankMix * 0.22, 0.0, 0.55));

        // Irregular organic breaking surf near the rocky coast & lighthouse skerry + scattered whitecaps
        float surfNoise = waterFbm3(vWaterWorldPos.xz * 0.085 + vec2(tOcean * 0.34, -tOcean * 0.22));
        float coastSurfBand = smoothstep(-58.0, -14.0, vWaterWorldPos.x + coastJitter * 0.65)
                            * smoothstep(0.46, 0.74, surfNoise + sin(vWaterWorldPos.x * 0.24 - tOcean * 1.45 + surfNoise * 4.0) * 0.16);
        float skerrySurf = (1.0 - smoothstep(8.5, 19.5, skerryDist + (surfNoise - 0.5) * 5.0))
                         * smoothstep(0.36, 0.68, surfNoise + sin(skerryDist * 0.55 - tOcean * 1.8) * 0.18);
        float openWhitecap = smoothstep(0.73, 0.90, hC + (surfNoise - 0.5) * 0.18) * (0.28 + 0.52 * detailFade);
        float totalFoam = clamp(coastSurfBand * 0.52 + skerrySurf * 0.62 + openWhitecap * 0.42, 0.0, 0.82);
        baseWater = mix(baseWater, vec3(0.86, 0.92, 0.95), totalFoam);

        // Broken sunlit specular glitter path + broader satin sheen
        vec3 sunDirN = normalize(uSunDir);
        vec3 halfVec = normalize(sunDirN + viewDirW);
        float ndh = max(dot(waveNormal, halfVec), 0.0);
        float broadSheen = pow(ndh, 24.0) * 0.24;
        float crispGlint = pow(ndh, 92.0) * (0.65 + 0.45 * detailFade);
        baseWater += uSunCol * (broadSheen + crispGlint) * (1.0 - totalFoam * 0.65);

        diffuseColor.rgb = baseWater;`
          : `#include <color_fragment>
        vec3 toCam = cameraPosition - vWaterWorldPos;
        float camDist = length(toCam);
        vec3 viewDirW = toCam / max(camDist, 0.001);
        float detailFade = 1.0 - smoothstep(60.0, 260.0, camDist);
        float tFlow = uWaterTime * ${flowSpeed.toFixed(3)};
        vec2 uvBrook = vWaterWorldPos.xz * ${(waveScale * 0.55).toFixed(3)};
        float fA = waterFbm3(uvBrook + vec2(tFlow * 0.72, tFlow * 0.34));
        float fB = waterFbm3(mat2(0.72, -0.69, 0.69, 0.72) * uvBrook * 1.45 + vec2(-tFlow * 0.54, tFlow * 0.62));
        float ripple = fA * 0.56 + fB * 0.44;
        float fresnel = pow(1.0 - max(dot(viewDirW, vec3(0.0, 1.0, 0.0)), 0.0), 3.4);
        vec3 baseWater = mix(uDeepCol, uShallowCol, clamp(ripple * 0.72 + 0.2, 0.0, 1.0));
        // Water technique: a brook/loch reflects its green banks and tree
        // line as much as the sky — dark green streaks elongated along
        // the flow, sky reflection only in the open ripple patches.
        float bankStreak = waterNoise(vec2(vWaterWorldPos.x * 0.3, vWaterWorldPos.z * 0.04) + vec2(tFlow * 0.06, 0.0));
        float bankMix = clamp((0.5 + 0.5 * bankStreak) * ${ART_TECHNIQUES.bankReflection.toFixed(3)} * (0.45 + 0.55 * fresnel), 0.0, 0.75);
        vec3 bankRefl = uBankCol * (0.32 + 0.5 * uDaylight) * (0.75 + 0.5 * bankStreak);
        vec3 reflectionCol = mix(uSkyCol, bankRefl, bankMix);
        baseWater = mix(baseWater, reflectionCol, clamp(fresnel * 0.36 + bankMix * 0.24, 0.0, 0.52));
        float foamCrest = smoothstep(0.74, 0.92, ripple) * (0.4 + 0.6 * detailFade);
        baseWater += vec3(0.24, 0.3, 0.34) * foamCrest;
        vec3 halfVec = normalize(normalize(uSunDir) + viewDirW);
        vec3 rippleNormal = normalize(vec3((fA - 0.5) * 0.32, 1.0, (fB - 0.5) * 0.32));
        float glint = pow(max(dot(rippleNormal, halfVec), 0.0), 48.0);
        baseWater += uSunCol * glint * 0.85;
        diffuseColor.rgb = baseWater;`
      );
  };
  material.customProgramCacheKey = () =>
    `water-v3-bank-${isOcean ? 'ocean' : 'inland'}-${flowSpeed.toFixed(2)}-${waveScale.toFixed(2)}`;
}

/**
 * Builds gentle countryside ambient life & water features tailored to the active biome:
 * - Instanced grazing sheep flocks in roadside & central valley meadows (25% brown wool)
 * - Wheeling birds in flight overhead (gulls on Coastal, moor birds in Highlands, swifts in Dales/Autumn)
 * - Scenic humpback stone brook bridge with a recessed masonry arch & extended meandering stream
 * - Biome water bodies (non-repeating domain-warped Coastal ocean / Highland valley loch)
 * - Iconic red-and-white Coastal headland lighthouse with rotating sweeping beacon
 */
export function createAmbientLifeSystem(
  track: TrackData,
  textures: ProceduralTextureSet,
  graphics: GraphicsConfig,
  sampleTerrainMeshHeight?: (x: number, z: number) => number
): AmbientLifeSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const biome = track.biome;
  const palette = biome.palette;
  const waterBody = biome.waterBody;

  const lighthousePlacement = getCoastalLighthousePlacement(track);
  const waterUniforms: WaterUniformSet = {
    uWaterTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
    uSunCol: { value: new THREE.Color(0xfff4d8) },
    uShallowCol: { value: new THREE.Color(palette.waterShallow) },
    uDeepCol: { value: new THREE.Color(palette.waterDeep) },
    uSkyCol: { value: new THREE.Color(0x9bd3f5) },
    // Bank reflection colour: woodland green darkened like a reflection.
    uBankCol: {
      value: new THREE.Color(palette.woodland).lerp(new THREE.Color(palette.meadow), 0.35),
    },
    uDaylight: { value: 1 },
    uLighthousePos: {
      value: new THREE.Vector2(
        lighthousePlacement ? lighthousePlacement.x : -9999,
        lighthousePlacement ? lighthousePlacement.z : -9999
      ),
    },
  };

  // =========================================================================
  // 1. INSTANCED GRAZING SHEEP FLOCKS (75% CREAM, 25% BROWN WOOL)
  // =========================================================================
  const sheepPlacements = generateSheepPlacements(track, graphics.quality, sampleTerrainMeshHeight);
  let sheepHeadInst: THREE.InstancedMesh | null = null;
  let sheepEarInst: THREE.InstancedMesh | null = null;

  // Scratch objects reused every frame for zero-GC grazing head updates
  const _sheepRootMat = new THREE.Matrix4();
  const _sheepLocalMat = new THREE.Matrix4();
  const _sheepHeadPivotMat = new THREE.Matrix4();
  const _sheepOutMat = new THREE.Matrix4();
  const _sheepPos = new THREE.Vector3();
  const _sheepScale = new THREE.Vector3();
  const _sheepQuat = new THREE.Quaternion();
  const _sheepEuler = new THREE.Euler();
  const _sheepHeadOffsetMat = new THREE.Matrix4().makeTranslation(0, -0.02, 0.14);
  const _sheepLeftEarMat = new THREE.Matrix4().compose(
    new THREE.Vector3(0.11, 0.02, 0.06),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -0.35)),
    new THREE.Vector3(1, 1, 1)
  );
  const _sheepRightEarMat = new THREE.Matrix4().compose(
    new THREE.Vector3(-0.11, 0.02, 0.06),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.35)),
    new THREE.Vector3(1, 1, 1)
  );

  // Precomputed root transform per sheep for fast grazing animation
  const sheepRootMatrices: THREE.Matrix4[] = [];

  if (sheepPlacements.length > 0) {
    const count = sheepPlacements.length;

    const woolMainGeo = new THREE.SphereGeometry(0.36, 10, 8);
    woolMainGeo.scale(0.86, 0.82, 1.24);
    const woolPuffGeo = new THREE.SphereGeometry(0.24, 8, 6);
    const sheepHeadGeo = new THREE.CapsuleGeometry(0.1, 0.16, 5, 8);
    sheepHeadGeo.rotateX(Math.PI / 2);
    const sheepEarGeo = new THREE.BoxGeometry(0.11, 0.045, 0.06);
    const sheepLegGeo = new THREE.CylinderGeometry(0.036, 0.028, 0.42, 6);
    const sheepTailGeo = new THREE.SphereGeometry(0.09, 6, 5);
    const sheepShadowGeo = new THREE.CircleGeometry(0.48, 10);
    sheepShadowGeo.rotateX(-Math.PI / 2);
    sheepShadowGeo.scale(0.75, 1, 1.25);

    // Base color white so per-instance colors render cream & brown wool accurately
    const woolInstMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
    });
    const darkFaceMat = new THREE.MeshStandardMaterial({
      color: 0x262422,
      roughness: 0.86,
      metalness: 0.02,
    });
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0f1a12,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    disposables.push(
      woolMainGeo,
      woolPuffGeo,
      sheepHeadGeo,
      sheepEarGeo,
      sheepLegGeo,
      sheepTailGeo,
      sheepShadowGeo,
      woolInstMat,
      darkFaceMat,
      shadowMat
    );

    const shadowInst = new THREE.InstancedMesh(sheepShadowGeo, shadowMat, count);
    const bodyInst = new THREE.InstancedMesh(woolMainGeo, woolInstMat, count);
    const puffFrontInst = new THREE.InstancedMesh(woolPuffGeo, woolInstMat, count);
    const puffBackInst = new THREE.InstancedMesh(woolPuffGeo, woolInstMat, count);
    const tailInst = new THREE.InstancedMesh(sheepTailGeo, woolInstMat, count);
    const legsInst = new THREE.InstancedMesh(sheepLegGeo, darkFaceMat, count * 4);
    sheepHeadInst = new THREE.InstancedMesh(sheepHeadGeo, darkFaceMat, count);
    sheepEarInst = new THREE.InstancedMesh(sheepEarGeo, darkFaceMat, count * 2);

    bodyInst.castShadow = graphics.shadowsEnabled;
    bodyInst.receiveShadow = graphics.shadowsEnabled;
    puffFrontInst.receiveShadow = graphics.shadowsEnabled;
    puffBackInst.receiveShadow = graphics.shadowsEnabled;

    const creamPalette = [
      new THREE.Color(0xf5f1e4),
      new THREE.Color(0xeae2d2),
      new THREE.Color(0xf8f5eb),
    ];
    const brownPalette = [
      new THREE.Color(0x6b472f),
      new THREE.Color(0x7c5438),
      new THREE.Color(0x593a25),
    ];

    const legOffsets: ReadonlyArray<[number, number, number]> = [
      [-0.14, 0.21, 0.22],
      [0.14, 0.21, 0.22],
      [-0.14, 0.21, -0.22],
      [0.14, 0.21, -0.22],
    ];

    for (let i = 0; i < count; i++) {
      const sp = sheepPlacements[i];
      const rootM = new THREE.Matrix4().compose(
        _sheepPos.set(sp.x, sp.y, sp.z),
        _sheepQuat.setFromEuler(_sheepEuler.set(0, sp.yaw, 0)),
        _sheepScale.setScalar(sp.scale)
      );
      sheepRootMatrices.push(rootM);

      const woolCol = sp.isBrown
        ? brownPalette[sp.toneVariant]
        : creamPalette[sp.toneVariant];

      _sheepLocalMat.makeTranslation(0, 0.02, 0);
      _sheepOutMat.multiplyMatrices(rootM, _sheepLocalMat);
      shadowInst.setMatrixAt(i, _sheepOutMat);

      _sheepLocalMat.makeTranslation(0, 0.56, 0);
      _sheepOutMat.multiplyMatrices(rootM, _sheepLocalMat);
      bodyInst.setMatrixAt(i, _sheepOutMat);
      bodyInst.setColorAt(i, woolCol);

      _sheepLocalMat.makeTranslation(0, 0.62, 0.25);
      _sheepOutMat.multiplyMatrices(rootM, _sheepLocalMat);
      puffFrontInst.setMatrixAt(i, _sheepOutMat);
      puffFrontInst.setColorAt(i, woolCol);

      _sheepLocalMat.makeTranslation(0, 0.59, -0.26);
      _sheepOutMat.multiplyMatrices(rootM, _sheepLocalMat);
      puffBackInst.setMatrixAt(i, _sheepOutMat);
      puffBackInst.setColorAt(i, woolCol);

      _sheepLocalMat.makeTranslation(0, 0.5, -0.45);
      _sheepOutMat.multiplyMatrices(rootM, _sheepLocalMat);
      tailInst.setMatrixAt(i, _sheepOutMat);
      tailInst.setColorAt(i, woolCol);

      for (let l = 0; l < 4; l++) {
        const [lx, ly, lz] = legOffsets[l];
        _sheepLocalMat.makeTranslation(lx, ly, lz);
        _sheepOutMat.multiplyMatrices(rootM, _sheepLocalMat);
        legsInst.setMatrixAt(i * 4 + l, _sheepOutMat);
      }

      // Initial grazing head pose
      _sheepHeadPivotMat.compose(
        _sheepPos.set(0, 0.6, 0.36),
        _sheepQuat.setFromEuler(_sheepEuler.set(sp.basePitch, 0, 0)),
        _sheepScale.set(1, 1, 1)
      );
      _sheepRootMat.multiplyMatrices(rootM, _sheepHeadPivotMat);
      _sheepOutMat.multiplyMatrices(_sheepRootMat, _sheepHeadOffsetMat);
      sheepHeadInst.setMatrixAt(i, _sheepOutMat);
      _sheepOutMat.multiplyMatrices(_sheepRootMat, _sheepLeftEarMat);
      sheepEarInst.setMatrixAt(i * 2, _sheepOutMat);
      _sheepOutMat.multiplyMatrices(_sheepRootMat, _sheepRightEarMat);
      sheepEarInst.setMatrixAt(i * 2 + 1, _sheepOutMat);
    }

    shadowInst.instanceMatrix.needsUpdate = true;
    bodyInst.instanceMatrix.needsUpdate = true;
    puffFrontInst.instanceMatrix.needsUpdate = true;
    puffBackInst.instanceMatrix.needsUpdate = true;
    tailInst.instanceMatrix.needsUpdate = true;
    legsInst.instanceMatrix.needsUpdate = true;
    sheepHeadInst.instanceMatrix.needsUpdate = true;
    sheepEarInst.instanceMatrix.needsUpdate = true;
    if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
    if (puffFrontInst.instanceColor) puffFrontInst.instanceColor.needsUpdate = true;
    if (puffBackInst.instanceColor) puffBackInst.instanceColor.needsUpdate = true;
    if (tailInst.instanceColor) tailInst.instanceColor.needsUpdate = true;

    group.add(
      shadowInst,
      bodyInst,
      puffFrontInst,
      puffBackInst,
      tailInst,
      legsInst,
      sheepHeadInst,
      sheepEarInst
    );
  }

  // =========================================================================
  // 2. BIRDS IN FLIGHT OVERHEAD (3 WHEELING FLOCKS)
  // =========================================================================
  const birdInstances: BirdInstance[] = [];
  const birdTotal = Math.max(8, Math.round(biome.birdCount * (graphics.quality === 'low' ? 0.65 : 1)));

  const birdBodyGeo = new THREE.ConeGeometry(0.11, 0.62, 6);
  birdBodyGeo.rotateX(Math.PI / 2);
  const birdWingGeo = new THREE.BoxGeometry(0.58, 0.03, 0.22);
  birdWingGeo.translate(0.29, 0, 0);
  const birdTipGeo = new THREE.BoxGeometry(0.32, 0.024, 0.15);
  birdTipGeo.translate(0.71, 0, -0.02);

  const birdBodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.birdColor),
    roughness: 0.7,
    metalness: 0.05,
  });
  const birdTipMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.birdWingTipColor),
    roughness: 0.72,
    metalness: 0.05,
  });
  disposables.push(birdBodyGeo, birdWingGeo, birdTipGeo, birdBodyMat, birdTipMat);

  const flockCenters = [
    { x: track.spawnPoint.x + 12, z: track.spawnPoint.z - 88, rx: 52, rz: 44, alt: 24 },
    { x: 145, z: -135, rx: 78, rz: 64, alt: 34 },
    { x: 95, z: 85, rx: 66, rz: 54, alt: 28 },
  ];

  for (let i = 0; i < birdTotal; i++) {
    const fc = flockCenters[i % flockCenters.length];
    const root = new THREE.Group();
    const scale = 0.85 + hash2D(i, 91) * 0.55;
    root.scale.setScalar(scale);

    const body = new THREE.Mesh(birdBodyGeo, birdBodyMat);
    root.add(body);

    const leftWing = new THREE.Group();
    leftWing.position.set(0.05, 0.01, 0.02);
    leftWing.add(new THREE.Mesh(birdWingGeo, birdBodyMat));
    leftWing.add(new THREE.Mesh(birdTipGeo, birdTipMat));

    const rightWing = new THREE.Group();
    rightWing.position.set(-0.05, 0.01, 0.02);
    rightWing.scale.x = -1;
    rightWing.add(new THREE.Mesh(birdWingGeo, birdBodyMat));
    rightWing.add(new THREE.Mesh(birdTipGeo, birdTipMat));

    root.add(leftWing, rightWing);
    group.add(root);

    birdInstances.push({
      root,
      leftWing,
      rightWing,
      centerX: fc.x + (hash2D(i, 97) - 0.5) * 28,
      centerZ: fc.z + (hash2D(i, 101) - 0.5) * 28,
      orbitRadiusX: fc.rx * (0.72 + hash2D(i, 103) * 0.52),
      orbitRadiusZ: fc.rz * (0.72 + hash2D(i, 107) * 0.52),
      altitude: fc.alt + (hash2D(i, 109) - 0.5) * 12,
      angularSpeed: (0.11 + hash2D(i, 113) * 0.08) * (i % 2 === 0 ? 1 : -1),
      phase: hash2D(i, 127) * Math.PI * 2,
      flapSpeed: 5.2 + hash2D(i, 131) * 2.2,
      glideOffset: hash2D(i, 137) * Math.PI * 2,
    });
  }

  // =========================================================================
  // 3. SCENIC HUMPBACK STONE BROOK BRIDGE & EXTENDED MEANDERING STREAM
  // =========================================================================
  const bs = track.bridgeSite;
  const bridgeGroup = new THREE.Group();
  bridgeGroup.name = 'StoneBrookBridge';
  bridgeGroup.position.set(bs.x, bs.y, bs.z);
  bridgeGroup.rotation.y = bs.heading;

  const bridgeStoneMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.stoneWallTint),
    map: textures.stoneMap,
    bumpMap: textures.stoneBump,
    bumpScale: 0.24 * graphics.bumpScaleMultiplier,
    roughness: 0.9,
    metalness: 0.03,
  });
  const bridgeCopingMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.stoneWallTint),
    map: textures.copingStoneMap,
    bumpMap: textures.copingStoneBump,
    bumpScale: 0.18 * graphics.bumpScaleMultiplier,
    roughness: 0.88,
    metalness: 0.03,
  });
  const darkArchMat = new THREE.MeshStandardMaterial({
    color: 0x262b2a,
    roughness: 0.96,
    metalness: 0.0,
  });

  const parapetLen = 15.8;
  const parapetOffset = ROAD_HALF_WIDTH + 0.88;
  const waterY = -2.05;
  const archRadius = 1.42; // Crown sits at -2.05 + 1.42 = -0.63m (0.81m below tarmac surface!)

  const parapetWallGeo = new THREE.BoxGeometry(0.72, 1.24, parapetLen);
  const parapetCapGeo = new THREE.BoxGeometry(0.88, 0.22, parapetLen + 0.45);
  const endPierGeo = new THREE.BoxGeometry(1.06, 4.15, 1.06);
  const spandrelWingGeo = new THREE.BoxGeometry(0.82, 2.85, 6.45);
  const spandrelCrownGeo = new THREE.BoxGeometry(0.82, 0.92, 3.2);
  const deckSoffitThickness = 0.44;
  const deckSoffitGeo = new THREE.BoxGeometry(
    parapetOffset * 2 + 0.65,
    deckSoffitThickness,
    parapetLen - 0.3,
    4,
    1,
    18
  );
  // Conform every soffit vertex strictly beneath the sloped/humpback road ribbon and verges so
  // stone bricks can never poke up across the tarmac or shoulders on any biome or approach grade.
  const cosH = Math.cos(bs.heading);
  const sinH = Math.sin(bs.heading);
  const soffitPos = deckSoffitGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < soffitPos.count; i++) {
    const vx = soffitPos.getX(i);
    const vy = soffitPos.getY(i);
    const vz = soffitPos.getZ(i);
    const wx = bs.x + vx * cosH + vz * sinH;
    const wz = bs.z - vx * sinH + vz * cosH;
    const sampleY = track.sampleTrackAtS(bs.s + vz).y;
    const queryY = track.queryRoad(wx, wz).centerY;
    const topRelY = Math.min(sampleY, queryY) - bs.y - 0.16;
    soffitPos.setY(i, vy > 0 ? topRelY : topRelY - deckSoffitThickness);
  }
  soffitPos.needsUpdate = true;
  deckSoffitGeo.computeVertexNormals();
  deckSoffitGeo.computeBoundingBox();
  deckSoffitGeo.computeBoundingSphere();

  const archCulvertGeo = new THREE.CylinderGeometry(
    archRadius,
    archRadius,
    parapetOffset * 2 + 0.5,
    18,
    1,
    false,
    0,
    Math.PI
  );
  archCulvertGeo.rotateZ(Math.PI / 2);
  const archRingGeo = new THREE.TorusGeometry(archRadius + 0.08, 0.2, 8, 18, Math.PI);
  archRingGeo.rotateY(Math.PI / 2);

  disposables.push(
    bridgeStoneMat,
    bridgeCopingMat,
    darkArchMat,
    parapetWallGeo,
    parapetCapGeo,
    endPierGeo,
    spandrelWingGeo,
    spandrelCrownGeo,
    deckSoffitGeo,
    archCulvertGeo,
    archRingGeo
  );

  // Solid stone deck underside hugging the sloped road ribbon (strictly >= 22cm below tarmac top)
  const deckSoffit = new THREE.Mesh(deckSoffitGeo, bridgeStoneMat);
  deckSoffit.name = 'BridgeDeckSoffit';
  deckSoffit.position.set(0, 0, 0);
  deckSoffit.receiveShadow = graphics.shadowsEnabled;
  bridgeGroup.add(deckSoffit);

  for (const side of [-1, 1] as const) {
    const px = side * parapetOffset;
    const wall = new THREE.Mesh(parapetWallGeo, bridgeStoneMat);
    wall.position.set(px, 0.52 + ROAD_SURFACE_OFFSET, 0);
    wall.castShadow = graphics.shadowsEnabled;
    wall.receiveShadow = graphics.shadowsEnabled;

    const cap = new THREE.Mesh(parapetCapGeo, bridgeCopingMat);
    cap.position.set(px, 1.2 + ROAD_SURFACE_OFFSET, 0);
    cap.castShadow = graphics.shadowsEnabled;
    cap.receiveShadow = graphics.shadowsEnabled;

    // Stone masonry spandrel crown bridging directly above the recessed arch mouth
    const spandrelCrown = new THREE.Mesh(spandrelCrownGeo, bridgeStoneMat);
    spandrelCrown.position.set(px, -0.34, 0);
    spandrelCrown.receiveShadow = graphics.shadowsEnabled;
    bridgeGroup.add(spandrelCrown);

    // Dressed-stone arch ring framing the brook culvert opening
    const archRing = new THREE.Mesh(archRingGeo, bridgeCopingMat);
    archRing.position.set(px + side * 0.28, waterY, 0);
    archRing.castShadow = graphics.shadowsEnabled;
    bridgeGroup.add(archRing);

    // 2 full-height stone corner piers & solid masonry wing spandrels flanking the arch
    for (const zSign of [-1, 1] as const) {
      const pier = new THREE.Mesh(endPierGeo, bridgeStoneMat);
      pier.position.set(px, -0.62 + ROAD_SURFACE_OFFSET, zSign * (parapetLen * 0.5 + 0.15));
      pier.castShadow = graphics.shadowsEnabled;
      pier.receiveShadow = graphics.shadowsEnabled;
      bridgeGroup.add(pier);

      const wingSpandrel = new THREE.Mesh(spandrelWingGeo, bridgeStoneMat);
      wingSpandrel.position.set(px, -1.42, zSign * 4.6);
      wingSpandrel.receiveShadow = graphics.shadowsEnabled;
      bridgeGroup.add(wingSpandrel);
    }

    bridgeGroup.add(wall, cap);
  }

  // Dark vaulted culvert underside seated cleanly below the bridge deck (crown -0.63m, zero road poke-through)
  const archVault = new THREE.Mesh(archCulvertGeo, darkArchMat);
  archVault.position.set(0, waterY, 0);
  bridgeGroup.add(archVault);

  // Extended meandering brook stream (134m long) matching the carved valley gully in track.ts & flora.ts
  // Note: rotation.y = bs.heading maps local +X to -bridgeSite.right, so signedAcross = -bx.
  const brookGeo = new THREE.PlaneGeometry(134, 8.2, 48, 4);
  brookGeo.rotateX(-Math.PI / 2);
  const brookPos = brookGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < brookPos.count; i++) {
    const bx = brookPos.getX(i);
    const bz = brookPos.getZ(i);
    const signedAcross = -bx;
    const meander = Math.sin(signedAcross * 0.065) * 3.0 * Math.min(1, Math.abs(signedAcross) / 14);
    // Gently tuck far stream tips slightly down into the distant banks
    const farTuck = Math.max(0, (Math.abs(bx) - 56) / 11) * -0.45;
    brookPos.setY(i, farTuck);
    brookPos.setZ(i, bz + meander);
  }
  brookGeo.computeVertexNormals();

  const brookMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.waterShallow),
    roughness: 0.14,
    metalness: 0.22,
    transparent: true,
    opacity: 0.92,
  });
  attachFlowingWaterShader(brookMat, waterUniforms, 1.85, 0.85);
  disposables.push(brookGeo, brookMat);

  const brookMesh = new THREE.Mesh(brookGeo, brookMat);
  brookMesh.position.set(0, waterY, 0);
  brookMesh.receiveShadow = graphics.shadowsEnabled;
  bridgeGroup.add(brookMesh);

  // Mossy river boulders lining both banks along the extended meandering brook
  const boulderGeo = new THREE.DodecahedronGeometry(0.65, 1);
  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0x6f756a,
    roughness: 0.92,
    metalness: 0.02,
  });
  disposables.push(boulderGeo, boulderMat);
  for (let b = 0; b < 24; b++) {
    const side = b % 2 === 0 ? -1 : 1;
    const bankZ = (b % 4 < 2 ? -1 : 1) * (3.1 + hash2D(b, 173) * 1.9);
    const alongStream = side * (ROAD_HALF_WIDTH + 3.4 + hash2D(b, 179) * 44);
    const signedAcross = -alongStream;
    const meander = Math.sin(signedAcross * 0.065) * 3.0 * Math.min(1, Math.abs(signedAcross) / 14);
    const rock = new THREE.Mesh(boulderGeo, boulderMat);
    const s = 0.65 + hash2D(b, 181) * 0.95;
    rock.position.set(alongStream, waterY - 0.08, bankZ + meander);
    rock.scale.set(s * 1.25, s * 0.68, s);
    rock.rotation.set(hash2D(b, 191), hash2D(b, 193) * Math.PI, 0);
    bridgeGroup.add(rock);
  }

  if (track.routeId !== 'downtown' && track.routeId !== 'test') {
    group.add(bridgeGroup);
  }

  // =========================================================================
  // 4. OPTIONAL BIOME WATER BODY (COASTAL OCEAN / HIGHLAND LOCH / FROZEN LAKE)
  // =========================================================================
  if (waterBody) {
    const isOcean = waterBody.kind === 'ocean';
    const isFrozenLake = waterBody.kind === 'frozen_lake';
    const segsX = isOcean ? 40 : 28;
    const segsZ = isOcean ? 48 : 28;
    const bodyGeo = new THREE.PlaneGeometry(waterBody.width, waterBody.depth, segsX, segsZ);
    bodyGeo.rotateX(-Math.PI / 2);

    if (isFrozenLake) {
      // Translucent crystalline frozen alpine lake with pressure fracture veins & drifted snow patches
      const iceMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#b6dcf2'),
        roughness: 0.22,
        metalness: 0.16,
        transparent: true,
        opacity: 0.96,
      });
      iceMat.customProgramCacheKey = () => 'alpine-frozen-lake-ice-v1';
      iceMat.onBeforeCompile = (shader) => {
        shader.uniforms.uSunDir = waterUniforms.uSunDir;
        shader.uniforms.uSunCol = waterUniforms.uSunCol;
        shader.uniforms.uSkyCol = waterUniforms.uSkyCol;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             varying vec3 vIceWorldPos;`
          )
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
             vIceWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform vec3 uSunDir;
             uniform vec3 uSunCol;
             uniform vec3 uSkyCol;
             varying vec3 vIceWorldPos;

             float iceHash(vec2 p) {
               p = fract(p * vec2(127.1, 311.7));
               p += dot(p, p + 34.19);
               return fract(p.x * p.y);
             }
             float iceNoise(vec2 p) {
               vec2 i = floor(p);
               vec2 f = fract(p);
               vec2 u = f * f * (3.0 - 2.0 * f);
               return mix(
                 mix(iceHash(i), iceHash(i + vec2(1.0, 0.0)), u.x),
                 mix(iceHash(i + vec2(0.0, 1.0)), iceHash(i + vec2(1.0, 1.0)), u.x),
                 u.y
               );
             }
             float iceFbm(vec2 p) {
               float v = 0.55 * iceNoise(p);
               v += 0.30 * iceNoise(p * 2.13 + vec2(4.7, -3.1));
               v += 0.15 * iceNoise(p * 4.31 + vec2(-2.2, 6.8));
               return v;
             }`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             vec2 lp = vIceWorldPos.xz - vec2(${waterBody.centerX.toFixed(1)}, ${waterBody.centerZ.toFixed(1)});
             float normR = length(vec2(lp.x / 72.0, lp.y / 82.0));
             float snowDriftNoise = iceFbm(vIceWorldPos.xz * 0.042);
             float fineFrost = iceNoise(vIceWorldPos.xz * 0.28);

             // Deep translucent glacier-blue center transitioning to frosted white ice along snowbanks
             vec3 deepIce = vec3(0.16, 0.36, 0.56);
             vec3 midIce = vec3(0.44, 0.68, 0.84);
             vec3 snowDust = vec3(0.86, 0.93, 0.98);
             float shoreFrost = smoothstep(0.54, 0.96, normR + (snowDriftNoise - 0.5) * 0.24);
             float snowPatch = smoothstep(0.56, 0.82, snowDriftNoise * 0.78 + fineFrost * 0.22);
             float snowMask = clamp(max(shoreFrost * 0.88, snowPatch * 0.72), 0.0, 1.0);

             // Crisp crystalline fracture lines across clear blue lake ice
             float crackFieldA = abs(sin(vIceWorldPos.x * 0.14 + vIceWorldPos.z * 0.11 + snowDriftNoise * 6.2));
             float crackFieldB = abs(sin(vIceWorldPos.x * 0.23 - vIceWorldPos.z * 0.19 - fineFrost * 4.5));
             float crackLines = (1.0 - smoothstep(0.0, 0.045, crackFieldA)) * 0.65
                              + (1.0 - smoothstep(0.0, 0.032, crackFieldB)) * 0.45;
             crackLines *= (1.0 - snowMask * 0.85);

             vec3 iceBase = mix(deepIce, midIce, smoothstep(0.18, 0.82, snowDriftNoise));
             iceBase = mix(iceBase, vec3(0.88, 0.95, 1.0), clamp(crackLines, 0.0, 0.8));
             diffuseColor.rgb = mix(iceBase, snowDust, snowMask);`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             vec2 lpR = vIceWorldPos.xz - vec2(${waterBody.centerX.toFixed(1)}, ${waterBody.centerZ.toFixed(1)});
             float normRR = length(vec2(lpR.x / 72.0, lpR.y / 82.0));
             float driftR = iceFbm(vIceWorldPos.xz * 0.042);
             float snowRoughMask = clamp(max(smoothstep(0.54, 0.96, normRR + (driftR - 0.5) * 0.24) * 0.88, smoothstep(0.56, 0.82, driftR) * 0.72), 0.0, 1.0);
             roughnessFactor = mix(0.12, 0.82, snowRoughMask);`
          );
      };
      disposables.push(bodyGeo, iceMat);

      const iceMesh = new THREE.Mesh(bodyGeo, iceMat);
      iceMesh.name = 'AlpineFrozenLakeSurface';
      iceMesh.position.set(waterBody.centerX, waterBody.waterLevelY, waterBody.centerZ);
      iceMesh.receiveShadow = graphics.shadowsEnabled;
      group.add(iceMesh);
    } else {
      const bodyMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(palette.waterDeep),
        roughness: 0.16,
        metalness: 0.24,
        transparent: true,
        opacity: 0.95,
      });
      attachFlowingWaterShader(
        bodyMat,
        waterUniforms,
        isOcean ? 1.15 : 0.65,
        isOcean ? 0.22 : 0.34,
        isOcean
      );
      disposables.push(bodyGeo, bodyMat);

      const waterMesh = new THREE.Mesh(bodyGeo, bodyMat);
      waterMesh.position.set(waterBody.centerX, waterBody.waterLevelY, waterBody.centerZ);
      waterMesh.receiveShadow = graphics.shadowsEnabled;
      group.add(waterMesh);
    }
  }

  // =========================================================================
  // 5. COASTAL HEADLAND LIGHTHOUSE & ROTATING SWEEPING BEACON
  // =========================================================================
  let lighthouseRotor: THREE.Group | null = null;
  let lighthouseLensMat: THREE.MeshStandardMaterial | null = null;
  let lighthouseBeamUniforms: { uIntensity: { value: number } } | null = null;
  let lighthouseGlowSprite: THREE.Sprite | null = null;
  let cottageWindowMat: THREE.MeshStandardMaterial | null = null;

  if (lighthousePlacement) {
    const lh = lighthousePlacement;
    const lhGroup = new THREE.Group();
    lhGroup.name = 'CoastalLighthouse';
    lhGroup.position.set(lh.x, lh.y, lh.z);

    // 5a. Sculpted rocky headland skerry extending deep beneath sea level so nothing ever floats
    const cragHeight = lh.y - lh.foundationY;
    const skerryPaleRockMat = new THREE.MeshStandardMaterial({
      color: 0x9b978b,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.22 * graphics.bumpScaleMultiplier,
      roughness: 0.92,
      metalness: 0.02,
    });
    const skerryWetRockMat = new THREE.MeshStandardMaterial({
      color: 0x4b4e4c,
      roughness: 0.56,
      metalness: 0.06,
    });
    const plinthStoneMat = new THREE.MeshStandardMaterial({
      color: 0xc2bcb0,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.18 * graphics.bumpScaleMultiplier,
      roughness: 0.88,
      metalness: 0.03,
    });

    const mainCragGeo = new THREE.CylinderGeometry(12.2, 21.5, cragHeight, 14, 3);
    const cragPos = mainCragGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cragPos.count; i++) {
      const vx = cragPos.getX(i);
      const vy = cragPos.getY(i);
      const vz = cragPos.getZ(i);
      const ang = Math.atan2(vz, vx);
      const hNorm = (vy + cragHeight * 0.5) / cragHeight;
      const ridge =
        Math.sin(ang * 3.0 + 0.6) * 1.9 +
        Math.cos(ang * 5.0 - 0.8) * 1.1 +
        Math.sin(ang * 7.0 + hNorm * 3.2) * 0.58;
      const radialScale = 1 + (ridge / 15.5) * (1.18 - hNorm * 0.45);
      cragPos.setX(i, vx * radialScale);
      cragPos.setZ(i, vz * radialScale);
    }
    mainCragGeo.computeVertexNormals();
    const mainCrag = new THREE.Mesh(mainCragGeo, skerryPaleRockMat);
    mainCrag.position.y = -cragHeight * 0.5;
    mainCrag.receiveShadow = graphics.shadowsEnabled;
    lhGroup.add(mainCrag);

    // Rugged wet tide-line sea boulders ringing the base of the promontory
    const cragBoulderGeo = new THREE.DodecahedronGeometry(3.4, 1);
    const tideBaseY = (track.biome.waterBody?.waterLevelY ?? -2.2) - lh.y;
    for (let b = 0; b < 12; b++) {
      const ang = (b / 12) * Math.PI * 2 + hash2D(b, 601) * 0.42;
      const dist = 11.4 + hash2D(b, 607) * 6.5;
      const sx = 1.15 + hash2D(b, 613) * 1.4;
      const sy = 0.78 + hash2D(b, 617) * 0.9;
      const sz = 1.0 + hash2D(b, 619) * 1.3;
      const rock = new THREE.Mesh(
        cragBoulderGeo,
        b % 3 === 0 ? skerryPaleRockMat : skerryWetRockMat
      );
      rock.position.set(
        Math.cos(ang) * dist,
        tideBaseY + (b % 3 === 0 ? 2.1 : 0.45),
        Math.sin(ang) * dist
      );
      rock.scale.set(sx, sy, sz);
      rock.rotation.set(hash2D(b, 631) * 0.6, ang, hash2D(b, 641) * 0.5);
      lhGroup.add(rock);
    }

    // 5b. Grand dressed-stone octagonal seawall plinth anchored into the summit
    const plinthH = 4.2;
    const plinthGeo = new THREE.CylinderGeometry(5.75, 6.85, plinthH, 8);
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthStoneMat);
    plinthMesh.position.y = plinthH * 0.5 - 0.6;
    plinthMesh.castShadow = graphics.shadowsEnabled;
    plinthMesh.receiveShadow = graphics.shadowsEnabled;
    lhGroup.add(plinthMesh);

    // 5c. Grand tapered red-and-white striped masonry tower
    const towerTex = createLighthouseTowerTexture();
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: towerTex,
      roughness: 0.74,
      metalness: 0.04,
    });
    const towerH = lh.towerHeight;
    const towerBaseY = 3.6;
    const towerTopR = 3.05;
    const towerBotR = 4.95;
    const towerGeo = new THREE.CylinderGeometry(towerTopR, towerBotR, towerH, 28, 1);
    const towerMesh = new THREE.Mesh(towerGeo, towerMat);
    towerMesh.position.y = towerBaseY + towerH * 0.5;
    towerMesh.castShadow = graphics.shadowsEnabled;
    towerMesh.receiveShadow = graphics.shadowsEnabled;
    lhGroup.add(towerMesh);

    // 5d. Landward entrance porch, maritime green timber door & recessed tower windows
    const whitewashMat = new THREE.MeshStandardMaterial({
      color: 0xf4f0e6,
      roughness: 0.84,
      metalness: 0.02,
    });
    const darkIronMat = new THREE.MeshStandardMaterial({
      color: 0x1f252a,
      roughness: 0.44,
      metalness: 0.74,
    });
    const redAccentMat = new THREE.MeshStandardMaterial({
      color: 0xc2201b,
      roughness: 0.46,
      metalness: 0.14,
    });
    const doorMat = new THREE.MeshStandardMaterial({
      color: 0x1f4739,
      roughness: 0.68,
      metalness: 0.08,
    });
    const windowGlassMat = new THREE.MeshStandardMaterial({
      color: 0x16242f,
      roughness: 0.14,
      metalness: 0.38,
    });

    const porchGeo = new THREE.BoxGeometry(2.8, 4.3, 2.9);
    const porchMesh = new THREE.Mesh(porchGeo, whitewashMat);
    porchMesh.position.set(3.8, towerBaseY + 2.0, 1.9);
    porchMesh.rotation.y = 0.46;
    lhGroup.add(porchMesh);

    const doorGeo = new THREE.BoxGeometry(0.18, 2.75, 1.35);
    const doorMesh = new THREE.Mesh(doorGeo, doorMat);
    doorMesh.position.set(5.05, towerBaseY + 1.4, 2.55);
    doorMesh.rotation.y = 0.46;
    lhGroup.add(doorMesh);

    const winFrameGeo = new THREE.BoxGeometry(1.18, 1.82, 0.28);
    const winPaneGeo = new THREE.BoxGeometry(0.86, 1.42, 0.32);
    const winAngles = [0.35, 1.15, -0.45, 0.65, 1.05];
    for (let w = 0; w < 5; w++) {
      const frac = 0.18 + w * 0.17;
      const wy = towerBaseY + towerH * frac;
      const radiusAtY = towerBotR + (towerTopR - towerBotR) * frac;
      const ang = winAngles[w];
      const winGroup = new THREE.Group();
      winGroup.position.set(Math.sin(ang) * (radiusAtY - 0.04), wy, Math.cos(ang) * (radiusAtY - 0.04));
      winGroup.rotation.y = ang;
      winGroup.add(new THREE.Mesh(winFrameGeo, redAccentMat));
      winGroup.add(new THREE.Mesh(winPaneGeo, windowGlassMat));
      lhGroup.add(winGroup);
    }

    // 5e. Cantilevered stone corbel, gallery walkway deck & dark wrought-iron railing
    const galleryBaseY = towerBaseY + towerH;
    const corbelGeo = new THREE.CylinderGeometry(4.25, towerTopR, 1.2, 28);
    const corbelMesh = new THREE.Mesh(corbelGeo, plinthStoneMat);
    corbelMesh.position.y = galleryBaseY + 0.6;
    lhGroup.add(corbelMesh);

    const deckGeo = new THREE.CylinderGeometry(4.44, 4.34, 0.42, 28);
    const deckMesh = new THREE.Mesh(deckGeo, darkIronMat);
    deckMesh.position.y = galleryBaseY + 1.34;
    lhGroup.add(deckMesh);

    const railTopGeo = new THREE.TorusGeometry(4.18, 0.085, 8, 32);
    railTopGeo.rotateX(Math.PI / 2);
    const railTop = new THREE.Mesh(railTopGeo, darkIronMat);
    railTop.position.y = galleryBaseY + 2.95;
    lhGroup.add(railTop);

    const railMid = new THREE.Mesh(railTopGeo, darkIronMat);
    railMid.position.y = galleryBaseY + 2.24;
    lhGroup.add(railMid);

    const stanchionGeo = new THREE.CylinderGeometry(0.055, 0.062, 1.5, 6);
    for (let s = 0; s < 16; s++) {
      const a = (s / 16) * Math.PI * 2;
      const post = new THREE.Mesh(stanchionGeo, darkIronMat);
      post.position.set(Math.cos(a) * 4.18, galleryBaseY + 2.24, Math.sin(a) * 4.18);
      lhGroup.add(post);
    }

    // 5f. Lantern room watch-base, glazed lantern cage, Fresnel lens core & domed cupola roof
    const lanternFloorY = galleryBaseY + 1.55;
    const muretteGeo = new THREE.CylinderGeometry(2.75, 2.88, 1.6, 20);
    const muretteMesh = new THREE.Mesh(muretteGeo, redAccentMat);
    muretteMesh.position.y = lanternFloorY + 0.8;
    lhGroup.add(muretteMesh);

    const lanternGlassH = 3.45;
    const lanternCenterY = lanternFloorY + 1.6 + lanternGlassH * 0.5;
    const lanternGlassGeo = new THREE.CylinderGeometry(2.62, 2.62, lanternGlassH, 20, 1, true);
    const lanternGlassMat = new THREE.MeshStandardMaterial({
      color: 0xdff2fa,
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const lanternGlass = new THREE.Mesh(lanternGlassGeo, lanternGlassMat);
    lanternGlass.position.y = lanternCenterY;
    lhGroup.add(lanternGlass);

    const mullionGeo = new THREE.CylinderGeometry(0.072, 0.072, lanternGlassH + 0.14, 6);
    for (let m = 0; m < 10; m++) {
      const a = (m / 10) * Math.PI * 2;
      const bar = new THREE.Mesh(mullionGeo, darkIronMat);
      bar.position.set(Math.cos(a) * 2.64, lanternCenterY, Math.sin(a) * 2.64);
      lhGroup.add(bar);
    }

    // Luminous Fresnel lens optic core
    const lensGeo = new THREE.OctahedronGeometry(1.38, 1);
    lensGeo.scale(0.86, 1.08, 0.86);
    lighthouseLensMat = new THREE.MeshStandardMaterial({
      color: 0xfff5d4,
      emissive: new THREE.Color(0xffd782),
      emissiveIntensity: 2.35,
      roughness: 0.14,
      metalness: 0.2,
    });
    const lensMesh = new THREE.Mesh(lensGeo, lighthouseLensMat);
    lensMesh.position.y = lanternCenterY;
    lhGroup.add(lensMesh);

    // Soft radial lantern glow halo so the beacon sparkles crisply from the Coastal start line
    const glowTex = createBeaconGlowTexture();
    if (glowTex) {
      const glowMat = new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffe6a8,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      lighthouseGlowSprite = new THREE.Sprite(glowMat);
      lighthouseGlowSprite.position.y = lanternCenterY;
      lighthouseGlowSprite.scale.set(11.5, 11.5, 1);
      lhGroup.add(lighthouseGlowSprite);
      disposables.push(glowTex, glowMat);
    }

    // Grand crimson domed cupola roof, brass ventilator orb & lightning finial
    const cupolaBaseY = lanternFloorY + 1.6 + lanternGlassH;
    const cupolaGeo = new THREE.SphereGeometry(2.82, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const cupolaMesh = new THREE.Mesh(cupolaGeo, redAccentMat);
    cupolaMesh.position.y = cupolaBaseY - 0.1;
    lhGroup.add(cupolaMesh);

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      roughness: 0.28,
      metalness: 0.85,
    });
    const ventOrbGeo = new THREE.SphereGeometry(0.6, 12, 10);
    const ventOrb = new THREE.Mesh(ventOrbGeo, brassMat);
    ventOrb.position.y = cupolaBaseY + 2.9;
    lhGroup.add(ventOrb);

    const finialGeo = new THREE.ConeGeometry(0.11, 2.45, 8);
    const finial = new THREE.Mesh(finialGeo, brassMat);
    finial.position.y = cupolaBaseY + 4.45;
    lhGroup.add(finial);

    // 5g. Attached whitewashed Keeper's Cottage with pitched slate roof & chimney
    const cottageGroup = new THREE.Group();
    cottageGroup.position.set(7.2, 0.25, -4.1);
    cottageGroup.rotation.y = 0.28;

    const cottageBodyGeo = new THREE.BoxGeometry(8.4, 4.6, 6.0);
    const cottageBody = new THREE.Mesh(cottageBodyGeo, whitewashMat);
    cottageBody.position.y = 2.3;
    cottageBody.castShadow = graphics.shadowsEnabled;
    cottageBody.receiveShadow = graphics.shadowsEnabled;
    cottageGroup.add(cottageBody);

    const slateRoofMat = new THREE.MeshStandardMaterial({
      color: 0x323a42,
      roughness: 0.84,
      metalness: 0.08,
    });
    const roofGeo = new THREE.ConeGeometry(5.6, 2.9, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    const roofMesh = new THREE.Mesh(roofGeo, slateRoofMat);
    roofMesh.scale.set(1.22, 1.0, 0.88);
    roofMesh.position.y = 6.0;
    cottageGroup.add(roofMesh);

    const chimneyGeo = new THREE.BoxGeometry(0.92, 2.6, 0.92);
    const chimney = new THREE.Mesh(chimneyGeo, plinthStoneMat);
    chimney.position.set(2.55, 6.4, -0.45);
    cottageGroup.add(chimney);

    cottageWindowMat = new THREE.MeshStandardMaterial({
      color: 0x26323a,
      emissive: new THREE.Color(0xffc773),
      emissiveIntensity: 0.25,
      roughness: 0.2,
      metalness: 0.2,
    });
    const cotWinGeo = new THREE.BoxGeometry(1.28, 1.42, 0.22);
    for (const wx of [-2.05, 2.05]) {
      const cw = new THREE.Mesh(cotWinGeo, cottageWindowMat);
      cw.position.set(wx, 2.6, 3.04);
      cottageGroup.add(cw);
    }
    lhGroup.add(cottageGroup);

    // 5h. Rotating dual soft-fading volumetric sweeping light beams
    lighthouseRotor = new THREE.Group();
    lighthouseRotor.position.y = lanternCenterY;

    const beamLen = 120;
    const beamGeo = new THREE.CylinderGeometry(0.72, 10.8, beamLen, 18, 1, true);
    beamGeo.translate(0, -beamLen * 0.5, 0);
    beamGeo.rotateX(Math.PI / 2);

    lighthouseBeamUniforms = {
      uIntensity: { value: 0.24 },
    };
    const beamMat = new THREE.ShaderMaterial({
      uniforms: {
        uIntensity: lighthouseBeamUniforms.uIntensity,
        uColor: { value: new THREE.Color(0xffe6a6) },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          // vUv.y = 1.0 at lantern apex, 0.0 at far tip
          float axialFade = smoothstep(0.0, 0.78, vUv.y) * smoothstep(0.0, 0.14, 1.0 - vUv.y);
          vec3 viewDir = normalize(vViewPos);
          float edgeSoft = pow(abs(dot(normalize(vNormalV), viewDir)), 1.65);
          float alpha = axialFade * edgeSoft * uIntensity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const beamA = new THREE.Mesh(beamGeo, beamMat);
    beamA.position.z = 1.1;
    const beamB = new THREE.Mesh(beamGeo, beamMat);
    beamB.rotation.y = Math.PI;
    beamB.position.z = -1.1;
    lighthouseRotor.add(beamA, beamB);
    lhGroup.add(lighthouseRotor);

    group.add(lhGroup);

    disposables.push(
      skerryPaleRockMat,
      skerryWetRockMat,
      plinthStoneMat,
      mainCragGeo,
      cragBoulderGeo,
      plinthGeo,
      towerMat,
      towerGeo,
      whitewashMat,
      darkIronMat,
      redAccentMat,
      doorMat,
      windowGlassMat,
      porchGeo,
      doorGeo,
      winFrameGeo,
      winPaneGeo,
      corbelGeo,
      deckGeo,
      railTopGeo,
      stanchionGeo,
      muretteGeo,
      lanternGlassGeo,
      lanternGlassMat,
      mullionGeo,
      lensGeo,
      lighthouseLensMat,
      cupolaGeo,
      brassMat,
      ventOrbGeo,
      finialGeo,
      cottageBodyGeo,
      slateRoofMat,
      roofGeo,
      chimneyGeo,
      cottageWindowMat,
      cotWinGeo,
      beamGeo,
      beamMat
    );
    if (towerTex) disposables.push(towerTex);
  }

  // =========================================================================
  // 6. PROCEDURAL WEATHER-REACTIVE DISTANT BIRD FLOCK SYSTEM
  // =========================================================================
  const distantBirdFlocks = createDistantBirdFlockSystem(track, graphics.quality);
  group.add(distantBirdFlocks.group);

  // =========================================================================
  // 7. YORKSHIRE DALES OVERHEAD TOURING PLANE WITH SHORT-LASTING TRAIL
  // =========================================================================
  const dalesPlane = track.routeId === 'dales' ? createDalesPlaneSystem(graphics.quality) : null;
  if (dalesPlane) {
    group.add(dalesPlane.group);
  }

  const isProceduralRoute = track.routeId === 'procedural';

  return {
    group,
    update: (elapsed, dt, atmo, weather, focusPos, riderHeading) => {
      // On procedural route, ignore ambient props behind the rider or outside the 85-degree forward FOV cone
      if (isProceduralRoute && focusPos && riderHeading !== undefined) {
        bridgeGroup.visible = isPointInRiderForwardFov(
          focusPos.x,
          focusPos.z,
          riderHeading,
          bs.x,
          bs.z,
          PROCEDURAL_FORWARD_FOV_DEG,
          36
        );
      }

      // Update flowing water shader uniforms
      waterUniforms.uWaterTime.value = elapsed;
      waterUniforms.uSunDir.value.set(
        atmo.sunDirection.x,
        Math.max(0.1, atmo.sunDirection.y),
        atmo.sunDirection.z
      );
      waterUniforms.uSunCol.value.setRGB(atmo.sunColor.r, atmo.sunColor.g, atmo.sunColor.b);
      waterUniforms.uSkyCol.value.setRGB(
        atmo.skyHorizon.r,
        atmo.skyHorizon.g,
        atmo.skyHorizon.b
      );
      waterUniforms.uDaylight.value = atmo.daylightFactor;

      // Animate Coastal Lighthouse rotating beacon & dusk/fog intensity
      if (lighthouseRotor) {
        lighthouseRotor.rotation.y = elapsed * 0.44 + 0.6;
      }
      if (lighthouseLensMat && lighthouseBeamUniforms) {
        const duskBoost = 1.0 - atmo.daylightFactor;
        const fogBoost = Math.min(1, atmo.fogDensity * 180);
        const beaconStrength = Math.min(1, duskBoost * 0.85 + fogBoost * 0.45);
        lighthouseLensMat.emissiveIntensity = 1.95 + beaconStrength * 2.9;
        lighthouseBeamUniforms.uIntensity.value = 0.16 + beaconStrength * 0.34;
        if (lighthouseGlowSprite) {
          const glowScale = 9.5 + beaconStrength * 6.8;
          lighthouseGlowSprite.scale.set(glowScale, glowScale, 1);
          (lighthouseGlowSprite.material as THREE.SpriteMaterial).opacity =
            0.52 + beaconStrength * 0.42;
        }
        if (cottageWindowMat) {
          cottageWindowMat.emissiveIntensity = 0.12 + duskBoost * 1.45;
        }
      }

      // Animate instanced grazing sheep heads & ears cleanly (zero GC)
      if (sheepHeadInst && sheepEarInst) {
        for (let i = 0; i < sheepPlacements.length; i++) {
          const sp = sheepPlacements[i];
          const cycle = Math.sin(elapsed * sp.grazeSpeed + sp.phase);
          const nibble = Math.sin(elapsed * 3.6 + sp.phase) * 0.08 * Math.max(0, cycle);
          const pitch = sp.basePitch + cycle * 0.42 + nibble;
          const headYaw = Math.sin(elapsed * sp.grazeSpeed * 0.55 + sp.phase) * 0.18;

          _sheepHeadPivotMat.compose(
            _sheepPos.set(0, 0.6, 0.36),
            _sheepQuat.setFromEuler(_sheepEuler.set(pitch, headYaw, 0)),
            _sheepScale.set(1, 1, 1)
          );
          _sheepRootMat.multiplyMatrices(sheepRootMatrices[i], _sheepHeadPivotMat);

          _sheepOutMat.multiplyMatrices(_sheepRootMat, _sheepHeadOffsetMat);
          sheepHeadInst.setMatrixAt(i, _sheepOutMat);

          _sheepOutMat.multiplyMatrices(_sheepRootMat, _sheepLeftEarMat);
          sheepEarInst.setMatrixAt(i * 2, _sheepOutMat);

          _sheepOutMat.multiplyMatrices(_sheepRootMat, _sheepRightEarMat);
          sheepEarInst.setMatrixAt(i * 2 + 1, _sheepOutMat);
        }
        sheepHeadInst.instanceMatrix.needsUpdate = true;
        sheepEarInst.instanceMatrix.needsUpdate = true;
      }

      // Weather-reactive circling birds overhead (more active in sunny/clear skies, sheltered in rain/storm)
      const birdProfile = computeBirdFlockWeatherProfile(weather, atmo, graphics.quality);
      const visibleOrbitBirds = Math.round(birdInstances.length * birdProfile.activityFactor);
      for (let i = 0; i < birdInstances.length; i++) {
        const b = birdInstances[i];
        const isActive = i < visibleOrbitBirds;
        if (!isActive) {
          b.root.visible = false;
          continue;
        }

        const ang = b.phase + elapsed * b.angularSpeed * birdProfile.flightSpeedScale;
        const x = b.centerX + Math.cos(ang) * b.orbitRadiusX;
        const z = b.centerZ + Math.sin(ang) * b.orbitRadiusZ;

        if (
          isProceduralRoute &&
          focusPos &&
          riderHeading !== undefined &&
          !isPointInRiderForwardFov(
            focusPos.x,
            focusPos.z,
            riderHeading,
            x,
            z,
            PROCEDURAL_FORWARD_FOV_DEG,
            6
          )
        ) {
          b.root.visible = false;
          continue;
        }
        b.root.visible = true;

        const y =
          b.altitude +
          birdProfile.altitudeBoost * 0.45 +
          Math.sin(elapsed * 0.65 + b.phase) * 2.2;

        // Analytic orbital tangent for crisp forward orientation & bank angle
        const dx = -Math.sin(ang) * b.orbitRadiusX * b.angularSpeed;
        const dz = Math.cos(ang) * b.orbitRadiusZ * b.angularSpeed;
        const yaw = Math.atan2(dx, dz);

        b.root.position.set(x, y, z);
        b.root.rotation.set(0, yaw, b.angularSpeed > 0 ? -0.22 : 0.22);

        // Alternate between gentle wingbeats and level soaring glides
        const glideWave = Math.sin(elapsed * 0.8 + b.glideOffset);
        const flapAmp = (glideWave > -0.15 ? 0.58 : 0.07) * birdProfile.flapEnergy;
        const wingAngle =
          Math.sin(elapsed * b.flapSpeed * birdProfile.flapEnergy + b.phase) * flapAmp + 0.06;
        b.leftWing.rotation.z = wingAngle;
        b.rightWing.rotation.z = -wingAngle;
      }

      // Update distant procedural weather-reactive bird flocks
      distantBirdFlocks.update(elapsed, dt, atmo, weather, focusPos);

      // Update Yorkshire Dales overhead plane & short-lasting vapour trail
      if (dalesPlane) {
        dalesPlane.update(elapsed, dt, atmo);
      }
    },
    dispose: () => {
      distantBirdFlocks.dispose();
      if (dalesPlane) {
        dalesPlane.dispose();
      }
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
