# Trellis

**A JSON document database in one file.** SQLite storage, a REST API, JSON filters,
versioned documents — four Node modules and zero npm dependencies.

[![node](https://img.shields.io/badge/node-%E2%89%A522.5-1a1a1a)](https://nodejs.org)
[![dependencies](https://img.shields.io/badge/dependencies-0-fff100)](package.json)
[![tests](https://img.shields.io/badge/tests-10%20passing-1a1a1a)](#tests)
[![license](https://img.shields.io/badge/license-MIT-1a1a1a)](LICENSE)
[![site](https://img.shields.io/badge/site-abduljaleel.github.io%2Ftrellisdb-2eafff)](https://abduljaleel.github.io/trellisdb/)

![Trellis landing page](docs/screenshot-hero.png)

---

## Quick start

Requires Node 22.5 or newer — that is the only requirement. `node:sqlite` is built in,
so there is nothing to install and no native build step.

```bash
npx trellisdb                 # or: npm i -g trellisdb && trellis
```

From a clone:

```bash
node seed.mjs                 # optional: 2 collections, 10 demo documents
node server.mjs               # http://127.0.0.1:8787
node scripts/show-key.mjs     # print the API key minted on first run
```

The CLI accepts `--db <file>`, `--port <n>`, `--host <addr>`, `--open` (no auth), `--help`:

```bash
trellis --db ./notes.db --port 9000
trellis --help
```

Then ask it something:

```bash
KEY=$(node scripts/show-key.mjs 2>/dev/null | head -1 | awk '{print $1}')

curl -s -X POST localhost:8787/v1/collections/people/query \
  -H "Authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{"filter":{"team":"research","level":{"$gte":5}},"sort":"-level","limit":3}'
```

```json
{
  "collection": "people",
  "total": 2,
  "count": 2,
  "limit": 3,
  "offset": 0,
  "documents": [
    { "id": "alan", "version": 1, "document": { "team": "research", "level": 7, "…": "…" } },
    { "id": "ada",  "version": 1, "document": { "team": "research", "level": 6, "…": "…" } }
  ]
}
```

---

## What it does

| | |
|---|---|
| **Store JSON documents** | Any JSON object, up to 256 KB, addressed by id inside a collection. |
| **Filter in JSON** | `$eq $ne $gt $gte $lt $lte $in $nin $exists $contains $like`, plus `$and` / `$or`. |
| **Sort and page** | `sort=-level,team` · `limit` (≤1000) · `offset`, with a `total` alongside every page. |
| **Version every write** | `version`, `created_at`, `updated_at` on each document. `PATCH` merges, `PUT` replaces. |
| **Atomic batches** | `{"documents":[…]}` inserts in one transaction — a duplicate id rolls back the batch. |
| **Authenticate** | A bearer key is minted on first run and enforced on every `/v1` route. |

### Try the filter language

The [landing page](https://abduljaleel.github.io/trellisdb/) runs a live playground over five
sample rows, with operator chips and a response table — no server needed.

![Playground](docs/screenshot-playground.png)

---

## API

Base URL `http://127.0.0.1:8787`. Every `/v1` route needs `Authorization: Bearer <key>`;
`/healthz` does not.

| Method | Path | Does |
|---|---|---|
| `GET` | `/healthz` | Liveness check |
| `GET` | `/v1/stats` | Collections, documents, storage bytes, engine version, uptime |
| `GET` | `/v1/collections` | List collections with document counts |
| `POST` | `/v1/collections` | Create a collection — `{"name":"orders"}` |
| `GET` | `/v1/collections/:c` | One collection |
| `DELETE` | `/v1/collections/:c` | Drop it and its documents |
| `POST` | `/v1/collections/:c/docs` | Insert a document, or an atomic `{"documents":[…]}` batch |
| `GET` | `/v1/collections/:c/docs` | Query — `?filter=…&sort=…&limit=…&offset=…` |
| `POST` | `/v1/collections/:c/query` | Same query with the filter as a JSON body |
| `GET` | `/v1/collections/:c/docs/:id` | Fetch one document |
| `PATCH` | `/v1/collections/:c/docs/:id` | Shallow merge, bumps `version` |
| `PUT` | `/v1/collections/:c/docs/:id` | Replace the whole document |
| `DELETE` | `/v1/collections/:c/docs/:id` | Remove a document |

![API reference](docs/screenshot-api.png)

Full reference, including filter operators and error codes: **[api.md](api.md)**.

### Filter syntax

Top-level keys are ANDed. Field names must be valid identifiers (`a`, `a.b`) — anything
else is a `400`, so a filter can never reach SQL as text.

```json
{ "team": "research", "active": true }                // equality
{ "level": { "$gte": 5, "$lt": 7 } }                  // range
{ "team": { "$in": ["data", "platform"] } }           // membership
{ "name": { "$contains": "Ad" } }                     // substring
{ "left": { "$exists": false } }                      // missing field
{ "$or": [ {"status":"open"}, {"store":"south"} ] }   // boolean
```

### Errors

```json
{ "error": { "code": "not_found", "message": "Collection \"ghosts\" not found" } }
```

Codes: `bad_request` 400 · `unauthorized` 401 · `not_found` 404 · `conflict` 409 · `internal` 500.

---

## How it works

```
HTTP  ──▶  lib/router.mjs  ──▶  lib/app.mjs  ──▶  lib/store.mjs  ──▶  node:sqlite
                                       │
                                       └─▶  lib/query.mjs   filters → parameterised SQL
```

| File | Role |
|---|---|
| `server.mjs` | Boot: reads env, bootstraps a key, listens, shuts down cleanly |
| `lib/app.mjs` | HTTP server, JSON body parsing, auth, error shaping, all routes |
| `lib/store.mjs` | Collections, documents, versioning, API keys, migrations, stats |
| `lib/query.mjs` | Compiles a filter object into SQL with bound parameters |
| `lib/schema.mjs` | Ordered migrations, applied once and recorded |
| `site/` | The landing page (plain HTML + CSS + JS, no build step) |

Documents live in a single table as JSON text. A filter key becomes
`json_extract(body, '$.field') = ?`; sorts resolve the same way. Field names are validated
against an identifier rule before they touch the query, and every value is bound — so
`{"name; DROP TABLE documents": 1}` is a 400, not a catastrophe.

```sql
collections (name PK, created_at)
documents   (collection, id, body, version, created_at, updated_at)   PK (collection, id)
api_keys    (key PK, label, created_at)
schema_migrations (id PK, applied_at)
```

WAL journaling is on, so readers never block the writer. The whole database is one `.db`
file you can copy, back up, or open in any SQLite client.

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | Listen port |
| `HOST` | `127.0.0.1` | Listen address |
| `TRELLIS_DB` | `data/trellis.db` | Database file |
| `TRELLIS_OPEN` | unset | `1` disables auth for local hacking |

---

## Tests

```bash
npm test
```

10 tests over a real HTTP server and a throwaway database: auth rejection, collection
lifecycle, CRUD with version bumps, atomic batch rollback on a duplicate id, filter
operators, sort + pagination, 404s, stats, and rejection of unsafe filter input.

---

## Limits

Trellis is deliberately small. Where it stops:

- **No joins.** One collection per query — denormalise into the document or make a second call.
- **Shallow `PATCH`.** Top-level merge only; no `$set` / `$unset` operators yet.
- **Offset pagination.** No cursors.
- **Single process.** One writer; the `.db` file is the shared state.
- **No full-text search.** `$contains` and `$like` are string matching, not an index.

---

## Status

Version 0.1.0. Built on `node:sqlite`, which Node still ships as an experimental module —
you will see an `ExperimentalWarning` on startup. That is expected.

## License

[MIT](LICENSE) © abduljaleel.
