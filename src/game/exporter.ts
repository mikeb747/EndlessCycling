import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { BikeModelType, RiderModelType, RouteId } from './types';

export type ExportTargetId = 'bike-rider' | 'bike-only' | 'world' | 'peloton';

export interface ExportFilenameOptions {
  routeId: RouteId;
  bikeModel: BikeModelType;
  riderModel: RiderModelType;
}

export interface SanitizeExportOptions {
  /** Resets root position/rotation/scale to identity so exported hero models land at Blender origin (0,0,0). */
  resetRootTransform?: boolean;
  /** Optional name for the exported root group. */
  rootName?: string;
}

/**
 * Generates a clean, descriptive `.glb` filename for Blender / 3D editors.
 */
export function buildExportFilename(
  target: ExportTargetId,
  options: ExportFilenameOptions
): string {
  const bikeSlug = options.bikeModel === 'white' ? 'aero-white' : 'classic-red';
  const riderSlug = options.riderModel === 'detailed' ? 'pro-cyclist' : 'classic-cyclist';
  switch (target) {
    case 'bike-rider':
      return `dales-drive-${bikeSlug}-${riderSlug}.glb`;
    case 'bike-only':
      return `dales-drive-bike-${bikeSlug}.glb`;
    case 'world':
      return `dales-drive-world-${options.routeId}.glb`;
    case 'peloton':
      return `dales-drive-peloton-${options.routeId}.glb`;
  }
}

/**
 * Checks whether a Three.js material is safe to serialize into glTF/GLB.
 * Raw ShaderMaterials (sky domes, clouds, particle billboards) are omitted so Blender imports cleanly.
 */
function isExportableMaterial(mat: THREE.Material | THREE.Material[]): boolean {
  if (Array.isArray(mat)) {
    return mat.length > 0 && mat.every((m) => isExportableMaterial(m));
  }
  if (!mat) return false;
  if ((mat as THREE.ShaderMaterial).isShaderMaterial) return false;
  if ((mat as THREE.RawShaderMaterial).isRawShaderMaterial) return false;
  return true;
}

/**
 * Recursively clones visible, glTF-compatible meshes and instanced meshes from one or more
 * live Three.js Object3D roots into a fresh temporary export Group WITHOUT mutating or detaching
 * any objects from the active WebGL scene.
 */
export function buildSanitizedExportRoot(
  sources: THREE.Object3D[],
  options: SanitizeExportOptions = {}
): THREE.Group {
  const exportRoot = new THREE.Group();
  exportRoot.name = options.rootName || 'DalesDriveExport';

  const cloneNode = (src: THREE.Object3D, isTopLevel: boolean): THREE.Object3D | null => {
    if (!src.visible) return null;
    if (src.userData && src.userData.excludeFromExport === true) return null;

    // Skip non-mesh scene helpers (lights, cameras, sprites, particle points, lines)
    const anySrc = src as unknown as Record<string, unknown>;
    if (
      anySrc.isLight ||
      anySrc.isCamera ||
      anySrc.isSprite ||
      anySrc.isPoints ||
      anySrc.isLine ||
      anySrc.isLineSegments ||
      anySrc.isLineLoop
    ) {
      return null;
    }

    let copy: THREE.Object3D | null = null;

    if ((src as THREE.InstancedMesh).isInstancedMesh) {
      const inst = src as THREE.InstancedMesh;
      if (inst.count <= 0 || !inst.geometry || !isExportableMaterial(inst.material)) {
        return null;
      }
      const instCopy = new THREE.InstancedMesh(inst.geometry, inst.material, inst.count);
      instCopy.name = inst.name || 'InstancedMesh';
      instCopy.instanceMatrix.copy(inst.instanceMatrix);
      if (inst.instanceColor) {
        instCopy.instanceColor = new THREE.InstancedBufferAttribute(
          new Float32Array(inst.instanceColor.array),
          inst.instanceColor.itemSize,
          inst.instanceColor.normalized
        );
      }
      copy = instCopy;
    } else if ((src as THREE.Mesh).isMesh) {
      const mesh = src as THREE.Mesh;
      if (!mesh.geometry || !isExportableMaterial(mesh.material)) {
        return null;
      }
      const meshCopy = new THREE.Mesh(mesh.geometry, mesh.material);
      meshCopy.name = mesh.name || 'Mesh';
      copy = meshCopy;
    } else {
      const grp = new THREE.Group();
      grp.name = src.name || 'Group';
      copy = grp;
    }

    if (isTopLevel && options.resetRootTransform) {
      copy.position.set(0, 0, 0);
      copy.quaternion.identity();
      copy.scale.set(1, 1, 1);
    } else {
      copy.position.copy(src.position);
      copy.quaternion.copy(src.quaternion);
      copy.scale.copy(src.scale);
    }

    for (let i = 0; i < src.children.length; i++) {
      const childCopy = cloneNode(src.children[i], false);
      if (childCopy) {
        copy.add(childCopy);
      }
    }

    // Prune empty non-mesh groups so Blender outliner stays clean
    if (!(copy as THREE.Mesh).isMesh && copy.children.length === 0) {
      return null;
    }

    return copy;
  };

  for (let i = 0; i < sources.length; i++) {
    const cloned = cloneNode(sources[i], true);
    if (cloned) {
      exportRoot.add(cloned);
    }
  }

  exportRoot.updateMatrixWorld(true);
  return exportRoot;
}

/**
 * Serializes a sanitized Three.js Object3D hierarchy into binary `.glb` bytes.
 */
export async function exportObjectToGlbBytes(root: THREE.Object3D): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(root, {
    binary: true,
    onlyVisible: true,
  });

  if (result instanceof ArrayBuffer) {
    return result;
  }

  // Fallback if JSON object was returned unexpectedly
  const encoded = new TextEncoder().encode(JSON.stringify(result));
  return encoded.buffer;
}

/**
 * Triggers a client-side file download of binary `.glb` data cleanly inside iframe or desktop browsers.
 */
export function triggerGlbDownload(bytes: ArrayBuffer, filename: string): void {
  const blob = new Blob([bytes], { type: 'model/gltf-binary' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 5000);
}

/**
 * Formats a byte size cleanly for compact UI confirmation messages.
 */
export function formatExportSize(byteLength: number): string {
  if (byteLength >= 1024 * 1024) {
    return `${(byteLength / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(byteLength / 1024))} KB`;
}
