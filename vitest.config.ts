import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    include: ['test/**/*.test.ts'],
    // Loaded again with the module that imports it, so a test can stand for two contexts of the extension.
    server: { deps: { inline: ['@withmarfa/client'] } },
    // The bundle check builds the extension once.
    testTimeout: 60_000,
  },
});
