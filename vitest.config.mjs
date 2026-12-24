import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    globalSetup: ['tests/setup/globalSetup.js'],
    setupFiles: ['tests/setup/env.js'],
    fileParallelism: false,
    // The on-disk transformed-module cache intermittently served a stale entry right after
    // source edits (every suite failed with "reading 'config'"). The suite is small; skip it.
    fsModuleCache: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
