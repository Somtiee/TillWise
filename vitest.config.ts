import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/tillwise_test";
const runtimeUrl = new URL(adminUrl);
// Matches .env.example so running the tests does not change the local app login's password.
runtimeUrl.username = "tillwise_app";
runtimeUrl.password = process.env.TEST_APP_PASSWORD ?? "change-me";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Next swaps this marker for an empty module on the server. Outside Next it throws on import.
      "server-only": "next/dist/compiled/server-only/empty.js",
    },
  },
  test: {
    // Its imports of "next/…" only resolve when the bundler handles them, as Next itself does.
    server: { deps: { inline: [/@workos-inc\/authkit-nextjs/] } },
    include: ["tests/**/*.test.ts"],
    globalSetup: "./tests/global-setup.ts",
    env: { DATABASE_URL: runtimeUrl.toString(), TEST_ADMIN_DATABASE_URL: adminUrl },
  },
});
