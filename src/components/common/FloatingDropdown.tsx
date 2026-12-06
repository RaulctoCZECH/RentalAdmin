import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

interface FloatingDropdownProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLDivElement | null>;
  children: () => ReactNode;
  className?: string;
  maxHeight?: number;
}

export interface FloatingDropdownRect {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

export function computeFloatingDropdownBounds(params: {
  rect: FloatingDropdownRect;
  viewportWidth: number;
  viewportHeight: number;
  scale: number;
  maxHeight: number;
  dialogRect?: { top: number; bottom: number } | null;
  headingRect?: { bottom: number } | null;
  footerRect?: { top: number } | null;
}) {
  const gap = 4 * params.scale;
  const margin = 8 * params.scale;
  const menuMaxHeight = params.maxHeight * params.scale;
  let topLimit = margin;
  let bottomLimit = params.viewportHeight - margin;

  if (params.dialogRect) {
    topLimit = Math.max(margin, params.headingRect ? params.headingRect.bottom + gap : params.dialogRect.top + margin);
    if (params.footerRect) {
      bottomLimit = Math.min(bottomLimit, params.footerRect.top - gap);
    } else {
      bottomLimit = Math.min(bottomLimit, params.dialogRect.bottom - margin);
    }
  }

  const spaceBelow = Math.max(0, bottomLimit - params.rect.bottom - gap);
  const spaceAbove = Math.max(0, params.rect.top - topLimit - gap);
  const openAbove = spaceBelow < Math.min(menuMaxHeight, 170 * params.scale) && spaceAbove > spaceBelow;
  const availableSpace = openAbove ? spaceAbove : spaceBelow;
  const effectiveMaxHeight = Math.max(0, Math.min(menuMaxHeight, availableSpace));
  const width = Math.min(params.rect.width, params.viewportWidth - margin * 2);

  return {
    left: Math.max(margin, Math.min(params.rect.left, params.viewportWidth - width - margin)),
    width,
    top: openAbove ? undefined : params.rect.bottom + gap,
    bottom: openAbove ? params.viewportHeight - params.rect.top + gap : undefined,
    maxHeight: effectiveMaxHeight,
  };
}

/** A viewport-positioned menu that escapes the modal's scrolling/clipping container. */
export function FloatingDropdown({ open, anchorRef, menuRef, children, className = '', maxHeight = 224 }: FloatingDropdownProps) {
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });
  const scopeId = useId();
  const [present, setPresent] = useState(open);
  const visible = open || present;
  const previousContent = useRef(children);
  useLayoutEffect(() => { if (open) previousContent.current = children; }, [open, children]);

  useLayoutEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    const menu = menuRef.current;
    if (!menu || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPresent(false);
      return;
    }
    const direction = menu.style.bottom ? 3 : -3;
    const animation = menu.animate([
      { opacity: getComputedStyle(menu).opacity, transform: getComputedStyle(menu).transform },
      { opacity: 0, transform: `translateY(${direction}px)` },
    ], { duration: 100, easing: 'ease-in', fill: 'forwards' });
    void animation.finished.then(() => setPresent(false), () => {});
    return () => animation.cancel();
  }, [menuRef, open]);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!visible || !anchor) return;
    const owner = anchor.closest<HTMLElement>('[role="dialog"]');
    if (owner) {
      if (!owner.id) owner.id = `dropdown-modal-${scopeId}`;
      if (menuRef.current) menuRef.current.dataset.dialogOwner = owner.id;
    }
    const updatePosition = () => {
      // Scale menu dimensions with the UI; measured anchor coordinates remain viewport pixels.
      const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      const rect = anchor.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;

      const dialog = anchor.closest('[role="dialog"]') as HTMLElement | null;
      const dialogRect = dialog ? dialog.getBoundingClientRect() : null;
      const heading = dialog?.querySelector('.dialog-heading') as HTMLElement | null;
      const footer = dialog?.querySelector('.payment-balance-strip, .dialog-actions, footer, .modal-footer, [data-modal-footer]') as HTMLElement | null;

      const bounds = computeFloatingDropdownBounds({
        rect,
        viewportWidth,
        viewportHeight,
        scale,
        maxHeight,
        dialogRect,
        headingRect: heading ? heading.getBoundingClientRect() : null,
        footerRect: footer ? footer.getBoundingClientRect() : null,
      });

      // Hide a menu if its anchor has scrolled out of the modal body.
      let visible = rect.bottom > 0 && rect.top < viewportHeight;
      for (let parent = anchor.parentElement; parent && visible; parent = parent.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(parent).overflowY)) {
          const parentBounds = parent.getBoundingClientRect();
          visible = rect.bottom > parentBounds.top && rect.top < parentBounds.bottom;
        }
      }

      setPosition({
        ...bounds,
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
  }, [anchorRef, maxHeight, menuRef, scopeId, visible]);

  if (!visible) return null;

  return createPortal(
    <div ref={menuRef} inert={!open || position.visibility !== 'visible'} aria-hidden={!open || undefined} data-floating-dropdown onKeyDown={event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const options = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]'));
      if (!options.length) return;
      event.preventDefault();
      const index = options.indexOf(document.activeElement as HTMLElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      options[next].focus();
    }} className={`${position.bottom === undefined ? 'popover-enter' : 'popover-enter-above'} fixed z-[80] overflow-y-auto overscroll-contain rounded-control border border-rule-strong bg-surface p-1 text-xs shadow-popover ${className}`} style={position}>
      {(open ? children : previousContent.current)()}
    </div>,
    document.body,
  );
}
