import { stepUpCodeDialog } from './dialogs';
// Client for the Worker API. The CSRF token is kept in memory only, never in storage.
let csrfToken = '';

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  roles: string[];
}

export class ApiError extends Error {
  constructor(public code: string, public status: number, public details?: unknown) {
    super(code);
  }
}

async function request<T>(path: string, init: RequestInit = {}, isJson = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (isJson && init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (csrfToken && init.method && init.method !== 'GET') headers.set('X-CSRF-Token', csrfToken);

  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(data.error ?? `http_${res.status}`, res.status, data);
  }
  return (await res.json()) as T;
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  get: <T,>(path: string) => request<T>(path),
  post: <T,>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body === undefined ? undefined : json(body) }),
  put: <T,>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: json(body) }),
  delete: <T,>(path: string) => request<T>(path, { method: 'DELETE' }),
  upload: <T,>(path: string, form: FormData) =>
    request<T>(path, { method: 'POST', body: form }, false),
};

/** POST that returns HTML text (used for the live studio preview). Same CSRF and error handling. */
export async function postHtml(path: string, body: unknown, signal?: AbortSignal): Promise<string> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (csrfToken) headers.set('X-CSRF-Token', csrfToken);
  const res = await fetch(path, { method: 'POST', headers, body: json(body), credentials: 'same-origin', signal });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(data.error ?? `http_${res.status}`, res.status, data);
  }
  return res.text();
}

export async function me(): Promise<CurrentUser | null> {
  try {
    const data = await api.get<{ user: CurrentUser; csrfToken: string }>('/api/auth/me');
    csrfToken = data.csrfToken;
    return data.user;
  } catch {
    return null;
  }
}

export async function authConfig(): Promise<{ turnstileSiteKey: string | null }> {
  return api.get('/api/auth/config');
}

export type LoginStep =
  | { kind: 'signed_in'; user: CurrentUser }
  | { kind: 'mfa'; challengeToken: string }
  | { kind: 'enroll'; challengeToken: string };

/** Password step. Returns what the user must do next. */
export async function login(email: string, password: string, turnstileToken: string): Promise<LoginStep> {
  const data = await api.post<{
    user?: CurrentUser;
    csrfToken?: string;
    mfaRequired?: boolean;
    mfaEnrollmentRequired?: boolean;
    challengeToken?: string;
  }>('/api/auth/login', { email, password, turnstileToken });
  if (data.mfaRequired && data.challengeToken) return { kind: 'mfa', challengeToken: data.challengeToken };
  if (data.mfaEnrollmentRequired && data.challengeToken) return { kind: 'enroll', challengeToken: data.challengeToken };
  if (data.user && data.csrfToken) {
    csrfToken = data.csrfToken;
    return { kind: 'signed_in', user: data.user };
  }
  throw new ApiError('unexpected_response', 500);
}

export async function verifyCode(challengeToken: string, code: string): Promise<CurrentUser> {
  const data = await api.post<{ user: CurrentUser; csrfToken: string }>('/api/auth/mfa/verify', { challengeToken, code });
  csrfToken = data.csrfToken;
  return data.user;
}

export function startEnrolment(challengeToken: string) {
  return api.post<{ secret: string; otpauthUri: string }>('/api/auth/mfa/enroll', { challengeToken });
}

export async function confirmEnrolment(challengeToken: string, code: string): Promise<{ user: CurrentUser; recoveryCodes: string[] }> {
  const data = await api.post<{ user: CurrentUser; csrfToken: string; recoveryCodes: string[] }>('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  csrfToken = data.csrfToken;
  return { user: data.user, recoveryCodes: data.recoveryCodes };
}

export async function logout(): Promise<void> {
  await api.post('/api/auth/logout');
  csrfToken = '';
}

/**
 * Runs a sensitive action. If the server asks for a fresh authenticator code, asks once,
 * opens the step-up window, and retries the action.
 */
/**
 * Download a file from an authenticated GET endpoint (for example a CSV export).
 * Uses fetch so the CSRF header and step-up checks apply. A plain link cannot send them.
 */
export async function downloadFile(path: string): Promise<void> {
  const headers = new Headers();
  if (csrfToken) headers.set('X-CSRF-Token', csrfToken);
  const res = await fetch(path, { method: 'GET', headers, credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(data.error ?? `http_${res.status}`, res.status, data);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? 'export.csv';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function withStepUp<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== 'step_up_required') throw err;
    const code = await stepUpCodeDialog();
    if (!code || !code.trim()) throw err;
    await api.post('/api/auth/step-up', { code: code.trim() });
    return action();
  }
}

const MESSAGES: Record<string, string> = {
  forbidden: 'Your role does not allow this.',
  csrf_failed: 'Your session needs refreshing. Sign out and sign in again.',
  self_approval_not_allowed: 'You cannot approve something you submitted. Ask a colleague.',
  unverified_content: 'This page still contains "[Verify before publishing]" text. Replace it with verified wording before publishing or scheduling.',
  needs_review: 'This must be sent for approval first, or it has already been decided.',
  not_found: 'That item no longer exists.',
  template_not_approved: 'Only an approved template can be sent. Send it for approval first.',
  step_up_required_approval: 'Confirm with your authenticator code to approve.',
  not_in_review: 'This page is not waiting for review.',
  cannot_submit: 'Only a draft with content can be sent for review.',
  note_required: 'Write a short note explaining what to change.',
  invalid_publish_time: 'Choose a time at least a minute from now, within the next year.',
  not_applicable: 'This action is not available now.',
  not_approved: 'Only approved expenses can be paid.',
  unbalanced: 'The entry does not balance.',
  slug_taken: 'That slug is already in use.',
  slug_taken_for_language: 'That slug is already used in this language.',
  rate_limited: 'Too many attempts. Wait a few minutes.',
  edit_conflict: 'Another editor saved a newer version. Your unsaved edits are still in this tab; copy them before reloading the latest draft.',
  invalid_code: 'That code did not work. Check your authenticator app and try again.',
  mfa_required: 'Set up two-factor sign-in on your account before doing this.',
  step_up_required: 'Confirm with your authenticator code to continue.',
  last_admin: 'At least one active administrator must remain.',
  cannot_change_own_roles: 'You cannot change your own roles. Ask another administrator.',
  cannot_change_own_status: 'You cannot suspend or reactivate your own account.',
  second_admin_required: 'Another administrator must reset your two-factor sign-in.',
  use_change_password: 'Use “Change password” to set your own password.',
  email_taken: 'An account with that email already exists.',
  invalid_roles: 'Choose at least one valid role: admin, editor, finance or viewer.',
  invalid_email: 'Enter a valid email address.',
  invalid_name: 'Enter a valid name.',
  weak_password: 'The new password must be at least 14 characters.',
  wrong_password: 'The current password is not correct.',
  owner_not_approved: 'Approve the record before its files can be made public.',
  owner_not_draft: 'Files can only be removed while the record is a draft.',
  storage_not_configured: 'File storage is not set up yet. Ask your administrator.',
  report_not_approved: 'Approve the report before creating its PDF.',
  pdf_contains_active_content: 'This PDF contains scripts or launch actions and was refused. Export it again as a plain PDF.',
  unsupported_file_type: 'Upload a PDF file.',
  invalid_media: 'That photo is not available. Choose a photo from the photo library.',
  invalid_image: 'Choose a photo and give it a description for screen readers.',
  email_not_configured: 'Email sending is not configured. Ask an administrator to verify the sender domain and configure the email service.',
  email_provider_error: 'The email provider did not accept the message. The reply was not marked as sent; try again later.',
  not_yours_or_not_open: 'Claim this message before recording or sending a reply.',
  not_ready_to_start: 'This campaign is not approved, or it has already started.',
  not_running: 'This campaign is not running.',
  recipient_suppressed: 'This address has asked not to receive email, so it was not sent.',
  no_valid_recipients: 'None of the addresses are valid. Check the recipient list.',
  too_many_recipients: 'A campaign can have at most 2,000 recipients. Split the list.',
  malware_detected: 'This file was flagged as malware and has not been stored. Do not open it. Tell your administrator.',
  media_consent_revoked: 'Publishing consent for this photo was withdrawn. Choose another image.',
  invalid_image_dimensions: 'The image is malformed or its dimensions exceed the upload limit.',
  scanner_unavailable: 'The file could not be checked for viruses, so it was not stored. Try again later or ask your administrator.',
  not_scanned: 'This file has not passed the virus check, so it cannot be shared.',
  invalid_basis: 'Choose the basis for sending: service message or consent.',
};

/** Turns an API error into a sentence for the user. Never shows internal details. */
export function messageFor(err: unknown): string {
  if (err instanceof ApiError) {
    const known = MESSAGES[err.code];
    if (known) return known;
    // Any validation code (invalid_period, invalid_source_note, ...) is a problem with the form.
    if (err.code.startsWith('invalid_')) return 'One of the values is not valid. Check the form and try again.';
  }
  return 'Something went wrong. Please try again.';
}
