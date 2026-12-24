import { describe, expect, test } from 'vitest';
import { contrastRatio, emphasized, isDark, mix, parseHex, readableOn, toHex } from './color';

describe('parseHex / toHex', () => {
  test('reads short and long hex, in any case', () => {
    expect(parseHex('#fff')).toEqual([255, 255, 255]);
    expect(parseHex('#00C7F3')).toEqual([0, 199, 243]);
    expect(parseHex(' #1257b9 ')).toEqual([18, 87, 185]);
  });

  test.each(['', 'red', 'rgb(0,0,0)', '#12', '#12345', '#gggggg', 'color-mix(in srgb, red, blue)'])(
    'rejects %j',
    (value) => {
      expect(parseHex(value)).toBeNull();
    },
  );

  test('round-trips and clamps', () => {
    expect(toHex([0, 199, 243])).toBe('#00c7f3');
    expect(toHex([300, -5, 12.4])).toBe('#ff000c');
  });
});

describe('contrastRatio', () => {
  test('matches the WCAG reference values', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 5);
    // #777 on white is the classic "just under 4.5" gray.
    expect(contrastRatio(parseHex('#777777')!, [255, 255, 255])).toBeCloseTo(4.48, 1);
  });

  test('is symmetric', () => {
    const [a, b] = [parseHex('#1257b9')!, parseHex('#f1f5fa')!];
    expect(contrastRatio(a, b)).toBe(contrastRatio(b, a));
  });
});

describe('readableOn', () => {
  const darkSurfaces = ['#020f1c', '#071c2e', '#0a2941'].map((hex) => parseHex(hex)!);
  const lightSurfaces = ['#f1f5fa', '#ffffff', '#e6eef9'].map((hex) => parseHex(hex)!);

  test('leaves a color that already passes exactly as it is', () => {
    const cyan = parseHex('#00c7f3')!;

    expect(readableOn(cyan, darkSurfaces)).toEqual({ color: cyan, adjusted: false });
  });

  test('lightens a too-dark accent on dark surfaces until it reads', () => {
    const navy = parseHex('#1a3a8a')!;

    const result = readableOn(navy, darkSurfaces);

    expect(result.adjusted).toBe(true);
    for (const bg of darkSurfaces) {
      expect(contrastRatio(result.color, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('darkens a too-pale accent on light surfaces until it reads', () => {
    const yellow = parseHex('#ffe066')!;

    const result = readableOn(yellow, lightSurfaces);

    expect(result.adjusted).toBe(true);
    for (const bg of lightSurfaces) {
      expect(contrastRatio(result.color, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('keeps the hue of what it adjusts', () => {
    const [r, g, b] = readableOn(parseHex('#8a1a1a')!, darkSurfaces).color;

    // Still red-dominant after lightening.
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
  });

  test('can always find a readable color, even for pure black on a dark theme', () => {
    const result = readableOn([0, 0, 0], darkSurfaces);

    expect(result.adjusted).toBe(true);
    expect(contrastRatio(result.color, darkSurfaces[0])).toBeGreaterThanOrEqual(4.5);
  });
});

test('isDark tells the theme families apart', () => {
  expect(isDark([parseHex('#020f1c')!])).toBe(true);
  expect(isDark([parseHex('#f7f2e8')!])).toBe(false);
});

test('emphasized brightens on dark and deepens on light', () => {
  const accent = parseHex('#6688cc')!;

  expect(emphasized(accent, [parseHex('#020f1c')!])).toEqual(mix(accent, [255, 255, 255], 0.35));
  expect(emphasized(accent, [parseHex('#ffffff')!])).toEqual(mix(accent, [0, 0, 0], 0.3));
});
