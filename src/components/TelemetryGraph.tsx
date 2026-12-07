import React from 'react';

export interface TelemetrySample {
  speedKmh: number;
  gear: number;
}

interface TelemetryGraphProps {
  samples: TelemetrySample[];
}

const MAX_SPEED_KMH = 85;
const MIN_GEAR = 1;
const MAX_GEAR = 24;
const PLOT_W = 420;
const PLOT_H = 88;
const PAD_L = 28;
const PAD_R = 26;
const PAD_T = 8;
const PAD_B = 8;
const INNER_W = PLOT_W - PAD_L - PAD_R;
const INNER_H = PLOT_H - PAD_T - PAD_B;
const MAX_POINTS = 140;

export const TelemetryGraph: React.FC<TelemetryGraphProps> = ({ samples }) => {
  const safeSamples = samples.length > 0 ? samples : [{ speedKmh: 0, gear: 12 }];
  const latest = safeSamples[safeSamples.length - 1];
  const count = safeSamples.length;
  const xStep = INNER_W / Math.max(1, MAX_POINTS - 1);
  // Right-align samples so live readings always arrive at the right edge and scroll smoothly left
  const startX = PAD_L + Math.max(0, MAX_POINTS - count) * xStep;

  const speedPoints: string[] = [];
  const gearPoints: string[] = [];
  let lastX = startX;
  let lastSpeedY = PAD_T + INNER_H;
  let lastGearY = PAD_T + INNER_H;

  for (let i = 0; i < count; i++) {
    const s = safeSamples[i];
    const x = count === 1 ? PAD_L + INNER_W : startX + i * xStep;
    const speedFrac = Math.max(0, Math.min(1, s.speedKmh / MAX_SPEED_KMH));
    const gearFrac = Math.max(0, Math.min(1, (s.gear - MIN_GEAR) / (MAX_GEAR - MIN_GEAR)));
    const sy = PAD_T + INNER_H * (1 - speedFrac);
    const gy = PAD_T + INNER_H * (1 - gearFrac);
    speedPoints.push(`${x.toFixed(1)},${sy.toFixed(1)}`);
    gearPoints.push(`${x.toFixed(1)},${gy.toFixed(1)}`);
    lastX = x;
    lastSpeedY = sy;
    lastGearY = gy;
  }

  const speedPolyline = speedPoints.join(' ');
  const gearPolyline = gearPoints.join(' ');
  const firstX = count === 1 ? PAD_L + INNER_W : startX;
  const speedArea =
    count >= 2
      ? `${firstX.toFixed(1)},${(PAD_T + INNER_H).toFixed(1)} ${speedPolyline} ${lastX.toFixed(1)},${(PAD_T + INNER_H).toFixed(1)}`
      : '';

  return (
    <div
      data-testid="telemetry-graph"
      role="region"
      aria-label="Speed and Gear Rolling Graph"
      className="w-[min(450px,90vw)] rounded-xl bg-[rgba(20,31,25,0.92)] border border-[rgba(246,243,232,0.2)] shadow-[0_8px_24px_rgba(8,14,10,0.48)] px-3 py-2 text-[#f6f3e8]"
    >
      <div className="flex items-center justify-between gap-3 mb-1 text-[11px]">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 font-semibold whitespace-nowrap">
            <span className="inline-block w-3 h-[3px] rounded-full bg-[#ff3b30]" aria-hidden="true" />
            <span className="text-[#cfd9d1]">Speed</span>
            <span className="font-mono-num text-[#ff6259] font-bold">
              {latest.speedKmh} km/h
            </span>
          </span>
          <span className="flex items-center gap-1.5 font-semibold whitespace-nowrap">
            <span className="inline-block w-3 h-[3px] rounded-full bg-[#22c8ff]" aria-hidden="true" />
            <span className="text-[#cfd9d1]">Gear</span>
            <span className="font-mono-num text-[#38d3ff] font-bold">
              {latest.gear}/24
            </span>
          </span>
        </div>
        <span className="font-mono-num text-[10px] font-semibold tracking-wider text-[#8fa495]">
          [G]
        </span>
      </div>

      <svg
        viewBox={`0 0 ${PLOT_W} ${PLOT_H}`}
        className="w-full h-[84px] block overflow-visible"
        aria-hidden="true"
      >
        {/* Subtle horizontal reference gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = PAD_T + INNER_H * frac;
          return (
            <line
              key={frac}
              x1={PAD_L}
              y1={y}
              x2={PAD_L + INNER_W}
              y2={y}
              stroke="rgba(246,243,232,0.11)"
              strokeWidth="1"
              strokeDasharray={frac === 1 ? undefined : '3 3'}
            />
          );
        })}

        {/* Left axis: Speed km/h (red) */}
        <text x={PAD_L - 4} y={PAD_T + 3} textAnchor="end" fontSize="9" fill="#ff746c" className="font-mono-num">
          85
        </text>
        <text x={PAD_L - 4} y={PAD_T + INNER_H * 0.5 + 3} textAnchor="end" fontSize="9" fill="#ff746c" className="font-mono-num">
          42
        </text>
        <text x={PAD_L - 4} y={PAD_T + INNER_H + 3} textAnchor="end" fontSize="9" fill="#ff746c" className="font-mono-num">
          0
        </text>

        {/* Right axis: Gear 1..24 (bright blue) */}
        <text x={PAD_L + INNER_W + 4} y={PAD_T + 3} textAnchor="start" fontSize="9" fill="#38d3ff" className="font-mono-num">
          24
        </text>
        <text x={PAD_L + INNER_W + 4} y={PAD_T + INNER_H * 0.5 + 3} textAnchor="start" fontSize="9" fill="#38d3ff" className="font-mono-num">
          12
        </text>
        <text x={PAD_L + INNER_W + 4} y={PAD_T + INNER_H + 3} textAnchor="start" fontSize="9" fill="#38d3ff" className="font-mono-num">
          1
        </text>

        {/* Soft red fill beneath Speed curve */}
        {speedArea && <polygon points={speedArea} fill="rgba(255,59,48,0.13)" />}

        {/* Bright blue Gear curve */}
        {count >= 2 && (
          <polyline
            fill="none"
            stroke="#22c8ff"
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={gearPolyline}
          />
        )}

        {/* Vivid red Speed curve */}
        {count >= 2 && (
          <polyline
            fill="none"
            stroke="#ff3b30"
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={speedPolyline}
          />
        )}

        {/* Live leading markers */}
        <circle cx={lastX} cy={lastGearY} r="3" fill="#22c8ff" stroke="#142019" strokeWidth="1.2" />
        <circle cx={lastX} cy={lastSpeedY} r="3.2" fill="#ff3b30" stroke="#142019" strokeWidth="1.2" />
      </svg>
    </div>
  );
};
