import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** `npm run perf:render`: React render counts and render time for the main screens. Reports only; not part of ci. */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./apps/mobile/src', import.meta.url)) } },
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['apps/mobile/test/perf/**/*.perf.tsx'],
    setupFiles: ['apps/mobile/test/setup-demo.ts', 'apps/mobile/test/perf/setup.ts'],
    environment: 'node',
    env: { TZ: 'UTC' },
    testTimeout: 120_000,
    // One file, one process: timings are not shared with anything else.
    pool: 'forks',
    fileParallelism: false,
  },
});
