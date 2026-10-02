process.on('uncaughtException', (err) => {
  console.error('[dev-server] Suppressed uncaughtException:', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.error('[dev-server] Suppressed unhandledRejection:', reason);
});

import('./node_modules/vite/bin/vite.js');
