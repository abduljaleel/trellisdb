import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { MIGRATIONS } from './schema.mjs';
import { compileFilter, compileSort } from './query.mjs';
import { ApiError, badRequest, conflict, notFound } from './errors.mjs';

const NAME_RE = /^[a-z][a-z0-9_]{0,47}$/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const MAX_BODY_BYTES = 256 * 1024;
const now = () => new Date().toISOString();

/** Normalise a collection name, rejecting anything unsafe. */
function collectionName(name) {
  const clean = String(name ?? '').trim().toLowerCase();
  if (!NAME_RE.test(clean)) {
    throw badRequest(
      'Collection names must start with a letter and use only a-z, 0-9, _ (max 48 chars)',
    );
  }
  return clean;
}

function docId(id) {
  if (id === undefined || id === null || id === '') return randomUUID();
  const clean = String(id);
  if (!ID_RE.test(clean)) {
    throw badRequest('Document ids may only use A-Z a-z 0-9 _ . : - (max 80 chars)');
  }
  return clean;
}

function assertObject(doc) {
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw badRequest('Document must be a JSON object');
  }
  const size = Buffer.byteLength(JSON.stringify(doc));
  if (size > MAX_BODY_BYTES) {
    throw badRequest(`Document is too large (${size} bytes, limit ${MAX_BODY_BYTES})`);
  }
}

export class Store {
  constructor(file) {
    mkdirSync(path.dirname(file), { recursive: true });
    this.file = file;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.migrate();
  }

  migrate() {
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
    );
    const applied = new Set(
      this.db.prepare('SELECT id FROM schema_migrations').all().map((r) => r.id),
    );
    for (const m of MIGRATIONS) {
      if (applied.has(m.id)) continue;
      this.db.exec('BEGIN');
      try {
        this.db.exec(m.sql);
        this.db
          .prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)')
          .run(m.id, now());
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  close() {
    this.db.close();
  }

  /* ---------------- collections ---------------- */

  listCollections() {
    return this.db
      .prepare(
        `SELECT c.name, c.created_at, COUNT(d.id) AS documents
           FROM collections c
           LEFT JOIN documents d ON d.collection = c.name
          GROUP BY c.name
          ORDER BY c.name`,
      )
      .all()
      .map((r) => ({ name: r.name, created_at: r.created_at, documents: Number(r.documents) }));
  }

  getCollection(name) {
    const clean = collectionName(name);
    const row = this.db.prepare('SELECT name, created_at FROM collections WHERE name = ?').get(clean);
    if (!row) throw notFound(`Collection "${clean}"`);
    const count = this.db
      .prepare('SELECT COUNT(*) AS c FROM documents WHERE collection = ?')
      .get(clean);
    return { name: row.name, created_at: row.created_at, documents: Number(count.c) };
  }

  createCollection(name) {
    const clean = collectionName(name);
    const existing = this.db.prepare('SELECT name FROM collections WHERE name = ?').get(clean);
    if (existing) throw conflict(`Collection "${clean}" already exists`);
    this.db.prepare('INSERT INTO collections (name, created_at) VALUES (?, ?)').run(clean, now());
    return { name: clean, created_at: now(), documents: 0 };
  }

  dropCollection(name) {
    const clean = collectionName(name);
    const res = this.db.prepare('DELETE FROM collections WHERE name = ?').run(clean);
    if (Number(res.changes) === 0) throw notFound(`Collection "${clean}"`);
    return { dropped: clean };
  }

  async ensureCollection(name) {
    const clean = collectionName(name);
    const existing = this.db.prepare('SELECT name FROM collections WHERE name = ?').get(clean);
    if (existing) return clean;
    return this.createCollection(clean).name;
  }

  /* ---------------- documents ---------------- */

  insertDocument(collection, doc, id) {
    assertObject(doc);
    const clean = collectionName(collection);
    this.getCollection(clean); // 404 if missing
    const key = docId(id);
    const ts = now();
    try {
      this.db
        .prepare(
          `INSERT INTO documents (collection, id, body, version, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?)`,
        )
        .run(clean, key, JSON.stringify(doc), ts, ts);
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        throw conflict(`Document "${key}" already exists in "${clean}"`);
      }
      throw err;
    }
    return { collection: clean, id: key, version: 1, created_at: ts, updated_at: ts, document: doc };
  }

  insertMany(collection, docs) {
    if (!Array.isArray(docs) || docs.length === 0) {
      throw badRequest('documents must be a non-empty array');
    }
    const clean = collectionName(collection);
    this.getCollection(clean);
    const ts = now();
    const stmt = this.db.prepare(
      `INSERT INTO documents (collection, id, body, version, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
    );
    const ids = [];
    this.db.exec('BEGIN');
    try {
      for (const doc of docs) {
        assertObject(doc);
        const key = docId(doc._id ?? doc.id);
        stmt.run(clean, key, JSON.stringify(doc), ts, ts);
        ids.push(key);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      if (String(err.message).includes('UNIQUE')) {
        throw conflict('One of the documents already exists');
      }
      throw err;
    }
    return { collection: clean, inserted: ids.length, ids };
  }

  getDocument(collection, id) {
    const clean = collectionName(collection);
    const row = this.db
      .prepare(
        `SELECT id, body, version, created_at, updated_at
           FROM documents WHERE collection = ? AND id = ?`,
      )
      .get(clean, String(id));
    if (!row) throw notFound(`Document "${id}"`);
    return {
      collection: clean,
      id: row.id,
      version: Number(row.version),
      created_at: row.created_at,
      updated_at: row.updated_at,
      document: JSON.parse(row.body),
    };
  }

  replaceDocument(collection, id, doc) {
    assertObject(doc);
    const clean = collectionName(collection);
    const key = docId(id);
    const ts = now();
    const existing = this.db
      .prepare('SELECT version FROM documents WHERE collection = ? AND id = ?')
      .get(clean, key);
    if (!existing) {
      this.getCollection(clean);
      this.db
        .prepare(
          `INSERT INTO documents (collection, id, body, version, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?)`,
        )
        .run(clean, key, JSON.stringify(doc), ts, ts);
      return { collection: clean, id: key, version: 1, created_at: ts, updated_at: ts, document: doc };
    }
    const version = Number(existing.version) + 1;
    this.db
      .prepare(
        `UPDATE documents SET body = ?, version = ?, updated_at = ?
          WHERE collection = ? AND id = ?`,
      )
      .run(JSON.stringify(doc), version, ts, clean, key);
    const row = this.db
      .prepare('SELECT created_at FROM documents WHERE collection = ? AND id = ?')
      .get(clean, key);
    return {
      collection: clean, id: key, version, created_at: row.created_at,
      updated_at: ts, document: doc,
    };
  }

  patchDocument(collection, id, patch) {
    assertObject(patch);
    const current = this.getDocument(collection, id);
    const merged = { ...current.document, ...patch };
    const res = this.replaceDocument(collection, id, merged);
    return { ...res, created_at: current.created_at };
  }

  deleteDocument(collection, id) {
    const clean = collectionName(collection);
    const res = this.db
      .prepare('DELETE FROM documents WHERE collection = ? AND id = ?')
      .run(clean, String(id));
    if (Number(res.changes) === 0) throw notFound(`Document "${id}"`);
    return { deleted: String(id), collection: clean };
  }

  /** Filter/sort/paginate documents. */
  query(collection, { filter, sort, limit, offset } = {}) {
    const clean = collectionName(collection);
    this.getCollection(clean);
    const params = [];
    const { sql: where } = compileFilter(filter, params);
    const order = compileSort(sort);
    const max = 1000;
    const lim = Math.min(Math.max(Number(limit ?? 50) || 50, 1), max);
    const off = Math.max(Number(offset ?? 0) || 0, 0);

    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS c FROM documents WHERE collection = ? AND ${where}`)
      .get(clean, ...params);

    const rows = this.db
      .prepare(
        `SELECT id, body, version, created_at, updated_at
           FROM documents WHERE collection = ? AND ${where}${order} LIMIT ? OFFSET ?`,
      )
      .all(clean, ...params, lim, off);

    return {
      collection: clean,
      total: Number(countRow.c),
      count: rows.length,
      limit: lim,
      offset: off,
      documents: rows.map((r) => ({
        id: r.id,
        version: Number(r.version),
        created_at: r.created_at,
        updated_at: r.updated_at,
        document: JSON.parse(r.body),
      })),
    };
  }

  /* ---------------- api keys ---------------- */

  createApiKey(label = 'default') {
    const key = 'tr_' + randomBytes(24).toString('base64url');
    this.db
      .prepare('INSERT INTO api_keys (key, label, created_at) VALUES (?, ?, ?)')
      .run(key, String(label), now());
    return { key, label: String(label), created_at: now() };
  }

  hasApiKey(key) {
    if (!key) return false;
    const row = this.db.prepare('SELECT key FROM api_keys WHERE key = ?').get(String(key));
    return Boolean(row);
  }

  apiKeyCount() {
    return Number(this.db.prepare('SELECT COUNT(*) AS c FROM api_keys').get().c);
  }

  /* ---------------- stats ---------------- */

  stats() {
    let bytes = 0;
    try {
      bytes = statSync(this.file).size;
    } catch {
      /* ignore */
    }
    const collections = this.listCollections();
    return {
      collections: collections.length,
      documents: collections.reduce((sum, c) => sum + c.documents, 0),
      storage_bytes: bytes,
      engine: `sqlite ${this.db.prepare('SELECT sqlite_version() AS v').get().v}`,
      uptime_seconds: Math.round(process.uptime()),
    };
  }
}

export { ApiError, collectionName };
