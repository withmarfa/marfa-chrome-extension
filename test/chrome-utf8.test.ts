import { describe, expect, it } from 'vitest';
import { escapeNoncharacters } from '../build/chrome-utf8';

describe('escapeNoncharacters', () => {
  it('writes each noncharacter as an escape with the same meaning', () => {
    const code = 'const r = /[\u{F900}-\u{FFFF}\u{FDD0}]/; const s = `\u{10FFFF}`;';
    expect(escapeNoncharacters(code)).toBe(
      'const r = /[\u{F900}-\\uffff\\ufdd0]/; const s = `\\udbff\\udfff`;',
    );
  });

  it('leaves other text alone', () => {
    expect(escapeNoncharacters('café ☕ 😀 \u{FFFD}')).toBe('café ☕ 😀 \u{FFFD}');
  });
});
