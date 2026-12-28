import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {readdirSync, readFileSync, writeFileSync} from 'fs';
import {gzipSync} from 'zlib';
import {defineConfig, type Plugin} from 'vite';

// Compress once at build time so the server spends no CPU on it per visit (see server/staticSite.ts).
const gzipAssets = (): Plugin => ({
  name: 'gzip-assets',
  apply: 'build',
  writeBundle({dir}) {
    const assets = path.join(dir!, 'assets');
    for (const file of readdirSync(assets).filter(name => /\.(js|css|ttf)$/.test(name))) {
      writeFileSync(path.join(assets, `${file}.gz`), gzipSync(readFileSync(path.join(assets, file)), {level: 9}));
    }
  },
});

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), gzipAssets()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
