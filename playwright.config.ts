import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const dataDir = mkdtempSync(join(tmpdir(), "lorendoc-browser-"));
process.once("exit", () => {
  rmSync(dataDir, { recursive: true, force: true });
});
const port = process.env.LORENDOC_E2E_PORT ?? "4167";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: {
    baseURL,
    browserName: "chromium",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node dist/server.js",
    url: `${baseURL}/api/v1/health`,
    env: {
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: port,
      DATA_DIR: dataDir,
    },
    reuseExistingServer: false,
  },
});
