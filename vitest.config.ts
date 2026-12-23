import path from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve("src"), "server-only": path.resolve("tests/support/empty.ts") };
export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        resolve: { alias },
        // Needs a local Supabase and a local Stellar network. See README.
        test: { name: "integration", include: ["tests/integration/**/*.test.ts"], setupFiles: ["tests/support/load-env.ts", "tests/support/next.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
      },
    ],
  },
});
