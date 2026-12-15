import type { ReactNode, CSSProperties } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

type SortableState = ReturnType<typeof useSortable>;

export interface DragHandle {
  attributes: SortableState['attributes'];
  listeners: SortableState['listeners'];
}

/**
 * One block in the studio, made sortable. The block exposes its drag handle to its children, so only the handle
 * starts a drag. The handle works with a pointer and with the keyboard (press space, then the arrow keys).
 */
export function SortableBlock({
  id,
  className,
  children,
}: {
  id: string;
  className: string;
  children: (handle: DragHandle) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <div ref={setNodeRef} style={style} id={id} className={className}>
      {children({ attributes, listeners })}
    </div>
  );
}
