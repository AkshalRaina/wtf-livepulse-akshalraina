// Vite config. In dev, /api and /ws go to the backend on :3001
// (in Docker, nginx does the same; see nginx.conf).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backend = process.env.BACKEND_URL || 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  // Charts library in its own chunk, so the app code stays small.
  build: { rollupOptions: { output: { manualChunks: { charts: ['recharts'] } } } },
  server: {
    port: 3000,
    proxy: {
      '/api': backend,
      '/ws': { target: backend.replace('http', 'ws'), ws: true },
    },
  },
});
