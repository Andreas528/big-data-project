import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// Vite configuration: https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Reads .env, .env.local, .env.[mode] and .env.[mode].local (see .env.example).
  const env = loadEnv(mode, process.cwd(), '');
  // Where `npm run dev` and `npm run preview` forward /api requests.
  const apiTarget = env.API_PROXY_TARGET || 'http://localhost:8000';
  const proxy = { '/api': { target: apiTarget, changeOrigin: true } };

  return {
    plugins: [react()],
    // Relative paths in the built files, so the app works from any folder or URL prefix.
    base: './',
    // The whole dashboard is one page of about 280 kB gzipped (mostly React,
    // Leaflet and Recharts), which is fine, so only warn above 1.2 MB.
    build: { chunkSizeWarningLimit: 1200 },
    // The dev server forwards /api/... to the webserver, so the browser only
    // talks to one address and CORS never gets in the way.
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
  };
});
