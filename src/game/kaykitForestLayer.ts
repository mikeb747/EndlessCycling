import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createStylizedForestFallbackGeometries,
  type LoadedAssetPack,
  type LoadedGltfPrototype,
} from './assetPacks';
import {
  hash2D,
  isPointInRiderForwardFov,
  PROCEDURAL_FORWARD_FOV_DEG,
  ROAD_HALF_WIDTH,
  WALL_OFFSET,
  type TrackData,
} from './track';
import {
  computeBoulderPlacement,
  computeRouteRoadsideEdgeProfile,
  evaluateSmallFloraPlacement,
  type RouteRoadsideEdgeProfile,
} from './terrainPlacementRules';
import { isHighlandRoute } from './biomes';
import type { GraphicsConfig, RouteId } from './types';

export interface KayKitForestLayer {
  group: THREE.Group;
  applyLoadedPack: (pack: LoadedAssetPack) => void;
  setVisible: (visible: boolean) => void;
  updateFovCulling: (
    riderX: number,
    riderZ: number,
    riderHeading: number,
    disableFovCulling?: boolean
  ) => void;
  getStats: () => {
    gltfInstances: number;
    stylizedTreeInstances: number;
    drawCallCount: number;
  };
  dispose: () => void;
}

export interface PlacementSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  quaternion?: THREE.Quaternion;
  variantSeed: number;
  tintHex: number;
  nearRoad: boolean;
}

interface BiomeForestTintProfile {
  bushTints: readonly number[];
  grassTints: readonly number[];
  rockTints: readonly number[];
  pineTints: readonly number[];
  oakTints: readonly number[];
  birchTints: readonly number[];
  logTint: number;
}

const BIOME_TINT_PROFILES: Record<RouteId, BiomeForestTintProfile> = {
  dales: {
    bushTints: [0xe8f5dc, 0xd8edc8, 0xf2f7e4, 0xcce4bd],
    grassTints: [0xeaf5d8, 0xdcf0c8, 0xf4f8df],
    rockTints: [0xe6e4da, 0xd8d7ce, 0xcacbc2],
    pineTints: [0x2d6d34, 0x367d39, 0x255d2c],
    oakTints: [0x42963a, 0x52a840, 0x378232],
    birchTints: [0x6cb848, 0x7dc652, 0x59a63d],
    logTint: 0x6b4f39,
  },
  coastal: {
    bushTints: [0xf4ebd0, 0xe8e0b8, 0xdbe8c8, 0xf5e3a6],
    grassTints: [0xf0ecd0, 0xe4e8c4, 0xf5f0c8],
    rockTints: [0xf2eee4, 0xe3dfd2, 0xd6d4c8],
    pineTints: [0x346a45, 0x3f784c, 0x2a5a3a],
    oakTints: [0x4c8a4f, 0x5d9a54, 0x3e7744],
    birchTints: [0x75ad5c, 0x89bd66, 0x61994e],
    logTint: 0x7a6856,
  },
  highland: {
    bushTints: [0xdccde6, 0xcfdcc8, 0xd4c3dc, 0xc8d4c2],
    grassTints: [0xd8d6c4, 0xd4c9dc, 0xcdd6c0],
    rockTints: [0xcad0d6, 0xb8c0c8, 0xd6dce0],
    pineTints: [0x224b2e, 0x2b5a34, 0x1b3e26],
    oakTints: [0x345f39, 0x416c40, 0x2c5231],
    birchTints: [0x587f4b, 0x6a9054, 0x496d3f],
    logTint: 0x57483c,
  },
  highland_night: {
    bushTints: [0xdccde6, 0xcfdcc8, 0xd4c3dc, 0xc8d4c2],
    grassTints: [0xd8d6c4, 0xd4c9dc, 0xcdd6c0],
    rockTints: [0xcad0d6, 0xb8c0c8, 0xd6dce0],
    pineTints: [0x224b2e, 0x2b5a34, 0x1b3e26],
    oakTints: [0x345f39, 0x416c40, 0x2c5231],
    birchTints: [0x587f4b, 0x6a9054, 0x496d3f],
    logTint: 0x57483c,
  },
  autumn: {
    bushTints: [0xffd8b2, 0xf7c598, 0xffe4b8, 0xf0b892],
    grassTints: [0xf5dfb8, 0xeed0a4, 0xf8e7c4],
    rockTints: [0xe6dcd0, 0xd8cec2, 0xcac0b4],
    pineTints: [0x3d5c32, 0x4b6b38, 0x324d29],
    oakTints: [0xd45c26, 0xe39428, 0xc23e24, 0xe6b432],
    birchTints: [0xebb636, 0xf5ca48, 0xde9a2c],
    logTint: 0x63442e,
  },
  procedural: {
    bushTints: [0xe2f2d6, 0xd6e8c8, 0xeaf4dc],
    grassTints: [0xe4f0d0, 0xd8e8c2, 0xecf4d8],
    rockTints: [0xd6dce2, 0xc6ced6, 0xe2e6ea],
    pineTints: [0x265b2f, 0x306d35, 0x1e4c26],
    oakTints: [0x3b8038, 0x4b923e, 0x316f30],
    birchTints: [0x61a847, 0x74ba52, 0x51963c],
    logTint: 0x644a36,
  },
  downtown: {
    bushTints: [0xdff2d2],
    grassTints: [0xe2f2d4],
    rockTints: [0xd8dce0],
    pineTints: [0x38783a],
    oakTints: [0x4c9640],
    birchTints: [0x64ad4a],
    logTint: 0x68503c,
  },
  winter: {
    bushTints: [0xeaf4fc, 0xdcebf7, 0xf2f8ff, 0xd4e5f2],
    grassTints: [0xe6f1fa, 0xd8e8f5, 0xf0f7fc],
    rockTints: [0xdce5ee, 0xc8d5e2, 0xe8f0f7],
    pineTints: [0x1c4534, 0x24543f, 0x153628],
    oakTints: [0x3c584e, 0x4d6b5f, 0x2e4a42],
    birchTints: [0x6f8b88, 0x829d9a, 0x5d7a77],
    logTint: 0x5c5048,
  },
  test: {
    bushTints: [0xe2f2d6, 0xd4e8c6, 0xeaf4dc],
    grassTints: [0xe4f0d2, 0xd8e8c4, 0xecf4da],
    rockTints: [0xd6dce2, 0xc8d0d8, 0xe2e6ea],
    pineTints: [0x2a6634, 0x35783c, 0x22562b],
    oakTints: [0x3e8c3c, 0x4e9e44, 0x347a34],
    birchTints: [0x64b04c, 0x76c056, 0x549c40],
    logTint: 0x664d38,
  },
};

/**
 * Generates deterministic, terrain-rule-compliant placements for KayKit bushes, grass tufts,
 * grounded rocks/boulders, multi-species stylized trees, and fallen logs across countryside routes.
 */
export function generateCountrysidePlacements(
  track: TrackData,
  graphics: GraphicsConfig,
  sampleMeshHeight: (x: number, z: number) => number,
  providedEdgeProfile?: RouteRoadsideEdgeProfile
) {
  const density = graphics.floraDensity;
  const isProcedural = track.routeId === 'procedural';
  const isCoastal = track.routeId === 'coastal';
  const isDales = track.routeId === 'dales';
  const isWinter = track.routeId === 'winter';
  const waterMinY = track.biome.waterBody ? track.biome.waterBody.waterLevelY + 0.6 : -999;
  const tints = BIOME_TINT_PROFILES[track.routeId] ?? BIOME_TINT_PROFILES.dales;
  const pts = track.points;
  const n = pts.length;
  const edgeProfile =
    providedEdgeProfile ?? computeRouteRoadsideEdgeProfile(track, sampleMeshHeight);

  const bushes: PlacementSample[] = [];
  const grasses: PlacementSample[] = [];
  const rocks: PlacementSample[] = [];
  const pines: PlacementSample[] = [];
  const oaks: PlacementSample[] = [];
  const birches: PlacementSample[] = [];
  const logs: PlacementSample[] = [];

  const isClearOfCoastalVillage = (x: number, z: number): boolean => {
    if (!isCoastal) return true;
    // Exclude John o' Groats village terrace + front yard (houses face west from x=-21.8 to -13.2, z=83..131)
    if (x > -29 && x < -4 && z > 76 && z < 136) return false;
    // Exclude harbour cove & quay apron seaward of the coastal road
    if (x > -84 && x < -44 && z > 74 && z < 142) return false;
    // Exclude Keiss Castle ruin headland
    if (x > -68 && x < -40 && z > -238 && z < -210) return false;
    return true;
  };

  const isClearOfRoad = (x: number, z: number, minClearance: number): boolean => {
    if (isCoastal && x < -26) return false;
    if (!isClearOfCoastalVillage(x, z)) return false;
    const rq = track.queryRoad(x, z);
    return rq.distance >= minClearance;
  };

  // 1. Roadside & outer verge KayKit Bushes, Grass Clusters, and Grounded Boulders along the route
  const step = isProcedural ? 2 : Math.max(2, Math.round(3 / Math.max(0.55, density)));
  for (let i = 0; i < n; i += step) {
    const pt = pts[i];
    for (const side of [-1, 1] as const) {
      const salt = side < 0 ? 17 : 53;
      const r0 = hash2D(i * 1.37, salt);
      const edge = side < 0 ? edgeProfile.left[i] : edgeProfile.right[i];
      const hasWall = edge.mode === 'wall';
      const hasNarrowBarrier = edge.mode === 'narrow-barrier';

      // KayKit Bush cluster:
      // - Never placed on sheer cliff barriers or hidden small behind a stone wall!
      // - Behind stone walls: only taller hedgerow-scale shrubs (rising visibly above 1.28m coping stones)
      //   tucked tight behind the wall line.
      // - On open wall-free verges: varied bushes strictly within near-road visibility range.
      if (!hasNarrowBarrier && r0 < 0.68 * density) {
        const scale = hasWall
          ? 1.52 + hash2D(i, salt + 11) * 0.42 // ~1.82m..2.38m tall hedgerow crowning over stone wall
          : 0.85 + hash2D(i, salt + 11) * 0.72;
        const dist = hasWall
          ? edge.offset + 1.05 + hash2D(i, salt + 3) * (isDales ? 1.2 : 1.9)
          : ROAD_HALF_WIDTH + 1.45 + hash2D(i, salt + 3) * (isDales ? 3.8 : 5.4);
        const bx = pt.x + pt.rx * side * dist;
        const bz = pt.z + pt.rz * side * dist;
        if (!(isCoastal && bx < -26) && isClearOfCoastalVillage(bx, bz)) {
          const rq = track.queryRoad(bx, bz);
          const actualLat = Math.abs(rq.lateralOffset);
          const actualEdge =
            rq.lateralOffset < 0
              ? edgeProfile.left[rq.sampleIndex]
              : edgeProfile.right[rq.sampleIndex];
          if (rq.distance >= ROAD_HALF_WIDTH + 1.35) {
            const minBushY = Math.min(
              sampleMeshHeight(bx, bz),
              sampleMeshHeight(bx + 0.65, bz),
              sampleMeshHeight(bx - 0.65, bz),
              sampleMeshHeight(bx, bz + 0.65),
              sampleMeshHeight(bx, bz - 0.65)
            );
            const bushDecision = evaluateSmallFloraPlacement({
              assetClass: actualEdge.mode === 'wall' ? 'hedgerow' : 'small',
              routeId: track.routeId,
              lateralDistance: actualLat,
              edgeMode: actualEdge.mode,
              edgeOffset: actualEdge.offset,
              assetHeightMeters: scale * 1.18,
              dropBelowRoad: actualEdge.roadEdgeY - minBushY,
            });
            if (bushDecision.allowed && minBushY >= waterMinY) {
              bushes.push({
                x: bx,
                y: minBushY - 0.08,
                z: bz,
                yaw: hash2D(i, salt + 7) * Math.PI * 2,
                scale,
                variantSeed: hash2D(i, salt + 13),
                tintHex:
                  tints.bushTints[Math.floor(hash2D(i, salt + 19) * tints.bushTints.length)],
                nearRoad: true,
              });
            }
          }
        }
      }

      // KayKit Grass tufts:
      // - Strictly on the visible road-side verge when a stone wall is present (NEVER behind walls!).
      // - Tightly near the road on open verges (never scattered far into distant fields!).
      // - Skipped on Winter (snowbanks & frosted verge replace green summer grass tufts).
      const grassPerStep = isWinter ? 0 : graphics.quality === 'low' ? 1 : 2;
      const maxGrassLat =
        hasWall || hasNarrowBarrier
          ? edge.offset - (hasWall ? 0.68 : 0.45)
          : ROAD_HALF_WIDTH + (isDales ? 3.4 : 4.0);
      const minGrassLat = ROAD_HALF_WIDTH + 0.48;
      if (grassPerStep > 0 && maxGrassLat > minGrassLat + 0.15) {
        for (let g = 0; g < grassPerStep; g++) {
          if (hash2D(i * 3 + g, salt + 23) > 0.78 * density) continue;
          const dist = minGrassLat + hash2D(i * 3 + g, salt + 29) * (maxGrassLat - minGrassLat);
          const gx = pt.x + pt.rx * side * dist + pt.tx * (hash2D(i + g, salt + 31) - 0.5) * 3.2;
          const gz = pt.z + pt.rz * side * dist + pt.tz * (hash2D(i + g, salt + 37) - 0.5) * 3.2;
          const rq = track.queryRoad(gx, gz);
          if (isCoastal && gx < -26) continue;
          const actualLat = Math.abs(rq.lateralOffset);
          const actualEdge =
            rq.lateralOffset < 0
              ? edgeProfile.left[rq.sampleIndex]
              : edgeProfile.right[rq.sampleIndex];
          const gy = sampleMeshHeight(gx, gz);
          const grassDecision = evaluateSmallFloraPlacement({
            assetClass: 'micro',
            routeId: track.routeId,
            lateralDistance: actualLat,
            edgeMode: actualEdge.mode,
            edgeOffset: actualEdge.offset,
            dropBelowRoad: actualEdge.roadEdgeY - gy,
          });
          if (grassDecision.allowed) {
            grasses.push({
              x: gx,
              y: gy - 0.04,
              z: gz,
              yaw: hash2D(i * 5 + g, salt + 41) * Math.PI * 2,
              scale: 0.75 + hash2D(i * 5 + g, salt + 43) * 0.75,
              variantSeed: hash2D(i * 5 + g, salt + 47),
              tintHex:
                tints.grassTints[Math.floor(hash2D(i + g, salt + 53) * tints.grassTints.length)],
              nearRoad: true,
            });
          }
        }
      }

      // KayKit Rocks & Boulders (multi-point footprint grounding + deep settling + slope tilt!)
      const rockChance =
        isHighlandRoute(track.routeId) || isProcedural
          ? 0.62 * density
          : isCoastal
            ? 0.48 * density
            : 0.30 * density;
      if (hash2D(i, salt + 61) < rockChance) {
        const rockBaseOffset = hasWall
          ? edge.offset + 2.1
          : hasNarrowBarrier
            ? edge.offset + 3.2
            : ROAD_HALF_WIDTH + 3.0;
        const dist = rockBaseOffset + hash2D(i, salt + 67) * 23.0;
        const rx = pt.x + pt.rx * side * dist;
        const rz = pt.z + pt.rz * side * dist;
        if (isClearOfRoad(rx, rz, Math.max(ROAD_HALF_WIDTH + 2.4, edge.offset + 1.6))) {
          const variantSeed = hash2D(i, salt + 79);
          const scale = 0.68 + hash2D(i, salt + 73) * 1.08;
          const yaw = hash2D(i, salt + 71) * Math.PI * 2;
          // KayKit rock variants in manifest span 1.35m (Rock_1) to 3.15m (Rock_3) sorted by index
          const nominalHeight = 1.4 + variantSeed * 1.75;
          const nominalRadius = nominalHeight * 0.56;
          const boulder = computeBoulderPlacement({
            x: rx,
            z: rz,
            yaw,
            scale,
            nominalHeight,
            nominalRadius,
            sampleHeight: sampleMeshHeight,
          });
          if (boulder.valid && boulder.y >= waterMinY - 0.4) {
            rocks.push({
              x: boulder.x,
              y: boulder.y,
              z: boulder.z,
              yaw,
              scale,
              scaleX: boulder.scaleX,
              scaleY: boulder.scaleY,
              scaleZ: boulder.scaleZ,
              quaternion: boulder.quaternion,
              variantSeed,
              tintHex:
                tints.rockTints[Math.floor(hash2D(i, salt + 83) * tints.rockTints.length)],
              nearRoad: dist < 18,
            });
          }
        }
      }

      // Stylized multi-species forest trees (Pines, Broad Oaks, Silver Birches)
      const treeChance = isWinter ? 0.72 * density : isProcedural ? 0.56 * density : 0.62 * density;
      if (hash2D(i, salt + 97) < treeChance) {
        const dist = WALL_OFFSET + 3.2 + hash2D(i, salt + 101) * 34.0;
        const tx = pt.x + pt.rx * side * dist;
        const tz = pt.z + pt.rz * side * dist;
        if (isClearOfRoad(tx, tz, WALL_OFFSET + 2.6)) {
          const speciesRoll = hash2D(i, salt + 107);
          const scale = 0.85 + hash2D(i, salt + 109) * 0.65;
          const yaw = hash2D(i, salt + 113) * Math.PI * 2;
          const ty = sampleMeshHeight(tx, tz) - 0.14;
          if (ty < waterMinY) continue;
          const nearRoad = dist < 24;

          // Winter favors alpine pines; Highland & Switchbacks favor pines; Autumn favors oaks & golden birches
          const pineThreshold =
            isWinter
              ? 0.68
              : isHighlandRoute(track.routeId) || isProcedural
                ? 0.58
                : track.routeId === 'autumn'
                  ? 0.22
                  : 0.36;
          const birchThreshold =
            pineThreshold + (isWinter ? 0.18 : track.routeId === 'autumn' ? 0.32 : 0.26);

          if (speciesRoll < pineThreshold) {
            pines.push({
              x: tx,
              y: ty,
              z: tz,
              yaw,
              scale,
              variantSeed: hash2D(i, salt + 127),
              tintHex:
                tints.pineTints[Math.floor(hash2D(i, salt + 131) * tints.pineTints.length)],
              nearRoad,
            });
          } else if (speciesRoll < birchThreshold) {
            birches.push({
              x: tx,
              y: ty,
              z: tz,
              yaw,
              scale,
              variantSeed: hash2D(i, salt + 137),
              tintHex:
                tints.birchTints[Math.floor(hash2D(i, salt + 139) * tints.birchTints.length)],
              nearRoad,
            });
          } else {
            oaks.push({
              x: tx,
              y: ty,
              z: tz,
              yaw,
              scale,
              variantSeed: hash2D(i, salt + 149),
              tintHex:
                tints.oakTints[Math.floor(hash2D(i, salt + 151) * tints.oakTints.length)],
              nearRoad,
            });
          }
        }
      }

      // Occasional fallen mossy woodland log: small low prop, ONLY on visible open wall-free verges
      // near the road (never hidden behind stone walls or scattered 35m away in distant meadows!)
      if (edge.mode === 'none' && hash2D(i, salt + 163) < 0.12 * density) {
        const logDist = ROAD_HALF_WIDTH + 2.1 + hash2D(i, salt + 167) * (isDales ? 3.6 : 4.6);
        const lx = pt.x + pt.rx * side * logDist;
        const lz = pt.z + pt.rz * side * logDist;
        if (!(isCoastal && lx < -26)) {
          const rq = track.queryRoad(lx, lz);
          const actualLat = Math.abs(rq.lateralOffset);
          const actualEdge =
            rq.lateralOffset < 0
              ? edgeProfile.left[rq.sampleIndex]
              : edgeProfile.right[rq.sampleIndex];
          if (rq.distance >= ROAD_HALF_WIDTH + 1.9) {
            const logYaw = hash2D(i, salt + 173) * Math.PI * 2;
            const logScale = 0.8 + hash2D(i, salt + 179) * 0.42;
            const halfSpan = 1.15 * logScale;
            const ly = Math.min(
              sampleMeshHeight(lx, lz),
              sampleMeshHeight(lx + Math.cos(logYaw) * halfSpan, lz + Math.sin(logYaw) * halfSpan),
              sampleMeshHeight(lx - Math.cos(logYaw) * halfSpan, lz - Math.sin(logYaw) * halfSpan)
            );
            const logDecision = evaluateSmallFloraPlacement({
              assetClass: 'small',
              routeId: track.routeId,
              lateralDistance: actualLat,
              edgeMode: actualEdge.mode,
              edgeOffset: actualEdge.offset,
              assetHeightMeters: 0.45 * logScale,
              dropBelowRoad: actualEdge.roadEdgeY - ly,
            });
            if (logDecision.allowed && ly >= waterMinY) {
              logs.push({
                x: lx,
                y: ly - 0.08,
                z: lz,
                yaw: logYaw,
                scale: logScale,
                variantSeed: hash2D(i, salt + 181),
                tintHex: tints.logTint,
                nearRoad: true,
              });
            }
          }
        }
      }
    }
  }

  return { bushes, grasses, rocks, pines, oaks, birches, logs };
}

function buildInstancedBatchesFromPrototypes(
  samples: PlacementSample[],
  prototypes: LoadedGltfPrototype[],
  castShadowNear: boolean,
  receiveShadow: boolean,
  targetGroup: THREE.Group,
  outMeshes: THREE.InstancedMesh[],
  fovTargets: Array<{ obj: THREE.Object3D; x: number; z: number; radius: number }>,
  isProcedural: boolean
): number {
  if (samples.length === 0 || prototypes.length === 0) return 0;

  // Bucket samples across loaded GLTF variants for maximum visual variety in minimal draw calls
  const buckets: PlacementSample[][] = prototypes.map(() => []);
  for (const s of samples) {
    const idx = Math.min(prototypes.length - 1, Math.floor(s.variantSeed * prototypes.length));
    buckets[idx].push(s);
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let totalInstances = 0;

  for (let b = 0; b < buckets.length; b++) {
    const list = buckets[b];
    if (list.length === 0) continue;
    const proto = prototypes[b];
    const inst = new THREE.InstancedMesh(proto.geometry, proto.material, list.length);
    inst.name = `KayKit_${proto.id}`;
    inst.castShadow = castShadowNear && list.some((item) => item.nearRoad);
    inst.receiveShadow = receiveShadow;

    let sumX = 0;
    let sumZ = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      dummy.position.set(s.x, s.y, s.z);
      if (s.quaternion) {
        dummy.quaternion.copy(s.quaternion);
      } else {
        dummy.rotation.set(0, s.yaw, 0);
      }
      dummy.scale.set(
        s.scaleX ?? s.scale,
        s.scaleY ?? s.scale,
        s.scaleZ ?? s.scale
      );
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.setHex(s.tintHex);
      inst.setColorAt(i, color);
      sumX += s.x;
      sumZ += s.z;
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();

    targetGroup.add(inst);
    outMeshes.push(inst);
    totalInstances += list.length;

    if (isProcedural && inst.boundingSphere) {
      fovTargets.push({
        obj: inst,
        x: sumX / list.length,
        z: sumZ / list.length,
        radius: Math.max(40, inst.boundingSphere.radius),
      });
    }
  }

  return totalInstances;
}

export function createKayKitForestLayer(
  track: TrackData,
  graphics: GraphicsConfig,
  sampleMeshHeight: (x: number, z: number) => number,
  initialPack: LoadedAssetPack | null,
  roadsideEdgeProfile?: RouteRoadsideEdgeProfile
): KayKitForestLayer {
  const group = new THREE.Group();
  group.name = `KayKitForestLayer_${track.routeId}`;

  const isProcedural = track.routeId === 'procedural';
  const placements = generateCountrysidePlacements(
    track,
    graphics,
    sampleMeshHeight,
    roadsideEdgeProfile
  );
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const gltfMeshes: THREE.InstancedMesh[] = [];
  const stylizedTreeMeshes: THREE.InstancedMesh[] = [];
  const fovTargets: Array<{ obj: THREE.Object3D; x: number; z: number; radius: number }> = [];

  const gltfSubGroup = new THREE.Group();
  gltfSubGroup.name = 'KayKitGltfProps';
  group.add(gltfSubGroup);

  const treeSubGroup = new THREE.Group();
  treeSubGroup.name = 'StylizedMultiSpeciesTrees';
  group.add(treeSubGroup);

  let gltfInstanceCount = 0;
  let stylizedTreeInstanceCount = 0;

  // Build stylized multi-species instanced trees (Pine, Birch, Broad Oak, Fallen Logs)
  // Low-poly flat/faceted silhouettes (~68-110 tris per tree) -> high variety + high FPS!
  const treeGeos = createStylizedForestFallbackGeometries();
  ownedGeometries.push(
    treeGeos.pineTrunk,
    treeGeos.pineCanopy,
    treeGeos.birchTrunk,
    treeGeos.birchCanopy,
    treeGeos.oakTrunk,
    treeGeos.oakCanopy,
    treeGeos.fallenLog
  );

  const isWinter = track.routeId === 'winter';
  const darkBarkMat = new THREE.MeshStandardMaterial({
    color: 0x5d4330,
    roughness: 0.92,
    metalness: 0.0,
    flatShading: true,
  });
  const birchBarkMat = new THREE.MeshStandardMaterial({
    color: 0xe6e1d6,
    roughness: 0.86,
    metalness: 0.0,
    flatShading: true,
  });
  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.0,
    flatShading: true,
  });
  const logMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    flatShading: true,
  });
  ownedMaterials.push(darkBarkMat, birchBarkMat, foliageMat, logMat);

  // On Winter route: drape crisp upward-facing frost on foliage/logs AND perch sculpted physical snow caps
  // atop Pine, Birch, and Oak crowns so every tree top unmistakably carries winter snowfall!
  let winterSnowCapMat: THREE.MeshStandardMaterial | null = null;
  let pineSnowCapGeo: THREE.BufferGeometry | null = null;
  let birchSnowCapGeo: THREE.BufferGeometry | null = null;
  let oakSnowCapGeo: THREE.BufferGeometry | null = null;

  if (isWinter) {
    foliageMat.customProgramCacheKey = () => 'kaykit-winter-foliage-frost-v1';
    foliageMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vKkWorldNormal;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vec3 kkN = objectNormal;
           #ifdef USE_INSTANCING
             kkN = mat3(instanceMatrix) * kkN;
           #endif
           vKkWorldNormal = normalize(mat3(modelMatrix) * kkN);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vKkWorldNormal;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float kkSnow = smoothstep(0.28, 0.72, normalize(vKkWorldNormal).y);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.94, 1.0), kkSnow * 0.86);`
        );
    };

    winterSnowCapMat = new THREE.MeshStandardMaterial({
      color: 0xf4f9ff,
      roughness: 0.84,
      metalness: 0.0,
      flatShading: true,
    });
    ownedMaterials.push(winterSnowCapMat);

    // Sculpted 3-tier alpine pine snow caps perched over each spruce bough tier
    const pCap1 = new THREE.ConeGeometry(1.48, 1.25, 7, 1).toNonIndexed();
    pCap1.translate(0, 3.48, 0);
    const pCap2 = new THREE.ConeGeometry(1.18, 1.22, 7, 1).toNonIndexed();
    pCap2.rotateY(0.45);
    pCap2.translate(0, 4.92, 0);
    const pCap3 = new THREE.ConeGeometry(0.84, 1.32, 7, 1).toNonIndexed();
    pCap3.rotateY(0.9);
    pCap3.translate(0, 6.12, 0);
    pineSnowCapGeo = mergeGeometries([pCap1, pCap2, pCap3], false)!;
    pCap1.dispose();
    pCap2.dispose();
    pCap3.dispose();
    pineSnowCapGeo.computeVertexNormals();

    // Sculpted snow pillow caps atop Birch twin crowns
    const bCap1 = new THREE.SphereGeometry(1.18, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.52).toNonIndexed();
    bCap1.scale(1.06, 0.62, 0.98);
    bCap1.translate(0, 5.98, 0);
    const bCap2 = new THREE.SphereGeometry(0.82, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.52).toNonIndexed();
    bCap2.scale(1.02, 0.58, 0.96);
    bCap2.translate(0.75, 4.86, 0.2);
    birchSnowCapGeo = mergeGeometries([bCap1, bCap2], false)!;
    bCap1.dispose();
    bCap2.dispose();
    birchSnowCapGeo.computeVertexNormals();

    // Sculpted snow dome caps atop Broad Oak 3-lobe crown
    const oCapA = new THREE.SphereGeometry(1.62, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5).toNonIndexed();
    oCapA.scale(1.18, 0.54, 1.12);
    oCapA.translate(0.08, 4.92, 0);
    const oCapB = new THREE.SphereGeometry(1.08, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.5).toNonIndexed();
    oCapB.scale(1.08, 0.52, 1.04);
    oCapB.translate(-1.12, 4.02, 0.25);
    const oCapC = new THREE.SphereGeometry(1.04, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.5).toNonIndexed();
    oCapC.scale(1.06, 0.52, 1.04);
    oCapC.translate(1.05, 4.14, -0.35);
    oakSnowCapGeo = mergeGeometries([oCapA, oCapB, oCapC], false)!;
    oCapA.dispose();
    oCapB.dispose();
    oCapC.dispose();
    oakSnowCapGeo.computeVertexNormals();

    ownedGeometries.push(pineSnowCapGeo, birchSnowCapGeo, oakSnowCapGeo);
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const populatePairedTreeSpecies = (
    name: string,
    list: PlacementSample[],
    trunkGeo: THREE.BufferGeometry,
    trunkMat: THREE.Material,
    canopyGeo: THREE.BufferGeometry,
    canopyMat: THREE.Material,
    snowCapGeo: THREE.BufferGeometry | null = null
  ) => {
    if (list.length === 0) return;
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, list.length);
    trunkInst.name = `${name}_Trunks`;
    canopyInst.name = `${name}_Canopies`;
    trunkInst.castShadow = graphics.treeCastShadow;
    trunkInst.receiveShadow = true;
    canopyInst.castShadow = graphics.treeCastShadow;
    canopyInst.receiveShadow = true;

    const snowInst =
      snowCapGeo && winterSnowCapMat
        ? new THREE.InstancedMesh(snowCapGeo, winterSnowCapMat, list.length)
        : null;
    if (snowInst) {
      snowInst.name = `${name}_SnowCaps`;
      snowInst.castShadow = false;
      snowInst.receiveShadow = true;
    }

    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.scale, s.scale * (0.94 + s.variantSeed * 0.16), s.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      canopyInst.setMatrixAt(i, dummy.matrix);
      if (snowInst) snowInst.setMatrixAt(i, dummy.matrix);
      color.setHex(s.tintHex);
      canopyInst.setColorAt(i, color);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingSphere();
    trunkInst.matrixAutoUpdate = false;
    canopyInst.matrixAutoUpdate = false;
    trunkInst.updateMatrix();
    canopyInst.updateMatrix();

    treeSubGroup.add(trunkInst, canopyInst);
    stylizedTreeMeshes.push(trunkInst, canopyInst);
    if (snowInst) {
      snowInst.instanceMatrix.needsUpdate = true;
      snowInst.computeBoundingSphere();
      snowInst.matrixAutoUpdate = false;
      snowInst.updateMatrix();
      treeSubGroup.add(snowInst);
      stylizedTreeMeshes.push(snowInst);
    }
    stylizedTreeInstanceCount += list.length;
  };

  populatePairedTreeSpecies(
    'StylizedPine',
    placements.pines,
    treeGeos.pineTrunk,
    darkBarkMat,
    treeGeos.pineCanopy,
    foliageMat,
    pineSnowCapGeo
  );
  populatePairedTreeSpecies(
    'StylizedBirch',
    placements.birches,
    treeGeos.birchTrunk,
    birchBarkMat,
    treeGeos.birchCanopy,
    foliageMat,
    birchSnowCapGeo
  );
  populatePairedTreeSpecies(
    'StylizedOak',
    placements.oaks,
    treeGeos.oakTrunk,
    darkBarkMat,
    treeGeos.oakCanopy,
    foliageMat,
    oakSnowCapGeo
  );

  if (placements.logs.length > 0) {
    const logInst = new THREE.InstancedMesh(treeGeos.fallenLog, logMat, placements.logs.length);
    logInst.name = 'StylizedFallenLogs';
    logInst.castShadow = graphics.bushCastShadow;
    logInst.receiveShadow = true;
    for (let i = 0; i < placements.logs.length; i++) {
      const s = placements.logs[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      logInst.setMatrixAt(i, dummy.matrix);
      color.setHex(s.tintHex);
      logInst.setColorAt(i, color);
    }
    logInst.instanceMatrix.needsUpdate = true;
    if (logInst.instanceColor) logInst.instanceColor.needsUpdate = true;
    logInst.computeBoundingSphere();
    logInst.matrixAutoUpdate = false;
    logInst.updateMatrix();
    treeSubGroup.add(logInst);
    stylizedTreeMeshes.push(logInst);
    stylizedTreeInstanceCount += placements.logs.length;
  }

  let disposed = false;

  function clearGltfMeshes() {
    for (const m of gltfMeshes) {
      gltfSubGroup.remove(m);
      m.dispose();
    }
    gltfMeshes.length = 0;
    fovTargets.length = 0;
    gltfInstanceCount = 0;
  }

  function applyLoadedPack(pack: LoadedAssetPack) {
    if (disposed || pack.totalLoaded === 0) return;
    clearGltfMeshes();

    // 1. Uploaded KayKit Forest Bushes (5 variants, shared forest_texture.png)
    gltfInstanceCount += buildInstancedBatchesFromPrototypes(
      placements.bushes,
      pack.byCategory.bush,
      graphics.bushCastShadow,
      true,
      gltfSubGroup,
      gltfMeshes,
      fovTargets,
      isProcedural
    );

    // 2. Uploaded KayKit Forest Grass Tufts (6 variants, no shadow casting for peak FPS)
    gltfInstanceCount += buildInstancedBatchesFromPrototypes(
      placements.grasses,
      pack.byCategory.grass,
      false,
      true,
      gltfSubGroup,
      gltfMeshes,
      fovTargets,
      isProcedural
    );

    // 3. Uploaded KayKit Forest Rocks & Boulders (9 variants across Rock_1/2/3)
    gltfInstanceCount += buildInstancedBatchesFromPrototypes(
      placements.rocks,
      pack.byCategory.rock,
      graphics.treeCastShadow,
      true,
      gltfSubGroup,
      gltfMeshes,
      fovTargets,
      isProcedural
    );

    // 4. Optional uploaded KayKit Trees / Logs if the user adds them to manifest.json later
    if (pack.byCategory.conifer.length > 0) {
      gltfInstanceCount += buildInstancedBatchesFromPrototypes(
        placements.pines,
        pack.byCategory.conifer,
        graphics.treeCastShadow,
        true,
        gltfSubGroup,
        gltfMeshes,
        fovTargets,
        isProcedural
      );
    }
    if (pack.byCategory.deciduous.length > 0) {
      gltfInstanceCount += buildInstancedBatchesFromPrototypes(
        placements.oaks,
        pack.byCategory.deciduous,
        graphics.treeCastShadow,
        true,
        gltfSubGroup,
        gltfMeshes,
        fovTargets,
        isProcedural
      );
    }
    if (pack.byCategory.log.length > 0) {
      gltfInstanceCount += buildInstancedBatchesFromPrototypes(
        placements.logs,
        pack.byCategory.log,
        graphics.bushCastShadow,
        true,
        gltfSubGroup,
        gltfMeshes,
        fovTargets,
        isProcedural
      );
    }
  }

  if (initialPack && initialPack.totalLoaded > 0) {
    applyLoadedPack(initialPack);
  }

  return {
    group,
    applyLoadedPack,
    setVisible: (visible: boolean) => {
      group.visible = visible;
    },
    updateFovCulling: (
      riderX: number,
      riderZ: number,
      riderHeading: number,
      disableFovCulling = false
    ) => {
      if (!isProcedural || !group.visible) return;
      for (let i = 0; i < fovTargets.length; i++) {
        const t = fovTargets[i];
        t.obj.visible = disableFovCulling
          ? true
          : isPointInRiderForwardFov(
              riderX,
              riderZ,
              riderHeading,
              t.x,
              t.z,
              PROCEDURAL_FORWARD_FOV_DEG,
              t.radius
            );
      }
    },
    getStats: () => ({
      gltfInstances: gltfInstanceCount,
      stylizedTreeInstances: stylizedTreeInstanceCount,
      drawCallCount: gltfMeshes.length + stylizedTreeMeshes.length,
    }),
    dispose: () => {
      disposed = true;
      clearGltfMeshes();
      for (const m of stylizedTreeMeshes) {
        treeSubGroup.remove(m);
        m.dispose();
      }
      stylizedTreeMeshes.length = 0;
      for (const g of ownedGeometries) g.dispose();
      for (const m of ownedMaterials) m.dispose();
    },
  };
}
