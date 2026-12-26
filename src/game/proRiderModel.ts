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
  geo.computeTangents();
  sanitizeGeometryTangents(geo);
  return geo;
}

/**
 * Ensures every vertex tangent is a finite unit vector orthogonal to its vertex normal.
 * Capped loft poles share constant-V UV triangles whose UV determinant is zero, causing
 * Three.js computeTangents() to emit (0, 0, 0, 1). On hardware GPUs, normalize(vec3(0.0))
 * in the vertex shader evaluates to NaN and poisons HalfFloat post-processing passes!
 */
function sanitizeGeometryTangents(geo: THREE.BufferGeometry): void {
  const tangentAttr = geo.attributes.tangent as THREE.BufferAttribute | undefined;
  const normalAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;
  if (!tangentAttr || !normalAttr) return;

  const tArr = tangentAttr.array as Float32Array;
  const nArr = normalAttr.array as Float32Array;
  const count = tangentAttr.count;

  for (let i = 0; i < count; i++) {
    const ti = i * 4;
    const ni = i * 3;
    let tx = tArr[ti];
    let ty = tArr[ti + 1];
    let tz = tArr[ti + 2];
    const tw = tArr[ti + 3];

    const lenSq = tx * tx + ty * ty + tz * tz;
    if (!Number.isFinite(lenSq) || lenSq < 1e-6) {
      let nx = nArr[ni];
      let ny = nArr[ni + 1];
      let nz = nArr[ni + 2];
      const nLenSq = nx * nx + ny * ny + nz * nz;
      if (!Number.isFinite(nLenSq) || nLenSq < 1e-6) {
        nx = 0;
        ny = 1;
        nz = 0;
      } else {
        const invN = 1 / Math.sqrt(nLenSq);
        nx *= invN;
        ny *= invN;
        nz *= invN;
      }
      // Pick reference axis not parallel to normal and take cross(ref, normal)
      const rx = Math.abs(ny) < 0.9 ? 0 : 1;
      const ry = Math.abs(ny) < 0.9 ? 1 : 0;
      const rz = 0;
      tx = ry * nz - rz * ny;
      ty = rz * nx - rx * nz;
      tz = rx * ny - ry * nx;
      const fallbackLen = Math.hypot(tx, ty, tz);
      if (fallbackLen > 1e-6) {
        tx /= fallbackLen;
        ty /= fallbackLen;
        tz /= fallbackLen;
      } else {
        tx = 1;
        ty = 0;
        tz = 0;
      }
      tArr[ti] = tx;
      tArr[ti + 1] = ty;
      tArr[ti + 2] = tz;
      tArr[ti + 3] = 1;
    } else if (!Number.isFinite(tw) || Math.abs(tw) < 0.5) {
      tArr[ti + 3] = 1;
    }
  }
  tangentAttr.needsUpdate = true;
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
  geo.computeTangents();
  sanitizeGeometryTangents(geo);
  return geo;
}

// --- Tangent-Space Normal Map Synthesis from Height Canvases (3x3 Sobel) ---

function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  wrapX = true,
  blurPasses = 1
): THREE.CanvasTexture {
  // Cap normal-map resolution to 512px for crisp relief with instant <20ms startup on all devices
  const maxDim = 512;
  let w = heightCanvas.width;
  let h = heightCanvas.height;
  let workCanvas = heightCanvas;
  if (w > maxDim || h > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.max(64, Math.round(w * scale));
    h = Math.max(64, Math.round(h * scale));
    workCanvas = document.createElement('canvas');
    workCanvas.width = w;
    workCanvas.height = h;
    const wCtx = workCanvas.getContext('2d')!;
    wCtx.drawImage(heightCanvas, 0, 0, w, h);
  }

  const src = workCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const count = w * h;
  let heightBuf = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    heightBuf[i] = src[i * 4] / 255;
  }

  // Fast separable 3-tap box blur for smooth organic bevels & fabric folds (zero CPU Canvas filter stalls)
  if (blurPasses > 0) {
    const tmp = new Float32Array(count);
    for (let pass = 0; pass < blurPasses; pass++) {
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const xm = x > 0 ? x - 1 : wrapX ? w - 1 : 0;
          const xp = x < w - 1 ? x + 1 : wrapX ? 0 : w - 1;
          tmp[row + x] = (heightBuf[row + xm] + heightBuf[row + x] * 2 + heightBuf[row + xp]) * 0.25;
        }
      }
      for (let y = 0; y < h; y++) {
        const ym = y > 0 ? y - 1 : 0;
        const yp = y < h - 1 ? y + 1 : h - 1;
        const row = y * w;
        const rowM = ym * w;
        const rowP = yp * w;
        for (let x = 0; x < w; x++) {
          heightBuf[row + x] = (tmp[rowM + x] + tmp[row + x] * 2 + tmp[rowP + x]) * 0.25;
        }
      }
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    const rowM = ym * w;
    const row = y * w;
    const rowP = yp * w;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : wrapX ? w - 1 : 0;
      const xp = x < w - 1 ? x + 1 : wrapX ? 0 : w - 1;

      const tl = heightBuf[rowM + xm];
      const t = heightBuf[rowM + x];
      const tr = heightBuf[rowM + xp];
      const l = heightBuf[row + xm];
      const r = heightBuf[row + xp];
      const bl = heightBuf[rowP + xm];
      const b = heightBuf[rowP + x];
      const br = heightBuf[rowP + xp];

      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);

      // Three.js flipY = true: +U = +x, +V = -y -> N = normalize(-dH/dx, +dH/dy, 1)
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (row + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  // Linear data texture (NoColorSpace) for tangent-space normal mapping
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

// --- Procedural Canvas Textures for the Pro Detailed Cyclist ---

function createJerseyTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 1024;
  const h = 1024;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  // Base vibrant aero cycling orange with subtle vertical athletic shading
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#f7631a');
  baseGrad.addColorStop(0.35, '#f35b14');
  baseGrad.addColorStop(0.75, '#ea5210');
  baseGrad.addColorStop(1.0, '#dc480c');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);

  // Subtle Lycra fabric micro-weave
  ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
  hCtx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 2);
    hCtx.fillRect(0, y, w, 2);
  }

  // Sculpted thoracic shoulder-blade & lat fabric tension folds (matching reference normal map)
  const drawSoftFold = (
    x1: number,
    y1: number,
    cx: number,
    cy: number,
    x2: number,
    y2: number,
    width: number,
    lift: boolean,
    alpha: number
  ) => {
    hCtx.save();
    hCtx.lineCap = 'round';
    hCtx.strokeStyle = lift ? `rgba(225,225,225,${alpha * 0.55})` : `rgba(45,45,45,${alpha * 0.55})`;
    hCtx.lineWidth = width * 1.45;
    hCtx.beginPath();
    hCtx.moveTo(x1, y1);
    hCtx.quadraticCurveTo(cx, cy, x2, y2);
    hCtx.stroke();
    hCtx.strokeStyle = lift ? `rgba(235,235,235,${alpha * 0.7})` : `rgba(38,38,38,${alpha * 0.7})`;
    hCtx.lineWidth = width * 0.75;
    hCtx.stroke();
    hCtx.restore();

    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = lift
      ? `rgba(255, 178, 112, ${alpha * 0.22})`
      : `rgba(128, 30, 2, ${alpha * 0.22})`;
    ctx.lineWidth = width * 0.85;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();
    ctx.restore();
  };

  // Subtle thoracic spine valley down center back (u = 0.5 -> x = 512)
  const spineGrad = ctx.createLinearGradient(w * 0.43, 0, w * 0.57, 0);
  spineGrad.addColorStop(0, 'rgba(0,0,0,0)');
  spineGrad.addColorStop(0.5, 'rgba(120,28,0,0.14)');
  spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(w * 0.43, h * 0.08, w * 0.14, h * 0.48);

  const spineH = hCtx.createLinearGradient(w * 0.43, 0, w * 0.57, 0);
  spineH.addColorStop(0, 'rgba(128,128,128,0)');
  spineH.addColorStop(0.5, 'rgba(72,72,72,0.55)');
  spineH.addColorStop(1, 'rgba(128,128,128,0)');
  hCtx.fillStyle = spineH;
  hCtx.fillRect(w * 0.43, h * 0.08, w * 0.14, h * 0.48);

  // Diagonal tension creases radiating from armpit/scapula across back
  for (const side of [-1, 1]) {
    const sx = w * (0.5 + side * 0.21);
    const mx = w * (0.5 + side * 0.12);
    const ex = w * (0.5 + side * 0.03);
    drawSoftFold(sx, h * 0.28, mx, h * 0.34, ex, h * 0.40, 24, false, 0.42);
    drawSoftFold(sx, h * 0.31, mx, h * 0.37, ex, h * 0.43, 20, true, 0.36);
    drawSoftFold(sx * 1.0, h * 0.44, mx, h * 0.48, ex, h * 0.51, 20, false, 0.35);
    drawSoftFold(w * (0.5 + side * 0.23), h * 0.35, w * (0.5 + side * 0.17), h * 0.44, w * (0.5 + side * 0.13), h * 0.54, 16, true, 0.34);
  }

  // Raglan shoulder & side panel stitched seams
  ctx.strokeStyle = 'rgba(130, 34, 4, 0.42)';
  ctx.lineWidth = 4;
  hCtx.strokeStyle = '#383838';
  hCtx.lineWidth = 7;

  const drawSeam = (c: CanvasRenderingContext2D, pts: Array<[number, number]>) => {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.stroke();
  };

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
  drawSeam(hCtx, leftRaglan);
  drawSeam(hCtx, rightRaglan);

  // Horizontal upper back yoke seam
  const yoke: Array<[number, number]> = [
    [w * 0.31, h * 0.195],
    [w * 0.5, h * 0.175],
    [w * 0.69, h * 0.195],
  ];
  drawSeam(ctx, yoke);
  drawSeam(hCtx, yoke);

  // Front full-length zipper line along u = 0 / 1 edges
  ctx.fillStyle = 'rgba(70, 22, 6, 0.55)';
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w - 6, 0, 6, h);

  // Collar folded rib trim at top (y = 0..48)
  ctx.fillStyle = '#e04e0f';
  ctx.fillRect(0, 0, w, 46);
  ctx.strokeStyle = 'rgba(110, 26, 4, 0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 48);
  ctx.lineTo(w, 48);
  ctx.stroke();

  hCtx.fillStyle = '#9c9c9c';
  hCtx.fillRect(0, 0, w, 44);
  hCtx.strokeStyle = '#303030';
  hCtx.lineWidth = 7;
  hCtx.beginPath();
  hCtx.moveTo(0, 48);
  hCtx.lineTo(w, 48);
  hCtx.stroke();

  // --- 3 Rear Lower-Back Cargo Pockets (y = 560..910, x = 0.31..0.69) ---
  const pTop = h * 0.555;
  const pBot = h * 0.892;
  const pLeft = w * 0.315;
  const pRight = w * 0.685;
  const pW = pRight - pLeft;
  const div1 = pLeft + pW * 0.32;
  const div2 = pLeft + pW * 0.68;

  // Softly domed height volume for each of the 3 pockets (center pocket slightly prouder like reference)
  const pocketZones: Array<[number, number, number]> = [
    [pLeft, div1, 0.72],
    [div1, div2, 0.92],
    [div2, pRight, 0.72],
  ];
  for (const [x0, x1, peak] of pocketZones) {
    const cx = (x0 + x1) * 0.5;
    const rx = (x1 - x0) * 0.5;
    const hGrad = hCtx.createLinearGradient(x0, 0, x1, 0);
    hGrad.addColorStop(0.0, 'rgba(65,65,65,0.85)');
    hGrad.addColorStop(0.16, `rgba(${Math.round(165 + peak * 55)},${Math.round(165 + peak * 55)},${Math.round(165 + peak * 55)},0.92)`);
    hGrad.addColorStop(0.5, `rgba(${Math.round(180 + peak * 62)},${Math.round(180 + peak * 62)},${Math.round(180 + peak * 62)},0.98)`);
    hGrad.addColorStop(0.84, `rgba(${Math.round(165 + peak * 55)},${Math.round(165 + peak * 55)},${Math.round(165 + peak * 55)},0.92)`);
    hGrad.addColorStop(1.0, 'rgba(65,65,65,0.85)');
    hCtx.fillStyle = hGrad;
    hCtx.fillRect(x0 + 2, pTop + 6, x1 - x0 - 4, pBot - pTop - 8);

    // Subtle fabric crease folds inside side pockets
    if (cx !== w * 0.5) {
      drawSoftFold(cx - rx * 0.35, pTop + 34, cx, pTop + 145, cx + rx * 0.2, pBot - 22, 14, false, 0.35);
    }
  }

  // Pocket shadow under top opening & bottom fold
  const pocketShadow = ctx.createLinearGradient(0, pTop - 12, 0, pTop + 28);
  pocketShadow.addColorStop(0, 'rgba(95, 22, 0, 0.4)');
  pocketShadow.addColorStop(0.5, 'rgba(255, 152, 82, 0.24)');
  pocketShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = pocketShadow;
  ctx.fillRect(pLeft, pTop - 12, pW, 40);

  // Subtle pocket bulge shading
  const bulgeGrad = ctx.createLinearGradient(0, pTop + 14, 0, pBot);
  bulgeGrad.addColorStop(0, 'rgba(255, 170, 102, 0.22)');
  bulgeGrad.addColorStop(0.65, 'rgba(244, 91, 20, 0.05)');
  bulgeGrad.addColorStop(1, 'rgba(95, 22, 0, 0.44)');
  ctx.fillStyle = bulgeGrad;
  ctx.fillRect(pLeft, pTop + 14, pW, pBot - pTop - 14);

  // Crisp top elastic pocket hem lip (recessed groove above, proud ridge below)
  ctx.strokeStyle = 'rgba(116, 26, 4, 0.72)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(pLeft, pTop + 8);
  ctx.quadraticCurveTo(w * 0.5, pTop - 6, pRight, pTop + 8);
  ctx.stroke();

  hCtx.strokeStyle = '#202020';
  hCtx.lineWidth = 10;
  hCtx.beginPath();
  hCtx.moveTo(pLeft, pTop + 4);
  hCtx.quadraticCurveTo(w * 0.5, pTop - 10, pRight, pTop + 4);
  hCtx.stroke();

  hCtx.strokeStyle = '#ececec';
  hCtx.lineWidth = 9;
  hCtx.beginPath();
  hCtx.moveTo(pLeft, pTop + 14);
  hCtx.quadraticCurveTo(w * 0.5, pTop, pRight, pTop + 14);
  hCtx.stroke();

  // Sharp vertical pocket divider pleats
  for (const dx of [pLeft, div1, div2, pRight]) {
    ctx.strokeStyle = 'rgba(108, 24, 2, 0.68)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(dx, pTop + 4);
    ctx.lineTo(dx, pBot + 6);
    ctx.stroke();

    hCtx.strokeStyle = '#1e1e1e';
    hCtx.lineWidth = 11;
    hCtx.beginPath();
    hCtx.moveTo(dx, pTop + 4);
    hCtx.lineTo(dx, pBot + 6);
    hCtx.stroke();
  }

  // Bottom horizontal pocket tuck + sculpted ruffled elastic waist gripper band
  ctx.strokeStyle = 'rgba(92, 20, 2, 0.74)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(pLeft, pBot);
  ctx.lineTo(pRight, pBot);
  ctx.stroke();

  hCtx.strokeStyle = '#1d1d1d';
  hCtx.lineWidth = 12;
  hCtx.beginPath();
  hCtx.moveTo(0, h * 0.902);
  hCtx.lineTo(w, h * 0.902);
  hCtx.stroke();

  ctx.fillStyle = '#cf430b';
  ctx.fillRect(0, h * 0.912, w, h * 0.088);
  hCtx.fillStyle = '#b6b6b6';
  hCtx.fillRect(0, h * 0.914, w, h * 0.072);

  // Ruffled vertical elastic gathers along the waist band (matching Image 1 normal map!)
  for (let x = w * 0.24; x <= w * 0.76; x += 22) {
    ctx.strokeStyle = 'rgba(110, 26, 4, 0.34)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, h * 0.912);
    ctx.lineTo(x + 3, h * 0.988);
    ctx.stroke();

    hCtx.strokeStyle = '#484848';
    hCtx.lineWidth = 6;
    hCtx.beginPath();
    hCtx.moveTo(x, h * 0.914);
    hCtx.lineTo(x + 3, h * 0.986);
    hCtx.stroke();
  }

  // --- Embossed Reflective Triangles (Upper Inverted ▽ & Lower Center Pocket △) ---
  const drawReflectiveTriangle = (
    cx: number,
    cy: number,
    halfW: number,
    triH: number,
    inverted: boolean,
    fill: string,
    innerTint: string
  ) => {
    const traceTri = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      if (inverted) {
        c.moveTo(cx - halfW, cy - triH * 0.5);
        c.lineTo(cx + halfW, cy - triH * 0.5);
        c.lineTo(cx, cy + triH * 0.5);
      } else {
        c.moveTo(cx, cy - triH * 0.5);
        c.lineTo(cx + halfW, cy + triH * 0.5);
        c.lineTo(cx - halfW, cy + triH * 0.5);
      }
      c.closePath();
    };

    ctx.save();
    traceTri(ctx);
    const grad = ctx.createLinearGradient(cx, cy - triH * 0.5, cx, cy + triH * 0.5);
    grad.addColorStop(0, fill);
    grad.addColorStop(1, innerTint);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 226, 200, 0.6)';
    ctx.stroke();
    ctx.restore();

    hCtx.save();
    traceTri(hCtx);
    hCtx.fillStyle = '#dcdcdc';
    hCtx.fill();
    hCtx.strokeStyle = '#4a4a4a';
    hCtx.lineWidth = 5;
    hCtx.stroke();
    hCtx.restore();
  };

  drawReflectiveTriangle(w * 0.5, h * 0.232, 37, 94, true, '#ffe0c6', '#f7b28a');
  drawReflectiveTriangle(w * 0.5, h * 0.715, 29, 76, false, '#ffe6d0', '#f8b992');

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 2.2, true);
  return { map, normalMap };
}

function createSleeveNormalTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);

  // Subtle fabric tension creases near shoulder/armpit (v=0 -> canvas bottom, v=1 -> canvas top cuff)
  hCtx.save();
  hCtx.lineCap = 'round';
  hCtx.strokeStyle = 'rgba(42,42,42,0.52)';
  hCtx.lineWidth = 9;
  for (let i = 0; i < 4; i++) {
    const y0 = h * (0.58 + i * 0.09);
    hCtx.beginPath();
    hCtx.moveTo(w * 0.15, y0);
    hCtx.quadraticCurveTo(w * 0.5, y0 - 14, w * 0.85, y0 + 4);
    hCtx.stroke();
  }
  hCtx.restore();

  // Crisp stitched aero sleeve cuff hem band near canvas top (t = +0.02..+0.045 -> v ≈ 1)
  hCtx.fillStyle = '#b4b4b4';
  hCtx.fillRect(0, 0, w, 34);
  hCtx.strokeStyle = '#2c2c2c';
  hCtx.lineWidth = 5;
  hCtx.beginPath();
  hCtx.moveTo(0, 36);
  hCtx.lineTo(w, 36);
  hCtx.stroke();

  return heightCanvasToNormalTexture(heightCanvas, 1.8, true);
}

function createBibShortsTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  // Deep navy-slate pro cycling bib shorts (#2f374c) matching reference images
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#333c54');
  baseGrad.addColorStop(0.5, '#2b3349');
  baseGrad.addColorStop(1.0, '#22283b');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);

  // Subtle compression Lycra micro-weave
  ctx.fillStyle = 'rgba(255,255,255,0.018)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  // Sculpted gluteal dome shading & height relief (smooth twin fullness flanking center cleft)
  for (const side of [-1, 1]) {
    const gx = w * (0.5 + side * 0.115);
    const gy = h * 0.62;
    const gluteH = hCtx.createRadialGradient(gx, gy, 10, gx, gy, 95);
    gluteH.addColorStop(0, 'rgba(210,210,210,0.68)');
    gluteH.addColorStop(0.65, 'rgba(155,155,155,0.22)');
    gluteH.addColorStop(1, 'rgba(128,128,128,0)');
    hCtx.fillStyle = gluteH;
    hCtx.beginPath();
    hCtx.ellipse(gx, gy, 72, 108, 0, 0, Math.PI * 2);
    hCtx.fill();
  }

  // Central gluteal cleft groove
  const cleftGrad = ctx.createLinearGradient(w * 0.44, 0, w * 0.56, 0);
  cleftGrad.addColorStop(0, 'rgba(0,0,0,0)');
  cleftGrad.addColorStop(0.5, 'rgba(10,14,24,0.36)');
  cleftGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = cleftGrad;
  ctx.fillRect(w * 0.44, h * 0.34, w * 0.12, h * 0.66);

  const cleftH = hCtx.createLinearGradient(w * 0.45, 0, w * 0.55, 0);
  cleftH.addColorStop(0, 'rgba(128,128,128,0)');
  cleftH.addColorStop(0.5, 'rgba(34,34,34,0.75)');
  cleftH.addColorStop(1, 'rgba(128,128,128,0)');
  hCtx.fillStyle = cleftH;
  hCtx.fillRect(w * 0.45, h * 0.36, w * 0.10, h * 0.64);

  // Subtle lateral hip compression creases (visible in Image 1 normal map)
  hCtx.save();
  hCtx.lineCap = 'round';
  hCtx.strokeStyle = 'rgba(54,54,54,0.48)';
  hCtx.lineWidth = 7;
  for (const side of [-1, 1]) {
    hCtx.beginPath();
    hCtx.moveTo(w * (0.5 + side * 0.25), h * 0.28);
    hCtx.quadraticCurveTo(w * (0.5 + side * 0.21), h * 0.36, w * (0.5 + side * 0.17), h * 0.42);
    hCtx.stroke();
  }
  hCtx.restore();

  // Sculpted rear panel seams & chamois contour lines
  ctx.strokeStyle = 'rgba(16, 20, 32, 0.78)';
  ctx.lineWidth = 3;
  hCtx.strokeStyle = '#242424';
  hCtx.lineWidth = 6;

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
    c.moveTo(w * 0.25, h * 0.62);
    c.quadraticCurveTo(w * 0.38, h * 0.80, w * 0.5, h * 0.71);
    c.quadraticCurveTo(w * 0.62, h * 0.80, w * 0.75, h * 0.62);
    c.stroke();
  };
  drawPanel(ctx);
  drawPanel(hCtx);

  // Crisp bright white upright embossed reflective triangle (△) on rear lower-back of bib shorts
  const cx = w * 0.5;
  const cy = h * 0.44;
  const halfW = 14;
  const triH = 104;
  const traceBibTri = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(cx, cy - triH * 0.5);
    c.lineTo(cx + halfW, cy + triH * 0.5);
    c.lineTo(cx - halfW, cy + triH * 0.5);
    c.closePath();
  };

  traceBibTri(ctx);
  ctx.fillStyle = '#eef2f8';
  ctx.fill();
  ctx.strokeStyle = 'rgba(205, 214, 228, 0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();

  traceBibTri(hCtx);
  hCtx.fillStyle = '#e0e0e0';
  hCtx.fill();
  hCtx.strokeStyle = '#363636';
  hCtx.lineWidth = 4;
  hCtx.stroke();

  // Center seam crease line running cleanly through the triangle (matches Image 1 & 2!)
  ctx.strokeStyle = 'rgba(130, 144, 166, 0.68)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - triH * 0.16);
  ctx.lineTo(cx, cy + triH * 0.5);
  ctx.stroke();

  hCtx.strokeStyle = '#3a3a3a';
  hCtx.lineWidth = 3;
  hCtx.beginPath();
  hCtx.moveTo(cx, cy - triH * 0.16);
  hCtx.lineTo(cx, cy + triH * 0.5);
  hCtx.stroke();

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 2.0, true);
  return { map, normalMap };
}

function createCalfSkinTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  // Warm athletic tanned skin base matching Image 2 & 3
  const skinGrad = ctx.createLinearGradient(0, 0, 0, h);
  skinGrad.addColorStop(0.0, '#eda370');
  skinGrad.addColorStop(0.5, '#f4b07f');
  skinGrad.addColorStop(1.0, '#e89d6a');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, w, h);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);

  // Remember: ring 0 (knee) is v=0 (canvas bottom y=h), last ring (ankle) is v=1 (canvas top y=0).
  // Posterior center (back of calf) is u = 0.5 (x = w * 0.5).

  // 1. Sharp back-of-knee popliteal hollow & transverse flexion crease (y = 0.80*h .. 0.98*h)
  const kneeShadow = ctx.createRadialGradient(w * 0.5, h * 0.89, 8, w * 0.5, h * 0.89, 98);
  kneeShadow.addColorStop(0, 'rgba(155, 74, 34, 0.48)');
  kneeShadow.addColorStop(1, 'rgba(155, 74, 34, 0)');
  ctx.fillStyle = kneeShadow;
  ctx.fillRect(w * 0.22, h * 0.70, w * 0.56, h * 0.30);

  const kneeH = hCtx.createRadialGradient(w * 0.5, h * 0.89, 8, w * 0.5, h * 0.89, 88);
  kneeH.addColorStop(0, 'rgba(30,30,30,0.78)');
  kneeH.addColorStop(1, 'rgba(128,128,128,0)');
  hCtx.fillStyle = kneeH;
  hCtx.fillRect(w * 0.24, h * 0.72, w * 0.52, h * 0.28);

  ctx.strokeStyle = 'rgba(142, 66, 28, 0.65)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(w * 0.32, h * 0.905);
  ctx.quadraticCurveTo(w * 0.5, h * 0.855, w * 0.68, h * 0.905);
  ctx.stroke();

  hCtx.save();
  hCtx.lineCap = 'round';
  hCtx.strokeStyle = 'rgba(24,24,24,0.72)';
  hCtx.lineWidth = 14;
  hCtx.beginPath();
  hCtx.moveTo(w * 0.32, h * 0.905);
  hCtx.quadraticCurveTo(w * 0.5, h * 0.855, w * 0.68, h * 0.905);
  hCtx.stroke();
  hCtx.restore();

  // 2. Sculpted Twin-Headed Gastrocnemius Bellies (medial + lateral lobes with bold diamond silhouette!)
  for (const side of [-1, 1]) {
    const bx = w * (0.5 + side * 0.118);
    const by = h * 0.59;
    const lobeLight = ctx.createRadialGradient(bx, by, 8, bx, by, 80);
    lobeLight.addColorStop(0, 'rgba(255, 228, 196, 0.62)');
    lobeLight.addColorStop(0.55, 'rgba(255, 206, 166, 0.22)');
    lobeLight.addColorStop(1, 'rgba(255, 198, 156, 0)');
    ctx.fillStyle = lobeLight;
    ctx.beginPath();
    ctx.ellipse(bx, by, 62, 102, side * -0.14, 0, Math.PI * 2);
    ctx.fill();

    // Raised height domes for medial & lateral gastrocnemius heads (drives crisp normal-map lighting!)
    const lobeH = hCtx.createRadialGradient(bx, by, 10, bx, by, 82);
    lobeH.addColorStop(0, 'rgba(245,245,245,0.92)');
    lobeH.addColorStop(0.58, 'rgba(190,190,190,0.48)');
    lobeH.addColorStop(1, 'rgba(128,128,128,0)');
    hCtx.fillStyle = lobeH;
    hCtx.beginPath();
    hCtx.ellipse(bx, by, 60, 104, side * -0.14, 0, Math.PI * 2);
    hCtx.fill();
  }

  // 3. Signature Inverted-V Lower Gastrocnemius Border & Soleus Aponeurosis Hollow (matching Image 1 & 2!)
  const vShade = ctx.createLinearGradient(0, h * 0.50, 0, h * 0.22);
  vShade.addColorStop(0, 'rgba(142, 64, 26, 0.64)');
  vShade.addColorStop(0.55, 'rgba(150, 70, 30, 0.34)');
  vShade.addColorStop(1, 'rgba(155, 74, 34, 0)');
  ctx.fillStyle = vShade;
  ctx.beginPath();
  ctx.moveTo(w * 0.31, h * 0.44);
  ctx.quadraticCurveTo(w * 0.5, h * 0.57, w * 0.69, h * 0.44);
  ctx.lineTo(w * 0.58, h * 0.21);
  ctx.lineTo(w * 0.42, h * 0.21);
  ctx.closePath();
  ctx.fill();

  hCtx.save();
  hCtx.lineCap = 'round';
  hCtx.strokeStyle = 'rgba(32,32,32,0.75)';
  hCtx.lineWidth = 18;
  hCtx.beginPath();
  hCtx.moveTo(w * 0.30, h * 0.44);
  hCtx.lineTo(w * 0.50, h * 0.54);
  hCtx.lineTo(w * 0.70, h * 0.44);
  hCtx.stroke();

  // Central gastrocnemius inter-head furrow
  hCtx.strokeStyle = 'rgba(42,42,42,0.78)';
  hCtx.lineWidth = 12;
  hCtx.beginPath();
  hCtx.moveTo(w * 0.5, h * 0.52);
  hCtx.lineTo(w * 0.5, h * 0.74);
  hCtx.stroke();
  hCtx.restore();

  ctx.strokeStyle = 'rgba(138, 62, 24, 0.50)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.53);
  ctx.lineTo(w * 0.5, h * 0.73);
  ctx.stroke();

  // 4. Taut Achilles Tendon Ridge + Flanking Malleolar Grooves
  const achillesHi = ctx.createLinearGradient(w * 0.41, 0, w * 0.59, 0);
  achillesHi.addColorStop(0, 'rgba(138, 64, 26, 0.38)');
  achillesHi.addColorStop(0.5, 'rgba(255, 224, 190, 0.48)');
  achillesHi.addColorStop(1, 'rgba(138, 64, 26, 0.38)');
  ctx.fillStyle = achillesHi;
  ctx.fillRect(w * 0.41, h * 0.04, w * 0.18, h * 0.38);

  const achillesH = hCtx.createLinearGradient(w * 0.40, 0, w * 0.60, 0);
  achillesH.addColorStop(0.0, 'rgba(128,128,128,0)');
  achillesH.addColorStop(0.24, 'rgba(46,46,46,0.72)');
  achillesH.addColorStop(0.5, 'rgba(220,220,220,0.82)');
  achillesH.addColorStop(0.76, 'rgba(46,46,46,0.72)');
  achillesH.addColorStop(1.0, 'rgba(128,128,128,0)');
  hCtx.fillStyle = achillesH;
  hCtx.fillRect(w * 0.40, h * 0.04, w * 0.20, h * 0.40);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 2.5, true);
  return { map, normalMap };
}

function createArmSkinTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#eca270');
  grad.addColorStop(0.5, '#f3ae7d');
  grad.addColorStop(1, '#e89d6b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);

  // Sculpted tricep lateral/long heads + bony olecranon elbow ridge along posterior u = 0.5
  for (const side of [-1, 1]) {
    const tx = w * (0.5 + side * 0.10);
    const ty = h * 0.62;
    const tHi = ctx.createRadialGradient(tx, ty, 3, tx, ty, 38);
    tHi.addColorStop(0, 'rgba(255, 224, 190, 0.42)');
    tHi.addColorStop(1, 'rgba(255, 216, 180, 0)');
    ctx.fillStyle = tHi;
    ctx.beginPath();
    ctx.ellipse(tx, ty, 24, 54, side * -0.1, 0, Math.PI * 2);
    ctx.fill();

    const tH = hCtx.createRadialGradient(tx, ty, 4, tx, ty, 36);
    tH.addColorStop(0, 'rgba(225,225,225,0.85)');
    tH.addColorStop(1, 'rgba(128,128,128,0)');
    hCtx.fillStyle = tH;
    hCtx.beginPath();
    hCtx.ellipse(tx, ty, 24, 54, side * -0.1, 0, Math.PI * 2);
    hCtx.fill();
  }

  // Horseshoe tricep tendon & olecranon contour
  ctx.strokeStyle = 'rgba(154, 76, 36, 0.38)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(w * 0.38, h * 0.32);
  ctx.quadraticCurveTo(w * 0.5, h * 0.50, w * 0.62, h * 0.32);
  ctx.stroke();

  hCtx.save();
  hCtx.lineCap = 'round';
  hCtx.strokeStyle = 'rgba(40,40,40,0.78)';
  hCtx.lineWidth = 9;
  hCtx.beginPath();
  hCtx.moveTo(w * 0.38, h * 0.32);
  hCtx.quadraticCurveTo(w * 0.5, h * 0.50, w * 0.62, h * 0.32);
  hCtx.stroke();
  hCtx.restore();

  // Forearm extensor ridge along lower half (near canvas top y = 0.08..0.34)
  const ridgeH = hCtx.createLinearGradient(w * 0.42, 0, w * 0.58, 0);
  ridgeH.addColorStop(0, 'rgba(50,50,50,0.45)');
  ridgeH.addColorStop(0.5, 'rgba(215,215,215,0.75)');
  ridgeH.addColorStop(1, 'rgba(50,50,50,0.45)');
  hCtx.fillStyle = ridgeH;
  hCtx.fillRect(w * 0.42, h * 0.06, w * 0.16, h * 0.28);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 2.0, true);
  return { map, normalMap };
}

function createSockTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  // Crisp white aero road cycling sock
  ctx.fillStyle = '#f5f7f9';
  ctx.fillRect(0, 0, w, h);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);

  // Fine vertical knit compression ribbing
  ctx.fillStyle = 'rgba(170, 180, 192, 0.14)';
  hCtx.fillStyle = '#929292';
  for (let x = 0; x < w; x += 6) {
    ctx.fillRect(x, 0, 2, h);
    hCtx.fillRect(x, 0, 2, h);
  }

  // Note: ring 0 (top cuff) is v=0 -> canvas bottom (y=h), ankle is v=1 -> canvas top (y=0).
  // Thin dark-slate top-hem line + crisp bold orange band matching Image 2 & 3!
  ctx.fillStyle = '#4e5868';
  ctx.fillRect(0, h * 0.935, w, h * 0.032);
  ctx.fillStyle = '#f65e14';
  ctx.fillRect(0, h * 0.725, w, h * 0.125);

  // Subtle horizontal elastic band groove on normal map (visible in Image 1!)
  hCtx.fillStyle = '#525252';
  hCtx.fillRect(0, h * 0.925, w, 6);
  hCtx.fillRect(0, h * 0.715, w, 5);
  hCtx.fillRect(0, h * 0.85, w, 5);

  // Subtle darker shading near ankle crease
  const ankleShade = ctx.createLinearGradient(0, 0, 0, h * 0.24);
  ankleShade.addColorStop(0, 'rgba(130, 140, 155, 0.25)');
  ankleShade.addColorStop(1, 'rgba(130, 140, 155, 0)');
  ctx.fillStyle = ankleShade;
  ctx.fillRect(0, 0, w, h * 0.24);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 1.3, true);
  return { map, normalMap };
}

function createAeroHelmetTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 1024;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  // Glossy pearl-white outer polycarbonate aero shell
  const shellGrad = ctx.createLinearGradient(0, 0, 0, h);
  shellGrad.addColorStop(0.0, '#fcfdfe');
  shellGrad.addColorStop(0.65, '#f0f3f7');
  shellGrad.addColorStop(1.0, '#d8dfe8');
  ctx.fillStyle = shellGrad;
  ctx.fillRect(0, 0, w, h);

  hCtx.fillStyle = '#d4d4d4';
  hCtx.fillRect(0, 0, w, h);

  // Molded matte lower polycarbonate edge
  ctx.fillStyle = '#1f232c';
  ctx.fillRect(0, h * 0.93, w, h * 0.07);
  hCtx.fillStyle = '#404040';
  hCtx.fillRect(0, h * 0.93, w, h * 0.07);

  // Sculpted angular aero vents with smooth multi-step beveled height walls (matching Image 1 normal map!)
  const drawPolyVent = (pts: Array<[number, number]>) => {
    const trace = (c: CanvasRenderingContext2D, scaleOffset = 0) => {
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
    trace(ctx, 8);
    ctx.fillStyle = 'rgba(130, 144, 162, 0.70)';
    ctx.fill();

    // Deep recessed dark charcoal EPS interior vent cavity
    trace(ctx, 0);
    const vGrad = ctx.createLinearGradient(0, h * 0.15, 0, h * 0.85);
    vGrad.addColorStop(0, '#0a0d12');
    vGrad.addColorStop(0.55, '#191e28');
    vGrad.addColorStop(1, '#2b3242');
    ctx.fillStyle = vGrad;
    ctx.fill();

    // Crisp inner polycarbonate specular lip highlight
    trace(ctx, 1);
    ctx.strokeStyle = 'rgba(240, 244, 250, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Multi-step smooth chamfer into deep cavity on height canvas -> glossy 3D normal bevel!
    hCtx.save();
    trace(hCtx, 12);
    hCtx.fillStyle = '#a4a4a4';
    hCtx.fill();
    trace(hCtx, 6);
    hCtx.fillStyle = '#5c5c5c';
    hCtx.fill();
    trace(hCtx, 0);
    hCtx.fillStyle = '#121212';
    hCtx.fill();
    hCtx.restore();
  };

  const drawMirroredVent = (ptsNorm: Array<[number, number]>) => {
    const leftPts: Array<[number, number]> = ptsNorm.map(([nx, ny]) => [nx * w, ny * h]);
    const rightPts: Array<[number, number]> = ptsNorm.map(([nx, ny]) => [(1 - nx) * w, ny * h]);
    drawPolyVent(leftPts);
    drawPolyVent(rightPts);
  };

  // 1. Large sculpted central-rear aerodynamic exhaust ports flanking the crisp white center spine
  drawMirroredVent([
    [0.486, 0.40],
    [0.440, 0.34],
    [0.430, 0.56],
    [0.464, 0.71],
    [0.491, 0.66],
  ]);

  // 2. Sculpted outer-rear winged exhaust slots
  drawMirroredVent([
    [0.414, 0.46],
    [0.350, 0.50],
    [0.338, 0.70],
    [0.400, 0.75],
    [0.422, 0.62],
  ]);

  // 3. Upper crown angular aero airflow channels
  drawMirroredVent([
    [0.478, 0.16],
    [0.416, 0.14],
    [0.396, 0.31],
    [0.462, 0.31],
  ]);

  // 4. Lateral swept aero intake vents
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

  // Raised center aero spine rib between the rear exhaust ports
  hCtx.save();
  hCtx.lineCap = 'round';
  hCtx.strokeStyle = '#f2f2f2';
  hCtx.lineWidth = 12;
  hCtx.beginPath();
  hCtx.moveTo(w * 0.5, h * 0.12);
  hCtx.lineTo(w * 0.5, h * 0.78);
  hCtx.stroke();
  hCtx.restore();

  ctx.strokeStyle = 'rgba(165, 176, 190, 0.52)';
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

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 3.2, true);
  return { map, normalMap };
}

function createShoeUpperTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  // Clean pearl-white road cycling shoe synthetic leather
  ctx.fillStyle = '#f3f5f8';
  ctx.fillRect(0, 0, w, h);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);

  // Dark grey top collar lining rim
  ctx.fillStyle = '#222732';
  ctx.fillRect(0, 0, w, 18);
  hCtx.fillStyle = '#4a4a4a';
  hCtx.fillRect(0, 0, w, 18);

  // Molded synthetic heel counter seam
  ctx.strokeStyle = 'rgba(166, 176, 192, 0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.56);
  ctx.lineTo(w, h * 0.56);
  ctx.stroke();

  hCtx.strokeStyle = '#383838';
  hCtx.lineWidth = 5;
  hCtx.beginPath();
  hCtx.moveTo(0, h * 0.56);
  hCtx.lineTo(w, h * 0.56);
  hCtx.stroke();

  // Embossed subtle light-grey upright triangle logo on the rear heel (u = 0.5)
  const cx = w * 0.5;
  const cy = h * 0.42;
  const traceShoeTri = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(cx, cy - 22);
    c.lineTo(cx + 18, cy + 16);
    c.lineTo(cx - 18, cy + 16);
    c.closePath();
  };
  traceShoeTri(ctx);
  ctx.fillStyle = '#bcc3ce';
  ctx.fill();

  traceShoeTri(hCtx);
  hCtx.fillStyle = '#d4d4d4';
  hCtx.fill();
  hCtx.strokeStyle = '#404040';
  hCtx.lineWidth = 3;
  hCtx.stroke();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 1.5, true);
  return { map, normalMap };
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

  // --- Procedural PBR Textures & Tangent-Space Normal Maps ---
  const jerseyTex = createJerseyTextures();
  const sleeveNormalMap = createSleeveNormalTexture();
  const bibTex = createBibShortsTextures();
  const calfSkinTex = createCalfSkinTextures();
  const armSkinTex = createArmSkinTextures();
  const sockTex = createSockTextures();
  const helmetTex = createAeroHelmetTextures();
  const shoeUpperTex = createShoeUpperTextures();

  disposables.push(
    jerseyTex.map,
    jerseyTex.normalMap,
    sleeveNormalMap,
    bibTex.map,
    bibTex.normalMap,
    calfSkinTex.map,
    calfSkinTex.normalMap,
    armSkinTex.map,
    armSkinTex.normalMap,
    sockTex.map,
    sockTex.normalMap,
    helmetTex.map,
    helmetTex.normalMap,
    shoeUpperTex.map,
    shoeUpperTex.normalMap
  );

  // Storybook pass: velvety matte kit/skin, softer helmet gloss (no logos).
  const jerseyMat = new THREE.MeshPhysicalMaterial({
    map: jerseyTex.map,
    normalMap: jerseyTex.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.72,
    metalness: 0.0,
    clearcoat: 0.04,
    clearcoatRoughness: 0.55,
  });

  const sleeveJerseyMat = new THREE.MeshPhysicalMaterial({
    color: 0xf35b14,
    normalMap: sleeveNormalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.72,
    metalness: 0.0,
    clearcoat: 0.04,
    clearcoatRoughness: 0.55,
  });

  const bibShortsMat = new THREE.MeshStandardMaterial({
    map: bibTex.map,
    normalMap: bibTex.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.68,
    metalness: 0.03,
  });

  const bibLegMat = new THREE.MeshStandardMaterial({
    color: 0x2b3349,
    roughness: 0.68,
    metalness: 0.03,
  });

  const calfSkinMat = new THREE.MeshStandardMaterial({
    map: calfSkinTex.map,
    normalMap: calfSkinTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.68,
    metalness: 0.02,
  });

  const armSkinMat = new THREE.MeshStandardMaterial({
    map: armSkinTex.map,
    normalMap: armSkinTex.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.68,
    metalness: 0.02,
  });

  const plainSkinMat = new THREE.MeshStandardMaterial({
    color: 0xf2b183,
    roughness: 0.7,
    metalness: 0.02,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x2a201a,
    roughness: 0.88,
    metalness: 0.02,
  });

  const helmetOuterMat = new THREE.MeshPhysicalMaterial({
    map: helmetTex.map,
    normalMap: helmetTex.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.45,
    clearcoatRoughness: 0.32,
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
    map: sockTex.map,
    normalMap: sockTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.76,
    metalness: 0.02,
  });

  const shoeUpperMat = new THREE.MeshPhysicalMaterial({
    map: shoeUpperTex.map,
    normalMap: shoeUpperTex.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.30,
    metalness: 0.04,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
  });

  const shoeCarbonMat = new THREE.MeshStandardMaterial({
    color: 0x171b22,
    roughness: 0.32,
    metalness: 0.30,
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
        rx: 0.064,
        rz: 0.068,
        cz: 0.013,
        mod: (a) => {
          const post = Math.max(0, -Math.cos(a));
          // Pronounced twin medial & lateral gastrocnemius heads + crisp center furrow
          const twinHeads = 0.14 * Math.pow(post, 1.35) * Math.sin(a * 2) ** 2;
          const notch = -0.065 * Math.pow(post, 5.5);
          return 1 + twinHeads + notch;
        },
      },
      {
        t: -0.06,
        rx: 0.06,
        rz: 0.063,
        cz: 0.011,
        mod: (a) => {
          const post = Math.max(0, -Math.cos(a));
          const twinHeads = 0.125 * Math.pow(post, 1.45) * Math.sin(a * 2) ** 2;
          const notch = -0.072 * Math.pow(post, 5);
          return 1 + twinHeads + notch;
        },
      },
      {
        t: 0.08,
        rx: 0.044,
        rz: 0.048,
        cz: 0.004,
        mod: (a) => 1 + 0.048 * Math.pow(Math.max(0, -Math.cos(a)), 4), // Taut Achilles ridge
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

  // Contoured black carbon outsole + sculpted wraparound rear heel cup matching Image 2
  const shoeSoleGeo = buildLoftGeometry(
    [
      { cx: 0, cy: -0.009, cz: 0.012, rx: 0.043, rz: 0.103 },
      { cx: 0, cy: 0.007, cz: 0.010, rx: 0.046, rz: 0.108 },
      {
        cx: 0,
        cy: 0.024,
        cz: -0.052,
        rx: 0.046,
        rz: 0.048,
      },
      {
        cx: 0,
        cy: 0.034,
        cz: -0.060,
        rx: 0.043,
        rz: 0.039, // Sculpted black heel bumper wrapping lower rear heel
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
