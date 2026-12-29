import path from "node:path";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import staticFiles from "@fastify/static";
import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { corsOrigins, env } from "./config/env.js";
import type { Container } from "./container.js";
import { errorHandler } from "./middleware/error-handler.js";
import { registerRoutes } from "./routes.js";

export async function buildApp(container: Container) {
  const app = Fastify({
    logger: { level: env.LOG_LEVEL },
    genReqId: () => randomUUID(),
    requestIdHeader: "x-request-id",
    disableRequestLogging: env.NODE_ENV === "production",
  });

  app.setErrorHandler(errorHandler);

  // Preserve raw body for Stripe webhook signature verification
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    try {
      const raw = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ""));
      (req as { rawBody?: Buffer }).rawBody = raw;
      const text = raw.toString("utf8");
      done(null, text ? JSON.parse(text) : {});
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
  await app.register(cors, {
    origin: corsOrigins,
    credentials: true,
    // Chrome Private Network Access preflight (public page → API host).
    allowedHeaders: [
      "Authorization",
      "Content-Type",
      "X-Salon-Id",
      "X-Request-Id",
      "X-Guest-Cart-Token",
      "Idempotency-Key",
      "Access-Control-Request-Private-Network",
    ],
  });
  app.addHook("onSend", async (req, reply, payload) => {
    if (
      req.method === "OPTIONS" &&
      String(req.headers["access-control-request-private-network"] || "").toLowerCase() === "true"
    ) {
      reply.header("Access-Control-Allow-Private-Network", "true");
    }
    return payload;
  });
  await app.register(rateLimit, {
    max: env.NODE_ENV === "development" ? 5000 : 800,
    timeWindow: "1 minute",
    allowList: (req) => {
      if (req.method === "OPTIONS") return true;
      const url = (req.url ?? "").split("?")[0];
      return url === "/health" || url.startsWith("/api/v1/events/stream");
    },
    errorResponseBuilder: (_req, context) => {
      const err = new Error("Too many requests. Please wait a moment.") as Error & { statusCode: number };
      err.statusCode = context.statusCode;
      return err;
    },
  });
  await app.register(multipart, { limits: { fileSize: 8 * 1024 * 1024 } });
  await app.register(staticFiles, {
    root: path.resolve(env.UPLOAD_DIR),
    prefix: "/uploads/",
    decorateReply: false,
    setHeaders: (res) => {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Access-Control-Allow-Origin", corsOrigins[0] || "http://localhost:5173");
    },
  });

  await registerRoutes(app, container);
  await container.solution.getPublicConfig().catch(() => undefined);
  return app;
}
