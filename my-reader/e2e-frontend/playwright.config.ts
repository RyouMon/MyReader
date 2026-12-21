import { defineConfig, devices } from "@playwright/test"
import { defineBddConfig } from "playwright-bdd"

const testDir = defineBddConfig({
  features: "./features/**/*.feature",
  steps: [
    "./step-definitions/**/*.ts",
    "./fixtures/test.ts",
    "./fixtures/reader-tts.ts",
  ],
})

const port = Number(process.env.PLAYWRIGHT_PORT || 1420)
const baseURL = `http://localhost:${port}`

const projects = [
  { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ...(process.platform === "darwin"
    ? [{ name: "webkit", use: { ...devices["Desktop Safari"] } }]
    : []),
]

export default defineConfig({
  testDir,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    ["html", { open: "never" }],
    ["json", { outputFile: "reports/report.json" }],
  ],
  use: {
    headless: true,
    locale: "zh-CN",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    baseURL,
  },
  projects,
  webServer: {
    command: process.env.E2E_PREVIEW
      ? `pnpm run preview --host 127.0.0.1 --port ${port} --strictPort`
      : `pnpm run dev --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    cwd: "..",
  },
})
