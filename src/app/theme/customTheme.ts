// A theme from two colours the user picks: a background and an accent. Every other shade
// (hover, pressed, lines, text, tinted containers) is derived so text stays readable.
// Success, warning and critical colours come from the built-in light or dark theme underneath.
import { color } from 'folds';

export type CustomColors = { background: string; accent: string };
export const DEFAULT_CUSTOM_COLORS: CustomColors = { background: '#F4F1EA', accent: '#2E6B5E' };

type RGB = [number, number, number];

export const isHexColor = (s: unknown): s is string =>
  typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

const toRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const toHex = (c: RGB) =>
  `#${c
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`.toUpperCase();

/** Mixes a toward b by t (0 = a, 1 = b). */
export const mix = (a: string, b: string, t: number) => {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
};

/** WCAG relative luminance, 0 (black) to 1 (white). */
export const luminance = (hex: string) => {
  const [r, g, b] = toRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio, 1 to 21. */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (hi + 0.05) / (lo + 0.05);
};

const LIGHT_TEXT = '#F2F2F2';
const DARK_TEXT = '#000000';
const WHITE = '#FFFFFF';

/** Black or near-white, whichever reads better on bg. */
export const textOn = (bg: string) =>
  contrast(bg, DARK_TEXT) >= contrast(bg, LIGHT_TEXT) ? DARK_TEXT : LIGHT_TEXT;

export const isDarkBackground = (bg: string) => textOn(bg) === LIGHT_TEXT;

/** The most-accent colour, between from and toward, that still has the given contrast on bg. */
function readable(from: string, toward: string, bg: string, ratio: number) {
  for (let t = 0; t <= 1; t += 0.05) {
    const c = mix(from, toward, t);
    if (contrast(c, bg) >= ratio) return c;
  }
  return toward;
}

/**
 * Mid-tone backgrounds leave little contrast for any text colour, and hover shades eat into it.
 * Such a background is moved toward black or white, keeping its hue, until text has a 7:1 margin.
 */
export function readableBackground(bg: string) {
  const away = isDarkBackground(bg) ? '#000000' : WHITE;
  const text = textOn(bg);
  for (let t = 0; t <= 1; t += 0.02) {
    const c = mix(bg, away, t);
    if (contrast(c, text) >= 7) return c;
  }
  return away;
}

type Group = Record<string, string>;

/** Moves c away from fg until fg on c has at least `ratio` contrast. */
function fit(c: string, fg: string, ratio = 4.5) {
  const away = luminance(fg) > 0.5 ? '#000000' : WHITE;
  for (let t = 0; t <= 1; t += 0.02) {
    const x = mix(c, away, t);
    if (contrast(x, fg) >= ratio) return x;
  }
  return away;
}

function containerGroup(base: string, step: (c: string, n: number) => string, text: string): Group {
  return {
    Container: fit(base, text),
    ContainerHover: fit(step(base, 1), text),
    ContainerActive: fit(step(base, 2), text),
    ContainerLine: step(base, 3), // borders only, never behind text
    OnContainer: text,
  };
}

/**
 * All derived colours, keyed like folds' colour contract (Background.Container, …). Every text
 * colour has at least 4.5:1 contrast (WCAG AA) on each background it is drawn on, hover and pressed
 * included; a shade that would fall short is pushed away from its text colour.
 */
export function customPalette({ background, accent }: CustomColors) {
  const bg = readableBackground(background);
  const dark = isDarkBackground(bg);
  const text = textOn(bg);
  // Hover, pressed and line shades move away from the background's lightness.
  const step = (c: string, n: number) => mix(c, dark ? WHITE : '#000000', 0.06 * n);

  // Buttons: the accent as picked, with black or pure white text (one of them always has at least
  // 4.58:1). Hover and pressed move away from that text, so its contrast only grows.
  const onAccent = contrast(accent, DARK_TEXT) >= contrast(accent, WHITE) ? DARK_TEXT : WHITE;
  const shade = (n: number) => mix(accent, onAccent === DARK_TEXT ? WHITE : '#000000', 0.07 * n);

  // Accent containers (highlights, selected items): the accent faded into the background, with
  // text in the most accent-coloured shade that still reads on all three states.
  const tint = (n: number) => mix(accent, bg, 0.78 - 0.05 * n);
  let onTint = text;
  for (let t = 0; t <= 1; t += 0.05) {
    const c = mix(accent, text, t);
    if ([0, 1, 2].every((n) => contrast(c, tint(n)) >= 4.5)) {
      onTint = c;
      break;
    }
  }

  return {
    Background: containerGroup(bg, step, text),
    Surface: containerGroup(step(bg, 1), step, text),
    SurfaceVariant: containerGroup(step(bg, 2), step, text),
    Primary: {
      Main: accent,
      MainHover: shade(1),
      MainActive: shade(2),
      MainLine: shade(3),
      OnMain: onAccent,
      Container: fit(tint(0), onTint),
      ContainerHover: fit(tint(1), onTint),
      ContainerActive: fit(tint(2), onTint),
      ContainerLine: tint(3),
      OnContainer: onTint,
    },
    Secondary: {
      Main: text,
      MainHover: fit(mix(text, bg, 0.1), bg),
      MainActive: fit(mix(text, bg, 0.15), bg),
      MainLine: mix(text, bg, 0.2),
      OnMain: bg,
      ...containerGroup(step(bg, 3), step, text),
    },
    Other: {
      FocusRing: dark ? 'rgba(255 255 255 / 50%)' : 'rgba(0 0 0 / 50%)',
      Shadow: dark ? 'rgba(0 0 0 / 100%)' : 'rgba(0 0 0 / 20%)',
      Overlay: dark ? 'rgba(0 0 0 / 80%)' : 'rgba(0 0 0 / 50%)',
    },
  };
}

/** CSS custom properties to set on the page for these colours: { '--abc123': '#F4F1EA', … }. */
export function customThemeVars(colors: CustomColors): Record<string, string> {
  const vars: Record<string, string> = {};
  const contract = color as unknown as Record<string, Record<string, string>>;
  Object.entries(customPalette(colors)).forEach(([group, values]) => {
    Object.entries(values).forEach(([key, value]) => {
      const name = contract[group]?.[key]?.match(/var\((--[^,)]+)/)?.[1];
      if (name) vars[name] = value;
    });
  });
  return vars;
}
