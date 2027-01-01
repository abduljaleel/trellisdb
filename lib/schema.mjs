/**
 * Ordered migrations. Append only — never edit a shipped entry.
 * Each entry: { id, sql }
 */
export const MIGRATIONS = [
  {
    id: '001_init',
    sql: `
      CREATE TABLE collections (
        name       TEXT PRIMARY KEY,
        created_at TEXT NOT NULL
      );

      CREATE TABLE documents (
        collection TEXT NOT NULL,
        id         TEXT NOT NULL,
        body       TEXT NOT NULL,
        version    INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (collection, id),
        FOREIGN KEY (collection) REFERENCES collections(name) ON DELETE CASCADE
      );

      CREATE INDEX idx_documents_updated ON documents (collection, updated_at DESC);

      CREATE TABLE api_keys (
        key        TEXT PRIMARY KEY,
        label      TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `,
  },
];
