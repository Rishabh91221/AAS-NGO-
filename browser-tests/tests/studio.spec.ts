import { test, expect } from '@playwright/test';
import { collectErrors, checkScreen, screenName } from './support';

// The Website studio: preview sizes, adding blocks, and the layer navigator. Signed in as an editor.
const ADMIN_PATH = process.env.ADMIN_PATH || '/';
const EDITOR_EMAIL = process.env.E2E_EDITOR_EMAIL;
const EDITOR_PASSWORD = process.env.E2E_EDITOR_PASSWORD;

test.describe('website studio, signed in as editor', () => {
  test.skip(!EDITOR_EMAIL || !EDITOR_PASSWORD, 'set E2E_EDITOR_EMAIL and E2E_EDITOR_PASSWORD to run these checks');

  test.beforeEach(async ({ page }) => {
    await page.goto(ADMIN_PATH, { waitUntil: 'networkidle' });
    await page.getByLabel('Email').fill(EDITOR_EMAIL!);
    await page.getByLabel('Password').fill(EDITOR_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('navigation', { name: 'Modules' })).toBeVisible();
    await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Website studio' }).click();
    // The studio shows its preview and blocks only once a page is chosen. Use the seeded draft "Our story"
    // (migration 0009 gives it the id seed-our-story). It is a draft, so nothing here is public.
    await page.getByLabel('Page', { exact: true }).selectOption('seed-our-story');
    await expect(page.getByRole('group', { name: 'Preview size' })).toBeVisible();
  });

  test('switching the preview size changes the preview and the pressed state', async ({ page }) => {
    // The live preview is an iframe whose width follows the chosen device.
    const frame = page.locator('iframe.live-frame');
    const device = (name: string) => page.getByRole('group', { name: 'Preview size' }).getByRole('button', { name });
    const width = async () => Math.round((await frame.boundingBox())?.width ?? 0);

    await device('Desktop').click();
    await expect(device('Desktop')).toHaveAttribute('aria-pressed', 'true');
    const desktopWidth = await width();

    await device('Tablet').click();
    await expect(device('Tablet')).toHaveAttribute('aria-pressed', 'true');
    await expect(device('Desktop')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(width).toBe(768);

    await device('Mobile').click();
    await expect(device('Mobile')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(width).toBe(390);
    expect(desktopWidth).toBeGreaterThan(0);
  });

  test('blocks added in the studio appear in the layer navigator and jump to their block', async ({ page }) => {
    const errors = collectErrors(page);
    const addButton = page.getByRole('button', { name: 'Add block' });
    await addButton.click();
    await addButton.click();

    // The seeded page already has blocks, so count from the starting number rather than from zero.
    const layers = page.getByRole('navigation', { name: 'Layers: jump to a block' });
    const total = await layers.getByRole('button').count();
    expect(total).toBeGreaterThanOrEqual(2);
    const added = total - 1; // the block added last
    await layers.getByRole('button').nth(added).click();
    // The layer button scrolls to its block and focuses the block's first control (the drag handle).
    const secondBlock = page.locator(`#block-${added}`);
    await expect(secondBlock.locator('button, input, textarea, select').first()).toBeFocused();
    expect(errors, 'no console or page errors').toEqual([]);
  });

  test('the studio screen with blocks passes the layout and accessibility checks', async ({ page }) => {
    const errors = collectErrors(page);
    await page.getByRole('button', { name: 'Add block' }).click();
    await page.waitForLoadState('networkidle');
    // The preview must contain no scripts: it is a sandboxed copy of the public page without script execution.
    await expect(page.frameLocator('iframe.live-frame').locator('script')).toHaveCount(0);
    await checkScreen(page, { name: screenName('studio', 'with one block'), errors, touchTargets: true });
  });
});
