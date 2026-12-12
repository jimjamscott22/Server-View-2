import { describe, expect, test } from 'vitest';
import { appendLive, downsample, historyBuffer, mergeTrend } from './trends';
import type { TrendPoint } from './trends';
import type { ProcessInfo } from './types';

function proc(overrides: Partial<ProcessInfo> = {}): ProcessInfo {
  return {
    pid: 1,
    name: 'node',
    command: 'npx vite',
    cwd: '/work/app',
    ports: [5173],
    cpu_usage: 1,
    memory_mb: 100,
    uptime_seconds: 10,
    status: 'running',
    started_at: 1000,
    ...overrides,
  };
}

const point = (time: number, cpu = 1, memory = 100): TrendPoint => ({ time, cpu, memory });

describe('appendLive', () => {
  test('adds one reading per listed process', () => {
    const once = appendLive(new Map(), [proc({ cpu_usage: 3 })], 2000);
    const twice = appendLive(once, [proc({ cpu_usage: 5 })], 2002);

    expect(twice.get('1:1000')).toEqual([point(2000, 3), point(2002, 5)]);
  });

  test('forgets processes that exited and readings older than the window', () => {
    const start = appendLive(new Map(), [proc(), proc({ pid: 2 })], 2000);

    const later = appendLive(start, [proc()], 2000 + 31 * 60, 30 * 60);

    expect([...later.keys()]).toEqual(['1:1000']);
    expect(later.get('1:1000')).toEqual([point(2000 + 31 * 60)]);
  });

  test('a reused PID starts a new line', () => {
    const before = appendLive(new Map(), [proc({ started_at: 1000 })], 2000);

    const after = appendLive(before, [proc({ started_at: 1990 })], 2002);

    expect(after.get('1:1990')).toEqual([point(2002)]);
  });

  test('a repeated measurement time replaces the earlier reading', () => {
    const first = appendLive(new Map(), [proc({ cpu_usage: 3 })], 2000);

    const again = appendLive(first, [proc({ cpu_usage: 4 })], 2000);

    expect(again.get('1:1000')).toEqual([point(2000, 4)]);
  });
});

describe('mergeTrend', () => {
  test('uses recorded history only before the live readings begin', () => {
    const recorded = [point(1000), point(1030), point(1060), point(1090)];
    const live = [point(1070, 9), point(1072, 9)];

    expect(mergeTrend(recorded, live, 1072)).toEqual([point(1000), point(1030), point(1060), point(1070, 9), point(1072, 9)]);
  });

  test('drops recorded history outside the window', () => {
    expect(mergeTrend([point(100), point(1000)], [point(1100)], 1100, 600)).toEqual([point(1000), point(1100)]);
  });

  test('works with only history or only live readings', () => {
    expect(mergeTrend([point(1000)], undefined, 1000)).toEqual([point(1000)]);
    expect(mergeTrend(undefined, [point(1000)], 1000)).toEqual([point(1000)]);
  });
});

describe('downsample', () => {
  test('leaves short series alone', () => {
    const points = [point(1), point(2), point(3)];

    expect(downsample(points, 60)).toBe(points);
  });

  test('averages long series into at most the limit, ending on the exact latest reading', () => {
    const points = Array.from({ length: 900 }, (_, i) => point(i * 2, i % 2 === 0 ? 0 : 10));
    points.push(point(1800, 42));

    const result = downsample(points, 60);

    expect(result.length).toBeLessThanOrEqual(60);
    expect(result[result.length - 1]).toEqual(point(1800, 42));
    // Alternating 0 and 10 average out to 5.
    expect(result[10].cpu).toBeCloseTo(5, 0);
    expect(result.map((p) => p.time)).toEqual([...result.map((p) => p.time)].sort((a, b) => a - b));
  });
});

test('historyBuffer keys recorded samples by process identity', () => {
  const buffer = historyBuffer([{ pid: 7, started_at: 50.5, samples: [{ time: 100, cpu_usage: 2, memory_mb: 30 }] }]);

  expect(buffer.get('7:50.5')).toEqual([point(100, 2, 30)]);
});
