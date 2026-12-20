import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFUDDLE_DIST, REPLACEMENTS, replaceHosts } from '../build/defuddle-without-hosts';

describe('Defuddle without hosts', () => {
  it.each(Object.keys(REPLACEMENTS))('finds each line it changes in %s once', async (file) => {
    const code = await readFile(join(DEFUDDLE_DIST, file), 'utf8');
    expect(() => replaceHosts(file, code)).not.toThrow();
  });

  it('stops the build when a line it changes is gone', () => {
    expect(() => replaceHosts('defuddle.js', 'const other = 1;')).toThrow(/defuddle\.js/);
  });
});
