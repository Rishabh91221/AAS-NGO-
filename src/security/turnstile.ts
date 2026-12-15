import type { Env } from '../types';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface TurnstileResult {
  ok: boolean;
  reason?: string;
}

/**
 * Verifies a Turnstile token with Cloudflare's siteverify API.
 * Fails closed: in production a missing secret or a network error is a rejection.
 * Local bypass is only possible when ENVIRONMENT is 'development' and
 * TURNSTILE_BYPASS is set, so a deployed site can never skip the check.
 */
export async function verifyTurnstile(
  env: Env,
  token: string | null | undefined,
  remoteIp: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<TurnstileResult> {
  if (env.ENVIRONMENT === 'development' && env.TURNSTILE_BYPASS === 'true') {
    return { ok: true, reason: 'bypass' };
  }
  if (!env.TURNSTILE_SECRET_KEY) return { ok: false, reason: 'not_configured' };
  if (!token || token.length > 2048) return { ok: false, reason: 'missing_token' };

  const form = new FormData();
  form.set('secret', env.TURNSTILE_SECRET_KEY);
  form.set('response', token);
  if (remoteIp) form.set('remoteip', remoteIp);

  try {
    const res = await fetchImpl(VERIFY_URL, { method: 'POST', body: form });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true ? { ok: true } : { ok: false, reason: 'rejected' };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}
