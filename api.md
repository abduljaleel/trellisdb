# Trellis API

Base URL for a local run: `http://127.0.0.1:8787`

All `/v1/*` routes need a key:

```
Authorization: Bearer <key>
```

Get the key printed by the server:

```bash
node scripts/show-key.mjs
```

Run with `TRELLIS_OPEN=1` to disable auth for local experimentation.

---

## Collections

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/v1/collections` | – | list with document counts |
| POST | `/v1/collections` | `{"name":"orders"}` | 201, 409 if it exists |
| GET | `/v1/collections/:collection` | – | one collection |
| DELETE | `/v1/collections/:collection` | – | drops it and its documents |

Names must match `^[a-z][a-z0-9_]{0,47}$`.

## Documents

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/v1/collections/:c/docs` | any JSON object | insert one → 201 |
| POST | `/v1/collections/:c/docs` | `{"documents":[…]} ` | batch insert, all-or-nothing |
| GET | `/v1/collections/:c/docs/:id` | – | fetch one |
| PUT | `/v1/collections/:c/docs/:id` | object | replace (creates if missing) |
| PATCH | `/v1/collections/:c/docs/:id` | object | shallow merge |
| DELETE | `/v1/collections/:c/docs/:id` | – | delete |

Document ids come from `_id` (or `id`) in the body, otherwise a UUID is generated.
Ids allow `A-Z a-z 0-9 _ . : -`, up to 80 chars. Each write bumps `version`.

Max document size: 256 KB.

## Querying

Either form:

```
GET  /v1/collections/:c/docs?filter=<url-encoded JSON>&sort=-level&limit=20&offset=0
POST /v1/collections/:c/query   {"filter":{…},"sort":"-level","limit":20,"offset":0}
```

`limit` defaults to 50, is capped at 1000. The response includes `total` (matching rows)
alongside the page of `documents`.

### Filter syntax

Top-level keys are ANDed together. Field names are validated identifiers
(`a`, `a.b`) — anything else is a 400.

```json
{ "team": "research", "active": true }                 // equality
{ "level": { "$gte": 5, "$lt": 7 } }                   // range
{ "team": { "$in": ["data", "platform"] } }            // membership
{ "name": { "$contains": "Ad" } }                      // substring
{ "left": { "$exists": false } }                       // missing field
{ "$or": [ {"status":"open"}, {"store":"south"} ] }    // boolean
{ "$and": [ … ] }
```

Operators: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`, `$exists`,
`$contains` (LIKE `%v%`), `$like` (raw SQL LIKE pattern).

### Sorting

`sort=name` ascending, `sort=-level` descending, comma-separated for tie-breaks:
`sort=team,-level`. Also accepts an array or `{"field":"asc"|"desc"}`.

## Other routes

| Method | Path | Returns |
|---|---|---|
| GET | `/healthz` | `{"ok":true,"service":"trellis"}` — no auth |
| GET | `/v1/stats` | collections, documents, storage bytes, engine version, uptime |

## Errors

```json
{ "error": { "code": "not_found", "message": "Collection \"ghosts\" not found" } }
```

Codes: `bad_request` (400), `unauthorized` (401), `not_found` (404),
`conflict` (409), `internal` (500).
