import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Sparkline } from './Sparkline';

afterEach(cleanup);

const now = 1_700_000_000;
const points = [
  { time: now - 600, value: 2 },
  { time: now - 300, value: 12 },
  { time: now, value: 4 },
];

function renderSparkline(overrides: Partial<Parameters<typeof Sparkline>[0]> = {}) {
  return render(
    <Sparkline
      points={points}
      label="CPU"
      format={(value) => `${value.toFixed(1)}%`}
      windowSeconds={1800}
      now={now}
      minScale={5}
      {...overrides}
    />,
  );
}

describe('Sparkline', () => {
  test('summarizes the trend for screen readers', () => {
    renderSparkline();

    expect(screen.getByRole('img')).toHaveAccessibleName('CPU over the last 10 minutes: low 2.0%, high 12.0%, now 4.0%');
  });

  test('draws nothing until there are two readings', () => {
    const { container } = renderSparkline({ points: [points[0]] });

    expect(container).toBeEmptyDOMElement();
  });

  test('shows the reading nearest the pointer', () => {
    renderSparkline();
    const svg = screen.getByRole('img');
    svg.getBoundingClientRect = () => ({ left: 0, width: 72, top: 0, height: 22, right: 72, bottom: 22, x: 0, y: 0, toJSON: () => ({}) });

    // The readings span 10 minutes; the middle one is halfway across.
    fireEvent.pointerMove(svg, { clientX: 36 });
    expect(screen.getByText('12.0% · 5 min ago')).toBeInTheDocument();

    fireEvent.pointerLeave(svg);
    expect(screen.queryByText(/min ago/)).not.toBeInTheDocument();
  });

  test('spans the readings it has, not the whole window', () => {
    const { container } = renderSparkline({ points: [{ time: now - 600, value: 1 }, { time: now, value: 1 }] });

    const d = container.querySelector('.sparkline-line')?.getAttribute('d') ?? '';
    // From the left padding to the right padding: the line fills the chart.
    expect(d).toMatch(/^M3\.0,/);
    expect(d).toMatch(/L69\.0,/);
  });

  test('keeps at least two minutes of width for a brand-new process', () => {
    renderSparkline({ points: [{ time: now - 10, value: 1 }, { time: now, value: 2 }] });

    expect(screen.getByRole('img')).toHaveAccessibleName(/^CPU over the last 2 minutes/);
  });

  test('marks the current value when the process is over its alert limit', () => {
    const { container } = renderSparkline({ overLimit: true });

    expect(container.querySelector('.sparkline-end')).toHaveClass('is-over-limit');
  });
});
