import {
  DEFAULT_TEST_WORKOUT_FTP_WATTS,
  DEFAULT_WORKOUT_DEFINITION,
  DEFAULT_WORKOUT_ID,
  DEFAULT_WORKOUT_PATH_LAYOUT,
  type WorkoutBlockSpec,
  type WorkoutCategory,
  type WorkoutDefinition,
} from './workoutRoute';

export const CUSTOM_WORKOUTS_STORAGE_KEY = 'dales-ride-custom-workouts-v1';
export const SELECTED_WORKOUT_STORAGE_KEY = 'dales-ride-selected-workout-id-v1';

/**
 * Curated built-in workout library ready to generate dynamic 3D workout roads on load.
 */
export const BUILTIN_WORKOUTS: readonly WorkoutDefinition[] = [
  DEFAULT_WORKOUT_DEFINITION,
  {
    id: 'builtin-sweet-spot-climb',
    name: '30m Sweet Spot Climb',
    category: 'Sweet Spot',
    source: 'builtin',
    description:
      'Progressive warmup into two sustained 8-minute Z3 Sweet Spot climbs (8% grade) with a steady valley recovery.',
    pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
    blocks: [
      {
        id: 'ss-1',
        type: 'ramp',
        title: '5 min warmup: 50% to 72% FTP',
        label: 'Warmup 50→72%',
        durationSec: 300,
        startFtpPct: 50,
        endFtpPct: 72,
      },
      {
        id: 'ss-2',
        type: 'steady',
        title: '8 min @ 88% FTP',
        label: 'Sweet Spot 88%',
        durationSec: 480,
        startFtpPct: 88,
        endFtpPct: 88,
      },
      {
        id: 'ss-3',
        type: 'steady',
        title: '3 min @ 52% FTP',
        label: 'Recovery 52%',
        durationSec: 180,
        startFtpPct: 52,
        endFtpPct: 52,
      },
      {
        id: 'ss-4',
        type: 'steady',
        title: '8 min @ 90% FTP',
        label: 'Sweet Spot 90%',
        durationSec: 480,
        startFtpPct: 90,
        endFtpPct: 90,
      },
      {
        id: 'ss-5',
        type: 'ramp',
        title: '6 min cooldown: 65% to 45% FTP',
        label: 'Cooldown 65→45%',
        durationSec: 360,
        startFtpPct: 65,
        endFtpPct: 45,
      },
    ],
  },
  {
    id: 'builtin-threshold-pyramids',
    name: '42m Threshold Pyramids',
    category: 'Threshold',
    source: 'builtin',
    description:
      'Classic 2-4-6-4-2 minute Z4 threshold staircase (15% grade ramps) separated by flat recovery valleys.',
    pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
    blocks: [
      {
        id: 'tp-1',
        type: 'ramp',
        title: '6 min warmup: 50% to 75% FTP',
        label: 'Warmup 50→75%',
        durationSec: 360,
        startFtpPct: 50,
        endFtpPct: 75,
      },
      {
        id: 'tp-2',
        type: 'steady',
        title: '2 min @ 94% FTP',
        label: 'Threshold 94%',
        durationSec: 120,
        startFtpPct: 94,
        endFtpPct: 94,
      },
      {
        id: 'tp-3',
        type: 'steady',
        title: '2 min @ 50% FTP',
        label: 'Recovery 50%',
        durationSec: 120,
        startFtpPct: 50,
        endFtpPct: 50,
      },
      {
        id: 'tp-4',
        type: 'steady',
        title: '4 min @ 98% FTP',
        label: 'Threshold 98%',
        durationSec: 240,
        startFtpPct: 98,
        endFtpPct: 98,
      },
      {
        id: 'tp-5',
        type: 'steady',
        title: '2 min @ 50% FTP',
        label: 'Recovery 50%',
        durationSec: 120,
        startFtpPct: 50,
        endFtpPct: 50,
      },
      {
        id: 'tp-6',
        type: 'steady',
        title: '6 min @ 102% FTP',
        label: 'Peak FTP 102%',
        durationSec: 360,
        startFtpPct: 102,
        endFtpPct: 102,
      },
      {
        id: 'tp-7',
        type: 'steady',
        title: '3 min @ 50% FTP',
        label: 'Recovery 50%',
        durationSec: 180,
        startFtpPct: 50,
        endFtpPct: 50,
      },
      {
        id: 'tp-8',
        type: 'steady',
        title: '4 min @ 98% FTP',
        label: 'Threshold 98%',
        durationSec: 240,
        startFtpPct: 98,
        endFtpPct: 98,
      },
      {
        id: 'tp-9',
        type: 'steady',
        title: '2 min @ 50% FTP',
        label: 'Recovery 50%',
        durationSec: 120,
        startFtpPct: 50,
        endFtpPct: 50,
      },
      {
        id: 'tp-10',
        type: 'steady',
        title: '2 min @ 94% FTP',
        label: 'Threshold 94%',
        durationSec: 120,
        startFtpPct: 94,
        endFtpPct: 94,
      },
      {
        id: 'tp-11',
        type: 'steady',
        title: '4 min @ 68% FTP',
        label: 'Tempo Float 68%',
        durationSec: 240,
        startFtpPct: 68,
        endFtpPct: 68,
      },
      {
        id: 'tp-12',
        type: 'ramp',
        title: '5 min cooldown: 65% to 45% FTP',
        label: 'Cooldown 65→45%',
        durationSec: 300,
        startFtpPct: 65,
        endFtpPct: 45,
      },
    ],
  },
  {
    id: 'builtin-sprint-bursts',
    name: '20m Sprint & Anaerobic Bursts',
    category: 'Sprint',
    source: 'builtin',
    description:
      'Short punchy neuromuscular workout featuring 6 explosive 20s @ 180% FTP walls (25% grade) with generous flat recovery.',
    pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
    blocks: [
      {
        id: 'sp-1',
        type: 'ramp',
        title: '4 min warmup: 50% to 70% FTP',
        label: 'Warmup 50→70%',
        durationSec: 240,
        startFtpPct: 50,
        endFtpPct: 70,
      },
      {
        id: 'sp-2',
        type: 'intervals',
        title: '6x (20s @ 180% + 1m40s @ 52%)',
        label: 'Sprint 180%',
        durationSec: 20,
        startFtpPct: 180,
        endFtpPct: 180,
        repeat: 6,
        offDurationSec: 100,
        offFtpPct: 52,
        offLabel: 'Spin 52%',
      },
      {
        id: 'sp-3',
        type: 'ramp',
        title: '4 min cooldown: 60% to 45% FTP',
        label: 'Cooldown 60→45%',
        durationSec: 240,
        startFtpPct: 60,
        endFtpPct: 45,
      },
    ],
  },
  {
    id: 'builtin-endurance-rollers',
    name: '40m Endurance & Tempo Rollers',
    category: 'Endurance',
    source: 'builtin',
    description:
      'Rhythmic Z2/Z3 rolling road alternating 4% endurance climbs and 8% tempo pitches for steady aerobic mileage.',
    pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
    blocks: [
      {
        id: 'er-1',
        type: 'steady',
        title: '5 min @ 52% FTP',
        label: 'Warmup 52%',
        durationSec: 300,
        startFtpPct: 52,
        endFtpPct: 52,
      },
      {
        id: 'er-2',
        type: 'intervals',
        title: '4x (5m @ 72% + 2m @ 84%)',
        label: 'Endurance 72%',
        durationSec: 300,
        startFtpPct: 72,
        endFtpPct: 72,
        repeat: 4,
        offDurationSec: 120,
        offFtpPct: 84,
        offLabel: 'Tempo 84%',
      },
      {
        id: 'er-3',
        type: 'steady',
        title: '7 min @ 50% FTP',
        label: 'Cooldown 50%',
        durationSec: 420,
        startFtpPct: 50,
        endFtpPct: 50,
      },
    ],
  },
  {
    id: 'builtin-ftp-ramp-test',
    name: '15m FTP Ramp Test',
    category: 'Ramp Test',
    source: 'builtin',
    description:
      'Ascending 1-minute steps from 55% to 132% FTP that steepen smoothly across every Coggan grade tier from 0% to 25%.',
    pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
    blocks: [
      {
        id: 'rt-0',
        type: 'steady',
        title: '3 min warmup @ 48% FTP',
        label: 'Warmup 48%',
        durationSec: 180,
        startFtpPct: 48,
        endFtpPct: 48,
      },
      ...[55, 62, 69, 76, 83, 90, 97, 104, 111, 118, 125, 132].map(
        (pct, idx): WorkoutBlockSpec => ({
          id: `rt-step-${idx + 1}`,
          type: 'steady',
          title: `Step ${idx + 1} · 1 min @ ${pct}% FTP`,
          label: `Step ${pct}%`,
          durationSec: 60,
          startFtpPct: pct,
          endFtpPct: pct,
        })
      ),
    ],
  },
];

export interface WorkoutParseSuccess {
  ok: true;
  workout: WorkoutDefinition;
  format: 'zwo' | 'erg' | 'mrc';
  warnings: string[];
}

export interface WorkoutParseFailure {
  ok: false;
  error: string;
}

export type WorkoutParseResult = WorkoutParseSuccess | WorkoutParseFailure;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function stripFileExtension(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

function makeUniqueWorkoutId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function parseXmlAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([A-Za-z_][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(attrString)) !== null) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  }
  return attrs;
}

function toFtpPercentFromZwiftPower(raw: string | undefined, fallbackPct: number): number {
  if (raw === undefined || raw === '') return fallbackPct;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallbackPct;
  // Zwift XML stores FTP fractions (e.g., 0.75 = 75%, 1.2 = 120%), though some tools write 75 directly
  const pct = num <= 4.5 ? num * 100 : num;
  return Math.max(25, Math.min(280, Math.round(pct * 10) / 10));
}

/**
 * Pure TypeScript parser for Zwift `.zwo` XML workout files.
 * Works identically in browser and Node.js test environments.
 */
export function parseZwoWorkout(
  content: string,
  fileName = 'imported.zwo'
): WorkoutParseResult {
  const trimmed = content.trim();
  if (!trimmed || !/<workout_file\b|<workout\b/i.test(trimmed)) {
    return {
      ok: false,
      error: 'Not a valid .zwo file — expected <workout_file> and <workout> XML tags.',
    };
  }

  const nameMatch = trimmed.match(/<name>([\s\S]*?)<\/name>/i);
  const descMatch = trimmed.match(/<description>([\s\S]*?)<\/description>/i);
  const workoutBodyMatch = trimmed.match(/<workout\b[^>]*>([\s\S]*?)<\/workout>/i);

  if (!workoutBodyMatch) {
    return {
      ok: false,
      error: 'No <workout> section found in the .zwo file.',
    };
  }

  const body = workoutBodyMatch[1];
  const tagRegex = /<(Warmup|Cooldown|Ramp|SteadyState|IntervalsT|FreeRide)\b([^>]*?)\/?>/gi;
  const blocks: WorkoutBlockSpec[] = [];
  const warnings: string[] = [];

  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = tagRegex.exec(body)) !== null) {
    const tag = match[1].toLowerCase();
    const attrs = parseXmlAttributes(match[2]);
    idx++;

    if (tag === 'intervalst') {
      const repeat = Math.max(1, Math.min(60, Math.round(Number(attrs.repeat) || 1)));
      const onDur = Math.max(5, Math.round(Number(attrs.onduration) || 30));
      const offDur = Math.max(5, Math.round(Number(attrs.offduration) || 30));
      const onPct = toFtpPercentFromZwiftPower(attrs.onpower, 110);
      const offPct = toFtpPercentFromZwiftPower(attrs.offpower, 50);
      blocks.push({
        id: `zwo-${idx}`,
        type: 'intervals',
        label: `On ${Math.round(onPct)}%`,
        durationSec: onDur,
        startFtpPct: onPct,
        endFtpPct: onPct,
        repeat,
        offDurationSec: offDur,
        offFtpPct: offPct,
        offLabel: `Off ${Math.round(offPct)}%`,
      });
    } else if (tag === 'warmup' || tag === 'cooldown' || tag === 'ramp') {
      const durationSec = Math.max(5, Math.round(Number(attrs.duration) || 180));
      const defaultLow = tag === 'cooldown' ? 70 : 50;
      const defaultHigh = tag === 'cooldown' ? 45 : 75;
      const startPct = toFtpPercentFromZwiftPower(attrs.powerlow, defaultLow);
      const endPct = toFtpPercentFromZwiftPower(attrs.powerhigh, defaultHigh);
      const isRamp = Math.abs(endPct - startPct) >= 1;
      const prefix =
        tag === 'warmup' ? 'Warmup' : tag === 'cooldown' ? 'Cooldown' : 'Ramp';
      blocks.push({
        id: `zwo-${idx}`,
        type: isRamp ? 'ramp' : 'steady',
        label: isRamp
          ? `${prefix} ${Math.round(startPct)}→${Math.round(endPct)}%`
          : `${prefix} ${Math.round(startPct)}%`,
        durationSec,
        startFtpPct: startPct,
        endFtpPct: isRamp ? endPct : startPct,
      });
    } else if (tag === 'steadystate') {
      const durationSec = Math.max(5, Math.round(Number(attrs.duration) || 60));
      const pct = toFtpPercentFromZwiftPower(attrs.power ?? attrs.powerlow, 75);
      blocks.push({
        id: `zwo-${idx}`,
        type: 'steady',
        label: `Steady ${Math.round(pct)}%`,
        durationSec,
        startFtpPct: pct,
        endFtpPct: pct,
      });
    } else if (tag === 'freeride') {
      const durationSec = Math.max(5, Math.round(Number(attrs.duration) || 120));
      blocks.push({
        id: `zwo-${idx}`,
        type: 'steady',
        label: 'Free Ride 60%',
        durationSec,
        startFtpPct: 60,
        endFtpPct: 60,
      });
      warnings.push('Converted FreeRide block to 60% FTP endurance segment.');
    }
  }

  if (blocks.length === 0) {
    return {
      ok: false,
      error: 'No supported interval blocks found inside <workout>.',
    };
  }

  const name =
    (nameMatch && decodeXmlEntities(nameMatch[1])) ||
    stripFileExtension(fileName) ||
    'Imported ZWO Workout';
  const description =
    (descMatch && decodeXmlEntities(descMatch[1])) ||
    `Imported from ${fileName} (${blocks.length} sections).`;

  return {
    ok: true,
    format: 'zwo',
    warnings,
    workout: {
      id: makeUniqueWorkoutId('imported'),
      name,
      category: 'Imported',
      source: 'imported',
      description,
      pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
      blocks,
    },
  };
}

/**
 * Pure TypeScript parser for `.erg` (absolute Watts) and `.mrc` (% FTP) workout files.
 */
export function parseErgMrcWorkout(
  content: string,
  fileName = 'imported.mrc',
  activeFtpWatts: number = DEFAULT_TEST_WORKOUT_FTP_WATTS
): WorkoutParseResult {
  const lines = content.split(/\r?\n/);
  let section: 'none' | 'header' | 'data' = 'none';
  let headerName = '';
  let headerDesc = '';
  let headerFtp: number | null = null;
  let isWattsMode = fileName.toLowerCase().endsWith('.erg');
  let isPercentMode = fileName.toLowerCase().endsWith('.mrc');

  const rawPoints: Array<{ min: number; value: number }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;

    const upper = line.toUpperCase();
    if (upper === '[COURSE HEADER]') {
      section = 'header';
      continue;
    }
    if (upper === '[END COURSE HEADER]') {
      section = 'none';
      continue;
    }
    if (upper === '[COURSE DATA]') {
      section = 'data';
      continue;
    }
    if (upper === '[END COURSE DATA]') {
      section = 'none';
      continue;
    }

    if (section === 'header') {
      const eqIdx = line.indexOf('=');
      if (eqIdx > 0) {
        const key = line.slice(0, eqIdx).trim().toUpperCase();
        const val = line.slice(eqIdx + 1).trim();
        if (key === 'FILE NAME' && val) headerName = stripFileExtension(val);
        if (key === 'DESCRIPTION' && val) headerDesc = val;
        if (key === 'FTP') {
          const parsedFtp = Number(val);
          if (Number.isFinite(parsedFtp) && parsedFtp >= 60) {
            headerFtp = parsedFtp;
          }
        }
      } else if (upper.includes('WATTS')) {
        isWattsMode = true;
        isPercentMode = false;
      } else if (upper.includes('PERCENT')) {
        isPercentMode = true;
        isWattsMode = false;
      }
    } else if (section === 'data') {
      const parts = line.split(/[\s,\t]+/).filter(Boolean);
      if (parts.length >= 2) {
        const min = Number(parts[0]);
        const value = Number(parts[1]);
        if (Number.isFinite(min) && Number.isFinite(value)) {
          rawPoints.push({ min, value });
        }
      }
    }
  }

  if (rawPoints.length < 2) {
    return {
      ok: false,
      error:
        'Could not parse [COURSE DATA] points — expected at least two "minutes power" rows.',
    };
  }

  const refFtp = Math.max(80, headerFtp ?? activeFtpWatts);
  const warnings: string[] = [];

  // Auto-detect watts vs percent if neither extension nor header explicitly declared it
  if (!isWattsMode && !isPercentMode) {
    const maxVal = Math.max(...rawPoints.map((p) => p.value));
    isWattsMode = maxVal > 180;
  }

  if (isWattsMode && headerFtp === null) {
    warnings.push(`Converted absolute watts to % FTP using your Rider Profile FTP (${refFtp}W).`);
  }

  const toFtpPct = (val: number) => {
    const rawPct = isWattsMode ? (val / refFtp) * 100 : val;
    return Math.max(25, Math.min(280, Math.round(rawPct * 10) / 10));
  };

  const blocks: WorkoutBlockSpec[] = [];
  for (let i = 0; i < rawPoints.length - 1; i++) {
    const a = rawPoints[i];
    const b = rawPoints[i + 1];
    const durationSec = Math.round((b.min - a.min) * 60);
    if (durationSec < 1) continue; // Skip instantaneous vertical step edges (same timestamp)

    const startPct = toFtpPct(a.value);
    const endPct = toFtpPct(b.value);
    const isRamp = Math.abs(endPct - startPct) >= 1;

    // Merge consecutive identical steady blocks for cleanliness
    const prev = blocks[blocks.length - 1];
    if (
      !isRamp &&
      prev &&
      prev.type === 'steady' &&
      Math.abs(prev.startFtpPct - startPct) < 0.5
    ) {
      prev.durationSec += durationSec;
      continue;
    }

    blocks.push({
      id: `erg-${blocks.length + 1}`,
      type: isRamp ? 'ramp' : 'steady',
      label: isRamp
        ? `Ramp ${Math.round(startPct)}→${Math.round(endPct)}%`
        : `Steady ${Math.round(startPct)}%`,
      durationSec: Math.max(5, durationSec),
      startFtpPct: startPct,
      endFtpPct: isRamp ? endPct : startPct,
    });
  }

  if (blocks.length === 0) {
    return {
      ok: false,
      error: 'No timed segments with positive duration were found in [COURSE DATA].',
    };
  }

  const format: 'erg' | 'mrc' = isWattsMode ? 'erg' : 'mrc';
  const name =
    headerName || stripFileExtension(fileName) || `Imported ${format.toUpperCase()} Workout`;
  const description =
    headerDesc ||
    `Imported from ${fileName} (${blocks.length} sections, ${format.toUpperCase()}).`;

  return {
    ok: true,
    format,
    warnings,
    workout: {
      id: makeUniqueWorkoutId('imported'),
      name,
      category: 'Imported',
      source: 'imported',
      description,
      pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
      blocks,
    },
  };
}

/**
 * Auto-detects and parses `.zwo`, `.erg`, or `.mrc` workout files into a normalized WorkoutDefinition.
 */
export function parseWorkoutFile(
  fileName: string,
  content: string,
  activeFtpWatts: number = DEFAULT_TEST_WORKOUT_FTP_WATTS
): WorkoutParseResult {
  const lower = fileName.trim().toLowerCase();
  const trimmed = content.trim();
  if (!trimmed) {
    return { ok: false, error: 'The uploaded workout file is empty.' };
  }

  if (lower.endsWith('.zwo') || /<workout_file\b|<workout\b/i.test(trimmed)) {
    return parseZwoWorkout(trimmed, fileName);
  }
  if (lower.endsWith('.erg') || lower.endsWith('.mrc') || /\[COURSE DATA\]/i.test(trimmed)) {
    return parseErgMrcWorkout(trimmed, fileName, activeFtpWatts);
  }

  return {
    ok: false,
    error: 'Unsupported workout format. Please upload a .zwo (Zwift), .erg, or .mrc file.',
  };
}

export function normalizeWorkoutBlock(
  raw: Partial<WorkoutBlockSpec>,
  fallbackIndex = 0
): WorkoutBlockSpec {
  const type: WorkoutBlockSpec['type'] =
    raw.type === 'ramp' || raw.type === 'intervals' ? raw.type : 'steady';
  const startFtpPct = Math.max(
    25,
    Math.min(280, Math.round((Number(raw.startFtpPct) || 50) * 10) / 10)
  );
  const endFtpPct =
    type === 'ramp'
      ? Math.max(25, Math.min(280, Math.round((Number(raw.endFtpPct) || startFtpPct) * 10) / 10))
      : startFtpPct;
  const durationSec = Math.max(5, Math.min(7200, Math.round(Number(raw.durationSec) || 60)));

  const base: WorkoutBlockSpec = {
    id:
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id
        : `blk-${fallbackIndex + 1}`,
    type,
    title: typeof raw.title === 'string' && raw.title.trim().length > 0 ? raw.title.trim() : undefined,
    label:
      typeof raw.label === 'string' && raw.label.trim().length > 0
        ? raw.label.trim()
        : type === 'ramp'
          ? `Ramp ${Math.round(startFtpPct)}→${Math.round(endFtpPct)}%`
          : `Block ${Math.round(startFtpPct)}%`,
    durationSec,
    startFtpPct,
    endFtpPct,
  };

  if (type === 'intervals') {
    base.repeat = Math.max(1, Math.min(60, Math.round(Number(raw.repeat) || 4)));
    base.offDurationSec = Math.max(
      5,
      Math.min(3600, Math.round(Number(raw.offDurationSec) || 30))
    );
    base.offFtpPct = Math.max(
      25,
      Math.min(280, Math.round((Number(raw.offFtpPct) || 50) * 10) / 10)
    );
    base.offLabel =
      typeof raw.offLabel === 'string' && raw.offLabel.trim().length > 0
        ? raw.offLabel.trim()
        : `Recover ${Math.round(base.offFtpPct)}%`;
  }

  return base;
}

export function normalizeWorkoutDefinition(raw: unknown): WorkoutDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.blocks) || obj.blocks.length === 0) return null;

  const blocks = obj.blocks.map((b, idx) =>
    normalizeWorkoutBlock(
      b && typeof b === 'object' ? (b as Partial<WorkoutBlockSpec>) : {},
      idx
    )
  );
  const source: WorkoutDefinition['source'] =
    obj.source === 'builtin' || obj.source === 'imported' ? obj.source : 'custom';
  const allowedCategories: WorkoutCategory[] = [
    'VO2 Max',
    'Threshold',
    'Sweet Spot',
    'Sprint',
    'Endurance',
    'Ramp Test',
    'Imported',
    'Custom',
  ];
  const category = allowedCategories.includes(obj.category as WorkoutCategory)
    ? (obj.category as WorkoutCategory)
    : source === 'imported'
      ? 'Imported'
      : 'Custom';

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : makeUniqueWorkoutId(source),
    name:
      typeof obj.name === 'string' && obj.name.trim().length > 0
        ? obj.name.trim()
        : 'Custom Workout',
    category,
    source,
    description:
      typeof obj.description === 'string' && obj.description.trim().length > 0
        ? obj.description.trim()
        : `${blocks.length} interval blocks`,
    pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
    blocks,
  };
}

export function createStarterCustomWorkout(): WorkoutDefinition {
  return {
    id: makeUniqueWorkoutId('custom'),
    name: 'Custom Interval Session',
    category: 'Custom',
    source: 'custom',
    description: 'Editable custom workout with warmup, high-intensity repeats, and cooldown.',
    pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
    blocks: [
      {
        id: 'c-1',
        type: 'ramp',
        label: 'Warmup 50→70%',
        durationSec: 180,
        startFtpPct: 50,
        endFtpPct: 70,
      },
      {
        id: 'c-2',
        type: 'intervals',
        label: 'Threshold 105%',
        durationSec: 60,
        startFtpPct: 105,
        endFtpPct: 105,
        repeat: 6,
        offDurationSec: 60,
        offFtpPct: 52,
        offLabel: 'Recover 52%',
      },
      {
        id: 'c-3',
        type: 'ramp',
        label: 'Cooldown 65→45%',
        durationSec: 180,
        startFtpPct: 65,
        endFtpPct: 45,
      },
    ],
  };
}

export function cloneWorkoutForEditing(sourceWorkout: WorkoutDefinition): WorkoutDefinition {
  return {
    ...sourceWorkout,
    id: makeUniqueWorkoutId('custom'),
    name:
      sourceWorkout.source === 'builtin'
        ? `${sourceWorkout.name} (Copy)`
        : sourceWorkout.name,
    source: 'custom',
    category: 'Custom',
    blocks: sourceWorkout.blocks.map((b, idx) => ({
      ...b,
      id: `edit-${Date.now().toString(36)}-${idx}`,
      title: undefined, // Let editor auto-format title as parameters change
    })),
  };
}

export function loadCustomWorkouts(): WorkoutDefinition[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_WORKOUTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const results: WorkoutDefinition[] = [];
    for (const item of parsed) {
      const normalized = normalizeWorkoutDefinition(item);
      if (normalized && normalized.source !== 'builtin') {
        results.push(normalized);
      }
    }
    return results;
  } catch {
    return [];
  }
}

export function saveCustomWorkouts(workouts: WorkoutDefinition[]): void {
  try {
    const persistable = workouts.filter((w) => w.source !== 'builtin');
    window.localStorage.setItem(CUSTOM_WORKOUTS_STORAGE_KEY, JSON.stringify(persistable));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function loadSelectedWorkoutId(): string {
  try {
    const stored = window.localStorage.getItem(SELECTED_WORKOUT_STORAGE_KEY);
    if (stored && stored.trim().length > 0) return stored.trim();
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_WORKOUT_ID;
}

export function saveSelectedWorkoutId(id: string): void {
  try {
    window.localStorage.setItem(SELECTED_WORKOUT_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors
  }
}

export function resolveWorkoutById(
  id: string,
  customWorkouts: readonly WorkoutDefinition[]
): WorkoutDefinition {
  const fromBuiltin = BUILTIN_WORKOUTS.find((w) => w.id === id);
  if (fromBuiltin) return fromBuiltin;
  const fromCustom = customWorkouts.find((w) => w.id === id);
  if (fromCustom) return fromCustom;
  return DEFAULT_WORKOUT_DEFINITION;
}
