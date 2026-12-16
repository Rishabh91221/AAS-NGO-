import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The malware scanner has its own tests, run with `node --test scanner/test/`.
    // Browser tests use Playwright, run from browser-tests/.
    exclude: [...configDefaults.exclude, 'scanner/**', 'browser-tests/**'],
  },
});
