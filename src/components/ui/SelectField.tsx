import { Children, isValidElement, useEffect, useId, useRef, useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { normalizeSearch } from '../../utils/search';

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & { 'data-initial-focus'?: string };

type Choice = { value: string; label: string; disabled: boolean; group?: string };
type SelectChild = { children?: ReactNode; value?: string | number; label?: string; disabled?: boolean };

function labelText(node: ReactNode): string {
  return Children.toArray(node).map(child => typeof child === 'string' || typeof child === 'number' ? String(child) : '').join('');
}

function readChoices(children: ReactNode, group?: string, disabled = false): Choice[] {
  return Children.toArray(children).flatMap(child => {
    if (!isValidElement<SelectChild>(child)) return [];
    const props = child.props;
    if (child.type === 'optgroup') return readChoices(props.children, props.label, disabled || props.disabled);
    if (child.type !== 'option') return [];
    const text = labelText(props.children);
    return [{ value: String(props.value ?? text), label: props.label ?? text, disabled: disabled || Boolean(props.disabled), group }];
  });
}

export function SelectField({
  children, className = '', id, value, defaultValue, disabled, required, title, autoFocus,
  onChange, onInvalid, 'aria-label': label, 'aria-labelledby': labelledBy, 'aria-describedby': describedBy,
  'aria-invalid': invalid, 'aria-hidden': ariaHidden, 'aria-required': ariaRequired,
  'data-initial-focus': initialFocus, tabIndex, ...nativeProps
}: SelectFieldProps) {
  const menuId = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const native = useRef<HTMLSelectElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pointerInMenu = useRef(false);
  const search = useRef({ query: '', time: 0 });
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue == null ? undefined : String(defaultValue));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const choices = readChoices(children);
  const currentValue = value == null ? uncontrolledValue ?? choices[0]?.value : String(value);
  const selected = choices.find(option => option.value === currentValue);
  const enabled = choices.filter(option => !option.disabled);
  const selectedIndex = enabled.findIndex(option => option.value === currentValue);
  const expanded = open && !disabled && enabled.length > 0;
  const activeOption = enabled[active];

  const close = () => setOpen(false);
  useOnClickOutside(anchor, close, expanded, [menu]);
  useOnEscape(close, expanded);
  useEffect(() => {
    const container = menu.current;
    if (!expanded || !container) return;
    const onMenuMouseDown = () => {
      pointerInMenu.current = true;
      const clearPointer = () => {
        pointerInMenu.current = false;
        window.removeEventListener('mouseup', clearPointer, true);
        if (trigger.current && menu.current && document.activeElement !== trigger.current) {
          trigger.current.focus({ preventScroll: true });
        }
      };
      window.addEventListener('mouseup', clearPointer, true);
    };
    container.addEventListener('mousedown', onMenuMouseDown, true);
    return () => {
      pointerInMenu.current = false;
      container.removeEventListener('mousedown', onMenuMouseDown, true);
    };
  }, [expanded]);
  useEffect(() => {
    const container = menu.current;
    const option = document.getElementById(`${menuId}-${active}`);
    if (!expanded || !container || !option) return;
    const bounds = container.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.top < bounds.top) container.scrollTop -= bounds.top - row.top;
    if (row.bottom > bounds.bottom) container.scrollTop += row.bottom - bounds.bottom;
  }, [active, expanded, menuId]);

  // Keep the native field for form values, validation and change listeners.
  function choose(option: Choice) {
    if (option.disabled || !native.current) return;
    if (option.value !== currentValue) {
      native.current.value = option.value;
      native.current.dispatchEvent(new Event('change', { bubbles: true }));
    }
    close();
    trigger.current?.focus();
  }

  return (
    <div ref={anchor} className="select-field relative min-w-0 w-full">
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        data-initial-focus={initialFocus}
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        aria-hidden={ariaHidden}
        aria-required={ariaRequired ?? required}
        aria-expanded={expanded}
        data-select-value={currentValue ?? ''}
        aria-controls={expanded ? menuId : undefined}
        aria-activedescendant={expanded && activeOption ? `${menuId}-${active}` : undefined}
        disabled={disabled}
        title={title ?? selected?.label}
        tabIndex={tabIndex}
        autoFocus={autoFocus}
        onBlur={(event) => {
          if (pointerInMenu.current || menu.current?.contains(event.relatedTarget as Node)) return;
          close();
        }}
        onClick={() => {
          trigger.current?.focus();
          setActive(Math.max(0, selectedIndex));
          setOpen(previous => !previous);
        }}
        onKeyDown={event => {
          if (!enabled.length) return;
          if (event.key === 'Tab') {
            close();
            return;
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            setActive(expanded ? (active + direction + enabled.length) % enabled.length : selectedIndex >= 0 ? selectedIndex : direction > 0 ? 0 : enabled.length - 1);
          } else if (expanded && (event.key === 'Home' || event.key === 'End')) {
            event.preventDefault();
            setActive(event.key === 'Home' ? 0 : enabled.length - 1);
          } else if (expanded && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            if (activeOption) choose(activeOption);
          } else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.altKey && !event.metaKey) {
            const time = Date.now();
            const query = normalizeSearch((time - search.current.time < 600 ? search.current.query : '') + event.key);
            search.current = { query, time };
            const match = enabled.findIndex(option => normalizeSearch(option.label).startsWith(query));
            if (match >= 0) {
              setOpen(true);
              setActive(match);
            }
          }
        }}
        className={`select-trigger flex min-h-8 w-full min-w-0 items-center justify-between gap-1.5 rounded-control border border-field-border bg-surface px-2 text-left text-xs text-ink hover:border-primary aria-expanded:border-primary aria-invalid:border-danger ${className}`}
      >
        <span className="min-w-0 truncate">{selected?.label || 'Vyberte možnost'}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <select
        {...nativeProps}
        ref={native}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        disabled={disabled}
        required={required}
        value={currentValue ?? ''}
        onChange={event => {
          if (value == null) setUncontrolledValue(event.target.value);
          onChange?.(event);
        }}
        onInvalid={event => {
          onInvalid?.(event);
          event.preventDefault();
          trigger.current?.focus();
        }}
      >{children}</select>
      <FloatingDropdown open={expanded} anchorRef={anchor} menuRef={menu}>
        {() => (
          <div id={menuId} role="listbox" aria-label={label || 'Možnosti výběru'}>
            {choices.map((option, index) => {
              const enabledIndex = enabled.indexOf(option);
              const isSelected = option.value === currentValue;
              return (
                <div key={index}>
                  {option.group && option.group !== choices[index - 1]?.group && (
                    <div className="px-2 pt-2 pb-1 text-xs font-semibold text-muted" aria-hidden="true">{option.group}</div>
                  )}
                  <div
                    id={option.disabled ? undefined : `${menuId}-${enabledIndex}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    data-value={option.value}
                    onMouseDown={event => event.preventDefault()}
                    onMouseEnter={() => { if (!option.disabled) setActive(enabledIndex); }}
                    onClick={() => choose(option)}
                    className={`flex min-w-0 items-center justify-between gap-2 rounded-control px-2 py-2 text-left [overflow-wrap:anywhere] ${option.disabled ? 'text-muted opacity-60' : 'cursor-pointer text-ink'} ${isSelected ? 'bg-primary-soft text-primary-ink' : enabledIndex === active ? 'bg-surface-subtle' : ''}`}
                  >
                    <span className="min-w-0">{option.label}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </FloatingDropdown>
    </div>
  );
}
