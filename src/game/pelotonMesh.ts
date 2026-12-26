import * as THREE from 'three';
import { createCyclist, type CyclistModelHandle } from './cyclistModel';
import { applyDistanceFogToObject, type DistanceFogUniforms } from './distanceFog';
import type { DraftingState, PelotonRiderState } from './peloton';
import { isPointInRiderForwardFov, PROCEDURAL_FORWARD_FOV_DEG } from './track';

export const CYCLIST_ASSET_PATH = 'assets/aistudio/cyclist_30f1e77f.js';
const CYCLIST_ORANGE_HEX = 0xf4500f;
const CYCLIST_ORANGE_COLOR = new THREE.Color(CYCLIST_ORANGE_HEX);

export type ExternalCyclistHandle = CyclistModelHandle;

export type CreateCyclistFactory = (three: typeof THREE) => ExternalCyclistHandle;

export interface PelotonMeshSystem {
  group: THREE.Group;
  update: (
    riders: readonly PelotonRiderState[],
    draft: DraftingState,
    playerPos: THREE.Vector3,
    playerHeading: number,
    elapsed: number,
    shadowsEnabled: boolean,
    cullTo85DegForwardFov?: boolean
  ) => void;
  dispose: () => void;
}

interface RiderRigInstance {
  root: THREE.Group;
  cyclist: ExternalCyclistHandle;
  prevCrankAngle: number;
  initialized: boolean;
}

function colorsMatchLinear(
  r: number,
  g: number,
  b: number,
  target: THREE.Color,
  epsilon = 0.012
): boolean {
  return (
    Math.abs(r - target.r) < epsilon &&
    Math.abs(g - target.g) < epsilon &&
    Math.abs(b - target.b) < epsilon
  );
}

/**
 * Recolors only the signature orange kit accents (`0xf4500f`: jersey, sleeves, helmet stripe,
 * sock bands, shoe heel tabs, seatpost light) of a `createCyclist` instance to the rider's
 * team jersey color, preserving the exact white frame/helmet/socks/shoes, navy shorts, skin,
 * drivetrain, and black tires.
 */
export function recolorCyclistKit(cyclistRoot: THREE.Object3D, jerseyColorHex: string): void {
  const targetColor = new THREE.Color(jerseyColorHex);
  const visitedMats = new Set<THREE.Material>();

  cyclistRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    const geo = mesh.geometry;
    const colorAttr = geo?.getAttribute?.('color');
    if (colorAttr && colorAttr.itemSize >= 3) {
      let modified = false;
      for (let i = 0; i < colorAttr.count; i++) {
        const r = colorAttr.getX(i);
        const g = colorAttr.getY(i);
        const b = colorAttr.getZ(i);
        if (colorsMatchLinear(r, g, b, CYCLIST_ORANGE_COLOR)) {
          colorAttr.setXYZ(i, targetColor.r, targetColor.g, targetColor.b);
          modified = true;
        }
      }
      if (modified) {
        colorAttr.needsUpdate = true;
      }
    }

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of materials) {
      if (!mat || visitedMats.has(mat)) continue;
      visitedMats.add(mat);
      const std = mat as THREE.MeshStandardMaterial;
      if (std.color && !std.vertexColors) {
        if (
          colorsMatchLinear(
            std.color.r,
            std.color.g,
            std.color.b,
            CYCLIST_ORANGE_COLOR
          )
        ) {
          std.color.copy(targetColor);
        }
      }
    }
  });
}

function collectObjectDisposables(root: THREE.Object3D): Array<{ dispose: () => void }> {
  const unique = new Set<{ dispose: () => void }>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) unique.add(mesh.geometry);
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) {
        if (m) unique.add(m);
      }
    } else if (mesh.material) {
      unique.add(mesh.material);
    }
  });
  return Array.from(unique);
}

/**
 * Builds composite 3D road cyclists for the AI peloton synchronously from the bundled
 * `cyclist_30f1e77f.js` model (no legacy fallback, no async fetch/blob import) plus
 * translucent 3D slipstream airflow ribbons when drafting.
 */
export function createPelotonMeshSystem(
  initialRiders: readonly PelotonRiderState[],
  shadowsEnabled: boolean,
  distanceFogUniforms?: DistanceFogUniforms
): PelotonMeshSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const cyclistDisposables: Array<{ dispose: () => void }> = [];

  // Contact shadow disc under each bicycle
  const shadowGeo = new THREE.CircleGeometry(0.68, 14);
  shadowGeo.rotateX(-Math.PI / 2);
  shadowGeo.scale(0.56, 1, 1.48);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0b120e,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  disposables.push(shadowGeo, shadowMat);

  const instances: RiderRigInstance[] = [];

  for (const spec of initialRiders) {
    const root = new THREE.Group();

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.015;
    root.add(shadow);

    const cyclist = createCyclist(THREE);
    recolorCyclistKit(cyclist.object, spec.jerseyColor);

    cyclist.object.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = shadowsEnabled;
        mesh.receiveShadow = false;
      }
    });

    if (distanceFogUniforms) {
      applyDistanceFogToObject(cyclist.object, distanceFogUniforms);
    }

    // cyclist_30f1e77f.js faces -Z; peloton heading convention faces +Z
    const mount = new THREE.Group();
    mount.rotation.y = Math.PI;
    mount.add(cyclist.object);
    root.add(mount);
    group.add(root);

    cyclistDisposables.push(...collectObjectDisposables(cyclist.object));

    instances.push({
      root,
      cyclist,
      prevCrankAngle: spec.crankAngle,
      initialized: false,
    });
  }

  // 3D Slipstream Airflow Streaks (4 sleek translucent ribbons streaming behind drafted rider)
  const slipstreamGroup = new THREE.Group();
  slipstreamGroup.visible = false;
  const streakGeo = new THREE.PlaneGeometry(0.12, 1.85);
  streakGeo.rotateX(-Math.PI / 2);
  const streakMat = new THREE.MeshBasicMaterial({
    color: 0xd6f4ff,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(streakGeo, streakMat);

  const streaks: THREE.Mesh[] = [];
  const streakOffsets = [
    { x: -0.42, y: 0.72, phase: 0.0 },
    { x: 0.42, y: 0.72, phase: 0.25 },
    { x: -0.24, y: 1.18, phase: 0.52 },
    { x: 0.24, y: 1.18, phase: 0.77 },
  ];
  for (let i = 0; i < streakOffsets.length; i++) {
    const m = new THREE.Mesh(streakGeo, streakMat);
    slipstreamGroup.add(m);
    streaks.push(m);
  }
  group.add(slipstreamGroup);

  // Subtle inter-rider slipstream ribbons connecting drafting teammates in a 60 km/h paceline
  const pacelineStreakGeo = new THREE.PlaneGeometry(0.085, 1.15);
  pacelineStreakGeo.rotateX(-Math.PI / 2);
  const pacelineStreakMat = new THREE.MeshBasicMaterial({
    color: 0xe6f7ff,
    transparent: true,
    opacity: 0.3,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(pacelineStreakGeo, pacelineStreakMat);

  const maxPacelineStreaks = Math.max(6, initialRiders.length * 2);
  const pacelineStreaks: THREE.Mesh[] = [];
  for (let i = 0; i < maxPacelineStreaks; i++) {
    const m = new THREE.Mesh(pacelineStreakGeo, pacelineStreakMat);
    m.visible = false;
    group.add(m);
    pacelineStreaks.push(m);
  }

  // Pre-allocated scratch helpers (zero GC inside update!)
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  let prevElapsed: number | null = null;

  return {
    group,
    update: (
      riders,
      draft,
      playerPos,
      playerHeading,
      elapsed,
      nextShadows,
      cullTo85DegForwardFov = false
    ) => {
      const dt =
        prevElapsed === null || elapsed < prevElapsed
          ? 0
          : Math.min(0.1, elapsed - prevElapsed);
      prevElapsed = elapsed;

      const count = Math.min(riders.length, instances.length);
      for (let i = 0; i < count; i++) {
        const r = riders[i];
        const inst = instances[i];

        const deltaCrank =
          ((r.crankAngle - inst.prevCrankAngle) % (Math.PI * 2) + Math.PI * 2) %
          (Math.PI * 2);
        inst.prevCrankAngle = r.crankAngle;

        if (cullTo85DegForwardFov) {
          inst.root.visible = isPointInRiderForwardFov(
            playerPos.x,
            playerPos.z,
            playerHeading,
            r.x,
            r.z,
            PROCEDURAL_FORWARD_FOV_DEG,
            2.2
          );
          if (!inst.root.visible) continue;
        } else {
          inst.root.visible = true;
        }

        inst.root.position.set(r.x, r.y, r.z);
        _euler.set(-r.pitch, r.heading, r.roll, 'YXZ');
        inst.root.quaternion.setFromEuler(_euler);

        if (!inst.initialized) {
          // Seed exact starting crank phase without moving wheels or turning steering
          inst.cyclist.update(1, (r.crankAngle / (Math.PI * 2)) * 60, 0, 0);
          inst.initialized = true;
        } else {
          const cadenceRpm =
            dt > 1e-5 ? ((deltaCrank / (Math.PI * 2)) / dt) * 60 : 0;
          // turn = 0 because inst.root.quaternion already encodes exact heading, pitch, and lean roll
          inst.cyclist.update(dt, cadenceRpm, 0, r.speed);
        }
      }

      // Animate subtle airflow streaks between drafting paceline teammates (zero GC)
      let pStreakCursor = 0;
      for (let i = 0; i < count; i++) {
        const r = riders[i];
        if (!instances[i].root.visible) continue;
        if (!r.isDrafting || r.draftingTargetIndex < 0 || r.draftingTargetIndex >= count) continue;
        if (!instances[r.draftingTargetIndex].root.visible) continue;
        const ahead = riders[r.draftingTargetIndex];
        const dx = r.x - ahead.x;
        const dy = r.y - ahead.y;
        const dz = r.z - ahead.z;
        const fwdX = Math.sin(ahead.heading);
        const fwdZ = Math.cos(ahead.heading);
        const rightX = -fwdZ;
        const rightZ = fwdX;

        for (let lane = 0; lane < 2; lane++) {
          if (pStreakCursor >= pacelineStreaks.length) break;
          const m = pacelineStreaks[pStreakCursor++];
          const sideSign = lane === 0 ? -1 : 1;
          const progress = (elapsed * 3.1 + i * 0.27 + lane * 0.5) % 1;
          const frac = 0.18 + progress * 0.66;
          m.visible = true;
          m.position.set(
            ahead.x + dx * frac + rightX * (sideSign * 0.26),
            ahead.y + dy * frac + 0.86 + Math.sin(elapsed * 9 + i + lane) * 0.03,
            ahead.z + dz * frac + rightZ * (sideSign * 0.26)
          );
          m.rotation.set(0, ahead.heading, 0);
          const pulse = Math.sin(progress * Math.PI);
          m.scale.set(0.8 + pulse * 0.3, 1, 0.55 + pulse * 0.65);
        }
      }
      for (let i = pStreakCursor; i < pacelineStreaks.length; i++) {
        pacelineStreaks[i].visible = false;
      }

      // Sync 3D slipstream airflow ribbons between drafted rider and player
      if (draft.draftStrength > 0.12 && draft.targetIndex >= 0 && draft.targetIndex < riders.length) {
        const target = riders[draft.targetIndex];
        slipstreamGroup.visible = true;
        streakMat.opacity = Math.min(0.42, draft.draftStrength * 0.45);

        const fwdX = Math.sin(playerHeading);
        const fwdZ = Math.cos(playerHeading);
        const rightX = -fwdZ;
        const rightZ = fwdX;
        const gap = Math.max(2.2, Math.min(11.5, draft.distanceMeters));

        for (let i = 0; i < streaks.length; i++) {
          const cfg = streakOffsets[i];
          const progress = (elapsed * 2.4 + cfg.phase) % 1;
          const distFromTarget = 0.6 + progress * (gap - 0.9);
          const sx = target.x - fwdX * distFromTarget + rightX * cfg.x;
          const sz = target.z - fwdZ * distFromTarget + rightZ * cfg.x;
          const sy =
            target.y * (1 - progress) + playerPos.y * progress + cfg.y + Math.sin(elapsed * 8 + i) * 0.04;
          const mesh = streaks[i];
          mesh.position.set(sx, sy, sz);
          mesh.rotation.set(0, playerHeading, 0);
          const scalePulse = Math.sin(progress * Math.PI);
          mesh.scale.set(0.85 + scalePulse * 0.4, 1, 0.6 + scalePulse * 0.85);
        }
      } else {
        slipstreamGroup.visible = false;
      }

      // Sync shadow flag lazily if toggled
      if (nextShadows !== shadowsEnabled) {
        shadowsEnabled = nextShadows;
        for (const inst of instances) {
          inst.root.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && mesh.geometry !== shadowGeo) {
              mesh.castShadow = nextShadows;
            }
          });
        }
      }
    },
    dispose: () => {
      for (const d of cyclistDisposables) {
        d.dispose();
      }
      cyclistDisposables.length = 0;
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
