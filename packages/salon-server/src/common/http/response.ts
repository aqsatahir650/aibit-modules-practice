import type { FastifyReply } from "fastify";

export function ok<T>(reply: FastifyReply, data: T, meta?: Record<string, unknown>, status = 200) {
  return reply.status(status).send({
    success: true,
    data,
    meta: { requestId: reply.request.id, ...meta },
  });
}

export function created<T>(reply: FastifyReply, data: T, meta?: Record<string, unknown>) {
  return ok(reply, data, meta, 201);
}
