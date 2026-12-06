import { createPortal } from 'react-dom';

export function TopProgressBar({ label = 'Načítání dat…' }: { label?: string }) {
  return createPortal(
    <div role="status" aria-label={label} className="print:hidden no-print fixed top-0 left-0 w-full h-[2px] z-[100] pointer-events-none">
      <div className="h-full w-full bg-primary shadow-card animate-[indeterminate_1.5s_infinite_linear] motion-reduce:animate-none origin-left" />
    </div>,
    document.body,
  );
}
