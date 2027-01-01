#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, VERSION } from './lib/app.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_FILE = process.env.TRELLIS_DB ?? path.join(here, 'data', 'trellis.db');
const OPEN_MODE = process.env.TRELLIS_OPEN === '1';

const { server, store } = createApp({ dbFile: DB_FILE, open: OPEN_MODE });

if (store.apiKeyCount() === 0) {
  const created = store.createApiKey('bootstrap');
  console.log(`[trellis] bootstrapped an API key (${created.key.slice(0, 5)}…)`);
  console.log('[trellis] print it with: node scripts/show-key.mjs');
}

server.listen(PORT, HOST, () => {
  console.log(`[trellis] v${VERSION} listening on http://${HOST}:${PORT}`);
  console.log(`[trellis] database: ${DB_FILE}`);
  if (OPEN_MODE) console.log('[trellis] TRELLIS_OPEN=1 — auth disabled');
});

const shutdown = () => {
  server.close(() => {
    store.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
