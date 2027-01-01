#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const here = path.dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.TRELLIS_DB ?? path.join(here, '..', 'data', 'trellis.db');

const db = new DatabaseSync(dbFile);
const rows = db.prepare('SELECT key, label, created_at FROM api_keys ORDER BY created_at').all();
if (rows.length === 0) {
  console.log('No API keys yet. Start the server once to bootstrap one.');
} else {
  for (const row of rows) {
    console.log(`${row.key}   # ${row.label}, created ${row.created_at}`);
  }
}
db.close();
