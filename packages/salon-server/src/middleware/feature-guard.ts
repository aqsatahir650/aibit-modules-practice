import type { FastifyRequest } from "fastify";
import type { SolutionService } from "../modules/solution/solution.service.js";

type Rule = {
  feature: string;
  methods?: string[];
  writeOnly?: boolean;
  allowHistoricalRead?: boolean;
};

const RULES: Array<{ test: (url: string) => boolean; rule: Rule }> = [
  { test: (url) => url.startsWith("/api/v1/cart"), rule: { feature: "salon.cart", writeOnly: true, allowHistoricalRead: true } },
  { test: (url) => url.startsWith("/api/v1/offers"), rule: { feature: "salon.packages", writeOnly: true, allowHistoricalRead: true } },
  { test: (url) => url.startsWith("/api/v1/promos"), rule: { feature: "salon.coupons", writeOnly: true, allowHistoricalRead: true } },
  { test: (url) => url.startsWith("/api/v1/reviews"), rule: { feature: "salon.reviews", writeOnly: true, allowHistoricalRead: true } },
  { test: (url) => url.startsWith("/api/v1/favorites"), rule: { feature: "salon.favorites", writeOnly: true, allowHistoricalRead: true } },
  { test: (url) => url.startsWith("/api/v1/notifications") || url.startsWith("/api/v1/admin-notifications"), rule: { feature: "salon.notifications", writeOnly: true, allowHistoricalRead: true } },
  { test: (url) => url.startsWith("/api/v1/insights/campaigns"), rule: { feature: "salon.campaigns" } },
  { test: (url) => url.startsWith("/api/v1/insights"), rule: { feature: "salon.insights" } },
  { test: (url) => url.startsWith("/api/v1/reports"), rule: { feature: "salon.reports" } },
  { test: (url) => url.startsWith("/api/v1/support"), rule: { feature: "salon.support", writeOnly: true, allowHistoricalRead: true } },
  { test: (url) => url.startsWith("/api/v1/theme") && !url.startsWith("/api/v1/theme/"), rule: { feature: "salon.theme", methods: ["PUT"] } },
  { test: (url) => url.startsWith("/api/v1/theme/"), rule: { feature: "salon.theme", methods: ["PUT", "POST", "PATCH", "DELETE"] } },
  { test: (url) => url.includes("/payments/intents") || url.includes("/payments/reschedule-fee"), rule: { feature: "salon.payments.online", methods: ["POST"] } },
  { test: (url) => url.startsWith("/api/v1/auth/oauth"), rule: { feature: "salon.oauth.google", methods: ["POST"] } },
];

export async function enforceFeatureForRequest(request: FastifyRequest, solution: SolutionService) {
  const url = (request.url || "").split("?")[0];
  if (
    url === "/health" ||
    url.startsWith("/api/v1/solution") ||
    url.startsWith("/api/v1/auth") && !url.startsWith("/api/v1/auth/oauth") ||
    url.startsWith("/api/v1/payments/stripe/webhook") ||
    url.startsWith("/uploads/")
  ) {
    return;
  }

  if (url.startsWith("/api/v1/payments/refunds")) {
    return;
  }

  for (const entry of RULES) {
    if (!entry.test(url)) continue;
    const method = request.method.toUpperCase();
    if (entry.rule.methods && !entry.rule.methods.includes(method)) continue;
    if (entry.rule.writeOnly && (method === "GET" || method === "HEAD")) continue;
    await solution.assertEnabled(entry.rule.feature);
  }

  if (url.startsWith("/api/v1/salons") && request.method === "POST") {
    await solution.assertEnabled("salon.multibranch");
  }

  const body = (request.body ?? {}) as Record<string, unknown>;
  if (url.startsWith("/api/v1/appointments/customer-overlap-check") && body.walkinContact) {
    await solution.assertEnabled("salon.pos");
  }
  if (url === "/api/v1/appointments" && request.method === "POST") {
    if (body.walkinContact || body.bookingSource === "pos" || body.markCollected === true) {
      await solution.assertEnabled("salon.pos");
    }
    if (body.offerId) await solution.assertEnabled("salon.packages");
    if (body.promoCode) await solution.assertEnabled("salon.coupons");
  }
  if (url === "/api/v1/payments/intents" && request.method === "POST" && body.payNowOnly === true) {
    await solution.assertEnabled("salon.payments.deposits");
  }
}
