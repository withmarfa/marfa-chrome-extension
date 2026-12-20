import type { WxtViteConfig } from 'wxt';

type Plugin = Extract<NonNullable<WxtViteConfig['plugins']>[number], { name: string }>;

const codePoint = (value: number) => `\\u{${value.toString(16)}}`;

/** Unicode's noncharacters: U+FDD0 to U+FDEF, and the last two code points of every plane. */
const NONCHARACTERS = new RegExp(
  `[${codePoint(0xfdd0)}-${codePoint(0xfdef)}${Array.from(
    { length: 17 },
    (_, plane) => codePoint(plane * 0x10000 + 0xfffe) + codePoint(plane * 0x10000 + 0xffff),
  ).join('')}]`,
  'gu',
);

/** The code with each noncharacter written as an escape, which means the same in a string, template or regex. */
export function escapeNoncharacters(code: string): string {
  return code.replace(NONCHARACTERS, (character) =>
    Array.from(
      { length: character.length },
      (_, index) => `\\u${character.charCodeAt(index).toString(16).padStart(4, '0')}`,
    ).join(''),
  );
}

/**
 * Chrome refuses to inject a file that holds a Unicode noncharacter, saying it "isn't UTF-8 encoded", and
 * minifiers write escapes such as `\uFFFF` out as the character itself.
 */
export function chromeUtf8(): Plugin {
  return {
    name: 'chrome-utf8',
    generateBundle(_, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk') output.code = escapeNoncharacters(output.code);
      }
    },
  };
}
