import { defineConfig } from 'vitest/config';

// Run through `npm test` (tests/run-vitest.mjs), which avoids a Windows drive-letter casing issue.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    globalSetup: ['tests/setup/globalSetup.js'],
    setupFiles: ['tests/setup/env.js'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
