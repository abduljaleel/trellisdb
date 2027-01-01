import { badRequest } from './errors.mjs';

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const OPERATORS = new Set([
  '$eq', '$ne', '$gt', '$gte', '$lt', '$lte',
  '$in', '$nin', '$exists', '$contains', '$like',
]);

const isPlainObject = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** Validate a field name and turn it into a JSON path ($.a.b). */
export function toPath(field) {
  if (typeof field !== 'string' || !FIELD_RE.test(field)) {
    throw badRequest(`Invalid field name: ${JSON.stringify(field)}`);
  }
  return '$.' + field;
}

/** SQL snippet + params for a scalar comparison. */
function scalar(path, value, params) {
  if (value === null) return `json_extract(body, '${path}') IS NULL`;
  if (typeof value === 'boolean') {
    params.push(value ? 1 : 0);
    return `json_extract(body, '${path}') = ?`;
  }
  if (typeof value === 'number' || typeof value === 'string') {
    params.push(value);
    return `json_extract(body, '${path}') = ?`;
  }
  throw badRequest(`Unsupported value for ${path}: ${typeof value}`);
}

function comparison(path, op, value, params) {
  const node = `json_extract(body, '${path}')`;
  switch (op) {
    case '$eq':
      return scalar(path, value, params);
    case '$ne': {
      const inner = scalar(path, value, params);
      return `NOT (${inner})`;
    }
    case '$gt':
    case '$gte':
    case '$lt':
    case '$lte': {
      if (typeof value !== 'number' && typeof value !== 'string') {
        throw badRequest(`${op} needs a number or string`);
      }
      params.push(value);
      const sym = { $gt: '>', $gte: '>=', $lt: '<', $lte: '<=' }[op];
      return `${node} ${sym} ?`;
    }
    case '$in':
    case '$nin': {
      if (!Array.isArray(value) || value.length === 0) {
        throw badRequest(`${op} needs a non-empty array`);
      }
      const marks = value
        .map((v) => {
          params.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
          return '?';
        })
        .join(', ');
      return op === '$in'
        ? `${node} IN (${marks})`
        : `${node} NOT IN (${marks})`;
    }
    case '$exists': {
      if (typeof value !== 'boolean') throw badRequest('$exists needs a boolean');
      return value ? `${node} IS NOT NULL` : `${node} IS NULL`;
    }
    case '$contains': {
      if (typeof value !== 'string') throw badRequest('$contains needs a string');
      params.push(`%${value}%`);
      return `${node} LIKE ?`;
    }
    case '$like': {
      if (typeof value !== 'string') throw badRequest('$like needs a string');
      params.push(value);
      return `${node} LIKE ?`;
    }
    default:
      throw badRequest(`Unknown operator: ${op}`);
  }
}

/**
 * Compile a filter object into a SQL boolean expression.
 * Returns { sql, params }. `sql` is always parenthesised.
 */
export function compileFilter(filter, params = []) {
  if (filter === undefined || filter === null) return { sql: '(1=1)', params };
  if (!isPlainObject(filter)) throw badRequest('filter must be an object');

  const clauses = [];
  for (const [key, value] of Object.entries(filter)) {
    if (key === '$and' || key === '$or') {
      if (!Array.isArray(value) || value.length === 0) {
        throw badRequest(`${key} needs a non-empty array`);
      }
      const parts = value.map((sub) => compileFilter(sub, params).sql);
      clauses.push(`(${parts.join(key === '$and' ? ' AND ' : ' OR ')})`);
      continue;
    }
    if (key.startsWith('$')) throw badRequest(`Unknown operator: ${key}`);

    const path = toPath(key);
    if (isPlainObject(value)) {
      const ops = Object.keys(value);
      for (const op of ops) {
        if (!OPERATORS.has(op)) throw badRequest(`Unknown operator: ${op}`);
      }
      let expr = null;
      for (const op of ops) {
        const part = comparison(path, op, value[op], params);
        expr = expr === null ? part : `(${expr} AND ${part})`;
      }
      clauses.push(`(${expr})`);
      continue;
    }
    clauses.push(`(${scalar(path, value, params)})`);
  }
  if (clauses.length === 0) return { sql: '(1=1)', params };
  return { sql: `(${clauses.join(' AND ')})`, params };
}

/** Compile a sort spec: "name" | "-name" | ["a", "-b"] | {a: "asc"} */
export function compileSort(sort) {
  if (sort === undefined || sort === null || sort === '') return '';
  let entries = [];
  if (typeof sort === 'string') {
    entries = sort.split(',').map((s) => s.trim()).filter(Boolean);
  } else if (Array.isArray(sort)) {
    entries = sort;
  } else if (isPlainObject(sort)) {
    entries = Object.entries(sort).map(
      ([f, dir]) => (String(dir).toLowerCase().startsWith('desc') ? `-${f}` : f),
    );
  } else {
    throw badRequest('sort must be a string, array or object');
  }
  if (entries.length === 0) return '';
  const terms = entries.map((entry) => {
    if (typeof entry !== 'string') throw badRequest('sort entries must be strings');
    const desc = entry.startsWith('-');
    const field = desc ? entry.slice(1) : entry;
    const path = toPath(field);
    return `json_extract(body, '${path}') ${desc ? 'DESC' : 'ASC'}`;
  });
  return ' ORDER BY ' + terms.join(', ');
}
