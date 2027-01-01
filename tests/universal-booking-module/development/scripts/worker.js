import './loadEnv.js';
import mysql from 'mysql2/promise';
import { createBookingModule } from '../server/src/modules/booking/index.js';

const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  database: process.env.MYSQL_DATABASE || 'universal_booking',
  timezone: 'Z',
});

const bookingModule = createBookingModule({
  pool,
  tablePrefix: process.env.BOOKING_TABLE_PREFIX || 'booking_',
});

const stop = bookingModule.worker.start(Number(process.env.BOOKING_WORKER_INTERVAL_MS || 15000));
console.log('Universal Booking Reminder & Expiry Worker running...');

process.on('SIGTERM', async () => {
  stop();
  await pool.end();
});
