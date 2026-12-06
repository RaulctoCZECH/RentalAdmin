import { useRef, useState, type ReactNode } from 'react';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

export function RecordActionsMenu({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => { if (ref.current) ref.current.open = false; };

  useOnClickOutside(ref, close, open);
  useOnEscape(() => {
    close();
    ref.current?.querySelector('summary')?.focus({ preventScroll: true });
  }, open);

  return <details ref={ref} className="customer-more-menu" onToggle={event => setOpen(event.currentTarget.open)}>{children}</details>;
}
