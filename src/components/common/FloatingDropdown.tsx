import { useId, useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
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
  const scopeId = useId();

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const owner = anchor.closest<HTMLElement>('[role="dialog"]');
    if (owner) {
      if (!owner.id) owner.id = `dropdown-modal-${scopeId}`;
      if (menuRef.current) menuRef.current.dataset.dialogOwner = owner.id;
    }
    const updatePosition = () => {
      // Scale menu dimensions with the UI; measured anchor coordinates remain viewport pixels.
      const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      const gap = 4 * scale;
      const margin = 8 * scale;
      const menuMaxHeight = maxHeight * scale;
      const rect = anchor.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;

      // Check if inside a dialog / modal container
      const dialog = anchor.closest('[role="dialog"]') as HTMLElement | null;
      let topLimit = margin;
      let bottomLimit = viewportHeight - margin;

      if (dialog) {
        const dialogRect = dialog.getBoundingClientRect();
        const heading = dialog.querySelector('.dialog-heading') as HTMLElement | null;
        const headingRect = heading ? heading.getBoundingClientRect() : null;
        // Look for modal footer or pinned bottom actions
        const footer = dialog.querySelector('.payment-balance-strip, .dialog-actions, footer, .modal-footer, [data-modal-footer]') as HTMLElement | null;
        const footerRect = footer ? footer.getBoundingClientRect() : null;

        topLimit = Math.max(margin, headingRect ? headingRect.bottom + gap : dialogRect.top + margin);
        // The dropdown MUST NOT overlap the footer buttons (e.g. "Zrušit", "Potvrdit")
        if (footerRect && footerRect.top > rect.bottom) {
          bottomLimit = Math.min(bottomLimit, footerRect.top - gap);
        } else {
          bottomLimit = Math.min(bottomLimit, dialogRect.bottom - margin);
        }
      }

      const spaceBelow = Math.max(0, bottomLimit - rect.bottom - gap);
      const spaceAbove = Math.max(0, rect.top - topLimit - gap);

      // Prefer opening above if space below is too small (e.g. less than 170px or less than maxHeight) and above has more space
      const openAbove = spaceBelow < Math.min(menuMaxHeight, 170 * scale) && spaceAbove > spaceBelow;

      // Constrain maxHeight so dropdown never overflows the detected bounds
      const availableSpace = openAbove ? spaceAbove : spaceBelow;
      const effectiveMaxHeight = Math.max(70 * scale, Math.min(menuMaxHeight, availableSpace));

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
        maxHeight: effectiveMaxHeight,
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
    <div ref={menuRef} inert={position.visibility !== 'visible'} data-floating-dropdown onKeyDown={event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const options = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]'));
      if (!options.length) return;
      event.preventDefault();
      const index = options.indexOf(document.activeElement as HTMLElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      options[next].focus();
    }} className={`popover-enter fixed z-[80] overflow-y-auto overscroll-contain rounded-control border border-rule-strong bg-surface p-1 text-xs shadow-popover ${className}`} style={position}>
      {children}
    </div>,
    document.body,
  );
}
