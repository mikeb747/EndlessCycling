import * as THREE from 'three';
import { hash2D, type TrackData } from './track';
import type { ProceduralTextureSet } from './textures';
import type { GraphicsConfig } from './types';
import {
  COASTAL_LANDMARK_STYLE,
  coastalStrataColour,
  seaStackProfile,
  type SeaStackVariant,
} from './storybookStyle';

export interface CoastalLandmarkSite {
  id: 'duncansby-stacks' | 'john-ogroats-village' | 'keiss-castle';
  label: string;
  x: number;
  y: number;
  z: number;
  foundationY: number;
}

export interface CoastalLandmarksSystem {
  group: THREE.Group;
  sites: CoastalLandmarkSite[];
  update: (elapsed: number, nightGlow: number) => void;
  dispose: () => void;
}

/**
 * Deterministic coordinates for the 3 Caithness / John o' Groats coastal landmarks
 * positioned cleanly off the western ocean flank of Coastal Cliff Lane, well clear
 * of both the cliff road tarmac and the Coastal Headland Lighthouse (-58, -78).
 */
export const COASTAL_LANDMARK_SITES = {
  duncansbyStacks: { x: -112, z: -176 },
  johnOGroatsVillage: { x: -22, z: 108 },
  keissCastle: { x: -54, z: -224 },
} as const;

export function getCoastalLandmarkPlacements(track: TrackData): CoastalLandmarkSite[] {
  if (track.routeId !== 'coastal') return [];
  const waterY = track.biome.waterBody?.waterLevelY ?? -2.2;
  const foundationY = waterY - 4.8;

  const stacksPos = COASTAL_LANDMARK_SITES.duncansbyStacks;
  const villagePos = COASTAL_LANDMARK_SITES.johnOGroatsVillage;
  const castlePos = COASTAL_LANDMARK_SITES.keissCastle;

  const villageTerrainY = track.groundHeightAt(villagePos.x, villagePos.z);
  const villageRoadQuery = track.queryRoad(villagePos.x, villagePos.z);
  const villageRoadY = track.points[villageRoadQuery.sampleIndex]?.y ?? villageTerrainY;
  const villagePlateauY = Math.max(villageTerrainY + 0.5, villageRoadY - 0.1, waterY + 5.2);

  const castleTerrainY = track.groundHeightAt(castlePos.x, castlePos.z);
  const castleCliffY = Math.max(castleTerrainY + 2.6, waterY + 10.5);

  return [
    {
      id: 'duncansby-stacks',
      label: 'Duncansby Sea Stacks',
      x: stacksPos.x,
      y: waterY,
      z: stacksPos.z,
      foundationY,
    },
    {
      id: 'john-ogroats-village',
      label: "John o' Groats Harbour Village",
      x: villagePos.x,
      y: villagePlateauY,
      z: villagePos.z,
      foundationY,
    },
    {
      id: 'keiss-castle',
      label: 'Keiss Castle Ruin',
      x: castlePos.x,
      y: castleCliffY,
      z: castlePos.z,
      foundationY,
    },
  ];
}

/** Deterministic 0..1 hash for facet jitter (stable across reloads). */
function landmarkHash(a: number, b: number, seed: number): number {
  const n = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

interface FacetBuilder {
  positions: number[];
  colors: number[];
  tri: (a: number[], b: number[], c: number[], col: THREE.Color) => void;
  quad: (a: number[], b: number[], c: number[], d: number[], col: THREE.Color) => void;
  /** Same quad with outward winding for ring/box walls built CCW from above. */
  quadOut: (a: number[], b: number[], c: number[], d: number[], col: THREE.Color) => void;
  triOut: (a: number[], b: number[], c: number[], col: THREE.Color) => void;
  build: () => THREE.BufferGeometry;
}

/** Accumulates flat-shaded, per-face-coloured triangles into one geometry. */
function createFacetBuilder(): FacetBuilder {
  const positions: number[] = [];
  const colors: number[] = [];
  const tri = (a: number[], b: number[], c: number[], col: THREE.Color) => {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(col.r, col.g, col.b);
  };
  return {
    positions,
    colors,
    tri,
    quad: (a, b, c, d, col) => {
      tri(a, b, c, col);
      tri(a, c, d, col);
    },
    quadOut: (a, b, c, d, col) => {
      tri(a, c, b, col);
      tri(a, d, c, col);
    },
    triOut: (a, b, c, col) => tri(a, c, b, col),
    build: () => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      return geo;
    },
  };
}

const _col = new THREE.Color();
const _col2 = new THREE.Color();

/**
 * Strata colour for a rock face at a given height above water: horizontal
 * sedimentary bands, dark wet band at the waterline, per-facet jitter.
 */
function strataFaceColour(
  heightAboveWater: number,
  seed: number,
  facetKey: number,
  out: THREE.Color
): THREE.Color {
  if (heightAboveWater < 1.1) {
    out.set(COASTAL_LANDMARK_STYLE.wetBand);
  } else {
    out.set(coastalStrataColour(heightAboveWater, seed));
    if (heightAboveWater < 2.6) {
      _col2.set(COASTAL_LANDMARK_STYLE.wetBand);
      out.lerp(_col2, 1 - (heightAboveWater - 1.1) / 1.5);
    }
  }
  const jitter = 0.86 + landmarkHash(facetKey, seed * 3.1, seed) * 0.28;
  out.multiplyScalar(jitter);
  return out;
}

/**
 * Irregular faceted sea stack (Duncansby): stacked jittered rings following
 * a ledged profile — not a cone. Horizontal strata vertex colours, green
 * cap/shelves, dark wet waterline band. Local origin at waterline.
 */
function buildSeaStackGeometry(
  baseRadius: number,
  height: number,
  seed: number,
  variant: SeaStackVariant,
  radialSegs = 11,
  levels = 22
): THREE.BufferGeometry {
  const fb = createFacetBuilder();
  const submerged = 5;
  const totalH = height + submerged;
  const leanX = variant === 'shard' ? baseRadius * 0.34 : baseRadius * 0.1;
  const leanZ = variant === 'broad' ? baseRadius * 0.12 : -baseRadius * 0.06;

  const rings: number[][][] = [];
  for (let l = 0; l <= levels; l++) {
    const t = l / levels;
    const y = -submerged + t * totalH;
    const profile = seaStackProfile(t, variant);
    const ring: number[][] = [];
    for (let seg = 0; seg < radialSegs; seg++) {
      const ang = (seg / radialSegs) * Math.PI * 2;
      const lobe =
        1 +
        Math.sin(ang * 3 + seed) * 0.16 +
        Math.cos(ang * 5 - seed * 0.7) * 0.1 +
        (landmarkHash(seg, l, seed) - 0.5) * 0.17;
      const r = Math.max(0.12, baseRadius * profile * lobe);
      const cx = leanX * t * t;
      const cz = leanZ * t * t;
      ring.push([cx + Math.cos(ang) * r, y, cz + Math.sin(ang) * r * 0.86]);
    }
    rings.push(ring);
  }

  for (let l = 0; l < levels; l++) {
    const tMid = (l + 0.5) / levels;
    const yMid = -submerged + tMid * totalH;
    for (let seg = 0; seg < radialSegs; seg++) {
      const next = (seg + 1) % radialSegs;
      const a = rings[l][seg];
      const b = rings[l][next];
      const c = rings[l + 1][next];
      const d = rings[l + 1][seg];
      strataFaceColour(yMid, seed, l * 31 + seg, _col);
      const ledge =
        seaStackProfile(Math.min(1, tMid + 0.06), variant) >
        seaStackProfile(tMid, variant) + 0.015;
      const capAmount =
        tMid > 0.86 ? (tMid - 0.86) / 0.14 : ledge && tMid > 0.35 ? 0.55 : 0;
      if (capAmount > 0) {
        _col2.set(
          landmarkHash(seg, l, seed + 9) > 0.5
            ? COASTAL_LANDMARK_STYLE.grassCap
            : COASTAL_LANDMARK_STYLE.grassCapLight
        );
        _col.lerp(_col2, Math.min(1, capAmount) * 0.9);
      }
      fb.quadOut(a, b, c, d, _col);
    }
  }

  const topRing = rings[levels];
  const topY = height;
  const centre = [leanX, topY + baseRadius * 0.1, leanZ];
  for (let seg = 0; seg < radialSegs; seg++) {
    const next = (seg + 1) % radialSegs;
    _col.set(
      landmarkHash(seg, 99, seed) > 0.45
        ? COASTAL_LANDMARK_STYLE.grassCap
        : COASTAL_LANDMARK_STYLE.grassCapLight
    );
    if (variant === 'spire') _col.lerp(_col2.set(COASTAL_LANDMARK_STYLE.strata[3]), 0.45);
    fb.triOut(topRing[seg], topRing[next], centre, _col);
  }
  return fb.build();
}

/**
 * Irregular foam collar: jittered annulus, broken alpha feel via vertex
 * colour variation — never a perfect white disc.
 */
function buildFoamRingGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const fb = createFacetBuilder();
  const segs = 26;
  const inner: number[][] = [];
  const outer: number[][] = [];
  for (let i = 0; i < segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    const wob = 0.82 + landmarkHash(i, 7, seed) * 0.4;
    inner.push([Math.cos(ang) * radius * 0.94 * wob, 0, Math.sin(ang) * radius * 0.82 * wob]);
    const wob2 = 1.08 + landmarkHash(i, 13, seed) * 0.55;
    outer.push([Math.cos(ang) * radius * 1.24 * wob2, 0, Math.sin(ang) * radius * 1.08 * wob2]);
  }
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    const strength = 0.35 + landmarkHash(i, 21, seed) * 0.65;
    _col.setRGB(0.93 * strength + 0.2, 0.97 * strength + 0.18, 1.0 * strength + 0.16);
    fb.quad(inner[i], inner[next], outer[next], outer[i], _col);
  }
  return fb.build();
}

/** Add a vertex-coloured box (per-face stone jitter + optional moss). */
function addStoneBox(
  fb: FacetBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  seed: number,
  mossBelowY = 2.6
): void {
  const x0 = cx - w / 2, x1 = cx + w / 2;
  const y0 = cy - h / 2, y1 = cy + h / 2;
  const z0 = cz - d / 2, z1 = cz + d / 2;
  const faces: Array<[number[], number[], number[], number[]]> = [
    [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
    [[x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1]],
    [[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]],
    [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]],
    [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]],
  ];
  const palette = COASTAL_LANDMARK_STYLE.castleStone;
  faces.forEach((f, fi) => {
    _col.set(palette[Math.floor(landmarkHash(fi, seed, seed) * palette.length) % palette.length]);
    _col.multiplyScalar(0.88 + landmarkHash(fi * 7, cy, seed) * 0.24);
    if (cy < mossBelowY) _col.lerp(_col2.set(COASTAL_LANDMARK_STYLE.castleMoss), 0.38);
    if (fi === 4) _col.lerp(_col2.set(COASTAL_LANDMARK_STYLE.castleMoss), 0.3);
    fb.quadOut(f[0], f[1], f[2], f[3], _col);
  });
}

/** Dark window opening: inset-look dark box sitting just proud of the wall. */
function addWindowOpening(
  fb: FacetBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  facing: 'front' | 'back' | 'left' | 'right'
): void {
  const t = 0.22;
  const dims = facing === 'front' || facing === 'back' ? [w, h, t] : [t, h, w];
  const x0 = cx - dims[0] / 2, x1 = cx + dims[0] / 2;
  const y0 = cy - h / 2, y1 = cy + h / 2;
  const z0 = cz - dims[2] / 2, z1 = cz + dims[2] / 2;
  _col.set(COASTAL_LANDMARK_STYLE.castleInterior);
  if (facing === 'front') fb.quadOut([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], _col);
  if (facing === 'back') fb.quadOut([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], _col);
  if (facing === 'left') fb.quadOut([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], _col);
  if (facing === 'right') fb.quadOut([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], _col);
  addStoneBox(fb, cx, y1 + 0.22, cz, dims[0] + 0.5, 0.44, dims[2] + 0.3, cx * 3 + cy, -1);
}

/** Round turret with a jagged broken top (roofless ruin silhouette). */
function addBrokenTurret(
  fb: FacetBuilder,
  cx: number,
  cz: number,
  radius: number,
  height: number,
  seed: number
): void {
  const segs = 10;
  const levels = 5;
  const palette = COASTAL_LANDMARK_STYLE.castleStone;
  const ringAt = (t: number): number[][] => {
    const pts: number[][] = [];
    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const r = radius * (1.06 - t * 0.1) * (1 + (landmarkHash(i, t * 9, seed) - 0.5) * 0.07);
      const broken = t >= 1 ? (landmarkHash(i, 55, seed) - 0.62) * height * 0.22 : 0;
      pts.push([cx + Math.cos(ang) * r, t * height + broken, cz + Math.sin(ang) * r]);
    }
    return pts;
  };
  let prev = ringAt(0);
  for (let l = 1; l <= levels; l++) {
    const ring = ringAt(l / levels);
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      _col.set(palette[Math.floor(landmarkHash(i, l, seed) * palette.length) % palette.length]);
      _col.multiplyScalar(0.87 + landmarkHash(i * 3, l * 7, seed) * 0.26);
      if (l === 1) _col.lerp(_col2.set(COASTAL_LANDMARK_STYLE.castleMoss), 0.3);
      fb.quadOut(prev[i], prev[next], ring[next], ring[i], _col);
    }
    prev = ring;
  }
  const centre = [cx, height * 0.9, cz];
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    _col.set(COASTAL_LANDMARK_STYLE.castleInterior);
    _col.lerp(_col2.set(COASTAL_LANDMARK_STYLE.castleMoss), 0.25);
    fb.triOut(prev[i], prev[next], centre, _col);
  }
}

/**
 * Keiss Castle ruin as ONE merged vertex-coloured geometry: tall narrow
 * tower house, twin corner turrets with broken tops, stepped jagged wall
 * heads, a gable stub, small dark window openings at several levels, and a
 * low ruined barmkin wall running landward. No brick texture, no
 * crenellations. Local origin at promontory grass level.
 */
function buildKeissCastleGeometry(): THREE.BufferGeometry {
  const fb = createFacetBuilder();

  addStoneBox(fb, 0, 5.4, 0, 9.6, 10.8, 7.6, 11);
  const frontHeights = [12.6, 14.3, 11.7, 15.1, 12.9];
  frontHeights.forEach((top, i) => {
    const x = -3.84 + i * 1.92;
    addStoneBox(fb, x, (10.8 + top) / 2, -3.35, 1.95, top - 10.8, 0.95, 20 + i);
  });
  const backHeights = [13.4, 11.9, 14.0, 12.2, 13.1];
  backHeights.forEach((top, i) => {
    const x = -3.84 + i * 1.92;
    addStoneBox(fb, x, (10.8 + top) / 2, 3.35, 1.95, top - 10.8, 0.95, 30 + i);
  });

  const gx = -4.55;
  const gable: Array<[number[], number[], number[]]> = [
    [[gx, 10.8, -3.4], [gx, 10.8, 3.4], [gx, 15.6, 0.4]],
    [[gx + 0.9, 10.8, 3.4], [gx + 0.9, 10.8, -3.4], [gx + 0.9, 15.6, 0.4]],
  ];
  _col.set(COASTAL_LANDMARK_STYLE.castleStone[1]);
  gable.forEach((t) => fb.triOut(t[0], t[1], t[2], _col));
  fb.quadOut([gx, 10.8, -3.4], [gx + 0.9, 10.8, -3.4], [gx + 0.9, 15.6, 0.4], [gx, 15.6, 0.4], _col);
  fb.quadOut([gx + 0.9, 10.8, 3.4], [gx, 10.8, 3.4], [gx, 15.6, 0.4], [gx + 0.9, 15.6, 0.4], _col);

  addBrokenTurret(fb, -4.7, -3.5, 2.35, 16.2, 41);
  addBrokenTurret(fb, 4.8, -3.1, 1.95, 13.9, 43);
  addBrokenTurret(fb, 4.6, 3.4, 1.6, 8.6, 47);

  addWindowOpening(fb, 0.5, 7.0, -3.86, 1.35, 4.3, 'front');
  addWindowOpening(fb, -2.7, 9.6, -3.86, 0.62, 1.5, 'front');
  addWindowOpening(fb, 2.9, 10.4, -3.86, 0.62, 1.5, 'front');
  addWindowOpening(fb, 0.5, 2.9, -3.86, 0.8, 1.7, 'front');
  addWindowOpening(fb, -4.7, 11.8, -5.92, 0.55, 1.4, 'front');
  addWindowOpening(fb, -4.7, 6.9, -5.92, 0.55, 1.4, 'front');
  addWindowOpening(fb, 4.8, 10.3, -5.12, 0.55, 1.4, 'front');
  addWindowOpening(fb, -4.86, 8.4, 0.6, 0.62, 1.6, 'left');
  addWindowOpening(fb, 1.8, 8.9, 3.86, 0.9, 2.2, 'back');

  const wallSegs: Array<[number, number]> = [
    [7.2, 2.7], [9.6, 2.3], [12.0, 1.7], [15.6, 1.35], [18.0, 1.0],
  ];
  wallSegs.forEach(([x, h], i) => {
    addStoneBox(fb, x, h / 2 - 0.3, 3.1, 2.35, h, 0.95, 60 + i);
  });
  addStoneBox(fb, 18.6, 0.35, 1.2, 0.95, 1.3, 3.6, 66);

  return fb.build();
}

/**
 * Stratified cliff promontory under the castle: near-vertical banded rock
 * faces, grass top disc that meets the cliff edge exactly (no floating
 * plinth), base buried below the waterline. Origin at grass level.
 */
function buildCastlePromontoryGeometry(
  cliffDrop: number,
  waterLocalY: number,
  seed: number
): THREE.BufferGeometry {
  const fb = createFacetBuilder();
  const segs = 16;
  const levels = 12;
  const topRx = 14.5, topRz = 11.5;
  const rings: number[][][] = [];
  for (let l = 0; l <= levels; l++) {
    const t = l / levels;
    const y = -cliffDrop + t * cliffDrop;
    const bulge = 1.22 - t * 0.22 + Math.sin(t * Math.PI) * 0.05;
    const ring: number[][] = [];
    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const lobe =
        1 + Math.sin(ang * 3 + seed) * 0.09 + (landmarkHash(i, l, seed) - 0.5) * 0.1;
      ring.push([
        Math.cos(ang) * topRx * bulge * lobe,
        y,
        Math.sin(ang) * topRz * bulge * lobe,
      ]);
    }
    rings.push(ring);
  }
  for (let l = 0; l < levels; l++) {
    const yMid = -cliffDrop + ((l + 0.5) / levels) * cliffDrop;
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      strataFaceColour(yMid - waterLocalY, seed, l * 41 + i, _col);
      if (l >= levels - 1) {
        _col.lerp(_col2.set(COASTAL_LANDMARK_STYLE.grassCap), 0.45);
      }
      fb.quadOut(rings[l][i], rings[l][next], rings[l + 1][next], rings[l + 1][i], _col);
    }
  }
  const topRing = rings[levels];
  const centre = [0, 0.55, 0];
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    _col.set(
      landmarkHash(i, 77, seed) > 0.5
        ? COASTAL_LANDMARK_STYLE.grassCap
        : COASTAL_LANDMARK_STYLE.grassCapLight
    );
    _col.multiplyScalar(0.92 + landmarkHash(i, 78, seed) * 0.16);
    fb.triOut(topRing[i], topRing[next], centre, _col);
  }
  return fb.build();
}

/**
 * Grass bank tying the promontory into the surrounding terrain landward:
 * a tapered strip descending from grass level to sampled terrain height,
 * green top, strata sides. Prevents the castle reading as an island block.
 */
function buildCastleBankGeometry(endY: number, seed: number): THREE.BufferGeometry {
  const fb = createFacetBuilder();
  const steps = 6;
  const xStart = 8;
  const xEnd = 36;
  const topL: number[][] = [];
  const topR: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = xStart + (xEnd - xStart) * t;
    const y = 0.3 + (endY - 0.3) * (t * t * (3 - 2 * t));
    const halfW = 9.5 - t * 2.5;
    topL.push([x, y, -halfW]);
    topR.push([x, y, halfW]);
  }
  for (let i = 0; i < steps; i++) {
    _col.set(
      landmarkHash(i, 88, seed) > 0.5
        ? COASTAL_LANDMARK_STYLE.grassCap
        : COASTAL_LANDMARK_STYLE.grassCapLight
    );
    fb.quad(topL[i], topR[i], topR[i + 1], topL[i + 1], _col);
    strataFaceColour(3, seed, i * 13, _col);
    fb.quad(
      [topL[i][0], topL[i][1] - 7, topL[i][2]],
      topL[i],
      topL[i + 1],
      [topL[i + 1][0], topL[i + 1][1] - 7, topL[i + 1][2]],
      _col
    );
    fb.quad(
      topR[i],
      [topR[i][0], topR[i][1] - 7, topR[i][2]],
      [topR[i + 1][0], topR[i + 1][1] - 7, topR[i + 1][2]],
      topR[i + 1],
      _col
    );
  }
  return fb.build();
}

/**
 * Builds the 3 Caithness / John o' Groats coastal landmarks for the 'coastal' route:
 *  1. Duncansby Sea Stacks (stratified sandstone spires & pulsing sea foam rings)
 *  2. John o' Groats Waterfront Village & Harbour (white turreted Scottish-baronial hotel,
 *     5 colourful gabled lodges in Cobalt/Emerald/Grey/Yellow/Red, stone pier & bobbing trawlers)
 *  3. Keiss Castle Cliff Ruin (weathered medieval tower-house ruin with twin round stair turrets
 *     atop a stratified sandstone headland cliff)
 */
export function createCoastalLandmarksSystem(
  track: TrackData,
  textures: ProceduralTextureSet,
  graphics: GraphicsConfig
): CoastalLandmarksSystem {
  const group = new THREE.Group();
  group.name = 'CoastalCaithnessLandmarks';
  const sites = getCoastalLandmarkPlacements(track);

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const foamRings: Array<{ mesh: THREE.Mesh; baseScale: THREE.Vector3; phase: number }> = [];
  const bobbingBoats: Array<{
    group: THREE.Group;
    baseY: number;
    baseYaw: number;
    phase: number;
  }> = [];
  const litWindowMats: THREE.MeshStandardMaterial[] = [];

  if (sites.length === 0) {
    return {
      group,
      sites,
      update: () => {},
      dispose: () => {},
    };
  }

  const waterY = track.biome.waterBody?.waterLevelY ?? -2.2;
  const castShadows = graphics.shadowsEnabled && graphics.quality !== 'low';

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  // Shared materials
  // Vertex-colour strata rock: no brick/block texture (that read as
  // termite mounds in screenshots). Flat facets carry the detail.
  const sandstoneStackMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      flatShading: true,
    })
  );

  const foamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xeef8fc,
      transparent: true,
      opacity: COASTAL_LANDMARK_STYLE.foamOpacity,
      vertexColors: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const whiteHarlMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf5f4ef,
      roughness: 0.84,
      metalness: 0.02,
    })
  );

  const slateRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b444f,
      roughness: 0.72,
      metalness: 0.08,
    })
  );

  const metalRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb7c0c8,
      roughness: 0.48,
      metalness: 0.35,
    })
  );

  const darkIronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x20272e,
      roughness: 0.44,
      metalness: 0.72,
    })
  );

  const windowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x233544,
      emissive: new THREE.Color(0xffc773),
      emissiveIntensity: 0.08,
      roughness: 0.18,
      metalness: 0.32,
    })
  );
  litWindowMats.push(windowMat);

  const harbourStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8e897f,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.2 * graphics.bumpScaleMultiplier,
      roughness: 0.9,
      metalness: 0.03,
    })
  );

  const grassyBankMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6ea544,
      roughness: 0.92,
      metalness: 0.0,
    })
  );

  // =========================================================================
  // 1. DUNCANSBY SEA STACKS (faceted strata towers with grass caps)
  // =========================================================================
  const stacksSite = sites.find((s) => s.id === 'duncansby-stacks');
  if (stacksSite) {
    const stacksGroup = new THREE.Group();
    stacksGroup.name = 'DuncansbySeaStacks';
    stacksGroup.position.set(stacksSite.x, stacksSite.y, stacksSite.z);

    const stackSpecs: Array<{
      dx: number;
      dz: number;
      baseR: number;
      height: number;
      seed: number;
      yaw: number;
      variant: SeaStackVariant;
    }> = [
      { dx: 0, dz: 0, baseR: 10.5, height: 44.0, seed: 1.3, yaw: 0.4, variant: 'spire' },
      { dx: -26, dz: 20, baseR: 8.6, height: 27.0, seed: 4.7, yaw: 1.9, variant: 'broad' },
      { dx: 19, dz: -29, baseR: 6.4, height: 23.0, seed: 8.2, yaw: 2.7, variant: 'shard' },
    ];

    for (let i = 0; i < stackSpecs.length; i++) {
      const sp = stackSpecs[i];
      const geo = trackGeo(buildSeaStackGeometry(sp.baseR, sp.height, sp.seed, sp.variant));
      const mesh = new THREE.Mesh(geo, sandstoneStackMat);
      mesh.position.set(sp.dx, 0, sp.dz);
      mesh.rotation.y = sp.yaw;
      mesh.castShadow = castShadows;
      mesh.receiveShadow = graphics.shadowsEnabled;
      stacksGroup.add(mesh);

      const foam = new THREE.Mesh(
        trackGeo(buildFoamRingGeometry(sp.baseR, sp.seed)),
        foamMat
      );
      foam.position.set(sp.dx, 0.09, sp.dz);
      foam.rotation.y = sp.yaw;
      stacksGroup.add(foam);
      foamRings.push({ mesh: foam, baseScale: foam.scale.clone(), phase: i * 1.9 });
    }

    // Low wave-washed tidal skerries: dark wet strata with olive tops.
    for (let r = 0; r < 9; r++) {
      const ang = (r / 9) * Math.PI * 2 + hash2D(r, 811) * 0.5;
      const dist = 14 + hash2D(r, 821) * 26;
      const reef = new THREE.Mesh(
        trackGeo(
          buildSeaStackGeometry(
            2.6 + hash2D(r, 827) * 2.4,
            1.1 + hash2D(r, 829) * 1.3,
            r * 1.7 + 3,
            'broad',
            9,
            7
          )
        ),
        sandstoneStackMat
      );
      reef.position.set(Math.cos(ang) * dist, -0.4, Math.sin(ang) * dist);
      reef.rotation.y = ang;
      stacksGroup.add(reef);
    }

    group.add(stacksGroup);
  }

  // =========================================================================
  // 2. JOHN O' GROATS VILLAGE, WHITE TURRETED HOTEL & FISHING HARBOUR
  // =========================================================================
  const villageSite = sites.find((s) => s.id === 'john-ogroats-village');
  if (villageSite) {
    const villageGroup = new THREE.Group();
    villageGroup.name = 'JohnOGroatsVillageHarbour';
    // Rotate village 90° CCW (+PI/2) so front facades (local -Z) face due west (-X) toward the sea,
    // with the coastal cliff road passing directly in front between the houses (east) and harbour quay (west).
    villageGroup.position.set(villageSite.x, villageSite.y, villageSite.z);
    villageGroup.rotation.y = Math.PI * 0.5;

    const baseDrop = villageSite.y - villageSite.foundationY;
    const waterLocalY = waterY - villageSite.y;

    // 2a. Grassy coastal bluff terrace & dry-stone retaining bank strictly behind (east of) the road
    const bluffGeo = trackGeo(new THREE.BoxGeometry(58, baseDrop, 14));
    const bluffMesh = new THREE.Mesh(bluffGeo, harbourStoneMat);
    bluffMesh.position.set(0, -baseDrop * 0.5, 5.5);
    bluffMesh.receiveShadow = graphics.shadowsEnabled;
    villageGroup.add(bluffMesh);

    const turfCapGeo = trackGeo(new THREE.BoxGeometry(58.3, 0.7, 14.3));
    const turfCap = new THREE.Mesh(turfCapGeo, grassyBankMat);
    turfCap.position.set(0, -0.04, 5.5);
    turfCap.receiveShadow = graphics.shadowsEnabled;
    villageGroup.add(turfCap);

    // 2b. Concrete & stone harbour quay wall + breakwater pier on the seaward (west) side of the road
    const quayH = waterLocalY + 2.6 - -baseDrop;
    const quayMainGeo = trackGeo(new THREE.BoxGeometry(56, Math.max(4, quayH), 11));
    const quayMain = new THREE.Mesh(quayMainGeo, harbourStoneMat);
    quayMain.position.set(0, waterLocalY + 2.6 - Math.max(4, quayH) * 0.5, -28.5);
    quayMain.receiveShadow = graphics.shadowsEnabled;
    villageGroup.add(quayMain);

    const pierArmGeo = trackGeo(new THREE.BoxGeometry(7.2, Math.max(4, quayH), 26));
    const pierArmWest = new THREE.Mesh(pierArmGeo, harbourStoneMat);
    pierArmWest.position.set(-24.5, waterLocalY + 2.6 - Math.max(4, quayH) * 0.5, -41);
    villageGroup.add(pierArmWest);

    const pierArmEast = new THREE.Mesh(pierArmGeo, harbourStoneMat);
    pierArmEast.position.set(24.5, waterLocalY + 2.6 - Math.max(4, quayH) * 0.5, -39);
    villageGroup.add(pierArmEast);

    // 2c. Iconic White Scottish-Baronial Hotel (Main Wing + Octagonal Conical Turret + Dormers + Chimneys)
    const hotelGroup = new THREE.Group();
    hotelGroup.position.set(-14.5, 0.3, 4.5);

    const hotelBodyGeo = trackGeo(new THREE.BoxGeometry(17.5, 8.2, 8.6));
    const hotelBody = new THREE.Mesh(hotelBodyGeo, whiteHarlMat);
    hotelBody.position.set(2.2, 4.1, 0);
    hotelBody.castShadow = castShadows;
    hotelBody.receiveShadow = graphics.shadowsEnabled;
    hotelGroup.add(hotelBody);

    // Pitched slate roof on main hotel wing
    const roofPrismShape = new THREE.Shape();
    roofPrismShape.moveTo(-4.5, 0);
    roofPrismShape.lineTo(0, 3.6);
    roofPrismShape.lineTo(4.5, 0);
    roofPrismShape.closePath();
    const hotelRoofGeo = trackGeo(
      new THREE.ExtrudeGeometry(roofPrismShape, { depth: 17.8, bevelEnabled: false })
    );
    hotelRoofGeo.rotateY(Math.PI * 0.5);
    hotelRoofGeo.translate(-6.7, 8.2, 0);
    const hotelRoof = new THREE.Mesh(hotelRoofGeo, slateRoofMat);
    hotelRoof.castShadow = castShadows;
    hotelGroup.add(hotelRoof);

    // 4 Signature white crow-stepped dormer gables along both seaward front and inland back roof slopes
    const dormerBoxGeo = trackGeo(new THREE.BoxGeometry(2.1, 2.3, 1.8));
    const dormerCapGeo = trackGeo(new THREE.ConeGeometry(1.45, 1.4, 4));
    dormerCapGeo.rotateY(Math.PI * 0.25);
    const dormerWinGeo = trackGeo(new THREE.BoxGeometry(0.92, 1.35, 0.14));
    for (let d = 0; d < 4; d++) {
      const dx = -3.8 + d * 4.0;
      const dBox = new THREE.Mesh(dormerBoxGeo, whiteHarlMat);
      dBox.position.set(dx, 8.9, -3.7);
      const dCap = new THREE.Mesh(dormerCapGeo, whiteHarlMat);
      dCap.position.set(dx, 10.65, -3.7);
      const dWin = new THREE.Mesh(dormerWinGeo, windowMat);
      dWin.position.set(dx, 8.85, -4.58);
      hotelGroup.add(dBox, dCap, dWin);

      // Rear dormer gable + window facing inland
      const dBoxB = new THREE.Mesh(dormerBoxGeo, whiteHarlMat);
      dBoxB.position.set(dx, 8.9, 3.7);
      const dCapB = new THREE.Mesh(dormerCapGeo, whiteHarlMat);
      dCapB.position.set(dx, 10.65, 3.7);
      const dWinB = new THREE.Mesh(dormerWinGeo, windowMat);
      dWinB.position.set(dx, 8.85, 4.58);
      hotelGroup.add(dBoxB, dCapB, dWinB);
    }

    // Two rows of tall hotel windows on both front (seaward) and back (inland) facades
    const hotelWinGeo = trackGeo(new THREE.BoxGeometry(1.05, 1.75, 0.14));
    for (let w = 0; w < 5; w++) {
      const wx = -4.6 + w * 3.45;
      const wBot = new THREE.Mesh(hotelWinGeo, windowMat);
      wBot.position.set(wx, 2.5, -4.32);
      const wTop = new THREE.Mesh(hotelWinGeo, windowMat);
      wTop.position.set(wx, 5.7, -4.32);
      const wBotBack = new THREE.Mesh(hotelWinGeo, windowMat);
      wBotBack.position.set(wx, 2.5, 4.32);
      const wTopBack = new THREE.Mesh(hotelWinGeo, windowMat);
      wTopBack.position.set(wx, 5.7, 4.32);
      hotelGroup.add(wBot, wTop, wBotBack, wTopBack);
    }

    // Chimneys with warm ochre pots
    const chimneyGeo = trackGeo(new THREE.BoxGeometry(1.25, 2.5, 1.15));
    const chimneyPotGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.65, 6));
    const ochrePotMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd9a85b, roughness: 0.75 })
    );
    for (const cx of [-2.2, 4.6, 10.2]) {
      const ch = new THREE.Mesh(chimneyGeo, whiteHarlMat);
      ch.position.set(cx, 11.4, 0);
      const pot1 = new THREE.Mesh(chimneyPotGeo, ochrePotMat);
      pot1.position.set(cx - 0.24, 12.9, 0);
      const pot2 = new THREE.Mesh(chimneyPotGeo, ochrePotMat);
      pot2.position.set(cx + 0.24, 12.9, 0);
      hotelGroup.add(ch, pot1, pot2);
    }

    // Iconic Octagonal Corner Turret with steep conical slate spire & weathervane
    const turretTowerGeo = trackGeo(new THREE.CylinderGeometry(4.15, 4.25, 10.8, 8));
    const turretTower = new THREE.Mesh(turretTowerGeo, whiteHarlMat);
    turretTower.position.set(-7.6, 5.4, -0.6);
    turretTower.castShadow = castShadows;
    turretTower.receiveShadow = graphics.shadowsEnabled;
    hotelGroup.add(turretTower);

    const turretSpireGeo = trackGeo(new THREE.ConeGeometry(4.55, 6.2, 8));
    const turretSpire = new THREE.Mesh(turretSpireGeo, slateRoofMat);
    turretSpire.position.set(-7.6, 13.8, -0.6);
    turretSpire.castShadow = castShadows;
    hotelGroup.add(turretSpire);

    const spireFinialGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6));
    const spireFinial = new THREE.Mesh(spireFinialGeo, darkIronMat);
    spireFinial.position.set(-7.6, 17.6, -0.6);
    hotelGroup.add(spireFinial);

    // Turret windows wrapping around all 8 faces of the octagonal drum
    for (let f = 0; f < 8; f++) {
      const ang = -Math.PI * 0.85 + f * (Math.PI * 0.25);
      const tx = -7.6 + Math.cos(ang) * 4.05;
      const tz = -0.6 + Math.sin(ang) * 4.05;
      for (const wy of [2.6, 5.9, 9.2]) {
        const tw = new THREE.Mesh(hotelWinGeo, windowMat);
        tw.position.set(tx, wy, tz);
        tw.rotation.y = -ang + Math.PI * 0.5;
        hotelGroup.add(tw);
      }
    }
    villageGroup.add(hotelGroup);

    // 2d. The 5 Famous Colourful Gabled John o' Groats Timber Lodges (Blue, Green, Grey, Yellow, Red)
    const lodgeColors = [
      { hex: 0x1c72c8, name: 'CobaltBlue' },
      { hex: 0x1ea35a, name: 'EmeraldGreen' },
      { hex: 0x8d8f88, name: 'WeatheredTimber' },
      { hex: 0xdcc526, name: 'MustardYellow' },
      { hex: 0xd84227, name: 'VermilionRed' },
    ];

    const lodgeWidth = 5.4;
    const lodgeDepth = 8.4;
    const lodgeWallH = 6.2;
    const lodgePeakH = 2.9;

    const lodgeGableShape = new THREE.Shape();
    lodgeGableShape.moveTo(-lodgeWidth * 0.5, 0);
    lodgeGableShape.lineTo(lodgeWidth * 0.5, 0);
    lodgeGableShape.lineTo(lodgeWidth * 0.5, lodgeWallH);
    lodgeGableShape.lineTo(0, lodgeWallH + lodgePeakH);
    lodgeGableShape.lineTo(-lodgeWidth * 0.5, lodgeWallH);
    lodgeGableShape.closePath();

    const lodgeBodyGeo = trackGeo(
      new THREE.ExtrudeGeometry(lodgeGableShape, { depth: lodgeDepth, bevelEnabled: false })
    );
    lodgeBodyGeo.translate(0, 0, -lodgeDepth * 0.5);

    const lodgeRoofLeftGeo = trackGeo(new THREE.BoxGeometry(3.95, 0.22, lodgeDepth + 0.5));
    const lodgeRoofAngle = Math.atan2(lodgePeakH, lodgeWidth * 0.5);
    const lodgeWinGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.95, 0.16));

    for (let idx = 0; idx < lodgeColors.length; idx++) {
      const spec = lodgeColors[idx];
      const lx = -0.2 + idx * (lodgeWidth + 0.35);
      const lodgeMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: spec.hex,
          roughness: 0.72,
          metalness: 0.04,
        })
      );

      const lodge = new THREE.Group();
      lodge.position.set(lx, 0.3, 4.4 + (idx % 2) * 0.55);

      const body = new THREE.Mesh(lodgeBodyGeo, lodgeMat);
      body.castShadow = castShadows;
      body.receiveShadow = graphics.shadowsEnabled;
      lodge.add(body);

      const roofL = new THREE.Mesh(lodgeRoofLeftGeo, metalRoofMat);
      roofL.position.set(-lodgeWidth * 0.26, lodgeWallH + lodgePeakH * 0.52, 0);
      roofL.rotation.z = lodgeRoofAngle;
      const roofR = new THREE.Mesh(lodgeRoofLeftGeo, metalRoofMat);
      roofR.position.set(lodgeWidth * 0.26, lodgeWallH + lodgePeakH * 0.52, 0);
      roofR.rotation.z = -lodgeRoofAngle;
      lodge.add(roofL, roofR);

      // Large modern Nordic coastal windows facing the sea (front) and matching windows on the back (inland)
      const w1 = new THREE.Mesh(lodgeWinGeo, windowMat);
      w1.position.set(-1.1, 2.2, -lodgeDepth * 0.5 - 0.05);
      const w2 = new THREE.Mesh(lodgeWinGeo, windowMat);
      w2.position.set(1.1, 2.2, -lodgeDepth * 0.5 - 0.05);
      const w3 = new THREE.Mesh(lodgeWinGeo, windowMat);
      w3.position.set(idx === 0 ? 0.9 : 0, 5.2, -lodgeDepth * 0.5 - 0.05);
      const w1b = new THREE.Mesh(lodgeWinGeo, windowMat);
      w1b.position.set(-1.1, 2.2, lodgeDepth * 0.5 + 0.05);
      const w2b = new THREE.Mesh(lodgeWinGeo, windowMat);
      w2b.position.set(1.1, 2.2, lodgeDepth * 0.5 + 0.05);
      const w3b = new THREE.Mesh(lodgeWinGeo, windowMat);
      w3b.position.set(idx === 0 ? 0.9 : 0, 5.2, lodgeDepth * 0.5 + 0.05);
      lodge.add(w1, w2, w3, w1b, w2b, w3b);

      villageGroup.add(lodge);
    }

    // 2e. Moored Scottish Fishing Boats in the harbour basin (Crimson/Blue Trawler + White Cruiser)
    const buildFishingBoat = (
      hullHex: number,
      trimHex: number,
      hasGantry: boolean
    ): THREE.Group => {
      const boat = new THREE.Group();
      const hullMat = trackMat(
        new THREE.MeshStandardMaterial({ color: hullHex, roughness: 0.55, metalness: 0.08 })
      );
      const trimMat = trackMat(
        new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.5, metalness: 0.1 })
      );
      const yellowGantryMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0xe3b83b, roughness: 0.48, metalness: 0.3 })
      );
      const buoyMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0xf05b6d, roughness: 0.42 })
      );

      // Tapered boat hull
      const hullGeo = trackGeo(new THREE.BoxGeometry(3.4, 1.75, 8.2));
      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.position.y = 0.45;
      hull.castShadow = castShadows;
      boat.add(hull);

      const bowGeo = trackGeo(new THREE.ConeGeometry(2.35, 3.0, 4));
      bowGeo.rotateX(-Math.PI * 0.5);
      bowGeo.rotateZ(Math.PI * 0.25);
      const bow = new THREE.Mesh(bowGeo, hullMat);
      bow.scale.set(1.0, 0.55, 1.0);
      bow.position.set(0, 0.52, -5.4);
      boat.add(bow);

      // Upper gunwale trim stripe
      const stripeGeo = trackGeo(new THREE.BoxGeometry(3.54, 0.36, 8.3));
      const stripe = new THREE.Mesh(stripeGeo, trimMat);
      stripe.position.y = 1.25;
      boat.add(stripe);

      // Wheelhouse cabin
      const cabinGeo = trackGeo(new THREE.BoxGeometry(2.3, 2.05, 2.7));
      const cabin = new THREE.Mesh(cabinGeo, whiteHarlMat);
      cabin.position.set(0, 2.25, 1.1);
      cabin.castShadow = castShadows;
      boat.add(cabin);

      const cabinRoofGeo = trackGeo(new THREE.BoxGeometry(2.55, 0.22, 2.95));
      const cabinRoof = new THREE.Mesh(cabinRoofGeo, trimMat);
      cabinRoof.position.set(0, 3.35, 1.1);
      boat.add(cabinRoof);

      const cabinWinGeo = trackGeo(new THREE.BoxGeometry(2.38, 0.72, 1.8));
      const cabinWin = new THREE.Mesh(cabinWinGeo, windowMat);
      cabinWin.position.set(0, 2.55, 0.85);
      boat.add(cabinWin);

      // Hanging pink/orange buoy fenders along the hull side
      const fenderGeo = trackGeo(new THREE.SphereGeometry(0.32, 8, 6));
      for (const fz of [-2.0, 0.4, 2.4]) {
        const fL = new THREE.Mesh(fenderGeo, buoyMat);
        fL.position.set(-1.82, 0.75, fz);
        const fR = new THREE.Mesh(fenderGeo, buoyMat);
        fR.position.set(1.82, 0.75, fz);
        boat.add(fL, fR);
      }

      // Signature yellow Scottish trawler A-frame gantry mast
      if (hasGantry) {
        const legGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 4.4, 6));
        const legL = new THREE.Mesh(legGeo, yellowGantryMat);
        legL.position.set(-0.9, 3.2, -1.8);
        legL.rotation.z = -0.32;
        const legR = new THREE.Mesh(legGeo, yellowGantryMat);
        legR.position.set(0.9, 3.2, -1.8);
        legR.rotation.z = 0.32;
        const mast = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 6)),
          metalRoofMat
        );
        mast.position.set(0, 4.9, 1.1);
        boat.add(legL, legR, mast);
      }

      return boat;
    };

    // Crimson & Cobalt Scottish Trawler moored along the east pier (seaward basin)
    const trawler = buildFishingBoat(0xc82624, 0x2278c9, true);
    trawler.position.set(14.5, waterLocalY + 0.12, -38.5);
    trawler.rotation.y = 0.25;
    villageGroup.add(trawler);
    bobbingBoats.push({
      group: trawler,
      baseY: waterLocalY + 0.12,
      baseYaw: 0.25,
      phase: 0.4,
    });

    // White coastal cabin cruiser moored along the west harbour wall (seaward basin)
    const cruiser = buildFishingBoat(0xf0eee8, 0xc4312b, false);
    cruiser.position.set(-12.5, waterLocalY + 0.1, -39.5);
    cruiser.rotation.y = -0.35;
    cruiser.scale.setScalar(0.84);
    villageGroup.add(cruiser);
    bobbingBoats.push({
      group: cruiser,
      baseY: waterLocalY + 0.1,
      baseYaw: -0.35,
      phase: 2.3,
    });

    // Stacked lobster creel cages on the pier
    const creelMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2c6e68, roughness: 0.85 })
    );
    const creelGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.72, 1.55));
    for (let c = 0; c < 5; c++) {
      const creel = new THREE.Mesh(creelGeo, creelMat);
      creel.position.set(
        23.5 + (c % 2) * 1.3,
        waterLocalY + 2.95 + Math.floor(c / 3) * 0.74,
        -34.5 - (c % 3) * 1.8
      );
      creel.rotation.y = 0.15 * c;
      villageGroup.add(creel);
    }

    group.add(villageGroup);
  }

  // =========================================================================
  // 3. KEISS CASTLE CLIFF-EDGE RUIN (strata promontory + ruined tower house)
  // =========================================================================
  const castleSite = sites.find((s) => s.id === 'keiss-castle');
  if (castleSite) {
    const castleGroup = new THREE.Group();
    castleGroup.name = 'KeissCastleRuin';
    castleGroup.position.set(castleSite.x, castleSite.y, castleSite.z);
    castleGroup.rotation.y = 0.55;

    const cliffDrop = castleSite.y - castleSite.foundationY;
    const waterLocalY = waterY - castleSite.y;

    // Stratified cliff promontory, grass top meeting the cliff edge.
    const promontory = new THREE.Mesh(
      trackGeo(buildCastlePromontoryGeometry(cliffDrop, waterLocalY, 12.4)),
      sandstoneStackMat
    );
    promontory.receiveShadow = graphics.shadowsEnabled;
    castleGroup.add(promontory);

    // Grass bank landward, descending to the sampled terrain height so the
    // castle sits in the landscape instead of on a floating plinth.
    const theta = castleGroup.rotation.y;
    const bankEndLocal = { x: 36, z: 0 };
    const bankWorldX =
      castleSite.x + bankEndLocal.x * Math.cos(theta) + bankEndLocal.z * Math.sin(theta);
    const bankWorldZ =
      castleSite.z - bankEndLocal.x * Math.sin(theta) + bankEndLocal.z * Math.cos(theta);
    const bankEndY = Math.max(
      waterLocalY + 1.2,
      Math.min(-0.4, track.groundHeightAt(bankWorldX, bankWorldZ) - castleSite.y)
    );
    const bank = new THREE.Mesh(
      trackGeo(buildCastleBankGeometry(bankEndY, 12.4)),
      sandstoneStackMat
    );
    bank.receiveShadow = graphics.shadowsEnabled;
    castleGroup.add(bank);

    // The ruin itself: one merged vertex-coloured mesh, base buried in turf.
    const castle = new THREE.Mesh(trackGeo(buildKeissCastleGeometry()), sandstoneStackMat);
    castle.position.y = -0.45;
    castle.castShadow = castShadows;
    castle.receiveShadow = graphics.shadowsEnabled;
    castleGroup.add(castle);

    // Irregular foam collar at the cliff waterline.
    const castleFoam = new THREE.Mesh(
      trackGeo(buildFoamRingGeometry(15.5, 12.4)),
      foamMat
    );
    castleFoam.position.set(0, waterLocalY + 0.08, 0);
    castleFoam.scale.set(1.12, 1, 0.9);
    castleGroup.add(castleFoam);
    foamRings.push({ mesh: castleFoam, baseScale: castleFoam.scale.clone(), phase: 3.1 });

    group.add(castleGroup);
  }

  return {
    group,
    sites,
    update: (elapsed: number, nightGlow: number) => {
      // Gentle wave-wash pulsing on sea stack & cliff foam rings
      for (let i = 0; i < foamRings.length; i++) {
        const f = foamRings[i];
        const pulse = 1.0 + Math.sin(elapsed * 1.45 + f.phase) * 0.065;
        f.mesh.scale.copy(f.baseScale).multiplyScalar(pulse);
      }

      // Gentle harbour swell bobbing & roll for the moored fishing trawlers
      for (let i = 0; i < bobbingBoats.length; i++) {
        const b = bobbingBoats[i];
        b.group.position.y = b.baseY + Math.sin(elapsed * 1.65 + b.phase) * 0.14;
        b.group.rotation.z = Math.sin(elapsed * 1.35 + b.phase * 1.3) * 0.045;
        b.group.rotation.x = Math.cos(elapsed * 1.15 + b.phase) * 0.025;
      }

      // Warm cozy village window glow at dusk & night
      const glow = Math.max(0, Math.min(1, nightGlow));
      for (let i = 0; i < litWindowMats.length; i++) {
        litWindowMats[i].emissiveIntensity = 0.08 + glow * 1.35;
      }
    },
    dispose: () => {
      for (const g of ownedGeometries) g.dispose();
      for (const m of ownedMaterials) m.dispose();
    },
  };
}
