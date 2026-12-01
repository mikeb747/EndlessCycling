import * as THREE from 'three';

export interface ProRiderPoseInput {
  crankAngle: number;
  steerAngle: number;
  currentTorsoLean: number;
  totalTorsoRoll: number;
  crankRadius: number;
  thighLen: number;
  shinLen: number;
}

export interface ProRiderModelRig {
  group: THREE.Group;
  setVisible: (visible: boolean) => void;
  updatePose: (input: ProRiderPoseInput) => void;
  dispose: () => void;
}

interface LoftRing {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  rz: number;
  /** Optional angular radius modulation: angle = 0 front (+Z), PI/2 left (+X), PI rear (-Z), 3PI/2 right (-X) */
  mod?: (angle: number) => number;
  /** Optional angular X/Z offset tweak */
  zShift?: (angle: number) => number;
}

/**
 * Builds a closed-around-circumference sculpted anatomical loft BufferGeometry.
 * UV convention:
 *  - u in [0, 1], with u = 0.5 at REAR CENTER (-Z) so all rear jersey/shorts/calf art has zero back seam.
 *  - v in [0, 1], running from ring 0 (bottom) to last ring (top).
 *    With Three.js CanvasTexture flipY = true, canvas top (y = 0) maps to v = 1 (top ring).
 */
function buildLoftGeometry(
  rings: LoftRing[],
  radialSegs = 24,
  capBottom = false,
  capTop = false
): THREE.BufferGeometry {
  const numRings = rings.length;
  const cols = radialSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < numRings; r++) {
    const ring = rings[r];
    const v = numRings > 1 ? r / (numRings - 1) : 0;
    for (let c = 0; c < cols; c++) {
      const u = c / radialSegs;
      const angle = u * Math.PI * 2;
      const mod = ring.mod ? ring.mod(angle) : 1;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      const x = ring.cx + sinA * ring.rx * mod;
      const z = ring.cz + cosA * ring.rz * mod + (ring.zShift ? ring.zShift(angle) : 0);
      positions.push(x, ring.cy, z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < numRings - 1; r++) {
    const rowA = r * cols;
    const rowB = (r + 1) * cols;
    for (let c = 0; c < radialSegs; c++) {
      const a = rowA + c;
      const b = rowA + c + 1;
      const d = rowB + c + 1;
      const e = rowB + c;
      // Outward winding: (b-a) x (e-a) = dP/du x dP/dv
      indices.push(a, b, e);
      indices.push(b, d, e);
    }
  }

  if (capBottom && numRings > 0) {
    const first = rings[0];
    const centerIdx = positions.length / 3;
    positions.push(first.cx, first.cy, first.cz);
    uvs.push(0.5, 0);
    for (let c = 0; c < radialSegs; c++) {
      indices.push(centerIdx, c + 1, c);
    }
  }

  if (capTop && numRings > 0) {
    const last = rings[numRings - 1];
    const centerIdx = positions.length / 3;
    const topRow = (numRings - 1) * cols;
    positions.push(last.cx, last.cy, last.cz);
    uvs.push(0.5, 1);
    for (let c = 0; c < radialSegs; c++) {
      indices.push(centerIdx, topRow + c, topRow + c + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a limb-local loft along local Y in [-0.5, +0.5].
 * Local convention for limb basis (xAxis, yAxis, zAxis):
 *  - yAxis runs from start joint (-0.5) to end joint (+0.5)
 *  - +zAxis points to the posterior side (back of calf / hamstring / tricep)
 *  - u = 0.5 maps to +zAxis (posterior center) so muscle shading sits seam-free on the back!
 */
function buildLimbLoftGeometry(
  rings: Array<{
    t: number; // [-0.5 .. +0.5]
    rx: number;
    rz: number;
    cx?: number;
    cz?: number;
    mod?: (angle: number) => number;
  }>,
  radialSegs = 20,
  capStart = true,
  capEnd = true
): THREE.BufferGeometry {
  const numRings = rings.length;
  const cols = radialSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < numRings; r++) {
    const ring = rings[r];
    const v = numRings > 1 ? r / (numRings - 1) : 0;
    const cx = ring.cx ?? 0;
    const cz = ring.cz ?? 0;
    for (let c = 0; c < cols; c++) {
      const u = c / radialSegs;
      // u = 0 -> front (-Z), u = 0.25 -> left (+X), u = 0.5 -> posterior (+Z), u = 0.75 -> right (-X)
      const angle = u * Math.PI * 2;
      const mod = ring.mod ? ring.mod(angle) : 1;
      const x = cx + Math.sin(angle) * ring.rx * mod;
      const z = cz - Math.cos(angle) * ring.rz * mod;
      positions.push(x, ring.t, z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < numRings - 1; r++) {
    const rowA = r * cols;
    const rowB = (r + 1) * cols;
    for (let c = 0; c < radialSegs; c++) {
      const a = rowA + c;
      const b = rowA + c + 1;
      const d = rowB + c + 1;
      const e = rowB + c;
      // Note: z = -cos(angle) flips handedness vs +cos(angle), so reverse winding to stay outward!
      indices.push(a, e, b);
      indices.push(b, e, d);
    }
  }

  if (capStart && numRings > 0) {
    const first = rings[0];
    const centerIdx = positions.length / 3;
    positions.push(first.cx ?? 0, first.t, first.cz ?? 0);
    uvs.push(0.5, 0);
    for (let c = 0; c < radialSegs; c++) {
      indices.push(centerIdx, c, c + 1);
    }
  }

  if (capEnd && numRings > 0) {
    const last = rings[numRings - 1];
    const centerIdx = positions.length / 3;
    const topRow = (numRings - 1) * cols;
    positions.push(last.cx ?? 0, last.t, last.cz ?? 0);
    uvs.push(0.5, 1);
    for (let c = 0; c < radialSegs; c++) {
      indices.push(centerIdx, topRow + c + 1, topRow + c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// --- Procedural Canvas Textures for the Pro Detailed Cyclist ---

function createJerseyTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const w = 1024;
  const h = 1024;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Base vibrant aero cycling orange with subtle vertical athletic shading
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#f66219');
  baseGrad.addColorStop(0.35, '#f25a14');
  baseGrad.addColorStop(0.75, '#e85110');
  baseGrad.addColorStop(1.0, '#d8470c');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Subtle Lycra fabric micro-weave & tension lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.022)';
  bCtx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 2);
    bCtx.fillRect(0, y, w, 2);
  }

  // Subtle thoracic spine valley & shoulder blade shading down center back (u = 0.5 -> x = 512)
  const spineGrad = ctx.createLinearGradient(w * 0.42, 0, w * 0.58, 0);
  spineGrad.addColorStop(0, 'rgba(0,0,0,0)');
  spineGrad.addColorStop(0.5, 'rgba(120,28,0,0.16)');
  spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(w * 0.42, h * 0.08, w * 0.16, h * 0.5);

  // Raglan shoulder & side panel stitched seams
  ctx.strokeStyle = 'rgba(130, 34, 4, 0.42)';
  ctx.lineWidth = 4;
  bCtx.strokeStyle = '#525252';
  bCtx.lineWidth = 5;

  const drawSeam = (c: CanvasRenderingContext2D, pts: Array<[number, number]>) => {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.stroke();
  };

  // Left & right raglan back seams
  const leftRaglan: Array<[number, number]> = [
    [w * 0.42, h * 0.04],
    [w * 0.35, h * 0.18],
    [w * 0.28, h * 0.34],
    [w * 0.27, h * 0.96],
  ];
  const rightRaglan: Array<[number, number]> = [
    [w * 0.58, h * 0.04],
    [w * 0.65, h * 0.18],
    [w * 0.72, h * 0.34],
    [w * 0.73, h * 0.96],
  ];
  drawSeam(ctx, leftRaglan);
  drawSeam(ctx, rightRaglan);
  drawSeam(bCtx, leftRaglan);
  drawSeam(bCtx, rightRaglan);

  // Subtle horizontal yoke seam across upper back
  drawSeam(ctx, [
    [w * 0.31, h * 0.2],
    [w * 0.5, h * 0.185],
    [w * 0.69, h * 0.2],
  ]);
  drawSeam(bCtx, [
    [w * 0.31, h * 0.2],
    [w * 0.5, h * 0.185],
    [w * 0.69, h * 0.2],
  ]);

  // Front full-length zipper line along u = 0 / 1 edges
  ctx.fillStyle = 'rgba(70, 22, 6, 0.55)';
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w - 6, 0, 6, h);

  // Collar folded rib trim at top (v = 0.94..1.0 -> y = 0..60)
  ctx.fillStyle = '#e04e0f';
  ctx.fillRect(0, 0, w, 46);
  ctx.strokeStyle = 'rgba(110, 26, 4, 0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 48);
  ctx.lineTo(w, 48);
  ctx.stroke();

  // --- 3 Rear Lower-Back Cargo Pockets (v = 0.10..0.44 -> y = 573..922, x = 0.32..0.68) ---
  const pTop = h * 0.56;
  const pBot = h * 0.89;
  const pLeft = w * 0.32;
  const pRight = w * 0.68;
  const pW = pRight - pLeft;
  const div1 = pLeft + pW * 0.32;
  const div2 = pLeft + pW * 0.68;

  // Pocket shadow under top opening & bottom fold
  const pocketShadow = ctx.createLinearGradient(0, pTop - 12, 0, pTop + 26);
  pocketShadow.addColorStop(0, 'rgba(95, 22, 0, 0.38)');
  pocketShadow.addColorStop(0.5, 'rgba(255, 145, 72, 0.2)');
  pocketShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = pocketShadow;
  ctx.fillRect(pLeft, pTop - 12, pW, 38);

  // Subtle pocket bulge highlight across middle of each pocket
  const bulgeGrad = ctx.createLinearGradient(0, pTop + 14, 0, pBot);
  bulgeGrad.addColorStop(0, 'rgba(255, 165, 96, 0.2)');
  bulgeGrad.addColorStop(0.65, 'rgba(244, 91, 20, 0.05)');
  bulgeGrad.addColorStop(1, 'rgba(105, 24, 0, 0.4)');
  ctx.fillStyle = bulgeGrad;
  ctx.fillRect(pLeft, pTop + 14, pW, pBot - pTop - 14);

  // Bump map raised pockets
  bCtx.fillStyle = '#a8a8a8';
  bCtx.fillRect(pLeft, pTop, pW, pBot - pTop);

  // Pocket top lip & vertical pocket dividers
  ctx.strokeStyle = 'rgba(122, 28, 4, 0.68)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(pLeft, pTop + 8);
  ctx.quadraticCurveTo(w * 0.5, pTop - 6, pRight, pTop + 8);
  ctx.stroke();

  bCtx.strokeStyle = '#383838';
  bCtx.lineWidth = 8;
  bCtx.beginPath();
  bCtx.moveTo(pLeft, pTop + 8);
  bCtx.quadraticCurveTo(w * 0.5, pTop - 6, pRight, pTop + 8);
  bCtx.stroke();

  // Vertical divider seams between left / center / right pockets
  for (const dx of [pLeft, div1, div2, pRight]) {
    ctx.strokeStyle = 'rgba(112, 26, 2, 0.64)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(dx, pTop + 4);
    ctx.lineTo(dx, pBot + 6);
    ctx.stroke();

    bCtx.strokeStyle = '#3c3c3c';
    bCtx.lineWidth = 9;
    bCtx.beginPath();
    bCtx.moveTo(dx, pTop + 4);
    bCtx.lineTo(dx, pBot + 6);
    bCtx.stroke();
  }

  // Bottom horizontal pocket crease + elastic jersey waist hem
  ctx.strokeStyle = 'rgba(98, 22, 2, 0.7)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(pLeft, pBot);
  ctx.lineTo(pRight, pBot);
  ctx.stroke();

  // Elastic waist band along bottom (y = 920..1024)
  ctx.fillStyle = '#cf430b';
  ctx.fillRect(0, h * 0.915, w, h * 0.085);
  ctx.strokeStyle = 'rgba(85, 18, 2, 0.6)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.915);
  ctx.lineTo(w, h * 0.915);
  ctx.stroke();
  // Subtle waist gathers/wrinkles
  ctx.strokeStyle = 'rgba(110, 26, 4, 0.28)';
  ctx.lineWidth = 3;
  for (let x = w * 0.28; x <= w * 0.72; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, h * 0.915);
    ctx.lineTo(x + 4, h * 0.985);
    ctx.stroke();
  }

  // --- Upper Back Inverted Peach/Cream Reflective Triangle (▽) ---
  const drawReflectiveTriangle = (
    cx: number,
    cy: number,
    halfW: number,
    triH: number,
    inverted: boolean,
    fill: string,
    innerTint: string
  ) => {
    ctx.save();
    ctx.beginPath();
    if (inverted) {
      ctx.moveTo(cx - halfW, cy - triH * 0.5);
      ctx.lineTo(cx + halfW, cy - triH * 0.5);
      ctx.lineTo(cx, cy + triH * 0.5);
    } else {
      ctx.moveTo(cx, cy - triH * 0.5);
      ctx.lineTo(cx + halfW, cy + triH * 0.5);
      ctx.lineTo(cx - halfW, cy + triH * 0.5);
    }
    ctx.closePath();
    const grad = ctx.createLinearGradient(cx, cy - triH * 0.5, cx, cy + triH * 0.5);
    grad.addColorStop(0, fill);
    grad.addColorStop(1, innerTint);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 224, 198, 0.55)';
    ctx.stroke();
    ctx.restore();

    bCtx.save();
    bCtx.beginPath();
    if (inverted) {
      bCtx.moveTo(cx - halfW, cy - triH * 0.5);
      bCtx.lineTo(cx + halfW, cy - triH * 0.5);
      bCtx.lineTo(cx, cy + triH * 0.5);
    } else {
      bCtx.moveTo(cx, cy - triH * 0.5);
      bCtx.lineTo(cx + halfW, cy + triH * 0.5);
      bCtx.lineTo(cx - halfW, cy + triH * 0.5);
    }
    bCtx.closePath();
    bCtx.fillStyle = '#b4b4b4';
    bCtx.fill();
    bCtx.restore();
  };

  // Upper back inverted triangle (UV aspect-ratio compensated so it reads as a crisp equilateral triangle)
  drawReflectiveTriangle(w * 0.5, h * 0.235, 36, 94, true, '#ffdec4', '#f7b28a');

  // Center rear pocket upright triangle
  drawReflectiveTriangle(w * 0.5, h * 0.715, 28, 74, false, '#ffe4ce', '#f8b992');

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { map, bumpMap };
}

function createBibShortsTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Deep navy-slate pro cycling bib shorts (#2f374c) matching reference images
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#323a52');
  baseGrad.addColorStop(0.5, '#2b3247');
  baseGrad.addColorStop(1.0, '#22283a');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Subtle compression Lycra weave
  ctx.fillStyle = 'rgba(255,255,255,0.018)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  // Sculpted rear panel seams & chamois contour lines
  ctx.strokeStyle = 'rgba(18, 22, 34, 0.72)';
  ctx.lineWidth = 3;
  bCtx.strokeStyle = '#4a4a4a';
  bCtx.lineWidth = 4;

  const drawPanel = (c: CanvasRenderingContext2D) => {
    // Center vertical back seam
    c.beginPath();
    c.moveTo(w * 0.5, 0);
    c.lineTo(w * 0.5, h);
    c.stroke();

    // Side hip seams
    c.beginPath();
    c.moveTo(w * 0.28, 0);
    c.quadraticCurveTo(w * 0.24, h * 0.5, w * 0.27, h);
    c.stroke();

    c.beginPath();
    c.moveTo(w * 0.72, 0);
    c.quadraticCurveTo(w * 0.76, h * 0.5, w * 0.73, h);
    c.stroke();

    // Curved glute/chamois seat seam
    c.beginPath();
    c.moveTo(w * 0.26, h * 0.62);
    c.quadraticCurveTo(w * 0.38, h * 0.78, w * 0.5, h * 0.7);
    c.quadraticCurveTo(w * 0.62, h * 0.78, w * 0.74, h * 0.62);
    c.stroke();
  };
  drawPanel(ctx);
  drawPanel(bCtx);

  // Subtle darker gluteal cleft shading
  const cleftGrad = ctx.createLinearGradient(w * 0.44, 0, w * 0.56, 0);
  cleftGrad.addColorStop(0, 'rgba(0,0,0,0)');
  cleftGrad.addColorStop(0.5, 'rgba(10,14,24,0.34)');
  cleftGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = cleftGrad;
  ctx.fillRect(w * 0.44, h * 0.32, w * 0.12, h * 0.68);

  // Crisp bright white upright reflective triangle (△) on rear lower-back of bib shorts!
  // Narrower horizontal width compensates for the ~4.5:1 circumference-to-height UV aspect ratio on pelvis loft.
  const cx = w * 0.5;
  const cy = h * 0.45;
  const halfW = 13;
  const triH = 104;
  ctx.beginPath();
  ctx.moveTo(cx, cy - triH * 0.5);
  ctx.lineTo(cx + halfW, cy + triH * 0.5);
  ctx.lineTo(cx - halfW, cy + triH * 0.5);
  ctx.closePath();
  ctx.fillStyle = '#edf1f7';
  ctx.fill();
  ctx.strokeStyle = 'rgba(205, 214, 228, 0.7)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Subtle center seam crease line inside the triangle (matches reference!)
  ctx.strokeStyle = 'rgba(140, 152, 172, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - triH * 0.16);
  ctx.lineTo(cx, cy + triH * 0.5);
  ctx.stroke();

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { map, bumpMap };
}

function createCalfSkinTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm athletic tanned skin base
  const skinGrad = ctx.createLinearGradient(0, 0, 0, h);
  skinGrad.addColorStop(0.0, '#eda370');
  skinGrad.addColorStop(0.5, '#f2ad7c');
  skinGrad.addColorStop(1.0, '#e89e6b');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, w, h);

  // Remember: in buildLimbLoftGeometry, ring 0 (knee) is v=0 (bottom of canvas, y=h),
  // and last ring (ankle) is v=1 (top of canvas, y=0)!
  // Posterior center (back of calf) is u = 0.5 (x = w * 0.5).

  // 1. Back-of-knee popliteal crease & subtle hollow near knee (y = 0.84*h .. 0.98*h)
  ctx.strokeStyle = 'rgba(148, 72, 34, 0.58)';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(w * 0.34, h * 0.91);
  ctx.quadraticCurveTo(w * 0.5, h * 0.86, w * 0.66, h * 0.91);
  ctx.stroke();

  const kneeShadow = ctx.createRadialGradient(w * 0.5, h * 0.9, 10, w * 0.5, h * 0.9, 92);
  kneeShadow.addColorStop(0, 'rgba(160, 78, 38, 0.44)');
  kneeShadow.addColorStop(1, 'rgba(160, 78, 38, 0)');
  ctx.fillStyle = kneeShadow;
  ctx.fillRect(w * 0.24, h * 0.72, w * 0.52, h * 0.28);

  // 2. Sculpted Twin-Headed Gastrocnemius Calf Muscles (medial + lateral bellies at y = 0.42..0.78)
  for (const side of [-1, 1]) {
    const bx = w * (0.5 + side * 0.115);
    const by = h * 0.58;
    const lobeLight = ctx.createRadialGradient(bx, by, 6, bx, by, 76);
    lobeLight.addColorStop(0, 'rgba(255, 222, 188, 0.56)');
    lobeLight.addColorStop(0.58, 'rgba(255, 202, 160, 0.2)');
    lobeLight.addColorStop(1, 'rgba(255, 198, 156, 0)');
    ctx.fillStyle = lobeLight;
    ctx.beginPath();
    ctx.ellipse(bx, by, 60, 98, side * -0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central gastrocnemius division & iconic inverted-V muscle shadow tapering into Achilles tendon!
  const vShade = ctx.createLinearGradient(0, h * 0.48, 0, h * 0.2);
  vShade.addColorStop(0, 'rgba(148, 70, 32, 0.58)');
  vShade.addColorStop(0.55, 'rgba(155, 74, 34, 0.32)');
  vShade.addColorStop(1, 'rgba(155, 74, 34, 0)');
  ctx.fillStyle = vShade;
  ctx.beginPath();
  ctx.moveTo(w * 0.34, h * 0.45);
  ctx.quadraticCurveTo(w * 0.5, h * 0.56, w * 0.66, h * 0.45);
  ctx.lineTo(w * 0.58, h * 0.23);
  ctx.lineTo(w * 0.42, h * 0.23);
  ctx.closePath();
  ctx.fill();

  // Crisp medial & lateral soleus / Achilles contour lines
  ctx.strokeStyle = 'rgba(142, 68, 30, 0.46)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.53);
  ctx.lineTo(w * 0.5, h * 0.72);
  ctx.stroke();

  // Achilles tendon vertical highlight
  const achillesHi = ctx.createLinearGradient(w * 0.43, 0, w * 0.57, 0);
  achillesHi.addColorStop(0, 'rgba(142, 68, 30, 0.34)');
  achillesHi.addColorStop(0.5, 'rgba(255, 218, 182, 0.42)');
  achillesHi.addColorStop(1, 'rgba(142, 68, 30, 0.34)');
  ctx.fillStyle = achillesHi;
  ctx.fillRect(w * 0.43, h * 0.04, w * 0.14, h * 0.34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createArmSkinTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#eca270');
  grad.addColorStop(0.5, '#f3ae7d');
  grad.addColorStop(1, '#e89d6b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle posterior tricep & elbow tendon definition along u = 0.5
  const tricepHi = ctx.createRadialGradient(w * 0.5, h * 0.55, 4, w * 0.5, h * 0.55, 46);
  tricepHi.addColorStop(0, 'rgba(255, 216, 180, 0.36)');
  tricepHi.addColorStop(1, 'rgba(255, 216, 180, 0)');
  ctx.fillStyle = tricepHi;
  ctx.fillRect(w * 0.25, h * 0.25, w * 0.5, h * 0.55);

  ctx.strokeStyle = 'rgba(162, 84, 42, 0.28)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(w * 0.42, h * 0.28);
  ctx.quadraticCurveTo(w * 0.5, h * 0.46, w * 0.58, h * 0.28);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createSockTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Crisp white aero road cycling sock
  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical knit ribbing
  ctx.fillStyle = 'rgba(170, 180, 192, 0.14)';
  for (let x = 0; x < w; x += 6) {
    ctx.fillRect(x, 0, 2, h);
  }

  // Note: in buildLimbLoftGeometry, ring 0 (top cuff of sock near mid-calf) is v = 0 -> canvas BOTTOM (y = h),
  // and last ring (ankle/inside shoe) is v = 1 -> canvas TOP (y = 0)!
  // Draw the crisp thin dark-slate top-hem line and bold vibrant orange cuff stripe right below the cuff!
  ctx.fillStyle = '#566070';
  ctx.fillRect(0, h * 0.94, w, h * 0.036);

  ctx.fillStyle = '#f55c12';
  ctx.fillRect(0, h * 0.72, w, h * 0.13);

  // Subtle darker shading near ankle crease
  const ankleShade = ctx.createLinearGradient(0, 0, 0, h * 0.24);
  ankleShade.addColorStop(0, 'rgba(130, 140, 155, 0.25)');
  ankleShade.addColorStop(1, 'rgba(130, 140, 155, 0)');
  ctx.fillStyle = ankleShade;
  ctx.fillRect(0, 0, w, h * 0.24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createAeroHelmetTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const w = 1024;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Glossy pearl-white outer polycarbonate aero shell
  const shellGrad = ctx.createLinearGradient(0, 0, 0, h);
  shellGrad.addColorStop(0.0, '#fbfcfd');
  shellGrad.addColorStop(0.65, '#eff2f6');
  shellGrad.addColorStop(1.0, '#d8dee6');
  ctx.fillStyle = shellGrad;
  ctx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, w, h);

  // Subtle molded lower rim edge
  ctx.fillStyle = '#20242d';
  ctx.fillRect(0, h * 0.93, w, h * 0.07);
  bCtx.fillStyle = '#484848';
  bCtx.fillRect(0, h * 0.93, w, h * 0.07);

  // Helper to paint sculpted angular aerodynamic road-helmet exhaust/intake cutouts
  const drawPolyVent = (pts: Array<[number, number]>) => {
    const trace = (c: CanvasRenderingContext2D, scaleOffset = 0) => {
      // Compute centroid for bevel expansion
      let cx = 0;
      let cy = 0;
      for (const [px, py] of pts) {
        cx += px;
        cy += py;
      }
      cx /= pts.length;
      cy /= pts.length;

      c.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        const dx = px - cx;
        const dy = py - cy;
        const len = Math.max(1, Math.hypot(dx, dy));
        const ox = px + (dx / len) * scaleOffset;
        const oy = py + (dy / len) * scaleOffset;
        if (i === 0) c.moveTo(ox, oy);
        else c.lineTo(ox, oy);
      }
      c.closePath();
    };

    // Sculpted white shell chamfer shadow
    trace(ctx, 7);
    ctx.fillStyle = 'rgba(135, 148, 166, 0.65)';
    ctx.fill();

    // Deep recessed dark charcoal EPS interior vent cavity
    trace(ctx, 0);
    const vGrad = ctx.createLinearGradient(0, h * 0.15, 0, h * 0.85);
    vGrad.addColorStop(0, '#0d1016');
    vGrad.addColorStop(0.55, '#1b2029');
    vGrad.addColorStop(1, '#2b3240');
    ctx.fillStyle = vGrad;
    ctx.fill();

    // Subtle crisp inner polycarbonate lip highlight
    trace(ctx, 1);
    ctx.strokeStyle = 'rgba(235, 240, 246, 0.35)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Recessed bump channel
    trace(bCtx, 4);
    bCtx.fillStyle = '#1e1e1e';
    bCtx.fill();
  };

  // Mirror helper around rear center u = 0.5 (x = w * 0.5)
  const drawMirroredVent = (ptsNorm: Array<[number, number]>) => {
    const leftPts: Array<[number, number]> = ptsNorm.map(([nx, ny]) => [nx * w, ny * h]);
    const rightPts: Array<[number, number]> = ptsNorm.map(([nx, ny]) => [(1 - nx) * w, ny * h]);
    drawPolyVent(leftPts);
    drawPolyVent(rightPts);
  };

  // UV layout for helmet loft: u = 0.5 is REAR CENTER (-Z), u = 0 / 1 is FRONT (+Z),
  // v = 0 (canvas bottom y = h) is lower rim, v = 1 (canvas top y = 0) is crown top!

  // 1. Large sculpted central-rear aerodynamic exhaust ports (flanking the sleek white center bridge!)
  drawMirroredVent([
    [0.486, 0.42],
    [0.442, 0.36],
    [0.432, 0.56],
    [0.464, 0.7],
    [0.491, 0.66],
  ]);

  // 2. Sculpted outer-rear winged exhaust slots
  drawMirroredVent([
    [0.415, 0.48],
    [0.352, 0.52],
    [0.34, 0.7],
    [0.4, 0.74],
    [0.422, 0.62],
  ]);

  // 3. Upper crown angular aero airflow channels
  drawMirroredVent([
    [0.478, 0.18],
    [0.418, 0.16],
    [0.398, 0.32],
    [0.462, 0.32],
  ]);

  // 4. Lateral swept aero intake vents (visible in side profile!)
  drawMirroredVent([
    [0.315, 0.44],
    [0.21, 0.42],
    [0.195, 0.58],
    [0.305, 0.6],
  ]);
  drawMirroredVent([
    [0.3, 0.68],
    [0.215, 0.69],
    [0.225, 0.81],
    [0.31, 0.8],
  ]);

  // 5. Front aero intake vents
  drawMirroredVent([
    [0.14, 0.46],
    [0.055, 0.44],
    [0.055, 0.64],
    [0.145, 0.64],
  ]);
  drawMirroredVent([
    [0.13, 0.2],
    [0.045, 0.18],
    [0.045, 0.35],
    [0.135, 0.35],
  ]);

  // Subtle sculpted aero rib crease highlights along white polycarbonate bridges
  ctx.strokeStyle = 'rgba(165, 176, 190, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.1);
  ctx.lineTo(w * 0.5, h * 0.78);
  ctx.stroke();

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { map, bumpMap };
}

function createShoeUpperTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Clean pearl-white road cycling shoe synthetic leather
  ctx.fillStyle = '#f2f4f7';
  ctx.fillRect(0, 0, w, h);

  // Subtle dark grey top collar lining rim
  ctx.fillStyle = '#252a34';
  ctx.fillRect(0, 0, w, 18);

  // Subtle molded panel seam
  ctx.strokeStyle = 'rgba(172, 182, 196, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.55);
  ctx.lineTo(w, h * 0.55);
  ctx.stroke();

  // Subtle light-grey upright triangle logo on the rear heel (u = 0.5)
  const cx = w * 0.5;
  const cy = h * 0.42;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 22);
  ctx.lineTo(cx + 18, cy + 16);
  ctx.lineTo(cx - 18, cy + 16);
  ctx.closePath();
  ctx.fillStyle = '#bfc6d0';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// --- Deterministic Orthonormal Limb Alignment (zero gimbal twist!) ---
const _bX = new THREE.Vector3();
const _bY = new THREE.Vector3();
const _bZ = new THREE.Vector3();
const _bMid = new THREE.Vector3();
const _bMat = new THREE.Matrix4();
const _worldLeft = new THREE.Vector3(1, 0, 0);
const _worldUp = new THREE.Vector3(0, 1, 0);

/**
 * Orients a limb mesh whose local Y runs from -0.5 (joint A) to +0.5 (joint B)
 * with +Z consistently pointing to the posterior anatomical face (calf / hamstring / tricep).
 */
function orientAnatomicalLimb(
  obj: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  hintMode: 'sagittal' | 'forearm'
) {
  _bMid.addVectors(a, b).multiplyScalar(0.5);
  _bY.subVectors(b, a);
  const len = _bY.length();
  obj.position.copy(_bMid);
  if (len > 1e-5) {
    _bY.divideScalar(len);
    if (hintMode === 'sagittal') {
      // Legs & upper arms: X stays aligned with bike left (+X), Z = X x Y points cleanly posteriorly
      _bZ.crossVectors(_worldLeft, _bY);
      if (_bZ.lengthSq() < 1e-6) _bZ.set(0, 0, -1);
      else _bZ.normalize();
      _bX.crossVectors(_bY, _bZ).normalize();
    } else {
      // Forearms (mostly horizontal along +Z): Z points downward/posteriorly
      _bX.crossVectors(_worldUp, _bY);
      if (_bX.lengthSq() < 1e-6) _bX.set(1, 0, 0);
      else _bX.normalize();
      _bZ.crossVectors(_bX, _bY).normalize();
    }
    _bMat.makeBasis(_bX, _bY, _bZ);
    obj.quaternion.setFromRotationMatrix(_bMat);
  }
  obj.scale.set(1, Math.max(0.001, len), 1);
}

/**
 * Creates the high-detail sculpted anatomical Pro Cyclist model mounted on the existing bike.
 * Styled directly after the user's reference photos:
 * - White multi-vented aero helmet with dark EPS interior, rear fit dial & wraparound sunglasses
 * - Vibrant orange short-sleeve aero jersey with stitched seams, 3 sculpted 3D rear pockets & reflective triangles
 * - Deep navy-slate bib shorts with chamois seam contouring & crisp white rear triangle
 * - Sculpted muscular arms/triceps/forearms & dark cycling gloves gripping steered brake hoods
 * - Sculpted muscular quads & twin-headed gastrocnemius calves tapering into Achilles tendons
 * - High crisp white cycling socks with bright orange cuff stripe
 * - Sleek white road cycling shoes with black carbon heel cup/sole & heel triangle
 */
export function createProRiderModel(
  root: THREE.Group,
  ptBB: THREE.Vector3
): ProRiderModelRig {
  const group = new THREE.Group();
  group.visible = false;
  root.add(group);

  const disposables: Array<{ dispose: () => void }> = [];

  // --- Procedural PBR Textures & Materials ---
  const jerseyTex = createJerseyTextures();
  const bibTex = createBibShortsTextures();
  const calfSkinTex = createCalfSkinTexture();
  const armSkinTex = createArmSkinTexture();
  const sockTex = createSockTexture();
  const helmetTex = createAeroHelmetTextures();
  const shoeUpperTex = createShoeUpperTexture();

  disposables.push(
    jerseyTex.map,
    jerseyTex.bumpMap,
    bibTex.map,
    bibTex.bumpMap,
    calfSkinTex,
    armSkinTex,
    sockTex,
    helmetTex.map,
    helmetTex.bumpMap,
    shoeUpperTex
  );

  const jerseyMat = new THREE.MeshPhysicalMaterial({
    map: jerseyTex.map,
    bumpMap: jerseyTex.bumpMap,
    bumpScale: 0.004,
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.1,
    clearcoatRoughness: 0.65,
  });

  const sleeveJerseyMat = new THREE.MeshPhysicalMaterial({
    color: 0xf25a14,
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.1,
    clearcoatRoughness: 0.65,
  });

  const bibShortsMat = new THREE.MeshStandardMaterial({
    map: bibTex.map,
    bumpMap: bibTex.bumpMap,
    bumpScale: 0.0025,
    roughness: 0.72,
    metalness: 0.03,
  });

  const bibLegMat = new THREE.MeshStandardMaterial({
    color: 0x2b3247,
    roughness: 0.72,
    metalness: 0.03,
  });

  const calfSkinMat = new THREE.MeshStandardMaterial({
    map: calfSkinTex,
    roughness: 0.58,
    metalness: 0.02,
  });

  const armSkinMat = new THREE.MeshStandardMaterial({
    map: armSkinTex,
    roughness: 0.58,
    metalness: 0.02,
  });

  const plainSkinMat = new THREE.MeshStandardMaterial({
    color: 0xefa877,
    roughness: 0.6,
    metalness: 0.02,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x2a201a,
    roughness: 0.88,
    metalness: 0.02,
  });

  const helmetOuterMat = new THREE.MeshPhysicalMaterial({
    map: helmetTex.map,
    bumpMap: helmetTex.bumpMap,
    bumpScale: 0.008,
    roughness: 0.24,
    metalness: 0.05,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
  });

  const helmetEpsMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e26,
    roughness: 0.76,
    metalness: 0.08,
  });

  const orangeAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf45b14,
    roughness: 0.4,
    metalness: 0.05,
  });

  const sunglassesLensMat = new THREE.MeshPhysicalMaterial({
    color: 0x162432,
    roughness: 0.08,
    metalness: 0.55,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0x222836,
    roughness: 0.74,
    metalness: 0.06,
  });

  const sockMat = new THREE.MeshStandardMaterial({
    map: sockTex,
    roughness: 0.78,
    metalness: 0.02,
  });

  const shoeUpperMat = new THREE.MeshPhysicalMaterial({
    map: shoeUpperTex,
    roughness: 0.34,
    metalness: 0.04,
    clearcoat: 0.38,
    clearcoatRoughness: 0.26,
  });

  const shoeCarbonMat = new THREE.MeshStandardMaterial({
    color: 0x191d24,
    roughness: 0.36,
    metalness: 0.28,
  });

  disposables.push(
    jerseyMat,
    sleeveJerseyMat,
    bibShortsMat,
    bibLegMat,
    calfSkinMat,
    armSkinMat,
    plainSkinMat,
    hairMat,
    helmetOuterMat,
    helmetEpsMat,
    orangeAccentMat,
    sunglassesLensMat,
    gloveMat,
    sockMat,
    shoeUpperMat,
    shoeCarbonMat
  );

  // --- 1. Sculpted Pelvis / Glutes in Deep Navy Bib Shorts ---
  // Seated directly on the racing saddle (saddle top y=0.98, z=-0.27)
  const pelvisRings: LoftRing[] = [
    { cx: 0, cy: 0.96, cz: -0.25, rx: 0.14, rz: 0.11 },
    {
      cx: 0,
      cy: 0.995,
      cz: -0.275,
      rx: 0.175,
      rz: 0.145,
      mod: (a) => {
        const rear = Math.max(0, -Math.cos(a));
        // Twin glute fullness with subtle central cleft at rear center (a = PI)
        const cheeks = 0.055 * Math.pow(rear, 1.5) * Math.sin(a * 2) ** 2;
        const cleft = -0.048 * Math.pow(rear, 6);
        return 1 + cheeks + cleft;
      },
    },
    {
      cx: 0,
      cy: 1.045,
      cz: -0.292,
      rx: 0.184,
      rz: 0.156,
      mod: (a) => {
        const rear = Math.max(0, -Math.cos(a));
        const cheeks = 0.072 * Math.pow(rear, 1.4) * (1 - 0.55 * Math.pow(rear, 4));
        const cleft = -0.055 * Math.pow(rear, 7);
        return 1 + cheeks + cleft;
      },
    },
    {
      cx: 0,
      cy: 1.095,
      cz: -0.28,
      rx: 0.166,
      rz: 0.136,
      mod: (a) => 1 - 0.024 * Math.pow(Math.max(0, -Math.cos(a)), 5),
    },
    // Tapers cleanly inward beneath the jersey elastic waist hem so zero z-fighting occurs!
    { cx: 0, cy: 1.135, cz: -0.26, rx: 0.148, rz: 0.118 },
    { cx: 0, cy: 1.168, cz: -0.238, rx: 0.138, rz: 0.108 },
  ];
  const pelvisGeo = buildLoftGeometry(pelvisRings, 28, true, true);
  disposables.push(pelvisGeo);
  const pelvisMesh = new THREE.Mesh(pelvisGeo, bibShortsMat);
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  group.add(pelvisMesh);

  // --- 2. Curved Hunched Aero Torso Pivot (Orange Jersey with Sculpted 3D Rear Pockets) ---
  const torsoPivotOrigin = new THREE.Vector3(0, 1.05, -0.25);
  const torsoLeanPivot = new THREE.Group();
  torsoLeanPivot.position.copy(torsoPivotOrigin);
  group.add(torsoLeanPivot);

  // Spine curve local to torsoPivotOrigin: arches forward (+Z) and up (+Y) naturally
  const torsoRings: LoftRing[] = [
    // Tucked inner elastic waist hem lip sitting cleanly OUTSIDE the tapered navy bib shorts (zero zigzag!)
    { cx: 0, cy: 0.068, cz: -0.02, rx: 0.156, rz: 0.126 },
    { cx: 0, cy: 0.078, cz: -0.015, rx: 0.168, rz: 0.138 },
    // Lower back with 3 sculpted protruding cargo pockets on rear (-Z)!
    {
      cx: 0,
      cy: 0.112,
      cz: 0.018,
      rx: 0.169,
      rz: 0.136,
      mod: (a) => {
        const dRear = Math.abs(a - Math.PI);
        if (dRear > 1.08) return 1;
        const envelope = Math.cos((dRear / 1.08) * Math.PI * 0.5);
        const pockets = 0.068 + 0.032 * Math.cos(dRear * 8.2);
        return 1 + envelope * pockets;
      },
    },
    {
      cx: 0,
      cy: 0.16,
      cz: 0.068,
      rx: 0.172,
      rz: 0.135,
      mod: (a) => {
        const dRear = Math.abs(a - Math.PI);
        if (dRear > 1.06) return 1;
        const envelope = Math.cos((dRear / 1.06) * Math.PI * 0.5);
        const pockets = 0.088 + 0.04 * Math.cos(dRear * 8.2);
        return 1 + envelope * pockets;
      },
    },
    {
      cx: 0,
      cy: 0.208,
      cz: 0.12,
      rx: 0.178,
      rz: 0.136,
      mod: (a) => {
        const dRear = Math.abs(a - Math.PI);
        if (dRear > 1.02) return 1;
        const envelope = Math.cos((dRear / 1.02) * Math.PI * 0.5);
        const pockets = 0.065 + 0.028 * Math.cos(dRear * 8.2);
        return 1 + envelope * pockets;
      },
    },
    // Mid-back / ribcage / lats broadening smoothly upward
    {
      cx: 0,
      cy: 0.258,
      cz: 0.178,
      rx: 0.19,
      rz: 0.138,
      mod: (a) => {
        const rear = Math.max(0, -Math.cos(a));
        return 1 - 0.022 * Math.pow(rear, 5);
      },
    },
    {
      cx: 0,
      cy: 0.304,
      cz: 0.24,
      rx: 0.206,
      rz: 0.136,
      mod: (a) => {
        const rear = Math.max(0, -Math.cos(a));
        return 1 + 0.042 * Math.pow(rear, 2) - 0.025 * Math.pow(rear, 6);
      },
    },
    // Broad smoothly-rounded upper shoulders & hunched thoracic arch
    {
      cx: 0,
      cy: 0.34,
      cz: 0.304,
      rx: 0.202,
      rz: 0.128,
      mod: (a) => {
        const rear = Math.max(0, -Math.cos(a));
        return 1 + 0.055 * Math.pow(rear, 2);
      },
    },
    // Trapezius taper smoothly rounding into collar
    { cx: 0, cy: 0.368, cz: 0.36, rx: 0.152, rz: 0.108 },
    { cx: 0, cy: 0.386, cz: 0.398, rx: 0.102, rz: 0.086 },
    // Jersey aero neck collar rim
    { cx: 0, cy: 0.398, cz: 0.422, rx: 0.072, rz: 0.07 },
  ];

  const torsoGeo = buildLoftGeometry(torsoRings, 32, true, true);
  disposables.push(torsoGeo);
  const torsoMesh = new THREE.Mesh(torsoGeo, jerseyMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoLeanPivot.add(torsoMesh);

  // Smoothly blended deltoid shoulder anchors (tucked inside upper back contour so zero bulbous spheres protrude)
  const leftShoulderLocal = new THREE.Vector3(0.178, 0.292, 0.312);
  const rightShoulderLocal = new THREE.Vector3(-0.178, 0.292, 0.312);
  const deltoidGeo = new THREE.SphereGeometry(0.058, 16, 12);
  deltoidGeo.scale(0.88, 1.04, 1.02);
  disposables.push(deltoidGeo);
  const leftDeltoid = new THREE.Mesh(deltoidGeo, sleeveJerseyMat);
  leftDeltoid.position.copy(leftShoulderLocal);
  leftDeltoid.castShadow = true;
  const rightDeltoid = new THREE.Mesh(deltoidGeo, sleeveJerseyMat);
  rightDeltoid.position.copy(rightShoulderLocal);
  rightDeltoid.castShadow = true;
  torsoLeanPivot.add(leftDeltoid, rightDeltoid);

  // --- 3. Sculpted Neck, Head, Hair, Ears, Sunglasses & Multi-Vented White Aero Helmet ---
  const neckGeo = buildLoftGeometry(
    [
      { cx: 0, cy: 0.388, cz: 0.415, rx: 0.062, rz: 0.064 },
      { cx: 0, cy: 0.415, cz: 0.44, rx: 0.054, rz: 0.056 },
      { cx: 0, cy: 0.448, cz: 0.464, rx: 0.052, rz: 0.056 },
    ],
    16,
    false,
    false
  );
  disposables.push(neckGeo);
  const neckMesh = new THREE.Mesh(neckGeo, plainSkinMat);
  neckMesh.castShadow = true;
  torsoLeanPivot.add(neckMesh);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.455, 0.482);
  headGroup.rotation.x = 0.08;
  torsoLeanPivot.add(headGroup);

  // Sculpted cranium, jaw & chin
  const craniumGeo = buildLoftGeometry(
    [
      { cx: 0, cy: -0.072, cz: 0.028, rx: 0.036, rz: 0.044 }, // Chin
      { cx: 0, cy: -0.044, cz: 0.02, rx: 0.066, rz: 0.076 }, // Jawline
      { cx: 0, cy: -0.006, cz: 0.008, rx: 0.084, rz: 0.098 }, // Cheekbones
      { cx: 0, cy: 0.032, cz: 0.002, rx: 0.088, rz: 0.106 }, // Brow / temples
      { cx: 0, cy: 0.074, cz: -0.005, rx: 0.084, rz: 0.102 }, // Upper skull
      { cx: 0, cy: 0.104, cz: -0.008, rx: 0.054, rz: 0.068 }, // Crown
    ],
    22,
    true,
    true
  );
  const craniumMesh = new THREE.Mesh(craniumGeo, plainSkinMat);
  craniumMesh.castShadow = true;

  // Sculpted nose bridge & tip
  const noseGeo = new THREE.ConeGeometry(0.017, 0.042, 8);
  noseGeo.rotateX(Math.PI * 0.42);
  const noseMesh = new THREE.Mesh(noseGeo, plainSkinMat);
  noseMesh.position.set(0, 0.004, 0.106);

  // Sculpted ears peeking cleanly beneath helmet sides
  const earGeo = new THREE.SphereGeometry(0.022, 10, 8);
  earGeo.scale(0.45, 1.15, 0.72);
  const leftEar = new THREE.Mesh(earGeo, plainSkinMat);
  leftEar.position.set(0.086, 0.008, -0.005);
  leftEar.rotation.y = 0.25;
  const rightEar = new THREE.Mesh(earGeo, plainSkinMat);
  rightEar.position.set(-0.086, 0.008, -0.005);
  rightEar.rotation.y = -0.25;

  // Close-cropped dark brown hair at the nape & temples underneath the helmet
  const napeHairGeo = new THREE.SphereGeometry(0.092, 16, 12, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.35, Math.PI * 0.48);
  napeHairGeo.rotateY(Math.PI); // Center over rear nape (-Z)
  const napeHair = new THREE.Mesh(napeHairGeo, hairMat);
  napeHair.position.set(0, 0.012, -0.014);

  // Wraparound Aero Cycling Sunglasses (dark mirrored lens + top brow frame)
  const lensGeo = new THREE.CylinderGeometry(
    0.098,
    0.096,
    0.044,
    18,
    1,
    true,
    -Math.PI * 0.35,
    Math.PI * 0.7
  );
  const lensMesh = new THREE.Mesh(lensGeo, sunglassesLensMat);
  lensMesh.position.set(0, 0.02, 0.018);
  const frameRimGeo = new THREE.TorusGeometry(0.098, 0.0055, 6, 18, Math.PI * 0.72);
  frameRimGeo.rotateX(Math.PI / 2);
  frameRimGeo.rotateY(-Math.PI * 0.86);
  const frameRim = new THREE.Mesh(frameRimGeo, helmetEpsMat);
  frameRim.position.set(0, 0.042, 0.018);

  // Inner dark charcoal EPS helmet liner
  const epsInnerGeo = new THREE.SphereGeometry(0.102, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  epsInnerGeo.scale(1.04, 0.94, 1.24);
  const epsInner = new THREE.Mesh(epsInnerGeo, helmetEpsMat);
  epsInner.position.set(0, 0.028, -0.012);

  // Outer sculpted glossy white multi-vented aero helmet shell
  const helmetRings: LoftRing[] = [
    {
      cx: 0,
      cy: 0.012,
      cz: -0.018,
      rx: 0.106,
      rz: 0.132,
      mod: (a) => 1 + 0.03 * Math.cos(a), // Sleek forward aero brow
    },
    {
      cx: 0,
      cy: 0.042,
      cz: -0.022,
      rx: 0.114,
      rz: 0.145,
      mod: (a) => {
        const rear = Math.max(0, -Math.cos(a));
        return 1 + 0.055 * Math.pow(rear, 2); // Swept aero rear tail
      },
    },
    {
      cx: 0,
      cy: 0.078,
      cz: -0.018,
      rx: 0.108,
      rz: 0.14,
      mod: (a) => 1 - 0.02 * Math.abs(Math.sin(a * 3)), // Subtle aero rib faceting
    },
    {
      cx: 0,
      cy: 0.112,
      cz: -0.012,
      rx: 0.088,
      rz: 0.118,
      mod: (a) => 1 - 0.022 * Math.abs(Math.sin(a * 2)),
    },
    { cx: 0, cy: 0.134, cz: -0.008, rx: 0.052, rz: 0.072 },
    { cx: 0, cy: 0.142, cz: -0.006, rx: 0.012, rz: 0.018 },
  ];
  const helmetOuterGeo = buildLoftGeometry(helmetRings, 32, false, true);
  const helmetOuter = new THREE.Mesh(helmetOuterGeo, helmetOuterMat);
  helmetOuter.castShadow = true;
  helmetOuter.receiveShadow = true;

  // Rear black occipital retention cradle & central fit dial with subtle orange chevron
  const cradleGeo = new THREE.TorusGeometry(0.068, 0.0075, 8, 16, Math.PI * 0.85);
  cradleGeo.rotateX(Math.PI * 0.42);
  cradleGeo.rotateZ(Math.PI * 0.075);
  const cradle = new THREE.Mesh(cradleGeo, helmetEpsMat);
  cradle.position.set(0, -0.006, -0.058);

  const dialGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.014, 14);
  dialGeo.rotateX(Math.PI / 2);
  const dialMesh = new THREE.Mesh(dialGeo, helmetEpsMat);
  dialMesh.position.set(0, -0.018, -0.102);

  const dialAccentGeo = new THREE.ConeGeometry(0.007, 0.009, 3);
  dialAccentGeo.rotateX(-Math.PI / 2);
  const dialAccent = new THREE.Mesh(dialAccentGeo, orangeAccentMat);
  dialAccent.position.set(0, -0.018, -0.11);

  // Black Y-harness helmet chin straps descending around the ears to under the chin
  const strapGeo = new THREE.BoxGeometry(0.007, 0.095, 0.014);
  const leftStrap = new THREE.Mesh(strapGeo, helmetEpsMat);
  leftStrap.position.set(0.076, -0.022, 0.016);
  leftStrap.rotation.z = 0.24;
  leftStrap.rotation.x = 0.28;
  const rightStrap = new THREE.Mesh(strapGeo, helmetEpsMat);
  rightStrap.position.set(-0.076, -0.022, 0.016);
  rightStrap.rotation.z = -0.24;
  rightStrap.rotation.x = 0.28;

  headGroup.add(
    craniumMesh,
    noseMesh,
    leftEar,
    rightEar,
    napeHair,
    lensMesh,
    frameRim,
    epsInner,
    helmetOuter,
    cradle,
    dialMesh,
    dialAccent,
    leftStrap,
    rightStrap
  );

  disposables.push(
    craniumGeo,
    noseGeo,
    earGeo,
    napeHairGeo,
    lensGeo,
    frameRimGeo,
    epsInnerGeo,
    helmetOuterGeo,
    cradleGeo,
    dialGeo,
    dialAccentGeo,
    strapGeo
  );

  // --- 4. Sculpted Muscular Short-Sleeve Arms & Dark Cycling Gloves ---
  // Upper arm sleeve loft (t = -0.52 .. +0.02 -> covers shoulder to mid-bicep with raised cuff)
  const upperSleeveGeo = buildLimbLoftGeometry(
    [
      { t: -0.52, rx: 0.056, rz: 0.058 },
      { t: -0.35, rx: 0.054, rz: 0.058 },
      { t: -0.14, rx: 0.049, rz: 0.053 },
      { t: 0.02, rx: 0.046, rz: 0.049 },
      { t: 0.045, rx: 0.047, rz: 0.05 }, // Crisp stitched sleeve cuff hem
    ],
    18,
    true,
    true
  );

  // Bare muscular lower half of upper arm (t = -0.02 .. +0.52 -> defined bicep/tricep & elbow)
  const upperArmSkinGeo = buildLimbLoftGeometry(
    [
      { t: -0.02, rx: 0.044, rz: 0.047 },
      {
        t: 0.14,
        rx: 0.045,
        rz: 0.05,
        mod: (a) => 1 + 0.06 * Math.max(0, -Math.cos(a)), // Tricep horseshoe fullness posteriorly (+Z)
      },
      {
        t: 0.34,
        rx: 0.04,
        rz: 0.045,
        mod: (a) => 1 + 0.04 * Math.max(0, -Math.cos(a)),
      },
      { t: 0.5, rx: 0.036, rz: 0.041 },
    ],
    18,
    true,
    true
  );

  const elbowGeo = new THREE.SphereGeometry(0.038, 12, 10);
  elbowGeo.scale(0.92, 1.0, 1.12);

  // Sculpted muscular forearm (t = -0.50 .. +0.50 -> thick brachioradialis tapering to sinewy wrist)
  const forearmGeo = buildLimbLoftGeometry(
    [
      { t: -0.5, rx: 0.036, rz: 0.04 },
      { t: -0.3, rx: 0.041, rz: 0.044 }, // Upper forearm muscle belly
      { t: -0.04, rx: 0.036, rz: 0.038 },
      { t: 0.25, rx: 0.029, rz: 0.031 },
      { t: 0.48, rx: 0.025, rz: 0.027 }, // Wrist
    ],
    18,
    true,
    true
  );

  // Sculpted dark cycling glove wrapping brake hood
  const glovePalmGeo = new THREE.BoxGeometry(0.052, 0.048, 0.088);
  const gloveCuffGeo = new THREE.CylinderGeometry(0.029, 0.028, 0.038, 12);
  gloveCuffGeo.rotateX(Math.PI / 2);
  const gloveFingerGeo = new THREE.CapsuleGeometry(0.017, 0.036, 6, 8);
  gloveFingerGeo.rotateZ(Math.PI / 2);

  disposables.push(
    upperSleeveGeo,
    upperArmSkinGeo,
    elbowGeo,
    forearmGeo,
    glovePalmGeo,
    gloveCuffGeo,
    gloveFingerGeo
  );

  interface ProArmRig {
    side: number;
    upperGroup: THREE.Group;
    elbowMesh: THREE.Mesh;
    forearmMesh: THREE.Mesh;
    gloveGroup: THREE.Group;
  }
  const armRigs: ProArmRig[] = [];

  for (const side of [1, -1]) {
    const upperGroup = new THREE.Group();
    const sleeveMesh = new THREE.Mesh(upperSleeveGeo, sleeveJerseyMat);
    sleeveMesh.castShadow = true;
    const armSkinMesh = new THREE.Mesh(upperArmSkinGeo, armSkinMat);
    armSkinMesh.castShadow = true;
    upperGroup.add(sleeveMesh, armSkinMesh);

    const elbowMesh = new THREE.Mesh(elbowGeo, plainSkinMat);
    elbowMesh.castShadow = true;

    const forearmMesh = new THREE.Mesh(forearmGeo, armSkinMat);
    forearmMesh.castShadow = true;

    const gloveGroup = new THREE.Group();
    const palm = new THREE.Mesh(glovePalmGeo, gloveMat);
    palm.position.set(0, 0.004, 0.006);
    palm.castShadow = true;
    const cuff = new THREE.Mesh(gloveCuffGeo, gloveMat);
    cuff.position.set(0, -0.004, -0.042);
    const fingers = new THREE.Mesh(gloveFingerGeo, gloveMat);
    fingers.position.set(-side * 0.01, -0.012, 0.034);
    gloveGroup.add(palm, cuff, fingers);

    group.add(upperGroup, elbowMesh, forearmMesh, gloveGroup);
    armRigs.push({ side, upperGroup, elbowMesh, forearmMesh, gloveGroup });
  }

  // --- 5. Sculpted Muscular 2-Bone IK Pedaling Legs ---
  // Upper thigh bib shorts (t = -0.56 .. +0.20) seamlessly bridging pelvis to mid-lower thigh
  const thighShortGeo = buildLimbLoftGeometry(
    [
      { t: -0.56, rx: 0.094, rz: 0.104 }, // Deep inside glute/hip socket (zero gaps!)
      { t: -0.34, rx: 0.088, rz: 0.098 },
      { t: -0.08, rx: 0.078, rz: 0.086 },
      { t: 0.18, rx: 0.066, rz: 0.072 },
      { t: 0.21, rx: 0.067, rz: 0.073 }, // Compression leg gripper band
    ],
    22,
    true,
    true
  );

  // Lower bare muscular thigh (t = +0.16 .. +0.52 -> defined quad teardrop & hamstring)
  const thighSkinGeo = buildLimbLoftGeometry(
    [
      { t: 0.16, rx: 0.064, rz: 0.07 },
      {
        t: 0.34,
        rx: 0.059,
        rz: 0.064,
        mod: (a) => 1 + 0.05 * Math.max(0, Math.cos(a)), // Quad fullness anteriorly (-Z)
      },
      { t: 0.5, rx: 0.049, rz: 0.053 },
    ],
    20,
    true,
    true
  );

  const kneeGeo = new THREE.SphereGeometry(0.051, 14, 10);
  kneeGeo.scale(0.95, 1.0, 1.06);

  // Signature Sculpted Twin-Headed Gastrocnemius Calf (t = -0.50 .. +0.16)
  // Remember: in buildLimbLoftGeometry, +Z is POSTERIOR (a = PI, -cos(a) = +1)!
  const calfGeo = buildLimbLoftGeometry(
    [
      { t: -0.5, rx: 0.048, rz: 0.051 }, // Knee
      { t: -0.38, rx: 0.05, rz: 0.055 }, // Upper calf taper
      {
        t: -0.22,
        rx: 0.062,
        rz: 0.066,
        cz: 0.012,
        mod: (a) => {
          const post = Math.max(0, -Math.cos(a));
          // Pronounced twin medial & lateral gastrocnemius heads + subtle center furrow
          const twinHeads = 0.11 * Math.pow(post, 1.4) * Math.sin(a * 2) ** 2;
          const notch = -0.05 * Math.pow(post, 6);
          return 1 + twinHeads + notch;
        },
      },
      {
        t: -0.06,
        rx: 0.059,
        rz: 0.062,
        cz: 0.01,
        mod: (a) => {
          const post = Math.max(0, -Math.cos(a));
          const twinHeads = 0.1 * Math.pow(post, 1.5) * Math.sin(a * 2) ** 2;
          const notch = -0.06 * Math.pow(post, 5);
          return 1 + twinHeads + notch;
        },
      },
      {
        t: 0.08,
        rx: 0.044,
        rz: 0.048,
        cz: 0.004,
        mod: (a) => 1 + 0.04 * Math.pow(Math.max(0, -Math.cos(a)), 4), // Achilles ridge
      },
      { t: 0.18, rx: 0.036, rz: 0.041 },
    ],
    24,
    true,
    true
  );

  // High Crisp White Cycling Sock with Orange Cuff Stripe (t = +0.12 .. +0.52)
  const sockGeo = buildLimbLoftGeometry(
    [
      { t: 0.12, rx: 0.042, rz: 0.046, cz: 0.002 }, // Crisp raised cuff above Achilles
      { t: 0.15, rx: 0.041, rz: 0.045, cz: 0.002 },
      { t: 0.28, rx: 0.036, rz: 0.041, cz: 0.001 }, // Mid sock / Achilles tendon
      { t: 0.42, rx: 0.034, rz: 0.039 }, // Ankle
      { t: 0.52, rx: 0.036, rz: 0.042 }, // Tucked neatly into shoe collar
    ],
    20,
    true,
    true
  );

  // Sleek White & Black Carbon Road Cycling Shoe (oriented along +Z forward)
  const shoeUpperGeo = buildLoftGeometry(
    [
      { cx: 0, cy: 0.004, cz: 0.012, rx: 0.044, rz: 0.106 },
      { cx: 0, cy: 0.022, cz: 0.014, rx: 0.045, rz: 0.108 },
      { cx: 0, cy: 0.044, cz: 0.002, rx: 0.042, rz: 0.095 },
      { cx: 0, cy: 0.064, cz: -0.022, rx: 0.038, rz: 0.068 },
      { cx: 0, cy: 0.076, cz: -0.044, rx: 0.035, rz: 0.046 },
    ],
    22,
    true,
    true
  );

  // Contoured black carbon outsole + rear heel cup + cleat platform
  const shoeSoleGeo = buildLoftGeometry(
    [
      { cx: 0, cy: -0.008, cz: 0.012, rx: 0.042, rz: 0.102 },
      { cx: 0, cy: 0.006, cz: 0.012, rx: 0.045, rz: 0.107 },
      {
        cx: 0,
        cy: 0.026,
        cz: -0.056,
        rx: 0.044,
        rz: 0.044, // Raised black heel cup hugging back of white shoe
      },
    ],
    20,
    true,
    true
  );
  const cleatGeo = new THREE.BoxGeometry(0.056, 0.014, 0.062);
  const boaDialGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.008, 10);
  boaDialGeo.rotateZ(Math.PI / 2);

  disposables.push(
    thighShortGeo,
    thighSkinGeo,
    kneeGeo,
    calfGeo,
    sockGeo,
    shoeUpperGeo,
    shoeSoleGeo,
    cleatGeo,
    boaDialGeo
  );

  interface ProLegRig {
    side: number;
    thighGroup: THREE.Group;
    kneeMesh: THREE.Mesh;
    shinGroup: THREE.Group;
    shoeGroup: THREE.Group;
  }
  const legRigs: ProLegRig[] = [];

  for (const side of [1, -1]) {
    const thighGroup = new THREE.Group();
    const thighShort = new THREE.Mesh(thighShortGeo, bibLegMat);
    thighShort.castShadow = true;
    thighShort.receiveShadow = true;
    const thighSkin = new THREE.Mesh(thighSkinGeo, calfSkinMat);
    thighSkin.castShadow = true;
    thighSkin.receiveShadow = true;
    thighGroup.add(thighShort, thighSkin);

    const kneeMesh = new THREE.Mesh(kneeGeo, plainSkinMat);
    kneeMesh.castShadow = true;

    const shinGroup = new THREE.Group();
    const calfMesh = new THREE.Mesh(calfGeo, calfSkinMat);
    calfMesh.castShadow = true;
    calfMesh.receiveShadow = true;
    const sockMesh = new THREE.Mesh(sockGeo, sockMat);
    sockMesh.castShadow = true;
    sockMesh.receiveShadow = true;
    shinGroup.add(calfMesh, sockMesh);

    const shoeGroup = new THREE.Group();
    const shoeUpper = new THREE.Mesh(shoeUpperGeo, shoeUpperMat);
    shoeUpper.castShadow = true;
    shoeUpper.receiveShadow = true;
    const shoeSole = new THREE.Mesh(shoeSoleGeo, shoeCarbonMat);
    shoeSole.castShadow = true;
    const cleat = new THREE.Mesh(cleatGeo, shoeCarbonMat);
    cleat.position.set(0, -0.012, 0.01);
    const boa1 = new THREE.Mesh(boaDialGeo, shoeCarbonMat);
    boa1.position.set(side * 0.042, 0.046, 0.008);
    const boa2 = new THREE.Mesh(boaDialGeo, shoeCarbonMat);
    boa2.position.set(side * 0.041, 0.038, 0.042);
    shoeGroup.add(shoeUpper, shoeSole, cleat, boa1, boa2);

    group.add(thighGroup, kneeMesh, shinGroup, shoeGroup);
    legRigs.push({ side, thighGroup, kneeMesh, shinGroup, shoeGroup });
  }

  // Zero-GC scratch vectors
  const _hip = new THREE.Vector3();
  const _knee = new THREE.Vector3();
  const _ankle = new THREE.Vector3();
  const _shoulderPos = new THREE.Vector3();
  const _handPos = new THREE.Vector3();
  const _elbowPos = new THREE.Vector3();

  function updatePose(input: ProRiderPoseInput) {
    const {
      crankAngle,
      steerAngle,
      currentTorsoLean,
      totalTorsoRoll,
      crankRadius,
      thighLen,
      shinLen,
    } = input;

    // 1. Torso cornering lean, subtle counter-balance & head look-into-turn
    torsoLeanPivot.rotation.z = totalTorsoRoll;
    torsoLeanPivot.rotation.y = -currentTorsoLean * 0.22;
    torsoLeanPivot.position.set(
      torsoPivotOrigin.x - currentTorsoLean * 0.13,
      torsoPivotOrigin.y - Math.abs(currentTorsoLean) * 0.03,
      torsoPivotOrigin.z
    );
    headGroup.rotation.y = -currentTorsoLean * 0.45;
    headGroup.rotation.z = -totalTorsoRoll * 0.46;
    torsoLeanPivot.updateMatrix();

    // 2. Solve 2-Bone IK for muscular legs with deterministic sagittal basis
    for (let i = 0; i < legRigs.length; i++) {
      const leg = legRigs[i];
      const a = crankAngle + (leg.side === 1 ? 0 : Math.PI);
      const footX = leg.side * 0.118;
      const footY = ptBB.y + Math.cos(a) * crankRadius + 0.032;
      const footZ = ptBB.z + Math.sin(a) * crankRadius;

      _hip.set(leg.side * 0.108, 1.015, -0.255);
      _ankle.set(footX, footY, footZ);

      const dz = footZ - _hip.z;
      const dy = footY - _hip.y;
      const maxReach = thighLen + shinLen - 0.008;
      const dist = Math.max(0.16, Math.min(maxReach, Math.hypot(dz, dy)));
      const cosAlpha = THREE.MathUtils.clamp(
        (thighLen * thighLen + dist * dist - shinLen * shinLen) / (2 * thighLen * dist),
        -1,
        1
      );
      const alpha = Math.acos(cosAlpha);
      const baseAng = Math.atan2(dy, dz);
      const kneeAng = baseAng + alpha;
      _knee.set(
        leg.side * 0.122,
        _hip.y + Math.sin(kneeAng) * thighLen,
        _hip.z + Math.cos(kneeAng) * thighLen
      );

      orientAnatomicalLimb(leg.thighGroup, _hip, _knee, 'sagittal');
      leg.kneeMesh.position.copy(_knee);
      orientAnatomicalLimb(leg.shinGroup, _knee, _ankle, 'sagittal');

      leg.shoeGroup.position.set(footX, footY - 0.02, footZ - 0.005);
      leg.shoeGroup.rotation.x = 0.12 - Math.cos(a) * 0.14;
    }

    // 3. Connect leaning shoulders -> sculpted triceps/elbows -> forearms -> gloved hands on steered hoods
    const cosS = Math.cos(steerAngle);
    const sinS = Math.sin(steerAngle);
    for (let i = 0; i < armRigs.length; i++) {
      const arm = armRigs[i];
      const localShoulder = arm.side === 1 ? leftShoulderLocal : rightShoulderLocal;
      _shoulderPos.copy(localShoulder).applyMatrix4(torsoLeanPivot.matrix);

      const lx = arm.side * 0.215;
      const lz = 0.185;
      const worldHandX = lx * cosS + lz * sinS;
      const worldHandZ = 0.39 - lx * sinS + lz * cosS;
      _handPos.set(worldHandX, 0.945, worldHandZ);

      // Athletic slightly bent aero elbows
      _elbowPos.set(
        (_shoulderPos.x + _handPos.x) * 0.52 + arm.side * 0.036,
        (_shoulderPos.y + _handPos.y) * 0.5 - 0.088,
        (_shoulderPos.z + _handPos.z) * 0.5 - 0.042
      );

      orientAnatomicalLimb(arm.upperGroup, _shoulderPos, _elbowPos, 'sagittal');
      arm.elbowMesh.position.copy(_elbowPos);
      orientAnatomicalLimb(arm.forearmMesh, _elbowPos, _handPos, 'forearm');
      arm.gloveGroup.position.copy(_handPos);
      arm.gloveGroup.rotation.set(0.18, steerAngle, 0);
    }
  }

  return {
    group,
    setVisible: (visible: boolean) => {
      group.visible = visible;
    },
    updatePose,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
