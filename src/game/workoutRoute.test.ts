import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExampleWorkoutSegments,
  buildWorkoutRouteProfile,
  DEFAULT_TEST_WORKOUT_FTP_WATTS,
  evaluateWorkoutAtTime,
  ftpPercentToWorkoutGrade,
  WORKOUT_ZONE_GRADIENTS,
} from './workoutRoute';
import { DEFAULT_POWER_BALANCE_CONFIG } from '../physics/powerBalance';
import {
  createTrackData,
  ROAD_HALF_WIDTH,
  TEST_ROUTE_GRADE_TRANSITION_SPAN_M,
} from './track';
import {
  BUILTIN_WORKOUTS,
  parseWorkoutFile,
} from './workoutLibrary';
import { createWorkoutHorizontalPathMapper } from './workoutPath';
import { createRideStatsAccumulator } from './rideStats';

test('ftpPercentToWorkoutGrade maps Coggan zones strictly to 0%, 4%, 8%, 15%, and 25%', () => {
  assert.deepEqual(WORKOUT_ZONE_GRADIENTS, {
    Z1: 0,
    Z2: 4,
    Z3: 8,
    Z4: 15,
    'Z5+': 25,
  });

  assert.deepEqual(ftpPercentToWorkoutGrade(50), { zoneId: 'Z1', gradePercent: 0 });
  assert.deepEqual(ftpPercentToWorkoutGrade(54.9), { zoneId: 'Z1', gradePercent: 0 });
  assert.deepEqual(ftpPercentToWorkoutGrade(55), { zoneId: 'Z2', gradePercent: 4 });
  assert.deepEqual(ftpPercentToWorkoutGrade(65), { zoneId: 'Z2', gradePercent: 4 });
  assert.deepEqual(ftpPercentToWorkoutGrade(75), { zoneId: 'Z2', gradePercent: 4 });
  assert.deepEqual(ftpPercentToWorkoutGrade(76), { zoneId: 'Z3', gradePercent: 8 });
  assert.deepEqual(ftpPercentToWorkoutGrade(85), { zoneId: 'Z3', gradePercent: 8 });
  assert.deepEqual(ftpPercentToWorkoutGrade(90), { zoneId: 'Z3', gradePercent: 8 });
  assert.deepEqual(ftpPercentToWorkoutGrade(92), { zoneId: 'Z4', gradePercent: 15 });
  assert.deepEqual(ftpPercentToWorkoutGrade(105), { zoneId: 'Z4', gradePercent: 15 });
  assert.deepEqual(ftpPercentToWorkoutGrade(115), { zoneId: 'Z5+', gradePercent: 25 });
  assert.deepEqual(ftpPercentToWorkoutGrade(200), { zoneId: 'Z5+', gradePercent: 25 });
});

test('example 14-section workout at 315W FTP matches reference distance (~24.55 km), speed (~21.7 km/h), and climb (~+691 m)', () => {
  const segments = buildExampleWorkoutSegments();
  const totalSec = segments.reduce((sum, s) => sum + s.durationSec, 0);
  // 3 + 4 + 1 + 2 + 2 + 3 + 3 + 3 + 12 + 3 + 12 + 3 + 12 + 5 = 68 min = 4080 sec
  assert.equal(totalSec, 68 * 60);

  const profile = buildWorkoutRouteProfile(
    DEFAULT_TEST_WORKOUT_FTP_WATTS,
    DEFAULT_POWER_BALANCE_CONFIG
  );
  assert.equal(profile.sections.length, 14);
  assert.equal(profile.ftpWatts, 315);

  // Reference Section 1: 3 min @ 50% FTP -> Z1 (0%), ~32.1 km/h, ~1.60 km, +0 m
  const s1 = profile.sections[0];
  assert.ok(Math.abs(s1.avgSpeedKmh - 32.1) < 0.3, `S1 speed=${s1.avgSpeedKmh.toFixed(2)}`);
  assert.ok(Math.abs(s1.distanceKm - 1.60) < 0.05, `S1 dist=${s1.distanceKm.toFixed(2)}`);
  assert.equal(Math.round(s1.elevationGainM), 0);

  // Reference Section 4: 2 min @ 75% FTP -> Z2 (4%), ~20.2 km/h, ~0.67 km, +27 m
  const s4 = profile.sections[3];
  assert.ok(Math.abs(s4.avgSpeedKmh - 20.2) < 0.4, `S4 speed=${s4.avgSpeedKmh.toFixed(2)}`);
  assert.ok(Math.abs(s4.elevationGainM - 27) < 3, `S4 climb=${s4.elevationGainM.toFixed(1)}`);

  // Reference Section 7: 3 min @ 92% FTP -> Z4 (15%), ~8.1 km/h, ~0.41 km, +61 m
  const s7 = profile.sections[6];
  assert.ok(Math.abs(s7.avgSpeedKmh - 8.1) < 0.3, `S7 speed=${s7.avgSpeedKmh.toFixed(2)}`);
  assert.ok(Math.abs(s7.elevationGainM - 61) < 4, `S7 climb=${s7.elevationGainM.toFixed(1)}`);

  // Overall totals: ~24.55 km, ~21.7 km/h, ~+691 m
  const totalKm = profile.totalDistanceM / 1000;
  assert.ok(
    Math.abs(totalKm - 24.55) < 0.45,
    `Expected total distance ~24.55 km, got ${totalKm.toFixed(2)} km`
  );
  assert.ok(
    Math.abs(profile.avgSpeedKmh - 21.7) < 0.5,
    `Expected avg speed ~21.7 km/h, got ${profile.avgSpeedKmh.toFixed(2)} km/h`
  );
  assert.ok(
    Math.abs(profile.totalElevationGainM - 691) < 25,
    `Expected total climb ~+691 m, got +${profile.totalElevationGainM.toFixed(0)} m`
  );
});

test('evaluateWorkoutAtTime steps accurately through ramps and repeated intervals', () => {
  const profile = buildWorkoutRouteProfile(315, DEFAULT_POWER_BALANCE_CONFIG);

  // At t=0: Section 1 (3 min @ 50% FTP, Z1, 0%)
  const t0 = evaluateWorkoutAtTime(profile, 0, 315, DEFAULT_POWER_BALANCE_CONFIG, true);
  assert.equal(t0.sectionIndex, 0);
  assert.equal(t0.zoneId, 'Z1');
  assert.equal(t0.targetGradePercent, 0);
  assert.equal(t0.targetFtpPct, 50);
  assert.equal(t0.targetWatts, Math.round(315 * 0.5));
  assert.equal(t0.completed, false);

  // At t=185s: Section 2, Rep 1/4, 10s @ 200% FTP -> Z5+ (25% grade)
  const tSprint = evaluateWorkoutAtTime(profile, 185, 315, DEFAULT_POWER_BALANCE_CONFIG, true);
  assert.equal(tSprint.sectionIndex, 1);
  assert.equal(tSprint.zoneId, 'Z5+');
  assert.equal(tSprint.targetGradePercent, 25);
  assert.equal(tSprint.targetFtpPct, 200);
  assert.equal(tSprint.repLabel, '1/4');

  // At t=205s: Section 2, Rep 1/4, 50s @ 65% FTP -> Z2 (4% grade)
  const tRecov = evaluateWorkoutAtTime(profile, 205, 315, DEFAULT_POWER_BALANCE_CONFIG, true);
  assert.equal(tRecov.sectionIndex, 1);
  assert.equal(tRecov.zoneId, 'Z2');
  assert.equal(tRecov.targetGradePercent, 4);

  // At end of workout: completed === true
  const tEnd = evaluateWorkoutAtTime(
    profile,
    profile.totalDurationSec + 10,
    315,
    DEFAULT_POWER_BALANCE_CONFIG,
    true
  );
  assert.equal(tEnd.completed, true);
  assert.equal(tEnd.elapsedSec, profile.totalDurationSec);
});

test('createTrackData("test") builds a strictly straight road with O(log N) queryRoad and exact workout elevation', () => {
  const track = createTrackData('test');
  assert.equal(track.routeId, 'test');
  assert.equal(track.isClosedLoop, false);
  assert.ok(track.workoutProfile !== undefined);
  assert.ok(track.totalLength > 23500 && track.totalLength < 25500);

  // Strictly straight centerline (x === 0, curvature === 0, monotonically decreasing z)
  for (let i = 0; i < track.points.length; i++) {
    const p = track.points[i];
    assert.equal(p.x, 0);
    assert.equal(p.curvature, 0);
    assert.equal(p.tx, 0);
    assert.ok(p.tz < -0.95 && p.tz >= -1.0001, `Expected -Z unit tangent, got tz=${p.tz}`);
    if (i > 0) {
      assert.ok(p.z < track.points[i - 1].z, 'Straight Test Route must progress strictly along -Z');
      assert.ok(p.y >= track.points[i - 1].y - 1e-4, 'Straight Test Route climb must be non-decreasing');
    }
  }

  // Elevation climbs from spawn ~2.5m to ~690+ m
  const startY = track.points[0].y;
  const endY = track.points[track.points.length - 1].y;
  assert.ok(
    endY - startY > 650 && endY - startY < 730,
    `Expected Test Route vertical climb ~691 m, got ${(endY - startY).toFixed(1)} m`
  );

  // Querying mid-route on-road and off-road works accurately
  const midPt = track.points[Math.floor(track.points.length * 0.5)];
  const qOn = track.queryRoad(0.8, midPt.z);
  assert.equal(qOn.onRoad, true);
  assert.ok(Math.abs(qOn.lateralOffset - 0.8) < 0.05);
  assert.ok(Math.abs(track.groundHeightAt(0, midPt.z) - midPt.y) < 0.05);

  const qOff = track.queryRoad(ROAD_HALF_WIDTH + 6, midPt.z);
  assert.equal(qOff.onRoad, false);
  assert.ok(qOff.distance > ROAD_HALF_WIDTH);
});

test('Test Route smooths gradient transitions into a C2 vertical curve spread over 1–2 meters while preserving total elevation', () => {
  assert.ok(
    TEST_ROUTE_GRADE_TRANSITION_SPAN_M >= 1.0 && TEST_ROUTE_GRADE_TRANSITION_SPAN_M <= 2.0,
    `Expected transition span within 1–2 m, got ${TEST_ROUTE_GRADE_TRANSITION_SPAN_M} m`
  );

  const track = createTrackData('test');
  const pts = track.points;

  // 1. Verify no abrupt slope jump > 5.5% exists between any two adjacent mesh vertices (even on 0% <-> 25% steps!)
  let maxSlopeStep = 0;
  for (let i = 1; i < pts.length; i++) {
    const dSlope = Math.abs(pts[i].slope - pts[i - 1].slope);
    if (dSlope > maxSlopeStep) maxSlopeStep = dSlope;
  }
  assert.ok(
    maxSlopeStep <= 0.055,
    `Expected smooth subdivided slope increments <= 5.5%, got max jump ${(maxSlopeStep * 100).toFixed(2)}%`
  );

  // 2. Inspect the first major 0% -> 25% transition (end of Section 1 -> Section 2 Sprint)
  // Find the first transition where slope rises from 0 to 0.25
  const startIdx = pts.findIndex((p, i) => i > 0 && pts[i - 1].slope === 0 && p.slope > 0);
  assert.ok(startIdx > 0, 'Expected a 0% -> 25% grade transition on the Test Route');
  let endIdx = startIdx;
  while (endIdx < pts.length - 1 && pts[endIdx].slope < 0.249) {
    endIdx++;
  }
  const curveSpanM = Math.abs(pts[endIdx].z - pts[startIdx - 1].z);
  assert.ok(
    Math.abs(curveSpanM - TEST_ROUTE_GRADE_TRANSITION_SPAN_M) < 0.05,
    `Expected visual curve span ~${TEST_ROUTE_GRADE_TRANSITION_SPAN_M} m, got ${curveSpanM.toFixed(3)} m`
  );
  assert.ok(
    endIdx - (startIdx - 1) >= 6,
    `Expected finely subdivided curve stations (>= 6 segments), got ${endIdx - (startIdx - 1)}`
  );

  // Midpoint of the 0% -> 25% curve should sit cleanly around ~12.5% grade
  const midZ = 0.5 * (pts[startIdx - 1].z + pts[endIdx].z);
  const midQuery = track.queryRoad(0, midZ);
  assert.ok(
    Math.abs(midQuery.slope - 0.125) < 0.015,
    `Expected midpoint grade ~12.5%, got ${(midQuery.slope * 100).toFixed(2)}%`
  );

  // 3. Exact elevation conservation: final road elevation matches workoutProfile.totalElevationGainM within 0.05m
  const expectedClimb = track.workoutProfile!.totalElevationGainM;
  const actualClimb = pts[pts.length - 1].y - pts[0].y;
  assert.ok(
    Math.abs(actualClimb - expectedClimb) < 0.05,
    `Expected exact climb conservation (${expectedClimb.toFixed(2)} m), got ${actualClimb.toFixed(2)} m`
  );
});

test('all built-in workouts generate valid dynamic 3D Test Route tracks with exact climb conservation', () => {
  assert.ok(BUILTIN_WORKOUTS.length >= 6);
  for (const workout of BUILTIN_WORKOUTS) {
    const track = createTrackData('test', 24, undefined, {
      ftpWatts: 300,
      physicsConfig: DEFAULT_POWER_BALANCE_CONFIG,
      workout,
    });
    assert.equal(track.routeId, 'test');
    assert.equal(track.workoutProfile?.workoutId, workout.id);
    assert.equal(track.workoutProfile?.workoutName, workout.name);
    assert.ok(track.points.length > 20, `${workout.id} should produce dense track points`);
    const actualClimb = track.points[track.points.length - 1].y - track.points[0].y;
    const expectedClimb = track.workoutProfile!.totalElevationGainM;
    assert.ok(
      Math.abs(actualClimb - expectedClimb) < 0.1,
      `${workout.id}: climb mismatch actual=${actualClimb.toFixed(2)} expected=${expectedClimb.toFixed(2)}`
    );
  }
});

test('parseWorkoutFile parses .zwo XML files accurately and rejects invalid XML', () => {
  const sampleZwo = `
    <workout_file>
      <name>Alpine 40/20s</name>
      <description>Short crisp VO2 opener</description>
      <workout>
        <Warmup Duration="120" PowerLow="0.50" PowerHigh="0.75" />
        <IntervalsT Repeat="4" OnDuration="40" OffDuration="20" OnPower="1.20" OffPower="0.50" />
        <SteadyState Duration="60" Power="0.88" />
        <Cooldown Duration="120" PowerLow="0.65" PowerHigh="0.45" />
      </workout>
    </workout_file>
  `;
  const parsed = parseWorkoutFile('alpine_40_20.zwo', sampleZwo, 300);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.format, 'zwo');
  assert.equal(parsed.workout.name, 'Alpine 40/20s');
  assert.equal(parsed.workout.blocks.length, 4);

  const profile = buildWorkoutRouteProfile(300, DEFAULT_POWER_BALANCE_CONFIG, parsed.workout);
  // 120 + 4*(40+20) + 60 + 120 = 540s
  assert.equal(profile.totalDurationSec, 540);
  assert.ok(profile.totalElevationGainM > 20);

  const bad = parseWorkoutFile('broken.zwo', 'not xml at all', 300);
  assert.equal(bad.ok, false);
});

test('parseWorkoutFile parses .mrc (% FTP) and .erg (Watts -> % FTP) course data files', () => {
  const sampleMrc = `
[COURSE HEADER]
FILE NAME = Tempo_Steps.mrc
DESCRIPTION = Simple 3-step MRC test
MINUTES PERCENT
[END COURSE HEADER]
[COURSE DATA]
0.00 50
2.00 50
2.00 85
5.00 85
5.00 100
7.00 50
[END COURSE DATA]
  `;
  const mrcRes = parseWorkoutFile('Tempo_Steps.mrc', sampleMrc, 300);
  assert.equal(mrcRes.ok, true);
  if (!mrcRes.ok) return;
  assert.equal(mrcRes.format, 'mrc');
  assert.equal(mrcRes.workout.blocks.length, 3);
  assert.equal(mrcRes.workout.blocks[2].type, 'ramp');

  const sampleErg = `
[COURSE HEADER]
FILE NAME = Watt_Climb.erg
MINUTES WATTS
[END COURSE HEADER]
[COURSE DATA]
0.0 150
3.0 150
3.0 300
6.0 300
[END COURSE DATA]
  `;
  // At active FTP = 300W: 150W -> 50% FTP, 300W -> 100% FTP
  const ergRes = parseWorkoutFile('Watt_Climb.erg', sampleErg, 300);
  assert.equal(ergRes.ok, true);
  if (!ergRes.ok) return;
  assert.equal(ergRes.format, 'erg');
  assert.equal(ergRes.workout.blocks[0].startFtpPct, 50);
  assert.equal(ergRes.workout.blocks[1].startFtpPct, 100);
});

test('pluggable 2D horizontal path layout supports straight now and polyline curves without altering climb', () => {
  const straightMapper = createWorkoutHorizontalPathMapper({ kind: 'straight', startZ: 40 });
  assert.equal(straightMapper.isStrictlyStraight, true);
  const s0 = straightMapper.sampleAtHorizontalDist(100);
  assert.equal(s0.x, 0);
  assert.equal(s0.z, -60);

  // Simulate a future 45-degree turn polyline drawn map
  const turnLayout = {
    kind: 'polyline' as const,
    waypoints: [
      { x: 0, z: 40 },
      { x: 0, z: -200 },
      { x: 240, z: -440 },
    ],
    bankFactor: 1.5,
  };
  const shortWorkout = BUILTIN_WORKOUTS.find((w) => w.id === 'builtin-ftp-ramp-test')!;
  const curvedTrack = createTrackData('test', 24, undefined, {
    ftpWatts: 300,
    physicsConfig: DEFAULT_POWER_BALANCE_CONFIG,
    workout: shortWorkout,
    pathLayout: turnLayout,
  });
  const straightTrack = createTrackData('test', 24, undefined, {
    ftpWatts: 300,
    physicsConfig: DEFAULT_POWER_BALANCE_CONFIG,
    workout: shortWorkout,
  });

  // Curved layout actually turns into +X space while preserving exact climb elevation!
  const maxX = Math.max(...curvedTrack.points.map((p) => p.x));
  assert.ok(maxX > 100, `Expected polyline layout to turn into +X, got maxX=${maxX}`);
  const curvedClimb =
    curvedTrack.points[curvedTrack.points.length - 1].y - curvedTrack.points[0].y;
  const straightClimb =
    straightTrack.points[straightTrack.points.length - 1].y - straightTrack.points[0].y;
  assert.ok(
    Math.abs(curvedClimb - straightClimb) < 0.05,
    `Curved and straight climb should match: curved=${curvedClimb.toFixed(2)} straight=${straightClimb.toFixed(2)}`
  );
});

test('RideStatsAccumulator.setRouteContext preserves distance, climb, time, and power across mid-ride workout switches', () => {
  const stats = createRideStatsAccumulator('dales');
  stats.recordStep({
    dt: 0.1,
    speedMs: 10,
    distanceMeters: 1200,
    altitudeY: 45,
    powerWatts: 250,
    cadenceRpm: 90,
    passedCheckpoint: false,
    completedLap: false,
  });
  stats.recordStep({
    dt: 0.1,
    speedMs: 10,
    distanceMeters: 1201,
    altitudeY: 46.2,
    powerWatts: 250,
    cadenceRpm: 90,
    passedCheckpoint: false,
    completedLap: false,
  });

  const before = stats.getSnapshot();
  assert.ok(before.totalDistanceKm >= 1.2);
  assert.ok(Math.abs(before.elevationGainM - 1.2) < 0.05);

  // Switch mid-ride onto a newly built workout road starting at y = 2.0m
  stats.setRouteContext('test', true);
  stats.recordStep({
    dt: 0.1,
    speedMs: 10,
    distanceMeters: 1202,
    altitudeY: 2.0,
    powerWatts: 220,
    cadenceRpm: 88,
    passedCheckpoint: false,
    completedLap: false,
  });
  stats.recordStep({
    dt: 0.1,
    speedMs: 10,
    distanceMeters: 1203,
    altitudeY: 2.8,
    powerWatts: 220,
    cadenceRpm: 88,
    passedCheckpoint: false,
    completedLap: false,
  });

  const after = stats.getSnapshot();
  assert.equal(after.routeId, 'test');
  assert.ok(after.totalDistanceKm > before.totalDistanceKm);
  // Climb continues cleanly (+1.2m + +0.8m = +2.0m) with zero altitude teleport spike
  assert.ok(
    Math.abs(after.elevationGainM - 2.0) < 0.05,
    `Expected +2.0m preserved climb, got +${after.elevationGainM.toFixed(2)}m`
  );
  assert.ok(after.elapsedSeconds > before.elapsedSeconds);
});
