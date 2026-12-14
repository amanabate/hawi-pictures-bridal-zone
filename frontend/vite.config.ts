import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Writes this build's id and JS/CSS file list into dist/sw.js so the service
 * worker precaches the app shell for offline use, and so every deploy changes
 * sw.js (browsers only install an updated worker when its bytes change).
 */
function serviceWorkerBuildManifest(): Plugin {
  let assets: string[] = [];
  let outDir = 'dist';
  return {
    name: 'hawi-service-worker-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      assets = Object.keys(bundle)
        .filter((file) => /\.(js|css)$/.test(file))
        .map((file) => `/${file}`)
        .sort();
    },
    closeBundle() {
      const swPath = path.join(outDir, 'sw.js');
      const source = fs.readFileSync(swPath, 'utf8');
      const buildId = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 12);
      const output = source
        .replace("const BUILD_ID = 'dev';", `const BUILD_ID = '${buildId}';`)
        .replace('const BUILD_ASSETS = [];', `const BUILD_ASSETS = ${JSON.stringify(assets)};`);
      if (output === source || !output.includes(buildId)) {
        throw new Error('sw.js build placeholders not found; service worker would not precache the app.');
      }
      fs.writeFileSync(swPath, output);
    },
  };
}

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
    plugins: [
      react({ 
        babel: {
          plugins: [
            // Remove prop-types in production for smaller bundles
            mode === 'production' && ['babel-plugin-transform-react-remove-prop-types', { removeImport: true }]
          ].filter(Boolean)
        }
      }), 
      serviceWorkerBuildManifest()
    ],
    resolve: { tsconfigPaths: true },
    server: { host: '127.0.0.1', port: 3000, proxy },
    preview: { host: '127.0.0.1', port: 3000, proxy },
    build: {
      outDir: 'dist',
      sourcemap: false,
      // Optimize chunk size for better caching and faster loads
      chunkSizeWarningLimit: 1000,
      // Enable minification optimizations
      minify: 'terser',
      terserOptions: {
        compress: {
          drop_console: mode === 'production',
          drop_debugger: mode === 'production',
          pure_funcs: mode === 'production' ? ['console.log', 'console.info', 'console.debug'] : [],
          passes: 2,
        },
        mangle: {
          safari10: true,
        },
        format: {
          comments: false,
        },
      },
      rolldownOptions: {
        output: {
          // Libraries change far less often than app code: keeping them in their own chunks
          // means a deploy only re-downloads (and re-precaches) the app's own files.
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
              { name: 'motion', test: /node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/ },
              { name: 'vendor', test: /node_modules[\\/]/ },
            ],
          },
          // Optimize asset file names for better caching
          manualChunks(id) {
            // Keep large dependencies in separate chunks for better caching
            if (id.includes('node_modules')) {
              if (id.includes('lucide-react')) {
                return 'icons';
              }
              if (id.includes('jspdf')) {
                return 'pdf';
              }
            }
          },
        },
      },
    },
    // Enable build optimizations
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-router'],
      exclude: ['motion'],
    },
  };
});
