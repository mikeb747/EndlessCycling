import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CinemaLetterbox } from './components/CinemaLetterbox';
import { DrivingHud } from './components/DrivingHud';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PauseModal } from './components/PauseModal';
import { PerformanceAnalyzer } from './components/PerformanceAnalyzer';
import type { TelemetrySample } from './components/TelemetryGraph';
import { TitleOverlay } from './components/TitleOverlay';
import {
  DEFAULT_ROUTE_ID,
  getBiomeDefinition,
  isRouteId,
} from './game/biomes';
import { CAMERA_SEQUENCE } from './game/cameraModel';
import { createDrivingGameEngine, type DrivingGameEngine } from './game/engine';
import type { ExportTargetId } from './game/exporter';
import type { PerfFeatureKey, PerfSnapshot } from './game/perfProfiler';
import {
  DEFAULT_ADVANCED_GRAPHICS,
  DEFAULT_BLOOM_INTENSITY,
  DEFAULT_GRAPHICS_QUALITY,
  getDefaultRiderModelForQuality,
  isGraphicsQuality,
  normalizeAdvancedGraphics,
} from './game/graphics';
import { createTrackData } from './game/track';
import type {
  AdvancedGraphicsSettings,
  CameraMode,
  EnvironmentSettings,
  GamePhase,
  GraphicsQuality,
  HudSnapshot,
  RouteId,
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

const INITIAL_ENV: EnvironmentSettings = {
  timeOfDay: 12.4, // Bright stylized midday matching reference valley art
  autoCycleTime: true,
  weather: 'clear',
  lightOverride: null,
};

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  gear: '1',
  rpm: 0,
  cadenceRpm: 0,
  lap: 1,
  lapTime: 0,
  bestLapTime: null,
  distanceKm: 0,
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
};

export default function App() {
  const [routeId, setRouteId] = useState<RouteId>(() => loadInitialRouteId());
  const track = useMemo(() => createTrackData(routeId), [routeId]);
  const [phase, setPhase] = useState<GamePhase>(() =>
    shouldAutostart() ? 'playing' : 'title'
  );
  const [env, setEnv] = useState<EnvironmentSettings>(() => {
    const biome = getBiomeDefinition(loadInitialRouteId());
    return {
      ...INITIAL_ENV,
      timeOfDay: biome.id === 'dales' ? INITIAL_ENV.timeOfDay : biome.defaultTimeOfDay,
      weather: biome.id === 'dales' ? INITIAL_ENV.weather : biome.defaultWeather,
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
    { speedKmh: 0, gear: 1 },
  ]);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [fps, setFps] = useState<number | null>(null);
  const [perfOpen, setPerfOpen] = useState(false);
  const [perfSnapshot, setPerfSnapshot] = useState<PerfSnapshot | null>(null);

  const telemetryHistoryRef = useRef<TelemetrySample[]>([{ speedKmh: 0, gear: 1 }]);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DrivingGameEngine | null>(null);
  const initialTrackRef = useRef(track);
  const trackRef = useRef(track);
  const phaseRef = useRef<GamePhase>(phase);
  const envRef = useRef<EnvironmentSettings>(env);
  const graphicsRef = useRef<GraphicsQuality>(graphicsQuality);
  const advancedGraphicsRef = useRef<AdvancedGraphicsSettings>(advancedGraphics);
  const hudRef = useRef<HudSnapshot>(hud);

  trackRef.current = track;
  phaseRef.current = phase;
  envRef.current = env;
  graphicsRef.current = graphicsQuality;
  advancedGraphicsRef.current = advancedGraphics;
  hudRef.current = hud;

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
            const parsedGear = Math.max(1, Math.min(22, parseInt(snapshot.gear, 10) || 1));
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
      }
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleChangeRoute = useCallback((nextRouteId: RouteId) => {
    if (nextRouteId === trackRef.current.routeId) return;
    const nextTrack = createTrackData(nextRouteId);
    const biome = nextTrack.biome;
    const nextEnv: EnvironmentSettings = {
      ...envRef.current,
      timeOfDay: biome.defaultTimeOfDay,
      weather: biome.defaultWeather,
      lightOverride: null,
    };
    setRouteId(nextRouteId);
    setEnv(nextEnv);
    engineRef.current?.setEnvironment(nextEnv);
    engineRef.current?.setTrack(nextTrack);
    const initialHistory = [{ speedKmh: 0, gear: 1 }];
    telemetryHistoryRef.current = initialHistory;
    setTelemetryHistory(initialHistory);
    try {
      window.localStorage.setItem(ROUTE_STORAGE_KEY, nextRouteId);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleStart = useCallback(() => {
    engineRef.current?.unlockAudio();
    const biome = trackRef.current.biome;
    const startEnv: EnvironmentSettings = {
      ...envRef.current,
      timeOfDay: biome.defaultTimeOfDay,
      weather: biome.defaultWeather,
      lightOverride: null,
    };
    setEnv(startEnv);
    engineRef.current?.setEnvironment(startEnv);
    engineRef.current?.resetVehicle(true);
    const initialHistory = [{ speedKmh: 0, gear: 1 }];
    telemetryHistoryRef.current = initialHistory;
    setTelemetryHistory(initialHistory);
    document.body.dataset.state = 'playing';
    setPhase('playing');
    engineRef.current?.setPhase('playing');
  }, []);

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
    engineRef.current?.resetVehicle(true);
    const initialHistory = [{ speedKmh: 0, gear: 1 }];
    telemetryHistoryRef.current = initialHistory;
    setTelemetryHistory(initialHistory);
    setPhase('playing');
    engineRef.current?.setPhase('playing');
  }, []);

  const handleBackToTitle = useCallback(() => {
    engineRef.current?.resetVehicle(true);
    setPhase('title');
    engineRef.current?.setPhase('title');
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

  // Global keyboard shortcuts (Title Enter/Space, Main Menu/Pause 1/P, Camera C, Light L, Reset R, Mute M, Hide Dock H, Perf Analyzer F3)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      const isSlider = target && target.tagName === 'INPUT';

      if (e.code === 'F3') {
        e.preventDefault();
        handleTogglePerfAnalyzer();
        return;
      }

      if (phaseRef.current === 'title') {
        if (isSlider) return;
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

      if (phaseRef.current !== 'playing' || isSlider) return;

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
    handleCycleCamera,
    handleToggleMute,
    handleResetToRoad,
    handleUpdateEnv,
    handleTogglePerfAnalyzer,
  ]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#1a2822]">
      {/* Isolated WebGL canvas mount container (never torn down by React HUD state updates) */}
      <div
        ref={canvasMountRef}
        data-testid="game-canvas-container"
        className="fixed inset-0 w-full h-full"
      />

      <CinemaLetterbox phase={phase} />

      {phase === 'title' && (
        <TitleOverlay
          routeId={routeId}
          graphicsQuality={graphicsQuality}
          onChangeRoute={handleChangeRoute}
          onChangeGraphics={handleChangeGraphics}
          onStart={handleStart}
        />
      )}

      {phase !== 'title' && (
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
          onToggleMute={handleToggleMute}
          onResetToRoad={handleResetToRoad}
          onPause={handlePause}
        />
      )}

      {advancedGraphics.fpsOverlay && fps !== null && (
        <div
          data-testid="fps-overlay"
          aria-label={`Frames per second: ${fps}`}
          className={`fixed pointer-events-none select-none rounded-lg bg-[rgba(20,31,25,0.88)] border border-[rgba(246,243,232,0.18)] px-2.5 py-1 shadow-[0_6px_16px_rgba(10,18,14,0.34)] flex items-baseline gap-1.5 ${
            phase === 'title'
              ? 'top-[66px] right-4 sm:top-[84px] sm:right-5 z-20'
              : 'top-4 right-4 sm:top-5 sm:right-5 z-20 hud-enter-top-right'
          }`}
        >
          <span
            className={`font-mono-num text-xs font-bold leading-none ${
              fps >= 50
                ? 'text-[#7ee288]'
                : fps >= 30
                  ? 'text-[#e9b44c]'
                  : 'text-[#f07a6a]'
            }`}
          >
            {fps}
          </span>
          <span className="text-[10px] font-semibold tracking-wider uppercase text-[#c2cfc5] leading-none">
            FPS
          </span>
        </div>
      )}

      {phase === 'paused' && (
        <PauseModal
          hud={hud}
          routeId={routeId}
          graphicsQuality={graphicsQuality}
          advancedGraphics={advancedGraphics}
          onChangeRoute={handleChangeRoute}
          onChangeGraphics={handleChangeGraphics}
          onChangeAdvancedGraphics={handleChangeAdvancedGraphics}
          onExportGlb={handleExportGlb}
          onOpenPerfAnalyzer={handleOpenPerfFromPause}
          onResume={handleResume}
          onRestart={handleRestart}
          onBackToTitle={handleBackToTitle}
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
    </main>
  );
}
