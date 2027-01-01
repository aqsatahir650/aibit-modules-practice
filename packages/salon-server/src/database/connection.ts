import knex, { type Knex } from "knex";
import { env } from "../config/env.js";

const TRANSIENT_CODES = new Set([
  "PROTOCOL_CONNECTION_LOST",
  "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
  "PROTOCOL_SEQUENCE_TIMEOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "ER_LOCK_DEADLOCK",
  "ER_LOCK_WAIT_TIMEOUT",
  "ER_CLIENT_INTERACTION_TIMEOUT",
]);

const DEAD_CONNECTION_CODES = new Set([
  "PROTOCOL_CONNECTION_LOST",
  "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
  "ECONNRESET",
  "EPIPE",
]);

function errorCode(error: unknown) {
  return String((error as { code?: string })?.code ?? "");
}

export function createDb(): Knex {
  const db = knex({
    client: "mysql2",
    connection: {
      host: env.MYSQL_HOST,
      port: env.MYSQL_PORT,
      user: env.MYSQL_USER,
      password: env.MYSQL_PASSWORD,
      database: env.MYSQL_DATABASE,
      timezone: "Z",
      dateStrings: true,
      charset: "utf8mb4",
      enableKeepAlive: true,
      keepAliveInitialDelay: 10_000,
    },
    pool: {
      min: 0,
      max: 10,
      idleTimeoutMillis: 20_000,
      reapIntervalMillis: 1_000,
      acquireTimeoutMillis: 20_000,
      createTimeoutMillis: 10_000,
    },
  });

  return db;
}
