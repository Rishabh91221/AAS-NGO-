import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode, ComponentType } from 'react';
import { Spinner } from './Spinner';

/**
 * Button with the AAS states built in. `loading` disables the button, marks it
 * aria-busy and shows a spinner, while keeping the label visible.
 * Variants: primary (filled), secondary (outline), ghost, danger.
 * Optional Lucide icon (or any component with size/className props).
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

type IconProps = { size?: number | string; className?: string; 'aria-hidden'?: boolean };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  block?: boolean;
  icon?: LucideIcon;
  children?: ReactNode;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'btn--primary',
  secondary: '',
  ghost: 'btn--ghost',
  danger: 'btn--danger',
};

const ICON_SIZE: Record<ButtonSize, number> = { sm: 14, md: 16, lg: 18 };

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  block = false,
  icon: Icon,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const classes = [
    'btn',
    VARIANT_CLASS[variant],
    size === 'md' ? '' : `btn--${size}`,
    block ? 'btn--block' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Spinner decorative />}
      {!loading && Icon && <Icon size={ICON_SIZE[size]} className="btn__icon" aria-hidden />}
      {children}
    </button>
  );
}
