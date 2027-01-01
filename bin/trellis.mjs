#!/usr/bin/env node
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

const argv = process.argv.slice(2);
const flag = (names) => argv.find((a) => names.includes(a));
const value = (names) => {
  const i = argv.findIndex((a) => names.includes(a));
  return i === -1 ? undefined : argv[i + 1];
};

if (flag(['-v', '--version'])) {
  console.log(pkg.version);
  process.exit(0);
}

if (flag(['-h', '--help'])) {
  console.log(`trellis ${pkg.version} — ${pkg.description}

Usage
  trellis [options]

Options
  --db <file>      database file (default: ./data/trellis.db)
  -p, --port <n>   port to listen on (default: 8787)
  --host <addr>    address to bind (default: 127.0.0.1)
  --open           disable authentication (same as TRELLIS_OPEN=1)
  -v, --version    print the version
  -h, --help       show this message

Environment
  PORT, HOST, TRELLIS_DB, TRELLIS_OPEN

Examples
  trellis                      start on http://127.0.0.1:8787
  trellis --db ./notes.db      use a specific database file
  trellis --port 9000 --open   another port, no auth

The API key is created on first run. Print it with:
  node scripts/show-key.mjs
`);
  process.exit(0);
}

process.env.TRELLIS_DB = value(['--db']) ?? process.env.TRELLIS_DB ?? path.join(process.cwd(), 'data', 'trellis.db');
process.env.PORT = value(['-p', '--port']) ?? process.env.PORT ?? '8787';
process.env.HOST = value(['--host']) ?? process.env.HOST ?? '127.0.0.1';
if (flag(['--open'])) process.env.TRELLIS_OPEN = '1';

await import(pathToFileURL(path.join(root, 'server.mjs')).href);
