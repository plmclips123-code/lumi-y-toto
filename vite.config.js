import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  base: './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        main: path.join(root, 'index.html'),
        thumbnail: path.join(root, 'thumbnail.html'),
      },
    },
  },
  server: { host: '127.0.0.1', port: 5173 },
});
