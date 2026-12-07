import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  hash2D,
  ROAD_HALF_WIDTH,
  WALL_OFFSET,
  type TrackData,
} from './track';
import {
  computeRouteRoadsideEdgeProfile,
  type RouteRoadsideEdgeProfile,
} from './terrainPlacementRules';
import type { ProceduralTextureSet } from './textures';
import type { GraphicsConfig } from './types';

export interface WinterSnowmanPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  scarfColorHex: number;
  hatStyle: 'tophat' | 'beanie';
}

export interface WinterCabinPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  chimneyTopX: number;
  chimneyTopY: number;
  chimneyTopZ: number;
}

export interface WinterLanternPostPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  side: -1 | 1;
  sampleIndex: number;
  inVillage: boolean;
}

export interface WinterGarlandSpan {
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  sag: number;
  isOverheadArch: boolean;
}

export interface WinterSnowbankPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  length: number;
  width: number;
  height: number;
}

export interface WinterPierPlacement {
  shoreX: number;
  shoreY: number;
  shoreZ: number;
  dirX: number;
  dirZ: number;
  yaw: number;
  deckY: number;
  length: number;
  width: number;
}

export interface WinterLandmarkPlan {
  snowmen: WinterSnowmanPlacement[];
  cabins: WinterCabinPlacement[];
  lanternPosts: WinterLanternPostPlacement[];
  garlands: WinterGarlandSpan[];
  plowedSnowbanks: WinterSnowbankPlacement[];
  lakeSnowbanks: WinterSnowbankPlacement[];
  pier: WinterPierPlacement | null;
}

export interface WinterLandmarksSystem {
  group: THREE.Group;
  plan: WinterLandmarkPlan;
  update: (elapsed: number, dt: number, nightGlow: number, windStrength: number) => void;
  getStats: () => {
    snowmen: number;
    cabins: number;
    lanternPosts: number;
    garlands: number;
    plowedSnowbanks: number;
    hasPier: boolean;
  };
  dispose: () => void;
}

const SCARF_PALETTE = [0xc92a34, 0x1e6e46, 0xd89924, 0x254f8c, 0xa83258];

/**
 * Pure deterministic placement planner for all Alpine Winter Valley landmarks:
 * roadside snowmen, alpine timber cabins with chimneys, frozen-lake wooden pier & snowbanks,
 * warm lantern posts, festive winter garlands, and plowed roadside snowbanks.
 *
 * Returns empty collections on any non-winter route so other biomes stay untouched.
 */
export function generateWinterLandmarkPlacements(
  track: TrackData,
  graphics: GraphicsConfig,
  sampleMeshHeight: (x: number, z: number) => number,
  providedEdgeProfile?: RouteRoadsideEdgeProfile
): WinterLandmarkPlan {
  const empty: WinterLandmarkPlan = {
    snowmen: [],
    cabins: [],
    lanternPosts: [],
    garlands: [],
    plowedSnowbanks: [],
    lakeSnowbanks: [],
    pier: null,
  };
  if (track.routeId !== 'winter') {
    return empty;
  }

  const edgeProfile =
    providedEdgeProfile ?? computeRouteRoadsideEdgeProfile(track, sampleMeshHeight);
  const water = track.biome.waterBody;
  const waterY = water?.waterLevelY ?? 1.0;
  const pts = track.points;
  const n = pts.length;
  const density = graphics.floraDensity;

  const isInsideLake = (x: number, z: number, pad = 2.0): boolean => {
    if (!water) return false;
    const rx = water.width * 0.5 + pad;
    const rz = water.depth * 0.5 + pad;
    const lx = (x - water.centerX) / rx;
    const lz = (z - water.centerZ) / rz;
    return lx * lx + lz * lz < 0.96;
  };

  // 1. Frozen Lake Wooden Pier (western shoreline facing Pinecrest Village & Frozen Tarn Shore)
  let pier: WinterPierPlacement | null = null;
  if (water && water.kind === 'frozen_lake') {
    // Scan from lake center westward (-1, 0.08) toward the Pinecrest road to find exact snowbank shoreline
    const outX = -0.992;
    const outZ = 0.125;
    let shoreDist = 52;
    for (let d = 30; d <= 98; d += 1.5) {
      const sx = water.centerX + outX * d;
      const sz = water.centerZ + outZ * d;
      const sy = sampleMeshHeight(sx, sz);
      if (sy >= waterY + 0.18) {
        shoreDist = d;
        break;
      }
    }
    const shoreX = water.centerX + outX * (shoreDist + 1.2);
    const shoreZ = water.centerZ + outZ * (shoreDist + 1.2);
    const shoreY = sampleMeshHeight(shoreX, shoreZ);
    // Pier points inward from shore out over the frozen lake ice
    const dirX = -outX;
    const dirZ = -outZ;
    const roadCheck = track.queryRoad(shoreX, shoreZ);
    if (roadCheck.distance > ROAD_HALF_WIDTH + 5.5) {
      pier = {
        shoreX,
        shoreY,
        shoreZ,
        dirX,
        dirZ,
        yaw: Math.atan2(dirX, dirZ),
        deckY: Math.max(waterY + 0.68, shoreY + 0.18),
        length: 14.5,
        width: 3.4,
      };
    }
  }

  // 2. Alpine Log Cabins (clustered along Pinecrest Village, Frozen Tarn overlook, Lantern Hollow & Chalet Brook)
  const cabins: WinterCabinPlacement[] = [];
  const targetCabins = graphics.quality === 'low' ? 7 : 11;
  const cabinCandidates: Array<{ frac: number; side: -1 | 1; dist: number; scale: number }> = [
    // Pinecrest Village framing the start straight (immediately visible on Title Screen & ride start!)
    { frac: 0.025, side: -1, dist: 15.5, scale: 1.06 },
    { frac: 0.055, side: 1, dist: 16.5, scale: 1.0 },
    { frac: 0.095, side: -1, dist: 17.5, scale: 1.12 },
    { frac: 0.145, side: -1, dist: 16.0, scale: 0.96 },
    // Frozen Tarn Shore & Spruce Ridge overlook
    { frac: 0.21, side: -1, dist: 18.0, scale: 1.05 },
    { frac: 0.36, side: 1, dist: 17.5, scale: 0.98 },
    // Lantern Hollow & Chalet Brook cozy hamlet
    { frac: 0.56, side: 1, dist: 16.5, scale: 1.08 },
    { frac: 0.63, side: -1, dist: 17.5, scale: 1.02 },
    { frac: 0.71, side: 1, dist: 15.8, scale: 1.1 },
    // Frostwall Bend & return to Pinecrest Village
    { frac: 0.84, side: -1, dist: 16.5, scale: 1.04 },
    { frac: 0.93, side: -1, dist: 16.0, scale: 1.0 },
  ];

  for (let c = 0; c < cabinCandidates.length && cabins.length < targetCabins; c++) {
    const spec = cabinCandidates[c];
    const idx = Math.floor(spec.frac * n) % n;
    const pt = pts[idx];
    const cx = pt.x + pt.rx * spec.side * spec.dist;
    const cz = pt.z + pt.rz * spec.side * spec.dist;

    if (isInsideLake(cx, cz, 7.5)) continue;
    const rq = track.queryRoad(cx, cz);
    if (rq.distance < ROAD_HALF_WIDTH + 9.0) continue;

    // Ensure cabin isn't too close to another cabin
    let tooClose = false;
    for (const other of cabins) {
      if (Math.hypot(other.x - cx, other.z - cz) < 16.0) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    // Ground cabin cleanly using min of footprint corners so plinth embeds flush into slopes
    const cy = Math.min(
      sampleMeshHeight(cx, cz),
      sampleMeshHeight(cx + 3.2, cz),
      sampleMeshHeight(cx - 3.2, cz),
      sampleMeshHeight(cx, cz + 3.2),
      sampleMeshHeight(cx, cz - 3.2)
    );
    if (cy < waterY + 0.9) continue;

    // Face cabin front porch toward the road!
    const toRoadX = pt.x - cx;
    const toRoadZ = pt.z - cz;
    const yaw = Math.atan2(toRoadX, toRoadZ) + (hash2D(c, 311) - 0.5) * 0.24;
    const sc = spec.scale;

    // Chimney top local offset: (x = 1.95, y = 6.95, z = -1.25) rotated by yaw
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const lx = 1.95 * sc;
    const lz = -1.25 * sc;
    const chimneyTopX = cx + lx * cosY + lz * sinY;
    const chimneyTopZ = cz - lx * sinY + lz * cosY;
    const chimneyTopY = cy + 6.95 * sc;

    cabins.push({
      x: cx,
      y: cy,
      z: cz,
      yaw,
      scale: sc,
      chimneyTopX,
      chimneyTopY,
      chimneyTopZ,
    });
  }

  // 3. Roadside Snowmen (along village road, cabin yards & beside the frozen lake pier!)
  const snowmen: WinterSnowmanPlacement[] = [];
  const addSnowmanIfSafe = (
    sx: number,
    sz: number,
    faceX: number,
    faceZ: number,
    seed: number,
    scaleMul = 1.0
  ) => {
    if (isInsideLake(sx, sz, 1.5)) return;
    const rq = track.queryRoad(sx, sz);
    if (rq.distance < ROAD_HALF_WIDTH + 1.85) return;
    const sy = sampleMeshHeight(sx, sz);
    if (sy < waterY + 0.25) return;
    for (const existing of snowmen) {
      if (Math.hypot(existing.x - sx, existing.z - sz) < 5.5) return;
    }
    const yaw = Math.atan2(faceX - sx, faceZ - sz);
    snowmen.push({
      x: sx,
      y: sy - 0.06,
      z: sz,
      yaw,
      scale: (0.92 + hash2D(seed, 41) * 0.26) * scaleMul,
      scarfColorHex: SCARF_PALETTE[Math.floor(hash2D(seed, 47) * SCARF_PALETTE.length)],
      hatStyle: hash2D(seed, 53) < 0.58 ? 'tophat' : 'beanie',
    });
  };

  // Guaranteed welcoming snowmen right on the Pinecrest Village starting straight + pier entrance!
  if (pier) {
    const perpX = -pier.dirZ;
    const perpZ = pier.dirX;
    addSnowmanIfSafe(
      pier.shoreX + perpX * 3.4 - pier.dirX * 1.4,
      pier.shoreZ + perpZ * 3.4 - pier.dirZ * 1.4,
      pier.shoreX + pier.dirX * 8,
      pier.shoreZ + pier.dirZ * 8,
      901,
      1.08
    );
  }
  // Place a snowman in front of most cabins
  for (let c = 0; c < cabins.length; c++) {
    const cab = cabins[c];
    if (hash2D(c, 509) > 0.78) continue;
    const fwdX = Math.sin(cab.yaw);
    const fwdZ = Math.cos(cab.yaw);
    const rightX = Math.cos(cab.yaw);
    const rightZ = -Math.sin(cab.yaw);
    const sideSign = c % 2 === 0 ? 1 : -1;
    const sx = cab.x + fwdX * (5.6 * cab.scale) + rightX * (sideSign * 3.2 * cab.scale);
    const sz = cab.z + fwdZ * (5.6 * cab.scale) + rightZ * (sideSign * 3.2 * cab.scale);
    addSnowmanIfSafe(sx, sz, cab.x + fwdX * 14, cab.z + fwdZ * 14, 600 + c, 1.0);
  }

  // Additional roadside snowmen along scenic stretches
  const snowmanStep = Math.max(10, Math.round(n / (graphics.quality === 'low' ? 10 : 16)));
  for (let i = 4; i < n; i += snowmanStep) {
    const pt = pts[i];
    const side: -1 | 1 = hash2D(i, 613) < 0.5 ? -1 : 1;
    const edge = side < 0 ? edgeProfile.left[i] : edgeProfile.right[i];
    if (edge.mode === 'narrow-barrier') continue;
    const offset = edge.mode === 'wall' ? edge.offset + 1.45 : ROAD_HALF_WIDTH + 2.45;
    const sx = pt.x + pt.rx * side * offset;
    const sz = pt.z + pt.rz * side * offset;
    addSnowmanIfSafe(sx, sz, pt.x, pt.z, 700 + i, 0.96);
  }

  // 4. Warm Lantern Posts & Festive Winter Garlands
  const lanternPosts: WinterLanternPostPlacement[] = [];
  const garlands: WinterGarlandSpan[] = [];
  const postSpacing = graphics.quality === 'low' ? 14 : 10;

  // Helper to check if a track point belongs to a lantern-lit alpine village / lakefront zone
  const isLanternZone = (zoneName: string): boolean =>
    zoneName === 'Pinecrest Village' ||
    zoneName === 'Frozen Tarn Shore' ||
    zoneName === 'Lantern Hollow' ||
    zoneName === 'Chalet Brook';

  const prevPostBySide: Record<string, WinterLanternPostPlacement | null> = {
    '-1': null,
    '1': null,
  };

  for (let i = 2; i < n - 2; i += postSpacing) {
    const pt = pts[i];
    const inVillage = isLanternZone(pt.zoneName);
    if (!inVillage && i % (postSpacing * 2) !== 0) continue;

    // In village/hamlet stretches place paired lanterns on both sides; elsewhere alternate sides
    const sides: Array<-1 | 1> =
      pt.zoneName === 'Pinecrest Village' || pt.zoneName === 'Chalet Brook'
        ? [-1, 1]
        : [i % (postSpacing * 2) === 0 ? -1 : 1];

    const pairAtThisIndex: WinterLanternPostPlacement[] = [];

    for (const side of sides) {
      const edge = side < 0 ? edgeProfile.left[i] : edgeProfile.right[i];
      if (edge.mode === 'narrow-barrier') continue;
      const offset =
        edge.mode === 'wall' ? Math.max(ROAD_HALF_WIDTH + 1.45, edge.offset + 0.45) : ROAD_HALF_WIDTH + 1.75;
      const px = pt.x + pt.rx * side * offset;
      const pz = pt.z + pt.rz * side * offset;
      if (isInsideLake(px, pz, 1.0)) continue;
      const rq = track.queryRoad(px, pz);
      if (rq.distance < ROAD_HALF_WIDTH + 1.25) continue;

      const py = sampleMeshHeight(px, pz);
      if (py < waterY + 0.25) continue;
      if (edge.roadEdgeY - py > 1.4) continue;

      // Bracket reaches gently toward the road
      const yaw = Math.atan2(-pt.rx * side, -pt.rz * side);
      const post: WinterLanternPostPlacement = {
        x: px,
        y: py - 0.08,
        z: pz,
        yaw,
        side,
        sampleIndex: i,
        inVillage,
      };
      lanternPosts.push(post);
      pairAtThisIndex.push(post);

      // Connect consecutive village lantern posts on the same roadside with draped festive evergreen garlands!
      const sideKey = String(side);
      const prev = prevPostBySide[sideKey];
      if (prev && inVillage && prev.inVillage) {
        const spanDist = Math.hypot(post.x - prev.x, post.z - prev.z);
        if (spanDist >= 10 && spanDist <= 34) {
          garlands.push({
            startX: prev.x,
            startY: prev.y + 3.45,
            startZ: prev.z,
            endX: post.x,
            endY: post.y + 3.45,
            endZ: post.z,
            sag: Math.min(1.15, spanDist * 0.055),
            isOverheadArch: false,
          });
        }
      }
      prevPostBySide[sideKey] = inVillage ? post : null;
    }

    // String high-clearance festive overhead winter garland arches across the road at key village entrances
    if (
      pairAtThisIndex.length === 2 &&
      (pt.zoneName === 'Pinecrest Village' || pt.zoneName === 'Chalet Brook') &&
      (i === 2 || i === 2 + postSpacing * 2 || Math.abs(i - Math.floor(n * 0.68)) <= postSpacing)
    ) {
      const a = pairAtThisIndex[0];
      const b = pairAtThisIndex[1];
      const archY = Math.max(a.y, b.y, pt.y) + 5.65;
      garlands.push({
        startX: a.x,
        startY: archY,
        startZ: a.z,
        endX: b.x,
        endY: archY,
        endZ: b.z,
        sag: 0.72,
        isOverheadArch: true,
      });
    }
  }

  // 5. Plowed Roadside Snowbanks (tucked outside cleared tarmac shoulder on both road edges)
  const plowedSnowbanks: WinterSnowbankPlacement[] = [];
  const bankStep = graphics.quality === 'low' ? 4 : 3;
  for (let i = 0; i < n; i += bankStep) {
    const pt = pts[i];
    const nextPt = pts[(i + 1) % n];
    const segYaw = Math.atan2(nextPt.x - pt.x, nextPt.z - pt.z);
    for (const side of [-1, 1] as const) {
      const edge = side < 0 ? edgeProfile.left[i] : edgeProfile.right[i];
      if (edge.mode === 'narrow-barrier') continue;
      if (hash2D(i, side < 0 ? 809 : 821) > 0.86 * Math.min(1.0, density + 0.2)) continue;

      // Tuck neatly just outside the tarmac edge (or right up against the front foot of frost-covered walls)
      const latOffset =
        edge.mode === 'wall'
          ? Math.min(edge.offset - 0.42, ROAD_HALF_WIDTH + 1.05)
          : ROAD_HALF_WIDTH + 1.15 + hash2D(i, side < 0 ? 827 : 829) * 0.35;
      if (latOffset < ROAD_HALF_WIDTH + 0.78) continue;

      const bx = pt.x + pt.rx * side * latOffset;
      const bz = pt.z + pt.rz * side * latOffset;
      const rq = track.queryRoad(bx, bz, i);
      if (rq.distance < ROAD_HALF_WIDTH + 0.72) continue;

      const by = sampleMeshHeight(bx, bz);
      if (by < waterY + 0.15) continue;
      if (edge.roadEdgeY - by > 0.95) continue;

      plowedSnowbanks.push({
        x: bx,
        y: by - 0.12,
        z: bz,
        yaw: segYaw + (hash2D(i, side < 0 ? 839 : 853) - 0.5) * 0.12,
        length: 3.6 + hash2D(i, side < 0 ? 857 : 859) * 2.8,
        width: 0.95 + hash2D(i, side < 0 ? 863 : 877) * 0.55,
        height: 0.42 + hash2D(i, side < 0 ? 881 : 883) * 0.34,
      });
    }
  }

  // 6. Frozen Lake Shoreline Snowbanks ringing the perimeter of the central ice basin
  const lakeSnowbanks: WinterSnowbankPlacement[] = [];
  if (water && water.kind === 'frozen_lake') {
    const shoreCount = graphics.quality === 'low' ? 24 : 38;
    for (let k = 0; k < shoreCount; k++) {
      const ang = (k / shoreCount) * Math.PI * 2;
      const ux = Math.cos(ang);
      const uz = Math.sin(ang);
      // Scan outward from lake center along ray to find snowbank shoreline
      let bankX = water.centerX + ux * (water.width * 0.46);
      let bankZ = water.centerZ + uz * (water.depth * 0.46);
      let found = false;
      for (let t = 0.38; t <= 0.64; t += 0.025) {
        const sx = water.centerX + ux * water.width * t;
        const sz = water.centerZ + uz * water.depth * t;
        const sy = sampleMeshHeight(sx, sz);
        if (sy >= waterY + 0.04) {
          bankX = sx;
          bankZ = sz;
          found = true;
          break;
        }
      }
      if (!found) continue;
      // Leave clean entrance around the wooden pier
      if (pier && Math.hypot(bankX - pier.shoreX, bankZ - pier.shoreZ) < 6.5) continue;
      const rq = track.queryRoad(bankX, bankZ);
      if (rq.distance < WALL_OFFSET + 2.0) continue;

      const by = sampleMeshHeight(bankX, bankZ);
      lakeSnowbanks.push({
        x: bankX,
        y: by - 0.16,
        z: bankZ,
        yaw: ang + Math.PI * 0.5 + (hash2D(k, 919) - 0.5) * 0.25,
        length: 6.5 + hash2D(k, 929) * 6.0,
        width: 2.6 + hash2D(k, 937) * 2.2,
        height: 0.72 + hash2D(k, 941) * 0.75,
      });
    }
  }

  return {
    snowmen,
    cabins,
    lanternPosts,
    garlands,
    plowedSnowbanks,
    lakeSnowbanks,
    pier,
  };
}

function buildRoundedSnowbankGeometry(): THREE.BufferGeometry {
  // Smooth organic snow-berm dome flattened along Z (length) and curved softly into the ground
  const geo = new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ripple = 1.0 + 0.08 * Math.sin(z * 6.5 + x * 4.2);
    pos.setXYZ(i, x * ripple, Math.max(-0.08, y * 1.15), z * ripple);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the Alpine Winter Valley landmark layer:
 * - Roadside snowmen (3 stacked snowballs, carrot nose, coal buttons/face, colorful scarves, top hats/beanies)
 * - Alpine log cabins with overhanging snow roofs, glowing amber windows & GPU animated chimney smoke
 * - Frozen lake snow-dusted wooden pier with dock lantern + perimeter shoreline snowbanks
 * - Warm lantern posts & festive evergreen/gold-lit winter garlands
 * - Plowed roadside snowbanks tucked neatly outside the cleared tarmac shoulder
 */
export function createWinterLandmarksSystem(
  track: TrackData,
  textures: ProceduralTextureSet,
  graphics: GraphicsConfig,
  sampleMeshHeight: (x: number, z: number) => number,
  roadsideEdgeProfile?: RouteRoadsideEdgeProfile
): WinterLandmarksSystem {
  const group = new THREE.Group();
  group.name = `WinterLandmarks_${track.routeId}`;

  const plan = generateWinterLandmarkPlacements(
    track,
    graphics,
    sampleMeshHeight,
    roadsideEdgeProfile
  );
  const disposables: Array<{ dispose: () => void }> = [];

  if (track.routeId !== 'winter') {
    return {
      group,
      plan,
      update: () => {},
      getStats: () => ({
        snowmen: 0,
        cabins: 0,
        lanternPosts: 0,
        garlands: 0,
        plowedSnowbanks: 0,
        hasPier: false,
      }),
      dispose: () => {},
    };
  }

  // Shared PBR Materials
  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xf4f9ff,
    roughness: 0.86,
    metalness: 0.0,
  });
  const snowShadowMat = new THREE.MeshStandardMaterial({
    color: 0xe6f1fc,
    roughness: 0.88,
    metalness: 0.0,
  });
  const cabinTimberMat = new THREE.MeshStandardMaterial({
    color: 0x7a4e30,
    bumpMap: textures.woodBump,
    bumpScale: 0.16,
    roughness: 0.88,
    metalness: 0.0,
  });
  const darkTimberMat = new THREE.MeshStandardMaterial({
    color: 0x4b3220,
    bumpMap: textures.woodBump,
    bumpScale: 0.12,
    roughness: 0.9,
    metalness: 0.0,
  });
  const roofSlateMat = new THREE.MeshStandardMaterial({
    color: 0x383e48,
    roughness: 0.85,
    metalness: 0.06,
  });
  const cabinStoneMat = new THREE.MeshStandardMaterial({
    color: 0x8b949e,
    bumpMap: textures.stoneBump,
    bumpScale: 0.22,
    roughness: 0.94,
    metalness: 0.0,
  });
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd78a,
    emissive: new THREE.Color(0xff9e32),
    emissiveIntensity: 0.72,
    roughness: 0.22,
    metalness: 0.1,
  });
  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a8,
    emissive: new THREE.Color(0xffaa38),
    emissiveIntensity: 0.95,
    roughness: 0.18,
    metalness: 0.05,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    roughness: 0.62,
    metalness: 0.55,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    color: 0x1b1f24,
    roughness: 0.85,
    metalness: 0.05,
  });
  const carrotMat = new THREE.MeshStandardMaterial({
    color: 0xf46b1a,
    roughness: 0.68,
    metalness: 0.0,
  });
  const scarfBaseMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
  });
  const hatBandMat = new THREE.MeshStandardMaterial({
    color: 0xb8242e,
    roughness: 0.82,
    metalness: 0.0,
  });
  const garlandPineMat = new THREE.MeshStandardMaterial({
    color: 0x1a4d32,
    roughness: 0.86,
    metalness: 0.0,
  });
  const garlandBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe8a6,
    emissive: new THREE.Color(0xffb83c),
    emissiveIntensity: 0.95,
    roughness: 0.2,
    metalness: 0.0,
  });
  const pierWoodMat = new THREE.MeshStandardMaterial({
    color: 0x765c44,
    bumpMap: textures.woodBump,
    bumpScale: 0.14,
    roughness: 0.89,
    metalness: 0.0,
  });

  disposables.push(
    snowMat,
    snowShadowMat,
    cabinTimberMat,
    darkTimberMat,
    roofSlateMat,
    cabinStoneMat,
    windowGlowMat,
    lanternGlassMat,
    ironMat,
    coalMat,
    carrotMat,
    scarfBaseMat,
    hatBandMat,
    garlandPineMat,
    garlandBulbMat,
    pierWoodMat
  );

  // =========================================================================
  // 1. PLOWED ROADSIDE SNOWBANKS + FROZEN LAKE SHORELINE SNOWBANKS
  // =========================================================================
  const allSnowbanks = [...plan.plowedSnowbanks, ...plan.lakeSnowbanks];
  if (allSnowbanks.length > 0) {
    const bankGeo = buildRoundedSnowbankGeometry();
    disposables.push(bankGeo);
    const bankInst = new THREE.InstancedMesh(bankGeo, snowShadowMat, allSnowbanks.length);
    bankInst.name = 'WinterSnowbanks';
    bankInst.castShadow = false;
    bankInst.receiveShadow = graphics.shadowsEnabled;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < allSnowbanks.length; i++) {
      const b = allSnowbanks[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.width, b.height * 2.0, b.length);
      dummy.updateMatrix();
      bankInst.setMatrixAt(i, dummy.matrix);
    }
    bankInst.instanceMatrix.needsUpdate = true;
    bankInst.computeBoundingSphere();
    group.add(bankInst);
  }

  // =========================================================================
  // 2. ROADSIDE SNOWMEN (Multi-part instanced batches for peak FPS!)
  // =========================================================================
  if (plan.snowmen.length > 0) {
    const count = plan.snowmen.length;

    // Snowman body: 3 stacked snowballs merged cleanly
    const sBot = new THREE.SphereGeometry(0.62, 12, 9).toNonIndexed();
    sBot.scale(1.04, 0.88, 1.04);
    sBot.translate(0, 0.50, 0);
    const sMid = new THREE.SphereGeometry(0.45, 11, 8).toNonIndexed();
    sMid.scale(1.02, 0.92, 1.02);
    sMid.translate(0, 1.24, 0);
    const sHead = new THREE.SphereGeometry(0.32, 10, 8).toNonIndexed();
    sHead.translate(0, 1.84, 0);
    const snowmanBodyGeo = mergeGeometries([sBot, sMid, sHead], false)!;
    sBot.dispose();
    sMid.dispose();
    sHead.dispose();

    // Coal details: 2 eyes + 5 smile dots + 3 torso buttons
    const coalParts: THREE.BufferGeometry[] = [];
    const pushCoal = (r: number, x: number, y: number, z: number) => {
      const g = new THREE.SphereGeometry(r, 6, 5).toNonIndexed();
      g.translate(x, y, z);
      coalParts.push(g);
    };
    pushCoal(0.036, -0.105, 1.91, 0.285);
    pushCoal(0.036, 0.105, 1.91, 0.285);
    // Smile arc
    for (let m = -2; m <= 2; m++) {
      const ang = m * 0.22;
      pushCoal(0.022, Math.sin(ang) * 0.22, 1.74 + Math.abs(m) * 0.014, Math.cos(ang) * 0.29);
    }
    // Torso buttons
    pushCoal(0.044, 0, 1.38, 0.43);
    pushCoal(0.044, 0, 1.21, 0.45);
    pushCoal(0.044, 0, 1.04, 0.42);
    const coalGeo = mergeGeometries(coalParts, false)!;
    coalParts.forEach((g) => g.dispose());

    // Carrot nose pointing forward (+Z)
    const carrotGeo = new THREE.ConeGeometry(0.045, 0.34, 7);
    carrotGeo.rotateX(Math.PI * 0.5);
    carrotGeo.translate(0, 1.83, 0.44);

    // Stick arms (left & right twig arms with small fork)
    const armL = new THREE.CylinderGeometry(0.022, 0.032, 0.85, 5).toNonIndexed();
    armL.rotateZ(1.08);
    armL.translate(-0.74, 1.44, 0.04);
    const armLTwig = new THREE.CylinderGeometry(0.014, 0.02, 0.26, 4).toNonIndexed();
    armLTwig.rotateZ(0.45);
    armLTwig.translate(-1.02, 1.66, 0.04);
    const armR = new THREE.CylinderGeometry(0.022, 0.032, 0.85, 5).toNonIndexed();
    armR.rotateZ(-1.05);
    armR.translate(0.74, 1.44, 0.04);
    const armRTwig = new THREE.CylinderGeometry(0.014, 0.02, 0.26, 4).toNonIndexed();
    armRTwig.rotateZ(-0.42);
    armRTwig.translate(1.02, 1.66, 0.04);
    const armsGeo = mergeGeometries([armL, armLTwig, armR, armRTwig], false)!;
    armL.dispose();
    armLTwig.dispose();
    armR.dispose();
    armRTwig.dispose();

    // Cozy wrapped scarf ring + draping front tail
    const scarfRing = new THREE.TorusGeometry(0.28, 0.068, 7, 14).toNonIndexed();
    scarfRing.rotateX(Math.PI * 0.5);
    scarfRing.translate(0, 1.56, 0);
    const scarfTail = new THREE.BoxGeometry(0.14, 0.48, 0.06).toNonIndexed();
    scarfTail.rotateZ(-0.18);
    scarfTail.rotateX(-0.12);
    scarfTail.translate(0.16, 1.32, 0.34);
    const scarfGeo = mergeGeometries([scarfRing, scarfTail], false)!;
    scarfRing.dispose();
    scarfTail.dispose();

    // Top hat geometry + red hat ribbon
    const hatBrim = new THREE.CylinderGeometry(0.42, 0.42, 0.05, 12).toNonIndexed();
    hatBrim.translate(0, 2.10, 0);
    const hatCrown = new THREE.CylinderGeometry(0.26, 0.24, 0.42, 12).toNonIndexed();
    hatCrown.translate(0, 2.32, 0);
    const topHatGeo = mergeGeometries([hatBrim, hatCrown], false)!;
    hatBrim.dispose();
    hatCrown.dispose();

    const hatBandGeo = new THREE.CylinderGeometry(0.252, 0.248, 0.08, 12);
    hatBandGeo.translate(0, 2.17, 0);

    // Knitted beanie + white snow pom-pom
    const beanieDome = new THREE.SphereGeometry(0.33, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.58).toNonIndexed();
    beanieDome.translate(0, 2.02, 0);
    const beanieCuff = new THREE.TorusGeometry(0.31, 0.055, 6, 12).toNonIndexed();
    beanieCuff.rotateX(Math.PI * 0.5);
    beanieCuff.translate(0, 2.04, 0);
    const beanieGeo = mergeGeometries([beanieDome, beanieCuff], false)!;
    beanieDome.dispose();
    beanieCuff.dispose();

    const pomGeo = new THREE.SphereGeometry(0.085, 7, 6);
    pomGeo.translate(0, 2.38, 0);

    disposables.push(
      snowmanBodyGeo,
      coalGeo,
      carrotGeo,
      armsGeo,
      scarfGeo,
      topHatGeo,
      hatBandGeo,
      beanieGeo,
      pomGeo
    );

    const bodyInst = new THREE.InstancedMesh(snowmanBodyGeo, snowMat, count);
    const coalInst = new THREE.InstancedMesh(coalGeo, coalMat, count);
    const carrotInst = new THREE.InstancedMesh(carrotGeo, carrotMat, count);
    const armsInst = new THREE.InstancedMesh(armsGeo, darkTimberMat, count);
    const scarfInst = new THREE.InstancedMesh(scarfGeo, scarfBaseMat, count);
    bodyInst.name = 'WinterSnowmen_Bodies';
    bodyInst.castShadow = graphics.shadowsEnabled;
    bodyInst.receiveShadow = graphics.shadowsEnabled;
    scarfInst.castShadow = false;
    scarfInst.receiveShadow = graphics.shadowsEnabled;

    const topHatIndices: number[] = [];
    const beanieIndices: number[] = [];
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const s = plan.snowmen[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);
      coalInst.setMatrixAt(i, dummy.matrix);
      carrotInst.setMatrixAt(i, dummy.matrix);
      armsInst.setMatrixAt(i, dummy.matrix);
      scarfInst.setMatrixAt(i, dummy.matrix);
      color.setHex(s.scarfColorHex);
      scarfInst.setColorAt(i, color);
      if (s.hatStyle === 'tophat') {
        topHatIndices.push(i);
      } else {
        beanieIndices.push(i);
      }
    }
    for (const inst of [bodyInst, coalInst, carrotInst, armsInst, scarfInst]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
    if (scarfInst.instanceColor) scarfInst.instanceColor.needsUpdate = true;

    if (topHatIndices.length > 0) {
      const hatInst = new THREE.InstancedMesh(topHatGeo, coalMat, topHatIndices.length);
      const bandInst = new THREE.InstancedMesh(hatBandGeo, hatBandMat, topHatIndices.length);
      hatInst.castShadow = graphics.shadowsEnabled;
      for (let k = 0; k < topHatIndices.length; k++) {
        const s = plan.snowmen[topHatIndices[k]];
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.yaw, 0.06); // jaunty tilt
        dummy.scale.setScalar(s.scale);
        dummy.updateMatrix();
        hatInst.setMatrixAt(k, dummy.matrix);
        bandInst.setMatrixAt(k, dummy.matrix);
      }
      hatInst.instanceMatrix.needsUpdate = true;
      bandInst.instanceMatrix.needsUpdate = true;
      hatInst.computeBoundingSphere();
      bandInst.computeBoundingSphere();
      group.add(hatInst, bandInst);
    }

    if (beanieIndices.length > 0) {
      const beanieInst = new THREE.InstancedMesh(beanieGeo, scarfBaseMat, beanieIndices.length);
      const pomInst = new THREE.InstancedMesh(pomGeo, snowMat, beanieIndices.length);
      for (let k = 0; k < beanieIndices.length; k++) {
        const s = plan.snowmen[beanieIndices[k]];
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(-0.08, s.yaw, 0);
        dummy.scale.setScalar(s.scale);
        dummy.updateMatrix();
        beanieInst.setMatrixAt(k, dummy.matrix);
        pomInst.setMatrixAt(k, dummy.matrix);
        color.setHex(s.scarfColorHex);
        beanieInst.setColorAt(k, color);
      }
      beanieInst.instanceMatrix.needsUpdate = true;
      pomInst.instanceMatrix.needsUpdate = true;
      if (beanieInst.instanceColor) beanieInst.instanceColor.needsUpdate = true;
      beanieInst.computeBoundingSphere();
      pomInst.computeBoundingSphere();
      group.add(beanieInst, pomInst);
    }
  }

  // =========================================================================
  // 3. ALPINE LOG CABINS WITH GLOWING WINDOWS & GPU RISING CHIMNEY SMOKE
  // =========================================================================
  let smokeUniforms: {
    uTime: { value: number };
    uWindDir: { value: THREE.Vector2 };
    uWindStrength: { value: number };
    uSmokeTint: { value: THREE.Color };
  } | null = null;

  if (plan.cabins.length > 0) {
    // Reusable chalet geometry parts (local space, origin at ground floor y = 0, facing +Z)
    const plinthGeo = new THREE.BoxGeometry(7.2, 2.4, 6.2);
    plinthGeo.translate(0, -0.8, 0); // Deeply embedded river-stone foundation for sloped alpine terrain

    const wallsGeo = new THREE.BoxGeometry(6.8, 3.3, 5.6);
    wallsGeo.translate(0, 1.95, 0);

    // Gable end triangles (front +Z and back -Z)
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-3.4, 0);
    gableShape.lineTo(3.4, 0);
    gableShape.lineTo(0, 2.75);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
      depth: 5.6,
      bevelEnabled: false,
    });
    gableGeo.translate(0, 3.6, -2.8);

    // Steep alpine roof panels + thick overhanging sculpted snow roof blanket
    const roofSlopeLen = 4.65;
    const roofAngle = Math.atan2(2.75, 3.4);
    const leftRoof = new THREE.BoxGeometry(roofSlopeLen, 0.24, 7.1).toNonIndexed();
    leftRoof.rotateZ(roofAngle);
    leftRoof.translate(-1.95, 4.92, 0.25);
    const rightRoof = new THREE.BoxGeometry(roofSlopeLen, 0.24, 7.1).toNonIndexed();
    rightRoof.rotateZ(-roofAngle);
    rightRoof.translate(1.95, 4.92, 0.25);
    const roofSlateGeo = mergeGeometries([leftRoof, rightRoof], false)!;
    leftRoof.dispose();
    rightRoof.dispose();

    const leftSnowRoof = new THREE.BoxGeometry(roofSlopeLen + 0.14, 0.34, 7.22).toNonIndexed();
    leftSnowRoof.rotateZ(roofAngle);
    leftSnowRoof.translate(-1.95, 5.18, 0.25);
    const rightSnowRoof = new THREE.BoxGeometry(roofSlopeLen + 0.14, 0.34, 7.22).toNonIndexed();
    rightSnowRoof.rotateZ(-roofAngle);
    rightSnowRoof.translate(1.95, 5.18, 0.25);
    const ridgeSnow = new THREE.CylinderGeometry(0.24, 0.24, 7.22, 7).toNonIndexed();
    ridgeSnow.rotateX(Math.PI * 0.5);
    ridgeSnow.translate(0, 6.46, 0.25);
    const roofSnowGeo = mergeGeometries([leftSnowRoof, rightSnowRoof, ridgeSnow], false)!;
    leftSnowRoof.dispose();
    rightSnowRoof.dispose();
    ridgeSnow.dispose();

    // Front porch deck + support posts + timber front door + stacked firewood
    const porchDeck = new THREE.BoxGeometry(6.8, 0.36, 1.65).toNonIndexed();
    porchDeck.translate(0, 0.32, 3.55);
    const postL = new THREE.CylinderGeometry(0.11, 0.12, 3.25, 6).toNonIndexed();
    postL.translate(-2.95, 1.98, 4.1);
    const postR = new THREE.CylinderGeometry(0.11, 0.12, 3.25, 6).toNonIndexed();
    postR.translate(2.95, 1.98, 4.1);
    const door = new THREE.BoxGeometry(1.18, 2.2, 0.14).toNonIndexed();
    door.translate(0, 1.48, 2.82);
    const frameParts = [porchDeck, postL, postR, door];
    // Window mullion frames
    const mullionSpecs: Array<[number, number, number, number, number, number]> = [
      [-1.95, 2.05, 2.84, 1.38, 1.24, 0.08],
      [1.95, 2.05, 2.84, 1.38, 1.24, 0.08],
      [0, 4.65, 2.84, 1.16, 1.04, 0.08],
      [-3.44, 2.05, 0, 0.08, 1.22, 1.44],
      [3.44, 2.05, 0, 0.08, 1.22, 1.44],
    ];
    for (const [mx, my, mz, mw, mh, md] of mullionSpecs) {
      const f = new THREE.BoxGeometry(mw, mh, md).toNonIndexed();
      f.translate(mx, my, mz);
      frameParts.push(f);
    }
    const trimGeo = mergeGeometries(frameParts, false)!;
    frameParts.forEach((g) => g.dispose());

    // Glowing amber window panes (front, gable attic, left & right sides!)
    const paneParts: THREE.BufferGeometry[] = [];
    const pushPane = (x: number, y: number, z: number, w: number, h: number, d: number) => {
      const p = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      p.translate(x, y, z);
      paneParts.push(p);
    };
    pushPane(-1.95, 2.05, 2.87, 1.18, 1.04, 0.05);
    pushPane(1.95, 2.05, 2.87, 1.18, 1.04, 0.05);
    pushPane(0, 4.65, 2.87, 0.96, 0.84, 0.05);
    pushPane(-3.47, 2.05, 0, 0.05, 1.02, 1.22);
    pushPane(3.47, 2.05, 0, 0.05, 1.02, 1.22);
    const windowPanesGeo = mergeGeometries(paneParts, false)!;
    paneParts.forEach((g) => g.dispose());

    // River-stone chimney rising out of the right-rear roof slope + stone rim cap
    const chimneyShaft = new THREE.BoxGeometry(0.95, 3.2, 0.95).toNonIndexed();
    chimneyShaft.translate(1.95, 5.25, -1.25);
    const chimneyCap = new THREE.BoxGeometry(1.16, 0.22, 1.16).toNonIndexed();
    chimneyCap.translate(1.95, 6.84, -1.25);
    const chimneyGeo = mergeGeometries([chimneyShaft, chimneyCap], false)!;
    chimneyShaft.dispose();
    chimneyCap.dispose();

    // Cozy porch lantern glowing by the front door
    const porchLanternGeo = new THREE.BoxGeometry(0.24, 0.34, 0.24);
    porchLanternGeo.translate(0.92, 2.48, 2.98);

    disposables.push(
      plinthGeo,
      wallsGeo,
      gableGeo,
      roofSlateGeo,
      roofSnowGeo,
      trimGeo,
      windowPanesGeo,
      chimneyGeo,
      porchLanternGeo
    );

    const cabinsGroup = new THREE.Group();
    cabinsGroup.name = 'AlpineLogCabins';
    for (let i = 0; i < plan.cabins.length; i++) {
      const c = plan.cabins[i];
      const chalet = new THREE.Group();
      chalet.position.set(c.x, c.y, c.z);
      chalet.rotation.set(0, c.yaw, 0);
      chalet.scale.setScalar(c.scale);

      const mPlinth = new THREE.Mesh(plinthGeo, cabinStoneMat);
      const mWalls = new THREE.Mesh(wallsGeo, cabinTimberMat);
      const mGable = new THREE.Mesh(gableGeo, cabinTimberMat);
      const mRoof = new THREE.Mesh(roofSlateGeo, roofSlateMat);
      const mRoofSnow = new THREE.Mesh(roofSnowGeo, snowMat);
      const mTrim = new THREE.Mesh(trimGeo, darkTimberMat);
      const mWindows = new THREE.Mesh(windowPanesGeo, windowGlowMat);
      const mChimney = new THREE.Mesh(chimneyGeo, cabinStoneMat);
      const mPorchLight = new THREE.Mesh(porchLanternGeo, lanternGlassMat);

      for (const m of [mPlinth, mWalls, mGable, mRoof, mRoofSnow, mTrim, mChimney]) {
        m.castShadow = graphics.shadowsEnabled;
        m.receiveShadow = graphics.shadowsEnabled;
      }
      chalet.add(
        mPlinth,
        mWalls,
        mGable,
        mRoof,
        mRoofSnow,
        mTrim,
        mWindows,
        mChimney,
        mPorchLight
      );
      cabinsGroup.add(chalet);
    }
    group.add(cabinsGroup);

    // GPU-Animated Rising Chimney Smoke (self-contained ShaderMaterial + InstancedBufferGeometry)
    const puffsPerCabin = graphics.quality === 'low' ? 8 : 14;
    const totalPuffs = plan.cabins.length * puffsPerCabin;
    const smokeQuad = new THREE.PlaneGeometry(1, 1);
    const smokeGeo = new THREE.InstancedBufferGeometry();
    smokeGeo.index = smokeQuad.index;
    smokeGeo.attributes.position = smokeQuad.attributes.position;
    smokeGeo.attributes.uv = smokeQuad.attributes.uv;
    smokeQuad.dispose();

    const smokeOrigins = new Float32Array(totalPuffs * 3);
    const smokeSeeds = new Float32Array(totalPuffs * 4);
    let ptr = 0;
    for (let c = 0; c < plan.cabins.length; c++) {
      const cab = plan.cabins[c];
      for (let p = 0; p < puffsPerCabin; p++) {
        smokeOrigins[ptr * 3] = cab.chimneyTopX;
        smokeOrigins[ptr * 3 + 1] = cab.chimneyTopY + 0.15;
        smokeOrigins[ptr * 3 + 2] = cab.chimneyTopZ;
        // x: phase offset [0, 1], y: rise speed, z: base scale, w: curl seed
        smokeSeeds[ptr * 4] = p / puffsPerCabin + hash2D(c * 31 + p, 101) * 0.06;
        smokeSeeds[ptr * 4 + 1] = 0.12 + hash2D(c * 31 + p, 107) * 0.04;
        smokeSeeds[ptr * 4 + 2] = (0.72 + hash2D(c * 31 + p, 113) * 0.45) * cab.scale;
        smokeSeeds[ptr * 4 + 3] = hash2D(c * 31 + p, 127) * Math.PI * 2;
        ptr++;
      }
    }
    smokeGeo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(smokeOrigins, 3));
    smokeGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(smokeSeeds, 4));
    smokeGeo.instanceCount = totalPuffs;

    smokeUniforms = {
      uTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(0.8, 0.55) },
      uWindStrength: { value: 0.35 },
      uSmokeTint: { value: new THREE.Color(0xeaf0f6) },
    };

    const SMOKE_VERT = /* glsl */ `
      attribute vec3 aOrigin;
      attribute vec4 aSeed;

      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindStrength;

      varying vec2 vUv;
      varying float vLife;

      void main() {
        vUv = uv;
        float life = fract(aSeed.x + uTime * aSeed.y);
        vLife = life;

        // Rise 9.5m above the stone chimney while curling gently downwind
        float rise = life * 9.5;
        float drift = pow(life, 1.35) * (2.6 + uWindStrength * 6.5);
        float swirlX = sin(uTime * 1.1 + aSeed.w + life * 4.5) * (0.28 + life * 0.95);
        float swirlZ = cos(uTime * 0.95 + aSeed.w * 1.3 + life * 4.2) * (0.28 + life * 0.95);
        vec3 center = aOrigin + vec3(
          uWindDir.x * drift + swirlX,
          rise,
          uWindDir.y * drift + swirlZ
        );

        // Expand softly from tight chimney wisp to wide hazy curl
        float size = aSeed.z * mix(0.65, 3.15, pow(life, 0.78));
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldPos = center + (camRight * position.x + camUp * position.y) * size;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `;

    const SMOKE_FRAG = /* glsl */ `
      uniform vec3 uSmokeTint;
      varying vec2 vUv;
      varying float vLife;

      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p);
        if (r > 0.5) discard;

        // Billowing soft radial smoke puff
        float wisp = 1.0 - smoothstep(0.06, 0.5, r);
        float alphaEnv = smoothstep(0.0, 0.14, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
        float alpha = wisp * wisp * alphaEnv * 0.42;
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(uSmokeTint, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `;

    const smokeMat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERT,
      fragmentShader: SMOKE_FRAG,
      uniforms: smokeUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
    });
    const smokeMesh = new THREE.Mesh(smokeGeo, smokeMat);
    smokeMesh.name = 'AlpineCabinChimneySmoke';
    smokeMesh.frustumCulled = false;
    smokeMesh.renderOrder = 10;
    group.add(smokeMesh);
    disposables.push(smokeGeo, smokeMat);
  }

  // =========================================================================
  // 4. FROZEN LAKE SNOW-DUSTED WOODEN PIER + DOCK LANTERN
  // =========================================================================
  if (plan.pier) {
    const p = plan.pier;
    const pierGroup = new THREE.Group();
    pierGroup.name = 'FrozenLakeWoodenPier';
    pierGroup.position.set(p.shoreX, p.deckY, p.shoreZ);
    pierGroup.rotation.set(0, p.yaw, 0);

    // Timber pilings extending deep into the frozen lakebed (-3.8m) and rising above deck (+1.15m)
    const pilingGeo = new THREE.CylinderGeometry(0.14, 0.16, 4.95, 7);
    const deckPlankGeo = new THREE.BoxGeometry(p.width, 0.16, 0.62);
    const railBarGeo = new THREE.BoxGeometry(0.1, 0.1, p.length - 0.4);
    const deckSnowGeo = new THREE.BoxGeometry(0.65, 0.14, p.length - 0.8);
    const pierLampPostGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6);
    const pierLampBulbGeo = new THREE.BoxGeometry(0.28, 0.36, 0.28);
    const pierLampCapGeo = new THREE.ConeGeometry(0.26, 0.22, 4);
    disposables.push(
      pilingGeo,
      deckPlankGeo,
      railBarGeo,
      deckSnowGeo,
      pierLampPostGeo,
      pierLampBulbGeo,
      pierLampCapGeo
    );

    const bays = 6;
    for (let b = 0; b <= bays; b++) {
      const z = (b / bays) * p.length;
      for (const sx of [-p.width * 0.44, p.width * 0.44]) {
        const pile = new THREE.Mesh(pilingGeo, darkTimberMat);
        pile.position.set(sx, -1.35, z);
        pile.castShadow = graphics.shadowsEnabled;
        pile.receiveShadow = graphics.shadowsEnabled;
        pierGroup.add(pile);
      }
    }

    // Individual weathered planks with small natural snow-dusted gaps
    const plankCount = Math.floor(p.length / 0.72);
    for (let k = 0; k < plankCount; k++) {
      const plank = new THREE.Mesh(deckPlankGeo, pierWoodMat);
      plank.position.set(0, 0, k * 0.72 + 0.36);
      plank.receiveShadow = graphics.shadowsEnabled;
      plank.castShadow = graphics.shadowsEnabled;
      pierGroup.add(plank);
    }

    // Side wooden railings & snow-drifted deck edges
    for (const side of [-1, 1] as const) {
      const topRail = new THREE.Mesh(railBarGeo, pierWoodMat);
      topRail.position.set(side * p.width * 0.44, 0.96, p.length * 0.5);
      const midRail = new THREE.Mesh(railBarGeo, pierWoodMat);
      midRail.position.set(side * p.width * 0.44, 0.52, p.length * 0.5);
      const edgeSnow = new THREE.Mesh(deckSnowGeo, snowMat);
      edgeSnow.position.set(side * (p.width * 0.36), 0.12, p.length * 0.5);
      pierGroup.add(topRail, midRail, edgeSnow);
    }

    // Warm dock lantern at the lakeward end of the pier
    const lampPost = new THREE.Mesh(pierLampPostGeo, ironMat);
    lampPost.position.set(p.width * 0.44, 1.55, p.length);
    const lampBulb = new THREE.Mesh(pierLampBulbGeo, lanternGlassMat);
    lampBulb.position.set(p.width * 0.44, 2.74, p.length);
    const lampCap = new THREE.Mesh(pierLampCapGeo, snowMat);
    lampCap.position.set(p.width * 0.44, 3.02, p.length);
    lampCap.rotation.y = Math.PI * 0.25;
    pierGroup.add(lampPost, lampBulb, lampCap);

    group.add(pierGroup);
  }

  // =========================================================================
  // 5. WARM ROADSIDE LANTERN POSTS
  // =========================================================================
  if (plan.lanternPosts.length > 0) {
    const postCount = plan.lanternPosts.length;
    const poleShaft = new THREE.CylinderGeometry(0.065, 0.11, 3.85, 7).toNonIndexed();
    poleShaft.translate(0, 1.92, 0);
    const polePlinth = new THREE.CylinderGeometry(0.16, 0.22, 0.45, 7).toNonIndexed();
    polePlinth.translate(0, 0.22, 0);
    const armHoriz = new THREE.BoxGeometry(0.08, 0.08, 0.85).toNonIndexed();
    armHoriz.translate(0, 3.74, 0.36);
    const armBrace = new THREE.BoxGeometry(0.06, 0.06, 0.58).toNonIndexed();
    armBrace.rotateX(-0.78);
    armBrace.translate(0, 3.46, 0.24);
    const lanternCap = new THREE.ConeGeometry(0.24, 0.18, 6).toNonIndexed();
    lanternCap.translate(0, 3.64, 0.72);
    const postFrameGeo = mergeGeometries(
      [poleShaft, polePlinth, armHoriz, armBrace, lanternCap],
      false
    )!;
    poleShaft.dispose();
    polePlinth.dispose();
    armHoriz.dispose();
    armBrace.dispose();
    lanternCap.dispose();

    const lanternBulbGeo = new THREE.CylinderGeometry(0.14, 0.11, 0.32, 6);
    lanternBulbGeo.translate(0, 3.42, 0.72);

    const lanternSnowTopGeo = new THREE.ConeGeometry(0.23, 0.12, 6);
    lanternSnowTopGeo.translate(0, 3.72, 0.72);

    disposables.push(postFrameGeo, lanternBulbGeo, lanternSnowTopGeo);

    const frameInst = new THREE.InstancedMesh(postFrameGeo, ironMat, postCount);
    const bulbInst = new THREE.InstancedMesh(lanternBulbGeo, lanternGlassMat, postCount);
    const snowTopInst = new THREE.InstancedMesh(lanternSnowTopGeo, snowMat, postCount);
    frameInst.name = 'WinterLanternPosts';
    frameInst.castShadow = graphics.shadowsEnabled;
    frameInst.receiveShadow = graphics.shadowsEnabled;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < postCount; i++) {
      const lp = plan.lanternPosts[i];
      dummy.position.set(lp.x, lp.y, lp.z);
      dummy.rotation.set(0, lp.yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      frameInst.setMatrixAt(i, dummy.matrix);
      bulbInst.setMatrixAt(i, dummy.matrix);
      snowTopInst.setMatrixAt(i, dummy.matrix);
    }
    for (const inst of [frameInst, bulbInst, snowTopInst]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  // =========================================================================
  // 6. FESTIVE WINTER EVERGREEN GARLANDS & WARM GOLDEN FAIRY LIGHTS
  // =========================================================================
  if (plan.garlands.length > 0) {
    const garlandTubeGeos: THREE.BufferGeometry[] = [];
    const bulbMatrices: THREE.Matrix4[] = [];
    const ribbonMatrices: THREE.Matrix4[] = [];
    const archPoleMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (let g = 0; g < plan.garlands.length; g++) {
      const span = plan.garlands[g];
      const curvePts: THREE.Vector3[] = [];
      const steps = 10;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const droop = 4 * t * (1 - t) * span.sag;
        curvePts.push(
          new THREE.Vector3(
            THREE.MathUtils.lerp(span.startX, span.endX, t),
            THREE.MathUtils.lerp(span.startY, span.endY, t) - droop,
            THREE.MathUtils.lerp(span.startZ, span.endZ, t)
          )
        );
      }
      const curve = new THREE.CatmullRomCurve3(curvePts);
      const radius = span.isOverheadArch ? 0.16 : 0.105;
      const tube = new THREE.TubeGeometry(curve, 14, radius, 5, false).toNonIndexed();
      garlandTubeGeos.push(tube);

      // Warm golden fairy light bulbs strung smoothly along the evergreen swag
      const bulbCount = span.isOverheadArch ? 13 : 8;
      for (let b = 1; b < bulbCount; b++) {
        const t = b / bulbCount;
        const pt = curve.getPoint(t);
        dummy.position.set(pt.x, pt.y - radius * 0.78, pt.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(span.isOverheadArch ? 1.15 : 0.9);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());
      }

      // Crimson festive ribbon bow at center of each garland swag
      const mid = curve.getPoint(0.5);
      dummy.position.set(mid.x, mid.y - radius * 0.5, mid.z);
      dummy.rotation.set(0, Math.atan2(span.endX - span.startX, span.endZ - span.startZ), 0);
      dummy.scale.setScalar(span.isOverheadArch ? 1.35 : 0.95);
      dummy.updateMatrix();
      ribbonMatrices.push(dummy.matrix.clone());

      // Tall timber support extensions for overhead garland arches so wires anchor neatly
      if (span.isOverheadArch) {
        for (const [ax, ay, az] of [
          [span.startX, span.startY, span.startZ],
          [span.endX, span.endY, span.endZ],
        ]) {
          const groundY = sampleMeshHeight(ax, az);
          const poleH = Math.max(2.0, ay - groundY + 0.3);
          dummy.position.set(ax, groundY + poleH * 0.5 - 0.1, az);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, poleH, 1);
          dummy.updateMatrix();
          archPoleMatrices.push(dummy.matrix.clone());
        }
      }
    }

    if (garlandTubeGeos.length > 0) {
      const mergedGarlandGeo = mergeGeometries(garlandTubeGeos, false)!;
      garlandTubeGeos.forEach((g) => g.dispose());
      disposables.push(mergedGarlandGeo);
      const garlandMesh = new THREE.Mesh(mergedGarlandGeo, garlandPineMat);
      garlandMesh.name = 'WinterFestiveGarlands';
      garlandMesh.castShadow = false;
      garlandMesh.receiveShadow = graphics.shadowsEnabled;
      group.add(garlandMesh);
    }

    if (bulbMatrices.length > 0) {
      const bulbGeo = new THREE.SphereGeometry(0.085, 6, 5);
      disposables.push(bulbGeo);
      const bulbInst = new THREE.InstancedMesh(bulbGeo, garlandBulbMat, bulbMatrices.length);
      bulbInst.name = 'WinterGarlandLights';
      for (let i = 0; i < bulbMatrices.length; i++) {
        bulbInst.setMatrixAt(i, bulbMatrices[i]);
      }
      bulbInst.instanceMatrix.needsUpdate = true;
      bulbInst.computeBoundingSphere();
      group.add(bulbInst);
    }

    if (ribbonMatrices.length > 0) {
      const bowGeo = new THREE.BoxGeometry(0.32, 0.24, 0.16);
      disposables.push(bowGeo);
      const bowInst = new THREE.InstancedMesh(bowGeo, hatBandMat, ribbonMatrices.length);
      bowInst.name = 'WinterGarlandRibbons';
      for (let i = 0; i < ribbonMatrices.length; i++) {
        bowInst.setMatrixAt(i, ribbonMatrices[i]);
      }
      bowInst.instanceMatrix.needsUpdate = true;
      bowInst.computeBoundingSphere();
      group.add(bowInst);
    }

    if (archPoleMatrices.length > 0) {
      const archPoleGeo = new THREE.CylinderGeometry(0.1, 0.13, 1.0, 7);
      disposables.push(archPoleGeo);
      const archPoleInst = new THREE.InstancedMesh(
        archPoleGeo,
        darkTimberMat,
        archPoleMatrices.length
      );
      archPoleInst.name = 'WinterGarlandArchPoles';
      archPoleInst.castShadow = graphics.shadowsEnabled;
      archPoleInst.receiveShadow = graphics.shadowsEnabled;
      for (let i = 0; i < archPoleMatrices.length; i++) {
        archPoleInst.setMatrixAt(i, archPoleMatrices[i]);
      }
      archPoleInst.instanceMatrix.needsUpdate = true;
      archPoleInst.computeBoundingSphere();
      group.add(archPoleInst);
    }
  }

  // Freeze static transforms for minimal CPU cost
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    if (obj !== group && obj.name !== 'AlpineCabinChimneySmoke') {
      obj.matrixAutoUpdate = false;
    }
  });

  function update(elapsed: number, _dt: number, nightGlow: number, windStrength: number) {
    // Warm amber glow ramps smoothly from cozy winter daylight glint to rich twilight hearth warmth
    const clampedGlow = THREE.MathUtils.clamp(nightGlow, 0, 1);
    windowGlowMat.emissiveIntensity = 0.55 + clampedGlow * 2.15;
    lanternGlassMat.emissiveIntensity = 0.8 + clampedGlow * 2.55;
    garlandBulbMat.emissiveIntensity =
      0.85 + clampedGlow * 2.35 + Math.sin(elapsed * 2.6) * 0.12;

    if (smokeUniforms) {
      smokeUniforms.uTime.value = elapsed;
      smokeUniforms.uWindStrength.value = THREE.MathUtils.clamp(windStrength, 0, 1);
      // Soft blue-grey woodsmoke at night vs crisp luminous steam-white in daylight
      const daySmoke = 1.0 - clampedGlow * 0.42;
      smokeUniforms.uSmokeTint.value.setRGB(
        0.9 * daySmoke,
        0.93 * daySmoke,
        0.97 * daySmoke
      );
    }
  }

  return {
    group,
    plan,
    update,
    getStats: () => ({
      snowmen: plan.snowmen.length,
      cabins: plan.cabins.length,
      lanternPosts: plan.lanternPosts.length,
      garlands: plan.garlands.length,
      plowedSnowbanks: plan.plowedSnowbanks.length,
      hasPier: plan.pier !== null,
    }),
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
