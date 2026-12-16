import { test, expect } from '@playwright/test';
import { checkScreen, collectErrors, expectVisibleFocus, screenName } from './support';

// The admin is a single page at ADMIN_PATH (default "/"). Screens are opened from the sidebar,
// so each one is reached the way staff reach it, and only the modules this account can see are checked.
const ADMIN_PATH = process.env.ADMIN_PATH || '/';
const EDITOR_EMAIL = process.env.E2E_EDITOR_EMAIL;
const EDITOR_PASSWORD = process.env.E2E_EDITOR_PASSWORD;

test.describe('admin, signed out', () => {
  test('the sign-in screen is shown and no module data is visible', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(`${ADMIN_PATH}#/pages`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'AAS Admin' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Modules' })).toHaveCount(0);
    await checkScreen(page, { name: 'admin-signed-out', errors, touchTargets: true });
  });

  test('keyboard focus is visible on the sign-in form', async ({ page }) => {
    await page.goto(ADMIN_PATH, { waitUntil: 'networkidle' });
    await expectVisibleFocus(page);
  });
});

test.describe('admin, signed in as editor', () => {
  test.skip(!EDITOR_EMAIL || !EDITOR_PASSWORD, 'set E2E_EDITOR_EMAIL and E2E_EDITOR_PASSWORD to run the admin screens');

  test.beforeEach(async ({ page }) => {
    await page.goto(ADMIN_PATH, { waitUntil: 'networkidle' });
    await page.getByLabel('Email').fill(EDITOR_EMAIL!);
    await page.getByLabel('Password').fill(EDITOR_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('navigation', { name: 'Modules' })).toBeVisible();
  });

  test('every module in the sidebar renders', async ({ page }) => {
    const errors = collectErrors(page);
    const links = page.getByRole('navigation', { name: 'Modules' }).getByRole('link');
    const labels = await links.allInnerTexts();
    expect(labels.length, 'the editor should see at least one module').toBeGreaterThan(0);

    for (let i = 0; i < labels.length; i++) {
      errors.length = 0;
      await page.getByRole('navigation', { name: 'Modules' }).getByRole('link').nth(i).click();
      await expect(page.getByRole('navigation', { name: 'Modules' }).getByRole('link').nth(i)).toHaveAttribute('aria-current', 'page');
      await page.waitForLoadState('networkidle');
      // Named step, so a failure says which module it was on.
      await test.step(`module: ${labels[i]}`, () =>
        checkScreen(page, {
          name: screenName('admin', labels[i]!),
          errors,
          touchTargets: true,
        }),
      );
    }
  });

  test('the module screens are reachable from the keyboard', async ({ page }) => {
    await expectVisibleFocus(page);
  });

  test('theme preference is available and persists for the admin', async ({ page }) => {
    const theme = page.locator('[data-theme-mode]');
    await expect(theme).toHaveAttribute('data-theme-mode', 'system');
    await theme.click();
    await expect(theme).toHaveAttribute('data-theme-mode', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('aas-theme'))).toBe('dark');
  });

});
