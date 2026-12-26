import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdvancedGraphicsModal } from './components/AdvancedGraphicsModal';
import { CinemaLetterbox } from './components/CinemaLetterbox';
import { DrivingHud } from './components/DrivingHud';
import { EndRideConfirmModal, RideSummaryModal } from './components/EndRideModals';
import { FreeCamHud } from './components/FreeCamHud';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PauseModal } from './components/PauseModal';
import { PerformanceAnalyzer } from './components/PerformanceAnalyzer';
import type { TelemetrySample } from './components/TelemetryGraph';
import { TitleOverlay } from './components/TitleOverlay';
import { WorkoutManagerModal } from './components/WorkoutManagerModal';
import {
  DEFAULT_ROUTE_ID,
  getBiomeDefinition,
  isRouteId,
} from './game/biomes';
import { CAMERA_SEQUENCE } from './game/cameraModel';
import { createDrivingGameEngine, type DrivingGameEngine } from './game/engine';
import type { ExportTargetId } from './game/exporter';
import type { PerfFeatureKey, PerfSnapshot } from './game/perfProfiler';
import type { RideStatsSnapshot } from './game/rideStats';
import {
  DEFAULT_ADVANCED_GRAPHICS,
  DEFAULT_BLOOM_INTENSITY,
  DEFAULT_GRAPHICS_QUALITY,
  getDefaultRiderModelForQuality,
  isGraphicsQuality,
  normalizeAdvancedGraphics,
} from './game/graphics';
import {
  DEFAULT_RIDER_PROFILE,
  normalizeRiderProfile,
  riderProfileToPowerBalanceConfig,
} from './game/riderProfile';
import { createTrackData } from './game/track';
import {
  loadCustomWorkouts,
  loadSelectedWorkoutId,
  resolveWorkoutById,
  saveCustomWorkouts,
  saveSelectedWorkoutId,
} from './game/workoutLibrary';
import {
  buildWorkoutRouteProfile,
  DEFAULT_WORKOUT_ID,
  type WorkoutDefinition,
} from './game/workoutRoute';
import {
  computeTrainerCommandState,
  DEFAULT_VIRTUAL_GEAR,
  getVirtualGearInfo,
} from './game/VirtualDrivetrain';
import type {
  AdvancedGraphicsSettings,
  CameraMode,
  EnvironmentSettings,
  GamePhase,
  GraphicsQuality,
  HudSnapshot,
  RiderProfileSettings,
  RouteId,
  RouteLoadState,
} from './game/types';

function shouldAutostart(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  } catch {
    return false;
  }
}

const GRAPHICS_STORAGE_KEY = 'dales-drive-graphics-quality';
const ADVANCED_GRAPHICS_STORAGE_KEY = 'dales-drive-advanced-graphics';
const RIDER_PROFILE_STORAGE_KEY = 'dales-ride-rider-profile-v1';
const ROUTE_STORAGE_KEY = 'dales-drive-route-id';

function loadInitialRouteId(): RouteId {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlRoute = params.get('route');
    if (isRouteId(urlRoute)) return urlRoute;
    const stored = window.localStorage.getItem(ROUTE_STORAGE_KEY);
    if (isRouteId(stored)) return stored;
  } catch {
    // Ignore storage/URL errors
  }
  return DEFAULT_ROUTE_ID;
}

function loadInitialGraphicsQuality(): GraphicsQuality {
  try {
    const stored = window.localStorage.getItem(GRAPHICS_STORAGE_KEY);
    if (isGraphicsQuality(stored)) return stored;
  } catch {
    // Ignore storage unavailability
  }
  return DEFAULT_GRAPHICS_QUALITY;
}

function loadInitialAdvancedGraphics(initialQuality: GraphicsQuality): AdvancedGraphicsSettings {
  try {
    const raw = window.localStorage.getItem(ADVANCED_GRAPHICS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
      const normalized = normalizeAdvancedGraphics(parsed);
      // Migrate pre-bikeModel saved entries so returning riders get Bloom Off and quality-matched Rider Model
      if (parsed && typeof parsed === 'object' && !('bikeModel' in parsed)) {
        return {
          ...normalized,
          bloomIntensity: DEFAULT_BLOOM_INTENSITY,
          riderModel: getDefaultRiderModelForQuality(initialQuality),
        };
      }
      return normalized;
    }
  } catch {
    // Ignore storage or JSON errors
  }
  return {
    ...DEFAULT_ADVANCED_GRAPHICS,
    bloomIntensity: DEFAULT_BLOOM_INTENSITY,
    riderModel: getDefaultRiderModelForQuality(initialQuality),
  };
}

function loadInitialRiderProfile(): RiderProfileSettings {
  try {
    const raw = window.localStorage.getItem(RIDER_PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<keyof RiderProfileSettings, unknown>> | null;
      return normalizeRiderProfile(parsed);
    }
  } catch {
    // Ignore storage or JSON errors
  }
  return { ...DEFAULT_RIDER_PROFILE };
}

const INITIAL_ENV: EnvironmentSettings = {
  timeOfDay: 12.4, // Bright stylized midday matching reference valley art
  autoCycleTime: true,
  weather: 'clear',
  lightOverride: null,
};

const INITIAL_GEAR_INFO = getVirtualGearInfo(DEFAULT_VIRTUAL_GEAR);

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  speedMph: 0,
  gear: String(INITIAL_GEAR_INFO.gear),
  virtualGear: INITIAL_GEAR_INFO.gear,
  gearRatio: INITIAL_GEAR_INFO.ratio,
  drivetrainLabel: INITIAL_GEAR_INFO.drivetrainLabel,
  frontChainring: INITIAL_GEAR_INFO.frontChainring,
  rearCog: INITIAL_GEAR_INFO.rearCog,
  powerWatts: 0,
  powerBreakdown: {
    aeroWatts: 0,
    rollingWatts: 0,
    gravityWatts: 0,
    totalResistiveWatts: 0,
  },
  rpm: 0,
  cadenceRpm: 0,
  trainerCommand: computeTrainerCommandState({
    worldGradePercent: 0,
    speedMs: 0,
    virtualGear: INITIAL_GEAR_INFO.gear,
    gearRatio: INITIAL_GEAR_INFO.ratio,
    isPedaling: false,
    trainerDifficulty: DEFAULT_RIDER_PROFILE.trainerDifficultyPct / 100,
  }),
  lap: 1,
  lapTime: 0,
  bestLapTime: null,
  distanceKm: 0,
  elevationGainM: 0,
  onRoad: true,
  zoneName: 'Stonegate Lane',
  recentCheckpointName: null,
  lightActive: false,
  playerX: 0,
  playerZ: 0,
  playerHeading: Math.PI,
  nextCheckpointIndex: 0,
  timeOfDay: INITIAL_ENV.timeOfDay,
  draftStrength: 0,
  draftTargetName: null,
  pelotonDots: [],
  workout: null,
};

export default function App() {
  const [routeId, setRouteId] = useState<RouteId>(() => loadInitialRouteId());
  const [riderProfile, setRiderProfile] = useState<RiderProfileSettings>(() =>
    loadInitialRiderProfile()
  );
  const [customWorkouts, setCustomWorkouts] = useState<WorkoutDefinition[]>(() =>
    loadCustomWorkouts()
  );
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<string>(() =>
    loadSelectedWorkoutId()
  );
  const [workoutRevision, setWorkoutRevision] = useState(0);
  const [workoutModalOpen, setWorkoutModalOpen] = useState(false);

  const activeWorkout = useMemo(
    () => resolveWorkoutById(selectedWorkoutId, customWorkouts),
    [selectedWorkoutId, customWorkouts]
  );

  const activeWorkoutSummary = useMemo(() => {
    const profile = buildWorkoutRouteProfile(
      riderProfile.ftpWatts,
      riderProfileToPowerBalanceConfig(riderProfile),
      activeWorkout,
      riderProfile.trainerDifficultyPct / 100
    );
    const mins = Math.round(profile.totalDurationSec / 60);
    return `${mins}m · ${(profile.totalDistanceM / 1000).toFixed(1)} km · +${Math.round(
      profile.totalElevationGainM
    )} m`;
  }, [activeWorkout, riderProfile]);

  const riderProfileInitRef = useRef<RiderProfileSettings>(riderProfile);
  riderProfileInitRef.current = riderProfile;
  const activeWorkoutRef = useRef<WorkoutDefinition>(activeWorkout);
  activeWorkoutRef.current = activeWorkout;
  const workoutOpenedFromPlayingRef = useRef<boolean>(false);

  const trackCacheRef = useRef<Partial<Record<RouteId, ReturnType<typeof createTrackData>>>>({});
  const getOrCreateTrack = useCallback((id: RouteId, overrideWorkout?: WorkoutDefinition) => {
    if (id !== 'test') {
      const cached = trackCacheRef.current[id];
      if (cached) return cached;
      const built = createTrackData(id);
      trackCacheRef.current[id] = built;
      return built;
    }
    if (!overrideWorkout && trackCacheRef.current.test) {
      return trackCacheRef.current.test;
    }
    const built = createTrackData('test', 24, undefined, {
      ftpWatts: riderProfileInitRef.current.ftpWatts,
      physicsConfig: riderProfileToPowerBalanceConfig(riderProfileInitRef.current),
      workout: overrideWorkout ?? activeWorkoutRef.current,
      trainerDifficulty: riderProfileInitRef.current.trainerDifficultyPct / 100,
    });
    trackCacheRef.current.test = built;
    return built;
  }, []);
  const track = useMemo(
    () => getOrCreateTrack(routeId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getOrCreateTrack, routeId, workoutRevision]
  );
  const [phase, setPhase] = useState<GamePhase>(() =>
    shouldAutostart() ? 'playing' : 'title'
  );
  const [env, setEnv] = useState<EnvironmentSettings>(() => {
    const biome = getBiomeDefinition(loadInitialRouteId());
    return {
      ...INITIAL_ENV,
      timeOfDay: biome.id === 'dales' ? INITIAL_ENV.timeOfDay : biome.defaultTimeOfDay,
      weather: biome.id === 'dales' ? INITIAL_ENV.weather : biome.defaultWeather,
      autoCycleTime: biome.defaultAutoCycleTime ?? INITIAL_ENV.autoCycleTime,
    };
  });
  const [initialGraphicsPrefs] = useState(() => {
    const quality = loadInitialGraphicsQuality();
    return {
      quality,
      advanced: loadInitialAdvancedGraphics(quality),
    };
  });
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(
    initialGraphicsPrefs.quality
  );
  const [advancedGraphics, setAdvancedGraphics] = useState<AdvancedGraphicsSettings>(
    initialGraphicsPrefs.advanced
  );
  const [cameraMode, setCameraMode] = useState<CameraMode>('cockpit');
  const [muted, setMuted] = useState(false);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetrySample[]>([
    { speedKmh: 0, gear: DEFAULT_VIRTUAL_GEAR },
  ]);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [fps, setFps] = useState<number | null>(null);
  const [perfOpen, setPerfOpen] = useState(false);
  const [perfSnapshot, setPerfSnapshot] = useState<PerfSnapshot | null>(null);
  const [routeLoadState, setRouteLoadState] = useState<RouteLoadState>(() => ({
    routeId,
    stage: 'shared',
    label: 'Loading route assets…',
  }));
  const [pendingStart, setPendingStart] = useState(false);
  const [advancedGraphicsOpen, setAdvancedGraphicsOpen] = useState(false);
  const [freeCamActive, setFreeCamActive] = useState(false);
  const [noclipActive, setNoclipActive] = useState(false);
  const [endRideConfirmOpen, setEndRideConfirmOpen] = useState(false);
  const [rideSummaryStats, setRideSummaryStats] = useState<RideStatsSnapshot | null>(null);

  const telemetryHistoryRef = useRef<TelemetrySample[]>([
    { speedKmh: 0, gear: DEFAULT_VIRTUAL_GEAR },
  ]);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DrivingGameEngine | null>(null);
  const initialTrackRef = useRef(track);
  const trackRef = useRef(track);
  const phaseRef = useRef<GamePhase>(phase);
  const envRef = useRef<EnvironmentSettings>(env);
  const graphicsRef = useRef<GraphicsQuality>(graphicsQuality);
  const advancedGraphicsRef = useRef<AdvancedGraphicsSettings>(advancedGraphics);
  const riderProfileRef = useRef<RiderProfileSettings>(riderProfile);
  const hudRef = useRef<HudSnapshot>(hud);
  const routeLoadStateRef = useRef<RouteLoadState>(routeLoadState);
  const freeCamActiveRef = useRef<boolean>(freeCamActive);
  const noclipActiveRef = useRef<boolean>(noclipActive);
  const advancedGraphicsOpenRef = useRef<boolean>(advancedGraphicsOpen);
  const endRideConfirmOpenRef = useRef<boolean>(endRideConfirmOpen);
  const rideSummaryStatsRef = useRef<RideStatsSnapshot | null>(rideSummaryStats);
  const workoutModalOpenRef = useRef<boolean>(workoutModalOpen);

  trackRef.current = track;
  phaseRef.current = phase;
  envRef.current = env;
  graphicsRef.current = graphicsQuality;
  advancedGraphicsRef.current = advancedGraphics;
  riderProfileRef.current = riderProfile;
  hudRef.current = hud;
  routeLoadStateRef.current = routeLoadState;
  freeCamActiveRef.current = freeCamActive;
  noclipActiveRef.current = noclipActive;
  advancedGraphicsOpenRef.current = advancedGraphicsOpen;
  endRideConfirmOpenRef.current = endRideConfirmOpen;
  rideSummaryStatsRef.current = rideSummaryStats;
  workoutModalOpenRef.current = workoutModalOpen;

  // Mirror state machine, route & graphics preset to document.body.dataset
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  useEffect(() => {
    document.body.dataset.route = routeId;
  }, [routeId]);

  useEffect(() => {
    document.body.dataset.graphics = graphicsQuality;
  }, [graphicsQuality]);

  useEffect(() => {
    document.body.dataset.camera = cameraMode;
  }, [cameraMode]);

  // Mount Three.js WebGL engine strictly once (stable isolated canvas container; route swaps use engine.setTrack)
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const engine = createDrivingGameEngine(
      container,
      initialTrackRef.current,
      phaseRef.current,
      envRef.current,
      graphicsRef.current,
      advancedGraphicsRef.current,
      {
        onHudUpdate: (snapshot) => {
          setHud(snapshot);
          if (phaseRef.current === 'playing') {
            const parsedGear = Math.max(
              1,
              Math.min(24, parseInt(snapshot.gear, 10) || DEFAULT_VIRTUAL_GEAR)
            );
            const buf = telemetryHistoryRef.current;
            const nextBuf =
              buf.length >= 140
                ? [...buf.slice(buf.length - 139), { speedKmh: snapshot.speedKmh, gear: parsedGear }]
                : [...buf, { speedKmh: snapshot.speedKmh, gear: parsedGear }];
            telemetryHistoryRef.current = nextBuf;
            setTelemetryHistory(nextBuf);
          }
        },
        onTimeAutoAdvance: (hour) => {
          setEnv((prev) => ({ ...prev, timeOfDay: hour }));
        },
        onFpsUpdate: (measuredFps) => {
          setFps(measuredFps);
        },
        onPerfUpdate: (snapshot) => {
          setPerfSnapshot(snapshot);
        },
        onRouteLoadStateChange: (nextLoadState) => {
          routeLoadStateRef.current = nextLoadState;
          setRouteLoadState(nextLoadState);
        },
      },
      riderProfileRef.current
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Silently prewarm Web Audio & HRTF buffers on the very first user gesture while on the Title screen
  // so clicking "Start Riding" starts immediately without AudioContext cold-start stutter.
  useEffect(() => {
    if (phase !== 'title') return;
    const warmOnce = () => {
      engineRef.current?.prewarmAudio();
    };
    window.addEventListener('pointerdown', warmOnce, { once: true, passive: true });
    window.addEventListener('keydown', warmOnce, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', warmOnce);
      window.removeEventListener('keydown', warmOnce);
    };
  }, [phase]);

  const beginRideNow = useCallback(() => {
    const biome = trackRef.current.biome;
    const curEnv = envRef.current;
    const targetAutoCycle = biome.defaultAutoCycleTime ?? INITIAL_ENV.autoCycleTime;
    const needsEnvReset =
      Math.abs(curEnv.timeOfDay - biome.defaultTimeOfDay) > 0.05 ||
      curEnv.weather !== biome.defaultWeather ||
      curEnv.autoCycleTime !== targetAutoCycle ||
      curEnv.lightOverride !== null;

    if (needsEnvReset) {
      const startEnv: EnvironmentSettings = {
        ...curEnv,
        timeOfDay: biome.defaultTimeOfDay,
        weather: biome.defaultWeather,
        autoCycleTime: targetAutoCycle,
        lightOverride: null,
      };
      setEnv(startEnv);
      engineRef.current?.setEnvironment(startEnv);
    }
    engineRef.current?.resetVehicle(true);
    const initialHistory = [{ speedKmh: 0, gear: DEFAULT_VIRTUAL_GEAR }];
    telemetryHistoryRef.current = initialHistory;
    setTelemetryHistory(initialHistory);
    document.body.dataset.state = 'playing';
    setPhase('playing');
    engineRef.current?.setPhase('playing');
    engineRef.current?.unlockAudio();
  }, []);

  // If the user pressed Start Riding while route-specific assets were still loading,
  // transition seamlessly into riding the moment loading completes.
  useEffect(() => {
    if (!pendingStart || phase !== 'title') return;
    if (routeLoadState.stage === 'ready' && routeLoadState.routeId === routeId) {
      setPendingStart(false);
      beginRideNow();
    }
  }, [pendingStart, phase, routeLoadState, routeId, beginRideNow]);

  const handleChangeRoute = useCallback(
    (nextRouteId: RouteId) => {
      // Prewarm audio immediately when a user selects a route on the Title Screen
      engineRef.current?.prewarmAudio();
      if (nextRouteId === trackRef.current.routeId) return;
      setPendingStart(false);
      setFreeCamActive(false);
      setNoclipActive(false);
      setEndRideConfirmOpen(false);
      setRideSummaryStats(null);
      const nextTrack = getOrCreateTrack(nextRouteId);
      const biome = nextTrack.biome;
      const nextLoad: RouteLoadState = {
        routeId: nextRouteId,
        stage: 'route-loading',
        label:
          nextRouteId === 'coastal'
            ? 'Loading Coastal landmarks & foliage…'
            : nextRouteId === 'winter'
              ? 'Loading Alpine Winter cabins & snowmen…'
              : nextRouteId === 'downtown'
                ? 'Loading Downtown city blocks…'
                : `Loading ${biome.shortName} assets…`,
      };
      routeLoadStateRef.current = nextLoad;
      setRouteLoadState(nextLoad);
      const nextEnv: EnvironmentSettings = {
        ...envRef.current,
        timeOfDay: biome.defaultTimeOfDay,
        weather: biome.defaultWeather,
        autoCycleTime: biome.defaultAutoCycleTime ?? INITIAL_ENV.autoCycleTime,
        lightOverride: null,
      };
      setRouteId(nextRouteId);
      setEnv(nextEnv);
      engineRef.current?.setEnvironment(nextEnv);
      engineRef.current?.setTrack(nextTrack);
      const initialHistory = [{ speedKmh: 0, gear: DEFAULT_VIRTUAL_GEAR }];
      telemetryHistoryRef.current = initialHistory;
      setTelemetryHistory(initialHistory);
      try {
        window.localStorage.setItem(ROUTE_STORAGE_KEY, nextRouteId);
      } catch {
        // Ignore storage errors
      }
    },
    [getOrCreateTrack]
  );

  const handleOpenWorkouts = useCallback(() => {
    engineRef.current?.prewarmAudio();
    if (phaseRef.current === 'playing') {
      workoutOpenedFromPlayingRef.current = true;
      setPhase('paused');
      engineRef.current?.setPhase('paused');
    } else {
      workoutOpenedFromPlayingRef.current = false;
    }
    setWorkoutModalOpen(true);
  }, []);

  const handleCloseWorkouts = useCallback(() => {
    setWorkoutModalOpen(false);
    if (workoutOpenedFromPlayingRef.current) {
      workoutOpenedFromPlayingRef.current = false;
      engineRef.current?.unlockAudio();
      setPhase('playing');
      engineRef.current?.setPhase('playing');
    }
  }, []);

  const handleSelectWorkout = useCallback(
    (workout: WorkoutDefinition) => {
      engineRef.current?.prewarmAudio();
      activeWorkoutRef.current = workout;
      setSelectedWorkoutId(workout.id);
      saveSelectedWorkoutId(workout.id);

      // Rebuild the 3D workout road from the newly selected workout + active Rider Profile
      delete trackCacheRef.current.test;
      const nextTrack = getOrCreateTrack('test', workout);
      const isMidRide = phaseRef.current !== 'title';
      const switchingFromAnotherRoute = trackRef.current.routeId !== 'test';

      setPendingStart(false);
      setFreeCamActive(false);
      setNoclipActive(false);
      setEndRideConfirmOpen(false);
      setRideSummaryStats(null);
      setRouteId('test');
      setWorkoutRevision((rev) => rev + 1);

      const biome = nextTrack.biome;
      const nextLoad: RouteLoadState = {
        routeId: 'test',
        stage: 'route-loading',
        label: `Building ${workout.name} road…`,
      };
      routeLoadStateRef.current = nextLoad;
      setRouteLoadState(nextLoad);

      if (switchingFromAnotherRoute || !isMidRide) {
        const nextEnv: EnvironmentSettings = {
          ...envRef.current,
          timeOfDay: biome.defaultTimeOfDay,
          weather: biome.defaultWeather,
          lightOverride: null,
        };
        setEnv(nextEnv);
        engineRef.current?.setEnvironment(nextEnv);
      }

      engineRef.current?.setTrack(
        nextTrack,
        isMidRide ? { preserveRideStats: true, preserveSpeed: true } : undefined
      );

      if (!isMidRide) {
        const initialHistory = [{ speedKmh: 0, gear: DEFAULT_VIRTUAL_GEAR }];
        telemetryHistoryRef.current = initialHistory;
        setTelemetryHistory(initialHistory);
      }

      try {
        window.localStorage.setItem(ROUTE_STORAGE_KEY, 'test');
      } catch {
        // Ignore storage errors
      }

      setWorkoutModalOpen(false);
      workoutOpenedFromPlayingRef.current = false;
      if (isMidRide) {
        engineRef.current?.unlockAudio();
        setPhase('playing');
        engineRef.current?.setPhase('playing');
      }
    },
    [getOrCreateTrack]
  );

  const handleSaveCustomWorkout = useCallback(
    (workout: WorkoutDefinition, loadImmediately: boolean) => {
      setCustomWorkouts((prev) => {
        const existsIdx = prev.findIndex((w) => w.id === workout.id);
        const next =
          existsIdx >= 0
            ? prev.map((w, idx) => (idx === existsIdx ? workout : w))
            : [workout, ...prev];
        saveCustomWorkouts(next);
        return next;
      });
      if (loadImmediately) {
        handleSelectWorkout(workout);
      }
    },
    [handleSelectWorkout]
  );

  const handleDeleteCustomWorkout = useCallback(
    (workoutId: string) => {
      setCustomWorkouts((prev) => {
        const next = prev.filter((w) => w.id !== workoutId);
        saveCustomWorkouts(next);
        return next;
      });
      if (selectedWorkoutId === workoutId) {
        setSelectedWorkoutId(DEFAULT_WORKOUT_ID);
        saveSelectedWorkoutId(DEFAULT_WORKOUT_ID);
      }
    },
    [selectedWorkoutId]
  );

  const handleStart = useCallback(() => {
    engineRef.current?.prewarmAudio();
    const loadState = routeLoadStateRef.current;
    const isRouteReady =
      loadState.stage === 'ready' && loadState.routeId === trackRef.current.routeId;
    if (!isRouteReady) {
      setPendingStart(true);
      return;
    }
    setPendingStart(false);
    beginRideNow();
  }, [beginRideNow]);

  const handlePause = useCallback(() => {
    setPhase('paused');
    engineRef.current?.setPhase('paused');
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.unlockAudio();
    setPhase('playing');
    engineRef.current?.setPhase('playing');
  }, []);

  const handleRestart = useCallback(() => {
    engineRef.current?.unlockAudio();
    engineRef.current?.setFreeCamEnabled(false);
    engineRef.current?.setNoclipEnabled(false);
    setFreeCamActive(false);
    setNoclipActive(false);
    setEndRideConfirmOpen(false);
    setRideSummaryStats(null);
    engineRef.current?.resetVehicle(true);
    const initialHistory = [{ speedKmh: 0, gear: DEFAULT_VIRTUAL_GEAR }];
    telemetryHistoryRef.current = initialHistory;
    setTelemetryHistory(initialHistory);
    setPhase('playing');
    engineRef.current?.setPhase('playing');
  }, []);

  const handleBackToTitle = useCallback(() => {
    engineRef.current?.setFreeCamEnabled(false);
    engineRef.current?.setNoclipEnabled(false);
    setFreeCamActive(false);
    setNoclipActive(false);
    setEndRideConfirmOpen(false);
    setRideSummaryStats(null);
    engineRef.current?.resetVehicle(true);
    setPhase('title');
    engineRef.current?.setPhase('title');
  }, []);

  const handleToggleFreeCam = useCallback((nextEnabled?: boolean) => {
    setFreeCamActive((prev) => {
      const target = nextEnabled !== undefined ? nextEnabled : !prev;
      if (target) {
        setNoclipActive(false);
      }
      engineRef.current?.setFreeCamEnabled(target);
      return target;
    });
  }, []);

  const handleToggleNoclip = useCallback((nextEnabled?: boolean) => {
    setNoclipActive((prev) => {
      const target = nextEnabled !== undefined ? nextEnabled : !prev;
      if (target) {
        setFreeCamActive(false);
      }
      engineRef.current?.setNoclipEnabled(target);
      return target;
    });
  }, []);

  const handleRequestEndRide = useCallback(() => {
    engineRef.current?.setFreeCamEnabled(false);
    engineRef.current?.setNoclipEnabled(false);
    setFreeCamActive(false);
    setNoclipActive(false);
    setAdvancedGraphicsOpen(false);
    setPhase('paused');
    engineRef.current?.setPhase('paused');
    setEndRideConfirmOpen(true);
  }, []);

  const handleCancelEndRide = useCallback(() => {
    setEndRideConfirmOpen(false);
    engineRef.current?.unlockAudio();
    setPhase('playing');
    engineRef.current?.setPhase('playing');
  }, []);

  const handleConfirmEndRide = useCallback(() => {
    setEndRideConfirmOpen(false);
    const stats = engineRef.current?.getRideStats() ?? {
      routeId: trackRef.current.routeId,
      routeName: trackRef.current.biome.name,
      elapsedSeconds: hudRef.current.lapTime,
      totalDistanceKm: hudRef.current.distanceKm,
      avgSpeedKmh: 0,
      maxSpeedKmh: hudRef.current.speedKmh,
      elevationGainM: 0,
      avgPowerWatts: hudRef.current.powerWatts,
      maxPowerWatts: hudRef.current.powerWatts,
      avgCadenceRpm: hudRef.current.cadenceRpm,
      lapsCompleted: Math.max(0, hudRef.current.lap - 1),
      checkpointsPassed: 0,
      estimatedCalories: 0,
    };
    setRideSummaryStats(stats);
    setPhase('paused');
    engineRef.current?.setPhase('paused');
  }, []);

  const handleUpdateEnv = useCallback((patch: Partial<EnvironmentSettings>) => {
    engineRef.current?.unlockAudio();
    setEnv((prev) => {
      const next: EnvironmentSettings = { ...prev, ...patch };
      // When changing time preset, revert bike Light to auto unless explicitly set
      if (patch.timeOfDay !== undefined && patch.lightOverride === undefined) {
        next.lightOverride = null;
      }
      engineRef.current?.setEnvironment(next);
      return next;
    });
  }, []);

  const handleSelectCamera = useCallback((mode: CameraMode) => {
    setCameraMode(mode);
    engineRef.current?.setCameraMode(mode);
  }, []);

  const handleCycleCamera = useCallback(() => {
    setCameraMode((prev) => {
      const next = CAMERA_SEQUENCE[(CAMERA_SEQUENCE.indexOf(prev) + 1) % CAMERA_SEQUENCE.length];
      engineRef.current?.setCameraMode(next);
      return next;
    });
  }, []);

  const handleShiftUp = useCallback(() => {
    engineRef.current?.unlockAudio();
    engineRef.current?.shiftGearUp();
  }, []);

  const handleShiftDown = useCallback(() => {
    engineRef.current?.unlockAudio();
    engineRef.current?.shiftGearDown();
  }, []);

  const handleSkipWorkoutInterval = useCallback((delta: -1 | 1) => {
    engineRef.current?.unlockAudio();
    engineRef.current?.skipWorkoutInterval(delta);
  }, []);

  const handleToggleWorkoutErg = useCallback((enabled: boolean) => {
    engineRef.current?.unlockAudio();
    engineRef.current?.setWorkoutErgAuto(enabled);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (!next) {
        engineRef.current?.unlockAudio();
      }
      engineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleResetToRoad = useCallback(() => {
    engineRef.current?.resetVehicle(false);
  }, []);

  const handleChangeGraphics = useCallback((nextQuality: GraphicsQuality) => {
    engineRef.current?.prewarmAudio();
    setGraphicsQuality(nextQuality);
    engineRef.current?.setGraphicsQuality(nextQuality);
    const qualityRiderModel = getDefaultRiderModelForQuality(nextQuality);
    setAdvancedGraphics((prev) => {
      // Medium & High presets select Pro Detailed rider; Low selects Classic. Never auto-enable bloom.
      const next = normalizeAdvancedGraphics({
        ...prev,
        riderModel: qualityRiderModel,
      });
      engineRef.current?.setAdvancedGraphics(next);
      try {
        window.localStorage.setItem(ADVANCED_GRAPHICS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    try {
      window.localStorage.setItem(GRAPHICS_STORAGE_KEY, nextQuality);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleChangeAdvancedGraphics = useCallback(
    (patch: Partial<AdvancedGraphicsSettings>) => {
      setAdvancedGraphics((prev) => {
        const next = normalizeAdvancedGraphics({ ...prev, ...patch });
        engineRef.current?.setAdvancedGraphics(next);
        try {
          window.localStorage.setItem(ADVANCED_GRAPHICS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    },
    []
  );

  const rebuildActiveTestTrackForProfile = useCallback(
    (nextProfile: RiderProfileSettings) => {
      if (trackRef.current.routeId !== 'test') return;
      const nextTrack = createTrackData('test', 24, undefined, {
        ftpWatts: nextProfile.ftpWatts,
        physicsConfig: riderProfileToPowerBalanceConfig(nextProfile),
        workout: activeWorkoutRef.current,
        trainerDifficulty: nextProfile.trainerDifficultyPct / 100,
      });
      trackCacheRef.current.test = nextTrack;
      setWorkoutRevision((rev) => rev + 1);
      const isMidRide = phaseRef.current !== 'title';
      engineRef.current?.setTrack(
        nextTrack,
        isMidRide ? { preserveRideStats: true, preserveSpeed: true } : undefined
      );
    },
    []
  );

  const handleChangeRiderProfile = useCallback(
    (patch: Partial<RiderProfileSettings>) => {
      setRiderProfile((prev) => {
        const next = normalizeRiderProfile({ ...prev, ...patch });
        riderProfileInitRef.current = next;
        engineRef.current?.setRiderProfile(next);
        delete trackCacheRef.current.test;
        rebuildActiveTestTrackForProfile(next);
        try {
          window.localStorage.setItem(RIDER_PROFILE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    },
    [rebuildActiveTestTrackForProfile]
  );

  const handleResetRiderProfile = useCallback(() => {
    const next = { ...DEFAULT_RIDER_PROFILE };
    riderProfileInitRef.current = next;
    delete trackCacheRef.current.test;
    setRiderProfile(next);
    engineRef.current?.setRiderProfile(next);
    rebuildActiveTestTrackForProfile(next);
    try {
      window.localStorage.setItem(RIDER_PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, [rebuildActiveTestTrackForProfile]);

  const handleTogglePerfAnalyzer = useCallback((nextOpen?: boolean) => {
    setPerfOpen((prev) => {
      const target = nextOpen !== undefined ? nextOpen : !prev;
      engineRef.current?.setPerfAnalyzerOpen(target);
      return target;
    });
  }, []);

  const handleOpenPerfFromPause = useCallback(() => {
    engineRef.current?.unlockAudio();
    setPhase('playing');
    engineRef.current?.setPhase('playing');
    setPerfOpen(true);
    engineRef.current?.setPerfAnalyzerOpen(true);
  }, []);

  const handleTogglePerfFeature = useCallback((key: PerfFeatureKey, enabled: boolean) => {
    engineRef.current?.setPerfFeatureToggle(key, enabled);
  }, []);

  const handleResetPerfFeatures = useCallback(() => {
    engineRef.current?.resetPerfFeatureToggles();
  }, []);

  const handleRunPerfBenchmark = useCallback(() => {
    engineRef.current?.runPerfBenchmark();
  }, []);

  const handleToggleFlickerDebug = useCallback((enabled: boolean) => {
    engineRef.current?.setFlickerDebugEnabled(enabled);
  }, []);

  const handleExportGlb = useCallback(async (target: ExportTargetId) => {
    if (!engineRef.current) return null;
    return engineRef.current.exportGlb(target);
  }, []);

  // Global keyboard shortcuts (1/P Menu, 2 Advanced Graphics, 3 Free Cam, C Camera, L Light, R Reset, M Mute, H Dock, G Graph, F3 Perf)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      const isInputControl =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (workoutModalOpenRef.current) {
        return;
      }

      if (e.code === 'F3') {
        e.preventDefault();
        handleTogglePerfAnalyzer();
        return;
      }

      if (e.code === 'Escape') {
        if (endRideConfirmOpenRef.current) {
          e.preventDefault();
          handleCancelEndRide();
          return;
        }
        if (advancedGraphicsOpenRef.current) {
          e.preventDefault();
          setAdvancedGraphicsOpen(false);
          return;
        }
        if (noclipActiveRef.current) {
          e.preventDefault();
          handleToggleNoclip(false);
          return;
        }
        if (freeCamActiveRef.current) {
          e.preventDefault();
          handleToggleFreeCam(false);
          return;
        }
      }

      if (isInputControl) return;

      // Press 2 to open/toggle Advanced Graphics Options directly
      if (e.code === 'Digit2' || e.code === 'Numpad2') {
        e.preventDefault();
        setAdvancedGraphicsOpen((prev) => !prev);
        return;
      }

      // Press 3 to open/toggle Free Cam (fly around the world freely)
      if (e.code === 'Digit3' || e.code === 'Numpad3') {
        if (endRideConfirmOpenRef.current || rideSummaryStatsRef.current) return;
        e.preventDefault();
        handleToggleFreeCam();
        return;
      }

      // Press 4 to open/toggle Noclip Cam (fly around while freezing the game and locking drawn textures/details)
      if (e.code === 'Digit4' || e.code === 'Numpad4') {
        if (endRideConfirmOpenRef.current || rideSummaryStatsRef.current) return;
        e.preventDefault();
        handleToggleNoclip();
        return;
      }

      // While Free Cam or Noclip is active, movement keys (WASD/Arrows/Space/C) fly the camera rather than triggering ride actions
      if (freeCamActiveRef.current || noclipActiveRef.current) {
        return;
      }

      if (endRideConfirmOpenRef.current || rideSummaryStatsRef.current) {
        return;
      }

      if (phaseRef.current === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStart();
        }
        return;
      }

      if (e.code === 'Digit1' || e.code === 'Numpad1' || e.code === 'KeyP') {
        e.preventDefault();
        if (phaseRef.current === 'playing') {
          handlePause();
        } else if (phaseRef.current === 'paused') {
          handleResume();
        }
        return;
      }

      if (phaseRef.current !== 'playing') return;

      if (e.code === 'KeyC') {
        handleCycleCamera();
      } else if (e.code === 'KeyM') {
        handleToggleMute();
      } else if (e.code === 'KeyR') {
        handleResetToRoad();
      } else if (e.code === 'KeyH') {
        setDockExpanded((prev) => !prev);
      } else if (e.code === 'KeyG') {
        setGraphOpen((prev) => !prev);
      } else if (e.code === 'KeyL') {
        handleUpdateEnv({ lightOverride: !hudRef.current.lightActive });
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleStart,
    handlePause,
    handleResume,
    handleCancelEndRide,
    handleToggleFreeCam,
    handleToggleNoclip,
    handleCycleCamera,
    handleToggleMute,
    handleResetToRoad,
    handleUpdateEnv,
    handleTogglePerfAnalyzer,
  ]);

  const flyingCamActive = freeCamActive || noclipActive;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#1a2822]">
      {/* Isolated WebGL canvas mount container (never torn down by React HUD state updates) */}
      <div
        ref={canvasMountRef}
        data-testid="game-canvas-container"
        className="fixed inset-0 w-full h-full"
      />

      <CinemaLetterbox phase={flyingCamActive ? 'playing' : phase} />

      {phase === 'title' && !flyingCamActive && (
        <TitleOverlay
          routeId={routeId}
          graphicsQuality={graphicsQuality}
          activeWorkoutName={activeWorkout.name}
          activeWorkoutMeta={activeWorkoutSummary}
          startingPending={pendingStart}
          loadingLabel={routeLoadState.label}
          onChangeRoute={handleChangeRoute}
          onChangeGraphics={handleChangeGraphics}
          onOpenSettings={() => setAdvancedGraphicsOpen(true)}
          onOpenWorkouts={handleOpenWorkouts}
          onStart={handleStart}
        />
      )}

      {phase !== 'title' && !flyingCamActive && (
        <DrivingHud
          hud={hud}
          env={env}
          cameraMode={cameraMode}
          muted={muted}
          dockExpanded={dockExpanded}
          graphOpen={graphOpen}
          telemetryHistory={telemetryHistory}
          track={track}
          onUpdateEnv={handleUpdateEnv}
          onToggleDock={() => setDockExpanded((prev) => !prev)}
          onToggleGraph={() => setGraphOpen((prev) => !prev)}
          onSelectCamera={handleSelectCamera}
          onActivateNoclip={() => handleToggleNoclip(true)}
          onShiftUp={handleShiftUp}
          onShiftDown={handleShiftDown}
          onSkipWorkoutInterval={handleSkipWorkoutInterval}
          onToggleWorkoutErg={handleToggleWorkoutErg}
          onOpenWorkouts={handleOpenWorkouts}
          onToggleMute={handleToggleMute}
          onResetToRoad={handleResetToRoad}
          onPause={handlePause}
          onEndRide={handleRequestEndRide}
        />
      )}

      {flyingCamActive && (
        <FreeCamHud
          mode={noclipActive ? 'noclip' : 'freecam'}
          onExit={() =>
            noclipActive ? handleToggleNoclip(false) : handleToggleFreeCam(false)
          }
        />
      )}

      {phase === 'paused' &&
        !flyingCamActive &&
        !endRideConfirmOpen &&
        !rideSummaryStats &&
        !workoutModalOpen && (
          <PauseModal
            hud={hud}
            routeId={routeId}
            graphicsQuality={graphicsQuality}
            advancedGraphics={advancedGraphics}
            riderProfile={riderProfile}
            activeWorkoutName={activeWorkout.name}
            activeWorkoutMeta={activeWorkoutSummary}
            onChangeRoute={handleChangeRoute}
            onOpenWorkouts={handleOpenWorkouts}
            onChangeGraphics={handleChangeGraphics}
            onChangeAdvancedGraphics={handleChangeAdvancedGraphics}
            onChangeRiderProfile={handleChangeRiderProfile}
            onResetRiderProfile={handleResetRiderProfile}
            onExportGlb={handleExportGlb}
            onOpenPerfAnalyzer={handleOpenPerfFromPause}
            onResume={handleResume}
            onRestart={handleRestart}
            onEndRide={handleRequestEndRide}
            onBackToTitle={handleBackToTitle}
          />
        )}

      {workoutModalOpen && (
        <WorkoutManagerModal
          activeWorkoutId={activeWorkout.id}
          customWorkouts={customWorkouts}
          riderProfile={riderProfile}
          isMidRide={phase !== 'title'}
          onSelectWorkout={handleSelectWorkout}
          onSaveCustomWorkout={handleSaveCustomWorkout}
          onDeleteCustomWorkout={handleDeleteCustomWorkout}
          onClose={handleCloseWorkouts}
        />
      )}

      {advancedGraphicsOpen && (
        <AdvancedGraphicsModal
          graphicsQuality={graphicsQuality}
          advancedGraphics={advancedGraphics}
          riderProfile={riderProfile}
          onChangeGraphics={handleChangeGraphics}
          onChangeAdvancedGraphics={handleChangeAdvancedGraphics}
          onChangeRiderProfile={handleChangeRiderProfile}
          onResetRiderProfile={handleResetRiderProfile}
          onClose={() => setAdvancedGraphicsOpen(false)}
        />
      )}

      {endRideConfirmOpen && (
        <EndRideConfirmModal
          routeName={track.biome.name}
          onCancel={handleCancelEndRide}
          onConfirmEnd={handleConfirmEndRide}
        />
      )}

      {rideSummaryStats && (
        <RideSummaryModal
          stats={rideSummaryStats}
          onRideAgain={handleRestart}
          onReturnToTitle={handleBackToTitle}
        />
      )}

      {perfOpen && (
        <PerformanceAnalyzer
          snapshot={perfSnapshot}
          onToggleFeature={handleTogglePerfFeature}
          onResetFeatures={handleResetPerfFeatures}
          onRunBenchmark={handleRunPerfBenchmark}
          onToggleFlickerDebug={handleToggleFlickerDebug}
          onClose={() => handleTogglePerfAnalyzer(false)}
        />
      )}
      <OfflineIndicator />

      {advancedGraphics.fpsOverlay && fps !== null && (
        <div
          data-testid="fps-overlay"
          aria-label={`Frames per second: ${fps}`}
          className="fixed top-[1.6px] right-[1.6px] sm:top-[2px] sm:right-[2px] z-[9999] pointer-events-none select-none rounded-md bg-[rgba(20,31,25,0.92)] border border-[rgba(246,243,232,0.2)] px-1.5 py-0.5 shadow-[0_6px_16px_rgba(10,18,14,0.34)] flex items-baseline gap-1"
        >
          <span
            className={`relative z-[9999] font-mono-num text-xs font-bold leading-none ${
              fps >= 50
                ? 'text-[#7ee288]'
                : fps >= 30
                  ? 'text-[#e9b44c]'
                  : 'text-[#f07a6a]'
            }`}
          >
            {fps}
          </span>
          <span className="relative z-[9999] text-[10px] font-semibold tracking-wider uppercase text-[#c2cfc5] leading-none">
            FPS
          </span>
        </div>
      )}
    </main>
  );
}
