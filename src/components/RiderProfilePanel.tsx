import React, { useMemo } from 'react';
import {
  computeCogganFtpZones,
  computeFtpWkg,
  computeTotalSystemMassKg,
  DEFAULT_RIDER_PROFILE,
  RIDER_PROFILE_BOUNDS,
  type RiderProfileSettings,
} from '../game/riderProfile';
import { applyTrainerDifficultyToGrade } from '../game/VirtualDrivetrain';

interface RiderProfilePanelProps {
  idPrefix: string;
  riderProfile: RiderProfileSettings;
  onChangeRiderProfile: (patch: Partial<RiderProfileSettings>) => void;
  onResetRiderProfile?: () => void;
  compact?: boolean;
}

interface SliderFieldDef {
  key: keyof RiderProfileSettings;
  label: string;
  subtitle: string;
  unit: string;
  decimals: number;
  min: number;
  max: number;
  step: number;
}

const PROFILE_FIELDS: SliderFieldDef[] = [
  {
    key: 'ftpWatts',
    label: 'Rider FTP',
    subtitle: 'Functional threshold power (1-hour effort)',
    unit: 'W',
    decimals: 0,
    min: RIDER_PROFILE_BOUNDS.ftpWatts.min,
    max: RIDER_PROFILE_BOUNDS.ftpWatts.max,
    step: RIDER_PROFILE_BOUNDS.ftpWatts.step,
  },
  {
    key: 'riderWeightKg',
    label: 'Rider Weight',
    subtitle: 'Body mass for climbing gravity & W/kg',
    unit: 'kg',
    decimals: 1,
    min: RIDER_PROFILE_BOUNDS.riderWeightKg.min,
    max: RIDER_PROFILE_BOUNDS.riderWeightKg.max,
    step: RIDER_PROFILE_BOUNDS.riderWeightKg.step,
  },
  {
    key: 'bikeWeightKg',
    label: 'Bike Weight',
    subtitle: 'Complete bike, bottles & kit mass',
    unit: 'kg',
    decimals: 1,
    min: RIDER_PROFILE_BOUNDS.bikeWeightKg.min,
    max: RIDER_PROFILE_BOUNDS.bikeWeightKg.max,
    step: RIDER_PROFILE_BOUNDS.bikeWeightKg.step,
  },
  {
    key: 'dragAreaM2',
    label: 'Drag Area (CdA)',
    subtitle: 'Aerodynamic frontal area × drag coeff.',
    unit: 'm²',
    decimals: 2,
    min: RIDER_PROFILE_BOUNDS.dragAreaM2.min,
    max: RIDER_PROFILE_BOUNDS.dragAreaM2.max,
    step: RIDER_PROFILE_BOUNDS.dragAreaM2.step,
  },
  {
    key: 'rollingResistance',
    label: 'Rolling Resistance (Crr)',
    subtitle: 'Tire & tarmac rolling resistance coeff.',
    unit: '',
    decimals: 4,
    min: RIDER_PROFILE_BOUNDS.rollingResistance.min,
    max: RIDER_PROFILE_BOUNDS.rollingResistance.max,
    step: RIDER_PROFILE_BOUNDS.rollingResistance.step,
  },
  {
    key: 'drivetrainEfficiencyPct',
    label: 'Drivetrain Efficiency',
    subtitle: 'Crank-to-rear-wheel mechanical transfer',
    unit: '%',
    decimals: 1,
    min: RIDER_PROFILE_BOUNDS.drivetrainEfficiencyPct.min,
    max: RIDER_PROFILE_BOUNDS.drivetrainEfficiencyPct.max,
    step: RIDER_PROFILE_BOUNDS.drivetrainEfficiencyPct.step,
  },
];

export const RiderProfilePanel: React.FC<RiderProfilePanelProps> = ({
  idPrefix,
  riderProfile,
  onChangeRiderProfile,
  onResetRiderProfile,
  compact = false,
}) => {
  const ftpWkg = useMemo(() => computeFtpWkg(riderProfile), [riderProfile]);
  const totalMassKg = useMemo(() => computeTotalSystemMassKg(riderProfile), [riderProfile]);
  const cogganZones = useMemo(
    () => computeCogganFtpZones(riderProfile.ftpWatts, riderProfile.riderWeightKg),
    [riderProfile.ftpWatts, riderProfile.riderWeightKg]
  );

  const isModified = useMemo(
    () =>
      riderProfile.ftpWatts !== DEFAULT_RIDER_PROFILE.ftpWatts ||
      riderProfile.riderWeightKg !== DEFAULT_RIDER_PROFILE.riderWeightKg ||
      riderProfile.bikeWeightKg !== DEFAULT_RIDER_PROFILE.bikeWeightKg ||
      riderProfile.dragAreaM2 !== DEFAULT_RIDER_PROFILE.dragAreaM2 ||
      riderProfile.rollingResistance !== DEFAULT_RIDER_PROFILE.rollingResistance ||
      riderProfile.drivetrainEfficiencyPct !== DEFAULT_RIDER_PROFILE.drivetrainEfficiencyPct ||
      riderProfile.trainerDifficultyPct !== DEFAULT_RIDER_PROFILE.trainerDifficultyPct,
    [riderProfile]
  );

  const trainerDifficultyFrac = riderProfile.trainerDifficultyPct / 100;
  const feltClimb25 = applyTrainerDifficultyToGrade(25, trainerDifficultyFrac);
  const feltDescent10 = applyTrainerDifficultyToGrade(-10, trainerDifficultyFrac);

  const rowGap = compact ? 'space-y-2.5' : 'space-y-3';

  return (
    <div data-testid="rider-profile-panel" className={rowGap}>
      {/* Live Derived Rider Metrics Strip */}
      <div className="grid grid-cols-3 divide-x divide-[rgba(246,243,232,0.1)] rounded-xl bg-[rgba(12,20,16,0.72)] border border-[rgba(246,243,232,0.1)] py-2 text-center">
        <div className="px-2">
          <div className="text-[10px] font-semibold tracking-wider text-[#9db0a2]">
            FTP
          </div>
          <div
            data-testid="rider-profile-summary-ftp"
            className="mt-0.5 font-mono-num text-sm font-bold text-[#e9b44c]"
          >
            {riderProfile.ftpWatts} W
          </div>
        </div>
        <div className="px-2">
          <div className="text-[10px] font-semibold tracking-wider text-[#9db0a2]">
            FTP W/KG
          </div>
          <div
            data-testid="rider-profile-summary-wkg"
            className="mt-0.5 font-mono-num text-sm font-bold text-[#f6f3e8]"
          >
            {ftpWkg.toFixed(2)}
          </div>
        </div>
        <div className="px-2">
          <div className="text-[10px] font-semibold tracking-wider text-[#9db0a2]">
            TOTAL MASS
          </div>
          <div
            data-testid="rider-profile-summary-mass"
            className="mt-0.5 font-mono-num text-sm font-bold text-[#f6f3e8]"
          >
            {totalMassKg.toFixed(1)} kg
          </div>
        </div>
      </div>

      {/* 6 Rider & Bike Physics Parameters */}
      <div className="divide-y divide-[rgba(246,243,232,0.08)]">
        {PROFILE_FIELDS.map((field) => {
          const val = riderProfile[field.key];
          const sliderId = `${idPrefix}-${field.key}`;
          const numInputId = `${idPrefix}-${field.key}-num`;

          return (
            <div key={field.key} className={compact ? 'py-2 first:pt-0.5' : 'py-2.5 first:pt-1'}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="min-w-0">
                  <label
                    htmlFor={sliderId}
                    className="block text-[11px] font-semibold tracking-wide text-[#f6f3e8] leading-tight"
                  >
                    {field.label}
                  </label>
                  <span className="block text-[10px] text-[#9db0a2] leading-tight truncate">
                    {field.subtitle}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <input
                    id={numInputId}
                    data-testid={`rider-input-${field.key}`}
                    type="number"
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={Number(val.toFixed(field.decimals))}
                    aria-label={field.label}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      if (Number.isFinite(parsed)) {
                        onChangeRiderProfile({ [field.key]: parsed });
                      }
                    }}
                    className="w-[4.5rem] h-7 rounded-md bg-[rgba(12,20,16,0.9)] border border-[rgba(246,243,232,0.16)] px-1.5 text-right font-mono-num text-xs font-semibold text-[#e9b44c] focus:outline-none focus:border-[#e9b44c]"
                  />
                  {field.unit ? (
                    <span className="text-[10px] font-semibold text-[#9db0a2] w-5 text-left">
                      {field.unit}
                    </span>
                  ) : (
                    <span className="w-5" aria-hidden="true" />
                  )}
                </div>
              </div>

              <input
                id={sliderId}
                data-testid={`rider-slider-${field.key}`}
                type="range"
                min={field.min}
                max={field.max}
                step={field.step}
                value={val}
                aria-label={`${field.label} slider`}
                onChange={(e) => {
                  const parsed = Number(e.target.value);
                  if (Number.isFinite(parsed)) {
                    onChangeRiderProfile({ [field.key]: parsed });
                  }
                }}
                className="dales-fov-slider w-full cursor-pointer"
              />
            </div>
          );
        })}

        {/* Trainer Difficulty (Zwift-style Virtual Cassette / Gradient Scaling: 0–100%, 50% / 0.5 default) */}
        <div
          data-testid="trainer-difficulty-control"
          className={compact ? 'py-2.5' : 'py-3'}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="min-w-0">
              <label
                htmlFor={`${idPrefix}-trainerDifficultyPct`}
                className="block text-[11px] font-semibold tracking-wide text-[#f6f3e8] leading-tight"
              >
                Trainer Difficulty
              </label>
              <span className="block text-[10px] text-[#9db0a2] leading-tight truncate">
                Scales trainer resistance &amp; in-game climbing/descending pace
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <input
                id={`${idPrefix}-trainerDifficultyPct-num`}
                data-testid="rider-input-trainerDifficultyPct"
                type="number"
                min={RIDER_PROFILE_BOUNDS.trainerDifficultyPct.min}
                max={RIDER_PROFILE_BOUNDS.trainerDifficultyPct.max}
                step={RIDER_PROFILE_BOUNDS.trainerDifficultyPct.step}
                value={riderProfile.trainerDifficultyPct}
                aria-label="Trainer Difficulty"
                onChange={(e) => {
                  const parsed = Number(e.target.value);
                  if (Number.isFinite(parsed)) {
                    onChangeRiderProfile({ trainerDifficultyPct: parsed });
                  }
                }}
                className="w-[4.5rem] h-7 rounded-md bg-[rgba(12,20,16,0.9)] border border-[rgba(246,243,232,0.16)] px-1.5 text-right font-mono-num text-xs font-semibold text-[#e9b44c] focus:outline-none focus:border-[#e9b44c]"
              />
              <span className="text-[10px] font-semibold text-[#9db0a2] w-5 text-left">
                %
              </span>
            </div>
          </div>

          <input
            id={`${idPrefix}-trainerDifficultyPct`}
            data-testid="rider-slider-trainerDifficultyPct"
            type="range"
            min={RIDER_PROFILE_BOUNDS.trainerDifficultyPct.min}
            max={RIDER_PROFILE_BOUNDS.trainerDifficultyPct.max}
            step={RIDER_PROFILE_BOUNDS.trainerDifficultyPct.step}
            value={riderProfile.trainerDifficultyPct}
            aria-label="Trainer Difficulty slider"
            onChange={(e) => {
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed)) {
                onChangeRiderProfile({ trainerDifficultyPct: parsed });
              }
            }}
            className="dales-fov-slider w-full cursor-pointer"
          />

          <div className="mt-1 flex items-center justify-between text-[10px] font-mono-num text-[#8fa394]">
            <button
              type="button"
              onClick={() => onChangeRiderProfile({ trainerDifficultyPct: 0 })}
              className={`cursor-pointer transition-colors ${
                riderProfile.trainerDifficultyPct === 0
                  ? 'text-[#e9b44c] font-semibold'
                  : 'hover:text-[#dce5de]'
              }`}
            >
              0% Off
            </button>
            <button
              type="button"
              onClick={() => onChangeRiderProfile({ trainerDifficultyPct: 50 })}
              className={`cursor-pointer transition-colors ${
                riderProfile.trainerDifficultyPct === 50
                  ? 'text-[#e9b44c] font-semibold'
                  : 'hover:text-[#dce5de]'
              }`}
            >
              50% (0.5 Default)
            </button>
            <button
              type="button"
              onClick={() => onChangeRiderProfile({ trainerDifficultyPct: 100 })}
              className={`cursor-pointer transition-colors ${
                riderProfile.trainerDifficultyPct === 100
                  ? 'text-[#e9b44c] font-semibold'
                  : 'hover:text-[#dce5de]'
              }`}
            >
              100% Max
            </button>
          </div>

          <div
            data-testid="trainer-difficulty-preview"
            className="mt-1.5 rounded-lg bg-[rgba(12,20,16,0.65)] border border-[rgba(246,243,232,0.08)] px-2.5 py-1.5 text-[10px] font-mono-num text-[#c7d4ca] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5"
          >
            {riderProfile.trainerDifficultyPct === 0 ? (
              <span>Flat pace &amp; feel (0%) · Climbs &amp; descents ride like flat road</span>
            ) : (
              <>
                <span>
                  +25% climb → <strong className="text-[#e9b44c]">{feltClimb25.toFixed(1)}%</strong> pace &amp; feel
                </span>
                <span aria-hidden="true" className="text-[#5e7163]">·</span>
                <span>
                  −10% descent → <strong className="text-[#7fe6ff]">{feltDescent10.toFixed(1)}%</strong>
                </span>
                <span aria-hidden="true" className="text-[#5e7163]">·</span>
                <span className="text-[#9db0a2]">
                  {trainerDifficultyFrac.toFixed(2)}×
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Standard Coggan FTP Power Zones */}
      <div
        data-testid="coggan-ftp-zones"
        className="pt-2.5 border-t border-[rgba(246,243,232,0.12)]"
      >
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <span className="text-[11px] font-semibold tracking-wider text-[#c7d4ca] whitespace-nowrap">
            COGGAN FTP ZONES
          </span>
          <span className="text-[10px] font-medium text-[#9db0a2] font-mono-num whitespace-nowrap">
            {riderProfile.ftpWatts} W · {ftpWkg.toFixed(2)} W/kg
          </span>
        </div>

        <div className="rounded-xl bg-[rgba(12,20,16,0.72)] border border-[rgba(246,243,232,0.1)] px-2.5 py-1.5 divide-y divide-[rgba(246,243,232,0.07)]">
          {cogganZones.map((zone) => (
            <div
              key={zone.id}
              data-testid={`coggan-zone-${zone.id}`}
              className="py-1.5"
            >
              <div className="grid grid-cols-[2.1rem_1fr_auto] items-baseline gap-x-2">
                <span
                  className="font-mono-num text-xs font-bold tracking-tight whitespace-nowrap"
                  style={{ color: zone.accentHex }}
                >
                  {zone.id}
                </span>

                <div className="min-w-0 flex items-baseline gap-1.5">
                  <span className="text-[11px] font-semibold text-[#f6f3e8] truncate">
                    {zone.name}
                  </span>
                  <span className="font-mono-num text-[10px] text-[#9db0a2] whitespace-nowrap">
                    {zone.percentLabel}
                  </span>
                </div>

                <div className="text-right whitespace-nowrap">
                  <span className="font-mono-num text-[11px] font-bold text-[#f6f3e8]">
                    {zone.wattsLabel}
                  </span>
                  <span className="ml-1.5 font-mono-num text-[10px] text-[#9db0a2]">
                    {zone.wkgLabel}
                  </span>
                </div>
              </div>

              <div className="mt-1 h-[2.5px] w-full rounded-full bg-[rgba(246,243,232,0.08)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-150"
                  style={{
                    width: `${zone.barWidthPct}%`,
                    backgroundColor: zone.accentHex,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Reset to Default Profile */}
      <div className="flex items-center justify-between pt-1">
        <span className="text-[10px] text-[#9db0a2]">
          Applied live to cycling physics &amp; FTMS output
        </span>
        <button
          type="button"
          data-testid="rider-profile-reset"
          disabled={!isModified}
          onClick={(e) => {
            e.currentTarget.blur();
            if (onResetRiderProfile) {
              onResetRiderProfile();
            } else {
              onChangeRiderProfile({ ...DEFAULT_RIDER_PROFILE });
            }
          }}
          className="text-[11px] font-semibold text-[#e9b44c] hover:text-[#f5ca71] disabled:opacity-40 disabled:cursor-default cursor-pointer whitespace-nowrap transition-colors"
        >
          Reset Defaults
        </button>
      </div>
    </div>
  );
};
