import * as THREE from 'three';
import { buildSanitizedExportRoot } from './exporter';
import { createProRiderModel } from './proRiderModel';
import type { ProceduralTextureSet } from './textures';
import type { BikeModelType, RiderModelType } from './types';

export interface VehicleCockpitRig {
  root: THREE.Group;
  cockpitCameraAnchor: THREE.Vector3;
  hoodCameraAnchor: THREE.Vector3;
  setFirstPersonMode: (isFirstPerson: boolean) => void;
  setRiderModel: (model: RiderModelType) => void;
  setBikeModel: (model: BikeModelType) => void;
  setGroundRoll: (rollRad: number) => void;
  getCrankAngle: () => number;
  getFrontLightWorldRay: (originOut: THREE.Vector3, dirOut: THREE.Vector3) => void;
  buildExportClone: (includeRider: boolean) => THREE.Group;
  update: (
    dt: number,
    speedMs: number,
    wheelTurn: number,
    steerAngle: number,
    steerInput: number,
    cadenceRpm: number,
    isPedaling: boolean,
    gearLabel: string,
    lightOn: boolean,
    nightBacklight: number
  ) => void;
  dispose: () => void;
}

const WHEEL_RADIUS = 0.35;
const CRANK_RADIUS = 0.165;
const THIGH_LEN = 0.42;
const SHIN_LEN = 0.41;

const _yUp = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpMid = new THREE.Vector3();

function orientCylinderBetween(
  obj: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  scaleY = false
) {
  _tmpMid.addVectors(a, b).multiplyScalar(0.5);
  _tmpDir.subVectors(b, a);
  const len = _tmpDir.length();
  obj.position.copy(_tmpMid);
  if (len > 1e-5) {
    _tmpDir.divideScalar(len);
    obj.quaternion.setFromUnitVectors(_yUp, _tmpDir);
  }
  if (scaleY) {
    obj.scale.set(1, Math.max(0.001, len), 1);
  }
}

/**
 * Stylized procedural 3D Road Cyclist & 22-Speed Aero Road Bicycle.
 * Oriented in vehicle-local space: +Z forward, +Y up, +X left.
 * Includes deep-section spinning aero wheels, crimson/carbon diamond frame,
 * steering fork + drop handlebars + live cycling head-unit computer,
 * 1 central handlebar Light (SpotLight + volumetric glow cone),
 * zero wipers, and an articulated 2-bone IK pedaling rider.
 */
export function createVehicleCockpitRig(
  textures: ProceduralTextureSet,
  _isSoftwareGl: boolean
): VehicleCockpitRig {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // --- PBR Materials (stylized 3D road cyclist palette matching reference art & snippet) ---
  const frameRedMat = new THREE.MeshPhysicalMaterial({
    color: 0xe63946,
    metalness: 0.52,
    roughness: 0.28,
    clearcoat: 0.78,
    clearcoatRoughness: 0.18,
  });
  const frameWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f6f9,
    metalness: 0.14,
    roughness: 0.22,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
  });
  const bottleSmokeMat = new THREE.MeshStandardMaterial({
    color: 0x242830,
    metalness: 0.1,
    roughness: 0.36,
  });
  const roundedSaddleMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d23,
    metalness: 0.08,
    roughness: 0.54,
  });
  const saddleChannelMat = new THREE.MeshStandardMaterial({
    color: 0x101216,
    metalness: 0.06,
    roughness: 0.72,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1e2128,
    metalness: 0.22,
    roughness: 0.46,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x181a1d,
    metalness: 0.04,
    roughness: 0.88,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xd2d8de,
    metalness: 0.86,
    roughness: 0.24,
  });
  const blackHardwareMat = new THREE.MeshStandardMaterial({
    color: 0x14161a,
    metalness: 0.36,
    roughness: 0.42,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x262936,
    metalness: 0.06,
    roughness: 0.74,
  });
  const orangeJerseyMat = new THREE.MeshStandardMaterial({
    color: 0xf46b1a,
    metalness: 0.04,
    roughness: 0.7,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8f8f5,
    metalness: 0.08,
    roughness: 0.24,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf1ac78,
    metalness: 0.02,
    roughness: 0.68,
  });
  const whiteGearMat = new THREE.MeshStandardMaterial({
    color: 0xf5f5f2,
    metalness: 0.06,
    roughness: 0.42,
  });
  const barTapeMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    metalness: 0.04,
    roughness: 0.92,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0xdaf0ff,
    transparent: true,
    opacity: 0.42,
    roughness: 0.1,
    metalness: 0.15,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0xf24816,
    emissive: new THREE.Color(0xff4410),
    emissiveIntensity: 0.85,
    roughness: 0.22,
  });
  const lightLensMat = new THREE.MeshStandardMaterial({
    color: 0xfffaf0,
    emissive: new THREE.Color(0xffefbe),
    emissiveIntensity: 0.2,
    roughness: 0.14,
  });

  // Live out-front cycling computer display canvas (only redrawn when values change)
  const compCanvas = document.createElement('canvas');
  compCanvas.width = 256;
  compCanvas.height = 160;
  const compCtx = compCanvas.getContext('2d')!;
  const compTex = new THREE.CanvasTexture(compCanvas);
  compTex.colorSpace = THREE.SRGBColorSpace;
  const compScreenMat = new THREE.MeshStandardMaterial({
    map: compTex,
    emissiveMap: compTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.55,
    roughness: 0.22,
  });

  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const tireContactShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  disposables.push(
    frameRedMat,
    frameWhiteMat,
    bottleSmokeMat,
    roundedSaddleMat,
    saddleChannelMat,
    carbonMat,
    tireMat,
    alloyMat,
    blackHardwareMat,
    suitMat,
    orangeJerseyMat,
    helmetMat,
    skinMat,
    whiteGearMat,
    barTapeMat,
    visorMat,
    tailLightMat,
    lightLensMat,
    compTex,
    compScreenMat,
    contactShadowMat,
    tireContactShadowMat
  );

  // Roll-stabilized ground contact shadow rig beneath bicycle:
  // pairs soft chassis ambient occlusion with dedicated rear-tire & steered front-tire contact patches
  const contactShadowGroup = new THREE.Group();
  contactShadowGroup.userData.excludeFromExport = true;
  root.add(contactShadowGroup);

  const shadowGeo = new THREE.PlaneGeometry(1.12, 2.22);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowPlane = new THREE.Mesh(shadowGeo, contactShadowMat);
  shadowPlane.position.set(0, 0.007, 0);
  contactShadowGroup.add(shadowPlane);

  const tirePatchGeo = new THREE.PlaneGeometry(0.19, 0.58);
  tirePatchGeo.rotateX(-Math.PI / 2);
  const rearTireShadow = new THREE.Mesh(tirePatchGeo, tireContactShadowMat);
  rearTireShadow.position.set(0, 0.009, -0.56);
  const frontTireShadow = new THREE.Mesh(tirePatchGeo, tireContactShadowMat);
  frontTireShadow.position.set(0, 0.009, 0.56);
  contactShadowGroup.add(rearTireShadow, frontTireShadow);
  disposables.push(shadowGeo, tirePatchGeo);

  // --- Helper for creating a fixed frame tube between two local points ---
  function addFrameTube(
    parent: THREE.Object3D,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    rTop: number,
    rBot: number,
    mat: THREE.Material,
    radialSegs = 10
  ): THREE.Mesh {
    const len = p1.distanceTo(p2);
    const geo = new THREE.CylinderGeometry(rTop, rBot, len, radialSegs);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    orientCylinderBetween(mesh, p1, p2);
    parent.add(mesh);
    return mesh;
  }

  // --- Shared Deep-Section Aero Wheel Builder ---
  const tireGeo = new THREE.TorusGeometry(WHEEL_RADIUS - 0.028, 0.028, 12, 32);
  tireGeo.rotateY(Math.PI / 2);
  const aeroRimGeo = new THREE.TorusGeometry(WHEEL_RADIUS - 0.062, 0.026, 10, 32);
  aeroRimGeo.rotateY(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.11, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const discRotorGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.007, 16);
  discRotorGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.CylinderGeometry(0.0032, 0.0032, (WHEEL_RADIUS - 0.068) * 2, 5);
  disposables.push(tireGeo, aeroRimGeo, hubGeo, discRotorGeo, spokeGeo);

  function buildAeroWheel(includeCassette: boolean): THREE.Group {
    const wheel = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(aeroRimGeo, carbonMat);
    rim.castShadow = true;
    const hub = new THREE.Mesh(hubGeo, blackHardwareMat);
    const rotor = new THREE.Mesh(discRotorGeo, alloyMat);
    rotor.position.set(0.042, 0, 0);
    wheel.add(tire, rim, hub, rotor);

    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Mesh(spokeGeo, blackHardwareMat);
      sp.rotation.x = (i / 6) * Math.PI;
      wheel.add(sp);
    }

    if (includeCassette) {
      // Stepped 6-sprocket metallic road cassette matching rear-view reference
      const cogRadii = [0.064, 0.056, 0.049, 0.043, 0.037, 0.031];
      for (let i = 0; i < cogRadii.length; i++) {
        const cogGeo = new THREE.CylinderGeometry(cogRadii[i], cogRadii[i], 0.0032, 18);
        cogGeo.rotateZ(Math.PI / 2);
        disposables.push(cogGeo);
        const cog = new THREE.Mesh(cogGeo, i % 2 === 0 ? alloyMat : blackHardwareMat);
        cog.position.set(-0.025 - i * 0.0046, 0, 0);
        wheel.add(cog);
      }
    }
    return wheel;
  }

  // --- 1. Rear Wheel & Crimson/Carbon Diamond Frame ---
  const rearWheel = buildAeroWheel(true);
  rearWheel.position.set(0, WHEEL_RADIUS, -0.56);
  root.add(rearWheel);

  const ptBB = new THREE.Vector3(0, 0.34, -0.10);
  const ptSeatTop = new THREE.Vector3(0, 0.81, -0.25);
  const ptHeadBot = new THREE.Vector3(0, 0.69, 0.38);
  const ptHeadTop = new THREE.Vector3(0, 0.86, 0.35);
  const ptRearL = new THREE.Vector3(0.062, WHEEL_RADIUS, -0.56);
  const ptRearR = new THREE.Vector3(-0.062, WHEEL_RADIUS, -0.56);
  const ptBBL = new THREE.Vector3(0.036, 0.34, -0.10);
  const ptBBR = new THREE.Vector3(-0.036, 0.34, -0.10);
  const ptSaddlePost = new THREE.Vector3(0, 0.94, -0.285);

  const framePaintMeshes: THREE.Mesh[] = [];
  const classicTopTube = addFrameTube(root, ptSeatTop, ptHeadTop, 0.02, 0.022, frameRedMat); // Classic round top tube

  // Sculpted flat-topped carbon aero top tube for the Aero White bike variant
  const topTubeLen = ptSeatTop.distanceTo(ptHeadTop);
  const aeroTopTubeShape = new THREE.Shape();
  // Cross-section in local XY (+Y faces straight up): wide crisp flat upper deck, chamfered shoulders, tapered belly
  aeroTopTubeShape.moveTo(-0.024, 0.0155);
  aeroTopTubeShape.lineTo(0.024, 0.0155);
  aeroTopTubeShape.quadraticCurveTo(0.029, 0.0155, 0.0285, 0.009);
  aeroTopTubeShape.bezierCurveTo(0.027, -0.004, 0.021, -0.018, 0.011, -0.021);
  aeroTopTubeShape.quadraticCurveTo(0, -0.0225, -0.011, -0.021);
  aeroTopTubeShape.bezierCurveTo(-0.021, -0.018, -0.027, -0.004, -0.0285, 0.009);
  aeroTopTubeShape.quadraticCurveTo(-0.029, 0.0155, -0.024, 0.0155);

  const aeroTopTubeGeo = new THREE.ExtrudeGeometry(aeroTopTubeShape, {
    depth: topTubeLen,
    steps: 8,
    bevelEnabled: false,
    curveSegments: 10,
  });
  aeroTopTubeGeo.translate(0, 0, -topTubeLen * 0.5);
  // Gently flare forward toward head tube (+Z) while keeping upper deck strictly flat
  const ttPos = aeroTopTubeGeo.attributes.position;
  for (let i = 0; i < ttPos.count; i++) {
    const z = ttPos.getZ(i);
    const t = THREE.MathUtils.clamp((z + topTubeLen * 0.5) / topTubeLen, 0, 1);
    const widthScale = 0.88 + t * 0.28;
    const depthScale = 0.90 + t * 0.22;
    const y = ttPos.getY(i);
    ttPos.setX(i, ttPos.getX(i) * widthScale);
    ttPos.setY(i, y >= 0.012 ? y : y * depthScale);
  }
  aeroTopTubeGeo.computeVertexNormals();
  disposables.push(aeroTopTubeGeo);

  const aeroTopTube = new THREE.Mesh(aeroTopTubeGeo, frameWhiteMat);
  aeroTopTube.castShadow = true;
  aeroTopTube.receiveShadow = true;
  aeroTopTube.position.copy(ptSeatTop).add(ptHeadTop).multiplyScalar(0.5);
  aeroTopTube.lookAt(ptHeadTop);
  aeroTopTube.visible = false;
  root.add(aeroTopTube);

  framePaintMeshes.push(
    classicTopTube,
    addFrameTube(root, ptBB, ptHeadBot, 0.027, 0.025, frameRedMat), // Down tube
    addFrameTube(root, ptBB, ptSeatTop, 0.022, 0.023, frameRedMat), // Seat tube
    addFrameTube(root, ptHeadBot, ptHeadTop, 0.026, 0.026, frameRedMat) // Head tube
  );
  addFrameTube(root, ptSeatTop, ptRearL, 0.01, 0.011, carbonMat, 8); // Left seatstay
  addFrameTube(root, ptSeatTop, ptRearR, 0.01, 0.011, carbonMat, 8); // Right seatstay
  addFrameTube(root, ptBBL, ptRearL, 0.013, 0.011, carbonMat, 8); // Left chainstay
  addFrameTube(root, ptBBR, ptRearR, 0.013, 0.011, carbonMat, 8); // Right chainstay
  addFrameTube(root, ptSeatTop, ptSaddlePost, 0.016, 0.016, carbonMat, 10); // Aero seatpost

  // Bottom bracket shell, chainring & chain runs
  const bbShellGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.09, 14);
  bbShellGeo.rotateZ(Math.PI / 2);
  const chainringGeo = new THREE.CylinderGeometry(0.104, 0.104, 0.012, 20);
  chainringGeo.rotateZ(Math.PI / 2);
  const saddleGeo = new THREE.BoxGeometry(0.135, 0.042, 0.27);
  const bottleGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.18, 12);
  // Sleek recessed vertical aero seatpost tail-light strip & narrow bezel matching reference
  const rearLedBezelGeo = new THREE.BoxGeometry(0.017, 0.102, 0.012);
  const rearLedGeo = new THREE.BoxGeometry(0.009, 0.084, 0.008);
  const seatstayBridgeGeo = new THREE.BoxGeometry(0.046, 0.032, 0.014);
  const emblemBarGeo = new THREE.BoxGeometry(0.0038, 0.022, 0.003);
  const derailleurBodyGeo = new THREE.BoxGeometry(0.018, 0.034, 0.032);
  const derailleurCageGeo = new THREE.BoxGeometry(0.012, 0.088, 0.020);
  const pulleyGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12);
  pulleyGeo.rotateZ(Math.PI / 2);
  disposables.push(
    bbShellGeo,
    chainringGeo,
    saddleGeo,
    bottleGeo,
    rearLedBezelGeo,
    rearLedGeo,
    seatstayBridgeGeo,
    emblemBarGeo,
    derailleurBodyGeo,
    derailleurCageGeo,
    pulleyGeo
  );

  // Sculpted ergonomic rounded road saddle for the Aero White bike variant
  const roundedSaddleGroup = new THREE.Group();
  roundedSaddleGroup.position.set(0, 0.958, -0.27);
  roundedSaddleGroup.visible = false;

  const saddleShape = new THREE.Shape();
  // Drawn in 2D (x = width, y = -Z so +y maps to rear tail after rotateX(-PI/2))
  saddleShape.moveTo(0, 0.118);
  saddleShape.bezierCurveTo(0.036, 0.118, 0.062, 0.104, 0.064, 0.072);
  saddleShape.bezierCurveTo(0.065, 0.046, 0.052, 0.022, 0.036, -0.012);
  saddleShape.bezierCurveTo(0.024, -0.038, 0.017, -0.088, 0.014, -0.122);
  saddleShape.quadraticCurveTo(0.008, -0.138, 0, -0.138);
  saddleShape.quadraticCurveTo(-0.008, -0.138, -0.014, -0.122);
  saddleShape.bezierCurveTo(-0.017, -0.088, -0.024, -0.038, -0.036, -0.012);
  saddleShape.bezierCurveTo(-0.052, 0.022, -0.065, 0.046, -0.064, 0.072);
  saddleShape.bezierCurveTo(-0.062, 0.104, -0.036, 0.118, 0, 0.118);

  const roundedSaddleShellGeo = new THREE.ExtrudeGeometry(saddleShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.011,
    bevelSegments: 5,
    curveSegments: 16,
  });
  roundedSaddleShellGeo.rotateX(-Math.PI / 2);
  roundedSaddleShellGeo.translate(0, -0.006, 0);
  // Subtle ergonomic crown & gentle upturned rear tail camber so the rear profile is sleek and curved
  const rsPos = roundedSaddleShellGeo.attributes.position;
  for (let i = 0; i < rsPos.count; i++) {
    const x = rsPos.getX(i);
    const y = rsPos.getY(i);
    const z = rsPos.getZ(i);
    const rearT = THREE.MathUtils.clamp((-z - 0.02) / 0.11, 0, 1);
    const tailLift = rearT * rearT * 0.01;
    const crownDrop = -(x * x) * 1.45;
    rsPos.setY(i, y + tailLift + crownDrop);
  }
  roundedSaddleShellGeo.computeVertexNormals();

  const saddleChannelGeo = new THREE.CapsuleGeometry(0.007, 0.085, 5, 8);
  saddleChannelGeo.rotateX(Math.PI / 2);
  saddleChannelGeo.scale(1.1, 0.32, 1.0);
  const saddleRailGeo = new THREE.CylinderGeometry(0.0038, 0.0038, 0.14, 8);
  saddleRailGeo.rotateX(Math.PI / 2);
  const saddleClampGeo = new THREE.BoxGeometry(0.052, 0.016, 0.028);
  disposables.push(roundedSaddleShellGeo, saddleChannelGeo, saddleRailGeo, saddleClampGeo);

  const roundedSaddleShell = new THREE.Mesh(roundedSaddleShellGeo, roundedSaddleMat);
  roundedSaddleShell.castShadow = true;
  roundedSaddleShell.receiveShadow = true;
  const saddleChannel = new THREE.Mesh(saddleChannelGeo, saddleChannelMat);
  saddleChannel.position.set(0, 0.018, -0.018);
  const railL = new THREE.Mesh(saddleRailGeo, alloyMat);
  railL.position.set(0.024, -0.019, -0.015);
  const railR = new THREE.Mesh(saddleRailGeo, alloyMat);
  railR.position.set(-0.024, -0.019, -0.015);
  const railClamp = new THREE.Mesh(saddleClampGeo, blackHardwareMat);
  railClamp.position.set(0, -0.022, -0.016);
  roundedSaddleGroup.add(roundedSaddleShell, saddleChannel, railL, railR, railClamp);

  const bbShell = new THREE.Mesh(bbShellGeo, carbonMat);
  bbShell.position.copy(ptBB);
  const chainring = new THREE.Mesh(chainringGeo, carbonMat);
  chainring.position.set(-0.068, 0.34, -0.10);
  const saddle = new THREE.Mesh(saddleGeo, carbonMat);
  saddle.position.set(0, 0.96, -0.27);
  saddle.castShadow = true;

  // Water bottle tucked on the down tube
  const bottle = new THREE.Mesh(bottleGeo, whiteGearMat);
  bottle.position.set(0, 0.53, 0.09);
  bottle.rotation.x = 0.72;

  // Slim vertical glowing orange-red aero seatpost tail-light strip aligned along seatpost slope
  const rearLedGroup = new THREE.Group();
  rearLedGroup.position.set(0, 0.876, -0.278);
  rearLedGroup.rotation.x = 0.263;
  const rearLedBezel = new THREE.Mesh(rearLedBezelGeo, blackHardwareMat);
  const rearLed = new THREE.Mesh(rearLedGeo, tailLightMat);
  rearLed.position.set(0, 0, -0.005);
  rearLedGroup.add(rearLedBezel, rearLed);

  // Seatstay bridge plate & crisp white geometric X / hourglass emblem facing rear above rear tire
  const seatstayBridgeGroup = new THREE.Group();
  seatstayBridgeGroup.position.set(0, 0.728, -0.304);
  seatstayBridgeGroup.rotation.x = 0.56;
  const seatstayBridge = new THREE.Mesh(seatstayBridgeGeo, carbonMat);
  const emblemBarL = new THREE.Mesh(emblemBarGeo, whiteGearMat);
  emblemBarL.position.set(0, 0, -0.0085);
  emblemBarL.rotation.z = 0.52;
  const emblemBarR = new THREE.Mesh(emblemBarGeo, whiteGearMat);
  emblemBarR.position.set(0, 0, -0.0085);
  emblemBarR.rotation.z = -0.52;
  seatstayBridgeGroup.add(seatstayBridge, emblemBarL, emblemBarR);

  // Drive-side (-X) compact rear derailleur body + vertical twin-pulley cage below rear dropout
  const rearDerailleurGroup = new THREE.Group();
  rearDerailleurGroup.position.set(-0.056, WHEEL_RADIUS - 0.048, -0.574);
  const derBody = new THREE.Mesh(derailleurBodyGeo, blackHardwareMat);
  derBody.position.set(0, 0.022, 0.006);
  const derCage = new THREE.Mesh(derailleurCageGeo, blackHardwareMat);
  derCage.position.set(0.004, -0.028, -0.004);
  derCage.rotation.x = 0.14;
  const upperPulley = new THREE.Mesh(pulleyGeo, alloyMat);
  upperPulley.position.set(0.004, -0.002, 0.001);
  const lowerPulley = new THREE.Mesh(pulleyGeo, alloyMat);
  lowerPulley.position.set(0.004, -0.056, -0.008);
  rearDerailleurGroup.add(derBody, derCage, upperPulley, lowerPulley);

  root.add(
    bbShell,
    chainring,
    saddle,
    roundedSaddleGroup,
    bottle,
    rearLedGroup,
    seatstayBridgeGroup,
    rearDerailleurGroup
  );

  // Upper & lower chain lines on drive side (-X) feeding cleanly through the rear derailleur lower pulley
  addFrameTube(
    root,
    new THREE.Vector3(-0.056, 0.435, -0.10),
    new THREE.Vector3(-0.042, 0.402, -0.56),
    0.0052,
    0.0052,
    alloyMat,
    6
  );
  addFrameTube(
    root,
    new THREE.Vector3(-0.056, 0.245, -0.10),
    new THREE.Vector3(-0.052, WHEEL_RADIUS - 0.108, -0.582),
    0.0052,
    0.0052,
    alloyMat,
    6
  );

  // --- 2. Steerable Front Fork, Front Aero Wheel, Drop Handlebars, Bike Computer & 1 Central Light ---
  const frontForkPivot = new THREE.Group();
  frontForkPivot.position.set(0, 0, 0.39);
  root.add(frontForkPivot);

  const frontWheel = buildAeroWheel(false);
  frontWheel.position.set(0, WHEEL_RADIUS, 0.17); // World Z = 0.56
  frontForkPivot.add(frontWheel);

  // Twin aero fork blades & crown
  const forkCrownL = new THREE.Vector3(0.028, 0.69, -0.01);
  const forkCrownR = new THREE.Vector3(-0.028, 0.69, -0.01);
  const frontHubL = new THREE.Vector3(0.058, WHEEL_RADIUS, 0.17);
  const frontHubR = new THREE.Vector3(-0.058, WHEEL_RADIUS, 0.17);
  framePaintMeshes.push(
    addFrameTube(frontForkPivot, forkCrownL, frontHubL, 0.016, 0.012, frameRedMat, 8),
    addFrameTube(frontForkPivot, forkCrownR, frontHubR, 0.016, 0.012, frameRedMat, 8)
  );

  // Steerer & forward stem
  const stemBase = new THREE.Vector3(0, 0.86, -0.04);
  const stemTip = new THREE.Vector3(0, 0.90, 0.075);
  addFrameTube(frontForkPivot, new THREE.Vector3(0, 0.69, -0.01), stemBase, 0.018, 0.018, carbonMat, 10);
  addFrameTube(frontForkPivot, stemBase, stemTip, 0.018, 0.018, carbonMat, 10);

  // Horizontal handlebar top bar (width 0.44m)
  const barL = new THREE.Vector3(0.22, 0.90, 0.075);
  const barR = new THREE.Vector3(-0.22, 0.90, 0.075);
  const classicTopBar = addFrameTube(frontForkPivot, barL, barR, 0.017, 0.017, barTapeMat, 10);

  // Flattened wing-profile carbon aero handlebar top section for the Aero White bike variant
  const aeroBarWidth = 0.44;
  const aeroWingShape = new THREE.Shape();
  // Cross-section in 2D: X = front-to-back chord (+X = forward leading edge), Y = slim vertical thickness
  aeroWingShape.moveTo(-0.026, 0.0068);
  aeroWingShape.lineTo(0.021, 0.0074);
  aeroWingShape.quadraticCurveTo(0.030, 0.0068, 0.030, 0.0);
  aeroWingShape.quadraticCurveTo(0.029, -0.0074, 0.016, -0.008);
  aeroWingShape.lineTo(-0.021, -0.0062);
  aeroWingShape.quadraticCurveTo(-0.030, -0.004, -0.030, 0.0012);
  aeroWingShape.quadraticCurveTo(-0.030, 0.0064, -0.026, 0.0068);

  const aeroBarGeo = new THREE.ExtrudeGeometry(aeroWingShape, {
    depth: aeroBarWidth,
    steps: 24,
    bevelEnabled: false,
    curveSegments: 10,
  });
  // Extrusion runs along +Z; rotate so extrusion runs along X (-0.22..+0.22), chord along Z (+Z forward), thickness along Y
  aeroBarGeo.translate(0, 0, -aeroBarWidth * 0.5);
  aeroBarGeo.rotateY(-Math.PI / 2);
  const abPos = aeroBarGeo.attributes.position;
  for (let i = 0; i < abPos.count; i++) {
    const x = abPos.getX(i);
    const y = abPos.getY(i);
    const z = abPos.getZ(i);
    const ax = Math.abs(x);
    // Smoothly blend center stem clamp (|x| < 0.042) & outer drop bends (|x| > 0.19) into broad flat aero wings
    const centerBlend = 1 - THREE.MathUtils.smoothstep(ax, 0.022, 0.068);
    const tipBlend = THREE.MathUtils.smoothstep(ax, 0.175, 0.22);
    const roundBlend = Math.max(centerBlend * 0.72, tipBlend);
    // Wide flat chord on the aero wing sections; slightly taller/narrower at stem clamp & outer bends
    const chordScale = THREE.MathUtils.lerp(1.06, 0.56, roundBlend);
    const heightScale = THREE.MathUtils.lerp(0.95, 1.85, roundBlend);
    // Subtle ergonomic backward sweep on outer wings
    const backSweep = (1 - centerBlend) * (1 - tipBlend) * 0.006;
    abPos.setY(i, y * heightScale);
    abPos.setZ(i, z * chordScale - backSweep);
  }
  aeroBarGeo.computeVertexNormals();
  disposables.push(aeroBarGeo);

  const aeroTopBar = new THREE.Mesh(aeroBarGeo, carbonMat);
  aeroTopBar.position.set(0, 0.90, 0.075);
  aeroTopBar.castShadow = true;
  aeroTopBar.receiveShadow = true;
  aeroTopBar.visible = false;
  frontForkPivot.add(aeroTopBar);

  // Forward brake/shift hoods & curved road drops on both sides
  const hoodGeo = new THREE.BoxGeometry(0.042, 0.072, 0.095);
  const leverGeo = new THREE.BoxGeometry(0.014, 0.105, 0.018);
  disposables.push(hoodGeo, leverGeo);

  for (const side of [-1, 1]) {
    const corner = new THREE.Vector3(side * 0.22, 0.90, 0.075);
    const hoodPt = new THREE.Vector3(side * 0.215, 0.905, 0.185);
    const dropBot = new THREE.Vector3(side * 0.218, 0.77, 0.18);
    const dropEnd = new THREE.Vector3(side * 0.218, 0.755, 0.06);
    addFrameTube(frontForkPivot, corner, hoodPt, 0.015, 0.015, barTapeMat, 8);
    addFrameTube(frontForkPivot, hoodPt, dropBot, 0.014, 0.014, barTapeMat, 8);
    addFrameTube(frontForkPivot, dropBot, dropEnd, 0.014, 0.014, barTapeMat, 8);

    const hood = new THREE.Mesh(hoodGeo, carbonMat);
    hood.position.set(side * 0.215, 0.93, 0.195);
    hood.rotation.x = 0.22;
    const lever = new THREE.Mesh(leverGeo, alloyMat);
    lever.position.set(side * 0.215, 0.845, 0.225);
    lever.rotation.x = -0.15;
    frontForkPivot.add(hood, lever);
  }

  // Out-front Live Cycling Computer (visible cleanly in 1st-person Rider view!)
  const compArmGeo = new THREE.BoxGeometry(0.022, 0.012, 0.085);
  const compBodyGeo = new THREE.BoxGeometry(0.076, 0.018, 0.102);
  const compScreenGeo = new THREE.PlaneGeometry(0.064, 0.088);
  compScreenGeo.rotateX(-Math.PI / 2);
  disposables.push(compArmGeo, compBodyGeo, compScreenGeo);

  const compGroup = new THREE.Group();
  compGroup.position.set(0, 0.922, 0.15);
  compGroup.rotation.x = -0.34; // Angled nicely toward rider's eyes
  const compArm = new THREE.Mesh(compArmGeo, carbonMat);
  compArm.position.set(0, -0.008, -0.045);
  const compBody = new THREE.Mesh(compBodyGeo, carbonMat);
  const compScreen = new THREE.Mesh(compScreenGeo, compScreenMat);
  compScreen.position.set(0, 0.01, 0);
  compScreen.rotation.y = Math.PI; // Right-side up facing rider at -Z
  compGroup.add(compArm, compBody, compScreen);
  frontForkPivot.add(compGroup);

  // --- 3. Single Central Bike Light ("Light") — 1 Housing & 1 Road-Casting SpotLight (no volumetric cone) ---
  const lightHousingGeo = new THREE.CylinderGeometry(0.028, 0.025, 0.095, 14);
  lightHousingGeo.rotateX(Math.PI / 2);
  const lightBezelGeo = new THREE.TorusGeometry(0.027, 0.005, 8, 16);
  const lightLensGeo = new THREE.CircleGeometry(0.024, 14);
  disposables.push(lightHousingGeo, lightBezelGeo, lightLensGeo);

  const lightHousing = new THREE.Mesh(lightHousingGeo, carbonMat);
  lightHousing.position.set(0, 0.855, 0.145);
  const lightBezel = new THREE.Mesh(lightBezelGeo, alloyMat);
  lightBezel.position.set(0, 0.855, 0.193);
  const lightLens = new THREE.Mesh(lightLensGeo, lightLensMat);
  lightLens.position.set(0, 0.855, 0.195);
  frontForkPivot.add(lightHousing, lightBezel, lightLens);

  const centralSpotLight = new THREE.SpotLight(0xfff1cc, 0, 82, Math.PI * 0.27, 0.62, 1.2);
  centralSpotLight.position.set(0, 0.88, 0.21);
  centralSpotLight.target.position.set(0, 0.05, 28);
  frontForkPivot.add(centralSpotLight, centralSpotLight.target);

  // --- 4. Animated Crankset & Pedals ---
  const crankPivot = new THREE.Group();
  crankPivot.position.copy(ptBB);
  root.add(crankPivot);

  const crankArmGeo = new THREE.BoxGeometry(0.018, CRANK_RADIUS, 0.028);
  const pedalGeo = new THREE.BoxGeometry(0.085, 0.02, 0.068);
  disposables.push(crankArmGeo, pedalGeo);

  // Left crank (+X) extends toward +Y at crankAngle = 0
  const leftCrankArm = new THREE.Mesh(crankArmGeo, carbonMat);
  leftCrankArm.position.set(0.072, CRANK_RADIUS * 0.5, 0);
  const leftPedal = new THREE.Mesh(pedalGeo, carbonMat);
  leftPedal.position.set(0.115, CRANK_RADIUS, 0);

  // Right crank (-X) extends toward -Y at crankAngle = 0
  const rightCrankArm = new THREE.Mesh(crankArmGeo, carbonMat);
  rightCrankArm.position.set(-0.072, -CRANK_RADIUS * 0.5, 0);
  const rightPedal = new THREE.Mesh(pedalGeo, carbonMat);
  rightPedal.position.set(-0.115, -CRANK_RADIUS, 0);

  crankPivot.add(leftCrankArm, leftPedal, rightCrankArm, rightPedal);

  // --- 5. Stylized Articulated 3D Cyclist ---
  // Group hidden only in 1st-person Rider mode so head/helmet/torso never obstruct the camera
  const riderUpperBody = new THREE.Group();
  root.add(riderUpperBody);

  // Pelvis seated cleanly on racing saddle
  const pelvisGeo = new THREE.SphereGeometry(0.145, 14, 12);
  pelvisGeo.scale(1.12, 0.78, 1.05);
  const pelvis = new THREE.Mesh(pelvisGeo, suitMat);
  pelvis.position.set(0, 1.04, -0.27);
  pelvis.castShadow = true;
  riderUpperBody.add(pelvis);

  // Hip/waist pivot so the cyclist's torso leans smoothly into left/right corners
  const torsoPivotOrigin = new THREE.Vector3(0, 1.04, -0.25);
  const torsoLeanPivot = new THREE.Group();
  torsoLeanPivot.position.copy(torsoPivotOrigin);
  riderUpperBody.add(torsoLeanPivot);

  // Aerodynamic forward-leaning torso wearing short-sleeve orange cycling jersey
  const torsoGeo = new THREE.CapsuleGeometry(0.155, 0.34, 10, 16);
  torsoGeo.scale(1.08, 1.0, 0.86);
  const torso = new THREE.Mesh(torsoGeo, orangeJerseyMat);
  torso.position.set(0, 1.24 - torsoPivotOrigin.y, -0.06 - torsoPivotOrigin.z);
  torso.rotation.x = 0.88; // Forward road-bike aero tuck toward +Z
  torso.castShadow = true;
  torsoLeanPivot.add(torso);

  // Sleek tucked shoulders matching the orange cycling jersey (local to torsoLeanPivot)
  const shoulderGeo = new THREE.SphereGeometry(0.068, 12, 10);
  const leftShoulderLocal = new THREE.Vector3(
    0.155,
    1.31 - torsoPivotOrigin.y,
    0.09 - torsoPivotOrigin.z
  );
  const rightShoulderLocal = new THREE.Vector3(
    -0.155,
    1.31 - torsoPivotOrigin.y,
    0.09 - torsoPivotOrigin.z
  );
  const leftShoulder = new THREE.Mesh(shoulderGeo, orangeJerseyMat);
  leftShoulder.position.copy(leftShoulderLocal);
  const rightShoulder = new THREE.Mesh(shoulderGeo, orangeJerseyMat);
  rightShoulder.position.copy(rightShoulderLocal);
  torsoLeanPivot.add(leftShoulder, rightShoulder);

  // Neck, stylized head, fully white vented aero helmet & clear visor goggles
  const neckGeo = new THREE.CylinderGeometry(0.048, 0.058, 0.11, 10);
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 1.41 - torsoPivotOrigin.y, 0.15 - torsoPivotOrigin.z);
  neck.rotation.x = 0.42;

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.50 - torsoPivotOrigin.y, 0.21 - torsoPivotOrigin.z);
  headGroup.rotation.x = 0.14;

  const headGeo = new THREE.SphereGeometry(0.112, 16, 14);
  headGeo.scale(0.94, 1.04, 1.04);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.castShadow = true;

  // Sculpted fully white aero road helmet shell (no red sticker)
  const helmetShellGeo = new THREE.SphereGeometry(0.128, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62);
  helmetShellGeo.scale(1.02, 0.96, 1.24);
  const helmetShell = new THREE.Mesh(helmetShellGeo, helmetMat);
  helmetShell.position.set(0, 0.015, -0.012);
  helmetShell.castShadow = true;

  // Matching white aero helmet center ridge
  const helmetCrestGeo = new THREE.BoxGeometry(0.032, 0.036, 0.21);
  const helmetCrest = new THREE.Mesh(helmetCrestGeo, helmetMat);
  helmetCrest.position.set(0, 0.122, -0.018);

  // Clear aero cycling sunglasses/visor
  const visorGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.052, 14, 1, true, -Math.PI * 0.36, Math.PI * 0.72);
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 0.012, 0.018);

  headGroup.add(headMesh, helmetShell, helmetCrest, visor);
  torsoLeanPivot.add(neck, headGroup);

  disposables.push(
    pelvisGeo,
    torsoGeo,
    shoulderGeo,
    neckGeo,
    headGeo,
    helmetShellGeo,
    helmetCrestGeo,
    visorGeo
  );

  // --- 6. Articulated Short-Sleeve Arms & Gloved Hands Gripping Handlebar Hoods ---
  // Note: orientCylinderBetween maps -Y (-0.5) to shoulder and +Y (+0.5) to elbow
  const upperSleeveGeo = new THREE.CylinderGeometry(0.044, 0.049, 0.56, 10);
  upperSleeveGeo.translate(0, -0.22, 0); // Orange short sleeve covering shoulder to mid-bicep
  const upperArmSkinGeo = new THREE.CylinderGeometry(0.036, 0.041, 0.48, 10);
  upperArmSkinGeo.translate(0, 0.26, 0); // Bare skin from short-sleeve cuff down to elbow
  const forearmGeo = new THREE.CylinderGeometry(0.029, 0.036, 1, 10);
  const gloveGeo = new THREE.SphereGeometry(0.044, 10, 8);
  gloveGeo.scale(0.95, 0.85, 1.22);
  disposables.push(upperSleeveGeo, upperArmSkinGeo, forearmGeo, gloveGeo);

  const armUpperMeshes: THREE.Object3D[] = [];
  const forearmMeshes: THREE.Mesh[] = [];
  const gloveMeshes: THREE.Mesh[] = [];

  for (const side of [1, -1]) {
    const upperGroup = new THREE.Group();
    const upperSleeve = new THREE.Mesh(upperSleeveGeo, orangeJerseyMat);
    upperSleeve.castShadow = true;
    const upperSkin = new THREE.Mesh(upperArmSkinGeo, skinMat);
    upperSkin.castShadow = true;
    upperGroup.add(upperSleeve, upperSkin);
    riderUpperBody.add(upperGroup);
    armUpperMeshes.push(upperGroup);

    const fore = new THREE.Mesh(forearmGeo, skinMat);
    fore.castShadow = true;
    root.add(fore);
    forearmMeshes.push(fore);

    const glove = new THREE.Mesh(gloveGeo, barTapeMat);
    glove.castShadow = true;
    root.add(glove);
    gloveMeshes.push(glove);
  }

  // --- 6b. Rider-View (1st-Person) Ghost Arms: 85% transparent fill (opacity 0.15) + 75% transparent outline (opacity 0.25) ---
  // Uses a 3-pass renderOrder (10: depth-only mask, 11: BackSide outline hull, 12: inner fill) so both arm segments
  // and elbow joints composite as one seamless translucent silhouette with a crisp uniform outer outline.
  const firstPersonArmsGroup = new THREE.Group();
  firstPersonArmsGroup.visible = false;
  firstPersonArmsGroup.userData.excludeFromExport = true;
  root.add(firstPersonArmsGroup);

  const fpUpperGeo = new THREE.CylinderGeometry(0.036, 0.044, 1, 12);
  const fpForeGeo = new THREE.CylinderGeometry(0.028, 0.036, 1, 12);
  const fpElbowGeo = new THREE.SphereGeometry(0.0365, 10, 8);

  const fpUpperOutlineGeo = new THREE.CylinderGeometry(0.042, 0.050, 1.01, 12);
  const fpForeOutlineGeo = new THREE.CylinderGeometry(0.034, 0.042, 1.01, 12);
  const fpElbowOutlineGeo = new THREE.SphereGeometry(0.0425, 10, 8);

  const fpArmDepthMaskMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    transparent: true,
    opacity: 0.0,
  });
  const fpArmOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x101815,
    transparent: true,
    opacity: 0.25, // 75% transparent outline
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
  });
  const fpArmFillMat = new THREE.MeshStandardMaterial({
    color: 0xdab692,
    roughness: 0.72,
    metalness: 0.04,
    transparent: true,
    opacity: 0.15, // 85% transparent arm fill
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
  });

  disposables.push(
    fpUpperGeo,
    fpForeGeo,
    fpElbowGeo,
    fpUpperOutlineGeo,
    fpForeOutlineGeo,
    fpElbowOutlineGeo,
    fpArmDepthMaskMat,
    fpArmOutlineMat,
    fpArmFillMat
  );

  interface FirstPersonArmRig {
    upperGroup: THREE.Group;
    elbowGroup: THREE.Group;
    foreGroup: THREE.Group;
  }
  const fpArmRigs: FirstPersonArmRig[] = [];

  for (let i = 0; i < 2; i++) {
    const upperGroup = new THREE.Group();
    const upperMask = new THREE.Mesh(fpUpperGeo, fpArmDepthMaskMat);
    upperMask.renderOrder = 10;
    const upperOutline = new THREE.Mesh(fpUpperOutlineGeo, fpArmOutlineMat);
    upperOutline.renderOrder = 11;
    const upperFill = new THREE.Mesh(fpUpperGeo, fpArmFillMat);
    upperFill.renderOrder = 12;
    upperGroup.add(upperMask, upperOutline, upperFill);

    const elbowGroup = new THREE.Group();
    const elbowMask = new THREE.Mesh(fpElbowGeo, fpArmDepthMaskMat);
    elbowMask.renderOrder = 10;
    const elbowOutline = new THREE.Mesh(fpElbowOutlineGeo, fpArmOutlineMat);
    elbowOutline.renderOrder = 11;
    const elbowFill = new THREE.Mesh(fpElbowGeo, fpArmFillMat);
    elbowFill.renderOrder = 12;
    elbowGroup.add(elbowMask, elbowOutline, elbowFill);

    const foreGroup = new THREE.Group();
    const foreMask = new THREE.Mesh(fpForeGeo, fpArmDepthMaskMat);
    foreMask.renderOrder = 10;
    const foreOutline = new THREE.Mesh(fpForeOutlineGeo, fpArmOutlineMat);
    foreOutline.renderOrder = 11;
    const foreFill = new THREE.Mesh(fpForeGeo, fpArmFillMat);
    foreFill.renderOrder = 12;
    foreGroup.add(foreMask, foreOutline, foreFill);

    firstPersonArmsGroup.add(upperGroup, elbowGroup, foreGroup);
    fpArmRigs.push({ upperGroup, elbowGroup, foreGroup });
  }

  // --- 7. Articulated 2-Bone IK Pedaling Legs (Shorts, Skin, White Socks, White Cycling Shoes) ---
  // Note: orientCylinderBetween maps -Y to the start joint (hip/knee) and +Y to the end joint (knee/ankle)
  // Bare thigh skin starts well below the shorts hem (+0.04..+0.50) so skin never pokes out at the hip!
  const thighUnitGeo = new THREE.CylinderGeometry(0.052, 0.059, 0.46, 12);
  thighUnitGeo.translate(0, 0.27, 0);
  const thighShortUnitGeo = new THREE.CylinderGeometry(0.062, 0.075, 0.68, 12);
  thighShortUnitGeo.translate(0, -0.19, 0); // Covers upper thigh seamlessly from inside pelvis (-0.53) to mid-thigh (+0.15)
  const hipJointGeo = new THREE.SphereGeometry(0.074, 12, 10);
  const kneeGeo = new THREE.SphereGeometry(0.049, 10, 8);
  const shinUnitGeo = new THREE.CylinderGeometry(0.032, 0.046, 1, 10);
  const sockUnitGeo = new THREE.CylinderGeometry(0.034, 0.039, 0.44, 10);
  sockUnitGeo.translate(0, 0.28, 0); // Lower calf/ankle (+Y) above white cycling shoe
  const shoeGeo = new THREE.BoxGeometry(0.088, 0.064, 0.21);
  const shoeHeelGeo = new THREE.BoxGeometry(0.092, 0.058, 0.05);
  disposables.push(
    thighUnitGeo,
    thighShortUnitGeo,
    hipJointGeo,
    kneeGeo,
    shinUnitGeo,
    sockUnitGeo,
    shoeGeo,
    shoeHeelGeo
  );

  interface LegRig {
    side: number;
    hipCapMesh: THREE.Mesh;
    thighGroup: THREE.Group;
    kneeMesh: THREE.Mesh;
    shinGroup: THREE.Group;
    shoeGroup: THREE.Group;
  }

  const legsGroup = new THREE.Group();
  root.add(legsGroup);
  const legRigs: LegRig[] = [];

  for (const side of [1, -1]) {
    const hipCapMesh = new THREE.Mesh(hipJointGeo, suitMat);
    hipCapMesh.castShadow = true;

    const thighGroup = new THREE.Group();
    const thighSkin = new THREE.Mesh(thighUnitGeo, skinMat);
    thighSkin.castShadow = true;
    const thighShort = new THREE.Mesh(thighShortUnitGeo, suitMat);
    thighShort.castShadow = true;
    thighGroup.add(thighSkin, thighShort);

    const kneeMesh = new THREE.Mesh(kneeGeo, skinMat);
    kneeMesh.castShadow = true;

    const shinGroup = new THREE.Group();
    const shinSkin = new THREE.Mesh(shinUnitGeo, skinMat);
    shinSkin.castShadow = true;
    const sock = new THREE.Mesh(sockUnitGeo, whiteGearMat);
    sock.castShadow = true;
    shinGroup.add(shinSkin, sock);

    const shoeGroup = new THREE.Group();
    const shoeBody = new THREE.Mesh(shoeGeo, whiteGearMat);
    shoeBody.position.set(0, 0.025, 0.02);
    shoeBody.castShadow = true;
    const shoeHeel = new THREE.Mesh(shoeHeelGeo, whiteGearMat);
    shoeHeel.position.set(0, 0.026, -0.072);
    shoeHeel.castShadow = true;
    shoeGroup.add(shoeBody, shoeHeel);

    legsGroup.add(hipCapMesh, thighGroup, kneeMesh, shinGroup, shoeGroup);
    legRigs.push({ side, hipCapMesh, thighGroup, kneeMesh, shinGroup, shoeGroup });
  }

  // --- 7b. Optional High-Detail Sculpted Anatomical Pro Cyclist Model (mounted on the same bike) ---
  const proRider = createProRiderModel(root, ptBB);

  // Camera anchors:
  // - cockpitCameraAnchor ("Rider"): 1st-person cyclist eye view framing drop handlebars, gloved hands & live computer above HUD dock!
  // - hoodCameraAnchor ("Shoulder"): Over-the-shoulder stylized 3D cyclist view matching reference image!
  const cockpitCameraAnchor = new THREE.Vector3(0, 1.24, -0.16);
  const hoodCameraAnchor = new THREE.Vector3(-0.34, 1.54, -1.38);

  // Scratch vectors for zero-GC per-frame IK
  const _hip = new THREE.Vector3();
  const _knee = new THREE.Vector3();
  const _ankle = new THREE.Vector3();
  const _shoulderPos = new THREE.Vector3();
  const _handPos = new THREE.Vector3();
  const _elbowPos = new THREE.Vector3();
  const _fpShoulderPos = new THREE.Vector3();
  const _fpElbowPos = new THREE.Vector3();

  let crankAngle = Math.PI * 0.35;
  let currentTorsoLean = 0;
  let lastTotalTorsoRoll = 0;
  let lastSteerAngle = 0;
  let isFirstPersonMode = false;
  let activeRiderModel: RiderModelType = 'classic';
  let activeBikeModel: BikeModelType = 'classic';
  let lastCompKey = '';

  function redrawBikeComputer(speedKmh: number, gearLabel: string, cadence: number) {
    const key = `${speedKmh}|${gearLabel}|${cadence}`;
    if (key === lastCompKey) return;
    lastCompKey = key;

    compCtx.fillStyle = '#101815';
    compCtx.fillRect(0, 0, 256, 160);
    compCtx.strokeStyle = '#3b9eff';
    compCtx.lineWidth = 4;
    compCtx.strokeRect(4, 4, 248, 152);

    // Speed large readout
    compCtx.fillStyle = '#f6f3e8';
    compCtx.font = '700 66px ui-monospace, SFMono-Regular, monospace';
    compCtx.textAlign = 'center';
    compCtx.textBaseline = 'middle';
    compCtx.fillText(String(speedKmh), 128, 56);

    compCtx.fillStyle = '#8fa898';
    compCtx.font = '600 18px system-ui, sans-serif';
    compCtx.fillText('KM/H', 128, 98);

    // Bottom split: Gear & Cadence
    compCtx.fillStyle = '#1b2922';
    compCtx.fillRect(10, 114, 236, 38);

    compCtx.fillStyle = '#e9b44c';
    compCtx.font = '700 22px ui-monospace, SFMono-Regular, monospace';
    compCtx.textAlign = 'left';
    compCtx.fillText(`G${gearLabel}/24`, 20, 134);

    compCtx.fillStyle = '#9fe2ff';
    compCtx.textAlign = 'right';
    compCtx.fillText(`${cadence} RPM`, 236, 134);

    compTex.needsUpdate = true;
  }

  function updateLimbs(steerAngle: number) {
    // 1. Solve 2-Bone IK for both pedaling legs in YZ plane
    for (let i = 0; i < legRigs.length; i++) {
      const leg = legRigs[i];
      const a = crankAngle + (leg.side === 1 ? 0 : Math.PI);
      const footX = leg.side * 0.118;
      const footY = ptBB.y + Math.cos(a) * CRANK_RADIUS + 0.032;
      const footZ = ptBB.z + Math.sin(a) * CRANK_RADIUS;

      _hip.set(leg.side * 0.11, 1.0, -0.25);
      _ankle.set(footX, footY, footZ);

      const dz = footZ - _hip.z;
      const dy = footY - _hip.y;
      const maxReach = THIGH_LEN + SHIN_LEN - 0.008;
      const dist = Math.max(0.16, Math.min(maxReach, Math.hypot(dz, dy)));
      const cosAlpha = THREE.MathUtils.clamp(
        (THIGH_LEN * THIGH_LEN + dist * dist - SHIN_LEN * SHIN_LEN) / (2 * THIGH_LEN * dist),
        -1,
        1
      );
      const alpha = Math.acos(cosAlpha);
      const baseAng = Math.atan2(dy, dz);
      // Knee bends forward (+Z) and up (+Y)
      const kneeAng = baseAng + alpha;
      _knee.set(
        leg.side * 0.118,
        _hip.y + Math.sin(kneeAng) * THIGH_LEN,
        _hip.z + Math.cos(kneeAng) * THIGH_LEN
      );

      leg.hipCapMesh.position.copy(_hip);
      orientCylinderBetween(leg.thighGroup, _hip, _knee, true);
      leg.kneeMesh.position.copy(_knee);
      orientCylinderBetween(leg.shinGroup, _knee, _ankle, true);

      leg.shoeGroup.position.set(footX, footY - 0.018, footZ);
      // Slight natural ankle toe-dip through bottom of pedal stroke
      leg.shoeGroup.rotation.x = 0.12 - Math.cos(a) * 0.14;
    }

    // 2. Connect leaning shoulders -> elbows -> gloved hands locked onto steered handlebar hoods
    torsoLeanPivot.updateMatrix();
    const cosS = Math.cos(steerAngle);
    const sinS = Math.sin(steerAngle);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      const localShoulder = side === 1 ? leftShoulderLocal : rightShoulderLocal;
      _shoulderPos.copy(localShoulder).applyMatrix4(torsoLeanPivot.matrix);

      // Local hood grip position inside frontForkPivot: (side * 0.215, 0.94, 0.185)
      const lx = side * 0.215;
      const lz = 0.185;
      // Rotate by steerAngle around Y at frontForkPivot (0, 0, 0.39)
      const worldHandX = lx * cosS + lz * sinS;
      const worldHandZ = 0.39 - lx * sinS + lz * cosS;
      _handPos.set(worldHandX, 0.945, worldHandZ);

      _elbowPos.set(
        (_shoulderPos.x + _handPos.x) * 0.52 + side * 0.035,
        (_shoulderPos.y + _handPos.y) * 0.5 - 0.075,
        (_shoulderPos.z + _handPos.z) * 0.5 - 0.035
      );

      orientCylinderBetween(armUpperMeshes[i], _shoulderPos, _elbowPos, true);
      orientCylinderBetween(forearmMeshes[i], _elbowPos, _handPos, true);
      gloveMeshes[i].position.copy(_handPos);

      // Update 1st-person Rider view basic translucent arms smoothly into steered handlebar grips
      _fpShoulderPos.set(side * 0.27, 1.02, -0.02);
      _fpElbowPos.set(
        (_fpShoulderPos.x + _handPos.x) * 0.5 + side * 0.032,
        (_fpShoulderPos.y + _handPos.y) * 0.5 - 0.042,
        (_fpShoulderPos.z + _handPos.z) * 0.5 - 0.015
      );
      const fpArm = fpArmRigs[i];
      orientCylinderBetween(fpArm.upperGroup, _fpShoulderPos, _fpElbowPos, true);
      fpArm.elbowGroup.position.copy(_fpElbowPos);
      orientCylinderBetween(fpArm.foreGroup, _fpElbowPos, _handPos, true);
    }
  }

  function syncRiderVisibility() {
    const showClassicThirdPerson = !isFirstPersonMode && activeRiderModel === 'classic';
    const showDetailedThirdPerson = !isFirstPersonMode && activeRiderModel === 'detailed';

    riderUpperBody.visible = showClassicThirdPerson;
    legsGroup.visible = showClassicThirdPerson;
    for (let i = 0; i < forearmMeshes.length; i++) {
      forearmMeshes[i].visible = showClassicThirdPerson;
    }
    for (let i = 0; i < gloveMeshes.length; i++) {
      // Classic gloves stay visible in both Classic 3rd-person and 1st-person Rider view; hidden when Pro Detailed gloves are shown
      gloveMeshes[i].visible = !showDetailedThirdPerson;
    }
    proRider.setVisible(showDetailedThirdPerson);
    firstPersonArmsGroup.visible = isFirstPersonMode;
  }

  function setFirstPersonMode(isFirstPerson: boolean) {
    if (isFirstPersonMode === isFirstPerson) return;
    isFirstPersonMode = isFirstPerson;
    syncRiderVisibility();
  }

  function setRiderModel(model: RiderModelType) {
    if (activeRiderModel === model) return;
    activeRiderModel = model;
    syncRiderVisibility();
    if (activeRiderModel === 'detailed') {
      proRider.updatePose({
        crankAngle,
        steerAngle: lastSteerAngle,
        currentTorsoLean,
        totalTorsoRoll: lastTotalTorsoRoll,
        crankRadius: CRANK_RADIUS,
        thighLen: THIGH_LEN,
        shinLen: SHIN_LEN,
      });
    }
  }

  function setBikeModel(model: BikeModelType) {
    if (activeBikeModel === model) return;
    activeBikeModel = model;
    const isWhite = model === 'white';
    const nextFrameMat = isWhite ? frameWhiteMat : frameRedMat;
    for (let i = 0; i < framePaintMeshes.length; i++) {
      framePaintMeshes[i].material = nextFrameMat;
    }
    classicTopTube.visible = !isWhite;
    aeroTopTube.visible = isWhite;
    classicTopBar.visible = !isWhite;
    aeroTopBar.visible = isWhite;
    bottle.material = isWhite ? bottleSmokeMat : whiteGearMat;
    saddle.visible = !isWhite;
    roundedSaddleGroup.visible = isWhite;
  }

  // Initialize pose & computer screen for frame 0
  redrawBikeComputer(0, '1', 0);
  updateLimbs(0);
  proRider.updatePose({
    crankAngle,
    steerAngle: 0,
    currentTorsoLean: 0,
    totalTorsoRoll: 0,
    crankRadius: CRANK_RADIUS,
    thighLen: THIGH_LEN,
    shinLen: SHIN_LEN,
  });
  syncRiderVisibility();

  function update(
    dt: number,
    speedMs: number,
    _wheelTurn: number,
    steerAngle: number,
    steerInput: number,
    cadenceRpm: number,
    isPedaling: boolean,
    gearLabel: string,
    lightOn: boolean,
    nightBacklight: number
  ) {
    // 1. Steer front fork, wheel, handlebars, bike computer, central Light & front tire contact patch together
    frontForkPivot.rotation.y = steerAngle;
    frontTireShadow.position.set(
      0.17 * Math.sin(steerAngle),
      0.009,
      0.39 + 0.17 * Math.cos(steerAngle)
    );
    frontTireShadow.rotation.y = steerAngle;
    contactShadowMat.opacity = 0.42 - nightBacklight * 0.12;
    tireContactShadowMat.opacity = 0.72 - nightBacklight * 0.16;

    // 2. Spin rear & front aero wheels forward (+rotation.x rolls along +Z)
    const wheelSpinDelta = (speedMs / WHEEL_RADIUS) * dt;
    rearWheel.rotation.x += wheelSpinDelta;
    frontWheel.rotation.x += wheelSpinDelta;

    // 3. Animate crankset & 2-bone IK legs with speed-scaled cadence RPM
    if (dt > 0) {
      if (isPedaling && cadenceRpm > 5) {
        const crankRadPerSec = (cadenceRpm / 60) * Math.PI * 2;
        crankAngle += crankRadPerSec * dt;
      } else if (speedMs > 0.4) {
        // Ease pedals neatly toward horizontal coasting stance
        const tau = Math.PI * 2;
        const norm = ((crankAngle % tau) + tau) % tau;
        const target = norm < Math.PI ? Math.PI * 0.5 : Math.PI * 1.5;
        const diff = target - norm;
        crankAngle += diff * (1 - Math.exp(-4.5 * dt));
      }

      // 4. Subtle dynamic torso cornering lean when turning left/right (+ subtle pedaling shoulder sway)
      // In local space (+Z forward, +X left), negative rotation.z leans LEFT, positive leans RIGHT.
      const speedLeanFactor = 0.55 + 0.45 * Math.min(1, Math.abs(speedMs) / 14);
      const steerSignal = THREE.MathUtils.clamp(
        steerInput * 0.72 + (steerAngle / 0.54) * 0.42,
        -1,
        1
      );
      const targetTorsoLean = -steerSignal * 0.24 * speedLeanFactor;
      currentTorsoLean = THREE.MathUtils.damp(currentTorsoLean, targetTorsoLean, 8.5, dt);

      // Subtle rider torso counter-balance so as the top of the bike frame rocks left & right
      // beneath the cyclist, their upper body stays organically poised over the center of gravity
      const pedalCounterSway =
        isPedaling && cadenceRpm > 5
          ? -Math.sin(crankAngle) * (0.018 + 0.022 * speedLeanFactor) * Math.min(1, cadenceRpm / 90)
          : 0;
      const totalTorsoRoll = currentTorsoLean + pedalCounterSway;
      lastTotalTorsoRoll = totalTorsoRoll;

      torsoLeanPivot.rotation.z = totalTorsoRoll;
      // Slight inward shoulder yaw & hip weight shift into the corner
      torsoLeanPivot.rotation.y = -currentTorsoLean * 0.22;
      torsoLeanPivot.position.set(
        torsoPivotOrigin.x - currentTorsoLean * 0.14,
        torsoPivotOrigin.y - Math.abs(currentTorsoLean) * 0.035,
        torsoPivotOrigin.z
      );
      // Natural head look-into-turn & subtle horizon counter-leveling
      headGroup.rotation.y = -currentTorsoLean * 0.45;
      headGroup.rotation.z = -totalTorsoRoll * 0.48;
    }

    lastSteerAngle = steerAngle;
    crankPivot.rotation.x = crankAngle;
    updateLimbs(steerAngle);
    if (activeRiderModel === 'detailed') {
      proRider.updatePose({
        crankAngle,
        steerAngle,
        currentTorsoLean,
        totalTorsoRoll: lastTotalTorsoRoll,
        crankRadius: CRANK_RADIUS,
        thighLen: THIGH_LEN,
        shinLen: SHIN_LEN,
      });
    }

    // 5. Update live cycling computer readout
    const speedKmh = Math.round(Math.max(0, speedMs) * 3.6);
    redrawBikeComputer(speedKmh, gearLabel, cadenceRpm);
    compScreenMat.emissiveIntensity = 0.45 + nightBacklight * 0.55;

    // 6. Single Central Bike Light ("Light") SpotLight casting clean road illumination (no volumetric beam cone)
    const targetIntensity = lightOn ? 78 : 0;
    centralSpotLight.intensity +=
      (targetIntensity - centralSpotLight.intensity) * (1 - Math.exp(-9 * Math.max(dt, 0.016)));
    lightLensMat.emissiveIntensity = lightOn ? 3.2 : 0.15;

    // Rear red tail LED glows brighter at night or when Light is active
    tailLightMat.emissiveIntensity = lightOn || nightBacklight > 0.35 ? 1.8 : 0.55;
  }

  const _lightTargetWorld = new THREE.Vector3();
  function getFrontLightWorldRay(originOut: THREE.Vector3, dirOut: THREE.Vector3) {
    centralSpotLight.getWorldPosition(originOut);
    centralSpotLight.target.getWorldPosition(_lightTargetWorld);
    dirOut.subVectors(_lightTargetWorld, originOut);
    const len = dirOut.length();
    if (len > 1e-5) {
      dirOut.divideScalar(len);
    } else {
      dirOut.set(0, -0.03, 1).normalize();
    }
  }

  function setGroundRoll(rollRad: number) {
    // Counter-rotate ground contact shadow group around local Z so tire & chassis contact decals stay flush on tarmac
    contactShadowGroup.rotation.z = -rollRad;
  }

  function buildExportClone(includeRider: boolean): THREE.Group {
    const showClassic = includeRider && activeRiderModel === 'classic';
    const showDetailed = includeRider && activeRiderModel === 'detailed';

    // Temporarily force desired visibility for clean Blender export (even if paused in 1st-person Rider view)
    riderUpperBody.visible = showClassic;
    legsGroup.visible = showClassic;
    for (let i = 0; i < forearmMeshes.length; i++) {
      forearmMeshes[i].visible = showClassic;
    }
    for (let i = 0; i < gloveMeshes.length; i++) {
      gloveMeshes[i].visible = showClassic;
    }
    proRider.setVisible(showDetailed);
    firstPersonArmsGroup.visible = false;

    if (showDetailed) {
      proRider.updatePose({
        crankAngle,
        steerAngle: lastSteerAngle,
        currentTorsoLean,
        totalTorsoRoll: lastTotalTorsoRoll,
        crankRadius: CRANK_RADIUS,
        thighLen: THIGH_LEN,
        shinLen: SHIN_LEN,
      });
    }

    const exported = buildSanitizedExportRoot([root], {
      resetRootTransform: true,
      rootName: includeRider ? 'RoadBikeAndCyclist' : 'RoadBike',
    });

    // Immediately restore live visibility state
    syncRiderVisibility();
    return exported;
  }

  return {
    root,
    cockpitCameraAnchor,
    hoodCameraAnchor,
    setFirstPersonMode,
    setRiderModel,
    setBikeModel,
    setGroundRoll,
    getCrankAngle: () => crankAngle,
    getFrontLightWorldRay,
    buildExportClone,
    update,
    dispose: () => {
      proRider.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}
