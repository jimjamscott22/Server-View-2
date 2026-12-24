export type RGB = [number, number, number];

/** Read `#rgb` or `#rrggbb`. Anything else (named colors, rgb(), empty) is not accepted. */
export function parseHex(value: string): RGB | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) {
    return null;
  }
  const digits = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join('') : match[1];
  return [0, 2, 4].map((start) => parseInt(digits.slice(start, start + 2), 16)) as RGB;
}

export function toHex(rgb: RGB): string {
  return `#${rgb.map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, '0')).join('')}`;
}

/** WCAG relative luminance: 0 is black, 1 is white. */
export function relativeLuminance([r, g, b]: RGB): number {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio between two colors: 1 (identical) to 21 (black on white). */
export function contrastRatio(a: RGB, b: RGB): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Blend `amount` (0 to 1) of `toward` into `color`. */
export function mix(color: RGB, toward: RGB, amount: number): RGB {
  return color.map((channel, i) => channel + (toward[i] - channel) * amount) as RGB;
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const lightness = (max + min) / 2;
  if (max === min) {
    return [0, 0, lightness];
  }
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;
  if (max === rn) {
    hue = (gn - bn) / delta + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    hue = (bn - rn) / delta + 2;
  } else {
    hue = (rn - gn) / delta + 4;
  }
  return [hue / 6, saturation, lightness];
}

function hslToRgb([hue, saturation, lightness]: [number, number, number]): RGB {
  if (saturation === 0) {
    const gray = lightness * 255;
    return [gray, gray, gray];
  }
  const q = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  const channel = (offset: number) => {
    let t = hue + offset;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [channel(1 / 3) * 255, channel(0) * 255, channel(-1 / 3) * 255];
}

export function isDark(backgrounds: RGB[]): boolean {
  return backgrounds.reduce((sum, bg) => sum + relativeLuminance(bg), 0) / backgrounds.length < 0.5;
}

/**
 * Nudge `color` lighter (on dark backgrounds) or darker (on light ones), keeping its hue,
 * until it reaches `minRatio` against every background. Colors that already pass are returned
 * as they are, so a deliberately chosen accent is never touched needlessly.
 */
export function readableOn(color: RGB, backgrounds: RGB[], minRatio = 4.5): { color: RGB; adjusted: boolean } {
  const passes = (candidate: RGB) => backgrounds.every((bg) => contrastRatio(candidate, bg) >= minRatio);
  if (passes(color)) {
    return { color, adjusted: false };
  }
  const direction = isDark(backgrounds) ? 1 : -1;
  const [hue, saturation, lightness] = rgbToHsl(color);
  for (let step = 1; step <= 100; step += 1) {
    const next = Math.min(1, Math.max(0, lightness + (direction * step) / 100));
    const candidate = hslToRgb([hue, saturation, next]);
    if (passes(candidate) || next === 0 || next === 1) {
      return { color: candidate, adjusted: true };
    }
  }
  return { color, adjusted: false };
}

/** The brighter (dark themes) or deeper (light themes) companion used for emphasis. */
export function emphasized(color: RGB, backgrounds: RGB[]): RGB {
  return isDark(backgrounds) ? mix(color, [255, 255, 255], 0.35) : mix(color, [0, 0, 0], 0.3);
}
