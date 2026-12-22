import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: './test/global-setup.ts',
    // One database for the whole run, so files take turns.
    fileParallelism: false,
    hookTimeout: 90_000,
  },
});
