import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  hash2D,
  isPointInRiderForwardFov,
  MIN_ROAD_EDGE_WIDTH,
  PROCEDURAL_FORWARD_FOV_DEG,
  ROAD_HALF_WIDTH,
  ROAD_SURFACE_OFFSET,
  WALL_OFFSET,
  type TrackData,
} from './track';
import {
  computeRouteRoadsideEdgeProfile,
  evaluateSmallFloraPlacement,
  NARROW_BARRIER_OFFSET,
  type RouteRoadsideEdgeProfile,
} from './terrainPlacementRules';
import {
  createDistanceMarkerTexture,
  createSignboardTexture,
  type ProceduralTextureSet,
} from './textures';
import { DEFAULT_GRAPHICS_QUALITY, getGraphicsConfig } from './graphics';
import { sampleMountainRingPoint } from './skyAndWeather';
import {
  attachRoadWetnessAndPuddleShader,
  buildRoadPuddlesMesh,
  createInitialPuddleSimulationState,
  createRoadPuddleShaderUniforms,
  stepPuddleState,
  syncRoadPuddleUniforms,
  type PuddleSimulationState,
} from './puddles';
import type { AmbientTreeAnchor } from './ambientAudioModel';
import { attachDistanceTextureLod, sharedLodFreezeUniforms } from './textureLod';
import { computeProceduralWindState } from './rideFeel';
import { createCatEyeStudsSystem, createRoadVergeBlendSystem } from './roadDetails';
import {
  createRoadsideShoulderDebrisSystem,
  type RoadsideShoulderDebrisSystem,
} from './shoulderDebris';
import { isHighlandRoute } from './biomes';
import { WORKOUT_ZONE_COLORS } from './workoutRoute';
import { buildCliffDressingMesh, type CliffSample } from './cliffFace';
import {
  AUTUMN_ACCENT_COLOURS,
  AUTUMN_ACCENT_TREE_FRACTION,
  CLIFF_TUNING,
  cliffPaletteFor,
  foliageVertexJitter,
  STORYBOOK_CANOPY_SEGMENTS,
} from './storybookStyle';
import type { AtmosphereState, GraphicsConfig, RouteId, WeatherMode } from './types';

/** Vertical clearance of High-preset tarmac leaf decals above road surface (Layer 2: +14mm). */
export const TARMAC_DECAL_ROAD_CLEARANCE = 0.014;

export type WorldFloraFeatureLayer =
  | 'terrain'
  | 'treesAndBushes'
  | 'grassAndFlowers'
  | 'roadDetails'
  | 'particles';

export interface WorldFloraSystem {
  group: THREE.Group;
  roadMaterial: THREE.MeshStandardMaterial;
  roadPuddlesMesh: THREE.InstancedMesh;
  lanternMaterials: THREE.MeshStandardMaterial[];
  treeAnchors: AmbientTreeAnchor[];
  roadsideEdgeProfile: RouteRoadsideEdgeProfile;
  sampleTerrainMeshHeight: (x: number, z: number) => number;
  getPuddleState: () => PuddleSimulationState;
  setParticlesEnabled: (enabled: boolean) => void;
  setFeatureVisibility: (layer: WorldFloraFeatureLayer, visible: boolean) => void;
  setFlickerDebugEnabled: (enabled: boolean) => void;
  update: (
    elapsed: number,
    windStrength: number,
    roadWetness: number,
    nightGlow: number,
    weather?: WeatherMode,
    dt?: number,
    atmo?: AtmosphereState,
    anchorPos?: THREE.Vector3,
    lightActive?: boolean,
    cameraPos?: THREE.Vector3,
    cameraForward?: THREE.Vector3,
    timeOfDay?: number,
    bikeLightPos?: THREE.Vector3,
    bikeLightDir?: THREE.Vector3,
    riderHeading?: number,
    disableFovCulling?: boolean
  ) => void;
  dispose: () => void;
}

interface WindShaderUniforms {
  uWindTime: { value: number };
  uWindStrength: { value: number };
  uWindDir: { value: THREE.Vector2 };
  uWindGust: { value: number };
}

function attachWindSway(
  material: THREE.MeshStandardMaterial,
  uniforms: WindShaderUniforms,
  swayScale: number,
  minY = 0.15
) {
  material.customProgramCacheKey = () => `wind-sway-v2-${swayScale.toFixed(3)}-${minY.toFixed(2)}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = uniforms.uWindTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uWindDir = uniforms.uWindDir;
    shader.uniforms.uWindGust = uniforms.uWindGust;
    shader.uniforms.uLodFreezeActive = sharedLodFreezeUniforms.uLodFreezeActive;
    shader.uniforms.uLodFrozenWorldPos = sharedLodFreezeUniforms.uLodFrozenWorldPos;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindStrength;
         uniform vec2 uWindDir;
         uniform float uWindGust;
         uniform float uLodFreezeActive;
         uniform vec3 uLodFrozenWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float windLift = max(0.0, position.y - ${minY.toFixed(2)});
         vec4 wpInst = vec4(0.0, 0.0, 0.0, 1.0);
         #ifdef USE_INSTANCING
           wpInst = instanceMatrix * wpInst;
         #endif
         vec3 windLodAnchor = uLodFreezeActive > 0.5 ? uLodFrozenWorldPos : cameraPosition;
         float windCamDist = length(windLodAnchor - (modelMatrix * wpInst).xyz);
         float windDistFade = 1.0 - smoothstep(65.0, 98.0, windCamDist);
         if (windDistFade > 0.001 && windLift > 0.0) {
           float gustTrav = dot(wpInst.xz, uWindDir) * 0.085;
           float windAmp = (0.20 + uWindStrength * 1.15) * uWindGust * windDistFade;
           float primaryPhase = uWindTime * (1.35 + uWindStrength * 2.1) - gustTrav;
           float secondaryPhase = uWindTime * (2.9 + uWindStrength * 3.4) + wpInst.x * 0.24 - wpInst.z * 0.19;
           // Directional gust lean + organic back-and-forth sway + fine high-frequency flutter
           float mainSway = (sin(primaryPhase) * 0.72 + 0.28 * sin(primaryPhase * 1.7 + 1.2) + 0.32 * uWindStrength) * windLift * ${swayScale.toFixed(3)} * windAmp;
           float crossFlutter = cos(secondaryPhase) * windLift * ${(swayScale * 0.34).toFixed(3)} * windAmp;
           vec2 perpDir = vec2(-uWindDir.y, uWindDir.x);
           transformed.xz += uWindDir * mainSway + perpDir * crossFlutter;
         }`
      );
  };
}

/**
 * Medium & High graphics PBR shader extension for countryside fields:
 * adds crisp distance-faded procedural grass-blade micro-shading, rolling wind-swept
 * meadow ripples, sunlit blade-tip warmth, and subtle grass sheen roughness variation.
 */
function attachGrassFieldShading(
  material: THREE.MeshStandardMaterial,
  uniforms: WindShaderUniforms,
  shadingLevel: 1 | 2,
  routeId: RouteId
) {
  const isHigh = shadingLevel === 2;
  const isCoastal = routeId === 'coastal';
  const isHighland = isHighlandRoute(routeId);
  const isWinter = routeId === 'winter';
  // Cliff-face pass: per-biome rock palette (limestone / coastal strata /
  // highland crag) converted to linear RGB for shader injection.
  const cliffPal = cliffPaletteFor(routeId);
  const lin = (hex: string) => {
    const c = new THREE.Color(hex);
    return `vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)})`;
  };
  const bedCols = cliffPal.beds.map(lin).join(', ');
  material.customProgramCacheKey = () => `grass-field-shading-L${shadingLevel}-${routeId}-v5-cliff`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = uniforms.uWindTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uLodFrozenViewAnchor = sharedLodFreezeUniforms.uLodFrozenViewAnchor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vGrassWorldPos;
         varying vec3 vGrassWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vec4 grassWp = modelMatrix * vec4(transformed, 1.0);
         vGrassWorldPos = grassWp.xyz;
         vGrassWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    const needsGrassAnchorDecl = !shader.fragmentShader.includes('uLodFrozenViewAnchor');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindStrength;${
           needsGrassAnchorDecl ? '\n         uniform vec3 uLodFrozenViewAnchor;' : ''
         }
         varying vec3 vGrassWorldPos;
         varying vec3 vGrassWorldNormal;

         float grassHash21(vec2 p) {
           p = fract(p * vec2(123.34, 456.21));
           p += dot(p, p + 45.32);
           return fract(p.x * p.y);
         }

         float grassNoise2D(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           float a = grassHash21(i);
           float b = grassHash21(i + vec2(1.0, 0.0));
           float c = grassHash21(i + vec2(0.0, 1.0));
           float d = grassHash21(i + vec2(1.0, 1.0));
           return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float grassCamDist = length(vViewPosition + uLodFrozenViewAnchor);
         // Smoothly attenuate high-frequency blade/snow detail with distance and early-out far hillsides (>240m)
         float nearFade = 1.0 - smoothstep(18.0, 95.0, grassCamDist);
         float midFade = 1.0 - smoothstep(55.0, 240.0, grassCamDist);
         float grassBlades = 0.5;

         // Slope & summit rock exposure (chalk cliffs on Coastal, granite crags on Highland/Winter/Dales)
         float hillSlope = clamp(1.0 - vGrassWorldNormal.y, 0.0, 1.0);
         float rockNoiseCoarse = grassNoise2D(vGrassWorldPos.xz * 0.065 + vec2(vGrassWorldPos.y * 0.14, 0.0));
         float rockNoiseFine = grassNoise2D(vGrassWorldPos.xz * 0.24 - vec2(0.0, vGrassWorldPos.y * 0.36));
         float rockCracks = smoothstep(0.18, 0.84, rockNoiseFine);

         float slopeRockThreshold = ${isCoastal ? '0.085' : isHighland ? '0.17' : isWinter ? '0.19' : '0.18'};
         float slopeRockMask = smoothstep(slopeRockThreshold, slopeRockThreshold + 0.14, hillSlope + (rockNoiseCoarse - 0.5) * 0.035);
         float summitRockMask = ${
           isHighland
             ? 'smoothstep(58.0, 88.0, vGrassWorldPos.y + (rockNoiseCoarse - 0.5) * 10.0) * 0.32'
             : isCoastal || isWinter
               ? '0.0'
               : 'smoothstep(62.0, 92.0, vGrassWorldPos.y + (rockNoiseCoarse - 0.5) * 8.0) * 0.25'
         };
         float rockBlend = clamp(max(slopeRockMask, summitRockMask), 0.0, 1.0);

         if (midFade > 0.001 && rockBlend < 0.94) {
           ${
             isWinter
               ? `// Crisp wind-sculpted alpine snow ripples (sastrugi) + sunlit ice-crystal micro-sparkles
           float snowDriftA = grassNoise2D(vGrassWorldPos.xz * vec2(0.09, 0.045));
           float snowDriftB = grassNoise2D(vGrassWorldPos.xz * 0.32 + vec2(snowDriftA * 1.4, -snowDriftA * 0.9));
           float sastrugi = sin(vGrassWorldPos.x * 0.42 + vGrassWorldPos.z * 0.18 + snowDriftA * 4.8) * 0.5 + 0.5;
           float driftShade = mix(0.88, 1.05, mix(snowDriftB, sastrugi, 0.42));
           diffuseColor.rgb *= mix(1.0, driftShade, midFade * 0.72 * (1.0 - rockBlend));
           // Subtle glacier-blue tint in cool snow troughs
           float troughMask = (1.0 - smoothstep(0.2, 0.7, snowDriftB)) * midFade * (1.0 - rockBlend);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.93, 1.04), troughMask * 0.48);
           if (nearFade > 0.001) {
             float crystalGrid = grassHash21(floor(vGrassWorldPos.xz * ${isHigh ? '9.5' : '6.5'}));
             float sparkle = smoothstep(0.955, 0.998, crystalGrid) * nearFade * (1.0 - rockBlend);
             grassBlades = 0.5 + sparkle * 0.5;
             diffuseColor.rgb += vec3(0.24, 0.28, 0.34) * sparkle;
           }`
               : `// Rolling wind-swept meadow waves across open fields
           float windRate = 0.75 + uWindStrength * 1.15;
           vec2 windScroll = vec2(uWindTime * windRate * 1.8, uWindTime * windRate * 0.9);
           float meadowWave = grassNoise2D(vGrassWorldPos.xz * 0.055 - windScroll * 0.12);
           float gustCrest = sin(vGrassWorldPos.x * 0.16 + vGrassWorldPos.z * 0.11 - uWindTime * (1.2 + uWindStrength * 1.6) + meadowWave * 3.8);
           float turfClump = grassNoise2D(vGrassWorldPos.xz * 0.28);
           float clumpShade = mix(0.89, 1.09, turfClump);
           float grassFactor = mix(1.0, clumpShade, midFade * 0.85);

           if (nearFade > 0.001) {
             // Multi-scale directional grass-blade tufts & dark thatch crevices (only within 95m)
             vec2 bladeUvA = vGrassWorldPos.xz * vec2(2.6, 5.4) + vec2(meadowWave * 0.55, 0.0);
             vec2 bladeUvB = vec2(
               vGrassWorldPos.x * 4.1 - vGrassWorldPos.z * 2.2,
               vGrassWorldPos.x * 2.1 + vGrassWorldPos.z * 4.4
             );
             float bladeLayerA = grassNoise2D(bladeUvA);
             float bladeLayerB = grassNoise2D(bladeUvB);
             grassBlades = mix(bladeLayerA, bladeLayerB, 0.48);

             // Extra fine crisp blade-tip micro-shading on High graphics preset
             ${
               isHigh
                 ? `float microBlade = grassNoise2D(vGrassWorldPos.xz * vec2(9.2, 14.5) + vec2(gustCrest * 0.25, 0.0));
             grassBlades = mix(grassBlades, microBlade, 0.42 * nearFade);`
                 : ''
             }

             float bladeShade = mix(0.82, 1.17, smoothstep(0.18, 0.86, grassBlades));
             float bladeStrength = ${isHigh ? '0.95' : '0.72'};
             grassFactor *= mix(1.0, bladeShade, nearFade * bladeStrength);
           }

           diffuseColor.rgb *= mix(grassFactor, 1.0, rockBlend);

           // Sunlit warm golden-lime tint on wind-bent blade crests & gentle emerald depth in troughs
           float slopeMask = smoothstep(0.55, 0.96, vGrassWorldNormal.y) * (1.0 - rockBlend);
           float tipSun = smoothstep(0.56, 0.92, grassBlades) * nearFade * slopeMask;
           float waveGlow = (gustCrest * 0.5 + 0.5) * (0.35 + uWindStrength * 0.65) * midFade * slopeMask;
           diffuseColor.rgb += vec3(0.055, 0.075, 0.012) * (tipSun * ${isHigh ? '0.68' : '0.45'} + waveGlow * ${isHigh ? '0.34' : '0.22'});`
           }
         }

         // Cliff faces: irregular bedding bands (hashed thickness, never
         // metronome stripes), vertical joints, block facets, weathering
         // stains, grass benches and scree — Malham limestone in the
         // Dales, red-brown strata on Coastal, warm crag on Highland.
         if (rockBlend > 0.01) {
           vec3 bedCols[6] = vec3[6](${bedCols});
           // Warp height by coarse noise so beds undulate and pinch out.
           float bedY = vGrassWorldPos.y + (rockNoiseCoarse - 0.5) * 3.4;
           float bedFloat = bedY / ${CLIFF_TUNING.bedThicknessM.toFixed(1)};
           float bedIndex = floor(bedFloat);
           float bedFrac = fract(bedFloat);
           float bedHash = grassHash21(vec2(bedIndex, 7.31));
           // Per-band contrast + a darker bedding-plane seam at bed bases.
           int bedSlot = int(mod(bedIndex, 6.0));
           if (bedSlot < 0) bedSlot += 6;
           vec3 rockCol = bedCols[bedSlot];
           rockCol *= 0.88 + bedHash * 0.24;
           rockCol *= 0.78 + 0.22 * smoothstep(0.0, 0.16, bedFrac);
           // Block facets: quantised cells shift tone like jointed blocks.
           vec3 blockCell = floor(vec3(vGrassWorldPos.x * 0.32, vGrassWorldPos.y * 0.3, vGrassWorldPos.z * 0.32));
           float blockHash = grassHash21(blockCell.xz + blockCell.yy * 17.0);
           rockCol *= 0.9 + blockHash * 0.2;
           // Vertical joints: noise stretched vertically, thresholded dark.
           float jointNoise = grassNoise2D(vec2((vGrassWorldPos.x + vGrassWorldPos.z) * 0.55, vGrassWorldPos.y * 0.035));
           float joint = smoothstep(0.62, 0.78, jointNoise) * ${CLIFF_TUNING.jointStrength.toFixed(2)};
           rockCol = mix(rockCol, ${lin(cliffPal.joint)}, joint);
           // Weathering stains running down the face.
           float stainNoise = grassNoise2D(vec2((vGrassWorldPos.x - vGrassWorldPos.z) * 0.22, vGrassWorldPos.y * 0.06));
           rockCol = mix(rockCol, ${lin(cliffPal.stain)}, smoothstep(0.58, 0.85, stainNoise) * 0.35);
           ${isCoastal ? `// Dark wet band near the waterline.
           rockCol = mix(${lin(cliffPal.wet)}, rockCol, smoothstep(-1.0, 2.2, vGrassWorldPos.y));` : ''}
           // Scree/talus where the face eases at its foot.
           float screeMask = (1.0 - smoothstep(0.3, 0.62, hillSlope)) * smoothstep(0.35, 0.7, rockNoiseFine);
           rockCol = mix(rockCol, ${lin(cliffPal.scree)}, screeMask * ${CLIFF_TUNING.screeStrength.toFixed(2)});
           diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, rockBlend * ${isCoastal ? '0.88' : '0.85'});
           // Grass benches/ledges and gully streaks over the rock.
           float bench = smoothstep(0.45, 0.85, vGrassWorldNormal.y);
           float gully = smoothstep(0.62, 0.92, rockNoiseCoarse) * smoothstep(0.15, 0.5, vGrassWorldNormal.y);
           float ledgeGrass = max(bench, gully * 0.8) * ${CLIFF_TUNING.ledgeGrassStrength.toFixed(2)} * rockBlend;
           vec3 ledgeCol = mix(${lin(cliffPal.ledgeGrass)}, ${lin(cliffPal.ledgeGrassLight)}, rockNoiseFine);
           diffuseColor.rgb = mix(diffuseColor.rgb, ledgeCol, ledgeGrass);
         }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Sunlit snow crust / grass blade tips catch a subtle velvety grazing sheen while exposed rock stays matte
         float bladeSheen = smoothstep(0.45, 0.88, grassBlades) * nearFade * (1.0 - rockBlend);
         roughnessFactor = clamp(mix(roughnessFactor, ${isWinter ? '0.46' : isHigh ? '0.72' : '0.78'}, bladeSheen * 0.55), ${isWinter ? '0.38' : '0.62'}, 0.98);
         roughnessFactor = mix(roughnessFactor, 0.95, rockBlend * 0.7);`
      );
  };
}

/**
 * Unified Medium & High graphics PBR shader extension for broadleaf oak trees & hedgerow bushes:
 * preserves wind sway in the vertex shader while adding 3D local-space leaf-cluster dapple,
 * deep shaded interior pockets, backlit sunlit chlorophyll translucency, and waxy leaf cuticle sheen.
 */
function attachLeafCanopyShading(
  material: THREE.MeshStandardMaterial,
  uniforms: WindShaderUniforms,
  swayScale: number,
  minY: number,
  shadingLevel: 1 | 2,
  isWinter = false
) {
  const isHigh = shadingLevel === 2;
  material.customProgramCacheKey = () =>
    `leaf-canopy-v3-L${shadingLevel}-${swayScale.toFixed(3)}-${minY.toFixed(2)}${isWinter ? '-winter' : ''}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = uniforms.uWindTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uWindDir = uniforms.uWindDir;
    shader.uniforms.uWindGust = uniforms.uWindGust;
    shader.uniforms.uLodFreezeActive = sharedLodFreezeUniforms.uLodFreezeActive;
    shader.uniforms.uLodFrozenWorldPos = sharedLodFreezeUniforms.uLodFrozenWorldPos;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindStrength;
         uniform vec2 uWindDir;
         uniform float uWindGust;
         uniform float uLodFreezeActive;
         uniform vec3 uLodFrozenWorldPos;
         varying vec3 vLeafLocalPos;
         varying vec3 vLeafWorldNormal;
         varying vec3 vLeafViewNormal;
         varying float vLeafSeed;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vLeafLocalPos = position;
         float windLift = max(0.0, position.y - ${minY.toFixed(2)});
         vec4 wpInst = vec4(0.0, 0.0, 0.0, 1.0);
         #ifdef USE_INSTANCING
           wpInst = instanceMatrix * wpInst;
         #endif
         vLeafSeed = fract(sin(dot(wpInst.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
         vec3 leafLodAnchor = uLodFreezeActive > 0.5 ? uLodFrozenWorldPos : cameraPosition;
         float leafCamDist = length(leafLodAnchor - (modelMatrix * wpInst).xyz);
         float leafWindFade = 1.0 - smoothstep(65.0, 98.0, leafCamDist);
         if (leafWindFade > 0.001) {
           float gustTrav = dot(wpInst.xz, uWindDir) * 0.075;
           float windAmp = (0.20 + uWindStrength * 1.18) * uWindGust * leafWindFade;
           float trunkPhase = uWindTime * (1.25 + uWindStrength * 1.95) - gustTrav;
           float flutterPhase = uWindTime * (3.6 + uWindStrength * 4.2) + position.x * 1.9 + position.z * 1.7 + vLeafSeed;
           float trunkFollow = max(0.0, position.y - 0.6) * 0.022 * (sin(trunkPhase) * 0.72 + 0.30 * uWindStrength) * windAmp;
           float crownBend = (sin(trunkPhase + 0.3) * 0.72 + 0.28 * sin(trunkPhase * 1.65 + 1.1) + 0.32 * uWindStrength) * windLift * ${swayScale.toFixed(3)} * windAmp;
           float leafFlutter = sin(flutterPhase) * (0.014 + 0.048 * uWindStrength) * uWindGust * leafWindFade * clamp(windLift * 0.35, 0.2, 1.2);
           vec2 perpDir = vec2(-uWindDir.y, uWindDir.x);
           transformed.xz += uWindDir * (trunkFollow + crownBend) + perpDir * leafFlutter;
           transformed.y += cos(flutterPhase * 0.9) * leafFlutter * 0.45;
         }`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vec3 leafWn = objectNormal;
         #ifdef USE_INSTANCING
           leafWn = mat3(instanceMatrix) * leafWn;
         #endif
         vLeafWorldNormal = normalize(mat3(modelMatrix) * leafWn);
         vLeafViewNormal = normalize(transformedNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindStrength;
         varying vec3 vLeafLocalPos;
         varying vec3 vLeafWorldNormal;
         varying vec3 vLeafViewNormal;
         varying float vLeafSeed;

         // 3D tri-sinusoidal organic leaf-cluster pattern (zero polar distortion on spheres)
         float leafClusterNoise(vec3 p) {
           vec3 q = p * 2.15 + vec3(
             sin(p.y * 2.4 + p.z * 1.9),
             cos(p.z * 2.3 - p.x * 2.1),
             sin(p.x * 2.5 + p.y * 1.8)
           ) * 0.55;
           float c1 = sin(q.x) * cos(q.y) * sin(q.z);
           float c2 = cos(q.x * 1.9 - q.z * 1.7) * sin(q.y * 2.1 + q.x * 1.4);
           return 0.5 + 0.34 * c1 + 0.18 * c2;
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 leafP = vLeafLocalPos + vec3(vLeafSeed, vLeafSeed * 0.61, -vLeafSeed * 0.77);
         float clusterCoarse = leafClusterNoise(leafP * 0.85);
         float clusterFine = leafClusterNoise(leafP * 2.35 + vec3(1.7, -2.3, 0.9));
         ${
           isHigh
             ? `float rustle = sin(uWindTime * (2.6 + uWindStrength * 2.4) + dot(leafP, vec3(3.1, 2.7, 3.4))) * 0.5 + 0.5;
         float leafDapple = mix(clusterCoarse, clusterFine, 0.52) + (rustle - 0.5) * (0.06 + uWindStrength * 0.08);`
             : `float leafDapple = mix(clusterCoarse, clusterFine, 0.44);`
         }

         // Deep shaded inner leaf recesses vs proud outer leaf rosettes
         float pocketAO = mix(${isHigh ? '0.66' : '0.74'}, ${isHigh ? '1.18' : '1.12'}, smoothstep(0.16, 0.84, leafDapple));
         diffuseColor.rgb *= pocketAO;

         vec3 leafN = normalize(vLeafWorldNormal);
         float sunCrown = smoothstep(-0.15, 0.88, leafN.y);
         vec3 leafViewDir = normalize(vViewPosition);
         float rimLight = pow(1.0 - clamp(abs(dot(normalize(vLeafViewNormal), leafViewDir)), 0.0, 1.0), 2.2);
         float leafHighlight = smoothstep(0.54, 0.9, leafDapple);
         float underside = smoothstep(0.15, -0.75, leafN.y);

         ${
           isWinter
             ? `// Thick alpine snow accumulation crowning upward-facing branches & boughs
         float snowNoise = (leafDapple - 0.5) * 0.42;
         float snowCap = smoothstep(0.14, 0.62, leafN.y + snowNoise);
         vec3 snowColor = mix(vec3(0.68, 0.79, 0.91), vec3(0.92, 0.96, 1.0), smoothstep(0.32, 0.92, leafN.y + leafHighlight * 0.25));
         diffuseColor.rgb = mix(diffuseColor.rgb, snowColor, snowCap * 0.94);
         // Subtle frosted rime sheen on exposed outer needles & branches
         diffuseColor.rgb += vec3(0.14, 0.19, 0.25) * rimLight * (0.45 + 0.55 * sunCrown);
         diffuseColor.rgb *= mix(vec3(1.0), vec3(0.68, 0.78, 0.88), underside * ${isHigh ? '0.52' : '0.38'});`
             : `// Warm chlorophyll glow on sunlit outer leaf tips
         vec3 backlitTint = vec3(0.13, 0.18, 0.025);
         diffuseColor.rgb += backlitTint * (sunCrown * leafHighlight * ${isHigh ? '0.62' : '0.42'} + rimLight * sunCrown * ${isHigh ? '0.36' : '0.20'});

         // Cool deeper woodland emerald inside shaded underside recesses
         diffuseColor.rgb *= mix(vec3(1.0), vec3(0.76, 0.85, 0.88), underside * ${isHigh ? '0.52' : '0.36'});`
         }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Outer sunlit broadleaf faces have a subtle waxy cuticle sheen while interior leaf pockets stay matte
         float outerLeaf = smoothstep(0.42, 0.86, leafDapple);
         roughnessFactor = clamp(mix(roughnessFactor + 0.08, ${isHigh ? '0.54' : '0.62'}, outerLeaf * 0.65), 0.48, 0.96);`
      );
  };
}

/**
 * Medium & High-graphics PBR shader extension for oak tree trunks:
 * adds furrowed bark micro-relief shading (faded cleanly with distance toward its mean),
 * grounded mossy root-flare AO near base, canopy underside shadowing near the boughs,
 * and natural per-tree bark tonal variation.
 */
function attachBarkShading(
  material: THREE.MeshStandardMaterial,
  level: 1 | 2,
  windUniforms?: WindShaderUniforms
) {
  const isHigh = level === 2;
  material.customProgramCacheKey = () =>
    `oak-bark-shading-L${level}-${windUniforms ? 'wind-v2' : 'static'}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLodFrozenViewAnchor = sharedLodFreezeUniforms.uLodFrozenViewAnchor;
    shader.uniforms.uLodFreezeActive = sharedLodFreezeUniforms.uLodFreezeActive;
    shader.uniforms.uLodFrozenWorldPos = sharedLodFreezeUniforms.uLodFrozenWorldPos;
    if (windUniforms) {
      shader.uniforms.uWindTime = windUniforms.uWindTime;
      shader.uniforms.uWindStrength = windUniforms.uWindStrength;
      shader.uniforms.uWindDir = windUniforms.uWindDir;
      shader.uniforms.uWindGust = windUniforms.uWindGust;
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uLodFreezeActive;
         uniform vec3 uLodFrozenWorldPos;
         ${
           windUniforms
             ? `uniform float uWindTime;
         uniform float uWindStrength;
         uniform vec2 uWindDir;
         uniform float uWindGust;`
             : ''
         }
         varying vec3 vBarkLocalPos;
         varying float vBarkSeed;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vBarkLocalPos = position;
         vec4 barkInstPos = vec4(0.0, 0.0, 0.0, 1.0);
         #ifdef USE_INSTANCING
           barkInstPos = instanceMatrix * barkInstPos;
         #endif
         vBarkSeed = fract(sin(dot(barkInstPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
         ${
           windUniforms
             ? `float barkLift = max(0.0, position.y - 0.6);
         vec3 barkLodAnchor = uLodFreezeActive > 0.5 ? uLodFrozenWorldPos : cameraPosition;
         float barkCamDist = length(barkLodAnchor - (modelMatrix * barkInstPos).xyz);
         float barkWindFade = 1.0 - smoothstep(65.0, 98.0, barkCamDist);
         if (barkWindFade > 0.001 && barkLift > 0.0) {
           float barkGustTrav = dot(barkInstPos.xz, uWindDir) * 0.075;
           float barkWindAmp = (0.20 + uWindStrength * 1.18) * uWindGust * barkWindFade;
           float barkPhase = uWindTime * (1.25 + uWindStrength * 1.95) - barkGustTrav;
           float barkBend = barkLift * 0.022 * (sin(barkPhase) * 0.72 + 0.30 * uWindStrength) * barkWindAmp;
           transformed.xz += uWindDir * barkBend;
         }`
             : ''
         }`
      );

    const needsBarkAnchorDecl = !shader.fragmentShader.includes('uLodFrozenViewAnchor');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>${
          needsBarkAnchorDecl ? '\n         uniform vec3 uLodFrozenViewAnchor;' : ''
        }
         varying vec3 vBarkLocalPos;
         varying float vBarkSeed;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Procedural vertical bark fissure relief faded smoothly toward its mean at distance to prevent pop-in
         float barkCamDist = length(vViewPosition + uLodFrozenViewAnchor);
         float barkNearFade = 1.0 - smoothstep(${isHigh ? '55.0, 108.0' : '42.0, 82.0'}, barkCamDist);
         float barkAngle = atan(vBarkLocalPos.x, vBarkLocalPos.z);
         float furrowA = sin(barkAngle * 14.0 + sin(vBarkLocalPos.y * 2.6 + vBarkSeed * 6.28) * 1.4 + vBarkSeed * 12.0);
         float furrowB = cos(barkAngle * 27.0 - vBarkLocalPos.y * 1.9 + vBarkSeed * 9.0);
         float barkRelief = clamp(0.5 + 0.34 * furrowA + 0.16 * furrowB, 0.0, 1.0);
         float barkReliefMul = mix(${isHigh ? '0.76' : '0.82'}, ${isHigh ? '1.16' : '1.10'}, smoothstep(0.12, 0.88, barkRelief));
         diffuseColor.rgb *= mix(0.96, barkReliefMul, barkNearFade);

         // Subtle per-tree warm-to-weathered oak bark tonal variation
         vec3 barkWarmth = mix(vec3(0.92, 0.91, 0.94), vec3(1.08, 1.01, 0.92), vBarkSeed);
         diffuseColor.rgb *= barkWarmth;

         // Grounded damp soil AO + subtle woodland moss creep at root flare base
         float baseAO = smoothstep(0.0, 1.05, vBarkLocalPos.y);
         diffuseColor.rgb *= mix(0.68, 1.0, baseAO);
         float mossBand = (1.0 - smoothstep(0.15, 1.35, vBarkLocalPos.y)) * smoothstep(0.32, 0.78, barkRelief);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.74, 1.06, 0.62), mossBand * ${isHigh ? '0.42' : '0.30'} * barkNearFade);

         // Soft dappled canopy shadow cast onto upper trunk beneath the oak boughs
         float crownShade = smoothstep(2.85, 4.55, vBarkLocalPos.y);
         diffuseColor.rgb *= mix(1.0, 0.72, crownShade);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(mix(0.97, ${isHigh ? '0.84' : '0.87'}, smoothstep(0.3, 0.85, barkRelief) * barkNearFade), 0.80, 0.98);`
      );
  };
}

export interface ConformedTerrainField {
  heights: Float32Array;
  segs: number;
  size: number;
  sampleMeshHeight: (x: number, z: number) => number;
}

const TERRAIN_CENTER_X = 130;
const TERRAIN_CENTER_Z = -40;
/** Guaranteed flat/gently-graded road edge shoulder shelf outside tarmac before slope drop. */
export const ROAD_EDGE_SHELF_OUTER = ROAD_HALF_WIDTH + MIN_ROAD_EDGE_WIDTH * 0.62;
/** Outer embankment foot guaranteeing at least MIN_ROAD_EDGE_WIDTH of stable roadside edge. */
export const ROAD_EMBANKMENT_OUTER = ROAD_HALF_WIDTH + MIN_ROAD_EDGE_WIDTH;
/** Triangles per longitudinal road segment: 24 paved + 12 left shoulder/skirt + 12 right shoulder/skirt. */
const ROAD_INDICES_PER_SEGMENT = 48;

/**
 * Computes terrain grid heights conformed strictly beneath the raised roadbed so coarse
 * terrain triangles never poke up through tarmac on hillsides (e.g. between Fell & Woods)
 * or vertical road sag curves, while staying flush with the grass verge right outside the road.
 */
export function buildConformedTerrainHeights(
  track: TrackData,
  size: number,
  segs: number
): ConformedTerrainField {
  const stride = segs + 1;
  const step = size / segs;
  const x0 = TERRAIN_CENTER_X - size * 0.5;
  const z0 = TERRAIN_CENTER_Z - size * 0.5;
  const heights = new Float32Array(stride * stride);

  // Pass 1: Sample natural blended terrain height, recess vertices under tarmac, and carve
  // the extended meandering brook gully strictly beneath the water plane so zero grass ever covers the brook
  const bs = track.bridgeSite;
  for (let iz = 0; iz <= segs; iz++) {
    const z = z0 + iz * step;
    for (let ix = 0; ix <= segs; ix++) {
      const x = x0 + ix * step;
      let y = track.groundHeightAt(x, z);
      const road = track.queryRoad(x, z);
      if (road.distance < ROAD_HALF_WIDTH + 0.75) {
        const innerT = THREE.MathUtils.clamp(
          1 - Math.max(0, road.distance - (ROAD_HALF_WIDTH - 0.35)) / 1.1,
          0,
          1
        );
        const smoothInner = innerT * innerT * (3 - 2 * innerT);
        const bankDrop =
          road.bankAngle !== 0
            ? -THREE.MathUtils.clamp(
                road.lateralOffset,
                -ROAD_HALF_WIDTH - 0.5,
                ROAD_HALF_WIDTH + 0.5
              ) * Math.tan(road.bankAngle)
            : 0;
        y = Math.min(y, road.centerY + bankDrop - 0.14 * smoothInner);
      }

      // Guarantee coarse terrain grid vertices along the extended brook channel sit cleanly below water (bs.y - 2.05)
      const bdx = x - bs.x;
      const bdz = z - bs.z;
      const signedAlong = bdx * bs.tx + bdz * bs.tz;
      const signedAcross = bdx * bs.rx + bdz * bs.rz;
      const acrossAbs = Math.abs(signedAcross);
      const meander = Math.sin(signedAcross * 0.065) * 3.0 * Math.min(1, acrossAbs / 14);
      const streamCrossDist = Math.abs(signedAlong - meander);
      if (streamCrossDist < 10.5 && acrossAbs > 2.4 && acrossAbs < 68) {
        const roadClear = track.isClosedLoop
          ? 1
          : THREE.MathUtils.smoothstep(
              road.distance,
              ROAD_HALF_WIDTH + 3.0,
              ROAD_HALF_WIDTH + 8.0
            );
        const clampMask =
          roadClear *
          (1 - THREE.MathUtils.smoothstep(streamCrossDist, 5.2, 10.5)) *
          (1 - THREE.MathUtils.smoothstep(acrossAbs, 54, 68));
        const brookBedY = bs.y - 3.35;
        y = Math.min(y, y * (1 - clampMask) + brookBedY * clampMask);
      }

      heights[iz * stride + ix] = y;
    }
  }

  function sampleMeshHeight(x: number, z: number): number {
    const fx = (x - x0) / step;
    const fz = (z - z0) / step;
    const ix = Math.max(0, Math.min(segs - 1, Math.floor(fx)));
    const iz = Math.max(0, Math.min(segs - 1, Math.floor(fz)));
    const tx = THREE.MathUtils.clamp(fx - ix, 0, 1);
    const tz = THREE.MathUtils.clamp(fz - iz, 0, 1);

    const i00 = iz * stride + ix;
    const i10 = i00 + 1;
    const i01 = i00 + stride;
    const i11 = i01 + 1;

    // Exact match to Three.js PlaneGeometry quad triangulation (diagonal from (1,0) to (0,1))
    if (tx + tz <= 1) {
      return heights[i00] + tx * (heights[i10] - heights[i00]) + tz * (heights[i01] - heights[i00]);
    }
    return heights[i11] + (1 - tx) * (heights[i01] - heights[i11]) + (1 - tz) * (heights[i10] - heights[i11]);
  }

  // Pass 2: Exact triangle clearance pass across the entire track (including mid-segments & banked hairpins)
  // Guarantees zero terrain triangles intrude above (roadSurfaceY - 0.045m) on Low, Medium, or High grids.
  const pts = track.points;
  const nPts = pts.length;
  const segCount = track.isClosedLoop ? nPts : nPts - 1;
  const latChecks = [-ROAD_HALF_WIDTH, -3.4, -2.0, 0, 2.0, 3.4, ROAD_HALF_WIDTH];
  const clearanceMargin = 0.045;

  for (let pass = 0; pass < 3; pass++) {
    let adjustedAny = false;
    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[track.isClosedLoop ? (i + 1) % nPts : i + 1];
      for (let sub = 0; sub < 2; sub++) {
        const frac = sub * 0.5;
        const px = a.x + (b.x - a.x) * frac;
        const py = a.y + (b.y - a.y) * frac;
        const pz = a.z + (b.z - a.z) * frac;
        const rx = a.rx + (b.rx - a.rx) * frac;
        const rz = a.rz + (b.rz - a.rz) * frac;
        const bankAngle = a.bankAngle + (b.bankAngle - a.bankAngle) * frac;
        const tanBank = bankAngle !== 0 ? Math.tan(bankAngle) : 0;
        const rLen = Math.hypot(rx, rz) || 1;
        const nrX = rx / rLen;
        const nrZ = rz / rLen;

        for (let l = 0; l < latChecks.length; l++) {
          const lat = latChecks[l];
          const bankLift = -lat * tanBank;
          const maxAllowedY = py + bankLift + ROAD_SURFACE_OFFSET - clearanceMargin;
          const mx = px + nrX * lat;
          const mz = pz + nrZ * lat;
          const fx = (mx - x0) / step;
          const fz = (mz - z0) / step;
          const ix = Math.max(0, Math.min(segs - 1, Math.floor(fx)));
          const iz = Math.max(0, Math.min(segs - 1, Math.floor(fz)));
          const tx = THREE.MathUtils.clamp(fx - ix, 0, 1);
          const tz = THREE.MathUtils.clamp(fz - iz, 0, 1);

          const i00 = iz * stride + ix;
          const i10 = i00 + 1;
          const i01 = i00 + stride;
          const i11 = i01 + 1;

          let triA: number;
          let triB: number;
          let triC: number;
          let wA: number;
          let wB: number;
          let wC: number;
          if (tx + tz <= 1) {
            triA = i00;
            triB = i10;
            triC = i01;
            wA = 1 - tx - tz;
            wB = tx;
            wC = tz;
          } else {
            triA = i11;
            triB = i01;
            triC = i10;
            wA = tx + tz - 1;
            wB = 1 - tx;
            wC = 1 - tz;
          }

          const curY = heights[triA] * wA + heights[triB] * wB + heights[triC] * wC;
          const excess = curY - maxAllowedY;
          if (excess > 0) {
            adjustedAny = true;
            // Lower any contributing triangle vertex that sits above maxAllowedY
            const corners = [
              { idx: triA, w: wA },
              { idx: triB, w: wB },
              { idx: triC, w: wC },
            ];
            let weightedExcessSum = 0;
            for (let c = 0; c < 3; c++) {
              const over = Math.max(0, heights[corners[c].idx] - maxAllowedY);
              weightedExcessSum += corners[c].w * over;
            }
            if (weightedExcessSum > 1e-5) {
              const dropFactor = Math.min(1, (excess + 0.015) / weightedExcessSum);
              for (let c = 0; c < 3; c++) {
                const over = Math.max(0, heights[corners[c].idx] - maxAllowedY);
                if (over > 0) {
                  heights[corners[c].idx] -= over * dropFactor;
                }
              }
            } else {
              // All corners below maxAllowedY except rounding -> drop all 3 uniformly
              heights[triA] -= excess + 0.01;
              heights[triB] -= excess + 0.01;
              heights[triC] -= excess + 0.01;
            }
          }
        }
      }
    }
    if (!adjustedAny) break;
  }

  return { heights, segs, size, sampleMeshHeight };
}

/**
 * Builds a seamless longitudinal corridor terrain ribbon spanning the entire 24.55 km
 * straight FTP Workout Test Route along -Z (±170m wide) so elevation climbs (+691m)
 * remain solidly grounded with zero terrain gaps or tarmac poke-through.
 */
function buildStraightCorridorTerrainMesh(
  track: TrackData,
  textures: ProceduralTextureSet,
  graphics: GraphicsConfig,
  windUniforms: WindShaderUniforms
): {
  mesh: THREE.Mesh;
  cliffDressing: THREE.Mesh | null;
  sampleMeshHeight: (x: number, z: number) => number;
} {
  const pts = track.points;
  const n = pts.length;
  // Symmetric lateral cross-section stations from left valley wall (-170m) to right (+170m)
  const lateralOffsets = [
    -170, -105, -58, -28, -13, -5.6, 0, 5.6, 13, 28, 58, 105, 170,
  ];
  const cols = lateralOffsets.length;
  const vertCount = n * cols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const palette = track.biome.palette;
  const colMeadow = new THREE.Color(palette.meadow);
  const colClover = new THREE.Color(palette.clover);
  const colWheat = new THREE.Color(palette.wheat);
  const colWoodland = new THREE.Color(palette.woodland);
  const colFell = new THREE.Color(palette.fell);
  const temp = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const vCoord = p.s / 24.0;
    for (let j = 0; j < cols; j++) {
      const lat = lateralOffsets[j];
      const x = p.x + lat;
      const z = p.z;
      const absLat = Math.abs(lat);
      // Recess cleanly beneath tarmac & edge shelf (absLat <= 5.6m) so terrain never pokes through road
      let y = track.groundHeightAt(x, z);
      if (absLat <= ROAD_HALF_WIDTH + 1.8) {
        y = Math.min(y, p.y - 0.14);
      }

      const idx = i * cols + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = (lat + 170) / 24.0;
      uvs[idx * 2 + 1] = vCoord;

      const patch = track.patchTypeAt(x, z);
      if (patch === 'wheat') temp.copy(colWheat);
      else if (patch === 'clover') temp.copy(colClover);
      else if (patch === 'woodland') temp.copy(colWoodland);
      else temp.copy(colMeadow);

      const nNoise = hash2D(Math.floor(x * 0.08), Math.floor(z * 0.08));
      temp.offsetHSL((nNoise - 0.5) * 0.025, (nNoise - 0.5) * 0.05, (nNoise - 0.5) * 0.04);
      if (absLat > 55) {
        temp.lerp(colFell, Math.min(0.65, (absLat - 55) / 115));
      }

      colors[idx * 3] = temp.r;
      colors[idx * 3 + 1] = temp.g;
      colors[idx * 3 + 2] = temp.b;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    const rowA = i * cols;
    const rowB = (i + 1) * cols;
    for (let j = 0; j < cols - 1; j++) {
      const a = rowA + j;
      const b = rowA + j + 1;
      const c = rowB + j;
      const d = rowB + j + 1;
      // Points progress toward -Z and lateral offsets increase toward +X -> CCW facing +Y
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const useDetailedGrass = graphics.foliageShadingLevel >= 1;
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: useDetailedGrass ? textures.grassDetailMap : textures.grassMap,
    bumpMap: useDetailedGrass ? textures.grassDetailBump : textures.grassBump,
    bumpScale: (useDetailedGrass ? 0.24 : 0.14) * graphics.bumpScaleMultiplier,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
  });

  if (graphics.foliageShadingLevel !== 0) {
    attachGrassFieldShading(mat, windUniforms, graphics.foliageShadingLevel, track.routeId);
  }
  attachDistanceTextureLod(mat, graphics.quality, 'ground');

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = graphics.shadowsEnabled;
  mesh.castShadow = false;
  return {
    mesh,
    cliffDressing: null,
    sampleMeshHeight: (x: number, z: number) => track.groundHeightAt(x, z),
  };
}

/**
 * Builds the continuous patchwork countryside terrain mesh covering 1040m x 1040m
 * with vertex colors matching the lush sunlit greens and golden wheat fields of the references.
 */
function buildTerrainMesh(
  track: TrackData,
  textures: ProceduralTextureSet,
  graphics: GraphicsConfig,
  windUniforms: WindShaderUniforms
): {
  mesh: THREE.Mesh;
  cliffDressing: THREE.Mesh | null;
  sampleMeshHeight: (x: number, z: number) => number;
} {
  if (track.routeId === 'test') {
    return buildStraightCorridorTerrainMesh(track, textures, graphics, windUniforms);
  }

  const size = 1040;
  const segs = graphics.quality === 'high' ? 112 : graphics.quality === 'medium' ? 96 : 72;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  // Center terrain around valley center (130, -40)
  geo.translate(TERRAIN_CENTER_X, 0, TERRAIN_CENTER_Z);

  const conformed = buildConformedTerrainHeights(track, size, segs);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const palette = track.biome.palette;
  const colMeadow = new THREE.Color(palette.meadow);
  const colClover = new THREE.Color(palette.clover);
  const colWheat = new THREE.Color(palette.wheat);
  const colWoodland = new THREE.Color(palette.woodland);
  const colFell = new THREE.Color(palette.fell);
  const colRock = new THREE.Color(palette.rock);
  const temp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const y = conformed.heights[i];
    pos.setY(i, y);
  }
  geo.computeVertexNormals();
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;

  const colChalk = new THREE.Color('#7d6248'); // coastal strata brown (was pale chalk)
  const colGranite = new THREE.Color('#7d6e5a');

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = normAttr.getY(i);
    const steep = Math.max(0, 1 - ny);

    const patch = track.patchTypeAt(x, z);
    if (patch === 'wheat') temp.copy(colWheat);
    else if (patch === 'clover') temp.copy(colClover);
    else if (patch === 'woodland') temp.copy(colWoodland);
    else temp.copy(colMeadow);

    // Subtle organic variation + hillside elevation tinting
    const n = hash2D(Math.floor(x * 0.08), Math.floor(z * 0.08));
    temp.offsetHSL((n - 0.5) * 0.025, (n - 0.5) * 0.06, (n - 0.5) * 0.05);

    if (y > 20) {
      const tFell = Math.min(1, (y - 20) / 36);
      temp.lerp(colFell, tFell * 0.72);
    }

    // Exposed stony mountain tops (Highland, Procedural & highest Dales peaks) and steep rock/chalk cliffs next to the road
    const rockTarget =
      track.routeId === 'coastal'
        ? colChalk
        : isHighlandRoute(track.routeId) || track.routeId === 'procedural'
          ? colGranite
          : colRock;
    const summitStart =
      isHighlandRoute(track.routeId)
        ? 58
        : track.routeId === 'procedural'
          ? 85
          : track.routeId === 'coastal'
            ? 999
            : 62;
    if (y > summitStart) {
      const tSummit = Math.min(1, (y - summitStart) / 28);
      temp.lerp(
        rockTarget,
        tSummit * (isHighlandRoute(track.routeId) || track.routeId === 'procedural' ? 0.28 : 0.22)
      );
    }
    const steepStart =
      track.routeId === 'coastal'
        ? 0.08
        : isHighlandRoute(track.routeId) || track.routeId === 'procedural'
          ? 0.17
          : 0.18;
    if (steep > steepStart) {
      const tSteep = Math.min(1, (steep - steepStart) / 0.14);
      temp.lerp(rockTarget, tSteep * (track.routeId === 'coastal' ? 0.75 : 0.6));
    }

    colors[i * 3] = temp.r;
    colors[i * 3 + 1] = temp.g;
    colors[i * 3 + 2] = temp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const useDetailedGrass = graphics.foliageShadingLevel >= 1;
  const isWinterTerrain = track.routeId === 'winter';
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: isWinterTerrain ? null : useDetailedGrass ? textures.grassDetailMap : textures.grassMap,
    bumpMap: useDetailedGrass ? textures.grassDetailBump : textures.grassBump,
    bumpScale: isWinterTerrain
      ? 0.16 * graphics.bumpScaleMultiplier
      : useDetailedGrass
        ? (graphics.foliageShadingLevel === 2 ? 0.34 : 0.24) * graphics.bumpScaleMultiplier
        : 0.14 * graphics.bumpScaleMultiplier,
    vertexColors: true,
    // Storybook low-poly pass: faceted terrain facets catch the warm key
    // light like the inspiration landscapes instead of a smooth sheet.
    flatShading: true,
    roughness: isWinterTerrain ? 0.84 : useDetailedGrass ? 0.9 : 0.92,
    metalness: 0.0,
  });

  if (graphics.foliageShadingLevel !== 0) {
    attachGrassFieldShading(mat, windUniforms, graphics.foliageShadingLevel, track.routeId);
  }
  attachDistanceTextureLod(mat, graphics.quality, 'ground');

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = graphics.shadowsEnabled;
  mesh.castShadow = false;

  // Cliff-face dressing: buttresses/ledges/scree on steep faces, merged
  // into one mesh. Visual only; kept clear of the road corridor.
  const cliffSamples: CliffSample[] = [];
  const roadPts = track.points;
  for (let i = 0; i < pos.count; i++) {
    const ny = normAttr.getY(i);
    const steep = 1 - ny;
    const y = pos.getY(i);
    if (steep < 0.34 || y < 2.5) continue;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let minRoad = Infinity;
    for (let k = 0; k < roadPts.length; k += 4) {
      const dx = x - roadPts[k].x;
      const dz = z - roadPts[k].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minRoad) minRoad = d2;
    }
    if (minRoad < CLIFF_TUNING.roadClearanceM * CLIFF_TUNING.roadClearanceM) continue;
    cliffSamples.push({
      x,
      y,
      z,
      nx: normAttr.getX(i),
      ny,
      nz: normAttr.getZ(i),
      seed: hash2D(Math.floor(x * 1.7), Math.floor(z * 1.7)) * 100,
    });
  }
  const cliffDressing = buildCliffDressingMesh(cliffSamples, track.routeId, graphics.quality);

  return { mesh, cliffDressing, sampleMeshHeight: conformed.sampleMeshHeight };
}

/**
 * Builds the continuous closed-loop raised weathered tarmac country lane (p.y + ROAD_SURFACE_OFFSET)
 * with left & right sloped dirt embankment skirts tucked seamlessly into the surrounding grass terrain
 * so there is zero floating edge gap and zero terrain penetration anywhere on the circuit.
 */
function buildRoadMesh(
  track: TrackData,
  textures: ProceduralTextureSet,
  sampleTerrainMeshY: (x: number, z: number) => number
): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial } {
  const pts = track.points;
  const n = pts.length;
  // Build road surface and left/right embankment skirts as separate non-shared strips so steep
  // ditch embankment slopes NEVER tilt road-edge normals (which previously caused sharp straight
  // triangle specular seams across wet asphalt and puddles) and wrap V evenly around the loop.
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const roadAgings: number[] = [];
  const indices: number[] = [];

  const vLoopRepeats = Math.max(1, Math.round(track.totalLength / 10.5));
  const roadCols = 5; // Smooth 5-point cross-section across [-ROAD_HALF_WIDTH .. +ROAD_HALF_WIDTH]
  const crownLift = [0.0, 0.016, 0.024, 0.016, 0.0];
  const latFracs = [0.0, 0.25, 0.5, 0.75, 1.0];

  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _roadN = new THREE.Vector3();

  const rowCount = track.isClosedLoop ? n + 1 : n;
  const segCount = track.isClosedLoop ? n : n - 1;

  // 1. Main paved road ribbon with clean analytical surface normals (including superelevation banking on banked corners)
  for (let i = 0; i < rowCount; i++) {
    const p = pts[i % n];
    const s = i === n ? track.totalLength : p.s;
    const roadY = p.y + ROAD_SURFACE_OFFSET;
    const v = (s / track.totalLength) * vLoopRepeats;
    const tanBank = p.bankAngle !== 0 ? Math.tan(p.bankAngle) : 0;
    const sinBank = p.bankAngle !== 0 ? Math.sin(p.bankAngle) : 0;
    const cosBank = p.bankAngle !== 0 ? Math.cos(p.bankAngle) : 1;

    _fwd.set(p.tx, p.ty, p.tz).normalize();
    _right.set(p.rx, 0, p.rz).normalize();
    _roadN.crossVectors(_fwd, _right).normalize();
    if (_roadN.y < 0) _roadN.negate();

    for (let j = 0; j < roadCols; j++) {
      const f = latFracs[j];
      const lat = (f * 2 - 1) * ROAD_HALF_WIDTH;
      const x = p.x + p.rx * lat;
      const z = p.z + p.rz * lat;
      const bankLift = -lat * tanBank;
      const y = roadY + bankLift + crownLift[j];

      // Gentle crown lateral tilt + superelevation bank rotation around forward tangent
      const crownTilt = (f - 0.5) * 0.014;
      const nx = _roadN.x * cosBank + _right.x * (sinBank + crownTilt);
      const ny = _roadN.y * cosBank;
      const nz = _roadN.z * cosBank + _right.z * (sinBank + crownTilt);
      const nLen = Math.hypot(nx, ny, nz) || 1;

      positions.push(x, y, z);
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(f, v);
      roadAgings.push(
        p.roadAging.crackIntensity,
        p.roadAging.edgeMoss,
        p.roadAging.markingFade,
        p.roadAging.surfaceAge
      );
    }
  }

  // 2. Separate left & right road-edge shoulder shelves + sloped embankment skirts
  // Guarantees at least MIN_ROAD_EDGE_WIDTH of stable road edge outside tarmac on every route
  const skirtBases: [number, number] = [0, 0];
  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const side = sideIdx === 0 ? -1 : 1;
    const skirtBase = positions.length / 3;
    skirtBases[sideIdx] = skirtBase;

    for (let i = 0; i < rowCount; i++) {
      const p = pts[i % n];
      const s = i === n ? track.totalLength : p.s;
      const tanBank = p.bankAngle !== 0 ? Math.tan(p.bankAngle) : 0;
      const edgeBankLift = -side * ROAD_HALF_WIDTH * tanBank;
      const roadY = p.y + edgeBankLift + ROAD_SURFACE_OFFSET;
      const v = (s / track.totalLength) * vLoopRepeats;

      const edgeX = p.x + p.rx * side * ROAD_HALF_WIDTH;
      const edgeZ = p.z + p.rz * side * ROAD_HALF_WIDTH;

      // Guaranteed flat/gently-drained road edge shoulder shelf (~1.02m wide)
      const shelfX = p.x + p.rx * side * ROAD_EDGE_SHELF_OUTER;
      const shelfZ = p.z + p.rz * side * ROAD_EDGE_SHELF_OUTER;
      const shelfBankContinuation =
        p.bankAngle !== 0
          ? -side * (ROAD_EDGE_SHELF_OUTER - ROAD_HALF_WIDTH) * tanBank * 0.35
          : 0;
      const shelfY = roadY + shelfBankContinuation - 0.042;

      // Outer embankment foot tucked cleanly into surrounding terrain at ROAD_EMBANKMENT_OUTER
      const footX = p.x + p.rx * side * ROAD_EMBANKMENT_OUTER;
      const footZ = p.z + p.rz * side * ROAD_EMBANKMENT_OUTER;
      const footY = Math.min(shelfY - 0.08, sampleTerrainMeshY(footX, footZ) - 0.055);

      const uEdge = side < 0 ? 0.0 : 1.0;
      const uShelf = side < 0 ? 0.012 : 0.988;
      const uFoot = side < 0 ? 0.004 : 0.996;

      // Gentle upward-facing shelf normal + outward-sloped outer embankment normal
      const shelfNx = p.rx * side * 0.042;
      const shelfNy = Math.max(0.2, ROAD_EDGE_SHELF_OUTER - ROAD_HALF_WIDTH);
      const shelfNz = p.rz * side * 0.042;
      const shelfNLen = Math.hypot(shelfNx, shelfNy, shelfNz) || 1;

      const drop = Math.max(0.08, shelfY - footY);
      const run = Math.max(0.2, ROAD_EMBANKMENT_OUTER - ROAD_EDGE_SHELF_OUTER);
      const snx = p.rx * side * drop;
      const sny = run;
      const snz = p.rz * side * drop;
      const snLen = Math.hypot(snx, sny, snz) || 1;

      if (side < 0) {
        // Order outward -> inward: foot, shelf, edge (so CCW faces +Y)
        positions.push(footX, footY, footZ, shelfX, shelfY, shelfZ, edgeX, roadY, edgeZ);
        normals.push(
          snx / snLen,
          sny / snLen,
          snz / snLen,
          shelfNx / shelfNLen,
          shelfNy / shelfNLen,
          shelfNz / shelfNLen,
          shelfNx / shelfNLen,
          shelfNy / shelfNLen,
          shelfNz / shelfNLen
        );
        uvs.push(uFoot, v, uShelf, v, uEdge, v);
      } else {
        // Order inward -> outward: edge, shelf, foot (so CCW faces +Y)
        positions.push(edgeX, roadY, edgeZ, shelfX, shelfY, shelfZ, footX, footY, footZ);
        normals.push(
          shelfNx / shelfNLen,
          shelfNy / shelfNLen,
          shelfNz / shelfNLen,
          shelfNx / shelfNLen,
          shelfNy / shelfNLen,
          shelfNz / shelfNLen,
          snx / snLen,
          sny / snLen,
          snz / snLen
        );
        uvs.push(uEdge, v, uShelf, v, uFoot, v);
      }
      for (let rep = 0; rep < 3; rep++) {
        roadAgings.push(
          p.roadAging.crackIntensity,
          p.roadAging.edgeMoss,
          p.roadAging.markingFade,
          p.roadAging.surfaceAge
        );
      }
    }
  }

  // Group triangles per longitudinal segment `i` (24 paved + 12 left shoulder/skirt + 12 right shoulder/skirt = 48 indices/segment)
  // so Switchbacks ('procedural') can dynamically cull all road & skirt segments behind the rider via setDrawRange!
  for (let i = 0; i < segCount; i++) {
    const rowA = i * roadCols;
    const rowB = (i + 1) * roadCols;
    for (let j = 0; j < roadCols - 1; j++) {
      const a = rowA + j;
      const b = rowA + j + 1;
      const c = rowB + j;
      const d = rowB + j + 1;
      // Counter-clockwise from above (+Y normal)
      indices.push(a, b, c, b, d, c);
    }
    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const sRowA = skirtBases[sideIdx] + i * 3;
      const sRowB = skirtBases[sideIdx] + (i + 1) * 3;
      // Inner shoulder quad (0-1) + outer embankment quad (1-2)
      indices.push(
        sRowA,
        sRowA + 1,
        sRowB,
        sRowA + 1,
        sRowB + 1,
        sRowB,
        sRowA + 1,
        sRowA + 2,
        sRowB + 1,
        sRowA + 2,
        sRowB + 2,
        sRowB + 1
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aRoadAging', new THREE.Float32BufferAttribute(roadAgings, 4));
  geo.setIndex(indices);

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.roadMap,
    bumpMap: textures.roadBump,
    bumpScale: 0.06,
    roughness: 0.84,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, material };
}

/**
 * Computes a vertical-preserving shear Matrix4 for a dry-stone wall segment spanning from
 * (xA, zA) to (xB, zB) over the rendered 3D terrain mesh (`sampleMeshHeight`).
 * Ensures the wall crest follows the terrain slope continuously while the wall base sits
 * strictly below the lowest terrain height across the segment's full length and width.
 */
export function computeTerrainFollowingWallSpanMatrix(
  xA: number,
  zA: number,
  xB: number,
  zB: number,
  wallSegLength: number,
  wallTopLocalY: number,
  wallBaseLocalY: number,
  desiredTopAboveGround: number,
  widthScale: number,
  heightScale: number,
  sampleMeshHeight: (x: number, z: number) => number,
  overlapFactor = 1.05
): { matrix: THREE.Matrix4; yA: number; yB: number; spanLen: number; segYaw: number } {
  const dx = xB - xA;
  const dz = zB - zA;
  const spanLen = Math.hypot(dx, dz) || 1;
  const tx = dx / spanLen;
  const tz = dz / spanLen;
  // Right-handed local +X axis perpendicular to local +Z = (tx, 0, tz) and local +Y = (0, 1, 0)
  const exX = tz;
  const exZ = -tx;
  const segYaw = Math.atan2(tx, tz);

  const halfFootprintW = 0.56 * widthScale;
  const yA = sampleMeshHeight(xA, zA);
  const yB = sampleMeshHeight(xB, zB);

  let maxRequiredDrop = 0;
  const zFracs = [-0.5, -0.25, 0, 0.25, 0.5];
  for (let s = 0; s < zFracs.length; s++) {
    const u = 0.5 + overlapFactor * zFracs[s];
    const sx = xA + dx * u;
    const sz = zA + dz * u;
    const lineY = yA + (yB - yA) * u;
    const yCenter = sampleMeshHeight(sx, sz);
    const yLeft = sampleMeshHeight(sx - exX * halfFootprintW, sz - exZ * halfFootprintW);
    const yRight = sampleMeshHeight(sx + exX * halfFootprintW, sz + exZ * halfFootprintW);
    const minGroundY = Math.min(yCenter, yLeft, yRight);
    const drop = lineY - minGroundY;
    if (drop > maxRequiredDrop) {
      maxRequiredDrop = drop;
    }
  }

  const reqDepth = maxRequiredDrop + 0.18;
  const Sy = Math.max(
    heightScale,
    (desiredTopAboveGround + reqDepth) / Math.max(0.1, wallTopLocalY - wallBaseLocalY)
  );
  const Ty = 0.5 * (yA + yB) + desiredTopAboveGround - Sy * wallTopLocalY;
  const mx = (xA + xB) * 0.5;
  const mz = (zA + zB) * 0.5;

  const matrix = new THREE.Matrix4();
  matrix.set(
    exX * widthScale,
    0,
    (dx * overlapFactor) / wallSegLength,
    mx,
    0,
    Sy,
    ((yB - yA) * overlapFactor) / wallSegLength,
    Ty,
    exZ * widthScale,
    0,
    (dz * overlapFactor) / wallSegLength,
    mz,
    0,
    0,
    0,
    1
  );

  return { matrix, yA, yB, spanLen, segYaw };
}

/**
 * Builds an organically battered, rough-stacked Cotswolds dry-stone wall segment
 * with trapezoidal taper (wide base, rounded shoulder top), multi-course limestone
 * vertex displacement, periodic end-matching (zero seam gaps), and grounded vertex AO.
 */
function buildCotswoldWallSegmentGeometry(
  length: number,
  height: number,
  lenSegs: number,
  hSegs: number
): THREE.BufferGeometry {
  // Build cross-section profile clockwise looking from +Z:
  // bottom-left -> up left battered slope -> rounded crest -> down right battered slope -> bottom-right
  interface ProfilePt {
    x: number;
    y: number;
    v: number; // 0 at base, 1 at top
    nx: number;
    ny: number;
    side: number; // -1 left, 0 crest, +1 right
    uWrap: number;
  }

  const profile: ProfilePt[] = [];
  const baseHalfW = 0.56;
  const topHalfW = 0.34;
  const baseY = -0.22; // Embedded into verge so wall never floats on slopes

  const halfWAt = (t: number) =>
    baseHalfW * (1 - t * (1 - topHalfW / baseHalfW)) + Math.sin(t * Math.PI) * 0.055;

  // Left battered face (bottom -> top)
  for (let i = 0; i <= hSegs; i++) {
    const t = i / hSegs;
    profile.push({
      x: -halfWAt(t),
      y: baseY + t * (height - baseY),
      v: t,
      nx: -0.96,
      ny: 0.28,
      side: -1,
      uWrap: t * 0.42,
    });
  }
  // Rounded arched shoulder crest (3 points across top)
  const topW = halfWAt(1);
  profile.push(
    { x: -topW * 0.58, y: height + 0.045, v: 1, nx: -0.35, ny: 0.94, side: 0, uWrap: 0.47 },
    { x: 0, y: height + 0.072, v: 1, nx: 0, ny: 1, side: 0, uWrap: 0.5 },
    { x: topW * 0.58, y: height + 0.045, v: 1, nx: 0.35, ny: 0.94, side: 0, uWrap: 0.53 }
  );
  // Right battered face (top -> bottom)
  for (let i = hSegs; i >= 0; i--) {
    const t = i / hSegs;
    profile.push({
      x: halfWAt(t),
      y: baseY + t * (height - baseY),
      v: t,
      nx: 0.96,
      ny: 0.28,
      side: 1,
      uWrap: 1.0 - t * 0.42,
    });
  }

  const P = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= lenSegs; r++) {
    const zFrac = r / lenSegs;
    const z = (zFrac - 0.5) * length;
    // Periodic phase ensures r=0 and r=lenSegs match seamlessly across adjacent wall segments
    const theta = zFrac * Math.PI * 2;
    const crestRipple = Math.sin(theta * 2.0 + 0.4) * 0.028 + Math.cos(theta * 3.0) * 0.016;

    for (let j = 0; j < P; j++) {
      const pt = profile[j];
      const courseIdx = Math.floor(pt.v * 6.5);
      const courseWave = Math.sin(pt.v * Math.PI * 7.0 + Math.cos(theta * 2.0 + pt.side * 1.1) * 0.55);
      const stoneBulge =
        Math.sin(theta * 3.0 + courseIdx * 2.1 + pt.side * 1.7) * 0.044 +
        Math.cos(theta * 5.0 - pt.v * 8.5 + pt.side * 0.8) * 0.024;

      const baseDamp = Math.min(1, pt.v * 2.8);
      const disp = (courseWave * 0.022 + stoneBulge) * baseDamp;

      const vx = pt.x + pt.nx * disp;
      const vy = pt.y + pt.ny * disp * 0.45 + crestRipple * pt.v;

      positions.push(vx, vy, z);
      uvs.push(zFrac * 1.85, pt.v * 0.92 + (pt.side === 0 ? 0.08 : 0));

      // Grounded mossy base AO + subtle sunlight variation across protruding limestone blocks
      const baseAO = 0.72 + Math.min(1, pt.v * 2.4) * 0.28;
      const stoneShade = Math.max(0.82, Math.min(1.12, 0.96 + disp * 2.1));
      const mossMix = pt.v < 0.22 ? (1 - pt.v / 0.22) * 0.22 : 0;
      const cr = baseAO * stoneShade * (1 - mossMix * 0.28);
      const cg = baseAO * stoneShade * (1 + mossMix * 0.04);
      const cb = baseAO * stoneShade * (1 - mossMix * 0.36);
      colors.push(cr, cg, cb);
    }
  }

  // Side & crest quad strips (guaranteed outward normals: (c - a) x (b - a) = T_z x T_p)
  for (let r = 0; r < lenSegs; r++) {
    const rowA = r * P;
    const rowB = (r + 1) * P;
    for (let j = 0; j < P - 1; j++) {
      const a = rowA + j;
      const b = rowA + j + 1;
      const c = rowB + j;
      const d = rowB + j + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Solid closed end caps at -Z and +Z with guaranteed outward CCW normals & stone masonry UVs
  // Profile runs clockwise in XY (-X base -> top crest -> +X base), so:
  //   -Z cap (ringOffset = 0, facing -Z) needs (center, j, j+1)
  //   +Z cap (ringOffset = lenSegs * P, facing +Z) needs (center, j+1, j)
  const addEndCap = (ringOffset: number, outwardPositiveZ: boolean) => {
    const baseIdx = positions.length / 3;
    const cz = positions[ringOffset * 3 + 2];
    const centerY = (baseY + height) * 0.5;
    positions.push(0, centerY, cz);
    uvs.push(0.5, 0.5);
    colors.push(0.86, 0.85, 0.82);

    for (let j = 0; j < P; j++) {
      const src = (ringOffset + j) * 3;
      const px = positions[src];
      const py = positions[src + 1];
      const pz = positions[src + 2];
      positions.push(px, py, pz);
      uvs.push(
        0.5 + (px / (baseHalfW * 2)) * 0.9,
        THREE.MathUtils.clamp((py - baseY) / (height - baseY), 0, 1)
      );
      colors.push(colors[src] * 0.94, colors[src + 1] * 0.94, colors[src + 2] * 0.94);
    }
    for (let j = 0; j < P; j++) {
      const nextJ = (j + 1) % P;
      if (outwardPositiveZ) {
        indices.push(baseIdx, baseIdx + 1 + nextJ, baseIdx + 1 + j);
      } else {
        indices.push(baseIdx, baseIdx + 1 + j, baseIdx + 1 + nextJ);
      }
    }
  };
  addEndCap(0, false);
  addEndCap(lenSegs * P, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an iconic Cotswolds upright "cock-and-hen" rough-hewn limestone coping slab
 * with beveled rounded edges, tapered crest, and subtle chipped stone asymmetry.
 * Uses a streamlined 2x2x1 subdivision (36 triangles vs 160) so ~2,600 instanced slabs
 * cut over 320,000 redundant vertices while preserving the exact domed rough-hewn silhouette.
 */
function buildCopingStoneGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(0.60, 0.29, 0.21, 2, 2, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / 0.30;
    const ny = (y + 0.145) / 0.29; // 0 at base, 1 at top
    const nz = z / 0.105;

    // Smoothly taper top & round corners like hand-dressed weathered limestone
    const topTaper = 1.0 - ny * 0.22;
    const edgeRound = 1.0 - 0.16 * (nx * nx * nz * nz + (ny > 0.6 ? (ny - 0.6) * 0.9 : 0));
    const chipNoise =
      Math.sin(nx * 3.1 + ny * 4.3) * 0.014 + Math.cos(nz * 2.7 - nx * 2.4) * 0.011;

    x = x * topTaper * edgeRound + chipNoise;
    z = z * (1.0 - ny * 0.18) * edgeRound + chipNoise * 0.6;
    // Slight dome arch across the top ridge
    if (ny > 0.5) {
      y += (1 - nx * nx) * 0.032 * (ny - 0.5) * 2;
    }

    pos.setXYZ(i, x, y + 0.11, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function freezeStaticObjectHierarchy(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse((child) => {
    child.matrixAutoUpdate = false;
  });
}

/**
 * Composite Wooden 5-Bar Farm Gate flanked by stacked stone piers.
 * On Medium/High graphics, uses organically stacked tapered Cotswold limestone drum courses
 * instead of flat rectangular pier boxes.
 */
function createWoodenFarmGate(
  stoneMat: THREE.MeshStandardMaterial,
  copingMat: THREE.MeshStandardMaterial,
  woodMat: THREE.MeshStandardMaterial,
  ironMat: THREE.MeshStandardMaterial,
  sculpted: boolean,
  castShadows: boolean,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const g = new THREE.Group();

  if (sculpted) {
    // Organic stacked limestone gate piers (5 weathered irregular courses + domed cap)
    const courseGeo = new THREE.CylinderGeometry(0.46, 0.52, 0.34, 10, 2);
    const cPos = courseGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i++) {
      const x = cPos.getX(i);
      const y = cPos.getY(i);
      const z = cPos.getZ(i);
      const ang = Math.atan2(z, x);
      const lump = 1.0 + 0.09 * Math.sin(ang * 3 + y * 5) + 0.05 * Math.cos(ang * 5);
      cPos.setXYZ(i, x * lump, y, z * lump);
    }
    courseGeo.computeVertexNormals();

    const capGeo = new THREE.SphereGeometry(0.49, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.58);
    capGeo.scale(1.06, 0.62, 1.02);
    disposables.push(courseGeo, capGeo);

    for (const side of [-2.45, 2.45]) {
      for (let tier = 0; tier < 5; tier++) {
        const taper = 1.06 - tier * 0.055;
        const course = new THREE.Mesh(courseGeo, stoneMat);
        course.position.set(
          side + Math.sin(tier * 2.3 + side) * 0.025,
          0.14 + tier * 0.31,
          Math.cos(tier * 1.9) * 0.025
        );
        course.scale.set(taper, 1.02, taper * 0.96);
        course.rotation.y = tier * 0.72 + (side > 0 ? 0.5 : 0);
        course.castShadow = castShadows;
        course.receiveShadow = true;
        g.add(course);
      }
      const cap = new THREE.Mesh(capGeo, copingMat);
      cap.position.set(side, 1.56, 0);
      cap.castShadow = castShadows;
      cap.receiveShadow = true;
      g.add(cap);
    }
  } else {
    // Low preset lightweight piers
    const pierGeo = new THREE.BoxGeometry(0.9, 1.65, 0.9);
    const capGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.28, 7);
    disposables.push(pierGeo, capGeo);

    for (const side of [-2.45, 2.45]) {
      const pier = new THREE.Mesh(pierGeo, stoneMat);
      pier.position.set(side, 0.825, 0);
      pier.castShadow = castShadows;
      pier.receiveShadow = castShadows;
      g.add(pier);

      const cap = new THREE.Mesh(capGeo, stoneMat);
      cap.position.set(side, 1.74, 0);
      cap.castShadow = castShadows;
      g.add(cap);
    }
  }

  // Vertical gate stiles
  const stileGeo = new THREE.BoxGeometry(0.14, 1.38, 0.12);
  const railGeo = new THREE.BoxGeometry(3.85, 0.11, 0.07);
  const diagGeo = new THREE.BoxGeometry(3.95, 0.09, 0.06);
  const hingeGeo = new THREE.BoxGeometry(0.55, 0.07, 0.09);
  disposables.push(stileGeo, railGeo, diagGeo, hingeGeo);

  for (const sx of [-1.88, 1.88]) {
    const stile = new THREE.Mesh(stileGeo, woodMat);
    stile.position.set(sx, 0.78, 0);
    stile.castShadow = castShadows;
    g.add(stile);
  }

  // 5 horizontal rails
  const railHeights = [0.28, 0.52, 0.76, 1.0, 1.28];
  for (const ry of railHeights) {
    const rail = new THREE.Mesh(railGeo, woodMat);
    rail.position.set(0, ry, 0);
    rail.castShadow = castShadows;
    g.add(rail);
  }

  // Classic diagonal cross-brace
  const diag = new THREE.Mesh(diagGeo, woodMat);
  diag.position.set(0, 0.78, 0.04);
  diag.rotation.z = 0.25;
  diag.castShadow = castShadows;
  g.add(diag);

  // Weathered iron strap hinges
  for (const hy of [0.32, 1.18]) {
    const hinge = new THREE.Mesh(hingeGeo, ironMat);
    hinge.position.set(1.62, hy, 0.02);
    g.add(hinge);
  }

  return g;
}

/**
 * Scenic Checkpoint Timber Archway + Roadside Touring Signboard + Warm Dusk/Night Lanterns
 */
function createCheckpointArch(
  label: string,
  woodMat: THREE.MeshStandardMaterial,
  ironMat: THREE.MeshStandardMaterial,
  lanternMat: THREE.MeshStandardMaterial,
  accentHex: string,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const g = new THREE.Group();
  const halfSpan = ROAD_HALF_WIDTH + 1.1;

  const postGeo = new THREE.CylinderGeometry(0.18, 0.23, 5.4, 8);
  const crossBeamGeo = new THREE.BoxGeometry(halfSpan * 2 + 1.2, 0.32, 0.28);
  const braceGeo = new THREE.BoxGeometry(1.5, 0.16, 0.16);
  const lanternGlassGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.34, 6);
  const lanternCapGeo = new THREE.ConeGeometry(0.26, 0.18, 6);
  disposables.push(postGeo, crossBeamGeo, braceGeo, lanternGlassGeo, lanternCapGeo);

  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.set(side * halfSpan, 2.7, 0);
    post.castShadow = true;
    post.receiveShadow = true;
    g.add(post);

    const brace = new THREE.Mesh(braceGeo, woodMat);
    brace.position.set(side * (halfSpan - 0.55), 4.65, 0);
    brace.rotation.z = side * 0.78;
    g.add(brace);

    // Hanging rustic lantern
    const lantern = new THREE.Mesh(lanternGlassGeo, lanternMat);
    lantern.position.set(side * (halfSpan - 0.85), 4.15, 0);
    g.add(lantern);

    const cap = new THREE.Mesh(lanternCapGeo, ironMat);
    cap.position.set(side * (halfSpan - 0.85), 4.4, 0);
    g.add(cap);
  }

  const beam = new THREE.Mesh(crossBeamGeo, woodMat);
  beam.position.set(0, 5.25, 0);
  beam.castShadow = true;
  g.add(beam);

  // Stylized painted signboard centered on arch + roadside marker
  const signTex = createSignboardTexture(label, accentHex);
  const signMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: signTex,
    roughness: 0.55,
    metalness: 0.04,
  });
  const signGeo = new THREE.BoxGeometry(4.2, 1.32, 0.14);
  disposables.push(signTex, signMat, signGeo);

  const sign = new THREE.Mesh(signGeo, signMat);
  sign.position.set(0, 5.25, 0.18);
  g.add(sign);

  // Back face of sign too
  const signBack = new THREE.Mesh(signGeo, signMat);
  signBack.position.set(0, 5.25, -0.18);
  signBack.rotation.y = Math.PI;
  g.add(signBack);

  return g;
}

export function createWorldFloraSystem(
  track: TrackData,
  textures: ProceduralTextureSet,
  graphics: GraphicsConfig = getGraphicsConfig(DEFAULT_GRAPHICS_QUALITY)
): WorldFloraSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const windUniforms: WindShaderUniforms = {
    uWindTime: { value: 0 },
    uWindStrength: { value: 0.25 },
    uWindDir: { value: new THREE.Vector2(0.86, 0.51) },
    uWindGust: { value: 1.0 },
  };
  const isSculpted = graphics.wallDetail === 'sculpted';
  const bumpMul = graphics.bumpScaleMultiplier;

  // Organize scene layers into toggleable sub-groups for live performance isolation
  const terrainLayerGroup = new THREE.Group();
  const roadDetailsGroup = new THREE.Group();
  const treesAndBushesGroup = new THREE.Group();
  const grassAndFlowersGroup = new THREE.Group();
  group.add(terrainLayerGroup, roadDetailsGroup, treesAndBushesGroup, grassAndFlowersGroup);

  // 1. Terrain & Raised Tarmac Road with Sloped Embankment Skirt
  const { mesh: terrainMesh, cliffDressing, sampleMeshHeight } = buildTerrainMesh(
    track,
    textures,
    graphics,
    windUniforms
  );
  terrainLayerGroup.add(terrainMesh);
  disposables.push(terrainMesh.geometry, terrainMesh.material as THREE.Material);
  if (cliffDressing) {
    terrainLayerGroup.add(cliffDressing);
    disposables.push(cliffDressing.geometry, cliffDressing.material as THREE.Material);
  }

  const { mesh: roadMesh, material: roadMaterial } = buildRoadMesh(
    track,
    textures,
    sampleMeshHeight
  );
  roadMesh.receiveShadow = graphics.shadowsEnabled;
  roadMaterial.bumpScale = 0.06 * bumpMul;
  const roadWearIntensity =
    graphics.quality === 'low' ? 0.76 : graphics.quality === 'medium' ? 0.92 : 1.0;
  const roadAgingIntensity =
    graphics.quality === 'low' ? 0.85 : graphics.quality === 'medium' ? 0.95 : 1.0;
  const roadPuddleUniforms = createRoadPuddleShaderUniforms(
    textures.roadWearMap,
    roadWearIntensity,
    textures.roadAgingMap,
    roadAgingIntensity
  );
  const isWinterRoute = track.routeId === 'winter';
  let puddleState = createInitialPuddleSimulationState();
  attachRoadWetnessAndPuddleShader(roadMaterial, roadPuddleUniforms, isWinterRoute);
  attachDistanceTextureLod(roadMaterial, graphics.quality, 'road');
  group.add(roadMesh);
  disposables.push(roadMesh.geometry, roadMaterial);

  // 1a-verge. Multi-texture irregular dirt-to-grass verge blend ribbon draped along the road embankment
  const roadVergeBlend = createRoadVergeBlendSystem(
    track,
    textures,
    graphics.shadowsEnabled,
    sampleMeshHeight
  );
  roadDetailsGroup.add(roadVergeBlend.mesh);
  disposables.push(roadVergeBlend);

  // 1a. Regular-interval Reflective Cat-Eye Road Studs (2 static InstancedMesh draw calls)
  const catEyeStuds = createCatEyeStudsSystem(track, graphics.shadowsEnabled);
  roadDetailsGroup.add(catEyeStuds.group);
  disposables.push(catEyeStuds);

  // 1b. Dynamic Road Surface Puddles (appear when weather is set to 'rain' / 'storm' with wet-asphalt & water reflections)
  const {
    mesh: roadPuddlesMesh,
    material: roadPuddleMat,
    geometry: roadPuddleGeo,
  } = buildRoadPuddlesMesh(track, textures.puddleMap, roadPuddleUniforms);
  roadDetailsGroup.add(roadPuddlesMesh);
  disposables.push(roadPuddleGeo, roadPuddleMat);

  // Shared materials (tinted cleanly to match active biome geology)
  const biomePalette = track.biome.palette;
  const biomeWaterLevel = track.biome.waterBody ? track.biome.waterBody.waterLevelY + 0.9 : -999;
  const stoneTintColor = new THREE.Color(biomePalette.stoneWallTint);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: stoneTintColor,
    map: textures.stoneMap,
    bumpMap: textures.stoneBump,
    bumpScale: 0.24 * bumpMul,
    vertexColors: isSculpted,
    roughness: 0.92,
    metalness: 0.02,
  });
  const pierStoneMat = new THREE.MeshStandardMaterial({
    color: stoneTintColor,
    map: textures.stoneMap,
    bumpMap: textures.stoneBump,
    bumpScale: 0.22 * bumpMul,
    roughness: 0.92,
    metalness: 0.02,
  });
  const copingStoneMat = new THREE.MeshStandardMaterial({
    color: stoneTintColor,
    map: textures.copingStoneMap,
    bumpMap: textures.copingStoneBump,
    bumpScale: 0.19 * bumpMul,
    roughness: 0.93,
    metalness: 0.02,
  });
  const mossCapMat = new THREE.MeshStandardMaterial({
    color: isWinterRoute ? 0xf2f7fc : 0x6ba638,
    roughness: isWinterRoute ? 0.86 : 0.94,
    metalness: 0.0,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.woodMap,
    bumpMap: textures.woodBump,
    bumpScale: 0.12 * bumpMul,
    roughness: 0.82,
    metalness: 0.03,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x353b3e,
    roughness: 0.45,
    metalness: 0.72,
  });
  const haySideMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.haySideMap,
    bumpMap: textures.haySideBump,
    bumpScale: 0.24 * bumpMul,
    roughness: 0.94,
    metalness: 0.0,
  });
  const hayEndMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.hayEndMap,
    bumpMap: textures.hayEndBump,
    bumpScale: 0.28 * bumpMul,
    roughness: 0.94,
    metalness: 0.0,
  });
  attachDistanceTextureLod(stoneMat, graphics.quality, 'prop');
  attachDistanceTextureLod(pierStoneMat, graphics.quality, 'prop');
  attachDistanceTextureLod(copingStoneMat, graphics.quality, 'prop');
  attachDistanceTextureLod(woodMat, graphics.quality, 'prop');
  attachDistanceTextureLod(haySideMat, graphics.quality, 'prop');
  attachDistanceTextureLod(hayEndMat, graphics.quality, 'prop');

  const lanternMaterials: THREE.MeshStandardMaterial[] = [];
  disposables.push(
    stoneMat,
    pierStoneMat,
    copingStoneMat,
    mossCapMat,
    woodMat,
    ironMat,
    haySideMat,
    hayEndMat
  );

  // 2. Dry-Stone Walls (Sculpted Cotswolds Battered Walls + Upright Coping Stones on Medium/High,
  //    lightweight BoxGeometry on Low) & Wooden 5-Bar Farm Gates
  const wallSegLength = 4.38;
  const wallBodyHeight = 1.08;
  const wallSegGeo = isSculpted
    ? buildCotswoldWallSegmentGeometry(
        wallSegLength,
        wallBodyHeight,
        graphics.quality === 'high' ? 8 : 6,
        graphics.quality === 'high' ? 5 : 4
      )
    : new THREE.BoxGeometry(0.86, 1.24, 4.35);
  disposables.push(wallSegGeo);

  // Narrow cliffside guard barrier geometries (galvanized steel stanchions + double guardrail beam + reflectors)
  // Used automatically wherever the roadside terrain drops away too steeply laterally for a full dry-stone wall.
  const barrierRailLength = wallSegLength;
  const buildNarrowBarrierRailGeometry = (length: number): THREE.BufferGeometry => {
    const upperBeam = new THREE.BoxGeometry(0.14, 0.17, length).toNonIndexed();
    upperBeam.translate(0, 0.79, 0);
    const lowerBeam = new THREE.BoxGeometry(0.11, 0.12, length).toNonIndexed();
    lowerBeam.translate(0, 0.45, 0);
    const topCap = new THREE.BoxGeometry(0.16, 0.04, length).toNonIndexed();
    topCap.translate(0, 0.89, 0);
    const merged = mergeGeometries([upperBeam, lowerBeam, topCap], false)!;
    upperBeam.dispose();
    lowerBeam.dispose();
    topCap.dispose();
    merged.computeVertexNormals();
    return merged;
  };

  const barrierRailGeo = buildNarrowBarrierRailGeometry(barrierRailLength);
  // Deeply anchored stanchion post (extends 1.45m below road-edge datum so posts never float over cliff drops)
  const barrierPostGeo = new THREE.BoxGeometry(0.11, 2.38, 0.10);
  barrierPostGeo.translate(0, -0.26, 0); // spans y = -1.45 .. +0.93
  const barrierReflectorGeo = new THREE.BoxGeometry(0.128, 0.11, 0.116);
  barrierReflectorGeo.translate(0, 0.79, 0);

  const barrierSteelMat = new THREE.MeshStandardMaterial({
    color: 0x869098,
    roughness: 0.48,
    metalness: 0.62,
  });
  const barrierPostMat = new THREE.MeshStandardMaterial({
    color: 0x454d54,
    roughness: 0.56,
    metalness: 0.58,
  });
  const barrierReflectorMat = new THREE.MeshStandardMaterial({
    color: 0xffd25a,
    emissive: new THREE.Color(0xffaa28),
    emissiveIntensity: 0.22,
    roughness: 0.28,
    metalness: 0.1,
  });
  disposables.push(
    barrierRailGeo,
    barrierPostGeo,
    barrierReflectorGeo,
    barrierSteelMat,
    barrierPostMat,
    barrierReflectorMat
  );

  const wallTransforms: THREE.Matrix4[] = [];
  const wallTints: THREE.Color[] = [];
  const copingTransforms: THREE.Matrix4[] = [];
  const copingTints: THREE.Color[] = [];
  const mossTransforms: THREE.Matrix4[] = [];
  const barrierRailTransforms: THREE.Matrix4[] = [];
  const barrierPostTransforms: THREE.Matrix4[] = [];
  const barrierReflectorTransforms: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const copingDummy = new THREE.Object3D();

  // Evaluate terrain-interaction rules across every route point to decide per-side:
  // standard dry-stone wall, closer road-hugging wall, or narrow cliffside barrier.
  const roadsideEdgeProfile = computeRouteRoadsideEdgeProfile(track, sampleMeshHeight);

  const copingPalette = [
    new THREE.Color('#dfd2b5'), // Sunlit Cotswold honey limestone
    new THREE.Color('#cfc3a7'), // Warm weathered buff
    new THREE.Color('#bab7ac'), // Silvered limestone grey
    new THREE.Color('#e6d9bc'), // Pale cream oolite
    new THREE.Color('#a8ae92'), // Moss-dusted weathered slab
  ];
  const wallPalette = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#f7f1e3'),
    new THREE.Color('#ede8dc'),
    new THREE.Color('#f2ebda'),
  ];

  const isProceduralRoute = track.routeId === 'procedural';
  const fovCullTargets: Array<{
    obj: THREE.Object3D;
    x: number;
    z: number;
    radius: number;
  }> = [];

  const registerFovCullTarget = (
    obj: THREE.Object3D,
    x: number,
    z: number,
    radius: number
  ) => {
    if (isProceduralRoute) {
      fovCullTargets.push({ obj, x, z, radius });
    }
  };

  const placeWallSegment = (
    wx: number,
    wz: number,
    yaw: number,
    tx: number,
    tz: number,
    seedIdx: number,
    sideSalt: number
  ) => {
    const wy = track.groundHeightAt(wx, wz);
    const heightScale = 0.93 + hash2D(seedIdx, sideSalt) * 0.14;
    if (isSculpted) {
      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(0, yaw, (hash2D(seedIdx, sideSalt + 5) - 0.5) * 0.04);
      dummy.scale.set(
        0.96 + hash2D(seedIdx, sideSalt + 7) * 0.1,
        heightScale,
        1.05
      );
      dummy.updateMatrix();
      wallTransforms.push(dummy.matrix.clone());
      wallTints.push(wallPalette[Math.floor(hash2D(seedIdx, sideSalt + 11) * wallPalette.length)]);

      // Row of iconic upright/angled Cotswold "cock-and-hen" coping stones along wall crest
      const stonesPerSeg = graphics.copingStonesPerSegment;
      const topBaseY = wy + wallBodyHeight * heightScale + 0.02;
      for (let c = 0; c < stonesPerSeg; c++) {
        const frac = (c + 0.5) / stonesPerSeg - 0.5; // -0.5..+0.5 along segment
        const along = frac * (wallSegLength * 0.98) + (hash2D(seedIdx * 19 + c, sideSalt + 31) - 0.5) * 0.08;
        const cx = wx + tx * along;
        const cz = wz + tz * along;
        const cy = track.groundHeightAt(cx, cz) + wallBodyHeight * heightScale + 0.015;

        // Angled domino-like Cotswold coping pitch + subtle organic irregularity
        const cant = 0.16 + hash2D(seedIdx * 23 + c, sideSalt + 37) * 0.16;
        const wobbleZ = (hash2D(seedIdx * 29 + c, sideSalt + 41) - 0.5) * 0.12;
        const yawJitter = (hash2D(seedIdx * 31 + c, sideSalt + 43) - 0.5) * 0.14;
        copingDummy.position.set(cx, (cy + topBaseY) * 0.5, cz);
        copingDummy.rotation.set(cant, yaw + yawJitter, wobbleZ);
        copingDummy.scale.set(
          0.92 + hash2D(seedIdx * 37 + c, sideSalt + 47) * 0.2,
          0.78 + hash2D(seedIdx * 41 + c, sideSalt + 53) * 0.44,
          0.86 + hash2D(seedIdx * 43 + c, sideSalt + 59) * 0.34
        );
        copingDummy.updateMatrix();
        copingTransforms.push(copingDummy.matrix.clone());
        copingTints.push(
          copingPalette[Math.floor(hash2D(seedIdx * 47 + c, sideSalt + 61) * copingPalette.length)]
        );
      }
    } else {
      // Low preset: simple flat box wall + green moss strip
      dummy.position.set(wx, wy + 0.56, wz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, heightScale, 1.08);
      dummy.updateMatrix();
      wallTransforms.push(dummy.matrix.clone());

      if (hash2D(seedIdx, sideSalt + 17) > 0.36) {
        dummy.position.set(wx, wy + 1.22, wz);
        dummy.scale.set(1, 1, 1.04);
        dummy.updateMatrix();
        mossTransforms.push(dummy.matrix.clone());
      }
    }
  };

  const _copingEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  /**
   * Places a terrain-conforming dry-stone wall span from (xA, zA) to (xB, zB) using a
   * vertical-preserving shear matrix anchored directly to the rendered 3D terrain mesh
   * (`sampleMeshHeight`). Guarantees the wall crest flows continuously along 25% climbs
   * and banked hairpins while the wall base sits strictly below the terrain mesh across
   * its entire length and width with zero gaps underneath.
   */
  const placeTerrainFollowingWallSpan = (
    xA: number,
    zA: number,
    xB: number,
    zB: number,
    stonesCount: number,
    seedIdx: number,
    sideSalt: number
  ) => {
    const dx = xB - xA;
    const dz = zB - zA;
    const spanLen = Math.hypot(dx, dz);
    if (spanLen < 0.05) return;

    const widthScale = isSculpted ? 0.98 + hash2D(seedIdx, sideSalt + 7) * 0.06 : 1.0;
    const heightScale = 0.95 + hash2D(seedIdx, sideSalt) * 0.08;

    if (isSculpted) {
      const { matrix: shearMat, yA, yB, segYaw } = computeTerrainFollowingWallSpanMatrix(
        xA,
        zA,
        xB,
        zB,
        wallSegLength,
        wallBodyHeight,
        -0.22,
        wallBodyHeight * heightScale,
        widthScale,
        heightScale,
        sampleMeshHeight,
        1.05
      );
      wallTransforms.push(shearMat);
      wallTints.push(
        wallPalette[Math.floor(hash2D(seedIdx, sideSalt + 11) * wallPalette.length)]
      );

      // Place upright "cock-and-hen" coping stones pitching smoothly along the sloped wall crest
      const slopePitch = Math.atan2(yB - yA, spanLen);
      for (let c = 0; c < stonesCount; c++) {
        const u = (c + 0.5) / Math.max(1, stonesCount);
        const jitterAlong = (hash2D(seedIdx * 19 + c, sideSalt + 31) - 0.5) * 0.05;
        const uClamped = THREE.MathUtils.clamp(u + jitterAlong / Math.max(0.5, spanLen), 0.03, 0.97);
        const cx = xA + dx * uClamped;
        const cz = zA + dz * uClamped;
        const crestLineY = yA + (yB - yA) * uClamped + wallBodyHeight * heightScale + 0.015;
        const terrainCrestY =
          sampleMeshHeight(cx, cz) + wallBodyHeight * heightScale + 0.015;
        const cy = (crestLineY + terrainCrestY) * 0.5;

        const cant = 0.16 + hash2D(seedIdx * 23 + c, sideSalt + 37) * 0.16;
        const wobbleZ = (hash2D(seedIdx * 29 + c, sideSalt + 41) - 0.5) * 0.1;
        const yawJitter = (hash2D(seedIdx * 31 + c, sideSalt + 43) - 0.5) * 0.12;
        copingDummy.position.set(cx, cy, cz);
        _copingEuler.set(cant - slopePitch, segYaw + yawJitter, wobbleZ, 'YXZ');
        copingDummy.quaternion.setFromEuler(_copingEuler);
        copingDummy.scale.set(
          0.92 + hash2D(seedIdx * 37 + c, sideSalt + 47) * 0.2,
          0.78 + hash2D(seedIdx * 41 + c, sideSalt + 53) * 0.44,
          0.86 + hash2D(seedIdx * 43 + c, sideSalt + 59) * 0.34
        );
        copingDummy.updateMatrix();
        copingTransforms.push(copingDummy.matrix.clone());
        copingTints.push(
          copingPalette[Math.floor(hash2D(seedIdx * 47 + c, sideSalt + 61) * copingPalette.length)]
        );
      }
    } else {
      // Low preset: sheared box wall + moss strip following the terrain slope
      const desiredTopAboveGround = 1.18 * heightScale;
      const { matrix: shearMat, yA, yB } = computeTerrainFollowingWallSpanMatrix(
        xA,
        zA,
        xB,
        zB,
        4.35,
        0.62,
        -0.62,
        desiredTopAboveGround,
        1.0,
        heightScale,
        sampleMeshHeight,
        1.05
      );
      wallTransforms.push(shearMat);

      if (hash2D(seedIdx, sideSalt + 17) > 0.36) {
        const tx = dx / spanLen;
        const tz = dz / spanLen;
        const exX = tz;
        const exZ = -tx;
        const mx = (xA + xB) * 0.5;
        const mz = (zA + zB) * 0.5;
        const mossMat = new THREE.Matrix4();
        mossMat.set(
          exX,
          0,
          (dx * 1.03) / 4.38,
          mx,
          0,
          1,
          ((yB - yA) * 1.03) / 4.38,
          0.5 * (yA + yB) + desiredTopAboveGround + 0.04,
          exZ,
          0,
          (dz * 1.03) / 4.38,
          mz,
          0,
          0,
          0,
          1
        );
        mossTransforms.push(mossMat);
      }
    }
  };

  /**
   * Places a narrow cliffside guard barrier span from (xA, yA, zA) to (xB, yB, zB) anchored
   * directly to the road-edge elevation datum. Uses a vertical-preserving shear matrix for the
   * double guardrail beams and deeply embedded steel stanchion posts so the barrier stays level
   * with the road even when the mountainside drops vertically right outside the tarmac.
   */
  const placeNarrowBarrierSpan = (
    xA: number,
    yA: number,
    zA: number,
    xB: number,
    yB: number,
    zB: number,
    includeEndPost: boolean
  ) => {
    const dx = xB - xA;
    const dz = zB - zA;
    const spanLen = Math.hypot(dx, dz);
    if (spanLen < 0.05) return;

    const tx = dx / spanLen;
    const tz = dz / spanLen;
    const exX = tz;
    const exZ = -tx;
    const mx = 0.5 * (xA + xB);
    const my = 0.5 * (yA + yB);
    const mz = 0.5 * (zA + zB);
    const overlap = 1.04;
    const invLen = overlap / barrierRailLength;

    const railMat = new THREE.Matrix4();
    railMat.set(
      exX,
      0,
      dx * invLen,
      mx,
      0,
      1,
      (yB - yA) * invLen,
      my,
      exZ,
      0,
      dz * invLen,
      mz,
      0,
      0,
      0,
      1
    );
    barrierRailTransforms.push(railMat);

    const segYaw = Math.atan2(dx, dz);
    dummy.position.set(xA, yA, zA);
    dummy.rotation.set(0, segYaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    const postMatA = dummy.matrix.clone();
    barrierPostTransforms.push(postMatA);
    barrierReflectorTransforms.push(postMatA);

    if (includeEndPost) {
      dummy.position.set(xB, yB, zB);
      dummy.rotation.set(0, segYaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const postMatB = dummy.matrix.clone();
      barrierPostTransforms.push(postMatB);
      barrierReflectorTransforms.push(postMatB);
    }
  };

  for (let i = 0; i < track.points.length; i++) {
    const p = track.points[i];
    const yaw = Math.atan2(p.tx, p.tz);
    const nextIdx = track.isClosedLoop
      ? (i + 1) % track.points.length
      : Math.min(track.points.length - 1, i + 1);
    const prevIdx = track.isClosedLoop
      ? (i - 1 + track.points.length) % track.points.length
      : Math.max(0, i - 1);

    // Leave clean opening for wooden 5-bar farm gates
    const nextPt = track.points[nextIdx];
    const prevPt = track.points[prevIdx];
    const nearRightGate =
      p.hasFarmGateRight || nextPt.hasFarmGateRight || prevPt.hasFarmGateRight;

    const leftEdge0 = roadsideEdgeProfile.left[i];
    const rightEdge0 = roadsideEdgeProfile.right[i];
    const leftEdge1 = roadsideEdgeProfile.left[nextIdx];
    const rightEdge1 = roadsideEdgeProfile.right[nextIdx];

    if (!isProceduralRoute) {
      if (leftEdge0.mode === 'wall') {
        const wx = p.x - p.rx * leftEdge0.offset;
        const wz = p.z - p.rz * leftEdge0.offset;
        placeWallSegment(wx, wz, yaw, p.tx, p.tz, i, 1);
      } else if (leftEdge0.mode === 'narrow-barrier') {
        const x0 = p.x - p.rx * NARROW_BARRIER_OFFSET;
        const z0 = p.z - p.rz * NARROW_BARRIER_OFFSET;
        const x1 = nextPt.x - nextPt.rx * NARROW_BARRIER_OFFSET;
        const z1 = nextPt.z - nextPt.rz * NARROW_BARRIER_OFFSET;
        placeNarrowBarrierSpan(
          x0,
          leftEdge0.roadEdgeY + ROAD_SURFACE_OFFSET * 0.4,
          z0,
          x1,
          leftEdge1.roadEdgeY + ROAD_SURFACE_OFFSET * 0.4,
          z1,
          leftEdge1.mode !== 'narrow-barrier'
        );
      }

      if (!nearRightGate) {
        if (rightEdge0.mode === 'wall') {
          const wx = p.x + p.rx * rightEdge0.offset;
          const wz = p.z + p.rz * rightEdge0.offset;
          placeWallSegment(wx, wz, yaw, p.tx, p.tz, i, 2);
        } else if (rightEdge0.mode === 'narrow-barrier') {
          const x0 = p.x + p.rx * NARROW_BARRIER_OFFSET;
          const z0 = p.z + p.rz * NARROW_BARRIER_OFFSET;
          const x1 = nextPt.x + nextPt.rx * NARROW_BARRIER_OFFSET;
          const z1 = nextPt.z + nextPt.rz * NARROW_BARRIER_OFFSET;
          placeNarrowBarrierSpan(
            x0,
            rightEdge0.roadEdgeY + ROAD_SURFACE_OFFSET * 0.4,
            z0,
            x1,
            rightEdge1.roadEdgeY + ROAD_SURFACE_OFFSET * 0.4,
            z1,
            rightEdge1.mode !== 'narrow-barrier'
          );
        }
      }
    } else if (i < track.points.length - 1) {
      // On the procedural route: split each span (i -> i+1) into 2 curved sub-segments so both
      // dry-stone walls and narrow cliffside barriers follow tight banked hairpins & 25% climbs seamlessly
      const segChord = Math.hypot(nextPt.x - p.x, nextPt.z - p.z);
      const midCenterX = 0.5 * (p.x + nextPt.x) + 0.125 * segChord * (p.tx - nextPt.tx);
      const midCenterZ = 0.5 * (p.z + nextPt.z) + 0.125 * segChord * (p.tz - nextPt.tz);
      const sumRx = p.rx + nextPt.rx;
      const sumRz = p.rz + nextPt.rz;
      const rLen = Math.hypot(sumRx, sumRz) || 1;
      const midRx = sumRx / rLen;
      const midRz = sumRz / rLen;

      const stonesA = Math.ceil(graphics.copingStonesPerSegment * 0.5);
      const stonesB = Math.floor(graphics.copingStonesPerSegment * 0.5);

      const emitProceduralSide = (
        side: -1 | 1,
        edge0: typeof leftEdge0,
        edge1: typeof leftEdge1,
        sideSalt: number
      ) => {
        if (edge0.mode === 'none' && edge1.mode === 'none') return;

        const yMidRoad = 0.5 * (edge0.roadEdgeY + edge1.roadEdgeY) + ROAD_SURFACE_OFFSET * 0.4;
        const y0Road = edge0.roadEdgeY + ROAD_SURFACE_OFFSET * 0.4;
        const y1Road = edge1.roadEdgeY + ROAD_SURFACE_OFFSET * 0.4;

        if (edge0.mode === 'wall' && edge1.mode === 'wall') {
          const off0 = edge0.offset;
          const off1 = edge1.offset;
          const offMid = 0.5 * (off0 + off1);
          const x0 = p.x + side * p.rx * off0;
          const z0 = p.z + side * p.rz * off0;
          const xMid = midCenterX + side * midRx * offMid;
          const zMid = midCenterZ + side * midRz * offMid;
          const x1 = nextPt.x + side * nextPt.rx * off1;
          const z1 = nextPt.z + side * nextPt.rz * off1;
          placeTerrainFollowingWallSpan(x0, z0, xMid, zMid, stonesA, i * 2, sideSalt);
          placeTerrainFollowingWallSpan(xMid, zMid, x1, z1, stonesB, i * 2 + 1, sideSalt);
          return;
        }

        if (edge0.mode === 'narrow-barrier' && edge1.mode === 'narrow-barrier') {
          const x0 = p.x + side * p.rx * NARROW_BARRIER_OFFSET;
          const z0 = p.z + side * p.rz * NARROW_BARRIER_OFFSET;
          const xMid = midCenterX + side * midRx * NARROW_BARRIER_OFFSET;
          const zMid = midCenterZ + side * midRz * NARROW_BARRIER_OFFSET;
          const x1 = nextPt.x + side * nextPt.rx * NARROW_BARRIER_OFFSET;
          const z1 = nextPt.z + side * nextPt.rz * NARROW_BARRIER_OFFSET;
          const nextAfter =
            i + 2 < track.points.length
              ? (side < 0 ? roadsideEdgeProfile.left[i + 2] : roadsideEdgeProfile.right[i + 2])
              : null;
          placeNarrowBarrierSpan(x0, y0Road, z0, xMid, yMidRoad, zMid, false);
          placeNarrowBarrierSpan(
            xMid,
            yMidRoad,
            zMid,
            x1,
            y1Road,
            z1,
            !nextAfter || nextAfter.mode !== 'narrow-barrier'
          );
          return;
        }

        // Clean transition spans between wall <-> narrow-barrier or start/end of a wall run
        if (edge0.mode === 'wall') {
          const off0 = edge0.offset;
          const x0 = p.x + side * p.rx * off0;
          const z0 = p.z + side * p.rz * off0;
          const xMid = midCenterX + side * midRx * off0;
          const zMid = midCenterZ + side * midRz * off0;
          placeTerrainFollowingWallSpan(x0, z0, xMid, zMid, stonesA, i * 2, sideSalt);
        } else if (edge0.mode === 'narrow-barrier') {
          const x0 = p.x + side * p.rx * NARROW_BARRIER_OFFSET;
          const z0 = p.z + side * p.rz * NARROW_BARRIER_OFFSET;
          const xMid = midCenterX + side * midRx * NARROW_BARRIER_OFFSET;
          const zMid = midCenterZ + side * midRz * NARROW_BARRIER_OFFSET;
          placeNarrowBarrierSpan(x0, y0Road, z0, xMid, yMidRoad, zMid, true);
        }

        if (edge1.mode === 'narrow-barrier') {
          const xMid = midCenterX + side * midRx * NARROW_BARRIER_OFFSET;
          const zMid = midCenterZ + side * midRz * NARROW_BARRIER_OFFSET;
          const x1 = nextPt.x + side * nextPt.rx * NARROW_BARRIER_OFFSET;
          const z1 = nextPt.z + side * nextPt.rz * NARROW_BARRIER_OFFSET;
          placeNarrowBarrierSpan(xMid, yMidRoad, zMid, x1, y1Road, z1, false);
        }
      };

      emitProceduralSide(-1, leftEdge0, leftEdge1, 1);
      if (!nearRightGate) {
        emitProceduralSide(1, rightEdge0, rightEdge1, 2);
      }
    }

    // Place composite Wooden 5-Bar Farm Gate cleanly on flat wall verges (never over sheer cliff barriers)
    if (p.hasFarmGateRight && rightEdge0.mode !== 'narrow-barrier') {
      const gateOffset = rightEdge0.mode === 'wall' ? rightEdge0.offset : WALL_OFFSET;
      const gx = p.x + p.rx * gateOffset;
      const gz = p.z + p.rz * gateOffset;
      const gy = isProceduralRoute
        ? Math.min(
            sampleMeshHeight(gx, gz),
            sampleMeshHeight(gx - p.tx * 1.9, gz - p.tz * 1.9),
            sampleMeshHeight(gx + p.tx * 1.9, gz + p.tz * 1.9)
          )
        : track.groundHeightAt(gx, gz);
      const gate = createWoodenFarmGate(
        pierStoneMat,
        copingStoneMat,
        woodMat,
        ironMat,
        isSculpted,
        graphics.shadowsEnabled,
        disposables
      );
      gate.position.set(gx, gy, gz);
      gate.rotation.y = yaw + Math.PI / 2;
      freezeStaticObjectHierarchy(gate);
      roadDetailsGroup.add(gate);
      registerFovCullTarget(gate, gx, gz, 5.5);
    }
  }

  function addSpatialQuadrantInstancedMeshes(
    parentGroup: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    transforms: THREE.Matrix4[],
    tints: THREE.Color[] | null,
    castShadow: boolean,
    receiveShadow: boolean
  ) {
    // On procedural routes, use a 4x4 spatial grid (16 cells) so chunks behind the rider or outside the
    // 85-degree forward FOV cone have tight bounding spheres; keep 2x2 (4 quadrants) on existing routes.
    const gridDim = isProceduralRoute ? 4 : 2;
    const cellCount = gridDim * gridDim;
    const cellBuckets: number[][] = Array.from({ length: cellCount }, () => []);

    for (let i = 0; i < transforms.length; i++) {
      const el = transforms[i].elements;
      const wx = el[12];
      const wz = el[14];
      if (!isProceduralRoute) {
        const qx = wx >= TERRAIN_CENTER_X ? 1 : 0;
        const qz = wz >= TERRAIN_CENTER_Z ? 2 : 0;
        cellBuckets[qx + qz].push(i);
      } else {
        const gx = Math.max(
          0,
          Math.min(gridDim - 1, Math.floor(((wx - (track.bounds.minX - 20)) / Math.max(40, track.bounds.maxX - track.bounds.minX + 40)) * gridDim))
        );
        const gz = Math.max(
          0,
          Math.min(gridDim - 1, Math.floor(((wz - (track.bounds.minZ - 20)) / Math.max(40, track.bounds.maxZ - track.bounds.minZ + 40)) * gridDim))
        );
        cellBuckets[gz * gridDim + gx].push(i);
      }
    }

    for (let q = 0; q < cellCount; q++) {
      const bucket = cellBuckets[q];
      if (bucket.length === 0) continue;
      const inst = new THREE.InstancedMesh(geo, mat, bucket.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = receiveShadow;
      for (let k = 0; k < bucket.length; k++) {
        const idx = bucket[k];
        inst.setMatrixAt(k, transforms[idx]);
        if (tints && tints[idx]) {
          inst.setColorAt(k, tints[idx]);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      parentGroup.add(inst);
      if (inst.boundingSphere) {
        registerFovCullTarget(
          inst,
          inst.boundingSphere.center.x,
          inst.boundingSphere.center.z,
          inst.boundingSphere.radius
        );
      }
    }
  }

  addSpatialQuadrantInstancedMeshes(
    roadDetailsGroup,
    wallSegGeo,
    stoneMat,
    wallTransforms,
    isSculpted ? wallTints : null,
    graphics.shadowsEnabled,
    graphics.shadowsEnabled
  );

  if (isSculpted && copingTransforms.length > 0) {
    const copingGeo = buildCopingStoneGeometry();
    disposables.push(copingGeo);
    // Coping slabs sit directly atop wall segments (which already cast the full wall shadow) —
    // partition into 4 spatial quadrants for frustum culling and skip redundant shadow casters
    addSpatialQuadrantInstancedMeshes(
      roadDetailsGroup,
      copingGeo,
      copingStoneMat,
      copingTransforms,
      copingTints,
      false,
      graphics.shadowsEnabled
    );
  } else if (mossTransforms.length > 0) {
    const mossStripGeo = new THREE.BoxGeometry(0.92, 0.18, 4.38);
    disposables.push(mossStripGeo);
    addSpatialQuadrantInstancedMeshes(
      roadDetailsGroup,
      mossStripGeo,
      mossCapMat,
      mossTransforms,
      null,
      false,
      graphics.shadowsEnabled
    );
  }

  // Instanced narrow cliffside guard barriers (steel stanchions + double rails + amber reflectors)
  if (barrierRailTransforms.length > 0) {
    addSpatialQuadrantInstancedMeshes(
      roadDetailsGroup,
      barrierRailGeo,
      barrierSteelMat,
      barrierRailTransforms,
      null,
      graphics.shadowsEnabled,
      graphics.shadowsEnabled
    );
  }
  if (barrierPostTransforms.length > 0) {
    addSpatialQuadrantInstancedMeshes(
      roadDetailsGroup,
      barrierPostGeo,
      barrierPostMat,
      barrierPostTransforms,
      null,
      graphics.shadowsEnabled,
      graphics.shadowsEnabled
    );
  }
  if (barrierReflectorTransforms.length > 0) {
    addSpatialQuadrantInstancedMeshes(
      roadDetailsGroup,
      barrierReflectorGeo,
      barrierReflectorMat,
      barrierReflectorTransforms,
      null,
      false,
      false
    );
  }

  // 3. Scenic Checkpoint Timber Arches
  const signPalette = ['#2364aa', '#2b7a4b', '#c1492f', '#3b5998', '#2f6f4e', '#b5651d', '#1d6fa5', '#4b5e2e'];
  for (let c = 0; c < track.checkpoints.length; c++) {
    const cp = track.checkpoints[c];
    const lMat = new THREE.MeshStandardMaterial({
      color: 0xffe4a0,
      emissive: new THREE.Color(0xffaa38),
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    lanternMaterials.push(lMat);
    disposables.push(lMat);

    const arch = createCheckpointArch(
      cp.signLabel,
      woodMat,
      ironMat,
      lMat,
      signPalette[c % signPalette.length],
      disposables
    );
    arch.position.set(cp.x, cp.y, cp.z);
    arch.rotation.y = Math.atan2(cp.tx, cp.tz);
    freezeStaticObjectHierarchy(arch);
    roadDetailsGroup.add(arch);
    registerFovCullTarget(arch, cp.x, cp.z, 7.5);
  }

  // 3a. Straight FTP Workout Test Route: Zone & Gradient Section Gantries
  if (track.routeId === 'test' && track.workoutProfile) {
    const sections = track.workoutProfile.sections;
    for (let sIdx = 0; sIdx < sections.length; sIdx++) {
      const sec = sections[sIdx];
      const pt = track.sampleTrackAtS(sec.startDistanceM);
      const zoneColor = WORKOUT_ZONE_COLORS[sec.primaryZoneId] ?? '#2364aa';
      const lMat = new THREE.MeshStandardMaterial({
        color: 0xffe4a0,
        emissive: new THREE.Color(zoneColor),
        emissiveIntensity: 0.35,
        roughness: 0.3,
      });
      lanternMaterials.push(lMat);
      disposables.push(lMat);

      const label = `S${sec.sectionIndex + 1} · ${sec.zoneSummary}`;
      const gantry = createCheckpointArch(
        label,
        woodMat,
        ironMat,
        lMat,
        zoneColor,
        disposables
      );
      gantry.position.set(pt.x, pt.y, pt.z);
      gantry.rotation.y = Math.atan2(pt.tx, pt.tz);
      freezeStaticObjectHierarchy(gantry);
      roadDetailsGroup.add(gantry);
      registerFovCullTarget(gantry, pt.x, pt.z, 8.0);
    }
  }

  // 3b. Procedural Roadside Distance Marker Posts
  // Shared structural elements (plinth, oak shaft, pyramid cap, iron collars, plate backing & amber reflector)
  // are batched into 6 static InstancedMeshes across all 24 posts, eliminating ~264 individual draw calls!
  const markerCount = track.distanceMarkers.length;
  const markerPlinthGeo = new THREE.CylinderGeometry(0.18, 0.25, 0.34, 6);
  markerPlinthGeo.translate(0, 0.11, 0);

  const markerPostGeo = new THREE.BoxGeometry(0.15, 1.86, 0.15);
  markerPostGeo.translate(0, 1.15, 0);

  const markerCapGeo = new THREE.ConeGeometry(0.15, 0.14, 4);
  markerCapGeo.rotateY(Math.PI / 4);
  markerCapGeo.translate(0, 2.15, 0);

  const markerCollarGeo = new THREE.BoxGeometry(0.2, 0.06, 0.2);
  const markerBackingGeo = new THREE.BoxGeometry(0.78, 0.98, 0.052);
  markerBackingGeo.translate(0, 1.48, 0.104);

  const markerFaceGeo = new THREE.PlaneGeometry(0.77, 0.97);
  markerFaceGeo.translate(0, 1.48, 0.133);

  const markerReflectorGeo = new THREE.BoxGeometry(0.24, 0.08, 0.036);
  markerReflectorGeo.translate(0, 0.86, 0.09);

  const markerReflectorMat = new THREE.MeshStandardMaterial({
    color: 0xffc84a,
    emissive: new THREE.Color(0xffa724),
    emissiveIntensity: 0.18,
    roughness: 0.25,
    metalness: 0.15,
  });
  const markerSignFaceMaterials: THREE.MeshStandardMaterial[] = [];
  disposables.push(
    markerPlinthGeo,
    markerPostGeo,
    markerCapGeo,
    markerCollarGeo,
    markerBackingGeo,
    markerFaceGeo,
    markerReflectorGeo,
    markerReflectorMat
  );

  if (markerCount > 0) {
    const plinthInst = new THREE.InstancedMesh(markerPlinthGeo, pierStoneMat, markerCount);
    plinthInst.castShadow = graphics.shadowsEnabled;
    plinthInst.receiveShadow = graphics.shadowsEnabled;

    const shaftInst = new THREE.InstancedMesh(markerPostGeo, woodMat, markerCount);
    shaftInst.castShadow = graphics.shadowsEnabled;
    shaftInst.receiveShadow = graphics.shadowsEnabled;

    const capInst = new THREE.InstancedMesh(markerCapGeo, woodMat, markerCount);
    capInst.castShadow = false;
    capInst.receiveShadow = graphics.shadowsEnabled;

    const collarInst = new THREE.InstancedMesh(markerCollarGeo, ironMat, markerCount * 2);
    collarInst.castShadow = false;
    collarInst.receiveShadow = false;

    const backingInst = new THREE.InstancedMesh(markerBackingGeo, ironMat, markerCount);
    backingInst.castShadow = graphics.shadowsEnabled;
    backingInst.receiveShadow = graphics.shadowsEnabled;

    const reflectorInst = new THREE.InstancedMesh(markerReflectorGeo, markerReflectorMat, markerCount);
    reflectorInst.castShadow = false;
    reflectorInst.receiveShadow = false;

    const postDummy = new THREE.Object3D();
    const collarDummy = new THREE.Object3D();
    const collarLocal = new THREE.Matrix4();

    for (let i = 0; i < markerCount; i++) {
      const m = track.distanceMarkers[i];
      const yaw = Math.atan2(-m.tx, -m.tz) - m.side * 0.2;
      postDummy.position.set(m.x, m.y, m.z);
      postDummy.rotation.set(0, yaw, 0);
      postDummy.scale.set(1, 1, 1);
      postDummy.updateMatrix();

      plinthInst.setMatrixAt(i, postDummy.matrix);
      shaftInst.setMatrixAt(i, postDummy.matrix);
      capInst.setMatrixAt(i, postDummy.matrix);
      backingInst.setMatrixAt(i, postDummy.matrix);
      reflectorInst.setMatrixAt(i, postDummy.matrix);

      // Upper and lower forged iron collars
      collarDummy.position.set(0, 1.76, 0.01);
      collarDummy.rotation.set(0, 0, 0);
      collarDummy.scale.set(1, 1, 1);
      collarDummy.updateMatrix();
      collarLocal.multiplyMatrices(postDummy.matrix, collarDummy.matrix);
      collarInst.setMatrixAt(i * 2, collarLocal);

      collarDummy.position.set(0, 1.18, 0.01);
      collarDummy.updateMatrix();
      collarLocal.multiplyMatrices(postDummy.matrix, collarDummy.matrix);
      collarInst.setMatrixAt(i * 2 + 1, collarLocal);

      // Single front enamel countdown face mesh per milestone
      const accentHex = signPalette[m.checkpointIndex % signPalette.length];
      const signTex = createDistanceMarkerTexture(
        m.remainingMeters,
        m.checkpointLabel,
        accentHex,
        textures.maxAnisotropy
      );
      const faceMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: signTex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: signTex,
        emissiveIntensity: 0.0,
        roughness: 0.36,
        metalness: 0.1,
      });
      markerSignFaceMaterials.push(faceMat);
      disposables.push(signTex, faceMat);

      const faceMesh = new THREE.Mesh(markerFaceGeo, faceMat);
      faceMesh.position.set(m.x, m.y, m.z);
      faceMesh.rotation.y = yaw;
      faceMesh.receiveShadow = graphics.shadowsEnabled;
      faceMesh.updateMatrix();
      faceMesh.matrixAutoUpdate = false;
      roadDetailsGroup.add(faceMesh);
      registerFovCullTarget(faceMesh, m.x, m.z, 2.5);
    }

    for (const inst of [plinthInst, shaftInst, capInst, collarInst, backingInst, reflectorInst]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      roadDetailsGroup.add(inst);
    }
  }

  // 4. Composite Multi-Part Broadleaf Oak & Woodland Trees (scaled by GraphicsQuality!)
  // Storybook low-poly pass: chunkier faceted canopies on every preset
  // (flat-shaded materials below) instead of smooth billowing spheres —
  // matches the inspiration art and cuts canopy triangles roughly in half.
  function makeLeafyCluster(radius: number, ox: number, oy: number, oz: number, seed: number) {
    const segs =
      graphics.quality === 'high'
        ? STORYBOOK_CANOPY_SEGMENTS.high
        : STORYBOOK_CANOPY_SEGMENTS.medium;
    const geo: THREE.BufferGeometry =
      graphics.foliageDetail >= 2
        ? new THREE.SphereGeometry(radius, segs.width, segs.height)
        : new THREE.IcosahedronGeometry(radius, 1);

    const pAttr = geo.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pAttr.count * 3);
    for (let v = 0; v < pAttr.count; v++) {
      const vx = pAttr.getX(v);
      const vy = pAttr.getY(v);
      const vz = pAttr.getZ(v);
      const bump =
        1.0 +
        0.105 * Math.sin(vx * 2.0 + seed) * Math.cos(vz * 2.0 - seed) +
        0.07 * Math.sin(vy * 2.5 + vx * 1.55) +
        0.04 * Math.cos(vz * 3.2 - vy * 2.1 + seed);
      pAttr.setXYZ(v, vx * bump * 1.1 + ox, vy * bump * 0.9 + oy, vz * bump * 1.1 + oz);

      // Soft vertical AO (or bright snow-capped crown on Winter route, even on Low quality)
      const upFrac = THREE.MathUtils.clamp((vy / radius + 1) * 0.5, 0, 1);
      if (isWinterRoute) {
        const snowCap = THREE.MathUtils.smoothstep(upFrac, 0.54, 0.86);
        const baseShade = 0.62 + upFrac * 0.36;
        cols[v * 3] = THREE.MathUtils.lerp(baseShade * 0.9, 2.35, snowCap);
        cols[v * 3 + 1] = THREE.MathUtils.lerp(baseShade, 2.45, snowCap);
        cols[v * 3 + 2] = THREE.MathUtils.lerp(baseShade * 1.04, 2.55, snowCap);
      } else {
        // Vertical AO gradient + deterministic per-vertex jitter so facets
        // read as storybook colour patches rather than a smooth gradient.
        const jitter = foliageVertexJitter(vx, vy, vz, seed);
        const shade = (0.64 + upFrac * 0.42) * jitter;
        cols[v * 3] = shade * (0.93 + upFrac * 0.12);
        cols[v * 3 + 1] = shade;
        cols[v * 3 + 2] = shade * (0.95 - upFrac * 0.08);
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    return geo;
  }

  const trunkSegs = graphics.quality === 'high' ? 12 : graphics.quality === 'medium' ? 10 : 7;
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.62, 4.6, trunkSegs);
  trunkGeo.translate(0, 2.3, 0);
  const canopyMainGeo = makeLeafyCluster(2.68, 0, 5.5, 0, 1.1);
  const canopyCrownGeo = makeLeafyCluster(1.98, 0.55, 7.15, -0.35, 2.7);
  const canopySideGeo = makeLeafyCluster(1.92, -1.45, 5.05, 0.55, 4.3);

  const isHighQuality = graphics.quality === 'high';
  const useBarkTexture = graphics.quality === 'high' || graphics.quality === 'medium';
  const barkMat = useBarkTexture
    ? new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.barkMap,
        bumpMap: textures.barkBump,
        bumpScale: (isHighQuality ? 0.42 : 0.30) * bumpMul,
        roughness: 0.92,
        metalness: 0.0,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x67462d,
        bumpMap: textures.woodBump,
        bumpScale: 0.16 * bumpMul,
        roughness: 0.94,
        metalness: 0.0,
      });
  if (useBarkTexture) {
    attachBarkShading(barkMat, isHighQuality ? 2 : 1, windUniforms);
  } else {
    attachWindSway(barkMat, windUniforms, 0.022, 0.6);
  }
  attachDistanceTextureLod(barkMat, graphics.quality, 'bark');

  const useLeafShading = graphics.foliageShadingLevel >= 1;
  const leafBumpStrength =
    (graphics.foliageShadingLevel === 2 ? 0.16 : 0.12) * bumpMul; // halved: facets, not micro-detail

  const leafMainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: useLeafShading ? textures.leafMap : null,
    bumpMap: useLeafShading ? textures.leafBump : null,
    bumpScale: useLeafShading ? leafBumpStrength : 0,
    vertexColors: true,
    flatShading: true,
    roughness: useLeafShading ? 0.86 : 0.88,
    metalness: 0.0,
  });
  const leafCrownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: useLeafShading ? textures.leafMap : null,
    bumpMap: useLeafShading ? textures.leafBump : null,
    bumpScale: useLeafShading ? leafBumpStrength * 0.95 : 0,
    vertexColors: true,
    flatShading: true,
    roughness: useLeafShading ? 0.82 : 0.85,
    metalness: 0.0,
  });
  if (graphics.foliageShadingLevel !== 0) {
    attachLeafCanopyShading(
      leafMainMat,
      windUniforms,
      0.055,
      2.2,
      graphics.foliageShadingLevel,
      isWinterRoute
    );
    attachLeafCanopyShading(
      leafCrownMat,
      windUniforms,
      0.072,
      2.6,
      graphics.foliageShadingLevel,
      isWinterRoute
    );
    attachDistanceTextureLod(leafMainMat, graphics.quality, 'foliage');
    attachDistanceTextureLod(leafCrownMat, graphics.quality, 'foliage');
  } else {
    attachWindSway(leafMainMat, windUniforms, 0.055, 2.2);
    attachWindSway(leafCrownMat, windUniforms, 0.072, 2.6);
  }
  disposables.push(
    trunkGeo,
    canopyMainGeo,
    canopyCrownGeo,
    canopySideGeo,
    barkMat,
    leafMainMat,
    leafCrownMat
  );

  interface TreePlacement {
    x: number;
    y: number;
    z: number;
    scale: number;
    yaw: number;
    tint: THREE.Color;
    crownTint: THREE.Color;
    isWoodland: boolean;
  }

  const trees: TreePlacement[] = [];
  const treePalette = biomePalette.treeCanopies.map((hex) => new THREE.Color(hex));
  const crownBoost = new THREE.Color(biomePalette.treeCrownBoost);

  // 4a. Iconic roadside oaks framing the starting straight and scenic bends
  const isCoastalRoute = track.routeId === 'coastal';
  for (let i = 0; i < track.points.length; i += 7) {
    const p = track.points[i];
    const side = hash2D(i, 77) < 0.54 ? -1 : 1;
    const offset = WALL_OFFSET + 3.4 + hash2D(i, 81) * 9.0;
    const tx = p.x + p.rx * side * offset;
    const tz = p.z + p.rz * side * offset;
    if (isCoastalRoute && tx < 18) continue;
    const check = track.queryRoad(tx, tz);
    if (check.distance < WALL_OFFSET + 2.2) continue;

    const ty = track.groundHeightAt(tx, tz);
    if (ty < biomeWaterLevel) continue;
    const patch = track.patchTypeAt(tx, tz);
    const baseCol = treePalette[Math.floor(hash2D(i, 99) * treePalette.length)].clone();
    const crownCol = baseCol.clone().lerp(crownBoost, 0.42);
    trees.push({
      x: tx,
      y: ty - 0.15,
      z: tz,
      scale: 0.92 + hash2D(i, 105) * 0.58,
      yaw: hash2D(i, 111) * Math.PI * 2,
      tint: baseCol,
      crownTint: crownCol,
      isWoodland: patch === 'woodland' || p.zoneName === 'Alder Woodland',
    });
  }

  // 4b. Valley hedgerow & woodland grove trees across the farmland patchwork
  for (let k = 0; k < 280; k++) {
    const rx = -170 + hash2D(k, 211) * 580;
    const rz = -350 + hash2D(k, 223) * 620;
    if (isCoastalRoute && rx > -84 && rx < -4 && rz > 74 && rz < 142) continue;
    const roadCheck = track.queryRoad(rx, rz);
    if (roadCheck.distance < WALL_OFFSET + 4.5) continue;

    const patch = track.patchTypeAt(rx, rz);
    // Higher density in woodland groves (matching the forest-on-left reference!)
    if (patch !== 'woodland' && hash2D(k, 229) > 0.42) continue;

    const ty = track.groundHeightAt(rx, rz);
    const maxValleyTreeY = isProceduralRoute ? 275 : 42;
    if (ty > maxValleyTreeY || ty < biomeWaterLevel) continue;

    const baseCol = treePalette[Math.floor(hash2D(k, 233) * treePalette.length)].clone();
    if (patch === 'woodland') {
      baseCol.multiplyScalar(0.84);
    }
    const crownCol = baseCol.clone().lerp(crownBoost, 0.36);

    trees.push({
      x: rx,
      y: ty - 0.18,
      z: rz,
      scale: patch === 'woodland' ? 1.15 + hash2D(k, 241) * 0.65 : 0.8 + hash2D(k, 241) * 0.55,
      yaw: hash2D(k, 251) * Math.PI * 2,
      tint: baseCol,
      crownTint: crownCol,
      isWoodland: patch === 'woodland',
    });
  }

  const treeAnchors: AmbientTreeAnchor[] = trees.map((t) => ({
    x: t.x,
    y: t.y + 5.2 * t.scale,
    z: t.z,
    scale: t.scale,
    isWoodland: t.isWoodland,
  }));

  const oakMatrices: THREE.Matrix4[] = [];
  const oakMainTints: THREE.Color[] = [];
  const oakSideTints: THREE.Color[] = [];
  const oakCrownTints: THREE.Color[] = [];

  // On High detail, add a 3rd distinct countryside tree model (tall slender English Beech / Silver Birch)
  // alongside the wide broadleaf Oaks (Model 1) and distant hillside Pines (Model 2) -> 3 distinct tree models!
  const tallMatrices: THREE.Matrix4[] = [];
  const tallLowerTints: THREE.Color[] = [];
  const tallMidTints: THREE.Color[] = [];
  const tallTopTints: THREE.Color[] = [];
  const tallCrownSunTint = new THREE.Color(biomePalette.tallCrownSunTint);
  const tallSageTint = new THREE.Color(biomePalette.tallSageTint);

  // Storybook pass: a minority of broadleaf trees carry warm autumn accent
  // canopies (inspiration palette) so the green valley has colour rhythm.
  // Skipped on winter/coastal routes where it would fight the biome.
  if (!isWinterRoute && !isCoastalRoute) {
    for (let i = 0; i < trees.length; i++) {
      if (hash2D(i, 977) < AUTUMN_ACCENT_TREE_FRACTION) {
        const accent = new THREE.Color(
          AUTUMN_ACCENT_COLOURS[i % AUTUMN_ACCENT_COLOURS.length]
        );
        trees[i].tint.copy(accent);
        trees[i].crownTint.copy(accent).lerp(new THREE.Color('#f2c14e'), 0.35);
      }
    }
  }

  for (let i = 0; i < trees.length; i++) {
    const t = trees[i];
    const useThirdTreeModel = isHighQuality && hash2D(i, 419) < 0.38;
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.yaw, 0);

    if (useThirdTreeModel) {
      const s = t.scale * 0.96;
      dummy.scale.set(s, s * (1.02 + hash2D(i, 37) * 0.18), s);
      dummy.updateMatrix();
      tallMatrices.push(dummy.matrix.clone());
      const baseBirch = t.tint.clone().lerp(tallSageTint, 0.34);
      tallLowerTints.push(baseBirch.clone().multiplyScalar(0.92));
      tallMidTints.push(baseBirch);
      tallTopTints.push(baseBirch.clone().lerp(tallCrownSunTint, 0.45));
    } else {
      dummy.scale.set(t.scale, t.scale * (0.94 + hash2D(i, 31) * 0.16), t.scale);
      dummy.updateMatrix();
      oakMatrices.push(dummy.matrix.clone());
      oakMainTints.push(t.tint);
      oakSideTints.push(t.tint.clone().multiplyScalar(0.9));
      oakCrownTints.push(t.crownTint);
    }
  }

  // Partition valley oak trees (Model 1) into 4 spatial quadrant batches so Three.js culls out-of-frustum
  // quadrants during both the main camera pass and the tight ±38m directional sun shadow pass
  addSpatialQuadrantInstancedMeshes(
    treesAndBushesGroup,
    trunkGeo,
    barkMat,
    oakMatrices,
    null,
    graphics.treeCastShadow,
    useBarkTexture && graphics.shadowsEnabled
  );
  addSpatialQuadrantInstancedMeshes(
    treesAndBushesGroup,
    canopyMainGeo,
    leafMainMat,
    oakMatrices,
    oakMainTints,
    graphics.treeCastShadow,
    graphics.shadowsEnabled
  );
  addSpatialQuadrantInstancedMeshes(
    treesAndBushesGroup,
    canopyCrownGeo,
    leafCrownMat,
    oakMatrices,
    oakCrownTints,
    graphics.treeCastShadow,
    graphics.shadowsEnabled
  );
  addSpatialQuadrantInstancedMeshes(
    treesAndBushesGroup,
    canopySideGeo,
    leafMainMat,
    oakMatrices,
    oakSideTints,
    graphics.treeCastShadow && isHighQuality,
    graphics.shadowsEnabled
  );

  // Model 3 (High detail only): Tall slender Upright Beech / Birch with forked upper bough & airy 3-tier oval crown
  if (isHighQuality && tallMatrices.length > 0) {
    function makeElongatedLeafyCluster(
      rx: number,
      ry: number,
      rz: number,
      ox: number,
      oy: number,
      oz: number,
      seed: number
    ) {
      const geo = new THREE.SphereGeometry(1.0, 12, 9);
      const pAttr = geo.attributes.position as THREE.BufferAttribute;
      const cols = new Float32Array(pAttr.count * 3);
      for (let v = 0; v < pAttr.count; v++) {
        const vx = pAttr.getX(v);
        const vy = pAttr.getY(v);
        const vz = pAttr.getZ(v);
        // Taper top gently into a graceful pointed oval crown
        const topTaper = vy > 0 ? 1.0 - vy * 0.22 : 1.0 + vy * 0.06;
        const bump =
          1.0 +
          0.115 * Math.sin(vx * 3.1 + seed) * Math.cos(vz * 3.1 - seed) +
          0.075 * Math.sin(vy * 3.6 + vx * 2.1) +
          0.045 * Math.cos(vz * 4.2 - vy * 2.6 + seed);
        pAttr.setXYZ(
          v,
          vx * rx * topTaper * bump + ox,
          vy * ry * bump + oy,
          vz * rz * topTaper * bump + oz
        );
        const upFrac = THREE.MathUtils.clamp((vy + 1) * 0.5, 0, 1);
        const shade = 0.66 + upFrac * 0.42;
        cols[v * 3] = shade * (0.94 + upFrac * 0.14);
        cols[v * 3 + 1] = shade * 1.02;
        cols[v * 3 + 2] = shade * (0.93 - upFrac * 0.08);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      return geo;
    }

    // Slender, taller tapered trunk + subtle forked side branch merged cleanly
    const tallTrunkMain = new THREE.CylinderGeometry(0.15, 0.40, 5.6, 10);
    tallTrunkMain.translate(0, 2.8, 0);
    const tallBranch = new THREE.CylinderGeometry(0.08, 0.14, 2.15, 7);
    tallBranch.rotateZ(-0.46);
    tallBranch.translate(0.48, 4.45, 0.12);

    const tallBarkMat = new THREE.MeshStandardMaterial({
      color: 0xd8cec0, // Lighter warm pale-ash / silver-birch bark tint contrasting against dark oak bark
      map: textures.barkMap,
      bumpMap: textures.barkBump,
      bumpScale: 0.34 * bumpMul,
      roughness: 0.88,
      metalness: 0.0,
    });
    attachBarkShading(tallBarkMat, 2, windUniforms);
    attachDistanceTextureLod(tallBarkMat, graphics.quality, 'bark');

    // Three staggered airy vertical oval foliage clusters for an unmistakable tall woodland silhouette
    const tallLowerGeo = makeElongatedLeafyCluster(1.75, 1.85, 1.65, 0.72, 5.15, 0.24, 5.4);
    const tallMidGeo = makeElongatedLeafyCluster(2.05, 2.55, 1.95, -0.22, 6.75, -0.14, 7.1);
    const tallTopGeo = makeElongatedLeafyCluster(1.42, 2.15, 1.38, 0.16, 8.85, 0.06, 9.3);

    disposables.push(
      tallTrunkMain,
      tallBranch,
      tallBarkMat,
      tallLowerGeo,
      tallMidGeo,
      tallTopGeo
    );

    addSpatialQuadrantInstancedMeshes(
      treesAndBushesGroup,
      tallTrunkMain,
      tallBarkMat,
      tallMatrices,
      null,
      graphics.treeCastShadow,
      graphics.shadowsEnabled
    );
    addSpatialQuadrantInstancedMeshes(
      treesAndBushesGroup,
      tallBranch,
      tallBarkMat,
      tallMatrices,
      null,
      false,
      graphics.shadowsEnabled
    );
    addSpatialQuadrantInstancedMeshes(
      treesAndBushesGroup,
      tallLowerGeo,
      leafMainMat,
      tallMatrices,
      tallLowerTints,
      graphics.treeCastShadow,
      graphics.shadowsEnabled
    );
    addSpatialQuadrantInstancedMeshes(
      treesAndBushesGroup,
      tallMidGeo,
      leafMainMat,
      tallMatrices,
      tallMidTints,
      graphics.treeCastShadow,
      graphics.shadowsEnabled
    );
    addSpatialQuadrantInstancedMeshes(
      treesAndBushesGroup,
      tallTopGeo,
      leafCrownMat,
      tallMatrices,
      tallTopTints,
      false,
      graphics.shadowsEnabled
    );
  }

  // 4c. Distant Hill Basic Dark-Green Trees (Medium & High only, 1 lightweight InstancedMesh draw call)
  if (graphics.distantHillTreeCount > 0) {
    const buildDistantHillTreeGeometry = (): THREE.BufferGeometry => {
      const positions: number[] = [];
      const colors: number[] = [];

      const pushTri = (
        ax: number, ay: number, az: number, ac: THREE.Color,
        bx: number, by: number, bz: number, bc: THREE.Color,
        cx: number, cy: number, cz: number, cc: THREE.Color
      ) => {
        positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
        colors.push(ac.r, ac.g, ac.b, bc.r, bc.g, bc.b, cc.r, cc.g, cc.b);
      };

      const trunkDark = new THREE.Color('#2c2118');
      const trunkTop = new THREE.Color('#3b2c1f');
      const lowerUnderside = new THREE.Color(isWinterRoute ? '#0b1e16' : '#0c1f10');
      const lowerBase = new THREE.Color(isWinterRoute ? '#132f22' : '#132d18');
      const lowerTip = new THREE.Color(isWinterRoute ? '#dbeaf8' : '#1f4523');
      const upperUnderside = new THREE.Color(isWinterRoute ? '#10261d' : '#102814');
      const upperBase = new THREE.Color(isWinterRoute ? '#1a3d2d' : '#18381d');
      const upperTip = new THREE.Color(isWinterRoute ? '#f2f8ff' : '#28542a');

      // 4-sided tapered bark trunk extending solidly deep inside the foliage crown (zero gap from any viewing angle!)
      const trunkSegs = 4;
      const rBot = 0.36;
      const rTop = 0.16;
      const hTrunk = 3.85;
      for (let s = 0; s < trunkSegs; s++) {
        const a0 = (s / trunkSegs) * Math.PI * 2;
        const a1 = ((s + 1) / trunkSegs) * Math.PI * 2;
        const c0 = Math.cos(a0);
        const s0 = Math.sin(a0);
        const c1 = Math.cos(a1);
        const s1 = Math.sin(a1);
        pushTri(
          c0 * rBot, 0, s0 * rBot, trunkDark,
          c0 * rTop, hTrunk, s0 * rTop, trunkTop,
          c1 * rTop, hTrunk, s1 * rTop, trunkTop
        );
        pushTri(
          c0 * rBot, 0, s0 * rBot, trunkDark,
          c1 * rTop, hTrunk, s1 * rTop, trunkTop,
          c1 * rBot, 0, s1 * rBot, trunkDark
        );
      }

      // 5-sided lower dark-green pine tier pulled snug down onto the trunk + closed underside cap
      const coneSegs = 5;
      const lowerBaseY = 0.72;
      const lowerRadius = 2.22;
      const lowerTipY = 5.15;
      for (let s = 0; s < coneSegs; s++) {
        const a0 = (s / coneSegs) * Math.PI * 2;
        const a1 = ((s + 1) / coneSegs) * Math.PI * 2;
        const x0 = Math.cos(a0) * lowerRadius;
        const z0 = Math.sin(a0) * lowerRadius;
        const x1 = Math.cos(a1) * lowerRadius;
        const z1 = Math.sin(a1) * lowerRadius;
        // Outer foliage slope
        pushTri(x0, lowerBaseY, z0, lowerBase, 0, lowerTipY, 0, lowerTip, x1, lowerBaseY, z1, lowerBase);
        // Closed shaded underside cap so looking up from hillside slopes never reveals a hollow gap
        pushTri(0, lowerBaseY, 0, lowerUnderside, x0, lowerBaseY, z0, lowerUnderside, x1, lowerBaseY, z1, lowerUnderside);
      }

      // 5-sided upper dark-green crown tier rotated by half-step + closed underside cap
      const halfStep = Math.PI / coneSegs;
      const upperBaseY = 2.55;
      const upperRadius = 1.62;
      const upperTipY = 7.25;
      for (let s = 0; s < coneSegs; s++) {
        const a0 = (s / coneSegs) * Math.PI * 2 + halfStep;
        const a1 = ((s + 1) / coneSegs) * Math.PI * 2 + halfStep;
        const x0 = Math.cos(a0) * upperRadius;
        const z0 = Math.sin(a0) * upperRadius;
        const x1 = Math.cos(a1) * upperRadius;
        const z1 = Math.sin(a1) * upperRadius;
        pushTri(x0, upperBaseY, z0, upperBase, 0, upperTipY, 0, upperTip, x1, upperBaseY, z1, upperBase);
        pushTri(0, upperBaseY, 0, upperUnderside, x0, upperBaseY, z0, upperUnderside, x1, upperBaseY, z1, upperUnderside);
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      return geo;
    };

    const distantTreeGeo = buildDistantHillTreeGeometry();
    const distantTreeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
      flatShading: true,
    });
    disposables.push(distantTreeGeo, distantTreeMat);

    const targetCount = graphics.distantHillTreeCount;
    const terrainTarget = Math.round(targetCount * 0.58);
    const placements: Array<{ x: number; y: number; z: number; sx: number; sy: number; yaw: number; tint: number }> = [];

    // 4c-1: Outer valley terrain hillsides (elevated green hills beyond the close farmland)
    for (let k = 0; k < 2400 && placements.length < terrainTarget; k++) {
      const hx = -360 + hash2D(k, 701) * 980;
      const hz = -520 + hash2D(k, 709) * 960;
      const roadCheck = track.queryRoad(hx, hz);
      if (roadCheck.distance < 44) continue;
      const hy = Math.min(track.groundHeightAt(hx, hz), sampleMeshHeight(hx, hz));
      if (hy < Math.max(13.5, biomeWaterLevel + 4.0) || hy > 82) continue;

      // Natural woodland cluster modulation so trees group organically along hill slopes
      const cluster =
        Math.sin(hx * 0.017 + 0.6) * Math.cos(hz * 0.015 - 0.4) * 0.5 + 0.5;
      if (hash2D(k, 719) > 0.28 + cluster * 0.65) continue;

      const baseScale = 1.2 + hash2D(k, 727) * 1.15;
      placements.push({
        x: hx,
        y: hy - 0.65,
        z: hz,
        sx: baseScale * (0.9 + hash2D(k, 733) * 0.22),
        sy: baseScale * (0.95 + hash2D(k, 739) * 0.3),
        yaw: hash2D(k, 743) * Math.PI * 2,
        tint: hash2D(k, 751),
      });
    }

    // 4c-2: Lower & mid inner flanks of the encircling distant mountain ring (exact biome height!)
    const isOceanWest = track.biome.waterBody?.kind === 'ocean';
    for (let k = 0; k < 1800 && placements.length < targetCount; k++) {
      const ang = hash2D(k, 809) * Math.PI * 2;
      const rt = 0.14 + hash2D(k, 811) * 0.34;
      const sample = sampleMountainRingPoint(ang, rt, track.routeId);
      // Skip western ocean opening on Coastal and any low/submerged flanks so zero trees ever float in sky
      if (isOceanWest && sample.x < 95) continue;
      if (sample.peakH < 18 || sample.y < 10) continue;

      const groveWave = Math.sin(ang * 9.0 + rt * 7.5) * 0.5 + 0.5;
      if (hash2D(k, 821) > 0.32 + groveWave * 0.6) continue;

      const baseScale = 1.75 + hash2D(k, 827) * 1.45;
      placements.push({
        x: sample.x,
        y: sample.y - 1.1,
        z: sample.z,
        sx: baseScale * (0.88 + hash2D(k, 829) * 0.25),
        sy: baseScale * (0.96 + hash2D(k, 839) * 0.32),
        yaw: hash2D(k, 853) * Math.PI * 2,
        tint: hash2D(k, 857),
      });
    }

    if (placements.length > 0) {
      const distantHillTreesInst = new THREE.InstancedMesh(
        distantTreeGeo,
        distantTreeMat,
        placements.length
      );
      distantHillTreesInst.castShadow = false;
      distantHillTreesInst.receiveShadow = false;
      const hillTreeCol = new THREE.Color();
      const [pinR, pinG, pinB] = biomePalette.distantPineTint;
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i];
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.sx, p.sy, p.sx);
        dummy.updateMatrix();
        distantHillTreesInst.setMatrixAt(i, dummy.matrix);
        // Biome-matched woodland shade variation around neutral multiplier
        const shade = 0.78 + p.tint * 0.34;
        hillTreeCol.setRGB(shade * pinR, shade * pinG, shade * pinB);
        distantHillTreesInst.setColorAt(i, hillTreeCol);
      }
      distantHillTreesInst.instanceMatrix.needsUpdate = true;
      if (distantHillTreesInst.instanceColor) {
        distantHillTreesInst.instanceColor.needsUpdate = true;
      }
      distantHillTreesInst.computeBoundingSphere();
      treesAndBushesGroup.add(distantHillTreesInst);
    }
  }

  // 5. Roadside Hedgerow Bushes (placed cleanly outside stone walls, smooth sculpted foliage on Medium/High)
  const bushGeo: THREE.BufferGeometry =
    graphics.foliageDetail >= 2
      ? new THREE.SphereGeometry(
          0.95,
          graphics.quality === 'high' ? 8 : 7,
          graphics.quality === 'high' ? 6 : 5
        )
      : new THREE.IcosahedronGeometry(0.95, 1);
  if (graphics.foliageDetail >= 2) {
    const bPos = bushGeo.attributes.position as THREE.BufferAttribute;
    const bCols = new Float32Array(bPos.count * 3);
    for (let v = 0; v < bPos.count; v++) {
      const vx = bPos.getX(v);
      const vy = bPos.getY(v);
      const vz = bPos.getZ(v);
      const b = 1.0 + 0.11 * Math.sin(vx * 3.0 + vz * 2.3) * Math.cos(vy * 3.1);
      bPos.setXYZ(v, vx * b, vy * b, vz * b);
      const upFrac = THREE.MathUtils.clamp((vy / 0.95 + 1) * 0.5, 0, 1);
      const shade = 0.62 + upFrac * 0.42;
      bCols[v * 3] = shade * 0.94;
      bCols[v * 3 + 1] = shade;
      bCols[v * 3 + 2] = shade * 0.9;
    }
    bushGeo.setAttribute('color', new THREE.BufferAttribute(bCols, 3));
    bushGeo.computeVertexNormals();
  }
  bushGeo.scale(1.25, 0.82, 1.05);
  // Nest bush base lower into the earth so shrubs never float even on steep Highland slopes
  bushGeo.translate(0, 0.36, 0);
  const bushMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: useLeafShading ? textures.leafMap : null,
    bumpMap: useLeafShading ? textures.leafBump : null,
    bumpScale: useLeafShading ? leafBumpStrength * 0.85 : 0,
    vertexColors: graphics.foliageDetail >= 2,
    flatShading: true,
    roughness: useLeafShading ? 0.88 : 0.9,
    metalness: 0.0,
  });
  if (graphics.foliageShadingLevel !== 0) {
    attachLeafCanopyShading(
      bushMat,
      windUniforms,
      0.06,
      0.1,
      graphics.foliageShadingLevel,
      isWinterRoute
    );
    attachDistanceTextureLod(bushMat, graphics.quality, 'foliage');
  } else {
    attachWindSway(bushMat, windUniforms, 0.06, 0.1);
  }
  disposables.push(bushGeo, bushMat);

  const bridgeSiteRef = track.bridgeSite;
  const isInBridgeOrBrookCorridor = (px: number, pz: number, alongPad = 10.5): boolean => {
    const bdx = px - bridgeSiteRef.x;
    const bdz = pz - bridgeSiteRef.z;
    const signedAlong = bdx * bridgeSiteRef.tx + bdz * bridgeSiteRef.tz;
    const signedAcross = bdx * bridgeSiteRef.rx + bdz * bridgeSiteRef.rz;
    const acrossAbs = Math.abs(signedAcross);
    const meander = Math.sin(signedAcross * 0.065) * 3.0 * Math.min(1, acrossAbs / 14);
    const streamCrossDist = Math.abs(signedAlong - meander);
    if (Math.abs(signedAlong) < alongPad && acrossAbs < ROAD_HALF_WIDTH + 4.5) return true;
    if (streamCrossDist < 8.5 && acrossAbs < 68) return true;
    return false;
  };

  const bushCount = Math.round(240 * graphics.floraDensity);
  const bushMatrices: THREE.Matrix4[] = [];
  const bushColors: THREE.Color[] = [];
  const [bushHMin, bushHMax] = biomePalette.bushHueRange;
  const [bushLMin, bushLMax] = biomePalette.bushLightnessRange;
  for (let i = 0; i < bushCount; i++) {
    const ptIdx = Math.floor(hash2D(i, 401) * track.points.length);
    const pt = track.points[ptIdx];
    const side: -1 | 1 = hash2D(i, 409) < 0.5 ? -1 : 1;
    const edge = side < 0 ? roadsideEdgeProfile.left[ptIdx] : roadsideEdgeProfile.right[ptIdx];
    if (edge.mode === 'narrow-barrier') continue;

    // Enforce visibility & wall-occlusion rules:
    // - Behind a stone wall: ONLY tall hedgerow shrubs (rising clearly over coping stones) tucked right behind the wall.
    // - On open wall-free verges: varied bushes strictly within near-road visibility range.
    const isWallBacked = edge.mode === 'wall';
    const sc = isWallBacked
      ? 1.18 + hash2D(i, 431) * 0.52 // tall hedgerow crest ~1.85m..2.65m above ground
      : 0.78 + hash2D(i, 431) * 0.78;
    const dist = isWallBacked
      ? edge.offset + 1.05 + hash2D(i, 419) * (track.routeId === 'dales' ? 1.25 : 1.9)
      : ROAD_HALF_WIDTH + 1.45 + hash2D(i, 419) * (track.routeId === 'dales' ? 4.6 : 5.8);

    const bx = pt.x + pt.rx * side * dist;
    const bz = pt.z + pt.rz * side * dist;
    if (isInBridgeOrBrookCorridor(bx, bz, 12.5)) continue;

    const meshY = sampleMeshHeight(bx, bz);
    const analyticY = track.groundHeightAt(bx, bz);
    // Use the lowest of surrounding mesh corners so bushes stay firmly anchored on steep slopes
    const meshSlopeMin = Math.min(
      meshY,
      sampleMeshHeight(bx + 1.1, bz),
      sampleMeshHeight(bx - 1.1, bz),
      sampleMeshHeight(bx, bz + 1.1),
      sampleMeshHeight(bx, bz - 1.1)
    );
    const by = Math.min(analyticY, meshSlopeMin);
    if (by < biomeWaterLevel + 0.6) continue;

    const bushRule = evaluateSmallFloraPlacement({
      assetClass: isWallBacked ? 'hedgerow' : 'small',
      routeId: track.routeId,
      lateralDistance: dist,
      edgeMode: edge.mode,
      edgeOffset: edge.offset,
      assetHeightMeters: sc * 1.56,
      dropBelowRoad: edge.roadEdgeY - by,
    });
    if (!bushRule.allowed) continue;

    dummy.position.set(bx, by - 0.14, bz);
    dummy.rotation.set(0, hash2D(i, 421) * Math.PI * 2, 0);
    dummy.scale.set(sc, sc * 0.88, sc);
    dummy.updateMatrix();
    bushMatrices.push(dummy.matrix.clone());
    const col = new THREE.Color();
    col.setHSL(
      bushHMin + hash2D(i, 433) * (bushHMax - bushHMin),
      biomePalette.bushSaturation,
      bushLMin + hash2D(i, 439) * (bushLMax - bushLMin)
    );
    bushColors.push(col);
  }
  const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, Math.max(1, bushMatrices.length));
  bushInst.castShadow = graphics.bushCastShadow;
  bushInst.receiveShadow = graphics.shadowsEnabled;
  for (let i = 0; i < bushMatrices.length; i++) {
    bushInst.setMatrixAt(i, bushMatrices[i]);
    bushInst.setColorAt(i, bushColors[i]);
  }
  bushInst.count = bushMatrices.length;
  bushInst.instanceMatrix.needsUpdate = true;
  if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
  bushInst.computeBoundingSphere();
  treesAndBushesGroup.add(bushInst);

  // 6. Roadside Tall Swaying Grass Tufts & Botanical Wildflowers (Daisies, Buttercups, Pink Campion!)
  // Custom merged 5-blade splayed grass clump geometry (organic blades, zero fat cones!)
  function buildGrassClumpGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const blades = [
      { ang: 0.0, lean: 0.14, h: 0.44, w: 0.045, ox: 0.0, oz: 0.0 },
      { ang: 1.26, lean: 0.19, h: 0.36, w: 0.04, ox: 0.05, oz: 0.03 },
      { ang: 2.51, lean: 0.17, h: 0.41, w: 0.042, ox: -0.04, oz: 0.05 },
      { ang: 3.77, lean: 0.21, h: 0.34, w: 0.038, ox: -0.05, oz: -0.03 },
      { ang: 5.02, lean: 0.16, h: 0.39, w: 0.04, ox: 0.04, oz: -0.05 },
    ];
    for (const b of blades) {
      const ca = Math.cos(b.ang);
      const sa = Math.sin(b.ang);
      const px = -sa * b.w;
      const pz = ca * b.w;
      const tipX = b.ox + ca * b.lean;
      const tipZ = b.oz + sa * b.lean;
      // Front face triangle
      positions.push(
        b.ox - px, 0, b.oz - pz,
        b.ox + px, 0, b.oz + pz,
        tipX, b.h, tipZ
      );
      normals.push(ca, 0.45, sa, ca, 0.45, sa, ca, 0.65, sa);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    return geo;
  }

  // Custom starry 6-petal daisy/buttercup blossom cluster geometry
  function buildWildflowerGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const blooms = [
      { x: 0, y: 0.34, z: 0, r: 0.11 },
      { x: 0.13, y: 0.26, z: 0.09, r: 0.085 },
      { x: -0.11, y: 0.29, z: -0.08, r: 0.09 },
    ];
    for (const bl of blooms) {
      const petals = 6;
      for (let p = 0; p < petals; p++) {
        const a0 = (p / petals) * Math.PI * 2;
        const a1 = ((p + 0.55) / petals) * Math.PI * 2;
        const aMid = (a0 + a1) * 0.5;
        positions.push(
          bl.x, bl.y + 0.015, bl.z,
          bl.x + Math.cos(a0) * bl.r * 0.55, bl.y, bl.z + Math.sin(a0) * bl.r * 0.55,
          bl.x + Math.cos(aMid) * bl.r, bl.y + 0.01, bl.z + Math.sin(aMid) * bl.r,
          bl.x, bl.y + 0.015, bl.z,
          bl.x + Math.cos(aMid) * bl.r, bl.y + 0.01, bl.z + Math.sin(aMid) * bl.r,
          bl.x + Math.cos(a1) * bl.r * 0.55, bl.y, bl.z + Math.sin(a1) * bl.r * 0.55
        );
        for (let k = 0; k < 6; k++) normals.push(0, 1, 0);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    return geo;
  }

  const grassClumpGeo = buildGrassClumpGeometry();
  const grassTuftMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachWindSway(grassTuftMat, windUniforms, 0.24, 0.04);
  disposables.push(grassClumpGeo, grassTuftMat);

  const grassCount = Math.round(1900 * graphics.floraDensity);
  const grassMatrices: THREE.Matrix4[] = [];
  const grassColors: THREE.Color[] = [];
  for (let i = 0; i < grassCount; i++) {
    const ptIdx = Math.floor((i / grassCount) * track.points.length);
    const pt = track.points[ptIdx];
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const edge = side < 0 ? roadsideEdgeProfile.left[ptIdx] : roadsideEdgeProfile.right[ptIdx];
    const hasBarrier = edge.mode === 'wall' || edge.mode === 'narrow-barrier';
    const maxLat = hasBarrier
      ? edge.offset - (edge.mode === 'wall' ? 0.66 : 0.42)
      : ROAD_HALF_WIDTH + (track.routeId === 'dales' ? 3.2 : 3.6);
    const minLat = ROAD_HALF_WIDTH + 0.28;
    if (maxLat <= minLat + 0.15) continue;

    const lat = minLat + hash2D(i, 501) * (maxLat - minLat);
    const jitterAlong = (hash2D(i, 509) - 0.5) * 4.4;
    const gx = pt.x + pt.rx * side * lat + pt.tx * jitterAlong;
    const gz = pt.z + pt.rz * side * lat + pt.tz * jitterAlong;
    if (isInBridgeOrBrookCorridor(gx, gz, 11.5)) continue;
    const gy = Math.min(track.groundHeightAt(gx, gz), sampleMeshHeight(gx, gz));
    if (gy < biomeWaterLevel + 0.2) continue;

    const gRoad = track.queryRoad(gx, gz, ptIdx);
    const actualGrassEdge =
      gRoad.lateralOffset < 0
        ? roadsideEdgeProfile.left[gRoad.sampleIndex]
        : roadsideEdgeProfile.right[gRoad.sampleIndex];
    const microRule = evaluateSmallFloraPlacement({
      assetClass: 'micro',
      routeId: track.routeId,
      lateralDistance: Math.abs(gRoad.lateralOffset),
      edgeMode: actualGrassEdge.mode,
      edgeOffset: actualGrassEdge.offset,
      dropBelowRoad: actualGrassEdge.roadEdgeY - gy,
    });
    if (!microRule.allowed) continue;

    dummy.position.set(gx, gy - 0.02, gz);
    dummy.rotation.set(0, hash2D(i, 523) * Math.PI * 2, 0);
    const sc = 0.85 + hash2D(i, 547) * 0.85;
    dummy.scale.set(sc, sc * (0.85 + hash2D(i, 557) * 0.45), sc);
    dummy.updateMatrix();
    grassMatrices.push(dummy.matrix.clone());

    const c = new THREE.Color();
    if (isWinterRoute) {
      c.setHSL(0.57 + hash2D(i, 563) * 0.04, 0.16, 0.72 + hash2D(i, 569) * 0.16);
    } else {
      c.setHSL(0.26 + hash2D(i, 563) * 0.05, 0.54, 0.36 + hash2D(i, 569) * 0.14);
    }
    grassColors.push(c);
  }
  const grassInst = new THREE.InstancedMesh(grassClumpGeo, grassTuftMat, Math.max(1, grassMatrices.length));
  for (let i = 0; i < grassMatrices.length; i++) {
    grassInst.setMatrixAt(i, grassMatrices[i]);
    grassInst.setColorAt(i, grassColors[i]);
  }
  grassInst.count = grassMatrices.length;
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  grassInst.computeBoundingSphere();
  grassAndFlowersGroup.add(grassInst);

  // Wildflower blossoms (white daisies, golden buttercups, soft pink campion!)
  const flowerGeo = buildWildflowerGeometry();
  const flowerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.7,
    metalness: 0.0,
    side: THREE.DoubleSide,
    emissive: new THREE.Color(0x1c1c14),
    emissiveIntensity: 0.14,
  });
  attachWindSway(flowerMat, windUniforms, 0.26, 0.06);
  disposables.push(flowerGeo, flowerMat);

  const flowerCount = isWinterRoute ? 0 : Math.round(960 * graphics.floraDensity);
  const flowerMatrices: THREE.Matrix4[] = [];
  const flowerColors: THREE.Color[] = [];
  const flowerPalette = biomePalette.flowerPalette.map((hex) => new THREE.Color(hex));
  for (let i = 0; i < flowerCount; i++) {
    const ptIdx = Math.floor((i / flowerCount) * track.points.length);
    const pt = track.points[ptIdx];
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const edge = side < 0 ? roadsideEdgeProfile.left[ptIdx] : roadsideEdgeProfile.right[ptIdx];
    const hasBarrier = edge.mode === 'wall' || edge.mode === 'narrow-barrier';
    const maxLat = hasBarrier
      ? edge.offset - (edge.mode === 'wall' ? 0.68 : 0.44)
      : ROAD_HALF_WIDTH + (track.routeId === 'dales' ? 3.2 : 3.6);
    const minLat = ROAD_HALF_WIDTH + 0.36;
    if (maxLat <= minLat + 0.15) continue;

    const lat = minLat + hash2D(i, 601) * (maxLat - minLat);
    const jitterAlong = (hash2D(i, 607) - 0.5) * 4.5;
    const fx = pt.x + pt.rx * side * lat + pt.tx * jitterAlong;
    const fz = pt.z + pt.rz * side * lat + pt.tz * jitterAlong;
    if (isInBridgeOrBrookCorridor(fx, fz, 11.5)) continue;
    const fy = Math.min(track.groundHeightAt(fx, fz), sampleMeshHeight(fx, fz));
    if (fy < biomeWaterLevel + 0.2) continue;

    const fRoad = track.queryRoad(fx, fz, ptIdx);
    const actualFlowerEdge =
      fRoad.lateralOffset < 0
        ? roadsideEdgeProfile.left[fRoad.sampleIndex]
        : roadsideEdgeProfile.right[fRoad.sampleIndex];
    const microRule = evaluateSmallFloraPlacement({
      assetClass: 'micro',
      routeId: track.routeId,
      lateralDistance: Math.abs(fRoad.lateralOffset),
      edgeMode: actualFlowerEdge.mode,
      edgeOffset: actualFlowerEdge.offset,
      dropBelowRoad: actualFlowerEdge.roadEdgeY - fy,
    });
    if (!microRule.allowed) continue;

    dummy.position.set(fx, fy - 0.02, fz);
    dummy.rotation.set(0, hash2D(i, 613) * Math.PI * 2, 0);
    const sc = 0.85 + hash2D(i, 617) * 0.72;
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    flowerMatrices.push(dummy.matrix.clone());

    flowerColors.push(flowerPalette[Math.floor(hash2D(i, 619) * flowerPalette.length)]);
  }
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, Math.max(1, flowerMatrices.length));
  for (let i = 0; i < flowerMatrices.length; i++) {
    flowerInst.setMatrixAt(i, flowerMatrices[i]);
    flowerInst.setColorAt(i, flowerColors[i]);
  }
  flowerInst.count = flowerMatrices.length;
  flowerInst.instanceMatrix.needsUpdate = true;
  if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
  flowerInst.computeBoundingSphere();
  grassAndFlowersGroup.add(flowerInst);

  // 7. Golden Countryside Hay Bales scattered in open wheat fields (biome-gated)
  if (track.biome.hasHayBales) {
    const baleGeo = new THREE.CylinderGeometry(1.15, 1.15, 1.65, 18);
    baleGeo.rotateZ(Math.PI / 2);
    baleGeo.translate(0, 1.12, 0);
    disposables.push(baleGeo);

    const baleMatrices: THREE.Matrix4[] = [];
    for (let i = 0; i < 42; i++) {
      const pt = track.points[Math.floor(hash2D(i, 701) * track.points.length)];
      const side = hash2D(i, 709) < 0.5 ? -1 : 1;
      const dist = WALL_OFFSET + 8 + hash2D(i, 719) * 24;
      const bx = pt.x + pt.rx * side * dist;
      const bz = pt.z + pt.rz * side * dist;
      if (track.queryRoad(bx, bz).distance < WALL_OFFSET + 5) continue;
      if (isInBridgeOrBrookCorridor(bx, bz, 14)) continue;
      const by = Math.min(track.groundHeightAt(bx, bz), sampleMeshHeight(bx, bz));
      if (by < biomeWaterLevel) continue;

      dummy.position.set(bx, by - 0.1, bz);
      dummy.rotation.set(0, hash2D(i, 727) * Math.PI * 2, 0);
      const sc = 0.9 + hash2D(i, 733) * 0.3;
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      baleMatrices.push(dummy.matrix.clone());
    }
    if (baleMatrices.length > 0) {
      const baleInst = new THREE.InstancedMesh(
        baleGeo,
        [haySideMat, hayEndMat, hayEndMat],
        baleMatrices.length
      );
      baleInst.castShadow = graphics.shadowsEnabled;
      baleInst.receiveShadow = graphics.shadowsEnabled;
      for (let i = 0; i < baleMatrices.length; i++) {
        baleInst.setMatrixAt(i, baleMatrices[i]);
      }
      baleInst.instanceMatrix.needsUpdate = true;
      baleInst.computeBoundingSphere();
      grassAndFlowersGroup.add(baleInst);
    }
  }

  // 8. High-graphics occasional fallen leaf & road-shoulder debris patches on tarmac
  let tarmacDebrisMat: THREE.MeshStandardMaterial | null = null;
  let shoulderDebrisSystem: RoadsideShoulderDebrisSystem | null = null;
  if (isHighQuality && !isWinterRoute) {
    const debrisGeo = new THREE.PlaneGeometry(1.9, 1.45);
    debrisGeo.rotateX(-Math.PI / 2);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.roadDebrisMap,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
      roughness: 0.9,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    tarmacDebrisMat = debrisMat;
    disposables.push(debrisGeo, debrisMat);

    const debrisMatrices: THREE.Matrix4[] = [];
    const debrisTints: THREE.Color[] = [];
    const debrisPalette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#f0dfb8'),
      new THREE.Color('#e3c898'),
      new THREE.Color('#d8c8a2'),
      new THREE.Color('#ceb88e'),
    ];
    const roadUp = new THREE.Vector3(0, 1, 0);
    const patchFwd = new THREE.Vector3();
    const patchRight = new THREE.Vector3();
    const patchNormal = new THREE.Vector3();
    const patchBasis = new THREE.Matrix4();
    const patchRotY = new THREE.Matrix4();
    const patchScale = new THREE.Matrix4();

    const totalPts = track.points.length;
    for (let i = 7; i < totalPts - 4; i += 9) {
      const p = track.points[i];
      const patchType = track.patchTypeAt(p.x + p.rx * 12, p.z + p.rz * 12);
      const chance = patchType === 'woodland' ? 0.72 : 0.42;
      if (hash2D(i, 881) > chance) continue;

      const clusterSide = hash2D(i, 887) < 0.5 ? -1 : 1;
      const subPatches = 3 + Math.floor(hash2D(i, 893) * 3); // 3-5 overlapping drifts per patch

      for (let k = 0; k < subPatches; k++) {
        // Interpolate cleanly along track.points around index i for exact tarmac position & slope
        const ptDelta = (hash2D(i * 13 + k, 907) - 0.5) * 1.9;
        const rawIdx = track.isClosedLoop
          ? ((i + ptDelta) % totalPts + totalPts) % totalPts
          : Math.max(0, Math.min(totalPts - 1.001, i + ptDelta));
        const idxA = Math.floor(rawIdx);
        const idxB = track.isClosedLoop
          ? (idxA + 1) % totalPts
          : Math.min(totalPts - 1, idxA + 1);
        const frac = rawIdx - idxA;
        const pA = track.points[idxA];
        const pB = track.points[idxB];

        const cx = THREE.MathUtils.lerp(pA.x, pB.x, frac);
        const cy = THREE.MathUtils.lerp(pA.y, pB.y, frac);
        const cz = THREE.MathUtils.lerp(pA.z, pB.z, frac);
        const rxDir = THREE.MathUtils.lerp(pA.rx, pB.rx, frac);
        const rzDir = THREE.MathUtils.lerp(pA.rz, pB.rz, frac);
        const bankAngle = THREE.MathUtils.lerp(pA.bankAngle, pB.bankAngle, frac);
        const rLen = Math.hypot(rxDir, rzDir) || 1;
        const rx = rxDir / rLen;
        const rz = rzDir / rLen;

        // Mostly tucked along road shoulders with occasional light windblown scatter into lane
        const isEdgeDrift = k < subPatches - 1 || hash2D(i * 17 + k, 911) < 0.72;
        const latMag = isEdgeDrift
          ? ROAD_HALF_WIDTH - 1.55 + hash2D(i * 19 + k, 919) * 1.15
          : 0.45 + hash2D(i * 23 + k, 929) * (ROAD_HALF_WIDTH - 1.75);
        const lat = clusterSide * latMag;

        const dx = cx + rx * lat;
        const dz = cz + rz * lat;
        const bankLift = bankAngle !== 0 ? -lat * Math.tan(bankAngle) : 0;
        const dy = cy + bankLift + ROAD_SURFACE_OFFSET + TARMAC_DECAL_ROAD_CLEARANCE;

        // Align decal plane cleanly with the sloped road surface to avoid any clipping or floating
        patchFwd.set(pB.x - pA.x, pB.y - pA.y, pB.z - pA.z).normalize();
        patchRight.set(rx, -Math.tan(bankAngle), rz).normalize();
        patchNormal.crossVectors(patchFwd, patchRight).normalize();
        if (patchNormal.y < 0) patchNormal.negate();
        if (patchNormal.lengthSq() < 0.01) patchNormal.copy(roadUp);
        patchRight.crossVectors(patchNormal, patchFwd).normalize();

        patchBasis.makeBasis(patchRight, patchNormal, patchFwd);
        patchRotY.makeRotationY(hash2D(i * 29 + k, 937) * Math.PI * 2);
        const sx = 0.75 + hash2D(i * 31 + k, 941) * 0.75;
        const sz = 0.72 + hash2D(i * 37 + k, 947) * 0.78;
        patchScale.makeScale(sx, 1, sz);

        const m = new THREE.Matrix4().multiplyMatrices(patchBasis, patchRotY).multiply(patchScale);
        m.setPosition(dx, dy, dz);
        debrisMatrices.push(m);
        debrisTints.push(
          debrisPalette[Math.floor(hash2D(i * 41 + k, 953) * debrisPalette.length)]
        );
      }
    }

    if (debrisMatrices.length > 0) {
      const debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, debrisMatrices.length);
      debrisInst.receiveShadow = true;
      debrisInst.castShadow = false;
      debrisInst.renderOrder = 2;
      for (let i = 0; i < debrisMatrices.length; i++) {
        debrisInst.setMatrixAt(i, debrisMatrices[i]);
        debrisInst.setColorAt(i, debrisTints[i]);
      }
      debrisInst.instanceMatrix.needsUpdate = true;
      if (debrisInst.instanceColor) debrisInst.instanceColor.needsUpdate = true;
      debrisInst.computeBoundingSphere();
      roadDetailsGroup.add(debrisInst);
    }

    // 8b. High-graphics procedural non-collidable 3D shoulder scattering (autumn leaves, small stones & twigs)
    const shoulderDebris = createRoadsideShoulderDebrisSystem(track, graphics.shadowsEnabled);
    shoulderDebrisSystem = shoulderDebris;
    roadDetailsGroup.add(shoulderDebris.group);
    disposables.push(shoulderDebris);
  }

  // 9. Pooled Zero-GC Procedural Wind Particles (Leaves, Twigs/Debris, and Warm Sunny Pollen Motes)
  // Disableable cleanly via Advanced Graphics Settings (`setParticlesEnabled(false)`).
  const windParticleGroup = new THREE.Group();
  group.add(windParticleGroup);

  const leafCount = graphics.quality === 'high' ? 96 : graphics.quality === 'medium' ? 68 : 42;
  const twigCount = graphics.quality === 'high' ? 56 : graphics.quality === 'medium' ? 40 : 24;
  const moteCount = graphics.quality === 'high' ? 42 : graphics.quality === 'medium' ? 30 : 18;

  // Curved leaf geometry (4 triangles with slight natural cup so sunlight glints as it tumbles)
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0, 0, -0.11,
        -0.065, 0.016, -0.015,
        0.065, 0.016, -0.015,
        0, 0.008, 0.11,
      ],
      3
    )
  );
  leafGeo.setIndex([0, 1, 2, 1, 3, 2]);
  leafGeo.computeVertexNormals();

  const leafPartMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const leafInst = new THREE.InstancedMesh(leafGeo, leafPartMat, leafCount);
  leafInst.frustumCulled = false;
  leafInst.castShadow = false;
  leafInst.receiveShadow = false;
  const leafPalette = isWinterRoute
    ? [
        new THREE.Color('#ffffff'),
        new THREE.Color('#ebf4fc'),
        new THREE.Color('#dcebf9'),
        new THREE.Color('#f4f9ff'),
        new THREE.Color('#cfe3f5'),
      ]
    : [
        new THREE.Color('#5a9834'),
        new THREE.Color('#74ae3c'),
        new THREE.Color('#b69238'),
        new THREE.Color('#c87e30'),
        new THREE.Color('#477f2f'),
      ];
  for (let i = 0; i < leafCount; i++) {
    leafInst.setColorAt(i, leafPalette[i % leafPalette.length]);
  }
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;

  // Slender snapped twig / airborne debris geometry
  const twigGeo = new THREE.CylinderGeometry(0.011, 0.019, 0.24, 5);
  twigGeo.rotateZ(Math.PI * 0.5);
  const twigPartMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
  });
  const twigInst = new THREE.InstancedMesh(twigGeo, twigPartMat, twigCount);
  twigInst.frustumCulled = false;
  twigInst.castShadow = false;
  twigInst.receiveShadow = false;
  const twigPalette = isWinterRoute
    ? [
        new THREE.Color('#e6f2fc'),
        new THREE.Color('#d8e9f7'),
        new THREE.Color('#f2f8ff'),
        new THREE.Color('#c9dff0'),
      ]
    : [
        new THREE.Color('#5c422c'),
        new THREE.Color('#473423'),
        new THREE.Color('#6f5638'),
        new THREE.Color('#7a6b4e'),
      ];
  for (let i = 0; i < twigCount; i++) {
    twigInst.setColorAt(i, twigPalette[i % twigPalette.length]);
  }
  if (twigInst.instanceColor) twigInst.instanceColor.needsUpdate = true;

  // Tiny warm sunlit summer pollen / sun-motes (or icy winter diamond-dust sparkles on Winter)
  const moteGeo = new THREE.OctahedronGeometry(0.028, 0);
  const motePartMat = new THREE.MeshBasicMaterial({
    color: isWinterRoute ? 0xeef7ff : 0xfff0b2,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const moteInst = new THREE.InstancedMesh(moteGeo, motePartMat, moteCount);
  moteInst.frustumCulled = false;
  moteInst.castShadow = false;
  moteInst.receiveShadow = false;

  windParticleGroup.add(leafInst, twigInst, moteInst);
  disposables.push(leafGeo, leafPartMat, twigGeo, twigPartMat, moteGeo, motePartMat);

  interface WindParticlePool {
    mesh: THREE.InstancedMesh;
    count: number;
    offsets: Float32Array; // ox, oy, oz per particle relative to cyclist anchor
    seeds: Float32Array; // speedMul, spinRate, phase, scale per particle
  }

  function initWindPool(
    mesh: THREE.InstancedMesh,
    count: number,
    spanXZ: number,
    heightMin: number,
    heightSpan: number,
    scaleMin: number,
    scaleMax: number,
    salt: number
  ): WindParticlePool {
    const offsets = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      offsets[i * 3] = (hash2D(i, salt + 1) - 0.5) * spanXZ * 2;
      offsets[i * 3 + 1] = heightMin + hash2D(i, salt + 3) * heightSpan;
      offsets[i * 3 + 2] = (hash2D(i, salt + 5) - 0.5) * spanXZ * 2;

      seeds[i * 4] = 0.72 + hash2D(i, salt + 7) * 0.65;
      seeds[i * 4 + 1] = (hash2D(i, salt + 11) - 0.5) * 6.4;
      seeds[i * 4 + 2] = hash2D(i, salt + 13) * Math.PI * 2;
      seeds[i * 4 + 3] = scaleMin + hash2D(i, salt + 17) * (scaleMax - scaleMin);
    }
    return { mesh, count, offsets, seeds };
  }

  const leafPool = initWindPool(leafInst, leafCount, 26, 0.35, 7.5, 0.85, 1.45, 1401);
  const twigPool = initWindPool(twigInst, twigCount, 24, 0.25, 6.2, 0.65, 1.35, 1501);
  const motePool = initWindPool(moteInst, moteCount, 20, 0.45, 5.2, 0.7, 1.35, 1601);

  let particlesEnabled = true;
  const _pMat = new THREE.Matrix4();
  const _pPos = new THREE.Vector3();
  const _pQuat = new THREE.Quaternion();
  const _pEuler = new THREE.Euler();
  const _pScale = new THREE.Vector3();
  const _defaultAnchor = new THREE.Vector3(
    track.points[0]?.x ?? 0,
    track.points[0]?.y ?? 0,
    track.points[0]?.z ?? 0
  );

  function wrapCoord(v: number, halfSpan: number): number {
    const span = halfSpan * 2;
    if (v > halfSpan) return v - span * Math.floor((v + halfSpan) / span);
    if (v < -halfSpan) return v + span * Math.floor((-v + halfSpan) / span);
    return v;
  }

  function stepWindPool(
    pool: WindParticlePool,
    activeRatio: number,
    dt: number,
    elapsed: number,
    dirX: number,
    dirZ: number,
    speed: number,
    fallRate: number,
    spanXZ: number,
    heightSpan: number,
    anchor: THREE.Vector3,
    isMote: boolean
  ) {
    const activeCount = Math.round(pool.count * THREE.MathUtils.clamp(activeRatio, 0, 1));
    if (activeCount <= 0) {
      pool.mesh.visible = false;
      pool.mesh.count = 0;
      return;
    }
    pool.mesh.visible = true;
    pool.mesh.count = activeCount;

    const offsets = pool.offsets;
    const seeds = pool.seeds;

    for (let i = 0; i < activeCount; i++) {
      const oIdx = i * 3;
      const sIdx = i * 4;
      const spdMul = seeds[sIdx];
      const spin = seeds[sIdx + 1];
      const phase = seeds[sIdx + 2];
      const scale = seeds[sIdx + 3];

      let ox = offsets[oIdx];
      let oy = offsets[oIdx + 1];
      let oz = offsets[oIdx + 2];

      if (dt > 0) {
        const flutterX = Math.sin(elapsed * (isMote ? 0.9 : 2.8) + phase) * (isMote ? 0.45 : 1.15);
        const flutterZ = Math.cos(elapsed * (isMote ? 0.75 : 2.3) + phase * 1.3) * (isMote ? 0.45 : 1.15);
        const verticalBob = isMote
          ? Math.sin(elapsed * 1.1 + phase) * 0.35
          : -fallRate * (0.65 + 0.55 * Math.sin(elapsed * 2.1 + phase));

        ox = wrapCoord(ox + (dirX * speed * spdMul + flutterX) * dt, spanXZ);
        oz = wrapCoord(oz + (dirZ * speed * spdMul + flutterZ) * dt, spanXZ);
        oy += verticalBob * dt;

        if (oy < 0.15) {
          oy += heightSpan;
        } else if (oy > heightSpan + 0.8) {
          oy -= heightSpan;
        }

        offsets[oIdx] = ox;
        offsets[oIdx + 1] = oy;
        offsets[oIdx + 2] = oz;
      }

      _pPos.set(anchor.x + ox, anchor.y + oy, anchor.z + oz);
      if (isMote) {
        const shimmer = 0.65 + 0.55 * Math.sin(elapsed * 3.1 + phase);
        _pEuler.set(elapsed * 0.4 + phase, elapsed * 0.6 + phase, 0);
        _pQuat.setFromEuler(_pEuler);
        _pScale.setScalar(scale * shimmer);
      } else {
        _pEuler.set(
          elapsed * spin + phase,
          elapsed * spin * 0.75 + phase * 1.4,
          elapsed * spin * 1.15
        );
        _pQuat.setFromEuler(_pEuler);
        _pScale.setScalar(scale);
      }
      _pMat.compose(_pPos, _pQuat, _pScale);
      pool.mesh.setMatrixAt(i, _pMat);
    }
    pool.mesh.instanceMatrix.needsUpdate = true;
  }

  // Freeze static world matrices once so Three.js skips recalculating ~800+ static transforms every frame
  group.updateMatrixWorld(true);
  const dynamicRoots = new Set<THREE.Object3D>([
    group,
    windParticleGroup,
    leafInst,
    twigInst,
    moteInst,
    roadPuddlesMesh,
  ]);
  group.traverse((obj) => {
    if (!dynamicRoots.has(obj)) {
      obj.matrixAutoUpdate = false;
    }
  });

  function setParticlesEnabled(enabled: boolean) {
    particlesEnabled = enabled;
    windParticleGroup.visible = enabled;
  }

  function update(
    elapsed: number,
    windStrength: number,
    roadWetness: number,
    nightGlow: number,
    weather?: WeatherMode,
    dt = 0.016,
    atmo?: AtmosphereState,
    anchorPos?: THREE.Vector3,
    lightActive = false,
    cameraPos?: THREE.Vector3,
    cameraForward?: THREE.Vector3,
    timeOfDay?: number,
    bikeLightPos?: THREE.Vector3,
    bikeLightDir?: THREE.Vector3,
    riderHeading?: number,
    disableFovCulling = false
  ) {
    // Infer weather from roadWetness if not explicitly provided
    const effectiveWeather: WeatherMode =
      weather ?? (roadWetness >= 0.95 ? 'storm' : roadWetness >= 0.6 ? 'rain' : roadWetness >= 0.15 ? 'fog' : 'clear');
    const daylight = atmo ? atmo.daylightFactor : 1 - nightGlow;

    // On Switchbacks ('procedural'), ignore everything behind the rider and cull scene objects to the 85-degree forward FOV cone
    // unless Free Cam is exploring the world freely (disableFovCulling = true)
    if (isProceduralRoute) {
      if (disableFovCulling) {
        roadMesh.geometry.setDrawRange(0, Infinity);
        for (let i = 0; i < fovCullTargets.length; i++) {
          fovCullTargets[i].obj.visible = true;
        }
      } else if (anchorPos) {
        const heading =
          riderHeading !== undefined
            ? riderHeading
            : cameraForward && cameraForward.lengthSq() > 1e-6
              ? Math.atan2(cameraForward.x, cameraForward.z)
              : track.spawnPoint.heading;

        // Skip all road surface & skirt triangles behind the rider
        const riderRoad = track.queryRoad(anchorPos.x, anchorPos.z);
        const totalSegs = Math.max(1, track.points.length - 1);
        const startSeg = Math.max(0, Math.min(totalSegs - 1, riderRoad.sampleIndex - 2));
        roadMesh.geometry.setDrawRange(
          startSeg * ROAD_INDICES_PER_SEGMENT,
          (totalSegs - startSeg) * ROAD_INDICES_PER_SEGMENT
        );

        // Cull spatial flora/wall chunks, checkpoint arches, farm gates, and distance signs outside the 85° forward FOV cone
        for (let i = 0; i < fovCullTargets.length; i++) {
          const target = fovCullTargets[i];
          target.obj.visible = isPointInRiderForwardFov(
            anchorPos.x,
            anchorPos.z,
            heading,
            target.x,
            target.z,
            PROCEDURAL_FORWARD_FOV_DEG,
            target.radius
          );
        }
      }
    }

    // Update procedural wind shader uniforms for all trees, trunks, bushes, grass & wildflowers
    const windState = computeProceduralWindState(effectiveWeather, windStrength, elapsed, daylight);
    windUniforms.uWindTime.value = elapsed;
    windUniforms.uWindStrength.value = windState.swayIntensity;
    windUniforms.uWindDir.value.set(windState.dirX, windState.dirZ);
    windUniforms.uWindGust.value = windState.gustFactor;

    // Update disableable procedural wind-blown leaves, twigs/debris & hot-day sun-motes
    if (particlesEnabled) {
      windParticleGroup.visible = true;
      const anchor = anchorPos ?? _defaultAnchor;
      stepWindPool(
        leafPool,
        windState.leafDensity,
        dt,
        elapsed,
        windState.dirX,
        windState.dirZ,
        windState.particleSpeed,
        0.72,
        26,
        7.5,
        anchor,
        false
      );
      stepWindPool(
        twigPool,
        windState.debrisDensity,
        dt,
        elapsed,
        windState.dirX,
        windState.dirZ,
        windState.particleSpeed * 1.18,
        1.15,
        24,
        6.2,
        anchor,
        false
      );
      motePartMat.opacity = 0.72 * windState.hotSunMotes;
      stepWindPool(
        motePool,
        windState.hotSunMotes,
        dt,
        elapsed,
        windState.dirX,
        windState.dirZ,
        0.75,
        0.0,
        20,
        5.2,
        anchor,
        true
      );
    } else {
      windParticleGroup.visible = false;
    }

    const rainIntensity =
      atmo !== undefined
        ? atmo.rainIntensity
        : effectiveWeather === 'storm'
          ? 1.0
          : effectiveWeather === 'rain'
            ? 0.72
            : 0.0;

    // Step dynamic puddle accumulation & wet-asphalt reflection parameters (plus hot-road heat mirage)
    puddleState = stepPuddleState(puddleState, effectiveWeather, roadWetness, rainIntensity, dt);
    syncRoadPuddleUniforms(
      roadPuddleUniforms,
      puddleState,
      elapsed,
      rainIntensity,
      nightGlow,
      atmo,
      effectiveWeather,
      lightActive
    );
    roadVergeBlend.update(puddleState.wetness);
    catEyeStuds.update(
      nightGlow,
      lightActive,
      cameraPos,
      cameraForward,
      timeOfDay,
      bikeLightPos,
      bikeLightDir
    );

    // Keep rigid flat puddle decal quads hidden: puddles render seamlessly on the continuous
    // road surface shader itself with zero hill-crest clipping or quad stitching lines.
    roadPuddlesMesh.visible = false;

    // Wet tarmac gets noticeably darker charcoal-slate (less bright grey) with controlled sheen
    roadMaterial.roughness = puddleState.asphaltRoughness;
    roadMaterial.metalness = THREE.MathUtils.lerp(0.05, 0.16, puddleState.wetness);
    const wetTint = THREE.MathUtils.lerp(1.0, 0.62, puddleState.wetness);
    roadMaterial.color.setRGB(wetTint, wetTint, wetTint + puddleState.wetness * 0.015);

    // Checkpoint lanterns glow warmly at dusk/night/fog
    const emissiveInt = 0.2 + nightGlow * 2.2;
    for (let i = 0; i < lanternMaterials.length; i++) {
      lanternMaterials[i].emissiveIntensity = emissiveInt;
    }

    // Distance marker & cliffside barrier retro-reflector readability at dusk/night/fog
    markerReflectorMat.emissiveIntensity = 0.15 + nightGlow * 1.85;
    barrierReflectorMat.emissiveIntensity = 0.18 + nightGlow * 1.9;
    const signGlow = nightGlow * 0.28;
    for (let i = 0; i < markerSignFaceMaterials.length; i++) {
      markerSignFaceMaterials[i].emissiveIntensity = signGlow;
    }
  }

  function setFeatureVisibility(layer: WorldFloraFeatureLayer, visible: boolean) {
    switch (layer) {
      case 'terrain':
        terrainLayerGroup.visible = visible;
        break;
      case 'treesAndBushes':
        treesAndBushesGroup.visible = visible;
        break;
      case 'grassAndFlowers':
        grassAndFlowersGroup.visible = visible;
        break;
      case 'roadDetails':
        roadDetailsGroup.visible = visible;
        break;
      case 'particles':
        setParticlesEnabled(visible);
        break;
    }
  }

  function setFlickerDebugEnabled(enabled: boolean) {
    roadVergeBlend.setDebugHighlight(enabled);
    catEyeStuds.setDebugHighlight(enabled);
    shoulderDebrisSystem?.setDebugHighlight(enabled);
    if (tarmacDebrisMat) {
      if (enabled) {
        tarmacDebrisMat.color.setHex(0xff66dd);
        tarmacDebrisMat.emissive.setHex(0xff33cc);
        tarmacDebrisMat.emissiveIntensity = 1.45;
      } else {
        tarmacDebrisMat.color.setHex(0xffffff);
        tarmacDebrisMat.emissive.setHex(0x000000);
        tarmacDebrisMat.emissiveIntensity = 1.0;
      }
    }
  }

  return {
    group,
    roadMaterial,
    roadPuddlesMesh,
    lanternMaterials,
    treeAnchors,
    roadsideEdgeProfile,
    sampleTerrainMeshHeight: sampleMeshHeight,
    getPuddleState: () => puddleState,
    setParticlesEnabled,
    setFeatureVisibility,
    setFlickerDebugEnabled,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
