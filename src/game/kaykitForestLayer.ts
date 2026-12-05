import * as THREE from 'three';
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
import type { GraphicsConfig, RouteId } from './types';

export interface KayKitForestLayer {
  group: THREE.Group;
  applyLoadedPack: (pack: LoadedAssetPack) => void;
  setVisible: (visible: boolean) => void;
  updateFovCulling: (riderX: number, riderZ: number, riderHeading: number) => void;
  getStats: () => {
    gltfInstances: number;
    stylizedTreeInstances: number;
    drawCallCount: number;
  };
  dispose: () => void;
}

interface PlacementSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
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
};

/**
 * Generates deterministic, road-cleared placements for KayKit bushes, grass tufts,
 * rocks/boulders, multi-species stylized trees, and fallen logs across countryside routes.
 */
function generateCountrysidePlacements(
  track: TrackData,
  graphics: GraphicsConfig,
  sampleMeshHeight: (x: number, z: number) => number
) {
  const density = graphics.floraDensity;
  const isProcedural = track.routeId === 'procedural';
  const isCoastal = track.routeId === 'coastal';
  const tints = BIOME_TINT_PROFILES[track.routeId] ?? BIOME_TINT_PROFILES.dales;
  const pts = track.points;
  const n = pts.length;

  const bushes: PlacementSample[] = [];
  const grasses: PlacementSample[] = [];
  const rocks: PlacementSample[] = [];
  const pines: PlacementSample[] = [];
  const oaks: PlacementSample[] = [];
  const birches: PlacementSample[] = [];
  const logs: PlacementSample[] = [];

  const isClearOfRoad = (x: number, z: number, minClearance: number): boolean => {
    if (isCoastal && x < -26) return false;
    const rq = track.queryRoad(x, z);
    return rq.distance >= minClearance;
  };

  // 1. Roadside & outer verge KayKit Bushes, Grass Clusters, and Boulders along the route
  const step = isProcedural ? 2 : Math.max(2, Math.round(3 / Math.max(0.55, density)));
  for (let i = 0; i < n; i += step) {
    const pt = pts[i];
    for (const side of [-1, 1] as const) {
      const salt = side < 0 ? 17 : 53;
      const r0 = hash2D(i * 1.37, salt);
      const hasWall = side < 0 ? pt.hasStoneWallLeft : pt.hasStoneWallRight;
      const baseOffset = hasWall ? WALL_OFFSET + 1.45 : ROAD_HALF_WIDTH + 1.85;

      // KayKit Bush cluster
      if (r0 < 0.68 * density) {
        const dist = baseOffset + hash2D(i, salt + 3) * 14.5;
        const bx = pt.x + pt.rx * side * dist;
        const bz = pt.z + pt.rz * side * dist;
        if (isClearOfRoad(bx, bz, ROAD_HALF_WIDTH + 1.45)) {
          bushes.push({
            x: bx,
            y: sampleMeshHeight(bx, bz) - 0.04,
            z: bz,
            yaw: hash2D(i, salt + 7) * Math.PI * 2,
            scale: 0.85 + hash2D(i, salt + 11) * 0.85,
            variantSeed: hash2D(i, salt + 13),
            tintHex:
              tints.bushTints[Math.floor(hash2D(i, salt + 19) * tints.bushTints.length)],
            nearRoad: dist < 16,
          });
        }
      }

      // KayKit Grass tufts right along verges & meadows (2 per side on medium/high)
      const grassPerStep = graphics.quality === 'low' ? 1 : 2;
      for (let g = 0; g < grassPerStep; g++) {
        if (hash2D(i * 3 + g, salt + 23) > 0.78 * density) continue;
        const dist = ROAD_HALF_WIDTH + 0.95 + hash2D(i * 3 + g, salt + 29) * 11.5;
        const gx = pt.x + pt.rx * side * dist + pt.tx * (hash2D(i + g, salt + 31) - 0.5) * 4.5;
        const gz = pt.z + pt.rz * side * dist + pt.tz * (hash2D(i + g, salt + 37) - 0.5) * 4.5;
        if (isClearOfRoad(gx, gz, ROAD_HALF_WIDTH + 0.85)) {
          grasses.push({
            x: gx,
            y: sampleMeshHeight(gx, gz) - 0.03,
            z: gz,
            yaw: hash2D(i * 5 + g, salt + 41) * Math.PI * 2,
            scale: 0.75 + hash2D(i * 5 + g, salt + 43) * 0.85,
            variantSeed: hash2D(i * 5 + g, salt + 47),
            tintHex:
              tints.grassTints[Math.floor(hash2D(i + g, salt + 53) * tints.grassTints.length)],
            nearRoad: false,
          });
        }
      }

      // KayKit Rocks & Boulders (denser on Highland, Coastal cliffs, and Procedural 25% climbs!)
      const rockChance =
        track.routeId === 'highland' || isProcedural
          ? 0.62 * density
          : isCoastal
            ? 0.48 * density
            : 0.30 * density;
      if (hash2D(i, salt + 61) < rockChance) {
        const dist = baseOffset + 1.2 + hash2D(i, salt + 67) * 24.0;
        const rx = pt.x + pt.rx * side * dist;
        const rz = pt.z + pt.rz * side * dist;
        if (isClearOfRoad(rx, rz, ROAD_HALF_WIDTH + 2.2)) {
          rocks.push({
            x: rx,
            y: sampleMeshHeight(rx, rz) - 0.12,
            z: rz,
            yaw: hash2D(i, salt + 71) * Math.PI * 2,
            scale: 0.65 + hash2D(i, salt + 73) * 1.15,
            variantSeed: hash2D(i, salt + 79),
            tintHex:
              tints.rockTints[Math.floor(hash2D(i, salt + 83) * tints.rockTints.length)],
            nearRoad: dist < 18,
          });
        }
      }

      // Stylized multi-species forest trees (Pines, Broad Oaks, Silver Birches) & Fallen Logs
      const treeChance = isProcedural ? 0.56 * density : 0.62 * density;
      if (hash2D(i, salt + 97) < treeChance) {
        const dist = WALL_OFFSET + 3.2 + hash2D(i, salt + 101) * 34.0;
        const tx = pt.x + pt.rx * side * dist;
        const tz = pt.z + pt.rz * side * dist;
        if (isClearOfRoad(tx, tz, WALL_OFFSET + 2.6)) {
          const speciesRoll = hash2D(i, salt + 107);
          const scale = 0.85 + hash2D(i, salt + 109) * 0.65;
          const yaw = hash2D(i, salt + 113) * Math.PI * 2;
          const ty = sampleMeshHeight(tx, tz) - 0.08;
          const nearRoad = dist < 24;

          // Highland & Procedural favor pines; Autumn favors oaks & golden birches; Dales balances all 3
          const pineThreshold =
            track.routeId === 'highland' || isProcedural
              ? 0.58
              : track.routeId === 'autumn'
                ? 0.22
                : 0.36;
          const birchThreshold = pineThreshold + (track.routeId === 'autumn' ? 0.32 : 0.26);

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

          // Occasional fallen mossy woodland log near trees
          if (hash2D(i, salt + 163) < 0.14) {
            const lx = tx + Math.cos(yaw) * 2.4;
            const lz = tz + Math.sin(yaw) * 2.4;
            if (isClearOfRoad(lx, lz, WALL_OFFSET + 2.2)) {
              logs.push({
                x: lx,
                y: sampleMeshHeight(lx, lz) - 0.04,
                z: lz,
                yaw: yaw + 0.7,
                scale: 0.8 + hash2D(i, salt + 167) * 0.5,
                variantSeed: hash2D(i, salt + 173),
                tintHex: tints.logTint,
                nearRoad: false,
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
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(s.scale);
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
  initialPack: LoadedAssetPack | null
): KayKitForestLayer {
  const group = new THREE.Group();
  group.name = `KayKitForestLayer_${track.routeId}`;

  const isProcedural = track.routeId === 'procedural';
  const placements = generateCountrysidePlacements(track, graphics, sampleMeshHeight);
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

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const populatePairedTreeSpecies = (
    name: string,
    list: PlacementSample[],
    trunkGeo: THREE.BufferGeometry,
    trunkMat: THREE.Material,
    canopyGeo: THREE.BufferGeometry,
    canopyMat: THREE.Material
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

    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.scale, s.scale * (0.94 + s.variantSeed * 0.16), s.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      canopyInst.setMatrixAt(i, dummy.matrix);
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
    stylizedTreeInstanceCount += list.length;
  };

  populatePairedTreeSpecies(
    'StylizedPine',
    placements.pines,
    treeGeos.pineTrunk,
    darkBarkMat,
    treeGeos.pineCanopy,
    foliageMat
  );
  populatePairedTreeSpecies(
    'StylizedBirch',
    placements.birches,
    treeGeos.birchTrunk,
    birchBarkMat,
    treeGeos.birchCanopy,
    foliageMat
  );
  populatePairedTreeSpecies(
    'StylizedOak',
    placements.oaks,
    treeGeos.oakTrunk,
    darkBarkMat,
    treeGeos.oakCanopy,
    foliageMat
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
    updateFovCulling: (riderX: number, riderZ: number, riderHeading: number) => {
      if (!isProcedural || !group.visible) return;
      for (let i = 0; i < fovTargets.length; i++) {
        const t = fovTargets[i];
        t.obj.visible = isPointInRiderForwardFov(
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
