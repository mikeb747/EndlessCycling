import { AIR_DENSITY_KG_M3 } from './VirtualDrivetrain';
import {
  DEFAULT_POWER_BALANCE_CONFIG,
  type PowerBalanceConfig,
} from '../physics/powerBalance';

export interface RiderProfileSettings {
  /** Functional Threshold Power in Watts (default 315 W) */
  ftpWatts: number;
  /** Rider body mass in kg (default 75.0 kg) */
  riderWeightKg: number;
  /** Complete bicycle + kit mass in kg (default 7.5 kg) */
  bikeWeightKg: number;
  /** Aerodynamic drag area CdA in m² (default 0.29 m²) */
  dragAreaM2: number;
  /** Tire rolling resistance coefficient Crr (default 0.0038) */
  rollingResistance: number;
  /** Mechanical drivetrain efficiency in percent (default 97.0%) */
  drivetrainEfficiencyPct: number;
  /** Zwift-style smart trainer gradient scaling in percent (0 = Flat/Off, 50 = 0.5 Default, 100 = 1:1 Max) */
  trainerDifficultyPct: number;
}

export type CogganZoneId = 'Z1' | 'Z2' | 'Z3' | 'Z4' | 'Z5+';

export interface CogganFtpZone {
  id: CogganZoneId;
  name: string;
  percentLabel: string;
  minPercent: number | null;
  maxPercent: number | null;
  minWatts: number | null;
  maxWatts: number | null;
  wattsLabel: string;
  wkgLabel: string;
  /** Accent hex tuned for legible contrast on dark forest surfaces */
  accentHex: string;
  /** Bar fill width percentage for compact visual hierarchy */
  barWidthPct: number;
}

export const RIDER_PROFILE_BOUNDS = {
  ftpWatts: { min: 80, max: 500, step: 5 },
  riderWeightKg: { min: 35, max: 150, step: 0.5 },
  bikeWeightKg: { min: 5, max: 25, step: 0.1 },
  dragAreaM2: { min: 0.18, max: 0.65, step: 0.01 },
  rollingResistance: { min: 0.002, max: 0.012, step: 0.0002 },
  drivetrainEfficiencyPct: { min: 85, max: 100, step: 0.5 },
  trainerDifficultyPct: { min: 0, max: 100, step: 5 },
} as const;

export const DEFAULT_RIDER_PROFILE: RiderProfileSettings = {
  ftpWatts: 315,
  riderWeightKg: DEFAULT_POWER_BALANCE_CONFIG.riderMassKg,
  bikeWeightKg: DEFAULT_POWER_BALANCE_CONFIG.bikeMassKg,
  dragAreaM2: DEFAULT_POWER_BALANCE_CONFIG.cdA,
  rollingResistance: DEFAULT_POWER_BALANCE_CONFIG.crr,
  drivetrainEfficiencyPct: DEFAULT_POWER_BALANCE_CONFIG.drivetrainEfficiency * 100,
  trainerDifficultyPct: 50,
};

export function riderProfileToPowerBalanceConfig(
  profile: RiderProfileSettings,
  overrides?: Partial<PowerBalanceConfig>
): PowerBalanceConfig {
  return {
    ...DEFAULT_POWER_BALANCE_CONFIG,
    riderMassKg: profile.riderWeightKg,
    bikeMassKg: profile.bikeWeightKg,
    cdA: profile.dragAreaM2,
    crr: profile.rollingResistance,
    drivetrainEfficiency: Math.max(0.5, Math.min(1, profile.drivetrainEfficiencyPct / 100)),
    ...overrides,
  };
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function normalizeRiderProfile(
  raw?: Partial<Record<keyof RiderProfileSettings, unknown>> | null
): RiderProfileSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_RIDER_PROFILE };
  }

  return {
    ftpWatts: Math.round(
      clampNumber(
        raw.ftpWatts,
        DEFAULT_RIDER_PROFILE.ftpWatts,
        RIDER_PROFILE_BOUNDS.ftpWatts.min,
        RIDER_PROFILE_BOUNDS.ftpWatts.max
      )
    ),
    riderWeightKg: roundTo(
      clampNumber(
        raw.riderWeightKg,
        DEFAULT_RIDER_PROFILE.riderWeightKg,
        RIDER_PROFILE_BOUNDS.riderWeightKg.min,
        RIDER_PROFILE_BOUNDS.riderWeightKg.max
      ),
      1
    ),
    bikeWeightKg: roundTo(
      clampNumber(
        raw.bikeWeightKg,
        DEFAULT_RIDER_PROFILE.bikeWeightKg,
        RIDER_PROFILE_BOUNDS.bikeWeightKg.min,
        RIDER_PROFILE_BOUNDS.bikeWeightKg.max
      ),
      1
    ),
    dragAreaM2: roundTo(
      clampNumber(
        raw.dragAreaM2,
        DEFAULT_RIDER_PROFILE.dragAreaM2,
        RIDER_PROFILE_BOUNDS.dragAreaM2.min,
        RIDER_PROFILE_BOUNDS.dragAreaM2.max
      ),
      2
    ),
    rollingResistance: roundTo(
      clampNumber(
        raw.rollingResistance,
        DEFAULT_RIDER_PROFILE.rollingResistance,
        RIDER_PROFILE_BOUNDS.rollingResistance.min,
        RIDER_PROFILE_BOUNDS.rollingResistance.max
      ),
      4
    ),
    drivetrainEfficiencyPct: roundTo(
      clampNumber(
        raw.drivetrainEfficiencyPct,
        DEFAULT_RIDER_PROFILE.drivetrainEfficiencyPct,
        RIDER_PROFILE_BOUNDS.drivetrainEfficiencyPct.min,
        RIDER_PROFILE_BOUNDS.drivetrainEfficiencyPct.max
      ),
      1
    ),
    trainerDifficultyPct: Math.round(
      clampNumber(
        raw.trainerDifficultyPct,
        DEFAULT_RIDER_PROFILE.trainerDifficultyPct,
        RIDER_PROFILE_BOUNDS.trainerDifficultyPct.min,
        RIDER_PROFILE_BOUNDS.trainerDifficultyPct.max
      )
    ),
  };
}

export function computeTotalSystemMassKg(profile: RiderProfileSettings): number {
  return roundTo(profile.riderWeightKg + profile.bikeWeightKg, 1);
}

export function computeFtpWkg(profile: RiderProfileSettings): number {
  const safeWeight = Math.max(1, profile.riderWeightKg);
  return roundTo(profile.ftpWatts / safeWeight, 2);
}

/**
 * Converts aerodynamic drag area CdA (m²) to the Bluetooth SIG FTMS wind resistance
 * coefficient Cw (kg/m) = air density (1.225 kg/m³) × CdA.
 */
export function dragAreaToFtmsWindCoeff(dragAreaM2: number): number {
  const safeCda = Math.max(0.1, dragAreaM2);
  return roundTo(safeCda * AIR_DENSITY_KG_M3, 2);
}

/**
 * Computes the 5-tier standard Coggan FTP power zones:
 * - Z1: < 55% (Active Recovery)
 * - Z2: 55–75% (Endurance)
 * - Z3: 76–90% (Tempo)
 * - Z4: 91–105% (Lactate Threshold)
 * - Z5+: > 105% (VO2 Max & Anaerobic)
 */
export function computeCogganFtpZones(
  ftpWatts: number,
  riderWeightKg: number = DEFAULT_RIDER_PROFILE.riderWeightKg
): CogganFtpZone[] {
  const ftp = Math.max(1, Math.round(ftpWatts));
  const weight = Math.max(1, riderWeightKg);

  const z2Min = Math.round(ftp * 0.55);
  const z2Max = Math.round(ftp * 0.75);
  const z3Min = Math.max(z2Max + 1, Math.round(ftp * 0.76));
  const z3Max = Math.round(ftp * 0.9);
  const z4Min = Math.max(z3Max + 1, Math.round(ftp * 0.91));
  const z4Max = Math.round(ftp * 1.05);

  const fmtWkg = (w: number) => (w / weight).toFixed(2);

  return [
    {
      id: 'Z1',
      name: 'Active Recovery',
      percentLabel: '< 55%',
      minPercent: null,
      maxPercent: 55,
      minWatts: null,
      maxWatts: Math.max(0, z2Min - 1),
      wattsLabel: `< ${z2Min} W`,
      wkgLabel: `< ${fmtWkg(z2Min)}`,
      accentHex: '#8fa8b8',
      barWidthPct: 36,
    },
    {
      id: 'Z2',
      name: 'Endurance',
      percentLabel: '55–75%',
      minPercent: 55,
      maxPercent: 75,
      minWatts: z2Min,
      maxWatts: z2Max,
      wattsLabel: `${z2Min}–${z2Max} W`,
      wkgLabel: `${fmtWkg(z2Min)}–${fmtWkg(z2Max)}`,
      accentHex: '#5bc0be',
      barWidthPct: 54,
    },
    {
      id: 'Z3',
      name: 'Tempo',
      percentLabel: '76–90%',
      minPercent: 76,
      maxPercent: 90,
      minWatts: z3Min,
      maxWatts: z3Max,
      wattsLabel: `${z3Min}–${z3Max} W`,
      wkgLabel: `${fmtWkg(z3Min)}–${fmtWkg(z3Max)}`,
      accentHex: '#7ee288',
      barWidthPct: 70,
    },
    {
      id: 'Z4',
      name: 'Threshold',
      percentLabel: '91–105%',
      minPercent: 91,
      maxPercent: 105,
      minWatts: z4Min,
      maxWatts: z4Max,
      wattsLabel: `${z4Min}–${z4Max} W`,
      wkgLabel: `${fmtWkg(z4Min)}–${fmtWkg(z4Max)}`,
      accentHex: '#e9b44c',
      barWidthPct: 86,
    },
    {
      id: 'Z5+',
      name: 'VO2 Max+',
      percentLabel: '> 105%',
      minPercent: 105,
      maxPercent: null,
      minWatts: z4Max + 1,
      maxWatts: null,
      wattsLabel: `> ${z4Max} W`,
      wkgLabel: `> ${fmtWkg(z4Max)}`,
      accentHex: '#f07a6a',
      barWidthPct: 100,
    },
  ];
}

/**
 * Classifies an instantaneous power output (Watts) into a standard Coggan FTP zone.
 */
export function classifyCogganZone(watts: number, ftpWatts: number): CogganZoneId {
  const safeFtp = Math.max(1, ftpWatts);
  const pct = (Math.max(0, watts) / safeFtp) * 100;
  if (pct < 55) return 'Z1';
  if (pct <= 75) return 'Z2';
  if (pct <= 90) return 'Z3';
  if (pct <= 105) return 'Z4';
  return 'Z5+';
}
