import type { MiddlewareHandler } from 'hono';

/**
 * Security headers for every response. Third-party origins are limited to the
 * ones the site needs: Turnstile (bot check) and Razorpay Checkout (donations).
 */
export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  const h = new Headers(c.res.headers);
  if (new URL(c.req.url).pathname.startsWith('/api/')) h.set('Cache-Control', 'no-store');
  h.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  h.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://challenges.cloudflare.com https://checkout.razorpay.com https://sdk.cashfree.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob:",
      "media-src 'self'",
      "font-src 'self' https://fonts.gstatic.com",
      "connect-src 'self' https://challenges.cloudflare.com https://api.razorpay.com https://lumberjack.razorpay.com https://sdk.cashfree.com https://*.cashfree.com",
      "frame-src 'self' https://challenges.cloudflare.com https://api.razorpay.com https://checkout.razorpay.com https://*.cashfree.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; '),
  );
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  c.res = new Response(c.res.body, {
    status: c.res.status,
    statusText: c.res.statusText,
    headers: h,
  });
};
