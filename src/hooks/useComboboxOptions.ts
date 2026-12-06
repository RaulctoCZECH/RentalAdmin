import { useState, type KeyboardEvent, type RefObject } from 'react';

export function useComboboxOptions<T>(
  id: string,
  open: boolean,
  setOpen: (open: boolean) => void,
  options: T[],
  onSelect: (option: T) => void,
  menuRef: RefObject<HTMLDivElement | null>,
) {
  const [active, setActive] = useState(-1);
  const optionId = (index: number) => `${id}-option-${index}`;
  function move(index: number) {
    setActive(index);
    requestAnimationFrame(() => menuRef.current?.querySelector(`#${optionId(index)}`)?.scrollIntoView({ block: 'nearest' }));
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (!options.length) return;
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const index = open && active >= 0 && active < options.length
        ? (active + direction + options.length) % options.length
        : direction > 0 ? 0 : options.length - 1;
      move(index);
    } else if (event.key === 'Enter' && open && options.length) {
      event.preventDefault();
      onSelect(options[active] ?? options[0]);
    }
  }

  return {
    active,
    clear: () => setActive(-1),
    optionId,
    inputProps: {
      role: 'combobox',
      'aria-autocomplete': 'list' as const,
      'aria-expanded': open,
      'aria-controls': open ? id : undefined,
      'aria-activedescendant': open && active >= 0 && active < options.length ? optionId(active) : undefined,
      onKeyDown,
    },
  };
}
