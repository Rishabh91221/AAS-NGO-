// One status look for the whole admin: a Lucide icon plus text, so state is never shown by colour alone.
import { Archive, CheckCircle2, Clock, FileText } from 'lucide-react';

type Tone = 'success' | 'pending' | 'muted' | 'neutral';

const TONE_FOR: Record<string, Tone> = {
  active: 'success',
  approved: 'success',
  published: 'success',
  open: 'success',
  handled: 'success',
  pending: 'pending',
  submitted: 'pending',
  in_review: 'pending',
  scheduled: 'pending',
  inactive: 'muted',
  closed: 'muted',
  archived: 'muted',
  draft: 'neutral',
  new: 'neutral',
};

const ICON_FOR: Record<Tone, typeof CheckCircle2> = {
  success: CheckCircle2,
  pending: Clock,
  muted: Archive,
  neutral: FileText,
};

/** status: the stored state key (for example 'active' or 'in_review'). label: the text to show. */
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = TONE_FOR[status] ?? 'neutral';
  const Icon = ICON_FOR[tone];
  return (
    <span className={`status status-${status}`}>
      <Icon size={14} aria-hidden /> {label ?? status}
    </span>
  );
}
