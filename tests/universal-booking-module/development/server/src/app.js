import express from 'express';
import cors from 'cors';
import { createBookingModule } from './modules/booking/index.js';
import { createDevAuthMiddleware } from './fixtures/devAuthFixture.js';

export function createStandaloneApp({
  pool,
  repositories = null,
  features = {},
  config = {},
  enableDevAuth = false,
  roleBranchOverrides = null,
} = {}) {
  const app = express();
  const allowedOrigins = (
    process.env.BOOKING_ALLOWED_ORIGINS ||
    process.env.CLIENT_URL ||
    'http://localhost:3000,http://127.0.0.1:3000'
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    })
  );
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        if (req.originalUrl && req.originalUrl.includes('/payments/callback')) {
          req.rawBody = buf.toString('utf8');
        }
      },
    })
  );

  if (enableDevAuth && process.env.NODE_ENV !== 'production') {
    app.use(createDevAuthMiddleware({ enabled: true, roleBranchOverrides }));
  }

  const bookingModule = createBookingModule({
    pool,
    repositories,
    tablePrefix: process.env.BOOKING_TABLE_PREFIX || 'booking_',
    features,
    config,
  });

  const apiPrefix = process.env.BOOKING_API_PREFIX || '/api/v1/booking';
  app.use(apiPrefix, bookingModule.router);

  app.get('/health', async (_req, res) => {
    let database = pool ? 'configured' : repositories ? 'memory' : 'unconfigured';
    if (pool) {
      try {
        await pool.query('SELECT 1');
        database = 'mysql2';
      } catch (err) {
        return res.status(503).json({
          status: 'error',
          apiPrefix,
          database: 'unavailable',
          message: err.message,
        });
      }
    }
    res.json({ status: 'ok', apiPrefix, database });
  });

  return { app, bookingModule };
}
