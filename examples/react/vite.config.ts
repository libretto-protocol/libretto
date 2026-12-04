import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The library is taken from this repository's source until it is published.
const library = fileURLToPath(new URL('../../src/index.ts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { libretto: library } },
  server: {
    port: 5173,
    fs: { allow: ['../..'] },
    // The shop runs on its own (node examples/shop/http.ts); the app reaches it under /api, as it would its own backend.
    proxy: { '/api': { target: 'http://127.0.0.1:8787', rewrite: path => path.replace(/^\/api/, '') } },
  },
});
