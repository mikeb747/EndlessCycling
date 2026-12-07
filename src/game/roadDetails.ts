import * as THREE from 'three';
import { ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET, type TrackData } from './track';

/**
 * Matches the 10.5m longitudinal UV repeat of buildRoadMesh so every centerline
 * cat-eye stud lands cleanly in the midpoint gap between painted white center dashes.
 */
export const CAT_EYE_INTERVAL_METERS = 10.5;
export const CENTER_DASH_PERIOD_METERS = 10.5;
/** White painted edge lines sit at ±3.09m; edge cat-eye studs sit snugly just inside at ±3.00m. */
export const EDGE_LINE_LATERAL_OFFSET = 3.09;
export const CAT_EYE_EDGE_LATERAL_OFFSET = 3.0;
/** Effective retro-reflective range of the bike's front Light beam on cat-eye road studs (meters). */
export const CAT_EYE_HEADLIGHT_RANGE_METERS = 72;
/** Vertical clearance of cat-eye horizontal glow pad above road surface (clear of lens top at 0.032m). */
export const CAT_EYE_HALO_PAD_Y = 0.042;
/** Vertical clearance of the road-verge blend ribbon above tarmac surface (Layer 1: +8mm). */
export const VERGE_BLEND_ROAD_CLEARANCE = 0.008;

export type CatEyeRole = 'center' | 'edgeLeft' | 'edgeRight';

export interface CatEyePlacement {
  index: number;
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  lateralOffset: number;
  role: CatEyeRole;
  colorHex: number;
}

export interface CatEyeStudsSystem {
  group: THREE.Group;
  baseMesh: THREE.InstancedMesh;
  lensMesh: THREE.InstancedMesh;
  placements: CatEyePlacement[];
  update: (
    nightGlow: number,
    lightActive: boolean,
    cameraPos?: THREE.Vector3,
    cameraForward?: THREE.Vector3,
    timeOfDay?: number,
    bikeLightPos?: THREE.Vector3,
    bikeLightDir?: THREE.Vector3
  ) => void;
  setDebugHighlight: (enabled: boolean) => void;
  dispose: () => void;
}

export const CAT_EYE_COLORS: Record<CatEyeRole, number> = {
  center: 0xf7fbff, // Crisp retro-reflective white centerline stud
  edgeLeft: 0xff3f34, // UK nearside red edge stud
  edgeRight: 0xffb229, // UK offside amber edge stud
};

/**
 * Returns true between 18:00 and 05:30 (inclusive, wrapping cleanly across midnight)
 * when cat-eye studs glow in response to the bike's front Light beam.
 */
export function isCatEyeHeadlightGlowWindow(rawTimeOfDay: number): boolean {
  const hour = ((rawTimeOfDay % 24) + 24) % 24;
  return hour >= 18.0 || hour <= 5.5;
}

/**
 * Computes subtle retro-reflective glass-bead brightness multiplier for cat-eye studs.
 * Between 18:00 and 05:30 when the bike's front Light is active, studs within the headlight's
 * beam range glow crisply; outside that window or with the light off, they stay subtle glass.
 */
export function computeCatEyeRetroReflectiveIntensity(
  nightGlow: number,
  lightActive: boolean,
  timeOfDay?: number
): number {
  const n = Math.max(0, Math.min(1, nightGlow));
  const inGlowWindow =
    timeOfDay !== undefined ? isCatEyeHeadlightGlowWindow(timeOfDay) : n >= 0.25;
  if (!lightActive || !inGlowWindow) {
    return 0.08 + n * 0.14;
  }
  return 0.85 + n * 0.65;
}

/**
 * Interpolates position, tangent, and right-vector at an exact arc-length `s` along the closed track.
 */
function interpolateTrackAtArcLength(
  track: TrackData,
  rawS: number
): {
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  bankAngle: number;
} {
  const pts = track.points;
  const n = pts.length;
  const total = Math.max(0.001, track.totalLength);
  const s = track.isClosedLoop
    ? ((rawS % total) + total) % total
    : Math.max(0, Math.min(total, rawS));

  // Binary search for segment [i, i+1] containing arc-length s
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].s <= s) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const a = pts[lo];
  const b = track.isClosedLoop ? pts[(lo + 1) % n] : pts[Math.min(n - 1, lo + 1)];
  const segLen = lo === n - 1 && track.isClosedLoop ? total - a.s : b.s - a.s;
  const t = segLen > 1e-5 ? Math.max(0, Math.min(1, (s - a.s) / segLen)) : 0;

  const tx = a.tx + (b.tx - a.tx) * t;
  const ty = a.ty + (b.ty - a.ty) * t;
  const tz = a.tz + (b.tz - a.tz) * t;
  const tLen = Math.hypot(tx, ty, tz) || 1;

  const rx = a.rx + (b.rx - a.rx) * t;
  const rz = a.rz + (b.rz - a.rz) * t;
  const rLen = Math.hypot(rx, rz) || 1;
  const bankAngle = a.bankAngle + (b.bankAngle - a.bankAngle) * t;

  return {
    s,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    tx: tx / tLen,
    ty: ty / tLen,
    tz: tz / tLen,
    rx: rx / rLen,
    rz: rz / rLen,
    bankAngle,
  };
}

/**
 * Deterministically generates regular-interval centerline and road-edge cat-eye stud
 * placements around the track (including superelevation banking on banked corners).
 */
export function generateCatEyePlacements(
  track: TrackData,
  intervalMeters = CAT_EYE_INTERVAL_METERS
): CatEyePlacement[] {
  const step = Math.max(4, intervalMeters);
  const placements: CatEyePlacement[] = [];
  const edgeLimit = Math.min(CAT_EYE_EDGE_LATERAL_OFFSET, ROAD_HALF_WIDTH - 0.9);
  const countAlongLoop = Math.max(1, Math.floor(track.totalLength / step));

  const roles: Array<{ role: CatEyeRole; offset: number }> = [
    { role: 'center', offset: 0 },
    { role: 'edgeLeft', offset: -edgeLimit },
    { role: 'edgeRight', offset: edgeLimit },
  ];

  for (let i = 0; i < countAlongLoop; i++) {
    const s = i * step;
    // Leave tiny breathing margin from the wrap seam so first & last stud never overlap
    if (track.totalLength - s < step * 0.45 && i > 0) continue;

    const sample = interpolateTrackAtArcLength(track, s);
    const tanBank = sample.bankAngle !== 0 ? Math.tan(sample.bankAngle) : 0;
    for (let r = 0; r < roles.length; r++) {
      const { role, offset } = roles[r];
      const bankLift = -offset * tanBank;
      placements.push({
        index: placements.length,
        s: sample.s,
        x: sample.x + sample.rx * offset,
        y: sample.y + bankLift,
        z: sample.z + sample.rz * offset,
        tx: sample.tx,
        ty: sample.ty,
        tz: sample.tz,
        rx: sample.rx,
        rz: sample.rz,
        lateralOffset: offset,
        role,
        colorHex: CAT_EYE_COLORS[role],
      });
    }
  }

  return placements;
}

/**
 * Low-poly beveled cast-iron/rubber UK cat's-eye housing base (~10 triangles).
 * Centered at X=0, Z=0, base sitting flush at Y=0 and rising to Y=0.028m.
 */
function buildCatEyeBaseGeometry(): THREE.BufferGeometry {
  const bw = 0.105; // half-width at base (0.21m total width)
  const bl = 0.122; // half-length at base (0.244m total length)
  const tw = 0.078; // half-width at top cap
  const tl = 0.056; // half-length at top cap
  const h = 0.028; // height above tarmac (2.8cm realistic road stud profile)

  const positions = new Float32Array([
    // Top cap (0..3)
    -tw, h, -tl,
     tw, h, -tl,
     tw, h,  tl,
    -tw, h,  tl,
    // Bottom skirt slightly recessed (-0.004) so stud never floats on slope crests (4..7)
    -bw, -0.004, -bl,
     bw, -0.004, -bl,
     bw, -0.004,  bl,
    -bw, -0.004,  bl,
  ]);

  const indices = [
    // Top
    0, 3, 2, 0, 2, 1,
    // Front ramp (+Z)
    3, 7, 6, 3, 6, 2,
    // Back ramp (-Z)
    1, 5, 4, 1, 4, 0,
    // Right bevel (+X)
    2, 6, 5, 2, 5, 1,
    // Left bevel (-X)
    0, 4, 7, 0, 7, 3,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Proud, unobstructed bi-directional retro-reflective glass prism strips (+Z and -Z)
 * plus a narrow beveled top jewel facet seated cleanly OUTSIDE the housing ramps
 * (guaranteed >= 6mm proud clearance so the base housing never occludes the lens).
 */
function buildCatEyeLensGeometry(): THREE.BufferGeometry {
  const lw = 0.072; // wide dual-prism glass lens bar half-width
  const yBot = 0.009;
  const yTop = 0.032; // slightly proud above housing top (0.028) for grazing visibility
  const zCrest = 0.052;
  const zInner = 0.076; // well proud of base ramp (base ramp at z=0.076 is y=0.0183 < yTop=0.032!)
  const zOuter = 0.112; // well proud of base ramp (base ramp at z=0.112 is y=0.0008 < yBot=0.009!)

  const positions = new Float32Array([
    // +Z facing steep retro-reflective prism face (0..3)
    -lw, yTop,  zInner,
     lw, yTop,  zInner,
     lw, yBot,  zOuter,
    -lw, yBot,  zOuter,
    // -Z facing steep retro-reflective prism face (4..7)
     lw, yTop, -zInner,
    -lw, yTop, -zInner,
    -lw, yBot, -zOuter,
     lw, yBot, -zOuter,
    // +Z top jewel lip so close-up Rider view catches the crisp emissive prism (8..11)
    -lw, 0.0295,  zCrest,
     lw, 0.0295,  zCrest,
     lw, yTop,    zInner,
    -lw, yTop,    zInner,
    // -Z top jewel lip (12..15)
     lw, 0.0295, -zCrest,
    -lw, 0.0295, -zCrest,
    -lw, yTop,   -zInner,
     lw, yTop,   -zInner,
  ]);

  const indices = [
    0, 3, 2, 0, 2, 1,
    4, 7, 6, 4, 6, 5,
    8, 11, 10, 8, 10, 9,
    12, 15, 14, 12, 14, 13,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Dual-plane additive emissive glow sprite geometry for night headlight retro-reflection:
 * 1) A subtle oncoming-facing vertical glare card (catches long-range sightlines down the road)
 * 2) A soft ground-grazing horizontal bloom pad (visible from steeper close-up Rider camera angles)
 */
function buildCatEyeHaloGeometry(): THREE.BufferGeometry {
  const hw = 0.24; // horizontal flare half-width
  const hh = 0.105; // vertical glare half-height
  const cy = 0.055; // centered just above the stud lens
  const padW = 0.26;
  const padL = 0.30;
  const padY = CAT_EYE_HALO_PAD_Y;

  const positions = new Float32Array([
    // Vertical oncoming glare card aligned perpendicular to lane tangent (0..3)
    -hw, cy + hh, 0,
     hw, cy + hh, 0,
     hw, cy - hh * 0.45, 0,
    -hw, cy - hh * 0.45, 0,
    // Horizontal road-grazing emissive light pool pad (4..7)
    -padW, padY, -padL,
     padW, padY, -padL,
     padW, padY,  padL,
    -padW, padY,  padL,
  ]);

  const uvs = new Float32Array([
    0, 1, 1, 1, 1, 0, 0, 0,
    0, 1, 1, 1, 1, 0, 0, 0,
  ]);

  const indices = [
    0, 3, 2, 0, 2, 1,
    4, 7, 6, 4, 6, 5,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds the lightweight InstancedMesh system for all reflective cat-eye road studs
 * around the loop: 1 static housing InstancedMesh + 1 retro-reflective glass lens InstancedMesh
 * (with a night-only additive emissive halo child activated solely when bike lights illuminate studs).
 */
export function createCatEyeStudsSystem(
  track: TrackData,
  shadowsEnabled: boolean
): CatEyeStudsSystem {
  const group = new THREE.Group();
  group.name = 'CatEyeRoadStuds';

  const placements = generateCatEyePlacements(track, CAT_EYE_INTERVAL_METERS);
  const count = placements.length;

  const baseGeo = buildCatEyeBaseGeometry();
  const lensGeo = buildCatEyeLensGeometry();
  const haloGeo = buildCatEyeHaloGeometry();

  // Weathered dark cast-iron & vulcanized rubber stud housing
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x35393e,
    roughness: 0.72,
    metalness: 0.28,
  });

  // Retro-reflective prismatic glass beads responding specifically to the bike front Light between 18:00 & 05:30
  const catEyeUniforms = {
    uCatEyeGlow: { value: 0.08 },
    uCatEyeNight: { value: 0.0 },
    uCatEyeBeamActive: { value: 0.0 },
    uBikeLightPos: { value: new THREE.Vector3(0, 1, 0) },
    uBikeLightDir: { value: new THREE.Vector3(0, -0.03, -1) },
    uBikeLightRange: { value: CAT_EYE_HEADLIGHT_RANGE_METERS },
  };

  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.12,
    metalness: 0.08,
  });
  lensMat.customProgramCacheKey = () => 'cat-eye-retro-lens-v3';
  lensMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCatEyeGlow = catEyeUniforms.uCatEyeGlow;
    shader.uniforms.uCatEyeNight = catEyeUniforms.uCatEyeNight;
    shader.uniforms.uCatEyeBeamActive = catEyeUniforms.uCatEyeBeamActive;
    shader.uniforms.uBikeLightPos = catEyeUniforms.uBikeLightPos;
    shader.uniforms.uBikeLightDir = catEyeUniforms.uBikeLightDir;
    shader.uniforms.uBikeLightRange = catEyeUniforms.uBikeLightRange;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vCatEyeWorldPos;
         varying vec3 vCatEyeWorldNormal;
         varying vec3 vCatEyeColor;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vCatEyeColor = vec3(1.0);
         #ifdef USE_INSTANCING_COLOR
           vCatEyeColor = instanceColor;
         #endif`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vec4 ceWp = modelMatrix * vec4(transformed, 1.0);
         vec3 ceWn = objectNormal;
         #ifdef USE_INSTANCING
           ceWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
           ceWn = mat3(instanceMatrix) * ceWn;
         #endif
         vCatEyeWorldPos = ceWp.xyz;
         vCatEyeWorldNormal = normalize(mat3(modelMatrix) * ceWn);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uCatEyeGlow;
         uniform float uCatEyeNight;
         uniform float uCatEyeBeamActive;
         uniform vec3 uBikeLightPos;
         uniform vec3 uBikeLightDir;
         uniform float uBikeLightRange;
         varying vec3 vCatEyeWorldPos;
         varying vec3 vCatEyeWorldNormal;
         varying vec3 vCatEyeColor;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         vec3 ceToStud = vCatEyeWorldPos - cameraPosition;
         float ceCamDist = length(ceToStud);
         vec3 ceCamDir = ceToStud / max(ceCamDist, 0.001);
         float ceFaceAlign = smoothstep(0.02, 0.48, abs(dot(normalize(vCatEyeWorldNormal), -ceCamDir)));

         // Subtle daytime glass glint
         float ceDaySparkle = (1.0 - uCatEyeNight) * 0.16 * ceFaceAlign * (1.0 - smoothstep(28.0, 74.0, ceCamDist));

         // Bright retro-reflective emissive prism glow when bike front Light is ON between 18:00 & 05:30
         float ceHeadlightGlow = 0.0;
         if (uCatEyeBeamActive > 0.5) {
           vec3 fromLight = vCatEyeWorldPos - uBikeLightPos;
           float lightDist = length(fromLight);
           if (lightDist < uBikeLightRange) {
             vec3 lightDir = fromLight / max(lightDist, 0.001);
             float coneCos = dot(lightDir, normalize(uBikeLightDir));
             float coneMask = smoothstep(0.52, 0.88, coneCos);
             float rangeMask = smoothstep(0.5, 2.2, lightDist) * (1.0 - smoothstep(uBikeLightRange * 0.55, uBikeLightRange, lightDist));
             // High HDR emissive boost so prismatic lenses gleam vividly under ACES tone mapping
             ceHeadlightGlow = uCatEyeGlow * 3.8 * coneMask * rangeMask * (0.62 + 0.38 * ceFaceAlign);
           }
         }

         totalEmissiveRadiance += vCatEyeColor * (ceDaySparkle + ceHeadlightGlow);`
      );
  };

  // Night-only additive emissive glow halo shader (pierces darkness & light fog realistically inside headlight cone)
  const haloMat = new THREE.ShaderMaterial({
    uniforms: {
      uCatEyeGlow: catEyeUniforms.uCatEyeGlow,
      uCatEyeBeamActive: catEyeUniforms.uCatEyeBeamActive,
      uBikeLightPos: catEyeUniforms.uBikeLightPos,
      uBikeLightDir: catEyeUniforms.uBikeLightDir,
      uBikeLightRange: catEyeUniforms.uBikeLightRange,
    },
    vertexShader: `
      varying vec2 vHaloUv;
      varying vec3 vHaloCenterWorld;
      varying vec3 vHaloColor;
      void main() {
        vHaloUv = uv;
        vHaloColor = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vHaloColor = instanceColor;
        #endif
        vec4 centerWp = vec4(0.0, 0.032, 0.0, 1.0);
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          centerWp = instanceMatrix * centerWp;
          wp = instanceMatrix * wp;
        #endif
        centerWp = modelMatrix * centerWp;
        wp = modelMatrix * wp;
        vHaloCenterWorld = centerWp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uCatEyeGlow;
      uniform float uCatEyeBeamActive;
      uniform vec3 uBikeLightPos;
      uniform vec3 uBikeLightDir;
      uniform float uBikeLightRange;
      varying vec2 vHaloUv;
      varying vec3 vHaloCenterWorld;
      varying vec3 vHaloColor;

      void main() {
        if (uCatEyeBeamActive < 0.5) discard;
        vec3 fromLight = vHaloCenterWorld - uBikeLightPos;
        float lightDist = length(fromLight);
        if (lightDist >= uBikeLightRange) discard;

        vec3 lightDir = fromLight / max(lightDist, 0.001);
        float coneCos = dot(lightDir, normalize(uBikeLightDir));
        float coneMask = smoothstep(0.52, 0.88, coneCos);
        if (coneMask < 0.005) discard;

        float rangeMask = smoothstep(0.6, 2.4, lightDist) * (1.0 - smoothstep(uBikeLightRange * 0.48, uBikeLightRange, lightDist));
        vec2 p = vHaloUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 >= 1.0) discard;

        // Bright pinpoint retro-reflective diamond core + soft radiant halo + subtle horizontal sparkle
        float core = exp(-r2 * 15.0) * 1.18;
        float bloom = exp(-r2 * 4.0) * 0.52 * (1.0 - smoothstep(0.12, 1.0, sqrt(r2)));
        float streak = exp(-(p.y * p.y * 26.0 + p.x * p.x * 2.5)) * 0.34 * (1.0 - smoothstep(0.08, 1.0, abs(p.x)));

        float intensity = (core + bloom + streak) * coneMask * rangeMask * clamp(uCatEyeGlow * 0.92, 0.0, 1.85);
        if (intensity < 0.006) discard;

        // Hot luminous white core tint blended into saturated cat-eye color in outer aura
        vec3 glowCol = mix(vHaloColor, vec3(1.0, 0.99, 0.96), clamp(core * 0.55, 0.0, 0.65));
        gl_FragColor = vec4(glowCol * intensity, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
  });

  const baseMesh = new THREE.InstancedMesh(baseGeo, baseMat, count);
  baseMesh.castShadow = false;
  baseMesh.receiveShadow = shadowsEnabled;

  const lensMesh = new THREE.InstancedMesh(lensGeo, lensMat, count);
  lensMesh.castShadow = false;
  lensMesh.receiveShadow = false;

  const haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, count);
  haloMesh.castShadow = false;
  haloMesh.receiveShadow = false;
  haloMesh.renderOrder = 4;
  haloMesh.visible = false;

  const roadUp = new THREE.Vector3(0, 1, 0);
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const p = placements[i];
    fwd.set(p.tx, p.ty, p.tz).normalize();
    right.set(p.rx, 0, p.rz).normalize();
    normal.crossVectors(fwd, right).normalize();
    if (normal.y < 0) normal.negate();
    if (normal.lengthSq() < 0.01) normal.copy(roadUp);
    right.crossVectors(normal, fwd).normalize();

    basis.makeBasis(right, normal, fwd);
    // Sit flush on the road ribbon surface (y + ROAD_SURFACE_OFFSET)
    basis.setPosition(p.x, p.y + ROAD_SURFACE_OFFSET, p.z);

    baseMesh.setMatrixAt(i, basis);
    lensMesh.setMatrixAt(i, basis);
    haloMesh.setMatrixAt(i, basis);
    color.setHex(p.colorHex);
    lensMesh.setColorAt(i, color);
    haloMesh.setColorAt(i, color);
  }

  baseMesh.instanceMatrix.needsUpdate = true;
  lensMesh.instanceMatrix.needsUpdate = true;
  haloMesh.instanceMatrix.needsUpdate = true;
  if (lensMesh.instanceColor) {
    lensMesh.instanceColor.needsUpdate = true;
  }
  if (haloMesh.instanceColor) {
    haloMesh.instanceColor.needsUpdate = true;
  }
  baseMesh.computeBoundingSphere();
  lensMesh.computeBoundingSphere();
  haloMesh.computeBoundingSphere();

  // Parent haloMesh under lensMesh so group stays a clean 2-child hierarchy (baseMesh, lensMesh)
  lensMesh.add(haloMesh);
  group.add(baseMesh, lensMesh);

  function update(
    nightGlow: number,
    lightActive: boolean,
    cameraPos?: THREE.Vector3,
    cameraForward?: THREE.Vector3,
    timeOfDay?: number,
    bikeLightPos?: THREE.Vector3,
    bikeLightDir?: THREE.Vector3
  ) {
    const clampedNight = THREE.MathUtils.clamp(nightGlow, 0, 1);
    const inGlowWindow =
      timeOfDay !== undefined ? isCatEyeHeadlightGlowWindow(timeOfDay) : clampedNight >= 0.25;
    const beamActive = lightActive && inGlowWindow;

    catEyeUniforms.uCatEyeNight.value = clampedNight;
    catEyeUniforms.uCatEyeBeamActive.value = beamActive ? 1.0 : 0.0;
    catEyeUniforms.uCatEyeGlow.value = computeCatEyeRetroReflectiveIntensity(
      clampedNight,
      lightActive,
      timeOfDay
    );
    haloMesh.visible = beamActive;

    if (bikeLightPos) {
      catEyeUniforms.uBikeLightPos.value.copy(bikeLightPos);
    } else if (cameraPos) {
      catEyeUniforms.uBikeLightPos.value.copy(cameraPos);
    }

    if (bikeLightDir && bikeLightDir.lengthSq() > 1e-6) {
      catEyeUniforms.uBikeLightDir.value.copy(bikeLightDir).normalize();
    } else if (cameraForward && cameraForward.lengthSq() > 1e-6) {
      catEyeUniforms.uBikeLightDir.value.copy(cameraForward).normalize();
    }
  }

  function setDebugHighlight(enabled: boolean) {
    if (enabled) {
      baseMat.emissive.setHex(0x22cc55);
      baseMat.emissiveIntensity = 1.35;
      lensMat.emissive.setHex(0x44ff55);
      lensMat.emissiveIntensity = 1.65;
    } else {
      baseMat.emissive.setHex(0x000000);
      baseMat.emissiveIntensity = 1.0;
      lensMat.emissive.setHex(0x000000);
      lensMat.emissiveIntensity = 1.0;
    }
  }

  function dispose() {
    baseGeo.dispose();
    lensGeo.dispose();
    haloGeo.dispose();
    baseMat.dispose();
    lensMat.dispose();
    haloMat.dispose();
  }

  return {
    group,
    baseMesh,
    lensMesh,
    placements,
    update,
    setDebugHighlight,
    dispose,
  };
}

/** Lateral span of the road-dirt-to-grass transition ribbon straddling ±ROAD_HALF_WIDTH. */
export const VERGE_BLEND_INNER_OFFSET = ROAD_HALF_WIDTH - 0.72; // 3.68m (on brown dirt shoulder)
export const VERGE_BLEND_OUTER_OFFSET = ROAD_HALF_WIDTH + 1.24; // 5.64m (out on meadow grass)

/** Prime loop repeat counts so the 3 verge textures wrap seamlessly at s=0 and never repeat regularly together. */
export const VERGE_BLEND_PRIME_REPEATS = [199, 127, 83] as const;

export interface RoadVergeBlendTextures {
  vergeBlendGrassMap: THREE.Texture;
  vergeBlendDirtMap: THREE.Texture;
  vergeBlendMossMap: THREE.Texture;
}

export interface RoadVergeBlendSystem {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  update: (roadWetness: number) => void;
  setDebugHighlight: (enabled: boolean) => void;
  dispose: () => void;
}

/**
 * Builds a single dual-side closed-loop PBR ribbon mesh straddling both left and right
 * road-dirt-to-grass seams, blending 3 distinct procedural transition textures (encroaching
 * grass tufts, spilling dirt/gravel wash, and patchy moss/thatch) via incommensurate prime
 * repeats and world-space FBM domain warping so the straight edge disappears completely.
 */
export function createRoadVergeBlendSystem(
  track: TrackData,
  textures: RoadVergeBlendTextures,
  shadowsEnabled: boolean,
  sampleTerrainMeshY?: (x: number, z: number) => number
): RoadVergeBlendSystem {
  const pts = track.points;
  const n = pts.length;
  const totalLen = Math.max(1, track.totalLength);
  const sampleGround = sampleTerrainMeshY ?? track.groundHeightAt;

  // 4 cross-section stations from inner dirt shoulder -> raised road edge -> sloped embankment -> flush grass verge
  const latStations = [
    { lat: VERGE_BLEND_INNER_OFFSET, u: 0.0 },
    { lat: ROAD_HALF_WIDTH, u: 0.37 },
    { lat: ROAD_HALF_WIDTH + 0.62, u: 0.68 },
    { lat: VERGE_BLEND_OUTER_OFFSET, u: 1.0 },
  ];
  const cols = latStations.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const sideFlags: number[] = [];
  const vergeMossLevels: number[] = [];
  const indices: number[] = [];

  const rowCount = track.isClosedLoop ? n + 1 : n;
  const segCount = track.isClosedLoop ? n : n - 1;

  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const side = sideIdx === 0 ? -1 : 1; // -1 = left verge, +1 = right verge
    const baseVertexOffset = positions.length / 3;

    for (let i = 0; i < rowCount; i++) {
      const p = pts[i % n];
      const s = i === n ? totalLen : p.s;
      const vLoop = s / totalLen; // Exact [0..1] around track for prime repeats
      const tanBank = p.bankAngle !== 0 ? Math.tan(p.bankAngle) : 0;

      for (let j = 0; j < cols; j++) {
        const st = latStations[j];
        const signedLat = side * st.lat;
        const x = p.x + p.rx * signedLat;
        const z = p.z + p.rz * signedLat;
        const groundY = sampleGround(x, z);
        const bankLift = -signedLat * tanBank;
        const roadY = p.y + bankLift + ROAD_SURFACE_OFFSET;

        let y: number;
        if (j === 0) {
          y = roadY + VERGE_BLEND_ROAD_CLEARANCE;
        } else if (j === 1) {
          y = Math.max(roadY + VERGE_BLEND_ROAD_CLEARANCE, groundY + 0.022);
        } else if (j === 2) {
          // Hugs the sloped embankment smoothly between raised road shoulder and flush grass verge
          const bankY = roadY * 0.30 + groundY * 0.70;
          y = Math.max(bankY, groundY) + 0.022;
        } else {
          y = groundY + 0.018;
        }

        positions.push(x, y, z);
        uvs.push(st.u, vLoop);
        sideFlags.push(side);
        vergeMossLevels.push(p.roadAging.edgeMoss);
      }
    }

    for (let i = 0; i < segCount; i++) {
      const rowA = baseVertexOffset + i * cols;
      const rowB = baseVertexOffset + (i + 1) * cols;
      for (let j = 0; j < cols - 1; j++) {
        const a = rowA + j;
        const b = rowA + j + 1;
        const c = rowB + j;
        const d = rowB + j + 1;
        // Guarantee upward (+Y) normals on both left and right sides
        if (side > 0) {
          indices.push(a, b, c, b, d, c);
        } else {
          indices.push(a, c, b, b, c, d);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aVergeSide', new THREE.Float32BufferAttribute(sideFlags, 1));
  geo.setAttribute('aVergeAgingMoss', new THREE.Float32BufferAttribute(vergeMossLevels, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  if (track.isClosedLoop) {
    // Weld start & end loop seam normals on both sides so shading has zero seam at s=0
    const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
    const vertsPerSide = (n + 1) * cols;
    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const sideBase = sideIdx * vertsPerSide;
      for (let j = 0; j < cols; j++) {
        const i0 = sideBase + j;
        const iN = sideBase + n * cols + j;
        const nx = normAttr.getX(i0) + normAttr.getX(iN);
        const ny = normAttr.getY(i0) + normAttr.getY(iN);
        const nz = normAttr.getZ(i0) + normAttr.getZ(iN);
        const len = Math.hypot(nx, ny, nz) || 1;
        normAttr.setXYZ(i0, nx / len, ny / len, nz / len);
        normAttr.setXYZ(iN, nx / len, ny / len, nz / len);
      }
    }
    normAttr.needsUpdate = true;
  }

  const vergeUniforms = {
    uVergeGrassMap: { value: textures.vergeBlendGrassMap },
    uVergeDirtMap: { value: textures.vergeBlendDirtMap },
    uVergeMossMap: { value: textures.vergeBlendMossMap },
    uVergeWetness: { value: 0.0 },
    uVergeDebugHighlight: { value: 0.0 },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
    roughness: 0.92,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const [repA, repB, repC] = VERGE_BLEND_PRIME_REPEATS;
  const isWinterVerge = track.routeId === 'winter';
  material.customProgramCacheKey = () =>
    isWinterVerge ? 'road-verge-blend-winter-v1' : 'road-verge-blend-aging-v3';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uVergeGrassMap = vergeUniforms.uVergeGrassMap;
    shader.uniforms.uVergeDirtMap = vergeUniforms.uVergeDirtMap;
    shader.uniforms.uVergeMossMap = vergeUniforms.uVergeMossMap;
    shader.uniforms.uVergeWetness = vergeUniforms.uVergeWetness;
    shader.uniforms.uVergeDebugHighlight = vergeUniforms.uVergeDebugHighlight;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aVergeSide;
         attribute float aVergeAgingMoss;
         varying vec2 vVergeUv;
         varying vec3 vVergeWorldPos;
         varying float vVergeSide;
         varying float vVergeAgingMoss;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vVergeUv = uv;
         vVergeSide = aVergeSide;
         vVergeAgingMoss = aVergeAgingMoss;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vVergeWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uVergeGrassMap;
         uniform sampler2D uVergeDirtMap;
         uniform sampler2D uVergeMossMap;
         uniform float uVergeWetness;
         uniform float uVergeDebugHighlight;
         varying vec2 vVergeUv;
         varying vec3 vVergeWorldPos;
         varying float vVergeSide;
         varying float vVergeAgingMoss;

         float vergeHash21(vec2 p) {
           p = fract(p * vec2(127.1, 311.7));
           p += dot(p, p + 34.19);
           return fract(p.x * p.y);
         }

         float vergeNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           float a = vergeHash21(i);
           float b = vergeHash21(i + vec2(1.0, 0.0));
           float c = vergeHash21(i + vec2(0.0, 1.0));
           float d = vergeHash21(i + vec2(1.0, 1.0));
           return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
         }

         float vergeFbm(vec2 p) {
           float v = 0.64 * vergeNoise(p);
           v += 0.36 * vergeNoise(p * 2.17 + vec2(5.3, -2.9));
           return v;
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec2 wz = vVergeWorldPos.xz;
         // Streamlined multi-scale world-space FBM domain warp breaks the straight seam into organic irregular waves
         // (reuses 5 noise evaluations instead of 13 with identical 3-texture prime-repeat visual variation)
         float nMacro = vergeFbm(wz * 0.075 + vec2(vVergeSide * 3.1, 1.7));
         float nMid = vergeNoise(wz * 0.34 + vec2(-2.4, vVergeSide * 5.7));
         float nFine = vergeNoise(wz * 1.18 + vec2(4.2, -3.6));
         float turfVar = vergeNoise(wz * 0.22);

         float macroWarp = (nMacro - 0.5) * 0.34;
         float midWarp = (nMid - 0.5) * 0.22;
         float fineWarp = (nFine - 0.5) * 0.10;
         float uBase = vVergeUv.x;
         float vLoop = vVergeUv.y;

         // Decorrelated world-space blend weights derived from the multi-scale noise fields
         float wGrassRaw = clamp(nMacro * 0.65 + turfVar * 0.35, 0.0, 1.0);
         float wDirtRaw = clamp((1.0 - nMacro) * 0.58 + nMid * 0.42, 0.0, 1.0);
         float wMossRaw = clamp(turfVar * 0.62 + (1.0 - nMid) * 0.38, 0.0, 1.0);

         // Sample all 3 textures at incommensurate prime longitudinal repeats + opposite-side phase offsets
         float sideOff = vVergeSide > 0.0 ? 0.37 : 0.0;
         float uGrass = clamp(uBase + macroWarp + midWarp * 0.85 + fineWarp, 0.02, 0.98);
         float uDirt  = clamp(uBase - macroWarp * 0.75 + midWarp + fineWarp * 0.8, 0.02, 0.98);
         float uMoss  = clamp(uBase + macroWarp * 0.5 - midWarp * 0.9 + fineWarp, 0.02, 0.98);

         vec4 sGrass = texture2D(uVergeGrassMap, vec2(uGrass, vLoop * ${repA.toFixed(1)} + sideOff));
         vec4 sDirt  = texture2D(uVergeDirtMap,  vec2(uDirt,  vLoop * ${repB.toFixed(1)} + sideOff * 1.7));
         vec4 sMoss  = texture2D(uVergeMossMap,  vec2(uMoss,  vLoop * ${repC.toFixed(1)} + sideOff * 2.3));

         // Modulate each texture's presence irregularly along the lane so adjacent stretches look distinct,
         // amplifying lush moss presence smoothly along mossy_verge & ancient_country road aging zones
         float agingMossBoost = clamp(vVergeAgingMoss, 0.0, 1.0);
         float gWeight = (0.45 + smoothstep(0.20, 0.78, wGrassRaw) * 0.90) * sGrass.a;
         float dWeight = (0.45 + smoothstep(0.20, 0.78, wDirtRaw) * 0.90) * sDirt.a * mix(1.0, 0.74, agingMossBoost);
         float mWeight = (0.34 + smoothstep(0.24, 0.80, wMossRaw) * 0.82) * sMoss.a * mix(0.82, 1.65, agingMossBoost);

         // Warped organic dirt-to-grass contour (pushes grass irregularly onto dirt & dirt onto grass)
         float uWarped = clamp(uBase + macroWarp * 0.92 + midWarp * 0.72 + fineWarp * 0.55, 0.0, 1.0);
         float grassDominance = smoothstep(0.26, 0.62, uWarped);
         // Bias texture weights so dirt dominates on inner side and grass on outer side across the warped boundary
         dWeight *= mix(1.35, 0.42, grassDominance);
         gWeight *= mix(0.42, 1.45, grassDominance);

         ${
           isWinterVerge
             ? `// Crisp winter frost-to-snowbank verge transition (frosted slush grit at road edge -> powdery alpine snow)
         vec3 snowInner = vec3(0.42, 0.49, 0.58);
         vec3 snowMid = vec3(0.74, 0.83, 0.92);
         vec3 snowOuter = vec3(0.88, 0.93, 0.98);
         vec3 blendedRgb = mix(snowInner, snowMid, smoothstep(0.08, 0.48, uWarped));
         blendedRgb = mix(blendedRgb, snowOuter, smoothstep(0.36, 0.84, uWarped));
         float snowSparkle = smoothstep(0.78, 0.98, vergeNoise(wz * 5.8));
         blendedRgb = blendedRgb * mix(0.92, 1.06, turfVar) + vec3(0.08, 0.10, 0.13) * snowSparkle;
         float gutterTroughAO = 1.0 - 0.08 * exp(-pow((uBase - 0.34) / 0.14, 2.0));
         float wallBaseAO = mix(1.0, 0.84, smoothstep(0.46, 0.90, uBase) * (0.76 + 0.24 * (1.0 - nMacro)));
         blendedRgb *= gutterTroughAO * wallBaseAO;`
             : `// Linear-space soil-to-meadow fallback guarantees zero dark canvas-alpha fringes over the seam
         vec3 fallbackDirt = vec3(0.145, 0.082, 0.036);
         vec3 fallbackGrass = vec3(0.095, 0.245, 0.042);
         vec3 fallbackMoss = vec3(0.115, 0.195, 0.045);
         vec3 fallbackRgb = mix(fallbackDirt, fallbackGrass, grassDominance);
         fallbackRgb = mix(fallbackRgb, fallbackMoss, clamp(smoothstep(0.32, 0.78, wMossRaw) * 0.35 + agingMossBoost * 0.34, 0.0, 0.72));

         float wSum = gWeight + dWeight + mWeight;
         vec3 sampledRgb = (sGrass.rgb * gWeight + sDirt.rgb * dWeight + sMoss.rgb * mWeight) / max(0.001, wSum);
         vec3 blendedRgb = mix(fallbackRgb, sampledRgb, smoothstep(0.08, 0.42, wSum));

         // Subtle world-space earthy/lush color variation to match surrounding meadow & damp verge dirt
         blendedRgb *= mix(0.88, 1.10, turfVar);
         // Subtle roadside gutter trough & stone-wall-footing ambient occlusion grounding the wall base into the verge
         float gutterTroughAO = 1.0 - 0.11 * exp(-pow((uBase - 0.34) / 0.14, 2.0));
         float wallBaseAO = mix(1.0, 0.78, smoothstep(0.46, 0.90, uBase) * (0.76 + 0.24 * (1.0 - nMacro)));
         blendedRgb *= gutterTroughAO * wallBaseAO;
         // Dampen soil & grass luminance smoothly during rain/storm to match wet road shoulder
         blendedRgb *= mix(1.0, 0.66, uVergeWetness);`
         }

         // Guarantee dense coverage right over the straight geometric seam (u≈0.37) while feathering cleanly to 0 at edges
         float seamMask = exp(-pow((uBase - 0.37) / 0.16, 2.0));
         float organicCoverage = clamp((gWeight * 0.68 + dWeight * 0.68 + mWeight * 0.52) * 0.92, 0.0, 0.95);
         float edgeFeather = smoothstep(0.0, 0.19, uBase) * (1.0 - smoothstep(0.75, 1.0, uBase));
         float combinedAlpha = clamp(max(organicCoverage, seamMask * 0.96), 0.0, 0.98) * edgeFeather;
         if (combinedAlpha < 0.015 && uVergeDebugHighlight < 0.5) discard;

         if (uVergeDebugHighlight > 0.5) {
           diffuseColor.rgb = mix(blendedRgb, vec3(0.0, 0.90, 1.0), 0.88);
           diffuseColor.a = max(combinedAlpha, 0.72 * edgeFeather);
         } else {
           diffuseColor.rgb = blendedRgb;
           diffuseColor.a = combinedAlpha;
         }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = mix(0.92, 0.62, uVergeWetness * 0.75);`
      );
  };

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'RoadVergeBlendRibbon';
  mesh.receiveShadow = shadowsEnabled;
  mesh.castShadow = false;
  mesh.renderOrder = 1;

  return {
    mesh,
    material,
    update: (roadWetness: number) => {
      vergeUniforms.uVergeWetness.value = THREE.MathUtils.clamp(roadWetness, 0, 1);
    },
    setDebugHighlight: (enabled: boolean) => {
      vergeUniforms.uVergeDebugHighlight.value = enabled ? 1.0 : 0.0;
      material.emissive.setHex(enabled ? 0x00cce6 : 0x000000);
      material.emissiveIntensity = enabled ? 0.85 : 1.0;
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

