import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrackData, ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET, WALL_OFFSET } from './track';
import { computeAtmosphere } from './atmosphere';
import { getGraphicsConfig } from './graphics';
import { createAmbientLifeSystem, getCoastalLighthousePlacement } from './ambientLife';
import {
  computeBirdFlockWeatherProfile,
  computeFlockLifecycleEnvelope,
  createDistantBirdFlockSystem,
  createProceduralDistantFlock,
  stepFlockState,
} from './birdFlocks';
import {
  computePlaneTrailOpacity,
  createDalesPlaneSystem,
  DALES_PLANE_TRAIL_LIFETIME_SEC,
  sampleDalesPlanePose,
} from './dalesPlane';
import type { ProceduralTextureSet } from './textures';

function makeDummyTextures(): ProceduralTextureSet {
  const tex = new THREE.DataTexture(new Uint8Array([180, 180, 180, 255]), 1, 1);
  tex.needsUpdate = true;
  const c = tex as unknown as THREE.CanvasTexture;
  return {
    roadMap: c,
    roadBump: c,
    roadWearMap: c,
    roadAgingMap: c,
    grassMap: c,
    grassBump: c,
    grassDetailMap: c,
    grassDetailBump: c,
    leafMap: c,
    leafBump: c,
    stoneMap: c,
    stoneBump: c,
    copingStoneMap: c,
    copingStoneBump: c,
    woodMap: c,
    woodBump: c,
    barkMap: c,
    barkBump: c,
    roadDebrisMap: c,
    vergeBlendGrassMap: c,
    vergeBlendDirtMap: c,
    vergeBlendMossMap: c,
    haySideMap: c,
    haySideBump: c,
    hayEndMap: c,
    hayEndBump: c,
    puddleMap: c,
    speedDialMap: c,
    rpmDialMap: c,
    contactShadowMap: c,
    maxAnisotropy: 1,
    dispose: () => tex.dispose(),
  };
}

test('bird flock weather profile is most active in sunny/clear weather and suppressed in storm/night', () => {
  const sunnyAtmo = computeAtmosphere(11.5, 'sunny', 0);
  const clearAtmo = computeAtmosphere(11.5, 'clear', 0);
  const cloudyAtmo = computeAtmosphere(11.5, 'cloudy', 0);
  const fogAtmo = computeAtmosphere(11.5, 'fog', 0);
  const rainAtmo = computeAtmosphere(11.5, 'rain', 0);
  const stormAtmo = computeAtmosphere(11.5, 'storm', 0);
  const nightAtmo = computeAtmosphere(2.0, 'clear', 0);

  const sunny = computeBirdFlockWeatherProfile('sunny', sunnyAtmo, 'high');
  const clear = computeBirdFlockWeatherProfile('clear', clearAtmo, 'high');
  const cloudy = computeBirdFlockWeatherProfile('cloudy', cloudyAtmo, 'high');
  const fog = computeBirdFlockWeatherProfile('fog', fogAtmo, 'high');
  const rain = computeBirdFlockWeatherProfile('rain', rainAtmo, 'high');
  const storm = computeBirdFlockWeatherProfile('storm', stormAtmo, 'high');
  const night = computeBirdFlockWeatherProfile('clear', nightAtmo, 'high');

  assert.ok(sunny.activityFactor >= clear.activityFactor);
  assert.ok(clear.activityFactor > cloudy.activityFactor);
  assert.ok(cloudy.activityFactor > fog.activityFactor);
  assert.ok(fog.activityFactor > rain.activityFactor);
  assert.equal(storm.activityFactor, 0);
  assert.equal(storm.targetFlockCount, 0);
  assert.equal(night.targetFlockCount, 0);

  assert.ok(sunny.targetFlockCount >= 5, `expected >= 5 sunny flocks, got ${sunny.targetFlockCount}`);
  assert.ok(clear.targetFlockCount >= 4, `expected >= 4 clear flocks, got ${clear.targetFlockCount}`);
  assert.ok(clear.targetFlockCount > cloudy.targetFlockCount);
  assert.ok(sunny.spawnIntervalSec < cloudy.spawnIntervalSec);
  assert.ok(cloudy.spawnIntervalSec < rain.spawnIntervalSec);
});

test('procedural distant bird flocks spawn in the distance, fly smoothly, and expire cleanly', () => {
  const dales = createTrackData('dales');
  const clearAtmo = computeAtmosphere(12.0, 'clear', 0);
  const profile = computeBirdFlockWeatherProfile('clear', clearAtmo, 'high');

  const anchorX = dales.spawnPoint.x;
  const anchorZ = dales.spawnPoint.z;
  const flock = createProceduralDistantFlock(
    4201,
    anchorX,
    anchorZ,
    dales.groundHeightAt,
    profile,
    0
  );

  const spawnDist = Math.hypot(flock.x - anchorX, flock.z - anchorZ);
  assert.ok(spawnDist >= 125 && spawnDist <= 300, `expected distant spawn 125..300m, got ${spawnDist.toFixed(1)}m`);
  assert.ok(flock.birds.length >= 6 && flock.birds.length <= 11);
  assert.ok(flock.y > dales.groundHeightAt(flock.x, flock.z) + 25);

  // Lifecycle envelope fades smoothly in, peaks in mid-flight, and returns to 0 after duration
  assert.equal(computeFlockLifecycleEnvelope(0, flock.duration), 0);
  assert.ok(computeFlockLifecycleEnvelope(flock.duration * 0.5, flock.duration) > 0.99);
  assert.equal(computeFlockLifecycleEnvelope(flock.duration, flock.duration), 0);

  const x0 = flock.x;
  const z0 = flock.z;
  stepFlockState(flock, 5.0, profile);
  assert.equal(flock.active, true);
  const moved = Math.hypot(flock.x - x0, flock.z - z0);
  assert.ok(moved > 40, `expected flock to cover >40m in 5s, got ${moved.toFixed(1)}m`);

  // Advancing past duration retires the flock cleanly
  stepFlockState(flock, flock.duration + 1, profile);
  assert.equal(flock.active, false);
});

test('distant bird flock system scales active flocks dynamically across weather transitions', () => {
  const dales = createTrackData('dales');
  const flockSystem = createDistantBirdFlockSystem(dales, 'high');
  const sunnyAtmo = computeAtmosphere(12.0, 'sunny', 0);
  const stormAtmo = computeAtmosphere(12.0, 'storm', 0);

  // Initial sunny update pre-seeds distant flocks immediately
  flockSystem.update(0, 0.016, sunnyAtmo, 'sunny', dales.spawnPoint);
  const sunnyCount = flockSystem.getActiveFlockCount();
  assert.ok(sunnyCount >= 4, `expected >= 4 active sunny flocks, got ${sunnyCount}`);

  // Switching to storm clears flocks out over time without spawning replacements
  for (let i = 1; i <= 35; i++) {
    flockSystem.update(i, 1.0, stormAtmo, 'storm', dales.spawnPoint);
  }
  assert.equal(flockSystem.getActiveFlockCount(), 0, 'storm should clear active flocks');

  // Returning to clear skies spawns new flocks back in
  for (let i = 36; i <= 52; i++) {
    flockSystem.update(i, 1.0, sunnyAtmo, 'clear', dales.spawnPoint);
  }
  assert.ok(flockSystem.getActiveFlockCount() >= 2, 'returning to clear weather should respawn flocks');

  flockSystem.dispose();
});

test('coastal lighthouse is large and positioned prominently to the left of the coastal start point', () => {
  const coastal = createTrackData('coastal');
  const lh = getCoastalLighthousePlacement(coastal);
  assert.ok(lh !== null);
  assert.ok(lh.towerHeight >= 30, `expected large towerHeight >= 30m, got ${lh.towerHeight}m`);
  assert.ok(lh.lanternY > 40, `expected prominent lantern elevation > 40m, got ${lh.lanternY.toFixed(1)}m`);

  const sp = coastal.spawnPoint;
  const fwdX = Math.sin(sp.heading);
  const fwdZ = Math.cos(sp.heading);
  // In Three.js Y-up (+X right when facing -Z), left unit vector is (fwdZ, -fwdX)
  // Wait: let's verify: if fwd = (0, -1), right = (1, 0), left = (-1, 0) = (fwdZ, -fwdX)
  const leftX = fwdZ;
  const leftZ = -fwdX;
  const dx = lh.x - sp.x;
  const dz = lh.z - sp.z;

  const leftProjection = dx * leftX + dz * leftZ;
  const fwdProjection = dx * fwdX + dz * fwdZ;
  assert.ok(
    leftProjection > 20,
    `lighthouse must sit clearly to the left of the start point (leftProj=${leftProjection.toFixed(1)}m)`
  );
  assert.ok(
    fwdProjection > 80,
    `lighthouse should sit ahead-left in the start view (fwdProj=${fwdProjection.toFixed(1)}m)`
  );

  const roadDist = coastal.queryRoad(lh.x, lh.z).distance;
  assert.ok(roadDist > WALL_OFFSET + 15);
});

test('dales plane flies smoothly over the Dales course with banking and a short-lasting trail', () => {
  const dales = createTrackData('dales');
  assert.ok(
    DALES_PLANE_TRAIL_LIFETIME_SEC >= 2.5 && DALES_PLANE_TRAIL_LIFETIME_SEC <= 5.0,
    `expected short-lasting trail 2.5..5.0s, got ${DALES_PLANE_TRAIL_LIFETIME_SEC}s`
  );

  // Trail opacity ramps in smoothly, peaks early, and drops strictly to 0 once expired
  assert.equal(computePlaneTrailOpacity(0), 0);
  const early = computePlaneTrailOpacity(0.25);
  const mid = computePlaneTrailOpacity(DALES_PLANE_TRAIL_LIFETIME_SEC * 0.55);
  const expired = computePlaneTrailOpacity(DALES_PLANE_TRAIL_LIFETIME_SEC);
  assert.ok(early > 0.65, `expected crisp early trail opacity, got ${early}`);
  assert.ok(mid > 0 && mid < early, 'trail should fade progressively with age');
  assert.equal(expired, 0, 'short-lasting trail must reach zero opacity at lifetime');

  let minY = Infinity;
  let maxY = -Infinity;
  let maxAbsRoll = 0;
  let passesNearValley = false;

  for (let t = 0; t < 62; t += 1.0) {
    const pose = sampleDalesPlanePose(t);
    minY = Math.min(minY, pose.y);
    maxY = Math.max(maxY, pose.y);
    maxAbsRoll = Math.max(maxAbsRoll, Math.abs(pose.roll));
    assert.ok(pose.speed >= 12 && pose.speed <= 55, `realistic cruise speed, got ${pose.speed.toFixed(1)}m/s`);

    const groundY = dales.groundHeightAt(pose.x, pose.z);
    assert.ok(pose.y > groundY + 40, `plane must clear valley terrain by >40m at t=${t}`);

    if (pose.x > -40 && pose.x < 260 && pose.z > -240 && pose.z < 120) {
      passesNearValley = true;
    }
  }

  assert.ok(minY >= 50 && maxY <= 105, `expected scenic overhead altitude 50..105m, got ${minY.toFixed(1)}..${maxY.toFixed(1)}m`);
  assert.ok(maxAbsRoll > 0.06, `expected coordinated banking in turns, got max roll ${maxAbsRoll.toFixed(3)}`);
  assert.equal(passesNearValley, true, 'plane path must sweep directly over the Yorkshire Dales course');

  // Verify plane system updates and emits bounded short-lasting trail puffs
  const planeSys = createDalesPlaneSystem('high');
  const atmo = computeAtmosphere(8.0, 'sunny', 0);
  planeSys.update(0, 0.016, atmo);
  planeSys.update(0.5, 0.05, atmo);
  const cfg = planeSys.getTrailConfig();
  assert.equal(cfg.lifetimeSec, DALES_PLANE_TRAIL_LIFETIME_SEC);
  assert.ok(cfg.activePuffs > 10, `expected prewarmed active trail puffs, got ${cfg.activePuffs}`);
  planeSys.dispose();
});

test('ambientLife attaches Dales plane only on dales and Coastal lighthouse only on coastal', () => {
  const textures = makeDummyTextures();
  const graphics = getGraphicsConfig('high');
  const sunnyAtmo = computeAtmosphere(10.5, 'sunny', 0);

  const dalesTrack = createTrackData('dales');
  const dalesAmbient = createAmbientLifeSystem(dalesTrack, textures, graphics);
  assert.ok(dalesAmbient.group.getObjectByName('dales-overhead-plane'), 'dales should include overhead plane');
  assert.ok(dalesAmbient.group.getObjectByName('distant-bird-flocks'), 'dales should include distant bird flocks');
  assert.equal(dalesAmbient.group.getObjectByName('CoastalLighthouse'), undefined);
  dalesAmbient.update(1.0, 0.016, sunnyAtmo, 'sunny', dalesTrack.spawnPoint);
  dalesAmbient.dispose();

  const coastalTrack = createTrackData('coastal');
  const coastalAmbient = createAmbientLifeSystem(coastalTrack, textures, graphics);
  assert.ok(coastalAmbient.group.getObjectByName('CoastalLighthouse'), 'coastal should include lighthouse');
  assert.ok(coastalAmbient.group.getObjectByName('distant-bird-flocks'), 'coastal should include distant bird flocks');
  assert.equal(coastalAmbient.group.getObjectByName('dales-overhead-plane'), undefined);
  coastalAmbient.update(1.0, 0.016, sunnyAtmo, 'clear', coastalTrack.spawnPoint);
  coastalAmbient.dispose();

  textures.dispose();
});

test('stone brook bridge geometry never crosses or pokes above the road tarmac on every biome route', () => {
  const textures = makeDummyTextures();
  const graphics = getGraphicsConfig('high');
  const v = new THREE.Vector3();

  for (const routeId of ['dales', 'coastal', 'highland', 'autumn'] as const) {
    const track = createTrackData(routeId);
    const ambient = createAmbientLifeSystem(track, textures, graphics);
    ambient.group.updateMatrixWorld(true);

    const bridge = ambient.group.getObjectByName('StoneBrookBridge');
    assert.ok(bridge, `expected StoneBrookBridge group on ${routeId}`);
    const soffit = bridge.getObjectByName('BridgeDeckSoffit') as THREE.Mesh | undefined;
    assert.ok(soffit && soffit.isMesh, `expected BridgeDeckSoffit mesh on ${routeId}`);

    let checkedMeshes = 0;
    bridge.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      checkedMeshes++;
      const isSoffit = mesh.name === 'BridgeDeckSoffit';
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const rq = track.queryRoad(v.x, v.z);
        if (isSoffit || rq.distance <= ROAD_HALF_WIDTH) {
          const roadTopY = rq.centerY + ROAD_SURFACE_OFFSET;
          assert.ok(
            v.y <= roadTopY - 0.25,
            `${routeId} bridge mesh "${mesh.name || 'unnamed'}" vertex ${i} at dist=${rq.distance.toFixed(2)}m (y=${v.y.toFixed(3)}) must sit >= 0.25m below road top (${roadTopY.toFixed(3)})`
          );
        }
      }
    });
    assert.ok(checkedMeshes >= 10, `expected full stone bridge mesh set on ${routeId}, got ${checkedMeshes}`);

    ambient.dispose();
  }

  textures.dispose();
});
