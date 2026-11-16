import { defineConfig } from 'vitest/config';

/** Benchmarks (`npm run bench`). Kept out of `npm test` and `npm run ci`: they report timings and never fail a build. */
export default defineConfig({
  test: {
    include: ['packages/*/bench/**/*.bench.ts'],
    environment: 'node',
    env: { TZ: 'UTC' },
    // One file at a time, so one benchmark does not compete with another for the processor.
    fileParallelism: false,
  },
});
