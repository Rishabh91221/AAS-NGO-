// Replaces the browser's prompt, confirm and alert dialogs. Those are not announced reliably by screen readers
// and cannot be styled, so the admin asks through one accessible dialog host (see DialogHost).
export interface TextRequest {
  kind: 'text';
  title: string;
  label?: string;
  description?: string;
  defaultValue?: string;
  inputType?: 'text' | 'password' | 'email' | 'date' | 'datetime-local' | 'number';
  inputMode?: 'text' | 'numeric' | 'email';
  autoComplete?: string;
  multiline?: boolean;
  required?: boolean;
  submitLabel?: string;
}
export interface ConfirmRequest {
  kind: 'confirm';
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
}
export interface NoticeRequest {
  kind: 'notice';
  title: string;
  description: string;
}
export type DialogRequest = (TextRequest | ConfirmRequest | NoticeRequest) & { resolve: (value: unknown) => void };

type Handler = (request: DialogRequest) => void;
let handler: Handler | null = null;

/** Called by DialogHost on mount. Returns a function that removes the handler. */
export function registerDialogHandler(next: Handler): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

function ask<T>(request: TextRequest | ConfirmRequest | NoticeRequest): Promise<T> {
  return new Promise<T>((resolve) => {
    // Without a mounted host nothing can be asked; treat that as a cancel rather than hanging.
    if (!handler) return resolve((request.kind === 'text' ? null : false) as T);
    handler({ ...request, resolve: resolve as (value: unknown) => void });
  });
}

/** Resolves to the entered text, or null when the person cancels. */
export const askText = (request: TextRequest) => ask<string | null>(request);
/** Resolves to true when the person confirms. */
export const askConfirm = (request: ConfirmRequest) => ask<boolean>(request);
/** Shows a message and resolves when it is dismissed. */
export const notify = (title: string, description: string) => ask<void>({ kind: 'notice', title, description });

/** Yes or no question. Resolves to true when the person confirms. */
export const confirmDialog = (message: string, options: { confirmLabel?: string; destructive?: boolean } = {}) =>
  askConfirm({ kind: 'confirm', title: 'Please confirm', description: message, confirmLabel: options.confirmLabel ?? 'Continue', destructive: options.destructive });

/** One line of text. Resolves to the text, or null when cancelled. */
export const promptDialog = (message: string, defaultValue?: string) =>
  askText({ kind: 'text', title: message, defaultValue, submitLabel: 'Continue' } as TextRequest);

/** A message the person must acknowledge. */
export const alertDialog = (message: string) => notify('Message', message);

/** The authenticator code needed for a sensitive action. Resolves to the code, or null when cancelled. */
export const stepUpCodeDialog = () =>
  askText({
    kind: 'text',
    title: 'Confirm with your authenticator',
    description: 'Enter the current 6-digit code from your authenticator app. You will not be asked again for five minutes.',
    label: '6-digit code',
    inputMode: 'numeric',
    autoComplete: 'one-time-code',
    required: true,
    submitLabel: 'Confirm',
  } as TextRequest);
