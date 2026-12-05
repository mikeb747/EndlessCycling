import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LoadedAssetPack, LoadedGltfPrototype } from './assetPacks';
import {
  hash2D,
  ROAD_HALF_WIDTH,
  ROAD_SURFACE_OFFSET,
  type TrackData,
} from './track';
import type { GraphicsConfig } from './types';

export interface DowntownCitySystem {
  group: THREE.Group;
  applyLoadedPack: (pack: LoadedAssetPack) => void;
  update: (nightGlow: number) => void;
  getStats: () => {
    buildingCount: number;
    streetPropCount: number;
    gltfBuildingCount: number;
  };
  dispose: () => void;
}

interface BuildingSlot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  height: number;
  depth: number;
  archetype: 'brickLoft' | 'limestone' | 'brownstone' | 'slateWarehouse' | 'tower';
  accentColorHex: number;
  facadeTintHex: number;
  nearRoad: boolean;
}

/**
 * Generates crisp, non-overlapping procedural building lots flanking the Downtown Criterium
 * avenues plus an outer skyline ring of taller granite/glass towers.
 */
export function computeDowntownBuildingSlots(
  track: TrackData,
  quality: GraphicsConfig['quality']
): BuildingSlot[] {
  const slots: BuildingSlot[] = [];
  const pts = track.points;
  const n = pts.length;
  const stride = quality === 'low' ? 6 : 3;
  const minClearanceFromRoad = ROAD_HALF_WIDTH + 8.4;
  const occupied: Array<{ x: number; z: number; r: number }> = [];

  const brickTints = [0x8b443b, 0x9c4f41, 0x7d3d35, 0xa25b49];
  const limestoneTints = [0xd8d0be, 0xcec5b1, 0xe0d8c6, 0xc4bca9];
  const brownstoneTints = [0x7c5346, 0x8a5d4e, 0x6e483d, 0x946858];
  const slateTints = [0x3d4856, 0x475363, 0x353f4d, 0x505c6b];
  const towerTints = [0x6e7b8a, 0x5c6a7a, 0x7e8a96, 0x546270];
  const awningAccents = [0x2a5f42, 0x9b2c2c, 0x264b6e, 0xc7892b, 0x354f52];

  const canPlaceLot = (x: number, z: number, halfFootprint: number): boolean => {
    const rq = track.queryRoad(x, z);
    if (rq.distance < minClearanceFromRoad + halfFootprint * 0.48) return false;
    for (let i = 0; i < occupied.length; i++) {
      const o = occupied[i];
      const minSep = o.r + halfFootprint;
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz < minSep * minSep) return false;
    }
    return true;
  };

  // 1. Primary street-frontage buildings lining both sidewalks (facing the avenue)
  for (let i = 0; i < n; i += stride) {
    const pt = pts[i];
    const streetYaw = Math.atan2(pt.tx, pt.tz);
    for (const side of [-1, 1] as const) {
      const salt = side < 0 ? 13 : 41;
      const width = 10.5 + hash2D(i, salt + 1) * 5.2;
      const depth = 9.0 + hash2D(i, salt + 2) * 4.5;
      const setback = ROAD_HALF_WIDTH + 4.9 + depth * 0.52 + hash2D(i, salt + 3) * 1.4;
      const bx = pt.x + pt.rx * side * setback;
      const bz = pt.z + pt.rz * side * setback;
      const footprintR = Math.hypot(width, depth) * 0.44;

      if (!canPlaceLot(bx, bz, footprintR)) continue;

      const roll = hash2D(i, salt + 5);
      let archetype: BuildingSlot['archetype'];
      let height: number;
      let facadeTintHex: number;

      if (roll < 0.30) {
        archetype = 'brickLoft';
        height = 16.5 + hash2D(i, salt + 7) * 9.5;
        facadeTintHex = brickTints[Math.floor(hash2D(i, salt + 9) * brickTints.length)];
      } else if (roll < 0.56) {
        archetype = 'limestone';
        height = 18.0 + hash2D(i, salt + 7) * 11.5;
        facadeTintHex =
          limestoneTints[Math.floor(hash2D(i, salt + 9) * limestoneTints.length)];
      } else if (roll < 0.80) {
        archetype = 'brownstone';
        height = 13.5 + hash2D(i, salt + 7) * 7.5;
        facadeTintHex =
          brownstoneTints[Math.floor(hash2D(i, salt + 9) * brownstoneTints.length)];
      } else {
        archetype = 'slateWarehouse';
        height = 14.5 + hash2D(i, salt + 7) * 8.5;
        facadeTintHex = slateTints[Math.floor(hash2D(i, salt + 9) * slateTints.length)];
      }

      // Face facade inward toward the street
      const yaw = side > 0 ? streetYaw - Math.PI * 0.5 : streetYaw + Math.PI * 0.5;
      slots.push({
        x: bx,
        y: track.groundHeightAt(bx, bz) - 0.15,
        z: bz,
        yaw,
        width,
        height,
        depth,
        archetype,
        accentColorHex:
          awningAccents[Math.floor(hash2D(i, salt + 11) * awningAccents.length)],
        facadeTintHex,
        nearRoad: true,
      });
      occupied.push({ x: bx, z: bz, r: footprintR });
    }
  }

  // 2. Second-row metropolitan skyline towers (taller 28-56m anchors for rich urban depth)
  const towerStep = quality === 'low' ? 12 : 7;
  for (let i = 0; i < n; i += towerStep) {
    const pt = pts[i];
    const streetYaw = Math.atan2(pt.tx, pt.tz);
    for (const side of [-1, 1] as const) {
      const salt = side < 0 ? 71 : 107;
      if (hash2D(i, salt) > 0.72) continue;
      const width = 14.0 + hash2D(i, salt + 1) * 8.0;
      const depth = 13.0 + hash2D(i, salt + 2) * 7.5;
      const setback = ROAD_HALF_WIDTH + 24.5 + hash2D(i, salt + 3) * 28.0;
      const bx = pt.x + pt.rx * side * setback;
      const bz = pt.z + pt.rz * side * setback;
      const footprintR = Math.hypot(width, depth) * 0.45;
      if (!canPlaceLot(bx, bz, footprintR)) continue;

      slots.push({
        x: bx,
        y: track.groundHeightAt(bx, bz) - 0.3,
        z: bz,
        yaw: streetYaw + (hash2D(i, salt + 4) > 0.5 ? 0 : Math.PI * 0.5),
        width,
        height: 28.0 + hash2D(i, salt + 6) * 28.0,
        depth,
        archetype: 'tower',
        accentColorHex: 0x263240,
        facadeTintHex: towerTints[Math.floor(hash2D(i, salt + 8) * towerTints.length)],
        nearRoad: false,
      });
      occupied.push({ x: bx, z: bz, r: footprintR });
    }
  }

  return slots;
}

/**
 * Generates crisp Boston/NYC architectural window grid canvas texture with mullions & warm room depth.
 */
function createUrbanWindowFacadeTextures(): {
  albedoMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 256;
  const cAlbedo = document.createElement('canvas');
  cAlbedo.width = w;
  cAlbedo.height = h;
  const ctxA = cAlbedo.getContext('2d')!;

  const cEmissive = document.createElement('canvas');
  cEmissive.width = w;
  cEmissive.height = h;
  const ctxE = cEmissive.getContext('2d')!;

  // Masonry surround base (white so instanceColor tints cleanly into brick/limestone/brownstone!)
  ctxA.fillStyle = '#e8e5df';
  ctxA.fillRect(0, 0, w, h);

  // Subtle horizontal stone/brick courses
  ctxA.fillStyle = 'rgba(20, 22, 26, 0.08)';
  for (let y = 0; y < h; y += 8) {
    ctxA.fillRect(0, y, w, 1);
  }

  // Dark base for emissive mask
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, w, h);

  const cols = 4;
  const rows = 4;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + 9;
      const wy = r * cellH + 8;
      const ww = cellW - 18;
      const wh = cellH - 18;

      // Dark steel window recess & lintel shadow
      ctxA.fillStyle = '#232830';
      ctxA.fillRect(wx - 2, wy - 3, ww + 4, wh + 6);

      // Subtle stone window sill
      ctxA.fillStyle = '#d4d0c8';
      ctxA.fillRect(wx - 3, wy + wh + 2, ww + 6, 4);

      // Reflective sky-tinted interior glass
      const litRoll = hash2D(c * 13 + r * 7, 307);
      const grad = ctxA.createLinearGradient(wx, wy, wx, wy + wh);
      if (litRoll > 0.42) {
        grad.addColorStop(0, '#5a6b7d');
        grad.addColorStop(0.55, '#3b4a59');
        grad.addColorStop(1, '#585247');
      } else {
        grad.addColorStop(0, '#445363');
        grad.addColorStop(1, '#26303b');
      }
      ctxA.fillStyle = grad;
      ctxA.fillRect(wx, wy, ww, wh);

      // Center window mullion crossbars
      ctxA.fillStyle = '#1d2229';
      ctxA.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
      ctxA.fillRect(wx, wy + wh * 0.52 - 1, ww, 2);

      // Emissive warm interior window glow (varied occupancy so night skyline looks alive!)
      if (litRoll > 0.36) {
        const warmth = litRoll > 0.72 ? '#ffdf9e' : '#f2be72';
        ctxE.fillStyle = warmth;
        ctxE.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        ctxE.fillStyle = '#000000';
        ctxE.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
        ctxE.fillRect(wx, wy + wh * 0.52 - 1, ww, 2);
      }
    }
  }

  const albedoMap = new THREE.CanvasTexture(cAlbedo);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(2, 3);
  albedoMap.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(cEmissive);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(2, 3);
  emissiveMap.anisotropy = 4;

  return { albedoMap, emissiveMap };
}

/**
 * Builds raised concrete sidewalks flanking both edges of the Downtown Criterium avenue.
 */
function buildDowntownSidewalkRibbon(track: TrackData): THREE.BufferGeometry {
  const pts = track.points;
  const n = pts.length;
  const segCount = track.isClosedLoop ? n : n - 1;
  const innerOffset = ROAD_HALF_WIDTH + 0.08;
  const outerOffset = ROAD_HALF_WIDTH + 4.45;
  const curbLift = ROAD_SURFACE_OFFSET + 0.14;
  const curbBase = ROAD_SURFACE_OFFSET - 0.12;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const side of [-1, 1] as const) {
    const baseVertex = positions.length / 3;
    for (let i = 0; i <= segCount; i++) {
      const pt = pts[i % n];
      const vCoord = pt.s * 0.25;
      const ix = pt.x + pt.rx * side * innerOffset;
      const iz = pt.z + pt.rz * side * innerOffset;
      const ox = pt.x + pt.rx * side * outerOffset;
      const oz = pt.z + pt.rz * side * outerOffset;
      const baseY = pt.y;

      // 3 vertices per cross-section: curb bottom, curb top, outer sidewalk edge
      positions.push(
        ix, baseY + curbBase, iz,
        ix, baseY + curbLift, iz,
        ox, baseY + curbLift, oz
      );
      normals.push(
        -pt.rx * side, 0.25, -pt.rz * side,
        0, 1, 0,
        0, 1, 0
      );
      uvs.push(
        0, vCoord,
        0.15, vCoord,
        1, vCoord
      );
    }

    for (let i = 0; i < segCount; i++) {
      const row0 = baseVertex + i * 3;
      const row1 = baseVertex + (i + 1) * 3;
      if (side > 0) {
        // Curb vertical face + top deck (CCW upward)
        indices.push(row0, row1, row0 + 1, row0 + 1, row1, row1 + 1);
        indices.push(row0 + 1, row1 + 1, row0 + 2, row0 + 2, row1 + 1, row1 + 2);
      } else {
        indices.push(row0, row0 + 1, row1, row0 + 1, row1 + 1, row1);
        indices.push(row0 + 1, row0 + 2, row1 + 1, row0 + 2, row1 + 2, row1 + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createDowntownCitySystem(
  track: TrackData,
  graphics: GraphicsConfig,
  initialPack: LoadedAssetPack | null
): DowntownCitySystem {
  const group = new THREE.Group();
  group.name = 'DowntownCityCriterium';

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const proceduralBuildingGroup = new THREE.Group();
  proceduralBuildingGroup.name = 'DowntownProceduralBlocks';
  const gltfBuildingGroup = new THREE.Group();
  gltfBuildingGroup.name = 'DowntownGltfBlocks';
  group.add(proceduralBuildingGroup, gltfBuildingGroup);

  // 1. Concrete Sidewalks & Raised Curbs along both sides of the entire circuit
  const sidewalkGeo = buildDowntownSidewalkRibbon(track);
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xbec2c6,
    roughness: 0.88,
    metalness: 0.04,
  });
  const sidewalkMesh = new THREE.Mesh(sidewalkGeo, sidewalkMat);
  sidewalkMesh.name = 'DowntownSidewalks';
  sidewalkMesh.receiveShadow = true;
  sidewalkMesh.matrixAutoUpdate = false;
  sidewalkMesh.updateMatrix();
  group.add(sidewalkMesh);
  ownedGeometries.push(sidewalkGeo);
  ownedMaterials.push(sidewalkMat);

  // 2. Crisp White Zebra Crosswalks at every checkpoint intersection
  const stripeGeo = new THREE.PlaneGeometry(0.56, 2.75);
  stripeGeo.rotateX(-Math.PI * 0.5);
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xf4f5f2,
    roughness: 0.72,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  ownedGeometries.push(stripeGeo);
  ownedMaterials.push(stripeMat);

  const stripesPerCrosswalk = 7;
  const totalStripes = track.checkpoints.length * stripesPerCrosswalk;
  const crosswalkInst = new THREE.InstancedMesh(stripeGeo, stripeMat, Math.max(1, totalStripes));
  crosswalkInst.name = 'DowntownCrosswalks';
  crosswalkInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let stripeIdx = 0;
  for (const cp of track.checkpoints) {
    const pt = track.points[cp.sampleIndex % track.points.length];
    const yaw = Math.atan2(pt.tx, pt.tz);
    for (let s = 0; s < stripesPerCrosswalk; s++) {
      const frac = (s / (stripesPerCrosswalk - 1) - 0.5) * 2; // -1..+1
      const lat = frac * (ROAD_HALF_WIDTH - 0.85);
      const cx = pt.x + pt.rx * lat;
      const cz = pt.z + pt.rz * lat;
      dummy.position.set(cx, pt.y + ROAD_SURFACE_OFFSET + 0.016, cz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      crosswalkInst.setMatrixAt(stripeIdx++, dummy.matrix);
    }
  }
  crosswalkInst.count = stripeIdx;
  crosswalkInst.instanceMatrix.needsUpdate = true;
  crosswalkInst.computeBoundingSphere();
  crosswalkInst.matrixAutoUpdate = false;
  crosswalkInst.updateMatrix();
  group.add(crosswalkInst);

  // 3. Modular Boston/NYC City Buildings (Instanced: Charcoal Storefront + Facade + Cornice + Awnings)
  const slots = computeDowntownBuildingSlots(track, graphics.quality);
  const { albedoMap, emissiveMap } = createUrbanWindowFacadeTextures();
  ownedTextures.push(albedoMap, emissiveMap);

  const facadeMat = new THREE.MeshStandardMaterial({
    map: albedoMap,
    emissiveMap,
    emissive: new THREE.Color(0xffd28c),
    emissiveIntensity: 0.12,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.08,
  });
  const storefrontMat = new THREE.MeshStandardMaterial({
    color: 0x22272e, // Signature Quaternius dark charcoal ground-floor storefront
    roughness: 0.62,
    metalness: 0.22,
  });
  const corniceMat = new THREE.MeshStandardMaterial({
    color: 0x323840,
    roughness: 0.82,
    metalness: 0.12,
  });
  const awningMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.74,
    metalness: 0.02,
  });
  ownedMaterials.push(facadeMat, storefrontMat, corniceMat, awningMat);

  // Unit geometries (1x1x1 anchored bottom-center at y=0) scaled per building lot
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  bodyGeo.translate(0, 0.5, 0);
  const plinthGeo = new THREE.BoxGeometry(1.015, 1, 1.015);
  plinthGeo.translate(0, 0.5, 0);
  const roofCorniceGeo = new THREE.BoxGeometry(1.04, 1, 1.04);
  roofCorniceGeo.translate(0, 0.5, 0);
  const awningGeo = new THREE.BoxGeometry(0.68, 0.45, 1.25);
  awningGeo.rotateX(0.28);
  ownedGeometries.push(bodyGeo, plinthGeo, roofCorniceGeo, awningGeo);

  const nearSlots = slots.filter((s) => s.nearRoad);
  const farSlots = slots.filter((s) => !s.nearRoad);
  const color = new THREE.Color();

  const buildBuildingTier = (tierName: string, tierSlots: BuildingSlot[], castShadows: boolean) => {
    if (tierSlots.length === 0) return;
    const upperInst = new THREE.InstancedMesh(bodyGeo, facadeMat, tierSlots.length);
    const groundInst = new THREE.InstancedMesh(plinthGeo, storefrontMat, tierSlots.length);
    const corniceInst = new THREE.InstancedMesh(roofCorniceGeo, corniceMat, tierSlots.length);
    upperInst.name = `${tierName}_Upper`;
    groundInst.name = `${tierName}_Storefront`;
    corniceInst.name = `${tierName}_Cornice`;

    upperInst.castShadow = castShadows;
    upperInst.receiveShadow = true;
    groundInst.castShadow = castShadows;
    groundInst.receiveShadow = true;
    corniceInst.castShadow = false;
    corniceInst.receiveShadow = true;

    const awningInst = castShadows
      ? new THREE.InstancedMesh(awningGeo, awningMat, tierSlots.length)
      : null;
    if (awningInst) {
      awningInst.name = `${tierName}_Awnings`;
      awningInst.castShadow = false;
      awningInst.receiveShadow = true;
    }

    for (let i = 0; i < tierSlots.length; i++) {
      const s = tierSlots[i];
      const groundH = Math.min(4.2, s.height * 0.24);
      const upperH = Math.max(4.0, s.height - groundH);

      // Ground-floor dark charcoal retail storefront
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.width, groundH, s.depth);
      dummy.updateMatrix();
      groundInst.setMatrixAt(i, dummy.matrix);

      // Upper brick/limestone/brownstone stories with window grid
      dummy.position.set(s.x, s.y + groundH, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.width, upperH, s.depth);
      dummy.updateMatrix();
      upperInst.setMatrixAt(i, dummy.matrix);
      color.setHex(s.facadeTintHex);
      upperInst.setColorAt(i, color);

      // Stepped architectural roof cornice cap
      dummy.position.set(s.x, s.y + s.height, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.width, 0.72, s.depth);
      dummy.updateMatrix();
      corniceInst.setMatrixAt(i, dummy.matrix);

      // Colorful shopfront awning facing the avenue (+Z in building local frame)
      if (awningInst) {
        const fwdX = Math.sin(s.yaw);
        const fwdZ = Math.cos(s.yaw);
        dummy.position.set(
          s.x + fwdX * (s.depth * 0.5 + 0.45),
          s.y + groundH - 0.55,
          s.z + fwdZ * (s.depth * 0.5 + 0.45)
        );
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(s.width * 0.72, 1, 1);
        dummy.updateMatrix();
        awningInst.setMatrixAt(i, dummy.matrix);
        color.setHex(s.accentColorHex);
        awningInst.setColorAt(i, color);
      }
    }

    upperInst.instanceMatrix.needsUpdate = true;
    if (upperInst.instanceColor) upperInst.instanceColor.needsUpdate = true;
    groundInst.instanceMatrix.needsUpdate = true;
    corniceInst.instanceMatrix.needsUpdate = true;
    upperInst.computeBoundingSphere();
    groundInst.computeBoundingSphere();
    corniceInst.computeBoundingSphere();
    upperInst.matrixAutoUpdate = false;
    groundInst.matrixAutoUpdate = false;
    corniceInst.matrixAutoUpdate = false;
    upperInst.updateMatrix();
    groundInst.updateMatrix();
    corniceInst.updateMatrix();
    proceduralBuildingGroup.add(groundInst, upperInst, corniceInst);

    if (awningInst) {
      awningInst.instanceMatrix.needsUpdate = true;
      if (awningInst.instanceColor) awningInst.instanceColor.needsUpdate = true;
      awningInst.computeBoundingSphere();
      awningInst.matrixAutoUpdate = false;
      awningInst.updateMatrix();
      proceduralBuildingGroup.add(awningInst);
    }
  };

  buildBuildingTier('StreetFrontage', nearSlots, graphics.shadowsEnabled);
  buildBuildingTier('SkylineTowers', farSlots, false);

  // 4. Boulevard Cast-Iron Streetlamps & Sidewalk Urban Trees (all InstancedMesh)
  const poleParts: THREE.BufferGeometry[] = [];
  const poleShaft = new THREE.CylinderGeometry(0.065, 0.11, 5.1, 7).toNonIndexed();
  poleShaft.translate(0, 2.55, 0);
  const poleBase = new THREE.CylinderGeometry(0.16, 0.22, 0.65, 7).toNonIndexed();
  poleBase.translate(0, 0.325, 0);
  const poleArm = new THREE.BoxGeometry(0.08, 0.08, 1.35).toNonIndexed();
  poleArm.translate(0, 5.05, 0.55);
  poleParts.push(poleShaft, poleBase, poleArm);
  const lampPoleGeo = mergeGeometries(poleParts, false)!;
  for (const p of poleParts) p.dispose();
  const lampGlobeGeo = new THREE.SphereGeometry(0.22, 8, 6);
  lampGlobeGeo.translate(0, 4.92, 1.15);

  const lampIronMat = new THREE.MeshStandardMaterial({
    color: 0x1e242a,
    roughness: 0.42,
    metalness: 0.72,
  });
  const lampGlobeMat = new THREE.MeshStandardMaterial({
    color: 0xfff4d6,
    emissive: new THREE.Color(0xffcb78),
    emissiveIntensity: 0.35,
    roughness: 0.22,
    metalness: 0.0,
  });

  // Sidewalk boulevard tree + black iron tree grate
  const urbanTrunkGeo = new THREE.CylinderGeometry(0.11, 0.17, 2.5, 6);
  urbanTrunkGeo.translate(0, 1.25, 0);
  const urbanCrownA = new THREE.IcosahedronGeometry(1.55, 1).toNonIndexed();
  urbanCrownA.scale(1.05, 1.18, 1.05);
  urbanCrownA.translate(0, 3.65, 0);
  const urbanCrownB = new THREE.IcosahedronGeometry(1.05, 1).toNonIndexed();
  urbanCrownB.translate(0.7, 3.1, 0.35);
  const urbanCrownGeo = mergeGeometries([urbanCrownA, urbanCrownB], false)!;
  urbanCrownA.dispose();
  urbanCrownB.dispose();
  urbanCrownGeo.computeVertexNormals();

  const grateGeo = new THREE.BoxGeometry(1.45, 0.04, 1.45);
  grateGeo.translate(0, 0.02, 0);

  const urbanBarkMat = new THREE.MeshStandardMaterial({
    color: 0x625447,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: true,
  });
  const urbanFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.76,
    metalness: 0.0,
    flatShading: true,
  });
  ownedGeometries.push(lampPoleGeo, lampGlobeGeo, urbanTrunkGeo, urbanCrownGeo, grateGeo);
  ownedMaterials.push(lampIronMat, lampGlobeMat, urbanBarkMat, urbanFoliageMat);

  const lampPlacements: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  const treePlacements: Array<{ x: number; y: number; z: number; yaw: number; scale: number; tint: number }> = [];
  const urbanTreeTints = [0x4c963d, 0x5ca644, 0x3f8435, 0x68ae4c];

  const propStep = graphics.quality === 'low' ? 10 : 7;
  for (let i = 0; i < track.points.length; i += propStep) {
    const pt = track.points[i];
    const streetYaw = Math.atan2(pt.tx, pt.tz);
    for (const side of [-1, 1] as const) {
      const curbOffset = ROAD_HALF_WIDTH + 0.92;
      const px = pt.x + pt.rx * side * curbOffset;
      const pz = pt.z + pt.rz * side * curbOffset;
      const py = pt.y + ROAD_SURFACE_OFFSET + 0.14;
      const lampYaw = side > 0 ? streetYaw - Math.PI * 0.5 : streetYaw + Math.PI * 0.5;
      lampPlacements.push({ x: px, y: py, z: pz, yaw: lampYaw });

      // Offset boulevard tree cleanly between lampposts
      const treePt = track.points[(i + Math.floor(propStep * 0.5)) % track.points.length];
      const tx = treePt.x + treePt.rx * side * (ROAD_HALF_WIDTH + 1.55);
      const tz = treePt.z + treePt.rz * side * (ROAD_HALF_WIDTH + 1.55);
      const ty = treePt.y + ROAD_SURFACE_OFFSET + 0.14;
      treePlacements.push({
        x: tx,
        y: ty,
        z: tz,
        yaw: hash2D(i, side + 91) * Math.PI * 2,
        scale: 0.85 + hash2D(i, side + 97) * 0.38,
        tint: urbanTreeTints[Math.floor(hash2D(i, side + 101) * urbanTreeTints.length)],
      });
    }
  }

  if (lampPlacements.length > 0) {
    const poleInst = new THREE.InstancedMesh(lampPoleGeo, lampIronMat, lampPlacements.length);
    const globeInst = new THREE.InstancedMesh(lampGlobeGeo, lampGlobeMat, lampPlacements.length);
    poleInst.name = 'DowntownLampPoles';
    globeInst.name = 'DowntownLampGlobes';
    poleInst.castShadow = graphics.treeCastShadow;
    poleInst.receiveShadow = true;

    for (let i = 0; i < lampPlacements.length; i++) {
      const l = lampPlacements[i];
      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(0, l.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);
      globeInst.setMatrixAt(i, dummy.matrix);
    }
    poleInst.instanceMatrix.needsUpdate = true;
    globeInst.instanceMatrix.needsUpdate = true;
    poleInst.computeBoundingSphere();
    globeInst.computeBoundingSphere();
    poleInst.matrixAutoUpdate = false;
    globeInst.matrixAutoUpdate = false;
    poleInst.updateMatrix();
    globeInst.updateMatrix();
    group.add(poleInst, globeInst);
  }

  if (treePlacements.length > 0) {
    const trunkInst = new THREE.InstancedMesh(urbanTrunkGeo, urbanBarkMat, treePlacements.length);
    const crownInst = new THREE.InstancedMesh(urbanCrownGeo, urbanFoliageMat, treePlacements.length);
    const grateInst = new THREE.InstancedMesh(grateGeo, lampIronMat, treePlacements.length);
    trunkInst.name = 'DowntownTreeTrunks';
    crownInst.name = 'DowntownTreeCrowns';
    grateInst.name = 'DowntownTreeGrates';
    crownInst.castShadow = graphics.treeCastShadow;
    crownInst.receiveShadow = true;
    trunkInst.castShadow = graphics.treeCastShadow;

    for (let i = 0; i < treePlacements.length; i++) {
      const t = treePlacements[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);
      color.setHex(t.tint);
      crownInst.setColorAt(i, color);

      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      grateInst.setMatrixAt(i, dummy.matrix);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    grateInst.instanceMatrix.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    crownInst.computeBoundingSphere();
    grateInst.computeBoundingSphere();
    trunkInst.matrixAutoUpdate = false;
    crownInst.matrixAutoUpdate = false;
    grateInst.matrixAutoUpdate = false;
    trunkInst.updateMatrix();
    crownInst.updateMatrix();
    grateInst.updateMatrix();
    group.add(grateInst, trunkInst, crownInst);
  }

  const gltfMeshes: THREE.InstancedMesh[] = [];
  let gltfBuildingCount = 0;
  let disposed = false;

  function applyLoadedPack(pack: LoadedAssetPack) {
    if (disposed || pack.totalLoaded === 0) return;
    const buildingProtos: LoadedGltfPrototype[] = [
      ...pack.byCategory.buildingMid,
      ...pack.byCategory.buildingCorner,
      ...pack.byCategory.buildingTall,
    ];
    if (buildingProtos.length === 0) return;

    // Clear previous GLTF building instances and swap in uploaded Quaternius Downtown models
    for (const m of gltfMeshes) {
      gltfBuildingGroup.remove(m);
      m.dispose();
    }
    gltfMeshes.length = 0;
    gltfBuildingCount = 0;

    const buckets: BuildingSlot[][] = buildingProtos.map(() => []);
    for (let i = 0; i < slots.length; i++) {
      buckets[i % buildingProtos.length].push(slots[i]);
    }

    for (let b = 0; b < buckets.length; b++) {
      const list = buckets[b];
      if (list.length === 0) continue;
      const proto = buildingProtos[b];
      const inst = new THREE.InstancedMesh(proto.geometry, proto.material, list.length);
      inst.name = `DowntownGltf_${proto.id}`;
      inst.castShadow = graphics.shadowsEnabled && list.some((s) => s.nearRoad);
      inst.receiveShadow = true;

      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const scaleY = s.height / Math.max(1, proto.height);
        const scaleXZ = Math.min(1.4, Math.max(0.7, s.width / Math.max(1, proto.width)));
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(scaleXZ, scaleY, scaleXZ);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      gltfBuildingGroup.add(inst);
      gltfMeshes.push(inst);
      gltfBuildingCount += list.length;
    }

    // Hide stylized fallback buildings cleanly when real GLTF buildings are active
    proceduralBuildingGroup.visible = gltfBuildingCount === 0;
  }

  if (initialPack && initialPack.totalLoaded > 0) {
    applyLoadedPack(initialPack);
  }

  return {
    group,
    applyLoadedPack,
    update: (nightGlow: number) => {
      const g = Math.max(0, Math.min(1, nightGlow));
      facadeMat.emissiveIntensity = 0.08 + g * 1.45;
      lampGlobeMat.emissiveIntensity = 0.25 + g * 2.6;
    },
    getStats: () => ({
      buildingCount: slots.length,
      streetPropCount: lampPlacements.length + treePlacements.length,
      gltfBuildingCount,
    }),
    dispose: () => {
      disposed = true;
      for (const m of gltfMeshes) {
        gltfBuildingGroup.remove(m);
        m.dispose();
      }
      gltfMeshes.length = 0;
      for (const g of ownedGeometries) g.dispose();
      for (const m of ownedMaterials) m.dispose();
      for (const t of ownedTextures) t.dispose();
    },
  };
}
