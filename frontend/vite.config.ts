import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The browser only talks to this app; /api/* and uploaded files under
// /storage/* are proxied to the Laravel backend (dev server and `vite preview`).
// In production, serve dist/ with the same two proxy rules (see README).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const backend = (env.BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
  const proxy = {
    '/api': { target: backend, changeOrigin: false },
    '/storage': { target: backend, changeOrigin: false },
  };

  return {
    plugins: [react()],
    resolve: { tsconfigPaths: true },
    server: { host: '127.0.0.1', port: 3000, proxy },
    preview: { host: '127.0.0.1', port: 3000, proxy },
    build: { outDir: 'dist', sourcemap: false },
  };
});
