import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  COASTAL_LANDMARK_SITES,
  createCoastalLandmarksSystem,
  getCoastalLandmarkPlacements,
} from './coastalLandmarks';
import { getCoastalLighthousePlacement } from './ambientLife';
import { createTrackData, ROAD_HALF_WIDTH } from './track';
import { getGraphicsConfig } from './graphics';
import type { ProceduralTextureSet } from './textures';
import type { RouteId } from './types';

function createMockTextureSet(): ProceduralTextureSet {
  const tex = new THREE.DataTexture(
    new Uint8Array([255, 255, 255, 255]),
    1,
    1
  ) as unknown as THREE.CanvasTexture;
  return {
    roadMap: tex,
    roadBump: tex,
    roadWearMap: tex,
    roadAgingMap: tex,
    grassMap: tex,
    grassBump: tex,
    grassDetailMap: tex,
    grassDetailBump: tex,
    leafMap: tex,
    leafBump: tex,
    stoneMap: tex,
    stoneBump: tex,
    copingStoneMap: tex,
    copingStoneBump: tex,
    woodMap: tex,
    woodBump: tex,
    barkMap: tex,
    barkBump: tex,
    roadDebrisMap: tex,
    vergeBlendGrassMap: tex,
    vergeBlendDirtMap: tex,
    vergeBlendMossMap: tex,
    haySideMap: tex,
    haySideBump: tex,
    hayEndMap: tex,
    hayEndBump: tex,
    puddleMap: tex,
    speedDialMap: tex,
    rpmDialMap: tex,
    contactShadowMap: tex,
    maxAnisotropy: 1,
    dispose: () => tex.dispose(),
  };
}

test('getCoastalLandmarkPlacements spawns all 3 Caithness landmarks strictly on the coastal route', () => {
  const coastal = createTrackData('coastal');
  const sites = getCoastalLandmarkPlacements(coastal);
  assert.equal(sites.length, 3);
  assert.deepEqual(
    sites.map((s) => s.id),
    ['duncansby-stacks', 'john-ogroats-village', 'keiss-castle']
  );

  const nonCoastalRoutes: RouteId[] = ['dales', 'highland', 'autumn', 'procedural', 'downtown'];
  for (const routeId of nonCoastalRoutes) {
    const track = createTrackData(routeId);
    assert.deepEqual(
      getCoastalLandmarkPlacements(track),
      [],
      `expected no coastal landmarks on ${routeId}`
    );
  }
});

test('coastal landmarks sit clear of tarmac, clear of the headland lighthouse, and anchored below sea level', () => {
  const coastal = createTrackData('coastal');
  const sites = getCoastalLandmarkPlacements(coastal);
  const lighthouse = getCoastalLighthousePlacement(coastal);
  assert.ok(lighthouse, 'coastal route should have headland lighthouse');

  const waterY = coastal.biome.waterBody?.waterLevelY ?? -2.2;

  for (const site of sites) {
    const rq = coastal.queryRoad(site.x, site.z);
    assert.ok(
      rq.distance > ROAD_HALF_WIDTH + 20,
      `${site.id} should stay well clear of cliff road tarmac (got ${rq.distance.toFixed(1)}m)`
    );

    const distToLighthouse = Math.hypot(site.x - lighthouse.x, site.z - lighthouse.z);
    assert.ok(
      distToLighthouse > 60,
      `${site.id} should stay well clear of Coastal Headland Lighthouse (got ${distToLighthouse.toFixed(1)}m)`
    );

    assert.ok(
      site.foundationY < waterY - 2,
      `${site.id} foundation (${site.foundationY.toFixed(1)}) should anchor below sea level (${waterY})`
    );
  }

  assert.equal(COASTAL_LANDMARK_SITES.duncansbyStacks.x, -112);
  assert.equal(COASTAL_LANDMARK_SITES.johnOGroatsVillage.x, -56);
  assert.equal(COASTAL_LANDMARK_SITES.keissCastle.x, -48);
});

test('createCoastalLandmarksSystem builds all 3 named landmark groups, animates, and disposes cleanly', () => {
  const coastal = createTrackData('coastal');
  const textures = createMockTextureSet();
  const graphics = getGraphicsConfig('high');

  const sys = createCoastalLandmarksSystem(coastal, textures, graphics);
  assert.equal(sys.sites.length, 3);
  assert.ok(sys.group.getObjectByName('DuncansbySeaStacks'), 'missing DuncansbySeaStacks group');
  assert.ok(
    sys.group.getObjectByName('JohnOGroatsVillageHarbour'),
    'missing JohnOGroatsVillageHarbour group'
  );
  assert.ok(sys.group.getObjectByName('KeissCastleRuin'), 'missing KeissCastleRuin group');

  let meshCount = 0;
  sys.group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshCount++;
  });
  assert.ok(meshCount >= 40, `expected rich multi-part coastal landmarks (got ${meshCount} meshes)`);

  // Animate at dusk/night and daytime without errors
  sys.update(1.5, 0.85);
  sys.update(4.2, 0.0);
  sys.dispose();

  // Non-coastal route produces an empty system
  const dales = createTrackData('dales');
  const emptySys = createCoastalLandmarksSystem(dales, textures, graphics);
  assert.equal(emptySys.sites.length, 0);
  assert.equal(emptySys.group.children.length, 0);
  emptySys.dispose();
  textures.dispose();
});
