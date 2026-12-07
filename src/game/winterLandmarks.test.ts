import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAmbientSoundscapeProfile } from './ambientAudioModel';
import { computeAtmosphere } from './atmosphere';
import { BIOME_CATALOG } from './biomes';
import { getGraphicsConfig } from './graphics';
import { getRouteSurfaceGripMultiplier } from './physics';
import { computeWinterSnowfallParams, sampleMountainRingPoint } from './skyAndWeather';
import { computeTireSprayProfile } from './tireSpray';
import { createTrackData, ROAD_HALF_WIDTH } from './track';
import {
  createWinterLandmarksSystem,
  generateWinterLandmarkPlacements,
} from './winterLandmarks';

test('Alpine Winter route applies subtle tarmac winter slip and deeper verge snow slip', () => {
  const winterRoad = getRouteSurfaceGripMultiplier('winter', true);
  const winterVerge = getRouteSurfaceGripMultiplier('winter', false);
  const dalesRoad = getRouteSurfaceGripMultiplier('dales', true);
  const dalesVerge = getRouteSurfaceGripMultiplier('dales', false);

  assert.ok(winterRoad < dalesRoad && winterRoad >= 0.84, `expected subtle winter road slip, got ${winterRoad}`);
  assert.ok(winterVerge < winterRoad, 'frosty off-road snow should have lower grip than cleared winter tarmac');
  assert.ok(winterVerge < dalesVerge, 'winter off-road snow should be slipperier than dry summer grass');
});

test('Alpine Winter tire spray kicks up powdery white snow on frosty edges and off-road snow', () => {
  const clearAtmo = computeAtmosphere(10.2, 'clear', 0);

  // Center of cleared dry tarmac has no spray
  const centerSpray = computeTireSprayProfile({
    speedMs: 9.5,
    onRoad: true,
    distanceFromRoadCenter: 0.4,
    weather: 'clear',
    roadWetness: clearAtmo.roadWetness,
    rainIntensity: clearAtmo.rainIntensity,
    daylightFactor: clearAtmo.daylightFactor,
    routeId: 'winter',
  });
  assert.equal(centerSpray.mode, 'none');

  // Riding near the frosted outer road edge kicks up snow spray
  const edgeSpray = computeTireSprayProfile({
    speedMs: 9.5,
    onRoad: true,
    distanceFromRoadCenter: ROAD_HALF_WIDTH - 0.2,
    weather: 'clear',
    roadWetness: clearAtmo.roadWetness,
    rainIntensity: clearAtmo.rainIntensity,
    daylightFactor: clearAtmo.daylightFactor,
    routeId: 'winter',
  });
  assert.equal(edgeSpray.mode, 'snow');
  assert.ok(edgeSpray.intensity > 0.15);

  // Off-road snow produces strong white powder rooster-tail at equal speed
  const offRoadSpray = computeTireSprayProfile({
    speedMs: 9.5,
    onRoad: false,
    distanceFromRoadCenter: ROAD_HALF_WIDTH + 1.5,
    weather: 'clear',
    roadWetness: clearAtmo.roadWetness,
    rainIntensity: clearAtmo.rainIntensity,
    daylightFactor: clearAtmo.daylightFactor,
    routeId: 'winter',
  });
  assert.equal(offRoadSpray.mode, 'snow');
  assert.ok(offRoadSpray.intensity > edgeSpray.intensity);
});

test('Alpine Winter ambient audio silences summer birdsong and insects while keeping alpine wind', () => {
  const winterAudio = computeAmbientSoundscapeProfile({
    timeOfDay: 10.2,
    weather: 'clear',
    windStrength: 0.35,
    daylightFactor: 0.9,
    rainIntensity: 0,
    foliageDensity: 0.6,
    speedMs: 8.5,
    routeId: 'winter',
  });
  const dalesAudio = computeAmbientSoundscapeProfile({
    timeOfDay: 10.2,
    weather: 'clear',
    windStrength: 0.35,
    daylightFactor: 0.9,
    rainIntensity: 0,
    foliageDensity: 0.6,
    speedMs: 8.5,
    routeId: 'dales',
  });

  assert.equal(winterAudio.birdActivity, 0);
  assert.equal(winterAudio.insectActivity, 0);
  assert.equal(winterAudio.ambientLoopBirdGain, 0);
  assert.ok(winterAudio.windValleySwellGain > 0.02, 'crisp alpine breeze should stay audible');
  assert.ok(dalesAudio.birdActivity > 0.4, 'summer Dales birdsong should remain unaffected');
});

test('Winter snowfall parameters drift gently in Clear daylight and intensify in Rain/Storm', () => {
  const clearSnow = computeWinterSnowfallParams('clear', 0.25);
  const cloudySnow = computeWinterSnowfallParams('cloudy', 0.4);
  const rainSnow = computeWinterSnowfallParams('rain', 0.65);
  const stormSnow = computeWinterSnowfallParams('storm', 0.95);

  assert.ok(clearSnow.density > 0.35 && clearSnow.density < 0.6);
  assert.ok(cloudySnow.density > clearSnow.density);
  assert.ok(rainSnow.density > cloudySnow.density);
  assert.equal(stormSnow.density, 1.0);
  assert.ok(stormSnow.fallSpeed > rainSnow.fallSpeed && rainSnow.fallSpeed > clearSnow.fallSpeed);
  assert.ok(stormSnow.windDrift > clearSnow.windDrift * 3);

  // Alpine winter mountain ring should rise higher than coastal downs
  const eastWinter = sampleMountainRingPoint(Math.PI * 0.5, 0.5, 'winter');
  const eastCoastal = sampleMountainRingPoint(Math.PI * 0.5, 0.5, 'coastal');
  assert.ok(eastWinter.y > eastCoastal.y + 15);
});

test('Winter landmarks spawn cabins, snowmen, wooden pier, lanterns, garlands, and plowed snowbanks safely off tarmac', () => {
  const winterTrack = createTrackData('winter');
  const highGfx = getGraphicsConfig('high');
  const sampleHeight = (x: number, z: number) => winterTrack.groundHeightAt(x, z);

  assert.equal(BIOME_CATALOG.winter.defaultWeather, 'clear');
  assert.equal(BIOME_CATALOG.winter.sheepFlockCount, 0);
  assert.equal(BIOME_CATALOG.winter.hasHayBales, false);

  const plan = generateWinterLandmarkPlacements(winterTrack, highGfx, sampleHeight);
  assert.ok(plan.cabins.length >= 6, `expected >= 6 alpine cabins, got ${plan.cabins.length}`);
  assert.ok(plan.snowmen.length >= 10, `expected >= 10 roadside snowmen, got ${plan.snowmen.length}`);
  assert.ok(plan.lanternPosts.length >= 16, `expected >= 16 lantern posts, got ${plan.lanternPosts.length}`);
  assert.ok(plan.garlands.length >= 6, `expected >= 6 festive garlands, got ${plan.garlands.length}`);
  assert.ok(plan.plowedSnowbanks.length >= 24, `expected >= 24 plowed snowbanks, got ${plan.plowedSnowbanks.length}`);
  assert.ok(plan.lakeSnowbanks.length >= 12, `expected >= 12 lake snowbanks, got ${plan.lakeSnowbanks.length}`);
  assert.ok(plan.pier !== null, 'frozen lake should include a snow-dusted wooden pier');

  // Verify zero snowmen, cabins, lantern posts, or plowed snowbanks encroach onto the cleared tarmac
  for (const s of plan.snowmen) {
    const rq = winterTrack.queryRoad(s.x, s.z);
    assert.ok(
      rq.distance >= ROAD_HALF_WIDTH + 1.5,
      `snowman at (${s.x.toFixed(1)}, ${s.z.toFixed(1)}) too close to tarmac (${rq.distance.toFixed(2)}m)`
    );
  }
  for (const c of plan.cabins) {
    const rq = winterTrack.queryRoad(c.x, c.z);
    assert.ok(
      rq.distance >= ROAD_HALF_WIDTH + 8.5,
      `cabin at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}) too close to tarmac (${rq.distance.toFixed(2)}m)`
    );
    assert.ok(c.chimneyTopY > c.y + 5.5, 'cabin chimney should rise above the snow roof');
  }
  for (const lp of plan.lanternPosts) {
    const rq = winterTrack.queryRoad(lp.x, lp.z);
    assert.ok(
      rq.distance >= ROAD_HALF_WIDTH + 1.1,
      `lantern post too close to tarmac (${rq.distance.toFixed(2)}m)`
    );
  }
  for (const sb of plan.plowedSnowbanks) {
    const rq = winterTrack.queryRoad(sb.x, sb.z);
    assert.ok(
      rq.distance >= ROAD_HALF_WIDTH + 0.65,
      `plowed snowbank encroaches onto tarmac (${rq.distance.toFixed(2)}m)`
    );
  }

  // Overhead garland arches must preserve tall vertical clearance above the cyclist
  const arches = plan.garlands.filter((g) => g.isOverheadArch);
  assert.ok(arches.length >= 1, 'should include at least one overhead festive village garland arch');
  for (const arch of arches) {
    const midX = (arch.startX + arch.endX) * 0.5;
    const midZ = (arch.startZ + arch.endZ) * 0.5;
    const midRoadY = winterTrack.groundHeightAt(midX, midZ);
    const clearance = Math.min(arch.startY, arch.endY) - arch.sag - midRoadY;
    assert.ok(clearance >= 4.2, `overhead garland arch clearance (${clearance.toFixed(2)}m) should be >= 4.2m`);
  }

  // Non-winter routes must generate zero winter landmarks
  const dalesTrack = createTrackData('dales');
  const dalesPlan = generateWinterLandmarkPlacements(dalesTrack, highGfx, (x, z) =>
    dalesTrack.groundHeightAt(x, z)
  );
  assert.equal(dalesPlan.cabins.length, 0);
  assert.equal(dalesPlan.snowmen.length, 0);
  assert.equal(dalesPlan.pier, null);

  // Full Three.js landmark system constructs, updates, and disposes cleanly
  const dummyTextures = {
    woodBump: null,
    stoneBump: null,
  } as unknown as Parameters<typeof createWinterLandmarksSystem>[1];
  const system = createWinterLandmarksSystem(winterTrack, dummyTextures, highGfx, sampleHeight);
  const stats = system.getStats();
  assert.ok(stats.snowmen >= 10 && stats.cabins >= 6 && stats.hasPier);
  system.update(12.5, 0.016, 0.85, 0.45);
  system.dispose();
});
