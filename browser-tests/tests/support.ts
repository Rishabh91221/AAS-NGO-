import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';

// The saved editor session written by global-setup.ts.
export const EDITOR_AUTH = path.join(__dirname, '.auth', 'editor.json');

// Console messages that are known to be harmless in every environment.
const BENIGN_CONSOLE = [/turnstile/i, /favicon/i];

// Pages scanned for accessibility. The scanner adds its own inline styles while it runs, which the site's content security policy reports. Only those reports are ignored, and only during a scan.
const scanning = new WeakSet<Page>();
const SCANNER_STYLE = /Applying inline style violates the following Content Security Policy/;

// Requests the app makes on purpose that may fail: the session check returns 401 when nobody is signed in.
const EXPECTED_FAILURES = [/\/api\/auth\/me$/];

/**
 * Start collecting console and page errors. Call before navigating.
 * Failed loads are read from the network, not the console: the browser's generic "failed to load" message
 * does not say which request failed. Failures of this site's own requests count; third-party hosts are not
 * checked here, because a visitor's network decides whether they load.
 */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  const origin = new URL(process.env.BASE_URL ?? 'http://localhost').origin;
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (BENIGN_CONSOLE.some((r) => r.test(m.text()))) return;
    if (scanning.has(page) && SCANNER_STYLE.test(m.text())) return;
    if (/Failed to load resource/.test(m.text())) return; // reported by the network listeners below
    // The accessibility scanner injects its script into every frame, including the studio's sandboxed preview,
    // which blocks it by design. The preview itself is checked to contain no scripts (see studio.spec.ts).
    if (/Blocked script execution in 'about:srcdoc'.*sandboxed/.test(m.text())) return;
    errors.push(`console: ${m.text()}`);
  });
  page.on('response', (r) => {
    const url = new URL(r.url());
    if (url.origin !== origin || r.status() < 400) return;
    if (EXPECTED_FAILURES.some((re) => re.test(url.pathname)) && r.status() === 401) return;
    errors.push(`http ${r.status()}: ${url.pathname}`);
  });
  page.on('requestfailed', (r) => {
    const url = new URL(r.url());
    const failure = r.failure()?.errorText ?? 'unknown';
    // The view beacon is fire-and-forget (the page ignores its result by design). A browser may cancel it
    // when the page moves on, so an aborted beacon is not a page error. Any other failure still counts.
    if (url.pathname.startsWith('/api/public/analytics/') && failure === 'net::ERR_ABORTED') return;
    if (url.origin === origin) errors.push(`request failed: ${url.pathname} (${failure})`);
  });
  return errors;
}

/**
 * Interactive controls smaller than 44 x 44 CSS px (spec: component specification, touch targets).
 * Inline links inside running text are exempt, as WCAG 2.5.8 allows. Visually hidden elements are ignored.
 */
async function smallTargets(page: Page): Promise<string[]> {
  return page.$$eval(
    'a[href], button, input:not([type="hidden"]), select, textarea, summary',
    (els) =>
      els
        .filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width <= 1 || r.height <= 1) return false; // visually hidden
          if (el.closest('[aria-hidden="true"]')) return false;
          if (el.tagName === 'A' && el.closest('p, li, td, dd, h1, h2, h3, h4, h5, h6')) return false; // inline link
          if (el.classList.contains('skip') || el.closest('.skip')) return false; // skip link, shown only on focus
          return r.width < 44 || r.height < 44;
        })
        .map((el) => {
          const r = el.getBoundingClientRect();
          const label = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40);
          return `${el.tagName.toLowerCase()} "${label}" ${Math.round(r.width)}x${Math.round(r.height)}`;
        }),
  );
}

/**
 * The checks every screen must pass:
 *  1. no sideways scrolling (layout holds at 320 px)
 *  2. no serious or critical WCAG 2.2 AA violations (axe)
 *  3. optional: touch targets at least 44 px
 *  4. no console or page errors
 *  5. the screen matches its approved screenshot
 */
export async function checkScreen(
  page: Page,
  opts: { name: string; errors: string[]; touchTargets?: boolean },
): Promise<void> {
  await page.evaluate(() => document.fonts.ready);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'the page must not scroll sideways').toBeLessThanOrEqual(1);

  scanning.add(page);
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  await page.waitForTimeout(300);
  scanning.delete(page);
  const blocking = axe.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}, ${v.nodes.length} element${v.nodes.length === 1 ? '' : 's'}): ${v.help}`);
  expect(blocking, 'no serious or critical accessibility violations').toEqual([]);

  if (opts.touchTargets) {
    expect(await smallTargets(page), 'interactive controls must be at least 44 x 44 CSS px').toEqual([]);
  }

  expect(opts.errors, 'no console or page errors').toEqual([]);

  await expect(page).toHaveScreenshot(`${opts.name}.png`, {
    fullPage: true,
    animations: 'disabled',
    mask: [page.locator('time')], // dates change; keep them out of the comparison
  });
}

/** The first Tab press must land on a control with a visible focus outline of at least 3 px. */
export async function expectVisibleFocus(page: Page): Promise<void> {
  await page.keyboard.press('Tab');
  const focus = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const s = getComputedStyle(el);
    return { tag: el.tagName, outline: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(focus, 'focus should move to a control').not.toBeNull();
  expect(focus!.tag, 'focus should not stay on the page body').not.toBe('BODY');
  expect(
    focus!.outline !== 'none' && focus!.width >= 3,
    `the focused ${focus!.tag} needs a visible focus ring of at least 3 px`,
  ).toBe(true);
}

export function screenName(prefix: string, raw: string): string {
  return `${prefix}-${raw.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'home'}`;
}

export type { TestInfo };
