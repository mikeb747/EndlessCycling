import type { TrainerCommandState } from './VirtualDrivetrain';
import type { RiderProfileSettings } from './riderProfile';
import type { PowerBreakdown } from '../physics/powerBalance';
import type { ActiveWorkoutHudState } from './workoutRoute';

export type { RiderProfileSettings, PowerBreakdown, ActiveWorkoutHudState };

export type GamePhase = 'title' | 'playing' | 'paused';

export type WeatherMode = 'sunny' | 'clear' | 'cloudy' | 'rain' | 'fog' | 'storm';

export type CameraMode = 'cockpit' | 'knees' | 'hood' | 'chase' | 'showcase' | 'orbit';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type RouteId =
  | 'dales'
  | 'coastal'
  | 'highland'
  | 'highland_night'
  | 'autumn'
  | 'procedural'
  | 'downtown'
  | 'winter'
  | 'test';

export type RiderModelType = 'classic' | 'detailed';

export type BikeModelType = 'classic' | 'white';

export type EnvironmentAssetPackMode = 'auto' | 'procedural';

export interface AssetPackCoverageSummary {
  forestGltfCount: number;
  forestStatus: 'loading' | 'loaded' | 'fallback';
  downtownGltfCount: number;
  downtownStatus: 'loading' | 'loaded' | 'fallback';
}

export type RouteLoadStage = 'shared' | 'route-loading' | 'ready';

export interface RouteLoadState {
  routeId: RouteId;
  stage: RouteLoadStage;
  label: string;
}

export interface GraphicsConfig {
  quality: GraphicsQuality;
  label: string;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  maxPixelRatio: number;
  wallDetail: 'box' | 'sculpted';
  copingStonesPerSegment: number;
  foliageDetail: number;
  floraDensity: number;
  treeCastShadow: boolean;
  bushCastShadow: boolean;
  bumpScaleMultiplier: number;
  /** 0 = lightweight flat/basic (low), 1 = textured grass & leaf shading (medium), 2 = rich multi-scale grass & dappled translucent leaf shading (high) */
  foliageShadingLevel: 0 | 1 | 2;
  /** Number of low-detail dark-green distant hill trees (0 on low, >0 on medium & high) */
  distantHillTreeCount: number;
}

export interface AdvancedGraphicsSettings {
  /** Base Rider Field of View in degrees (50..105, default 70) */
  fov: number;
  /** Cyclist 3D character model ('classic' = original stylized rider, 'detailed' = sculpted anatomical pro rider) */
  riderModel: RiderModelType;
  /** Bicycle 3D model ('classic' = crimson aero road bike, 'white' = pearl white aero bike with rounded ergonomic saddle) */
  bikeModel: BikeModelType;
  /** Whether speed-driven radial motion blur post-processing is enabled */
  motionBlur: boolean;
  /** Speed-driven radial motion blur intensity percentage (0..100, default 65) */
  motionBlurIntensity: number;
  /** Dynamic HDR bloom post-processing intensity percentage (0..100, default 0 = Off) */
  bloomIntensity: number;
  /** Directional shadow edge softness percentage (0..100, default 60) */
  shadowSoftness: number;
  /** Whether procedural wind particles (leaves, twigs, debris, sun-motes) are enabled */
  particles: boolean;
  /** Whether the real-time FPS counter overlay is displayed (default true) */
  fpsOverlay: boolean;
  /** Whether to bypass browser VSync (requestAnimationFrame) during active riding to unlock >144 FPS */
  uncappedFps: boolean;
  /** Environment 3D asset pipeline ('auto' = KayKit/Downtown GLTF packs + stylized fallbacks, 'procedural' = classic procedural meshes) */
  assetPackMode: EnvironmentAssetPackMode;
}

export interface EnvironmentSettings {
  /** Hour of day in [0, 24) */
  timeOfDay: number;
  /** Whether time of day advances automatically */
  autoCycleTime: boolean;
  /** Current weather preset */
  weather: WeatherMode;
  /** Manual bike light override: null = auto based on lighting/weather */
  lightOverride: boolean | null;
}

export interface DrivingInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
}

export type RoadAgingVariant =
  | 'fresh'
  | 'weathered'
  | 'cracked'
  | 'mossy_verge'
  | 'faded_lane'
  | 'ancient_country';

export interface RoadAgingProfile {
  /** Dominant procedural aging variant for this stretch of road */
  variant: RoadAgingVariant;
  /** Branching & alligator asphalt crack intensity in [0, 1] */
  crackIntensity: number;
  /** Moss & lichen encroachment along outer tarmac edges in [0, 1] */
  edgeMoss: number;
  /** Center & edge lane marking paint fade/scuffing in [0, 1] (0 = crisp, 1 = heavily worn) */
  markingFade: number;
  /** Overall asphalt surface oxidation/patina age in [0, 1] (0 = fresh dark tarmac, 1 = sun-bleached weathered tarmac) */
  surfaceAge: number;
}

export interface RoadAgingSegment {
  index: number;
  startSample: number;
  endSample: number;
  startS: number;
  endS: number;
  variant: RoadAgingVariant;
  avgCrack: number;
  avgMoss: number;
  avgMarkingFade: number;
  avgSurfaceAge: number;
}

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  ty: number; // unit tangent y
  tz: number; // unit tangent z
  rx: number; // unit right vector x (perpendicular to tangent on XZ)
  rz: number; // unit right vector z
  s: number; // cumulative arc length (m)
  curvature: number; // signed horizontal curvature
  /** Signed road superelevation banking angle in radians (+ = banked for right turn, - = banked for left turn) */
  bankAngle: number;
  /** Longitudinal grade dy / ds_horiz (e.g. 0.25 = 25% climb) */
  slope: number;
  hasStoneWallLeft: boolean;
  hasStoneWallRight: boolean;
  hasFarmGateRight: boolean;
  zoneName: string;
  roadAging: RoadAgingProfile;
}

export interface CheckpointDef {
  index: number;
  sampleIndex: number;
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  name: string;
  signLabel: string;
}

export interface DistanceMarkerDef {
  index: number;
  sampleIndex: number;
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  /** Lateral side of the road: +1 = right verge, -1 = left verge */
  side: 1 | -1;
  /** Remaining distance along the track to the next major checkpoint (meters) */
  remainingMeters: number;
  /** Index of the upcoming checkpoint in track.checkpoints */
  checkpointIndex: number;
  /** Short uppercase checkpoint label (e.g. 'DALES') */
  checkpointLabel: string;
  /** Full scenic zone name of the upcoming checkpoint */
  checkpointName: string;
}

export interface RoadQueryResult {
  sampleIndex: number;
  s: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  /** Signed lateral offset along right vector (positive = right of centerline) */
  lateralOffset: number;
  distance: number;
  onRoad: boolean;
  /** Signed superelevation banking angle in radians at queried road section */
  bankAngle: number;
  /** Longitudinal grade dy / ds_horiz at queried road section */
  slope: number;
  hasStoneWallLeft: boolean;
  hasStoneWallRight: boolean;
  zoneName: string;
  roadAging: RoadAgingProfile;
}

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  /** Heading in radians (0 = +Z, Math.PI/2 = +X) */
  heading: number;
  /** Forward speed in m/s (negative = reverse) */
  speed: number;
  /** Lateral slip velocity in m/s */
  lateralSpeed: number;
  /** Current steered wheel angle in radians (+ = left) */
  steerAngle: number;
  /** Visual steering wheel rotation in radians */
  wheelTurn: number;
  /** Pitch angle from terrain slope + acceleration/braking */
  pitch: number;
  /** Body roll angle from cornering */
  roll: number;
  /** Normalized pedaling effort / cadence (0..1) */
  rpm: number;
  /** Real pedaling cadence in revolutions per minute (0..130 RPM) */
  cadenceRpm: number;
  /** Active virtual gear string '1'..'24' (default '12') */
  gear: string;
  /** Active virtual gear index 1..24 (default 12) */
  virtualGear: number;
  /** Active virtual gear mechanical ratio (0.75..5.49, neutral Gear 12 = 2.40) */
  gearRatio: number;
  /** Paired 52/36 x 11-36 drivetrain label e.g. '36×11' or '52×21' */
  drivetrainLabel: string;
  /** Instantaneous simulated or power-meter output in Watts */
  powerWatts: number;
  /** Instantaneous crank torque in N·m */
  crankTorqueNm: number;
  /** Latest FTMS 0x2AD9 trainer control payload generated this physics tick */
  trainerCommand: TrainerCommandState;
  /** Whether currently on tarmac */
  onRoad: boolean;
  /** Total distance traveled in meters */
  distanceMeters: number;
  /** Cumulative positive elevation gain in meters (from Martin et al. power-balance solver) */
  elevationGainMeters: number;
  /** Instantaneous resistive power breakdown (aero, rolling, gravity watts) */
  powerBreakdown: PowerBreakdown;
  /** Current lap number (1-indexed) */
  lap: number;
  /** Current lap elapsed seconds */
  lapTime: number;
  /** Best completed lap time in seconds (null if none yet) */
  bestLapTime: number | null;
  /** Index of next checkpoint to pass */
  nextCheckpointIndex: number;
  /** Current road arc length s */
  trackS: number;
  /** Current scenic zone name */
  zoneName: string;
  /** Brief checkpoint banner message */
  recentCheckpointName: string | null;
  recentCheckpointTimer: number;
  /** Normalized impact trauma for camera shake (0..1) */
  trauma: number;
}

export interface PelotonMiniDot {
  x: number;
  z: number;
  color: string;
}

export interface HudSnapshot {
  speedKmh: number;
  /** Current speed in miles per hour (from Martin et al. power-balance solver) */
  speedMph: number;
  gear: string;
  virtualGear: number;
  gearRatio: number;
  drivetrainLabel: string;
  frontChainring: 36 | 52;
  rearCog: number;
  powerWatts: number;
  /** Instantaneous resistive power breakdown (aeroWatts, rollingWatts, gravityWatts) */
  powerBreakdown: PowerBreakdown;
  /** Cumulative positive elevation gain in meters */
  elevationGainM: number;
  rpm: number;
  cadenceRpm: number;
  trainerCommand: TrainerCommandState;
  lap: number;
  lapTime: number;
  bestLapTime: number | null;
  distanceKm: number;
  onRoad: boolean;
  zoneName: string;
  recentCheckpointName: string | null;
  lightActive: boolean;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  nextCheckpointIndex: number;
  timeOfDay: number;
  /** Active slipstream drafting intensity in [0, 1] when tucking behind an AI cyclist */
  draftStrength: number;
  /** Name of the AI cyclist currently providing a slipstream (null when not drafting) */
  draftTargetName: string | null;
  /** Compact world positions of AI peloton riders for the minimap */
  pelotonDots: PelotonMiniDot[];
  /** Current road longitudinal grade percentage (e.g. 25.0 for a 25% climb) */
  gradePercent?: number;
  /** Current road superelevation banking angle in degrees */
  bankAngleDeg?: number;
  /** Active structured FTP workout state when riding the straight Test Route */
  workout?: ActiveWorkoutHudState | null;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface AtmosphereState {
  skyZenith: RgbColor;
  skyMid: RgbColor;
  skyHorizon: RgbColor;
  fogColor: RgbColor;
  fogDensity: number;
  sunDirection: { x: number; y: number; z: number };
  sunColor: RgbColor;
  sunIntensity: number;
  sunDiskOpacity: number;
  moonDirection: { x: number; y: number; z: number };
  moonIntensity: number;
  moonDiskOpacity: number;
  hemiSkyColor: RgbColor;
  hemiGroundColor: RgbColor;
  hemiIntensity: number;
  cloudColorTop: RgbColor;
  cloudColorBottom: RgbColor;
  cloudCoverage: number; // 0..1
  starOpacity: number; // 0..1
  rainIntensity: number; // 0..1
  windStrength: number; // 0..1
  roadWetness: number; // 0..1
  autoLight: boolean;
  daylightFactor: number; // 0 (night) .. 1 (midday)
  exposure: number;
}
