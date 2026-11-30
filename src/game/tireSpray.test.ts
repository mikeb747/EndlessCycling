import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { computeAtmosphere } from './atmosphere';
import {
  computeVolumetricCloudUniforms,
  createSkyAndWeatherSystem,
} from './skyAndWeather';
import {
  computeTireSprayProfile,
  createTireSpraySystem,
} from './tireSpray';

test('tire spray selects water, dirt, mud, or none based on road surface and weather', () => {
  const rainAtmo = computeAtmosphere(13.0, 'rain');
  const stormAtmo = computeAtmosphere(13.0, 'storm');
  const fogAtmo = computeAtmosphere(13.0, 'fog');
  const sunnyAtmo = computeAtmosphere(13.0, 'sunny');

  // Standstill emits nothing
  const stopped = computeTireSprayProfile({
    speedMs: 0.2,
    weather: 'storm',
    roadWetness: stormAtmo.roadWetness,
    rainIntensity: stormAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 0,
  });
  assert.equal(stopped.mode, 'none');
  assert.equal(stopped.intensity, 0);

  // Dry clean tarmac emits no water/dirt spray
  const dryRoad = computeTireSprayProfile({
    speedMs: 12,
    weather: 'sunny',
    roadWetness: sunnyAtmo.roadWetness,
    rainIntensity: sunnyAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 1.0,
  });
  assert.equal(dryRoad.mode, 'none');

  // Dry dirt shoulder & dry off-road produce dirt/dust spray
  const dryShoulder = computeTireSprayProfile({
    speedMs: 11,
    weather: 'sunny',
    roadWetness: sunnyAtmo.roadWetness,
    rainIntensity: sunnyAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 3.9,
  });
  assert.equal(dryShoulder.mode, 'dirt');
  assert.ok(dryShoulder.intensity > 0.45);
  assert.ok(dryShoulder.mistRate > 15);
  assert.equal(dryShoulder.wetSheen, 0);

  // Wet tarmac produces sparkling water spray scaling storm > rain > fog
  const fogRoad = computeTireSprayProfile({
    speedMs: 11,
    weather: 'fog',
    roadWetness: fogAtmo.roadWetness,
    rainIntensity: fogAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 0.5,
  });
  const rainRoad = computeTireSprayProfile({
    speedMs: 11,
    weather: 'rain',
    roadWetness: rainAtmo.roadWetness,
    rainIntensity: rainAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 0.5,
  });
  const stormRoad = computeTireSprayProfile({
    speedMs: 11,
    weather: 'storm',
    roadWetness: stormAtmo.roadWetness,
    rainIntensity: stormAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 0.5,
  });
  assert.equal(fogRoad.mode, 'water');
  assert.equal(rainRoad.mode, 'water');
  assert.equal(stormRoad.mode, 'water');
  assert.ok(stormRoad.intensity > rainRoad.intensity && rainRoad.intensity > fogRoad.intensity);
  assert.ok(stormRoad.dropletRate > rainRoad.dropletRate && rainRoad.dropletRate > fogRoad.dropletRate);
  assert.equal(rainRoad.wetSheen, 1.0);

  // Wet off-road / wet dirt shoulder produces mud spray
  const wetOffRoad = computeTireSprayProfile({
    speedMs: 11,
    weather: 'rain',
    roadWetness: rainAtmo.roadWetness,
    rainIntensity: rainAtmo.rainIntensity,
    onRoad: false,
    distanceFromRoadCenter: 5.5,
  });
  assert.equal(wetOffRoad.mode, 'mud');
  assert.ok(wetOffRoad.intensity > 0.5);
  assert.ok(wetOffRoad.dropletColor.r > wetOffRoad.dropletColor.b);
});

test('tire spray scales monotonically with vehicle speed and updates/resets/disposes cleanly', () => {
  const rainAtmo = computeAtmosphere(14.0, 'rain');
  const slow = computeTireSprayProfile({
    speedMs: 3.5,
    weather: 'rain',
    roadWetness: rainAtmo.roadWetness,
    rainIntensity: rainAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 0,
  });
  const cruise = computeTireSprayProfile({
    speedMs: 9.0,
    weather: 'rain',
    roadWetness: rainAtmo.roadWetness,
    rainIntensity: rainAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 0,
  });
  const sprint = computeTireSprayProfile({
    speedMs: 16.0,
    weather: 'rain',
    roadWetness: rainAtmo.roadWetness,
    rainIntensity: rainAtmo.rainIntensity,
    onRoad: true,
    distanceFromRoadCenter: 0,
  });

  assert.ok(slow.intensity > 0 && slow.intensity < cruise.intensity && cruise.intensity < sprint.intensity);
  assert.ok(slow.dropletRate < cruise.dropletRate && cruise.dropletRate < sprint.dropletRate);
  assert.ok(slow.launchSpeed < cruise.launchSpeed && cruise.launchSpeed < sprint.launchSpeed);

  // Runtime lifecycle smoke test (spawn, step, disable, re-enable, reset, dispose)
  const sys = createTireSpraySystem();
  const camQuat = new THREE.Quaternion();
  for (let i = 0; i < 20; i++) {
    sys.update({
      dt: 0.033,
      vehicleX: 0,
      vehicleY: 0,
      vehicleZ: i * 0.4,
      heading: 0,
      speedMs: 12,
      steerAngle: 0.1,
      onRoad: true,
      distanceFromRoadCenter: 0.2,
      weather: 'rain',
      atmo: rainAtmo,
      cameraQuaternion: camQuat,
      active: true,
    });
  }
  assert.equal(sys.group.visible, true);

  sys.setEnabled(false);
  assert.equal(sys.group.visible, false);
  sys.setEnabled(true);
  sys.reset();
  sys.dispose();
});

test('volumetric sky cloud shader uniforms shift meaningfully across weather and time of day', () => {
  const sunny = computeVolumetricCloudUniforms('sunny', 12.5, computeAtmosphere(12.5, 'sunny'));
  const clearDay = computeVolumetricCloudUniforms('clear', 12.5, computeAtmosphere(12.5, 'clear'));
  const clearDawn = computeVolumetricCloudUniforms('clear', 6.6, computeAtmosphere(6.6, 'clear'));
  const clearDusk = computeVolumetricCloudUniforms('clear', 17.75, computeAtmosphere(17.75, 'clear'));
  const clearNight = computeVolumetricCloudUniforms('clear', 0.5, computeAtmosphere(0.5, 'clear'));
  const cloudy = computeVolumetricCloudUniforms('cloudy', 12.5, computeAtmosphere(12.5, 'cloudy'));
  const fog = computeVolumetricCloudUniforms('fog', 12.5, computeAtmosphere(12.5, 'fog'));
  const rain = computeVolumetricCloudUniforms('rain', 12.5, computeAtmosphere(12.5, 'rain'));
  const storm = computeVolumetricCloudUniforms('storm', 12.5, computeAtmosphere(12.5, 'storm', 0.9), 0.9);

  // Sunny stays completely cloudless
  assert.equal(sunny.coverage, 0);
  assert.equal(sunny.density, 0);

  // Coverage & vertical thickness scale across weather presets
  assert.ok(clearDay.coverage > 0 && clearDay.coverage < cloudy.coverage);
  assert.ok(cloudy.coverage < rain.coverage && rain.coverage < storm.coverage);
  assert.ok(fog.altitudeBase < clearDay.altitudeBase, 'fog cloud deck sits lower than fair-weather cumulus');
  assert.ok(
    storm.altitudeTop - storm.altitudeBase > clearDay.altitudeTop - clearDay.altitudeBase,
    'storm cumulonimbus clouds are vertically thicker than clear cumulus'
  );
  assert.ok(storm.turbulence > rain.turbulence && rain.turbulence > clearDay.turbulence);
  assert.ok(storm.lightningGlow > 0.8, 'lightning flash drives internal volumetric cloud glow');

  // Time-of-day lighting shifts: dawn amber vs dusk rose vs neutral midday/night
  assert.ok(clearDawn.twilightWarmth > 0.7 && clearDusk.twilightWarmth > 0.7);
  assert.ok(clearDay.twilightWarmth < 0.05 && clearNight.twilightWarmth < 0.05);
  assert.ok(
    clearDawn.twilightTint.g > clearDawn.twilightTint.b + 0.15,
    'dawn cloud underlighting has warm amber/gold tint'
  );
  assert.ok(
    clearDusk.twilightTint.b > clearDawn.twilightTint.b + 0.15,
    'dusk cloud underlighting shifts toward rose-pink'
  );

  // Sky system update smoke test with lightning flash parameter
  const skySys = createSkyAndWeatherSystem();
  skySys.update(
    0.016,
    1.5,
    computeAtmosphere(17.75, 'storm', 0.75),
    new THREE.Vector3(0, 0, 0),
    10,
    'storm',
    17.75,
    new THREE.Vector3(0, 0, -1),
    0.75
  );
  skySys.dispose();
});
