import { AuthError, ERROR_CODES } from './errors.js';

/**
 * Portable MySQL connection helpers for the auth-advanced backend module.
 *
 * Works with any mysql2/promise pool (or a compatible object exposing
 * `getConnection()` whose connections implement `beginTransaction`, `commit`,
 * `rollback`, `release`). Deliberately has no dependency on the host project
 * layout so it resolves when installed as `modules/auth-advanced`.
 */

export function isDatabaseConfigured(dbConfig = {}) {
  return Boolean(dbConfig.host && dbConfig.database && dbConfig.user);
}

export async function withConnection(pool, fn) {
  if (!pool) {
    throw new AuthError(
      ERROR_CODES.DATABASE_NOT_CONFIGURED,
      'MySQL database is not configured. Provide MYSQL_HOST, MYSQL_DATABASE, and MYSQL_USER.',
      503,
    );
  }
  let conn;
  try {
    conn = await pool.getConnection();
    return await fn(conn);
  } catch (err) {
    if (err instanceof AuthError) throw err;
    if (err?.code === 'ECONNREFUSED' || err?.code === 'ENOTFOUND' || err?.code === 'ER_ACCESS_DENIED_ERROR') {
      throw new AuthError(
        ERROR_CODES.DATABASE_UNREACHABLE,
        'Unable to connect to the configured MySQL database.',
        503,
      );
    }
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

export async function withTransaction(pool, fn) {
  return withConnection(pool, async (conn) => {
    await conn.beginTransaction();
    try {
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        // Ignore rollback failure when the connection already dropped.
      }
      throw err;
    }
  });
}
