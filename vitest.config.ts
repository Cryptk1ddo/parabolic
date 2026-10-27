import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    environment: 'node',
    // Every test runs with a fixed clock and zone; nothing may depend on the machine's.
    env: { TZ: 'UTC' },
  },
});
