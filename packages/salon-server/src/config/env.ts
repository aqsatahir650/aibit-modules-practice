import "./load-env.js";
import { z } from "zod";

const boolFromEnv = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => {
    if (v === undefined || v === "") return undefined;
    if (typeof v === "boolean") return v;
    return ["1", "true", "yes", "on"].includes(String(v).toLowerCase());
  });

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().default(4000),
    LOG_LEVEL: z.string().default("info"),
    CORS_ORIGINS: z
      .string()
      .default(
        "http://localhost:3000,http://localhost:3001,http://127.0.0.1:3000,http://127.0.0.1:3001,http://localhost:5173,http://127.0.0.1:5173",
      ),
    MYSQL_HOST: z.string().default("127.0.0.1"),
    MYSQL_PORT: z.coerce.number().default(3306),
    MYSQL_USER: z.string().default("root"),
    MYSQL_PASSWORD: z.string().optional().default(""),
    MYSQL_DATABASE: z.string().default("salon_platform"),
    JWT_ACCESS_SECRET: z.string().min(16).optional(),
    JWT_REFRESH_SECRET: z.string().min(16).optional(),
    JWT_ACCESS_TTL: z.string().default("15m"),
    JWT_REFRESH_TTL: z.string().default("30d"),
    UPLOAD_DIR: z.string().default("./uploads"),
    PUBLIC_BASE_URL: z.string().default("http://localhost:4000"),
    CUSTOMER_WEB_URL: z.string().default("http://localhost:5173"),
    ADMIN_WEB_URL: z.string().default("http://localhost:3001"),
    STRIPE_SECRET_KEY: z.string().optional().default(""),
    STRIPE_WEBHOOK_SECRET: z.string().optional().default(""),
    REMINDER_CRON: z.string().default("0 9 * * *"),
    REMINDER_TIMEZONE: z.string().default("UTC"),
    OUTSTANDING_DUES_REMINDER_CRON: z.string().default("*/15 * * * *"),
    OUTSTANDING_DUES_REMINDER_ENABLED: boolFromEnv,
    APPOINTMENT_STATUS_REMINDER_CRON: z.string().default("*/5 * * * *"),
    APPOINTMENT_STATUS_REMINDER_ENABLED: boolFromEnv,
    GOOGLE_CLIENT_IDS: z.string().optional().default(""),
    FACEBOOK_APP_ID: z.string().optional().default(""),
    APPLE_BUNDLE_IDS: z.string().optional().default(""),
    DEV_EXPOSE_AUTH_TOKENS: boolFromEnv,
    REQUIRE_EMAIL_VERIFICATION: boolFromEnv,
    REQUIRE_PREFERRED_SALON_ON_REGISTER: boolFromEnv,
    ALLOW_TEST_PAYMENTS: boolFromEnv,
    ENABLE_DEMO_MODE: boolFromEnv,
    SMTP_HOST: z.string().optional().default(""),
    SMTP_PORT: z.coerce.number().default(465),
    SMTP_USER: z.string().optional().default(""),
    SMTP_PASS: z.string().optional().default(""),
    SMTP_FROM_EMAIL: z.string().optional().default(""),
    SMTP_FROM_NAME: z.string().optional().default(""),
    SMTP_MIN_INTERVAL_SECONDS: z.coerce.number().int().min(0).default(60),
    EMAIL_VERIFY_OTP_TTL_SECONDS: z.coerce.number().int().min(60).default(86_400),
    PASSWORD_RESET_OTP_TTL_SECONDS: z.coerce.number().int().min(60).default(7_200),
    PASSWORD_RESET_TICKET_TTL_SECONDS: z.coerce.number().int().min(60).default(1_800),
  })
  .superRefine((data, ctx) => {
    const access = data.JWT_ACCESS_SECRET || "";
    const refresh = data.JWT_REFRESH_SECRET || "";
    if (data.NODE_ENV === "production") {
      if (!access || access.length < 32 || access.includes("dev-") || access.includes("change")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["JWT_ACCESS_SECRET"],
          message: "JWT_ACCESS_SECRET must be a strong non-default value in production",
        });
      }
      if (!refresh || refresh.length < 32 || refresh.includes("dev-") || refresh.includes("change")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["JWT_REFRESH_SECRET"],
          message: "JWT_REFRESH_SECRET must be a strong non-default value in production",
        });
      }
      if (!data.CORS_ORIGINS.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["CORS_ORIGINS"],
          message: "CORS_ORIGINS is required in production",
        });
      }
      for (const key of ["PUBLIC_BASE_URL", "CUSTOMER_WEB_URL", "ADMIN_WEB_URL"] as const) {
        if (!String(process.env[key] || "").trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required in production`,
          });
        }
      }
    }
  });

const parsed = schema.parse(process.env);
const isProd = parsed.NODE_ENV === "production";

const devFallbackSecret = "local-dev-only-secret-not-for-production";

export const env = {
  ...parsed,
  JWT_ACCESS_SECRET: parsed.JWT_ACCESS_SECRET || (isProd ? "" : devFallbackSecret),
  JWT_REFRESH_SECRET: parsed.JWT_REFRESH_SECRET || (isProd ? "" : `${devFallbackSecret}-refresh`),
  DEV_EXPOSE_AUTH_TOKENS:
    parsed.DEV_EXPOSE_AUTH_TOKENS ?? (parsed.NODE_ENV === "development" || parsed.NODE_ENV === "test"),
  REQUIRE_EMAIL_VERIFICATION: parsed.REQUIRE_EMAIL_VERIFICATION ?? isProd,
  REQUIRE_PREFERRED_SALON_ON_REGISTER: parsed.REQUIRE_PREFERRED_SALON_ON_REGISTER ?? false,
  ALLOW_TEST_PAYMENTS: isProd ? false : (parsed.ALLOW_TEST_PAYMENTS ?? true),
  ENABLE_DEMO_MODE: isProd ? false : (parsed.ENABLE_DEMO_MODE ?? false),
  OUTSTANDING_DUES_REMINDER_ENABLED: parsed.OUTSTANDING_DUES_REMINDER_ENABLED ?? true,
  APPOINTMENT_STATUS_REMINDER_ENABLED: parsed.APPOINTMENT_STATUS_REMINDER_ENABLED ?? true,
};

const parsedCorsOrigins = env.CORS_ORIGINS.split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .filter((s) => /^https?:\/\/[^\s…]+$/i.test(s));

const DEV_CORS_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:3020",
  "http://localhost:3021",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3001",
  "http://127.0.0.1:3020",
  "http://127.0.0.1:3021",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

export const corsOrigins =
  env.NODE_ENV === "production"
    ? parsedCorsOrigins
    : [...new Set([...parsedCorsOrigins, ...DEV_CORS_ORIGINS])];
