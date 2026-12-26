import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOME_CATALOG,
  DEFAULT_ROUTE_ID,
  getBiomeDefinition,
  isHighlandRoute,
  isRouteId,
  ROUTE_IDS,
} from './biomes';
import { createTrackData, ROAD_HALF_WIDTH, WALL_OFFSET } from './track';
import { computeEquirectangularSkyUv, sampleMountainRingPoint } from './skyAndWeather';
import { computeAtmosphere } from './atmosphere';
import { computeDistanceFogParams } from './distanceFog';
import { generateSheepPlacements, getCoastalLighthousePlacement } from './ambientLife';

test('all 9 routes/biomes are registered with valid metadata and distinct elevation profiles', () => {
  assert.deepEqual(ROUTE_IDS, [
    'dales',
    'coastal',
    'highland',
    'highland_night',
    'autumn',
    'procedural',
    'downtown',
    'winter',
    'test',
  ]);
  assert.equal(DEFAULT_ROUTE_ID, 'dales');
  assert.equal(isRouteId('coastal'), true);
  assert.equal(isRouteId('highland'), true);
  assert.equal(isRouteId('highland_night'), true);
  assert.equal(isRouteId('autumn'), true);
  assert.equal(isRouteId('procedural'), true);
  assert.equal(isRouteId('downtown'), true);
  assert.equal(isRouteId('winter'), true);
  assert.equal(isRouteId('test'), true);
  assert.equal(isRouteId('desert'), false);
  assert.equal(isHighlandRoute('highland'), true);
  assert.equal(isHighlandRoute('highland_night'), true);
  assert.equal(isHighlandRoute('dales'), false);

  const peaks: Record<string, number> = {};
  for (const id of ROUTE_IDS) {
    const biome = getBiomeDefinition(id);
    assert.equal(biome.id, id);
    assert.ok(biome.controlPoints.length >= 12);
    assert.ok(biome.checkpointLabels.length === 8);
    assert.ok(biome.palette.treeCanopies.length >= 5);

    const track = createTrackData(id);
    assert.equal(track.routeId, id);
    assert.ok(track.totalLength > 1200, `${id} loop should be > 1.2 km`);
    assert.equal(track.checkpoints.length, 8);
    assert.ok(track.bridgeSite.sampleIndex >= 0 && track.bridgeSite.sampleIndex < track.points.length);

    let maxY = -Infinity;
    for (const pt of track.points) {
      if (pt.y > maxY) maxY = pt.y;
    }
    peaks[id] = maxY;

    // Ground height must match road surface smoothly at every road centerline sample
    for (let i = 0; i < track.points.length; i += 16) {
      const p = track.points[i];
      const gy = track.groundHeightAt(p.x, p.z);
      assert.ok(
        Math.abs(gy - p.y) < 0.06,
        `${id} sample ${i}: groundHeightAt (${gy}) should match road y (${p.y})`
      );
      const q = track.queryRoad(p.x, p.z);
      assert.equal(q.onRoad, true);
      assert.ok(q.distance < ROAD_HALF_WIDTH);
    }
  }

  // Highland climb should reach noticeably higher elevation than Yorkshire Dales
  assert.ok(peaks.highland > peaks.dales + 12, 'highland pass should have dramatic climb');
  // Coastal cliff should also climb significantly above sea level
  assert.ok(peaks.coastal > peaks.dales + 6, 'coastal cliff lane should climb to headland');
});

test('coastal biome drops toward sea level on ocean flank and highland biome has a loch basin', () => {
  const coastal = createTrackData('coastal');
  assert.equal(BIOME_CATALOG.coastal.waterBody?.kind, 'ocean');
  const seaFloorY = coastal.baseValleyHeightAt(-280, -80);
  const inlandHillY = coastal.baseValleyHeightAt(380, -100);
  assert.ok(seaFloorY < -2.2, `coastal western ocean floor (${seaFloorY}) should lie below water level`);
  assert.ok(inlandHillY > 15, `coastal inland downs (${inlandHillY}) should rise above cliffs`);

  const highland = createTrackData('highland');
  assert.equal(BIOME_CATALOG.highland.waterBody?.kind, 'loch');
  const lochBedY = highland.baseValleyHeightAt(130, -25);
  const mountainPeakY = highland.baseValleyHeightAt(420, -280);
  assert.ok(lochBedY < 0.9, `highland loch basin (${lochBedY}) should sit below loch water level`);
  assert.ok(mountainPeakY > 40, `highland outer mountains (${mountainPeakY}) should tower high`);

  const winter = createTrackData('winter');
  assert.equal(BIOME_CATALOG.winter.waterBody?.kind, 'frozen_lake');
  const frozenLakeBedY = winter.baseValleyHeightAt(132, -28);
  const alpinePeakY = winter.baseValleyHeightAt(420, -280);
  assert.ok(
    frozenLakeBedY < 0.9,
    `winter frozen lake basin (${frozenLakeBedY}) should sit below ice surface level`
  );
  assert.ok(alpinePeakY > 36, `winter alpine rim (${alpinePeakY}) should rise steeply`);
});

test('mountain ring sinks below sea on coastal western ocean so trees never float in sky', () => {
  // Angle 1.5*PI points straight west (sin(ang) = -1 -> x = 110 - r < -300)
  const westCoastal = sampleMountainRingPoint(Math.PI * 1.5, 0.5, 'coastal');
  assert.ok(westCoastal.y < -15, `coastal western ocean ring y (${westCoastal.y}) must sit below sea`);
  assert.equal(westCoastal.peakH, 0, 'coastal western ocean peak height must be 0');

  // Angle 0.5*PI points straight east inland (sin(ang) = +1 -> x = 110 + r > 500)
  const eastCoastal = sampleMountainRingPoint(Math.PI * 0.5, 0.5, 'coastal');
  const eastHighland = sampleMountainRingPoint(Math.PI * 0.5, 0.5, 'highland');
  assert.ok(eastCoastal.y > 20, `coastal inland hill y (${eastCoastal.y}) should stay elevated`);
  assert.ok(eastHighland.y > eastCoastal.y, 'highland mountain ring should tower above coastal downs');
});

test('sunny and clear weather preserve distant hill color without white fog washout', () => {
  for (const weather of ['sunny', 'clear'] as const) {
    const atmo = computeAtmosphere(13.5, weather, 0);
    const fog = computeDistanceFogParams(atmo, weather, 13.5);
    assert.ok(fog.edgeStart >= 780, `${weather} edgeStart (${fog.edgeStart}) should sit past the mountain ring`);
    assert.ok(fog.maxFogOpacity <= 0.45, `${weather} maxFogOpacity (${fog.maxFogOpacity}) must not wash out hills to white`);
  }

  // Fog weather must still dissolve distant hills cleanly
  const foggyAtmo = computeAtmosphere(13.5, 'fog', 0);
  const foggy = computeDistanceFogParams(foggyAtmo, 'fog', 13.5);
  assert.ok(foggy.maxFogOpacity >= 0.95);
});

test('yorkshire dales spawns 10x more central-valley sheep with ~25% brown wool', () => {
  const dales = createTrackData('dales');
  const sheep = generateSheepPlacements(dales, 'high');
  assert.ok(sheep.length >= 160, `expected >= 160 Dales sheep (10x density), got ${sheep.length}`);

  const centralCount = sheep.filter(
    (s) => s.x >= 18 && s.x <= 248 && s.z >= -218 && s.z <= 152
  ).length;
  assert.ok(centralCount >= 120, `expected >= 120 sheep inside central Dales meadows, got ${centralCount}`);

  const brownCount = sheep.filter((s) => s.isBrown).length;
  const brownRatio = brownCount / sheep.length;
  assert.ok(
    brownRatio >= 0.22 && brownRatio <= 0.28,
    `expected ~25% brown sheep, got ${(brownRatio * 100).toFixed(1)}% (${brownCount}/${sheep.length})`
  );
});

test('coastal lighthouse sits grounded off-road and clearly inside the start-point forward view', () => {
  const coastal = createTrackData('coastal');
  const lh = getCoastalLighthousePlacement(coastal);
  assert.ok(lh !== null, 'coastal route should place a headland lighthouse');
  assert.equal(getCoastalLighthousePlacement(createTrackData('dales')), null);
  assert.equal(getCoastalLighthousePlacement(createTrackData('highland')), null);
  assert.equal(getCoastalLighthousePlacement(createTrackData('autumn')), null);

  const waterY = coastal.biome.waterBody?.waterLevelY ?? -2.2;
  assert.ok(lh.foundationY < waterY - 2, 'lighthouse skerry foundation must extend below sea level');
  assert.ok(lh.lanternY > 25, 'lighthouse lantern should tower prominently above the cliff road');

  const roadDist = coastal.queryRoad(lh.x, lh.z).distance;
  assert.ok(roadDist > WALL_OFFSET + 15, `lighthouse should sit clear of the road (dist=${roadDist.toFixed(1)}m)`);

  const sp = coastal.spawnPoint;
  const fwdX = Math.sin(sp.heading);
  const fwdZ = Math.cos(sp.heading);
  const dx = lh.x - sp.x;
  const dz = lh.z - sp.z;
  const dist = Math.hypot(dx, dz);
  const dotFwd = (dx * fwdX + dz * fwdZ) / dist;
  const angleDeg = (Math.acos(Math.min(1, Math.max(-1, dotFwd))) * 180) / Math.PI;

  assert.ok(dist >= 110 && dist <= 220, `expected lighthouse 110..220m from coastal start, got ${dist.toFixed(1)}m`);
  assert.ok(angleDeg <= 24, `expected lighthouse within 24 deg of start forward view, got ${angleDeg.toFixed(1)} deg`);
});

test('highland_night duplicates Highland geometry/terrain/loch/mountains and uses qwantani_night_4k.webp sky', () => {
  const highland = createTrackData('highland');
  const highlandNight = createTrackData('highland_night');

  assert.equal(BIOME_CATALOG.highland_night.skyTexture, 'assets/packs/qwantani_night_4k.webp');
  assert.equal(BIOME_CATALOG.highland_night.defaultWeather, 'clear');
  assert.equal(BIOME_CATALOG.highland_night.defaultAutoCycleTime, false);
  assert.ok(
    BIOME_CATALOG.highland_night.defaultTimeOfDay >= 21 || BIOME_CATALOG.highland_night.defaultTimeOfDay <= 4,
    'highland_night should default to nighttime lighting'
  );
  assert.equal(BIOME_CATALOG.highland.skyTexture, undefined);

  assert.equal(highlandNight.totalLength, highland.totalLength);
  assert.equal(highlandNight.points.length, highland.points.length);
  assert.deepEqual(BIOME_CATALOG.highland_night.waterBody, BIOME_CATALOG.highland.waterBody);

  // Terrain elevation, loch basin, and mountain ring must match Highland identically
  assert.equal(
    highlandNight.baseValleyHeightAt(130, -25),
    highland.baseValleyHeightAt(130, -25)
  );
  assert.equal(
    highlandNight.baseValleyHeightAt(420, -280),
    highland.baseValleyHeightAt(420, -280)
  );
  assert.deepEqual(
    sampleMountainRingPoint(Math.PI * 0.5, 0.5, 'highland_night'),
    sampleMountainRingPoint(Math.PI * 0.5, 0.5, 'highland')
  );

  // Equirectangular sky UV math maps zenith->v=1, horizon->v=0.5, nadir->v=0, north->u=0.25
  const zenith = computeEquirectangularSkyUv(0, 1, 0);
  const horizonNorth = computeEquirectangularSkyUv(0, 0, -1);
  const nadir = computeEquirectangularSkyUv(0, -1, 0);
  assert.ok(Math.abs(zenith.v - 1) < 1e-6);
  assert.ok(Math.abs(horizonNorth.v - 0.5) < 1e-6);
  assert.ok(Math.abs(horizonNorth.u - 0.25) < 1e-6);
  assert.ok(Math.abs(nadir.v - 0) < 1e-6);
});
