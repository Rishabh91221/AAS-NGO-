export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Short-lived state: rate-limit counters and login challenges. */
  KV: KVNamespace;
  /** Strongly consistent, free-tier rate limiter used for public and authentication endpoints. */
  RATE_LIMITER?: DurableObjectNamespace;
  /** Public media (published photos). Served through the Worker only when consent is recorded. */
  MEDIA: R2Bucket;
  /** Private storage for issued PDFs. Never served directly; signed or streamed by the Worker. */
  DOCUMENTS: R2Bucket;

  ENVIRONMENT: string;
  PUBLIC_BASE_URL: string;
  ALERT_WEBHOOK_URL?: string;
  /** Optional inbox for operational notifications; no visitor-submitted field values are emailed. */
  OPS_NOTIFICATION_EMAIL?: string;
  ORG_NAME: string;
  ORG_REG_NUMBER: string;
  /** Approval number under section 80G. Certificates are refused while this is empty or a placeholder. */
  ORG_80G_NUMBER?: string;
  TURNSTILE_SITE_KEY: string;
  TURNSTILE_BYPASS?: string;
  RAZORPAY_KEY_ID: string;
  /** Which gateway takes donations: 'razorpay' (default) or 'cashfree'. */
  PAYMENT_PROVIDER?: string;
  CASHFREE_ENV?: string;

  // Secrets (wrangler secret put)
  TURNSTILE_SECRET_KEY?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  CASHFREE_CLIENT_ID?: string;
  RESEND_API_KEY?: string;
  /** Sender address, e.g. "AAS <receipts@your-domain.org>". Must be a verified domain. */
  MAIL_FROM?: string;
  CASHFREE_CLIENT_SECRET?: string;
  MFA_ENCRYPTION_KEY?: string;
  /** Organisation-controlled ClamAV scanner; uploads fail closed if either value is missing. */
  SCANNER_URL?: string;
  SCANNER_TOKEN?: string;
}

export type Role = 'admin' | 'editor' | 'finance' | 'viewer';

export type Permission =
  | 'cms.read'
  | 'cms.write'
  | 'cms.publish'
  | 'programmes.read'
  | 'programmes.write'
  | 'members.decide'
  | 'media.manage'
  | 'donations.read'
  | 'accounting.read'
  | 'accounting.write'
  | 'expenses.approve'
  | 'users.manage'
  | 'centres.read'
  | 'centres.write'
  | 'centres.approve'
  | 'comms.write'
  | 'comms.approve'
  | 'comms.send'
  | 'documents.submit'
  | 'documents.approve';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  roles: Role[];
}

export interface AppVariables {
  user: SessionUser;
  csrfToken: string;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };
