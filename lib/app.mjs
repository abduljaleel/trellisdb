import { createServer } from 'node:http';
import { Router } from './router.mjs';
import { Store } from './store.mjs';
import { ApiError, badRequest, unauthorized } from './errors.mjs';

export const VERSION = '0.1.0';

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw badRequest('Request body too large');
    chunks.push(chunk);
  }
  if (size === 0) return undefined;
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest('Body must be valid JSON');
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
};

function json(res, status, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...CORS,
  });
  res.end(body);
}

function bearer(req) {
  const header = req.headers.authorization ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim();
}

/** Build the router on top of a store. */
export function buildRouter(store) {
  const router = new Router();

  router.add('GET', '/healthz', () => ({
    status: 200,
    body: { ok: true, service: 'trellis', version: VERSION },
  }));

  router.add('GET', '/v1/stats', () => ({ status: 200, body: store.stats() }));

  router.add('GET', '/v1/collections', () => ({
    status: 200,
    body: { collections: store.listCollections() },
  }));

  router.add('POST', '/v1/collections', async ({ body }) => {
    if (!body || typeof body.name !== 'string') throw badRequest('Body needs { name }');
    return { status: 201, body: store.createCollection(body.name) };
  });

  router.add('GET', '/v1/collections/:collection', async ({ params }) => ({
    status: 200,
    body: store.getCollection(params.collection),
  }));

  router.add('DELETE', '/v1/collections/:collection', async ({ params }) => ({
    status: 200,
    body: store.dropCollection(params.collection),
  }));

  router.add('POST', '/v1/collections/:collection/docs', async ({ params, body }) => {
    if (body && Array.isArray(body.documents)) {
      return { status: 201, body: store.insertMany(params.collection, body.documents) };
    }
    const id = body?._id ?? body?.id;
    return { status: 201, body: store.insertDocument(params.collection, body, id) };
  });

  router.add('GET', '/v1/collections/:collection/docs', async ({ params, query }) => {
    const filterRaw = query.get('filter');
    let filter;
    if (filterRaw) {
      try {
        filter = JSON.parse(filterRaw);
      } catch {
        throw badRequest('filter must be a JSON object');
      }
    }
    return {
      status: 200,
      body: store.query(params.collection, {
        filter,
        sort: query.get('sort') ?? undefined,
        limit: query.get('limit') ?? undefined,
        offset: query.get('offset') ?? undefined,
      }),
    };
  });

  router.add('POST', '/v1/collections/:collection/query', async ({ params, body }) => ({
    status: 200,
    body: store.query(params.collection, body ?? {}),
  }));

  router.add('GET', '/v1/collections/:collection/docs/:id', async ({ params }) => ({
    status: 200,
    body: store.getDocument(params.collection, params.id),
  }));

  router.add('PUT', '/v1/collections/:collection/docs/:id', async ({ params, body }) => ({
    status: 200,
    body: store.replaceDocument(params.collection, params.id, body),
  }));

  router.add('PATCH', '/v1/collections/:collection/docs/:id', async ({ params, body }) => ({
    status: 200,
    body: store.patchDocument(params.collection, params.id, body),
  }));

  router.add('DELETE', '/v1/collections/:collection/docs/:id', async ({ params }) => ({
    status: 200,
    body: store.deleteDocument(params.collection, params.id),
  }));

  return router;
}

/** Create a server bound to a store. Caller decides when to listen. */
export function createApp({ dbFile, open = false, quiet = false }) {
  const store = new Store(dbFile);
  const router = buildRouter(store);

  const server = createServer(async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const method = (req.method ?? 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204, CORS);
      res.end();
      return;
    }

    try {
      const matched = router.match(method, url.pathname);
      if (!matched) throw new ApiError(404, 'not_found', `No route for ${method} ${url.pathname}`);

      if (!open && url.pathname.startsWith('/v1/')) {
        if (!store.hasApiKey(bearer(req))) throw unauthorized();
      }

      const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await readJson(req) : undefined;
      const result = await matched.handler({
        params: matched.params,
        query: url.searchParams,
        body,
      });
      json(res, result.status ?? 200, result.body);
    } catch (err) {
      const known = err instanceof ApiError;
      const status = known ? err.status : 500;
      const payload = known
        ? { error: { code: err.code, message: err.message, details: err.details } }
        : { error: { code: 'internal', message: 'Internal server error' } };
      if (!known) console.error('[trellis] unhandled error:', err);
      json(res, status, payload);
    } finally {
      if (!quiet) {
        console.log(`${method} ${url.pathname} → ${res.statusCode} (${Date.now() - started}ms)`);
      }
    }
  });

  return { server, store };
}
