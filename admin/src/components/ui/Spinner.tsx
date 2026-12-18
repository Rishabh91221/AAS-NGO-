/**
 * Loading indicator. Announces its label to screen readers unless decorative,
 * in which case it is hidden (use decorative inside a button that already says it is busy).
 */
export interface SpinnerProps {
  label?: string;
  decorative?: boolean;
}

export function Spinner({ label = 'Loading', decorative = false }: SpinnerProps) {
  if (decorative) return <span className="spinner" aria-hidden="true" />;
  return (
    <span className="spinner" role="status">
      <span className="sr-only">{label}</span>
    </span>
  );
}
