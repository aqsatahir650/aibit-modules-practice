import { validateTablePrefix } from '../utils/tablePrefix.js';

export function parseJsonCol(val, fallback = null) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function configureUtcPool(pool) {
  if (!pool || pool.__aibitUtcConfigured) return pool;
  const raw = pool.pool || pool;
  if (raw?.config) {
    if (!raw.config.timezone || raw.config.timezone === 'local') {
      raw.config.timezone = 'Z';
    }
  }
  if (typeof raw?.on === 'function') {
    raw.on('connection', (conn) => {
      conn.query("SET time_zone = '+00:00'");
    });
  }
  pool.__aibitUtcConfigured = true;
  return pool;
}

async function withUtcConnection(pool, fn) {
  if (typeof pool.getConnection !== 'function') {
    return fn(pool);
  }
  const conn = await pool.getConnection();
  try {
    await conn.query("SET time_zone = '+00:00'");
    return await fn(conn);
  } finally {
    conn.release();
  }
}

export function createMysqlHelpers(pool, tablePrefix = 'booking_') {
  const prefix = validateTablePrefix(tablePrefix);
  configureUtcPool(pool);

  async function query(sql, params = [], conn = null) {
    if (conn) {
      const [rows] = await conn.query(sql, params);
      return rows;
    }
    return withUtcConnection(pool, async (executor) => {
      const [rows] = await executor.query(sql, params);
      return rows;
    });
  }

  async function withTransaction(fn) {
    const conn = await pool.getConnection();
    try {
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  return { prefix, query, withTransaction };
}
