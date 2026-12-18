import type { ReactNode } from 'react';

/**
 * Label, hint and error around a form control. The caller supplies the control
 * and wires it up: give it `id={id}`, `aria-describedby` pointing at the hint and
 * error ids (`${id}-hint`, `${id}-error`), and `aria-invalid` when there is an error.
 */
export interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}

export function Field({ id, label, hint, error, children }: FieldProps) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <span id={`${id}-hint`} className="field__hint">
          {hint}
        </span>
      )}
      {children}
      {error && (
        <span id={`${id}-error`} className="field__error">
          {error}
        </span>
      )}
    </div>
  );
}
