import React from 'react';
import type { RideStatsSnapshot } from '../game/rideStats';

function formatRideDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface EndRideConfirmModalProps {
  routeName: string;
  onCancel: () => void;
  onConfirmEnd: () => void;
}

export const EndRideConfirmModal: React.FC<EndRideConfirmModalProps> = ({
  routeName,
  onCancel,
  onConfirmEnd,
}) => {
  return (
    <div
      data-testid="end-ride-confirm-modal"
      className="fixed inset-0 z-50 bg-[rgba(12,20,16,0.62)] backdrop-blur-[3px] flex items-center justify-center p-4"
    >
      <div
        className="w-[min(400px,92vw)] rounded-2xl bg-[rgba(20,30,24,0.97)] border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] p-6 shadow-[0_24px_64px_rgba(6,12,9,0.68)]"
        role="dialog"
        aria-modal="true"
        aria-label="Confirm End Ride"
      >
        <h2 className="font-display text-2xl font-bold tracking-tight">End Ride?</h2>
        <p className="text-sm text-[#c7d4ca] mt-2 leading-relaxed">
          Finish your current ride on <span className="text-[#f6f3e8] font-semibold">{routeName}</span> and review your ride stats?
        </p>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            data-testid="cancel-end-ride"
            onClick={(e) => {
              e.currentTarget.blur();
              onCancel();
            }}
            className="px-4 py-2.5 rounded-xl bg-[rgba(246,243,232,0.1)] hover:bg-[rgba(246,243,232,0.18)] text-[#f6f3e8] text-sm font-semibold cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e9b44c]"
          >
            Keep Riding
          </button>
          <button
            type="button"
            data-testid="confirm-end-ride"
            onClick={(e) => {
              e.currentTarget.blur();
              onConfirmEnd();
            }}
            className="px-5 py-2.5 rounded-xl bg-[#e9b44c] hover:bg-[#f0c264] text-[#16221b] text-sm font-bold cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e9b44c]"
          >
            End Ride
          </button>
        </div>
      </div>
    </div>
  );
};

interface RideSummaryModalProps {
  stats: RideStatsSnapshot;
  onRideAgain: () => void;
  onReturnToTitle: () => void;
}

export const RideSummaryModal: React.FC<RideSummaryModalProps> = ({
  stats,
  onRideAgain,
  onReturnToTitle,
}) => {
  const metricRows = [
    { label: 'DISTANCE', value: `${stats.totalDistanceKm.toFixed(2)} km` },
    { label: 'RIDE TIME', value: formatRideDuration(stats.elapsedSeconds) },
    { label: 'ELEVATION GAIN', value: `${Math.round(stats.elevationGainM)} m` },
    { label: 'AVG SPEED', value: `${stats.avgSpeedKmh.toFixed(1)} km/h` },
    { label: 'TOP SPEED', value: `${stats.maxSpeedKmh.toFixed(1)} km/h` },
    { label: 'AVG POWER', value: `${stats.avgPowerWatts} W` },
    { label: 'MAX POWER', value: `${stats.maxPowerWatts} W` },
    { label: 'AVG CADENCE', value: `${stats.avgCadenceRpm} RPM` },
    { label: 'EST. CALORIES', value: `${stats.estimatedCalories} kcal` },
    { label: 'LAPS COMPLETED', value: `${stats.lapsCompleted}` },
    { label: 'CHECKPOINTS', value: `${stats.checkpointsPassed}` },
  ];

  return (
    <div
      data-testid="ride-summary-modal"
      className="fixed inset-0 z-50 bg-[rgba(12,20,16,0.68)] backdrop-blur-[4px] flex items-center justify-center p-4"
    >
      <div
        className="w-[min(520px,94vw)] max-h-[calc(100vh-2.5rem)] overflow-y-auto rounded-2xl bg-[rgba(20,30,24,0.97)] border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] p-6 shadow-[0_24px_64px_rgba(6,12,9,0.72)]"
        role="dialog"
        aria-modal="true"
        aria-label="Ride Summary"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-widest text-[#e9b44c] uppercase">
              Ride Complete
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-0.5">
              {stats.routeName}
            </h2>
          </div>
          <div className="text-right font-mono-num">
            <div className="text-xl font-bold text-[#f6f3e8]">
              {stats.totalDistanceKm.toFixed(2)}{' '}
              <span className="text-xs font-medium text-[#b7c5ba]">km</span>
            </div>
            <div className="text-xs text-[#b7c5ba]">
              {formatRideDuration(stats.elapsedSeconds)}
            </div>
          </div>
        </div>

        {/* Clean tabular-nums ride statistics grid */}
        <div className="mt-5 pt-4 border-t border-[rgba(246,243,232,0.14)] grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3.5">
          {metricRows.map((m) => (
            <div
              key={m.label}
              className="rounded-xl bg-[rgba(246,243,232,0.05)] border border-[rgba(246,243,232,0.09)] px-3 py-2.5"
            >
              <div className="text-[10px] font-semibold tracking-wider text-[#9db0a2]">
                {m.label}
              </div>
              <div className="mt-1 text-base font-bold font-mono-num text-[#f6f3e8] whitespace-nowrap">
                {m.value}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            data-testid="summary-route-select"
            onClick={(e) => {
              e.currentTarget.blur();
              onReturnToTitle();
            }}
            className="px-4 py-2.5 rounded-xl bg-[rgba(246,243,232,0.1)] hover:bg-[rgba(246,243,232,0.18)] text-[#f6f3e8] text-sm font-semibold cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e9b44c]"
          >
            Route Select
          </button>
          <button
            type="button"
            data-testid="summary-ride-again"
            onClick={(e) => {
              e.currentTarget.blur();
              onRideAgain();
            }}
            className="px-5 py-2.5 rounded-xl bg-[#e9b44c] hover:bg-[#f0c264] text-[#16221b] text-sm font-bold cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e9b44c]"
          >
            Ride Again
          </button>
        </div>
      </div>
    </div>
  );
};
