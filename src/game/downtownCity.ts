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
    businessCount: number;
    streetLightCount: number;
    parkedCarCount: number;
    busStopCount: number;
    trashCanCount: number;
    streetPropCount: number;
    gltfBuildingCount: number;
  };
  dispose: () => void;
}

export interface BuildingSlot {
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
  businessIndex: number;
  nearRoad: boolean;
}

export interface StreetPropPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  side: -1 | 1;
}

export interface ParkedCarPlacement extends StreetPropPlacement {
  colorHex: number;
  lengthScale: number;
  heightScale: number;
  lateralOffset: number;
}

export interface UrbanTreePlacement extends StreetPropPlacement {
  scale: number;
  tint: number;
}

export interface DowntownStreetscapeLayout {
  buildings: BuildingSlot[];
  businesses: BuildingSlot[];
  streetLights: StreetPropPlacement[];
  trees: UrbanTreePlacement[];
  parkedCars: ParkedCarPlacement[];
  busStops: StreetPropPlacement[];
  trashCans: StreetPropPlacement[];
}

/** Curbside parking apron spans from tarmac edge out to the raised sidewalk curb. */
export const DOWNTOWN_PARKING_INNER = ROAD_HALF_WIDTH + 0.04;
export const DOWNTOWN_SIDEWALK_INNER = ROAD_HALF_WIDTH + 2.28; // 6.68m from centerline
export const DOWNTOWN_SIDEWALK_OUTER = ROAD_HALF_WIDTH + 6.45; // 10.85m from centerline
export const DOWNTOWN_SIDEWALK_LIFT = ROAD_SURFACE_OFFSET + 0.16;
export const DOWNTOWN_PARKED_CAR_OFFSET = ROAD_HALF_WIDTH + 1.22; // 5.62m (safely clear of 4.4m tarmac & 6.68m curb)

const BUSINESS_CATALOG = [
  { name: 'ROASTERY', bg: '#203128', fg: '#f6ead2', accent: '#d99a38' },
  { name: 'VELO SHOP', bg: '#1d2d44', fg: '#f5f7fa', accent: '#e0533c' },
  { name: 'BAKERY', bg: '#4a2822', fg: '#fff1d9', accent: '#e8b34a' },
  { name: 'BISTRO', bg: '#2c1f2e', fg: '#f7ece1', accent: '#d96b43' },
  { name: 'BOOKS', bg: '#223843', fg: '#f2efe6', accent: '#c9a24c' },
  { name: 'MARKET', bg: '#27422c', fg: '#f5f2e6', accent: '#62b35c' },
  { name: 'COFFEE', bg: '#38251d', fg: '#f8ebd8', accent: '#d89b48' },
  { name: 'DELI', bg: '#5a2323', fg: '#fff6e8', accent: '#f0c14b' },
] as const;

const PARKED_CAR_COLORS = [
  0xd8dde3, // metallic silver
  0x26384d, // midnight navy
  0x4b5563, // slate grey
  0x8c2f39, // burgundy
  0x2d5242, // British racing green
  0xedeae2, // pearl white
  0x2a2f36, // obsidian charcoal
  0xdca82b, // city cab amber
  0x3f6585, // steel blue
  0x7a6a58, // warm bronze
] as const;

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
  const minClearanceFromRoad = DOWNTOWN_SIDEWALK_OUTER - 0.15;
  const occupied: Array<{ x: number; z: number; r: number }> = [];

  const brickTints = [0x8b443b, 0x9c4f41, 0x7d3d35, 0xa25b49];
  const limestoneTints = [0xd8d0be, 0xcec5b1, 0xe0d8c6, 0xc4bca9];
  const brownstoneTints = [0x7c5346, 0x8a5d4e, 0x6e483d, 0x946858];
  const slateTints = [0x3d4856, 0x475363, 0x353f4d, 0x505c6b];
  const towerTints = [0x6e7b8a, 0x5c6a7a, 0x7e8a96, 0x546270];
  const awningAccents = [0x2a5f42, 0x9b2c2c, 0x264b6e, 0xc7892b, 0x354f52];

  const canPlaceLot = (x: number, z: number, halfFootprint: number): boolean => {
    const rq = track.queryRoad(x, z);
    if (rq.distance < minClearanceFromRoad + halfFootprint * 0.44) return false;
    for (let i = 0; i < occupied.length; i++) {
      const o = occupied[i];
      const minSep = o.r + halfFootprint;
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz < minSep * minSep) return false;
    }
    return true;
  };

  // 1. Primary street-frontage business buildings lining both sidewalks (facing the avenue)
  let businessCursor = 0;
  for (let i = 0; i < n; i += stride) {
    const pt = pts[i];
    const streetYaw = Math.atan2(pt.tx, pt.tz);
    for (const side of [-1, 1] as const) {
      const salt = side < 0 ? 13 : 41;
      const width = 10.5 + hash2D(i, salt + 1) * 5.0;
      const depth = 9.0 + hash2D(i, salt + 2) * 4.4;
      const setback = DOWNTOWN_SIDEWALK_OUTER + depth * 0.5 + 0.25 + hash2D(i, salt + 3) * 0.85;
      const bx = pt.x + pt.rx * side * setback;
      const bz = pt.z + pt.rz * side * setback;
      const footprintR = Math.hypot(width, depth) * 0.43;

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
        businessIndex: businessCursor++ % BUSINESS_CATALOG.length,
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
      const setback = DOWNTOWN_SIDEWALK_OUTER + 20.5 + hash2D(i, salt + 3) * 28.0;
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
        businessIndex: -1,
        nearRoad: false,
      });
      occupied.push({ x: bx, z: bz, r: footprintR });
    }
  }

  return slots;
}

/**
 * Pure deterministic layout generator for all Downtown streetscape elements:
 * buildings/businesses, street lights, boulevard trees, curbside parked cars,
 * sidewalk bus stops, and municipal trash cans.
 */
export function computeDowntownStreetscapeLayout(
  track: TrackData,
  quality: GraphicsConfig['quality']
): DowntownStreetscapeLayout {
  const buildings = computeDowntownBuildingSlots(track, quality);
  const businesses = buildings.filter((b) => b.nearRoad);
  const streetLights: StreetPropPlacement[] = [];
  const trees: UrbanTreePlacement[] = [];
  const parkedCars: ParkedCarPlacement[] = [];
  const busStops: StreetPropPlacement[] = [];
  const trashCans: StreetPropPlacement[] = [];

  const pts = track.points;
  const n = pts.length;
  const urbanTreeTints = [0x4c963d, 0x5ca644, 0x3f8435, 0x68ae4c];

  // Track checkpoint sample indices to keep crosswalk approaches clear of parked cars & shelters
  const checkpointSamples = track.checkpoints.map((cp) => cp.sampleIndex);
  const isNearCheckpoint = (idx: number, radiusSamples: number): boolean => {
    for (let c = 0; c < checkpointSamples.length; c++) {
      const diff = Math.abs(idx - checkpointSamples[c]);
      const wrapped = track.isClosedLoop ? Math.min(diff, n - diff) : diff;
      if (wrapped <= radiusSamples) return true;
    }
    return false;
  };

  // 1. Bus Stops (shelters placed cleanly on the wide sidewalk along straight/gentle sections)
  const busStopSamplesBySide: Record<'-1' | '1', number[]> = { '-1': [], '1': [] };
  const busStopStep = quality === 'low' ? 48 : 34;
  for (let i = 10; i < n; i += busStopStep) {
    const side: -1 | 1 = (Math.floor(i / busStopStep) % 2 === 0 ? 1 : -1) as -1 | 1;
    if (isNearCheckpoint(i, 4)) continue;
    const pt = pts[i];
    if (Math.abs(pt.curvature) > 0.015) continue;

    const streetYaw = Math.atan2(pt.tx, pt.tz);
    const faceStreetYaw = side > 0 ? streetYaw - Math.PI * 0.5 : streetYaw + Math.PI * 0.5;
    const shelterOffset = DOWNTOWN_SIDEWALK_INNER + 1.95; // ~8.63m from road center
    const sx = pt.x + pt.rx * side * shelterOffset;
    const sz = pt.z + pt.rz * side * shelterOffset;
    const sy = pt.y + DOWNTOWN_SIDEWALK_LIFT;
    busStops.push({ x: sx, y: sy, z: sz, yaw: faceStreetYaw, side });
    busStopSamplesBySide[String(side) as '-1' | '1'].push(i);

    // Pair every bus stop with a municipal trash can right beside its shelter approach
    const binOffset = DOWNTOWN_SIDEWALK_INNER + 0.52;
    const bx = pt.x + pt.rx * side * binOffset + pt.tx * 2.55;
    const bz = pt.z + pt.rz * side * binOffset + pt.tz * 2.55;
    trashCans.push({ x: bx, y: sy, z: bz, yaw: faceStreetYaw, side });
  }

  const isNearBusStop = (idx: number, side: -1 | 1, radiusSamples: number): boolean => {
    const arr = busStopSamplesBySide[String(side) as '-1' | '1'];
    for (let k = 0; k < arr.length; k++) {
      const diff = Math.abs(idx - arr[k]);
      const wrapped = track.isClosedLoop ? Math.min(diff, n - diff) : diff;
      if (wrapped <= radiusSamples) return true;
    }
    return false;
  };

  // 2. Street Lights, Boulevard Trees & Municipal Trash Cans along both sidewalks
  const propStep = quality === 'low' ? 10 : 7;
  for (let i = 0; i < n; i += propStep) {
    const pt = pts[i];
    const streetYaw = Math.atan2(pt.tx, pt.tz);
    for (const side of [-1, 1] as const) {
      const curbOffset = DOWNTOWN_SIDEWALK_INNER + 0.45; // 7.13m from road centerline
      const px = pt.x + pt.rx * side * curbOffset;
      const pz = pt.z + pt.rz * side * curbOffset;
      const py = pt.y + DOWNTOWN_SIDEWALK_LIFT;
      const lampYaw = side > 0 ? streetYaw - Math.PI * 0.5 : streetYaw + Math.PI * 0.5;
      streetLights.push({ x: px, y: py, z: pz, yaw: lampYaw, side });

      // Place a municipal trash can beside roughly half of the street lights (clear of bus stops)
      if (!isNearBusStop(i, side, 2) && hash2D(i, side + 211) < (quality === 'low' ? 0.35 : 0.55)) {
        const bx = px + pt.tx * 1.15;
        const bz = pz + pt.tz * 1.15;
        trashCans.push({ x: bx, y: py, z: bz, yaw: lampYaw, side });
      }

      // Offset boulevard tree cleanly between lampposts (skip right in front of bus stops)
      const treeIdx = (i + Math.floor(propStep * 0.5)) % n;
      if (!isNearBusStop(treeIdx, side, 2)) {
        const treePt = pts[treeIdx];
        const treeOffset = DOWNTOWN_SIDEWALK_INNER + 1.05; // 7.73m from centerline
        const tx = treePt.x + treePt.rx * side * treeOffset;
        const tz = treePt.z + treePt.rz * side * treeOffset;
        const ty = treePt.y + DOWNTOWN_SIDEWALK_LIFT;
        trees.push({
          x: tx,
          y: ty,
          z: tz,
          yaw: hash2D(i, side + 91) * Math.PI * 2,
          scale: 0.85 + hash2D(i, side + 97) * 0.36,
          tint: urbanTreeTints[Math.floor(hash2D(i, side + 101) * urbanTreeTints.length)],
          side,
        });
      }
    }
  }

  // 3. Parked Cars parallel along the curbside parking lane (strictly outside main riding tarmac!)
  const carStep = quality === 'low' ? 9 : 6;
  const placedCars: Array<{ x: number; z: number }> = [];
  for (let i = 4; i < n; i += carStep) {
    if (isNearCheckpoint(i, 3)) continue;
    const pt = pts[i];
    if (Math.abs(pt.curvature) > 0.018) continue;
    const streetYaw = Math.atan2(pt.tx, pt.tz);

    for (const side of [-1, 1] as const) {
      if (isNearBusStop(i, side, 3)) continue;
      const roll = hash2D(i, side < 0 ? 313 : 419);
      if (roll > (quality === 'low' ? 0.45 : 0.68)) continue;

      const lateralOffset = side * DOWNTOWN_PARKED_CAR_OFFSET;
      const cx = pt.x + pt.rx * lateralOffset;
      const cz = pt.z + pt.rz * lateralOffset;

      // Guarantee generous bumper-to-bumper spacing (>= 6.8m) and zero overlap on inside turns
      let tooClose = false;
      for (let k = 0; k < placedCars.length; k++) {
        const dx = cx - placedCars[k].x;
        const dz = cz - placedCars[k].z;
        if (dx * dx + dz * dz < 6.8 * 6.8) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      // Double-check against queryRoad so cars NEVER clip into tarmac even near sharp bends
      const rq = track.queryRoad(cx, cz);
      if (rq.distance < ROAD_HALF_WIDTH + 0.98) continue;

      // Right-hand side cars face forward (+tangent), left-hand side cars face opposing traffic
      const carYaw = side > 0 ? streetYaw : streetYaw + Math.PI;
      const colorIdx = Math.floor(hash2D(i, side < 0 ? 503 : 607) * PARKED_CAR_COLORS.length);
      const bodyRoll = hash2D(i, side < 0 ? 709 : 811);
      parkedCars.push({
        x: cx,
        y: pt.y + ROAD_SURFACE_OFFSET - 0.01,
        z: cz,
        yaw: carYaw,
        side,
        colorHex: PARKED_CAR_COLORS[colorIdx],
        lengthScale: 0.92 + bodyRoll * 0.22,
        heightScale: bodyRoll > 0.72 ? 1.18 : 0.94 + bodyRoll * 0.12,
        lateralOffset,
      });
      placedCars.push({ x: cx, z: cz });
    }
  }

  return {
    buildings,
    businesses,
    streetLights,
    trees,
    parkedCars,
    busStops,
    trashCans,
  };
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

  ctxA.fillStyle = '#e8e5df';
  ctxA.fillRect(0, 0, w, h);

  ctxA.fillStyle = 'rgba(20, 22, 26, 0.08)';
  for (let y = 0; y < h; y += 8) {
    ctxA.fillRect(0, y, w, 1);
  }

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

      ctxA.fillStyle = '#232830';
      ctxA.fillRect(wx - 2, wy - 3, ww + 4, wh + 6);

      ctxA.fillStyle = '#d4d0c8';
      ctxA.fillRect(wx - 3, wy + wh + 2, ww + 6, 4);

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

      ctxA.fillStyle = '#1d2229';
      ctxA.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
      ctxA.fillRect(wx, wy + wh * 0.52 - 1, ww, 2);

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
 * Generates crisp concrete sidewalk paving-slab texture with granite curb edge and subtle grit.
 */
function createSidewalkPavingTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm light urban concrete base
  ctx.fillStyle = '#c5c7c9';
  ctx.fillRect(0, 0, w, h);

  // Granite curb band along inner UV u=[0..0.16]
  const curbW = Math.round(w * 0.16);
  ctx.fillStyle = '#9ea3a8';
  ctx.fillRect(0, 0, curbW, h);
  ctx.fillStyle = '#d6d9dc';
  ctx.fillRect(curbW - 3, 0, 3, h);
  ctx.fillStyle = '#73787e';
  ctx.fillRect(curbW, 0, 2, h);

  // Subtle concrete paving stone tonal shifts & expansion joints
  const slabCols = 3;
  const slabRows = 4;
  const startX = curbW + 2;
  const slabW = (w - startX) / slabCols;
  const slabH = h / slabRows;

  for (let r = 0; r < slabRows; r++) {
    for (let c = 0; c < slabCols; c++) {
      const shade = 192 + Math.round((hash2D(c * 17 + 3, r * 29 + 7) - 0.5) * 16);
      ctx.fillStyle = `rgb(${shade}, ${shade + 1}, ${shade - 1})`;
      ctx.fillRect(startX + c * slabW + 1, r * slabH + 1, slabW - 2, slabH - 2);
    }
  }

  // Crisp concrete expansion joints
  ctx.fillStyle = 'rgba(72, 76, 82, 0.42)';
  for (let r = 0; r < slabRows; r++) {
    ctx.fillRect(0, Math.round(r * slabH), w, 2);
  }
  for (let c = 1; c < slabCols; c++) {
    ctx.fillRect(Math.round(startX + c * slabW), 0, 2, h);
  }

  // Fine surface aggregate speckle
  for (let i = 0; i < 650; i++) {
    const sx = Math.floor(hash2D(i, 911) * w);
    const sy = Math.floor(hash2D(i, 929) * h);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(40,44,50,0.10)';
    ctx.fillRect(sx, sy, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates warm backlit ground-floor shop display window texture (retail interior glow & framing).
 */
function createShopWindowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dark bronze/charcoal frame
  ctx.fillStyle = '#1b2026';
  ctx.fillRect(0, 0, w, h);

  const bays = 3;
  const pad = 10;
  const bayW = (w - pad * (bays + 1)) / bays;
  const bayH = h - pad * 2;

  for (let b = 0; b < bays; b++) {
    const x = pad + b * (bayW + pad);
    const y = pad;
    const grad = ctx.createLinearGradient(x, y, x, y + bayH);
    grad.addColorStop(0, '#ffe3a8');
    grad.addColorStop(0.55, '#f2ba68');
    grad.addColorStop(1, '#8c6137');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, bayW, bayH);

    // Subtle interior shelving / cafe silhouette depth
    ctx.fillStyle = 'rgba(42, 30, 22, 0.34)';
    ctx.fillRect(x + 4, y + bayH * 0.62, bayW - 8, bayH * 0.36);
    ctx.fillStyle = 'rgba(255, 250, 232, 0.24)';
    ctx.fillRect(x + 6, y + 8, bayW * 0.28, bayH * 0.45);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates crisp storefront fascia signboard texture for a downtown business.
 */
function createBusinessSignTexture(
  entry: (typeof BUSINESS_CATALOG)[number]
): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = entry.bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle top & bottom brass/accent trim rails
  ctx.fillStyle = entry.accent;
  ctx.fillRect(0, 0, w, 5);
  ctx.fillRect(0, h - 5, w, 5);

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 10, w - 16, h - 20);

  ctx.fillStyle = entry.fg;
  ctx.font = '700 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(entry.name, w * 0.5, h * 0.52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates illuminated transit-map lightbox texture for Downtown bus stop shelters.
 */
function createBusMapLightboxTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f2f5f8';
  ctx.fillRect(0, 0, w, h);

  // Header strip
  ctx.fillStyle = '#1f4e79';
  ctx.fillRect(0, 0, w, 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('METRO BUS', w * 0.5, 17);

  // Schematic colored transit route lines
  const lines = [
    { color: '#d9483b', pts: [[18, 52], [54, 88], [108, 88]] },
    { color: '#2b7a4b', pts: [[24, 160], [54, 120], [96, 56]] },
    { color: '#e59f24', pts: [[16, 118], [110, 146]] },
  ];
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const l of lines) {
    ctx.strokeStyle = l.color;
    ctx.beginPath();
    ctx.moveTo(l.pts[0][0], l.pts[0][1]);
    for (let i = 1; i < l.pts.length; i++) {
      ctx.lineTo(l.pts[i][0], l.pts[i][1]);
    }
    ctx.stroke();
  }

  // Station dots
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#1b2430';
  ctx.lineWidth = 2;
  for (const [sx, sy] of [
    [54, 88],
    [54, 120],
    [82, 88],
    [96, 56],
    [24, 160],
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Builds the curbside asphalt parking apron flanking both edges of the riding tarmac.
 */
function buildParkingApronRibbon(track: TrackData): THREE.BufferGeometry {
  const pts = track.points;
  const n = pts.length;
  const segCount = track.isClosedLoop ? n : n - 1;
  const innerOffset = DOWNTOWN_PARKING_INNER;
  const outerOffset = DOWNTOWN_SIDEWALK_INNER + 0.06;
  const lift = ROAD_SURFACE_OFFSET - 0.012;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const side of [-1, 1] as const) {
    const baseVertex = positions.length / 3;
    for (let i = 0; i <= segCount; i++) {
      const pt = pts[i % n];
      const vCoord = pt.s * 0.2;
      const ix = pt.x + pt.rx * side * innerOffset;
      const iz = pt.z + pt.rz * side * innerOffset;
      const ox = pt.x + pt.rx * side * outerOffset;
      const oz = pt.z + pt.rz * side * outerOffset;
      const y = pt.y + lift;

      positions.push(ix, y, iz, ox, y, oz);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, vCoord, 1, vCoord);
    }
    for (let i = 0; i < segCount; i++) {
      const row0 = baseVertex + i * 2;
      const row1 = baseVertex + (i + 1) * 2;
      if (side > 0) {
        indices.push(row0, row1, row0 + 1, row0 + 1, row1, row1 + 1);
      } else {
        indices.push(row0, row0 + 1, row1, row0 + 1, row1 + 1, row1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds raised concrete sidewalks with granite curb lips flanking both sides of Downtown.
 */
function buildDowntownSidewalkRibbon(track: TrackData): THREE.BufferGeometry {
  const pts = track.points;
  const n = pts.length;
  const segCount = track.isClosedLoop ? n : n - 1;
  const innerOffset = DOWNTOWN_SIDEWALK_INNER;
  const outerOffset = DOWNTOWN_SIDEWALK_OUTER;
  const curbLift = DOWNTOWN_SIDEWALK_LIFT;
  const curbBase = ROAD_SURFACE_OFFSET - 0.08;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const side of [-1, 1] as const) {
    const baseVertex = positions.length / 3;
    for (let i = 0; i <= segCount; i++) {
      const pt = pts[i % n];
      const vCoord = pt.s * 0.22;
      const ix = pt.x + pt.rx * side * innerOffset;
      const iz = pt.z + pt.rz * side * innerOffset;
      const ox = pt.x + pt.rx * side * outerOffset;
      const oz = pt.z + pt.rz * side * outerOffset;
      const baseY = pt.y;

      positions.push(
        ix, baseY + curbBase, iz,
        ix, baseY + curbLift, iz,
        ox, baseY + curbLift, oz
      );
      normals.push(
        -pt.rx * side, 0.22, -pt.rz * side,
        0, 1, 0,
        0, 1, 0
      );
      uvs.push(
        0, vCoord,
        0.16, vCoord,
        1, vCoord
      );
    }

    for (let i = 0; i < segCount; i++) {
      const row0 = baseVertex + i * 3;
      const row1 = baseVertex + (i + 1) * 3;
      if (side > 0) {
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

  const layout = computeDowntownStreetscapeLayout(track, graphics.quality);
  const {
    buildings: slots,
    businesses: nearSlots,
    streetLights: lampPlacements,
    trees: treePlacements,
    parkedCars,
    busStops,
    trashCans,
  } = layout;

  // 1. Curbside Parking Apron + Textured Concrete Sidewalks & Raised Granite Curbs
  const parkingGeo = buildParkingApronRibbon(track);
  const parkingMat = new THREE.MeshStandardMaterial({
    color: 0x3b4046,
    roughness: 0.9,
    metalness: 0.04,
  });
  const parkingMesh = new THREE.Mesh(parkingGeo, parkingMat);
  parkingMesh.name = 'DowntownParkingApron';
  parkingMesh.receiveShadow = true;
  parkingMesh.matrixAutoUpdate = false;
  parkingMesh.updateMatrix();
  group.add(parkingMesh);
  ownedGeometries.push(parkingGeo);
  ownedMaterials.push(parkingMat);

  const sidewalkTex = createSidewalkPavingTexture();
  ownedTextures.push(sidewalkTex);
  const sidewalkGeo = buildDowntownSidewalkRibbon(track);
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.03,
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
      const frac = (s / (stripesPerCrosswalk - 1) - 0.5) * 2;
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

  // 3. Modular City Buildings & Street-Level Businesses (Windows, Awnings, Signboards, Blade Signs)
  const { albedoMap, emissiveMap } = createUrbanWindowFacadeTextures();
  const shopWindowTex = createShopWindowTexture();
  ownedTextures.push(albedoMap, emissiveMap, shopWindowTex);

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
    color: 0x22272e,
    roughness: 0.62,
    metalness: 0.22,
  });
  const shopWindowMat = new THREE.MeshStandardMaterial({
    map: shopWindowTex,
    emissiveMap: shopWindowTex,
    emissive: new THREE.Color(0xffd896),
    emissiveIntensity: 0.38,
    roughness: 0.24,
    metalness: 0.18,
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
  const bladeBracketMat = new THREE.MeshStandardMaterial({
    color: 0x1e242a,
    roughness: 0.45,
    metalness: 0.72,
  });
  ownedMaterials.push(
    facadeMat,
    storefrontMat,
    shopWindowMat,
    corniceMat,
    awningMat,
    bladeBracketMat
  );

  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  bodyGeo.translate(0, 0.5, 0);
  const plinthGeo = new THREE.BoxGeometry(1.015, 1, 1.015);
  plinthGeo.translate(0, 0.5, 0);
  const roofCorniceGeo = new THREE.BoxGeometry(1.04, 1, 1.04);
  roofCorniceGeo.translate(0, 0.5, 0);
  const awningGeo = new THREE.BoxGeometry(0.76, 0.42, 1.38);
  awningGeo.rotateX(0.28);
  const shopWindowGeo = new THREE.PlaneGeometry(1, 1);
  const fasciaSignGeo = new THREE.BoxGeometry(1, 0.92, 0.14);
  const bladeSignGeo = new THREE.BoxGeometry(0.10, 0.72, 1.15);
  ownedGeometries.push(
    bodyGeo,
    plinthGeo,
    roofCorniceGeo,
    awningGeo,
    shopWindowGeo,
    fasciaSignGeo,
    bladeSignGeo
  );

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

    const isStreetLevel = tierName === 'StreetFrontage';
    const awningInst = isStreetLevel
      ? new THREE.InstancedMesh(awningGeo, awningMat, tierSlots.length)
      : null;
    const windowInst = isStreetLevel
      ? new THREE.InstancedMesh(shopWindowGeo, shopWindowMat, tierSlots.length)
      : null;
    const bladeInst = isStreetLevel
      ? new THREE.InstancedMesh(bladeSignGeo, awningMat, tierSlots.length)
      : null;

    if (awningInst) {
      awningInst.name = `${tierName}_Awnings`;
      awningInst.receiveShadow = true;
    }
    if (windowInst) {
      windowInst.name = `${tierName}_ShopWindows`;
    }
    if (bladeInst) {
      bladeInst.name = `${tierName}_BladeSigns`;
    }

    for (let i = 0; i < tierSlots.length; i++) {
      const s = tierSlots[i];
      const groundH = Math.min(4.4, s.height * 0.25);
      const upperH = Math.max(4.0, s.height - groundH);

      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.width, groundH, s.depth);
      dummy.updateMatrix();
      groundInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, s.y + groundH, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.width, upperH, s.depth);
      dummy.updateMatrix();
      upperInst.setMatrixAt(i, dummy.matrix);
      color.setHex(s.facadeTintHex);
      upperInst.setColorAt(i, color);

      dummy.position.set(s.x, s.y + s.height, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.width, 0.72, s.depth);
      dummy.updateMatrix();
      corniceInst.setMatrixAt(i, dummy.matrix);

      if (isStreetLevel) {
        const fwdX = Math.sin(s.yaw);
        const fwdZ = Math.cos(s.yaw);
        const rightX = Math.cos(s.yaw);
        const rightZ = -Math.sin(s.yaw);

        // Warm lit ground-floor business display windows flush on facade front
        if (windowInst) {
          const frontDist = s.depth * 0.508 + 0.04;
          dummy.position.set(
            s.x + fwdX * frontDist,
            s.y + groundH * 0.44,
            s.z + fwdZ * frontDist
          );
          dummy.rotation.set(0, s.yaw, 0);
          dummy.scale.set(s.width * 0.82, groundH * 0.62, 1);
          dummy.updateMatrix();
          windowInst.setMatrixAt(i, dummy.matrix);
        }

        // Colorful retail awning over the sidewalk
        if (awningInst) {
          const awningDist = s.depth * 0.5 + 0.52;
          dummy.position.set(
            s.x + fwdX * awningDist,
            s.y + groundH - 0.62,
            s.z + fwdZ * awningDist
          );
          dummy.rotation.set(0, s.yaw, 0);
          dummy.scale.set(s.width * 0.76, 1, 1);
          dummy.updateMatrix();
          awningInst.setMatrixAt(i, dummy.matrix);
          color.setHex(s.accentColorHex);
          awningInst.setColorAt(i, color);
        }

        // Perpendicular projecting boutique blade sign visible down the avenue
        if (bladeInst) {
          const bladeDist = s.depth * 0.5 + 0.78;
          const lateralShift = s.width * 0.34;
          dummy.position.set(
            s.x + fwdX * bladeDist + rightX * lateralShift,
            s.y + groundH + 0.55,
            s.z + fwdZ * bladeDist + rightZ * lateralShift
          );
          dummy.rotation.set(0, s.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          bladeInst.setMatrixAt(i, dummy.matrix);
          color.setHex(s.accentColorHex);
          bladeInst.setColorAt(i, color);
        }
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

    for (const extra of [windowInst, awningInst, bladeInst]) {
      if (!extra) continue;
      extra.instanceMatrix.needsUpdate = true;
      if (extra.instanceColor) extra.instanceColor.needsUpdate = true;
      extra.computeBoundingSphere();
      extra.matrixAutoUpdate = false;
      extra.updateMatrix();
      proceduralBuildingGroup.add(extra);
    }
  };

  buildBuildingTier('StreetFrontage', nearSlots, graphics.shadowsEnabled);
  buildBuildingTier('SkylineTowers', farSlots, false);

  // 3b. Illuminated Business Fascia Signboards (always visible over storefronts, grouped into 8 InstancedMeshes)
  const businessSignMaterials: THREE.MeshStandardMaterial[] = [];
  const signBuckets: BuildingSlot[][] = BUSINESS_CATALOG.map(() => []);
  for (const b of nearSlots) {
    if (b.businessIndex >= 0) {
      signBuckets[b.businessIndex % BUSINESS_CATALOG.length].push(b);
    }
  }
  for (let bi = 0; bi < BUSINESS_CATALOG.length; bi++) {
    const list = signBuckets[bi];
    if (list.length === 0) continue;
    const signTex = createBusinessSignTexture(BUSINESS_CATALOG[bi]);
    ownedTextures.push(signTex);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: new THREE.Color(0xfff2d6),
      emissiveIntensity: 0.22,
      roughness: 0.45,
      metalness: 0.12,
    });
    ownedMaterials.push(signMat);
    businessSignMaterials.push(signMat);

    const signInst = new THREE.InstancedMesh(fasciaSignGeo, signMat, list.length);
    signInst.name = `DowntownBusinessSign_${BUSINESS_CATALOG[bi].name}`;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const groundH = Math.min(4.4, s.height * 0.25);
      const fwdX = Math.sin(s.yaw);
      const fwdZ = Math.cos(s.yaw);
      const signDist = s.depth * 0.51 + 0.16;
      dummy.position.set(
        s.x + fwdX * signDist,
        s.y + groundH + 0.26,
        s.z + fwdZ * signDist
      );
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(Math.min(6.4, s.width * 0.58), 1, 1);
      dummy.updateMatrix();
      signInst.setMatrixAt(i, dummy.matrix);
    }
    signInst.instanceMatrix.needsUpdate = true;
    signInst.computeBoundingSphere();
    signInst.matrixAutoUpdate = false;
    signInst.updateMatrix();
    group.add(signInst);
  }

  // 4. Upgraded City Street Lights (tapered cast-iron pole + curved arm + luminaire hood + glowing LED lamp)
  const poleParts: THREE.BufferGeometry[] = [];
  const poleBase = new THREE.CylinderGeometry(0.16, 0.23, 0.72, 8).toNonIndexed();
  poleBase.translate(0, 0.36, 0);
  const poleShaft = new THREE.CylinderGeometry(0.068, 0.115, 5.2, 8).toNonIndexed();
  poleShaft.translate(0, 2.75, 0);
  const poleCollar = new THREE.CylinderGeometry(0.11, 0.13, 0.18, 8).toNonIndexed();
  poleCollar.translate(0, 0.76, 0);
  const poleArmMain = new THREE.BoxGeometry(0.08, 0.08, 1.55).toNonIndexed();
  poleArmMain.rotateX(-0.14);
  poleArmMain.translate(0, 5.42, 0.72);
  const poleBrace = new THREE.BoxGeometry(0.05, 0.05, 0.92).toNonIndexed();
  poleBrace.rotateX(0.45);
  poleBrace.translate(0, 5.05, 0.38);
  const lampHood = new THREE.BoxGeometry(0.36, 0.10, 0.62).toNonIndexed();
  lampHood.translate(0, 5.56, 1.48);
  poleParts.push(poleBase, poleShaft, poleCollar, poleArmMain, poleBrace, lampHood);
  const lampPoleGeo = mergeGeometries(poleParts, false)!;
  for (const p of poleParts) p.dispose();

  const lampGlobeGeo = new THREE.BoxGeometry(0.28, 0.08, 0.48);
  lampGlobeGeo.translate(0, 5.48, 1.48);

  const lampIronMat = new THREE.MeshStandardMaterial({
    color: 0x1d232a,
    roughness: 0.4,
    metalness: 0.74,
  });
  const lampGlobeMat = new THREE.MeshStandardMaterial({
    color: 0xfff4d6,
    emissive: new THREE.Color(0xffcd7a),
    emissiveIntensity: 0.42,
    roughness: 0.18,
    metalness: 0.0,
  });
  ownedGeometries.push(lampPoleGeo, lampGlobeGeo);
  ownedMaterials.push(lampIronMat, lampGlobeMat);

  if (lampPlacements.length > 0) {
    const poleInst = new THREE.InstancedMesh(lampPoleGeo, lampIronMat, lampPlacements.length);
    const globeInst = new THREE.InstancedMesh(lampGlobeGeo, lampGlobeMat, lampPlacements.length);
    poleInst.name = 'DowntownStreetLightPoles';
    globeInst.name = 'DowntownStreetLightLamps';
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

  // 5. Boulevard Urban Trees + Iron Tree Grates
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
  ownedGeometries.push(urbanTrunkGeo, urbanCrownGeo, grateGeo);
  ownedMaterials.push(urbanBarkMat, urbanFoliageMat);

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

  // 6. Parked Cars along the Curbside Parking Apron (multi-part InstancedMesh: body + glass cabin + wheels + lights)
  const carBodyParts: THREE.BufferGeometry[] = [];
  const lowerHull = new THREE.BoxGeometry(1.74, 0.56, 4.18).toNonIndexed();
  lowerHull.translate(0, 0.56, 0);
  const hoodDeck = new THREE.BoxGeometry(1.68, 0.14, 1.32).toNonIndexed();
  hoodDeck.translate(0, 0.87, 1.32);
  const trunkDeck = new THREE.BoxGeometry(1.68, 0.14, 0.92).toNonIndexed();
  trunkDeck.translate(0, 0.87, -1.52);
  const roofCap = new THREE.BoxGeometry(1.42, 0.10, 1.88).toNonIndexed();
  roofCap.translate(0, 1.40, -0.14);
  carBodyParts.push(lowerHull, hoodDeck, trunkDeck, roofCap);
  const carBodyGeo = mergeGeometries(carBodyParts, false)!;
  for (const p of carBodyParts) p.dispose();

  const carGlassGeo = new THREE.BoxGeometry(1.48, 0.52, 2.12);
  carGlassGeo.translate(0, 1.12, -0.12);

  // 4 tires + front/rear bumpers merged into dark trim geometry
  const carTrimParts: THREE.BufferGeometry[] = [];
  for (const wx of [-0.84, 0.84]) {
    for (const wz of [-1.26, 1.26]) {
      const wheel = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10).toNonIndexed();
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(wx, 0.32, wz);
      carTrimParts.push(wheel);
    }
  }
  const frontBumper = new THREE.BoxGeometry(1.78, 0.22, 0.22).toNonIndexed();
  frontBumper.translate(0, 0.34, 2.08);
  const rearBumper = new THREE.BoxGeometry(1.78, 0.22, 0.22).toNonIndexed();
  rearBumper.translate(0, 0.34, -2.08);
  carTrimParts.push(frontBumper, rearBumper);
  const carTrimGeo = mergeGeometries(carTrimParts, false)!;
  for (const p of carTrimParts) p.dispose();

  // Headlight & taillight lenses
  const headParts: THREE.BufferGeometry[] = [];
  for (const hx of [-0.62, 0.62]) {
    const hl = new THREE.BoxGeometry(0.30, 0.14, 0.06).toNonIndexed();
    hl.translate(hx, 0.66, 2.10);
    headParts.push(hl);
  }
  const carHeadlightGeo = mergeGeometries(headParts, false)!;
  for (const p of headParts) p.dispose();

  const tailParts: THREE.BufferGeometry[] = [];
  for (const tx of [-0.62, 0.62]) {
    const tl = new THREE.BoxGeometry(0.32, 0.14, 0.06).toNonIndexed();
    tl.translate(tx, 0.68, -2.10);
    tailParts.push(tl);
  }
  const carTaillightGeo = mergeGeometries(tailParts, false)!;
  for (const p of tailParts) p.dispose();

  const carBodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.42,
  });
  const carGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1b2634,
    roughness: 0.14,
    metalness: 0.65,
  });
  const carTrimMat = new THREE.MeshStandardMaterial({
    color: 0x181b20,
    roughness: 0.82,
    metalness: 0.15,
  });
  const carHeadlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f6f8,
    emissive: new THREE.Color(0xfff1cf),
    emissiveIntensity: 0.12,
    roughness: 0.2,
  });
  const carTaillightMat = new THREE.MeshStandardMaterial({
    color: 0xb82424,
    emissive: new THREE.Color(0xe63228),
    emissiveIntensity: 0.18,
    roughness: 0.25,
  });
  ownedGeometries.push(carBodyGeo, carGlassGeo, carTrimGeo, carHeadlightGeo, carTaillightGeo);
  ownedMaterials.push(carBodyMat, carGlassMat, carTrimMat, carHeadlightMat, carTaillightMat);

  if (parkedCars.length > 0) {
    const bodyInst = new THREE.InstancedMesh(carBodyGeo, carBodyMat, parkedCars.length);
    const glassInst = new THREE.InstancedMesh(carGlassGeo, carGlassMat, parkedCars.length);
    const trimInst = new THREE.InstancedMesh(carTrimGeo, carTrimMat, parkedCars.length);
    const headInst = new THREE.InstancedMesh(carHeadlightGeo, carHeadlightMat, parkedCars.length);
    const tailInst = new THREE.InstancedMesh(carTaillightGeo, carTaillightMat, parkedCars.length);
    bodyInst.name = 'DowntownParkedCarBodies';
    glassInst.name = 'DowntownParkedCarGlass';
    trimInst.name = 'DowntownParkedCarTrim';
    headInst.name = 'DowntownParkedCarHeadlights';
    tailInst.name = 'DowntownParkedCarTaillights';
    bodyInst.castShadow = graphics.shadowsEnabled;
    bodyInst.receiveShadow = true;
    trimInst.castShadow = graphics.shadowsEnabled;

    for (let i = 0; i < parkedCars.length; i++) {
      const c = parkedCars[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.yaw, 0);
      dummy.scale.set(1, c.heightScale, c.lengthScale);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);
      glassInst.setMatrixAt(i, dummy.matrix);
      trimInst.setMatrixAt(i, dummy.matrix);
      headInst.setMatrixAt(i, dummy.matrix);
      tailInst.setMatrixAt(i, dummy.matrix);
      color.setHex(c.colorHex);
      bodyInst.setColorAt(i, color);
    }

    for (const inst of [bodyInst, glassInst, trimInst, headInst, tailInst]) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      group.add(inst);
    }
  }

  // 7. Sidewalk Bus Stops (glass-and-steel transit shelter + bench + glowing route-map lightbox + bus stop sign pole)
  const shelterFrameParts: THREE.BufferGeometry[] = [];
  // 3 rear steel columns + 2 end return columns
  for (const px of [-1.75, 0, 1.75]) {
    const col = new THREE.BoxGeometry(0.11, 2.52, 0.11).toNonIndexed();
    col.translate(px, 1.26, -0.78);
    shelterFrameParts.push(col);
  }
  for (const px of [-1.75, 1.75]) {
    const frontCol = new THREE.BoxGeometry(0.10, 2.48, 0.10).toNonIndexed();
    frontCol.translate(px, 1.24, 0.42);
    shelterFrameParts.push(frontCol);
  }
  // Cantilevered steel roof canopy
  const roofBeam = new THREE.BoxGeometry(4.1, 0.14, 1.85).toNonIndexed();
  roofBeam.rotateX(-0.04);
  roofBeam.translate(0, 2.55, -0.05);
  // Standalone lollipop bus-stop sign post at curb end
  const signPost = new THREE.CylinderGeometry(0.045, 0.05, 2.85, 6).toNonIndexed();
  signPost.translate(2.45, 1.425, 1.15);
  shelterFrameParts.push(roofBeam, signPost);
  const shelterFrameGeo = mergeGeometries(shelterFrameParts, false)!;
  for (const p of shelterFrameParts) p.dispose();

  const shelterGlassParts: THREE.BufferGeometry[] = [];
  const backGlass = new THREE.BoxGeometry(3.45, 2.18, 0.05).toNonIndexed();
  backGlass.translate(0, 1.25, -0.78);
  const leftGlass = new THREE.BoxGeometry(0.05, 2.18, 1.18).toNonIndexed();
  leftGlass.translate(-1.75, 1.25, -0.18);
  shelterGlassParts.push(backGlass, leftGlass);
  const shelterGlassGeo = mergeGeometries(shelterGlassParts, false)!;
  for (const p of shelterGlassParts) p.dispose();

  const shelterBenchParts: THREE.BufferGeometry[] = [];
  const seat = new THREE.BoxGeometry(2.35, 0.08, 0.46).toNonIndexed();
  seat.translate(-0.35, 0.50, -0.45);
  const legL = new THREE.BoxGeometry(0.08, 0.48, 0.36).toNonIndexed();
  legL.translate(-1.32, 0.24, -0.45);
  const legR = new THREE.BoxGeometry(0.08, 0.48, 0.36).toNonIndexed();
  legR.translate(0.62, 0.24, -0.45);
  shelterBenchParts.push(seat, legL, legR);
  const shelterBenchGeo = mergeGeometries(shelterBenchParts, false)!;
  for (const p of shelterBenchParts) p.dispose();

  const busMapGeo = new THREE.BoxGeometry(0.14, 1.65, 1.05);
  busMapGeo.translate(1.75, 1.24, -0.18);

  const busSignDiscGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.05, 12);
  busSignDiscGeo.rotateX(Math.PI * 0.5);
  busSignDiscGeo.translate(2.45, 2.72, 1.15);

  const busMapTex = createBusMapLightboxTexture();
  ownedTextures.push(busMapTex);

  const shelterGlassMat = new THREE.MeshStandardMaterial({
    color: 0xaad0e6,
    roughness: 0.14,
    metalness: 0.18,
    transparent: true,
    opacity: 0.46,
  });
  const shelterBenchMat = new THREE.MeshStandardMaterial({
    color: 0x8f5b34,
    roughness: 0.78,
    metalness: 0.04,
  });
  const busMapMat = new THREE.MeshStandardMaterial({
    map: busMapTex,
    emissiveMap: busMapTex,
    emissive: new THREE.Color(0xfff5e0),
    emissiveIntensity: 0.35,
    roughness: 0.32,
  });
  const busSignDiscMat = new THREE.MeshStandardMaterial({
    color: 0x1f5ca8,
    emissive: new THREE.Color(0x3a84db),
    emissiveIntensity: 0.18,
    roughness: 0.38,
    metalness: 0.2,
  });
  ownedGeometries.push(
    shelterFrameGeo,
    shelterGlassGeo,
    shelterBenchGeo,
    busMapGeo,
    busSignDiscGeo
  );
  ownedMaterials.push(shelterGlassMat, shelterBenchMat, busMapMat, busSignDiscMat);

  if (busStops.length > 0) {
    const frameInst = new THREE.InstancedMesh(shelterFrameGeo, lampIronMat, busStops.length);
    const glassInst = new THREE.InstancedMesh(shelterGlassGeo, shelterGlassMat, busStops.length);
    const benchInst = new THREE.InstancedMesh(shelterBenchGeo, shelterBenchMat, busStops.length);
    const mapInst = new THREE.InstancedMesh(busMapGeo, busMapMat, busStops.length);
    const discInst = new THREE.InstancedMesh(busSignDiscGeo, busSignDiscMat, busStops.length);
    frameInst.name = 'DowntownBusStopFrames';
    glassInst.name = 'DowntownBusStopGlass';
    benchInst.name = 'DowntownBusStopBenches';
    mapInst.name = 'DowntownBusStopMaps';
    discInst.name = 'DowntownBusStopSigns';
    frameInst.castShadow = graphics.shadowsEnabled;
    frameInst.receiveShadow = true;

    for (let i = 0; i < busStops.length; i++) {
      const b = busStops[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      frameInst.setMatrixAt(i, dummy.matrix);
      glassInst.setMatrixAt(i, dummy.matrix);
      benchInst.setMatrixAt(i, dummy.matrix);
      mapInst.setMatrixAt(i, dummy.matrix);
      discInst.setMatrixAt(i, dummy.matrix);
    }
    for (const inst of [frameInst, glassInst, benchInst, mapInst, discInst]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      group.add(inst);
    }
  }

  // 8. Municipal Sidewalk Trash Cans (slatted steel bin + hooded rain canopy + metallic band)
  const binParts: THREE.BufferGeometry[] = [];
  const binBase = new THREE.CylinderGeometry(0.24, 0.27, 0.10, 8).toNonIndexed();
  binBase.translate(0, 0.05, 0);
  const binBody = new THREE.CylinderGeometry(0.26, 0.23, 0.72, 8).toNonIndexed();
  binBody.translate(0, 0.44, 0);
  const binRim = new THREE.CylinderGeometry(0.29, 0.27, 0.08, 8).toNonIndexed();
  binRim.translate(0, 0.82, 0);
  // Two side posts holding hooded rain lid
  const lidPostA = new THREE.BoxGeometry(0.05, 0.22, 0.05).toNonIndexed();
  lidPostA.translate(-0.22, 0.94, 0);
  const lidPostB = new THREE.BoxGeometry(0.05, 0.22, 0.05).toNonIndexed();
  lidPostB.translate(0.22, 0.94, 0);
  const binHood = new THREE.CylinderGeometry(0.18, 0.30, 0.14, 8).toNonIndexed();
  binHood.translate(0, 1.07, 0);
  binParts.push(binBase, binBody, binRim, lidPostA, lidPostB, binHood);
  const trashCanGeo = mergeGeometries(binParts, false)!;
  for (const p of binParts) p.dispose();

  const trashCanMat = new THREE.MeshStandardMaterial({
    color: 0x26342c, // Dark municipal forest-charcoal powder-coated steel
    roughness: 0.48,
    metalness: 0.58,
  });
  ownedGeometries.push(trashCanGeo);
  ownedMaterials.push(trashCanMat);

  if (trashCans.length > 0) {
    const binInst = new THREE.InstancedMesh(trashCanGeo, trashCanMat, trashCans.length);
    binInst.name = 'DowntownTrashCans';
    binInst.castShadow = graphics.treeCastShadow;
    binInst.receiveShadow = true;

    for (let i = 0; i < trashCans.length; i++) {
      const tc = trashCans[i];
      dummy.position.set(tc.x, tc.y, tc.z);
      dummy.rotation.set(0, tc.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      binInst.setMatrixAt(i, dummy.matrix);
    }
    binInst.instanceMatrix.needsUpdate = true;
    binInst.computeBoundingSphere();
    binInst.matrixAutoUpdate = false;
    binInst.updateMatrix();
    group.add(binInst);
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
      shopWindowMat.emissiveIntensity = 0.34 + g * 1.35;
      lampGlobeMat.emissiveIntensity = 0.35 + g * 2.8;
      busMapMat.emissiveIntensity = 0.3 + g * 1.45;
      carHeadlightMat.emissiveIntensity = 0.08 + g * 0.45;
      carTaillightMat.emissiveIntensity = 0.14 + g * 0.55;
      for (let i = 0; i < businessSignMaterials.length; i++) {
        businessSignMaterials[i].emissiveIntensity = 0.2 + g * 1.15;
      }
    },
    getStats: () => ({
      buildingCount: slots.length,
      businessCount: nearSlots.length,
      streetLightCount: lampPlacements.length,
      parkedCarCount: parkedCars.length,
      busStopCount: busStops.length,
      trashCanCount: trashCans.length,
      streetPropCount:
        lampPlacements.length +
        treePlacements.length +
        parkedCars.length +
        busStops.length +
        trashCans.length,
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
