import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./apps/mobile/src', import.meta.url)) } },
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['apps/mobile/test/setup-demo.ts'],
    // The generated-world tests are CPU heavy; on a busy machine the 5 s default makes them flake without being wrong.
    testTimeout: 30_000,
    // Every test runs with a fixed clock and zone; nothing may depend on the machine's.
    env: { TZ: 'UTC' },
  },
});
