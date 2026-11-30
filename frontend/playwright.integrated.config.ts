import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const configDir = path.dirname(fileURLToPath(import.meta.url));
const rcRoot = path.resolve(configDir, "../../CallForRescue-rc");
const rcPython = path.join(rcRoot, ".venv", "Scripts", "python.exe");
const e2eDbPath = path.resolve(
  configDir,
  "node_modules/.cache/playwright-results/integrated_e2e.db"
);

export default defineConfig({
  testDir: "./e2e",
  testMatch: /integrated\.spec\.ts/,
  outputDir:
    process.env.PLAYWRIGHT_OUTPUT_DIR ?? "node_modules/.cache/playwright-results",
  reporter: "list",
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:4173",
    channel: "chrome",
    headless: true,
    viewport: { width: 1280, height: 800 },
  },
  webServer: [
    {
      command: `"${rcPython}" -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000`,
      cwd: rcRoot,
      url: "http://127.0.0.1:8000/api/v1/health",
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        PYTHONPATH: rcRoot,
        TTS_PROTOTYPE_MODE: "true",
        TTS_ALLOW_LIVE_FORECAST_PUBLISH: "false",
        TTS_SQLITE_DB_PATH: e2eDbPath,
        TTS_CORS_ORIGINS: JSON.stringify([
          "http://127.0.0.1:4173",
          "http://localhost:4173",
          "http://127.0.0.1:5173",
          "http://localhost:5173",
        ]),
        TTS_OFFICIAL_TOKENS_JSON: JSON.stringify({
          "ic-e2e-token": {
            official_id: "OFF-IC-104",
            official_name: "Capt. R. Nair",
            official_role: "Incident Commander",
            can_approve: true,
          },
        }),
      },
    },
    {
      command: "npx vite preview --host 127.0.0.1 --port 4173",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
