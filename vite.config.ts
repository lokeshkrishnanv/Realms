import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Writes version.json next to index.html, naming the build's main script. The
 * name is a hash of the content (and of every chunk and stylesheet it loads),
 * so it changes exactly when the app's files do: a tab left open across a
 * deployment compares it with the script it is running and offers a reload
 * (src/app/updates.ts), while a redeploy of unchanged code changes nothing.
 */
function versionFile(): Plugin {
  return {
    name: 'realms-version-file',
    apply: 'build',
    generateBundle(_options, bundle) {
      const entries = Object.values(bundle).filter((file) => file.type === 'chunk' && file.isEntry);
      if (entries.length !== 1) this.error(`version.json: expected one entry script, found ${entries.length}`);
      const build = entries[0].fileName.split('/').pop();
      this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ build })}\n` });
    },
  };
}

export default defineConfig({
  // Relative asset URLs so the production build works from any sub-path or static host.
  base: './',
  plugins: [react(), tailwindcss(), versionFile()],
  worker: {
    format: 'es',
  },
  build: {
    // The only chunk above Vite's 500 kB default is the optional 3D board (three.js,
    // React Three Fiber), which is lazy-loaded only when a player chooses 3D.
    chunkSizeWarningLimit: 1100,
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 60_000,
  },
});
