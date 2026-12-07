import {
  DEFAULT_POWER_BALANCE_CONFIG,
  getSteadyStateSpeedMs,
  MS_TO_KMH,
  MS_TO_MPH,
  resolvePowerBalanceConfig,
  type PowerBalanceConfig,
} from '../physics/powerBalance';
import { classifyCogganZone, type CogganZoneId } from './riderProfile';
import { applyTrainerDifficultyToGrade } from './VirtualDrivetrain';

/**
 * Maps Coggan FTP zones to Test Route road gradients (%):
 * - Z1 (< 55%): 0%
 * - Z2 (55–75%): 4%
 * - Z3 (76–90%): 8%
 * - Z4 (91–105%): 15%
 * - Z5+ (> 105%): 25%
 */
export const WORKOUT_ZONE_GRADIENTS: Record<CogganZoneId, number> = {
  Z1: 0,
  Z2: 4,
  Z3: 8,
  Z4: 15,
  'Z5+': 25,
};

export const WORKOUT_ZONE_COLORS: Record<CogganZoneId, string> = {
  Z1: '#8fa8b8',
  Z2: '#5bc0be',
  Z3: '#7ee288',
  Z4: '#e9b44c',
  'Z5+': '#f07a6a',
};

export type WorkoutBlockType = 'steady' | 'ramp' | 'intervals';

export type WorkoutCategory =
  | 'VO2 Max'
  | 'Threshold'
  | 'Sweet Spot'
  | 'Sprint'
  | 'Endurance'
  | 'Ramp Test'
  | 'Imported'
  | 'Custom';

export type WorkoutSource = 'builtin' | 'imported' | 'custom';

/**
 * Pluggable 2D horizontal road layout specification for generated workout routes.
 * Defaults to `straight` initially; structured so future curved presets, hairpins,
 * 45° turns, and custom line-drawn map polylines plug straight into the same builder.
 */
export type WorkoutPathLayout =
  | {
      kind: 'straight';
      /** Starting Z world coordinate (defaults to 40) */
      startZ?: number;
    }
  | {
      kind: 'polyline';
      /** Ordered 2D XZ world waypoints (from a custom drawn map or turn preset) */
      waypoints: Array<{ x: number; z: number }>;
      /** Optional banking gain multiplier for curved sections (0 = flat) */
      bankFactor?: number;
    };

export const DEFAULT_WORKOUT_PATH_LAYOUT: WorkoutPathLayout = {
  kind: 'straight',
  startZ: 40,
};

export interface WorkoutBlockSpec {
  id: string;
  type: WorkoutBlockType;
  /** Human-readable section title (e.g. "3 min @ 50% FTP") */
  title?: string;
  /** Short interval label shown on HUD and gantries */
  label: string;
  /** Duration in seconds (for `intervals`, duration of each ON interval) */
  durationSec: number;
  /** Start target % of FTP (for `steady` and `intervals` ON effort) */
  startFtpPct: number;
  /** End target % of FTP (equals startFtpPct for steady blocks) */
  endFtpPct: number;
  /** Number of repetitions (for `intervals` blocks) */
  repeat?: number;
  /** Recovery OFF duration in seconds (for `intervals` blocks) */
  offDurationSec?: number;
  /** Recovery OFF intensity in % FTP (for `intervals` blocks) */
  offFtpPct?: number;
  /** Recovery OFF label (for `intervals` blocks) */
  offLabel?: string;
}

export interface WorkoutDefinition {
  id: string;
  name: string;
  category: WorkoutCategory;
  source: WorkoutSource;
  description: string;
  pathLayout?: WorkoutPathLayout;
  blocks: WorkoutBlockSpec[];
}

export interface WorkoutSegment {
  /** Sequential index across expanded segments */
  index: number;
  /** Parent section index */
  sectionIndex: number;
  /** Human-readable section name (e.g. "12x (30s @ 115% + 30s @ 50%)") */
  sectionTitle: string;
  /** Short interval label shown on HUD and roadside gantries */
  label: string;
  /** Duration in seconds */
  durationSec: number;
  /** Start time from workout start (s) */
  startSec: number;
  /** End time from workout start (s) */
  endSec: number;
  /** Starting target intensity as % of FTP */
  startFtpPct: number;
  /** Ending target intensity as % of FTP (equals startFtpPct for steady blocks) */
  endFtpPct: number;
  /** Optional repetition metadata e.g. "3/12" */
  repLabel?: string;
}

export interface WorkoutSectionSummary {
  sectionIndex: number;
  title: string;
  zoneSummary: string;
  durationSec: number;
  startSec: number;
  endSec: number;
  startDistanceM: number;
  endDistanceM: number;
  distanceKm: number;
  avgSpeedKmh: number;
  avgSpeedMph: number;
  elevationGainM: number;
  primaryZoneId: CogganZoneId;
  primaryGradePercent: number;
}

export interface WorkoutDistanceSample {
  /** Cumulative elapsed workout time (s) */
  timeSec: number;
  /** Cumulative road surface distance along route (m) */
  s: number;
  /** Cumulative horizontal distance along centerline (m) */
  horizDistM: number;
  /** Elevation height Y (m) */
  y: number;
  /** Target intensity % of FTP */
  ftpPct: number;
  /** Target watts at reference FTP */
  targetWatts: number;
  /** Coggan FTP zone */
  zoneId: CogganZoneId;
  /** Road gradient (%) */
  gradePercent: number;
  /** Slope dy / dHoriz */
  slope: number;
  /** Parent section index */
  sectionIndex: number;
  /** Active segment index */
  segmentIndex: number;
  /** Zone / interval name for HUD */
  zoneName: string;
}

export interface WorkoutRouteProfile {
  workoutId: string;
  workoutName: string;
  workoutSource: WorkoutSource;
  pathLayout: WorkoutPathLayout;
  ftpWatts: number;
  totalDurationSec: number;
  totalDistanceM: number;
  totalHorizontalDistM: number;
  totalElevationGainM: number;
  avgSpeedKmh: number;
  avgSpeedMph: number;
  segments: WorkoutSegment[];
  sections: WorkoutSectionSummary[];
  /** Dense 1-second workout timeline mapped onto route distance */
  timeline: WorkoutDistanceSample[];
}

export interface ActiveWorkoutHudState {
  /** Active workout identifier */
  workoutId: string;
  /** Active workout display name */
  workoutName: string;
  /** Current workout elapsed time (s) */
  elapsedSec: number;
  /** Total workout duration (s) */
  totalDurationSec: number;
  /** Remaining time in current interval block (s) */
  intervalRemainingSec: number;
  /** Active interval index (0-based) */
  segmentIndex: number;
  /** Total expanded interval count */
  totalSegments: number;
  /** Parent section index (0-based) */
  sectionIndex: number;
  /** Total parent sections */
  totalSections: number;
  /** Section title */
  sectionTitle: string;
  /** Active interval short label */
  intervalLabel: string;
  /** Optional repetition badge e.g. "4/12" */
  repLabel?: string;
  /** Current target % FTP */
  targetFtpPct: number;
  /** Current target power (W) */
  targetWatts: number;
  /** Active Coggan FTP zone */
  zoneId: CogganZoneId;
  /** Zone accent color hex */
  zoneColor: string;
  /** Active workout road gradient (%) */
  targetGradePercent: number;
  /** Steady-state predicted speed for this interval (km/h) */
  predictedSpeedKmh: number;
  /** Steady-state predicted speed for this interval (mph) */
  predictedSpeedMph: number;
  /** Predicted interval distance (km) */
  predictedIntervalDistKm: number;
  /** Next upcoming interval short summary */
  nextIntervalLabel: string | null;
  /** Whether workout ERG auto-pedal mode is active */
  ergAutoEnabled: boolean;
  /** Whether the full workout has been completed */
  completed: boolean;
}

export const DEFAULT_WORKOUT_ID = 'builtin-vo2-30-30';

/**
 * Standard 14-section structured FTP workout used as the default Test Route workout:
 * 3m@50%, 4x(10s@200%+50s@65%), 1m@50%, 2m@75%, 2m@50%, 3m 50->85%, 3m@92%, 3m@50%,
 * 3x [12x(30s@115%+30s@50%) + 3m@50% recovery between sets], 5m 70->45% cooldown.
 */
export const DEFAULT_WORKOUT_DEFINITION: WorkoutDefinition = {
  id: DEFAULT_WORKOUT_ID,
  name: '68m VO2 Max 30/30s',
  category: 'VO2 Max',
  source: 'builtin',
  description:
    'Signature 14-section session: primer sprints, threshold opener, three sets of 12× 30/30s @ 115% FTP, and ramp cooldown.',
  pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
  blocks: [
    {
      id: 'ex-1',
      type: 'steady',
      title: '3 min @ 50% FTP',
      label: 'Warmup 50%',
      durationSec: 180,
      startFtpPct: 50,
      endFtpPct: 50,
    },
    {
      id: 'ex-2',
      type: 'intervals',
      title: '4x (10s @ 200% + 50s @ 65%)',
      label: 'Sprint 200%',
      durationSec: 10,
      startFtpPct: 200,
      endFtpPct: 200,
      repeat: 4,
      offDurationSec: 50,
      offFtpPct: 65,
      offLabel: 'Float 65%',
    },
    {
      id: 'ex-3',
      type: 'steady',
      title: '1 min @ 50% FTP',
      label: 'Easy Spin 50%',
      durationSec: 60,
      startFtpPct: 50,
      endFtpPct: 50,
    },
    {
      id: 'ex-4',
      type: 'steady',
      title: '2 min @ 75% FTP',
      label: 'Endurance 75%',
      durationSec: 120,
      startFtpPct: 75,
      endFtpPct: 75,
    },
    {
      id: 'ex-5',
      type: 'steady',
      title: '2 min @ 50% FTP',
      label: 'Recovery 50%',
      durationSec: 120,
      startFtpPct: 50,
      endFtpPct: 50,
    },
    {
      id: 'ex-6',
      type: 'ramp',
      title: '3 min ramp: 50% to 85% FTP',
      label: 'Ramp 50→85%',
      durationSec: 180,
      startFtpPct: 50,
      endFtpPct: 85,
    },
    {
      id: 'ex-7',
      type: 'steady',
      title: '3 min @ 92% FTP',
      label: 'Threshold 92%',
      durationSec: 180,
      startFtpPct: 92,
      endFtpPct: 92,
    },
    {
      id: 'ex-8',
      type: 'steady',
      title: '3 min @ 50% FTP',
      label: 'Recovery 50%',
      durationSec: 180,
      startFtpPct: 50,
      endFtpPct: 50,
    },
    {
      id: 'ex-9',
      type: 'intervals',
      title: 'Set 1 · 12x (30s @ 115% + 30s @ 50%)',
      label: 'VO2 115%',
      durationSec: 30,
      startFtpPct: 115,
      endFtpPct: 115,
      repeat: 12,
      offDurationSec: 30,
      offFtpPct: 50,
      offLabel: 'Recover 50%',
    },
    {
      id: 'ex-10',
      type: 'steady',
      title: '3 min @ 50% FTP',
      label: 'Set Rest 50%',
      durationSec: 180,
      startFtpPct: 50,
      endFtpPct: 50,
    },
    {
      id: 'ex-11',
      type: 'intervals',
      title: 'Set 2 · 12x (30s @ 115% + 30s @ 50%)',
      label: 'VO2 115%',
      durationSec: 30,
      startFtpPct: 115,
      endFtpPct: 115,
      repeat: 12,
      offDurationSec: 30,
      offFtpPct: 50,
      offLabel: 'Recover 50%',
    },
    {
      id: 'ex-12',
      type: 'steady',
      title: '3 min @ 50% FTP',
      label: 'Set Rest 50%',
      durationSec: 180,
      startFtpPct: 50,
      endFtpPct: 50,
    },
    {
      id: 'ex-13',
      type: 'intervals',
      title: 'Set 3 · 12x (30s @ 115% + 30s @ 50%)',
      label: 'VO2 115%',
      durationSec: 30,
      startFtpPct: 115,
      endFtpPct: 115,
      repeat: 12,
      offDurationSec: 30,
      offFtpPct: 50,
      offLabel: 'Recover 50%',
    },
    {
      id: 'ex-14',
      type: 'ramp',
      title: '5 min ramp: 70% to 45% FTP',
      label: 'Cooldown 70→45%',
      durationSec: 300,
      startFtpPct: 70,
      endFtpPct: 45,
    },
  ],
};

function formatBlockDurationShort(sec: number): string {
  const s = Math.max(1, Math.round(sec));
  if (s >= 60 && s % 60 === 0) {
    return `${s / 60} min`;
  }
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}m${rem}s`;
  }
  return `${s}s`;
}

export function formatBlockTitle(block: WorkoutBlockSpec): string {
  if (block.title && block.title.trim().length > 0) {
    return block.title.trim();
  }
  const startPct = Math.round(block.startFtpPct);
  const endPct = Math.round(block.endFtpPct);
  if (block.type === 'intervals') {
    const reps = Math.max(1, Math.round(block.repeat ?? 1));
    const onDur = formatBlockDurationShort(block.durationSec);
    const offDur = formatBlockDurationShort(block.offDurationSec ?? 30);
    const offPct = Math.round(block.offFtpPct ?? 50);
    return `${reps}x (${onDur} @ ${startPct}% + ${offDur} @ ${offPct}%)`;
  }
  if (block.type === 'ramp' && Math.abs(endPct - startPct) >= 1) {
    return `${formatBlockDurationShort(block.durationSec)} ramp: ${startPct}% to ${endPct}% FTP`;
  }
  return `${formatBlockDurationShort(block.durationSec)} @ ${startPct}% FTP`;
}

/**
 * Converts a target FTP percentage into its Coggan FTP zone and Test Route road gradient (%).
 * Z1 (<55%): 0%, Z2 (55–75%): 4%, Z3 (76–90%): 8%, Z4 (91–105%): 15%, Z5+ (>105%): 25%.
 */
export function ftpPercentToWorkoutGrade(ftpPercent: number): {
  zoneId: CogganZoneId;
  gradePercent: number;
} {
  const zoneId = classifyCogganZone(ftpPercent, 100);
  return {
    zoneId,
    gradePercent: WORKOUT_ZONE_GRADIENTS[zoneId],
  };
}

/**
 * Expands any WorkoutDefinition into sequential flat timed segments and parent section titles.
 */
export function expandWorkoutDefinition(workout: WorkoutDefinition): {
  segments: WorkoutSegment[];
  sectionTitles: string[];
} {
  const blocks =
    workout.blocks && workout.blocks.length > 0
      ? workout.blocks
      : DEFAULT_WORKOUT_DEFINITION.blocks;
  const segments: WorkoutSegment[] = [];
  const sectionTitles: string[] = [];
  let cursorSec = 0;

  blocks.forEach((block, sectionIndex) => {
    const sectionTitle = formatBlockTitle(block);
    sectionTitles.push(sectionTitle);

    const safeDur = Math.max(5, Math.round(block.durationSec));
    const startPct = Math.max(20, Math.min(300, Number(block.startFtpPct) || 50));
    const endPct =
      block.type === 'ramp'
        ? Math.max(20, Math.min(300, Number(block.endFtpPct) || startPct))
        : startPct;
    const label =
      block.label && block.label.trim().length > 0
        ? block.label.trim()
        : block.type === 'ramp'
          ? `Ramp ${Math.round(startPct)}→${Math.round(endPct)}%`
          : `Block ${Math.round(startPct)}%`;

    if (block.type === 'intervals') {
      const reps = Math.max(1, Math.min(60, Math.round(block.repeat ?? 1)));
      const offDur = Math.max(0, Math.round(block.offDurationSec ?? 0));
      const offPct = Math.max(20, Math.min(300, Number(block.offFtpPct ?? 50)));
      const offLabel =
        block.offLabel && block.offLabel.trim().length > 0
          ? block.offLabel.trim()
          : `Recover ${Math.round(offPct)}%`;

      for (let r = 1; r <= reps; r++) {
        const repLabel = reps > 1 ? `${r}/${reps}` : undefined;
        segments.push({
          index: segments.length,
          sectionIndex,
          sectionTitle,
          label,
          durationSec: safeDur,
          startSec: cursorSec,
          endSec: cursorSec + safeDur,
          startFtpPct: startPct,
          endFtpPct: startPct,
          repLabel,
        });
        cursorSec += safeDur;

        if (offDur > 0) {
          segments.push({
            index: segments.length,
            sectionIndex,
            sectionTitle,
            label: offLabel,
            durationSec: offDur,
            startSec: cursorSec,
            endSec: cursorSec + offDur,
            startFtpPct: offPct,
            endFtpPct: offPct,
            repLabel,
          });
          cursorSec += offDur;
        }
      }
    } else {
      segments.push({
        index: segments.length,
        sectionIndex,
        sectionTitle,
        label,
        durationSec: safeDur,
        startSec: cursorSec,
        endSec: cursorSec + safeDur,
        startFtpPct: startPct,
        endFtpPct: endPct,
      });
      cursorSec += safeDur;
    }
  });

  return { segments, sectionTitles };
}

/**
 * Expands the default 14-section workout into sequential flat intervals with timestamps.
 */
export function buildExampleWorkoutSegments(): WorkoutSegment[] {
  return expandWorkoutDefinition(DEFAULT_WORKOUT_DEFINITION).segments;
}

export const DEFAULT_TEST_WORKOUT_FTP_WATTS = 315;

/**
 * Builds the complete workout route profile (distance, elevation, gradient & section predictions)
 * using the Martin et al. steady-state power-balance solver at the given FTP, rider config,
 * and WorkoutDefinition (defaults to the 14-section 68m VO2 Max 30/30s workout).
 */
export function buildWorkoutRouteProfile(
  ftpWatts: number = DEFAULT_TEST_WORKOUT_FTP_WATTS,
  physicsConfig?: Partial<PowerBalanceConfig>,
  workout: WorkoutDefinition = DEFAULT_WORKOUT_DEFINITION,
  trainerDifficulty = 1.0
): WorkoutRouteProfile {
  const safeFtp = Math.max(80, ftpWatts);
  const cfg = resolvePowerBalanceConfig(physicsConfig ?? DEFAULT_POWER_BALANCE_CONFIG);
  const { segments, sectionTitles } = expandWorkoutDefinition(workout);
  const sectionCount = sectionTitles.length;

  const timeline: WorkoutDistanceSample[] = [];
  let sAccum = 0;
  let horizAccum = 0;
  let yAccum = 2.0; // Start cleanly at base valley elevation 2.0m

  const secStartS = new Array<number>(sectionCount).fill(0);
  const secEndS = new Array<number>(sectionCount).fill(0);
  const secStartTime = new Array<number>(sectionCount).fill(0);
  const secEndTime = new Array<number>(sectionCount).fill(0);
  const secGainM = new Array<number>(sectionCount).fill(0);
  const secStarted = new Array<boolean>(sectionCount).fill(false);
  const secZones: Array<Set<CogganZoneId>> = Array.from(
    { length: sectionCount },
    () => new Set<CogganZoneId>()
  );

  for (const seg of segments) {
    if (!secStarted[seg.sectionIndex]) {
      secStarted[seg.sectionIndex] = true;
      secStartS[seg.sectionIndex] = sAccum;
      secStartTime[seg.sectionIndex] = seg.startSec;
    }

    for (let secOffset = 0; secOffset < seg.durationSec; secOffset++) {
      const frac =
        seg.durationSec > 1 ? (secOffset + 0.5) / seg.durationSec : 0.5;
      const ftpPct = seg.startFtpPct + (seg.endFtpPct - seg.startFtpPct) * frac;
      const targetWatts = safeFtp * (ftpPct / 100);
      const { zoneId, gradePercent } = ftpPercentToWorkoutGrade(ftpPct);
      const slope = gradePercent / 100;
      const theta = Math.atan(slope);
      const effectivePaceGrade = applyTrainerDifficultyToGrade(
        gradePercent,
        trainerDifficulty
      );
      const speedMs = getSteadyStateSpeedMs(targetWatts, effectivePaceGrade, cfg);

      secZones[seg.sectionIndex].add(zoneId);

      timeline.push({
        timeSec: seg.startSec + secOffset,
        s: sAccum,
        horizDistM: horizAccum,
        y: yAccum,
        ftpPct,
        targetWatts,
        zoneId,
        gradePercent,
        slope,
        sectionIndex: seg.sectionIndex,
        segmentIndex: seg.index,
        zoneName: `${zoneId} (${gradePercent}%) · ${seg.label}`,
      });

      const ds = speedMs; // 1 second step
      const dHoriz = ds * Math.cos(theta);
      const dy = ds * Math.sin(theta);

      sAccum += ds;
      horizAccum += dHoriz;
      yAccum += dy;
      if (dy > 0) {
        secGainM[seg.sectionIndex] += dy;
      }
    }

    secEndS[seg.sectionIndex] = sAccum;
    secEndTime[seg.sectionIndex] = seg.endSec;
  }

  // Final terminal sample at workout finish
  const lastSeg = segments[segments.length - 1];
  const endGradeInfo = ftpPercentToWorkoutGrade(lastSeg.endFtpPct);
  timeline.push({
    timeSec: lastSeg.endSec,
    s: sAccum,
    horizDistM: horizAccum,
    y: yAccum,
    ftpPct: lastSeg.endFtpPct,
    targetWatts: safeFtp * (lastSeg.endFtpPct / 100),
    zoneId: endGradeInfo.zoneId,
    gradePercent: endGradeInfo.gradePercent,
    slope: endGradeInfo.gradePercent / 100,
    sectionIndex: lastSeg.sectionIndex,
    segmentIndex: lastSeg.index,
    zoneName: 'Workout Finish',
  });

  const sections: WorkoutSectionSummary[] = sectionTitles.map((title, idx) => {
    const durationSec = Math.max(1, secEndTime[idx] - secStartTime[idx]);
    const distM = Math.max(0, secEndS[idx] - secStartS[idx]);
    const avgSpeedMs = distM / durationSec;
    const zoneList = Array.from(secZones[idx]);
    const primaryZoneId = zoneList[0] ?? 'Z1';
    const zoneSummary = zoneList
      .map((z) => `${z} (${WORKOUT_ZONE_GRADIENTS[z]}%)`)
      .join(' / ');

    return {
      sectionIndex: idx,
      title,
      zoneSummary,
      durationSec,
      startSec: secStartTime[idx],
      endSec: secEndTime[idx],
      startDistanceM: secStartS[idx],
      endDistanceM: secEndS[idx],
      distanceKm: distM / 1000,
      avgSpeedKmh: avgSpeedMs * MS_TO_KMH,
      avgSpeedMph: avgSpeedMs * MS_TO_MPH,
      elevationGainM: secGainM[idx],
      primaryZoneId,
      primaryGradePercent: WORKOUT_ZONE_GRADIENTS[primaryZoneId],
    };
  });

  const totalDurationSec = lastSeg.endSec;
  const totalElevationGainM = yAccum - 2.0;
  const avgSpeedMs = sAccum / Math.max(1, totalDurationSec);

  return {
    workoutId: workout.id,
    workoutName: workout.name,
    workoutSource: workout.source,
    pathLayout: workout.pathLayout ?? DEFAULT_WORKOUT_PATH_LAYOUT,
    ftpWatts: safeFtp,
    totalDurationSec,
    totalDistanceM: sAccum,
    totalHorizontalDistM: horizAccum,
    totalElevationGainM,
    avgSpeedKmh: avgSpeedMs * MS_TO_KMH,
    avgSpeedMph: avgSpeedMs * MS_TO_MPH,
    segments,
    sections,
    timeline,
  };
}

/**
 * Evaluates the live HUD workout interval state at elapsed time `elapsedSec`,
 * including steady-state predicted speed & interval distance from Martin et al.
 */
export function evaluateWorkoutAtTime(
  profile: WorkoutRouteProfile,
  elapsedSec: number,
  ftpWatts: number,
  physicsConfig: Partial<PowerBalanceConfig>,
  ergAutoEnabled: boolean,
  trainerDifficulty = 1.0
): ActiveWorkoutHudState {
  const safeFtp = Math.max(80, ftpWatts);
  const clampedElapsed = Math.max(0, Math.min(profile.totalDurationSec, elapsedSec));
  const completed = elapsedSec >= profile.totalDurationSec;

  // Binary search active segment by startSec/endSec
  const segs = profile.segments;
  let lo = 0;
  let hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (clampedElapsed >= segs[mid].endSec) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const seg = segs[lo];
  const segProgress =
    seg.durationSec > 0
      ? Math.max(0, Math.min(1, (clampedElapsed - seg.startSec) / seg.durationSec))
      : 1;
  const targetFtpPct = seg.startFtpPct + (seg.endFtpPct - seg.startFtpPct) * segProgress;
  const targetWatts = Math.round(safeFtp * (targetFtpPct / 100));
  const { zoneId, gradePercent } = ftpPercentToWorkoutGrade(targetFtpPct);
  const effectivePaceGrade = applyTrainerDifficultyToGrade(gradePercent, trainerDifficulty);

  const predictedSpeedMs = getSteadyStateSpeedMs(targetWatts, effectivePaceGrade, physicsConfig);
  const predictedIntervalDistKm = (predictedSpeedMs * seg.durationSec) / 1000;
  const nextSeg = lo + 1 < segs.length ? segs[lo + 1] : null;
  const nextIntervalLabel = nextSeg
    ? `${nextSeg.label} (${nextSeg.durationSec >= 60 ? `${Math.round(nextSeg.durationSec / 60)}m` : `${nextSeg.durationSec}s`})`
    : null;

  return {
    workoutId: profile.workoutId,
    workoutName: profile.workoutName,
    elapsedSec: clampedElapsed,
    totalDurationSec: profile.totalDurationSec,
    intervalRemainingSec: Math.max(0, seg.endSec - clampedElapsed),
    segmentIndex: seg.index,
    totalSegments: segs.length,
    sectionIndex: seg.sectionIndex,
    totalSections: profile.sections.length,
    sectionTitle: seg.sectionTitle,
    intervalLabel: seg.label,
    repLabel: seg.repLabel,
    targetFtpPct: Math.round(targetFtpPct),
    targetWatts,
    zoneId,
    zoneColor: WORKOUT_ZONE_COLORS[zoneId],
    targetGradePercent: gradePercent,
    predictedSpeedKmh: predictedSpeedMs * MS_TO_KMH,
    predictedSpeedMph: predictedSpeedMs * MS_TO_MPH,
    predictedIntervalDistKm,
    nextIntervalLabel,
    ergAutoEnabled,
    completed,
  };
}
