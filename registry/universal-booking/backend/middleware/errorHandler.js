import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

export function bookingErrorHandler(err, req, res, _next) {
  if (err instanceof BookingError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details || undefined,
      },
    });
  }

  if (err && Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 500) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code || ERROR_CODES.VALIDATION_ERROR,
        message: err.message || 'Request could not be completed.',
        details: err.details || undefined,
      },
    });
  }

  if (err && err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      error: {
        code: ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE,
        message: 'A conflicting record already exists.',
      },
    });
  }

  const isDev = process.env.NODE_ENV === 'development';
  return res.status(500).json({
    success: false,
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: isDev && err?.message ? err.message : 'An unexpected booking system error occurred.',
    },
  });
}
