import { useState } from 'react';
import type { PointerEvent } from 'react';
import { formatRelativeTime } from '../processUtils';

export interface SparkPoint {
  /** Epoch seconds. */
  time: number;
  value: number;
}

const WIDTH = 72;
const HEIGHT = 22;
// Room for the 2px line and the 3px end dot so neither is clipped.
const PAD = 3;
// Narrower spans would stretch a few readings into a misleading slope.
const MIN_SPAN_SECONDS = 120;

/**
 * A one-series trend line for a table cell.
 *
 * The x axis runs from the oldest reading (at most `windowSeconds` back, at
 * least `MIN_SPAN_SECONDS` wide) to now, so a process that started a few
 * minutes ago still draws a readable line. The y axis starts at zero (a small
 * wobble shouldn't look like a spike) and reaches at least `minScale`.
 */
export function Sparkline({
  points,
  label,
  format,
  windowSeconds,
  now,
  minScale,
  overLimit = false,
}: {
  points: SparkPoint[];
  /** What is measured, for the accessible summary ("CPU", "Memory"). */
  label: string;
  format: (value: number) => string;
  windowSeconds: number;
  /** Epoch seconds at the right edge. */
  now: number;
  minScale: number;
  overLimit?: boolean;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (points.length < 2) {
    return null;
  }

  const span = Math.min(windowSeconds, Math.max(MIN_SPAN_SECONDS, now - points[0].time));
  const start = now - span;
  const values = points.map((point) => point.value);
  const high = Math.max(...values);
  const low = Math.min(...values);
  const yMax = Math.max(high * 1.1, minScale);
  const x = (time: number) => PAD + ((Math.max(time, start) - start) / span) * (WIDTH - 2 * PAD);
  const y = (value: number) => HEIGHT - PAD - (Math.max(0, value) / yMax) * (HEIGHT - 2 * PAD);
  const path = points.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(point.time).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  const minutes = Math.max(1, Math.round(span / 60));
  const summary = `${label} over the last ${minutes} minute${minutes === 1 ? '' : 's'}: low ${format(low)}, high ${format(high)}, now ${format(last.value)}`;

  function handlePointerMove(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const pointerX = ((event.clientX - box.left) / box.width) * WIDTH;
    let nearest = 0;
    points.forEach((point, i) => {
      if (Math.abs(x(point.time) - pointerX) < Math.abs(x(points[nearest].time) - pointerX)) {
        nearest = i;
      }
    });
    setHovered(nearest);
  }

  const focus = hovered === null ? null : points[hovered];

  return (
    <span className="sparkline">
      <svg
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width={WIDTH}
        height={HEIGHT}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHovered(null)}
      >
        <path className="sparkline-line" d={path} />
        {focus ? <line className="sparkline-crosshair" x1={x(focus.time)} x2={x(focus.time)} y1={PAD} y2={HEIGHT - PAD} /> : null}
        <circle
          className={overLimit ? 'sparkline-end is-over-limit' : 'sparkline-end'}
          cx={x((focus ?? last).time)}
          cy={y((focus ?? last).value)}
          r={3}
        />
      </svg>
      {focus ? (
        <span className="sparkline-tooltip" role="presentation">
          {format(focus.value)} · {formatRelativeTime(focus.time, now * 1000)}
        </span>
      ) : null}
    </span>
  );
}
