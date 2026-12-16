import { flushContentViews } from './analytics/views';
import { contentRoutes, contentPublicRoutes } from './api/content';
import { formAdminRoutes, loadPublicForm, publicFormRoutes } from './api/forms';
import { Hono } from 'hono';
import type { AppEnv, Env } from './types';
import { securityHeaders } from './security/headers';
import { authRoutes } from './api/auth';
import { stepUpRoutes } from './api/stepup';
import { publicSearchRoutes, searchRoutes } from './api/search';
import { publishScheduledPages } from './scheduled';
import { alert } from './lib/alerts';
import { processCampaigns } from './campaigns/process';
import { dispatchOutbox } from './events/outbox';
import { HANDLERS } from './events/handlers';
import { cmsRoutes } from './api/cms';
import { studioRoutes } from './api/studio';
import { centreRoutes } from './api/centres';
import { communicationRoutes } from './api/communication';
import { createDonationRoutes } from './api/donations';
import { programmeRoutes } from './api/programmes';
import { accountingRoutes } from './api/accounting';
import { mediaRoutes } from './api/media';
import { documentRoutes } from './api/documents';
import { userRoutes } from './api/users';
import { handleProviderWebhook } from './api/webhooks';
import { razorpayProvider } from './payments/razorpay';
import { cashfreeProvider } from './payments/cashfree';
import { sitePages } from './site/pages';
import { siteAdminRoutes } from './api/site';
import { sectionRoutes } from './api/sections';
import { editorialRoutes } from './api/editorial';
import { dashboardRoutes } from './api/dashboard';
import { redirectRoutes } from './api/redirects';
import { analyticsRoutes, publicAnalyticsRoutes } from './api/analytics';
import { previewAdminRoutes, publicPreviewRoutes } from './api/preview';
import { findRedirect, RESERVED_PATH } from './site/redirects';

export { RateLimitDO } from './security/rate-limit-do';

const app = new Hono<AppEnv>();

app.use('*', securityHeaders);

app.get('/api/health', (c) => c.json({ ok: true }));

app.route('/api/auth', authRoutes);
app.route('/api/auth', stepUpRoutes);
app.route('/api/search', searchRoutes);
app.route('/api/public/search', publicSearchRoutes);
app.route('/api/cms', cmsRoutes);
app.route('/api/site', siteAdminRoutes);
app.route('/api/sections', sectionRoutes);
app.route('/api/editorial', editorialRoutes);
app.route('/api/studio', studioRoutes);
app.route('/api/centres', centreRoutes);
app.route('/api/communication', communicationRoutes);
app.route('/api/programmes', programmeRoutes);
app.route('/api/accounting', accountingRoutes);
app.route('/api/media', mediaRoutes);
app.route('/api/documents', documentRoutes);
app.route('/api/users', userRoutes);
app.route('/api/donations', createDonationRoutes());
app.route('/api/dashboard', dashboardRoutes);
app.route('/api/redirects', redirectRoutes);
app.route('/api/analytics', analyticsRoutes);
app.route('/api/public/analytics', publicAnalyticsRoutes);
app.route('/api/preview', previewAdminRoutes);
app.route('/preview', publicPreviewRoutes);
app.route('/api/content', contentRoutes);
app.route('/api/public/content', contentPublicRoutes);
app.route('/api/forms', formAdminRoutes);
app.route('/s', publicFormRoutes(loadPublicForm));

app.post('/api/webhooks/payments/razorpay', (c) =>
  handleProviderWebhook(c.req.raw, c.env as Env, razorpayProvider(c.env as Env)),
);

app.post('/api/webhooks/payments/cashfree', (c) =>
  handleProviderWebhook(c.req.raw, c.env as Env, cashfreeProvider(c.env as Env)),
);

// Public website: templates, forms, verification, media, sitemap.
app.route('/', sitePages);

// Everything else (admin single-page app and static files) is served from the assets binding.
// Redirected addresses. Only extensionless GET paths outside the site and API are checked, so asset requests
// never pay for the lookup and a redirect can never hide a real page.
app.all('*', async (c) => {
  if (c.req.method === 'GET') {
    const path = new URL(c.req.url).pathname;
    if (!/\.[a-z0-9]+$/i.test(path) && !RESERVED_PATH.test(path)) {
      const hit = await findRedirect(c.env.DB, path);
      if (hit) return c.redirect(hit.to, hit.status);
    }
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

// The Hono app is the default export (tests call app.request). The cron handler is attached to the same object.
export default Object.assign(app, {
  scheduled: async (_event: ScheduledController, env: Env, ctx: ExecutionContext) => {
    // Each job runs on its own. One failing job is reported and does not stop the others.
    const jobs = {
      'scheduled publishing': () => publishScheduledPages(env),
      'campaign sending': () => processCampaigns(env),
      'event outbox': () => dispatchOutbox(env.DB, HANDLERS, undefined, undefined, env),
      'content view flush': () => flushContentViews(env),
    } as const;
    ctx.waitUntil(
      Promise.allSettled(Object.entries(jobs).map(([name, run]) => run().catch((err) => alert(env, `${name} failed`, err)))),
    );
  },
});
