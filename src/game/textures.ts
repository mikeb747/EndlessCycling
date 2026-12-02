import * as THREE from 'three';

export interface ProceduralTextureSet {
  roadMap: THREE.CanvasTexture;
  roadBump: THREE.CanvasTexture;
  roadWearMap: THREE.CanvasTexture;
  roadAgingMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  grassDetailMap: THREE.CanvasTexture;
  grassDetailBump: THREE.CanvasTexture;
  leafMap: THREE.CanvasTexture;
  leafBump: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  copingStoneMap: THREE.CanvasTexture;
  copingStoneBump: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  roadDebrisMap: THREE.CanvasTexture;
  vergeBlendGrassMap: THREE.CanvasTexture;
  vergeBlendDirtMap: THREE.CanvasTexture;
  vergeBlendMossMap: THREE.CanvasTexture;
  haySideMap: THREE.CanvasTexture;
  haySideBump: THREE.CanvasTexture;
  hayEndMap: THREE.CanvasTexture;
  hayEndBump: THREE.CanvasTexture;
  puddleMap: THREE.CanvasTexture;
  speedDialMap: THREE.CanvasTexture;
  rpmDialMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  maxAnisotropy: number;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function buildRoadTextures(aniso: number) {
  const [c, ctx] = makeCanvas(512, 512);
  const [bc, bctx] = makeCanvas(512, 512);
  const rand = seededRand(101);

  // Warm weathered country tarmac matching the reference lane
  ctx.fillStyle = '#73767a';
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);

  // Weathered country lane tarmac blending organically into earthy brown dirt at both edges
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0.0, '#543b24'); // Damp rich brown soil outer edge left
  grad.addColorStop(0.05, '#6d4e33'); // Warm brown verge dirt
  grad.addColorStop(0.11, '#84684d'); // Dusty brown-ochre dirt shoulder
  grad.addColorStop(0.165, '#776d63'); // Weathered dirt-to-tarmac transition
  grad.addColorStop(0.22, '#707378');
  grad.addColorStop(0.33, '#62666c'); // Left wheel track
  grad.addColorStop(0.5, '#7c7e80'); // Sunlit crown
  grad.addColorStop(0.67, '#62666c'); // Right wheel track
  grad.addColorStop(0.78, '#707378');
  grad.addColorStop(0.835, '#776d63'); // Weathered tarmac-to-dirt transition
  grad.addColorStop(0.89, '#84684d'); // Dusty brown-ochre dirt shoulder
  grad.addColorStop(0.95, '#6d4e33'); // Warm brown verge dirt
  grad.addColorStop(1.0, '#543b24'); // Damp rich brown soil outer edge right
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Fine aggregate pebbles & weathered asphalt speckles
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 0.8 + rand() * 2.1;
    const v = 92 + Math.floor(rand() * 55);
    ctx.fillStyle = `rgba(${v + 4}, ${v + 2}, ${v}, 0.28)`;
    ctx.fillRect(x, y, r, r);

    const bv = 90 + Math.floor(rand() * 80);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, r, r);
  }

  // Organic vertically-seamless ragged brown dirt encroachment, soil clumps & gritty pebbles along both edges
  const stampWrappedDirt = (
    targetCtx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    rot: number,
    style: string
  ) => {
    targetCtx.fillStyle = style;
    const ys = [0];
    if (y < ry + 8) ys.push(512);
    if (y > 512 - ry - 8) ys.push(-512);
    for (const oy of ys) {
      targetCtx.beginPath();
      targetCtx.ellipse(x, y + oy, rx, ry, rot, 0, Math.PI * 2);
      targetCtx.fill();
    }
  };

  for (let i = 0; i < 420; i++) {
    const isLeft = i % 2 === 0;
    const edgeDepth = Math.pow(rand(), 1.55) * 86;
    const x = isLeft ? edgeDepth : 512 - edgeDepth;
    const y = rand() * 512;
    const fade = 1 - edgeDepth / 90;
    const rx = (5 + rand() * 14) * (0.45 + fade * 0.75);
    const ry = (8 + rand() * 22) * (0.5 + fade * 0.65);
    const rot = (rand() - 0.5) * 0.5;
    const tonePick = rand();
    const dirtStyle =
      tonePick < 0.36
        ? `rgba(88, 61, 38, ${(0.28 + fade * 0.36).toFixed(2)})`
        : tonePick < 0.72
          ? `rgba(116, 86, 56, ${(0.24 + fade * 0.34).toFixed(2)})`
          : `rgba(138, 109, 76, ${(0.2 + fade * 0.28).toFixed(2)})`;
    stampWrappedDirt(ctx, x, y, rx, ry, rot, dirtStyle);

    const bVal = tonePick < 0.45 ? 64 + Math.floor(rand() * 36) : 148 + Math.floor(rand() * 58);
    stampWrappedDirt(bctx, x, y, rx * 0.85, ry * 0.85, rot, `rgba(${bVal},${bVal},${bVal},0.34)`);
  }

  // Fine brown soil grit & tiny gravel stones scattered into the dusty edges
  for (let i = 0; i < 1100; i++) {
    const isLeft = rand() < 0.5;
    const depth = Math.pow(rand(), 1.4) * 96;
    const x = isLeft ? depth : 512 - depth;
    const y = rand() * 512;
    const rad = 1.0 + rand() * 3.2;
    const dark = rand() < 0.55;
    ctx.fillStyle = dark
      ? `rgba(${74 + Math.floor(rand() * 24)}, ${52 + Math.floor(rand() * 18)}, ${32 + Math.floor(rand() * 14)}, 0.48)`
      : `rgba(${146 + Math.floor(rand() * 26)}, ${122 + Math.floor(rand() * 22)}, ${92 + Math.floor(rand() * 18)}, 0.42)`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();

    const bv = dark ? 60 + Math.floor(rand() * 40) : 170 + Math.floor(rand() * 65);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.48)`;
    bctx.beginPath();
    bctx.arc(x, y, rad, 0, Math.PI * 2);
    bctx.fill();
  }

  // Crisp weathered thermoplastic white lane markings (dashed center line + solid edge lines)
  // Helper to paint realistic worn thermoplastic road paint with aggregate grain & subtle raised bump
  const paintWeatheredStripe = (
    x: number,
    y: number,
    w: number,
    h: number,
    baseAlpha: number,
    wearCount: number
  ) => {
    // Soft feathered outer edge so markings never alias harshly against tarmac
    ctx.fillStyle = `rgba(238, 236, 228, ${(baseAlpha * 0.42).toFixed(2)})`;
    ctx.fillRect(x - 1, y, w + 2, h);

    // Main bright reflective-bead thermoplastic white paint
    ctx.fillStyle = `rgba(244, 242, 234, ${baseAlpha.toFixed(2)})`;
    ctx.fillRect(x, y, w, h);

    // Slight elevated bump thickness on the painted strip
    bctx.fillStyle = 'rgba(164, 164, 164, 0.55)';
    bctx.fillRect(x, y, w, h);

    // Subtle aggregate micro-scuffs and tire wear specks so paint feels bonded to real tarmac
    for (let k = 0; k < wearCount; k++) {
      const sx = x + rand() * w;
      const sy = y + rand() * h;
      const sw = 0.9 + rand() * 2.4;
      const sh = 1.2 + rand() * 4.5;
      const v = 102 + Math.floor(rand() * 34);
      ctx.fillStyle = `rgba(${v}, ${v + 1}, ${v + 3}, ${(0.22 + rand() * 0.28).toFixed(2)})`;
      ctx.fillRect(sx, sy, sw, sh);
    }
  };

  // Centerline dashed white marking: 4.27m dash (208px) centered at v=0.5 (y=152..360),
  // leaving a clean 6.23m gap centered at v=0.0/1.0 where every 10.5m centerline cat-eye stud sits!
  paintWeatheredStripe(251.5, 152, 9, 208, 0.88, 120);

  // Left & right white road-edge lane markings along inner tarmac shoulders (u ≈ 0.148 & 0.852 -> ±3.09m)
  paintWeatheredStripe(72, 0, 8, 512, 0.84, 240);
  paintWeatheredStripe(432, 0, 8, 512, 0.84, 240);

  // Occasional subtle country-lane dust wisps kissing the outer edge of the white verge lines
  for (let i = 0; i < 48; i++) {
    const isLeft = i % 2 === 0;
    const x = isLeft ? 71 + rand() * 5 : 436 + rand() * 5;
    const y = rand() * 512;
    const rx = 2.5 + rand() * 4.5;
    const ry = 5 + rand() * 14;
    stampWrappedDirt(ctx, x, y, rx, ry, (rand() - 0.5) * 0.35, 'rgba(118, 92, 64, 0.26)');
  }

  return {
    roadMap: configureTexture(c, true, aniso, 1, 1),
    roadBump: configureTexture(bc, false, aniso, 1, 1),
  };
}

/**
 * Generates a seamless 512x512 linear data texture with 100% orthogonal channels:
 * - R channel: sparse weathered asphalt repair patches (~20% frequency; <0.5 dark bitumen, 0.5 neutral, >0.5 pale old patch)
 * - G channel: sparse organic branching cracks & tar-sealed fissures (~20% frequency; 0 = intact tarmac, 1 = dark crack)
 * - B channel: roughness delta (<0.5 glossy tar/fresh patch, 0.5 neutral, >0.5 rough spalled wear)
 * Separating R and G via independent canvases guarantees patched-only road stretches show zero cracks
 * and cracked-only road stretches show zero patches.
 */
function buildRoadWearTexture(aniso: number): THREE.CanvasTexture {
  const size = 512;
  const [patchCanvas, pctx] = makeCanvas(size, size);
  const [crackCanvas, cctx] = makeCanvas(size, size);
  const [outCanvas, octx] = makeCanvas(size, size);
  const rand = seededRand(137);

  // Patch layer baseline: R=128 (neutral), B=128 (neutral roughness)
  pctx.fillStyle = 'rgb(128, 0, 128)';
  pctx.fillRect(0, 0, size, size);

  // Crack layer baseline: G=0 (no crack), B=128 (neutral roughness)
  cctx.fillStyle = 'rgb(128, 0, 128)';
  cctx.fillRect(0, 0, size, size);

  const offsets = [-size, 0, size];

  // 1. Sparse, softly feathered organic asphalt wear patches (no sharp box edges that stand out when wet)
  const patchCount = 2;
  for (let i = 0; i < patchCount; i++) {
    const cx = 86 + rand() * (size - 172);
    const cy = (i + 0.3 + rand() * 0.4) * (size / patchCount);
    const pw = 54 + rand() * 68;
    const ph = 66 + rand() * 88;
    const rot = (rand() - 0.5) * 0.14;
    const isFreshDark = rand() < 0.65;

    const patchR = isFreshDark ? 88 + Math.floor(rand() * 20) : 146 + Math.floor(rand() * 18);
    const patchB = isFreshDark ? 106 + Math.floor(rand() * 18) : 144 + Math.floor(rand() * 18);

    for (const ox of offsets) {
      for (const oy of offsets) {
        if (
          cx + ox + pw < -20 ||
          cx + ox - pw > size + 20 ||
          cy + oy + ph < -20 ||
          cy + oy - ph > size + 20
        ) {
          continue;
        }
        pctx.save();
        pctx.translate(cx + ox, cy + oy);
        pctx.rotate(rot);

        // Multi-lobe feathered radial ellipses so wear blends smoothly into wet & dry tarmac without hard lines
        for (let lobe = 0; lobe < 3; lobe++) {
          const lx = (lobe - 1) * pw * 0.18 + (rand() - 0.5) * 10;
          const ly = (lobe - 1) * ph * 0.22 + (rand() - 0.5) * 10;
          const rad = Math.max(pw, ph) * (0.42 + rand() * 0.16);
          pctx.save();
          pctx.translate(lx, ly);
          pctx.scale(pw / Math.max(pw, ph), ph / Math.max(pw, ph));
          const grad = pctx.createRadialGradient(0, 0, rad * 0.18, 0, 0, rad);
          grad.addColorStop(0.0, `rgba(${patchR}, 0, ${patchB}, 0.72)`);
          grad.addColorStop(0.58, `rgba(${patchR}, 0, ${patchB}, 0.42)`);
          grad.addColorStop(1.0, 'rgba(128, 0, 128, 0.0)');
          pctx.fillStyle = grad;
          pctx.beginPath();
          pctx.arc(0, 0, rad, 0, Math.PI * 2);
          pctx.fill();
          pctx.restore();
        }

        // Subtle internal aggregate speckle so wear blends naturally with tarmac
        for (let g = 0; g < 18; g++) {
          const ang = rand() * Math.PI * 2;
          const dist = Math.sqrt(rand()) * 0.38;
          const gx = Math.cos(ang) * pw * dist;
          const gy = Math.sin(ang) * ph * dist;
          const dr = Math.max(0, Math.min(255, patchR + Math.floor((rand() - 0.5) * 18)));
          pctx.fillStyle = `rgba(${dr}, 0, ${patchB}, 0.32)`;
          pctx.fillRect(gx, gy, 3 + rand() * 4, 3 + rand() * 4);
        }

        pctx.restore();
      }
    }
  }

  // 2. Sparse organic branching asphalt cracks (~20% frequency: 5 crack chains per 512x512 tile)
  const drawWrappedCrackChain = (
    startX: number,
    startY: number,
    angle: number,
    steps: number,
    stepLen: number,
    isTarSealed: boolean,
    branchDepth: number
  ) => {
    const pts: Array<[number, number]> = [[startX, startY]];
    let x = startX;
    let y = startY;
    let a = angle;

    for (let s = 0; s < steps; s++) {
      a += (rand() - 0.5) * 0.62;
      x += Math.cos(a) * stepLen;
      y += Math.sin(a) * stepLen;
      pts.push([x, y]);

      if (branchDepth < 2 && s > 2 && s < steps - 2 && rand() < 0.22) {
        const forkAngle = a + (rand() < 0.5 ? 1 : -1) * (0.45 + rand() * 0.65);
        drawWrappedCrackChain(
          x,
          y,
          forkAngle,
          Math.max(4, Math.floor(steps * 0.45)),
          stepLen * 0.85,
          isTarSealed && rand() < 0.5,
          branchDepth + 1
        );
      }
    }

    for (const ox of offsets) {
      for (const oy of offsets) {
        if (isTarSealed) {
          cctx.beginPath();
          cctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
          for (let k = 1; k < pts.length; k++) {
            cctx.lineTo(pts[k][0] + ox, pts[k][1] + oy);
          }
          cctx.strokeStyle = 'rgba(128, 142, 66, 0.72)';
          cctx.lineWidth = 3.6 + rand() * 1.4;
          cctx.lineCap = 'round';
          cctx.lineJoin = 'round';
          cctx.stroke();
        }

        cctx.beginPath();
        cctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (let k = 1; k < pts.length; k++) {
          cctx.lineTo(pts[k][0] + ox, pts[k][1] + oy);
        }
        cctx.strokeStyle = isTarSealed ? 'rgba(128, 224, 54, 0.9)' : 'rgba(128, 236, 186, 0.88)';
        cctx.lineWidth = branchDepth === 0 ? 1.45 + rand() * 0.75 : 0.95 + rand() * 0.5;
        cctx.lineCap = 'round';
        cctx.lineJoin = 'round';
        cctx.stroke();
      }
    }
  };

  const crackCount = 5;
  for (let i = 0; i < crackCount; i++) {
    const startX = 72 + rand() * (size - 144);
    const startY = (i + 0.15 + rand() * 0.7) * (size / crackCount);
    const isLongitudinal = rand() < 0.55;
    const baseAngle = isLongitudinal
      ? Math.PI * 0.5 + (rand() - 0.5) * 0.35
      : (rand() - 0.5) * 0.45;
    const steps = 9 + Math.floor(rand() * 11);
    const stepLen = 6 + rand() * 7;
    const isTarSealed = rand() < 0.45;
    drawWrappedCrackChain(startX, startY, baseAngle, steps, stepLen, isTarSealed, 0);
  }

  // Pack independent patch (R) and crack (G) layers cleanly into output texture
  const pData = pctx.getImageData(0, 0, size, size).data;
  const cData = cctx.getImageData(0, 0, size, size).data;
  const outImg = octx.createImageData(size, size);
  const oData = outImg.data;
  for (let i = 0; i < oData.length; i += 4) {
    const pR = pData[i];
    const pB = pData[i + 2];
    const cG = cData[i + 1];
    const cB = cData[i + 2];
    oData[i] = pR;
    oData[i + 1] = cG;
    oData[i + 2] = cG > 12 ? cB : pB;
    oData[i + 3] = 255;
  }
  octx.putImageData(outImg, 0, 0);

  return configureTexture(outCanvas, false, aniso, 1, 1);
}

/**
 * Generates a seamless 512x512 linear data texture dedicated to procedural road-aging variants:
 * - R channel: multi-scale branching, transverse, and alligator fatigue cracks (0 = intact, 1 = deep fissure)
 * - G channel: organic tufted moss & lichen colony density (0 = bare asphalt, 1 = dense velvety moss cushion)
 * - B channel: lane-marking paint integrity / scuff-erosion mask (1 = intact paint, 0 = chipped/worn void)
 * Built across 3 independent canvases so channels have zero cross-talk and tile seamlessly in X & Y.
 */
function buildRoadAgingTexture(aniso: number): THREE.CanvasTexture {
  const size = 512;
  const [crackCanvas, cctx] = makeCanvas(size, size);
  const [mossCanvas, mctx] = makeCanvas(size, size);
  const [fadeCanvas, fctx] = makeCanvas(size, size);
  const [outCanvas, octx] = makeCanvas(size, size);
  const rand = seededRand(919);
  const offsets = [-size, 0, size];

  // 1. R channel canvas: Branching longitudinal, transverse & alligator asphalt cracks
  cctx.fillStyle = '#000000';
  cctx.fillRect(0, 0, size, size);

  const strokeWrappedPolyline = (
    targetCtx: CanvasRenderingContext2D,
    pts: Array<[number, number]>,
    width: number,
    style: string
  ) => {
    targetCtx.strokeStyle = style;
    targetCtx.lineWidth = width;
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';
    for (const ox of offsets) {
      for (const oy of offsets) {
        targetCtx.beginPath();
        targetCtx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (let k = 1; k < pts.length; k++) {
          targetCtx.lineTo(pts[k][0] + ox, pts[k][1] + oy);
        }
        targetCtx.stroke();
      }
    }
  };

  const drawCrackBranch = (
    startX: number,
    startY: number,
    angle: number,
    steps: number,
    stepLen: number,
    depth: number
  ) => {
    const pts: Array<[number, number]> = [[startX, startY]];
    let x = startX;
    let y = startY;
    let a = angle;
    for (let s = 0; s < steps; s++) {
      a += (rand() - 0.5) * (depth === 0 ? 0.58 : 0.85);
      x += Math.cos(a) * stepLen;
      y += Math.sin(a) * stepLen;
      pts.push([x, y]);

      if (depth < 2 && s > 1 && s < steps - 1 && rand() < (depth === 0 ? 0.34 : 0.24)) {
        const forkDir = rand() < 0.5 ? 1 : -1;
        const forkAngle = a + forkDir * (0.48 + rand() * 0.78);
        drawCrackBranch(
          x,
          y,
          forkAngle,
          Math.max(4, Math.floor(steps * 0.48)),
          stepLen * 0.78,
          depth + 1
        );
      }
    }

    // Soft spalled shoulder halo around major cracks
    if (depth === 0) {
      strokeWrappedPolyline(cctx, pts, 4.6 + rand() * 1.8, 'rgba(255, 0, 0, 0.28)');
    }
    // Crisp dark crack core
    const coreWidth = depth === 0 ? 1.85 + rand() * 0.95 : depth === 1 ? 1.2 + rand() * 0.6 : 0.8 + rand() * 0.35;
    const coreAlpha = depth === 0 ? 0.94 : depth === 1 ? 0.78 : 0.56;
    strokeWrappedPolyline(cctx, pts, coreWidth, `rgba(255, 0, 0, ${coreAlpha.toFixed(2)})`);
  };

  // Primary longitudinal & transverse road-stress cracks
  const primaryCracks = 12;
  for (let i = 0; i < primaryCracks; i++) {
    const startX = rand() * size;
    const startY = ((i + 0.15 + rand() * 0.7) / primaryCracks) * size;
    const isLongitudinal = rand() < 0.62;
    const baseAngle = isLongitudinal
      ? Math.PI * 0.5 + (rand() - 0.5) * 0.42
      : (rand() - 0.5) * 0.55;
    drawCrackBranch(startX, startY, baseAngle, 10 + Math.floor(rand() * 12), 6.5 + rand() * 6.5, 0);
  }

  // Clustered alligator/fatigue crack webs (polygonal interconnected crazing)
  for (let c = 0; c < 4; c++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const nodes: Array<[number, number]> = [];
    const nodeCount = 7 + Math.floor(rand() * 5);
    for (let k = 0; k < nodeCount; k++) {
      const ang = (k / nodeCount) * Math.PI * 2 + (rand() - 0.5) * 0.45;
      const rad = 16 + rand() * 34;
      nodes.push([cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad]);
    }
    for (let k = 0; k < nodes.length; k++) {
      const a = nodes[k];
      const b = nodes[(k + 1) % nodes.length];
      const mid: [number, number] = [
        (a[0] + b[0]) * 0.5 + (rand() - 0.5) * 9,
        (a[1] + b[1]) * 0.5 + (rand() - 0.5) * 9,
      ];
      strokeWrappedPolyline(cctx, [a, mid, b], 1.25 + rand() * 0.55, 'rgba(255, 0, 0, 0.76)');
      if (rand() < 0.65) {
        const spokeMid: [number, number] = [
          (cx + a[0]) * 0.5 + (rand() - 0.5) * 7,
          (cy + a[1]) * 0.5 + (rand() - 0.5) * 7,
        ];
        strokeWrappedPolyline(cctx, [[cx, cy], spokeMid, a], 1.15 + rand() * 0.5, 'rgba(255, 0, 0, 0.70)');
      }
    }
  }

  // 2. G channel canvas: Organic tufted moss cushions, creeping tendrils & lichen colonies
  mctx.fillStyle = '#000000';
  mctx.fillRect(0, 0, size, size);

  const stampWrappedMossBlob = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    rot: number,
    alpha: number
  ) => {
    const rad = Math.max(rx, ry);
    for (const ox of offsets) {
      for (const oy of offsets) {
        const px = x + ox;
        const py = y + oy;
        if (px + rad < -4 || px - rad > size + 4 || py + rad < -4 || py - rad > size + 4) continue;
        mctx.save();
        mctx.translate(px, py);
        mctx.rotate(rot);
        mctx.scale(rx / rad, ry / rad);
        const grad = mctx.createRadialGradient(0, 0, rad * 0.12, 0, 0, rad);
        grad.addColorStop(0.0, `rgba(0, 255, 0, ${alpha.toFixed(2)})`);
        grad.addColorStop(0.62, `rgba(0, 225, 0, ${(alpha * 0.65).toFixed(2)})`);
        grad.addColorStop(1.0, 'rgba(0, 200, 0, 0.0)');
        mctx.fillStyle = grad;
        mctx.beginPath();
        mctx.arc(0, 0, rad, 0, Math.PI * 2);
        mctx.fill();
        mctx.restore();
      }
    }
  };

  // Soft foundational damp moss colonies
  for (let i = 0; i < 95; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 14 + rand() * 34;
    const ry = 16 + rand() * 40;
    stampWrappedMossBlob(x, y, rx, ry, rand() * Math.PI, 0.34 + rand() * 0.34);
  }

  // Dense velvety moss tufts clustered within colonies
  for (let i = 0; i < 480; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 4 + rand() * 12;
    const ry = 4 + rand() * 14;
    stampWrappedMossBlob(x, y, rx, ry, rand() * Math.PI, 0.35 + rand() * 0.45);
  }

  // Fine granular bryophyte moss texture & tiny lichen flecks
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.0 + rand() * 2.6;
    const gVal = 150 + Math.floor(rand() * 105);
    mctx.fillStyle = `rgba(0, ${gVal}, 0, ${(0.35 + rand() * 0.45).toFixed(2)})`;
    mctx.beginPath();
    mctx.arc(x, y, r, 0, Math.PI * 2);
    mctx.fill();
  }

  // 3. B channel canvas: Thermoplastic lane marking paint integrity & tire-scuff erosion
  fctx.fillStyle = 'rgb(0, 0, 232)';
  fctx.fillRect(0, 0, size, size);

  // Broad patchy sun-bleaching & weathered erosion pockets (lower B -> fades/chips earlier)
  for (let i = 0; i < 140; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 10 + rand() * 26;
    const ry = 18 + rand() * 52;
    const rad = Math.max(rx, ry);
    const darkB = Math.floor(25 + rand() * 95);
    const alpha = 0.25 + rand() * 0.42;
    for (const ox of offsets) {
      for (const oy of offsets) {
        const px = x + ox;
        const py = y + oy;
        if (px + rad < -4 || px - rad > size + 4 || py + rad < -4 || py - rad > size + 4) continue;
        fctx.save();
        fctx.translate(px, py);
        fctx.scale(rx / rad, ry / rad);
        const grad = fctx.createRadialGradient(0, 0, rad * 0.15, 0, 0, rad);
        grad.addColorStop(0.0, `rgba(0, 0, ${darkB}, ${alpha.toFixed(2)})`);
        grad.addColorStop(1.0, `rgba(0, 0, ${darkB}, 0.0)`);
        fctx.fillStyle = grad;
        fctx.beginPath();
        fctx.arc(0, 0, rad, 0, Math.PI * 2);
        fctx.fill();
        fctx.restore();
      }
    }
  }

  // Longitudinal tire-scrub streaks & chipped aggregate micro-flakes that peel paint realistically
  for (let i = 0; i < 360; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 1.5 + rand() * 4.5;
    const h = 14 + rand() * 48;
    const bVal = Math.floor(10 + rand() * 68);
    fctx.fillStyle = `rgba(0, 0, ${bVal}, ${(0.32 + rand() * 0.46).toFixed(2)})`;
    for (const oy of offsets) {
      if (y + oy + h < -2 || y + oy > size + 2) continue;
      fctx.fillRect(x, y + oy, w, h);
    }
  }

  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1.2 + rand() * 3.4;
    const bVal = rand() < 0.7 ? Math.floor(rand() * 55) : 235 + Math.floor(rand() * 20);
    fctx.fillStyle = `rgba(0, 0, ${bVal}, 0.58)`;
    fctx.fillRect(x, y, s, s * (0.9 + rand() * 1.4));
  }

  // Pack the 3 orthogonal channels cleanly into RGB (A = 255)
  const cData = cctx.getImageData(0, 0, size, size).data;
  const mData = mctx.getImageData(0, 0, size, size).data;
  const fData = fctx.getImageData(0, 0, size, size).data;
  const outImg = octx.createImageData(size, size);
  const oData = outImg.data;
  for (let i = 0; i < oData.length; i += 4) {
    oData[i] = cData[i];         // R = branching & alligator cracks
    oData[i + 1] = mData[i + 1]; // G = tufted moss & lichen density
    oData[i + 2] = fData[i + 2]; // B = marking paint integrity / scuff mask
    oData[i + 3] = 255;
  }
  octx.putImageData(outImg, 0, 0);

  return configureTexture(outCanvas, false, aniso, 1, 1);
}

function buildGrassTextures(aniso: number) {
  const [c, ctx] = makeCanvas(512, 512);
  const [bc, bctx] = makeCanvas(512, 512);
  const rand = seededRand(202);

  // Bright neutral-tinted canvas so vertex colors tint farmland cleanly
  ctx.fillStyle = '#c8d9b0';
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);

  // Painterly stylized meadow strokes matching the lush sunlit grass references
  for (let i = 0; i < 4200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const len = 6 + rand() * 14;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 0.7;
    const shade = Math.floor(178 + rand() * 58);
    ctx.strokeStyle = `rgba(${shade - 10}, ${Math.min(255, shade + 12)}, ${shade - 28}, 0.35)`;
    ctx.lineWidth = 1.2 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();

    const bv = Math.floor(105 + rand() * 60);
    bctx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bctx.lineWidth = 1.5;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bctx.stroke();
  }

  return {
    grassMap: configureTexture(c, true, aniso, 44, 44),
    grassBump: configureTexture(bc, false, aniso, 44, 44),
  };
}

/**
 * Seamless high-detail meadow grass blade albedo & bump textures for Medium/High presets.
 * Layered dark thatch pockets, curved directional grass blades, sunlit blade tips, and clover flecks
 * keep neutral-bright average luminance so terrain vertex colors tint fields vibrantly.
 */
function buildGrassDetailTextures(aniso: number) {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const [bc, bctx] = makeCanvas(S, S);
  const rand = seededRand(247);

  // Neutral-warm shaded turf base (lets meadow, clover & golden wheat vertex colors shine cleanly)
  ctx.fillStyle = '#aebf94';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#3c3c3c';
  bctx.fillRect(0, 0, S, S);

  // Helper to stamp seamlessly across tile boundaries
  const wrapOffsets = (x: number, y: number, margin: number): Array<[number, number]> => {
    const xs = [0];
    const ys = [0];
    if (x < margin) xs.push(S);
    if (x > S - margin) xs.push(-S);
    if (y < margin) ys.push(S);
    if (y > S - margin) ys.push(-S);
    const out: Array<[number, number]> = [];
    for (const ox of xs) {
      for (const oy of ys) out.push([ox, oy]);
    }
    return out;
  };

  // Soft organic turf clumps & shadowed thatch hollows underneath the grass blades
  for (let i = 0; i < 340; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 10 + rand() * 24;
    const dark = rand() < 0.55;
    const col = dark
      ? `rgba(116, 132, 92, ${0.22 + rand() * 0.22})`
      : `rgba(218, 232, 186, ${0.18 + rand() * 0.22})`;
    const bVal = dark ? 44 : 112;
    for (const [ox, oy] of wrapOffsets(x, y, r + 2)) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
      ctx.fill();

      bctx.fillStyle = `rgba(${bVal},${bVal},${bVal},0.35)`;
      bctx.beginPath();
      bctx.arc(x + ox, y + oy, r * 0.85, 0, Math.PI * 2);
      bctx.fill();
    }
  }

  // Three depth strata of individual curved grass blades (shadow base -> mid blades -> sunlit tips)
  const layers = [
    { count: 2800, lenMin: 7, lenMax: 16, widthMin: 1.5, widthMax: 2.8, shadeMin: 118, shadeMax: 158, bumpMin: 75, bumpMax: 135, alpha: 0.55 },
    { count: 3400, lenMin: 9, lenMax: 20, widthMin: 1.2, widthMax: 2.3, shadeMin: 162, shadeMax: 208, bumpMin: 135, bumpMax: 205, alpha: 0.62 },
    { count: 2200, lenMin: 6, lenMax: 15, widthMin: 0.9, widthMax: 1.7, shadeMin: 212, shadeMax: 248, bumpMin: 195, bumpMax: 252, alpha: 0.58 },
  ];

  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const len = layer.lenMin + rand() * (layer.lenMax - layer.lenMin);
      const ang = -Math.PI * 0.5 + (rand() - 0.5) * 1.45;
      const bend = (rand() - 0.5) * 6.5;
      const ex = x + Math.cos(ang) * len;
      const ey = y + Math.sin(ang) * len;
      const cx = (x + ex) * 0.5 + bend;
      const cy = (y + ey) * 0.5 - Math.abs(bend) * 0.25;

      const s = Math.floor(layer.shadeMin + rand() * (layer.shadeMax - layer.shadeMin));
      const warmTip = rand() * 14;
      const strokeCol = `rgba(${Math.min(255, Math.round(s - 6 + warmTip * 0.6))}, ${Math.min(255, Math.round(s + 10 + warmTip * 0.35))}, ${Math.max(40, Math.round(s - 34))}, ${layer.alpha})`;
      const lw = layer.widthMin + rand() * (layer.widthMax - layer.widthMin);
      const bv = Math.floor(layer.bumpMin + rand() * (layer.bumpMax - layer.bumpMin));
      const bumpCol = `rgb(${bv},${bv},${bv})`;

      for (const [ox, oy] of wrapOffsets(x, y, len + 8)) {
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(cx + ox, cy + oy, ex + ox, ey + oy);
        ctx.stroke();

        bctx.strokeStyle = bumpCol;
        bctx.lineWidth = lw * 0.95;
        bctx.lineCap = 'round';
        bctx.beginPath();
        bctx.moveTo(x + ox, y + oy);
        bctx.quadraticCurveTo(cx + ox, cy + oy, ex + ox, ey + oy);
        bctx.stroke();
      }
    }
  }

  return {
    grassDetailMap: configureTexture(c, true, aniso, 84, 84),
    grassDetailBump: configureTexture(bc, false, aniso, 84, 84),
  };
}

/**
 * Seamless procedural broadleaf oak & hedgerow leaf-cluster albedo & bump textures
 * for Medium/High graphics settings. Multi-layered overlapping pointed leaves with veins
 * and deep canopy crevices give spherical foliage lobes unmistakable leafy relief.
 */
function buildLeafCanopyTextures(aniso: number) {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const [bc, bctx] = makeCanvas(S, S);
  const rand = seededRand(613);

  // Deep shaded interior foliage pockets behind outer leaf clusters
  ctx.fillStyle = '#687a5b';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#181818';
  bctx.fillRect(0, 0, S, S);

  const drawLeaf = (
    targetCtx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    angle: number,
    fillStyle: string | CanvasGradient,
    veinStyle?: string
  ) => {
    targetCtx.save();
    targetCtx.translate(x, y);
    targetCtx.rotate(angle);
    targetCtx.beginPath();
    // Pointed organic broadleaf silhouette (oak/beech style)
    targetCtx.moveTo(-rx, 0);
    targetCtx.bezierCurveTo(-rx * 0.55, -ry * 1.15, rx * 0.45, -ry * 1.05, rx, 0);
    targetCtx.bezierCurveTo(rx * 0.45, ry * 1.05, -rx * 0.55, ry * 1.15, -rx, 0);
    targetCtx.closePath();
    targetCtx.fillStyle = fillStyle;
    targetCtx.fill();

    if (veinStyle) {
      targetCtx.strokeStyle = veinStyle;
      targetCtx.lineWidth = Math.max(0.8, ry * 0.14);
      targetCtx.beginPath();
      targetCtx.moveTo(-rx * 0.85, 0);
      targetCtx.lineTo(rx * 0.78, 0);
      targetCtx.stroke();
    }
    targetCtx.restore();
  };

  // Three overlapping strata of leaves: dark inner -> mid cluster -> bright sunlit outer leaves
  const strata = [
    { count: 420, sizeMin: 15, sizeMax: 28, lumMin: 120, lumMax: 158, bumpMin: 70, bumpMax: 125 },
    { count: 540, sizeMin: 12, sizeMax: 24, lumMin: 168, lumMax: 214, bumpMin: 135, bumpMax: 198 },
    { count: 420, sizeMin: 10, sizeMax: 20, lumMin: 216, lumMax: 250, bumpMin: 202, bumpMax: 252 },
  ];

  for (let layerIdx = 0; layerIdx < strata.length; layerIdx++) {
    const st = strata[layerIdx];
    for (let i = 0; i < st.count; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const rx = st.sizeMin + rand() * (st.sizeMax - st.sizeMin);
      const ry = rx * (0.48 + rand() * 0.24);
      const angle = rand() * Math.PI * 2;

      const lum = st.lumMin + rand() * (st.lumMax - st.lumMin);
      const warm = layerIdx === 2 ? 10 : layerIdx === 1 ? 4 : -4;
      const rCol = Math.min(255, Math.max(60, Math.round(lum - 8 + warm)));
      const gCol = Math.min(255, Math.max(70, Math.round(lum + 10 + warm * 0.4)));
      const bCol = Math.min(255, Math.max(52, Math.round(lum - 24)));
      const shadowR = Math.max(42, rCol - 34);
      const shadowG = Math.max(50, gCol - 30);
      const shadowB = Math.max(36, bCol - 28);
      const veinColor =
        layerIdx >= 1
          ? `rgba(${Math.min(255, rCol + 20)}, ${Math.min(255, gCol + 22)}, ${Math.min(255, bCol + 10)}, 0.42)`
          : undefined;

      const bv = Math.floor(st.bumpMin + rand() * (st.bumpMax - st.bumpMin));
      const bvDark = Math.max(24, bv - 46);

      const margin = rx + 6;
      const xs = [0];
      const ys = [0];
      if (x < margin) xs.push(S);
      if (x > S - margin) xs.push(-S);
      if (y < margin) ys.push(S);
      if (y > S - margin) ys.push(-S);

      for (const ox of xs) {
        for (const oy of ys) {
          const lx = x + ox;
          const ly = y + oy;
          // Soft drop shadow behind each outer leaf for crisp cluster depth
          if (layerIdx >= 1) {
            drawLeaf(ctx, lx + 2.5, ly + 3.2, rx * 0.98, ry * 0.96, angle, 'rgba(38, 48, 32, 0.28)');
          }
          const grad = ctx.createLinearGradient(-rx, -ry, rx, ry);
          grad.addColorStop(0, `rgb(${shadowR}, ${shadowG}, ${shadowB})`);
          grad.addColorStop(0.55, `rgb(${rCol}, ${gCol}, ${bCol})`);
          grad.addColorStop(1, `rgb(${Math.min(255, rCol + 18)}, ${Math.min(255, gCol + 18)}, ${Math.min(255, bCol + 12)})`);
          drawLeaf(ctx, lx, ly, rx, ry, angle, grad, veinColor);

          const bGrad = bctx.createLinearGradient(-rx, 0, rx, 0);
          bGrad.addColorStop(0, `rgb(${bvDark},${bvDark},${bvDark})`);
          bGrad.addColorStop(0.6, `rgb(${bv},${bv},${bv})`);
          bGrad.addColorStop(1, `rgb(${Math.min(255, bv + 16)},${Math.min(255, bv + 16)},${Math.min(255, bv + 16)})`);
          drawLeaf(bctx, lx, ly, rx, ry, angle, bGrad, `rgb(${Math.min(255, bv + 24)},${Math.min(255, bv + 24)},${Math.min(255, bv + 24)})`);
        }
      }
    }
  }

  return {
    leafMap: configureTexture(c, true, aniso, 3, 2),
    leafBump: configureTexture(bc, false, aniso, 3, 2),
  };
}

function buildStoneTextures(aniso: number) {
  const [c, ctx] = makeCanvas(512, 512);
  const [bc, bctx] = makeCanvas(512, 512);
  const rand = seededRand(303);

  // Deep shadow crevices between dry-laid Cotswold limestone slabs
  ctx.fillStyle = '#2d2b26';
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = '#141414';
  bctx.fillRect(0, 0, 512, 512);

  // Hand-stacked irregular horizontal Cotswold limestone courses (varied thickness, wider foundation stones below)
  const courseHeights = [30, 32, 34, 30, 36, 32, 38, 34, 40, 38, 42, 44, 46, 46];
  const totalH = courseHeights.reduce((a, b) => a + b, 0);
  let yCursor = 0;

  // Authentic Cotswold honey-buff, weathered limestone grey, and warm ochre stone tones
  const stoneTones = [
    [186, 174, 148],
    [168, 158, 138],
    [196, 181, 149],
    [152, 148, 138],
    [178, 166, 144],
    [142, 138, 128],
    [202, 188, 158],
  ];

  for (let r = 0; r < courseHeights.length; r++) {
    const rowH = (courseHeights[r] / totalH) * 512;
    const isLowerCourse = r > 9;
    let x = -rand() * 32;
    while (x < 512) {
      const w = (isLowerCourse ? 44 : 28) + rand() * (isLowerCourse ? 54 : 46);
      const h = rowH - 2.5 - rand() * 3.5;
      const base = stoneTones[Math.floor(rand() * stoneTones.length)];
      const jitter = (rand() - 0.5) * 18;
      const sr = Math.min(240, Math.max(85, Math.round(base[0] + jitter)));
      const sg = Math.min(235, Math.max(82, Math.round(base[1] + jitter)));
      const sb = Math.min(220, Math.max(74, Math.round(base[2] + jitter * 0.85)));

      const bx = x + 2;
      const by = yCursor + 1.8 + (rand() - 0.5) * 2.2;
      const bw = Math.max(14, w - 4);
      const bh = Math.max(10, h);

      // Irregular chipped limestone polygon (not a uniform rectangle!)
      const jTL = rand() * 3.5;
      const jTR = rand() * 3.5;
      const jBR = rand() * 3.5;
      const jBL = rand() * 3.5;
      const drawStonePath = (targetCtx: CanvasRenderingContext2D) => {
        targetCtx.beginPath();
        targetCtx.moveTo(bx + jTL, by + rand() * 2);
        targetCtx.lineTo(bx + bw * 0.5, by - 0.8 + rand() * 2.4);
        targetCtx.lineTo(bx + bw - jTR, by + rand() * 2.2);
        targetCtx.lineTo(bx + bw, by + bh * 0.52);
        targetCtx.lineTo(bx + bw - jBR, by + bh - rand() * 2);
        targetCtx.lineTo(bx + bw * 0.48, by + bh + 0.8 - rand() * 2.2);
        targetCtx.lineTo(bx + jBL, by + bh - rand() * 1.8);
        targetCtx.lineTo(bx, by + bh * 0.48);
        targetCtx.closePath();
      };

      // Subtle vertical bevel gradient per stone so each slab reads as 3D sculpted limestone
      const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
      grad.addColorStop(0, `rgb(${Math.min(250, sr + 22)}, ${Math.min(246, sg + 20)}, ${Math.min(235, sb + 16)})`);
      grad.addColorStop(0.55, `rgb(${sr}, ${sg}, ${sb})`);
      grad.addColorStop(1, `rgb(${Math.max(48, sr - 34)}, ${Math.max(45, sg - 32)}, ${Math.max(40, sb - 28)})`);

      ctx.fillStyle = grad;
      drawStonePath(ctx);
      ctx.fill();

      // Bump height per stone (bright proud faces, deep dark dry-laid gaps)
      const bHigh = 158 + Math.floor(rand() * 88);
      const bGrad = bctx.createLinearGradient(bx, by, bx, by + bh);
      bGrad.addColorStop(0, `rgb(${Math.min(255, bHigh + 18)},${Math.min(255, bHigh + 18)},${Math.min(255, bHigh + 18)})`);
      bGrad.addColorStop(0.7, `rgb(${bHigh},${bHigh},${bHigh})`);
      bGrad.addColorStop(1, `rgb(${Math.max(70, bHigh - 55)},${Math.max(70, bHigh - 55)},${Math.max(70, bHigh - 55)})`);
      bctx.fillStyle = bGrad;
      drawStonePath(bctx);
      bctx.fill();

      // Horizontal sedimentary limestone striations inside individual blocks
      if (rand() > 0.35) {
        ctx.strokeStyle = `rgba(60, 54, 42, ${0.12 + rand() * 0.14})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx + 4, by + bh * (0.35 + rand() * 0.3));
        ctx.lineTo(bx + bw - 4, by + bh * (0.35 + rand() * 0.3));
        ctx.stroke();
      }

      x += w;
    }
    yCursor += rowH;
  }

  // Fine stone grain & limestone pores
  for (let i = 0; i < 4500; i++) {
    const gx = rand() * 512;
    const gy = rand() * 512;
    const dark = rand() < 0.55;
    ctx.fillStyle = dark ? 'rgba(42, 38, 30, 0.16)' : 'rgba(245, 238, 220, 0.16)';
    ctx.fillRect(gx, gy, 1.5, 1.5);
  }

  // Natural mossy pockets along lower earth skirt and upper weathered crevices + pale ochre lichen spots
  for (let i = 0; i < 110; i++) {
    const x = rand() * 512;
    const nearBase = rand() < 0.48;
    const y = nearBase ? 430 + rand() * 82 : rand() * 145;
    ctx.fillStyle = `rgba(${72 + Math.floor(rand() * 34)}, ${112 + Math.floor(rand() * 38)}, ${42 + Math.floor(rand() * 20)}, ${nearBase ? 0.55 : 0.45})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 7 + rand() * 18, 4 + rand() * 8, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 65; i++) {
    const x = rand() * 512;
    const y = 30 + rand() * 440;
    ctx.fillStyle = `rgba(${198 + Math.floor(rand() * 24)}, ${192 + Math.floor(rand() * 20)}, ${134 + Math.floor(rand() * 25)}, 0.28)`;
    ctx.beginPath();
    ctx.arc(x, y, 2.5 + rand() * 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dedicated weathered rough-split Cotswold coping stone texture (for upright top stones)
  const [cc, cctx] = makeCanvas(256, 256);
  const [cbc, cbctx] = makeCanvas(256, 256);
  cctx.fillStyle = '#c4baa3';
  cctx.fillRect(0, 0, 256, 256);
  cbctx.fillStyle = '#929292';
  cbctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 1600; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 2 + rand() * 12;
    const h = 1 + rand() * 4;
    const v = 135 + Math.floor(rand() * 75);
    cctx.fillStyle = `rgba(${v + 12}, ${v + 5}, ${v - 14}, 0.24)`;
    cctx.fillRect(x, y, w, h);

    const bv = 90 + Math.floor(rand() * 110);
    cbctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    cbctx.fillRect(x, y, w, h);
  }
  // Subtle moss & pale lichen along coping tops
  for (let i = 0; i < 36; i++) {
    const x = rand() * 256;
    const y = rand() * 90;
    cctx.fillStyle = `rgba(${90 + Math.floor(rand() * 35)}, ${124 + Math.floor(rand() * 34)}, ${52 + Math.floor(rand() * 22)}, 0.36)`;
    cctx.beginPath();
    cctx.ellipse(x, y, 6 + rand() * 14, 4 + rand() * 9, rand() * Math.PI, 0, Math.PI * 2);
    cctx.fill();
  }

  return {
    stoneMap: configureTexture(c, true, aniso, 1.5, 1),
    stoneBump: configureTexture(bc, false, aniso, 1.5, 1),
    copingStoneMap: configureTexture(cc, true, aniso, 1, 1),
    copingStoneBump: configureTexture(cbc, false, aniso, 1, 1),
  };
}

function buildWoodTextures(aniso: number) {
  const [c, ctx] = makeCanvas(256, 256);
  const [bc, bctx] = makeCanvas(256, 256);
  const rand = seededRand(404);

  ctx.fillStyle = '#9c6e44';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    const v = Math.sin(y * 0.18) * 14 + (rand() - 0.5) * 18;
    ctx.fillStyle = `rgb(${Math.floor(152 + v)}, ${Math.floor(108 + v * 0.72)}, ${Math.floor(68 + v * 0.5)})`;
    ctx.fillRect(0, y, 256, 2);

    const bv = Math.floor(128 + v * 1.4);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(0, y, 256, 2);
  }

  return {
    woodMap: configureTexture(c, true, aniso, 1, 1),
    woodBump: configureTexture(bc, false, aniso, 1, 1),
  };
}

/**
 * Seamless high-detail furrowed English oak bark albedo & bump textures for High graphics preset.
 * Layered deep longitudinal fissures, weathered scaly bark plates, transverse cracks, and subtle lichen.
 */
function buildBarkTextures(aniso: number) {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const [bc, bctx] = makeCanvas(S, S);
  const rand = seededRand(509);

  // Deep shadowed bark crevices as base
  ctx.fillStyle = '#2d1e14';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#1c1c1c';
  bctx.fillRect(0, 0, S, S);

  // Broad vertical bark ridges & weathered plates (seamlessly tiled vertically and horizontally)
  const ridgeCount = 26;
  for (let i = 0; i < ridgeCount; i++) {
    const baseX = (i / ridgeCount) * S + (rand() - 0.5) * 10;
    const w = 10 + rand() * 14;
    const wobbleAmp = 3 + rand() * 6;
    const wobbleFreq = 1 + Math.floor(rand() * 3);
    const phase = rand() * Math.PI * 2;
    const tone = rand();
    const rCol = Math.round(78 + tone * 34);
    const gCol = Math.round(56 + tone * 26);
    const bCol = Math.round(38 + tone * 20);
    const bumpH = Math.round(138 + tone * 88);

    for (const ox of [-S, 0, S]) {
      ctx.beginPath();
      bctx.beginPath();
      for (let y = 0; y <= S; y += 16) {
        const t = (y / S) * Math.PI * 2;
        const xOff = Math.sin(t * wobbleFreq + phase) * wobbleAmp;
        const px = baseX + ox + xOff;
        if (y === 0) {
          ctx.moveTo(px, y);
          bctx.moveTo(px, y);
        } else {
          ctx.lineTo(px, y);
          bctx.lineTo(px, y);
        }
      }
      // Sunlit outer ridge flank
      ctx.strokeStyle = `rgb(${rCol}, ${gCol}, ${bCol})`;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Narrower weathered ridge crest highlight
      ctx.strokeStyle = `rgba(${Math.min(255, rCol + 26)}, ${Math.min(255, gCol + 22)}, ${Math.min(255, bCol + 18)}, 0.65)`;
      ctx.lineWidth = w * 0.44;
      ctx.stroke();

      bctx.strokeStyle = `rgb(${bumpH},${bumpH},${bumpH})`;
      bctx.lineWidth = w * 0.92;
      bctx.lineCap = 'round';
      bctx.stroke();

      bctx.strokeStyle = `rgb(${Math.min(255, bumpH + 30)},${Math.min(255, bumpH + 30)},${Math.min(255, bumpH + 30)})`;
      bctx.lineWidth = w * 0.36;
      bctx.stroke();
    }
  }

  // Deep irregular dark vertical bark furrows & fissures
  for (let i = 0; i < 64; i++) {
    const x0 = rand() * S;
    const y0 = rand() * S;
    const len = 65 + rand() * 180;
    const drift = (rand() - 0.5) * 16;
    const lw = 1.6 + rand() * 3.8;

    for (const oy of [-S, 0, S]) {
      ctx.strokeStyle = `rgba(26, 16, 10, ${(0.55 + rand() * 0.35).toFixed(2)})`;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x0, y0 + oy);
      ctx.quadraticCurveTo(x0 + drift * 0.6, y0 + oy + len * 0.5, x0 + drift, y0 + oy + len);
      ctx.stroke();

      bctx.strokeStyle = 'rgb(18,18,18)';
      bctx.lineWidth = lw * 1.1;
      bctx.beginPath();
      bctx.moveTo(x0, y0 + oy);
      bctx.quadraticCurveTo(x0 + drift * 0.6, y0 + oy + len * 0.5, x0 + drift, y0 + oy + len);
      bctx.stroke();
    }
  }

  // Transverse weathered bark plate cracks & fine organic fibrous grain
  for (let i = 0; i < 420; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const w = 6 + rand() * 18;
    const h = 1.0 + rand() * 2.2;
    ctx.fillStyle = rand() < 0.65 ? 'rgba(30, 19, 12, 0.45)' : 'rgba(136, 112, 86, 0.28)';
    ctx.fillRect(x, y, w, h);

    const bv = rand() < 0.65 ? 36 : 190;
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.4)`;
    bctx.fillRect(x, y, w, h);
  }

  // Subtle pale sage lichen & woodland moss flecks nestled on older bark plates
  for (let i = 0; i < 48; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rx = 4 + rand() * 10;
    const ry = 3 + rand() * 8;
    ctx.fillStyle =
      rand() < 0.55
        ? `rgba(${96 + Math.floor(rand() * 28)}, ${118 + Math.floor(rand() * 28)}, ${72 + Math.floor(rand() * 20)}, 0.30)`
        : `rgba(${132 + Math.floor(rand() * 26)}, ${134 + Math.floor(rand() * 24)}, ${106 + Math.floor(rand() * 22)}, 0.24)`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  return {
    barkMap: configureTexture(c, true, aniso, 2, 2),
    barkBump: configureTexture(bc, false, aniso, 2, 2),
  };
}

/**
 * Transparent alpha decal texture of scattered windblown fallen oak leaves, tiny twigs,
 * and road shoulder grit for occasional debris patches on the High graphics preset.
 */
function buildRoadDebrisTexture(aniso: number): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const rand = seededRand(719);

  ctx.clearRect(0, 0, S, S);

  // Faint dusty brown grit & damp leaf litter wash inside organic soft core
  for (let i = 0; i < 42; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 86;
    const x = S * 0.5 + Math.cos(ang) * dist;
    const y = S * 0.5 + Math.sin(ang) * dist;
    const r = 8 + rand() * 20;
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, 'rgba(72, 54, 34, 0.22)');
    g.addColorStop(1, 'rgba(72, 54, 34, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tiny dark snapped twigs & bark slivers
  for (let i = 0; i < 22; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 94;
    const x = S * 0.5 + Math.cos(ang) * dist;
    const y = S * 0.5 + Math.sin(ang) * dist;
    const len = 10 + rand() * 22;
    const dir = rand() * Math.PI * 2;
    ctx.strokeStyle = `rgba(${56 + Math.floor(rand() * 28)}, ${39 + Math.floor(rand() * 20)}, ${24 + Math.floor(rand() * 14)}, 0.78)`;
    ctx.lineWidth = 1.4 + rand() * 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(dir) * len, y + Math.sin(dir) * len);
    ctx.stroke();
  }

  // Scattered fallen countryside leaves (russet brown, golden ochre, weathered bronze, olive-green)
  const leafColors = [
    [138, 88, 38],
    [164, 118, 44],
    [112, 74, 34],
    [94, 102, 46],
    [152, 96, 46],
    [82, 62, 34],
    [182, 138, 56],
  ];

  for (let i = 0; i < 88; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.pow(rand(), 0.72) * 104;
    const x = S * 0.5 + Math.cos(ang) * dist;
    const y = S * 0.5 + Math.sin(ang) * dist;
    const rx = 5.5 + rand() * 7.5;
    const ry = rx * (0.45 + rand() * 0.25);
    const rot = rand() * Math.PI * 2;
    const base = leafColors[Math.floor(rand() * leafColors.length)];
    const jitter = (rand() - 0.5) * 20;
    const rCol = Math.min(255, Math.max(30, Math.round(base[0] + jitter)));
    const gCol = Math.min(255, Math.max(28, Math.round(base[1] + jitter)));
    const bCol = Math.min(255, Math.max(18, Math.round(base[2] + jitter * 0.7)));

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);

    // Subtle ground contact shadow beneath each fallen leaf
    ctx.fillStyle = 'rgba(24, 18, 12, 0.32)';
    ctx.beginPath();
    ctx.ellipse(1.5, 1.8, rx * 0.95, ry * 0.95, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pointed leaf silhouette
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.bezierCurveTo(-rx * 0.45, -ry * 1.15, rx * 0.45, -ry * 1.05, rx, 0);
    ctx.bezierCurveTo(rx * 0.45, ry * 1.05, -rx * 0.45, ry * 1.15, -rx, 0);
    ctx.closePath();
    ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, 0.92)`;
    ctx.fill();

    // Delicate midrib vein
    ctx.strokeStyle = `rgba(${Math.max(20, rCol - 35)}, ${Math.max(18, gCol - 32)}, ${Math.max(12, bCol - 24)}, 0.55)`;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.85, 0);
    ctx.lineTo(rx * 0.75, 0);
    ctx.stroke();
    ctx.restore();
  }

  // Fine brown soil grit dots
  for (let i = 0; i < 160; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 106;
    const x = S * 0.5 + Math.cos(ang) * dist;
    const y = S * 0.5 + Math.sin(ang) * dist;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(66, 48, 30, 0.58)' : 'rgba(132, 106, 72, 0.5)';
    ctx.fillRect(x, y, 1.8 + rand() * 2.2, 1.8 + rand() * 2.2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural golden hay bale textures:
 * - Curved side surface: dense circumferential straw lines/strands + taut sisal baling-twine grooves
 * - Circular end faces: crisp multi-turn rolled Archimedean hay spiral + tangential straw texture
 */
function buildHayBaleTextures(aniso: number) {
  const S = 512;
  const rand = seededRand(827);

  // 1. Curved side surface (u wraps around circumference, v runs along bale length)
  const [sc, sctx] = makeCanvas(S, S);
  const [sbc, sbctx] = makeCanvas(S, S);

  sctx.fillStyle = '#cfa34a';
  sctx.fillRect(0, 0, S, S);
  sbctx.fillStyle = '#787878';
  sbctx.fillRect(0, 0, S, S);

  // Broad subtle horizontal golden straw compression bands
  for (let y = 0; y < S; y += 6) {
    const shade = (rand() - 0.5) * 26;
    sctx.fillStyle = `rgba(${Math.round(208 + shade)}, ${Math.round(166 + shade * 0.85)}, ${Math.round(76 + shade * 0.55)}, 0.45)`;
    sctx.fillRect(0, y, S, 6);
  }

  // Dense circumferential straw lines & compressed reed streaks (wrapped horizontally for seamless cylinder seam)
  for (let i = 0; i < 1900; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const len = 32 + rand() * 140;
    const slant = (rand() - 0.5) * 4.5;
    const lw = 1.0 + rand() * 2.4;
    const bright = rand();
    const col =
      bright < 0.32
        ? `rgba(${136 + Math.floor(rand() * 24)}, ${98 + Math.floor(rand() * 20)}, ${34 + Math.floor(rand() * 16)}, 0.56)`
        : bright < 0.72
          ? `rgba(${206 + Math.floor(rand() * 28)}, ${166 + Math.floor(rand() * 26)}, ${72 + Math.floor(rand() * 22)}, 0.62)`
          : `rgba(${238 + Math.floor(rand() * 16)}, ${206 + Math.floor(rand() * 24)}, ${114 + Math.floor(rand() * 26)}, 0.62)`;
    const bVal = bright < 0.32 ? 46 + Math.floor(rand() * 34) : 148 + Math.floor(rand() * 94);

    for (const ox of [-S, 0, S]) {
      if (x + ox + len < -10 || x + ox > S + 10) continue;
      sctx.strokeStyle = col;
      sctx.lineWidth = lw;
      sctx.beginPath();
      sctx.moveTo(x + ox, y);
      sctx.lineTo(x + ox + len, y + slant);
      sctx.stroke();

      sbctx.strokeStyle = `rgb(${bVal},${bVal},${bVal})`;
      sbctx.lineWidth = lw;
      sbctx.beginPath();
      sbctx.moveTo(x + ox, y);
      sbctx.lineTo(x + ox + len, y + slant);
      sbctx.stroke();
    }
  }

  // Taut baling twine / surface wrap lines indented cleanly around the bale
  const twineYs = [78, 198, 314, 434];
  for (const ty of twineYs) {
    // Deep shadow indentation beneath twine
    sctx.fillStyle = 'rgba(84, 56, 20, 0.52)';
    sctx.fillRect(0, ty - 4, S, 9);
    // Sisal cord highlight
    sctx.fillStyle = 'rgba(142, 102, 46, 0.78)';
    sctx.fillRect(0, ty - 1.5, S, 3);
    sctx.fillStyle = 'rgba(232, 198, 118, 0.42)';
    sctx.fillRect(0, ty - 5.5, S, 2);

    // Matching recessed groove in bump map
    sbctx.fillStyle = 'rgb(24,24,24)';
    sbctx.fillRect(0, ty - 3.5, S, 7);
    sbctx.fillStyle = 'rgb(210,210,210)';
    sbctx.fillRect(0, ty - 6, S, 2.5);
    sbctx.fillRect(0, ty + 3.5, S, 2.5);
  }

  // 2. Flat circular end faces (centered at (256, 256), radius 256) with prominent rolled hay spiral
  const [ec, ectx] = makeCanvas(S, S);
  const [ebc, ebctx] = makeCanvas(S, S);
  const cx = S * 0.5;
  const cy = S * 0.5;

  // Slightly warmer shaded golden core radial gradient
  const endGrad = ectx.createRadialGradient(cx, cy, 8, cx, cy, S * 0.5);
  endGrad.addColorStop(0.0, '#b58634');
  endGrad.addColorStop(0.35, '#cfa248');
  endGrad.addColorStop(0.85, '#dbb358');
  endGrad.addColorStop(1.0, '#a67b2e');
  ectx.fillStyle = endGrad;
  ectx.fillRect(0, 0, S, S);

  ebctx.fillStyle = '#848484';
  ebctx.fillRect(0, 0, S, S);

  // Fine tangential & radial compressed straw flecks across the cut end face
  for (let i = 0; i < 1500; i++) {
    const r = Math.sqrt(rand()) * 252;
    const a = rand() * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    const tang = a + Math.PI * 0.5 + (rand() - 0.5) * 0.42;
    const len = 8 + rand() * 24;
    const bright = rand();

    ectx.strokeStyle =
      bright < 0.35
        ? `rgba(${128 + Math.floor(rand() * 24)}, ${88 + Math.floor(rand() * 22)}, ${28 + Math.floor(rand() * 14)}, 0.52)`
        : bright < 0.72
          ? `rgba(${210 + Math.floor(rand() * 24)}, ${170 + Math.floor(rand() * 24)}, ${76 + Math.floor(rand() * 20)}, 0.58)`
          : `rgba(${242 + Math.floor(rand() * 12)}, ${214 + Math.floor(rand() * 20)}, ${124 + Math.floor(rand() * 22)}, 0.58)`;
    ectx.lineWidth = 1.0 + rand() * 2.1;
    ectx.beginPath();
    ectx.moveTo(x - Math.cos(tang) * len * 0.5, y - Math.sin(tang) * len * 0.5);
    ectx.lineTo(x + Math.cos(tang) * len * 0.5, y + Math.sin(tang) * len * 0.5);
    ectx.stroke();

    const bv = bright < 0.35 ? 58 : 185;
    ebctx.strokeStyle = `rgba(${bv},${bv},${bv},0.5)`;
    ebctx.lineWidth = 1.4;
    ebctx.beginPath();
    ebctx.moveTo(x - Math.cos(tang) * len * 0.5, y - Math.sin(tang) * len * 0.5);
    ebctx.lineTo(x + Math.cos(tang) * len * 0.5, y + Math.sin(tang) * len * 0.5);
    ebctx.stroke();
  }

  // Prominent rolled hay Archimedean spiral (6.5 turns from center to rim)
  const turns = 6.5;
  const maxTheta = turns * Math.PI * 2;
  const maxR = 248;
  const spiralStep = 0.08;

  const strokeSpiral = (
    targetCtx: CanvasRenderingContext2D,
    rOffset: number,
    style: string,
    width: number
  ) => {
    targetCtx.strokeStyle = style;
    targetCtx.lineWidth = width;
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';
    targetCtx.beginPath();
    let started = false;
    for (let theta = 0.35; theta <= maxTheta; theta += spiralStep) {
      const frac = theta / maxTheta;
      const organicWobble = Math.sin(theta * 3.0) * 1.8 + Math.cos(theta * 5.0) * 1.1;
      const r = Math.max(2, frac * maxR + rOffset + organicWobble);
      const px = cx + Math.cos(theta) * r;
      const py = cy + Math.sin(theta) * r;
      if (!started) {
        targetCtx.moveTo(px, py);
        started = true;
      } else {
        targetCtx.lineTo(px, py);
      }
    }
    targetCtx.stroke();
  };

  // Soft wide shadow trough along rolled seam
  strokeSpiral(ectx, 0, 'rgba(96, 66, 22, 0.42)', 10.5);
  // Crisp dark inner spiral crease
  strokeSpiral(ectx, 0, 'rgba(68, 44, 14, 0.78)', 4.2);
  // Sunlit rolled hay lip right beside the spiral crease
  strokeSpiral(ectx, 5.2, 'rgba(246, 218, 132, 0.62)', 3.6);
  // Secondary subtle intermediate fold line halfway between spiral coils
  strokeSpiral(ectx, 15.5, 'rgba(132, 94, 34, 0.28)', 2.2);

  // Matching spiral bump valleys & ridges so sunlight catches the rolled end cleanly
  strokeSpiral(ebctx, 0, 'rgb(20,20,20)', 7.5);
  strokeSpiral(ebctx, 5.2, 'rgb(232,232,232)', 5.5);

  // Tightly wound center eye shadow
  ectx.fillStyle = 'rgba(72, 48, 16, 0.72)';
  ectx.beginPath();
  ectx.arc(cx, cy, 7.5, 0, Math.PI * 2);
  ectx.fill();
  ebctx.fillStyle = 'rgb(24,24,24)';
  ebctx.beginPath();
  ebctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ebctx.fill();

  const hayEndMap = new THREE.CanvasTexture(ec);
  hayEndMap.wrapS = THREE.ClampToEdgeWrapping;
  hayEndMap.wrapT = THREE.ClampToEdgeWrapping;
  hayEndMap.colorSpace = THREE.SRGBColorSpace;
  hayEndMap.anisotropy = aniso;
  hayEndMap.needsUpdate = true;

  const hayEndBump = new THREE.CanvasTexture(ebc);
  hayEndBump.wrapS = THREE.ClampToEdgeWrapping;
  hayEndBump.wrapT = THREE.ClampToEdgeWrapping;
  hayEndBump.anisotropy = aniso;
  hayEndBump.needsUpdate = true;

  return {
    haySideMap: configureTexture(sc, true, aniso, 1, 1),
    haySideBump: configureTexture(sbc, false, aniso, 1, 1),
    hayEndMap,
    hayEndBump,
  };
}

function buildGaugeDialTexture(
  aniso: number,
  title: string,
  unit: string,
  maxVal: number,
  step: number,
  redlineFrom?: number
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  // Classic cream-ivory British touring dial face
  ctx.fillStyle = '#1b1f1c';
  ctx.fillRect(0, 0, 256, 256);

  ctx.beginPath();
  ctx.arc(cx, cy, 118, 0, Math.PI * 2);
  ctx.fillStyle = '#f5f0e1';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#313732';
  ctx.stroke();

  // Inner subtle ring
  ctx.beginPath();
  ctx.arc(cx, cy, 102, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(34, 42, 36, 0.22)';
  ctx.stroke();

  const startAng = Math.PI * 0.75;
  const endAng = Math.PI * 2.25;

  // Redline arc if tachometer
  if (redlineFrom !== undefined) {
    const rStart = startAng + (redlineFrom / maxVal) * (endAng - startAng);
    ctx.beginPath();
    ctx.arc(cx, cy, 94, rStart, endAng);
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#c83e2b';
    ctx.stroke();
  }

  // Ticks and labels
  const totalSteps = maxVal / step;
  for (let i = 0; i <= totalSteps * 2; i++) {
    const frac = i / (totalSteps * 2);
    const ang = startAng + frac * (endAng - startAng);
    const isMajor = i % 2 === 0;
    const rOut = 100;
    const rIn = isMajor ? 84 : 91;

    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
    ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
    ctx.lineWidth = isMajor ? 3 : 1.5;
    ctx.strokeStyle = '#1c241e';
    ctx.stroke();

    if (isMajor) {
      const val = Math.round((i / 2) * step);
      const tx = cx + Math.cos(ang) * 68;
      const ty = cy + Math.sin(ang) * 68;
      ctx.font = 'bold 17px "JetBrains Mono", monospace';
      ctx.fillStyle = '#1c241e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(val), tx, ty);
    }
  }

  ctx.font = 'bold 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#47534a';
  ctx.textAlign = 'center';
  ctx.fillText(title, cx, cy - 26);

  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillStyle = '#6c776e';
  ctx.fillText(unit, cx, cy + 56);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function buildContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(12, 20, 14, 0.62)');
  grad.addColorStop(0.55, 'rgba(12, 20, 14, 0.28)');
  grad.addColorStop(1, 'rgba(12, 20, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createSignboardTexture(label: string, accentHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(384, 128);
  // Stylized rounded cream signboard with generous horizontal width for long village names
  ctx.fillStyle = '#f4efe2';
  ctx.beginPath();
  ctx.roundRect(8, 8, 368, 112, 22);
  ctx.fill();

  ctx.lineWidth = 7;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  const maxTextWidth = 324;
  let fontSize = 54;
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  while (fontSize > 24 && ctx.measureText(label).width > maxTextWidth) {
    fontSize -= 2;
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  }
  ctx.fillStyle = accentHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 192, 66, maxTextWidth);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createDistanceMarkerTexture(
  remainingMeters: number,
  checkpointLabel: string,
  accentHex: string,
  anisotropy = 4
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 320);

  // Dark forged iron outer trim backing
  ctx.fillStyle = '#252b27';
  ctx.fillRect(0, 0, 256, 320);

  // Cream-ivory British touring enamel plate with rounded corners
  ctx.fillStyle = '#f6f1e4';
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 304, 18);
  ctx.fill();

  // Subtle inner weathered border stroke
  ctx.lineWidth = 6;
  ctx.strokeStyle = accentHex;
  ctx.beginPath();
  ctx.roundRect(14, 14, 228, 292, 14);
  ctx.stroke();

  // Top color-coded checkpoint header banner
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(17, 17, 222, 66, [11, 11, 0, 0]);
  ctx.fillStyle = accentHex;
  ctx.fill();
  ctx.restore();

  // Subtle corner rivet bolts
  ctx.fillStyle = '#2d3530';
  for (const [bx, by] of [
    [28, 28],
    [228, 28],
    [28, 292],
    [228, 292],
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Upcoming checkpoint name inside header band — auto-fit cleanly between corner rivets
  const headerMaxWidth = 178;
  let headerFontSize = 28;
  ctx.font = `800 ${headerFontSize}px "Plus Jakarta Sans", sans-serif`;
  while (headerFontSize > 15 && ctx.measureText(checkpointLabel).width > headerMaxWidth) {
    headerFontSize -= 1;
    ctx.font = `800 ${headerFontSize}px "Plus Jakarta Sans", sans-serif`;
  }
  ctx.fillStyle = '#f8f5ec';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(checkpointLabel, 128, 51, headerMaxWidth);

  // Subtle "NEXT CHECKPOINT" eyebrow label
  ctx.font = '700 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#5a665d';
  ctx.fillText('CHECKPOINT IN', 128, 108);

  // Bold, high-contrast countdown numeral legible from 35m+ away
  ctx.font = '800 84px "JetBrains Mono", monospace';
  ctx.fillStyle = '#17211b';
  ctx.fillText(String(remainingMeters), 128, 170);

  // Crisp unit label ("METRES" / "m")
  ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = accentHex;
  ctx.fillText('METRES', 128, 226);

  // Classic cycling/touring countdown bars at bottom (4 bars 150m, 3 bars 100m, 2 bars 50m, 1 bold bar 25m)
  const barCount =
    remainingMeters >= 150 ? 4 : remainingMeters >= 100 ? 3 : remainingMeters >= 50 ? 2 : 1;
  const barGap = 12;
  const totalBarWidth = 176;
  const barWidth = (totalBarWidth - barGap * (barCount - 1)) / barCount;
  const startX = (256 - totalBarWidth) * 0.5;
  ctx.fillStyle = accentHex;
  for (let b = 0; b < barCount; b++) {
    ctx.beginPath();
    ctx.roundRect(startX + b * (barWidth + barGap), 258, barWidth, 24, 5);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural organic multi-lobed puddle basin depth mask encoded in RGBA.
 * Alpha encodes normalized basin depth (1.0 in the deepest center core, tapering smoothly
 * through undulating lobes to 0.0 inside the canvas boundary) so dynamic puddles can
 * expand outward from their center as rainwater accumulates.
 */
function buildPuddleMaskTexture(aniso: number): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const rand = seededRand(941);
  ctx.clearRect(0, 0, S, S);

  const img = ctx.createImageData(S, S);
  const data = img.data;

  // Deterministic angular harmonic phases for natural irregular puddle shoreline
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;

  for (let y = 0; y < S; y++) {
    const ny = (y - S * 0.5) / (S * 0.5);
    for (let x = 0; x < S; x++) {
      const nx = (x - S * 0.5) / (S * 0.5);
      const r = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);

      // Multi-lobed organic puddle silhouette (stays well inside r < 0.94 so no quad edges appear)
      const lobeRadius =
        0.74 +
        0.09 * Math.sin(ang * 2 + p1) +
        0.065 * Math.cos(ang * 3 - p2) +
        0.045 * Math.sin(ang * 5 + p3) +
        0.025 * Math.cos(ang * 7 - p4);

      const normDist = r / Math.max(0.25, lobeRadius);
      const idx = (y * S + x) * 4;
      if (normDist >= 1.0) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
      } else {
        // Smooth basin depth curve: 1.0 at center core, tapering to 0.0 at shoreline
        const depth = Math.pow(1.0 - normDist * normDist, 1.35);
        data[idx] = 195;
        data[idx + 1] = 212;
        data[idx + 2] = 228;
        data[idx + 3] = Math.min(255, Math.max(0, Math.round(depth * 255)));
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Three distinct vertically-seamless RGBA transition textures designed to straddle
 * the road dirt-to-grass boundary (u=0 inner dirt side -> u=0.45 seam -> u=1 outer grass side)
 * and blend together irregularly in world space so no straight seam or repeating pattern appears:
 * 1) vergeBlendGrassMap: encroaching meadow grass tufts, feathery blades & clover clusters
 * 2) vergeBlendDirtMap: loose brown loam wash, sandy ochre silt trails & scattered gravel grit
 * 3) vergeBlendMossMap: patchy olive moss cushions, dry straw wisps & weathered mud-turf speckles
 */
function buildVergeBlendTextures(aniso: number) {
  const S = 512;

  const configureVergeTex = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    return tex;
  };

  const stampWrapped = (
    y: number,
    margin: number,
    drawFn: (oy: number) => void
  ) => {
    drawFn(0);
    if (y < margin) drawFn(S);
    if (y > S - margin) drawFn(-S);
  };

  // --- Texture 1: Encroaching Grass Tufts & Clover Clusters ---
  const [gc, gctx] = makeCanvas(S, S);
  const gRand = seededRand(1103);
  gctx.clearRect(0, 0, S, S);

  // Irregular undulating green turf base spilling from grass side (x=S) across seam (x≈210)
  for (let i = 0; i < 240; i++) {
    const y = gRand() * S;
    const wave =
      Math.sin((y / S) * Math.PI * 2 * 2 + 0.4) * 38 +
      Math.sin((y / S) * Math.PI * 2 * 5 - 1.1) * 24 +
      Math.cos((y / S) * Math.PI * 2 * 7 + 2.2) * 16;
    const xCenter = 248 + wave + (gRand() - 0.35) * 135;
    const rx = 24 + gRand() * 52;
    const ry = 22 + gRand() * 48;
    const alpha = 0.24 + gRand() * 0.34;
    const rCol = 62 + Math.floor(gRand() * 36);
    const gCol = 108 + Math.floor(gRand() * 44);
    const bCol = 34 + Math.floor(gRand() * 22);

    stampWrapped(y, ry + 8, (oy) => {
      const grad = gctx.createRadialGradient(xCenter, y + oy, rx * 0.12, xCenter, y + oy, Math.max(rx, ry));
      grad.addColorStop(0, `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(2)})`);
      grad.addColorStop(0.62, `rgba(${rCol - 8}, ${gCol - 10}, ${bCol - 4}, ${(alpha * 0.58).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${rCol - 10}, ${gCol - 12}, ${bCol - 6}, 0)`);
      gctx.fillStyle = grad;
      gctx.beginPath();
      gctx.ellipse(xCenter, y + oy, rx, ry, (gRand() - 0.5) * 0.7, 0, Math.PI * 2);
      gctx.fill();
    });
  }

  // Crisp directional grass blades & creeping clover sprigs reaching onto the dirt verge
  for (let i = 0; i < 2400; i++) {
    const y = gRand() * S;
    const reach = Math.pow(gRand(), 1.35);
    const wave =
      Math.sin((y / S) * Math.PI * 2 * 3 + 0.9) * 34 +
      Math.cos((y / S) * Math.PI * 2 * 6 - 0.6) * 22;
    const x = 92 + wave + reach * 345;
    if (x < 28 || x > S - 24) continue;
    const edgeFade = Math.min(1, (x - 28) / 85) * Math.min(1, (S - 24 - x) / 72);
    const len = 8 + gRand() * 18;
    const ang = -Math.PI + (gRand() - 0.5) * 1.9;
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    const shade = 74 + Math.floor(gRand() * 68);
    const strokeCol = `rgba(${Math.max(38, shade - 18)}, ${Math.min(198, shade + 44)}, ${Math.max(24, shade - 44)}, ${(0.45 + gRand() * 0.42) * edgeFade})`;
    const lw = 1.1 + gRand() * 1.8;

    stampWrapped(y, len + 4, (oy) => {
      gctx.strokeStyle = strokeCol;
      gctx.lineWidth = lw;
      gctx.lineCap = 'round';
      gctx.beginPath();
      gctx.moveTo(x, y + oy);
      gctx.lineTo(ex, ey + oy);
      gctx.stroke();
    });
  }

  // --- Texture 2: Spilling Brown Dirt, Ochre Silt & Fine Gravel ---
  const [dc, dctx] = makeCanvas(S, S);
  const dRand = seededRand(1217);
  dctx.clearRect(0, 0, S, S);

  // Undulating earthy loam & dusty dirt tongues spilling outward onto the grass edge
  for (let i = 0; i < 260; i++) {
    const y = dRand() * S;
    const wave =
      Math.sin((y / S) * Math.PI * 2 * 2 - 1.3) * 42 +
      Math.cos((y / S) * Math.PI * 2 * 4 + 0.7) * 26 +
      Math.sin((y / S) * Math.PI * 2 * 7 + 1.8) * 18;
    const xCenter = 220 + wave + (dRand() - 0.52) * 145;
    const rx = 20 + dRand() * 48;
    const ry = 22 + dRand() * 54;
    const tone = dRand();
    const rCol = tone < 0.4 ? 86 + Math.floor(dRand() * 24) : 118 + Math.floor(dRand() * 28);
    const gCol = tone < 0.4 ? 61 + Math.floor(dRand() * 20) : 89 + Math.floor(dRand() * 24);
    const bCol = tone < 0.4 ? 38 + Math.floor(dRand() * 14) : 58 + Math.floor(dRand() * 18);
    const alpha = 0.28 + dRand() * 0.36;

    stampWrapped(y, ry + 8, (oy) => {
      const grad = dctx.createRadialGradient(xCenter, y + oy, rx * 0.14, xCenter, y + oy, Math.max(rx, ry));
      grad.addColorStop(0, `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(2)})`);
      grad.addColorStop(0.58, `rgba(${rCol}, ${gCol}, ${bCol}, ${(alpha * 0.62).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
      dctx.fillStyle = grad;
      dctx.beginPath();
      dctx.ellipse(xCenter, y + oy, rx, ry, (dRand() - 0.5) * 0.65, 0, Math.PI * 2);
      dctx.fill();
    });
  }

  // Scattered loose gravel pebbles, damp soil crumbs & dusty verge grit
  for (let i = 0; i < 1650; i++) {
    const y = dRand() * S;
    const spread = Math.pow(dRand(), 1.2);
    const wave = Math.sin((y / S) * Math.PI * 2 * 3 - 0.5) * 32;
    const x = 44 + wave + spread * 365;
    if (x < 24 || x > S - 28) continue;
    const edgeFade = Math.min(1, (x - 24) / 70) * Math.min(1, (S - 28 - x) / 90);
    const rad = 1.2 + dRand() * 3.8;
    const lightStone = dRand() < 0.38;
    const style = lightStone
      ? `rgba(${152 + Math.floor(dRand() * 34)}, ${134 + Math.floor(dRand() * 28)}, ${104 + Math.floor(dRand() * 24)}, ${(0.55 * edgeFade).toFixed(2)})`
      : `rgba(${68 + Math.floor(dRand() * 28)}, ${48 + Math.floor(dRand() * 20)}, ${29 + Math.floor(dRand() * 14)}, ${(0.62 * edgeFade).toFixed(2)})`;

    stampWrapped(y, rad + 3, (oy) => {
      dctx.fillStyle = style;
      dctx.beginPath();
      dctx.ellipse(x, y + oy, rad * (0.8 + dRand() * 0.5), rad * 0.85, dRand() * Math.PI, 0, Math.PI * 2);
      dctx.fill();
    });
  }

  // --- Texture 3: Patchy Moss, Dry Thatch & Mud-Turf Mottling ---
  const [mc, mctx] = makeCanvas(S, S);
  const mRand = seededRand(1361);
  mctx.clearRect(0, 0, S, S);

  // Irregular mossy green-olive & damp earthy transition mottling across the center seam
  for (let i = 0; i < 230; i++) {
    const y = mRand() * S;
    const wave =
      Math.cos((y / S) * Math.PI * 2 * 2 + 1.9) * 44 +
      Math.sin((y / S) * Math.PI * 2 * 5 - 0.4) * 24;
    const xCenter = 240 + wave + (mRand() - 0.5) * 140;
    const rx = 18 + mRand() * 44;
    const ry = 20 + mRand() * 46;
    const isMoss = mRand() < 0.56;
    const rCol = isMoss ? 82 + Math.floor(mRand() * 34) : 108 + Math.floor(mRand() * 30);
    const gCol = isMoss ? 112 + Math.floor(mRand() * 36) : 84 + Math.floor(mRand() * 24);
    const bCol = isMoss ? 42 + Math.floor(mRand() * 20) : 50 + Math.floor(mRand() * 18);
    const alpha = 0.24 + mRand() * 0.34;

    stampWrapped(y, ry + 8, (oy) => {
      const grad = mctx.createRadialGradient(xCenter, y + oy, rx * 0.1, xCenter, y + oy, Math.max(rx, ry));
      grad.addColorStop(0, `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(2)})`);
      grad.addColorStop(0.65, `rgba(${rCol}, ${gCol}, ${bCol}, ${(alpha * 0.52).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
      mctx.fillStyle = grad;
      mctx.beginPath();
      mctx.ellipse(xCenter, y + oy, rx, ry, (mRand() - 0.5) * 0.9, 0, Math.PI * 2);
      mctx.fill();
    });
  }

  // Dry golden-ochre thatch wisps & wild verge rootlets bridging soil and turf
  for (let i = 0; i < 1200; i++) {
    const y = mRand() * S;
    const x = 60 + mRand() * (S - 120);
    const edgeFade = Math.min(1, (x - 45) / 85) * Math.min(1, (S - 45 - x) / 85);
    const len = 7 + mRand() * 16;
    const ang = mRand() * Math.PI * 2;
    const dryStraw = mRand() < 0.45;
    const strokeCol = dryStraw
      ? `rgba(${158 + Math.floor(mRand() * 34)}, ${138 + Math.floor(mRand() * 28)}, ${76 + Math.floor(mRand() * 22)}, ${(0.42 * edgeFade).toFixed(2)})`
      : `rgba(${68 + Math.floor(mRand() * 30)}, ${98 + Math.floor(mRand() * 36)}, ${36 + Math.floor(mRand() * 18)}, ${(0.48 * edgeFade).toFixed(2)})`;
    const lw = 1.0 + mRand() * 1.5;

    stampWrapped(y, len + 3, (oy) => {
      mctx.strokeStyle = strokeCol;
      mctx.lineWidth = lw;
      mctx.lineCap = 'round';
      mctx.beginPath();
      mctx.moveTo(x, y + oy);
      mctx.lineTo(x + Math.cos(ang) * len, y + oy + Math.sin(ang) * len);
      mctx.stroke();
    });
  }

  return {
    vergeBlendGrassMap: configureVergeTex(gc),
    vergeBlendDirtMap: configureVergeTex(dc),
    vergeBlendMossMap: configureVergeTex(mc),
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));
  const { roadMap, roadBump } = buildRoadTextures(aniso);
  const roadWearMap = buildRoadWearTexture(aniso);
  const roadAgingMap = buildRoadAgingTexture(aniso);
  const { grassMap, grassBump } = buildGrassTextures(aniso);
  const { grassDetailMap, grassDetailBump } = buildGrassDetailTextures(aniso);
  const { leafMap, leafBump } = buildLeafCanopyTextures(aniso);
  const { stoneMap, stoneBump, copingStoneMap, copingStoneBump } = buildStoneTextures(aniso);
  const { woodMap, woodBump } = buildWoodTextures(aniso);
  const { barkMap, barkBump } = buildBarkTextures(aniso);
  const roadDebrisMap = buildRoadDebrisTexture(aniso);
  const { vergeBlendGrassMap, vergeBlendDirtMap, vergeBlendMossMap } = buildVergeBlendTextures(aniso);
  const { haySideMap, haySideBump, hayEndMap, hayEndBump } = buildHayBaleTextures(aniso);
  const puddleMap = buildPuddleMaskTexture(aniso);
  const speedDialMap = buildGaugeDialTexture(aniso, 'SPEED', 'KM/H', 140, 20);
  const rpmDialMap = buildGaugeDialTexture(aniso, 'TACH', 'x1000', 8, 1, 6.5);
  const contactShadowMap = buildContactShadowTexture();

  return {
    roadMap,
    roadBump,
    roadWearMap,
    roadAgingMap,
    grassMap,
    grassBump,
    grassDetailMap,
    grassDetailBump,
    leafMap,
    leafBump,
    stoneMap,
    stoneBump,
    copingStoneMap,
    copingStoneBump,
    woodMap,
    woodBump,
    barkMap,
    barkBump,
    roadDebrisMap,
    vergeBlendGrassMap,
    vergeBlendDirtMap,
    vergeBlendMossMap,
    haySideMap,
    haySideBump,
    hayEndMap,
    hayEndBump,
    puddleMap,
    speedDialMap,
    rpmDialMap,
    contactShadowMap,
    maxAnisotropy: aniso,
    dispose: () => {
      roadMap.dispose();
      roadBump.dispose();
      roadWearMap.dispose();
      roadAgingMap.dispose();
      grassMap.dispose();
      grassBump.dispose();
      grassDetailMap.dispose();
      grassDetailBump.dispose();
      leafMap.dispose();
      leafBump.dispose();
      stoneMap.dispose();
      stoneBump.dispose();
      copingStoneMap.dispose();
      copingStoneBump.dispose();
      woodMap.dispose();
      woodBump.dispose();
      barkMap.dispose();
      barkBump.dispose();
      roadDebrisMap.dispose();
      vergeBlendGrassMap.dispose();
      vergeBlendDirtMap.dispose();
      vergeBlendMossMap.dispose();
      haySideMap.dispose();
      haySideBump.dispose();
      hayEndMap.dispose();
      hayEndBump.dispose();
      puddleMap.dispose();
      speedDialMap.dispose();
      rpmDialMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
