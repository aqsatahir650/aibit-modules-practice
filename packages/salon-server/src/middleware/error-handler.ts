import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "../common/errors/app-error.js";
import { asZodError, formatZodMessage } from "../common/http/validation.js";
import { env } from "../config/env.js";

type SqlLikeError = Error & {
  code?: string | number;
  errno?: number;
  sqlMessage?: string;
  sqlState?: string;
  nativeError?: SqlLikeError;
};

function unwrap(error: unknown): SqlLikeError {
  let current = error as SqlLikeError;
  if (current?.nativeError) current = current.nativeError;
  return current;
}

function mysqlPayload(error: SqlLikeError) {
  const code = String(error.code ?? "");
  const errno = Number(error.errno ?? 0);
  const sqlMessage = error.sqlMessage || error.message;

  if (code === "ER_DUP_ENTRY" || errno === 1062) {
    const msg = String(sqlMessage || "");
    if (msg.includes("uq_profiles_phone_key") || msg.includes("phone_key")) {
      return {
        status: 409,
        code: "CONFLICT" as const,
        message: "An account with this phone number already exists",
      };
    }
    return { status: 409, code: "CONFLICT" as const, message: "This record already exists." };
  }
  if (code === "ER_NO_REFERENCED_ROW_2" || code === "ER_NO_REFERENCED_ROW" || errno === 1452 || errno === 1216) {
    return {
      status: 400,
      code: "VALIDATION_ERROR" as const,
      message: "A related record was not found. Check the selected branch, category, or professional.",
    };
  }
  if (code === "ER_BAD_NULL_ERROR" || errno === 1048) {
    return { status: 400, code: "VALIDATION_ERROR" as const, message: sqlMessage || "A required field is missing." };
  }
  if (code === "ER_NO_DEFAULT_FOR_FIELD" || errno === 1364) {
    return { status: 400, code: "VALIDATION_ERROR" as const, message: sqlMessage || "A required field is missing." };
  }
  if (code === "ER_BAD_FIELD_ERROR" || errno === 1054) {
    // Surface the unknown column so missing migrations are obvious (e.g. footer_description).
    const hint = sqlMessage ? ` (${sqlMessage})` : "";
    return {
      status: 400,
      code: "VALIDATION_ERROR" as const,
      message: `One of the submitted fields is not valid.${hint}`,
    };
  }
  if (code === "ER_DATA_TOO_LONG" || errno === 1406) {
    return { status: 400, code: "VALIDATION_ERROR" as const, message: "One of the values is too long." };
  }
  if (code === "ER_CHECK_CONSTRAINT_VIOLATED" || errno === 3819) {
    return { status: 400, code: "VALIDATION_ERROR" as const, message: "One of the values is not allowed." };
  }
  if (code === "ER_LOCK_DEADLOCK" || errno === 1213 || code === "ER_LOCK_WAIT_TIMEOUT" || errno === 1205) {
    return { status: 409, code: "CONFLICT" as const, message: "Please try again. Another change was saved at the same time." };
  }
  if (
    code === "PROTOCOL_CONNECTION_LOST" ||
    code === "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR" ||
    code === "PROTOCOL_SEQUENCE_TIMEOUT" ||
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    code === "ER_CLIENT_INTERACTION_TIMEOUT"
  ) {
    return { status: 503, code: "EXTERNAL_FAILURE" as const, message: "The database was busy. Please try again." };
  }
  return null;
}

function fastifyClientPayload(error: FastifyError) {
  const code = error.code;
  if (code === "FST_ERR_CTP_EMPTY_JSON_BODY") {
    return { status: 400, message: "Request body is required." };
  }
  if (code === "FST_ERR_CTP_INVALID_JSON_BODY" || code === "FST_ERR_CTP_INVALID_MEDIA_TYPE") {
    return { status: 400, message: "Request body is not valid JSON." };
  }
  if (Array.isArray((error as FastifyError & { validation?: unknown[] }).validation)) {
    return { status: 400, message: error.message || "Invalid request" };
  }
  return null;
}

export function errorHandler(error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply) {
  const requestId = request.id;
  const raw = unwrap(error);
  const zod = asZodError(error) ?? asZodError(raw);

  if (zod) {
    return reply.status(400).send({
      success: false,
      error: { code: "VALIDATION_ERROR", message: formatZodMessage(zod), details: zod.flatten() },
      meta: { requestId },
    });
  }

  if (error instanceof AppError) {
    if (error.statusCode === 429 && error.details && typeof (error.details as Record<string, unknown>).retryAfter === "number") {
      reply.header("Retry-After", String((error.details as Record<string, unknown>).retryAfter));
    }
    return reply.status(error.statusCode).send({
      success: false,
      error: { code: error.code, message: error.message, details: error.details ?? null },
      meta: { requestId },
    });
  }

  const statusCode = (error as FastifyError).statusCode;
  if (statusCode === 429) {
    request.log.warn({ err: error }, "rate_limited");
    return reply.status(429).send({
      success: false,
      error: { code: "RATE_LIMIT", message: "Too many requests. Please wait a moment." },
      meta: { requestId },
    });
  }

  const fastifyClient = fastifyClientPayload(error as FastifyError);
  if (fastifyClient) {
    request.log.warn({ err: error }, "client_error");
    return reply.status(fastifyClient.status).send({
      success: false,
      error: { code: "VALIDATION_ERROR", message: fastifyClient.message },
      meta: { requestId },
    });
  }

  if (typeof statusCode === "number" && statusCode >= 400 && statusCode < 500) {
    request.log.warn({ err: error }, "client_error");
    return reply.status(statusCode).send({
      success: false,
      error: { code: statusCode === 401 ? "UNAUTHORIZED" : "CLIENT_ERROR", message: error.message },
      meta: { requestId },
    });
  }

  if (error.message === "CUTOFF") {
    return reply.status(422).send({
      success: false,
      error: { code: "BUSINESS_RULE", message: "This change is past the allowed cutoff time." },
      meta: { requestId },
    });
  }

  const mysql = mysqlPayload(raw);
  if (mysql) {
    request.log.warn({ err: error }, "database_error");
    return reply.status(mysql.status).send({
      success: false,
      error: {
        code: mysql.code,
        message: mysql.message,
        details: env.NODE_ENV === "production" ? null : { sqlMessage: raw.sqlMessage || raw.message, code: raw.code },
      },
      meta: { requestId },
    });
  }

  request.log.error({ err: error }, "unhandled_error");
  const fallback =
    env.NODE_ENV === "production"
      ? "Unexpected server error"
      : raw.sqlMessage || error.message || "Unexpected server error";
  return reply.status(500).send({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: fallback,
      details: env.NODE_ENV === "production" ? null : { name: error.name, code: raw.code },
    },
    meta: { requestId },
  });
}
