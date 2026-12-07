import React, { useMemo } from 'react';
import {
  expandWorkoutDefinition,
  ftpPercentToWorkoutGrade,
  WORKOUT_ZONE_COLORS,
  type WorkoutDefinition,
} from '../game/workoutRoute';

interface WorkoutProfileChartProps {
  workout: WorkoutDefinition;
  height?: number;
  progressFraction?: number;
  className?: string;
}

/**
 * Renders a crisp SVG silhouette of a workout's FTP% intensity intervals & ramps
 * color-coded by Coggan FTP zone (Z1..Z5+) with a subtle 100% FTP reference line.
 */
export const WorkoutProfileChart: React.FC<WorkoutProfileChartProps> = ({
  workout,
  height = 52,
  progressFraction,
  className = '',
}) => {
  const viewWidth = 320;
  const viewHeight = height;
  const padTop = 4;
  const padBottom = 2;
  const plotHeight = Math.max(12, viewHeight - padTop - padBottom);

  const chart = useMemo(() => {
    const { segments } = expandWorkoutDefinition(workout);
    const totalSec = Math.max(
      1,
      segments.reduce((sum, s) => sum + s.durationSec, 0)
    );
    const peakPct = Math.max(
      125,
      ...segments.map((s) => Math.max(s.startFtpPct, s.endFtpPct))
    );
    const yScaleMax = Math.min(240, Math.ceil(peakPct / 10) * 10);

    const toY = (pct: number) => {
      const clamped = Math.max(0, Math.min(yScaleMax, pct));
      return padTop + plotHeight * (1 - clamped / yScaleMax);
    };

    const shapes = segments.map((seg) => {
      const x1 = (seg.startSec / totalSec) * viewWidth;
      const x2 = (seg.endSec / totalSec) * viewWidth;
      const y1 = toY(seg.startFtpPct);
      const y2 = toY(seg.endFtpPct);
      const yBase = viewHeight - padBottom;
      const midPct = 0.5 * (seg.startFtpPct + seg.endFtpPct);
      const { zoneId } = ftpPercentToWorkoutGrade(midPct);
      const color = WORKOUT_ZONE_COLORS[zoneId];
      const points = `${x1.toFixed(2)},${yBase} ${x1.toFixed(2)},${y1.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)} ${x2.toFixed(2)},${yBase}`;
      return {
        key: seg.index,
        points,
        color,
      };
    });

    const ftpLineY = toY(100);
    return { shapes, ftpLineY };
  }, [workout, plotHeight, viewHeight]);

  const clampedProgress =
    typeof progressFraction === 'number'
      ? Math.max(0, Math.min(1, progressFraction))
      : null;

  return (
    <svg
      viewBox={`0 0 ${viewWidth} ${viewHeight}`}
      preserveAspectRatio="none"
      className={`w-full block rounded-md bg-[#0e1712] border border-[rgba(246,243,232,0.08)] ${className}`}
      style={{ height: `${height}px` }}
      aria-hidden="true"
    >
      {/* 100% FTP horizontal threshold reference line */}
      <line
        x1={0}
        y1={chart.ftpLineY}
        x2={viewWidth}
        y2={chart.ftpLineY}
        stroke="rgba(246,243,232,0.18)"
        strokeWidth="0.8"
        strokeDasharray="3 3"
      />
      {chart.shapes.map((s) => (
        <polygon
          key={s.key}
          points={s.points}
          fill={s.color}
          fillOpacity={0.86}
          stroke="#0e1712"
          strokeWidth={0.5}
        />
      ))}
      {clampedProgress !== null && (
        <line
          x1={clampedProgress * viewWidth}
          y1={0}
          x2={clampedProgress * viewWidth}
          y2={viewHeight}
          stroke="#f6f3e8"
          strokeWidth="1.5"
        />
      )}
    </svg>
  );
};
