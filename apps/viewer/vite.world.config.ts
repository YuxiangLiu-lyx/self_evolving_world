import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/** The local launcher page only (`pnpm world`), built apart from the viewer and its archives. */
export default defineConfig({
  root: import.meta.dirname,
  base: '/launcher/',
  build: {
    outDir: resolve(import.meta.dirname, 'dist-world'),
    emptyOutDir: true,
    // The page bundles the world core for the scene; one chunk is expected.
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      input: { world: resolve(import.meta.dirname, 'world.html') },
    },
  },
});
