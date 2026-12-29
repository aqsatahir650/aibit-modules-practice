import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 20000,
    env: {
      GOOGLE_CLIENT_IDS: "test-google-client",
      APPLE_BUNDLE_IDS: "com.example.salon.ios",
      FACEBOOK_APP_ID: "test-facebook-app",
      MYSQL_HOST: "127.0.0.1",
      MYSQL_PORT: "3306",
      MYSQL_USER: "root",
      MYSQL_PASSWORD: "",
      MYSQL_DATABASE: "salon_http_cutover_test",
      NODE_ENV: "test",
      REQUIRE_EMAIL_VERIFICATION: "false",
      SMTP_HOST: "",
      SMTP_USER: "",
      SMTP_PASS: "",
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
      ENABLE_DEMO_MODE: "false",
    },
  },
});
