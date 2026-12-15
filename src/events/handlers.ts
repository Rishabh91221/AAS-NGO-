// Event handlers. Payloads contain identifiers only; handlers fetch the minimum data needed.
// The outbox retries transient provider failures and marks exhausted events as failed.
import type { EventHandler } from './outbox';
import { sendMail } from '../email/send';
import { isValidEmail } from '../lib/validate';
import type { Env } from '../types';

const notifyOperations: EventHandler = async (payload, env) => {
  if (!env?.OPS_NOTIFICATION_EMAIL) throw new Error('ops_notification_email_not_configured');
  if (!isValidEmail(env.OPS_NOTIFICATION_EMAIL)) throw new Error('ops_notification_email_invalid');
  const eventType = typeof payload.eventType === 'string' ? payload.eventType : '';
  const recordId = typeof payload.recordId === 'string' ? payload.recordId : '';
  if (!recordId) throw new Error('invalid_notification_event');

  let subject = 'AAS: new item requires attention';
  let details = 'A new item has been received.';
  if (eventType === 'form.submitted') {
    const formId = typeof payload.formId === 'string' ? payload.formId : '';
    if (!formId) throw new Error('invalid_form_submitted_event');
    const form = await env.DB.prepare('SELECT key, title FROM form_definitions WHERE id = ?').bind(formId)
      .first<{ key: string; title: string }>();
    if (!form) throw new Error('form_not_found_for_notification');
    subject = `AAS: new form submission — ${form.title.replace(/[\r\n]/g, ' ').slice(0, 100)}`;
    details = `Form: ${form.title}\nForm key: ${form.key}`;
  } else if (eventType === 'member.applied') {
    subject = 'AAS: new membership application';
    details = 'A new membership application has been received.';
  } else if (eventType === 'volunteer.applied') {
    subject = 'AAS: new volunteer application';
    details = 'A new volunteer application has been received.';
  } else if (eventType === 'contact.received') {
    subject = 'AAS: new contact message';
    details = 'A new contact message has been received.';
  } else {
    throw new Error('unknown_notification_event');
  }

  const result = await sendMail(env, {
    to: env.OPS_NOTIFICATION_EMAIL,
    subject,
    text: [
      details,
      `Record reference: ${recordId}`,
      '',
      'Open the AAS administration panel to review it. Visitor-submitted answers and contact details are intentionally not included in this notification.',
    ].join('\n'),
  });
  if (!result.sent) throw new Error(result.reason === 'provider_error' ? 'email provider error' : 'email provider not configured');
};

/**
 * A page sent for review tells every active administrator except the person who sent it.
 * The message carries the page identifier only, never the page title or body.
 */
const notifyReviewers: EventHandler = async (payload, env) => {
  if (!env) throw new Error('review_notification_env_missing');
  const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
  const submittedBy = typeof payload.submittedBy === 'string' ? payload.submittedBy : '';
  if (!pageId) throw new Error('invalid_notification_event');

  const rows = await env.DB
    .prepare(
      `SELECT DISTINCT u.email AS email FROM users u
         JOIN user_roles r ON r.user_id = u.id
        WHERE r.role = 'admin' AND u.status = 'active' AND u.id <> ?`,
    )
    .bind(submittedBy)
    .all<{ email: string }>();

  for (const row of rows.results ?? []) {
    if (!isValidEmail(row.email)) continue;
    const result = await sendMail(env, {
      to: row.email,
      subject: 'AAS: a page is waiting for review',
      text: [
        'A page has been sent for review.',
        `Record reference: ${pageId}`,
        '',
        'Open the AAS administration panel to review it.',
      ].join('\n'),
    });
    if (!result.sent && result.reason === 'provider_error') throw new Error('email provider error');
  }
};

export const HANDLERS: Record<string, EventHandler> = {
  'form.submitted': notifyOperations,
  'member.applied': notifyOperations,
  'volunteer.applied': notifyOperations,
  'contact.received': notifyOperations,
  'content.submitted': notifyReviewers,
};

/** Handlers bound to one environment, so callers can dispatch without passing env each time. */
export function handlersFor(env: Env): Record<string, EventHandler> {
  return Object.fromEntries(
    Object.entries(HANDLERS).map(([type, handler]) => [type, (payload: Record<string, unknown>) => handler(payload, env)]),
  );
}
