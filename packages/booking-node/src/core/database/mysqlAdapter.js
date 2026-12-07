import mysql from 'mysql2/promise';

/**
 * Required Database Adapter Contract:
 * - query(sql, params): Promise<[rows, fields]>
 * - withTransaction(async (tx) => result): Promise<result>
 *   where tx exposes query(sql, params) bound to a single locked connection.
 * - healthCheck(): Promise<boolean>
 */
export async function createMysqlPool(config = {}) {
  return mysql.createPool({
    host: config.host || 'localhost',
    port: Number(config.port || 3306),
    user: config.user || 'root',
    password: config.password ?? '',
    database: config.database || 'booking_system',
    waitForConnections: true,
    connectionLimit: Number(config.connectionLimit || 10),
    queueLimit: 0,
    timezone: 'Z',
    multipleStatements: Boolean(config.multipleStatements),
  });
}

export function wrapDatabaseAdapter(db) {
  if (!db) {
    throw new Error('BookingModule requires a database connection pool or adapter.');
  }

  // Already implements custom adapter contract
  if (typeof db.withTransaction === 'function' && typeof db.query === 'function') {
    return db;
  }

  // mysql2/promise Pool or Connection
  return {
    raw: db,
    async query(sql, params = []) {
      return db.query(sql, params);
    },
    async withTransaction(fn, maxRetries = 3) {
      let attempt = 0;
      while (attempt < maxRetries) {
        attempt += 1;
        const conn = typeof db.getConnection === 'function' ? await db.getConnection() : db;
        const release = typeof db.getConnection === 'function' ? () => conn.release() : () => {};
        try {
          await conn.beginTransaction();
          const tx = {
            query: (sql, params = []) => conn.query(sql, params),
          };
          const result = await fn(tx);
          await conn.commit();
          release();
          return result;
        } catch (err) {
          try {
            await conn.rollback();
          } catch {
            // ignore rollback errors
          }
          release();
          if ((err?.code === 'ER_LOCK_DEADLOCK' || err?.errno === 1213) && attempt < maxRetries) {
            await new Promise((r) => setTimeout(r, 25 * attempt));
            continue;
          }
          throw err;
        }
      }
      throw new Error('Transaction failed after deadlock retries.');
    },
    async healthCheck() {
      const [rows] = await db.query('SELECT 1 AS ok');
      return Array.isArray(rows) && rows.length > 0;
    },
  };
}
