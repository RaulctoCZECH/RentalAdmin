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
      allowedHosts: [process.env.DEV_PUBLIC_HOST || 'pay.raulcto.dev'],
      host: '127.0.0.1',
      strictPort: true,
      proxy: {
        '/api': {
          target: process.env.DEV_API_TARGET || 'http://127.0.0.1:3001',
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
          const send = server.ws.send.bind(server.ws);
          server.ws.send = ((payload: Parameters<typeof send>[0]) => {
            const text = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
            if (text.includes('import-glob') || text.includes('import.meta.glob') || text.includes('getBuiltinModule') || text.includes('inflateRawSync') || text.includes('LB64_')) return;
            send(payload);
          }) as typeof server.ws.send;
          server.middlewares.use((req, res, next) => {
            const rawUrl = req.url || '';
            let decoded = rawUrl;
            try { decoded = decodeURIComponent(rawUrl); } catch { /* Ponechat původní řetězec. */ }
            const haystack = `${rawUrl}\n${decoded}`;
            if (
              haystack.includes('/etc/') ||
              haystack.includes('/proc/') ||
              haystack.includes('/sys/') ||
              haystack.includes('/root/') ||
              haystack.includes('..') ||
              haystack.includes('.env') ||
              haystack.includes('169.254.169.254') ||
              haystack.includes('metadata.google.internal') ||
              haystack.includes('import.meta.glob') ||
              haystack.includes('getBuiltinModule') ||
              haystack.includes('inflateRawSync') ||
              haystack.includes('LB64_')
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
