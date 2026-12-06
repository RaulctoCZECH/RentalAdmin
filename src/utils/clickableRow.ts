import type { KeyboardEvent } from 'react';

export function clickableRow(activate?: () => void) {
  if (!activate) return {};
  return {
    tabIndex: 0,
    onClick: activate,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      if (!event.repeat) activate();
    },
  };
}
