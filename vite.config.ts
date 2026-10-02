import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    build: {
      rollupOptions: {
        onwarn(warning, warn) {
          // Zod's explanatory prose mentions the PURE marker; it is not a code annotation.
          if (warning.code === 'INVALID_ANNOTATION' && warning.id?.includes('/zod/')) return;
          warn(warning);
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as true,
      proxy: {
        '/api': {
          target: 'http://localhost:3001',
          changeOrigin: true,
        }
      },
      fs: {
        strict: true,
        deny: ['/etc/**', '/proc/**', '/sys/**', '..', '.env*'],
      },
      // SPA fallback: serve index.html for all non-asset routes so React Router handles them.
      historyApiFallback: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      optimizeDeps: {
        exclude: [
          '@tailwindcss/oxide',
          '@tailwindcss/oxide-linux-x64-gnu',
          '@tailwindcss/oxide-linux-x64-musl',
          '@tailwindcss/oxide-win32-x64-msvc',
        ],
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'block-scanner-probes',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const rawUrl = req.url || '';
            if (
              rawUrl.includes('/etc/') ||
              rawUrl.includes('/proc/') ||
              rawUrl.includes('/sys/') ||
              rawUrl.includes('/root/') ||
              rawUrl.includes('..') ||
              rawUrl.includes('.env') ||
              rawUrl.includes('169.254.169.254') ||
              rawUrl.includes('metadata.google.internal')
            ) {
              res.statusCode = 403;
              res.end('Forbidden');
              return;
            }
            next();
          });
        },
      },
    ],
  };
});
