// One accessible dialog for every question the admin asks: text, confirmation and notices.
// Built on Radix Dialog, which traps focus, closes on Escape, and returns focus to the control that opened it.
// Buttons call finish() directly. Only Escape and a click outside reach onOpenChange, so each request resolves once.
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import * as Dialog from '@radix-ui/react-dialog';
import { motion, useReducedMotion } from 'motion/react';
import { registerDialogHandler, type DialogRequest } from '../dialogs';

type Finish = (value: unknown) => void;
/** A queued question remembers the control that had focus, so focus can return to it when the dialog closes. */
type Queued = DialogRequest & { opener: HTMLElement | null };

/** Subtle entrance for dialog content. Reduced motion users get the content with no movement. */
function MotionBody({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, scale: 0.97, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.18, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function DialogHost() {
  const [queue, setQueue] = useState<Queued[]>([]);
  useEffect(
    () =>
      registerDialogHandler((request) => {
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setQueue((q) => [...q, { ...request, opener }]);
      }),
    [],
  );
  const current = queue[0];

  const finish: Finish = (value) => {
    if (!current) return;
    current.resolve(value);
    setQueue((q) => q.slice(1));
  };

  // Escape or a click outside counts as cancel.
  const cancelValue = (request: DialogRequest) => (request.kind === 'text' ? null : request.kind === 'confirm' ? false : undefined);

  return (
    <Dialog.Root open={!!current} onOpenChange={(open) => { if (!open && current) finish(cancelValue(current)); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        {current && (
          <Dialog.Content
            className="dialog"
            onCloseAutoFocus={(event) => {
              // Radix returns focus only to its own triggers; these dialogs are opened from code.
              event.preventDefault();
              current.opener?.focus();
            }}
          >
            <MotionBody>
            {current.kind === 'text' && <TextBody key={`${current.title}-${queue.length}`} request={current} onDone={finish} />}
            {current.kind === 'confirm' && (
              <>
                <Dialog.Title>{current.title}</Dialog.Title>
                <Dialog.Description>{current.description}</Dialog.Description>
                <div className="dialog-actions">
                  <button type="button" className="ghost" onClick={() => finish(false)}>Cancel</button>
                  <button type="button" className={current.destructive ? 'danger' : undefined} onClick={() => finish(true)} autoFocus>
                    {current.confirmLabel}
                  </button>
                </div>
              </>
            )}
            {current.kind === 'notice' && (
              <>
                <Dialog.Title>{current.title}</Dialog.Title>
                <Dialog.Description>{current.description}</Dialog.Description>
                <div className="dialog-actions">
                  <button type="button" onClick={() => finish(undefined)} autoFocus>OK</button>
                </div>
              </>
            )}
            </MotionBody>
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TextBody({ request, onDone }: { request: Extract<DialogRequest, { kind: 'text' }>; onDone: Finish }) {
  const textForm = useForm<{ value: string }>({ defaultValues: { value: request.defaultValue ?? '' } });
  const { register, handleSubmit, formState: { errors } } = textForm;
  // A mutable ref: the focused field is stored on it when the input mounts.
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null) as MutableRefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  useEffect(() => inputRef.current?.focus(), []);
  const label = request.label ?? request.title;
  const field = register('value', {
    validate: (v) => !request.required || v.trim() !== '' || 'Enter a value to continue.',
  });

  const submit = handleSubmit(({ value }) => {
    onDone(value.trim());
  });

  return (
    <form onSubmit={submit} noValidate>
      <Dialog.Title>{request.title}</Dialog.Title>
      <Dialog.Description className={request.description ? undefined : 'sr-only'}>{request.description ?? label}</Dialog.Description>
      <label className="dialog-field">
        {label}
        {errors.value && <span className="field-error" role="alert">{errors.value.message}</span>}
        {request.multiline ? (
          <textarea rows={4} {...field} ref={(el) => { field.ref(el); inputRef.current = el; }} required={request.required} />
        ) : (
          <input
            {...field}
            ref={(el) => { field.ref(el); inputRef.current = el; }}
            type={request.inputType ?? 'text'}
            inputMode={request.inputMode}
            autoComplete={request.autoComplete ?? 'off'}
            required={request.required}
          />
        )}
      </label>
      <div className="dialog-actions">
        <button type="button" className="ghost" onClick={() => onDone(null)}>Cancel</button>
        <button type="submit">{request.submitLabel ?? 'Continue'}</button>
      </div>
    </form>
  );
}
