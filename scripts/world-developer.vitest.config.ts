import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Runs one development handoff's own tests (`work/*.test.ts`), with the world core from source.
 * The handoff directory comes from `SEW_DEVELOPER_DIR`; see scripts/world-developer-check.ts. */
const directory = process.env.SEW_DEVELOPER_DIR;
if (!directory) throw new Error('SEW_DEVELOPER_DIR is not set.');
export default defineConfig({
  root: directory,
  // Keep Vite's cache out of the handoff directory.
  cacheDir: fileURLToPath(
    new URL('../node_modules/.vite-world-developer', import.meta.url),
  ),
  resolve: {
    alias: {
      '@self-evolving-world/world-core': fileURLToPath(
        new URL('../packages/world-core/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: ['work/*.test.ts'],
    environment: 'node',
    maxWorkers: 1,
    testTimeout: 120_000,
    passWithNoTests: false,
    allowOnly: false,
  },
});
