import { defineConfig, devices } from '@playwright/test';

// The environment under test. CI sets this to the staging URL, then the production URL after deploy.
const baseURL = process.env.BASE_URL;
if (!baseURL) {
  throw new Error('Set BASE_URL to the environment under test, for example https://staging.example.org');
}

export default defineConfig({
  testDir: './tests',
  globalSetup: './tests/global-setup.ts',
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  expect: {
    timeout: 10_000,
    toHaveScreenshot: { animations: 'disabled', maxDiffPixelRatio: 0.01 },
  },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
  ],
  use: {
    baseURL,
    // Accepts a local self-signed certificate. Staging and production use real certificates.
    ignoreHTTPSErrors: process.env.IGNORE_HTTPS_ERRORS === '1',
    // CHROME_PATH lets a machine without a Playwright browser download run the suite with its own Chromium.
    launchOptions: process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', '--ignore-certificate-errors'] }
      : {},
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // Each screen is checked at four sizes: two desktop themes, a phone, and a 320 px narrow screen.
  projects: [
    {
      name: 'desktop-light',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, colorScheme: 'light' },
    },
    {
      name: 'desktop-dark',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, colorScheme: 'dark' },
    },
    {
      name: 'phone-390',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'light' },
    },
    {
      name: 'narrow-320',
      use: { ...devices['Desktop Chrome'], viewport: { width: 320, height: 640 }, colorScheme: 'light' },
    },
  ],
});
