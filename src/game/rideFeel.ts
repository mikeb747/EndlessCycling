import type { CameraMode, WeatherMode } from './types';

export interface BikeSwayAndShakeInput {
  /** Forward bike speed in m/s */
  speedMs: number;
  /** Current pedal crank angle in radians */
  crankAngle: number;
  /** Whether the rider is actively pedaling */
  isPedaling: boolean;
  /** Live pedaling cadence in RPM */
  cadenceRpm: number;
  /** Whether the bike is on paved tarmac */
  onRoad: boolean;
  /** Collision / bump trauma in [0, 1] */
  trauma: number;
  /** Elapsed simulation time in seconds */
  elapsed: number;
  /** Active camera preset */
  cameraMode: CameraMode;
}

export interface BikeSwayAndShakeResult {
  /** Left-right top-of-frame lean angle in radians (pivoted about tire contact line y = 0) */
  frameSwayRoll: number;
  /** Lateral camera vibration & cadence sway offset (meters) */
  camShakeX: number;
  /** Vertical camera vibration & tarmac chatter offset (meters) */
  camShakeY: number;
  /** Subtle camera roll shake / cadence coupling (radians) */
  camShakeRoll: number;
  /** Normalized speed intensity factor in [0, 1] */
  speedIntensity: number;
}

export interface ProceduralWindState {
  /** Overall shader flora sway intensity scaled by weather (0.14..1.45) */
  swayIntensity: number;
  /** Time-varying gust surge multiplier (0.35..1.65) */
  gustFactor: number;
  /** Travelling wind wave speed across meadows & trees */
  gustSpeed: number;
  /** Unit horizontal wind direction X */
  dirX: number;
  /** Unit horizontal wind direction Z */
  dirZ: number;
  /** Fraction of airborne leaf particles active [0, 1] */
  leafDensity: number;
  /** Fraction of airborne twigs & debris particles active [0, 1] */
  debrisDensity: number;
  /** Fraction of warm golden sun-motes active on hot sunny days [0, 1] */
  hotSunMotes: number;
  /** Horizontal airborne particle drift speed (m/s) */
  particleSpeed: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure deterministic model for speed-scaled pedaling frame sway and camera velocity shake.
 * - As the rider pedals, the top of the bike frame rocks smoothly left and right in sync
 *   with each pedal downstroke (sin(crankAngle)), growing more pronounced as speed & effort rise.
 * - Camera shake intensifies progressively with speed (tarmac micro-buzz + aerodynamic buffeting +
 *   cadence pulse + off-road rumble + collision trauma), tuned per camera mode for crisp velocity feel.
 */
export function computeBikeSwayAndCameraShake(
  input: BikeSwayAndShakeInput
): BikeSwayAndShakeResult {
  const absSpeed = Math.abs(input.speedMs);
  const speedFrac = clamp(absSpeed / 19.5, 0, 1.15);
  const speedIntensity = clamp(Math.pow(Math.min(1, speedFrac), 1.55), 0, 1);

  // 1. Bike Frame Pedal Sway (rocks top of frame left/right around tire contact line y=0)
  // Left pedal downstroke gently leans the top of the frame slightly opposite, alternating every half-turn.
  const cadenceFactor = clamp(input.cadenceRpm / 95, 0, 1.15);
  const pedalEffort = input.isPedaling
    ? (0.28 + 0.72 * Math.min(1, speedFrac)) * Math.max(0.35, cadenceFactor)
    : 0;

  // Base rhythmic left-right pedal rocking + tiny secondary sprint harmonic
  const pedalWave =
    Math.sin(input.crankAngle) + 0.16 * Math.sin(input.crankAngle * 2.0 + 0.45);
  const pedalFrameSway = pedalWave * (0.014 + 0.044 * speedIntensity) * pedalEffort;

  // Subtle high-speed aero/balance weave even when tucking & coasting fast
  const coastMicroSway =
    !input.isPedaling && absSpeed > 3.5
      ? Math.sin(input.elapsed * 2.6) * 0.006 * speedIntensity
      : 0;

  const frameSwayRoll = clamp(pedalFrameSway + coastMicroSway, -0.075, 0.075);

  // 2. Speed-Scaled Camera Shake (road chatter + aero buffeting + cadence pulse + trauma + off-road)
  const isCinematicOrOrbit = input.cameraMode === 'showcase' || input.cameraMode === 'orbit';
  const isCockpitLike = input.cameraMode === 'cockpit' || input.cameraMode === 'knees';
  const modeScale = isCinematicOrOrbit
    ? 0
    : isCockpitLike
      ? 1.0
      : input.cameraMode === 'hood'
        ? 0.68
        : 0.36;

  // Multi-frequency tarmac micro-vibration that ramps cleanly with speed^1.55
  const t = input.elapsed;
  const speedBuzzAmp = speedIntensity * (0.0042 + 0.0125 * speedIntensity) * modeScale;
  const speedBuzzX =
    (Math.sin(t * 23.7) * 0.58 + Math.sin(t * 41.3 + 1.4) * 0.42) * speedBuzzAmp;
  const speedBuzzY =
    (Math.cos(t * 29.1 + 0.7) * 0.62 + Math.sin(t * 53.6 + 2.1) * 0.38) * speedBuzzAmp * 1.18;

  // Subtle rhythmic cadence head-bob when pedaling hard
  const cadenceBobAmp = (0.002 + 0.0075 * speedIntensity) * pedalEffort * modeScale;
  const cadenceBobX = Math.sin(input.crankAngle) * cadenceBobAmp * 0.85;
  const cadenceBobY = -Math.abs(Math.cos(input.crankAngle)) * cadenceBobAmp * 0.65;

  // Off-road grass/gravel rumble + wall impact trauma
  const traumaAmt = clamp(input.trauma, 0, 1);
  const traumaSq = traumaAmt * traumaAmt;
  const offRoadAmp = !input.onRoad && absSpeed > 1.4 ? (0.011 + 0.016 * speedIntensity) * modeScale : 0;

  const traumaX = isCinematicOrOrbit ? 0 : Math.sin(t * 43.0) * traumaSq * 0.072;
  const traumaY = isCinematicOrOrbit ? 0 : Math.cos(t * 51.0) * traumaSq * 0.054;
  const rumbleX = Math.sin(t * 31.0) * offRoadAmp;
  const rumbleY = Math.cos(t * 37.0) * offRoadAmp * 1.1;

  const camShakeX = speedBuzzX + cadenceBobX + traumaX + rumbleX;
  const camShakeY = speedBuzzY + cadenceBobY + traumaY + rumbleY;

  // Subtle camera roll coupling: slight fraction of bike sway + high-speed vibration roll
  const rollBuzz = Math.sin(t * 19.4 + 0.8) * speedIntensity * 0.0065 * modeScale;
  const swayRollCoupling = isCinematicOrOrbit
    ? 0
    : frameSwayRoll *
      (isCockpitLike ? 0.38 : input.cameraMode === 'hood' ? 0.16 : 0.05);
  const camShakeRoll = isCinematicOrOrbit
    ? 0
    : clamp(swayRollCoupling + rollBuzz + Math.sin(t * 39) * traumaSq * 0.025, -0.055, 0.055);

  return {
    frameSwayRoll,
    camShakeX,
    camShakeY,
    camShakeRoll,
    speedIntensity,
  };
}

interface WeatherWindSpec {
  baseSway: number;
  gustRate: number;
  gustDepth: number;
  gustSpeed: number;
  leafDensity: number;
  debrisDensity: number;
  particleSpeed: number;
}

const WEATHER_WIND_SPECS: Record<WeatherMode, WeatherWindSpec> = {
  fog: {
    baseSway: 0.16,
    gustRate: 0.12,
    gustDepth: 0.18,
    gustSpeed: 0.55,
    leafDensity: 0.08,
    debrisDensity: 0.0,
    particleSpeed: 1.4,
  },
  sunny: {
    baseSway: 0.22,
    gustRate: 0.16,
    gustDepth: 0.24,
    gustSpeed: 0.72,
    leafDensity: 0.14,
    debrisDensity: 0.0,
    particleSpeed: 2.1,
  },
  clear: {
    baseSway: 0.34,
    gustRate: 0.22,
    gustDepth: 0.30,
    gustSpeed: 0.95,
    leafDensity: 0.26,
    debrisDensity: 0.06,
    particleSpeed: 3.1,
  },
  cloudy: {
    baseSway: 0.58,
    gustRate: 0.30,
    gustDepth: 0.42,
    gustSpeed: 1.38,
    leafDensity: 0.54,
    debrisDensity: 0.34,
    particleSpeed: 5.4,
  },
  rain: {
    baseSway: 0.86,
    gustRate: 0.40,
    gustDepth: 0.50,
    gustSpeed: 1.85,
    leafDensity: 0.78,
    debrisDensity: 0.68,
    particleSpeed: 8.2,
  },
  storm: {
    baseSway: 1.28,
    gustRate: 0.56,
    gustDepth: 0.62,
    gustSpeed: 2.55,
    leafDensity: 1.0,
    debrisDensity: 1.0,
    particleSpeed: 12.8,
  },
};

/**
 * Pure procedural wind field model driving tree/flora vertex sway and airborne wind particles.
 * Scales sway intensity, gust frequency, travelling wave speed, and leaf/twig debris density
 * smoothly according to the active weather condition.
 */
export function computeProceduralWindState(
  weather: WeatherMode,
  windStrength: number,
  elapsed: number,
  daylightFactor = 1
): ProceduralWindState {
  const spec = WEATHER_WIND_SPECS[weather] ?? WEATHER_WIND_SPECS.clear;
  const clampedWind = clamp(windStrength, 0, 1);

  // Slowly meandering prevailing valley breeze direction (broadly SW -> NE across the Dales)
  const dirAngle = 0.52 + Math.sin(elapsed * 0.075) * 0.32 + Math.cos(elapsed * 0.043) * 0.14;
  const dirX = Math.cos(dirAngle);
  const dirZ = Math.sin(dirAngle);

  // Multi-harmonic travelling gust envelope centered around 1.0
  const w = elapsed * spec.gustRate * Math.PI * 2;
  const wave = (Math.sin(w) + 0.52 * Math.sin(w * 1.67 + 1.1) + 0.24 * Math.sin(w * 2.91 - 0.7)) / 1.76;
  const gustFactor = clamp(1.0 + wave * spec.gustDepth, 0.35, 1.65);

  const swayIntensity = clamp(
    spec.baseSway * 0.72 + clampedWind * 0.42,
    0.12,
    1.45
  );

  // Warm shimmering golden summer pollen / sun-motes float lazily on hot sunny days
  const hotSunMotes =
    weather === 'sunny' ? clamp((daylightFactor - 0.35) / 0.5, 0, 1) : 0;

  return {
    swayIntensity,
    gustFactor,
    gustSpeed: spec.gustSpeed,
    dirX,
    dirZ,
    leafDensity: spec.leafDensity,
    debrisDensity: spec.debrisDensity,
    hotSunMotes,
    particleSpeed: spec.particleSpeed * (0.78 + 0.28 * gustFactor),
  };
}
