import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../lib/app.mjs';

let app;
let baseUrl;
let key;
let dir;

test.before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'trellis-test-'));
  app = createApp({ dbFile: path.join(dir, 'test.db'), open: false, quiet: true });
  key = app.store.createApiKey('test').key;
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  await new Promise((resolve) => app.server.close(resolve));
  app.store.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = async (method, pathname, body, { auth = true } = {}) => {
  const res = await fetch(baseUrl + pathname, {
    method,
    headers: {
      ...(auth ? { authorization: `Bearer ${key}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

test('healthz is public', async () => {
  const res = await call('GET', '/healthz', undefined, { auth: false });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
});

test('api routes require a key', async () => {
  const res = await call('GET', '/v1/collections', undefined, { auth: false });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'unauthorized');
});

test('unknown route is a 404', async () => {
  const res = await call('GET', '/v1/nope');
  assert.equal(res.status, 404);
});

test('collection lifecycle', async () => {
  const created = await call('POST', '/v1/collections', { name: 'customers' });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, 'customers');

  const dupe = await call('POST', '/v1/collections', { name: 'customers' });
  assert.equal(dupe.status, 409);

  const bad = await call('POST', '/v1/collections', { name: 'Bad Name!' });
  assert.equal(bad.status, 400);

  const list = await call('GET', '/v1/collections');
  assert.deepEqual(list.body.collections.map((c) => c.name), ['customers']);

  const info = await call('GET', '/v1/collections/customers');
  assert.equal(info.body.documents, 0);
});

test('document CRUD', async () => {
  const created = await call('POST', '/v1/collections/customers/docs', {
    name: 'Ada Lovelace',
    age: 36,
    plan: 'pro',
    tags: ['math'],
  });
  assert.equal(created.status, 201);
  const id = created.body.id;
  assert.equal(created.body.version, 1);

  const fetched = await call('GET', `/v1/collections/customers/docs/${id}`);
  assert.equal(fetched.body.document.name, 'Ada Lovelace');

  const patched = await call('PATCH', `/v1/collections/customers/docs/${id}`, { age: 37 });
  assert.equal(patched.body.version, 2);
  assert.equal(patched.body.document.age, 37);
  assert.equal(patched.body.document.name, 'Ada Lovelace');

  const replaced = await call('PUT', `/v1/collections/customers/docs/${id}`, { name: 'Ada L.' });
  assert.equal(replaced.body.version, 3);
  assert.deepEqual(replaced.body.document, { name: 'Ada L.' });

  const dupe = await call('POST', '/v1/collections/customers/docs', { _id: id, name: 'Again' });
  assert.equal(dupe.status, 409);

  const removed = await call('DELETE', `/v1/collections/customers/docs/${id}`);
  assert.equal(removed.status, 200);

  const gone = await call('GET', `/v1/collections/customers/docs/${id}`);
  assert.equal(gone.status, 404);
});

test('batch insert and querying', async () => {
  await call('POST', '/v1/collections', { name: 'orders' });
  const batch = await call('POST', '/v1/collections/orders/docs', {
    documents: [
      { id: 'o1', total: 120, status: 'paid', store: 'north' },
      { id: 'o2', total: 40, status: 'paid', store: 'south' },
      { id: 'o3', total: 310, status: 'open', store: 'north' },
      { id: 'o4', total: 75, status: 'refunded', store: 'east' },
    ],
  });
  assert.equal(batch.status, 201);
  assert.equal(batch.body.inserted, 4);

  const eq = await call('POST', '/v1/collections/orders/query', {
    filter: { status: 'paid' },
    sort: '-total',
  });
  assert.equal(eq.body.total, 2);
  assert.deepEqual(eq.body.documents.map((d) => d.id), ['o1', 'o2']);

  const range = await call('POST', '/v1/collections/orders/query', {
    filter: { total: { $gte: 75, $lt: 310 }, store: { $in: ['north', 'east'] } },
    sort: 'total',
  });
  assert.deepEqual(range.body.documents.map((d) => d.id), ['o4', 'o1']);

  const or = await call('POST', '/v1/collections/orders/query', {
    filter: { $or: [{ status: 'open' }, { store: 'south' }] },
    sort: 'id',
  });
  assert.deepEqual(or.body.documents.map((d) => d.id), ['o2', 'o3']);

  const page = await call('POST', '/v1/collections/orders/query', {
    sort: 'id',
    limit: 2,
    offset: 1,
  });
  assert.equal(page.body.total, 4);
  assert.equal(page.body.count, 2);
  assert.deepEqual(page.body.documents.map((d) => d.id), ['o2', 'o3']);

  const viaGet = await call(
    'GET',
    '/v1/collections/orders/docs?filter=' +
      encodeURIComponent(JSON.stringify({ total: { $gt: 100 } })) +
      '&sort=-total&limit=5',
  );
  assert.deepEqual(viaGet.body.documents.map((d) => d.id), ['o3', 'o1']);
});

test('rejects unsafe filter input', async () => {
  const badField = await call('POST', '/v1/collections/orders/query', {
    filter: { 'name; DROP TABLE documents': 'x' },
  });
  assert.equal(badField.status, 400);

  const badOp = await call('POST', '/v1/collections/orders/query', {
    filter: { total: { $where: '1=1' } },
  });
  assert.equal(badOp.status, 400);
});

test('missing collection and document give 404', async () => {
  const res = await call('GET', '/v1/collections/ghosts/docs');
  assert.equal(res.status, 404);
  const res2 = await call('GET', '/v1/collections/orders/docs/does-not-exist');
  assert.equal(res2.status, 404);
});

test('stats summarise the database', async () => {
  const res = await call('GET', '/v1/stats');
  assert.equal(res.status, 200);
  assert.equal(res.body.collections, 2);
  assert.equal(res.body.documents, 4);
  assert.match(res.body.engine, /^sqlite /);
  assert.ok(res.body.storage_bytes > 0);
});

test('empty body insert becomes an empty document', async () => {
  const res = await call('POST', '/v1/collections/orders/docs', { note: 'kept' });
  assert.equal(res.status, 201);
  assert.equal(res.body.document.note, 'kept');
});
