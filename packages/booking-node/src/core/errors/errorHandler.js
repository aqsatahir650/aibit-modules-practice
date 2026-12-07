import { AppError } from './AppError.js';

export function errorHandler(options = {}) {
  const isProd = (options.nodeEnv || process.env.NODE_ENV) === 'production';

  return function handleError(err, req, res, next) {
    if (res.headersSent) {
      return next(err);
    }

    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    }

    if (err && err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_RECORD',
          message: 'A record with the same unique identifier already exists.',
        },
      });
    }

    if (!isProd) {
      console.error('[BookingModule Error]', err);
    }

    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: isProd ? 'An unexpected server error occurred.' : err?.message || 'Internal error',
      },
    });
  };
}
