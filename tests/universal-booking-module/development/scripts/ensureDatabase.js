import './loadEnv.js';
import mysql from 'mysql2/promise';

const database = process.env.MYSQL_DATABASE || 'universal_booking';

if (!/^[A-Za-z0-9_]+$/.test(database)) {
  console.error(`Invalid MYSQL_DATABASE name: ${database}`);
  process.exit(1);
}

const connection = await mysql.createConnection({
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  multipleStatements: false,
});

try {
  const [versionRows] = await connection.query('SELECT VERSION() AS version');
  const version = String(versionRows[0]?.version || '');
  await connection.query(
    `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  console.log(`Database ready: ${database}`);
  console.log(`Server version: ${version}`);
  if (!/^8\./.test(version) && !/mysql/i.test(version)) {
    console.warn(
      'This module targets MySQL 8+ InnoDB. The connected server is not reporting MySQL 8.x; migrations may fail on older MariaDB builds.'
    );
  }
} finally {
  await connection.end();
}
