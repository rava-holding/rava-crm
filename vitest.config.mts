import { defineConfig } from "vitest/config";
import path from "node:path";

// Integration tests run against a throwaway Postgres database (TEST_DATABASE_URL), never the real CRM data.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    globalSetup: ["./vitest.global-setup.mts"],
    environment: "node",
    include: ["src/**/*.test.ts"],
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL || "postgresql:///rava_crm_test?host=/tmp",
      MCP_TOKEN: "test-mcp-token-0123456789abcdef-xyz",
      SESSION_SECRET: "test-session-secret-0123456789abcdef-xyz",
      ADMIN_PASSWORD: "test-admin-password-0123456789",
      APP_URL: "https://crm.example.test",
    },
    fileParallelism: false,
  },
});
