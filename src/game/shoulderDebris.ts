import * as THREE from 'three';
import { hash2D, ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET, type TrackData } from './track';

export type ShoulderDebrisKind = 'leaf' | 'stone' | 'twig';

export interface ShoulderDebrisPlacement {
  kind: ShoulderDebrisKind;
  x: number;
  y: number;
  z: number;
  lateralOffset: number;
  yaw: number;
  pitch: number;
  roll: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  colorHex: number;
}

export interface RoadsideShoulderDebrisSet {
  leaves: ShoulderDebrisPlacement[];
  stones: ShoulderDebrisPlacement[];
  twigs: ShoulderDebrisPlacement[];
}

export interface RoadsideShoulderDebrisSystem {
  group: THREE.Group;
  leafMesh: THREE.InstancedMesh;
  stoneMesh: THREE.InstancedMesh;
  twigMesh: THREE.InstancedMesh;
  counts: {
    leaves: number;
    stones: number;
    twigs: number;
  };
  setDebugHighlight: (enabled: boolean) => void;
  dispose: () => void;
}

/** Shoulder band hugs the outer road shoulder & verge, never cluttering the main riding lane. */
export const SHOULDER_MIN_LATERAL = ROAD_HALF_WIDTH - 0.92; // 3.48m from center
export const SHOULDER_MAX_LATERAL = ROAD_HALF_WIDTH + 0.72; // 5.12m from center
/** Vertical clearance of 3D shoulder debris above tarmac surface (Layer 3: +22mm, clear of verge +8mm & leaf decals +14mm). */
export const SHOULDER_DEBRIS_ROAD_CLEARANCE = 0.022;
export const SHOULDER_DEBRIS_OFFROAD_CLEARANCE = 0.026;

const AUTUMN_LEAF_PALETTE = [
  0xa94a22, // Deep russet
  0xc66426, // Burnt sienna
  0xd59632, // Golden ochre
  0x8e722e, // Bronze olive
  0x7e4220, // Fallen chestnut
  0xb9782c, // Warm amber
];

const STONE_PALETTE = [
  0x8e897e, // Yorkshire limestone grey
  0xa79e8d, // Warm weathered sandstone
  0x75726b, // Damp slate pebble
  0xb6ad9a, // Pale dry gritstone
  0x968e7f, // Earthy gravel
];

const TWIG_PALETTE = [
  0x5a422e, // Weathered oak bark
  0x6d523a, // Dry hedgerow wood
  0x483525, // Dark damp branch
  0x785e44, // Sun-bleached twig
];

/**
 * Deterministically scatters non-collidable natural roadside shoulder debris
 * (autumn leaves, small limestone stones, and snapped twigs) along both flanks of the loop.
 */
export function generateRoadsideShoulderDebris(track: TrackData): RoadsideShoulderDebrisSet {
  const leaves: ShoulderDebrisPlacement[] = [];
  const stones: ShoulderDebrisPlacement[] = [];
  const twigs: ShoulderDebrisPlacement[] = [];

  const pts = track.points;
  const totalPts = pts.length;
  const limitPts = track.isClosedLoop ? totalPts : totalPts - 1;

  for (let i = 0; i < limitPts; i += 2) {
    const p = pts[i];
    const pNext = pts[track.isClosedLoop ? (i + 1) % totalPts : Math.min(totalPts - 1, i + 1)];

    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const side = sideIdx === 0 ? -1 : 1;
      const seedBase = i * 31 + sideIdx * 173;
      const patchType = track.patchTypeAt(p.x + p.rx * side * 12, p.z + p.rz * side * 12);
      const isWooded = patchType === 'woodland';

      // 1. Clustered Autumn Leaves along the shoulder & grassy edge (richer under woodland canopies)
      const leafClusterChance = isWooded ? 0.86 : 0.48;
      if (hash2D(seedBase, 4101) < leafClusterChance) {
        const count = isWooded
          ? 2 + Math.floor(hash2D(seedBase, 4107) * 3)
          : 1 + Math.floor(hash2D(seedBase, 4107) * 2);

        for (let k = 0; k < count; k++) {
          const sSeed = seedBase * 7 + k * 19;
          const frac = hash2D(sSeed, 4111);
          const cx = THREE.MathUtils.lerp(p.x, pNext.x, frac);
          const cy = THREE.MathUtils.lerp(p.y, pNext.y, frac);
          const cz = THREE.MathUtils.lerp(p.z, pNext.z, frac);
          const rx = THREE.MathUtils.lerp(p.rx, pNext.rx, frac);
          const rz = THREE.MathUtils.lerp(p.rz, pNext.rz, frac);
          const bankAngle = THREE.MathUtils.lerp(p.bankAngle, pNext.bankAngle, frac);
          const rLen = Math.hypot(rx, rz) || 1;
          const nrx = rx / rLen;
          const nrz = rz / rLen;

          const latMag =
            SHOULDER_MIN_LATERAL + hash2D(sSeed, 4127) * (SHOULDER_MAX_LATERAL - SHOULDER_MIN_LATERAL);
          const lateralOffset = side * latMag;
          const x = cx + nrx * lateralOffset;
          const z = cz + nrz * lateralOffset;
          const bankLift = bankAngle !== 0 ? -lateralOffset * Math.tan(bankAngle) : 0;
          const surfaceY =
            latMag <= ROAD_HALF_WIDTH + 0.05
              ? cy + bankLift + ROAD_SURFACE_OFFSET + SHOULDER_DEBRIS_ROAD_CLEARANCE
              : track.groundHeightAt(x, z) + SHOULDER_DEBRIS_OFFROAD_CLEARANCE;

          const size = 0.075 + hash2D(sSeed, 4133) * 0.085;
          leaves.push({
            kind: 'leaf',
            x,
            y: surfaceY,
            z,
            lateralOffset,
            yaw: hash2D(sSeed, 4139) * Math.PI * 2,
            pitch: (hash2D(sSeed, 4153) - 0.5) * 0.24,
            roll: (hash2D(sSeed, 4157) - 0.5) * 0.24,
            scaleX: size * (0.85 + hash2D(sSeed, 4159) * 0.35),
            scaleY: size,
            scaleZ: size * (1.0 + hash2D(sSeed, 4177) * 0.45),
            colorHex:
              AUTUMN_LEAF_PALETTE[
                Math.floor(hash2D(sSeed, 4191) * AUTUMN_LEAF_PALETTE.length)
              ],
          });
        }
      }

      // 2. Small Weathered Stones & Gravel Pebbles along dirt verge & dry-stone wall apron
      if (hash2D(seedBase, 4201) < 0.56) {
        const count = 1 + Math.floor(hash2D(seedBase, 4211) * 2);
        for (let k = 0; k < count; k++) {
          const sSeed = seedBase * 11 + k * 23;
          const frac = hash2D(sSeed, 4217);
          const cx = THREE.MathUtils.lerp(p.x, pNext.x, frac);
          const cy = THREE.MathUtils.lerp(p.y, pNext.y, frac);
          const cz = THREE.MathUtils.lerp(p.z, pNext.z, frac);
          const rx = THREE.MathUtils.lerp(p.rx, pNext.rx, frac);
          const rz = THREE.MathUtils.lerp(p.rz, pNext.rz, frac);
          const bankAngle = THREE.MathUtils.lerp(p.bankAngle, pNext.bankAngle, frac);
          const rLen = Math.hypot(rx, rz) || 1;
          const nrx = rx / rLen;
          const nrz = rz / rLen;

          const latMag =
            SHOULDER_MIN_LATERAL +
            0.18 +
            hash2D(sSeed, 4229) * (SHOULDER_MAX_LATERAL - SHOULDER_MIN_LATERAL - 0.18);
          const lateralOffset = side * latMag;
          const x = cx + nrx * lateralOffset;
          const z = cz + nrz * lateralOffset;
          const bankLift = bankAngle !== 0 ? -lateralOffset * Math.tan(bankAngle) : 0;
          const baseY =
            latMag <= ROAD_HALF_WIDTH + 0.04
              ? cy + bankLift + ROAD_SURFACE_OFFSET + SHOULDER_DEBRIS_ROAD_CLEARANCE
              : track.groundHeightAt(x, z) + SHOULDER_DEBRIS_OFFROAD_CLEARANCE;

          const baseScale = 0.65 + hash2D(sSeed, 4241) * 0.95;
          stones.push({
            kind: 'stone',
            x,
            y: baseY,
            z,
            lateralOffset,
            yaw: hash2D(sSeed, 4243) * Math.PI * 2,
            pitch: (hash2D(sSeed, 4253) - 0.5) * 0.35,
            roll: (hash2D(sSeed, 4259) - 0.5) * 0.35,
            scaleX: baseScale * (0.85 + hash2D(sSeed, 4261) * 0.5),
            scaleY: baseScale * (0.42 + hash2D(sSeed, 4271) * 0.28),
            scaleZ: baseScale * (0.8 + hash2D(sSeed, 4273) * 0.45),
            colorHex: STONE_PALETTE[Math.floor(hash2D(sSeed, 4283) * STONE_PALETTE.length)],
          });
        }
      }

      // 3. Fallen Snapped Twigs tucked near hedgerows, trees, and outer shoulder edges
      const twigChance = isWooded ? 0.52 : 0.24;
      if (hash2D(seedBase, 4301) < twigChance) {
        const sSeed = seedBase * 13 + 7;
        const frac = hash2D(sSeed, 4327);
        const cx = THREE.MathUtils.lerp(p.x, pNext.x, frac);
        const cy = THREE.MathUtils.lerp(p.y, pNext.y, frac);
        const cz = THREE.MathUtils.lerp(p.z, pNext.z, frac);
        const rx = THREE.MathUtils.lerp(p.rx, pNext.rx, frac);
        const rz = THREE.MathUtils.lerp(p.rz, pNext.rz, frac);
        const bankAngle = THREE.MathUtils.lerp(p.bankAngle, pNext.bankAngle, frac);
        const rLen = Math.hypot(rx, rz) || 1;
        const nrx = rx / rLen;
        const nrz = rz / rLen;

        const latMag =
          SHOULDER_MIN_LATERAL +
          0.22 +
          hash2D(sSeed, 4337) * (SHOULDER_MAX_LATERAL - SHOULDER_MIN_LATERAL - 0.22);
        const lateralOffset = side * latMag;
        const x = cx + nrx * lateralOffset;
        const z = cz + nrz * lateralOffset;
        const bankLift = bankAngle !== 0 ? -lateralOffset * Math.tan(bankAngle) : 0;
        const baseY =
          latMag <= ROAD_HALF_WIDTH + 0.04
            ? cy + bankLift + ROAD_SURFACE_OFFSET + SHOULDER_DEBRIS_ROAD_CLEARANCE
            : track.groundHeightAt(x, z) + SHOULDER_DEBRIS_OFFROAD_CLEARANCE;

        const lengthScale = 0.72 + hash2D(sSeed, 4349) * 0.88;
        const thickScale = 0.78 + hash2D(sSeed, 4357) * 0.55;
        twigs.push({
          kind: 'twig',
          x,
          y: baseY,
          z,
          lateralOffset,
          yaw: hash2D(sSeed, 4363) * Math.PI * 2,
          pitch: (hash2D(sSeed, 4373) - 0.5) * 0.18,
          roll: (hash2D(sSeed, 4391) - 0.5) * 0.22,
          scaleX: thickScale,
          scaleY: thickScale,
          scaleZ: lengthScale,
          colorHex: TWIG_PALETTE[Math.floor(hash2D(sSeed, 4397) * TWIG_PALETTE.length)],
        });
      }
    }
  }

  return { leaves, stones, twigs };
}

/** Curled 4-triangle organic autumn leaf geometry (opaque, zero alpha-blend overdraw). */
function buildAutumnLeafGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    // Stem base (0), left lobe (1), curled center spine (2), right lobe (3), pointed tip (4)
    0.0, 0.0, -0.55,
    -0.44, 0.06, -0.04,
    0.0, 0.02, 0.06,
    0.44, 0.07, -0.02,
    0.0, 0.11, 0.58,
  ]);
  const indices = [
    0, 1, 2,
    0, 2, 3,
    1, 4, 2,
    2, 4, 3,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Slender crooked snapped twig geometry (6 triangles) lying along local Z. */
function buildSnappedTwigGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.008, 0.013, 0.34, 3, 1, true);
  geo.rotateX(Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    // Gentle organic bend along length so it reads like a natural fallen branchlet
    const bendX = Math.sin(z * 11.5) * 0.018;
    const bendY = Math.cos(z * 9.0) * 0.006;
    pos.setX(i, pos.getX(i) + bendX);
    pos.setY(i, pos.getY(i) + bendY);
  }
  geo.computeVertexNormals();
  return geo;
}

function populateInstancedDebris(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: ShoulderDebrisPlacement[],
  shadowsEnabled: boolean
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  inst.castShadow = false;
  inst.receiveShadow = shadowsEnabled;

  if (items.length === 0) {
    inst.count = 0;
    inst.visible = false;
    return inst;
  }

  const pos = new THREE.Vector3();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();
  const color = new THREE.Color();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    pos.set(item.x, item.y, item.z);
    euler.set(item.pitch, item.yaw, item.roll);
    quat.setFromEuler(euler);
    scale.set(item.scaleX, item.scaleY, item.scaleZ);
    mat4.compose(pos, quat, scale);
    inst.setMatrixAt(i, mat4);
    color.setHex(item.colorHex);
    inst.setColorAt(i, color);
  }

  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) {
    inst.instanceColor.needsUpdate = true;
  }
  inst.computeBoundingSphere();
  return inst;
}

/**
 * Builds the High-graphics procedural roadside shoulder scattering system
 * using just 3 static non-collidable InstancedMesh draw calls (autumn leaves, small stones, twigs).
 */
export function createRoadsideShoulderDebrisSystem(
  track: TrackData,
  shadowsEnabled: boolean
): RoadsideShoulderDebrisSystem {
  const group = new THREE.Group();
  group.name = 'RoadsideShoulderDebris';

  const debris = generateRoadsideShoulderDebris(track);

  const leafGeo = buildAutumnLeafGeometry();
  const stoneGeo = new THREE.IcosahedronGeometry(0.052, 0);
  const twigGeo = buildSnappedTwigGeometry();

  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.02,
  });
  const twigMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
  });

  const leafMesh = populateInstancedDebris(leafGeo, leafMat, debris.leaves, shadowsEnabled);
  const stoneMesh = populateInstancedDebris(stoneGeo, stoneMat, debris.stones, shadowsEnabled);
  const twigMesh = populateInstancedDebris(twigGeo, twigMat, debris.twigs, shadowsEnabled);

  group.add(leafMesh, stoneMesh, twigMesh);

  return {
    group,
    leafMesh,
    stoneMesh,
    twigMesh,
    counts: {
      leaves: debris.leaves.length,
      stones: debris.stones.length,
      twigs: debris.twigs.length,
    },
    setDebugHighlight: (enabled: boolean) => {
      const emissiveHex = enabled ? 0xffdd00 : 0x000000;
      const intensity = enabled ? 1.3 : 1.0;
      leafMat.emissive.setHex(emissiveHex);
      leafMat.emissiveIntensity = intensity;
      stoneMat.emissive.setHex(emissiveHex);
      stoneMat.emissiveIntensity = intensity;
      twigMat.emissive.setHex(emissiveHex);
      twigMat.emissiveIntensity = intensity;
    },
    dispose: () => {
      leafGeo.dispose();
      stoneGeo.dispose();
      twigGeo.dispose();
      leafMat.dispose();
      stoneMat.dispose();
      twigMat.dispose();
    },
  };
}
