import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 3279);

/**
 * Takes the stage A2 screenshots (see README.md here) against a production build:
 *   pnpm build && pnpm exec playwright test -c artifacts/ux-review/stage-a2/capture.config.ts
 * CAPTURE=before writes the same scenes with a "-before" suffix (taken at stage A1, 4687afc).
 */
export default defineConfig({
  testDir: ".",
  testMatch: "capture.spec.ts",
  workers: 2,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
  webServer: {
    command: `pnpm exec next start --port ${PORT}`,
    cwd: path.resolve(__dirname, "../../.."),
    url: `http://localhost:${PORT}/en`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
