import { useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

interface FloatingDropdownProps {
  anchorRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  className?: string;
  maxHeight?: number;
}

/** A viewport-positioned menu that escapes the modal's scrolling/clipping container. */
export function FloatingDropdown({ anchorRef, menuRef, children, className = '', maxHeight = 224 }: FloatingDropdownProps) {
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const gap = 4;
    const margin = 8;
    const updatePosition = () => {
      const rect = anchor.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;
      const below = Math.max(0, viewportHeight - rect.bottom - gap - margin);
      const above = Math.max(0, rect.top - gap - margin);
      const openAbove = below < maxHeight && above > below;
      const width = Math.min(rect.width, viewportWidth - margin * 2);
      // Hide a menu if its anchor has scrolled out of the modal body.
      let visible = rect.bottom > 0 && rect.top < viewportHeight;
      for (let parent = anchor.parentElement; parent && visible; parent = parent.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(parent).overflowY)) {
          const bounds = parent.getBoundingClientRect();
          visible = rect.bottom > bounds.top && rect.top < bounds.bottom;
        }
      }
      setPosition({
        left: Math.max(margin, Math.min(rect.left, viewportWidth - width - margin)),
        width,
        top: openAbove ? undefined : rect.bottom + gap,
        bottom: openAbove ? viewportHeight - rect.top + gap : undefined,
        maxHeight: Math.min(maxHeight, openAbove ? above : below),
        visibility: visible ? 'visible' : 'hidden',
      });
    };
    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(anchor);
    window.addEventListener('resize', updatePosition);
    document.addEventListener('scroll', updatePosition, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorRef, maxHeight]);

  return createPortal(
    <div ref={menuRef} data-floating-dropdown className={`fixed z-[80] overflow-y-auto overscroll-contain text-xs ${className}`} style={position}>
      {children}
    </div>,
    document.body,
  );
}
