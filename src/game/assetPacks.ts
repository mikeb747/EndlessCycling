import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetPackCoverageSummary } from './types';

export type AssetPackId = 'kaykit-forest' | 'downtown-city';

export type AssetPropCategory =
  | 'conifer'
  | 'deciduous'
  | 'bush'
  | 'grass'
  | 'rock'
  | 'log'
  | 'buildingMid'
  | 'buildingTall'
  | 'buildingCorner'
  | 'streetProp';

export interface AssetPackManifestEntry {
  id: string;
  category: AssetPropCategory;
  file: string;
  targetHeight: number;
}

export interface AssetPackManifest {
  packId: AssetPackId;
  label: string;
  license: string;
  basePath: string;
  sharedTexture?: string;
  entries: AssetPackManifestEntry[];
}

export interface NormalizedPivotTransform {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  uniformScale: number;
  normalizedWidth: number;
  normalizedHeight: number;
  normalizedDepth: number;
}

export interface LoadedGltfPrototype {
  id: string;
  category: AssetPropCategory;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  width: number;
  height: number;
  depth: number;
  triangleCount: number;
}

export interface LoadedAssetPack {
  packId: AssetPackId;
  label: string;
  byCategory: Record<AssetPropCategory, LoadedGltfPrototype[]>;
  totalLoaded: number;
  sharedTexture: THREE.Texture | null;
  sharedMaterial: THREE.MeshStandardMaterial | null;
}

const VALID_CATEGORIES = new Set<AssetPropCategory>([
  'conifer',
  'deciduous',
  'bush',
  'grass',
  'rock',
  'log',
  'buildingMid',
  'buildingTall',
  'buildingCorner',
  'streetProp',
]);

export function isAssetPropCategory(value: unknown): value is AssetPropCategory {
  return typeof value === 'string' && VALID_CATEGORIES.has(value as AssetPropCategory);
}

/**
 * Pure deterministic validator/normalizer for pack manifest JSON payloads.
 * Strips malformed entries and clamps target heights so uploaded models always scale safely.
 */
export function normalizeAssetPackManifest(
  raw: unknown,
  fallbackPackId: AssetPackId
): AssetPackManifest {
  const defaultBasePath =
    fallbackPackId === 'kaykit-forest'
      ? 'assets/packs/kaykit-forest/'
      : 'assets/packs/downtown-city/';
  const defaultLabel =
    fallbackPackId === 'kaykit-forest'
      ? 'KayKit Forest Nature Pack'
      : 'Quaternius Downtown City MegaKit';

  if (!raw || typeof raw !== 'object') {
    return {
      packId: fallbackPackId,
      label: defaultLabel,
      license: 'CC0 1.0',
      basePath: defaultBasePath,
      entries: [],
    };
  }

  const obj = raw as Record<string, unknown>;
  const rawEntries = Array.isArray(obj.entries) ? obj.entries : [];
  const entries: AssetPackManifestEntry[] = [];
  const seenIds = new Set<string>();

  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const file = typeof rec.file === 'string' ? rec.file.trim() : '';
    if (!id || !file || seenIds.has(id) || !isAssetPropCategory(rec.category)) continue;
    if (!/\.(gltf|glb)$/i.test(file)) continue;
    seenIds.add(id);
    const rawHeight = typeof rec.targetHeight === 'number' ? rec.targetHeight : 2.0;
    const targetHeight = Number.isFinite(rawHeight)
      ? Math.max(0.15, Math.min(65, rawHeight))
      : 2.0;
    entries.push({
      id,
      category: rec.category,
      file,
      targetHeight,
    });
  }

  const basePathRaw = typeof obj.basePath === 'string' ? obj.basePath.trim() : defaultBasePath;
  const basePath = basePathRaw.endsWith('/') ? basePathRaw : `${basePathRaw}/`;

  return {
    packId:
      obj.packId === 'kaykit-forest' || obj.packId === 'downtown-city'
        ? obj.packId
        : fallbackPackId,
    label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim() : defaultLabel,
    license: typeof obj.license === 'string' && obj.license.trim() ? obj.license.trim() : 'CC0 1.0',
    basePath,
    sharedTexture:
      typeof obj.sharedTexture === 'string' && obj.sharedTexture.trim()
        ? obj.sharedTexture.trim()
        : undefined,
    entries,
  };
}

/**
 * Pure deterministic bounding-box math that places a model's bottom-center flush at (0, 0, 0)
 * and uniformly scales its height to `targetHeight` in real-world meters.
 */
export function computeNormalizedPivotScale(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  targetHeight: number
): NormalizedPivotTransform {
  const safeTarget = Number.isFinite(targetHeight)
    ? Math.max(0.15, Math.min(65, targetHeight))
    : 1.0;
  const rawW = Math.max(0.001, maxX - minX);
  const rawH = Math.max(0.001, maxY - minY);
  const rawD = Math.max(0.001, maxZ - minZ);
  const uniformScale = safeTarget / rawH;
  return {
    offsetX: -(minX + maxX) * 0.5,
    offsetY: -minY,
    offsetZ: -(minZ + maxZ) * 0.5,
    uniformScale,
    normalizedWidth: rawW * uniformScale,
    normalizedHeight: rawH * uniformScale,
    normalizedDepth: rawD * uniformScale,
  };
}

/**
 * Resolves a static asset URL safely against Vite's BASE_URL (works on `/` and sub-paths like `/repo/`).
 */
export function resolvePackAssetUrl(
  baseUrl: string,
  basePath: string,
  filename: string
): string {
  const cleanBase = (baseUrl || '/').replace(/^\/+/, '').replace(/\/+$/, '');
  const cleanPath = basePath.replace(/^\/+/, '').replace(/\/+$/, '');
  const cleanFile = filename.replace(/^\/+/, '');
  const segments = [cleanBase, cleanPath, cleanFile].filter(Boolean);
  return `/${segments.join('/')}`;
}

function createEmptyCategoryMap(): Record<AssetPropCategory, LoadedGltfPrototype[]> {
  return {
    conifer: [],
    deciduous: [],
    bush: [],
    grass: [],
    rock: [],
    log: [],
    buildingMid: [],
    buildingTall: [],
    buildingCorner: [],
    streetProp: [],
  };
}

function normalizeGeometryForMerge(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const posCount = g.getAttribute('position')?.count ?? 0;
  if (!g.getAttribute('uv') && posCount > 0) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  }
  // Keep only position, normal, uv so mergeGeometries never rejects mismatched extra attributes
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

function extractNormalizedGltfPrototype(
  root: THREE.Object3D,
  entry: AssetPackManifestEntry,
  sharedMaterial: THREE.MeshStandardMaterial | null,
  maxAnisotropy: number
): LoadedGltfPrototype | null {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  let sourceMat: THREE.MeshStandardMaterial | null = null;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const baked = normalizeGeometryForMerge(mesh.geometry);
    baked.applyMatrix4(mesh.matrixWorld);
    parts.push(baked);
    if (!sourceMat) {
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        sourceMat = mat as THREE.MeshStandardMaterial;
      }
    }
  });

  if (parts.length === 0) return null;
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (parts.length > 1) {
    for (const p of parts) p.dispose();
  }
  if (!merged) return null;

  merged.computeBoundingBox();
  const bb = merged.boundingBox;
  if (!bb || bb.isEmpty()) {
    merged.dispose();
    return null;
  }

  const norm = computeNormalizedPivotScale(
    bb.min.x,
    bb.min.y,
    bb.min.z,
    bb.max.x,
    bb.max.y,
    bb.max.z,
    entry.targetHeight
  );
  merged.translate(norm.offsetX, norm.offsetY, norm.offsetZ);
  merged.scale(norm.uniformScale, norm.uniformScale, norm.uniformScale);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  let material: THREE.MeshStandardMaterial;
  if (sharedMaterial) {
    material = sharedMaterial;
  } else if (sourceMat) {
    const cloned = (sourceMat as THREE.MeshStandardMaterial).clone();
    cloned.color.setHex(0xffffff);
    if (cloned.map) {
      cloned.map.colorSpace = THREE.SRGBColorSpace;
      cloned.map.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
      cloned.map.needsUpdate = true;
    }
    cloned.roughness = Math.max(0.58, cloned.roughness);
    cloned.metalness = Math.min(0.15, cloned.metalness);
    material = cloned;
  } else {
    material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.0,
    });
  }

  const posAttr = merged.getAttribute('position');
  const triCount = merged.index
    ? Math.floor(merged.index.count / 3)
    : Math.floor((posAttr?.count ?? 0) / 3);

  return {
    id: entry.id,
    category: entry.category,
    geometry: merged,
    material,
    width: norm.normalizedWidth,
    height: norm.normalizedHeight,
    depth: norm.normalizedDepth,
    triangleCount: triCount,
  };
}

// Singleton in-memory pack cache so route switches reuse decoded GLTF geometries with zero re-fetch
const packCache = new Map<AssetPackId, LoadedAssetPack>();
const packPending = new Map<AssetPackId, Promise<LoadedAssetPack>>();
const coverageState: AssetPackCoverageSummary = {
  forestGltfCount: 0,
  forestStatus: 'fallback',
  downtownGltfCount: 0,
  downtownStatus: 'fallback',
};
const coverageListeners = new Set<(summary: AssetPackCoverageSummary) => void>();

function emitCoverage() {
  const snapshot: AssetPackCoverageSummary = { ...coverageState };
  for (const listener of coverageListeners) {
    listener(snapshot);
  }
}

export function getAssetPackCoverage(): AssetPackCoverageSummary {
  return { ...coverageState };
}

export function subscribeAssetPackCoverage(
  listener: (summary: AssetPackCoverageSummary) => void
): () => void {
  coverageListeners.add(listener);
  listener(getAssetPackCoverage());
  return () => {
    coverageListeners.delete(listener);
  };
}

export function getCachedAssetPack(packId: AssetPackId): LoadedAssetPack | null {
  return packCache.get(packId) ?? null;
}

/**
 * Asynchronously fetches a pack's manifest.json and loads all declared GLTF/GLB variants into
 * normalized, instancing-ready BufferGeometry prototypes with shared palette textures.
 */
export async function loadAssetPack(
  packId: AssetPackId,
  maxAnisotropy = 4
): Promise<LoadedAssetPack> {
  const existing = packCache.get(packId);
  if (existing) return existing;

  const inflight = packPending.get(packId);
  if (inflight) return inflight;

  const manifestPath =
    packId === 'kaykit-forest'
      ? 'assets/packs/kaykit-forest/manifest.json'
      : 'assets/packs/downtown-city/manifest.json';

  if (packId === 'kaykit-forest') {
    coverageState.forestStatus = 'loading';
  } else {
    coverageState.downtownStatus = 'loading';
  }
  emitCoverage();

  const promise = (async (): Promise<LoadedAssetPack> => {
    const empty: LoadedAssetPack = {
      packId,
      label:
        packId === 'kaykit-forest'
          ? 'KayKit Forest Nature Pack'
          : 'Quaternius Downtown City MegaKit',
      byCategory: createEmptyCategoryMap(),
      totalLoaded: 0,
      sharedTexture: null,
      sharedMaterial: null,
    };

    if (typeof fetch !== 'function' || typeof window === 'undefined') {
      if (packId === 'kaykit-forest') coverageState.forestStatus = 'fallback';
      else coverageState.downtownStatus = 'fallback';
      emitCoverage();
      return empty;
    }

    const baseUrl =
      (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL ?? '/';
    const manifestUrl = resolvePackAssetUrl(baseUrl, '', manifestPath);

    let manifest: AssetPackManifest;
    try {
      const resp = await fetch(manifestUrl);
      if (!resp.ok) {
        if (packId === 'kaykit-forest') coverageState.forestStatus = 'fallback';
        else coverageState.downtownStatus = 'fallback';
        emitCoverage();
        return empty;
      }
      const rawJson = await resp.json();
      manifest = normalizeAssetPackManifest(rawJson, packId);
    } catch {
      if (packId === 'kaykit-forest') coverageState.forestStatus = 'fallback';
      else coverageState.downtownStatus = 'fallback';
      emitCoverage();
      return empty;
    }

    if (manifest.entries.length === 0) {
      packCache.set(packId, empty);
      if (packId === 'kaykit-forest') {
        coverageState.forestGltfCount = 0;
        coverageState.forestStatus = 'fallback';
      } else {
        coverageState.downtownGltfCount = 0;
        coverageState.downtownStatus = 'fallback';
      }
      emitCoverage();
      return empty;
    }

    let sharedTexture: THREE.Texture | null = null;
    let sharedMaterial: THREE.MeshStandardMaterial | null = null;
    if (manifest.sharedTexture) {
      const texUrl = resolvePackAssetUrl(baseUrl, manifest.basePath, manifest.sharedTexture);
      try {
        const texLoader = new THREE.TextureLoader();
        sharedTexture = await texLoader.loadAsync(texUrl);
        sharedTexture.colorSpace = THREE.SRGBColorSpace;
        sharedTexture.flipY = false; // GLTF UV convention
        sharedTexture.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
        sharedTexture.needsUpdate = true;
        sharedMaterial = new THREE.MeshStandardMaterial({
          map: sharedTexture,
          color: 0xffffff,
          roughness: 0.74,
          metalness: 0.0,
        });
      } catch {
        sharedTexture = null;
        sharedMaterial = null;
      }
    }

    const gltfLoader = new GLTFLoader();
    const byCategory = createEmptyCategoryMap();
    let totalLoaded = 0;

    // Load all curated entries concurrently for fast startup
    const results = await Promise.allSettled(
      manifest.entries.map(async (entry) => {
        const url = resolvePackAssetUrl(baseUrl, manifest.basePath, entry.file);
        const gltf = await gltfLoader.loadAsync(url);
        const proto = extractNormalizedGltfPrototype(
          gltf.scene,
          entry,
          sharedMaterial,
          maxAnisotropy
        );
        // Dispose any unshared GLTF source resources we didn't keep
        gltf.scene.traverse((child) => {
          const m = child as THREE.Mesh;
          if (!m.isMesh) return;
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (!mat || mat === sharedMaterial) continue;
            const std = mat as THREE.MeshStandardMaterial;
            if (sharedMaterial && std.map && std.map !== sharedTexture) {
              std.map.dispose();
            }
            mat.dispose();
          }
        });
        return proto;
      })
    );

    for (const res of results) {
      if (res.status === 'fulfilled' && res.value) {
        byCategory[res.value.category].push(res.value);
        totalLoaded++;
      }
    }

    const loadedPack: LoadedAssetPack = {
      packId: manifest.packId,
      label: manifest.label,
      byCategory,
      totalLoaded,
      sharedTexture,
      sharedMaterial,
    };

    packCache.set(packId, loadedPack);
    if (packId === 'kaykit-forest') {
      coverageState.forestGltfCount = totalLoaded;
      coverageState.forestStatus = totalLoaded > 0 ? 'loaded' : 'fallback';
    } else {
      coverageState.downtownGltfCount = totalLoaded;
      coverageState.downtownStatus = totalLoaded > 0 ? 'loaded' : 'fallback';
    }
    emitCoverage();
    return loadedPack;
  })();

  packPending.set(packId, promise);
  try {
    return await promise;
  } finally {
    packPending.delete(packId);
  }
}

/**
 * Stylized low-poly KayKit-inspired multi-species tree & woodland log geometries
 * used for slots not yet provided as GLTF (high visual variety, ~60-110 tris per tree).
 */
export interface StylizedTreeVariantGeometries {
  pineTrunk: THREE.BufferGeometry;
  pineCanopy: THREE.BufferGeometry;
  birchTrunk: THREE.BufferGeometry;
  birchCanopy: THREE.BufferGeometry;
  oakTrunk: THREE.BufferGeometry;
  oakCanopy: THREE.BufferGeometry;
  fallenLog: THREE.BufferGeometry;
}

export function createStylizedForestFallbackGeometries(): StylizedTreeVariantGeometries {
  // 1. Stylized Tiered Alpine/Forest Pine (low-poly faceted cones, ~68 tris)
  const pineTrunk = new THREE.CylinderGeometry(0.14, 0.24, 2.2, 6, 1);
  pineTrunk.translate(0, 1.1, 0);

  const tier1 = new THREE.ConeGeometry(1.75, 2.55, 7, 1).toNonIndexed();
  tier1.translate(0, 2.75, 0);
  const tier2 = new THREE.ConeGeometry(1.38, 2.35, 7, 1).toNonIndexed();
  tier2.rotateY(0.45);
  tier2.translate(0, 4.25, 0);
  const tier3 = new THREE.ConeGeometry(0.92, 2.05, 7, 1).toNonIndexed();
  tier3.rotateY(0.9);
  tier3.translate(0, 5.65, 0);
  const pineCanopy = mergeGeometries([tier1, tier2, tier3], false)!;
  tier1.dispose();
  tier2.dispose();
  tier3.dispose();
  pineCanopy.computeVertexNormals();

  // 2. Stylized Slender Silver Birch (pale multi-segment trunk + airy twin faceted crowns)
  const birchMain = new THREE.CylinderGeometry(0.1, 0.17, 4.4, 6, 1).toNonIndexed();
  birchMain.translate(0, 2.2, 0);
  const birchLimb = new THREE.CylinderGeometry(0.05, 0.09, 1.5, 5, 1).toNonIndexed();
  birchLimb.rotateZ(-0.55);
  birchLimb.translate(0.42, 3.4, 0.1);
  const birchTrunk = mergeGeometries([birchMain, birchLimb], false)!;
  birchMain.dispose();
  birchLimb.dispose();

  const bCrown1 = new THREE.IcosahedronGeometry(1.35, 1);
  bCrown1.scale(1.05, 1.28, 0.96);
  bCrown1.translate(0, 4.95, 0);
  const bCrown2 = new THREE.IcosahedronGeometry(0.92, 1);
  bCrown2.scale(1.0, 1.15, 0.95);
  bCrown2.translate(0.75, 4.15, 0.2);
  const birchCanopy = mergeGeometries([bCrown1, bCrown2], false)!;
  bCrown1.dispose();
  bCrown2.dispose();
  birchCanopy.computeVertexNormals();

  // 3. Stylized Broad Faceted Oak (robust flared trunk + 3-lobe KayKit-style geometric crown)
  const oakMain = new THREE.CylinderGeometry(0.22, 0.36, 2.8, 7, 1).toNonIndexed();
  oakMain.translate(0, 1.4, 0);
  const oakBranch = new THREE.CylinderGeometry(0.1, 0.16, 1.45, 5, 1).toNonIndexed();
  oakBranch.rotateZ(0.62);
  oakBranch.translate(-0.52, 2.55, 0.08);
  const oakTrunk = mergeGeometries([oakMain, oakBranch], false)!;
  oakMain.dispose();
  oakBranch.dispose();

  const oCrownA = new THREE.DodecahedronGeometry(1.78, 1);
  oCrownA.scale(1.18, 0.92, 1.12);
  oCrownA.translate(0.08, 4.15, 0);
  const oCrownB = new THREE.DodecahedronGeometry(1.22, 1);
  oCrownB.scale(1.1, 0.88, 1.05);
  oCrownB.translate(-1.12, 3.45, 0.25);
  const oCrownC = new THREE.DodecahedronGeometry(1.15, 1);
  oCrownC.scale(1.08, 0.9, 1.05);
  oCrownC.translate(1.05, 3.55, -0.35);
  const oakCanopy = mergeGeometries([oCrownA, oCrownB, oCrownC], false)!;
  oCrownA.dispose();
  oCrownB.dispose();
  oCrownC.dispose();
  oakCanopy.computeVertexNormals();

  // 4. Woodland Fallen Log (grounded horizontal stylized trunk with cut stub)
  const logMain = new THREE.CylinderGeometry(0.24, 0.3, 2.35, 7, 1).toNonIndexed();
  logMain.rotateZ(Math.PI * 0.5);
  logMain.translate(0, 0.24, 0);
  const logStub = new THREE.CylinderGeometry(0.09, 0.13, 0.65, 5, 1).toNonIndexed();
  logStub.rotateZ(-0.52);
  logStub.translate(0.45, 0.44, 0.16);
  const fallenLog = mergeGeometries([logMain, logStub], false)!;
  logMain.dispose();
  logStub.dispose();
  fallenLog.computeVertexNormals();

  return {
    pineTrunk,
    pineCanopy,
    birchTrunk,
    birchCanopy,
    oakTrunk,
    oakCanopy,
    fallenLog,
  };
}
