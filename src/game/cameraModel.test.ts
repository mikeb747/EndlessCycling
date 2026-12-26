import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOrbitPinchZoom,
  applyOrbitPointerDrag,
  applyOrbitWheelZoom,
  CAMERA_MODE_OPTIONS,
  CAMERA_SEQUENCE,
  computeChaseCameraPose,
  computeOrbitCameraPose,
  computeShowcaseCameraPose,
  createDefaultOrbitCameraState,
  createFreeCamStateFromPose,
  getCameraModeLabel,
  MAX_ORBIT_DISTANCE,
  MAX_ORBIT_PITCH,
  MIN_ORBIT_DISTANCE,
  MIN_ORBIT_PITCH,
  stepFreeCamState,
  stepOrbitCameraState,
} from './cameraModel';

test('camera sequence includes Rider, Knees, Shoulder, Chase, Showcase, and Free Orbit in order', () => {
  assert.deepEqual(CAMERA_SEQUENCE, ['cockpit', 'knees', 'hood', 'chase', 'showcase', 'orbit']);
  assert.equal(CAMERA_MODE_OPTIONS.length, 6);
  assert.equal(getCameraModeLabel('knees'), 'Knees');
  assert.equal(getCameraModeLabel('showcase'), 'Showcase');
  assert.equal(getCameraModeLabel('orbit'), 'Free Orbit');
});

test('computeShowcaseCameraPose orbits smoothly around cyclist at valid clearance height', () => {
  const p0 = computeShowcaseCameraPose(10, 2, -20, 0, 0);
  const p1 = computeShowcaseCameraPose(10, 2, -20, 0, 5);
  assert.ok(p0.posY > 3.5 && p0.posY < 5.0);
  assert.notEqual(p0.posX, p1.posX);
  assert.notEqual(p0.posZ, p1.posZ);
  // Look-at stays near cyclist height and smoothly frames road ahead when behind
  assert.ok(p0.lookY > 3.0 && p0.lookY < 4.0);
  assert.ok(p0.lookZ > -20, 'heading=0 (+Z) looks ahead down the road');
});

test('orbit pointer drag updates yaw freely and clamps pitch safely', () => {
  const init = createDefaultOrbitCameraState();
  const dragged = applyOrbitPointerDrag(init, 120, -40);
  assert.ok(dragged.targetYaw < init.targetYaw);
  assert.ok(dragged.targetPitch < init.targetPitch);

  const pitchedLow = applyOrbitPointerDrag(init, 0, -10000);
  assert.equal(pitchedLow.targetPitch, MIN_ORBIT_PITCH);

  const pitchedHigh = applyOrbitPointerDrag(init, 0, 10000);
  assert.equal(pitchedHigh.targetPitch, MAX_ORBIT_PITCH);
});

test('orbit wheel zoom and pinch zoom scale distance smoothly and respect bounds', () => {
  const init = createDefaultOrbitCameraState();
  const zoomedIn = applyOrbitWheelZoom(init, -300);
  const zoomedOut = applyOrbitWheelZoom(init, 300);
  assert.ok(zoomedIn.targetDistance < init.targetDistance);
  assert.ok(zoomedOut.targetDistance > init.targetDistance);

  let s = init;
  for (let i = 0; i < 40; i++) s = applyOrbitWheelZoom(s, -500);
  assert.equal(s.targetDistance, MIN_ORBIT_DISTANCE);

  for (let i = 0; i < 60; i++) s = applyOrbitWheelZoom(s, 500);
  assert.equal(s.targetDistance, MAX_ORBIT_DISTANCE);

  const pinched = applyOrbitPinchZoom(init, 1.5);
  assert.ok(pinched.targetDistance < init.targetDistance);
});

test('orbit camera damps toward targets and respects terrain floor clearance', () => {
  let state = createDefaultOrbitCameraState();
  state = applyOrbitPointerDrag(state, 200, 100);
  state = applyOrbitWheelZoom(state, -240);

  const stepped = stepOrbitCameraState(state, 0.05);
  assert.ok(stepped.yaw !== state.yaw);
  assert.ok(stepped.distance < state.distance);

  // Place camera over a steep hillside to verify ground clearance clamping
  const pose = computeOrbitCameraPose(0, 1, 0, 0, stepped, () => 6.0);
  assert.ok(pose.posY >= 6.35, 'camera must stay at least 0.35m above hillside ground');
  assert.equal(pose.lookX, 0);
  assert.equal(pose.lookZ, 0);
  assert.equal(pose.lookY, 2.05);
});

test('computeShowcaseCameraPose and computeChaseCameraPose stay strictly above steep hillsides', () => {
  const showcaseClamped = computeShowcaseCameraPose(0, 2, 0, Math.PI * 0.4, 3.2, () => 8.5);
  assert.ok(showcaseClamped.posY >= 9.15, 'Showcase camera must clear steep terrain by >= 0.65m');
  assert.ok(
    Number.isFinite(showcaseClamped.posX) &&
      Number.isFinite(showcaseClamped.posY) &&
      Number.isFinite(showcaseClamped.posZ)
  );

  const chaseDefault = computeChaseCameraPose(10, 4, -15, 0, 0, 0);
  assert.ok(chaseDefault.posZ < -15, 'Chase camera sits behind cyclist when heading=0 (+Z)');
  assert.ok(chaseDefault.lookZ > -15, 'Chase camera looks ahead down the road');

  const chaseClamped = computeChaseCameraPose(10, 4, -15, 0, 0, 0, () => 9.0);
  assert.ok(chaseClamped.posY >= 9.55, 'Chase camera must clear steep terrain crests by >= 0.55m');
});

test('stepFreeCamState clamps above ground in Free Cam (3) and allows unobstructed noclip flight when groundHeightAt is omitted (4)', () => {
  const start = createFreeCamStateFromPose(0, 2, 0, 0, 0, 1, 24);
  const descendMove = { forward: 0, right: 0, up: -1, boost: false };
  const clamped = stepFreeCamState(start, descendMove, 0.1, () => 5.0);
  assert.ok(clamped.y >= 5.55, 'Free Cam (3) clamps camera above terrain floor');

  const noclipped = stepFreeCamState(start, descendMove, 0.1, undefined);
  assert.ok(noclipped.y < 0, 'Noclip (4) flies freely through terrain without floor clamping');
});
