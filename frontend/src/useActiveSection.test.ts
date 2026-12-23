import { describe, expect, test } from 'vitest';
import { pickActiveSection } from './useActiveSection';

const sections = (...tops: number[]) => ['overview', 'dev-ports', 'workspace', 'activity'].map((id, i) => ({ id, top: tops[i] }));

describe('pickActiveSection', () => {
  test('is the last section that has reached the line a third of the way down', () => {
    // A 900px window puts the line at 300px.
    expect(pickActiveSection(sections(0, 320, 540, 1500), 900, false)).toBe('overview');
    expect(pickActiveSection(sections(-200, 120, 340, 1300), 900, false)).toBe('dev-ports');
    expect(pickActiveSection(sections(-600, -300, 260, 1000), 900, false)).toBe('workspace');
  });

  test('the last section wins at the very bottom, even if its top never reaches the line', () => {
    expect(pickActiveSection(sections(-1100, -800, -500, 520), 900, true)).toBe('activity');
  });

  test('before any section has reached the line, the first one is current', () => {
    expect(pickActiveSection(sections(450, 700, 900, 1500), 900, false)).toBe('overview');
  });

  test('has nothing to say when no sections are found', () => {
    expect(pickActiveSection([], 900, false)).toBeUndefined();
  });
});
