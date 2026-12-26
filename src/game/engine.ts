import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { SpatialListenerPose } from './ambientAudioModel';
import { createAmbientLifeSystem } from './ambientLife';
import { computeAtmosphere } from './atmosphere';
import { createGameAudioEngine } from './audio';
import {
  applyFreeCamPointerDrag,
  applyFreeCamWheelSpeed,
  applyOrbitPinchZoom,
  applyOrbitPointerDrag,
  applyOrbitWheelZoom,
  computeChaseCameraPose,
  computeFreeCamPose,
  computeOrbitCameraPose,
  computeShowcaseCameraPose,
  createDefaultOrbitCameraState,
  createFreeCamStateFromPose,
  stepFreeCamState,
  stepOrbitCameraState,
  type FreeCamMoveInput,
  type FreeCamState,
  type OrbitCameraState,
} from './cameraModel';
import { createVehicleCockpitRig } from './cockpit';
import {
  applyDistanceFogToObject,
  computeDistanceFogParams,
  createDistanceFogUniforms,
  syncDistanceFogUniforms,
} from './distanceFog';
import { getCachedAssetPack, loadAssetPack } from './assetPacks';
import {
  createCoastalLandmarksSystem,
  type CoastalLandmarksSystem,
} from './coastalLandmarks';
import { createDowntownCitySystem, type DowntownCitySystem } from './downtownCity';
import { createWorldFloraSystem, TARMAC_DECAL_ROAD_CLEARANCE } from './flora';
import { createKayKitForestLayer, type KayKitForestLayer } from './kaykitForestLayer';
import {
  createWinterLandmarksSystem,
  type WinterLandmarksSystem,
} from './winterLandmarks';
import {
  buildExportFilename,
  buildSanitizedExportRoot,
  exportObjectToGlbBytes,
  triggerGlbDownload,
  type ExportTargetId,
} from './exporter';
import { computeCameraTargetFov, getGraphicsConfig, normalizeAdvancedGraphics } from './graphics';
import { createMotionBlurPostProcessor } from './motionBlur';
import { storybookCanvasFilter } from './storybookStyle';
import {
  applyPainterlyToObject,
  createPainterlyUniforms,
  syncPainterlyUniforms,
} from './artTechniques';
import {
  buildPelotonMiniDots,
  computeDraftingState,
  createInitialPeloton,
  resolvePelotonPlayerSeparation,
  stepPeloton,
  type DraftingState,
  type PelotonRiderState,
} from './peloton';
import { createPelotonMeshSystem } from './pelotonMesh';
import {
  buildFlickerAuditReport,
  computeFeatureCostRanking,
  createDefaultPerfToggles,
  PERF_FEATURES,
  PerfRollingTracker,
  type PerfFeatureCostResult,
  type PerfFeatureKey,
  type PerfFeatureToggles,
  type PerfRawFeatureSample,
  type PerfSnapshot,
} from './perfProfiler';
import { computeTitleAutopilotInput, createInitialVehicleState, stepVehicle } from './physics';
import { computeBikeSwayAndCameraShake } from './rideFeel';
import {
  normalizeRiderProfile,
  riderProfileToPowerBalanceConfig,
} from './riderProfile';
import { createRideStatsAccumulator, type RideStatsSnapshot } from './rideStats';
import { CAT_EYE_HALO_PAD_Y, VERGE_BLEND_ROAD_CLEARANCE } from './roadDetails';
import {
  computeShadowSoftnessParams,
  computeSnappedShadowRig,
  getShadowFrustumSpan,
  type SnappedShadowRig,
} from './shadowUtils';
import { SHOULDER_DEBRIS_ROAD_CLEARANCE } from './shoulderDebris';
import { createSkyAndWeatherSystem } from './skyAndWeather';
import { createSunFlareSystem } from './sunFlare';
import { syncFrozenLodCameraUniforms } from './textureLod';
import { createProceduralTextures } from './textures';
import { createTireSpraySystem } from './tireSpray';
import {
  computeRoadSurfaceLift,
  isPointInRiderForwardFov,
  PROCEDURAL_FORWARD_FOV_DEG,
  ROAD_SURFACE_OFFSET,
  type TrackData,
} from './track';
import {
  applyTrainerDifficultyToGrade,
  DEFAULT_VIRTUAL_GEAR,
  getVirtualGearInfo,
  VirtualDrivetrain,
  type TrainerCommandState,
  type VirtualGearInfo,
} from './VirtualDrivetrain';
import { getSteadyStateSpeedMs, MS_TO_MPH } from '../physics/powerBalance';
import { evaluateWorkoutAtTime, type ActiveWorkoutHudState } from './workoutRoute';
import type {
  AdvancedGraphicsSettings,
  CameraMode,
  DrivingInput,
  EnvironmentSettings,
  GamePhase,
  GraphicsConfig,
  GraphicsQuality,
  HudSnapshot,
  RiderProfileSettings,
  RouteLoadState,
  VehicleState,
} from './types';

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onTimeAutoAdvance?: (hour: number) => void;
  onFpsUpdate?: (fps: number) => void;
  onPerfUpdate?: (snapshot: PerfSnapshot) => void;
  onRouteLoadStateChange?: (state: RouteLoadState) => void;
  onTrainerCommand?: (command: TrainerCommandState) => void;
}

export interface SetTrackOptions {
  /** Preserve cumulative ride distance, elevation gain, elapsed time, power/cadence & calorie stats */
  preserveRideStats?: boolean;
  /** Carry over the rider's current forward speed onto the newly generated road */
  preserveSpeed?: boolean;
}

export interface DrivingGameEngine {
  setPhase: (phase: GamePhase) => void;
  setEnvironment: (env: EnvironmentSettings) => void;
  setTrack: (nextTrack: TrackData, options?: SetTrackOptions) => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  setAdvancedGraphics: (settings: AdvancedGraphicsSettings) => void;
  setRiderProfile: (profile: RiderProfileSettings) => void;
  setCameraMode: (mode: CameraMode) => void;
  setFreeCamEnabled: (enabled: boolean) => void;
  isFreeCamEnabled: () => boolean;
  setNoclipEnabled: (enabled: boolean) => void;
  isNoclipEnabled: () => boolean;
  getFreeCamSpeed: () => number;
  getRideStats: () => RideStatsSnapshot;
  resetRideStats: () => void;
  setMuted: (muted: boolean) => void;
  shiftGearUp: () => VirtualGearInfo;
  shiftGearDown: () => VirtualGearInfo;
  setVirtualGear: (gear: number) => VirtualGearInfo;
  getGearInfo: () => VirtualGearInfo;
  getTrainerCommandState: () => TrainerCommandState;
  setPowerMeterInput: (watts: number | null, cadenceRpm?: number | null) => void;
  skipWorkoutInterval: (delta: -1 | 1) => void;
  setWorkoutErgAuto: (enabled: boolean) => void;
  resetVehicle: (fullLapReset?: boolean) => void;
  prewarmAudio: () => void;
  unlockAudio: () => void;
  getRouteLoadState: () => RouteLoadState;
  setPerfAnalyzerOpen: (open: boolean) => void;
  setPerfFeatureToggle: (key: PerfFeatureKey, enabled: boolean) => void;
  resetPerfFeatureToggles: () => void;
  runPerfBenchmark: () => void;
  setFlickerDebugEnabled: (enabled: boolean) => void;
  exportGlb: (target: ExportTargetId) => Promise<{ filename: string; byteLength: number }>;
  dispose: () => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function createDrivingGameEngine(
  container: HTMLElement,
  track: TrackData,
  initialPhase: GamePhase,
  initialEnv: EnvironmentSettings,
  initialGraphics: GraphicsQuality,
  initialAdvanced: AdvancedGraphicsSettings,
  callbacks: EngineCallbacks,
  initialRiderProfile?: RiderProfileSettings
): DrivingGameEngine {
  const isSoftwareGl = detectSoftwareWebGL();
  let currentGraphics: GraphicsConfig = getGraphicsConfig(initialGraphics);
  let advancedGraphics: AdvancedGraphicsSettings = normalizeAdvancedGraphics(initialAdvanced);
  let riderProfile: RiderProfileSettings = normalizeRiderProfile(initialRiderProfile);
  let forceShadowRefresh = true;
  let disposed = false;
  let phase: GamePhase = initialPhase;
  let cameraMode: CameraMode = 'cockpit';

  // 1. Renderer setup (Three.js studio PBR + Software-WebGL guard + Graphics Quality)
  // preserveDrawingBuffer prevents compositor blank/black frame flickering when uncappedFps renders outside rAF
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: !isSoftwareGl,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setPixelRatio(
    isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, currentGraphics.maxPixelRatio)
  );
  const initialShadowsOn = currentGraphics.shadowsEnabled && !isSoftwareGl;
  renderer.shadowMap.enabled = initialShadowsOn;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = initialShadowsOn;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  // Storybook colour grade on the canvas itself: applies identically whether
  // the frame came through the composer or the direct-render bypass, costs
  // no draw calls, and leaves the DOM HUD ungraded. Strength follows
  // daylight (updated in the frame loop, cached to avoid style churn).
  let storybookFilterDaylight = 1;
  renderer.domElement.style.filter = storybookCanvasFilter(storybookFilterDaylight);
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  // 2. Scene, Environment Reflections & Horizon-Matched Fog
  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0xbbe3fa, 0.00145);
  scene.fog = fog;
  scene.background = new THREE.Color(0x5cc7fc);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.4;
  pmremGenerator.dispose();

  // 3. Camera (0.22m near plane doubles 24-bit depth precision across the valley while clearing handlebars)
  const CAMERA_NEAR_PLANE = 0.22;
  const CAMERA_FAR_PLANE = 1300;
  const camera = new THREE.PerspectiveCamera(
    64,
    (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
    CAMERA_NEAR_PLANE,
    CAMERA_FAR_PLANE
  );

  // 4. Lighting Rig (Warm Sun Key + Cool Hemisphere Fill, forward-biased texel-snapped shadow frustum)
  const hemiLight = new THREE.HemisphereLight(0x8fd6ff, 0x5c8a3a, 0.8);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff6dd, 2.75);
  sunLight.position.set(60, 110, -40);
  sunLight.castShadow = initialShadowsOn;
  sunLight.shadow.mapSize.width = currentGraphics.shadowMapSize;
  sunLight.shadow.mapSize.height = currentGraphics.shadowMapSize;
  sunLight.shadow.camera.near = 6;
  sunLight.shadow.camera.far = 200;
  let activeShadowSpan = getShadowFrustumSpan(currentGraphics.quality);
  function applyShadowFrustum(quality: GraphicsQuality) {
    activeShadowSpan = getShadowFrustumSpan(quality);
    sunLight.shadow.camera.left = -activeShadowSpan;
    sunLight.shadow.camera.right = activeShadowSpan;
    sunLight.shadow.camera.top = activeShadowSpan;
    sunLight.shadow.camera.bottom = -activeShadowSpan;
    sunLight.shadow.camera.updateProjectionMatrix();
  }
  function applyShadowSoftness(softness: number) {
    const params = computeShadowSoftnessParams(softness);
    sunLight.shadow.radius = params.radius;
    sunLight.shadow.normalBias = params.normalBias;
    sunLight.shadow.bias = params.bias;
  }
  applyShadowFrustum(currentGraphics.quality);
  applyShadowSoftness(advancedGraphics.shadowSoftness);
  scene.add(sunLight, sunLight.target);

  // Subtle moonlight fill when sun sets
  const moonLight = new THREE.DirectionalLight(0x9cb8f0, 0.0);
  moonLight.position.set(-40, 80, 50);
  scene.add(moonLight);

  // 5. Build Procedural World, Flora, Ambient Life, AI Peloton, Sky/Weather & Composite Cyclist
  let activeTrack: TrackData = track;
  const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
  const distanceFogUniforms = createDistanceFogUniforms();
  const painterlyUniforms = createPainterlyUniforms();
  // Painterly art techniques (six greens, blue shade, night compression)
  // ride along with distance fog on every world group; rider/peloton get
  // reduced strength so kit colours stay readable after dark.
  const applyWorldShaders = (root: THREE.Object3D, strength = 1) => {
    applyPainterlyToObject(root, painterlyUniforms, strength);
    applyDistanceFogToObject(root, distanceFogUniforms);
  };
  const _drawBufSize = new THREE.Vector2();
  renderer.getDrawingBufferSize(_drawBufSize);
  const skyWeather = createSkyAndWeatherSystem(
    currentGraphics.quality,
    renderer,
    _drawBufSize.x,
    _drawBufSize.y,
    isSoftwareGl
  );
  skyWeather.setBiome(activeTrack.biome);
  let worldFlora = createWorldFloraSystem(activeTrack, textures, currentGraphics);
  let ambientLife = createAmbientLifeSystem(
    activeTrack,
    textures,
    currentGraphics,
    worldFlora.sampleTerrainMeshHeight
  );
  let pelotonRiders: PelotonRiderState[] = createInitialPeloton(activeTrack);
  let pelotonMesh = createPelotonMeshSystem(
    pelotonRiders,
    initialShadowsOn,
    distanceFogUniforms
  );
  const vehicleRig = createVehicleCockpitRig(textures, isSoftwareGl);
  vehicleRig.setRiderModel(advancedGraphics.riderModel);
  vehicleRig.setBikeModel(advancedGraphics.bikeModel);
  const tireSpray = createTireSpraySystem();
  const sunFlare = createSunFlareSystem();

  // Attach custom distance-based atmospheric fog shader to terrain, hills, flora, ambient life, peloton & bike
  applyWorldShaders(skyWeather.group);
  applyWorldShaders(worldFlora.group);
  applyWorldShaders(ambientLife.group);
  applyWorldShaders(pelotonMesh.group, 0.45);
  applyWorldShaders(vehicleRig.root, 0.45);

  let kaykitForest: KayKitForestLayer | null = null;
  let downtownCity: DowntownCitySystem | null = null;
  let coastalLandmarks: CoastalLandmarksSystem | null = null;
  let winterLandmarks: WinterLandmarksSystem | null = null;
  let assetPackGeneration = 0;
  let routeLoadRafA = 0;
  let routeLoadRafB = 0;
  let routeLoadState: RouteLoadState = {
    routeId: activeTrack.routeId,
    stage: 'shared',
    label: `Loading ${activeTrack.biome.shortName} route…`,
  };

  function emitRouteLoadState(next: RouteLoadState) {
    routeLoadState = next;
    callbacks.onRouteLoadStateChange?.(next);
  }

  function disposeRouteSpecificLayers() {
    if (kaykitForest) {
      scene.remove(kaykitForest.group);
      kaykitForest.dispose();
      kaykitForest = null;
    }
    if (downtownCity) {
      scene.remove(downtownCity.group);
      downtownCity.dispose();
      downtownCity = null;
    }
    if (coastalLandmarks) {
      scene.remove(coastalLandmarks.group);
      coastalLandmarks.dispose();
      coastalLandmarks = null;
    }
    if (winterLandmarks) {
      scene.remove(winterLandmarks.group);
      winterLandmarks.dispose();
      winterLandmarks = null;
    }
  }

  function runRouteSpecificLoad(gen: number) {
    if (disposed || gen !== assetPackGeneration) return;
    disposeRouteSpecificLayers();

    const routeId = activeTrack.routeId;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const finishRouteLoad = () => {
      if (disposed || gen !== assetPackGeneration) return;
      applyPerfTogglesToScene();
      forceShadowRefresh = true;
      prewarmSceneShaders();
      emitRouteLoadState({
        routeId,
        stage: 'ready',
        label: '',
      });
    };

    if (routeId === 'downtown') {
      emitRouteLoadState({
        routeId,
        stage: 'route-loading',
        label: 'Loading Downtown city blocks…',
      });
      const city = createDowntownCitySystem(
        activeTrack,
        currentGraphics,
        getCachedAssetPack('downtown-city')
      );
      downtownCity = city;
      applyWorldShaders(city.group);
      scene.add(city.group);
      applyPerfTogglesToScene();

      void loadAssetPack('downtown-city', maxAniso).then((pack) => {
        if (disposed || gen !== assetPackGeneration || downtownCity !== city) return;
        if (pack.totalLoaded > 0) {
          city.applyLoadedPack(pack);
          applyWorldShaders(city.group);
        }
        finishRouteLoad();
      });
      return;
    }

    // Coastal-specific Caithness / John o' Groats landmarks (Duncansby Sea Stacks,
    // John o' Groats Hotel + 5 colourful lodges + fishing harbour, Keiss Castle cliff ruin)
    if (routeId === 'coastal') {
      emitRouteLoadState({
        routeId,
        stage: 'route-loading',
        label: 'Loading Coastal landmarks & foliage…',
      });
      const landmarks = createCoastalLandmarksSystem(activeTrack, textures, currentGraphics);
      coastalLandmarks = landmarks;
      applyWorldShaders(landmarks.group);
      scene.add(landmarks.group);
    } else if (routeId === 'winter') {
      emitRouteLoadState({
        routeId,
        stage: 'route-loading',
        label: 'Loading Alpine Winter cabins & snowmen…',
      });
      const winterProps = createWinterLandmarksSystem(
        activeTrack,
        textures,
        currentGraphics,
        worldFlora.sampleTerrainMeshHeight,
        worldFlora.roadsideEdgeProfile
      );
      winterLandmarks = winterProps;
      applyWorldShaders(winterProps.group);
      scene.add(winterProps.group);
    } else {
      emitRouteLoadState({
        routeId,
        stage: 'route-loading',
        label: `Loading ${activeTrack.biome.shortName} flora & models…`,
      });
    }

    const forest = createKayKitForestLayer(
      activeTrack,
      currentGraphics,
      worldFlora.sampleTerrainMeshHeight,
      getCachedAssetPack('kaykit-forest'),
      worldFlora.roadsideEdgeProfile
    );
    kaykitForest = forest;
    applyWorldShaders(forest.group);
    scene.add(forest.group);
    applyPerfTogglesToScene();

    void loadAssetPack('kaykit-forest', maxAniso).then((pack) => {
      if (disposed || gen !== assetPackGeneration || kaykitForest !== forest) return;
      if (pack.totalLoaded > 0) {
        forest.applyLoadedPack(pack);
        applyWorldShaders(forest.group);
      }
      finishRouteLoad();
    });
  }

  /**
   * Stage 2 Loader: waits until after the Title Screen has rendered at least 2 animation frames
   * showing the newly selected route's base terrain/road/sky before loading route-specific
   * landmarks, stylized packs, and GLTF assets.
   */
  function scheduleRouteSpecificLoad() {
    assetPackGeneration++;
    const gen = assetPackGeneration;
    cancelAnimationFrame(routeLoadRafA);
    cancelAnimationFrame(routeLoadRafB);
    disposeRouteSpecificLayers();

    emitRouteLoadState({
      routeId: activeTrack.routeId,
      stage: 'route-loading',
      label:
        activeTrack.routeId === 'coastal'
          ? 'Loading Coastal landmarks & foliage…'
          : activeTrack.routeId === 'winter'
            ? 'Loading Alpine Winter cabins & snowmen…'
            : activeTrack.routeId === 'downtown'
              ? 'Loading Downtown city blocks…'
              : `Loading ${activeTrack.biome.shortName} assets…`,
    });

    routeLoadRafA = requestAnimationFrame(() => {
      if (disposed || gen !== assetPackGeneration) return;
      routeLoadRafB = requestAnimationFrame(() => {
        if (disposed || gen !== assetPackGeneration) return;
        runRouteSpecificLoad(gen);
      });
    });
  }

  let motionBlurPrewarmed = false;

  function prewarmSceneShaders() {
    if (disposed || isSoftwareGl) return;
    // Compile both 3rd-person and 1st-person cockpit/arms materials plus newly loaded route & GLTF meshes
    // ahead of time so clicking "Start Riding" never stalls on first-frame WebGL shader compilation.
    const isCurrentlyFirstPerson = phase !== 'title' && cameraMode === 'cockpit';
    if (!isCurrentlyFirstPerson) {
      vehicleRig.setFirstPersonMode(true);
    }
    renderer.compile(scene, camera);
    if (!isCurrentlyFirstPerson) {
      vehicleRig.setFirstPersonMode(false);
    }
    if (!motionBlurPrewarmed) {
      motionBlurPrewarmed = true;
      motionBlur.prewarm();
    }
  }

  // Stage 1: Mount shared universal features (sky, rider, peloton, spray, flare) & initial route terrain preview
  scene.add(skyWeather.group);
  scene.add(worldFlora.group);
  scene.add(ambientLife.group);
  scene.add(pelotonMesh.group);
  scene.add(vehicleRig.root);
  scene.add(tireSpray.group);
  scene.add(sunFlare.mesh);

  // 5b. Speed-driven dynamic motion blur post-processing pipeline (shared across all routes)
  const motionBlur = createMotionBlurPostProcessor(
    renderer,
    scene,
    camera,
    container.clientWidth || window.innerWidth,
    Math.max(1, container.clientHeight || window.innerHeight),
    isSoftwareGl,
    currentGraphics.quality
  );
  motionBlur.setEnabled(advancedGraphics.motionBlur);
  motionBlur.setMotionBlurIntensity(advancedGraphics.motionBlurIntensity);
  motionBlur.setBloomIntensity(advancedGraphics.bloomIntensity);
  worldFlora.setParticlesEnabled(advancedGraphics.particles);
  tireSpray.setEnabled(advancedGraphics.particles);
  prewarmSceneShaders();

  function applyRendererGraphics(nextCfg: GraphicsConfig) {
    const nextPixelRatio = isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio, nextCfg.maxPixelRatio);
    renderer.setPixelRatio(nextPixelRatio);
    renderer.getDrawingBufferSize(_drawBufSize);
    skyWeather.setSize(_drawBufSize.x, _drawBufSize.y);
    skyWeather.setQuality(nextCfg.quality);
    motionBlur.setQuality(nextCfg.quality);
    motionBlur.setSize(
      container.clientWidth || window.innerWidth,
      Math.max(1, container.clientHeight || window.innerHeight),
      nextPixelRatio
    );
    const prevShadows = renderer.shadowMap.enabled;
    const nextShadows = nextCfg.shadowsEnabled && perfToggles.shadows && !isSoftwareGl;
    renderer.shadowMap.enabled = nextShadows;
    sunLight.castShadow = nextShadows;
    applyShadowFrustum(nextCfg.quality);

    if (
      sunLight.shadow.mapSize.width !== nextCfg.shadowMapSize ||
      sunLight.shadow.mapSize.height !== nextCfg.shadowMapSize
    ) {
      sunLight.shadow.mapSize.set(nextCfg.shadowMapSize, nextCfg.shadowMapSize);
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
    }
    forceShadowRefresh = true;
    renderer.shadowMap.needsUpdate = nextShadows;

    // Recompile scene materials when shadow map state flips on GPU so shadows toggle cleanly
    if (prevShadows !== nextShadows) {
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.material) {
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => {
              m.needsUpdate = true;
            });
          } else {
            mesh.material.needsUpdate = true;
          }
        }
      });
    }
  }

  // 5c. Performance Analyzer & Live Feature Isolator State
  let perfOpen = false;
  let flickerDebugEnabled = false;
  let perfToggles: PerfFeatureToggles = createDefaultPerfToggles();
  const perfTracker = new PerfRollingTracker();
  let perfEmitAccum = 0;

  interface BenchmarkState {
    running: boolean;
    stepIndex: number; // -1 = baseline, 0..PERF_FEATURES.length-1 = isolate feature i
    stepFrames: number;
    frameTimeSum: number;
    drawCallsSum: number;
    trianglesSum: number;
    measuredSamples: number;
    baselineFrameMs: number;
    baselineDrawCalls: number;
    baselineTriangles: number;
    rawSamples: PerfRawFeatureSample[];
    savedToggles: PerfFeatureToggles;
    lastResults: PerfFeatureCostResult[];
    lastBaselineMs: number | null;
  }

  const benchmark: BenchmarkState = {
    running: false,
    stepIndex: -1,
    stepFrames: 0,
    frameTimeSum: 0,
    drawCallsSum: 0,
    trianglesSum: 0,
    measuredSamples: 0,
    baselineFrameMs: 16.6,
    baselineDrawCalls: 0,
    baselineTriangles: 0,
    rawSamples: [],
    savedToggles: createDefaultPerfToggles(),
    lastResults: [],
    lastBaselineMs: null,
  };

  function applyPerfTogglesToScene() {
    skyWeather.setCloudsEnabled(perfToggles.volumetricClouds);
    motionBlur.setEnabled(advancedGraphics.motionBlur && perfToggles.motionBlur);
    motionBlur.setMotionBlurIntensity(advancedGraphics.motionBlurIntensity);
    motionBlur.setBloomIntensity(perfToggles.motionBlur ? advancedGraphics.bloomIntensity : 0);
    worldFlora.setFeatureVisibility('terrain', perfToggles.terrain);
    if (activeTrack.routeId === 'downtown') {
      worldFlora.setFeatureVisibility('treesAndBushes', false);
      worldFlora.setFeatureVisibility('grassAndFlowers', false);
      if (downtownCity) {
        downtownCity.group.visible = perfToggles.treesAndBushes;
      }
      kaykitForest?.setVisible(false);
    } else if (advancedGraphics.assetPackMode === 'auto' && kaykitForest) {
      // Stylized KayKit Forest Pack replaces heavy procedural bush/grass/tree batches for higher variety & FPS
      worldFlora.setFeatureVisibility('treesAndBushes', false);
      worldFlora.setFeatureVisibility('grassAndFlowers', false);
      kaykitForest.setVisible(perfToggles.treesAndBushes);
    } else {
      kaykitForest?.setVisible(false);
      worldFlora.setFeatureVisibility('treesAndBushes', perfToggles.treesAndBushes);
      worldFlora.setFeatureVisibility('grassAndFlowers', perfToggles.grassAndFlowers);
    }
    worldFlora.setFeatureVisibility('roadDetails', perfToggles.roadDetails);
    const particlesOn = advancedGraphics.particles && perfToggles.particles;
    worldFlora.setParticlesEnabled(particlesOn);
    tireSpray.setEnabled(particlesOn);
    vehicleRig.setRiderModel(advancedGraphics.riderModel);
    vehicleRig.setBikeModel(advancedGraphics.bikeModel);
    worldFlora.setFlickerDebugEnabled(flickerDebugEnabled);
    applyShadowSoftness(advancedGraphics.shadowSoftness);

    const prevShadows = renderer.shadowMap.enabled;
    const nextShadows = currentGraphics.shadowsEnabled && perfToggles.shadows && !isSoftwareGl;
    renderer.shadowMap.enabled = nextShadows;
    sunLight.castShadow = nextShadows;
    if (nextShadows) {
      forceShadowRefresh = true;
      renderer.shadowMap.needsUpdate = true;
    }
    if (prevShadows !== nextShadows) {
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.material) {
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => {
              m.needsUpdate = true;
            });
          } else {
            mesh.material.needsUpdate = true;
          }
        }
      });
    }
  }
  applyPerfTogglesToScene();

  function buildPerfSnapshot(): PerfSnapshot {
    const summary = perfTracker.getSummary();
    const totalSteps = PERF_FEATURES.length + 1;
    const progress = benchmark.running
      ? Math.min(1, (benchmark.stepIndex + 1 + benchmark.stepFrames / 18) / totalSteps)
      : benchmark.lastResults.length > 0
        ? 1
        : 0;
    const stepLabel = benchmark.running
      ? benchmark.stepIndex < 0
        ? 'Measuring full scene baseline…'
        : `Isolating ${PERF_FEATURES[benchmark.stepIndex].label}…`
      : null;

    return {
      avgFps: summary.avgFps,
      onePercentLowFps: summary.onePercentLowFps,
      frameTimeMs: summary.frameTimeMs,
      cpu: summary.cpu,
      renderer: {
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        lines: renderer.info.render.lines,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        programs: renderer.info.programs ? renderer.info.programs.length : 0,
        pixelRatio: renderer.getPixelRatio(),
        width: renderer.domElement.width,
        height: renderer.domElement.height,
        shadowsEnabled: renderer.shadowMap.enabled,
        quality: currentGraphics.quality,
        cloudLod: skyWeather.getCloudLodTelemetry(),
      },
      toggles: { ...perfToggles },
      flickerAudit: buildFlickerAuditReport({
        cameraNear: camera.near,
        cameraFar: camera.far,
        highlightEnabled: flickerDebugEnabled,
        shadowSpanMeters: activeShadowSpan,
        shadowMapSize: currentGraphics.shadowMapSize,
        shadowSoftness: advancedGraphics.shadowSoftness,
        layers: [
          {
            id: 'road',
            label: 'Road Tarmac',
            elevationMeters: ROAD_SURFACE_OFFSET,
            polygonOffset: '0',
            renderOrder: 0,
            highlightHex: null,
          },
          {
            id: 'verge',
            label: 'Verge Blend',
            elevationMeters: ROAD_SURFACE_OFFSET + VERGE_BLEND_ROAD_CLEARANCE,
            polygonOffset: '-1, -1',
            renderOrder: 1,
            highlightHex: '#00e5ff',
          },
          {
            id: 'decals',
            label: 'Leaf Decals',
            elevationMeters: ROAD_SURFACE_OFFSET + TARMAC_DECAL_ROAD_CLEARANCE,
            polygonOffset: '-2, -2',
            renderOrder: 2,
            highlightHex: '#ff33cc',
          },
          {
            id: 'debris',
            label: '3D Debris',
            elevationMeters: ROAD_SURFACE_OFFSET + SHOULDER_DEBRIS_ROAD_CLEARANCE,
            polygonOffset: '0',
            renderOrder: 0,
            highlightHex: '#ffdd00',
          },
          {
            id: 'cateye',
            label: 'Cat-Eye Halo',
            elevationMeters: ROAD_SURFACE_OFFSET + CAT_EYE_HALO_PAD_Y,
            polygonOffset: '-2, -2',
            renderOrder: 4,
            highlightHex: '#44ff55',
          },
        ],
      }),
      benchmarkRunning: benchmark.running,
      benchmarkProgress: progress,
      benchmarkStepLabel: stepLabel,
      benchmarkResults: benchmark.lastResults,
      benchmarkBaselineMs: benchmark.lastBaselineMs,
    };
  }

  function stepBenchmarkFrame(frameDeltaMs: number) {
    if (!benchmark.running) return;

    const WARMUP_FRAMES = 4;
    const MEASURE_FRAMES = 14;
    benchmark.stepFrames++;

    if (benchmark.stepFrames > WARMUP_FRAMES) {
      benchmark.frameTimeSum += Math.max(0.5, Math.min(250, frameDeltaMs));
      benchmark.drawCallsSum += renderer.info.render.calls;
      benchmark.trianglesSum += renderer.info.render.triangles;
      benchmark.measuredSamples++;
    }

    if (benchmark.measuredSamples >= MEASURE_FRAMES) {
      const avgMs = benchmark.frameTimeSum / benchmark.measuredSamples;
      const avgCalls = benchmark.drawCallsSum / benchmark.measuredSamples;
      const avgTris = benchmark.trianglesSum / benchmark.measuredSamples;

      if (benchmark.stepIndex < 0) {
        benchmark.baselineFrameMs = avgMs;
        benchmark.baselineDrawCalls = avgCalls;
        benchmark.baselineTriangles = avgTris;
      } else {
        const feat = PERF_FEATURES[benchmark.stepIndex];
        benchmark.rawSamples.push({
          key: feat.key,
          disabledFrameMs: avgMs,
          disabledDrawCalls: avgCalls,
          disabledTriangles: avgTris,
        });
      }

      benchmark.stepIndex++;
      benchmark.stepFrames = 0;
      benchmark.frameTimeSum = 0;
      benchmark.drawCallsSum = 0;
      benchmark.trianglesSum = 0;
      benchmark.measuredSamples = 0;

      if (benchmark.stepIndex >= PERF_FEATURES.length) {
        // Complete: restore user's toggles and compute ranked cost breakdown
        benchmark.running = false;
        perfToggles = { ...benchmark.savedToggles };
        applyPerfTogglesToScene();
        benchmark.lastBaselineMs = benchmark.baselineFrameMs;
        benchmark.lastResults = computeFeatureCostRanking(
          benchmark.baselineFrameMs,
          benchmark.baselineDrawCalls,
          benchmark.baselineTriangles,
          benchmark.rawSamples
        );
        callbacks.onPerfUpdate?.(buildPerfSnapshot());
      } else {
        // Isolate next feature (disable ONLY this feature relative to full baseline)
        perfToggles = createDefaultPerfToggles();
        perfToggles[PERF_FEATURES[benchmark.stepIndex].key] = false;
        applyPerfTogglesToScene();
        callbacks.onPerfUpdate?.(buildPerfSnapshot());
      }
    }
  }

  // 6. Audio, Virtual 24-Speed Drivetrain & State
  const audio = createGameAudioEngine();
  audio.setTreeAnchors(worldFlora.treeAnchors);
  audio.setPaused(initialPhase !== 'playing');
  const drivetrain = new VirtualDrivetrain(DEFAULT_VIRTUAL_GEAR);
  let externalPowerWatts: number | null = null;
  let externalCadenceRpm: number | null = null;
  let workoutElapsedSec = 0;
  let workoutErgAuto = true;
  let env: EnvironmentSettings = { ...initialEnv };
  let orbitState: OrbitCameraState = createDefaultOrbitCameraState();
  let freeCamEnabled = false;
  let noclipEnabled = false;
  let freeCamState: FreeCamState | null = null;
  const _frozenNoclipCamPos = new THREE.Vector3();
  const rideStats = createRideStatsAccumulator(activeTrack.routeId);
  let vehicleState: VehicleState = createInitialVehicleState(activeTrack);
  let currentDraft: DraftingState = {
    draftStrength: 0,
    targetRiderId: null,
    targetRiderName: null,
    targetIndex: -1,
    distanceMeters: Infinity,
  };

  drivetrain.onShift((event) => {
    vehicleState.virtualGear = event.info.gear;
    vehicleState.gear = String(event.info.gear);
    vehicleState.gearRatio = event.info.ratio;
    vehicleState.drivetrainLabel = event.info.drivetrainLabel;
    if (phase === 'playing') {
      audio.playGearShift(event.direction, event.isChainringShift);
      const atmo = computeAtmosphere(env.timeOfDay, env.weather, lightningFlash);
      const lightOn = env.lightOverride !== null ? env.lightOverride : atmo.autoLight;
      callbacks.onHudUpdate(computeHudSnapshot(lightOn));
    }
  });

  // Keyboard input hub (listens on window, clears on blur/visibilitychange)
  const keysPressed = new Set<string>();

  function onKeyDown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    const isInputControl = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      if ((phase === 'playing' || freeCamEnabled || noclipEnabled) && !isInputControl) {
        e.preventDefault();
      }
    }
    if (phase === 'playing' && !freeCamEnabled && !noclipEnabled) {
      audio.unlock();
      // Virtual Shifting shortcuts: '=' / '+' / ArrowUp -> shift up, '-' / ArrowDown -> shift down
      if (!e.repeat && !isInputControl) {
        if (
          e.code === 'Equal' ||
          e.code === 'NumpadAdd' ||
          e.code === 'ArrowUp' ||
          e.key === '+' ||
          e.key === '='
        ) {
          e.preventDefault();
          drivetrain.shiftUp();
          return;
        }
        if (
          e.code === 'Minus' ||
          e.code === 'NumpadSubtract' ||
          e.code === 'ArrowDown' ||
          e.key === '-'
        ) {
          e.preventDefault();
          drivetrain.shiftDown();
          return;
        }
      }
    }
    keysPressed.add(e.code);
  }

  function onKeyUp(e: KeyboardEvent) {
    keysPressed.delete(e.code);
  }

  function clearInputs() {
    keysPressed.clear();
  }

  function onVisibilityChange() {
    if (document.hidden) clearInputs();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearInputs);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // Free Orbit mouse/touch drag & scroll/pinch zoom handlers on WebGL canvas
  const activeOrbitPointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist = 0;

  function isOrbitInteractive(): boolean {
    return freeCamEnabled || noclipEnabled || (phase === 'playing' && cameraMode === 'orbit');
  }

  function syncOrbitCursor() {
    if (!isOrbitInteractive()) {
      renderer.domElement.style.cursor = '';
      return;
    }
    renderer.domElement.style.cursor = activeOrbitPointers.size > 0 ? 'grabbing' : 'grab';
  }

  function computeTwoPointerDist(): number {
    if (activeOrbitPointers.size < 2) return 0;
    const pts = Array.from(activeOrbitPointers.values());
    const dx = pts[0].x - pts[1].x;
    const dy = pts[0].y - pts[1].y;
    return Math.hypot(dx, dy);
  }

  function onOrbitPointerDown(e: PointerEvent) {
    if (!isOrbitInteractive()) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    activeOrbitPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activeOrbitPointers.size === 2) {
      lastPinchDist = computeTwoPointerDist();
    }
    try {
      renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without capture support
    }
    syncOrbitCursor();
  }

  function onOrbitPointerMove(e: PointerEvent) {
    if (!activeOrbitPointers.has(e.pointerId)) return;
    if (!isOrbitInteractive()) {
      activeOrbitPointers.clear();
      syncOrbitCursor();
      return;
    }
    const prev = activeOrbitPointers.get(e.pointerId)!;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    activeOrbitPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if ((freeCamEnabled || noclipEnabled) && freeCamState) {
      if (activeOrbitPointers.size === 1) {
        freeCamState = applyFreeCamPointerDrag(freeCamState, dx, dy);
      }
      return;
    }

    if (activeOrbitPointers.size === 1) {
      orbitState = applyOrbitPointerDrag(orbitState, dx, dy);
    } else if (activeOrbitPointers.size >= 2) {
      const nextDist = computeTwoPointerDist();
      if (lastPinchDist > 4 && nextDist > 4) {
        orbitState = applyOrbitPinchZoom(orbitState, nextDist / lastPinchDist);
      }
      lastPinchDist = nextDist;
    }
  }

  function onOrbitPointerUp(e: PointerEvent) {
    if (!activeOrbitPointers.has(e.pointerId)) return;
    activeOrbitPointers.delete(e.pointerId);
    if (activeOrbitPointers.size < 2) {
      lastPinchDist = 0;
    }
    try {
      renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
    syncOrbitCursor();
  }

  function onOrbitWheel(e: WheelEvent) {
    if (!isOrbitInteractive()) return;
    e.preventDefault();
    if ((freeCamEnabled || noclipEnabled) && freeCamState) {
      freeCamState = applyFreeCamWheelSpeed(freeCamState, e.deltaY);
      return;
    }
    orbitState = applyOrbitWheelZoom(orbitState, e.deltaY);
  }

  function onOrbitDoubleClick() {
    if (!isOrbitInteractive()) return;
    const defaults = createDefaultOrbitCameraState();
    orbitState = {
      ...orbitState,
      targetYaw: defaults.targetYaw,
      targetPitch: defaults.targetPitch,
      targetDistance: defaults.targetDistance,
    };
  }

  function onOrbitContextMenu(e: MouseEvent) {
    if (isOrbitInteractive()) {
      e.preventDefault();
    }
  }

  renderer.domElement.addEventListener('pointerdown', onOrbitPointerDown);
  renderer.domElement.addEventListener('pointermove', onOrbitPointerMove);
  renderer.domElement.addEventListener('pointerup', onOrbitPointerUp);
  renderer.domElement.addEventListener('pointercancel', onOrbitPointerUp);
  renderer.domElement.addEventListener('wheel', onOrbitWheel, { passive: false });
  renderer.domElement.addEventListener('dblclick', onOrbitDoubleClick);
  renderer.domElement.addEventListener('contextmenu', onOrbitContextMenu);

  // WebGL context loss safety
  function onContextLost(e: Event) {
    e.preventDefault();
  }
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);

  // Responsive ResizeObserver
  function handleResize() {
    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    renderer.getDrawingBufferSize(_drawBufSize);
    skyWeather.setSize(_drawBufSize.x, _drawBufSize.y);
    motionBlur.setSize(w, h, renderer.getPixelRatio());
  }
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);
  window.addEventListener('resize', handleResize);

  // Pre-allocated scratch math helpers (zero GC inside tick!)
  const _carPos = new THREE.Vector3();
  const _camTargetPos = new THREE.Vector3();
  const _camLookAt = new THREE.Vector3();
  const _camCurrentPos = new THREE.Vector3();
  const _camCurrentLook = new THREE.Vector3();
  const _forwardVec = new THREE.Vector3();
  const _rightVec = new THREE.Vector3();
  const _localOffset = new THREE.Vector3();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _camWorldPos = new THREE.Vector3();
  const _camWorldForward = new THREE.Vector3();
  const _camWorldUp = new THREE.Vector3();
  const _bikeLightPos = new THREE.Vector3();
  const _bikeLightDir = new THREE.Vector3();
  const _listenerPose: SpatialListenerPose = {
    x: 0,
    y: 2,
    z: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    upX: 0,
    upY: 1,
    upZ: 0,
  };

  const _shadowFwdXZ = { x: 0, z: 1 };
  const _shadowRig: SnappedShadowRig = {
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    lightX: 0,
    lightY: 0,
    lightZ: 0,
    texelU: 0,
    texelV: 0,
    texelSizeMeters: 0,
  };

  let cameraInitialized = false;
  let lastTimeMs = performance.now();
  let elapsedSeconds = 0;
  let hudAccum = 0;
  let timeSyncAccum = 0;
  let fpsFrames = 0;
  let fpsWindowStartMs = lastTimeMs;
  let lastShadowTexelU = Number.NaN;
  let lastShadowTexelV = Number.NaN;
  let lastShadowCarX = Number.NaN;
  let lastShadowCarZ = Number.NaN;
  let lastShadowSunX = Number.NaN;
  let lastShadowSunY = Number.NaN;
  let shadowMoveFrameCounter = 0;
  let lightningFlash = 0;
  let nextLightningTimer = 4.5;
  let lastWallThudTime = -10;
  let rafId = 0;
  let timerId = 0;

  function readDrivingInput(): DrivingInput {
    // ArrowUp / ArrowDown are dedicated to 24-speed virtual shifting (alongside = / -);
    // W pedals, S / Space brakes, A/D or ArrowLeft/ArrowRight steers.
    const up = keysPressed.has('KeyW');
    const down = keysPressed.has('KeyS');
    const left = keysPressed.has('KeyA') || keysPressed.has('ArrowLeft');
    const right = keysPressed.has('KeyD') || keysPressed.has('ArrowRight');
    const handbrake = keysPressed.has('Space');
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (left ? 1 : 0) - (right ? 1 : 0),
      handbrake,
    };
  }

  function readFreeCamInput(): FreeCamMoveInput {
    const fwd = (keysPressed.has('KeyW') || keysPressed.has('ArrowUp') ? 1 : 0) -
      (keysPressed.has('KeyS') || keysPressed.has('ArrowDown') ? 1 : 0);
    const right = (keysPressed.has('KeyD') || keysPressed.has('ArrowRight') ? 1 : 0) -
      (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft') ? 1 : 0);
    const up = (keysPressed.has('Space') || keysPressed.has('KeyE') ? 1 : 0) -
      (keysPressed.has('KeyQ') || keysPressed.has('KeyC') || keysPressed.has('ControlLeft') || keysPressed.has('ControlRight') ? 1 : 0);
    const boost = keysPressed.has('ShiftLeft') || keysPressed.has('ShiftRight');
    return { forward: fwd, right, up, boost };
  }

  let vehicleVisualY = vehicleState.y;
  let vehicleRoadDistance = 0;
  let smoothedFrameSway = 0;

  function syncVehicleTransform(v: VehicleState, frameSwayRoll = 0) {
    const roadQuery = activeTrack.queryRoad(v.x, v.z);
    vehicleRoadDistance = roadQuery.distance;
    vehicleVisualY = v.y + computeRoadSurfaceLift(roadQuery.distance);
    vehicleRig.root.position.set(v.x, vehicleVisualY, v.z);
    // In vehicleRig local space, +Z is forward, +X is left when heading=0 -> rotation.y = heading.
    // Adding frameSwayRoll around local Z rocks the top of the bike frame left & right around the tire contact line (y = 0)!
    const totalRoll = v.roll + frameSwayRoll;
    _euler.set(-v.pitch, v.heading, totalRoll, 'YXZ');
    vehicleRig.root.quaternion.setFromEuler(_euler);
    vehicleRig.setGroundRoll(totalRoll);
    vehicleRig.root.updateMatrixWorld(true);
  }

  function getActiveWorkoutState(): ActiveWorkoutHudState | null {
    if (activeTrack.routeId !== 'test' || !activeTrack.workoutProfile) return null;
    const pbConfig = riderProfileToPowerBalanceConfig(riderProfile);
    return evaluateWorkoutAtTime(
      activeTrack.workoutProfile,
      workoutElapsedSec,
      riderProfile.ftpWatts,
      pbConfig,
      workoutErgAuto,
      riderProfile.trainerDifficultyPct / 100
    );
  }

  function computeHudSnapshot(lightActive: boolean): HudSnapshot {
    const road = activeTrack.queryRoad(vehicleState.x, vehicleState.z);
    const activeWorkout = getActiveWorkoutState();
    const allDots = buildPelotonMiniDots(pelotonRiders);
    const pelotonDots =
      activeTrack.routeId === 'procedural'
        ? allDots.filter((d) =>
            isPointInRiderForwardFov(
              vehicleState.x,
              vehicleState.z,
              vehicleState.heading,
              d.x,
              d.z,
              PROCEDURAL_FORWARD_FOV_DEG,
              1.8
            )
          )
        : allDots;
    const gearInfo = getVirtualGearInfo(vehicleState.virtualGear);
    const effectiveGrade = Math.round(road.slope * 1000) / 10;
    return {
      speedKmh: Math.round(Math.abs(vehicleState.speed) * 3.6),
      speedMph: Math.round(Math.abs(vehicleState.speed) * MS_TO_MPH * 10) / 10,
      gear: vehicleState.gear,
      virtualGear: gearInfo.gear,
      gearRatio: gearInfo.ratio,
      drivetrainLabel: gearInfo.drivetrainLabel,
      frontChainring: gearInfo.frontChainring,
      rearCog: gearInfo.rearCog,
      powerWatts: vehicleState.powerWatts,
      powerBreakdown: vehicleState.powerBreakdown,
      rpm: vehicleState.rpm,
      cadenceRpm: vehicleState.cadenceRpm,
      trainerCommand: vehicleState.trainerCommand,
      lap: vehicleState.lap,
      lapTime: vehicleState.lapTime,
      bestLapTime: vehicleState.bestLapTime,
      distanceKm: vehicleState.distanceMeters / 1000,
      elevationGainM: Math.round(vehicleState.elevationGainMeters),
      onRoad: vehicleState.onRoad,
      zoneName: activeWorkout ? `${activeWorkout.zoneId} · ${activeWorkout.sectionTitle}` : vehicleState.zoneName,
      recentCheckpointName: vehicleState.recentCheckpointName,
      lightActive,
      playerX: vehicleState.x,
      playerZ: vehicleState.z,
      playerHeading: vehicleState.heading,
      nextCheckpointIndex: vehicleState.nextCheckpointIndex,
      timeOfDay: env.timeOfDay,
      draftStrength: currentDraft.draftStrength,
      draftTargetName: currentDraft.targetRiderName,
      pelotonDots,
      gradePercent: effectiveGrade,
      bankAngleDeg: Math.round((road.bankAngle * 180) / Math.PI),
      workout: activeWorkout,
    };
  }

  // Place vehicle at spawn immediately so frame 0 is grounded & framed
  syncVehicleTransform(vehicleState);

  function afterDraw(cb: () => void) {
    if (disposed) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          timerId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          timerId = window.setTimeout(cb, 80);
        }
      };
      timerId = window.setTimeout(poll, 5);
    } else {
      timerId = window.setTimeout(cb, 80);
    }
  }

  function tick() {
    if (disposed) return;

    const nowMs = performance.now();
    const frameDeltaMs = Math.max(0.1, nowMs - lastTimeMs);
    const rawDt = frameDeltaMs / 1000;
    lastTimeMs = nowMs;
    const dt = Math.min(rawDt, 0.05);
    const measurePerf = perfOpen || benchmark.running;
    let tMark = measurePerf ? performance.now() : 0;
    let cpuPhysicsMs = 0;
    let cpuSkyMs = 0;
    let cpuFloraMs = 0;
    let cpuSprayMs = 0;
    let cpuAudioMs = 0;
    let cpuRenderMs = 0;

    const simPaused = phase === 'paused' || noclipEnabled;

    if (!simPaused) {
      elapsedSeconds += dt;
    }

    // Auto-cycle time of day smoothly if enabled (~1 full 24h cycle every 96 seconds)
    if (!simPaused && env.autoCycleTime) {
      env.timeOfDay = (env.timeOfDay + dt * 0.25) % 24;
      timeSyncAccum += dt;
      if (timeSyncAccum >= 0.25) {
        timeSyncAccum = 0;
        callbacks.onTimeAutoAdvance?.(env.timeOfDay);
      }
    }

    // Storm lightning controller
    if (!simPaused && env.weather === 'storm') {
      nextLightningTimer -= dt;
      if (nextLightningTimer <= 0) {
        lightningFlash = 1.0;
        nextLightningTimer = 4.5 + Math.random() * 6.5;
        audio.playThunder();
      }
      lightningFlash = Math.max(0, lightningFlash - dt * 3.8);
    } else if (!noclipEnabled) {
      lightningFlash = 0;
    }

    const atmo = computeAtmosphere(env.timeOfDay, env.weather, lightningFlash);
    const lightActive =
      env.lightOverride !== null ? env.lightOverride : atmo.autoLight;

    // Advance AI peloton riders along the closed circuit (paused when menu is open or noclip is active)
    if (!simPaused) {
      pelotonRiders = stepPeloton(pelotonRiders, activeTrack, dt, vehicleState);
    }

    // Update cyclist physics: live player control during playing (with drafting slipstream), smooth autopilot on Title screen
    let input: DrivingInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    let activeDrivenPowerWatts: number | undefined = undefined;
    if (!noclipEnabled && phase === 'playing') {
      input = freeCamEnabled
        ? { throttle: 0, brake: 0, steer: 0, handbrake: false }
        : readDrivingInput();
      currentDraft = computeDraftingState(vehicleState, pelotonRiders);

      const isTestWorkoutRoute =
        activeTrack.routeId === 'test' && Boolean(activeTrack.workoutProfile);

      if (isTestWorkoutRoute) {
        const activeWorkout = getActiveWorkoutState();
        if (activeWorkout) {
          const isBrakingNow = input.brake > 0 || input.handbrake;
          if (externalPowerWatts !== null) {
            activeDrivenPowerWatts = externalPowerWatts;
          } else if (!freeCamEnabled && !activeWorkout.completed && !isBrakingNow && (workoutErgAuto || input.throttle > 0)) {
            activeDrivenPowerWatts = activeWorkout.targetWatts;
          } else {
            activeDrivenPowerWatts = 0;
          }
          if (
            !freeCamEnabled &&
            !activeWorkout.completed &&
            !isBrakingNow &&
            (workoutErgAuto || input.throttle > 0 || (externalPowerWatts !== null && externalPowerWatts > 1))
          ) {
            workoutElapsedSec = Math.min(
              activeTrack.workoutProfile!.totalDurationSec,
              workoutElapsedSec + dt
            );
          }
        }
      } else if (externalPowerWatts !== null) {
        activeDrivenPowerWatts = externalPowerWatts;
      }

      const stepRes = stepVehicle(
        vehicleState,
        input,
        activeTrack,
        env.weather,
        dt,
        currentDraft.draftStrength,
        {
          virtualGear: drivetrain.getGear(),
          riderPowerWatts: activeDrivenPowerWatts,
          riderCadenceRpm: externalCadenceRpm ?? undefined,
          roadsideEdgeProfile: worldFlora.roadsideEdgeProfile,
          riderProfile,
        }
      );
      vehicleState = resolvePelotonPlayerSeparation(stepRes.state, pelotonRiders);
      vehicleState.y = activeTrack.groundHeightAt(vehicleState.x, vehicleState.z);
      callbacks.onTrainerCommand?.(stepRes.trainerCommand);
      if (!freeCamEnabled) {
        rideStats.recordStep({
          dt,
          speedMs: vehicleState.speed,
          distanceMeters: vehicleState.distanceMeters,
          altitudeY: vehicleState.y,
          powerWatts: vehicleState.powerWatts,
          cadenceRpm: vehicleState.cadenceRpm,
          passedCheckpoint: stepRes.passedCheckpoint,
          completedLap: stepRes.completedLap,
        });
      }
      if (stepRes.passedCheckpoint) {
        audio.playCheckpointChime(stepRes.completedLap);
      }
      if (stepRes.hitWall && elapsedSeconds - lastWallThudTime > 0.35) {
        lastWallThudTime = elapsedSeconds;
        audio.playWallThud();
      }
    } else if (!noclipEnabled && phase === 'title') {
      currentDraft = {
        draftStrength: 0,
        targetRiderId: null,
        targetRiderName: null,
        targetIndex: -1,
        distanceMeters: Infinity,
      };
      input = computeTitleAutopilotInput(vehicleState, activeTrack);
      const stepRes = stepVehicle(vehicleState, input, activeTrack, env.weather, dt, 0, {
        virtualGear: DEFAULT_VIRTUAL_GEAR,
        roadsideEdgeProfile: worldFlora.roadsideEdgeProfile,
      });
      vehicleState = stepRes.state;
    }

    // Hide rider's own head/torso only in 1st-person Rider view when not in Free Cam / Noclip
    if (!noclipEnabled) {
      vehicleRig.setFirstPersonMode(
        !freeCamEnabled && phase !== 'title' && cameraMode === 'cockpit'
      );
    }

    // Update cyclist animations (steering fork, spinning aero wheels, speed-scaled IK pedaling, torso lean, live bike computer, central Light)
    const nightBacklight = 1 - atmo.daylightFactor;
    const isPedaling =
      !simPaused &&
      (phase === 'playing' || phase === 'title') &&
      (input.throttle > 0 || (activeDrivenPowerWatts !== undefined && activeDrivenPowerWatts > 1)) &&
      vehicleState.speed > 0.15;
    const speedRatio = Math.min(1, Math.abs(vehicleState.speed) / 19.5);
    const dynamicCadenceRpm = isPedaling
      ? Math.round(
          Math.max(18, Math.min(120, vehicleState.cadenceRpm * (0.78 + 0.28 * speedRatio)))
        )
      : 0;
    if (!noclipEnabled) {
      vehicleRig.update(
        simPaused ? 0 : dt,
        vehicleState.speed,
        vehicleState.wheelTurn,
        vehicleState.steerAngle,
        phase === 'playing' || phase === 'title' ? input.steer : 0,
        dynamicCadenceRpm,
        isPedaling,
        vehicleState.gear,
        lightActive,
        nightBacklight
      );
    }

    // Compute speed-scaled bike pedal sway (top of frame rocks left-right as rider pedals) & camera shake
    const rideFeel = computeBikeSwayAndCameraShake({
      speedMs: vehicleState.speed,
      crankAngle: vehicleRig.getCrankAngle(),
      isPedaling,
      cadenceRpm: dynamicCadenceRpm,
      onRoad: vehicleState.onRoad,
      trauma: phase === 'title' ? 0 : vehicleState.trauma,
      elapsed: elapsedSeconds,
      cameraMode,
    });
    if (!simPaused) {
      smoothedFrameSway = THREE.MathUtils.damp(
        smoothedFrameSway,
        rideFeel.frameSwayRoll,
        12,
        dt
      );
    }

    if (!noclipEnabled) {
      syncVehicleTransform(vehicleState, smoothedFrameSway);
      _carPos.set(vehicleState.x, vehicleVisualY, vehicleState.z);
      pelotonMesh.update(
        pelotonRiders,
        currentDraft,
        _carPos,
        vehicleState.heading,
        elapsedSeconds,
        renderer.shadowMap.enabled,
        !freeCamEnabled && activeTrack.routeId === 'procedural'
      );
    }

    // Update atmosphere lights, distance-based atmospheric fog shader & tone mapping
    renderer.toneMappingExposure = atmo.exposure;
    fog.color.setRGB(atmo.fogColor.r, atmo.fogColor.g, atmo.fogColor.b);
    fog.density = atmo.fogDensity;
    (scene.background as THREE.Color).setRGB(atmo.skyHorizon.r, atmo.skyHorizon.g, atmo.skyHorizon.b);

    hemiLight.color.setRGB(atmo.hemiSkyColor.r, atmo.hemiSkyColor.g, atmo.hemiSkyColor.b);
    hemiLight.groundColor.setRGB(
      atmo.hemiGroundColor.r,
      atmo.hemiGroundColor.g,
      atmo.hemiGroundColor.b
    );
    hemiLight.intensity = atmo.hemiIntensity;
    syncPainterlyUniforms(painterlyUniforms, atmo);

    sunLight.color.setRGB(atmo.sunColor.r, atmo.sunColor.g, atmo.sunColor.b);
    sunLight.intensity = atmo.sunIntensity;

    moonLight.intensity = atmo.moonIntensity;
    moonLight.position.set(
      _carPos.x + atmo.moonDirection.x * 90,
      _carPos.y + Math.max(16, atmo.moonDirection.y * 90),
      _carPos.z + atmo.moonDirection.z * 90
    );

    // Matte storybook surfaces: keep the neutral room IBL low so it does not
    // wash the saturated palette toward grey; sun + hemisphere do the work.
    scene.environmentIntensity = 0.08 + atmo.daylightFactor * 0.14;
    if (Math.abs(atmo.daylightFactor - storybookFilterDaylight) > 0.02) {
      storybookFilterDaylight = atmo.daylightFactor;
      renderer.domElement.style.filter = storybookCanvasFilter(storybookFilterDaylight);
    }

    // Sky & clouds update is synced right after camera orientation so shooting stars align cleanly ahead

    // --- Camera Choreography ---
    const isProceduralForwardOnly =
      activeTrack.routeId === 'procedural' && !freeCamEnabled && !noclipEnabled;
    if ((freeCamEnabled || noclipEnabled) && freeCamState) {
      // Free-Fly World Camera (Key '3') & Noclip Camera (Key '4'):
      // In Noclip mode, omit groundHeightAt so the camera can fly unobstructed anywhere without terrain clamping.
      const freeMove = readFreeCamInput();
      freeCamState = stepFreeCamState(
        freeCamState,
        freeMove,
        dt,
        noclipEnabled ? undefined : worldFlora.sampleTerrainMeshHeight
      );
      const freePose = computeFreeCamPose(freeCamState);
      const freeTargetFov = Math.max(58, Math.min(92, advancedGraphics.fov));
      if (Math.abs(freeTargetFov - camera.fov) > 0.002) {
        camera.fov += (freeTargetFov - camera.fov) * (1 - Math.exp(-9 * dt));
        camera.updateProjectionMatrix();
      }
      _camCurrentPos.set(freePose.posX, freePose.posY, freePose.posZ);
      _camCurrentLook.set(freePose.lookX, freePose.lookY, freePose.lookZ);
      camera.up.set(0, 1, 0);
      camera.position.copy(_camCurrentPos);
      camera.lookAt(_camCurrentLook);
      cameraInitialized = true;
    } else if (!isProceduralForwardOnly && (phase === 'title' || cameraMode === 'showcase')) {
      // Live World Scenic Valley Flyover (Title Screen & in-game Showcase camera):
      // smoothly orbits around the cyclist while staying strictly upright and above terrain at every heading!
      const showcasePose = computeShowcaseCameraPose(
        vehicleState.x,
        vehicleVisualY,
        vehicleState.z,
        vehicleState.heading,
        elapsedSeconds,
        activeTrack.groundHeightAt
      );
      _camTargetPos.set(showcasePose.posX, showcasePose.posY, showcasePose.posZ);
      _camLookAt.set(showcasePose.lookX, showcasePose.lookY, showcasePose.lookZ);

      const showcaseTargetFov = computeCameraTargetFov(
        advancedGraphics.fov,
        cameraMode,
        phase,
        0,
        activeTrack.routeId
      );
      if (!cameraInitialized) {
        camera.fov = showcaseTargetFov;
        camera.updateProjectionMatrix();
      } else if (Math.abs(showcaseTargetFov - camera.fov) > 0.002) {
        camera.fov += (showcaseTargetFov - camera.fov) * (1 - Math.exp(-9 * dt));
        camera.updateProjectionMatrix();
      }

      const camFinite =
        Number.isFinite(_camCurrentPos.x) &&
        Number.isFinite(_camCurrentPos.y) &&
        Number.isFinite(_camCurrentPos.z) &&
        Number.isFinite(_camCurrentLook.x) &&
        Number.isFinite(_camCurrentLook.y) &&
        Number.isFinite(_camCurrentLook.z);
      if (!cameraInitialized || !camFinite) {
        _camCurrentPos.copy(_camTargetPos);
        _camCurrentLook.copy(_camLookAt);
        cameraInitialized = true;
      } else {
        const kPos = 1 - Math.exp(-5.8 * dt);
        const kLook = 1 - Math.exp(-6.5 * dt);
        _camCurrentPos.lerp(_camTargetPos, kPos);
        _camCurrentLook.lerp(_camLookAt, kLook);
      }
      // Keep camera.up strictly world +Y and never overwrite Euler rotation.z (which flips upside-down facing +Z!)
      camera.up.set(0, 1, 0);
      camera.position.copy(_camCurrentPos);
      camera.lookAt(_camCurrentLook);
    } else if (!isProceduralForwardOnly && cameraMode === 'orbit') {
      // Free Orbit Camera: mouse/touch drag rotates 360° around cyclist, wheel/pinch zooms in & out
      orbitState = stepOrbitCameraState(orbitState, dt);
      const orbitPose = computeOrbitCameraPose(
        vehicleState.x,
        vehicleVisualY,
        vehicleState.z,
        vehicleState.heading,
        orbitState,
        activeTrack.groundHeightAt
      );
      const orbitTargetFov = computeCameraTargetFov(
        advancedGraphics.fov,
        cameraMode,
        phase,
        0,
        activeTrack.routeId
      );
      if (Math.abs(orbitTargetFov - camera.fov) > 0.002) {
        camera.fov += (orbitTargetFov - camera.fov) * (1 - Math.exp(-8 * dt));
        camera.updateProjectionMatrix();
      }

      _camCurrentPos.set(orbitPose.posX, orbitPose.posY, orbitPose.posZ);
      _camCurrentLook.set(orbitPose.lookX, orbitPose.lookY, orbitPose.lookZ);
      camera.up.set(0, 1, 0);
      camera.position.copy(_camCurrentPos);
      camera.lookAt(_camCurrentLook);
    } else {
      // Playing or Paused (or Procedural 85° Forward-Only mode): First-Person Rider, Over-the-Shoulder, or Chase Cam
      _forwardVec.set(Math.sin(vehicleState.heading), 0, Math.cos(vehicleState.heading));
      _rightVec.set(-_forwardVec.z, 0, _forwardVec.x);

      // Subtle dynamic FOV widening at aero sprint pace around the user's configured base FoV (or locked 85° on procedural)
      const speedFrac = Math.min(1, Math.abs(vehicleState.speed) / 19.5);
      const targetFov = computeCameraTargetFov(
        advancedGraphics.fov,
        cameraMode,
        phase,
        speedFrac,
        activeTrack.routeId
      );
      if (!cameraInitialized) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      } else if (Math.abs(targetFov - camera.fov) > 0.002) {
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
        camera.updateProjectionMatrix();
      }

      // Speed-scaled camera shake (road buzz, aero buffeting, cadence bob, trauma & off-road rumble)
      const shakeX = rideFeel.camShakeX;
      const shakeY = rideFeel.camShakeY;
      const shakeRoll = rideFeel.camShakeRoll;

      if (cameraMode === 'cockpit' || cameraMode === 'knees' || cameraMode === 'hood') {
        const isCockpitLike = cameraMode === 'cockpit' || cameraMode === 'knees';
        const anchor = isCockpitLike
          ? vehicleRig.cockpitCameraAnchor
          : vehicleRig.hoodCameraAnchor;

        _localOffset.copy(anchor);
        _localOffset.x += shakeX;
        _localOffset.y += shakeY;
        _camTargetPos.copy(_localOffset).applyMatrix4(vehicleRig.root.matrixWorld);

        // Look smoothly down the lane & slightly into turns
        const lookAheadDist = 24;
        const turnLookShift = -vehicleState.steerAngle * 4.5;
        const pitchDrop = isCockpitLike ? -5.4 : -1.85;
        _camLookAt.set(
          _camTargetPos.x + _forwardVec.x * lookAheadDist + _rightVec.x * turnLookShift,
          _camTargetPos.y + Math.sin(vehicleState.pitch) * lookAheadDist + pitchDrop,
          _camTargetPos.z + _forwardVec.z * lookAheadDist + _rightVec.z * turnLookShift
        );

        camera.up.set(0, 1, 0);
        camera.position.copy(_camTargetPos);
        camera.lookAt(_camLookAt);
        // Subtle natural banking roll into turns + speed/cadence micro-roll
        camera.rotateZ(
          -vehicleState.roll * (isCockpitLike ? 0.55 : 0.25) - shakeRoll
        );
      } else {
        // Chase Cam behind cyclist with smooth exponential damping, terrain clearance & subtle speed shake
        const chasePose = computeChaseCameraPose(
          vehicleState.x,
          vehicleVisualY,
          vehicleState.z,
          vehicleState.heading,
          shakeX,
          shakeY,
          activeTrack.groundHeightAt
        );
        _camTargetPos.set(chasePose.posX, chasePose.posY, chasePose.posZ);
        _camLookAt.set(chasePose.lookX, chasePose.lookY, chasePose.lookZ);

        const camFinite =
          Number.isFinite(_camCurrentPos.x) &&
          Number.isFinite(_camCurrentPos.y) &&
          Number.isFinite(_camCurrentPos.z) &&
          Number.isFinite(_camCurrentLook.x) &&
          Number.isFinite(_camCurrentLook.y) &&
          Number.isFinite(_camCurrentLook.z);
        if (!cameraInitialized || !camFinite) {
          _camCurrentPos.copy(_camTargetPos);
          _camCurrentLook.copy(_camLookAt);
          cameraInitialized = true;
        } else {
          const dampPos = 1 - Math.exp(-8.5 * dt);
          const dampLook = 1 - Math.exp(-10 * dt);
          _camCurrentPos.lerp(_camTargetPos, dampPos);
          _camCurrentLook.lerp(_camLookAt, dampLook);
          const curFloor = activeTrack.groundHeightAt(_camCurrentPos.x, _camCurrentPos.z) + 0.55;
          if (Number.isFinite(curFloor) && _camCurrentPos.y < curFloor) {
            _camCurrentPos.y = curFloor;
          }
        }

        camera.up.set(0, 1, 0);
        camera.position.copy(_camCurrentPos);
        camera.lookAt(_camCurrentLook);
        camera.rotateZ(-shakeRoll);
      }
    }

    // Sync 3D spatial audio listener, sun flare & distance-based fog shader uniforms to rendered camera pose
    camera.updateMatrixWorld();
    syncFrozenLodCameraUniforms(noclipEnabled, camera, _frozenNoclipCamPos);
    sunFlare.update(env.weather, atmo, camera, camera.aspect, activeTrack);
    camera.getWorldPosition(_camWorldPos);
    const distanceFogParams = computeDistanceFogParams(atmo, env.weather, env.timeOfDay);
    syncDistanceFogUniforms(
      distanceFogUniforms,
      distanceFogParams,
      noclipEnabled ? _frozenNoclipCamPos.y : _camWorldPos.y
    );
    camera.getWorldDirection(_camWorldForward);
    _camWorldUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    vehicleRig.getFrontLightWorldRay(_bikeLightPos, _bikeLightDir);

    // Light-space texel-snapped directional shadow rig shifted 12m ahead along active camera view
    // (Frozen in place during Noclip so shadow maps never re-render or shift as you fly around)
    if (!noclipEnabled) {
      _shadowFwdXZ.x = _camWorldForward.x;
      _shadowFwdXZ.z = _camWorldForward.z;
      computeSnappedShadowRig(
        freeCamEnabled ? _camWorldPos : _carPos,
        _shadowFwdXZ,
        atmo.sunDirection,
        activeShadowSpan,
        currentGraphics.shadowMapSize,
        _shadowRig
      );
      sunLight.position.set(
        _shadowRig.lightX,
        Math.max(_shadowRig.targetY + 12, _shadowRig.lightY),
        _shadowRig.lightZ
      );
      sunLight.target.position.set(_shadowRig.targetX, _shadowRig.targetY, _shadowRig.targetZ);
      sunLight.target.updateMatrixWorld();

      if (renderer.shadowMap.enabled) {
        const movedTexel =
          _shadowRig.texelU !== lastShadowTexelU || _shadowRig.texelV !== lastShadowTexelV;
        const sunMoved =
          Math.abs(atmo.sunDirection.x - lastShadowSunX) > 0.002 ||
          Math.abs(atmo.sunDirection.y - lastShadowSunY) > 0.002;
        if (forceShadowRefresh || sunMoved) {
          renderer.shadowMap.needsUpdate = true;
          forceShadowRefresh = false;
          lastShadowTexelU = _shadowRig.texelU;
          lastShadowTexelV = _shadowRig.texelV;
          lastShadowCarX = _carPos.x;
          lastShadowCarZ = _carPos.z;
          lastShadowSunX = atmo.sunDirection.x;
          lastShadowSunY = atmo.sunDirection.y;
          shadowMoveFrameCounter = 0;
        } else if (
          movedTexel ||
          ((phase === 'playing' || phase === 'title') && Math.abs(vehicleState.speed) > 0.05)
        ) {
          shadowMoveFrameCounter++;
          const dx = _carPos.x - lastShadowCarX;
          const dz = _carPos.z - lastShadowCarZ;
          const movedDistSq = dx * dx + dz * dz;
          // Refresh immediately on large texel jumps (>= 8 texels) or adaptively at 30 Hz / 0.15m movement
          const texelJump =
            Math.abs(_shadowRig.texelU - lastShadowTexelU) >= 8 ||
            Math.abs(_shadowRig.texelV - lastShadowTexelV) >= 8;
          if (texelJump || (movedDistSq >= 0.0225 && shadowMoveFrameCounter % 2 === 0)) {
            renderer.shadowMap.needsUpdate = true;
            lastShadowTexelU = _shadowRig.texelU;
            lastShadowTexelV = _shadowRig.texelV;
            lastShadowCarX = _carPos.x;
            lastShadowCarZ = _carPos.z;
          }
        }
      }
    }

    if (measurePerf) {
      const now = performance.now();
      cpuPhysicsMs = now - tMark;
      tMark = now;
    }

    // Update volumetric sky, clouds, rain/snowfall & 30-min night shooting stars aligned with viewer heading
    // (Skipped during Noclip so sky particles, rain, and clouds stay completely frozen)
    if (!noclipEnabled) {
      skyWeather.update(
        simPaused ? 0 : dt,
        elapsedSeconds,
        atmo,
        freeCamEnabled ? _camWorldPos : _carPos,
        vehicleState.speed,
        env.weather,
        env.timeOfDay,
        _camWorldForward,
        lightningFlash
      );
    }
    if (measurePerf) {
      const now = performance.now();
      cpuSkyMs = now - tMark;
      tMark = now;
    }

    // Update speed- and weather-scaled tire water/dirt/mud/snow spray particles behind the tires
    if (!noclipEnabled) {
      tireSpray.update({
        dt: simPaused ? 0 : dt,
        vehicleX: vehicleState.x,
        vehicleY: vehicleVisualY,
        vehicleZ: vehicleState.z,
        heading: vehicleState.heading,
        speedMs: vehicleState.speed,
        steerAngle: vehicleState.steerAngle,
        onRoad: vehicleState.onRoad,
        distanceFromRoadCenter: vehicleRoadDistance,
        weather: env.weather,
        routeId: activeTrack.routeId,
        atmo,
        cameraQuaternion: camera.quaternion,
        active: phase === 'playing' || phase === 'title',
      });
    }
    if (measurePerf) {
      const now = performance.now();
      cpuSprayMs = now - tMark;
      tMark = now;
    }

    // Update wind-swaying flora, dynamic rain puddles, asphalt wear & bike-light-reactive cat-eye studs.
    // Skipped completely during Noclip so road drawRange, FOV-culled chunks, cat-eyes, and particles
    // remain frozen at the exact snapshot when Noclip (Key '4') was activated.
    if (!noclipEnabled) {
      worldFlora.update(
        elapsedSeconds,
        atmo.windStrength,
        atmo.roadWetness,
        Math.max(nightBacklight, env.weather === 'fog' ? 0.55 : 0),
        env.weather,
        simPaused ? 0 : dt,
        atmo,
        freeCamEnabled ? _camWorldPos : _carPos,
        lightActive,
        _camWorldPos,
        _camWorldForward,
        env.timeOfDay,
        _bikeLightPos,
        _bikeLightDir,
        vehicleState.heading,
        freeCamEnabled
      );
      ambientLife.update(
        elapsedSeconds,
        simPaused ? 0 : dt,
        atmo,
        env.weather,
        freeCamEnabled ? _camWorldPos : _carPos,
        vehicleState.heading
      );
      if (downtownCity) {
        downtownCity.update(Math.max(nightBacklight, env.weather === 'fog' ? 0.45 : 0));
      }
      if (coastalLandmarks) {
        coastalLandmarks.update(
          elapsedSeconds,
          Math.max(nightBacklight, env.weather === 'fog' ? 0.45 : 0)
        );
      }
      if (winterLandmarks) {
        winterLandmarks.update(
          elapsedSeconds,
          simPaused ? 0 : dt,
          Math.max(nightBacklight, env.weather === 'fog' ? 0.45 : 0),
          atmo.windStrength
        );
      }
      if (kaykitForest) {
        kaykitForest.updateFovCulling(_carPos.x, _carPos.z, vehicleState.heading, freeCamEnabled);
      }
    }
    if (measurePerf) {
      const now = performance.now();
      cpuFloraMs = now - tMark;
      tMark = now;
    }

    _listenerPose.x = _camWorldPos.x;
    _listenerPose.y = _camWorldPos.y;
    _listenerPose.z = _camWorldPos.z;
    _listenerPose.forwardX = _camWorldForward.x;
    _listenerPose.forwardY = _camWorldForward.y;
    _listenerPose.forwardZ = _camWorldForward.z;
    _listenerPose.upX = _camWorldUp.x;
    _listenerPose.upY = _camWorldUp.y;
    _listenerPose.upZ = _camWorldUp.z;

    if (!noclipEnabled) {
      audio.update({
        rpm: vehicleState.rpm,
        cadenceRpm: vehicleState.cadenceRpm,
        speedMs: vehicleState.speed,
        throttle:
          (activeDrivenPowerWatts !== undefined && activeDrivenPowerWatts > 1) ||
          (externalPowerWatts !== null && externalPowerWatts > 1)
            ? 1
            : input.throttle,
        gearRatio: vehicleState.gearRatio,
        virtualGear: vehicleState.virtualGear,
        rainIntensity: atmo.rainIntensity,
        onRoad: vehicleState.onRoad,
        timeOfDay: env.timeOfDay,
        weather: env.weather,
        windStrength: atmo.windStrength,
        daylightFactor: atmo.daylightFactor,
        routeId: activeTrack.routeId,
        dt: simPaused ? 0 : dt,
        elapsed: elapsedSeconds,
        listener: _listenerPose,
      });
    }
    if (measurePerf) {
      const now = performance.now();
      cpuAudioMs = now - tMark;
      tMark = now;
    }

    motionBlur.update(
      simPaused ? 0 : dt,
      noclipEnabled ? 0 : vehicleState.speed,
      vehicleState.steerAngle,
      cameraMode,
      phase,
      elapsedSeconds,
      camera.aspect
    );
    skyWeather.renderClouds(
      renderer,
      camera,
      frameDeltaMs,
      simPaused ? 0 : rawDt,
      benchmark.running || simPaused
    );
    motionBlur.render();
    if (measurePerf) {
      cpuRenderMs = performance.now() - tMark;
      perfTracker.recordFrame(
        frameDeltaMs,
        cpuPhysicsMs,
        cpuSkyMs,
        cpuFloraMs,
        cpuSprayMs,
        cpuAudioMs,
        cpuRenderMs
      );
      stepBenchmarkFrame(frameDeltaMs);
      perfEmitAccum += rawDt;
      if (perfEmitAccum >= 0.22) {
        perfEmitAccum = 0;
        callbacks.onPerfUpdate?.(buildPerfSnapshot());
      }
    }

    // Zero-GC rolling FPS counter (~2.8 Hz updates so UI stays decoupled from render loop)
    fpsFrames++;
    const fpsElapsedMs = nowMs - fpsWindowStartMs;
    if (fpsElapsedMs >= 350) {
      const measuredFps = Math.max(1, Math.round((fpsFrames * 1000) / fpsElapsedMs));
      callbacks.onFpsUpdate?.(measuredFps);
      fpsFrames = 0;
      fpsWindowStartMs = nowMs;
    }

    // Throttle React HUD updates to ~10 Hz so React reconciliation stays decoupled from render loop
    hudAccum += dt;
    if (hudAccum >= 0.1) {
      hudAccum = 0;
      callbacks.onHudUpdate(computeHudSnapshot(lightActive));
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else if (advancedGraphics.uncappedFps && !document.hidden && phase === 'playing') {
      // Uncapped setTimeout(0) strictly during active riding so Title & Pause keep full UI/preload responsiveness
      timerId = window.setTimeout(tick, 0);
    } else {
      rafId = requestAnimationFrame(tick);
    }
  }

  function snapFollowCamera() {
    if (phase === 'title' || cameraMode === 'showcase') {
      const pose = computeShowcaseCameraPose(
        vehicleState.x,
        vehicleVisualY,
        vehicleState.z,
        vehicleState.heading,
        elapsedSeconds,
        activeTrack.groundHeightAt
      );
      _camCurrentPos.set(pose.posX, pose.posY, pose.posZ);
      _camCurrentLook.set(pose.lookX, pose.lookY, pose.lookZ);
      cameraInitialized = true;
    } else if (cameraMode === 'chase') {
      const pose = computeChaseCameraPose(
        vehicleState.x,
        vehicleVisualY,
        vehicleState.z,
        vehicleState.heading,
        0,
        0,
        activeTrack.groundHeightAt
      );
      _camCurrentPos.set(pose.posX, pose.posY, pose.posZ);
      _camCurrentLook.set(pose.lookX, pose.lookY, pose.lookZ);
      cameraInitialized = true;
    } else if (cameraMode === 'orbit') {
      const pose = computeOrbitCameraPose(
        vehicleState.x,
        vehicleVisualY,
        vehicleState.z,
        vehicleState.heading,
        orbitState,
        activeTrack.groundHeightAt
      );
      _camCurrentPos.set(pose.posX, pose.posY, pose.posZ);
      _camCurrentLook.set(pose.lookX, pose.lookY, pose.lookZ);
      cameraInitialized = true;
    } else {
      cameraInitialized = false;
    }
  }

  // Kick off initial HUD snapshot & render loop (Stage 1 displays the route on Title Screen first),
  // then schedule Stage 2 route-specific packs & landmarks right after Title Screen paints.
  callbacks.onHudUpdate(computeHudSnapshot(false));
  tick();
  scheduleRouteSpecificLoad();

  return {
    setPhase: (nextPhase: GamePhase) => {
      const prevPhase = phase;
      phase = nextPhase;
      forceShadowRefresh = true;
      if (prevPhase !== nextPhase) {
        skyWeather.invalidateCloudHistory();
      }
      audio.setPaused(nextPhase !== 'playing' || noclipEnabled);
      if (nextPhase === 'title' && prevPhase !== 'title') {
        cameraInitialized = false;
      }
      if (nextPhase !== 'playing') {
        activeOrbitPointers.clear();
      }
      syncOrbitCursor();
      if (nextPhase === 'playing') {
        clearInputs();
        if (prevPhase === 'title') {
          snapFollowCamera();
        }
      }
    },
    setEnvironment: (nextEnv: EnvironmentSettings) => {
      env = { ...nextEnv };
      forceShadowRefresh = true;
      const atmo = computeAtmosphere(env.timeOfDay, env.weather, lightningFlash);
      const lightOn = env.lightOverride !== null ? env.lightOverride : atmo.autoLight;
      callbacks.onHudUpdate(computeHudSnapshot(lightOn));
    },
    setTrack: (nextTrack: TrackData, options?: SetTrackOptions) => {
      const preserveRideStats = Boolean(options?.preserveRideStats);
      const preserveSpeed = Boolean(options?.preserveSpeed);
      const prevVehicle = vehicleState;

      activeTrack = nextTrack;
      skyWeather.setBiome(activeTrack.biome);
      skyWeather.invalidateCloudHistory();

      // Dispose & rebuild world flora, ambient life, and AI peloton cleanly without tearing down WebGL
      scene.remove(worldFlora.group);
      worldFlora.dispose();
      worldFlora = createWorldFloraSystem(activeTrack, textures, currentGraphics);
      applyWorldShaders(worldFlora.group);
      scene.add(worldFlora.group);

      scene.remove(ambientLife.group);
      ambientLife.dispose();
      ambientLife = createAmbientLifeSystem(
        activeTrack,
        textures,
        currentGraphics,
        worldFlora.sampleTerrainMeshHeight
      );
      applyWorldShaders(ambientLife.group);
      scene.add(ambientLife.group);

      // Reposition shared universal peloton riders without tearing down & rebuilding shared meshes
      pelotonRiders = createInitialPeloton(activeTrack);

      audio.setTreeAnchors(worldFlora.treeAnchors);
      applyPerfTogglesToScene();

      freeCamEnabled = false;
      noclipEnabled = false;
      freeCamState = null;
      syncFrozenLodCameraUniforms(false, camera, _frozenNoclipCamPos);
      workoutElapsedSec = 0;

      const freshVehicle = createInitialVehicleState(activeTrack);
      if (preserveRideStats) {
        rideStats.setRouteContext(activeTrack.routeId, true);
        vehicleState = {
          ...freshVehicle,
          distanceMeters: prevVehicle.distanceMeters,
          elevationGainMeters: prevVehicle.elevationGainMeters,
          lapTime: prevVehicle.lapTime,
          speed: preserveSpeed ? Math.max(0, prevVehicle.speed) : 0,
        };
      } else {
        rideStats.reset(activeTrack.routeId);
        vehicleState = freshVehicle;
      }

      currentDraft = {
        draftStrength: 0,
        targetRiderId: null,
        targetRiderName: null,
        targetIndex: -1,
        distanceMeters: Infinity,
      };
      syncVehicleTransform(vehicleState);
      _carPos.set(vehicleState.x, vehicleVisualY, vehicleState.z);
      pelotonMesh.update(
        pelotonRiders,
        currentDraft,
        _carPos,
        vehicleState.heading,
        elapsedSeconds,
        renderer.shadowMap.enabled,
        activeTrack.routeId === 'procedural'
      );
      tireSpray.reset();
      cameraInitialized = false;
      snapFollowCamera();
      forceShadowRefresh = true;
      clearInputs();
      // Display the selected route immediately on Title Screen, then load route-specific files after paint
      scheduleRouteSpecificLoad();

      const atmo = computeAtmosphere(env.timeOfDay, env.weather, lightningFlash);
      const lightOn = env.lightOverride !== null ? env.lightOverride : atmo.autoLight;
      callbacks.onHudUpdate(computeHudSnapshot(lightOn));
    },
    setGraphicsQuality: (nextQuality: GraphicsQuality) => {
      if (nextQuality === currentGraphics.quality) return;
      const nextCfg = getGraphicsConfig(nextQuality);
      currentGraphics = nextCfg;
      applyRendererGraphics(nextCfg);

      // Rebuild flora, ambient life & Cotswolds walls cleanly without resetting cyclist or WebGL canvas
      scene.remove(worldFlora.group);
      worldFlora.dispose();
      worldFlora = createWorldFloraSystem(activeTrack, textures, nextCfg);
      applyWorldShaders(worldFlora.group);
      scene.add(worldFlora.group);

      scene.remove(ambientLife.group);
      ambientLife.dispose();
      ambientLife = createAmbientLifeSystem(
        activeTrack,
        textures,
        nextCfg,
        worldFlora.sampleTerrainMeshHeight
      );
      applyWorldShaders(ambientLife.group);
      scene.add(ambientLife.group);

      audio.setTreeAnchors(worldFlora.treeAnchors);
      applyPerfTogglesToScene();
      scheduleRouteSpecificLoad();
    },
    setAdvancedGraphics: (nextAdvanced: AdvancedGraphicsSettings) => {
      const prevRiderModel = advancedGraphics.riderModel;
      const prevBikeModel = advancedGraphics.bikeModel;
      const prevShadowSoftness = advancedGraphics.shadowSoftness;
      const prevAssetPackMode = advancedGraphics.assetPackMode;
      advancedGraphics = normalizeAdvancedGraphics(nextAdvanced);
      if (
        prevRiderModel !== advancedGraphics.riderModel ||
        prevBikeModel !== advancedGraphics.bikeModel ||
        prevShadowSoftness !== advancedGraphics.shadowSoftness ||
        prevAssetPackMode !== advancedGraphics.assetPackMode
      ) {
        forceShadowRefresh = true;
      }
      applyPerfTogglesToScene();
      if (perfOpen) {
        callbacks.onPerfUpdate?.(buildPerfSnapshot());
      }
    },
    setRiderProfile: (nextProfile: RiderProfileSettings) => {
      riderProfile = normalizeRiderProfile(nextProfile);
      const atmo = computeAtmosphere(env.timeOfDay, env.weather, lightningFlash);
      const lightOn = env.lightOverride !== null ? env.lightOverride : atmo.autoLight;
      callbacks.onHudUpdate(computeHudSnapshot(lightOn));
    },
    setCameraMode: (mode: CameraMode) => {
      if (cameraMode !== mode) {
        skyWeather.invalidateCloudHistory();
      }
      cameraMode = mode;
      activeOrbitPointers.clear();
      syncOrbitCursor();
      snapFollowCamera();
    },
    setFreeCamEnabled: (enabled: boolean) => {
      if (freeCamEnabled === enabled && (!enabled || !noclipEnabled)) return;
      const wasNoclip = noclipEnabled;
      freeCamEnabled = enabled;
      if (enabled && noclipEnabled) {
        noclipEnabled = false;
        syncFrozenLodCameraUniforms(false, camera, _frozenNoclipCamPos);
        audio.setPaused(phase !== 'playing');
      }
      clearInputs();
      activeOrbitPointers.clear();
      if (enabled) {
        if (!wasNoclip || !freeCamState) {
          camera.updateMatrixWorld();
          camera.getWorldPosition(_camWorldPos);
          camera.getWorldDirection(_camWorldForward);
          freeCamState = createFreeCamStateFromPose(
            _camWorldPos.x,
            _camWorldPos.y,
            _camWorldPos.z,
            _camWorldForward.x,
            _camWorldForward.y,
            _camWorldForward.z
          );
        }
      } else if (!noclipEnabled) {
        freeCamState = null;
        snapFollowCamera();
      }
      skyWeather.invalidateCloudHistory();
      forceShadowRefresh = true;
      syncOrbitCursor();
    },
    isFreeCamEnabled: () => freeCamEnabled,
    setNoclipEnabled: (enabled: boolean) => {
      if (noclipEnabled === enabled && (!enabled || !freeCamEnabled)) return;
      const wasFreeCam = freeCamEnabled;
      noclipEnabled = enabled;
      if (enabled && freeCamEnabled) {
        freeCamEnabled = false;
      }
      clearInputs();
      activeOrbitPointers.clear();
      if (enabled) {
        camera.updateMatrixWorld();
        camera.getWorldPosition(_camWorldPos);
        camera.getWorldDirection(_camWorldForward);
        // Freeze the texture/detail LOD anchor at the exact camera world position when Noclip is entered
        _frozenNoclipCamPos.copy(_camWorldPos);
        syncFrozenLodCameraUniforms(true, camera, _frozenNoclipCamPos);
        if (!wasFreeCam || !freeCamState) {
          freeCamState = createFreeCamStateFromPose(
            _camWorldPos.x,
            _camWorldPos.y,
            _camWorldPos.z,
            _camWorldForward.x,
            _camWorldForward.y,
            _camWorldForward.z
          );
        }
        audio.setPaused(true);
      } else {
        syncFrozenLodCameraUniforms(false, camera, _frozenNoclipCamPos);
        audio.setPaused(phase !== 'playing');
        if (!freeCamEnabled) {
          freeCamState = null;
          snapFollowCamera();
        }
        skyWeather.invalidateCloudHistory();
        forceShadowRefresh = true;
      }
      syncOrbitCursor();
    },
    isNoclipEnabled: () => noclipEnabled,
    getFreeCamSpeed: () => (freeCamState ? Math.round(freeCamState.speed) : 24),
    getRideStats: () => rideStats.getSnapshot(),
    resetRideStats: () => {
      rideStats.reset(activeTrack.routeId);
    },
    setMuted: (muted: boolean) => {
      audio.setMuted(muted);
    },
    shiftGearUp: () => drivetrain.shiftUp(),
    shiftGearDown: () => drivetrain.shiftDown(),
    setVirtualGear: (gear: number) => drivetrain.setGear(gear),
    getGearInfo: () => drivetrain.getGearInfo(),
    getTrainerCommandState: () => ({ ...vehicleState.trainerCommand }),
    setPowerMeterInput: (watts: number | null, cadenceRpm: number | null = null) => {
      externalPowerWatts = watts !== null && Number.isFinite(watts) ? Math.max(0, watts) : null;
      externalCadenceRpm =
        cadenceRpm !== null && Number.isFinite(cadenceRpm) ? Math.max(0, cadenceRpm) : null;
    },
    skipWorkoutInterval: (delta: -1 | 1) => {
      if (activeTrack.routeId !== 'test' || !activeTrack.workoutProfile) return;
      const sections = activeTrack.workoutProfile.sections;
      if (sections.length === 0) return;
      const curState = getActiveWorkoutState();
      const curSecIdx = curState ? curState.sectionIndex : 0;
      const targetIdx = Math.max(0, Math.min(sections.length - 1, curSecIdx + delta));
      const targetSection = sections[targetIdx];
      workoutElapsedSec = targetSection.startSec;

      const samplePt = activeTrack.sampleTrackAtS(targetSection.startDistanceM);
      const nextWorkoutState = getActiveWorkoutState();
      const pbConfig = riderProfileToPowerBalanceConfig(riderProfile);
      const steadySpeed = nextWorkoutState
        ? getSteadyStateSpeedMs(
            nextWorkoutState.targetWatts,
            applyTrainerDifficultyToGrade(
              nextWorkoutState.targetGradePercent,
              riderProfile.trainerDifficultyPct / 100
            ),
            pbConfig
          )
        : 0;

      vehicleState = {
        ...vehicleState,
        x: samplePt.x,
        y: samplePt.y,
        z: samplePt.z,
        heading: Math.atan2(samplePt.tx, samplePt.tz),
        speed: steadySpeed,
        lateralSpeed: 0,
        steerAngle: 0,
        wheelTurn: 0,
        pitch: Math.atan(samplePt.slope),
        roll: 0,
        trackS: samplePt.s,
        zoneName: nextWorkoutState
          ? `${nextWorkoutState.zoneId} · ${nextWorkoutState.sectionTitle}`
          : targetSection.title,
        trauma: 0,
      };
      syncVehicleTransform(vehicleState);
      snapFollowCamera();
      forceShadowRefresh = true;

      const atmo = computeAtmosphere(env.timeOfDay, env.weather, lightningFlash);
      const lightOn = env.lightOverride !== null ? env.lightOverride : atmo.autoLight;
      callbacks.onHudUpdate(computeHudSnapshot(lightOn));
    },
    setWorkoutErgAuto: (enabled: boolean) => {
      workoutErgAuto = Boolean(enabled);
      const atmo = computeAtmosphere(env.timeOfDay, env.weather, lightningFlash);
      const lightOn = env.lightOverride !== null ? env.lightOverride : atmo.autoLight;
      callbacks.onHudUpdate(computeHudSnapshot(lightOn));
    },
    resetVehicle: (fullLapReset = false) => {
      if (fullLapReset) {
        drivetrain.reset();
        workoutElapsedSec = 0;
        rideStats.reset(activeTrack.routeId);
        vehicleState = createInitialVehicleState(activeTrack);
        pelotonRiders = createInitialPeloton(activeTrack);
        currentDraft = {
          draftStrength: 0,
          targetRiderId: null,
          targetRiderName: null,
          targetIndex: -1,
          distanceMeters: Infinity,
        };
      } else {
        // Recover neatly onto the nearest road centerline facing forward
        const road = activeTrack.queryRoad(vehicleState.x, vehicleState.z);
        vehicleState = {
          ...vehicleState,
          x: road.centerX,
          y: road.centerY,
          z: road.centerZ,
          heading: Math.atan2(road.tx, road.tz),
          speed: 0,
          lateralSpeed: 0,
          steerAngle: 0,
          wheelTurn: 0,
          pitch: 0,
          roll: 0,
          trauma: 0,
        };
      }
      syncVehicleTransform(vehicleState);
      snapFollowCamera();
      tireSpray.reset();
      forceShadowRefresh = true;
      clearInputs();
    },
    prewarmAudio: () => {
      audio.prewarm();
    },
    unlockAudio: () => {
      audio.unlock();
    },
    getRouteLoadState: () => ({ ...routeLoadState }),
    setPerfAnalyzerOpen: (open: boolean) => {
      perfOpen = open;
      if (open) {
        perfEmitAccum = 0;
        callbacks.onPerfUpdate?.(buildPerfSnapshot());
      } else {
        if (flickerDebugEnabled) {
          flickerDebugEnabled = false;
          worldFlora.setFlickerDebugEnabled(false);
        }
        if (benchmark.running) {
          benchmark.running = false;
          perfToggles = { ...benchmark.savedToggles };
          applyPerfTogglesToScene();
        }
      }
    },
    setFlickerDebugEnabled: (enabled: boolean) => {
      flickerDebugEnabled = enabled;
      worldFlora.setFlickerDebugEnabled(enabled);
      if (perfOpen) {
        callbacks.onPerfUpdate?.(buildPerfSnapshot());
      }
    },
    setPerfFeatureToggle: (key: PerfFeatureKey, enabled: boolean) => {
      if (benchmark.running) return;
      perfToggles = { ...perfToggles, [key]: enabled };
      applyPerfTogglesToScene();
      perfTracker.reset();
      callbacks.onPerfUpdate?.(buildPerfSnapshot());
    },
    resetPerfFeatureToggles: () => {
      if (benchmark.running) return;
      perfToggles = createDefaultPerfToggles();
      applyPerfTogglesToScene();
      perfTracker.reset();
      callbacks.onPerfUpdate?.(buildPerfSnapshot());
    },
    runPerfBenchmark: () => {
      if (benchmark.running) return;
      perfOpen = true;
      benchmark.savedToggles = { ...perfToggles };
      benchmark.running = true;
      benchmark.stepIndex = -1;
      benchmark.stepFrames = 0;
      benchmark.frameTimeSum = 0;
      benchmark.drawCallsSum = 0;
      benchmark.trianglesSum = 0;
      benchmark.measuredSamples = 0;
      benchmark.rawSamples = [];
      perfToggles = createDefaultPerfToggles();
      applyPerfTogglesToScene();
      callbacks.onPerfUpdate?.(buildPerfSnapshot());
    },
    exportGlb: async (target: ExportTargetId) => {
      const filename = buildExportFilename(target, {
        routeId: activeTrack.routeId,
        bikeModel: advancedGraphics.bikeModel,
        riderModel: advancedGraphics.riderModel,
      });

      let exportRoot: THREE.Group;
      if (target === 'bike-rider') {
        exportRoot = vehicleRig.buildExportClone(true);
      } else if (target === 'bike-only') {
        exportRoot = vehicleRig.buildExportClone(false);
      } else if (target === 'peloton') {
        exportRoot = buildSanitizedExportRoot([pelotonMesh.group], {
          rootName: `Peloton_${activeTrack.routeId}`,
        });
      } else {
        const worldRoots: THREE.Object3D[] = [worldFlora.group, ambientLife.group];
        if (downtownCity && downtownCity.group.visible) worldRoots.push(downtownCity.group);
        if (coastalLandmarks && coastalLandmarks.group.visible) {
          worldRoots.push(coastalLandmarks.group);
        }
        if (winterLandmarks && winterLandmarks.group.visible) {
          worldRoots.push(winterLandmarks.group);
        }
        if (kaykitForest && kaykitForest.group.visible) worldRoots.push(kaykitForest.group);
        exportRoot = buildSanitizedExportRoot(worldRoots, {
          rootName: `World_${activeTrack.routeId}`,
        });
      }

      const bytes = await exportObjectToGlbBytes(exportRoot);
      triggerGlbDownload(bytes, filename);
      return { filename, byteLength: bytes.byteLength };
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(routeLoadRafA);
      cancelAnimationFrame(routeLoadRafB);
      clearTimeout(timerId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointerdown', onOrbitPointerDown);
      renderer.domElement.removeEventListener('pointermove', onOrbitPointerMove);
      renderer.domElement.removeEventListener('pointerup', onOrbitPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onOrbitPointerUp);
      renderer.domElement.removeEventListener('wheel', onOrbitWheel);
      renderer.domElement.removeEventListener('dblclick', onOrbitDoubleClick);
      renderer.domElement.removeEventListener('contextmenu', onOrbitContextMenu);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      resizeObserver.disconnect();
      audio.dispose();
      skyWeather.dispose();
      tireSpray.dispose();
      sunFlare.dispose();
      kaykitForest?.dispose();
      downtownCity?.dispose();
      coastalLandmarks?.dispose();
      winterLandmarks?.dispose();
      worldFlora.dispose();
      ambientLife.dispose();
      pelotonMesh.dispose();
      vehicleRig.dispose();
      textures.dispose();
      envTex.dispose();
      motionBlur.dispose();
      renderer.dispose();
    },
  };
}
