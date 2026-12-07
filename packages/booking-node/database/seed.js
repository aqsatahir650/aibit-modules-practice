import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createMysqlPool } from '../src/core/database/mysqlAdapter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

async function runSeed() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Development seed script is disabled in production mode.');
  }

  const pool = await createMysqlPool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'booking_system',
    multipleStatements: true,
  });

  try {
    const seedSql = await fs.readFile(path.resolve(__dirname, 'seed.sql'), 'utf8');
    await pool.query(seedSql);
    console.log('Development seed data applied successfully.');
  } finally {
    await pool.end();
  }
}

runSeed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
