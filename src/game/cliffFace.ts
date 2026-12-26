import * as THREE from 'three';
import { cliffBedColour, cliffPaletteFor, CLIFF_TUNING } from './storybookStyle';

/**
 * Cliff-face dressing (cliff-face pass): merged buttress blocks, ledge
 * benches, scree fans and ledge bushes scattered over steep terrain
 * faces so a smooth heightfield wall reads as blocky jointed rock
 * (Malham Cove limestone / stratified coastal cliffs) instead of a
 * striped curtain. Visual only — terrain heights, road corridor and
 * gameplay sampling are untouched. One merged mesh = one draw call.
 */

export interface CliffSample {
  x: number;
  y: number;
  z: number;
  /** Outward face normal (horizontal-ish). */
  nx: number;
  ny: number;
  nz: number;
  /** 0..1 deterministic seed per sample. */
  seed: number;
}

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

interface Builder {
  pos: number[];
  col: number[];
  push: (v: THREE.Vector3, c: THREE.Color) => void;
  quad: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, col: THREE.Color) => void;
  tri: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, col: THREE.Color) => void;
}

function makeBuilder(): Builder {
  const pos: number[] = [];
  const col: number[] = [];
  const push = (v: THREE.Vector3, c: THREE.Color) => {
    pos.push(v.x, v.y, v.z);
    col.push(c.r, c.g, c.b);
  };
  return {
    pos,
    col,
    push,
    quad(a, b, c, d, colour) {
      push(a, colour); push(b, colour); push(c, colour);
      push(a, colour); push(c, colour); push(d, colour);
    },
    tri(a, b, c, colour) {
      push(a, colour); push(b, colour); push(c, colour);
    },
  };
}

const _c = new THREE.Color();
const _c2 = new THREE.Color();

/**
 * One buttress: a tapered rock block protruding from the face with a
 * grass-topped ledge bench, occasional bush, and a scree fan at its foot.
 * Local frame: u = along-face, w = outward, up = +Y.
 */
function addButtress(
  b: Builder,
  s: CliffSample,
  routeId: string,
  quality: 'high' | 'medium' | 'low'
) {
  const pal = cliffPaletteFor(routeId);
  const hLen = Math.hypot(s.nx, s.nz) || 1;
  const wx = s.nx / hLen;
  const wz = s.nz / hLen;
  const ux = -wz;
  const uz = wx;
  const r1 = hash(s.seed * 91.7);
  const r2 = hash(s.seed * 47.3 + 5);
  const r3 = hash(s.seed * 23.9 + 11);
  const width = 3.2 + r1 * 5.5; // along face
  const height = 4.5 + r2 * 8.5;
  const depth = 1.6 + r3 * 2.6; // protrusion
  const baseY = s.y - height * (0.35 + r1 * 0.3);

  const P = (u: number, w: number, y: number) =>
    new THREE.Vector3(s.x + ux * u + wx * w, y, s.z + uz * u + wz * w);

  // Stacked beds: 3-4 ledged courses, each set back slightly, colours
  // from the irregular bedding palette at that height.
  const courses = quality === 'low' ? 3 : 4;
  let wFront = depth;
  let y0 = baseY;
  for (let i = 0; i < courses; i++) {
    const ch = height / courses;
    const y1 = y0 + ch;
    const wTop = wFront * (0.82 - r2 * 0.12);
    const half = (width / 2) * (1 - i * 0.09);
    _c.set(cliffBedColour(routeId, y0 + ch * 0.5, s.seed));
    _c.offsetHSL(0, 0, (hash(s.seed * 31 + i) - 0.5) * 0.05);
    // Front face (slightly battered), sides, and the ledge bench on top.
    b.quad(P(-half, wFront, y0), P(half, wFront, y0), P(half, wTop, y1), P(-half, wTop, y1), _c);
    _c2.copy(_c).multiplyScalar(0.82);
    b.quad(P(half, -0.6, y0), P(half, wFront, y0), P(half, wTop, y1), P(half, -0.6, y1), _c2);
    b.quad(P(-half, wFront, y0), P(-half, -0.6, y0), P(-half, -0.6, y1), P(-half, wTop, y1), _c2);
    // Ledge bench: grass creeping over the bedding plane.
    if (i < courses - 1 || r3 > 0.4) {
      _c2.set(hash(s.seed * 13 + i) > 0.5 ? pal.ledgeGrass : pal.ledgeGrassLight);
      const wNext = wTop * (0.82 - r2 * 0.12);
      b.quad(
        P(-half, wTop, y1),
        P(half, wTop, y1),
        P(half, wNext - 0.15, y1 + 0.12),
        P(-half, wNext - 0.15, y1 + 0.12),
        _c2
      );
    }
    wFront = wTop;
    y0 = y1;
  }
  // Grass cap where the buttress meets the slope above.
  _c.set(pal.ledgeGrass);
  const halfTop = (width / 2) * (1 - (courses - 1) * 0.09);
  b.quad(
    P(-halfTop, wFront, y0),
    P(halfTop, wFront, y0),
    P(halfTop, -1.2, y0 + height * 0.16),
    P(-halfTop, -1.2, y0 + height * 0.16),
    _c
  );

  // Ledge bush: small faceted blob on a mid bench.
  if (quality !== 'low' && r1 > 0.45) {
    const by = baseY + height * (0.45 + r2 * 0.3);
    const bw = depth * 0.55;
    const bu = (r3 - 0.5) * width * 0.5;
    const rad = 0.7 + r2 * 0.8;
    _c.set(pal.ledgeGrass).offsetHSL(0.01, 0.05, -0.04);
    const top = P(bu, bw, by + rad * 1.25);
    const bot = P(bu, bw, by - rad * 0.4);
    for (let k = 0; k < 6; k++) {
      const a0 = (k / 6) * Math.PI * 2;
      const a1 = ((k + 1) / 6) * Math.PI * 2;
      const p0 = P(bu + Math.cos(a0) * rad, bw + Math.sin(a0) * rad * 0.7, by + rad * 0.35);
      const p1 = P(bu + Math.cos(a1) * rad, bw + Math.sin(a1) * rad * 0.7, by + rad * 0.35);
      _c2.copy(_c).offsetHSL(0, 0, (hash(s.seed * 7 + k) - 0.5) * 0.06);
      b.tri(p0, p1, top, _c2);
      b.tri(p1, p0, bot, _c2);
    }
  }

  // Scree fan at the foot: pale talus apron blending out from the face.
  if (r2 > 0.3) {
    _c.set(pal.scree);
    const sw = width * (0.75 + r1 * 0.5);
    const reach = depth + 2.2 + r3 * 2.4;
    const apex = P(0, depth * 0.7, baseY + height * 0.22);
    const left = P(-sw / 2, reach, baseY - 1.6);
    const right = P(sw / 2, reach, baseY - 1.6);
    const mid = P((r1 - 0.5) * sw * 0.4, reach * 1.12, baseY - 1.9);
    b.tri(left, mid, apex, _c);
    _c2.copy(_c).offsetHSL(0, 0, -0.035);
    b.tri(mid, right, apex, _c2);
  }
}

export function buildCliffDressingMesh(
  samples: CliffSample[],
  routeId: string,
  quality: 'high' | 'medium' | 'low'
): THREE.Mesh | null {
  const cap = CLIFF_TUNING.buttressCount[quality];
  const chosen = samples
    .slice()
    .sort((a, b) => hash(a.seed * 3.7) - hash(b.seed * 3.7))
    .slice(0, cap);
  if (chosen.length === 0) return null;
  const b = makeBuilder();
  for (const s of chosen) addButtress(b, s, routeId, quality);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.96,
    metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = 'cliff-face-dressing';
  return mesh;
}
