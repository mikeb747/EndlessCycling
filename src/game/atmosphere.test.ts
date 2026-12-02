import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { computeAtmosphere, formatTimeOfDay, getTimeLabel } from './atmosphere';
import {
  attachDistanceFogShader,
  computeDistanceFogParams,
  createDistanceFogUniforms,
} from './distanceFog';
import {
  CLOUD_MIN_ALTITUDE,
  CLOUD_ORBIT_MIN_RADIUS,
  computeSkyCloudLayerParams,
  computeVisibleCloudCount,
  generateCloudNoise3DData,
  getShootingStarHalfHourSlot,
  getVolumetricCloudQualityConfig,
  isShootingStarWindow,
} from './skyAndWeather';

test('day/night lighting transitions smoothly between midday, golden hour, and midnight', () => {
  const midday = computeAtmosphere(12.5, 'clear');
  const dusk = computeAtmosphere(17.5, 'clear');
  const midnight = computeAtmosphere(0.5, 'clear');

  assert.ok(midday.daylightFactor > 0.9, 'midday should have high daylight factor');
  assert.ok(midday.sunIntensity > 1.8, 'midday sun should be bright');
  assert.equal(midday.autoLight, false, 'bike light off in clear midday');
  assert.ok(midday.starOpacity < 0.05, 'stars invisible at midday');

  assert.ok(dusk.sunColor.r > dusk.sunColor.b + 0.25, 'golden hour sun should be warm amber');

  assert.ok(midnight.daylightFactor < 0.05, 'midnight should be dark');
  assert.equal(midnight.autoLight, true, 'bike light auto-enables at night');
  assert.ok(midnight.starOpacity > 0.7, 'stars visible on clear night');
  assert.ok(midnight.moonDiskOpacity > 0.7, 'moon visible on clear night');
});

test('morning adds a slight orange light cast and dusk adds a slight pink cast', () => {
  const morning = computeAtmosphere(6.8, 'clear');
  const midday = computeAtmosphere(12.5, 'clear');
  const dusk = computeAtmosphere(17.6, 'clear');

  // Morning slight orange cast: warm r > g > b sun & horizon warmer/more orange than midday
  assert.ok(morning.sunColor.r > morning.sunColor.g && morning.sunColor.g > morning.sunColor.b);
  assert.ok(
    morning.sunColor.r - morning.sunColor.b > midday.sunColor.r - midday.sunColor.b + 0.15,
    'morning sun should have a noticeable warm orange cast compared to midday'
  );
  assert.ok(morning.skyHorizon.r > morning.skyHorizon.b + 0.15);

  // Dusk slight pink cast: rose-pink horizon & hemisphere light where red and blue lift above green
  assert.ok(
    dusk.hemiSkyColor.r > dusk.hemiSkyColor.g && dusk.hemiSkyColor.b > dusk.hemiSkyColor.g,
    'dusk hemisphere light should carry a slight pink cast'
  );
  assert.ok(
    dusk.skyHorizon.r > dusk.skyHorizon.g && dusk.skyHorizon.b > dusk.skyHorizon.g,
    'dusk horizon should carry a slight pink cast'
  );
});

test('sunny weather produces a bluer sky and zero clouds; clear has 30% of cloudy clouds and less distant fog', () => {
  const sunny = computeAtmosphere(12.5, 'sunny');
  const clear = computeAtmosphere(12.5, 'clear');
  const cloudy = computeAtmosphere(12.5, 'cloudy');

  assert.equal(sunny.cloudCoverage, 0, 'sunny weather must have zero cloud coverage');
  assert.ok(
    Math.abs(clear.cloudCoverage / cloudy.cloudCoverage - 0.30) < 0.015,
    'clear cloudCoverage should be 30% of cloudy cloudCoverage'
  );
  assert.ok(
    sunny.skyZenith.b - sunny.skyZenith.r > clear.skyZenith.b - clear.skyZenith.r,
    'sunny sky zenith should be a deeper, richer blue than clear'
  );
  assert.ok(
    sunny.skyMid.b - sunny.skyMid.g > clear.skyMid.b - clear.skyMid.g,
    'sunny mid-sky should be bluer than clear'
  );

  const sunnyLayer = computeSkyCloudLayerParams('sunny', sunny.windStrength, sunny.cloudCoverage);
  const clearLayer = computeSkyCloudLayerParams('clear', clear.windStrength, clear.cloudCoverage);
  const cloudyLayer = computeSkyCloudLayerParams('cloudy', cloudy.windStrength, cloudy.cloudCoverage);
  assert.equal(sunnyLayer.layerOpacity, 0, 'sunny sky shader cloud strata must be completely hidden');
  assert.ok(
    Math.abs(clearLayer.layerOpacity / cloudyLayer.layerOpacity - 0.30) < 0.015,
    'clear sky cloud veil opacity should be 30% of cloudy'
  );

  // 3D cumulus cloud count scales proportionally (~30% of cloudy on clear, 0 on sunny) and stays far out
  const sunnyCount = computeVisibleCloudCount(sunny.cloudCoverage);
  const clearCount = computeVisibleCloudCount(clear.cloudCoverage);
  const cloudyCount = computeVisibleCloudCount(cloudy.cloudCoverage);
  assert.equal(sunnyCount, 0);
  assert.ok(clearCount > 0 && Math.abs(clearCount / cloudyCount - 0.30) < 0.05);
  assert.ok(CLOUD_ORBIT_MIN_RADIUS >= 500, '3D clouds must stay well away from the rider');
  assert.ok(CLOUD_MIN_ALTITUDE >= 120, '3D clouds must sit high above the distant hills');
});

test('distance fog shader params adapt density, horizon edge hide, and tint across weather & time of day', () => {
  const sunnyDay = computeDistanceFogParams(computeAtmosphere(12.5, 'sunny'), 'sunny', 12.5);
  const clearDay = computeDistanceFogParams(computeAtmosphere(12.5, 'clear'), 'clear', 12.5);
  const cloudyDay = computeDistanceFogParams(computeAtmosphere(12.5, 'cloudy'), 'cloudy', 12.5);
  const clearMorning = computeDistanceFogParams(computeAtmosphere(6.8, 'clear'), 'clear', 6.8);
  const clearDusk = computeDistanceFogParams(computeAtmosphere(17.6, 'clear'), 'clear', 17.6);
  const clearNight = computeDistanceFogParams(computeAtmosphere(0.5, 'clear'), 'clear', 0.5);
  const denseFog = computeDistanceFogParams(computeAtmosphere(12.5, 'fog'), 'fog', 12.5);
  const storm = computeDistanceFogParams(computeAtmosphere(12.5, 'storm'), 'storm', 12.5);

  assert.ok(sunnyDay.edgeStart > 0 && sunnyDay.edgeStart < sunnyDay.edgeEnd);
  assert.ok(
    sunnyDay.edgeStart >= 780 && sunnyDay.maxFogOpacity <= 0.4,
    'sunny fair weather keeps distant hills crisp and colorful instead of washing them out to white'
  );
  assert.ok(
    clearDay.density < 0.001 && clearDay.density < cloudyDay.density * 0.5,
    'clear weather should have noticeably lighter distant fog than cloudy'
  );
  assert.ok(denseFog.density > storm.density && storm.density > sunnyDay.density);
  assert.ok(denseFog.edgeEnd < storm.edgeEnd && storm.edgeEnd < sunnyDay.edgeEnd);
  assert.ok(clearNight.edgeEnd < sunnyDay.edgeEnd, 'night fog pulls terrain-edge hide closer');

  // Morning orange & dusk twilight scatter tints reflected cleanly in sun scatter
  assert.ok(clearMorning.sunScatterColor.r > clearMorning.sunScatterColor.b + 0.35);
  assert.ok(clearDusk.sunScatterColor.r > clearDusk.sunScatterColor.g);

  // Verify shader attachment chains safely without breaking existing onBeforeCompile hooks
  let priorHookCalled = false;
  const mat = new THREE.MeshStandardMaterial({ color: 0x448833 });
  mat.onBeforeCompile = () => {
    priorHookCalled = true;
  };
  const uniforms = createDistanceFogUniforms();
  attachDistanceFogShader(mat, uniforms);
  const mockShader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: '#include <fog_pars_vertex>\n#include <fog_vertex>',
    fragmentShader: '#include <fog_pars_fragment>\n#include <fog_fragment>',
  };
  mat.onBeforeCompile(mockShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.equal(priorHookCalled, true, 'distance fog hook must preserve prior onBeforeCompile hooks');
  assert.ok(mockShader.fragmentShader.includes('uAtmoFogHorizonColor'));
  assert.ok(mockShader.vertexShader.includes('vAtmoDist'));
  mat.dispose();
});

test('weather controls affect fog density, rain, road wetness, wind, and headlights', () => {
  const clear = computeAtmosphere(12.0, 'clear');
  const fog = computeAtmosphere(12.0, 'fog');
  const rain = computeAtmosphere(12.0, 'rain');
  const storm = computeAtmosphere(12.0, 'storm');
  const stormFlash = computeAtmosphere(12.0, 'storm', 1.0);

  assert.ok(fog.fogDensity > clear.fogDensity * 5, 'fog weather should substantially increase fog density');
  assert.equal(fog.autoLight, true);

  assert.ok(rain.rainIntensity > 0.5);
  assert.ok(rain.roadWetness > 0.7);
  assert.ok(rain.windStrength > clear.windStrength);

  assert.equal(storm.rainIntensity, 1.0);
  assert.ok(storm.windStrength > rain.windStrength);
  assert.ok(stormFlash.sunIntensity > storm.sunIntensity + 1.5, 'lightning should boost illumination');
});

test('time formatting and labels handle wraparound cleanly', () => {
  assert.equal(formatTimeOfDay(12.5), '12:30');
  assert.equal(formatTimeOfDay(0), '00:00');
  assert.equal(formatTimeOfDay(25.25), '01:15');
  assert.equal(getTimeLabel(6.5), 'Dawn');
  assert.equal(getTimeLabel(13), 'Day');
  assert.equal(getTimeLabel(18), 'Dusk');
  assert.equal(getTimeLabel(23), 'Night');
});

test('shooting star schedule activates every 30 minutes strictly between 20:00 and 03:00', () => {
  assert.equal(isShootingStarWindow(19.99), false);
  assert.equal(isShootingStarWindow(20.0), true);
  assert.equal(isShootingStarWindow(23.5), true);
  assert.equal(isShootingStarWindow(0.0), true);
  assert.equal(isShootingStarWindow(3.0), true);
  assert.equal(isShootingStarWindow(3.05), false);
  assert.equal(isShootingStarWindow(12.0), false);

  assert.equal(getShootingStarHalfHourSlot(19.5), null);
  assert.equal(getShootingStarHalfHourSlot(3.5), null);
  assert.equal(getShootingStarHalfHourSlot(20.0), 40);
  assert.equal(getShootingStarHalfHourSlot(20.49), 40);
  assert.equal(getShootingStarHalfHourSlot(20.5), 41);
  assert.equal(getShootingStarHalfHourSlot(23.5), 47);
  assert.equal(getShootingStarHalfHourSlot(0.0), 0);
  assert.equal(getShootingStarHalfHourSlot(2.5), 5);
  assert.equal(getShootingStarHalfHourSlot(3.0), 6);
});

test('pre-baked 3D cloud noise LUT is deterministic, well-ranged, and quality presets scale step counts', () => {
  const size = 32;
  const volA = generateCloudNoise3DData(size);
  const volB = generateCloudNoise3DData(size);

  assert.equal(volA.length, size * size * size * 4);
  assert.deepEqual(volA, volB, '3D cloud noise LUT generation must be deterministic');

  let sumR = 0;
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  for (let i = 0; i < volA.length; i += 4) {
    const r = volA[i];
    const g = volA[i + 1];
    sumR += r;
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (g < minG) minG = g;
    if (g > maxG) maxG = g;
  }
  const meanR = sumR / (size * size * size) / 255;
  assert.ok(meanR > 0.40 && meanR < 0.56, `expected balanced base FBM mean, got ${meanR}`);
  assert.ok(maxR - minR > 120, 'base FBM channel must span rich cumulus contrast');
  assert.ok(maxG - minG > 120, 'detail billow channel must span crisp erosion contrast');

  const low = getVolumetricCloudQualityConfig('low');
  const med = getVolumetricCloudQualityConfig('medium');
  const high = getVolumetricCloudQualityConfig('high');
  assert.ok(low.marchSteps < med.marchSteps && med.marchSteps < high.marchSteps);
  assert.ok(low.lightSteps <= med.lightSteps && med.lightSteps <= high.lightSteps);
});


