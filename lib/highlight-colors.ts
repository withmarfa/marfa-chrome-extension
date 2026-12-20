import { COLORS, type Color } from './settings';

/** How one of Marfa's six highlight colors is drawn on a page (frames 14 to 19). */
export interface Paint {
  /** The swatch in the bar and the card. */
  swatch: string;
  /** The see-through fill over the page's text, in light and in dark. */
  fill: { light: string; dark: string };
  /** The firm line under the text, so blue never reads as Chrome's selection. */
  line: string;
  /** The note mark after a highlight with a note. */
  mark: { light: string; dark: string };
}

export const PAINTS: Record<Color, Paint> = {
  yellow: {
    swatch: 'rgb(255 198 0)',
    fill: { light: 'rgb(255 204 0 / 0.38)', dark: 'rgb(255 204 0 / 0.42)' },
    line: 'rgb(255 198 0 / 0.75)',
    mark: { light: '#8a6d00', dark: 'rgb(255 198 0)' },
  },
  blue: {
    swatch: 'rgb(10 132 255)',
    fill: { light: 'rgb(10 132 255 / 0.3)', dark: 'rgb(10 132 255 / 0.42)' },
    line: 'rgb(10 132 255 / 0.75)',
    mark: { light: '#0059b3', dark: 'rgb(64 160 255)' },
  },
  green: {
    swatch: 'rgb(98 186 70)',
    fill: { light: 'rgb(98 186 70 / 0.3)', dark: 'rgb(98 186 70 / 0.42)' },
    line: 'rgb(98 186 70 / 0.75)',
    mark: { light: '#3a7a26', dark: 'rgb(98 186 70)' },
  },
  pink: {
    swatch: 'rgb(247 79 158)',
    fill: { light: 'rgb(247 79 158 / 0.2)', dark: 'rgb(247 79 158 / 0.42)' },
    line: 'rgb(247 79 158 / 0.75)',
    mark: { light: '#b02765', dark: 'rgb(247 79 158)' },
  },
  orange: {
    swatch: 'rgb(247 130 27)',
    fill: { light: 'rgb(247 130 27 / 0.26)', dark: 'rgb(247 130 27 / 0.42)' },
    line: 'rgb(247 130 27 / 0.75)',
    mark: { light: '#a3530c', dark: 'rgb(247 130 27)' },
  },
  purple: {
    swatch: 'rgb(165 80 167)',
    fill: { light: 'rgb(165 80 167 / 0.22)', dark: 'rgb(165 80 167 / 0.42)' },
    line: 'rgb(165 80 167 / 0.75)',
    mark: { light: '#7d3a7f', dark: 'rgb(196 120 198)' },
  },
};

/** The name a color's highlights are registered under in `CSS.highlights`, which the page shares. */
export function paintName(color: Color): string {
  return `marfa-for-chrome-${color}`;
}

/**
 * The rules that paint each color, for the document's own style sheets: `::highlight()` matches only there. Its
 * fill follows the system's appearance, like everything else the extension draws on a page.
 */
export function paintRules(): string {
  const rule = (color: Color, fill: string) =>
    `::highlight(${paintName(color)}) { background-color: ${fill}; ` +
    `text-decoration: underline 2px ${PAINTS[color].line}; text-underline-offset: 3px; ` +
    `text-decoration-skip-ink: none; }`;
  const light = COLORS.map((color) => rule(color, PAINTS[color].fill.light));
  const dark = COLORS.map((color) => `  ${rule(color, PAINTS[color].fill.dark)}`);
  return [...light, '@media (prefers-color-scheme: dark) {', ...dark, '}'].join('\n');
}
