import * as THREE from 'three';
import { resolvePackAssetUrl } from './assetPacks';
import { applyDistanceFogToObject, type DistanceFogUniforms } from './distanceFog';
import type { DraftingState, PelotonRiderState } from './peloton';
import { isPointInRiderForwardFov, PROCEDURAL_FORWARD_FOV_DEG } from './track';

export const CYCLIST_ASSET_PATH = 'assets/aistudio/cyclist_30f1e77f.js';
const CYCLIST_ORANGE_HEX = 0xf4500f;
const CYCLIST_ORANGE_COLOR = new THREE.Color(CYCLIST_ORANGE_HEX);

export interface ExternalCyclistHandle {
  object: THREE.Group;
  update: (dt: number, cadence: number, turn: number, speed: number) => void;
}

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

interface LegacyRiderRig {
  container: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  crankGroup: THREE.Group;
  leftThigh: THREE.Group;
  leftCalf: THREE.Group;
  rightThigh: THREE.Group;
  rightCalf: THREE.Group;
  torsoGroup: THREE.Group;
}

interface RiderRigInstance {
  root: THREE.Group;
  legacyRig: LegacyRiderRig | null;
  externalMount: THREE.Group | null;
  externalCyclist: ExternalCyclistHandle | null;
  jerseyColor: string;
  prevCrankAngle: number;
  externalInitialized: boolean;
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

let cyclistFactoryPromise: Promise<CreateCyclistFactory | null> | null = null;

function loadExternalCyclistFactory(): Promise<CreateCyclistFactory | null> {
  if (cyclistFactoryPromise) return cyclistFactoryPromise;
  const baseUrl =
    (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL ?? '/';
  const moduleUrl = resolvePackAssetUrl(baseUrl, '', CYCLIST_ASSET_PATH);

  cyclistFactoryPromise = fetch(moduleUrl)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${moduleUrl}`);
      }
      const source = await res.text();
      const blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      try {
        const mod = (await import(/* @vite-ignore */ blobUrl)) as {
          createCyclist?: CreateCyclistFactory;
        };
        if (typeof mod?.createCyclist === 'function') {
          return mod.createCyclist;
        }
        console.warn(`[pelotonMesh] ${moduleUrl} did not export createCyclist.`);
        return null;
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    })
    .catch((err) => {
      console.warn(`[pelotonMesh] Failed to load ${moduleUrl}; keeping fallback riders.`, err);
      cyclistFactoryPromise = null;
      return null;
    });

  return cyclistFactoryPromise;
}

/**
 * Builds composite 3D road cyclists for the AI peloton using the attached
 * `cyclist_30f1e77f.js` model (with instant synchronous fallback until the module loads)
 * plus translucent 3D slipstream airflow ribbons when drafting.
 */
export function createPelotonMeshSystem(
  initialRiders: readonly PelotonRiderState[],
  shadowsEnabled: boolean,
  distanceFogUniforms?: DistanceFogUniforms
): PelotonMeshSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const legacyDisposables: Array<{ dispose: () => void }> = [];
  const externalDisposables: Array<{ dispose: () => void }> = [];
  let disposed = false;
  let legacyDisposed = false;

  // Shared bike & rider geometries for instant initial render before cyclist_30f1e77f.js loads
  const tireGeo = new THREE.TorusGeometry(0.325, 0.022, 8, 22);
  tireGeo.rotateY(Math.PI / 2);
  const rimGeo = new THREE.TorusGeometry(0.295, 0.016, 6, 20);
  rimGeo.rotateY(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.09, 8);
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.006, 0.57, 0.006);

  const tubeDownGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.64, 8);
  const tubeTopGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.56, 8);
  const tubeSeatGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.54, 8);
  const stayGeo = new THREE.CylinderGeometry(0.011, 0.012, 0.44, 6);
  const forkGeo = new THREE.CylinderGeometry(0.016, 0.013, 0.42, 6);
  const barGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.42, 8);
  barGeo.rotateZ(Math.PI / 2);
  const dropGeo = new THREE.TorusGeometry(0.065, 0.013, 6, 10, Math.PI);
  dropGeo.rotateY(Math.PI / 2);
  const saddleGeo = new THREE.BoxGeometry(0.13, 0.04, 0.25);
  const chainringGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.016, 12);
  chainringGeo.rotateZ(Math.PI / 2);

  const pelvisGeo = new THREE.CapsuleGeometry(0.12, 0.14, 6, 10);
  pelvisGeo.rotateZ(Math.PI / 2);
  const torsoGeo = new THREE.CapsuleGeometry(0.145, 0.34, 6, 12);
  const stripeGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.1, 12);
  const headGeo = new THREE.SphereGeometry(0.105, 10, 8);
  const helmetGeo = new THREE.SphereGeometry(0.118, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
  helmetGeo.scale(0.95, 0.92, 1.24);
  const visorGeo = new THREE.BoxGeometry(0.15, 0.042, 0.05);
  const armGeo = new THREE.CapsuleGeometry(0.042, 0.48, 5, 8);
  const thighGeo = new THREE.CapsuleGeometry(0.062, 0.31, 5, 8);
  thighGeo.translate(0, -0.185, 0);
  const calfGeo = new THREE.CapsuleGeometry(0.046, 0.32, 5, 8);
  calfGeo.translate(0, -0.185, 0);
  const shoeGeo = new THREE.BoxGeometry(0.085, 0.06, 0.21);
  shoeGeo.translate(0, -0.37, 0.045);

  // Contact shadow disc under each bicycle (persists across both legacy & cyclist_30f1e77f.js)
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

  legacyDisposables.push(
    tireGeo,
    rimGeo,
    hubGeo,
    spokeGeo,
    tubeDownGeo,
    tubeTopGeo,
    tubeSeatGeo,
    stayGeo,
    forkGeo,
    barGeo,
    dropGeo,
    saddleGeo,
    chainringGeo,
    pelvisGeo,
    torsoGeo,
    stripeGeo,
    headGeo,
    helmetGeo,
    visorGeo,
    armGeo,
    thighGeo,
    calfGeo,
    shoeGeo
  );

  // Shared neutral bike materials for fallback
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.85, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.42, metalness: 0.45 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xb8c0c8, roughness: 0.3, metalness: 0.78 });
  const bibShortsMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.82, metalness: 0.05 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xdca987, roughness: 0.72, metalness: 0.02 });
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x161c26, roughness: 0.15, metalness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.48, metalness: 0.08 });
  legacyDisposables.push(
    tireMat,
    rimMat,
    metalMat,
    bibShortsMat,
    skinMat,
    visorMat,
    shoeMat
  );

  function buildWheel(): THREE.Group {
    const w = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    const hub = new THREE.Mesh(hubGeo, metalMat);
    const s1 = new THREE.Mesh(spokeGeo, metalMat);
    const s2 = new THREE.Mesh(spokeGeo, metalMat);
    s2.rotation.x = Math.PI / 3;
    const s3 = new THREE.Mesh(spokeGeo, metalMat);
    s3.rotation.x = (Math.PI * 2) / 3;
    tire.castShadow = shadowsEnabled;
    w.add(tire, rim, hub, s1, s2, s3);
    return w;
  }

  const instances: RiderRigInstance[] = [];

  for (const spec of initialRiders) {
    const root = new THREE.Group();

    // Persistent contact shadow
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.015;
    root.add(shadow);

    // Lightweight fallback rig shown until cyclist_30f1e77f.js finishes loading
    const container = new THREE.Group();

    const frameMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.frameColor),
      roughness: 0.34,
      metalness: 0.45,
    });
    const jerseyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.jerseyColor),
      roughness: 0.72,
      metalness: 0.04,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.accentColor),
      roughness: 0.65,
      metalness: 0.06,
    });
    const helmetMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.helmetColor),
      roughness: 0.28,
      metalness: 0.18,
    });
    legacyDisposables.push(frameMat, jerseyMat, accentMat, helmetMat);

    // Wheels (+Z is forward in rider local space)
    const frontWheel = buildWheel();
    frontWheel.position.set(0, 0.345, 0.56);
    const rearWheel = buildWheel();
    rearWheel.position.set(0, 0.345, -0.52);
    container.add(frontWheel, rearWheel);

    // Aero road bike frame
    const downTube = new THREE.Mesh(tubeDownGeo, frameMat);
    downTube.position.set(0, 0.56, 0.2);
    downTube.rotation.x = -0.82;
    downTube.castShadow = shadowsEnabled;

    const topTube = new THREE.Mesh(tubeTopGeo, frameMat);
    topTube.position.set(0, 0.8, 0.12);
    topTube.rotation.x = Math.PI / 2 - 0.08;
    topTube.castShadow = shadowsEnabled;

    const seatTube = new THREE.Mesh(tubeSeatGeo, frameMat);
    seatTube.position.set(0, 0.6, -0.09);
    seatTube.rotation.x = 0.22;

    const leftStay = new THREE.Mesh(stayGeo, frameMat);
    leftStay.position.set(0.045, 0.56, -0.34);
    leftStay.rotation.x = 0.82;
    const rightStay = new THREE.Mesh(stayGeo, frameMat);
    rightStay.position.set(-0.045, 0.56, -0.34);
    rightStay.rotation.x = 0.82;

    const leftFork = new THREE.Mesh(forkGeo, frameMat);
    leftFork.position.set(0.05, 0.55, 0.49);
    leftFork.rotation.x = -0.32;
    const rightFork = new THREE.Mesh(forkGeo, frameMat);
    rightFork.position.set(-0.05, 0.55, 0.49);
    rightFork.rotation.x = -0.32;

    const handlebar = new THREE.Mesh(barGeo, tireMat);
    handlebar.position.set(0, 0.91, 0.48);
    const leftDrop = new THREE.Mesh(dropGeo, tireMat);
    leftDrop.position.set(0.2, 0.85, 0.5);
    const rightDrop = new THREE.Mesh(dropGeo, tireMat);
    rightDrop.position.set(-0.2, 0.85, 0.5);

    const saddle = new THREE.Mesh(saddleGeo, tireMat);
    saddle.position.set(0, 0.97, -0.17);

    const crankGroup = new THREE.Group();
    crankGroup.position.set(0, 0.34, -0.02);
    const chainring = new THREE.Mesh(chainringGeo, metalMat);
    chainring.position.set(-0.045, 0, 0);
    crankGroup.add(chainring);

    container.add(
      downTube,
      topTube,
      seatTube,
      leftStay,
      rightStay,
      leftFork,
      rightFork,
      handlebar,
      leftDrop,
      rightDrop,
      saddle,
      crankGroup
    );

    // Cyclist body in forward-leaning aero road stance
    const pelvis = new THREE.Mesh(pelvisGeo, bibShortsMat);
    pelvis.position.set(0, 1.03, -0.18);
    pelvis.castShadow = shadowsEnabled;
    container.add(pelvis);

    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 1.06, -0.14);
    torsoGroup.rotation.x = 0.72;

    const torso = new THREE.Mesh(torsoGeo, jerseyMat);
    torso.position.set(0, 0.24, 0);
    torso.castShadow = shadowsEnabled;

    const chestStripe = new THREE.Mesh(stripeGeo, accentMat);
    chestStripe.position.set(0, 0.27, 0);

    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.set(0, 0.56, 0.04);
    head.castShadow = shadowsEnabled;

    const helmet = new THREE.Mesh(helmetGeo, helmetMat);
    helmet.position.set(0, 0.59, 0.03);
    helmet.rotation.x = -0.35;
    helmet.castShadow = shadowsEnabled;

    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 0.56, 0.13);

    const leftArm = new THREE.Mesh(armGeo, jerseyMat);
    leftArm.position.set(0.18, 0.24, 0.25);
    leftArm.rotation.x = 0.88;
    leftArm.rotation.z = -0.08;

    const rightArm = new THREE.Mesh(armGeo, jerseyMat);
    rightArm.position.set(-0.18, 0.24, 0.25);
    rightArm.rotation.x = 0.88;
    rightArm.rotation.z = 0.08;

    torsoGroup.add(torso, chestStripe, head, helmet, visor, leftArm, rightArm);
    container.add(torsoGroup);

    const buildLeg = (sideX: number) => {
      const thighGroup = new THREE.Group();
      thighGroup.position.set(sideX, 1.01, -0.16);
      const thighMesh = new THREE.Mesh(thighGeo, bibShortsMat);
      thighMesh.castShadow = shadowsEnabled;
      thighGroup.add(thighMesh);

      const calfGroup = new THREE.Group();
      calfGroup.position.set(0, -0.37, 0);
      const calfMesh = new THREE.Mesh(calfGeo, skinMat);
      const shoeMesh = new THREE.Mesh(shoeGeo, shoeMat);
      calfGroup.add(calfMesh, shoeMesh);
      thighGroup.add(calfGroup);

      container.add(thighGroup);
      return { thighGroup, calfGroup };
    };

    const leftLeg = buildLeg(0.125);
    const rightLeg = buildLeg(-0.125);

    root.add(container);
    group.add(root);

    instances.push({
      root,
      legacyRig: {
        container,
        frontWheel,
        rearWheel,
        crankGroup,
        leftThigh: leftLeg.thighGroup,
        leftCalf: leftLeg.calfGroup,
        rightThigh: rightLeg.thighGroup,
        rightCalf: rightLeg.calfGroup,
        torsoGroup,
      },
      externalMount: null,
      externalCyclist: null,
      jerseyColor: spec.jerseyColor,
      prevCrankAngle: spec.crankAngle,
      externalInitialized: false,
    });
  }

  function disposeLegacyRigs(): void {
    if (legacyDisposed) return;
    legacyDisposed = true;
    for (const inst of instances) {
      if (inst.legacyRig) {
        inst.root.remove(inst.legacyRig.container);
        inst.legacyRig = null;
      }
    }
    for (const d of legacyDisposables) {
      d.dispose();
    }
    legacyDisposables.length = 0;
  }

  // Upgrade all peloton riders to the attached cyclist_30f1e77f.js model
  void loadExternalCyclistFactory().then((createCyclist) => {
    if (disposed || !createCyclist) return;

    for (const inst of instances) {
      const cyclist = createCyclist(THREE);
      recolorCyclistKit(cyclist.object, inst.jerseyColor);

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

      inst.externalMount = mount;
      inst.externalCyclist = cyclist;
      inst.externalInitialized = false;
      inst.root.add(mount);

      externalDisposables.push(...collectObjectDisposables(cyclist.object));
    }

    disposeLegacyRigs();
  });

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

  function applyLegPose(thigh: THREE.Group, calf: THREE.Group, crankAng: number) {
    const s = Math.sin(crankAng);
    const c = Math.cos(crankAng);
    const thighPitch = -0.78 - 0.34 * s + 0.14 * c;
    const kneeBend = 1.05 + 0.48 * s - 0.18 * c;
    thigh.rotation.x = thighPitch;
    calf.rotation.x = Math.max(0.28, kneeBend);
  }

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

        if (inst.externalCyclist) {
          if (!inst.externalInitialized) {
            // Seed exact starting crank phase without moving wheels or turning steering
            inst.externalCyclist.update(1, (r.crankAngle / (Math.PI * 2)) * 60, 0, 0);
            inst.externalInitialized = true;
          } else {
            const cadenceRpm =
              dt > 1e-5 ? ((deltaCrank / (Math.PI * 2)) / dt) * 60 : 0;
            // turn = 0 because inst.root.quaternion already encodes exact heading, pitch, and lean roll
            inst.externalCyclist.update(dt, cadenceRpm, 0, r.speed);
          }
        } else if (inst.legacyRig) {
          const leg = inst.legacyRig;
          leg.frontWheel.rotation.x = r.wheelAngle;
          leg.rearWheel.rotation.x = r.wheelAngle;
          leg.crankGroup.rotation.x = r.crankAngle;

          applyLegPose(leg.leftThigh, leg.leftCalf, r.crankAngle);
          applyLegPose(leg.rightThigh, leg.rightCalf, r.crankAngle + Math.PI);

          const baseTorsoPitch = r.isDrafting ? 0.88 : r.pacelineGroup ? 0.82 : 0.72;
          leg.torsoGroup.rotation.z =
            Math.sin(r.crankAngle) * (r.pacelineGroup ? 0.024 : 0.035);
          leg.torsoGroup.rotation.x =
            baseTorsoPitch + Math.cos(r.crankAngle * 2) * 0.014;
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
      disposed = true;
      disposeLegacyRigs();
      for (const d of externalDisposables) {
        d.dispose();
      }
      externalDisposables.length = 0;
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
