export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "BUSINESS_RULE"
  | "RATE_LIMIT"
  | "EXTERNAL_FAILURE"
  | "INTERNAL_ERROR"
  | "FEATURE_DISABLED";

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly statusCode: number,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const errors = {
  validation: (message: string, details?: unknown) => new AppError("VALIDATION_ERROR", message, 400, details),
  unauthorized: (message = "Authentication required", details?: unknown) => new AppError("UNAUTHORIZED", message, 401, details),
  forbidden: (message = "You do not have access to this resource") => new AppError("FORBIDDEN", message, 403),
  notFound: (message = "Resource not found") => new AppError("NOT_FOUND", message, 404),
  conflict: (message: string) => new AppError("CONFLICT", message, 409),
  business: (message: string, details?: unknown) => new AppError("BUSINESS_RULE", message, 422, details),
  rateLimit: (message = "Too many requests", details?: unknown) => new AppError("RATE_LIMIT", message, 429, details),
  external: (message: string) => new AppError("EXTERNAL_FAILURE", message, 502),
  internal: (message = "Unexpected server error") => new AppError("INTERNAL_ERROR", message, 500),
  featureDisabled: (featureId: string) =>
    new AppError("FEATURE_DISABLED", `Feature ${featureId} is disabled`, 403, { featureId }),
};
