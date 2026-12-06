import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const workspace = fileURLToPath(new URL('../../', import.meta.url));
dotenv.config({ path: new URL('../.env', import.meta.url), quiet: true });

if (process.env.AUDIT_INTEGRATION !== '1') {
  throw new Error('Must run with AUDIT_INTEGRATION=1');
}

const appPort = Number(process.env.APP_PORT || 3021);
const vitePort = Number(process.env.VITE_PORT || 3020);
const cacheTag = process.env.CACHE_TAG || `tag-${Date.now()}`;

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || randomUUID() + randomUUID();
process.env.COOKIE_SECRET = process.env.COOKIE_SECRET || randomUUID() + randomUUID();
process.env.COOKIE_DOMAIN = '';
process.env.CORS_ORIGIN = `http://127.0.0.1:${vitePort},http://localhost:${vitePort}`;

const backend = await import(`${workspace}server/src/index.ts`);
const { closeDatabase } = await import(`${workspace}server/src/db/index.ts`);
const app = await backend.buildApp();
await app.ready();

const { fixtureSession } = await import(`${workspace}server/tests/authFixture.ts`);
const token = await fixtureSession(app);
await app.listen({ port: appPort, host: '127.0.0.1' });

const viteModule = await import(`${workspace}node_modules/vite/dist/node/index.js`);
const vite = await viteModule.createServer({
  root: workspace,
  cacheDir: `/tmp/rental-e2e-vite-${cacheTag}`,
  configFile: `${workspace}vite.config.ts`,
  server: {
    watch: { ignored: ['**/audit/**', '**/docs/**'] },
    host: '127.0.0.1',
    port: vitePort,
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${appPort}`, changeOrigin: true } },
  },
  plugins: [
    {
      name: 'audit-e2e-login',
      configureServer(server) {
        server.middlewares.use('/audit-login', (req, res) => {
          const url = new URL(req.url || '/', 'http://127.0.0.1');
          const customToken = url.searchParams.get('token') || token;
          res.setHeader('Set-Cookie', `sessionId=${customToken}; Path=/; HttpOnly; SameSite=Lax`);
          res.writeHead(302, { Location: url.searchParams.get('next') || '/dashboard' });
          res.end();
        });
      },
    },
  ],
});
await vite.listen();

const payload = {
  baseUrl: `http://127.0.0.1:${vitePort}`,
  apiUrl: `http://127.0.0.1:${appPort}`,
  token,
};
console.log(`ISOLATED_APP_READY ${JSON.stringify(payload)}`);

async function shutdown() {
  await vite.close().catch(() => {});
  await app.close().catch(() => {});
  await closeDatabase().catch(() => {});
  process.exit(0);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
