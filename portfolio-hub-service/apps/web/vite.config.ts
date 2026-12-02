import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// In development the API runs on :8080 and Vite on :5173; the proxy keeps cookies and URLs same-origin.
const api = 'http://localhost:8080';
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@hub/core': path.resolve(import.meta.dirname, '../../packages/core/src/index.ts') } },
  server: { port: 5173, proxy: { '/api': api, '/login': api, '/logout': api, '/legacy': api, '/healthz': api } },
  build: { outDir: 'dist', sourcemap: false },
});
