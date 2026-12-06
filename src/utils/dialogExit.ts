export async function playDialogExit(dialog: HTMLElement | null, keepBackdrop = false) {
  if (!dialog?.isConnected || !dialog.matches('[role="dialog"], [role="alertdialog"]') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const overlay = dialog.parentElement;
  const drawer = dialog.classList.contains('workspace-drawer');
  const duration = 140;
  const animations = [
    dialog.animate([
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: drawer ? 'translateX(1rem)' : 'translateY(4px) scale(0.99)' },
    ], { duration, easing: 'ease-in', fill: 'forwards' }),
  ];
  if (!keepBackdrop && overlay && getComputedStyle(overlay).position === 'fixed') {
    animations.push(overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: 'ease-in', fill: 'forwards' }));
  }
  await Promise.allSettled(animations.map(animation => animation.finished));
}
