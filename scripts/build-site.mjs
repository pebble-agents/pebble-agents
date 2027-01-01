// Bundles src/site (the live world on the website) into docs/live. Run after changing src/site or src/components/world.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
const root = fileURLToPath(new URL('..', import.meta.url));
await build({
  root, configFile: false, publicDir: false, logLevel: 'warn',
  resolve: { alias: { '@': path.join(root, 'src') } },
  build: {
    target: 'es2021', outDir: path.join(root, 'docs/live'), emptyOutDir: true, modulePreload: false, chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: { home: path.join(root, 'src/site/home.ts'), cast: path.join(root, 'src/site/cast.ts') },
      output: { entryFileNames: '[name].js', chunkFileNames: '[name].js', manualChunks: id => id.includes('node_modules/three') || id.includes('/three@') ? 'three' : undefined },
    },
  },
});
