import { processKey } from './alerts';
import type { ProcessInfo, ProcessTrend } from './types';

/** One reading of a process, in epoch seconds. */
export interface TrendPoint {
  time: number;
  cpu: number;
  memory: number;
}

/** How much history a sparkline shows. */
export const TREND_WINDOW_MINUTES = 30;
/** At most this many points are drawn, so a long run of 2-second readings stays cheap to render. */
export const MAX_TREND_POINTS = 60;

/** Per-process readings, keyed by `processKey` (pid + start time). */
export type TrendBuffer = Map<string, TrendPoint[]>;

/** Index the agent's recorded samples by process. */
export function historyBuffer(trends: ProcessTrend[]): TrendBuffer {
  return new Map(
    trends.map((trend) => [
      processKey(trend),
      trend.samples.map((sample) => ({ time: sample.time, cpu: sample.cpu_usage, memory: sample.memory_mb })),
    ]),
  );
}

/**
 * Add one live measurement to the buffer: append each listed process's
 * reading, drop processes that are gone, and drop readings older than the window.
 */
export function appendLive(
  buffer: TrendBuffer,
  processes: ProcessInfo[],
  measuredAt: number,
  windowSeconds = TREND_WINDOW_MINUTES * 60,
): TrendBuffer {
  const next: TrendBuffer = new Map();
  const cutoff = measuredAt - windowSeconds;
  for (const process of processes) {
    const key = processKey(process);
    const earlier = (buffer.get(key) ?? []).filter((point) => point.time >= cutoff && point.time < measuredAt);
    next.set(key, [...earlier, { time: measuredAt, cpu: process.cpu_usage, memory: process.memory_mb }]);
  }
  return next;
}

/**
 * Recorded history for the part of the window before this page started
 * watching, then the page's own live readings. Live readings win where both
 * exist: they are newer and more frequent.
 */
export function mergeTrend(
  history: TrendPoint[] | undefined,
  live: TrendPoint[] | undefined,
  now: number,
  windowSeconds = TREND_WINDOW_MINUTES * 60,
): TrendPoint[] {
  const liveStart = live && live.length > 0 ? live[0].time : Infinity;
  const older = (history ?? []).filter((point) => point.time >= now - windowSeconds && point.time < liveStart);
  return [...older, ...(live ?? [])];
}

/**
 * Average readings into at most `maxPoints` equal time buckets, in time order.
 * The newest reading is kept as is, so the sparkline ends on the value shown beside it.
 */
export function downsample(points: TrendPoint[], maxPoints = MAX_TREND_POINTS): TrendPoint[] {
  if (points.length <= maxPoints) {
    return points;
  }
  const latest = points[points.length - 1];
  const earlier = points.slice(0, -1);
  const bucketCount = maxPoints - 1;
  const start = earlier[0].time;
  const span = earlier[earlier.length - 1].time - start || 1;
  const buckets: TrendPoint[][] = Array.from({ length: bucketCount }, () => []);
  for (const point of earlier) {
    const index = Math.min(bucketCount - 1, Math.floor(((point.time - start) / span) * bucketCount));
    buckets[index].push(point);
  }
  const averaged = buckets
    .filter((bucket) => bucket.length > 0)
    .map((bucket) => ({
      time: bucket.reduce((sum, p) => sum + p.time, 0) / bucket.length,
      cpu: bucket.reduce((sum, p) => sum + p.cpu, 0) / bucket.length,
      memory: bucket.reduce((sum, p) => sum + p.memory, 0) / bucket.length,
    }));
  return [...averaged, latest];
}
