import { describe, expect, it } from 'vitest';
import { paintName, paintRules, PAINTS } from '../lib/highlight-colors';
import { COLORS } from '../lib/settings';

describe('how highlights are painted', () => {
  it('registers each color under a name of its own', () => {
    const names = COLORS.map(paintName);
    expect(new Set(names).size).toBe(COLORS.length);
    expect(paintName('blue')).toBe('marfa-for-chrome-blue');
  });

  it('draws the design’s swatches and fills', () => {
    expect(PAINTS.yellow.swatch).toBe('rgb(255 198 0)');
    expect(PAINTS.yellow.fill.light).toBe('rgb(255 204 0 / 0.38)');
    expect(PAINTS.pink.fill.light).toBe('rgb(247 79 158 / 0.2)');
    for (const color of COLORS) expect(PAINTS[color].fill.dark).toMatch(/\/ 0\.42\)$/);
  });

  it('underlines every color, so blue never reads as the selection', () => {
    const rules = paintRules();
    for (const color of COLORS) {
      const rule = new RegExp(
        `::highlight\\(${paintName(color)}\\) \\{[^}]*text-decoration: underline 2px ${PAINTS[color].line.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}`,
      );
      expect(rules.match(new RegExp(rule, 'g'))).toHaveLength(2);
    }
  });

  it('fills with the dark shade only when the system is dark', () => {
    const rules = paintRules();
    const dark = rules.slice(rules.indexOf('@media (prefers-color-scheme: dark)'));
    for (const color of COLORS) {
      expect(rules.indexOf(PAINTS[color].fill.light)).toBeLessThan(rules.indexOf('@media'));
      expect(dark).toContain(PAINTS[color].fill.dark);
      expect(dark).not.toContain(PAINTS[color].fill.light);
    }
  });

  it('leaves the text’s own color alone', () => {
    expect(paintRules()).not.toMatch(/[^-]color:/);
  });
});
