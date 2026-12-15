import { test, expect } from '@playwright/test';
import { checkScreen, collectErrors, expectVisibleFocus, screenName } from './support';

// Public screens, in English and Hindi. Pages that are not published on an environment are skipped, not passed.
const PUBLIC_SCREENS = [
  '/s/en',
  '/s/hi',
  '/s/en/events',
  '/s/en/projects',
  '/s/en/impact',
  '/s/en/transparency',
  '/s/en/stories',
  '/s/en/people',
  '/s/en/gallery',
];

for (const path of PUBLIC_SCREENS) {
  test(`public screen ${path}`, async ({ page }) => {
    const errors = collectErrors(page);
    const response = await page.goto(path, { waitUntil: 'networkidle' });
    expect(response?.status() ?? 0, `${path} must not be a server error`).toBeLessThan(500);
    test.skip(response?.status() === 404, `${path} is not published on this environment`);

    await expect(page.locator('main').first()).toBeVisible();
    await checkScreen(page, { name: screenName('public', path), errors, touchTargets: true });
  });
}

test('keyboard focus is visible on the home page', async ({ page }) => {
  const response = await page.goto('/s/en', { waitUntil: 'networkidle' });
  test.skip(response?.status() === 404, 'home page is not published on this environment');
  await expectVisibleFocus(page);
});

test('the home page runs without errors when reduced motion is requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = collectErrors(page);
  const response = await page.goto('/s/en', { waitUntil: 'networkidle' });
  test.skip(response?.status() === 404, 'home page is not published on this environment');
  expect(errors, 'no console or page errors with reduced motion').toEqual([]);
});
