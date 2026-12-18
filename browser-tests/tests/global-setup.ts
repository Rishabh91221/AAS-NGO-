import { chromium, type FullConfig } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { EDITOR_AUTH } from './support';

// Signs in as the test editor once per run and saves the session, so each test starts signed in.
// Signing in on every test would exceed the sign-in limit for one address (20 attempts per 15 minutes).
export default async function globalSetup(config: FullConfig) {
  fs.mkdirSync(path.dirname(EDITOR_AUTH), { recursive: true });
  const email = process.env.E2E_EDITOR_EMAIL;
  const password = process.env.E2E_EDITOR_PASSWORD;
  if (!email || !password) return;

  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote'],
  });
  try {
    const context = await browser.newContext({
      baseURL: String(config.projects[0].use.baseURL),
      ignoreHTTPSErrors: process.env.IGNORE_HTTPS_ERRORS === '1',
    });
    const page = await context.newPage();
    await page.goto(process.env.ADMIN_PATH || '/', { waitUntil: 'networkidle' });
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('navigation', { name: 'Modules' }).waitFor({ timeout: 30_000 });
    await context.storageState({ path: EDITOR_AUTH });
    await context.close();
  } finally {
    await browser.close();
  }
}
