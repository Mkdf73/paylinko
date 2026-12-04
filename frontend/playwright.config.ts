import { defineConfig, devices } from "@playwright/test";

/**
 * E2E : lance une API autonome (SQLite + mock, scripts/e2e_server.py) et le frontend Vite.
 * - E2E_PYTHON : interpréteur Python du backend (défaut : "python", celui du venv activé).
 * - E2E_BASE_URL : pour tester une stack déjà lancée (ex. docker compose) sans démarrer de serveurs.
 * - PW_CHROMIUM_PATH : chemin d'un Chromium déjà installé (facultatif).
 */
const external = process.env.E2E_BASE_URL;
const python = process.env.E2E_PYTHON ?? "python";
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: external ?? "http://localhost:5180",
    trace: "off",
    launchOptions: { executablePath },
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], launchOptions: { executablePath } } },
  ],
  webServer: external
    ? undefined
    : [
        {
          command: `${python} ../backend/scripts/e2e_server.py 8010`,
          url: "http://127.0.0.1:8010/api/health",
          reuseExistingServer: false,
          timeout: 60_000,
        },
        {
          command: "npx vite --port 5180 --strictPort",
          url: "http://localhost:5180",
          env: { API_PROXY_TARGET: "http://127.0.0.1:8010" },
          reuseExistingServer: false,
          timeout: 60_000,
        },
      ],
});
