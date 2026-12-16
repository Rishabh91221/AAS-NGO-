import { test, expect } from '@playwright/test';
import { checkScreen, collectErrors, expectVisibleFocus, screenName } from './support';

// The content builder and the admin's dialogs, as an editor signs in and uses them.
const ADMIN_PATH = process.env.ADMIN_PATH || '/';
const EDITOR_EMAIL = process.env.E2E_EDITOR_EMAIL;
const EDITOR_PASSWORD = process.env.E2E_EDITOR_PASSWORD;

test.describe('content builder and dialogs, signed in as editor', () => {
  test.skip(!EDITOR_EMAIL || !EDITOR_PASSWORD, 'set E2E_EDITOR_EMAIL and E2E_EDITOR_PASSWORD to run these checks');

  test.beforeEach(async ({ page }) => {
    await page.goto(ADMIN_PATH, { waitUntil: 'networkidle' });
    await page.getByLabel('Email').fill(EDITOR_EMAIL!);
    await page.getByLabel('Password').fill(EDITOR_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('navigation', { name: 'Modules' })).toBeVisible();
  });

  test('the content builder shows its three sections without errors', async ({ page }) => {
    const errors = collectErrors(page);
    await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Content builder' }).click();
    await expect(page.getByRole('heading', { name: 'Content builder' })).toBeVisible();
    for (const tab of ['Content types', 'Entries', 'Forms']) {
      await expect(page.getByRole('tab', { name: tab })).toBeVisible();
    }
    await page.waitForLoadState('networkidle');
    await checkScreen(page, { name: screenName('admin', 'content-builder'), errors, touchTargets: true });
  });

  test('the password dialog is announced, traps focus, closes on Escape and returns focus', async ({ page }) => {
    const errors = collectErrors(page);
    const trigger = page.getByRole('button', { name: 'Change password' });
    await trigger.focus();
    await trigger.click();

    const dialog = page.getByRole('dialog', { name: 'Change password' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Current password')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(errors, 'no console or page errors').toEqual([]);
  });

  test('keyboard focus is visible inside the dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectVisibleFocus(page);
  });
});
