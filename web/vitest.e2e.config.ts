import { defineConfig } from 'vitest/config';

// End-to-end tests drive a real `barriers` process, so they are kept out of the
// default unit-test run and are given a long timeout.
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify('e2e'),
  },
  test: {
    environment: 'node',
    include: ['e2e/**/*.e2e.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: 'forks',
    fileParallelism: false,
  },
});
