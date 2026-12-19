const { defineConfig, devices } = require("@playwright/test");
const { defaultBrowserType: _iphone14Default, ...iphone14 } = devices["iPhone 14"];
const { defaultBrowserType: _iphone13Default, ...iphone13Pro } = devices["iPhone 13 Pro"];
const ipad9 = {
  userAgent: "Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  viewport: { width: 810, height: 1080 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true
};

module.exports = defineConfig({
  testDir: "./tests",
  testMatch: /workbench-(ui|mobile-preview)\.spec\.cjs/,
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  expect: { timeout: 12000 },
  retries: 1,
  reporter: [["line"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  outputDir: "test-results",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure"
  },
  projects: [
    { name: "chromium-iphone", use: { ...iphone14, browserName: "chromium" } },
    { name: "webkit-iphone", use: { ...iphone14, browserName: "webkit" } },
    { name: "webkit-iphone13pro", use: { ...iphone13Pro, browserName: "webkit" } },
    { name: "webkit-ipad9", use: { ...ipad9, browserName: "webkit" } }
  ]
});
