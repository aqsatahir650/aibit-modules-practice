import { AuthError, ERROR_CODES } from '../utils/errors.js';

export function createErrorHandler(config) {
  const isProd = config.nodeEnv === 'production';

  return (err, _req, res, _next) => {
    if (err instanceof AuthError) {
      return res.status(err.statusCode).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    }

    // Handle Multer upload errors cleanly
    if (err?.name === 'MulterError') {
      return res.status(400).json({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: err.message || 'File upload rejected.',
        },
      });
    }

    if (!isProd) {
      console.error('[universal-auth] Unhandled error:', err?.message || err);
    }

    return res.status(500).json({
      success: false,
      error: {
        code: ERROR_CODES.INTERNAL_ERROR,
        message: isProd ? 'An unexpected internal error occurred.' : (err?.message || 'Internal server error'),
      },
    });
  };
}
