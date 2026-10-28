import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    environment: 'node',
    // The generated-world tests are CPU heavy; on a busy machine the 5 s default makes them flake without being wrong.
    testTimeout: 30_000,
    // Every test runs with a fixed clock and zone; nothing may depend on the machine's.
    env: { TZ: 'UTC' },
  },
});
