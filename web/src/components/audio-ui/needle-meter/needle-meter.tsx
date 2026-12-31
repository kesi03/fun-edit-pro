import { useEffect, useRef } from "react";
import {
  createVuBallistics,
  FLOOR_DB,
} from "../meter/ballistics";
import {
  levelPosition,
  vuDeflection,
} from "../meter/levels";

export interface NeedleMeterFrame {
  levels: readonly number[];
}
export type Source<T> = { getSnapshot: () => T; subscribe?: (cb: () => void) => () => void };

const SWEEP = 70;
const PIVOT_X = 100;
const PIVOT_Y = 104;
const RADIUS = 88;
const MARKS = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3] as const;
const FIRST_MARK = -20;
const LAST_MARK = 3;
const position = levelPosition(
  vuDeflection,
  Number.NEGATIVE_INFINITY,
  LAST_MARK
);
const sweepAt = (vu: number) => -SWEEP + position(vu) * 2 * SWEEP;
const LEAN = (sweepAt(FIRST_MARK) + sweepAt(LAST_MARK)) / 2;
const angleOf = (vu: number) => sweepAt(vu) - LEAN;
const pointOn = (angle: number, radius: number) => {
  const radians = (angle * Math.PI) / 180;
  return {
    x: PIVOT_X + radius * Math.sin(radians),
    y: PIVOT_Y - radius * Math.cos(radians),
  };
};
const TICK_WIDTH = 1.5;
const ARC_WIDTH = 1;
const ZONE_WIDTH = 3;
const TICK_MARGIN = ((TICK_WIDTH / 2 / RADIUS) * 180) / Math.PI;
const arcBetween = (from: number, to: number, width: number) => {
  const radius = RADIUS - width / 2;
  const start = pointOn(from, radius);
  const end = pointOn(to, radius);
  return `M ${start.x} ${start.y} A ${radius} ${radius} 0 0 1 ${end.x} ${end.y}`;
};
const SCALE = MARKS.map((mark) => {
  const angle = angleOf(mark);
  return {
    hot: mark > 0,
    inner: pointOn(angle, RADIUS - 8),
    label: mark > 0 ? `+${mark}` : String(Math.abs(mark)),
    mark,
    outer: pointOn(angle, RADIUS),
    text: pointOn(angle, RADIUS + 10),
  };
});
const SCALE_ARC = arcBetween(
  angleOf(FIRST_MARK) - TICK_MARGIN,
  angleOf(0) + TICK_MARGIN,
  ARC_WIDTH
);
const ZONE_ARC = arcBetween(
  angleOf(0) - TICK_MARGIN,
  angleOf(LAST_MARK) + TICK_MARGIN,
  ZONE_WIDTH
);
const TIP = pointOn(0, RADIUS - 6);

export const VU_DIAL = {
  angleOf,
  arc: SCALE_ARC,
  pivot: { x: PIVOT_X, y: PIVOT_Y },
  scale: SCALE,
  tip: TIP,
  zone: ZONE_ARC,
};

export interface NeedleMeterProps {
  "aria-label": string;
  className?: string;
  reference?: number;
  source: Source<NeedleMeterFrame>;
}

export function NeedleMeter({
  "aria-label": ariaLabel,
  className,
  reference = -18,
  source,
}: NeedleMeterProps) {
  const needleRef = useRef<SVGLineElement>(null);
  const readingRef = useRef<HTMLOutputElement>(null);

  useEffect(() => {
    const needle = needleRef.current;
    if (!needle) {
      return;
    }
    const meter = createVuBallistics();
    let frame = 0;
    let last = performance.now();
    let shown = Number.NaN;
    const tick = (now: number) => {
      const level = source.getSnapshot().levels[0] ?? FLOOR_DB;
      const vu = meter.step(level - reference, (now - last) / 1000);
      last = now;
      needle.style.transform = `rotate(${angleOf(vu)}deg)`;
      const rounded = Math.round(vu);
      if (readingRef.current && rounded !== shown) {
        shown = rounded;
        readingRef.current.textContent = `${rounded <= FLOOR_DB ? "-∞" : rounded} VU`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reference, source]);

  return (
    <figure
      aria-label={ariaLabel}
      className={["cn-needle-meter", className].filter(Boolean).join(" ")}
      data-slot="needle-meter"
      role="img"
      style={{ margin: 0, width: '100%' }}
    >
      <svg aria-hidden="true" style={{ width: '100%', display: 'block' }} viewBox="0 0 200 110">
        <path
          className="cn-needle-meter-arc"
          d={SCALE_ARC}
          fill="none"
          stroke="currentColor"
          strokeWidth={ARC_WIDTH}
        />
        <path
          className="cn-needle-meter-zone"
          d={ZONE_ARC}
          fill="none"
          stroke="#d44"
          strokeWidth={ZONE_WIDTH}
        />
        {SCALE.map(({ hot, inner, label, mark, outer, text }) => (
          <g key={mark}>
            <line
              className={hot ? "cn-needle-meter-tick cn-needle-meter-tick-hot" : "cn-needle-meter-tick"}
              stroke={hot ? '#d44' : 'currentColor'}
              strokeWidth={TICK_WIDTH}
              x1={inner.x}
              x2={outer.x}
              y1={inner.y}
              y2={outer.y}
            />
            <text
              className={hot ? "cn-needle-meter-label cn-needle-meter-label-hot" : "cn-needle-meter-label"}
              dominantBaseline="central"
              textAnchor="middle"
              x={text.x}
              y={text.y}
              fontSize="8"
              fill={hot ? '#d44' : 'currentColor'}
            >
              {label}
            </text>
          </g>
        ))}
        <line
          className="cn-needle-meter-needle"
          ref={needleRef}
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth={2}
          style={{
            transform: `rotate(${angleOf(Number.NEGATIVE_INFINITY)}deg)`,
            transformBox: "view-box",
            transformOrigin: `${PIVOT_X}px ${PIVOT_Y}px`,
          }}
          x1={PIVOT_X}
          x2={TIP.x}
          y1={PIVOT_Y}
          y2={TIP.y}
        />
        <rect
          className="cn-needle-meter-pivot"
          fill="currentColor"
          height={8}
          width={8}
          x={PIVOT_X - 4}
          y={PIVOT_Y - 4}
        />
      </svg>
      <figcaption style={{ display:'flex', justifyContent:'space-between', fontSize:10, color:'#444', padding:'0 4px' }}>
        <output className="cn-needle-meter-reading" ref={readingRef}>
          -∞ VU
        </output>
        <span className="cn-needle-meter-reference">{reference} dB = 0 VU</span>
      </figcaption>
    </figure>
  );
}
