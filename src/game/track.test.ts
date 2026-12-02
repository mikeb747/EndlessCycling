import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrackData, ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET, WALL_OFFSET } from './track';
import { buildConformedTerrainHeights } from './flora';

test('track forms a closed scenic loop with valid checkpoints and spawn', () => {
  const track = createTrackData();
  assert.ok(track.points.length >= 256, 'expected dense spline samples');
  assert.ok(track.totalLength > 1000 && track.totalLength < 2500, 'expected ~1.5km valley circuit');
  assert.equal(track.checkpoints.length, 8);

  // Verify closed continuity between last and first sample
  const first = track.points[0];
  const last = track.points[track.points.length - 1];
  const gap = Math.hypot(first.x - last.x, first.z - last.z);
  assert.ok(gap < 15, `expected closed loop seam < 15m, got ${gap}`);

  // Spawn must be centered on the tarmac road
  const spawnRoad = track.queryRoad(track.spawnPoint.x, track.spawnPoint.z);
  assert.equal(spawnRoad.onRoad, true);
  assert.ok(Math.abs(spawnRoad.lateralOffset) < 0.5);
});

test('groundHeightAt aligns seamlessly with road elevation on tarmac', () => {
  const track = createTrackData();
  for (let i = 0; i < track.points.length; i += 25) {
    const p = track.points[i];
    const hCenter = track.groundHeightAt(p.x, p.z);
    assert.ok(
      Math.abs(hCenter - p.y) < 0.2,
      `terrain height (${hCenter}) should match road height (${p.y}) at sample ${i}`
    );

    // Edge of tarmac should also remain level with roadbed
    const edgeX = p.x + p.rx * (ROAD_HALF_WIDTH - 0.5);
    const edgeZ = p.z + p.rz * (ROAD_HALF_WIDTH - 0.5);
    const hEdge = track.groundHeightAt(edgeX, edgeZ);
    assert.ok(Math.abs(hEdge - p.y) < 0.35);
  }
});

test('valley terrain rises into surrounding hills outside the playable loop', () => {
  const track = createTrackData();
  const valleyFloor = track.groundHeightAt(track.spawnPoint.x, track.spawnPoint.z);
  const distantEastFell = track.groundHeightAt(420, -120);
  const distantNorthFell = track.groundHeightAt(120, -480);
  assert.ok(distantEastFell > valleyFloor + 20, 'east fell should rise well above valley floor');
  assert.ok(distantNorthFell > valleyFloor + 20, 'north mountains should rise above valley floor');
});

test('procedural distance marker posts count down accurately and never overlap the stone bridge', () => {
  const track = createTrackData();
  assert.ok(track.distanceMarkers.length >= track.checkpoints.length * 2 - 2, 'expected multiple countdown posts per checkpoint');

  // Checkpoints must never sit directly on the bridge span
  for (const cp of track.checkpoints) {
    const sampleDist = Math.min(
      Math.abs(cp.sampleIndex - track.bridgeSite.sampleIndex),
      track.points.length - Math.abs(cp.sampleIndex - track.bridgeSite.sampleIndex)
    );
    assert.ok(sampleDist >= 7, `checkpoint ${cp.signLabel} is too close to bridge (${sampleDist} samples)`);

    const forCp = track.distanceMarkers.filter((m) => m.checkpointIndex === cp.index);
    const dists = forCp.map((m) => m.remainingMeters);
    const checkExpectedDist = (distMeters: number) => {
      const targetS = ((cp.s - distMeters) % track.totalLength + track.totalLength) % track.totalLength;
      const dBridge = Math.abs(targetS - track.bridgeSite.s);
      const bridgeArcDist = Math.min(dBridge, track.totalLength - dBridge);
      if (bridgeArcDist >= 19.5) {
        assert.ok(dists.includes(distMeters), `checkpoint ${cp.signLabel} missing ${distMeters}m marker`);
      }
    };
    checkExpectedDist(100);
    checkExpectedDist(50);
  }

  for (const m of track.distanceMarkers) {
    const cp = track.checkpoints[m.checkpointIndex];
    const actualForwardDist =
      ((cp.s - m.s) % track.totalLength + track.totalLength) % track.totalLength;
    assert.ok(
      Math.abs(actualForwardDist - m.remainingMeters) < 1.5,
      `marker ${m.index} (${m.remainingMeters}m to ${m.checkpointLabel}) arc distance was ${actualForwardDist.toFixed(2)}m`
    );

    // Must never overlap the brook bridge span
    const dBridge = Math.abs(m.s - track.bridgeSite.s);
    const bridgeArcDist = Math.min(dBridge, track.totalLength - dBridge);
    assert.ok(
      bridgeArcDist >= 19.0,
      `marker ${m.index} (${m.remainingMeters}m to ${m.checkpointLabel}) overlaps bridge (${bridgeArcDist.toFixed(2)}m away)`
    );

    // Must sit off the tarmac road but cleanly inside the dry-stone wall corridor
    const road = track.queryRoad(m.x, m.z, m.sampleIndex);
    assert.equal(road.onRoad, false, 'distance marker must not sit on tarmac');
    assert.ok(
      Math.abs(road.lateralOffset) > ROAD_HALF_WIDTH + 0.5 &&
        Math.abs(road.lateralOffset) < WALL_OFFSET - 0.6,
      `marker lateral offset (${road.lateralOffset.toFixed(2)}m) should sit cleanly on verge`
    );

    // Grounded cleanly on terrain
    const gy = track.groundHeightAt(m.x, m.z);
    assert.ok(Math.abs(m.y - gy) < 0.05, 'marker base must be grounded on terrain');
  }
});

test('bridge has a humpback rise and an extended lowered brook channel clear of grass mesh', () => {
  const track = createTrackData('dales');
  const bs = track.bridgeSite;
  const total = track.points.length;
  const before = track.points[(bs.sampleIndex - 8 + total) % total];
  const after = track.points[(bs.sampleIndex + 8) % total];
  const approachAvgY = (before.y + after.y) * 0.5;
  assert.ok(
    bs.y > approachAvgY + 0.8,
    `bridge crest (${bs.y.toFixed(2)}) should form a gentle hump above approaches (${approachAvgY.toFixed(2)})`
  );

  // Extended brook channel should remain below water level (-2.05 relative to bs.y) far on both sides
  const waterWorldY = bs.y - 2.05;
  const conformed = buildConformedTerrainHeights(track, 1040, 112);
  for (const across of [-48, -32, -16, 16, 32, 48]) {
    const meander = Math.sin(across * 0.065) * 3.0 * Math.min(1, Math.abs(across) / 14);
    const wx = bs.x + bs.rx * across + bs.tx * meander;
    const wz = bs.z + bs.rz * across + bs.tz * meander;
    const anaY = track.groundHeightAt(wx, wz);
    const meshY = conformed.sampleMeshHeight(wx, wz);
    assert.ok(
      anaY < waterWorldY - 0.5,
      `brook analytical bed at across=${across}m (${anaY.toFixed(2)}) must sit below water (${waterWorldY.toFixed(2)})`
    );
    assert.ok(
      meshY < waterWorldY - 0.25,
      `brook conformed terrain mesh at across=${across}m (${meshY.toFixed(2)}) must not poke above water (${waterWorldY.toFixed(2)})`
    );
  }
});

test('conformed terrain mesh stays strictly below raised road surface on all quality tiers (including Fell to Woods)', () => {
  const track = createTrackData();
  const latChecks = [
    -ROAD_HALF_WIDTH,
    -ROAD_HALF_WIDTH * 0.65,
    -ROAD_HALF_WIDTH * 0.3,
    0,
    ROAD_HALF_WIDTH * 0.3,
    ROAD_HALF_WIDTH * 0.65,
    ROAD_HALF_WIDTH,
  ];

  for (const segs of [72, 96, 112]) {
    const conformed = buildConformedTerrainHeights(track, 1040, segs);
    let maxIntrusion = -Infinity;
    let worstZone = '';
    let intrusions = 0;

    for (let i = 0; i < track.points.length; i++) {
      const p0 = track.points[i];
      const p1 = track.points[(i + 1) % track.points.length];

      for (const sub of [0, 0.5]) {
        const px = p0.x + (p1.x - p0.x) * sub;
        const py = p0.y + (p1.y - p0.y) * sub;
        const pz = p0.z + (p1.z - p0.z) * sub;
        const rx = p0.rx + (p1.rx - p0.rx) * sub;
        const rz = p0.rz + (p1.rz - p0.rz) * sub;
        const rLen = Math.hypot(rx, rz) || 1;
        const roadSurfaceY = py + ROAD_SURFACE_OFFSET;

        for (const lat of latChecks) {
          const x = px + (rx / rLen) * lat;
          const z = pz + (rz / rLen) * lat;
          const terrainY = conformed.sampleMeshHeight(x, z);
          const diff = terrainY - roadSurfaceY;
          if (diff > maxIntrusion) {
            maxIntrusion = diff;
            worstZone = p0.zoneName;
          }
          if (diff > -0.015) {
            intrusions++;
          }
        }
      }
    }

    assert.equal(
      intrusions,
      0,
      `segs=${segs}: found ${intrusions} terrain-to-road intrusions (worst ${maxIntrusion.toFixed(4)}m in ${worstZone})`
    );
  }
});

test('procedural road aging variants generate diverse cracks, edge moss, and faded markings across all biomes', () => {
  const routes = ['dales', 'coastal', 'highland', 'autumn'] as const;

  for (const routeId of routes) {
    const track = createTrackData(routeId);
    assert.ok(
      track.roadAgingSegments.length >= 8,
      `${routeId}: expected at least 8 contiguous road aging segments, got ${track.roadAgingSegments.length}`
    );

    // Every route must exhibit diverse aging variants so asphalt never looks repetitive
    const variants = new Set(track.roadAgingSegments.map((s) => s.variant));
    assert.ok(variants.has('cracked'), `${routeId}: expected cracked road variant`);
    assert.ok(variants.has('mossy_verge'), `${routeId}: expected mossy_verge road variant`);
    assert.ok(variants.has('faded_lane'), `${routeId}: expected faded_lane road variant`);
    assert.ok(variants.size >= 5, `${routeId}: expected at least 5 distinct road aging variants, got ${variants.size}`);

    // Segments must cover the entire closed loop contiguously
    assert.equal(track.roadAgingSegments[0].startSample, 0);
    assert.equal(
      track.roadAgingSegments[track.roadAgingSegments.length - 1].endSample,
      track.points.length
    );

    let minCrack = 1;
    let maxCrack = 0;
    let minMoss = 1;
    let maxMoss = 0;
    let minFade = 1;
    let maxFade = 0;

    for (const pt of track.points) {
      const ra = pt.roadAging;
      assert.ok(ra.crackIntensity >= 0 && ra.crackIntensity <= 1);
      assert.ok(ra.edgeMoss >= 0 && ra.edgeMoss <= 1);
      assert.ok(ra.markingFade >= 0 && ra.markingFade <= 1);
      assert.ok(ra.surfaceAge >= 0 && ra.surfaceAge <= 1);
      minCrack = Math.min(minCrack, ra.crackIntensity);
      maxCrack = Math.max(maxCrack, ra.crackIntensity);
      minMoss = Math.min(minMoss, ra.edgeMoss);
      maxMoss = Math.max(maxMoss, ra.edgeMoss);
      minFade = Math.min(minFade, ra.markingFade);
      maxFade = Math.max(maxFade, ra.markingFade);
    }

    assert.ok(maxCrack - minCrack > 0.45, `${routeId}: expected strong crack variation across circuit`);
    assert.ok(maxMoss - minMoss > 0.45, `${routeId}: expected strong edge moss variation across circuit`);
    assert.ok(maxFade - minFade > 0.45, `${routeId}: expected strong marking fade variation across circuit`);

    // Circular smoothing guarantees seamless wrap-around continuity at s=0
    const firstRa = track.points[0].roadAging;
    const lastRa = track.points[track.points.length - 1].roadAging;
    assert.ok(Math.abs(firstRa.crackIntensity - lastRa.crackIntensity) < 0.18);
    assert.ok(Math.abs(firstRa.edgeMoss - lastRa.edgeMoss) < 0.18);
    assert.ok(Math.abs(firstRa.markingFade - lastRa.markingFade) < 0.18);

    // queryRoad & sampleTrackAtS both return valid interpolated roadAging profiles
    const q = track.queryRoad(track.spawnPoint.x, track.spawnPoint.z);
    assert.ok(q.roadAging.edgeMoss >= 0 && q.roadAging.edgeMoss <= 1);
    const sSample = track.sampleTrackAtS(track.totalLength * 0.37);
    assert.ok(sSample.roadAging.crackIntensity >= 0 && sSample.roadAging.crackIntensity <= 1);
  }
});

