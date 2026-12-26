import * as THREE from 'three';
import { hash2D, type TrackData } from './track';
import type { ProceduralTextureSet } from './textures';
import type { GraphicsConfig } from './types';

export interface CoastalLandmarkSite {
  id: 'duncansby-stacks' | 'john-ogroats-village' | 'keiss-castle';
  label: string;
  x: number;
  y: number;
  z: number;
  foundationY: number;
}

export interface CoastalLandmarksSystem {
  group: THREE.Group;
  sites: CoastalLandmarkSite[];
  update: (elapsed: number, nightGlow: number) => void;
  dispose: () => void;
}

/**
 * Deterministic coordinates for the 3 Caithness / John o' Groats coastal landmarks
 * positioned cleanly off the western ocean flank of Coastal Cliff Lane, well clear
 * of both the cliff road tarmac and the Coastal Headland Lighthouse (-58, -78).
 */
export const COASTAL_LANDMARK_SITES = {
  duncansbyStacks: { x: -112, z: -176 },
  johnOGroatsVillage: { x: -22, z: 108 },
  keissCastle: { x: -54, z: -224 },
} as const;

export function getCoastalLandmarkPlacements(track: TrackData): CoastalLandmarkSite[] {
  if (track.routeId !== 'coastal') return [];
  const waterY = track.biome.waterBody?.waterLevelY ?? -2.2;
  const foundationY = waterY - 4.8;

  const stacksPos = COASTAL_LANDMARK_SITES.duncansbyStacks;
  const villagePos = COASTAL_LANDMARK_SITES.johnOGroatsVillage;
  const castlePos = COASTAL_LANDMARK_SITES.keissCastle;

  const villageTerrainY = track.groundHeightAt(villagePos.x, villagePos.z);
  const villageRoadQuery = track.queryRoad(villagePos.x, villagePos.z);
  const villageRoadY = track.points[villageRoadQuery.sampleIndex]?.y ?? villageTerrainY;
  const villagePlateauY = Math.max(villageTerrainY + 0.5, villageRoadY - 0.1, waterY + 5.2);

  const castleTerrainY = track.groundHeightAt(castlePos.x, castlePos.z);
  const castleCliffY = Math.max(castleTerrainY + 2.6, waterY + 10.5);

  return [
    {
      id: 'duncansby-stacks',
      label: 'Duncansby Sea Stacks',
      x: stacksPos.x,
      y: waterY,
      z: stacksPos.z,
      foundationY,
    },
    {
      id: 'john-ogroats-village',
      label: "John o' Groats Harbour Village",
      x: villagePos.x,
      y: villagePlateauY,
      z: villagePos.z,
      foundationY,
    },
    {
      id: 'keiss-castle',
      label: 'Keiss Castle Ruin',
      x: castlePos.x,
      y: castleCliffY,
      z: castlePos.z,
      foundationY,
    },
  ];
}

/**
 * Builds a horizontally stratified Caithness sandstone spire/stack with stepped rock ledges
 * and golden-ochre to dark tidal-rock vertex colors (inspired by Duncansby Sea Stacks).
 */
function buildStratifiedSeaStackGeometry(
  baseRadius: number,
  height: number,
  seed: number,
  radialSegs = 12,
  heightSegs = 16
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(
    baseRadius * 0.14,
    baseRadius,
    height,
    radialSegs,
    heightSegs,
    false
  );
  geo.translate(0, height * 0.5, 0);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cBottom = new THREE.Color(0x3a3733); // Wet dark tidal sandstone
  const cMidWarm = new THREE.Color(0xb6814c); // Sunlit Caithness golden ochre
  const cMidBand = new THREE.Color(0x88613f); // Layered sedimentary strata band
  const cTop = new THREE.Color(0xc59a62); // Weathered sunlit pinnacle
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const hNorm = Math.max(0, Math.min(1, vy / Math.max(1, height)));
    const ang = Math.atan2(vz, vx);

    // Taper more aggressively into a dramatic needle silhouette like Duncansby Stacks
    const spireProfile = Math.pow(1 - hNorm * 0.86, 1.38);
    // Horizontal sedimentary strata ledges & stepped shelves
    const strataStep =
      Math.sin(hNorm * Math.PI * 15 + seed) * 0.085 +
      Math.cos(hNorm * Math.PI * 29 + seed * 1.7) * 0.045;
    // Angular rocky facets
    const angularFacet =
      1.0 +
      Math.sin(ang * 3 + seed) * 0.18 +
      Math.cos(ang * 5 - seed * 0.7) * 0.12 +
      Math.sin(ang * 7 + hNorm * 6.0) * 0.06;

    const currentRadius = Math.hypot(vx, vz);
    const expectedLinearR = baseRadius * (1 - hNorm * 0.86);
    const ratio = expectedLinearR > 1e-4 ? currentRadius / expectedLinearR : 0;
    const targetR = baseRadius * spireProfile * (1 + strataStep) * angularFacet * ratio;

    if (currentRadius > 1e-4) {
      const scale = targetR / currentRadius;
      pos.setX(i, vx * scale);
      pos.setZ(i, vz * scale);
    }

    // Horizontal strata color banding
    if (hNorm < 0.18) {
      tmp.copy(cBottom).lerp(cMidBand, hNorm / 0.18);
    } else {
      const band = 0.5 + 0.5 * Math.sin(hNorm * Math.PI * 18 + seed * 2.1);
      tmp.copy(cMidBand).lerp(cMidWarm, band);
      if (hNorm > 0.65) {
        tmp.lerp(cTop, (hNorm - 0.65) / 0.35 * 0.55);
      }
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the 3 Caithness / John o' Groats coastal landmarks for the 'coastal' route:
 *  1. Duncansby Sea Stacks (stratified sandstone spires & pulsing sea foam rings)
 *  2. John o' Groats Waterfront Village & Harbour (white turreted Scottish-baronial hotel,
 *     5 colourful gabled lodges in Cobalt/Emerald/Grey/Yellow/Red, stone pier & bobbing trawlers)
 *  3. Keiss Castle Cliff Ruin (weathered medieval tower-house ruin with twin round stair turrets
 *     atop a stratified sandstone headland cliff)
 */
export function createCoastalLandmarksSystem(
  track: TrackData,
  textures: ProceduralTextureSet,
  graphics: GraphicsConfig
): CoastalLandmarksSystem {
  const group = new THREE.Group();
  group.name = 'CoastalCaithnessLandmarks';
  const sites = getCoastalLandmarkPlacements(track);

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const foamRings: Array<{ mesh: THREE.Mesh; baseScale: number; phase: number }> = [];
  const bobbingBoats: Array<{
    group: THREE.Group;
    baseY: number;
    baseYaw: number;
    phase: number;
  }> = [];
  const litWindowMats: THREE.MeshStandardMaterial[] = [];

  if (sites.length === 0) {
    return {
      group,
      sites,
      update: () => {},
      dispose: () => {},
    };
  }

  const waterY = track.biome.waterBody?.waterLevelY ?? -2.2;
  const castShadows = graphics.shadowsEnabled && graphics.quality !== 'low';

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  // Shared materials
  const sandstoneStackMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.24 * graphics.bumpScaleMultiplier,
      roughness: 0.9,
      metalness: 0.02,
      flatShading: true,
    })
  );

  const foamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xeef8fc,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const whiteHarlMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf5f4ef,
      roughness: 0.84,
      metalness: 0.02,
    })
  );

  const slateRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b444f,
      roughness: 0.72,
      metalness: 0.08,
    })
  );

  const metalRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb7c0c8,
      roughness: 0.48,
      metalness: 0.35,
    })
  );

  const darkIronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x20272e,
      roughness: 0.44,
      metalness: 0.72,
    })
  );

  const windowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x233544,
      emissive: new THREE.Color(0xffc773),
      emissiveIntensity: 0.08,
      roughness: 0.18,
      metalness: 0.32,
    })
  );
  litWindowMats.push(windowMat);

  const harbourStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8e897f,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.2 * graphics.bumpScaleMultiplier,
      roughness: 0.9,
      metalness: 0.03,
    })
  );

  const grassyBankMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6ea544,
      roughness: 0.92,
      metalness: 0.0,
    })
  );

  // =========================================================================
  // 1. DUNCANSBY SEA STACKS (Stratified golden-ochre sandstone pinnacles)
  // =========================================================================
  const stacksSite = sites.find((s) => s.id === 'duncansby-stacks');
  if (stacksSite) {
    const stacksGroup = new THREE.Group();
    stacksGroup.name = 'DuncansbySeaStacks';
    stacksGroup.position.set(stacksSite.x, stacksSite.y, stacksSite.z);

    const stackSpecs = [
      { dx: 0, dz: 0, baseR: 9.8, height: 46.0, seed: 1.3, yaw: 0.4 },
      { dx: -24, dz: 19, baseR: 5.4, height: 24.5, seed: 4.7, yaw: 1.9 },
      { dx: 18, dz: -28, baseR: 6.2, height: 21.0, seed: 8.2, yaw: 2.7 },
    ];

    const foamGeo = trackGeo(new THREE.RingGeometry(0.88, 1.38, 22));
    foamGeo.rotateX(-Math.PI * 0.5);

    for (let i = 0; i < stackSpecs.length; i++) {
      const sp = stackSpecs[i];
      const submergedDepth = 5.0;
      const geo = trackGeo(
        buildStratifiedSeaStackGeometry(sp.baseR, sp.height + submergedDepth, sp.seed)
      );
      const mesh = new THREE.Mesh(geo, sandstoneStackMat);
      mesh.position.set(sp.dx, -submergedDepth, sp.dz);
      mesh.rotation.y = sp.yaw;
      mesh.castShadow = castShadows;
      mesh.receiveShadow = graphics.shadowsEnabled;
      stacksGroup.add(mesh);

      // Pulsing white wave-foam ring around stack waterline
      const foam = new THREE.Mesh(foamGeo, foamMat);
      foam.position.set(sp.dx, 0.09, sp.dz);
      foam.scale.setScalar(sp.baseR * 1.05);
      stacksGroup.add(foam);
      foamRings.push({ mesh: foam, baseScale: sp.baseR * 1.05, phase: i * 1.9 });
    }

    // Low wave-washed flat tidal reef skerries around the stacks
    const reefGeo = trackGeo(new THREE.DodecahedronGeometry(3.2, 1));
    const reefMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b4640,
        roughness: 0.72,
        metalness: 0.05,
        flatShading: true,
      })
    );
    for (let r = 0; r < 9; r++) {
      const ang = (r / 9) * Math.PI * 2 + hash2D(r, 811) * 0.5;
      const dist = 12 + hash2D(r, 821) * 24;
      const reef = new THREE.Mesh(reefGeo, reefMat);
      reef.position.set(Math.cos(ang) * dist, -0.35 + hash2D(r, 823) * 0.7, Math.sin(ang) * dist);
      reef.scale.set(
        1.1 + hash2D(r, 827) * 1.5,
        0.26 + hash2D(r, 829) * 0.25,
        0.9 + hash2D(r, 839) * 1.3
      );
      reef.rotation.y = ang;
      stacksGroup.add(reef);
    }

    group.add(stacksGroup);
  }

  // =========================================================================
  // 2. JOHN O' GROATS VILLAGE, WHITE TURRETED HOTEL & FISHING HARBOUR
  // =========================================================================
  const villageSite = sites.find((s) => s.id === 'john-ogroats-village');
  if (villageSite) {
    const villageGroup = new THREE.Group();
    villageGroup.name = 'JohnOGroatsVillageHarbour';
    // Rotate village 90° CCW (+PI/2) so front facades (local -Z) face due west (-X) toward the sea,
    // with the coastal cliff road passing directly in front between the houses (east) and harbour quay (west).
    villageGroup.position.set(villageSite.x, villageSite.y, villageSite.z);
    villageGroup.rotation.y = Math.PI * 0.5;

    const baseDrop = villageSite.y - villageSite.foundationY;
    const waterLocalY = waterY - villageSite.y;

    // 2a. Grassy coastal bluff terrace & dry-stone retaining bank strictly behind (east of) the road
    const bluffGeo = trackGeo(new THREE.BoxGeometry(58, baseDrop, 14));
    const bluffMesh = new THREE.Mesh(bluffGeo, harbourStoneMat);
    bluffMesh.position.set(0, -baseDrop * 0.5, 5.5);
    bluffMesh.receiveShadow = graphics.shadowsEnabled;
    villageGroup.add(bluffMesh);

    const turfCapGeo = trackGeo(new THREE.BoxGeometry(58.3, 0.7, 14.3));
    const turfCap = new THREE.Mesh(turfCapGeo, grassyBankMat);
    turfCap.position.set(0, -0.04, 5.5);
    turfCap.receiveShadow = graphics.shadowsEnabled;
    villageGroup.add(turfCap);

    // 2b. Concrete & stone harbour quay wall + breakwater pier on the seaward (west) side of the road
    const quayH = waterLocalY + 2.6 - -baseDrop;
    const quayMainGeo = trackGeo(new THREE.BoxGeometry(56, Math.max(4, quayH), 11));
    const quayMain = new THREE.Mesh(quayMainGeo, harbourStoneMat);
    quayMain.position.set(0, waterLocalY + 2.6 - Math.max(4, quayH) * 0.5, -28.5);
    quayMain.receiveShadow = graphics.shadowsEnabled;
    villageGroup.add(quayMain);

    const pierArmGeo = trackGeo(new THREE.BoxGeometry(7.2, Math.max(4, quayH), 26));
    const pierArmWest = new THREE.Mesh(pierArmGeo, harbourStoneMat);
    pierArmWest.position.set(-24.5, waterLocalY + 2.6 - Math.max(4, quayH) * 0.5, -41);
    villageGroup.add(pierArmWest);

    const pierArmEast = new THREE.Mesh(pierArmGeo, harbourStoneMat);
    pierArmEast.position.set(24.5, waterLocalY + 2.6 - Math.max(4, quayH) * 0.5, -39);
    villageGroup.add(pierArmEast);

    // 2c. Iconic White Scottish-Baronial Hotel (Main Wing + Octagonal Conical Turret + Dormers + Chimneys)
    const hotelGroup = new THREE.Group();
    hotelGroup.position.set(-14.5, 0.3, 4.5);

    const hotelBodyGeo = trackGeo(new THREE.BoxGeometry(17.5, 8.2, 8.6));
    const hotelBody = new THREE.Mesh(hotelBodyGeo, whiteHarlMat);
    hotelBody.position.set(2.2, 4.1, 0);
    hotelBody.castShadow = castShadows;
    hotelBody.receiveShadow = graphics.shadowsEnabled;
    hotelGroup.add(hotelBody);

    // Pitched slate roof on main hotel wing
    const roofPrismShape = new THREE.Shape();
    roofPrismShape.moveTo(-4.5, 0);
    roofPrismShape.lineTo(0, 3.6);
    roofPrismShape.lineTo(4.5, 0);
    roofPrismShape.closePath();
    const hotelRoofGeo = trackGeo(
      new THREE.ExtrudeGeometry(roofPrismShape, { depth: 17.8, bevelEnabled: false })
    );
    hotelRoofGeo.rotateY(Math.PI * 0.5);
    hotelRoofGeo.translate(-6.7, 8.2, 0);
    const hotelRoof = new THREE.Mesh(hotelRoofGeo, slateRoofMat);
    hotelRoof.castShadow = castShadows;
    hotelGroup.add(hotelRoof);

    // 4 Signature white crow-stepped dormer gables along both seaward front and inland back roof slopes
    const dormerBoxGeo = trackGeo(new THREE.BoxGeometry(2.1, 2.3, 1.8));
    const dormerCapGeo = trackGeo(new THREE.ConeGeometry(1.45, 1.4, 4));
    dormerCapGeo.rotateY(Math.PI * 0.25);
    const dormerWinGeo = trackGeo(new THREE.BoxGeometry(0.92, 1.35, 0.14));
    for (let d = 0; d < 4; d++) {
      const dx = -3.8 + d * 4.0;
      const dBox = new THREE.Mesh(dormerBoxGeo, whiteHarlMat);
      dBox.position.set(dx, 8.9, -3.7);
      const dCap = new THREE.Mesh(dormerCapGeo, whiteHarlMat);
      dCap.position.set(dx, 10.65, -3.7);
      const dWin = new THREE.Mesh(dormerWinGeo, windowMat);
      dWin.position.set(dx, 8.85, -4.58);
      hotelGroup.add(dBox, dCap, dWin);

      // Rear dormer gable + window facing inland
      const dBoxB = new THREE.Mesh(dormerBoxGeo, whiteHarlMat);
      dBoxB.position.set(dx, 8.9, 3.7);
      const dCapB = new THREE.Mesh(dormerCapGeo, whiteHarlMat);
      dCapB.position.set(dx, 10.65, 3.7);
      const dWinB = new THREE.Mesh(dormerWinGeo, windowMat);
      dWinB.position.set(dx, 8.85, 4.58);
      hotelGroup.add(dBoxB, dCapB, dWinB);
    }

    // Two rows of tall hotel windows on both front (seaward) and back (inland) facades
    const hotelWinGeo = trackGeo(new THREE.BoxGeometry(1.05, 1.75, 0.14));
    for (let w = 0; w < 5; w++) {
      const wx = -4.6 + w * 3.45;
      const wBot = new THREE.Mesh(hotelWinGeo, windowMat);
      wBot.position.set(wx, 2.5, -4.32);
      const wTop = new THREE.Mesh(hotelWinGeo, windowMat);
      wTop.position.set(wx, 5.7, -4.32);
      const wBotBack = new THREE.Mesh(hotelWinGeo, windowMat);
      wBotBack.position.set(wx, 2.5, 4.32);
      const wTopBack = new THREE.Mesh(hotelWinGeo, windowMat);
      wTopBack.position.set(wx, 5.7, 4.32);
      hotelGroup.add(wBot, wTop, wBotBack, wTopBack);
    }

    // Chimneys with warm ochre pots
    const chimneyGeo = trackGeo(new THREE.BoxGeometry(1.25, 2.5, 1.15));
    const chimneyPotGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.65, 6));
    const ochrePotMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd9a85b, roughness: 0.75 })
    );
    for (const cx of [-2.2, 4.6, 10.2]) {
      const ch = new THREE.Mesh(chimneyGeo, whiteHarlMat);
      ch.position.set(cx, 11.4, 0);
      const pot1 = new THREE.Mesh(chimneyPotGeo, ochrePotMat);
      pot1.position.set(cx - 0.24, 12.9, 0);
      const pot2 = new THREE.Mesh(chimneyPotGeo, ochrePotMat);
      pot2.position.set(cx + 0.24, 12.9, 0);
      hotelGroup.add(ch, pot1, pot2);
    }

    // Iconic Octagonal Corner Turret with steep conical slate spire & weathervane
    const turretTowerGeo = trackGeo(new THREE.CylinderGeometry(4.15, 4.25, 10.8, 8));
    const turretTower = new THREE.Mesh(turretTowerGeo, whiteHarlMat);
    turretTower.position.set(-7.6, 5.4, -0.6);
    turretTower.castShadow = castShadows;
    turretTower.receiveShadow = graphics.shadowsEnabled;
    hotelGroup.add(turretTower);

    const turretSpireGeo = trackGeo(new THREE.ConeGeometry(4.55, 6.2, 8));
    const turretSpire = new THREE.Mesh(turretSpireGeo, slateRoofMat);
    turretSpire.position.set(-7.6, 13.8, -0.6);
    turretSpire.castShadow = castShadows;
    hotelGroup.add(turretSpire);

    const spireFinialGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6));
    const spireFinial = new THREE.Mesh(spireFinialGeo, darkIronMat);
    spireFinial.position.set(-7.6, 17.6, -0.6);
    hotelGroup.add(spireFinial);

    // Turret windows wrapping around all 8 faces of the octagonal drum
    for (let f = 0; f < 8; f++) {
      const ang = -Math.PI * 0.85 + f * (Math.PI * 0.25);
      const tx = -7.6 + Math.cos(ang) * 4.05;
      const tz = -0.6 + Math.sin(ang) * 4.05;
      for (const wy of [2.6, 5.9, 9.2]) {
        const tw = new THREE.Mesh(hotelWinGeo, windowMat);
        tw.position.set(tx, wy, tz);
        tw.rotation.y = -ang + Math.PI * 0.5;
        hotelGroup.add(tw);
      }
    }
    villageGroup.add(hotelGroup);

    // 2d. The 5 Famous Colourful Gabled John o' Groats Timber Lodges (Blue, Green, Grey, Yellow, Red)
    const lodgeColors = [
      { hex: 0x1c72c8, name: 'CobaltBlue' },
      { hex: 0x1ea35a, name: 'EmeraldGreen' },
      { hex: 0x8d8f88, name: 'WeatheredTimber' },
      { hex: 0xdcc526, name: 'MustardYellow' },
      { hex: 0xd84227, name: 'VermilionRed' },
    ];

    const lodgeWidth = 5.4;
    const lodgeDepth = 8.4;
    const lodgeWallH = 6.2;
    const lodgePeakH = 2.9;

    const lodgeGableShape = new THREE.Shape();
    lodgeGableShape.moveTo(-lodgeWidth * 0.5, 0);
    lodgeGableShape.lineTo(lodgeWidth * 0.5, 0);
    lodgeGableShape.lineTo(lodgeWidth * 0.5, lodgeWallH);
    lodgeGableShape.lineTo(0, lodgeWallH + lodgePeakH);
    lodgeGableShape.lineTo(-lodgeWidth * 0.5, lodgeWallH);
    lodgeGableShape.closePath();

    const lodgeBodyGeo = trackGeo(
      new THREE.ExtrudeGeometry(lodgeGableShape, { depth: lodgeDepth, bevelEnabled: false })
    );
    lodgeBodyGeo.translate(0, 0, -lodgeDepth * 0.5);

    const lodgeRoofLeftGeo = trackGeo(new THREE.BoxGeometry(3.95, 0.22, lodgeDepth + 0.5));
    const lodgeRoofAngle = Math.atan2(lodgePeakH, lodgeWidth * 0.5);
    const lodgeWinGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.95, 0.16));

    for (let idx = 0; idx < lodgeColors.length; idx++) {
      const spec = lodgeColors[idx];
      const lx = -0.2 + idx * (lodgeWidth + 0.35);
      const lodgeMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: spec.hex,
          roughness: 0.72,
          metalness: 0.04,
        })
      );

      const lodge = new THREE.Group();
      lodge.position.set(lx, 0.3, 4.4 + (idx % 2) * 0.55);

      const body = new THREE.Mesh(lodgeBodyGeo, lodgeMat);
      body.castShadow = castShadows;
      body.receiveShadow = graphics.shadowsEnabled;
      lodge.add(body);

      const roofL = new THREE.Mesh(lodgeRoofLeftGeo, metalRoofMat);
      roofL.position.set(-lodgeWidth * 0.26, lodgeWallH + lodgePeakH * 0.52, 0);
      roofL.rotation.z = lodgeRoofAngle;
      const roofR = new THREE.Mesh(lodgeRoofLeftGeo, metalRoofMat);
      roofR.position.set(lodgeWidth * 0.26, lodgeWallH + lodgePeakH * 0.52, 0);
      roofR.rotation.z = -lodgeRoofAngle;
      lodge.add(roofL, roofR);

      // Large modern Nordic coastal windows facing the sea (front) and matching windows on the back (inland)
      const w1 = new THREE.Mesh(lodgeWinGeo, windowMat);
      w1.position.set(-1.1, 2.2, -lodgeDepth * 0.5 - 0.05);
      const w2 = new THREE.Mesh(lodgeWinGeo, windowMat);
      w2.position.set(1.1, 2.2, -lodgeDepth * 0.5 - 0.05);
      const w3 = new THREE.Mesh(lodgeWinGeo, windowMat);
      w3.position.set(idx === 0 ? 0.9 : 0, 5.2, -lodgeDepth * 0.5 - 0.05);
      const w1b = new THREE.Mesh(lodgeWinGeo, windowMat);
      w1b.position.set(-1.1, 2.2, lodgeDepth * 0.5 + 0.05);
      const w2b = new THREE.Mesh(lodgeWinGeo, windowMat);
      w2b.position.set(1.1, 2.2, lodgeDepth * 0.5 + 0.05);
      const w3b = new THREE.Mesh(lodgeWinGeo, windowMat);
      w3b.position.set(idx === 0 ? 0.9 : 0, 5.2, lodgeDepth * 0.5 + 0.05);
      lodge.add(w1, w2, w3, w1b, w2b, w3b);

      villageGroup.add(lodge);
    }

    // 2e. Moored Scottish Fishing Boats in the harbour basin (Crimson/Blue Trawler + White Cruiser)
    const buildFishingBoat = (
      hullHex: number,
      trimHex: number,
      hasGantry: boolean
    ): THREE.Group => {
      const boat = new THREE.Group();
      const hullMat = trackMat(
        new THREE.MeshStandardMaterial({ color: hullHex, roughness: 0.55, metalness: 0.08 })
      );
      const trimMat = trackMat(
        new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.5, metalness: 0.1 })
      );
      const yellowGantryMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0xe3b83b, roughness: 0.48, metalness: 0.3 })
      );
      const buoyMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0xf05b6d, roughness: 0.42 })
      );

      // Tapered boat hull
      const hullGeo = trackGeo(new THREE.BoxGeometry(3.4, 1.75, 8.2));
      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.position.y = 0.45;
      hull.castShadow = castShadows;
      boat.add(hull);

      const bowGeo = trackGeo(new THREE.ConeGeometry(2.35, 3.0, 4));
      bowGeo.rotateX(-Math.PI * 0.5);
      bowGeo.rotateZ(Math.PI * 0.25);
      const bow = new THREE.Mesh(bowGeo, hullMat);
      bow.scale.set(1.0, 0.55, 1.0);
      bow.position.set(0, 0.52, -5.4);
      boat.add(bow);

      // Upper gunwale trim stripe
      const stripeGeo = trackGeo(new THREE.BoxGeometry(3.54, 0.36, 8.3));
      const stripe = new THREE.Mesh(stripeGeo, trimMat);
      stripe.position.y = 1.25;
      boat.add(stripe);

      // Wheelhouse cabin
      const cabinGeo = trackGeo(new THREE.BoxGeometry(2.3, 2.05, 2.7));
      const cabin = new THREE.Mesh(cabinGeo, whiteHarlMat);
      cabin.position.set(0, 2.25, 1.1);
      cabin.castShadow = castShadows;
      boat.add(cabin);

      const cabinRoofGeo = trackGeo(new THREE.BoxGeometry(2.55, 0.22, 2.95));
      const cabinRoof = new THREE.Mesh(cabinRoofGeo, trimMat);
      cabinRoof.position.set(0, 3.35, 1.1);
      boat.add(cabinRoof);

      const cabinWinGeo = trackGeo(new THREE.BoxGeometry(2.38, 0.72, 1.8));
      const cabinWin = new THREE.Mesh(cabinWinGeo, windowMat);
      cabinWin.position.set(0, 2.55, 0.85);
      boat.add(cabinWin);

      // Hanging pink/orange buoy fenders along the hull side
      const fenderGeo = trackGeo(new THREE.SphereGeometry(0.32, 8, 6));
      for (const fz of [-2.0, 0.4, 2.4]) {
        const fL = new THREE.Mesh(fenderGeo, buoyMat);
        fL.position.set(-1.82, 0.75, fz);
        const fR = new THREE.Mesh(fenderGeo, buoyMat);
        fR.position.set(1.82, 0.75, fz);
        boat.add(fL, fR);
      }

      // Signature yellow Scottish trawler A-frame gantry mast
      if (hasGantry) {
        const legGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 4.4, 6));
        const legL = new THREE.Mesh(legGeo, yellowGantryMat);
        legL.position.set(-0.9, 3.2, -1.8);
        legL.rotation.z = -0.32;
        const legR = new THREE.Mesh(legGeo, yellowGantryMat);
        legR.position.set(0.9, 3.2, -1.8);
        legR.rotation.z = 0.32;
        const mast = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 6)),
          metalRoofMat
        );
        mast.position.set(0, 4.9, 1.1);
        boat.add(legL, legR, mast);
      }

      return boat;
    };

    // Crimson & Cobalt Scottish Trawler moored along the east pier (seaward basin)
    const trawler = buildFishingBoat(0xc82624, 0x2278c9, true);
    trawler.position.set(14.5, waterLocalY + 0.12, -38.5);
    trawler.rotation.y = 0.25;
    villageGroup.add(trawler);
    bobbingBoats.push({
      group: trawler,
      baseY: waterLocalY + 0.12,
      baseYaw: 0.25,
      phase: 0.4,
    });

    // White coastal cabin cruiser moored along the west harbour wall (seaward basin)
    const cruiser = buildFishingBoat(0xf0eee8, 0xc4312b, false);
    cruiser.position.set(-12.5, waterLocalY + 0.1, -39.5);
    cruiser.rotation.y = -0.35;
    cruiser.scale.setScalar(0.84);
    villageGroup.add(cruiser);
    bobbingBoats.push({
      group: cruiser,
      baseY: waterLocalY + 0.1,
      baseYaw: -0.35,
      phase: 2.3,
    });

    // Stacked lobster creel cages on the pier
    const creelMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2c6e68, roughness: 0.85 })
    );
    const creelGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.72, 1.55));
    for (let c = 0; c < 5; c++) {
      const creel = new THREE.Mesh(creelGeo, creelMat);
      creel.position.set(
        23.5 + (c % 2) * 1.3,
        waterLocalY + 2.95 + Math.floor(c / 3) * 0.74,
        -34.5 - (c % 3) * 1.8
      );
      creel.rotation.y = 0.15 * c;
      villageGroup.add(creel);
    }

    group.add(villageGroup);
  }

  // =========================================================================
  // 3. KEISS CASTLE CLIFF-EDGE RUIN (Stratified cliff + medieval stone tower-house)
  // =========================================================================
  const castleSite = sites.find((s) => s.id === 'keiss-castle');
  if (castleSite) {
    const castleGroup = new THREE.Group();
    castleGroup.name = 'KeissCastleRuin';
    castleGroup.position.set(castleSite.x, castleSite.y, castleSite.z);
    castleGroup.rotation.y = 0.55;

    const cliffDrop = castleSite.y - castleSite.foundationY;

    // 3a. Stratified sandstone sea-cliff promontory plunging cleanly into the ocean
    const cliffGeo = trackGeo(
      buildStratifiedSeaStackGeometry(16.5, cliffDrop, 12.4, 14, 10)
    );
    // Invert vertical profile slightly to create a broader flat-topped cliff headland
    const cPos = cliffGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i++) {
      const vy = cPos.getY(i);
      const hNorm = Math.max(0, Math.min(1, vy / Math.max(1, cliffDrop)));
      const widen = 1.0 + hNorm * 1.85;
      cPos.setX(i, cPos.getX(i) * widen * 0.62);
      cPos.setZ(i, cPos.getZ(i) * widen * 0.58);
    }
    cliffGeo.computeVertexNormals();
    const cliffMesh = new THREE.Mesh(cliffGeo, sandstoneStackMat);
    cliffMesh.position.y = -cliffDrop;
    cliffMesh.receiveShadow = graphics.shadowsEnabled;
    castleGroup.add(cliffMesh);

    // Grassy headland turf cap right beneath the castle walls
    const cliffTurfGeo = trackGeo(new THREE.CylinderGeometry(11.2, 12.4, 1.5, 12));
    const cliffTurf = new THREE.Mesh(cliffTurfGeo, grassyBankMat);
    cliffTurf.position.y = -0.5;
    cliffTurf.receiveShadow = graphics.shadowsEnabled;
    castleGroup.add(cliffTurf);

    // 3b. Weathered Caithness flagstone medieval tower-house ruin
    const castleStoneMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x867e70,
        map: textures.stoneMap,
        bumpMap: textures.stoneBump,
        bumpScale: 0.28 * graphics.bumpScaleMultiplier,
        roughness: 0.94,
        metalness: 0.02,
      })
    );
    const darkInteriorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1d1c1a,
        roughness: 0.96,
      })
    );

    // Main keep block
    const keepGeo = trackGeo(new THREE.BoxGeometry(11.4, 14.2, 8.6));
    const keepMesh = new THREE.Mesh(keepGeo, castleStoneMat);
    keepMesh.position.set(0, 7.1, 0);
    keepMesh.castShadow = castShadows;
    keepMesh.receiveShadow = graphics.shadowsEnabled;
    castleGroup.add(keepMesh);

    // Twin iconic rounded corner stair turrets (Keiss Castle silhouette)
    const turretLeftGeo = trackGeo(new THREE.CylinderGeometry(3.05, 3.25, 16.4, 12));
    const turretLeft = new THREE.Mesh(turretLeftGeo, castleStoneMat);
    turretLeft.position.set(-5.2, 8.2, -3.2);
    turretLeft.castShadow = castShadows;
    castleGroup.add(turretLeft);

    const turretRightGeo = trackGeo(new THREE.CylinderGeometry(2.55, 2.75, 15.2, 12));
    const turretRight = new THREE.Mesh(turretRightGeo, castleStoneMat);
    turretRight.position.set(5.3, 7.6, -2.6);
    turretRight.castShadow = castShadows;
    castleGroup.add(turretRight);

    // Jagged ruined upper stone merlons, broken gable peaks & weathered masonry stubs
    const stubSpecs = [
      { x: -5.0, y: 17.4, z: -2.4, w: 2.2, h: 2.8, d: 2.0 },
      { x: -2.6, y: 16.6, z: -3.6, w: 2.1, h: 4.8, d: 1.4 },
      { x: 2.4, y: 16.2, z: -3.2, w: 3.2, h: 3.8, d: 1.6 },
      { x: 5.2, y: 16.6, z: -2.2, w: 1.8, h: 3.1, d: 1.8 },
      { x: -3.8, y: 15.4, z: 3.4, w: 3.4, h: 2.4, d: 1.5 },
      { x: 3.2, y: 15.8, z: 3.2, w: 2.6, h: 3.2, d: 1.5 },
    ];
    for (const st of stubSpecs) {
      const stub = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(st.w, st.h, st.d)),
        castleStoneMat
      );
      stub.position.set(st.x, st.y, st.z);
      stub.castShadow = castShadows;
      castleGroup.add(stub);
    }

    // Dark recessed medieval lancet & tall ruined window embrasures
    const embrasureGeo = trackGeo(new THREE.BoxGeometry(1.15, 2.65, 0.35));
    const smallSlitGeo = trackGeo(new THREE.BoxGeometry(0.68, 1.35, 0.35));
    const windowCoords: Array<[number, number, number, boolean]> = [
      [-0.4, 10.6, -4.25, true],
      [-0.4, 6.2, -4.25, true],
      [-5.2, 11.4, -6.18, false],
      [-5.2, 6.8, -6.18, false],
      [5.3, 10.2, -5.2, false],
      [2.6, 8.8, 4.25, true],
    ];
    for (const [wx, wy, wz, large] of windowCoords) {
      const win = new THREE.Mesh(large ? embrasureGeo : smallSlitGeo, darkInteriorMat);
      win.position.set(wx, wy, wz);
      castleGroup.add(win);
    }

    // Low ruined stone curtain/barmkin wall extending landward
    const barmkinGeo = trackGeo(new THREE.BoxGeometry(12.5, 2.4, 1.15));
    const barmkin = new THREE.Mesh(barmkinGeo, castleStoneMat);
    barmkin.position.set(-10.5, 1.2, 3.2);
    barmkin.rotation.y = 0.18;
    castleGroup.add(barmkin);

    // Subtle sea-foam halo at the cliff waterline
    const castleFoamGeo = trackGeo(new THREE.RingGeometry(11.5, 16.5, 24));
    castleFoamGeo.rotateX(-Math.PI * 0.5);
    const castleFoam = new THREE.Mesh(castleFoamGeo, foamMat);
    castleFoam.position.set(0, waterY - castleSite.y + 0.08, 0);
    castleGroup.add(castleFoam);
    foamRings.push({ mesh: castleFoam, baseScale: 1.0, phase: 3.1 });

    group.add(castleGroup);
  }

  return {
    group,
    sites,
    update: (elapsed: number, nightGlow: number) => {
      // Gentle wave-wash pulsing on sea stack & cliff foam rings
      for (let i = 0; i < foamRings.length; i++) {
        const f = foamRings[i];
        const pulse = 1.0 + Math.sin(elapsed * 1.45 + f.phase) * 0.065;
        f.mesh.scale.setScalar(f.baseScale * pulse);
      }

      // Gentle harbour swell bobbing & roll for the moored fishing trawlers
      for (let i = 0; i < bobbingBoats.length; i++) {
        const b = bobbingBoats[i];
        b.group.position.y = b.baseY + Math.sin(elapsed * 1.65 + b.phase) * 0.14;
        b.group.rotation.z = Math.sin(elapsed * 1.35 + b.phase * 1.3) * 0.045;
        b.group.rotation.x = Math.cos(elapsed * 1.15 + b.phase) * 0.025;
      }

      // Warm cozy village window glow at dusk & night
      const glow = Math.max(0, Math.min(1, nightGlow));
      for (let i = 0; i < litWindowMats.length; i++) {
        litWindowMats[i].emissiveIntensity = 0.08 + glow * 1.35;
      }
    },
    dispose: () => {
      for (const g of ownedGeometries) g.dispose();
      for (const m of ownedMaterials) m.dispose();
    },
  };
}
