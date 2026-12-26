import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    globalSetup: ["../../packages/core/tests/globalSetup.ts"],
    env: { DATABASE_URL: "postgresql://twiggy:twiggy@localhost:5432/twiggy_test", JWT_SECRET: "test-secret-test-secret-test-secret-123", CONFIRMATION_TTL_SECONDS: "300" },
    fileParallelism: false, testTimeout: 20000,
  },
});
